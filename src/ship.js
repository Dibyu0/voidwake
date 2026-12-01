// The Voidwake: procedural ship model + flight model.
import * as THREE from 'three';
import { beamMaterial, glowMaterial } from './shaders/materials.js';

export const SHIP_SCALE = 0.03;

export function buildShipMesh() {
  const g = new THREE.Group();
  const hull = new THREE.MeshStandardMaterial({ color: 0xd9dde4, metalness: 0.55, roughness: 0.32 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23272f, metalness: 0.8, roughness: 0.4 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xff7a2a, metalness: 0.4, roughness: 0.4, emissive: new THREE.Color(0.25, 0.06, 0.0) });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0a1a28, metalness: 0.9, roughness: 0.05, emissive: new THREE.Color(0.05, 0.25, 0.4) });

  // Fuselage via lathe (axis = Y, then rotated to -Z forward)
  const prof = [
    [0.0, -0.55], [0.07, -0.5], [0.12, -0.35], [0.14, -0.1], [0.13, 0.2], [0.11, 0.42], [0.09, 0.5], [0.0, 0.5],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const fuse = new THREE.LatheGeometry(prof, 24);
  fuse.rotateX(Math.PI / 2); // y -> z; nose at -z
  fuse.scale(1, 0.62, 1);
  g.add(new THREE.Mesh(fuse, hull));

  // Canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  canopy.scale.set(0.8, 0.7, 2.2);
  canopy.position.set(0, 0.055, -0.2);
  g.add(canopy);

  // Wings (swept, extruded)
  const ws = new THREE.Shape();
  ws.moveTo(0, -0.05); ws.lineTo(0.55, 0.28); ws.lineTo(0.6, 0.38); ws.lineTo(0.5, 0.4); ws.lineTo(0, 0.36); ws.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(ws, { depth: 0.022, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 1 });
  wingGeo.rotateX(Math.PI / 2);
  wingGeo.translate(0.08, 0.0, 0.0);
  const wr = new THREE.Mesh(wingGeo, hull);
  wr.rotation.z = -0.08;
  const wl = wr.clone();
  wl.scale.x = -1;
  wl.rotation.z = 0.08;
  g.add(wr, wl);
  // accent stripes on wings
  const stripeGeo = new THREE.BoxGeometry(0.35, 0.026, 0.03);
  const s1 = new THREE.Mesh(stripeGeo, accent); s1.position.set(0.35, 0.0, 0.28); s1.rotation.y = -0.5;
  const s2 = s1.clone(); s2.position.x = -0.35; s2.rotation.y = 0.5;
  g.add(s1, s2);
  // Vertical fins
  const fs = new THREE.Shape();
  fs.moveTo(0, 0); fs.lineTo(0.18, 0.2); fs.lineTo(0.24, 0.2); fs.lineTo(0.2, 0); fs.closePath();
  const finGeo = new THREE.ExtrudeGeometry(fs, { depth: 0.012, bevelEnabled: false });
  finGeo.rotateY(-Math.PI / 2);
  const fin1 = new THREE.Mesh(finGeo, dark); fin1.position.set(0.16, 0.03, 0.22); fin1.rotation.z = -0.35;
  const fin2 = new THREE.Mesh(finGeo, dark); fin2.position.set(-0.15, 0.03, 0.22); fin2.rotation.z = 0.35;
  g.add(fin1, fin2);

  // Engines
  const engGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.28, 16);
  engGeo.rotateX(Math.PI / 2);
  const engines = [];
  const flames = [];
  const glows = [];
  for (const x of [-0.17, 0.17]) {
    const e = new THREE.Mesh(engGeo, dark);
    e.position.set(x, -0.01, 0.42);
    g.add(e);
    const ringM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.4, 3.0) });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 20), ringM);
    ring.position.set(x, -0.01, 0.565);
    g.add(ring);
    const len = 1;
    const cone = new THREE.ConeGeometry(0.045, len, 16, 1, true);
    cone.translate(0, len / 2, 0);
    cone.rotateX(Math.PI / 2); // apex trails behind (+z), base at nozzle
    const fm = beamMaterial(new THREE.Color(0.35, 0.6, 1.0), 2.5);
    const flame = new THREE.Mesh(cone, fm);
    flame.position.set(x, -0.01, 0.57);
    g.add(flame);
    flames.push(flame);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMaterial(new THREE.Color(0.4, 0.65, 1.0), 1.5, 2.2));
    glow.position.set(x, -0.01, 0.59);
    glow.scale.setScalar(0.12);
    g.add(glow);
    glows.push(glow);
    engines.push(e);
  }
  // nav lights
  const red = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.1) }));
  red.position.set(-0.66, 0.0, 0.38);
  const green = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 4, 0.4) }));
  green.position.set(0.66, 0.0, 0.38);
  g.add(red, green);

  // headlight for close-up exploration in shadow
  const spot = new THREE.SpotLight(0xcfe6ff, 0, 0, 0.5, 0.6, 0);
  spot.position.set(0, 0, -0.5);
  spot.target.position.set(0, 0, -5);
  g.add(spot, spot.target);

  g.scale.setScalar(SHIP_SCALE);
  g.userData = { flames, glows, nav: [red, green], spot };
  return g;
}

export class Ship {
  constructor() {
    this.mesh = buildShipMesh();
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.ang = new THREE.Vector3();
    this.throttle = 0;
    this.speed = 0;
    this.boost = false;
    this.engineMul = 1;
    this.time = 0;
  }

  forward(out = new THREE.Vector3()) { return out.set(0, 0, -1).applyQuaternion(this.quat); }
  up(out = new THREE.Vector3()) { return out.set(0, 1, 0).applyQuaternion(this.quat); }

  update(dt, ctl, vmax) {
    this.time += dt;
    // angular
    const resp = 1 - Math.exp(-dt * 5);
    this.ang.x += (ctl.pitch * 1.3 - this.ang.x) * resp;
    this.ang.y += (ctl.yaw * 1.3 - this.ang.y) * resp;
    this.ang.z += (ctl.roll * 2.2 - this.ang.z) * resp;
    const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.ang.x * dt, this.ang.y * dt, this.ang.z * dt, 'XYZ'));
    this.quat.multiply(dq).normalize();
    // linear
    const boostMul = this.boost ? 3.2 : 1;
    const target = this.throttle * vmax * boostMul * this.engineMul;
    const f = this.forward();
    const k = 1 - Math.exp(-dt * (target > this.speed ? 1.6 : 3.0));
    this.speed += (target - this.speed) * k;
    const desired = f.multiplyScalar(this.speed);
    this.vel.lerp(desired, 1 - Math.exp(-dt * 4));
    this.pos.addScaledVector(this.vel, dt);
    // visuals
    const ud = this.mesh.userData;
    const thr = Math.max(this.throttle, 0.04) * (this.boost ? 1.8 : 1);
    for (const fl of ud.flames) {
      fl.scale.set(1, 1, 0.15 + thr * 0.9 * (0.9 + Math.random() * 0.2));
      fl.material.uniforms.uTime.value = this.time;
      fl.material.uniforms.uIntensity.value = 1.2 + thr * 2.5;
    }
    for (const gl of ud.glows) {
      gl.scale.setScalar(0.08 + thr * 0.1);
      gl.material.uniforms.uIntensity.value = 0.8 + thr * 1.6;
    }
    const blink = Math.sin(this.time * 3) > 0.85;
    ud.nav.forEach((n) => (n.visible = blink));
    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.copy(this.quat);
  }
}
