// Builds the renderable scene graph for a generated star system and animates it.
import * as THREE from 'three';
import {
  lin, planetMaterial, cloudMaterial, atmosphereMaterial, ringMaterial, starMaterial, coronaMaterial,
  glowMaterial, diskMaterial, beamMaterial,
} from './shaders/materials.js';
import { RNG } from './rng.js';
import { ANOMALY_INFO } from './systemgen.js';

const SPHERE_HI = new THREE.SphereGeometry(1, 192, 128);
const SPHERE_MED = new THREE.SphereGeometry(1, 96, 64);
const PLANE = new THREE.PlaneGeometry(2, 2);

function billboard(mat, size) {
  const m = new THREE.Mesh(PLANE, mat);
  m.scale.setScalar(size);
  m.userData.billboard = true;
  m.frustumCulled = false;
  return m;
}

export class SystemView {
  constructor(sys, opts = {}) {
    this.sys = sys;
    this.root = new THREE.Group();
    this.bodies = [];
    this.billboards = [];
    this.animated = [];
    this.lens = null; // {obj, radius, worm}
    this.time = 0;
    const st = sys.star;
    const isBH = st.cls === 9;
    const isCore = sys.index === 0;
    const starCol = lin(st.color);
    // sun colour used for lighting other bodies
    const lightCol = isBH ? new THREE.Color(1.0, 0.7, 0.45).multiplyScalar(0.7) : starCol.clone().multiplyScalar(Math.min(1.4, 0.75 + st.lum * 0.25));
    this.sunColor = lightCol;
    this.sunColorLin = lightCol;

    this.root.add(new THREE.AmbientLight(0x223044, 0.35));
    const light = new THREE.PointLight(lightCol, 2.6, 0, 0);
    this.root.add(light);

    /* ---------------- the star ---------------- */
    const starGroup = new THREE.Group();
    this.root.add(starGroup);
    this.starGroup = starGroup;
    if (isBH) {
      const rs = st.radius;
      const horizon = new THREE.Mesh(SPHERE_MED, new THREE.MeshBasicMaterial({ color: 0x000000 }));
      horizon.scale.setScalar(rs);
      starGroup.add(horizon);
      const inner = rs * 2.6, outer = rs * (isCore ? 16 : 10);
      const disk = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 256, 16), diskMaterial(inner, outer, isCore ? 0.55 : 0.6));
      disk.rotation.x = -Math.PI / 2 + 0.18;
      disk.rotation.z = 0.1;
      starGroup.add(disk);
      this.disk = disk;
      const glow = billboard(glowMaterial(new THREE.Color(1.0, 0.55, 0.25), 0.12, 3), outer * 1.2);
      starGroup.add(glow); this.billboards.push(glow);
      this.lens = { obj: horizon, radius: rs, worm: false, k: 1.0 };
      if (isCore) this.buildCradleGate(rs);
    } else {
      const surf = new THREE.Mesh(SPHERE_HI, starMaterial(starCol, st.seed, st.cls === 7 ? 2.5 : st.cls === 8 ? 4 : 1.4));
      surf.scale.setScalar(st.radius);
      starGroup.add(surf);
      this.starSurf = surf;
      const cScale = st.cls === 8 ? 40 : st.cls === 7 ? 14 : 7;
      const corona = billboard(coronaMaterial(starCol, cScale, st.cls >= 7 ? 0.9 : 0.45), st.radius * cScale);
      starGroup.add(corona); this.billboards.push(corona); this.corona = corona;
      if (st.cls === 8) {
        // pulsar jets
        const axis = new THREE.Group();
        axis.rotation.z = 0.6; axis.rotation.x = 0.3;
        const spinner = new THREE.Group();
        spinner.rotation.z = 0.5;
        axis.add(spinner);
        const len = 2600;
        const cone = new THREE.ConeGeometry(len * 0.06, len, 32, 1, true);
        cone.translate(0, -len / 2, 0);
        const bm = beamMaterial(new THREE.Color(0.55, 0.75, 1.0), 2.2, true);
        const j1 = new THREE.Mesh(cone, bm);
        j1.rotation.x = Math.PI;
        const j2 = new THREE.Mesh(cone, bm);
        spinner.add(j1, j2);
        starGroup.add(axis);
        this.pulsar = { axis, spinner, mat: bm };
        // remnant nebula glow
        const neb = billboard(glowMaterial(new THREE.Color(0.35, 0.3, 0.9), 0.25, 1.5), 1800);
        starGroup.add(neb); this.billboards.push(neb);
      }
    }
    this.bodies.push({
      id: 'star', kind: 'star', name: sys.name, label: isCore ? 'Supermassive Black Hole' : `${st.kind} · Class ${st.label}`,
      radius: st.radius, obj: starGroup, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(),
      soi: 0, value: st.value, data: st, scoop: st.cls <= 6,
    });

    // binary companion
    if (sys.companion) {
      const c = sys.companion;
      const cg = new THREE.Group();
      const ccol = lin(c.color);
      const s = new THREE.Mesh(SPHERE_MED, starMaterial(ccol, st.seed + 11, 3.0));
      s.scale.setScalar(c.radius);
      cg.add(s);
      const cor = billboard(coronaMaterial(ccol, 6, 0.9), c.radius * 6);
      cg.add(cor); this.billboards.push(cor);
      this.root.add(cg);
      this.companion = { group: cg, data: c, mat: s.material, corMat: cor.material };
      this.bodies.push({
        id: 'companion', kind: 'star', name: sys.name + ' B', label: `${c.kind} · Class ${c.label} (companion)`,
        radius: c.radius, obj: cg, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(),
        soi: 0, value: 120, data: c, scoop: true,
      });
    }

    /* ---------------- planets ---------------- */
    this.planetViews = [];
    const orbitMat = new THREE.LineBasicMaterial({ color: 0x5fa8ff, transparent: true, opacity: 0.12, depthWrite: false });
    this.orbitLines = new THREE.Group();
    this.root.add(this.orbitLines);
    for (const p of sys.planets) {
      const pv = this.buildPlanet(p, null);
      this.planetViews.push(pv);
      this.root.add(pv.group);
      const pts = [];
      for (let i = 0; i <= 256; i++) {
        const a = (i / 256) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * p.orbit, 0, Math.sin(a) * p.orbit));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), orbitMat);
      line.rotation.x = p.incl;
      this.orbitLines.add(line);
    }

    /* ---------------- belts ---------------- */
    this.belts = [];
    for (const b of sys.belts) this.buildBelt(b);

    /* ---------------- anomalies ---------------- */
    for (const a of sys.anomalies) this.buildAnomaly(a, opts);
  }

  buildPlanet(p, parent) {
    const sun = this.sunColor;
    const group = new THREE.Group();
    const tilt = new THREE.Group();
    tilt.rotation.z = p.tilt || 0;
    group.add(tilt);
    const mat = planetMaterial(p, sun);
    const surf = new THREE.Mesh(parent ? SPHERE_MED : SPHERE_HI, mat);
    surf.scale.setScalar(p.radius);
    tilt.add(surf);
    const pv = { data: p, group, tilt, surf, mat, clouds: null, atmo: null, rings: null, moons: [], parent };
    if (p.look.clouds > 0) {
      const cm = cloudMaterial(p, sun);
      const clouds = new THREE.Mesh(parent ? SPHERE_MED : SPHERE_HI, cm);
      clouds.scale.setScalar(p.radius * 1.012);
      tilt.add(clouds);
      pv.clouds = clouds;
    }
    if (p.look.atmo) {
      const ra = p.radius * (PLANETISGAS(p) ? 1.06 : 1.09);
      const am = atmosphereMaterial(p, sun, ra);
      const atmo = new THREE.Mesh(SPHERE_MED, am);
      atmo.scale.setScalar(ra);
      group.add(atmo);
      pv.atmo = atmo; pv.ra = ra;
    }
    if (p.rings) {
      const rm = ringMaterial(p.rings, p.radius, sun);
      const rings = new THREE.Mesh(new THREE.RingGeometry(p.rings.inner, p.rings.outer, 256, 4), rm);
      rings.rotation.x = -Math.PI / 2;
      tilt.add(rings);
      pv.rings = rings;
    }
    const body = {
      id: p.id, kind: parent ? 'moon' : 'planet', name: p.name, label: p.label, radius: p.radius, obj: group,
      pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(),
      soi: p.radius * (parent ? 6 : 14) + (p.rings ? p.rings.outer : 0), value: p.value, data: p, pv,
    };
    pv.body = body;
    this.bodies.push(body);
    for (const m of p.moons) {
      const mv = this.buildPlanet(m, pv);
      pv.moons.push(mv);
      group.add(mv.group);
    }
    return pv;
  }

  buildBelt(b) {
    const rng = new RNG(Math.floor(b.seed * 1000));
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i);
      v.multiplyScalar(0.7 + Math.random() * 0.5);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: lin(b.color), roughness: 0.95, metalness: 0.05, flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, b.count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    for (let i = 0; i < b.count; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = b.radius + rng.gauss() * b.width * 0.5;
      p.set(Math.cos(a) * r, rng.gauss() * b.width * 0.06, Math.sin(a) * r);
      e.set(rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28));
      q.setFromEuler(e);
      const sc = Math.pow(rng.next(), 4) * 3.5 + 0.08;
      s.set(sc * rng.range(0.6, 1.4), sc * rng.range(0.5, 1.0), sc * rng.range(0.6, 1.4));
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.frustumCulled = false;
    const g = new THREE.Group();
    g.add(mesh);
    this.root.add(g);
    this.belts.push({ group: g, data: b });
    // a targetable point inside the belt
    const marker = new THREE.Object3D();
    marker.position.set(b.radius, 0, 0);
    g.add(marker);
    this.bodies.push({
      id: 'belt' + this.belts.length, kind: 'belt', name: `${this.sys.name} Belt ${this.belts.length}`, label: 'Asteroid Belt',
      radius: b.width * 0.1, obj: marker, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(),
      soi: b.width * 0.6, value: 80, data: b, noCollide: true,
    });
  }

  buildAnomaly(a) {
    const rng = new RNG(Math.floor(a.seed * 997) + 1);
    const g = new THREE.Group();
    g.position.set(...a.pos);
    let radius = 3;
    const info = ANOMALY_INFO[a.kind];
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2a2e36, metalness: 0.85, roughness: 0.35 });
    switch (a.kind) {
      case 'monolith': {
        const mono = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2, 0.1).scale(2, 2, 2), new THREE.MeshStandardMaterial({ color: 0x020203, metalness: 1, roughness: 0.08 }));
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mono.geometry), new THREE.LineBasicMaterial({ color: new THREE.Color(0.4, 0.9, 1.6) }));
        mono.add(edges);
        g.add(mono);
        const halo = billboard(glowMaterial(new THREE.Color(0.3, 0.7, 1.0), 0.18, 3), 9);
        g.add(halo); this.billboards.push(halo);
        // orbiting shards
        const shardGeo = new THREE.TetrahedronGeometry(0.05);
        const shardMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.8, 1.2) });
        const ring = new THREE.Group();
        for (let i = 0; i < 40; i++) {
          const s = new THREE.Mesh(shardGeo, shardMat);
          const ang = (i / 40) * Math.PI * 2;
          s.position.set(Math.cos(ang) * 4, Math.sin(ang * 3) * 0.3, Math.sin(ang) * 4);
          s.rotation.set(i, i * 2, i * 3);
          ring.add(s);
        }
        g.add(ring);
        this.animated.push((t) => { mono.rotation.y = t * 0.05; ring.rotation.y = -t * 0.12; ring.rotation.x = Math.sin(t * 0.1) * 0.2; edges.material.color.setScalar(0.6 + 0.5 * Math.sin(t * 1.3)).multiply(new THREE.Color(0.5, 1.2, 2.0)); });
        radius = 2.5;
        break;
      }
      case 'derelict': {
        const ship = new THREE.Group();
        const spineLen = rng.range(5, 9);
        const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, spineLen, 12), darkMetal);
        spine.rotation.z = Math.PI / 2;
        ship.add(spine);
        const lightsMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 0.9, 0.4) });
        const redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.1) });
        const nMods = rng.int(5, 10);
        for (let i = 0; i < nMods; i++) {
          const w = rng.range(0.5, 1.4), h = rng.range(0.4, 1.6), d = rng.range(0.4, 1.4);
          const mod = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), darkMetal);
          mod.position.set(rng.range(-spineLen / 2, spineLen / 2), rng.range(-0.5, 0.5), rng.range(-0.5, 0.5));
          mod.rotation.x = rng.range(-0.3, 0.3);
          ship.add(mod);
          if (rng.chance(0.6)) {
            const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.04, 0.02), lightsMat);
            strip.position.copy(mod.position).add(new THREE.Vector3(0, h * 0.25, d / 2 + 0.01));
            strip.userData.flicker = rng.range(0, 10);
            ship.add(strip);
          }
        }
        // broken ring
        const ringG = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.12, 8, 48, Math.PI * rng.range(1.0, 1.7)), darkMetal);
        ringG.rotation.y = Math.PI / 2;
        ringG.position.x = rng.range(-1, 1);
        ship.add(ringG);
        // engine section
        const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 1.2, 16), darkMetal);
        eng.rotation.z = Math.PI / 2;
        eng.position.x = -spineLen / 2 - 0.4;
        ship.add(eng);
        const beaconL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), redMat);
        beaconL.position.set(spineLen / 2, 0.4, 0);
        ship.add(beaconL);
        g.add(ship);
        const tumble = new THREE.Vector3(rng.range(-0.02, 0.02), rng.range(-0.03, 0.03), rng.range(-0.02, 0.02));
        this.animated.push((t) => {
          ship.rotation.set(t * tumble.x, t * tumble.y, t * tumble.z);
          beaconL.visible = Math.sin(t * 4) > 0.6;
          ship.children.forEach((c) => { if (c.userData.flicker !== undefined) c.visible = Math.sin(t * 7 + c.userData.flicker * 13) > -0.7 || Math.random() > 0.3; });
        });
        radius = spineLen / 2;
        break;
      }
      case 'leviathan': {
        const n = rng.int(3, 5);
        const creatures = [];
        for (let k = 0; k < n; k++) {
          const segs = 34;
          const col = new THREE.Color().setHSL(rng.range(0.45, 0.85), 0.8, 0.6);
          const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
          const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), mat, segs);
          inst.frustumCulled = false;
          const glow = billboard(glowMaterial(col, 0.6, 2.2), 6);
          g.add(inst, glow); this.billboards.push(glow);
          creatures.push({ inst, glow, segs, phase: rng.range(0, 100), r: rng.range(10, 30), speed: rng.range(0.03, 0.06), y: rng.range(-6, 6), size: rng.range(0.6, 1.3), col });
        }
        const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
        this.animated.push((t) => {
          for (const c of creatures) {
            for (let i = 0; i < c.segs; i++) {
              const u = t * c.speed + c.phase - i * 0.035;
              p.set(Math.cos(u) * c.r, c.y + Math.sin(u * 3.0) * 2.0 + Math.sin(t * 0.8 - i * 0.35) * 0.4, Math.sin(u) * c.r * 0.8);
              const bodyW = Math.sin(Math.min(1, i / 6) * Math.PI * 0.5) * (1 - i / c.segs) * c.size + 0.05;
              const pulse = 1 + 0.12 * Math.sin(t * 2.0 - i * 0.5);
              sc.setScalar(bodyW * pulse * 0.9);
              mtx.compose(p, q, sc);
              c.inst.setMatrixAt(i, mtx);
              if (i === 2) c.glow.position.copy(p);
            }
            c.inst.instanceMatrix.needsUpdate = true;
          }
        });
        radius = 25;
        break;
      }
      case 'wormhole': {
        const throat = new THREE.Object3D();
        g.add(throat);
        const r = 3;
        const disk = new THREE.Mesh(new THREE.RingGeometry(r * 1.2, r * 4, 128, 4), diskMaterial(r * 1.2, r * 4, 0.7));
        disk.material.uniforms.uHot.value.setRGB(0.6, 0.8, 1.0);
        disk.material.uniforms.uCool.value.setRGB(0.5, 0.1, 0.9);
        disk.rotation.x = -Math.PI / 2 + 0.4;
        g.add(disk);
        this.wormDisk = disk;
        const glow = billboard(glowMaterial(new THREE.Color(0.4, 0.5, 1.0), 0.12, 2), r * 6);
        g.add(glow); this.billboards.push(glow);
        this.lens = { obj: throat, radius: r, worm: true, k: 0.6 };
        radius = r;
        break;
      }
      case 'dyson': {
        g.position.set(0, 0, 0);
        const R = this.sys.star.radius * 4.2;
        const hex = new THREE.CylinderGeometry(1, 1, 0.15, 6);
        hex.rotateX(Math.PI / 2);
        const count = 900;
        const panelMat = new THREE.MeshStandardMaterial({ color: 0x3a3f48, metalness: 0.9, roughness: 0.3, emissive: new THREE.Color(0.004, 0.015, 0.025) });
        const inst = new THREE.InstancedMesh(hex, panelMat, count);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
        let k = 0;
        const panelSize = R * 0.045;
        for (let i = 0; i < 3000 && k < count; i++) {
          const lon = rng.range(0, Math.PI * 2);
          const lat = rng.gauss() * 0.25;
          if (Math.sin(lon * 3 + 1) < -0.3 && rng.chance(0.8)) continue; // unfinished gaps
          p.set(Math.cos(lat) * Math.cos(lon) * R, Math.sin(lat) * R, Math.cos(lat) * Math.sin(lon) * R);
          const look = new THREE.Matrix4().lookAt(p, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
          q.setFromRotationMatrix(look);
          s.setScalar(panelSize * rng.range(0.7, 1.1));
          m.compose(p, q, s);
          inst.setMatrixAt(k++, m);
        }
        inst.count = k;
        inst.frustumCulled = false;
        g.add(inst);
        const ringMat = new THREE.MeshStandardMaterial({ color: 0x555b66, metalness: 0.9, roughness: 0.4, emissive: new THREE.Color(0.05, 0.2, 0.3) });
        for (let i = -1; i <= 1; i++) {
          const tor = new THREE.Mesh(new THREE.TorusGeometry(R * Math.cos(i * 0.22), R * 0.004, 8, 256), ringMat);
          tor.rotation.x = Math.PI / 2;
          tor.position.y = Math.sin(i * 0.22) * R;
          g.add(tor);
        }
        this.animated.push((t) => { g.rotation.y = t * 0.002; });
        const marker = new THREE.Object3D();
        marker.position.set(R, 0, 0);
        g.add(marker);
        this.root.add(g);
        this.bodies.push({
          id: a.id, kind: 'anomaly', anomaly: a.kind, name: info.label, label: 'Megastructure', radius: panelSize, obj: marker,
          pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), soi: 0, value: info.value, data: a, noCollide: true,
        });
        return;
      }
      case 'beacon': {
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.25, 3.5, 6), darkMetal);
        g.add(spire);
        const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.5, 2.5) });
        const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.03, 8, 64), ringMat);
        const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.025, 8, 64), ringMat);
        g.add(r1, r2);
        const len = 300;
        const cone = new THREE.ConeGeometry(0.8, len, 16, 1, true);
        cone.translate(0, -len / 2, 0);
        const beam = new THREE.Mesh(cone, beamMaterial(new THREE.Color(0.8, 0.3, 1.0), 1.2, true));
        beam.rotation.x = Math.PI;
        g.add(beam);
        const glow = billboard(glowMaterial(new THREE.Color(0.8, 0.4, 1.0), 1.0, 2.5), 4);
        g.add(glow); this.billboards.push(glow);
        this.animated.push((t) => {
          r1.rotation.set(t * 0.7, t * 0.4, 0);
          r2.rotation.set(-t * 0.3, 0, t * 0.6);
          glow.material.uniforms.uIntensity.value = 0.6 + 0.8 * Math.pow(Math.max(0, Math.sin(t * 2.0)), 8);
          beam.material.uniforms.uTime.value = t;
        });
        radius = 1.8;
        break;
      }
    }
    this.root.add(g);
    this.bodies.push({
      id: a.id, kind: 'anomaly', anomaly: a.kind, name: info.label, label: 'Unknown Signal', radius, obj: g,
      pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), soi: radius * 8, value: info.value, data: a,
      noCollide: a.kind === 'leviathan' || a.kind === 'wormhole',
    });
  }

  buildCradleGate(rs) {
    // A ring of colossal monoliths orbiting the galactic core
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x030304, metalness: 1, roughness: 0.1 });
    const edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.5, 1.2, 2.0) });
    const box = new THREE.BoxGeometry(30, 140, 8);
    const edges = new THREE.EdgesGeometry(box);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const m = new THREE.Mesh(box, mat);
      m.position.set(Math.cos(a) * rs * 22, Math.sin(a * 2) * 40, Math.sin(a) * rs * 22);
      m.lookAt(0, 0, 0);
      m.add(new THREE.LineSegments(edges, edgeMat));
      g.add(m);
    }
    this.root.add(g);
    this.animated.push((t) => { g.rotation.y = t * 0.003; edgeMat.color.setRGB(0.5, 1.2, 2.0).multiplyScalar(0.6 + 0.4 * Math.sin(t * 0.8)); });
  }

  update(dt, camera) {
    this.time += dt;
    const t = this.time;
    // star
    if (this.starSurf) this.starSurf.material.uniforms.uTime.value = t;
    if (this.corona) this.corona.material.uniforms.uTime.value = t;
    if (this.disk) this.disk.material.uniforms.uTime.value = t;
    if (this.wormDisk) this.wormDisk.material.uniforms.uTime.value = t;
    if (this.pulsar) {
      this.pulsar.axis.rotation.y = t * 4.2;
      this.pulsar.mat.uniforms.uTime.value = t;
    }
    if (this.companion) {
      const c = this.companion.data;
      const a = c.phase + (t / c.period) * Math.PI * 2;
      this.companion.group.position.set(Math.cos(a) * c.orbit, 0, Math.sin(a) * c.orbit);
      this.companion.mat.uniforms.uTime.value = t;
      this.companion.corMat.uniforms.uTime.value = t;
    }
    // planets
    for (const pv of this.planetViews) this.updatePlanet(pv, t);
    for (const b of this.belts) b.group.rotation.y = t * 0.0015;
    for (const fn of this.animated) fn(t);
    // body positions & velocities
    this.root.updateMatrixWorld();
    for (const b of this.bodies) {
      b.prev.copy(b.pos);
      b.obj.getWorldPosition(b.pos);
      if (dt > 0) b.vel.subVectors(b.pos, b.prev).divideScalar(dt);
    }
    if (camera) this.syncCamera(camera);
  }

  // Camera-dependent uniforms: call after the camera has been placed for this frame.
  syncCamera(camera) {
    for (const b of this.billboards) b.quaternion.copy(camera.quaternion);
    for (const d of [this.disk, this.wormDisk]) {
      if (!d) continue;
      d.updateMatrixWorld();
      d.material.uniforms.uCam.value.copy(d.worldToLocal(camera.position.clone()));
    }
    const doAtmo = (pv) => {
      if (!pv.atmo) return;
      const center = pv.body.pos;
      const au = pv.atmo.material.uniforms;
      const rel = _v.copy(camera.position).sub(center);
      au.uCam.value.copy(rel);
      au.uSunDir.value.copy(center).multiplyScalar(-1).normalize();
      pv.atmo.material.side = rel.length() < pv.ra * 1.002 ? THREE.BackSide : THREE.FrontSide;
    };
    for (const pv of this.planetViews) {
      doAtmo(pv);
      pv.moons.forEach(doAtmo);
    }
  }

  updatePlanet(pv, t) {
    const p = pv.data;
    const a = p.phase + (t / p.period) * Math.PI * 2;
    pv.group.position.set(Math.cos(a) * p.orbit, 0, Math.sin(a) * p.orbit);
    pv.group.position.applyAxisAngle(AX_X, p.incl);
    pv.surf.rotation.y = t * p.spin;
    pv.group.updateMatrixWorld();
    const center = new THREE.Vector3().setFromMatrixPosition(pv.group.matrixWorld);
    const u = pv.mat.uniforms;
    u.uTime.value = t;
    u.uCenter.value.copy(center);
    u.uRot.value.setFromMatrix4(pv.surf.matrixWorld).multiplyScalar(1 / p.radius);
    if (pv.rings) {
      const n = new THREE.Vector3(0, 1, 0).applyQuaternion(pv.tilt.getWorldQuaternion(new THREE.Quaternion()));
      u.uRingN.value.copy(n);
      pv.rings.material.uniforms.uCenter.value.copy(center);
    }
    if (pv.clouds) pv.clouds.material.uniforms.uTime.value = t;
    for (const mv of pv.moons) {
      const m = mv.data;
      const ma = m.phase + (t / m.period) * Math.PI * 2;
      mv.group.position.set(Math.cos(ma) * m.orbit, Math.sin(ma) * m.orbit * m.incl, Math.sin(ma) * m.orbit);
      mv.surf.rotation.y = t * m.spin;
      mv.group.updateMatrixWorld();
      const mc = new THREE.Vector3().setFromMatrixPosition(mv.group.matrixWorld);
      const mu = mv.mat.uniforms;
      mu.uTime.value = t;
      mu.uCenter.value.copy(mc);
      mu.uRot.value.setFromMatrix4(mv.surf.matrixWorld).multiplyScalar(1 / m.radius);
      if (mv.clouds) mv.clouds.material.uniforms.uTime.value = t;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      if (o.geometry && o.geometry !== SPHERE_HI && o.geometry !== SPHERE_MED && o.geometry !== PLANE) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.root.removeFromParent();
  }
}

const AX_X = new THREE.Vector3(1, 0, 0);
const _v = new THREE.Vector3();
function PLANETISGAS(p) { return !!p.look.bands; }
