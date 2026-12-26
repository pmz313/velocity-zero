# VELOCITY // ZERO (`v4.0 INFINITE`)

A self-contained, local-first Three.js third-person speedster free-running & sandbox game set in an **Infinite Seeded Voxel Metropolis** — featuring Minecraft-style deterministic chunk streaming, 90° vertical skyscraper running, Hyper-velocity peripheral motion blur, multi-tier destruction, reactive crowds, and strict zero-coyote-time physics.

## Features
- **Minecraft-Style Infinite Chunk Streaming:** Deterministic `92m × 92m` chunks (`5×5` active window, unload hysteresis, `<= 2` chunks/frame budget, shared GPU geometry & palette) that continuously generate ahead and unload behind with zero leaks.
- **Seeded World Generation:** Shareable RNG seeds (`SOLAR-777`, `APEX-404`, `NEO-9000`, `ZENITH-1`, custom strings, or Randomize) with smooth 2D district biomes (`Grand Plaza`, `Downtown Core`, `Midtown`, `Civic Park`, `Industrial Metro`).
- **90° Vertical Skyscraper Running & Strict Zero-Coyote-Time Physics:** 60 Hz fixed-timestep controller with `isGrounded === true` jump validation, `>= 98%` wall-climb momentum retention, synchronized wall camera alignment, and multi-tier setback rooftop chaining.
- **Hyper-Velocity Feel:** Four velocity tiers (`CRUISE`, `OVERDRIVE`, `SUPERSONIC`, `HYPER` up to `390 km/h`), radial speedlines, optical peripheral motion blur, pooled ribbons/afterimages/sparks, and 100% procedural Web Audio synthesis.
- **Modes & Tools:** Free Roam Infinite, Ranked Circuit (origin checkpoint loop + local ghosts), Sandbox Playground (real-time physics mutators & world spawners), Debug Telemetry Drawer with collider wireframes, and desktop/touch/foldable/gamepad controls.
- **Local-First Single-File Build:** Bundles cleanly into a standalone offline HTML file (`dist/velocity-zero.html` & `index.html`) with zero runtime network requests.

## Quick Start

```bash
npm install
npm run audit   # Verify determinism, 0 walkthroughs, 90° wall-climbing & infinite chunk streaming
npm run build   # Bundle standalone dist/velocity-zero.html
```

Open `index.html` or `dist/velocity-zero.html` directly in any modern WebGL browser (or serve locally with `python3 -m http.server 8765 --directory dist`).

## Documentation
- [Game Design Document (v4.0 Master Blueprint)](docs/VELOCITY_ZERO_GDD_v4.md)
- [Infinite Seeded Voxel City Framework](docs/VOXEL_CITY_FRAMEWORK.md)
