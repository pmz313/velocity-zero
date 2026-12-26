# VELOCITY // ZERO — Game Design Document (v4.0 — Infinite Voxel Metropolis & Master Blueprint)

**Local-First Three.js Third-Person Speedster Free-Runner, Sandbox Playground & Rescue/Crime-Response Action Game**

---

## 1. High Concept & Vision

- **Title:** VELOCITY // ZERO (`v4.0 INFINITE`)
- **Genre:** 3D Third-Person Speedster Free-Runner, Infinite Voxel Sandbox & Rescue/Crime-Response Action *(Future: Arcade Racing & Multiplayer)*
- **High Concept:** Tear across an infinite, Minecraft-style seeded sunlit voxel metropolis as a kinetic speedster with ultra-responsive third-person physics, 90° vertical skyscraper running, Hyper-velocity optical motion blur, multi-tier environmental destruction, reactive urban crowds, and strict zero-coyote-time precision — where every rooftop jump is earned on the exact frame.
- **Platform & Safety:** Self-contained, local-first single-file HTML/JS build (`dist/velocity-zero.html`, ~710 KB) using bundled Three.js and procedural Web Audio API synthesis. Zero backend calls, zero tracking, zero external runtime asset fetches, and `localStorage`-only persistence (`velocity_zero_v4_metropolis`).
- **Focused Scope (v4.0 Simplification):** Legacy static course maps (`Metro Skyline`, `Harbor Overdrive`, `Global Spire`) have been retired and purged in favor of a single, unified **Infinite Seeded Voxel Metropolis** that supports **Free Roam Infinite**, **Ranked Circuit** (origin time-trial loop with checkpoints & finish gate), and **Sandbox Playground**.

### Core Pillars
1. **Unforgiving Precision:** Strict `isGrounded === true` jump checks (zero coyote time) on a 60 Hz fixed-timestep physics accumulator with clamped `dt`.
2. **True 90° Verticality & Tactile Velocity:** Seamless 90° skyscraper wall-climbing with synchronized camera direction and 100% momentum carry over multi-tier rooftop setbacks, four velocity tiers (`CRUISE`, `OVERDRIVE`, `SUPERSONIC`, `HYPER` up to `390 km/h`), dynamic FOV expansion, peripheral optical motion blur, pooled ribbons/afterimages, and speed-mapped procedural wind synthesis.
3. **Minecraft-Style Infinite Chunk Streaming:** Deterministic coordinate-hashed `92m × 92m` chunks (`2×2` city blocks) continuously generate ahead of the runner and unload behind with hysteresis and frame-budgeted streaming (`<= 2` chunks/frame) for strictly bounded GPU/CPU memory.
4. **Consequential Destruction & Civic Impact:** Multi-tier destructible props, instanced reactive urban crowds, and emergent rescue/crime-fighting dispatches balanced by Clean Line / Chaos ratings.
5. **Emergent Sandbox Play:** Real-time physics mutators, world/prop spawners, route markers, and local replay ghosts isolated from ranked records.

---

## 2. Infinite Seeded Voxel Metropolis (`VoxelCityWorld`)

Every city is deterministically generated from a human-readable seed string (default `SOLAR-777`, plus quick presets `APEX-404`, `NEO-9000`, `ZENITH-1`, custom seed entry, and Randomize):

| Parameter | Specification |
|---|---|
| **PRNG & Hashing** | FNV-1a 32-bit string hash → coordinate hash `hashCoords(seedInt, x, z, salt)` → Mulberry32 PRNG |
| **Block Pitch** | `46m` (`32m` buildable block + `14m` sunlit avenue) |
| **Chunk Size** | `92m × 92m` (`2×2` city blocks) |
| **Active Window** | `LOAD_RADIUS = 2` (`5×5 = 25` live chunks, `~460m × 460m`) |
| **Unload Hysteresis** | `UNLOAD_RADIUS = 3` (prevents border load/unload thrashing) |
| **Streaming Budget** | Nearest-first load queue, capped at `<= 2` chunks/frame during live traversal |
| **District Biomes** | Smooth 2D value noise blending `GRAND_PLAZA` (origin + climbable Solar Obelisk), `DOWNTOWN_CORE` (multi-tier setback skyscrapers up to `106m+`), `MIDTOWN` (offices, skybridges, rooftop launch ramps), `CIVIC_PARK` (fountains, plazas, voxel trees), and `INDUSTRIAL_METRO` (warehouses, boost lanes) |
| **Shared GPU Resources** | Single shared unit `BoxGeometry(1,1,1)` + shared `palette` materials + per-chunk `VoxelBatcher` (`THREE.InstancedMesh`), cleanly disposing chunk buffers and colliders on unload |

---

## 3. Modes & Sandbox Playground

- **Free Roam Infinite (Default):** Open-ended traversal across infinite chunks with live `CHUNK cx,cz · INFINITE` HUD telemetry, high-density reactive crowds & dispatches, zero timer pressure, and instant seed regeneration.
- **Ranked Circuit:** Origin-anchored competitive loop (`4` checkpoints + finish gate) with strict `0ms` coyote-time validation, local personal bests, and local ghost replay persistence.
- **Sandbox Playground (`VELOCITY PLAYGROUND`, Unranked):** Accessible from the Title Screen, Pause Drawer, or `[B]` / `Sandbox` HUD button without polluting ranked PBs:
  - **Physics Mutators:** Infinite Overdrive, Gravity Scalar (`0.35×–2.0×`), Air-Drag Scalar (`0.0×–2.0×`), Practice Jump Grace Toggle (explicitly badged `NON-STANDARD GRACE`), Time Scale (`0.25×–2.0×`), Crowd & Collateral Modes (`Reactive`, `Cheer-Only`, `Phase-Through`, `Chaos Heat`).
  - **World & Prop Spawners:** Spawn Tier 1–3 destructibles, launch ramps, boost pads, speed rings, getaway targets, or at-risk civilians ahead of the runner; one-tap reset of props/crowds/weather.
  - **Route & Ghost Lab:** Drop temporary route markers, warp back to markers/checkpoints, and record/toggle local replay ghosts.

---

## 4. Character, 3Cs & Strict Zero-Coyote-Time Physics

- **Avatar Rig (`AvatarRig`):** Articulated Solar-Cyber procedural humanoid (torso, neon visor, upper/lower limbs) driven by velocity-mapped stride cycles, forward sprint pitch lean, turn banking, landing squash-and-stretch, and `-90°` vertical surface alignment during skyscraper climbs.
- **Velocity Tiers:**
  - `CRUISE` (Cyan) → `OVERDRIVE` (Gold) → `SUPERSONIC` (Magenta/White) → `HYPER` (`>= 280 km/h` / `78+ m/s`, up to `390 km/h`, with speed cone + radial speedlines + peripheral optical motion blur).
- **Fixed-Timestep Physics (`SpeedsterController` & `PhysicsWorld`):**
  - 60 Hz fixed-timestep accumulator (`DT = 1/60`) with clamped frame `dt` and spiral-of-death tick cap.
  - **Zero Coyote Time:** Jumping strictly requires `isGrounded === true` on the active physics tick (except wall-kicks while attached to a wall, or when Sandbox Practice Grace is explicitly toggled).
  - **90° Vertical Skyscraper Climbing:** Velocity-scaled wall look-ahead (`probeDist`) seamlessly transitions horizontal sprints onto any `wallRunnable` facade, preserves `>= 98%` entry momentum, synchronizes `cameraYaw` to prevent oblique side-slip, carries full speed over 90° rooftop crests, and resets wall cooldown on rooftop crest so multi-tier setback skyscrapers chain cleanly skyward.
  - **2D Spatial Hash Grid (`24m` cells):** O(1) broadphase collision lookups for solid boxes, 3D extruded wedge ramps, prop colliders, and triggers, with O(chunk) removal via `removeChunk(chunkKey)`.
  - **Camera Collision Guard:** Sphere-cast/raycast pullback from runner to camera target prevents buildings from occluding the character; smooth `_wallCamBlend` tilt tracks vertical climbs.

---

## 5. UI Button Mapping, Foldable/Tablet Ergonomics & HUD

| Action | Desktop (KB + Mouse) | Touch / Foldable / Tablet | Gamepad | Notes |
|---|---|---|---|---|
| Move / Strafe | `WASD` / Arrows | Left Virtual Stick | Left Stick | Camera-relative running; slerp + banking |
| Camera Orbit | Mouse Delta (PointerLock / Drag) | Right Drag Zone (HUD-gated) | Right Stick | Sphere-cast pullback; ignores HUD touches |
| Jump / Wall-Kick | `Space` | `[JMP]` Thumb Pad | A / Cross | Strict `isGrounded === true` (0ms coyote) |
| Hyper Boost | `Shift` | `[BOOST]` Thumb Pad | RT / R2 | Consumes Overdrive; widens FOV + blur |
| Slide / Dive | `E` or `C` | `[SLIDE]` Thumb Pad | B / Circle | Lowers hitbox; converts slope/drop speed |
| Rescue / Takedown | `F` or Click (in-range) | Context `[ACT]` Button | X / Square | Context-gated extraction, EMP, or tackle |
| Sandbox Drawer | `B` | `Sandbox` Top-Bar Button | Y / Triangle | Opens Sandbox mutator/spawner drawer |
| Instant Restart | `R` | `Reset` Top-Bar Action | Select / View | Zero-latency reset with pooled cleanup |
| Pause / Menu | `Esc` or `P` | `Menu` Safe-Area Button | Start | Opens Pause/Seed/Settings drawer |

- **Responsive & Foldable Standards:** `100dvh` viewport framing, `env(safe-area-inset-*)` padding, Default / Left-Handed Mirrored / Pure Time-Trial HUD profiles, independent multi-touch `pointerId` tracking, DPR capping, and dirty-flagged HUD DOM updates.

---

## 6. Crowds, Dispatches, Multi-Tier Destruction, VFX & Audio

- **Batched Crowds (`CrowdAndDispatchSystem`):** Pedestrians across all active chunks render in just **2 `THREE.InstancedMesh` draw calls** (capped at `64` active agents with chunk-tagged add/remove), running decimated state machines (`STROLL → NOTICE → REACT → RESCUED / STAGGER`) with near-miss Overdrive bonuses.
- **Emergent Dispatches:** Ledge extractions, hazard containments, pursuit interceptions, and structural rescues with directional HUD beacons (bypassed in Pure Time-Trial profile).
- **Multi-Tier Destruction (`DestructionSystem`):** Tier 1 street furniture/crates, Tier 2 barriers/vehicles, and Tier 3 kiosks/spires — intact Tier 2–3 props register solid colliders until shattered at high speed, recycling debris from a bounded 160-piece pool.
- **Pooled VFX (`VfxPool`):** Twin velocity-tiered ribbons, 8 pooled Overdrive afterimages, 16 shockwave rings, 110 spark particles, Hyper velocity speed cone, 2D canvas radial speedlines, and radial-masked peripheral `backdrop-filter: blur(...)` motion blur.
- **Procedural Web Audio (`SoundEngine`):** Zero external audio files — synthesized speed-mapped wind bed, turbine hum, stride footsteps, slide friction, wall-run harmonic shimmer, combo chimes, and tiered glass/heavy impact shatters.

---

## 7. Architecture, Error Handling & Verification

### Modular Boundaries
```
src/
├── main.js                          # GameApp orchestrator, loop, camera, error guards
├── core/
│   ├── EventBus.js                  # Scoped cross-cutting signal bus
│   ├── InputManager.js              # Unified KB/Mouse/Touch/Gamepad action layer
│   ├── Storage.js                   # Schema v4 localStorage persistence with guards
│   └── DebugGizmos.js               # Ground ray, collider wireframes, camera ray
├── sim/
│   ├── PhysicsWorld.js              # 24m spatial hash, solid AABBs, 3D ramps, chunk unload
│   ├── SpeedsterController.js       # 60Hz zero-coyote controller & 90° wall-climbing
│   └── ReplaySystem.js              # Compact local ghost recorder & playback
├── world/
│   ├── VoxelCityFramework.js        # VoxelCityWorld infinite chunk-streaming engine
│   ├── AvatarRig.js                 # Articulated Solar-Cyber procedural runner
│   ├── DestructionSystem.js         # Chunk-aware Tier 1–3 props + 160-piece debris pool
│   └── CrowdAndDispatchSystem.js    # 2-draw-call instanced crowds + emergent dispatches
├── vfx/VfxPool.js                   # Pooled ribbons, sparks, afterimages, peripheral blur
├── audio/SoundEngine.js             # Procedural Web Audio API synthesizer
└── ui/
    ├── HudController.js             # Split dirty-flagged HUD, Seed Panel, Sandbox/Debug drawers
    └── styles.css                   # Safe-area, foldable, Solar-Cyber design system
```

### Resilience & Diagnostics
- Global `window.onerror`, `unhandledrejection`, and `webglcontextlost` recovery handlers; `try/catch` guards around world initialization and `localStorage`; explicit Three.js geometry/material disposal on every chunk unload; `visibilitychange` auto-pause.
- **Debug Drawer:** Live FPS/frame-time, WebGL Draw Calls & Triangles, active/generated/unloaded chunk telemetry, ground-raycast distance & zero-coyote jump verdict, toggleable collider/ray wireframes, `0.25×–2×` time scale, single-frame stepping, and sanitized JSON diagnostic export.

### Verified v4.0 Audit Benchmarks (`npm run audit`)
- **Seed Determinism:** Bit-for-bit identical geometry for identical seeds (`SOLAR-777`), distinct layouts across seeds (`APEX-404`).
- **Zero Walkthroughs:** `293` solid boxes, `10` 3D ramps, and `4` intact Tier 2–3 props verified across all loaded chunks (`0` walkthroughs).
- **90° Skyscraper Chaining:** Confirmed oblique-approach wall-climb attachment, `cameraYaw` alignment, `>= 98%` momentum preservation, and multi-tier setback skyscraper chaining to `89.0m`.
- **Infinite Chunk Streaming (`1,358m` stress sprint):** `+130` chunks generated, `-100` chunks unloaded, active window strictly bounded (`active = 30`, `maxActive = 35`), colliders strictly bounded (`solids = 475`), `0.24 ms/tick` simulation + streaming cost, and `0` browser console errors in live playtesting.

---

## 8. Future Expansion Roadmap

- **Phase 2 — Arcade Racing:** Multi-checkpoint infinite street circuits generated along chunk avenues, slipstream drafting, ghost/AI rivals, and hazard laps.
- **Phase 3 — Opt-In Multiplayer:** Deterministic fixed-timestep replay/netcode adapter with quantized transform/destruction snapshots over opt-in LAN/relay, cleanly isolated from offline local-first free-running.
