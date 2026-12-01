// Interactive 3D galaxy map: tens of thousands of real stars, routes, waypoints.
import * as THREE from 'three';
import { STAR_CLASSES } from './galaxy.js';
import { GAL_DENSITY, glowMaterial } from './shaders/materials.js';

const MAP_VERT = /* glsl */ `
attribute vec3 aColor; attribute float aSize; attribute float aFlag;
uniform float uPR; uniform float uTime;
varying vec3 vColor; varying float vFlag;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float s = aSize;
  vColor = aColor;
  vFlag = aFlag;
  if(aFlag > 0.5 && aFlag < 1.5){ vColor = mix(aColor, vec3(0.3, 1.0, 0.8), 0.6); s *= 1.4; }
  if(aFlag > 1.5 && aFlag < 2.5){ vColor = vec3(1.0, 0.35, 1.0) * 2.0; s *= 3.0 + sin(uTime * 3.0); }
  if(aFlag > 2.5 && aFlag < 3.5){ vColor = vec3(1.0, 0.85, 0.3) * 2.0; s *= 2.2; }
  gl_PointSize = clamp(s * uPR * 600.0 / -mv.z, 1.0 * uPR, 40.0 * uPR);
}`;
const MAP_FRAG = /* glsl */ `
varying vec3 vColor; varying float vFlag;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  float a = exp(-r * r * 6.0) + exp(-r * 2.5) * 0.15;
  if(vFlag > 0.5 && vFlag < 1.5) a += smoothstep(0.08, 0.0, abs(r - 0.8)) * 0.6;
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

const GLOWPLANE_VERT = /* glsl */ `
varying vec3 vPos;
void main(){ vPos = position.xzy * vec3(1.0, 0.0, -1.0); vPos = vec3(position.x, 0.0, -position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const GLOWPLANE_FRAG = /* glsl */ `
${GAL_DENSITY}
uniform vec3 uTint;
varying vec3 vPos;
void main(){
  float d = galDisc(vPos) * 1.4 + galBulge(vPos) * 0.6;
  vec3 c = mix(vec3(0.35, 0.45, 0.9), vec3(1.0, 0.75, 0.45), clamp(galBulge(vPos) * 0.5, 0.0, 1.0));
  gl_FragColor = vec4(c * uTint * d * 0.35, 1.0);
}`;

export class GalaxyMap {
  constructor(renderer, galaxy) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.5, 30000);
    this.focus = new THREE.Vector3();
    this.focusTarget = new THREE.Vector3();
    this.sph = { r: 750, th: 0.6, ph: 0.75 };
    this.sphTarget = { r: 750, th: 0.6, ph: 0.75 };
    this.time = 0;
    this.selected = -1;
    this.hover = -1;
    this.route = null;
    this.setGalaxy(galaxy);
    this.bindInput();
  }

  setGalaxy(galaxy) {
    if (this.points) { this.scene.clear(); }
    this.galaxy = galaxy;
    const N = galaxy.count;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(galaxy.pos, 3));
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N);
    this.flags = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const c = STAR_CLASSES[galaxy.cls[i]];
      const k = c.id === 9 ? 0.6 : 1;
      col[i * 3] = c.color[0] * k; col[i * 3 + 1] = c.color[1] * k; col[i * 3 + 2] = c.color[2] * k;
      size[i] = c.id <= 1 ? 2.4 : c.id === 9 ? 2.2 : c.id <= 4 ? 1.6 : 1.2;
    }
    size[0] = 8;
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aFlag', new THREE.BufferAttribute(this.flags, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uPR: { value: Math.min(devicePixelRatio, 2) }, uTime: { value: 0 } },
      vertexShader: MAP_VERT, fragmentShader: MAP_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    const R = galaxy.radius;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.6, R * 2.6, 1, 1), new THREE.ShaderMaterial({
      uniforms: {
        uR: { value: R }, uArms: { value: galaxy.arms }, uTwist: { value: galaxy.twist }, uThick: { value: galaxy.thickness }, uBulge: { value: galaxy.bulge },
        uTint: { value: new THREE.Color(...galaxy.tint) },
      },
      vertexShader: GLOWPLANE_VERT, fragmentShader: GLOWPLANE_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    plane.rotation.x = -Math.PI / 2;
    this.scene.add(plane);

    const core = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMaterial(new THREE.Color(1.0, 0.7, 0.4), 1.2, 3));
    core.scale.setScalar(140);
    this.core = core;
    this.scene.add(core);

    // current location marker + range bubble
    this.here = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.0, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.6, 2.0), side: THREE.DoubleSide, transparent: true, depthWrite: false }));
    this.scene.add(this.here);
    this.rangeSphere = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.MeshBasicMaterial({ color: 0x3aa0ff, wireframe: true, transparent: true, opacity: 0.06, depthWrite: false }));
    this.scene.add(this.rangeSphere);
    this.sel = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.6, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.6, 0.5), side: THREE.DoubleSide, transparent: true, depthWrite: false }));
    this.sel.visible = false;
    this.scene.add(this.sel);
    this.routeLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: new THREE.Color(2.0, 1.5, 0.4), transparent: true, opacity: 0.9 }));
    this.scene.add(this.routeLine);
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: new THREE.Color(0.3, 1.0, 0.9), transparent: true, opacity: 0.5 }));
    this.scene.add(this.trail);
  }

  open(current, range, state) {
    this.current = current;
    this.range = range;
    this.state = state;
    const p = this.galaxy.starPos(current);
    this.focusTarget.set(...p);
    if (!this.opened) { this.focus.copy(this.focusTarget); this.opened = true; }
    this.here.position.set(...p);
    this.rangeSphere.position.set(...p);
    this.rangeSphere.scale.setScalar(range);
    this.refreshFlags();
    // trail of visited history
    const hist = state.history || [];
    const pts = hist.map((i) => new THREE.Vector3(...this.galaxy.starPos(i)));
    this.trail.geometry.dispose();
    this.trail.geometry = new THREE.BufferGeometry().setFromPoints(pts.length > 1 ? pts : [new THREE.Vector3(), new THREE.Vector3()]);
  }

  refreshFlags() {
    const f = this.flags;
    f.fill(0);
    const st = this.state;
    if (st) {
      for (const k of Object.keys(st.visited)) f[+k] = 1;
      for (const k of st.waypoints) f[k] = 2;
    }
    if (this.route) for (const k of this.route) if (f[k] !== 2) f[k] = 3;
    this.points.geometry.attributes.aFlag.needsUpdate = true;
  }

  setRoute(route) {
    this.route = route;
    this.routeLine.geometry.dispose();
    const pts = (route || []).map((i) => new THREE.Vector3(...this.galaxy.starPos(i)));
    this.routeLine.geometry = new THREE.BufferGeometry().setFromPoints(pts.length > 1 ? pts : [new THREE.Vector3(), new THREE.Vector3()]);
    this.routeLine.visible = pts.length > 1;
    this.refreshFlags();
  }

  select(i, focus = false) {
    this.selected = i;
    this.sel.visible = i >= 0;
    if (i >= 0) {
      this.sel.position.set(...this.galaxy.starPos(i));
      if (focus) this.focusTarget.copy(this.sel.position);
    }
    this.onSelect && this.onSelect(i);
  }

  bindInput() {
    const el = document.getElementById('map-layer');
    let down = null, moved = 0, button = 0;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.target !== el) return;
      down = { x: e.clientX, y: e.clientY }; moved = 0; button = e.button;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      this.mouse = { x: e.clientX, y: e.clientY };
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      moved += Math.abs(dx) + Math.abs(dy);
      down = { x: e.clientX, y: e.clientY };
      if (button === 0) {
        this.sphTarget.th -= dx * 0.005;
        this.sphTarget.ph = Math.min(Math.PI - 0.05, Math.max(0.05, this.sphTarget.ph - dy * 0.005));
      } else {
        const s = this.sph.r * 0.0015;
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
        const fwd = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
        this.focusTarget.addScaledVector(right, -dx * s).addScaledVector(fwd, dy * s);
      }
    });
    el.addEventListener('pointerup', (e) => {
      if (down && moved < 5 && button === 0) {
        const i = this.pick(e.clientX, e.clientY);
        if (i >= 0) { this.select(i); this.onPickSound && this.onPickSound(); }
      }
      down = null;
    });
    el.addEventListener('dblclick', (e) => {
      const i = this.pick(e.clientX, e.clientY);
      if (i >= 0) this.select(i, true);
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.sphTarget.r = Math.min(4000, Math.max(8, this.sphTarget.r * Math.exp(e.deltaY * 0.0012)));
    }, { passive: false });
  }

  pick(x, y) {
    const g = this.galaxy;
    const v = new THREE.Vector3();
    let best = -1, bestD = 14 * 14;
    const w = innerWidth, h = innerHeight;
    const camPos = this.camera.position;
    let bestCam = Infinity;
    for (let i = 0; i < g.count; i++) {
      v.set(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]);
      v.project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      const d = (sx - x) ** 2 + (sy - y) ** 2;
      if (d < bestD) {
        const cd = camPos.distanceToSquared(new THREE.Vector3(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]));
        if (d < bestD * 0.5 || cd < bestCam) { bestD = d; best = i; bestCam = cd; }
      }
    }
    return best;
  }

  update(dt) {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    const k = 1 - Math.exp(-dt * 6);
    this.focus.lerp(this.focusTarget, k);
    this.sph.r += (this.sphTarget.r - this.sph.r) * k;
    this.sph.th += (this.sphTarget.th - this.sph.th) * k;
    this.sph.ph += (this.sphTarget.ph - this.sph.ph) * k;
    const { r, th, ph } = this.sph;
    this.camera.position.set(
      this.focus.x + r * Math.sin(ph) * Math.cos(th),
      this.focus.y + r * Math.cos(ph),
      this.focus.z + r * Math.sin(ph) * Math.sin(th),
    );
    this.camera.lookAt(this.focus);
    const s = Math.max(0.5, r * 0.012);
    this.here.scale.setScalar(s * (1 + 0.15 * Math.sin(this.time * 4)));
    this.here.quaternion.copy(this.camera.quaternion);
    this.sel.scale.setScalar(s);
    this.sel.quaternion.copy(this.camera.quaternion);
    this.sel.rotateZ(this.time);
    this.core.quaternion.copy(this.camera.quaternion);
  }

  screenPos(i) {
    const v = new THREE.Vector3(...this.galaxy.starPos(i)).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }
}
