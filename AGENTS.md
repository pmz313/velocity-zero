---
description: Core gameplay physics, minimal UI/HUD, VFX, and architecture invariants for VELOCITY // ZERO.
---

# VELOCITY // ZERO — Project Rules

## Gameplay & Physics Invariants
- **Strict 0 ms Coyote Time**: Never add jump grace or coyote time to Free Roam, Race, or Ranked modes. Jumping requires `isGrounded === true` on the active 60 Hz fixed-timestep tick (pre-land jump buffering is allowed; grace is strictly an opt-in, visibly badged Sandbox toggle).
- **Ballistic Jump Momentum**: Preserve launch heading and speed in mid-air. Never allow mid-air steering or "flying" direction changes after takeoff.
- **Ground Handling & Traversal**: Keep high-speed turbo ground turning sharp and responsive, prevent low street curbs from snagging horizontal speed, preserve momentum onto 90° wall-runs/climbs, and keep water-running active above threshold speed (sinking triggers nearby shore respawn).
- **Zero Walkthrough Colliders**: Every solid building, bridge pylon, ramp, and intact destructible prop must have matching physics colliders verified by `npm run audit`.

## UI, Menus & HUD Minimalism
- **Keep Button Counts Minimal**: Avoid grids of redundant buttons or repeated settings controls.
  - **Title Screen**: 1 primary CTA (`Play`) + Mode dropdown + collapsed native `<details>` disclosure for seed/options.
  - **Gameplay Top-Right Bar**: Maximum 2 buttons (`Restart` icon + `Menu`). Route Sandbox (`B`), Debug (`F3`), and Sound through the Pause Menu and hotkeys.
  - **Drawers (Pause, Sandbox, Debug)**: Group secondary controls into collapsed `<details>` accordions and compact `<select>` dropdowns instead of button grids. Always set `flex-shrink: 0` on children of flex-column `.drawer-panel` containers so expanded `<details>` never clip vertically on short viewports (`480px` / landscape phones).
- **Uncluttered Gameplay HUD**: Keep toasts strictly single-slot and quiet during routine gameplay (no stacked toast spam). Auto-fade keyboard hint bars shortly after starting a run.

## Visuals, VFX & Performance Architecture
- **VFX & Lighting Direction**: Prefer crisp electric speed trails over heavy lightning bolts; avoid overly bright lights; keep peripheral speed blur readable at high velocity; prevent rooftop/surface Z-fighting with explicit clearance or `polygonOffset`.
- **Single-File Local-First Scope**: Focus solely on the Infinite Voxel Metropolis map. Zero backend calls, zero tracking, zero external asset fetches; `localStorage`-only persistence.
- **Rendering Budget & Tree Shaking**: Use named `three` imports inside `src/` (never `import * as THREE`) so `esbuild` tree shaking stays effective. Batch dynamic instances (debris, crowds, contact shadows, skyline impostors) into single-draw-call `InstancedMesh`es and keep chunk vertex buffers quantized (`Int16`/`Int8`/`Uint8`).
