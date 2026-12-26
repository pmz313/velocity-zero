# VELOCITY // ZERO — Infinite Seeded Voxel City Framework (`v4.0`)

A deterministic, Minecraft-style infinite chunk-streaming procedural city engine built for high-speed 3D traversal, 90° vertical skyscraper running, strictly bounded memory, and 60 FPS instanced WebGL rendering.

## 1. Architecture Pipeline (`src/world/VoxelCityFramework.js`)

```
Seed String ("SOLAR-777")
  │
  ▼
[1] Deterministic Coordinate Hashing (`hashSeedString` + `hashCoords` + `SeededRNG`)
  │   • FNV-1a 32-bit string hash -> per-chunk/per-block 32-bit coordinate hash -> Mulberry32 PRNG.
  │   • Guarantees any chunk (cx, cz) generates bit-for-bit identically regardless of visit order.
  │
  ▼
[2] Minecraft-Style Infinite Chunk Streamer (`VoxelCityWorld.updateStreaming`)
  │   • Chunk Size:     92m × 92m (2×2 city blocks @ 46m pitch: 32m block + 14m avenue)
  │   • Load Radius:    LOAD_RADIUS = 2  -> 5×5 = 25 active chunks (~460m × 460m live window)
  │   • Unload Radius:  UNLOAD_RADIUS = 3 (hysteresis prevents border load/unload thrashing)
  │   • Frame Budget:   Nearest-first queue capped at <= 2 chunk generations/frame during movement
  │
  ▼
[3] Continuous 2D District Biome Noise (`sampleDistrictNoise`)
  │   • (0, 0) Origin:     GRAND_PLAZA (Central Solar Obelisk + Ranked Circuit landmarks)
  │   • n > 0.63:          DOWNTOWN_CORE (2–3 tier setback skyscrapers up to 106m+, neon crowns)
  │   • 0.39 <= n <= 0.63: MIDTOWN (stepped offices, elevated skybridges, rooftop launch ramps)
  │   • 0.24 <= n < 0.39:  INDUSTRIAL_METRO (warehouses, shipping voxel stacks, hyper boost lanes)
  │   • n < 0.24:          CIVIC_PARK (grass plazas, water fountains, multi-tier voxel trees)
  │
  ▼
[4] Shared GPU Geometry & Instanced Batching (`VoxelBatcher`)
  │   • Every chunk shares ONE unit BoxGeometry(1,1,1), shared ring/pad geometries, and ONE
  │     shared Solar-Cyber material palette — zero shader/texture duplication across infinite travel.
  │   • Each chunk flushes its hundreds of voxel primitives into 1 `THREE.InstancedMesh` per
  │     used palette material and disposes its chunk-local instance matrices cleanly on unload.
  │
  ▼
[5] 1-to-1 Chunk-Tagged Spatial Hash Physics (`PhysicsWorld`)
  │   • Every structural building tier, skybridge, 3D wedge ramp, tree trunk, and intact Tier 2–3
  │     prop is tagged with `chunkKey` and indexed in a 24m 2D spatial hash grid (O(1) query).
  │   • Tall facades set `wallRunnable: true` for seamless 90° vertical wall-climbing and rooftop
  │     setback chaining.
  │   • Unloading a chunk calls `physics.removeChunk(key)`, `destruction.removeChunkProps(key)`,
  │     and `crowds.removeChunkEntities(key)` — zero collider, entity, or GPU memory leaks.
```

## 2. Verified Performance & Memory Guarantees

Measured via `npm run audit` (`scripts/audit-game.mjs`) over a `1,358 m` Hyper-velocity sprint across 15+ chunks:
- **Chunks Streamed:** `+130` generated, `-100` unloaded (`active = 30`, peak `maxActive = 35`)
- **Bounded Colliders:** `475` active solid boxes (strictly bounded, zero leak)
- **Batched Crowds:** `<= 64` pedestrians rendered in `2` `THREE.InstancedMesh` draw calls
- **Simulation + Streaming Cost:** `~0.24 ms/tick` (vs `16.67 ms` 60 FPS frame budget)

## 3. Extending the Framework

- **New District Biomes:** Add a biome classifier branch in `VoxelCityWorld._classifyBlockZone` and a matching block builder method emitting into `batcher.addBounds(...)` and `registerSolid(...)`.
- **Custom Landmarks:** Pin deterministic special structures at specific `(bx, bz)` or periodic mega-grid coordinates (`bx % 12 === 0 && bz % 12 === 0`) without breaking chunk independence.
- **Day/Night or Biome Palettes:** Swap or animate `createVoxelPalette()` materials globally across all active chunks in O(1) without rebuilding chunk meshes.
