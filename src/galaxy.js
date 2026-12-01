// Procedural galaxy: a deterministic catalogue of tens of thousands of real, visitable stars.
import { RNG, hash32, makeName } from './rng.js';

export const STAR_CLASSES = [
  // id, label, color, radius, lum, temp, desc
  { id: 0, label: 'O', name: 'Blue Hypergiant', color: [0.55, 0.68, 1.0], radius: 150, lum: 6.0, temp: 38000, weight: 0.4 },
  { id: 1, label: 'B', name: 'Blue Giant', color: [0.66, 0.76, 1.0], radius: 115, lum: 3.6, temp: 18000, weight: 1.6 },
  { id: 2, label: 'A', name: 'White Star', color: [0.82, 0.87, 1.0], radius: 85, lum: 2.0, temp: 8800, weight: 3.5 },
  { id: 3, label: 'F', name: 'Yellow-White Star', color: [1.0, 0.97, 0.9], radius: 70, lum: 1.4, temp: 6800, weight: 7 },
  { id: 4, label: 'G', name: 'Yellow Dwarf', color: [1.0, 0.88, 0.66], radius: 60, lum: 1.0, temp: 5700, weight: 11 },
  { id: 5, label: 'K', name: 'Orange Dwarf', color: [1.0, 0.72, 0.42], radius: 50, lum: 0.6, temp: 4400, weight: 17 },
  { id: 6, label: 'M', name: 'Red Dwarf', color: [1.0, 0.48, 0.26], radius: 38, lum: 0.3, temp: 3100, weight: 38 },
  { id: 7, label: 'D', name: 'White Dwarf', color: [0.86, 0.92, 1.0], radius: 14, lum: 0.25, temp: 25000, weight: 5 },
  { id: 8, label: 'N', name: 'Pulsar', color: [0.7, 0.85, 1.0], radius: 6, lum: 0.4, temp: 600000, weight: 1.2 },
  { id: 9, label: 'X', name: 'Black Hole', color: [1.0, 0.6, 0.3], radius: 30, lum: 0.5, temp: 0, weight: 0.9 },
];

export const STORY = [
  { title: 'Fragment I — The Hum', text: 'Every probe we ever launched heard it eventually: a single tone, falling out of the galactic core, older than our star. We called it the Hum. We built the Voidwake to follow it.' },
  { title: 'Fragment II — The Builders', text: 'The monolith is not stone. It is a recording medium, folded through four dimensions. Its makers left them at every crossroads of the galaxy, like breadcrumbs. Or warnings.' },
  { title: 'Fragment III — Census', text: 'They counted the stars. All of them. Then they counted the stars in the next galaxy, and the next. The count ends on a number that is also a coordinate.' },
  { title: 'Fragment IV — The Silence', text: 'Civilizations bloom like frost on a window and vanish just as quickly. Ruins outnumber cities ten thousand to one. The builders were not the first. They were the last to ask why.' },
  { title: 'Fragment V — The Cradle', text: 'At the heart of every galaxy sleeps a singularity. The builders believed it was not an end, but a seam — a place where one universe is stitched to the next.' },
  { title: 'Fragment VI — Leviathans', text: 'The great drifting ones you see between worlds are older than planets. They feed on starlight and carry memory in their light. The builders learned to speak with them. Then they learned to listen.' },
  { title: 'Fragment VII — The Choice', text: 'They could have stayed. A galaxy of their own, forever. Instead, one by one, they sailed into the Cradle. None returned. The Hum began the day the last one crossed.' },
  { title: 'Fragment VIII — Invitation', text: 'The Hum is not a distress call. It is a door left open. If you have come this far, traveler, you already know what it says: follow.' },
  { title: 'Fragment IX — Recursion', text: 'Beyond the seam: another galaxy, another Cradle, another Hum. The pattern does not end. Perhaps it was never meant to. Perhaps the journey is the message.' },
];

export class Galaxy {
  constructor(seed, cycle = 0) {
    this.seed = seed >>> 0;
    this.cycle = cycle;
    const rng = new RNG(hash32(this.seed, 9001));
    this.radius = 1300;
    this.arms = rng.int(2, 5);
    this.twist = rng.range(2.2, 3.6);
    this.thickness = rng.range(14, 24);
    this.bulge = rng.range(0.13, 0.2);
    this.tint = [rng.range(0.8, 1.0), rng.range(0.7, 0.95), rng.range(0.7, 1.0)];
    this.name = makeName(rng) + (rng.chance(0.5) ? ' Galaxy' : ' Spiral');
    this.count = 48000;
    this.cellSize = 40;
    this.generate();
  }

  generate() {
    const N = this.count;
    const rng = new RNG(hash32(this.seed, 1234));
    this.pos = new Float32Array(N * 3);
    this.cls = new Uint8Array(N);
    const R = this.radius;
    // index 0: The Cradle — supermassive black hole at the core
    this.pos[0] = 0; this.pos[1] = 0; this.pos[2] = 0; this.cls[0] = 9;
    const armTable = STAR_CLASSES.map((c) => [c.id, c.weight * (c.id <= 1 ? 3 : 1)]);
    const bulgeTable = STAR_CLASSES.map((c) => [c.id, c.weight * (c.id >= 5 && c.id <= 7 ? 1.6 : c.id <= 2 ? 0.25 : 1)]);
    const discTable = STAR_CLASSES.map((c) => [c.id, c.weight]);
    for (let i = 1; i < N; i++) {
      const t = rng.next();
      let x, y, z, table;
      if (t < 0.2) {
        // bulge
        const r = Math.abs(rng.gauss()) * R * this.bulge * 0.7 + 30;
        const th = rng.range(0, Math.PI * 2);
        const ph = Math.acos(rng.range(-1, 1));
        x = r * Math.sin(ph) * Math.cos(th);
        z = r * Math.sin(ph) * Math.sin(th);
        y = r * Math.cos(ph) * 0.55;
        table = bulgeTable;
      } else if (t < 0.88) {
        // spiral arms (logarithmic spiral)
        const arm = rng.int(0, this.arms - 1);
        const r = R * (0.08 + Math.pow(rng.next(), 0.75) * 0.92);
        const base = (arm / this.arms) * Math.PI * 2;
        const theta = base + this.twist * Math.log(r / (R * 0.08));
        const spread = (0.16 + 0.22 * (r / R)) * rng.gauss() * 0.75;
        const a = theta + spread;
        const jitter = rng.gauss() * 14;
        x = Math.cos(a) * r + jitter;
        z = Math.sin(a) * r + rng.gauss() * 14;
        y = rng.gauss() * this.thickness * (1.0 - 0.5 * r / R);
        table = armTable;
      } else {
        const r = R * Math.sqrt(rng.next());
        const a = rng.range(0, Math.PI * 2);
        x = Math.cos(a) * r;
        z = Math.sin(a) * r;
        y = rng.gauss() * this.thickness * 1.4;
        table = discTable;
      }
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z;
      this.cls[i] = rng.weighted(table);
    }
    // Spatial hash
    this.grid = new Map();
    for (let i = 0; i < N; i++) {
      const k = this.cellKey(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      let arr = this.grid.get(k);
      if (!arr) this.grid.set(k, (arr = []));
      arr.push(i);
    }
    // Pick a starting star: G/K class at ~72% radius
    let best = -1, bestScore = 1e9;
    const target = R * 0.72;
    for (let i = 1; i < N; i++) {
      const c = this.cls[i];
      if (c !== 4) continue;
      const x = this.pos[i * 3], z = this.pos[i * 3 + 2];
      const r = Math.hypot(x, z);
      const score = Math.abs(r - target) + Math.abs(this.pos[i * 3 + 1]) * 4;
      if (score < bestScore && this.neighbors(i, 26).length >= 4) {
        bestScore = score; best = i;
      }
      if (bestScore < 4) break;
    }
    this.startIndex = best > 0 ? best : 1;
  }

  cellKey(x, y, z) {
    const s = this.cellSize;
    return `${Math.floor(x / s)},${Math.floor(y / s)},${Math.floor(z / s)}`;
  }

  starPos(i) {
    return [this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]];
  }

  dist(a, b) {
    const dx = this.pos[a * 3] - this.pos[b * 3];
    const dy = this.pos[a * 3 + 1] - this.pos[b * 3 + 1];
    const dz = this.pos[a * 3 + 2] - this.pos[b * 3 + 2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  neighbors(i, range) {
    const [x, y, z] = this.starPos(i);
    return this.within(x, y, z, range).filter((j) => j !== i);
  }

  within(x, y, z, range) {
    const s = this.cellSize;
    const out = [];
    const cr = Math.ceil(range / s);
    const cx = Math.floor(x / s), cy = Math.floor(y / s), cz = Math.floor(z / s);
    const r2 = range * range;
    for (let a = -cr; a <= cr; a++)
      for (let b = -cr; b <= cr; b++)
        for (let c = -cr; c <= cr; c++) {
          const arr = this.grid.get(`${cx + a},${cy + b},${cz + c}`);
          if (!arr) continue;
          for (const j of arr) {
            const dx = this.pos[j * 3] - x, dy = this.pos[j * 3 + 1] - y, dz = this.pos[j * 3 + 2] - z;
            if (dx * dx + dy * dy + dz * dz <= r2) out.push(j);
          }
        }
    return out;
  }

  starName(i) {
    if (i === 0) return 'The Cradle';
    const rng = new RNG(hash32(this.seed, i, 31));
    return makeName(rng);
  }

  // A* route over the star graph, each hop <= range
  plotRoute(from, to, range, maxNodes = 60000) {
    if (from === to) return [from];
    const heap = new MinHeap();
    const g = new Map([[from, 0]]);
    const came = new Map();
    const closed = new Set();
    heap.push(this.dist(from, to), from);
    let iter = 0;
    while (heap.size && iter++ < maxNodes) {
      let cur = heap.pop();
      if (closed.has(cur)) continue;
      if (cur === to) {
        const path = [cur];
        while (came.has(cur)) { cur = came.get(cur); path.push(cur); }
        return path.reverse();
      }
      closed.add(cur);
      const gc = g.get(cur);
      for (const n of this.neighbors(cur, range)) {
        if (closed.has(n)) continue;
        // penalize hops slightly so routes prefer fewer jumps
        const tg = gc + this.dist(cur, n) + range * 0.15;
        if (tg < (g.get(n) ?? Infinity)) {
          g.set(n, tg);
          came.set(n, cur);
          heap.push(tg + this.dist(n, to) * 1.15, n);
        }
      }
    }
    return null;
  }
}

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k, v = this.v;
    const top = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}
