// DOM UI helpers: toasts, discovery cards, story fragments, modals.
const $ = (id) => document.getElementById(id);

export function toast(msg, cls = '', dur = 4200) {
  const el = document.createElement('div');
  el.className = 'toast ' + cls;
  el.innerHTML = msg;
  const box = $('toasts');
  box.appendChild(el);
  while (box.children.length > 5) box.firstChild.remove();
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 700); }, dur);
}

let discTimer = null;
export function showDiscovery(html, dur = 11000) {
  const el = $('discovery');
  el.innerHTML = html;
  el.classList.remove('hidden');
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(discTimer);
  discTimer = setTimeout(() => el.classList.add('hidden'), dur);
  el.onclick = () => el.classList.add('hidden');
}

export function showFragment(title, text, onClose) {
  $('fr-title').textContent = title;
  $('fr-text').textContent = '';
  $('fragment').classList.remove('hidden');
  // typewriter reveal
  let i = 0;
  const iv = setInterval(() => {
    i += 2;
    $('fr-text').textContent = text.slice(0, i);
    if (i >= text.length) clearInterval(iv);
  }, 22);
  $('fr-close').onclick = () => {
    clearInterval(iv);
    $('fragment').classList.add('hidden');
    onClose && onClose();
  };
}
export const fragmentOpen = () => !$('fragment').classList.contains('hidden');

export function cine(k, name, sub) {
  const el = $('cine');
  $('cine-k').textContent = k;
  $('cine-name').textContent = name;
  $('cine-sub').textContent = sub;
  el.classList.remove('hidden');
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 6200);
}

let modalKind = null;
export const modalOpen = () => modalKind !== null;
export const currentModal = () => modalKind;
export function openModal(kind, html, bind) {
  modalKind = kind;
  $('modal-box').innerHTML = html;
  $('modal').classList.remove('hidden');
  bind && bind($('modal-box'));
}
export function closeModal() {
  modalKind = null;
  $('modal').classList.add('hidden');
}

export const fmt = (n) => Math.round(n).toLocaleString('en-US');

export function codexHTML(S, tab = 'disc', STORY) {
  const st = S.stats;
  const tabs = `<div class="tabs">
    <button class="btn ${tab === 'disc' ? 'on' : ''}" data-tab="disc">DISCOVERIES</button>
    <button class="btn ${tab === 'frag' ? 'on' : ''}" data-tab="frag">FRAGMENTS</button>
    <button class="btn ${tab === 'stats' ? 'on' : ''}" data-tab="stats">JOURNEY</button></div>`;
  let body = '';
  if (tab === 'disc') {
    const list = [...S.discoveries].reverse().slice(0, 200);
    body = list.length
      ? `<div class="grid">${list.map((d) => `<div class="item"><div class="n">${d.name}</div><div class="t">${d.type}</div><div class="s">${d.sys}${d.life ? ' · <span style="color:#b8ff9a">LIFE</span>' : ''}${d.civ ? ' · <span style="color:#ffd38a">CIVILIZATION</span>' : ''} · +${fmt(d.value)} DT</div></div>`).join('')}</div>`
      : `<div class="dim">Nothing catalogued yet. Target a body and hold <kbd>F</kbd> to scan it.</div>`;
  } else if (tab === 'frag') {
    body = STORY.slice(0, S.fragments).map((f) => `<div class="item" style="margin-bottom:10px"><div class="n">${f.title}</div><div class="s" style="font-size:15px;color:#cfeaff;line-height:1.5">${f.text}</div></div>`).join('') +
      (S.fragments < STORY.length ? `<div class="dim" style="margin-top:10px">${STORY.length - S.fragments} fragments remain. Precursor monoliths hold them — beacons point the way.</div>` : '');
  } else {
    body = `<div class="stats">
      <div><b>${fmt(st.systems)}</b><span>SYSTEMS VISITED</span></div>
      <div><b>${fmt(st.jumps)}</b><span>JUMPS</span></div>
      <div><b>${fmt(st.ly)} ly</b><span>DISTANCE TRAVELLED</span></div>
      <div><b>${fmt(st.scans)}</b><span>BODIES SCANNED</span></div>
      <div><b>${fmt(st.life)}</b><span>LIVING WORLDS</span></div>
      <div><b>${fmt(st.anomalies)}</b><span>ANOMALIES</span></div>
      <div><b>${fmt(S.data)}</b><span>DATA BANKED</span></div>
      <div><b>${S.cycle + 1}</b><span>GALAXY CYCLE</span></div>
    </div><div class="dim">Universe seed: <b style="color:#fff">${S.seedStr}</b></div>`;
  }
  return `<button class="btn modal-close" data-close>CLOSE <kbd>C</kbd></button><h2>XENOCODEX</h2><div class="sub">Everything you have found in the dark.</div>${tabs}${body}`;
}

export const UPGRADES = [
  { key: 'jump', name: 'Frame Shift Drive', desc: (l) => `Jump range ${32 + l * 14} ly → ${32 + (l + 1) * 14} ly` },
  { key: 'fuel', name: 'Antimatter Tanks', desc: (l) => `Fuel capacity ${100 + l * 40} → ${100 + (l + 1) * 40}` },
  { key: 'engine', name: 'Ion Thrusters', desc: (l) => `Cruise speed ×${(1 + l * 0.3).toFixed(1)} → ×${(1 + (l + 1) * 0.3).toFixed(1)}` },
  { key: 'scanner', name: 'Deep Scanner Array', desc: (l) => `Scan range & speed +${l * 80}% → +${(l + 1) * 80}%` },
  { key: 'shield', name: 'Thermal Shielding', desc: (l) => `Heat resistance & scoop rate +${l * 50}% → +${(l + 1) * 50}%` },
];
export const UPG_COST = [1200, 3000, 6000, 11000, 18000];

export function upgradesHTML(S) {
  return `<button class="btn modal-close" data-close>CLOSE <kbd>U</kbd></button><h2>NANOFABRICATOR</h2>
  <div class="sub">Convert exploration data into ship systems. Available: <b style="color:#58ffd8">${fmt(S.data)} DT</b></div>
  ${UPGRADES.map((u) => {
    const l = S.upg[u.key];
    const max = l >= 5;
    const cost = UPG_COST[l];
    return `<div class="upg"><div class="info"><div class="n">${u.name.toUpperCase()}</div><div class="d">${max ? 'Fully upgraded' : u.desc(l)}</div>
    <div class="pips">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < l ? 'on' : ''}"></i>`).join('')}</div></div>
    <button class="btn primary" data-buy="${u.key}" ${max || S.data < cost ? 'disabled' : ''}>${max ? 'MAX' : fmt(cost) + ' DT'}</button></div>`;
  }).join('')}`;
}

export function helpHTML() {
  const rows = [
    ['Steer', 'Mouse (offset from centre)'], ['Pitch / Yaw (keys)', 'Arrow keys'], ['Throttle', 'W / S · mouse wheel'], ['Full stop', 'X'],
    ['Roll', 'A / D (or Q / E)'], ['Boost', 'Shift'], ['Target ahead', 'T'], ['Cycle targets', 'Tab'], ['Autopilot to target', 'G'],
    ['Scan target', 'Hold F'], ['Galaxy map', 'M'], ['Jump to destination', 'J'], ['Codex', 'C'], ['Upgrades', 'U'],
    ['Camera view', 'V'], ['Photo mode', 'P'], ['Orbit lines', 'O'], ['Headlight', 'L'], ['Hide HUD', 'K'], ['Menu', 'Esc'],
  ];
  return `<button class="btn modal-close" data-close>CLOSE <kbd>H</kbd></button><h2>FLIGHT MANUAL</h2>
  <div class="sub">Your speed is limited by gravity wells: the closer you are to a body, the slower you fly. Open space lets you cross a system in seconds.</div>
  <div class="help-grid">${rows.map(([a, b]) => `<div><span>${a}</span><kbd>${b}</kbd></div>`).join('')}</div>
  <div class="sub" style="margin-top:16px">Scan stars, worlds and anomalies for Data. Scoop fuel near main-sequence stars (but watch your heat). Monoliths hold the story of the Hum; beacons point the way to them. The galactic core awaits.</div>`;
}

export function pauseHTML(vol) {
  return `<div class="menu-col"><h2>PAUSED</h2>
    <button class="btn primary" data-act="resume">RESUME</button>
    <button class="btn" data-act="help">FLIGHT MANUAL</button>
    <button class="btn" data-act="codex">XENOCODEX</button>
    <button class="btn" data-act="upgrades">NANOFABRICATOR</button>
    <div class="vol">VOLUME <input type="range" min="0" max="1" step="0.05" value="${vol}" data-vol></div>
    <button class="btn" data-act="title">SAVE &amp; RETURN TO TITLE</button></div>`;
}
