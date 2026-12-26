# VELOCITY // ZERO — Infinite Seeded Voxel City Framework (`v5.0`)

A deterministic, Minecraft-style infinite chunk-streaming procedural metropolis engine inspired by **New York, San Francisco, and Tokyo** architecture — combining procedural PBR textures, custom GLSL sky/water shaders, a landmark **Grand Solar Lake & 78 m Suspension Bridge**, 90° vertical skyscraper running, and bounded 60 FPS WebGL performance.

## 1. Architecture Pipeline (`src/world/VoxelCityFramework.js` + `src/world/ProceduralTextures.js`)

```
Seed String ("SOLAR-777")
  │
  ▼
[1] Procedural PBR & Environment Library (`ProceduralTextures.js`)
  │   • Generates shared tileable CanvasTexture PBR maps (albedo, bump, roughness, emissive):
  │     asphalt, sidewalk pavers, concrete courses, curtain-wall glass, NYC terracotta brick,
  │     Tokyo neon signage blades, Golden-Gate riveted steel, bridge deck, grass, foliage, armor.
  │   • Generates a procedural PMREM sky-and-sun reflection cubemap (`scene.environment`).
  │
  ▼
[2] Landmark Layer: Grand Solar Lake & Monumental Suspension Bridge (`_buildGrandLakeAndBridge`)
  │   • 308m × 216m open lake (x ∈ [-154, 154], z ∈ [-292, -76], WATER_Y = -0.35m) with custom
  │     GLSL animated ripple/Fresnel/foam/runner-wake water shader + PhysicsWorld waterZone.
  │   • 7m concrete seawall promenades + South/North waterfront bridgehead plazas.
  │   • Twin 78m climbable Solar-Vermilion H-frame pylons, parabolic catenary TubeGeometry cables,
  │     vertical steel hangers, 170m elevated deck (y=14m), and 48m South/North approach ramps.
  │
  ▼
[3] Minecraft-Style Infinite Chunk Streamer (`VoxelCityWorld.updateStreaming`)
  │   • 92m × 92m chunks (2×2 city blocks @ 46m pitch), LOAD_RADIUS = 2 (25 active chunks),
  │     UNLOAD_RADIUS = 3 hysteresis, nearest-first queue capped at <= 2 chunks/frame.
  │   • Smooth 2D biome noise blends DOWNTOWN_CORE, MIDTOWN, CIVIC_PARK, and INDUSTRIAL_METRO.
  │
  ▼
[4] Real-World Architectural Archetypes (`_loadChunk`)
  │   • NYC_ART_DECO: Stepped setbacks, vertical pilasters, stainless crowns & needle spires.
  │   • NYC_BRICK: Terracotta masonry mid-rises with wooden barrel rooftop water towers on stilts.
  │   • SF_PYRAMID: 4-step tapered quartz pyramids with twin elevator wings & Crown Jewel spire.
  │   • TOKYO_SHINJUKU: Reflective glass towers with cantilevered vertical neon signage blades
  │     and twin split-crown towers.
  │
  ▼
[5] 1-to-1 Chunk-Tagged Spatial Hash Physics (`PhysicsWorld`)
      • 24m 2D spatial hash grid for solid boxes, 3D wedge ramps, triggers, and water zones.
      • Clean O(chunk) unload via `removeChunk(key)` -> zero memory or collider leaks.
```

## 2. Verified Performance (`npm run audit`)
- **Streamed Distance:** `994 m` (`+100` chunks generated / `-66` unloaded, `active = 34`)
- **Simulation + Streaming Cost:** `0.1449 ms/tick` (`115×` faster than 16.67 ms 60 FPS frame budget)
- **Live Browser Render Budget:** `102–237` draw calls, `16k–28k` triangles, `0` console errors
