// Generates the full data description of a star system from the galaxy seed + star index.
import { RNG, hash32, makeName, ROMAN } from './rng.js';
import { STAR_CLASSES } from './galaxy.js';

const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const jitter = (rng, c, a = 0.08) => c.map((v) => Math.min(1, Math.max(0, v + rng.range(-a, a))));
const hueShift = (c, rng) => {
  // rotate color around grey axis (cheap hue rotation)
  const ang = rng.range(0, Math.PI * 2);
  const cosA = Math.cos(ang), sinA = Math.sin(ang);
  const k = 1 / Math.sqrt(3);
  const [r, g, b] = c;
  const dot = (r + g + b) * k * (1 - cosA);
  const cx = [k * (g - b) * 0 + 0, 0, 0]; // placeholder to keep linter calm
  void cx;
  const cr = [
    r * cosA + (k * (b - g)) * sinA * -1 + k * dot,
    g * cosA + (k * (r - b)) * sinA * -1 + k * dot,
    b * cosA + (k * (g - r)) * sinA * -1 + k * dot,
  ];
  return cr.map((v) => Math.min(1, Math.max(0, v)));
};

export const PLANET_TYPES = {
  lava: { label: 'Volcanic World', gas: false, base: 40 },
  barren: { label: 'Barren Rock', gas: false, base: 25 },
  desert: { label: 'Desert World', gas: false, base: 60 },
  terran: { label: 'Terran World', gas: false, base: 220 },
  ocean: { label: 'Ocean World', gas: false, base: 180 },
  ice: { label: 'Frozen World', gas: false, base: 50 },
  toxic: { label: 'Toxic World', gas: false, base: 90 },
  crystal: { label: 'Crystalline World', gas: false, base: 600 },
  shattered: { label: 'Shattered World', gas: false, base: 700 },
  gas: { label: 'Gas Giant', gas: true, base: 120 },
  icegiant: { label: 'Ice Giant', gas: true, base: 110 },
};

const LIFE = [
  'bioluminescent kelp forests drifting in shallow seas',
  'vast mats of photosynthetic microbes staining the coastlines',
  'silicon-shelled grazers migrating across the plains',
  'towering fungal spires releasing spores into the jet stream',
  'airborne gas-bladder organisms floating in great herds',
  'crystalline lattice organisms that sing at dawn',
  'amphibious hexapods building reef-like colonies',
  'carnivorous flora that track the sun',
  'a single planet-spanning mycelial network',
  'swarms of iridescent flying filter-feeders',
];
const CIV = [
  'Lights on the night side trace the outlines of abandoned cities.',
  'Orbital debris and city lights suggest a civilization — no signals answer.',
  'Geometric lights blanket the continents. Something is still awake down there.',
];
const ATMOS = {
  terran: ['Nitrogen–Oxygen', 'Breathable'],
  ocean: ['Nitrogen–Water vapour', 'Humid'],
  desert: ['Thin CO₂', 'Dusty'],
  toxic: ['Sulphuric acid', 'Corrosive'],
  lava: ['Sulphur dioxide', 'Scorching'],
  ice: ['Thin Nitrogen', 'Frigid'],
  barren: ['None', 'Vacuum'],
  crystal: ['Ionized Argon', 'Luminous'],
  shattered: ['None', 'Vacuum'],
  gas: ['Hydrogen–Helium', 'Crushing'],
  icegiant: ['Methane–Hydrogen', 'Crushing'],
};

function planetLook(type, rng) {
  // Returns shader-ready palette + parameters
  let p = {
    deep: [0.02, 0.05, 0.15], shallow: [0.05, 0.25, 0.4],
    low: [0.3, 0.3, 0.3], mid: [0.45, 0.4, 0.35], high: [0.6, 0.55, 0.5], peak: [0.9, 0.9, 0.9],
    sea: -1, scale: rng.range(1.2, 2.6), ice: 0, lava: 0, crystal: 0, craters: 0,
    clouds: 0, cloudColor: [1, 1, 1], atmo: null, atmoDensity: 0,
    bands: null, storm: 0, warp: rng.range(0.4, 1.4),
  };
  switch (type) {
    case 'terran': {
      p.sea = rng.range(0.45, 0.6);
      p.deep = jitter(rng, [0.01, 0.06, 0.2], 0.03);
      p.shallow = jitter(rng, [0.04, 0.3, 0.45], 0.06);
      let veg = jitter(rng, [0.13, 0.32, 0.08], 0.06);
      if (rng.chance(0.35)) veg = hueShift(veg, rng); // alien vegetation
      p.low = veg;
      p.mid = jitter(rng, [0.3, 0.33, 0.15], 0.07);
      p.high = jitter(rng, [0.42, 0.36, 0.28], 0.05);
      p.peak = [0.95, 0.96, 1.0];
      p.ice = rng.range(0.55, 0.85);
      p.clouds = rng.range(0.45, 0.65);
      p.atmo = jitter(rng, [0.35, 0.6, 1.0], 0.05);
      p.atmoDensity = rng.range(0.9, 1.3);
      break;
    }
    case 'ocean': {
      p.sea = rng.range(0.7, 0.82);
      p.deep = jitter(rng, [0.0, 0.04, 0.16], 0.02);
      p.shallow = jitter(rng, [0.0, 0.35, 0.45], 0.08);
      p.low = jitter(rng, [0.75, 0.7, 0.5], 0.05);
      p.mid = jitter(rng, [0.2, 0.4, 0.15], 0.05);
      p.high = [0.4, 0.38, 0.33]; p.peak = [0.95, 0.95, 1];
      p.ice = rng.range(0.6, 0.9);
      p.clouds = rng.range(0.5, 0.75);
      p.atmo = jitter(rng, [0.3, 0.55, 1.0], 0.05);
      p.atmoDensity = rng.range(1.0, 1.4);
      break;
    }
    case 'desert': {
      const base = rng.pick([[0.76, 0.52, 0.3], [0.7, 0.35, 0.18], [0.82, 0.7, 0.5], [0.55, 0.3, 0.25]]);
      p.low = jitter(rng, base.map((v) => v * 0.8));
      p.mid = jitter(rng, base);
      p.high = jitter(rng, base.map((v) => Math.min(1, v * 1.2)));
      p.peak = jitter(rng, [0.9, 0.82, 0.7]);
      p.ice = rng.chance(0.4) ? rng.range(0.8, 0.95) : 0;
      p.clouds = rng.chance(0.4) ? rng.range(0.1, 0.3) : 0;
      p.cloudColor = jitter(rng, [0.95, 0.85, 0.7]);
      p.atmo = jitter(rng, [1.0, 0.65, 0.4], 0.06);
      p.atmoDensity = rng.range(0.4, 0.8);
      p.craters = rng.range(0, 0.3);
      break;
    }
    case 'barren': {
      const g = rng.range(0.25, 0.5);
      const tint = [rng.range(0.9, 1.1), 1, rng.range(0.85, 1.05)];
      p.low = [g * 0.6 * tint[0], g * 0.6, g * 0.6 * tint[2]];
      p.mid = [g * tint[0], g, g * tint[2]];
      p.high = [g * 1.3 * tint[0], g * 1.3, g * 1.3 * tint[2]];
      p.peak = [g * 1.6, g * 1.6, g * 1.6];
      p.craters = rng.range(0.6, 1.0);
      break;
    }
    case 'lava': {
      p.low = [0.05, 0.03, 0.03]; p.mid = [0.12, 0.09, 0.08];
      p.high = [0.22, 0.18, 0.16]; p.peak = [0.35, 0.3, 0.28];
      p.lava = rng.range(0.6, 1.0);
      p.atmo = [1.0, 0.4, 0.15]; p.atmoDensity = rng.range(0.4, 0.9);
      p.clouds = rng.chance(0.5) ? rng.range(0.15, 0.35) : 0;
      p.cloudColor = [0.3, 0.25, 0.22];
      break;
    }
    case 'ice': {
      p.sea = rng.chance(0.5) ? rng.range(0.3, 0.45) : -1;
      p.deep = [0.1, 0.2, 0.35]; p.shallow = [0.4, 0.65, 0.8];
      p.low = jitter(rng, [0.75, 0.85, 0.95], 0.05); p.mid = [0.85, 0.9, 0.97];
      p.high = jitter(rng, [0.6, 0.72, 0.85], 0.06); p.peak = [1, 1, 1];
      p.craters = rng.range(0, 0.5);
      p.atmo = [0.6, 0.8, 1.0]; p.atmoDensity = rng.range(0.2, 0.5);
      break;
    }
    case 'toxic': {
      p.sea = rng.range(0.35, 0.55);
      p.deep = jitter(rng, [0.15, 0.2, 0.02]); p.shallow = jitter(rng, [0.5, 0.6, 0.05]);
      p.low = jitter(rng, [0.4, 0.38, 0.15]); p.mid = jitter(rng, [0.55, 0.5, 0.2]);
      p.high = [0.35, 0.3, 0.2]; p.peak = [0.7, 0.68, 0.4];
      p.clouds = rng.range(0.55, 0.85);
      p.cloudColor = jitter(rng, [0.85, 0.85, 0.45]);
      p.atmo = jitter(rng, [0.75, 0.9, 0.3]); p.atmoDensity = rng.range(1.2, 1.7);
      break;
    }
    case 'crystal': {
      const c = hueShift([0.3, 0.9, 1.0], rng);
      p.low = c.map((v) => v * 0.15); p.mid = c.map((v) => v * 0.35);
      p.high = c.map((v) => v * 0.6); p.peak = c;
      p.crystal = rng.range(0.7, 1.2);
      p.atmo = c; p.atmoDensity = rng.range(0.4, 0.8);
      break;
    }
    case 'shattered': {
      p.low = [0.15, 0.12, 0.1]; p.mid = [0.3, 0.26, 0.22]; p.high = [0.45, 0.4, 0.35]; p.peak = [0.6, 0.55, 0.5];
      p.lava = rng.range(0.8, 1.3); p.craters = 0.6;
      break;
    }
    case 'gas': {
      const palettes = [
        [[0.85, 0.72, 0.55], [0.65, 0.42, 0.28], [0.95, 0.9, 0.8], [0.6, 0.3, 0.2]],
        [[0.9, 0.82, 0.6], [0.75, 0.62, 0.4], [0.98, 0.95, 0.85], [0.8, 0.7, 0.5]],
        [[0.55, 0.35, 0.7], [0.3, 0.15, 0.45], [0.85, 0.7, 0.95], [0.9, 0.5, 0.7]],
        [[0.3, 0.55, 0.6], [0.15, 0.3, 0.4], [0.75, 0.9, 0.9], [0.9, 0.7, 0.4]],
        [[0.75, 0.35, 0.25], [0.4, 0.12, 0.1], [0.95, 0.75, 0.55], [1.0, 0.9, 0.7]],
      ];
      const pal = rng.pick(palettes).map((c) => jitter(rng, c, 0.06));
      p.bands = pal;
      p.storm = rng.chance(0.6) ? rng.range(0.5, 1) : 0;
      p.atmo = jitter(rng, pal[2], 0.05); p.atmoDensity = rng.range(0.7, 1.1);
      break;
    }
    case 'icegiant': {
      const base = rng.pick([[0.45, 0.75, 0.9], [0.3, 0.5, 0.95], [0.5, 0.85, 0.8]]);
      p.bands = [jitter(rng, base), jitter(rng, base.map((v) => v * 0.75)), jitter(rng, base.map((v) => Math.min(1, v * 1.15))), [0.9, 0.95, 1]];
      p.storm = rng.chance(0.3) ? rng.range(0.4, 0.8) : 0;
      p.atmo = base; p.atmoDensity = rng.range(0.9, 1.2);
      break;
    }
  }
  return p;
}

function chooseType(rng, ratio) {
  if (rng.chance(0.015)) return 'crystal';
  if (rng.chance(0.012)) return 'shattered';
  if (ratio < 0.45) return rng.weighted([['lava', 5], ['barren', 3], ['gas', 1]]);
  if (ratio < 0.8) return rng.weighted([['desert', 5], ['toxic', 3], ['barren', 2], ['lava', 1], ['gas', 1]]);
  if (ratio < 1.35) return rng.weighted([['terran', 4], ['ocean', 3], ['desert', 2], ['toxic', 1.5], ['barren', 1]]);
  if (ratio < 2.6) return rng.weighted([['gas', 4], ['barren', 2], ['ice', 2], ['desert', 1], ['icegiant', 1]]);
  return rng.weighted([['gas', 3], ['icegiant', 3], ['ice', 3], ['barren', 1]]);
}

function radiusFor(type, rng) {
  switch (type) {
    case 'gas': return rng.range(28, 55);
    case 'icegiant': return rng.range(18, 30);
    case 'terran': case 'ocean': return rng.range(7, 12);
    case 'barren': return rng.range(3, 8);
    default: return rng.range(5, 11);
  }
}

export function generateSystem(galaxy, index) {
  const rng = new RNG(hash32(galaxy.seed, index, 777));
  const clsId = galaxy.cls[index];
  const cls = STAR_CLASSES[clsId];
  const name = galaxy.starName(index);
  const isCore = index === 0;
  const star = {
    cls: clsId,
    label: cls.label,
    kind: cls.name,
    color: jitter(rng, cls.color, 0.03),
    radius: isCore ? 260 : cls.radius * rng.range(0.85, 1.2),
    lum: cls.lum * rng.range(0.8, 1.25),
    temp: Math.round(cls.temp * rng.range(0.9, 1.1)),
    seed: rng.range(0, 100),
    value: Math.round(60 + cls.lum * 40 + (clsId >= 7 ? 400 : 0) + (isCore ? 10000 : 0)),
  };
  if (isCore) star.kind = 'Supermassive Black Hole';
  const sys = { index, name, star, planets: [], belts: [], anomalies: [], companion: null };

  // Binary companion
  if (clsId >= 3 && clsId <= 6 && rng.chance(0.16)) {
    const c2 = STAR_CLASSES[rng.int(Math.max(3, clsId), 6)];
    sys.companion = {
      color: jitter(rng, c2.color, 0.03), radius: c2.radius * rng.range(0.6, 0.95),
      kind: c2.name, label: c2.label, orbit: star.radius * rng.range(4, 7), period: rng.range(120, 260), phase: rng.range(0, 6.28),
    };
  }

  // Planets
  let count;
  if (isCore) count = 0;
  else if (clsId === 9) count = rng.int(0, 3);
  else if (clsId === 8) count = rng.int(0, 2);
  else if (clsId === 7) count = rng.int(0, 4);
  else if (clsId <= 1) count = rng.int(1, 5);
  else count = rng.int(2, 9);

  const hz = 650 * Math.sqrt(star.lum);
  let orbit = Math.max(star.radius * 4.5, 260) * rng.range(1, 1.4) + (sys.companion ? sys.companion.orbit * 1.6 : 0);
  if (clsId === 9) orbit = Math.max(orbit, 1400);
  const usedNames = new Set();
  for (let i = 0; i < count; i++) {
    const ratio = orbit / hz;
    let type = chooseType(rng, ratio);
    if (clsId >= 7 && (type === 'terran' || type === 'ocean')) type = 'ice';
    const radius = radiusFor(type, rng);
    const look = planetLook(type, rng);
    const temp = Math.round(288 * Math.pow(1 / Math.max(0.05, ratio), 0.5) * (type === 'lava' ? 1.6 : 1));
    const life = (type === 'terran' && rng.chance(0.7)) || (type === 'ocean' && rng.chance(0.55)) || (type === 'toxic' && rng.chance(0.12)) || (type === 'crystal' && rng.chance(0.3));
    const civ = life && rng.chance(0.12);
    const pName = rng.chance(0.25) ? makeName(rng) : `${name} ${ROMAN[i]}`;
    usedNames.add(pName);
    const planet = {
      id: `p${i}`, type, label: PLANET_TYPES[type].label, name: pName, radius, orbit,
      phase: rng.range(0, Math.PI * 2),
      period: 900 * Math.pow(orbit / 1000, 1.5) * rng.range(0.8, 1.2) + 120,
      incl: rng.gauss() * 0.04,
      tilt: rng.gauss() * 0.35,
      spin: rng.range(0.004, 0.03) * (rng.chance(0.1) ? -1 : 1),
      seed: [rng.range(-100, 100), rng.range(-100, 100), rng.range(-100, 100)],
      look, temp, life: life ? rng.pick(LIFE) : null, civ: civ ? rng.pick(CIV) : null,
      gravity: +(radius / 9 * rng.range(0.6, 1.4)).toFixed(2),
      atmosphere: ATMOS[type][0], climate: ATMOS[type][1],
      rings: null, moons: [],
    };
    if (civ) look.city = 1;
    planet.value = Math.round(PLANET_TYPES[type].base * rng.range(0.8, 1.3) + (life ? 600 : 0) + (civ ? 1800 : 0));
    // rings
    const ringChance = PLANET_TYPES[type].gas ? 0.5 : 0.06;
    if (rng.chance(ringChance)) {
      const base = PLANET_TYPES[type].gas && look.bands ? look.bands[2] : [0.7, 0.65, 0.6];
      planet.rings = {
        inner: radius * rng.range(1.3, 1.6), outer: radius * rng.range(2.0, 3.0),
        color: jitter(rng, base, 0.1), color2: jitter(rng, [0.5, 0.45, 0.4], 0.12), seed: rng.range(0, 100),
        opacity: rng.range(0.55, 0.95),
      };
    }
    // moons
    const moonCount = PLANET_TYPES[type].gas ? rng.int(1, 5) : rng.int(0, 2);
    let mOrbit = (planet.rings ? planet.rings.outer : radius) * rng.range(1.6, 2.2);
    for (let m = 0; m < moonCount; m++) {
      const mt = rng.weighted([['barren', 5], ['ice', 3], ['lava', 1], ['desert', 1], ['toxic', 0.4]]);
      const mr = Math.min(radius * 0.35, rng.range(1.2, 4.5));
      planet.moons.push({
        id: `p${i}m${m}`, type: mt, label: 'Moon — ' + PLANET_TYPES[mt].label, name: `${planet.name} ${String.fromCharCode(97 + m)}`,
        radius: mr, orbit: mOrbit + mr, phase: rng.range(0, 6.28), period: rng.range(40, 140) * Math.sqrt(mOrbit / 30),
        incl: rng.gauss() * 0.12, spin: rng.range(0.005, 0.02),
        seed: [rng.range(-100, 100), rng.range(-100, 100), rng.range(-100, 100)],
        look: planetLook(mt, rng), temp: temp, life: null, civ: null, gravity: +(mr / 9).toFixed(2),
        atmosphere: ATMOS[mt][0], climate: ATMOS[mt][1], rings: null, moons: [],
        value: Math.round(PLANET_TYPES[mt].base * 0.6),
      });
      mOrbit += mr * 2 + rng.range(4, 14) + radius * 0.4;
    }
    sys.planets.push(planet);
    // asteroid belt between orbits
    const prev = orbit;
    orbit *= rng.range(1.5, 1.95);
    if (rng.chance(0.18) && sys.belts.length < 2) {
      const mid = (prev + orbit) / 2;
      sys.belts.push({ radius: mid, width: (orbit - prev) * 0.18, count: rng.int(1800, 3200), seed: rng.range(0, 1000), color: jitter(rng, [0.45, 0.4, 0.36], 0.08) });
      orbit *= 1.25;
    }
  }
  if (count === 0 && clsId !== 9 && rng.chance(0.6)) {
    sys.belts.push({ radius: star.radius * 8, width: star.radius * 2, count: 2500, seed: rng.range(0, 1000), color: [0.5, 0.45, 0.4] });
  }
  sys.extent = Math.max(orbit, 2500);

  // Anomalies — the unknown
  const anomalyRoll = rng.next();
  const pushAnomaly = (kind) => {
    const r = rng.range(sys.extent * 0.15, sys.extent * 0.6) + star.radius * 6;
    const a = rng.range(0, Math.PI * 2);
    sys.anomalies.push({
      id: `a${sys.anomalies.length}`, kind,
      pos: [Math.cos(a) * r, rng.gauss() * r * 0.06, Math.sin(a) * r],
      seed: rng.range(0, 1000),
    });
  };
  if (!isCore) {
    if (anomalyRoll < 0.08) pushAnomaly('monolith');
    else if (anomalyRoll < 0.16) pushAnomaly('derelict');
    else if (anomalyRoll < 0.23) pushAnomaly('leviathan');
    else if (anomalyRoll < 0.27) pushAnomaly('wormhole');
    else if (anomalyRoll < 0.31 && clsId <= 6) pushAnomaly('dyson');
    else if (anomalyRoll < 0.36) pushAnomaly('beacon');
    if (clsId === 9 && rng.chance(0.5)) pushAnomaly('monolith');
  }
  return sys;
}

export const ANOMALY_INFO = {
  monolith: { label: 'Precursor Monolith', value: 1500, desc: 'A slab of perfect darkness, four-dimensionally folded. It reacts to your scanner.' },
  derelict: { label: 'Derelict Vessel', value: 900, desc: 'A drifting hull of unknown origin. Power signatures flicker in its spine. Salvageable fuel detected.' },
  leviathan: { label: 'Void Leviathans', value: 1600, desc: 'Colossal luminous organisms drifting between worlds, feeding on starlight.' },
  wormhole: { label: 'Einstein–Rosen Bridge', value: 1200, desc: 'A stable wormhole. Its far mouth opens somewhere deep in the galaxy. Fly into it to traverse.' },
  dyson: { label: 'Dyson Lattice', value: 2500, desc: 'An unfinished megastructure encircling the star. Its builders vanished mid-construction.' },
  beacon: { label: 'Precursor Beacon', value: 700, desc: 'An ancient navigation buoy, still transmitting. It reveals a waypoint toward the core.' },
};
