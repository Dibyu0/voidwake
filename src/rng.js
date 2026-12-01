// Deterministic random utilities. Everything in the universe derives from seeds.

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function hash32(a, b = 0, c = 0, d = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647 + d * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 15;
  return h >>> 0;
}

export class RNG {
  constructor(seed = 1) {
    this.s = (seed >>> 0) || 0x9e3779b9;
  }
  next() {
    // mulberry32
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
  gauss() {
    let u = 0, v = 0;
    while (u === 0) u = this.next();
    while (v === 0) v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  weighted(table) {
    // table: [[value, weight], ...]
    let total = 0;
    for (const [, w] of table) total += w;
    let r = this.next() * total;
    for (const [v, w] of table) {
      if ((r -= w) <= 0) return v;
    }
    return table[table.length - 1][0];
  }
}

const SYL_A = ['ka', 've', 'lo', 'thi', 'xa', 'mor', 'en', 'qu', 'sa', 'ri', 'dra', 'ny', 'os', 'tal', 'ae', 'ul', 'zen', 'cy', 'ph', 'or', 'ix', 'bel', 'an', 'syr', 'ha', 'ke', 'lum', 'vor', 'ith', 'ea', 'ro', 'nim'];
const SYL_B = ['ra', 'on', 'is', 'ae', 'ux', 'el', 'ar', 'en', 'os', 'ia', 'yr', 'um', 'eth', 'ax', 'or', 'il', 'une', 'ess', 'ath', 'ion'];
const GREEK = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Sigma', 'Tau', 'Omega'];

export function makeName(rng) {
  const style = rng.next();
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  if (style < 0.55) {
    let n = rng.pick(SYL_A);
    const k = rng.int(1, 2);
    for (let i = 0; i < k; i++) n += rng.pick(SYL_A);
    n += rng.pick(SYL_B);
    return cap(n);
  } else if (style < 0.8) {
    return cap(rng.pick(SYL_A) + rng.pick(SYL_B)) + ' ' + rng.pick(GREEK);
  } else {
    const letters = 'ABCDEFGHJKLMNPRSTVXZ';
    return (
      letters[rng.int(0, letters.length - 1)] +
      letters[rng.int(0, letters.length - 1)] +
      '-' + rng.int(100, 9999)
    );
  }
}

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV'];
