# VOIDWAKE — Into the Unknown

A breathtaking procedural space exploration game that runs in the browser. Every galaxy, star, world, moon, ring system and anomaly is generated deterministically from a single seed, and the universe has no end. When you reach the core of one galaxy you cross into the next.

Built with **Three.js**, hand-written **GLSL**, the **Web Audio API** and **Vite**. There are no image or audio assets: everything you see and hear is generated in code.

![VOIDWAKE](docs/screenshot.png)

| Volcanic world | Galaxy map | Hyperspace |
| --- | --- | --- |
| ![](docs/volcanic.png) | ![](docs/map.png) | ![](docs/hyperspace.png) |

## Features

### A universe you can actually travel
- **48,000 real, visitable stars per galaxy.** Spiral arms, a dense bulge and a supermassive black hole at the core. Every point of light you see in the sky is a star you can fly to.
- **True parallax sky.** The night sky is rendered from the galaxy catalogue as seen from where you are. Constellations shift as you travel, and the Milky-Way-style band is ray-marched through the galaxy's density field, so the glowing core always sits in the right direction.
- **Endless galaxies.** Cross the event horizon at the galactic core to be reborn in a new procedurally generated galaxy, keeping your ship and upgrades.
- **Interactive 3D galaxy map** with A* route plotting, a jump-range bubble, your travel trail, beacon waypoints and a one-click route to the core.

### Worlds
- **11 planet types**: terran (sometimes with alien-hued vegetation), ocean, desert, volcanic, frozen, toxic, barren, crystalline, shattered, gas giants and ice giants.
- **Fragment-level procedural terrain** using domain-warped fBm, ridged mountains, craters and derivative bump mapping. Detail scales with distance (adaptive octaves), so worlds stay crisp from orbit to low altitude.
- **Ray-marched atmospheres** with sunset scattering, animated cloud layers, specular oceans, polar caps, glowing lava rivers, crystal veins and city lights on the night side of inhabited worlds.
- **Shadowed planetary rings** (the planet casts its shadow on the ring, and the ring casts its shadow on the planet), plus moons and asteroid belts.

### Stars and phenomena
- Granulated, limb-darkened stars with animated coronas and lens flares, across O/B/A/F/G/K/M stars, white dwarfs, binaries and **pulsars** with sweeping relativistic jets.
- **Black holes** with Doppler-beamed accretion disks and screen-space gravitational lensing that forms an Einstein ring and a photon ring.

### The unknown
- **Precursor Monoliths**: each one holds a fragment of the story of the Hum.
- **Precursor Beacons** mark waypoints toward the core.
- **Void Leviathans**: colossal bioluminescent creatures that sing.
- **Derelict vessels** you can salvage for fuel and hull.
- **Wormholes**: fly through them to cross hundreds of light-years at once.
- **Dyson lattices**: unfinished megastructures around their stars.
- **The Cradle**: the supermassive black hole at the galactic core, ringed by colossal monoliths.

### Flight and progression
- Mouse-steered 6-DOF flight with a **gravity-well speed limit**. You can cross a system in seconds, then glide slowly into low orbit.
- Autopilot, targeting, scanning, fuel scooping (watch your heat), hull damage, an emergency jump and recovery.
- Data earned from discoveries buys upgrades: drive range, fuel tanks, engines, scanner and thermal shielding.
- Xenocodex of discoveries, story fragments and journey stats. Progress saves automatically to local storage.
- Hyperspace tunnel, chase and cockpit cameras, photo mode, bloom, ACES tone mapping, film grain and dynamic resolution scaling.

### Sound
A fully procedural soundtrack: an evolving drone and generative melody that change with each star system, plus engine rumble, stellar roar, scanner sweeps, the FSD charge, the hyperspace roar, leviathan song and the Hum itself.

## Controls

| Action | Key |
| --- | --- |
| Steer | Mouse offset from the screen centre (or arrow keys) |
| Throttle | `W` / `S`, mouse wheel · `X` full stop |
| Roll | `A` / `D` (or `Q` / `E`) |
| Boost | `Shift` |
| Target ahead / cycle | `T` / `Tab` |
| Autopilot to target | `G` |
| Scan target | Hold `F` |
| Galaxy map / jump | `M` / `J` |
| Codex / upgrades / help | `C` / `U` / `H` |
| Camera / photo mode | `V` / `P` |
| Orbit lines / headlight / hide HUD | `O` / `L` / `K` |
| Menu | `Esc` |

## Running

```bash
npm install
npm run dev      # http://localhost:5175 (bound to 0.0.0.0)
npm run build    # production build in dist/
```

A WebGL2-capable GPU is recommended. Resolution adapts automatically to keep the frame rate smooth.

## Project layout

```
src/
  main.js          game loop, state, flight, HUD, jumps, story
  galaxy.js        galaxy catalogue generation, spatial hash, A* routing, story
  systemgen.js     star system / planet / anomaly data generation
  system.js        scene graph for a system (stars, worlds, rings, anomalies)
  ship.js          procedural ship model + flight model
  map.js           interactive 3D galaxy map
  post.js          lensing, lens flare, bloom, tone mapping, grade
  audio.js         procedural Web Audio soundscape
  ui.js            HUD overlays, codex, upgrades, menus
  shaders/         GLSL noise + all custom materials
```
