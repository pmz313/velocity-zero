# VELOCITY // ZERO — Game Design Document (v5.0 — Grand Metropolis, Shaders, Water-Running & Real-World Architecture)

**Local-First Three.js Third-Person Speedster Free-Runner, Infinite Voxel Sandbox & Rescue/Crime-Response Action Game**

---

## 1. High Concept & Vision

- **Title:** VELOCITY // ZERO (`v5.0 GRAND`)
- **Genre:** 3D Third-Person Speedster Free-Runner, Infinite Voxel Sandbox & Rescue/Crime-Response Action *(Future: Arcade Racing & Multiplayer)*
- **High Concept:** Tear across an infinite, Minecraft-style seeded sunlit voxel metropolis inspired by **New York, San Francisco, and Tokyo** architecture — climbing 90° Art Deco spires and 78 m Golden-Gate-style suspension bridge towers, carving razor-sharp turns with crackling speedster lightning streaks, and hydro-running across a shimmering GLSL Grand Solar Lake (where stopping makes you sink and respawn on the nearest dry shore).
- **Platform & Safety:** Self-contained, local-first single-file HTML/JS build (`dist/velocity-zero.html`, ~755 KB) using bundled Three.js, custom GLSL shaders, procedural PBR textures, and procedural Web Audio API synthesis. Zero backend calls, zero tracking, zero external runtime asset fetches, and `localStorage`-only persistence.

---

## 2. Upgraded Shaders, PBR Textures & Lighting Pipeline (`v5.0`)

- **Procedural PBR Texture Library (`src/world/ProceduralTextures.js`):** 100% local-first tileable `CanvasTexture` PBR sets (`map`, `bumpMap`, `roughnessMap`, `emissiveMap`) cached and shared across all chunks:
  - Gritty road asphalt, chamfered concrete sidewalk pavers, precast concrete facade courses, reflective curtain-wall glass mullions with lit office interiors, NYC terracotta masonry brick with limestone cornices, Tokyo vertical illuminated neon signage blades, Solar-Vermilion riveted suspension bridge steel, double-yellow-striped highway bridge deck, chevron launch ramps, dappled park grass & voxel foliage, carbon-weave speedster armor, and reinforced destructible cargo crates.
- **Procedural Reflections (`createProceduralEnvMap`):** `THREE.PMREMGenerator` over a procedural sky-and-sun dome provides crisp real-time sky/sun reflections on skyscraper glass, speedster armor, suspension bridge steel, and water.
- **Custom GLSL Atmospheric Sky Dome (`src/vfx/VfxPool.js`):** Rayleigh sky gradient, glowing Mie solar corona + crisp sun disc, drifting 4-octave FBM procedural clouds, and seamless weather-preset synchronization (`Golden Noon`, `Solar Dawn`, `Amber Dusk`, `Solar Overcast`).
- **Custom GLSL Animated Lake Water (`src/world/VoxelCityFramework.js`):** Multi-octave vertex/normal ripples, Fresnel sky reflection, directional sun specular sparkles, turquoise-to-sapphire depth gradient, animated shoreline foam bands, and interactive radial hydro-wake rings tracking the runner's live position & speed.
- **Upgraded Multi-Light Rig:** `ACESFilmicToneMapping` (`SRGBColorSpace`), player-tracking `2048×2048` `PCFSoftShadowMap` directional sun (`88m` texel-snapped frustum), cool architectural rim backlight, and a dynamic tier-colored **Speedster Aura `PointLight`** illuminating surrounding facades, water, and asphalt.

---

## 3. Real-World Architectural Grammar (NYC · San Francisco · Tokyo)

- **New York (`NYC_ART_DECO` & `NYC_BRICK`):** 1916-zoning stepped Art Deco skyscrapers with vertical limestone pilasters, stainless steel crowns, and illuminated needle spires (Empire State / Chrysler inspired), plus terracotta brick mid-rises topped with classic wooden barrel rooftop water towers on steel stilts.
- **San Francisco (`SF_PYRAMID` & Golden Gate Suspension Bridge):** Tapered white crushed-quartz pyramid towers with iconic twin mid-level elevator wings and Crown Jewel spires (Transamerica Pyramid inspired), paired with the monumental **Grand Solar Suspension Bridge**.
- **Tokyo (`TOKYO_SHINJUKU`):** Sheer reflective glass curtain-wall skyscrapers with cantilevered vertical illuminated neon signage blades, twin split-crown high-rises, and rooftop billboard frames (Shinjuku / Shibuya inspired).

---

## 4. Grand Solar Lake, Monumental Suspension Bridge & Water-Running Physics

- **Grand Solar Lake (`308m × 216m` open water, `322m × 230m` basin):** Located directly north of Grand Plaza (`x ∈ [-154, +154]`, `z ∈ [-292, -76]`, `WATER_Y = -0.35m`), framed by 7m dry concrete seawall promenades, south shore waterfront launch ramps, and floating solar marker buoys.
- **Monumental Solar Suspension Bridge (`x = 0`):**
  - Open landscaped South (`bx=0, bz=-1`) & North (`bx=0, bz=-7`) waterfront bridgehead plazas.
  - Smooth 48m South (`dir: '-z'`) and North (`dir: '+z'`) approach ramps rising to the 170m elevated highway deck (`y = 14m`) lined with Hyper-Boost Pads and aerial Speed Rings.
  - **Twin 78m Climbable H-Frame Suspension Pylons** (`z = -138, -230`) seated flush with the deck shoulders (`wallRunnable: true`) so runners can sprint 90° straight up either tower to `y = 78m`.
  - Sweeping parabolic catenary main steel cables (`THREE.TubeGeometry`) and vertical steel suspender hangers every `7m`.
- **Water-Running, Sinking & Nearby Shore Respawn (`SpeedsterController` + `PhysicsWorld`):**
  - Sprinting onto the lake at `>= 20 m/s` (`72 km/h`) engages **Hydro-Running (`HYDRO-RUN · KEEP MOVING!`)** across the GLSL water surface with twin hydro-spray rooster tails, ripple wakes, splash audio, and full zero-coyote-time water jumps.
  - Slowing below `20 m/s` or stopping breaks surface tension (**`SPEED TOO LOW — SINKING!`**), pulling the runner down through the water column and automatically respawning them on the **nearest dry shoreline or bridge approach** (`PhysicsWorld.findNearestDryShore` vs nearby `lastDrySafePos`) — never resetting far away to origin.

---

## 5. Sharper Turning, Camera Pursuit & Lightning Streak VFX

- **Razor-Sharp Angular Turning (`SpeedsterController`):** True angular velocity redirection (`21 rad/s` ground, `16.5 rad/s` boosting, `14 rad/s` on water, boosted slide & air-carve authority) preserves speed through tight 90° and 180° turns with expressive banking (`±0.66 rad`).
- **Spin-Free Auto-Follow Camera:** Speed-scaled chase yaw (`2.2 rad/s` pure strafe, up to `4.2 rad/s` carving, `5.2 rad/s` straight lock-in) plus zero-lag pursuit framing keeps the speedster centered through rapid whip turns without donut spin-out.
- **Upgraded Lightning Streak VFX (`VfxPool`):**
  - **20 Pooled 3D Crackling Lightning Bolts (`PooledLightningBolt`):** Jagged multi-segment additive 3D arcs ripping behind shoulders/limbs and snapping down onto asphalt, vertical skyscraper facades, and lake water — surging on sharp turns, boosts, and Hyper Mach velocity.
  - **Screen-Space Electric Lightning & Optical Blur:** Jagged peripheral lightning bolts on `#speedlines-canvas` (`> 100 km/h`) paired with chromatic radial warp streaks and radial-masked `backdrop-filter: blur(...)`.

---

## 6. Verified v5.0 Benchmarks (`npm run audit` & Live Playtest)

- **Physics & Streaming Audit (`scripts/audit-game.mjs`):**
  - Seed determinism verified (`SOLAR-777` vs `APEX-404`).
  - **0 walkthroughs** across `265` solid boxes, `6` 3D ramps (`-z` & `+z`), and `2` intact Tier 2–3 props.
  - **Water-Running + Stop-to-Sink + Nearby Shore Respawn** verified (`63.3 m` to nearest shore).
  - **Sharp 90° Turn + Camera Chase**, **78 m Suspension Bridge Pylon 90° Climb** (`78.6 m`), and **`994 m` Infinite Chunk Streaming** (`+100` gen / `-66` unload, `active = 34`) verified at **`0.1449 ms/tick`**.
- **Live Browser Playtest:** **0 console errors**, `102–237` draw calls, verified `HYDRO-RUN · KEEP MOVING!`, `SPEED TOO LOW — SINKING!`, automatic nearby dry shoreline respawn (`30.7, 0.0, -76.0`), bridge crossing, sharp carving, and crackling lightning streaks up to `323 km/h`.
