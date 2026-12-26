# VELOCITY // ZERO (`v5.0 GRAND METROPOLIS`)

A self-contained, local-first Three.js third-person speedster free-running & sandbox game set in an **Infinite Seeded Voxel Metropolis** inspired by **New York, San Francisco, and Tokyo** architecture — featuring custom GLSL atmospheric sky & animated lake water shaders, procedural PBR textures, a landmark **Grand Solar Lake & 78 m Suspension Bridge**, **water-running physics (stop and you sink!)**, 90° vertical skyscraper climbing, razor-sharp turning, and crackling speedster lightning streaks.

## Features
- **Real-World Architectural Metropolis:** Procedural **NYC Art Deco** setback spires & brick rooftop water towers, **San Francisco** Transamerica-inspired quartz pyramids & Golden-Gate-style riveted steel suspension bridge, and **Tokyo Shinjuku/Shibuya** reflective glass towers with cantilevered vertical neon signage blades.
- **Grand Solar Lake & Water-Running Physics:** `308m × 216m` animated GLSL lake with ripples, Fresnel sky reflections, shoreline foam, and live runner hydro-wakes. Sprint across the water at `72+ km/h` (`HYDRO-RUN`), launch zero-coyote jumps off the surface, or stop to sink and automatically respawn at the nearest dry shoreline.
- **Monumental 78 m Suspension Bridge:** Smooth South/North approach ramps, 170 m elevated double-yellow highway deck with Hyper-Boost pads & Speed Rings, parabolic catenary steel cables, and 90° climbable twin H-frame steel pylons.
- **Upgraded Shaders, PBR Textures & Lightning VFX:** Local-first procedural PBR texture library + PMREM environment reflections, custom GLSL Rayleigh/Mie sky dome with drifting clouds, 20 pooled 3D crackling speedster lightning streaks, screen-space peripheral electric arcs, optical motion blur, and dynamic tier-colored runner aura lighting.
- **Minecraft-Style Infinite Chunk Streaming:** Deterministic `92m × 92m` chunks (`5×5` active window, unload hysteresis, `<= 2` chunks/frame) running at `~0.14 ms/tick`.
- **Razor-Sharp Turning & Auto-Follow Camera:** High-grip angular redirection (`21 rad/s`) with spin-free speed-scaled camera chase, strict zero-coyote-time jumps, Sandbox Playground, Debug Telemetry Drawer, and desktop/touch/foldable/gamepad support.

## Quick Start

```bash
npm install
npm run audit   # Verify determinism, 0 walkthroughs, water-running/sinking, sharp turning, bridge pylon climb & infinite streaming
npm run build   # Bundle standalone offline dist/velocity-zero.html
```

Open `index.html` or `dist/velocity-zero.html` in any modern WebGL browser (or serve locally with `python3 -m http.server 8765 --directory dist`).

## Documentation
- [Game Design Document (v5.0 Master Blueprint)](docs/VELOCITY_ZERO_GDD_v5.md)
- [Infinite Seeded Voxel City Framework (v5.0)](docs/VOXEL_CITY_FRAMEWORK.md)
