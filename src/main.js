// VOIDWAKE — main game orchestrator
import * as THREE from 'three';
import { Galaxy, STAR_CLASSES, STORY } from './galaxy.js';
import { generateSystem, ANOMALY_INFO } from './systemgen.js';
import { SystemView } from './system.js';
import { Ship, SHIP_SCALE } from './ship.js';
import { createPost } from './post.js';
import { skyMaterial, skyStarMaterial, tunnelMaterial, dustMaterial, GLOBAL_UNIFORMS } from './shaders/materials.js';
import { GalaxyMap } from './map.js';
import { AudioEngine } from './audio.js';
import { RNG, hash32, hashString, makeName } from './rng.js';
import * as UI from './ui.js';

const $ = (id) => document.getElementById(id);
const SAVE_KEY = 'voidwake-save-v1';
const fmt = UI.fmt;

/* ======================= renderer ======================= */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
const PR = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(PR);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.0006, 2e7);
scene.add(camera);
const post = createPost(renderer, scene, camera);
post.setSize(innerWidth, innerHeight);

const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), skyMaterial());
sky.frustumCulled = false;
sky.renderOrder = -100;
scene.add(sky);
let skyStars = null;

const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true), tunnelMaterial());
tunnel.frustumCulled = false;
tunnel.renderOrder = -90;
tunnel.visible = false;
tunnel.scale.set(3, 300, 3);
scene.add(tunnel);

const dustGeo = new THREE.BufferGeometry();
{
  const n = 1200, arr = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) arr[i] = Math.random() * 0.6;
  dustGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
}
const dust = new THREE.Points(dustGeo, dustMaterial());
dust.frustumCulled = false;
dust.material.uniforms.uPR.value = PR;
scene.add(dust);

const ship = new Ship();
scene.add(ship.mesh);
const audio = new AudioEngine();

/* ======================= state ======================= */
let S = null; // persistent save
let galaxy = null, sysData = null, sysView = null, map = null;
const G = {
  mode: 'title', target: null, autopilot: false, scan: 0, heat: 0, charge: null, warp: null,
  view: 'chase', photo: { th: 0.6, ph: 1.2, r: 0.12 }, hudHidden: false, time: 0, titleT: 0,
  camQuat: new THREE.Quaternion(), showcase: null, lastSave: 0, songT: 0, pulseT: 0, hum: 0,
  occl: 0, starScanned: false, orbits: true, light: false, prevMode: 'flight', tutorialShown: -1,
};
const keys = {};
const mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: false };

function newState(seedStr) {
  return {
    v: 1, seedStr, seed: hashString(seedStr), cycle: 0, current: -1, visited: {}, scanned: {}, data: 0,
    upg: { jump: 0, fuel: 0, engine: 0, scanner: 0, shield: 0 }, fuel: 100, hull: 100, fragments: 0,
    waypoints: [], history: [], route: null,
    stats: { jumps: 0, ly: 0, scans: 0, life: 0, anomalies: 0, systems: 0 }, discoveries: [], tutorial: 0,
  };
}
function save() {
  if (!S) return;
  S.route = map && map.route ? map.route : null;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* storage full */ }
}
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.v === 1) return s; } catch (e) { /* corrupt */ }
  return null;
}
const jumpRange = () => 32 + S.upg.jump * 14;
const fuelMax = () => 100 + S.upg.fuel * 40;
const scanRange = () => 1800 * (1 + 0.8 * S.upg.scanner);
const scanTime = () => 2.4 / (1 + 0.5 * S.upg.scanner);
const heatRes = () => 1 + 0.5 * S.upg.shield;
const jumpCost = (d) => 5 + d * 0.55;
const galaxySeed = () => hash32(S.seed, S.cycle, 4242);
const skey = (id) => `${S.cycle}:${S.current}:${id}`;
const isScanned = (b) => !!S.scanned[skey(b.id)];

function randomSeedString() {
  const r = new RNG((Math.random() * 4294967296) >>> 0);
  return makeName(r).toUpperCase().replace(/\s+/g, '-') + '-' + r.int(10, 99);
}

/* ======================= galaxy / systems ======================= */
function loadGalaxy() {
  galaxy = new Galaxy(galaxySeed(), S.cycle);
  if (!map) {
    map = new GalaxyMap(renderer, galaxy);
    map.onSelect = updateMapPanel;
    map.onPickSound = () => audio.select();
  } else map.setGalaxy(galaxy);
  map.setRoute(S.route || null);
  if (skyStars) { skyStars.geometry.dispose(); scene.remove(skyStars); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(galaxy.pos, 3));
  const col = new Float32Array(galaxy.count * 3), lum = new Float32Array(galaxy.count);
  for (let i = 0; i < galaxy.count; i++) {
    const c = STAR_CLASSES[galaxy.cls[i]];
    col.set(c.color, i * 3);
    lum[i] = c.id === 9 ? 0 : c.lum * (c.id === 7 ? 0.3 : 1);
  }
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aLum', new THREE.BufferAttribute(lum, 1));
  skyStars = new THREE.Points(geo, skyStarMaterial());
  skyStars.material.uniforms.uPR.value = PR;
  skyStars.frustumCulled = false;
  skyStars.renderOrder = -99;
  scene.add(skyStars);
  const su = sky.material.uniforms;
  su.uR.value = galaxy.radius; su.uArms.value = galaxy.arms; su.uTwist.value = galaxy.twist;
  su.uThick.value = galaxy.thickness; su.uBulge.value = galaxy.bulge; su.uTint.value.setRGB(...galaxy.tint);
  const rng = new RNG(hash32(galaxy.seed, 55));
  for (let i = 0; i < 6; i++) {
    const v = new THREE.Vector3(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
    su.uGal.value[i].set(v.x, v.y, v.z, rng.range(0.006, 0.02));
    su.uGalCol.value[i].setHSL(rng.range(0.05, 0.65), rng.range(0.2, 0.5), 0.5).multiplyScalar(rng.range(0.4, 0.9));
  }
}

const NEB_PALETTES = [
  [[0.7, 0.15, 0.6], [0.1, 0.4, 0.9]], [[0.9, 0.35, 0.1], [0.5, 0.05, 0.3]], [[0.1, 0.7, 0.6], [0.1, 0.2, 0.8]],
  [[0.85, 0.2, 0.25], [0.2, 0.1, 0.6]], [[0.3, 0.8, 0.3], [0.05, 0.3, 0.5]], [[0.9, 0.7, 0.3], [0.6, 0.2, 0.7]],
];

function enterSystem(index, how = 'arrive') {
  if (sysView) sysView.dispose();
  sysData = generateSystem(galaxy, index);
  if (S.waypoints.includes(index) && !sysData.anomalies.some((a) => a.kind === 'monolith')) {
    const r = sysData.extent * 0.35;
    sysData.anomalies.push({ id: 'aw', kind: 'monolith', pos: [r * 0.7, r * 0.05, -r * 0.7], seed: 42 });
  }
  sysView = new SystemView(sysData);
  sysView.orbitLines.visible = G.orbits;
  scene.add(sysView.root);
  S.current = index;
  G.starScanned = isScanned(sysView.bodies[0]);
  // sky for this location
  const p = galaxy.starPos(index);
  sky.material.uniforms.uShip.value.set(...p);
  skyStars.material.uniforms.uShip.value.set(...p);
  const nrng = new RNG(hash32(galaxy.seed, Math.floor(p[0] / 110), Math.floor(p[1] / 110), Math.floor(p[2] / 110)));
  const su = sky.material.uniforms;
  su.uNeb.value = Math.pow(nrng.next(), 1.4) * 1.1 + 0.08;
  const pal = nrng.pick(NEB_PALETTES);
  su.uNebA.value.setRGB(...pal[0]); su.uNebB.value.setRGB(...pal[1]);
  su.uNebSeed.value.set(nrng.range(-50, 50), nrng.range(-50, 50), nrng.range(-50, 50));
  // time offset so worlds are spread around their orbits
  sysView.update(new RNG(hash32(index, 3)).range(0, 5000));
  // place the ship
  const st = sysData.star;
  const srng = new RNG(hash32(galaxy.seed, index, 99));
  ship.vel.set(0, 0, 0); ship.speed = 0; ship.throttle = 0; ship.ang.set(0, 0, 0);
  G.showcase = pickShowcase();
  if (how === 'spawn' && G.showcase) {
    const b = G.showcase;
    const toStar = b.pos.clone().negate().normalize();
    const side = new THREE.Vector3().crossVectors(toStar, new THREE.Vector3(0, 1, 0)).normalize();
    const dir = toStar.clone().multiplyScalar(0.55).add(side.multiplyScalar(0.85)).add(new THREE.Vector3(0, 0.18, 0)).normalize();
    const d = arrivalDist(b) * 1.6;
    ship.pos.copy(b.pos).addScaledVector(dir, d);
    lookShipAt(b.pos.clone().addScaledVector(side, -b.radius * 0.6));
  } else {
    const a = srng.range(0, Math.PI * 2);
    const dist = st.cls === 9 ? st.radius * (index === 0 ? 45 : 30) : st.radius * 9 + 120;
    ship.pos.set(Math.cos(a) * dist, dist * srng.range(0.05, 0.2), Math.sin(a) * dist);
    const look = new THREE.Vector3().subVectors(new THREE.Vector3(), ship.pos).normalize();
    const side = new THREE.Vector3().crossVectors(look, new THREE.Vector3(0, 1, 0)).normalize();
    lookShipAt(ship.pos.clone().add(look.multiplyScalar(dist)).addScaledVector(side, dist * 0.35));
  }
  G.camQuat.copy(ship.quat);
  ship.update(0, { pitch: 0, yaw: 0, roll: 0 }, 0);
  // bookkeeping
  const first = !S.visited[index];
  S.visited[index] = 1;
  if (S.history[S.history.length - 1] !== index) S.history.push(index);
  if (S.history.length > 500) S.history.shift();
  if (first) S.stats.systems++;
  if (map && map.route) {
    const k = map.route.indexOf(index);
    if (k >= 0) map.setRoute(k >= map.route.length - 1 ? null : map.route.slice(k));
  }
  G.target = null; G.autopilot = false; G.scan = 0; G.heat = Math.min(G.heat, 40);
  for (const el of labelEls.values()) el.remove();
  labelEls.clear();
  audio.setSystem(hash32(galaxy.seed, index) % 997, st.cls === 9 ? 'blackhole' : st.cls === 8 ? 'pulsar' : 'calm');
  save();
  return first;
}

function lookShipAt(p) {
  const m = new THREE.Matrix4().lookAt(ship.pos, p, new THREE.Vector3(0, 1, 0));
  ship.quat.setFromRotationMatrix(m);
}

function pickShowcase() {
  let best = null, bestScore = -1;
  for (const b of sysView.bodies) {
    if (b.kind !== 'planet') continue;
    const d = b.data;
    const score = (d.type === 'terran' ? 9 : d.type === 'ocean' ? 7 : d.type === 'crystal' ? 8 : d.type === 'gas' ? 5 : 2) + (d.rings ? 6 : 0) + (d.life ? 2 : 0) + d.moons.length * 0.3;
    if (score > bestScore) { bestScore = score; best = b; }
  }
  return best;
}

function arrivalDist(b) {
  switch (b.kind) {
    case 'planet': case 'moon': return Math.max(b.radius * 3.2, b.data.rings ? b.data.rings.outer * 1.35 : 0);
    case 'star': return b.radius * (sysData.star.cls === 9 && b.id === 'star' ? 9 : 4);
    case 'belt': return 4;
    case 'anomaly': return b.anomaly === 'leviathan' ? 60 : b.anomaly === 'wormhole' ? 25 : b.anomaly === 'dyson' ? 8 : b.radius * 4 + 2;
    default: return b.radius * 3;
  }
}

/* ======================= input ======================= */
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true; });
document.addEventListener('mouseleave', () => (mouse.inside = false));
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (e.code === 'Tab') e.preventDefault();
  const fresh = !keys[e.code];
  keys[e.code] = true;
  if (!fresh) return;
  onKey(e.code);
});
addEventListener('wheel', (e) => {
  if (G.mode === 'flight' && !UI.modalOpen()) {
    ship.throttle = Math.min(1, Math.max(0, ship.throttle - Math.sign(e.deltaY) * 0.08));
    if (G.autopilot) { G.autopilot = false; UI.toast('Autopilot disengaged'); }
  } else if (G.mode === 'photo') {
    G.photo.r = Math.min(3, Math.max(0.04, G.photo.r * Math.exp(e.deltaY * 0.001)));
  }
}, { passive: true });
let photoDrag = null;
canvas.addEventListener('pointerdown', (e) => { if (G.mode === 'photo') photoDrag = { x: e.clientX, y: e.clientY }; });
addEventListener('pointerup', () => (photoDrag = null));
addEventListener('pointermove', (e) => {
  if (photoDrag) {
    G.photo.th -= (e.clientX - photoDrag.x) * 0.006;
    G.photo.ph = Math.min(3.1, Math.max(0.05, G.photo.ph - (e.clientY - photoDrag.y) * 0.006));
    photoDrag = { x: e.clientX, y: e.clientY };
  }
});
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') UI.closeModal(); });

function onKey(code) {
  if (G.mode === 'title' || G.mode === 'ending' || UI.fragmentOpen()) return;
  if (code === 'Escape') {
    if (UI.modalOpen()) return UI.closeModal();
    if (G.mode === 'map') return closeMap();
    if (G.mode === 'photo') return togglePhoto();
    return openPause();
  }
  if (UI.modalOpen()) {
    const m = UI.currentModal();
    if ((code === 'KeyC' && m === 'codex') || (code === 'KeyU' && m === 'upgrades') || (code === 'KeyH' && m === 'help')) UI.closeModal();
    return;
  }
  if (code === 'KeyM') { if (G.mode === 'map') closeMap(); else if (G.mode === 'flight') openMap(); return; }
  if (G.mode === 'map') {
    if (code === 'KeyJ') mapJump();
    return;
  }
  if (code === 'KeyP') return togglePhoto();
  if (G.mode !== 'flight') return;
  switch (code) {
    case 'KeyT': targetAhead(); break;
    case 'Tab': cycleTarget(); break;
    case 'KeyG': toggleAutopilot(); break;
    case 'KeyJ': flightJump(); break;
    case 'KeyX': ship.throttle = 0; G.autopilot = false; break;
    case 'KeyV': G.view = G.view === 'chase' ? 'cockpit' : 'chase'; audio.blip(); break;
    case 'KeyC': openCodex(); break;
    case 'KeyU': openUpgrades(); break;
    case 'KeyH': UI.openModal('help', UI.helpHTML(), bindClose); break;
    case 'KeyO': G.orbits = !G.orbits; sysView.orbitLines.visible = G.orbits; audio.blip(); break;
    case 'KeyL': G.light = !G.light; ship.mesh.userData.spot.intensity = G.light ? 6 : 0; audio.blip(); break;
    case 'KeyK': G.hudHidden = !G.hudHidden; $('hud').classList.toggle('hidden', G.hudHidden); break;
  }
}

function bindClose(box) {
  box.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => UI.closeModal()));
}
function openCodex(tab = 'disc') {
  UI.openModal('codex', UI.codexHTML(S, tab, STORY), (box) => {
    bindClose(box);
    box.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => openCodex(b.dataset.tab)));
  });
}
function openUpgrades() {
  UI.openModal('upgrades', UI.upgradesHTML(S), (box) => {
    bindClose(box);
    box.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.buy;
      const cost = UI.UPG_COST[S.upg[k]];
      if (S.upg[k] >= 5 || S.data < cost) return audio.deny();
      S.data -= cost; S.upg[k]++;
      if (k === 'fuel') S.fuel += 40;
      audio.chime();
      UI.toast(`${UI.UPGRADES.find((u) => u.key === k).name} upgraded`, 'good');
      save();
      openUpgrades();
    }));
  });
}
function openPause() {
  UI.openModal('pause', UI.pauseHTML(audio.master ? audio.master.gain.value : 0.8), (box) => {
    box.querySelector('[data-vol]').oninput = (e) => audio.setVolume(+e.target.value);
    box.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'resume') UI.closeModal();
      if (a === 'help') UI.openModal('help', UI.helpHTML(), bindClose);
      if (a === 'codex') openCodex();
      if (a === 'upgrades') openUpgrades();
      if (a === 'title') { save(); location.reload(); }
    }));
  });
}

function togglePhoto() {
  if (G.mode === 'photo') {
    G.mode = 'flight';
    $('photo-hint').classList.add('hidden');
    $('hud').classList.toggle('hidden', G.hudHidden);
  } else if (G.mode === 'flight') {
    G.mode = 'photo';
    G.photo = { th: Math.random() * 6, ph: 1.25, r: 0.12 };
    $('photo-hint').classList.remove('hidden');
    $('hud').classList.add('hidden');
  }
}

/* ======================= targeting ======================= */
function visibleBody(b) {
  if (b.kind === 'moon') return b.pos.distanceTo(ship.pos) < 900 || isScanned(b);
  if (b.kind === 'belt') return b.pos.distanceTo(ship.pos) < 3000;
  if (b.kind === 'anomaly') return G.starScanned || isScanned(b) || b.pos.distanceTo(ship.pos) < 12000;
  return true;
}
function setTarget(b) {
  if (G.target !== b) { G.target = b; G.scan = 0; audio.select(); }
}
function targetAhead() {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  let best = null, bestA = 0.25;
  for (const b of sysView.bodies) {
    if (!visibleBody(b)) continue;
    const to = b.pos.clone().sub(camera.position);
    const d = to.length();
    const ang = Math.acos(Math.min(1, to.dot(f) / d)) - Math.atan(b.radius / d);
    if (ang < bestA) { bestA = ang; best = b; }
  }
  if (best) setTarget(best); else audio.deny();
}
function cycleTarget() {
  const list = sysView.bodies.filter(visibleBody).sort((a, b) => a.pos.distanceTo(ship.pos) - b.pos.distanceTo(ship.pos));
  if (!list.length) return;
  const i = list.indexOf(G.target);
  setTarget(list[(i + 1) % list.length]);
}
function toggleAutopilot() {
  if (!G.target) { UI.toast('No target — press <kbd>T</kbd> to target what is ahead', 'warn'); return audio.deny(); }
  G.autopilot = !G.autopilot;
  audio.blip();
  UI.toast(G.autopilot ? `Autopilot engaged → ${G.target.name}` : 'Autopilot disengaged');
  if (G.autopilot && S.tutorial <= 1) advanceTutorial(2);
}

/* ======================= tutorial ======================= */
const TUTORIAL = [
  'Move the mouse away from the centre to steer · <kbd>W</kbd> to throttle up',
  'Press <kbd>T</kbd> to target what is ahead, then <kbd>G</kbd> to engage autopilot',
  'Hold <kbd>F</kbd> to scan your target and earn Data',
  'Press <kbd>M</kbd> to open the galaxy map and choose your next star',
  'Scoop fuel near main-sequence stars · spend Data on upgrades with <kbd>U</kbd>',
];
function advanceTutorial(n) {
  if (S.tutorial >= n) return;
  S.tutorial = n;
}
function updateTutorial() {
  let el = $('tutorial');
  if (!el) {
    el = document.createElement('div');
    el.id = 'tutorial';
    el.style.cssText = 'position:absolute;top:92px;left:50%;transform:translateX(-50%);font-size:15px;letter-spacing:.08em;color:#dff6ff;text-shadow:0 0 8px #000;padding:8px 18px;border:1px solid rgba(143,233,255,.25);background:rgba(6,16,30,.45);border-radius:3px;transition:opacity .5s';
    $('hud').appendChild(el);
  }
  if (S.tutorial >= TUTORIAL.length) { el.style.opacity = 0; return; }
  if (G.tutorialShown !== S.tutorial) { el.innerHTML = TUTORIAL[S.tutorial]; G.tutorialShown = S.tutorial; }
  el.style.opacity = 1;
  if (S.tutorial === 0 && ship.throttle > 0.25) advanceTutorial(1);
  if (S.tutorial === 4) { G.tutT = (G.tutT || G.time); if (G.time - G.tutT > 15) advanceTutorial(5); }
}

/* ======================= scanning & discoveries ======================= */
function completeScan(b) {
  S.scanned[skey(b.id)] = 1;
  G.scan = 0;
  audio.scanStop();
  audio.chime();
  S.data += b.value;
  S.stats.scans++;
  const d = b.data;
  let html = `<div class="d-k">${b.kind === 'anomaly' ? 'ANOMALY CATALOGUED' : 'FIRST DISCOVERY'}</div><div class="d-name">${b.name}</div><div class="d-type">${b.label}</div>`;
  let rec = { name: b.name, type: b.label, sys: sysData.name, value: b.value };
  if (b.kind === 'planet' || b.kind === 'moon') {
    html += `<div class="t-row"><span>SURFACE TEMP</span><span>${fmt(d.temp)} K</span></div>
      <div class="t-row"><span>GRAVITY</span><span>${d.gravity} g</span></div>
      <div class="t-row"><span>ATMOSPHERE</span><span>${d.atmosphere}</span></div>
      <div class="t-row"><span>CLIMATE</span><span>${d.climate}</span></div>
      ${d.rings ? '<div class="t-row"><span>RINGS</span><span>Present</span></div>' : ''}
      ${d.moons && d.moons.length ? `<div class="t-row"><span>MOONS</span><span>${d.moons.length}</span></div>` : ''}`;
    if (d.life) { html += `<div class="d-desc d-life">◈ Life detected: ${d.life}.</div>`; S.stats.life++; rec.life = true; }
    if (d.civ) { html += `<div class="d-desc d-civ">◈ ${d.civ}</div>`; rec.civ = true; }
  } else if (b.kind === 'star') {
    const st = d;
    html += `<div class="t-row"><span>CLASS</span><span>${st.label || ''}</span></div>
      ${st.temp ? `<div class="t-row"><span>TEMPERATURE</span><span>${fmt(st.temp)} K</span></div>` : ''}
      <div class="t-row"><span>PLANETS</span><span>${sysData.planets.length}</span></div>
      <div class="t-row"><span>SIGNALS</span><span>${sysData.anomalies.length}</span></div>`;
    if (b.id === 'star') {
      G.starScanned = true;
      if (sysData.anomalies.length) UI.toast(`Stellar survey: <b>${sysData.anomalies.length}</b> unknown signal${sysData.anomalies.length > 1 ? 's' : ''} detected in this system`, 'myst', 6000);
    }
  } else if (b.kind === 'anomaly') {
    S.stats.anomalies++;
    html += `<div class="d-desc">${ANOMALY_INFO[b.anomaly].desc}</div>`;
  } else if (b.kind === 'belt') {
    html += `<div class="d-desc">Thousands of tumbling rocks rich in iron, nickel and water ice.</div>`;
  }
  html += `<div class="d-val">+${fmt(b.value)} DATA</div>`;
  UI.showDiscovery(html);
  S.discoveries.push(rec);
  if (S.discoveries.length > 1500) S.discoveries.shift();
  // special effects
  if (b.kind === 'anomaly') {
    switch (b.anomaly) {
      case 'monolith': setTimeout(revealFragment, 1200); break;
      case 'derelict':
        S.fuel = Math.min(fuelMax(), S.fuel + fuelMax() * 0.6); S.hull = Math.min(100, S.hull + 35);
        UI.toast('Salvaged antimatter and hull plating from the wreck', 'good', 6000); break;
      case 'beacon': addWaypoint(); break;
      case 'leviathan': audio.song(); setTimeout(() => audio.song(), 1800); UI.toast('They are singing.', 'myst', 6000); break;
      case 'wormhole': UI.toast('Bridge stable. Fly into the throat to traverse.', 'myst', 6000); break;
      case 'dyson': UI.toast('The lattice hums with dormant power. Its builders are long gone.', 'myst', 6000); break;
    }
  }
  // full survey bonus
  const all = sysView.bodies.filter((x) => x.kind !== 'belt');
  if (all.every(isScanned) && !S.scanned[skey('survey')]) {
    S.scanned[skey('survey')] = 1;
    const bonus = 300 + all.length * 60;
    S.data += bonus;
    setTimeout(() => { UI.toast(`System fully surveyed · +${fmt(bonus)} DATA bonus`, 'good', 6000); audio.revelation(); }, 1500);
  }
  if (S.tutorial === 2) advanceTutorial(3);
  save();
}

function revealFragment() {
  if (S.fragments >= STORY.length) {
    UI.toast('The monolith shows you only one word, over and over: <b>FOLLOW</b>.', 'myst', 7000);
    return;
  }
  const f = STORY[S.fragments];
  S.fragments++;
  audio.revelation();
  UI.showFragment(f.title, f.text, () => { if (S.fragments === 3) UI.toast('Beacons lead to monoliths. The core is calling.', 'myst', 6000); });
  save();
}

function addWaypoint() {
  const cur = new THREE.Vector3(...galaxy.starPos(S.current));
  const rc = cur.length();
  const dirCore = cur.clone().negate().normalize();
  const want = cur.clone().addScaledVector(dirCore, Math.min(180, Math.max(40, rc - 60)));
  let cands = galaxy.within(want.x, want.y, want.z, 45).filter((i) => i !== 0 && !S.visited[i] && !S.waypoints.includes(i) && galaxy.cls[i] <= 6);
  if (!cands.length) cands = galaxy.within(want.x, want.y, want.z, 90).filter((i) => i !== 0 && !S.visited[i]);
  if (!cands.length) return;
  cands.sort((a, b) => new THREE.Vector3(...galaxy.starPos(a)).distanceTo(want) - new THREE.Vector3(...galaxy.starPos(b)).distanceTo(want));
  const w = cands[0];
  S.waypoints.push(w);
  if (map) map.refreshFlags();
  UI.toast(`Beacon decoded · waypoint marked: <b>${galaxy.starName(w)}</b> (${galaxy.dist(S.current, w).toFixed(0)} ly). Check the galaxy map.`, 'myst', 8000);
}

/* ======================= map & jumps ======================= */
function openMap() {
  G.mode = 'map';
  $('hud').classList.add('hidden');
  $('map-layer').classList.remove('hidden');
  map.open(S.current, jumpRange(), S);
  $('m-gal').textContent = galaxy.name + (S.cycle ? ` · CYCLE ${S.cycle + 1}` : '');
  const coreD = galaxy.dist(S.current, 0);
  $('m-galsub').textContent = `${fmt(galaxy.count)} charted stars · ${fmt(Object.keys(S.visited).length)} visited · ${coreD.toFixed(0)} ly to the core`;
  updateMapPanel(map.selected);
  updateRouteInfo();
  audio.blip();
  if (S.tutorial === 3) advanceTutorial(4);
}
function closeMap() {
  G.mode = 'flight';
  $('map-layer').classList.add('hidden');
  $('hud').classList.toggle('hidden', G.hudHidden);
  audio.blip();
}
function updateMapPanel(i) {
  if (i == null || i < 0) { $('mp-info').classList.add('hidden'); $('mp-none').classList.remove('hidden'); return; }
  $('mp-info').classList.remove('hidden'); $('mp-none').classList.add('hidden');
  const c = STAR_CLASSES[galaxy.cls[i]];
  const d = galaxy.dist(S.current, i);
  $('mp-name').textContent = galaxy.starName(i);
  $('mp-class').textContent = i === 0 ? 'Supermassive Black Hole · The Hum originates here' : `${c.name} · Class ${c.label}`;
  $('mp-dist').textContent = `${d.toFixed(1)} ly`;
  const cost = jumpCost(d);
  $('mp-cost').textContent = i === S.current ? '—' : `${cost.toFixed(1)} / ${S.fuel.toFixed(0)}`;
  $('mp-status').textContent = i === S.current ? 'You are here' : S.waypoints.includes(i) ? 'Beacon waypoint' : S.visited[i] ? 'Visited' : 'Unexplored';
  $('mp-core').textContent = `${galaxy.dist(i, 0).toFixed(0)} ly`;
  const inRange = d <= jumpRange() && i !== S.current;
  $('mp-jump').disabled = !inRange || S.fuel < cost;
  $('mp-msg').textContent = i === S.current ? '' : !inRange ? 'Beyond jump range — plot a route.' : S.fuel < cost ? 'Insufficient fuel — scoop at a star.' : 'Ready to jump.';
}
function updateRouteInfo() {
  const r = map.route;
  if (!r || r.length < 2) { $('mp-routeinfo').textContent = ''; return; }
  let ly = 0;
  for (let k = 1; k < r.length; k++) ly += galaxy.dist(r[k - 1], r[k]);
  $('mp-routeinfo').innerHTML = `Route: <b style="color:#ffd34d">${r.length - 1} jumps</b> · ${ly.toFixed(0)} ly · est. fuel ${(ly * 0.55 + (r.length - 1) * 5).toFixed(0)}. Press <kbd>J</kbd> in flight to jump to the next star.`;
}
function plotRouteTo(dest) {
  if (dest === S.current) return;
  $('mp-msg').textContent = 'Plotting…';
  setTimeout(() => {
    const r = galaxy.plotRoute(S.current, dest, jumpRange(), 90000);
    if (!r) { $('mp-msg').textContent = 'No route found within jump range. Upgrade your drive.'; audio.deny(); return; }
    map.setRoute(r);
    map.select(dest);
    updateRouteInfo();
    audio.select();
    $('mp-msg').textContent = `Route plotted: ${r.length - 1} jumps.`;
    save();
  }, 30);
}
$('mp-route').onclick = () => plotRouteTo(map.selected);
$('mp-core-btn').onclick = () => { map.select(0, true); plotRouteTo(0); };
$('mp-near').onclick = () => {
  const n = galaxy.neighbors(S.current, jumpRange()).filter((i) => !S.visited[i]).sort((a, b) => galaxy.dist(S.current, a) - galaxy.dist(S.current, b));
  if (n.length) { map.select(n[0], true); audio.select(); } else audio.deny();
};
$('mp-home').onclick = () => { map.focusTarget.set(...galaxy.starPos(S.current)); map.sphTarget.r = 200; };
$('mp-jump').onclick = () => mapJump();
$('mp-close').onclick = () => closeMap();

function mapJump() {
  const i = map.selected;
  if (i < 0 || i === S.current) return audio.deny();
  if (requestJump(i)) closeMap();
}
function flightJump() {
  let dest = -1;
  if (map.selected >= 0 && map.selected !== S.current && galaxy.dist(S.current, map.selected) <= jumpRange()) dest = map.selected;
  else if (map.route && map.route.length > 1 && map.route[0] === S.current) dest = map.route[1];
  if (dest < 0) { UI.toast('No destination — open the galaxy map with <kbd>M</kbd>', 'warn'); return audio.deny(); }
  requestJump(dest);
}
function requestJump(dest) {
  if (G.charge || G.warp) return false;
  const d = galaxy.dist(S.current, dest);
  if (d > jumpRange()) { UI.toast('Destination beyond jump range', 'warn'); audio.deny(); return false; }
  const cost = jumpCost(d);
  let emergency = false;
  if (S.fuel < cost) {
    const canScoop = sysView.bodies.some((b) => b.scoop);
    if (canScoop) { UI.toast('Insufficient fuel — fly close to the star to scoop', 'warn'); audio.deny(); return false; }
    emergency = true;
  }
  G.charge = { t: 3.2, dest, cost, d, emergency };
  G.autopilot = false;
  audio.jumpCharge(3.2);
  $('charge').classList.remove('hidden');
  $('charge-d').textContent = `→ ${galaxy.starName(dest).toUpperCase()} · ${d.toFixed(1)} LY`;
  if (emergency) UI.toast('EMERGENCY JUMP — drive will burn hull plating for energy', 'warn', 5000);
  return true;
}

function startWarp(dest, kind = 'jump') {
  G.mode = 'warp';
  G.warp = { t: 0, dur: kind === 'jump' ? 6.5 : 8, dest, kind, switched: false, first: false };
  G.charge = null;
  $('charge').classList.add('hidden');
  const tu = tunnel.material.uniforms;
  if (kind === 'worm') { tu.uColA.value.setRGB(0.2, 1.0, 0.8); tu.uColB.value.setRGB(0.3, 0.4, 1.0); }
  else if (kind === 'bh') { tu.uColA.value.setRGB(1.0, 0.45, 0.15); tu.uColB.value.setRGB(0.8, 0.1, 0.3); }
  else { tu.uColA.value.setRGB(0.3, 0.55, 1.0); tu.uColB.value.setRGB(0.85, 0.4, 1.0); }
  audio.warp(G.warp.dur);
  audio.mood = 'warp';
  G.target = null;
  G.autopilot = false;
}

function updateWarp(dt) {
  const w = G.warp;
  w.t += dt;
  const T = w.t, D = w.dur;
  const inten = Math.min(1, T / 1.0) * Math.min(1, Math.max(0, (D - T) / 1.2));
  const tu = tunnel.material.uniforms;
  tu.uWarp.value = inten;
  tu.uTime.value += dt * (0.6 + inten * 1.6);
  tunnel.visible = inten > 0.001;
  sky.material.uniforms.uWarp.value = inten;
  skyStars.material.uniforms.uWarp.value = inten;
  sysView.root.visible = inten < 0.98;
  // flashes
  let flash = 0;
  if (T < 0.45) flash = Math.max(0, 1 - T / 0.45) * 0.85;
  if (T > D - 0.5) flash = Math.max(0, (T - (D - 0.5)) / 0.5) * 0.7;
  post.grade.uniforms.uFlash.value = flash;
  if (!w.switched && T > D * 0.5) {
    w.switched = true;
    const prev = S.current;
    const d = galaxy.dist(prev, w.dest);
    w.first = enterSystem(w.dest, 'arrive');
    sysView.root.visible = false;
    S.stats.jumps++;
    S.stats.ly += Math.round(d);
  }
  // ship flies forward inside the tunnel
  ship.throttle = 1;
  ship.update(dt, { pitch: 0, yaw: 0, roll: Math.sin(T * 0.7) * 0.15 }, 0);
  if (T >= D) {
    G.mode = 'flight';
    G.warp = null;
    tunnel.visible = false;
    sysView.root.visible = true;
    sky.material.uniforms.uWarp.value = 0;
    skyStars.material.uniforms.uWarp.value = 0;
    post.grade.uniforms.uFlash.value = 0;
    ship.throttle = 0; ship.speed = 0; ship.vel.set(0, 0, 0);
    audio.boom(0.7);
    audio.mood = 'calm';
    const st = sysData.star;
    const kindTxt = sysData.index === 0 ? 'The source of the Hum' : `${st.kind} · Class ${st.label}${sysData.companion ? ' · Binary' : ''}`;
    UI.cine(w.first ? 'NEW SYSTEM DISCOVERED' : 'ARRIVED', sysData.name, kindTxt);
    if (sysData.index === 0) setTimeout(() => UI.toast('Cross the event horizon. The seam is waiting.', 'myst', 9000), 4000);
    else if (S.waypoints.includes(sysData.index)) setTimeout(() => UI.toast('The beacon\'s waypoint. Something here is listening.', 'myst', 7000), 3500);
  }
}

function wormDestination(radiusLy) {
  const cur = new THREE.Vector3(...galaxy.starPos(S.current));
  const rng = new RNG(hash32(galaxy.seed, S.current, 1717));
  let dir;
  if (radiusLy > 0) dir = cur.clone().negate().normalize().add(new THREE.Vector3(rng.gauss(), rng.gauss() * 0.1, rng.gauss()).multiplyScalar(0.35)).normalize();
  else dir = new THREE.Vector3(rng.gauss(), rng.gauss() * 0.1, rng.gauss()).normalize();
  const dist = Math.min(Math.abs(radiusLy) || 400, Math.max(60, cur.length() - 50));
  const want = cur.addScaledVector(dir, dist);
  for (let r = 30; r < 400; r *= 1.5) {
    const c = galaxy.within(want.x, want.y, want.z, r).filter((i) => i !== 0 && i !== S.current && galaxy.cls[i] <= 6);
    if (c.length) return c[0];
  }
  return galaxy.neighbors(S.current, 200)[0] ?? S.current;
}

function hullFailure() {
  G.mode = 'dead';
  $('fade').style.opacity = 1;
  audio.boom(1);
  setTimeout(() => {
    S.data = Math.floor(S.data * 0.85);
    S.hull = 60; G.heat = 0; S.fuel = Math.max(S.fuel, fuelMax() * 0.5);
    const back = S.history.length > 1 ? S.history[S.history.length - 2] : S.current;
    enterSystem(back, 'arrive');
    G.mode = 'flight';
    $('fade').style.opacity = 0;
    UI.toast('Hull failure. Emergency systems recovered the ship at the previous star (−15% data).', 'warn', 8000);
  }, 1600);
}

/* ======================= ending ======================= */
function startEnding() {
  G.mode = 'ending';
  audio.revelation();
  audio.boom(1);
  post.grade.uniforms.uFlash.value = 1;
  const el = document.createElement('div');
  el.id = 'ending';
  const f = STORY[STORY.length - 1];
  el.innerHTML = `<div class="e-in"><div class="e-k">THE SEAM</div><h2>BEYOND</h2>
    <p>${f.text}</p>
    <p style="font-size:16px">${fmt(S.stats.systems)} systems · ${fmt(S.stats.ly)} light-years · ${fmt(S.stats.scans)} discoveries · ${fmt(S.stats.life)} living worlds</p>
    <button class="btn big" id="e-next">FOLLOW THE HUM INTO A NEW GALAXY</button></div>`;
  document.body.appendChild(el);
  if (S.fragments < STORY.length) S.fragments = STORY.length;
  $('e-next').onclick = () => {
    S.cycle++;
    S.visited = {}; S.waypoints = []; S.history = []; S.route = null;
    S.fuel = fuelMax(); S.hull = 100; G.heat = 0;
    S.data += 10000;
    loadGalaxy();
    enterSystem(galaxy.startIndex, 'spawn');
    el.remove();
    post.grade.uniforms.uFlash.value = 0;
    G.mode = 'flight';
    UI.cine(`CYCLE ${S.cycle + 1}`, galaxy.name, 'A new galaxy · a new Hum');
    save();
  };
}

/* ======================= per-frame flight ======================= */
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
let warnText = '';
let limitText = '';

function updateFlight(dt) {
  const ctl = { pitch: 0, yaw: 0, roll: 0 };
  const modal = UI.modalOpen() || UI.fragmentOpen();
  if (!G.autopilot && mouse.inside && !modal) {
    const s = Math.min(innerWidth, innerHeight) * 0.42;
    const mx = Math.max(-1, Math.min(1, (mouse.x - innerWidth / 2) / s));
    const my = Math.max(-1, Math.min(1, -(mouse.y - innerHeight / 2) / s));
    const dz = 0.06;
    const f = (v) => Math.sign(v) * Math.pow(Math.max(0, Math.abs(v) - dz) / (1 - dz), 1.5);
    ctl.yaw = -f(mx);
    ctl.pitch = f(my);
  }
  if (!modal) {
    if (keys.ArrowLeft) ctl.yaw = 1;
    if (keys.ArrowRight) ctl.yaw = -1;
    if (keys.ArrowUp) ctl.pitch = 1;
    if (keys.ArrowDown) ctl.pitch = -1;
    if (keys.KeyA || keys.KeyQ) ctl.roll = 1;
    if (keys.KeyD || keys.KeyE) ctl.roll = -1;
    if (keys.KeyW) { ship.throttle = Math.min(1, ship.throttle + dt * 0.7); if (G.autopilot) { G.autopilot = false; UI.toast('Autopilot disengaged'); } }
    if (keys.KeyS) { ship.throttle = Math.max(0, ship.throttle - dt * 0.9); if (G.autopilot) { G.autopilot = false; UI.toast('Autopilot disengaged'); } }
  }
  ship.boost = !!(keys.ShiftLeft || keys.ShiftRight) && !modal;
  ship.engineMul = 1 + S.upg.engine * 0.3;

  // gravity-well speed limit
  const bodies = sysView.bodies;
  const st = sysData.star;
  const isBH = st.cls === 9;
  let minD = Infinity;
  for (const b of bodies) {
    if (b.kind === 'belt') continue;
    const r = b.id === 'star' && isBH ? b.radius * 4 : b.radius;
    const d = ship.pos.distanceTo(b.pos) - r;
    if (d < minD) minD = d;
  }
  const vmax = Math.max(0.02, Math.min(90000, minD * 0.75));

  // autopilot
  if (G.autopilot && G.target) {
    const tb = G.target;
    const to = _v1.subVectors(tb.pos, ship.pos);
    const dist = to.length();
    const local = to.clone().applyQuaternion(_q.copy(ship.quat).invert()).normalize();
    if (local.z > 0.2) { ctl.yaw = local.x >= 0 ? -1 : 1; ctl.pitch = local.y * 2; }
    else { ctl.yaw = Math.max(-1, Math.min(1, -local.x * 4)); ctl.pitch = Math.max(-1, Math.min(1, local.y * 4)); }
    const align = -local.z;
    ship.throttle = align > 0.985 ? 1 : align > 0.85 ? 0.25 : 0.0;
    if (dist < arrivalDist(tb)) {
      G.autopilot = false;
      ship.throttle = 0;
      UI.toast(`Arrived · ${tb.name}`, 'good');
      audio.blip();
    }
  }

  ship.update(dt, ctl, vmax);

  // frame dragging: co-move with the dominant nearby body
  let dom = null, domK = Infinity;
  for (const b of bodies) {
    if (b.kind !== 'planet' && b.kind !== 'moon') continue;
    const d = ship.pos.distanceTo(b.pos);
    if (d < b.soi && d / b.soi < domK) { domK = d / b.soi; dom = b; }
  }
  if (dom) ship.pos.addScaledVector(dom.vel, dt);

  // collisions
  for (const b of bodies) {
    if (b.noCollide || b.kind === 'belt') continue;
    if (b.id === 'star' && isBH) continue;
    const minR = b.radius * (b.kind === 'star' ? 1.02 : 1.0012) + SHIP_SCALE * 0.3;
    const off = _v2.subVectors(ship.pos, b.pos);
    const d = off.length();
    if (d < minR) {
      ship.pos.copy(b.pos).addScaledVector(off.normalize(), minR);
      if (ship.speed > 0.4) {
        const dmg = Math.min(45, ship.speed * 3);
        S.hull -= dmg;
        UI.toast(`Impact! Hull −${dmg.toFixed(0)}%`, 'warn');
        audio.boom(0.5);
      }
      ship.speed = 0; ship.vel.set(0, 0, 0); ship.throttle = Math.min(ship.throttle, 0.1);
    }
  }

  // stellar heat & fuel scooping
  warnText = ''; limitText = '';
  let starProx = 0;
  let scooping = 0;
  for (const b of bodies) {
    if (b.kind !== 'star' || (isBH && b.id === 'star')) continue;
    const ratio = ship.pos.distanceTo(b.pos) / b.radius;
    starProx = Math.max(starProx, Math.max(0, (3.5 - ratio) / 2.5));
    if (ratio < 2.6) G.heat += dt * (2.6 - ratio) * 26 / heatRes();
    if (b.scoop && ratio < 3.4) scooping = Math.max(scooping, (3.4 - ratio) * 3.2 * (1 + 0.3 * S.upg.shield));
  }
  G.heat = Math.max(0, Math.min(130, G.heat - dt * 9));
  if (scooping > 0 && S.fuel < fuelMax()) { S.fuel = Math.min(fuelMax(), S.fuel + scooping * dt); limitText = `FUEL SCOOPING +${scooping.toFixed(1)}/s`; }
  if (G.heat > 100) { S.hull -= dt * 7; warnText = 'HEAT CRITICAL — HULL DAMAGE'; }
  else if (G.heat > 70) warnText = 'HEAT WARNING';

  // black hole gravity
  if (isBH) {
    const bh = bodies[0];
    const off = _v2.subVectors(bh.pos, ship.pos);
    const d = off.length();
    const rs = bh.radius;
    if (d < rs * 7) {
      const pull = Math.pow(rs * 7 / d, 2) * rs * 0.012;
      ship.pos.addScaledVector(off.normalize(), pull * dt);
      if (d < rs * 3) warnText = 'EXTREME GRAVITATIONAL SHEAR';
      starProx = Math.max(starProx, 1 - d / (rs * 7));
    }
    if (d < rs * 1.05) {
      if (sysData.index === 0) return startEnding();
      S.hull -= 25;
      UI.toast('Spacetime folds around you…', 'myst', 6000);
      return startWarp(wormDestination(-500), 'bh');
    }
  }
  // wormholes
  for (const b of bodies) {
    if (b.anomaly === 'wormhole' && ship.pos.distanceTo(b.pos) < b.radius * 0.9) {
      UI.toast('Entering the Einstein–Rosen bridge', 'myst');
      return startWarp(wormDestination(320), 'worm');
    }
  }
  if (S.hull <= 0) { S.hull = 0; return hullFailure(); }

  // scanning
  const tb = G.target;
  if (keys.KeyF && tb && !modal) {
    const d = ship.pos.distanceTo(tb.pos) - tb.radius;
    const inRange = tb.kind === 'star' || d < scanRange();
    if (isScanned(tb)) { /* nothing */ }
    else if (!inRange) { limitText = 'TARGET OUT OF SCANNER RANGE'; G.scan = 0; audio.scanStop(); }
    else {
      G.scan += dt / scanTime();
      audio.scanStart();
      audio.scanProgress(G.scan);
      if (G.scan >= 1) completeScan(tb);
    }
  } else if (G.scan > 0) { G.scan = 0; audio.scanStop(); }

  // jump charge
  if (G.charge) {
    G.charge.t -= dt;
    $('charge-n').textContent = Math.max(0, G.charge.t).toFixed(1);
    if (G.charge.t <= 0) {
      const c = G.charge;
      if (c.emergency) { S.hull -= 35; S.fuel = 0; } else S.fuel -= c.cost;
      startWarp(c.dest, 'jump');
    }
  }

  // ambient anomaly behaviour
  G.hum = sysData.index === 0 ? 1 : 0;
  for (const b of bodies) {
    if (b.kind !== 'anomaly') continue;
    const d = ship.pos.distanceTo(b.pos);
    if (b.anomaly === 'monolith') G.hum = Math.max(G.hum, 1 - d / 400);
    if (b.anomaly === 'leviathan' && d < 250 && G.time > G.songT) { G.songT = G.time + 5 + Math.random() * 6; audio.song(); }
  }
  G.starProx = starProx;
  if (st.cls === 8) {
    G.pulseT += dt;
    G.pulse = false;
    if (G.pulseT > 1.5) { G.pulseT = 0; G.pulse = true; }
  }
  if (!limitText && vmax < 60000 * ship.engineMul && ship.throttle > 0) limitText = `GRAVITY WELL · LIMIT ${fmtSpeed(vmax * ship.engineMul)}`;
  ship.mesh.position.copy(ship.pos);
}

/* ======================= camera ======================= */
function updateCamera(dt) {
  ship.mesh.visible = G.view !== 'cockpit' || G.mode === 'photo';
  if (G.mode === 'photo') {
    const { th, ph, r } = G.photo;
    camera.position.set(ship.pos.x + r * Math.sin(ph) * Math.cos(th), ship.pos.y + r * Math.cos(ph), ship.pos.z + r * Math.sin(ph) * Math.sin(th));
    camera.up.set(0, 1, 0);
    camera.lookAt(ship.pos);
  } else if (G.view === 'cockpit') {
    camera.position.copy(ship.pos).add(_v1.set(0, 0.0035, -0.008).applyQuaternion(ship.quat));
    camera.quaternion.copy(ship.quat);
  } else {
    G.camQuat.slerp(ship.quat, 1 - Math.exp(-dt * 6));
    const off = _v1.set(0, 0.6 * SHIP_SCALE, 3.1 * SHIP_SCALE).applyQuaternion(G.camQuat);
    camera.position.copy(ship.pos).add(off);
    camera.quaternion.copy(G.camQuat);
    if (ship.boost && G.mode === 'flight') camera.position.addScaledVector(_v2.set(Math.random() - 0.5, Math.random() - 0.5, 0).applyQuaternion(G.camQuat), SHIP_SCALE * 0.012);
  }
  let fov = 62 + (ship.boost ? 9 : 0) + 7 * Math.min(1, Math.log10(ship.speed + 1) / 4.5);
  if (G.warp) fov += 38 * tunnel.material.uniforms.uWarp.value;
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // engine glow billboards
  const inv = _q.copy(ship.quat).invert().multiply(camera.quaternion);
  for (const g of ship.mesh.userData.glows) g.quaternion.copy(inv);
  if (G.warp) {
    const fwd = _v2.set(0, 0, -1).applyQuaternion(camera.quaternion);
    tunnel.position.copy(camera.position).addScaledVector(fwd, 300 * 0.36);
    tunnel.quaternion.copy(camera.quaternion).multiply(_qx);
  }
}
const _qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

function titleCamera(dt) {
  G.titleT += dt;
  const b = G.showcase || sysView.bodies[0];
  const R = arrivalDist(b) * 1.25;
  const a = G.titleT * 0.025 + 0.6;
  camera.position.set(b.pos.x + Math.cos(a) * R, b.pos.y + R * 0.22, b.pos.z + Math.sin(a) * R);
  camera.up.set(0, 1, 0);
  camera.lookAt(b.pos);
  camera.rotateY(0.42);
  sysView.orbitLines.visible = false;
  camera.fov = 55;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  ship.mesh.visible = false;
}

/* ======================= post fx ======================= */
const _proj = new THREE.Vector3();
function updatePostFX(dt) {
  const lu = post.lens.uniforms;
  lu.uTime.value = G.time;
  lu.uLensOn.value = 0;
  lu.uSun.value.z = 0;
  if (G.mode === 'map' || !sysView || !sysView.root.visible) return;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  if (sysView.lens) {
    const L = sysView.lens;
    const wp = L.obj.getWorldPosition(_v1);
    const vs = _v2.copy(wp).applyMatrix4(camera.matrixWorldInverse);
    const dist = wp.distanceTo(camera.position);
    if (vs.z < 0) {
      _proj.copy(wp).project(camera);
      const ang = Math.asin(Math.min(0.999, L.radius / dist));
      const rs = 0.5 * Math.tan(ang) / tanHalf;
      if (Math.abs(_proj.x) < 1 + rs * 8 && Math.abs(_proj.y) < 1 + rs * 8) {
        lu.uLensOn.value = 1;
        lu.uLens.value.set(_proj.x * 0.5 + 0.5, _proj.y * 0.5 + 0.5, rs);
        lu.uWorm.value = L.worm ? 1 : 0;
        lu.uLensK.value = L.worm ? 0.7 : 1.7;
        lu.uLensTint.value.setRGB(...(L.worm ? [0.5, 0.7, 1.0] : [1.0, 0.65, 0.35]));
      }
    }
  }
  const st = sysData.star;
  if (st.cls !== 9) {
    const sb = sysView.bodies[0];
    const vs = _v2.copy(sb.pos).applyMatrix4(camera.matrixWorldInverse);
    let vis = 0;
    if (vs.z < 0) {
      _proj.copy(sb.pos).project(camera);
      const edge = Math.max(Math.abs(_proj.x), Math.abs(_proj.y));
      vis = Math.max(0, Math.min(1, (1.25 - edge) / 0.35));
      // occlusion by worlds
      const dir = _v1.subVectors(sb.pos, camera.position);
      const dl = dir.length(); dir.divideScalar(dl);
      for (const b of sysView.bodies) {
        if (b.kind !== 'planet' && b.kind !== 'moon') continue;
        const oc = _v2.subVectors(b.pos, camera.position);
        const t = oc.dot(dir);
        if (t < 0 || t > dl) continue;
        const perp2 = oc.lengthSq() - t * t;
        if (perp2 < b.radius * b.radius * 1.02) { vis = 0; break; }
      }
      lu.uSun.value.x = _proj.x * 0.5 + 0.5; lu.uSun.value.y = _proj.y * 0.5 + 0.5;
      const ang = Math.atan(sb.radius / sb.pos.distanceTo(camera.position));
      lu.uSun.value.w = Math.min(1.2, 0.35 + ang * 6);
      lu.uSunColor.value.copy(sysView.sunColor);
    }
    G.occl += (vis - G.occl) * (1 - Math.exp(-dt * 12));
    lu.uSun.value.z = G.occl;
  }
}

/* ======================= HUD ======================= */
const labelEls = new Map();
function fmtDist(u) {
  const km = u * 1000;
  if (km < 1e6) return `${fmt(km)} km`;
  const ls = km / 299792;
  if (ls < 1000) return `${ls.toFixed(ls < 10 ? 2 : 1)} ls`;
  return `${(ls / 60).toFixed(1)} lm`;
}
function fmtSpeed(u) {
  const kms = u * 1000;
  if (kms < 299792 * 0.5) return `${fmt(kms)} km/s`;
  return `${(kms / 299792).toFixed(2)} c`;
}

function updateLabels() {
  const W = innerWidth, H = innerHeight;
  const seen = new Set();
  for (const b of sysView.bodies) {
    if (!visibleBody(b)) continue;
    _proj.copy(b.pos).project(camera);
    const vs = _v2.copy(b.pos).applyMatrix4(camera.matrixWorldInverse);
    if (vs.z > 0 || Math.abs(_proj.x) > 1.05 || Math.abs(_proj.y) > 1.05) continue;
    const dist = b.pos.distanceTo(camera.position);
    // hide labels when the body fills the view
    if (b.radius / dist > 0.5 && b !== G.target) continue;
    let el = labelEls.get(b);
    if (!el) {
      el = document.createElement('div');
      el.innerHTML = '<div class="mk"></div><div class="tx"><b></b><span></span></div>';
      el.addEventListener('click', () => setTarget(b));
      $('labels').appendChild(el);
      labelEls.set(b, el);
      el._b = el.querySelector('b'); el._s = el.querySelector('span');
    }
    seen.add(b);
    const scanned = isScanned(b);
    const cls = `lbl ${b.kind}${scanned ? ' scanned' : ''}${b === G.target ? ' sel' : ''}`;
    if (el.className !== cls) el.className = cls;
    const name = b.kind === 'anomaly' && !scanned ? 'UNKNOWN SIGNAL' : b.name.toUpperCase();
    if (el._b.textContent !== name) el._b.textContent = name;
    el._s.textContent = fmtDist(Math.max(0, dist - b.radius));
    el.style.left = `${(_proj.x * 0.5 + 0.5) * W}px`;
    el.style.top = `${(-_proj.y * 0.5 + 0.5) * H}px`;
    el.style.display = '';
  }
  for (const [b, el] of labelEls) if (!seen.has(b)) el.style.display = 'none';
  // off-screen target arrow
  const arrow = $('offarrow');
  if (G.target && !seen.has(G.target)) {
    const local = _v1.copy(G.target.pos).applyMatrix4(camera.matrixWorldInverse);
    let dx = local.x, dy = local.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const r = Math.min(W, H) * 0.36;
    arrow.style.display = 'block';
    arrow.style.left = `${W / 2 + dx * r}px`;
    arrow.style.top = `${H / 2 - dy * r}px`;
    arrow.style.transform = `rotate(${Math.atan2(-dy, dx)}rad)`;
  } else arrow.style.display = 'none';
}

let hudTick = 0;
function updateHUD(dt) {
  hudTick += dt;
  const st = sysData.star;
  // joystick line
  const cx = innerWidth / 2, cy = innerHeight / 2;
  const jl = $('joyline'), jd = $('joydot');
  const show = mouse.inside && !G.autopilot && G.view !== 'photo';
  jl.setAttribute('x1', cx); jl.setAttribute('y1', cy);
  jl.setAttribute('x2', show ? mouse.x : cx); jl.setAttribute('y2', show ? mouse.y : cy);
  jd.setAttribute('cx', show ? mouse.x : cx); jd.setAttribute('cy', show ? mouse.y : cy);
  updateLabels();
  // speed & throttle
  $('h-speed').textContent = fmtSpeed(ship.vel.length());
  const thr = $('h-thr');
  thr.style.width = `${ship.throttle * 100}%`;
  thr.classList.toggle('boost', ship.boost);
  const mode = $('h-mode');
  const mtxt = G.charge ? 'FSD CHARGING' : G.autopilot ? 'AUTOPILOT' : ship.boost ? 'BOOST' : 'MANUAL FLIGHT';
  mode.textContent = mtxt;
  mode.classList.toggle('ap', G.autopilot || !!G.charge);
  $('h-limit').textContent = limitText || '\u00a0';
  const w = $('warning');
  w.textContent = warnText;
  w.classList.toggle('hidden', !warnText);
  if (hudTick < 0.1) return; // throttle slower panels
  hudTick = 0;
  $('h-sys').textContent = sysData.name;
  $('h-star').textContent = sysData.index === 0 ? 'Supermassive Black Hole' : `${st.kind} · Class ${st.label}${sysData.companion ? ' · Binary' : ''}`;
  const p = galaxy.starPos(S.current);
  $('h-gal').textContent = `${galaxy.name} · ${galaxy.dist(S.current, 0).toFixed(0)} ly from core`;
  $('h-data').textContent = fmt(S.data);
  $('h-fuel').style.width = `${(S.fuel / fuelMax()) * 100}%`;
  $('h-fuelv').textContent = S.fuel.toFixed(0);
  $('h-hull').style.width = `${S.hull}%`;
  $('h-hullv').textContent = S.hull.toFixed(0);
  $('h-heat').style.width = `${Math.min(100, G.heat)}%`;
  $('h-heatv').textContent = G.heat.toFixed(0);
  $('h-range').textContent = `${jumpRange()} ly`;
  void p;
  // objective
  let obj;
  if (sysData.index === 0) obj = 'You have reached the Cradle. Cross the event horizon.';
  else {
    const wps = S.waypoints.filter((i) => !S.visited[i]);
    const coreD = galaxy.dist(S.current, 0).toFixed(0);
    if (wps.length) obj = `Beacon waypoint: ${galaxy.starName(wps[wps.length - 1])} · ${galaxy.dist(S.current, wps[wps.length - 1]).toFixed(0)} ly — The core: ${coreD} ly`;
    else obj = `Follow the signal to the galactic core · ${coreD} ly`;
    if (map.route && map.route.length > 1) obj += ` · route: ${map.route.length - 1} jumps`;
  }
  $('h-obj').textContent = obj;
  // target panel
  const tp = $('target');
  const tb = G.target;
  if (tb) {
    tp.classList.remove('hidden');
    const scanned = isScanned(tb);
    $('t-name').textContent = tb.kind === 'anomaly' && !scanned ? 'Unknown Signal' : tb.name;
    $('t-type').textContent = tb.kind === 'anomaly' && !scanned ? 'Unidentified energy signature' : tb.label + (scanned && tb.data && tb.data.life ? ' · LIFE' : '');
    $('t-dist').textContent = fmtDist(Math.max(0, ship.pos.distanceTo(tb.pos) - tb.radius));
    $('t-scan').textContent = scanned ? 'COMPLETE' : G.scan > 0 ? `${Math.floor(G.scan * 100)}%` : `${fmt(tb.value)} DT`;
    $('scanfill').style.width = `${(scanned ? 1 : G.scan) * 100}%`;
  } else tp.classList.add('hidden');
  updateTutorial();
}

function updateMapLabels() {
  const box = $('map-labels');
  const items = [];
  items.push({ i: S.current, cls: 'here', t: 'YOU ARE HERE · ' + galaxy.starName(S.current) });
  items.push({ i: 0, cls: 'core', t: 'THE CRADLE · GALACTIC CORE' });
  if (map.selected >= 0 && map.selected !== S.current) items.push({ i: map.selected, cls: 'sel', t: galaxy.starName(map.selected) + ` · ${galaxy.dist(S.current, map.selected).toFixed(1)} ly` });
  for (const w of S.waypoints) if (!S.visited[w]) items.push({ i: w, cls: 'wp', t: 'WAYPOINT · ' + galaxy.starName(w) });
  while (box.children.length < items.length) box.appendChild(document.createElement('div'));
  [...box.children].forEach((el, k) => {
    const it = items[k];
    if (!it) { el.style.display = 'none'; return; }
    const p = map.screenPos(it.i);
    if (!p) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.className = 'mlbl ' + it.cls;
    el.innerHTML = `<b>${it.t.toUpperCase()}</b>`;
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`;
  });
}

/* ======================= main loop ======================= */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  G.time += dt;
  if (!sysView) return;
  switch (G.mode) {
    case 'title':
      sysView.update(dt);
      titleCamera(dt);
      break;
    case 'flight':
      sysView.update(dt);
      updateFlight(dt);
      updateCamera(dt);
      break;
    case 'photo':
      sysView.update(0);
      ship.update(0, { pitch: 0, yaw: 0, roll: 0 }, 0);
      updateCamera(dt);
      break;
    case 'map':
      sysView.update(dt);
      map.update(dt);
      updateMapLabels();
      break;
    case 'warp':
      sysView.update(dt);
      updateWarp(dt);
      updateCamera(dt);
      break;
    default:
      sysView.update(dt);
      updateCamera(dt);
  }
  if (G.mode === 'warp' || G.mode === 'flight' || G.mode === 'photo' || G.mode === 'title' || G.mode === 'dead' || G.mode === 'ending') sysView.syncCamera(camera);
  if (G.mode === 'flight') updateHUD(dt);
  // sky & dust follow camera
  sky.position.copy(camera.position);
  const du = dust.material.uniforms;
  du.uCam.value.set(mod(camera.position.x, 0.6), mod(camera.position.y, 0.6), mod(camera.position.z, 0.6));
  du.uAlpha.value = (G.mode === 'flight' ? 0.5 : 0) * Math.max(0, 1 - ship.vel.length() / 3);
  updatePostFX(dt);
  GLOBAL_UNIFORMS.uPix.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / (innerHeight * curPR);
  post.grade.uniforms.uTime.value = G.time;
  if (G.mode === 'map') { post.renderPass.scene = map.scene; post.renderPass.camera = map.camera; }
  else { post.renderPass.scene = scene; post.renderPass.camera = camera; }
  post.composer.render(dt);
  adaptResolution(dt);
  audio.update(dt, {
    throttle: ship.throttle, boost: ship.boost, inFlight: G.mode === 'flight' || G.mode === 'warp',
    starProximity: G.starProx || 0, hum: G.hum || 0, pulse: G.pulse,
  });
  if (G.mode === 'flight' && G.time - G.lastSave > 20) { G.lastSave = G.time; save(); }
}
const mod = (a, n) => ((a % n) + n) % n;

// Dynamic resolution: keep the frame rate smooth on any GPU.
let curPR = PR, frameAvg = 16, adaptT = 0;
const NOADAPT = location.search.includes('noadapt');
function adaptResolution(dt) {
  frameAvg += (dt * 1000 - frameAvg) * 0.05;
  adaptT += dt;
  if (adaptT < 1.5 || NOADAPT) return;
  let next = curPR;
  if (frameAvg > 24 && curPR > 0.5) next = Math.max(0.5, curPR - 0.15);
  else if (frameAvg < 13 && curPR < PR) next = Math.min(PR, curPR + 0.1);
  if (next !== curPR) {
    curPR = next;
    adaptT = 0;
    renderer.setPixelRatio(curPR);
    renderer.setSize(innerWidth, innerHeight);
    post.composer.setPixelRatio(curPR);
    post.setSize(innerWidth, innerHeight);
  }
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  post.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (map) map.resize();
});

/* ======================= boot / title ======================= */
function boot() {
  const saved = loadSave();
  S = saved || newState(randomSeedString());
  $('seed-input').value = S.seedStr;
  if (saved) $('btn-continue').classList.remove('hidden');
  loadGalaxy();
  enterSystem(S.current >= 0 ? S.current : galaxy.startIndex, 'spawn');
  G.mode = 'title';
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  $('title-gpu').textContent = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)).replace(/ANGLE \(|\)$/g, '').slice(0, 60) : 'WebGL 2';
  requestAnimationFrame(frame);
}

function beginFlight(intro) {
  audio.init();
  $('title').classList.add('out');
  setTimeout(() => $('title').classList.add('hidden'), 1500);
  G.mode = 'flight';
  G.camQuat.copy(ship.quat);
  sysView.orbitLines.visible = G.orbits;
  $('hud').classList.remove('hidden');
  UI.cine('VOIDWAKE', sysData.name, `${sysData.star.kind} · ${galaxy.name}`);
  if (intro) setTimeout(() => {
    S.fragments = Math.max(S.fragments, 1);
    UI.showFragment(STORY[0].title, STORY[0].text, () => UI.toast('Press <kbd>H</kbd> any time for the flight manual', '', 6000));
    save();
  }, 2200);
}

$('btn-continue').onclick = () => beginFlight(false);
$('btn-new').onclick = () => {
  const seedStr = ($('seed-input').value || randomSeedString()).trim().toUpperCase();
  $('loading').classList.remove('hidden');
  setTimeout(() => {
    S = newState(seedStr);
    map && map.setRoute(null);
    loadGalaxy();
    enterSystem(galaxy.startIndex, 'spawn');
    $('loading').classList.add('hidden');
    beginFlight(true);
  }, 50);
};
$('btn-dice').onclick = () => { $('seed-input').value = randomSeedString(); };

// debug hooks
window.__voidwake = {
  G, keys, get S() { return S; }, get sys() { return sysData; }, get view() { return sysView; }, ship, camera, startWarp,
  enterSystem: (i) => enterSystem(i, 'arrive'), get galaxy() { return galaxy; }, openMap, closeMap, requestJump, generateSystem,
  place(i, mul = 2.5, ang = 0.9) {
    const b = sysView.bodies[i];
    const toStar = b.pos.lengthSq() > 1 ? b.pos.clone().negate().normalize() : new THREE.Vector3(1, 0, 0);
    const side = new THREE.Vector3().crossVectors(toStar, new THREE.Vector3(0, 1, 0)).normalize();
    const dir = toStar.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang)).add(new THREE.Vector3(0, 0.15, 0)).normalize();
    ship.pos.copy(b.pos).addScaledVector(dir, b.radius * mul);
    lookShipAt(b.pos);
    G.camQuat.copy(ship.quat);
    ship.vel.set(0, 0, 0); ship.speed = 0; ship.throttle = 0;
    return b.name + ' ' + b.label;
  },
};

boot();
