import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  Shape,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import {
  DEFAULT_CITY_SEED,
  BLOCKS_PER_CHUNK,
  BLOCK_SIZE,
  ROAD_WIDTH,
  CELL_PITCH,
  CHUNK_SIZE,
  LOAD_RADIUS,
  UNLOAD_RADIUS,
  STREET_Y,
  WATER_Y,
  GRAND_LAKE_BOUNDS,
  isLakeBlock,
  isInsideLakeBasin,
  hashSeedString,
  hashCoords,
  SeededRNG,
  generateRandomSeedString,
  sampleDistrictNoise,
} from './CitySeedMath.js';
import { createLakeWaterMaterial, createVoxelPalette, createTrimSheetMaterial, VoxelBatcher } from './CityPalette.js';
import { buildKuboModelGeometries } from './KuboVoxelMesher.js';
import { SkylineImpostors } from './SkylineImpostors.js';
import { VisibilityCuller } from './VisibilityCuller.js';
import { applyComicShader } from '../vfx/ComicShader.js';

export {
  DEFAULT_CITY_SEED,
  CHUNK_SIZE,
  WATER_Y,
  GRAND_LAKE_BOUNDS,
  hashSeedString,
  SeededRNG,
  generateRandomSeedString,
};

/**
 * ============================================================================
 * VELOCITY // ZERO — INFINITE SEEDED VOXEL METROPOLIS ENGINE (v10.0)
 * ============================================================================
 * Minecraft-style deterministic infinite chunk streaming + Grand Solar Lake &
 * Monumental Suspension Bridge landmark, unified 8x4 PBR Trim Sheet,
 * quantized merged chunks with baked per-vertex AO, 3-tier LOD + distant
 * skyline billboard impostors, KUBO Pass 2 lamps/HVACs, Neon Speed-Orb Chains,
 * Overdrive Siphon Conduits, and diegetic Runner's Vision markers.
 */

export class VoxelCityWorld {
  constructor({ scene, physics, destruction, crowds }) {
    this.scene = scene;
    this.physics = physics;
    this.destruction = destruction;
    this.crowds = crowds;

    this.worldGroup = new Group();
    this.lakeGroup = new Group();
    this.circuitGroup = new Group();
    this.dynamicGroup = new Group();
    this.scene.add(this.worldGroup);
    this.scene.add(this.lakeGroup);
    this.scene.add(this.circuitGroup);
    this.scene.add(this.dynamicGroup);

    // Shared GPU geometries & materials across ALL infinite chunks (zero leak!)
    this.palette = createVoxelPalette();
    this.trimMaterial = createTrimSheetMaterial();
    this.waterMaterial = createLakeWaterMaterial();
    this.skylineImpostors = new SkylineImpostors({ scene: this.scene });
    this.culler = new VisibilityCuller();
    this._kuboTree = buildKuboModelGeometries('cyber-tree', {
      targetW: 5.5,
      targetH: 8.6,
      targetD: 5.5,
      centerY: false,
    });
    this._kuboLamp = buildKuboModelGeometries('cyber-lamp', {
      targetW: 1.45,
      targetH: 6.2,
      targetD: 3.4,
      centerY: false,
    });
    this._kuboHvac = buildKuboModelGeometries('rooftop-hvac', {
      targetW: 3.0,
      targetH: 2.0,
      targetD: 3.0,
      centerY: false,
    });
    this._kuboJumpPad = buildKuboModelGeometries('jump-pad', {
      targetW: 4.1,
      targetH: 0.72,
      targetD: 4.1,
      centerY: false,
    });
    this._kuboSpeedGate = buildKuboModelGeometries('speed-gate', {
      targetW: 11.0,
      targetH: 7.4,
      targetD: 2.2,
      centerY: false,
    });
    this._kuboBillboard = buildKuboModelGeometries('holo-billboard', {
      targetW: 9.6,
      targetH: 6.8,
      targetD: 1.3,
      centerY: false,
    });
    this._kuboTreeMat = applyComicShader(
      new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.72,
        metalness: 0.04,
        flatShading: true,
      }),
      { cacheKey: 'kubo-foliage', satBoost: 1.36, halftoneStrength: 0.24, outlineStrength: 0.9, fresnelOutline: 0.52 }
    );
    this._kuboMetalMat = applyComicShader(
      new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.38,
        metalness: 0.52,
        flatShading: true,
      }),
      { cacheKey: 'kubo-solid', satBoost: 1.3, halftoneStrength: 0.22, outlineStrength: 0.9, fresnelOutline: 0.45 }
    );
    this._kuboTreeEmissiveMat = new MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
    });
    this._orbGeo = new OctahedronGeometry(0.56, 0);
    this._orbMat = new MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.94,
    });
    this._orbGoldMat = new MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.95,
    });
    this._orbHaloGeo = new RingGeometry(0.72, 0.96, 14);
    this._orbHaloMat = new MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.55,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this._rvChevronGeo = new OctahedronGeometry(0.48, 0);
    this._rvChevronMat = new MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this._unitBoxGeo = new BoxGeometry(1, 1, 1);
    this._ringGeo = new TorusGeometry(2.8, 0.24, 8, 22);
    this._updraftRingGeo = new TorusGeometry(1.85, 0.14, 8, 22);
    this._updraftRingGeo.rotateX(Math.PI / 2);
    this._updraftVortexGeo = new CylinderGeometry(1.55, 2.15, 16, 16, 1, true);
    this._updraftVortexMat = new MeshBasicMaterial({
      color: 0x00d4ff,
      transparent: true,
      opacity: 0.22,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this._dummy = new Object3D();

    this.seedString = DEFAULT_CITY_SEED;
    this.seedInt = hashSeedString(DEFAULT_CITY_SEED);

    /** @type {Map<string, object>} */
    this.loadedChunks = new Map();
    this.animatedRings = [];
    this.speedOrbs = [];
    this.siphonNodes = [];
    this.runnersVisionMarkers = [];
    this.checkpointMeshes = [];
    this.solidAuditManifest = [];
    this._lakeDisposables = { geos: [], mats: [] };
    this._circuitDisposables = { geos: [], mats: [] };
    this._dynamicDisposables = { geos: [], mats: [] };

    this._lastCenterChunkX = null;
    this._lastCenterChunkZ = null;
    this.totalChunksGenerated = 0;
    this.totalChunksUnloaded = 0;
    this.activeVoxelCount = 0;
    this.activeQuantizedBytes = 0;
    this.activeUnquantizedBytes = 0;
    this.chunksChangedThisFrame = false;

    this.spawn = { x: 0, y: 0.6, z: 10, yaw: Math.PI };
    this.fallResetY = -18;
    // Ranked Circuit routes directly across the Grand Solar Suspension Bridge & lakeside avenues!
    this.checkpoints = [
      { x: 0, y: GRAND_LAKE_BOUNDS.bridgeDeckY, z: -138, yaw: Math.PI },
      { x: 0, y: GRAND_LAKE_BOUNDS.bridgeDeckY, z: -230, yaw: Math.PI },
      { x: 161, y: STREET_Y, z: -299, yaw: 0 },
      { x: 161, y: STREET_Y, z: -69, yaw: -Math.PI * 0.5 },
    ];
    this.finish = { x: CELL_PITCH * 0.5, y: STREET_Y, z: CELL_PITCH * 1.4 };
  }

  worldToChunk(wx, wz) {
    return {
      cx: Math.floor((wx + CELL_PITCH * 0.5) / CHUNK_SIZE),
      cz: Math.floor((wz + CELL_PITCH * 0.5) / CHUNK_SIZE),
    };
  }

  _chunkKey(cx, cz) {
    return `${cx},${cz}`;
  }

  /**
   * Initializes a brand-new infinite Voxel Metropolis for `seed`, builds the Grand Solar Lake
   * & Monumental Suspension Bridge landmark, and fast-preloads the inner 3x3 grid synchronously
   * (outer chunks stream smoothly at 2/frame so boot never stalls the browser main thread!).
   */
  initWorld(seed = DEFAULT_CITY_SEED, { preloadRadius = 1 } = {}) {
    this.clearWorld();
    this.seedString = String(seed || DEFAULT_CITY_SEED).trim().toUpperCase().slice(0, 32) || DEFAULT_CITY_SEED;
    this.seedInt = hashSeedString(this.seedString);
    this.totalChunksGenerated = 0;
    this.totalChunksUnloaded = 0;
    this.activeVoxelCount = 0;
    this.activeQuantizedBytes = 0;
    this.activeUnquantizedBytes = 0;
    this.skylineImpostors.setSeed(this.seedInt);

    this._buildGrandLakeAndBridge();
    this._buildRankedCircuitLandmarks();
    // Synchronously preload inner 3x3 (9 chunks -> ~65% faster first paint!); outer ring streams on next frames
    this.updateStreaming(this.spawn.x, this.spawn.z, Infinity, preloadRadius);
    return this.getWorldSummary();
  }

  getWorldSummary() {
    return {
      id: 'metropolis',
      seed: this.seedString,
      seedInt: this.seedInt,
      spawn: this.spawn,
      fallResetY: this.fallResetY,
      checkpoints: this.checkpoints,
      finish: this.finish,
      activeChunks: this.loadedChunks.size,
      activeVoxels: this.activeVoxelCount,
      chunkSizeMeters: CHUNK_SIZE,
    };
  }

  /**
   * Frame-budgeted Minecraft-style chunk streaming around player position (wx, wz).
   * Loads up to `maxLoads` new chunks per frame, unloads chunks beyond UNLOAD_RADIUS,
   * and refreshes the outer LOD 2 Skyline Billboard Impostor ring on chunk crossings.
   */
  updateStreaming(wx, wz, maxLoads = 2, radiusOverride = null) {
    this.chunksChangedThisFrame = false;
    const { cx: pcx, cz: pcz } = this.worldToChunk(wx, wz);
    const activeLoadRadius = typeof radiusOverride === 'number' ? radiusOverride : LOAD_RADIUS;

    // 1. Unload far chunks beyond hysteresis radius (releases GPU memory + colliders!)
    for (const [key, chunk] of this.loadedChunks) {
      if (Math.max(Math.abs(chunk.cx - pcx), Math.abs(chunk.cz - pcz)) > UNLOAD_RADIUS) {
        this._unloadChunk(key, chunk);
        this.chunksChangedThisFrame = true;
      }
    }

    // 2. Gather missing chunks within activeLoadRadius, sorted nearest-first so ahead-of-player loads immediately!
    const missing = [];
    for (let dx = -activeLoadRadius; dx <= activeLoadRadius; dx++) {
      for (let dz = -activeLoadRadius; dz <= activeLoadRadius; dz++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = this._chunkKey(cx, cz);
        if (!this.loadedChunks.has(key)) {
          missing.push({ cx, cz, distSq: dx * dx + dz * dz });
        }
      }
    }

    if (missing.length > 0) {
      missing.sort((a, b) => a.distSq - b.distSq);
      const count = Math.min(maxLoads, missing.length);
      for (let i = 0; i < count; i++) {
        this._loadChunk(missing[i].cx, missing[i].cz);
        this.chunksChangedThisFrame = true;
      }
    }

    // 3. Refresh LOD 2 distant horizon skyline impostors when entering a new chunk
    this.skylineImpostors.updateForChunk(pcx, pcz);

    this._lastCenterChunkX = pcx;
    this._lastCenterChunkZ = pcz;
    return this.chunksChangedThisFrame;
  }

  _classifyBlockZone(bx, bz, rng) {
    if (isLakeBlock(bx, bz)) return 'GRAND_LAKE';
    if (bx === 0 && bz === 0) return 'GRAND_PLAZA';
    if (bx === 0 && bz === -1) return 'BRIDGE_PLAZA_SOUTH';
    if (bx === 0 && bz === -7) return 'BRIDGE_PLAZA_NORTH';
    const distFromCenter = Math.hypot(bx, bz);
    if (distFromCenter <= 2.3) {
      return rng.chance(0.14) ? 'CIVIC_PARK' : 'DOWNTOWN_CORE';
    }
    const n = sampleDistrictNoise(this.seedInt, bx * 0.24, bz * 0.24);
    if (n > 0.63) return 'DOWNTOWN_CORE';
    if (n < 0.24) return 'CIVIC_PARK';
    if (n < 0.39) return 'INDUSTRIAL_METRO';
    return 'MIDTOWN';
  }

  _loadChunk(cx, cz) {
    const key = this._chunkKey(cx, cz);
    if (this.loadedChunks.has(key)) return;

    const chunkGroup = new Group();
    const batcher = new VoxelBatcher();
    const disposables = [];
    const chunkRings = [];
    const chunkLamps = [];
    const chunkHvacs = [];
    const chunkJumpPads = [];
    const chunkGates = [];
    const chunkBillboards = [];
    const chunkAuditBoxes = [];
    const chunkAuditRamps = [];
    const props = [];
    const crowds = [];
    const dispatches = [];

    const addSpeedOrb = (x, y, z, gold = false) => {
      const grp = new Group();
      grp.position.set(x, y, z);
      const core = new Mesh(this._orbGeo, gold ? this._orbGoldMat : this._orbMat);
      const halo = new Mesh(this._orbHaloGeo, this._orbHaloMat);
      grp.add(core, halo);
      chunkGroup.add(grp);
      this.speedOrbs.push({
        x,
        y,
        z,
        baseY: y,
        gold,
        mesh: grp,
        core,
        halo,
        cooldown: 0,
        chunkKey: key,
      });
    };

    const addRunnersVision = (x, y, z, dirX = 0, dirZ = -1) => {
      const m = new Mesh(this._rvChevronGeo, this._rvChevronMat);
      m.position.set(x, y, z);
      m.scale.set(1.15, 0.45, 1.85);
      m.rotation.y = Math.atan2(dirX, dirZ);
      m.visible = false;
      chunkGroup.add(m);
      this.runnersVisionMarkers.push({ x, y, z, baseY: y, mesh: m, chunkKey: key });
    };

    const chunkRng = new SeededRNG(hashCoords(this.seedInt, cx, cz, 17));

    // World origin of this 2x2-block chunk
    const startBx = cx * BLOCKS_PER_CHUNK;
    const startBz = cz * BLOCKS_PER_CHUNK;
    const minWorldX = startBx * CELL_PITCH - CELL_PITCH * 0.5;
    const maxWorldX = minWorldX + CHUNK_SIZE;
    const minWorldZ = startBz * CELL_PITCH - CELL_PITCH * 0.5;
    const maxWorldZ = minWorldZ + CHUNK_SIZE;

    const registerSolid = (name, minX, maxX, minY, maxY, minZ, maxZ, tag = 'roof', wallRunnable = true) => {
      const col = this.physics.addBox({
        minX,
        maxX,
        minY,
        maxY,
        minZ,
        maxZ,
        tag,
        wallRunnable,
        dynamic: false,
        chunkKey: key,
      });
      const rec = { name, kind: 'box', minX, maxX, minY, maxY, minZ, maxZ, colliderId: col.id, chunkKey: key };
      chunkAuditBoxes.push(rec);
      return col;
    };

    const addRampToChunk = (r, name) => {
      const shape = new Shape();
      shape.moveTo(0, 0);
      shape.lineTo(r.d, 0);
      shape.lineTo(r.d, r.rise);
      shape.closePath();

      const geo = new ExtrudeGeometry(shape, { depth: r.w, bevelEnabled: false });
      geo.translate(-r.d * 0.5, 0, -r.w * 0.5);
      geo.rotateY(Math.PI / 2);
      disposables.push(geo);

      const mesh = new Mesh(geo, this.palette.ramp);
      mesh.position.set(r.x, r.y, r.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);

      batcher.add('trimGold', r.x, r.y + r.rise, r.z - r.d * 0.5 + 0.2, r.w, 0.16, 0.4);

      const col = this.physics.addRamp({
        minX: r.x - r.w * 0.5,
        maxX: r.x + r.w * 0.5,
        minZ: r.z - r.d * 0.5,
        maxZ: r.z + r.d * 0.5,
        baseY: r.y,
        topY: r.y + r.rise,
        dir: r.dir || '-z',
        chunkKey: key,
      });
      chunkAuditRamps.push({
        name,
        kind: 'ramp',
        minX: col.minX,
        maxX: col.maxX,
        baseY: col.baseY,
        topY: col.topY,
        minZ: col.minZ,
        maxZ: col.maxZ,
        dir: col.dir,
        colliderId: col.id,
        chunkKey: key,
      });
    };

    const addBoostToChunk = (b) => {
      batcher.add('trimCyan', b.x, b.y + 0.08, b.z, b.w, 0.14, b.d);
      this.physics.addTrigger({
        type: 'boost',
        x: b.x,
        y: b.y + 0.6,
        z: b.z,
        rx: b.w * 0.5,
        ry: 1.2,
        rz: b.d * 0.5,
        data: { speed: b.speed ?? 82, dirX: b.dirX ?? 0, dirZ: b.dirZ ?? -1 },
        chunkKey: key,
      });
    };

    const addJumpPadToChunk = (jp) => {
      chunkJumpPads.push({ x: jp.x, y: jp.y, z: jp.z, yaw: jp.yaw ?? 0 });

      this.physics.addTrigger({
        type: 'jump_pad',
        x: jp.x,
        y: jp.y + 0.9,
        z: jp.z,
        rx: 2.1,
        ry: 1.35,
        rz: 2.1,
        data: { upSpeed: jp.upSpeed ?? 34, fwdSpeed: jp.fwdSpeed ?? 14 },
        chunkKey: key,
      });
    };

    const addSpeedGateToChunk = (g, name) => {
      chunkGates.push({ x: g.x, y: g.y, z: g.z, yaw: g.yaw ?? 0 });
      // Register exact matching solid colliders for left & right armored pylons (6m wide open center lane!)
      const rotZ = Math.abs(Math.sin(g.yaw ?? 0)) > 0.5;
      if (!rotZ) {
        registerSolid(`${name}_pylon_l`, g.x - 5.4, g.x - 3.1, g.y, g.y + 7.2, g.z - 1.0, g.z + 1.0, 'wall', false);
        registerSolid(`${name}_pylon_r`, g.x + 3.1, g.x + 5.4, g.y, g.y + 7.2, g.z - 1.0, g.z + 1.0, 'wall', false);
      } else {
        registerSolid(`${name}_pylon_l`, g.x - 1.0, g.x + 1.0, g.y, g.y + 7.2, g.z - 5.4, g.z - 3.1, 'wall', false);
        registerSolid(`${name}_pylon_r`, g.x - 1.0, g.x + 1.0, g.y, g.y + 7.2, g.z + 3.1, g.z + 5.4, 'wall', false);
      }
      this.physics.addTrigger({
        type: 'boost',
        x: g.x,
        y: g.y + 2.6,
        z: g.z,
        rx: rotZ ? 1.8 : 3.0,
        ry: 2.8,
        rz: rotZ ? 3.0 : 1.8,
        data: { speed: g.speed ?? 92, dirX: g.dirX ?? 0, dirZ: g.dirZ ?? -1, isGate: true },
        chunkKey: key,
      });
    };

    const addHoloBillboardToChunk = (bb, name) => {
      const yaw = bb.yaw ?? 0;
      const rotZ = Math.abs(Math.sin(yaw)) > 0.5;
      chunkBillboards.push({ x: bb.x, y: bb.y, z: bb.z, yaw });
      const hx = rotZ ? 0.65 : 4.75;
      const hz = rotZ ? 4.75 : 0.65;
      // Wall-runnable solid collider matching the sculpted Shibuya Holo-Billboard!
      registerSolid(name, bb.x - hx, bb.x + hx, bb.y, bb.y + 6.5, bb.z - hz, bb.z + hz, 'wall', true);
    };

    const addSpeedRingToChunk = (ring) => {
      const mesh = new Mesh(this._ringGeo, this.palette.trimGold);
      mesh.position.set(ring.x, ring.y, ring.z);
      chunkGroup.add(mesh);
      const entry = { mesh, chunkKey: key, dynamic: false };
      this.animatedRings.push(entry);
      chunkRings.push(entry);

      this.physics.addTrigger({
        type: 'ring',
        x: ring.x,
        y: ring.y,
        z: ring.z,
        rx: 2.9,
        ry: 2.9,
        rz: 1.5,
        chunkKey: key,
      });
    };

    const chunkTrees = [];
    const addVoxelTree = (tx, ty, tz, rng, suffix) => {
      const trunkH = rng.int(4, 6);
      registerSolid(`tree_${suffix}`, tx - 0.8, tx + 0.8, ty, ty + trunkH, tz - 0.8, tz + 0.8, 'tree', false);
      registerSolid(
        `tree_canopy_${suffix}`,
        tx - 2.6,
        tx + 2.6,
        ty + trunkH - 0.6,
        ty + trunkH + 2.0,
        tz - 2.6,
        tz + 2.6,
        'tree',
        false
      );
      const yaw = ((Math.abs(Math.round(tx * 7 + tz * 13)) % 4) * Math.PI) * 0.5;
      const scaleY = (trunkH + 3.4) / 8.6;
      const scaleXZ = 0.94 + ((Math.abs(Math.round(tx * 3 - tz * 5)) % 5) * 0.03);
      chunkTrees.push({ x: tx, y: ty, z: tz, yaw, scaleXZ, scaleY });
    };

    // 1. Per-block Street Asphalt Foundation Slabs (skipping Grand Solar Lake basin blocks!)
    for (let lx = 0; lx < BLOCKS_PER_CHUNK; lx++) {
      for (let lz = 0; lz < BLOCKS_PER_CHUNK; lz++) {
        const bx = startBx + lx;
        const bz = startBz + lz;
        if (isLakeBlock(bx, bz)) continue;
        const bMinX = bx * CELL_PITCH - CELL_PITCH * 0.5;
        const bMaxX = bMinX + CELL_PITCH;
        const bMinZ = bz * CELL_PITCH - CELL_PITCH * 0.5;
        const bMaxZ = bMinZ + CELL_PITCH;
        batcher.addBounds('asphalt', bMinX, bMaxX, STREET_Y - 4, STREET_Y, bMinZ, bMaxZ);
        registerSolid(`street_${bx}_${bz}`, bMinX, bMaxX, STREET_Y - 4, STREET_Y, bMinZ, bMaxZ, 'street', false);

        const isGrandX = Math.abs(bMinX) < CELL_PITCH;
        const isGrandZ = Math.abs(bMinZ) < CELL_PITCH;
        // Distinct vertical offsets prevent road-line vs asphalt and N-S vs E-W intersection Z-fighting!
        batcher.add(isGrandX ? 'trimCyan' : 'roadLine', bMinX, STREET_Y + 0.035, (bMinZ + bMaxZ) * 0.5, isGrandX ? 0.5 : 0.28, 0.04, CELL_PITCH);
        batcher.add(isGrandZ ? 'trimCyan' : 'roadLine', (bMinX + bMaxX) * 0.5, STREET_Y + 0.085, bMinZ, CELL_PITCH, 0.04, isGrandZ ? 0.5 : 0.28);
      }
    }

    // 2. Build all 2x2 blocks inside this chunk deterministically
    const localBlocks = [];
    for (let lx = 0; lx < BLOCKS_PER_CHUNK; lx++) {
      for (let lz = 0; lz < BLOCKS_PER_CHUNK; lz++) {
        const bx = startBx + lx;
        const bz = startBz + lz;
        const bRng = new SeededRNG(hashCoords(this.seedInt, bx, bz, 31));
        const blockCenterX = bx * CELL_PITCH;
        const blockCenterZ = bz * CELL_PITCH;
        const zone = this._classifyBlockZone(bx, bz, bRng);
        const swHalf = BLOCK_SIZE * 0.5;

        if (zone === 'GRAND_LAKE') {
          continue;
        }

        if (zone === 'BRIDGE_PLAZA_SOUTH' || zone === 'BRIDGE_PLAZA_NORTH') {
          // Open waterfront bridgehead plaza flanking the 20m-wide Suspension Bridge approach ramp
          const plazaTop = STREET_Y + 0.28;
          for (const side of [-1, 1]) {
            const px0 = side < 0 ? blockCenterX - swHalf : blockCenterX + 11.5;
            const px1 = side < 0 ? blockCenterX - 11.5 : blockCenterX + swHalf;
            batcher.addBounds('sidewalk', px0, px1, STREET_Y, plazaTop, blockCenterZ - swHalf, blockCenterZ + swHalf);
            batcher.add('trimGold', (px0 + px1) * 0.5, STREET_Y + 0.14, blockCenterZ, px1 - px0 + 0.24, 0.12, BLOCK_SIZE + 0.24);
            registerSolid(`bridge_plaza_${bx}_${bz}_${side}`, px0, px1, STREET_Y, plazaTop, blockCenterZ - swHalf, blockCenterZ + swHalf, 'plaza', false);
            addVoxelTree((px0 + px1) * 0.5, plazaTop, blockCenterZ - 9, bRng, `bp_${bx}_${bz}_${side}_a`);
            addVoxelTree((px0 + px1) * 0.5, plazaTop, blockCenterZ + 9, bRng, `bp_${bx}_${bz}_${side}_b`);
          }
          localBlocks.push({ lx, lz, bx, bz, cx: blockCenterX, cz: blockCenterZ, topY: plazaTop, w: BLOCK_SIZE, d: BLOCK_SIZE, zone });
          continue;
        }

        if (zone === 'GRAND_PLAZA') {
          const plazaTop = STREET_Y + 0.28;
          batcher.addBounds('sidewalk', -swHalf, swHalf, STREET_Y, plazaTop, -swHalf, swHalf);
          batcher.add('trimGold', 0, STREET_Y + 0.14, 0, swHalf * 2 + 0.28, 0.12, swHalf * 2 + 0.28);
          registerSolid('central_plaza_deck', -swHalf, swHalf, STREET_Y, plazaTop, -swHalf, swHalf, 'plaza', false);

          // Climbable 24m Central Solar Obelisk (trims cleanly below roof plane -> zero Z-fighting!)
          // Monumental Twin-Pylon Solar Start Arch flanking a wide-open 25m boulevard straight to the Suspension Bridge!
          for (const side of [-1, 1]) {
            const px0 = side < 0 ? -15.5 : 12.5;
            const px1 = side < 0 ? -12.5 : 15.5;
            const pxc = (px0 + px1) * 0.5;
            batcher.addBounds('concreteWhite', px0, px1, plazaTop, plazaTop + 24, -15.5, -12.5);
            batcher.add('trimCyan', pxc, plazaTop + 12, -14.0, 3.3, 0.9, 3.3);
            batcher.add('trimGold', pxc, plazaTop + 23.45, -14.0, 3.3, 0.55, 3.3);
            registerSolid(
              `plaza_arch_pylon_${side < 0 ? 'w' : 'e'}`,
              px0,
              px1,
              plazaTop,
              plazaTop + 24,
              -15.5,
              -12.5,
              'roof',
              true
            );
          }
          // High overhead Solar Portal Skybridge connecting the twin pylons (17.5m clearance)
          batcher.addBounds('concreteSlate', -12.5, 12.5, plazaTop + 17.5, plazaTop + 20.5, -15.2, -12.8);
          batcher.add('trimCyan', 0, plazaTop + 17.35, -14.0, 24.8, 0.28, 2.7);
          batcher.add('trimGold', 0, plazaTop + 20.65, -14.0, 24.8, 0.26, 2.7);
          registerSolid('plaza_arch_beam', -12.5, 12.5, plazaTop + 17.5, plazaTop + 20.5, -15.2, -12.8, 'roof', false);

          addVoxelTree(-14.5, plazaTop, 1, bRng, 'plaza_w');
          addVoxelTree(14.5, plazaTop, 1, bRng, 'plaza_e');
          addVoxelTree(-12, plazaTop, 12, bRng, 'plaza_sw');
          addVoxelTree(12, plazaTop, 12, bRng, 'plaza_se');

          addJumpPadToChunk({ x: 9, y: plazaTop, z: -2, upSpeed: 34, fwdSpeed: 14 });
          addRampToChunk({ x: -8, y: plazaTop, z: -4, w: 6, d: 10, rise: 3.6, dir: '-z' }, 'plaza_ramp');

          localBlocks.push({ lx, lz, bx, bz, cx: 0, cz: 0, topY: plazaTop, w: BLOCK_SIZE, d: BLOCK_SIZE, zone });
          continue;
        }

        if (zone === 'CIVIC_PARK') {
          const swTop = STREET_Y + 0.24;
          const parkTop = STREET_Y + 0.4;
          batcher.addBounds('sidewalk', blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, swTop, blockCenterZ - swHalf, blockCenterZ + swHalf);
          batcher.addBounds('parkGrass', blockCenterX - swHalf + 2, blockCenterX + swHalf - 2, swTop, parkTop, blockCenterZ - swHalf + 2, blockCenterZ + swHalf - 2);
          registerSolid(`park_sw_${bx}_${bz}`, blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, swTop, blockCenterZ - swHalf, blockCenterZ + swHalf, 'plaza', false);
          registerSolid(`park_${bx}_${bz}`, blockCenterX - swHalf + 2, blockCenterX + swHalf - 2, swTop, parkTop, blockCenterZ - swHalf + 2, blockCenterZ + swHalf - 2, 'plaza', false);

          batcher.addBounds('concreteWhite', blockCenterX - 4, blockCenterX + 4, parkTop, parkTop + 1.0, blockCenterZ - 4, blockCenterZ + 4);
          batcher.addBounds('waterBlue', blockCenterX - 3.2, blockCenterX + 3.2, parkTop + 0.7, parkTop + 1.1, blockCenterZ - 3.2, blockCenterZ + 3.2);
          registerSolid(`fountain_${bx}_${bz}`, blockCenterX - 4, blockCenterX + 4, parkTop, parkTop + 1.05, blockCenterZ - 4, blockCenterZ + 4, 'wall', false);

          addVoxelTree(blockCenterX - 10, parkTop, blockCenterZ - 10, bRng, `${bx}_${bz}_1`);
          addVoxelTree(blockCenterX + 10, parkTop, blockCenterZ - 10, bRng, `${bx}_${bz}_2`);
          addVoxelTree(blockCenterX - 10, parkTop, blockCenterZ + 10, bRng, `${bx}_${bz}_3`);
          addVoxelTree(blockCenterX + 10, parkTop, blockCenterZ + 10, bRng, `${bx}_${bz}_4`);

          if (bRng.chance(0.6)) {
            addJumpPadToChunk({ x: blockCenterX, y: parkTop, z: blockCenterZ + 9, upSpeed: 36, fwdSpeed: 16 });
          }
          crowds.push(
            { role: 'commuter', x: blockCenterX - 8.5, y: parkTop, z: blockCenterZ + 2, patrolSpan: 2.5 },
            { role: 'filmer', x: blockCenterX + 8.5, y: parkTop, z: blockCenterZ - 3, patrolSpan: 2.5 }
          );

          localBlocks.push({ lx, lz, bx, bz, cx: blockCenterX, cz: blockCenterZ, topY: parkTop, w: BLOCK_SIZE, d: BLOCK_SIZE, zone });
          continue;
        }

        if (zone === 'INDUSTRIAL_METRO') {
          const padTop = STREET_Y + 0.24;
          batcher.addBounds('sidewalk', blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, padTop, blockCenterZ - swHalf, blockCenterZ + swHalf);
          registerSolid(`ind_pad_${bx}_${bz}`, blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, padTop, blockCenterZ - swHalf, blockCenterZ + swHalf, 'pier', false);

          const h1 = bRng.int(5, 9) * 2;
          const w1 = bRng.int(9, 12) * 2;
          const d1 = bRng.int(8, 12) * 2;
          const mat = bRng.pick(['industrialOrange', 'concreteSlate', 'concreteBlue']);
          batcher.addBounds(mat, blockCenterX - w1 * 0.5, blockCenterX + w1 * 0.5, padTop, padTop + h1, blockCenterZ - d1 * 0.5, blockCenterZ + d1 * 0.5);
          // Recessed below roof plane (top = padTop + h1 - 0.30) -> zero rooftop Z-fighting!
          batcher.add('trimGold', blockCenterX, padTop + h1 - 0.58, blockCenterZ, w1 + 0.4, 0.56, d1 + 0.4);
          registerSolid(
            `ind_hall_${bx}_${bz}`,
            blockCenterX - w1 * 0.5,
            blockCenterX + w1 * 0.5,
            padTop,
            padTop + h1,
            blockCenterZ - d1 * 0.5,
            blockCenterZ + d1 * 0.5,
            'container',
            true
          );

          localBlocks.push({ lx, lz, bx, bz, cx: blockCenterX, cz: blockCenterZ, topY: padTop + h1, w: w1, d: d1, zone });
          continue;
        }

        // DOWNTOWN_CORE or MIDTOWN — Real-World Architectural Archetypes:
        // Inspired by New York (Art Deco setbacks, vertical pilasters, spires, brick water towers),
        // San Francisco (Transamerica tapered quartz pyramids with twin side wings),
        // and Tokyo (Shinjuku/Shibuya glass curtain towers with vertical neon signage blades & twin crowns).
        const archStyle =
          zone === 'DOWNTOWN_CORE'
            ? bRng.pick(['NYC_ART_DECO', 'SF_PYRAMID', 'TOKYO_SHINJUKU', 'NYC_ART_DECO'])
            : bRng.pick(['NYC_BRICK', 'TOKYO_SHINJUKU', 'NYC_ART_DECO', 'SF_PYRAMID']);

        const trimPalette = bRng.pick(['trimCyan', 'trimGold', 'trimMagenta']);
        const y0 = STREET_Y + 0.24;

        batcher.addBounds('sidewalk', blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, y0, blockCenterZ - swHalf, blockCenterZ + swHalf);
        registerSolid(`sidewalk_${bx}_${bz}`, blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, y0, blockCenterZ - swHalf, blockCenterZ + swHalf, 'plaza', false);

        const baseW = bRng.int(10, 13) * 2;
        const baseD = bRng.int(10, 13) * 2;
        let topY = y0;
        let topW = baseW;
        let topD = baseD;

        if (archStyle === 'SF_PYRAMID') {
          // SAN FRANCISCO TRANSAMERICA-INSPIRED TAPERED QUARTZ PYRAMID + TWIN SIDE WINGS
          const stages = zone === 'DOWNTOWN_CORE' ? 4 : 3;
          let curY = y0;
          let curW = baseW;
          let curD = baseD;
          for (let s = 0; s < stages; s++) {
            const sh = s === 0 ? bRng.int(9, 13) * 2 : bRng.int(7, 11) * 2;
            const nextY = curY + sh;
            batcher.addBounds('concreteWhite', blockCenterX - curW * 0.5, blockCenterX + curW * 0.5, curY, nextY, blockCenterZ - curD * 0.5, blockCenterZ + curD * 0.5);
            for (let wy = curY + 3.5; wy < nextY - 2.2; wy += 5) {
              batcher.add('glassDark', blockCenterX, wy, blockCenterZ, curW + 0.3, 2.0, curD - 1.6);
              batcher.add('glassDark', blockCenterX, wy, blockCenterZ, curW - 1.6, 1.9, curD + 0.3);
            }
            registerSolid(
              `sf_pyr_${bx}_${bz}_s${s}`,
              blockCenterX - curW * 0.5,
              blockCenterX + curW * 0.5,
              curY,
              nextY,
              blockCenterZ - curD * 0.5,
              blockCenterZ + curD * 0.5,
              'roof',
              true
            );
            // Iconic east/west elevator shaft wings on mid-levels (cleanly offset from stage floor/roof!)
            if (s === 1) {
              batcher.addBounds('concreteWhite', blockCenterX - curW * 0.5 - 1.4, blockCenterX - curW * 0.5 - 0.06, curY + 0.2, nextY - 2.2, blockCenterZ - 2.4, blockCenterZ + 2.4);
              batcher.addBounds('concreteWhite', blockCenterX + curW * 0.5 + 0.06, blockCenterX + curW * 0.5 + 1.4, curY + 0.2, nextY - 2.2, blockCenterZ - 2.4, blockCenterZ + 2.4);
            }
            curY = nextY;
            topY = nextY;
            topW = curW;
            topD = curD;
            curW = Math.max(6, curW - 4);
            curD = Math.max(6, curD - 4);
          }
          // Illuminated aluminum Crown Jewel spire tip
          batcher.addBounds('cableSteel', blockCenterX - 2.2, blockCenterX + 2.2, topY, topY + 10, blockCenterZ - 2.2, blockCenterZ + 2.2);
          batcher.add('trimGold', blockCenterX, topY + 9.4, blockCenterZ, 2.6, 0.7, 2.6);
          batcher.addBounds('cableSteel', blockCenterX - 0.3, blockCenterX + 0.3, topY + 10.0, topY + 18, blockCenterZ - 0.3, blockCenterZ + 0.3);
        } else if (archStyle === 'TOKYO_SHINJUKU') {
          // TOKYO SHINJUKU / SHIBUYA GLASS CURTAIN TOWER + VERTICAL NEON BLADE SIGNAGE + TWIN CROWN
          const baseH = zone === 'DOWNTOWN_CORE' ? bRng.int(16, 24) * 2 : bRng.int(10, 16) * 2;
          const y1 = y0 + baseH;
          const glassMat = bRng.pick(['glassCyan', 'glassDark']);
          const frameMat = bRng.pick(['concreteSlate', 'concreteBlue']);

          batcher.addBounds(glassMat, blockCenterX - baseW * 0.5, blockCenterX + baseW * 0.5, y0, y1, blockCenterZ - baseD * 0.5, blockCenterZ + baseD * 0.5);
          // Proud architectural steel spandrel corner columns (capped 0.18m below roof -> zero Z-fighting!)
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              const cxCol = blockCenterX + sx * (baseW * 0.5 - 0.65);
              const czCol = blockCenterZ + sz * (baseD * 0.5 - 0.65);
              batcher.addBounds(frameMat, cxCol - 0.9, cxCol + 0.9, y0 + 0.12, y1 - 0.18, czCol - 0.9, czCol + 0.9);
            }
          }
          // Iconic Tokyo vertical neon signage blades projecting off the corners/sides!
          const signH = Math.min(baseH - 6, bRng.int(12, 22));
          const signY = y0 + 5 + signH * 0.5;
          batcher.add('tokyoSign', blockCenterX + baseW * 0.5 + 0.7, signY, blockCenterZ + baseD * 0.25, 0.7, signH, 3.2);
          batcher.add('tokyoSign', blockCenterX - baseW * 0.5 - 0.7, signY, blockCenterZ - baseD * 0.25, 0.7, signH, 3.2);
          batcher.add('tokyoSign', blockCenterX - baseW * 0.22, signY, blockCenterZ + baseD * 0.5 + 0.7, 3.4, signH * 0.85, 0.7);
          // Recessed below roof plane (top = y1 - 0.30) -> zero rooftop flashing!
          batcher.add(trimPalette, blockCenterX, y1 - 0.6, blockCenterZ, baseW + 0.55, 0.56, baseD + 0.55);
          registerSolid(
            `tokyo_base_${bx}_${bz}`,
            blockCenterX - baseW * 0.5,
            blockCenterX + baseW * 0.5,
            y0,
            y1,
            blockCenterZ - baseD * 0.5,
            blockCenterZ + baseD * 0.5,
            'roof',
            true
          );
          topY = y1;

          // Tokyo Metropolitan Government / Shinjuku twin split-crown towers on Downtown Core blocks
          if (zone === 'DOWNTOWN_CORE') {
            const subH = bRng.int(10, 18) * 2;
            const y2 = y1 + subH;
            const subW = Math.max(6, Math.floor(baseW * 0.34));
            const subD = Math.max(8, baseD - 4);
            const offX = baseW * 0.26;
            for (const side of [-1, 1]) {
              const cxSub = blockCenterX + side * offX;
              batcher.addBounds(glassMat, cxSub - subW * 0.5, cxSub + subW * 0.5, y1, y2, blockCenterZ - subD * 0.5, blockCenterZ + subD * 0.5);
              batcher.add(trimPalette, cxSub, y2 - 0.6, blockCenterZ, subW + 0.45, 0.56, subD + 0.45);
              registerSolid(
                `tokyo_twin_${bx}_${bz}_${side}`,
                cxSub - subW * 0.5,
                cxSub + subW * 0.5,
                y1,
                y2,
                blockCenterZ - subD * 0.5,
                blockCenterZ + subD * 0.5,
                'roof',
                true
              );
            }
            topY = y2;
            topW = subW;
            topD = subD;
          } else {
            // Sculpted KUBO Shibuya rooftop Holo-Billboard (solid & wall-runnable!)
            addHoloBillboardToChunk(
              { x: blockCenterX, y: y1, z: blockCenterZ + baseD * 0.34, yaw: 0 },
              `holo_billboard_${bx}_${bz}`
            );
          }
        } else if (archStyle === 'NYC_BRICK') {
          // MANHATTAN TERRACOTTA BRICK MID-RISE + CLASSIC ROOFTOP WATER TOWER ON STILTS!
          const baseH = bRng.int(9, 15) * 2;
          const y1 = y0 + baseH;
          batcher.addBounds('terracottaBrick', blockCenterX - baseW * 0.5, blockCenterX + baseW * 0.5, y0, y1, blockCenterZ - baseD * 0.5, blockCenterZ + baseD * 0.5);
          // Limestone base podium & rooftop cornice band (cleanly offset from y0 and y1 -> zero Z-fighting!)
          batcher.add('concreteCream', blockCenterX, y0 + 1.9, blockCenterZ, baseW + 0.35, 3.4, baseD + 0.35);
          batcher.add('concreteCream', blockCenterX, y1 - 0.68, blockCenterZ, baseW + 0.9, 0.9, baseD + 0.9);
          for (let wy = y0 + 5.5; wy < y1 - 2.5; wy += 4.5) {
            batcher.add('glassDark', blockCenterX, wy, blockCenterZ, baseW + 0.25, 1.8, baseD - 2.2);
            batcher.add('glassDark', blockCenterX, wy, blockCenterZ, baseW - 2.2, 1.7, baseD + 0.25);
          }
          registerSolid(
            `nyc_brick_${bx}_${bz}`,
            blockCenterX - baseW * 0.5,
            blockCenterX + baseW * 0.5,
            y0,
            y1,
            blockCenterZ - baseD * 0.5,
            blockCenterZ + baseD * 0.5,
            'roof',
            true
          );
          topY = y1;
          // Iconic NYC wooden barrel rooftop water tower on steel stilts!
          const wtX = blockCenterX + baseW * 0.22;
          const wtZ = blockCenterZ - baseD * 0.22;
          batcher.addBounds('concreteSlate', wtX - 1.1, wtX - 0.8, y1, y1 + 2.4, wtZ - 1.1, wtZ - 0.8);
          batcher.addBounds('concreteSlate', wtX + 0.8, wtX + 1.1, y1, y1 + 2.4, wtZ + 0.8, wtZ + 1.1);
          batcher.addBounds('treeBark', wtX - 1.4, wtX + 1.4, y1 + 2.4, y1 + 5.6, wtZ - 1.4, wtZ + 1.4);
          batcher.addBounds('concreteSlate', wtX - 1.6, wtX + 1.6, y1 + 5.6, y1 + 6.4, wtZ - 1.6, wtZ + 1.6);
        } else {
          // NYC ART DECO SETBACK SKYSCRAPER (Empire State / Chrysler / Rockefeller vertical ribs + spire!)
          const wallPalette = bRng.pick(['concreteCream', 'concreteWhite', 'concreteSlate', 'concreteBlue']);
          const glassPalette = wallPalette === 'concreteSlate' ? 'glassCyan' : 'glassDark';
          const baseH = zone === 'DOWNTOWN_CORE' ? bRng.int(14, 22) * 2 : bRng.int(10, 15) * 2;
          const y1 = y0 + baseH;

          batcher.addBounds(wallPalette, blockCenterX - baseW * 0.5, blockCenterX + baseW * 0.5, y0, y1, blockCenterZ - baseD * 0.5, blockCenterZ + baseD * 0.5);
          // Vertical Art Deco limestone pilasters (capped cleanly below y1 -> zero rooftop Z-fighting!)
          for (let px = -baseW * 0.35; px <= baseW * 0.35; px += baseW * 0.35) {
            batcher.add(wallPalette, blockCenterX + px, (y0 + y1) * 0.5, blockCenterZ, 1.3, baseH - 0.36, baseD + 0.55);
          }
          for (let wy = y0 + 4.5; wy < y1 - 3; wy += 6) {
            batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, baseW + 0.28, 2.3, baseD - 1.8);
            batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, baseW - 1.8, 2.2, baseD + 0.28);
          }
          batcher.add(trimPalette, blockCenterX, y1 - 0.6, blockCenterZ, baseW + 0.55, 0.56, baseD + 0.55);
          registerSolid(
            `tower_base_${bx}_${bz}`,
            blockCenterX - baseW * 0.5,
            blockCenterX + baseW * 0.5,
            y0,
            y1,
            blockCenterZ - baseD * 0.5,
            blockCenterZ + baseD * 0.5,
            'roof',
            true
          );
          topY = y1;

          // Tier 2 Art Deco Setback
          const t2W = Math.max(10, baseW - bRng.int(2, 4) * 2);
          const t2D = Math.max(10, baseD - bRng.int(2, 4) * 2);
          const t2H = zone === 'DOWNTOWN_CORE' ? bRng.int(11, 20) * 2 : bRng.int(6, 11) * 2;
          const y2 = y1 + t2H;
          batcher.addBounds(wallPalette, blockCenterX - t2W * 0.5, blockCenterX + t2W * 0.5, y1, y2, blockCenterZ - t2D * 0.5, blockCenterZ + t2D * 0.5);
          for (let wy = y1 + 4; wy < y2 - 3; wy += 6) {
            batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, t2W + 0.32, 2.2, t2D - 1.6);
            batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, t2W - 1.6, 2.1, t2D + 0.32);
          }
          batcher.add(trimPalette, blockCenterX, y2 - 0.6, blockCenterZ, t2W + 0.55, 0.56, t2D + 0.55);
          registerSolid(
            `tower_mid_${bx}_${bz}`,
            blockCenterX - t2W * 0.5,
            blockCenterX + t2W * 0.5,
            y1,
            y2,
            blockCenterZ - t2D * 0.5,
            blockCenterZ + t2D * 0.5,
            'roof',
            true
          );
          topY = y2;
          topW = t2W;
          topD = t2D;

          // Tier 3 Art Deco Stepped Stainless Crown + Empire/Chrysler Spire Needle!
          if (zone === 'DOWNTOWN_CORE') {
            const t3W = Math.max(6, t2W - 4);
            const t3D = Math.max(6, t2D - 4);
            const t3H = bRng.int(5, 9) * 2;
            const y3 = y2 + t3H;
            batcher.addBounds('concreteSlate', blockCenterX - t3W * 0.5, blockCenterX + t3W * 0.5, y2, y3, blockCenterZ - t3D * 0.5, blockCenterZ + t3D * 0.5);
            batcher.add(trimPalette, blockCenterX, y3 - 0.6, blockCenterZ, t3W + 0.55, 0.56, t3D + 0.55);
            registerSolid(
              `tower_crown_${bx}_${bz}`,
              blockCenterX - t3W * 0.5,
              blockCenterX + t3W * 0.5,
              y2,
              y3,
              blockCenterZ - t3D * 0.5,
              blockCenterZ + t3D * 0.5,
              'roof',
              true
            );
            // Illuminated steel needle spire
            const spireH = bRng.int(12, 20);
            batcher.addBounds('cableSteel', blockCenterX - 1.2, blockCenterX + 1.2, y3, y3 + 4.5, blockCenterZ - 1.2, blockCenterZ + 1.2);
            batcher.addBounds('cableSteel', blockCenterX - 0.35, blockCenterX + 0.35, y3 + 4.5, y3 + spireH, blockCenterZ - 0.35, blockCenterZ + 0.35);
            batcher.add(trimPalette, blockCenterX, y3 + spireH + 0.55, blockCenterZ, 0.9, 0.9, 0.9);
            topY = y3;
            topW = t3W;
            topD = t3D;
          }
        }

        // Rooftop parkour features (never overlapping HVAC vs Ramp)
        let hasHvac = false;
        if (archStyle !== 'SF_PYRAMID' && archStyle !== 'NYC_BRICK' && topW >= 12 && topD >= 12 && bRng.chance(0.36)) {
          hasHvac = true;
          const ox = bRng.range(-topW * 0.2, topW * 0.2);
          const oz = bRng.range(-topD * 0.2, topD * 0.2);
          chunkHvacs.push({
            x: blockCenterX + ox,
            y: topY,
            z: blockCenterZ + oz,
            yaw: bRng.int(0, 3) * (Math.PI * 0.5),
          });
          registerSolid(
            `hvac_${bx}_${bz}`,
            blockCenterX + ox - 1.5,
            blockCenterX + ox + 1.5,
            topY,
            topY + 2.0,
            blockCenterZ + oz - 1.5,
            blockCenterZ + oz + 1.5,
            'wall',
            false
          );
        } else if (!hasHvac && archStyle !== 'SF_PYRAMID' && topW >= 12 && topD >= 14 && bRng.chance(0.32)) {
          addRampToChunk({ x: blockCenterX, y: topY, z: blockCenterZ - 1.5, w: 6, d: 8, rise: 3.2, dir: '-z' }, `roof_ramp_${bx}_${bz}`);
          // Diegetic Runner's Vision cyan launch lip + pulsing velocity chevron + arching Neon Speed-Orb chain!
          batcher.add('trimCyan', blockCenterX, topY - 0.28, blockCenterZ - topD * 0.5 - 0.26, Math.min(10, topW * 0.65), 0.24, 0.36);
          addRunnersVision(blockCenterX, topY + 3.9, blockCenterZ - 5.2, 0, -1);
          for (let oi = 0; oi < 4; oi++) {
            const arcT = oi / 3;
            addSpeedOrb(
              blockCenterX,
              topY + 4.4 + Math.sin(arcT * Math.PI) * 3.4,
              blockCenterZ - 8.5 - oi * 5.2,
              oi === 3
            );
          }
        }

        // Diegetic magenta wall-run accent panel on tall canyon facades (cleanly offset from wall)
        if (topY >= 24 && bRng.chance(0.45)) {
          const panelY = Math.min(topY - 5, STREET_Y + 9 + bRng.range(0, 6));
          batcher.add('trimMagenta', blockCenterX + baseW * 0.5 + 0.14, panelY, blockCenterZ, 0.18, 2.2, Math.min(12, baseD * 0.55));
        }

        if (bRng.chance(0.24)) {
          addSpeedRingToChunk({ x: blockCenterX, y: topY + 4.5, z: blockCenterZ });
        }

        localBlocks.push({ lx, lz, bx, bz, cx: blockCenterX, cz: blockCenterZ, topY, w: baseW, d: baseD, topW, topD, zone });
      }
    }

    // 3. Elevated Voxel Skybridges & Grindable Gold Rooftop Sky-Cables linking adjacent tall towers inside the chunk!
    const addRooftopCable = (a, b) => {
      if (!a || !b || a.topY < 14 || b.topY < 14 || Math.abs(a.topY - b.topY) > 18) return;
      const alongX = Math.abs(b.cx - a.cx) >= Math.abs(b.cz - a.cz);
      // Offset X-cables & Z-cables cleanly away from rooftop center spires and each other
      const offX = alongX ? 0 : -2.2;
      const offZ = alongX ? 2.2 : 0;
      const p0 = { x: a.cx + offX, y: a.topY + 1.35, z: a.cz + offZ };
      const p2 = { x: b.cx + offX, y: b.topY + 1.35, z: b.cz + offZ };
      const midY = Math.min(a.topY, b.topY) - 0.95 + Math.abs(a.topY - b.topY) * 0.35;
      const pts = [];
      const steps = 8;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const omt = 1 - t;
        pts.push({
          x: omt * omt * p0.x + 2 * omt * t * ((p0.x + p2.x) * 0.5) + t * t * p2.x,
          y: omt * omt * p0.y + 2 * omt * t * midY + t * t * p2.y,
          z: omt * omt * p0.z + 2 * omt * t * ((p0.z + p2.z) * 0.5) + t * t * p2.z,
        });
      }
      // Render segmented glowing gold rooftop sky-cable in the merged chunk mesh (0 extra draw calls, zero coplanar overlap!)
      for (let s = 0; s < steps; s++) {
        const u = pts[s];
        const v = pts[s + 1];
        const segLen = Math.max(0.4, Math.hypot(v.x - u.x, v.z - u.z) - 0.06);
        const mx = (u.x + v.x) * 0.5;
        const my = (u.y + v.y) * 0.5;
        const mz = (u.z + v.z) * 0.5;
        batcher.add('trimGold', mx, my, mz, alongX ? segLen : 0.24, 0.22, alongX ? 0.24 : segLen);
      }
      // Cable anchor stanchions cleanly terminating below the cable underside (maxY = topY + 1.06 < cable bottom)
      batcher.add('cableSteel', p0.x, a.topY + 0.53, p0.z, 0.3, 1.06, 0.3);
      batcher.add('cableSteel', p2.x, b.topY + 0.53, p2.z, 0.3, 1.06, 0.3);
      this.physics.addRail({
        points: pts,
        radius: 0.92,
        tag: 'rooftop_cable',
        chunkKey: key,
      });
    };

    for (let lz = 0; lz < BLOCKS_PER_CHUNK; lz++) {
      const a = localBlocks.find((b) => b.lx === 0 && b.lz === lz);
      const b = localBlocks.find((b) => b.lx === 1 && b.lz === lz);
      if (a && b && a.topY > 18 && b.topY > 18 && chunkRng.chance(0.42)) {
        const bridgeY = Math.floor(Math.min(a.topY, b.topY) * 0.6);
        const minX = a.cx + a.w * 0.5 - 1;
        const maxX = b.cx - b.w * 0.5 + 1;
        if (maxX > minX + 4) {
          batcher.addBounds('glassCyan', minX, maxX, bridgeY - 2.2, bridgeY, a.cz - 3.5, a.cz + 3.5);
          // Recessed cleanly below skybridge top deck -> zero flashing!
          batcher.add('trimCyan', (minX + maxX) * 0.5, bridgeY - 0.55, a.cz, maxX - minX, 0.46, 7.4);
          registerSolid(`skybridge_${key}_${lz}`, minX, maxX, bridgeY - 2.2, bridgeY, a.cz - 3.5, a.cz + 3.5, 'glass', false);
          // Twin grindable skyline rails along skybridge edges
          for (const side of [-1, 1]) {
            const rz = a.cz + side * 3.35;
            batcher.add('trimGold', (minX + maxX) * 0.5, bridgeY + 0.95, rz, maxX - minX, 0.16, 0.2);
            this.physics.addRail({
              points: [
                { x: minX, y: bridgeY + 1.04, z: rz },
                { x: maxX, y: bridgeY + 1.04, z: rz },
              ],
              radius: 0.68,
              tag: 'skybridge_rail',
              chunkKey: key,
            });
          }
        }
      } else if (a && b && chunkRng.chance(0.55)) {
        addRooftopCable(a, b);
      }
    }
    // Also string north-south rooftop sky-cables so skyline chains flow in both axes!
    for (let lx = 0; lx < BLOCKS_PER_CHUNK; lx++) {
      const a = localBlocks.find((b) => b.lx === lx && b.lz === 0);
      const b = localBlocks.find((b) => b.lx === lx && b.lz === 1);
      if (a && b && chunkRng.chance(0.5)) {
        addRooftopCable(a, b);
      }
    }

    // 4. Boulevard Hyper-Boost Pads, Grind Rails, Aerial Rings, Props, Crowds & Dispatches per chunk (dry avenues only)
    const aveX = minWorldX + CELL_PITCH;
    const aveZ = minWorldZ + CELL_PITCH;
    const inLake = isInsideLakeBasin(aveX, aveZ, 8);
    if (!inLake) {
      if (chunkRng.chance(0.72)) {
        addBoostToChunk({ x: aveX, y: STREET_Y, z: aveZ - 14, w: 5.5, d: 9.0, speed: 84, dirX: 0, dirZ: -1 });
      }
      if (cx === 0 && cz === 0) {
        // Iconic KUBO Overdrive Speed Gate framing the main launch boulevard!
        addSpeedGateToChunk({ x: 0, y: STREET_Y, z: -34, yaw: 0, speed: 94, dirX: 0, dirZ: -1 }, `speed_gate_spawn`);
      } else if (chunkRng.chance(0.46) && !isInsideLakeBasin(aveX, aveZ - 24, 10)) {
        addSpeedGateToChunk(
          { x: aveX, y: STREET_Y, z: aveZ - 24, yaw: 0, speed: 92, dirX: 0, dirZ: -1 },
          `speed_gate_${cx}_${cz}`
        );
      }
      if (chunkRng.chance(0.65) || (cx === 0 && cz === 0)) {
        // Sleek elevated electric grind rail along the boulevard shoulder (clear of center sprint lane)
        const rx = cx === 0 && cz === 0 ? 8.4 : aveX + 6.4;
        const z0 = cx === 0 && cz === 0 ? -6 : aveZ + 14;
        const z1 = cx === 0 && cz === 0 ? -38 : aveZ - 18;
        const ry = STREET_Y + 1.35;
        const len = Math.abs(z0 - z1);
        const midZ = (z0 + z1) * 0.5;
        batcher.add('trimCyan', rx, ry, midZ, 0.24, 0.2, len);
        batcher.add('cableSteel', rx, ry * 0.5, z0 - Math.sign(z0 - z1) * 1.2, 0.22, ry, 0.22);
        batcher.add('cableSteel', rx, ry * 0.5, z1 + Math.sign(z0 - z1) * 1.2, 0.22, ry, 0.22);
        this.physics.addRail({
          points: [
            { x: rx, y: ry + 0.1, z: z0 },
            { x: rx, y: ry + 0.1, z: z1 },
          ],
          radius: 0.72,
          tag: 'street_rail',
          chunkKey: key,
        });
      }
      if (chunkRng.chance(0.45)) {
        addSpeedRingToChunk({ x: aveX, y: STREET_Y + 5.5, z: aveZ + 12 });
      }
      // KUBO Solar-Cyber Streetlamps along dry avenue sidewalks (also act as Overdrive Siphon conduits!)
      const lampOffsets = [
        { x: aveX - 8.4, z: aveZ - 14, yaw: Math.PI * 0.5 },
        { x: aveX + 8.4, z: aveZ - 14, yaw: -Math.PI * 0.5 },
        { x: aveX - 8.4, z: aveZ + 14, yaw: Math.PI * 0.5 },
        { x: aveX + 8.4, z: aveZ + 14, yaw: -Math.PI * 0.5 },
      ];
      for (const lp of lampOffsets) {
        if (!isInsideLakeBasin(lp.x, lp.z, 4)) {
          chunkLamps.push({ x: lp.x, y: STREET_Y, z: lp.z, yaw: lp.yaw });
          this.siphonNodes.push({
            x: lp.x,
            y: STREET_Y + 5.2,
            z: lp.z,
            chunkKey: key,
            cooldown: 0,
          });
        }
      }
      // Avenue Neon Speed-Orb sightline chain guiding players toward boost pads & skylines!
      if (chunkRng.chance(0.62) || (cx === 0 && cz === 0)) {
        const orbX = cx === 0 && cz === 0 ? 0 : aveX;
        const orbStartZ = cx === 0 && cz === 0 ? -12 : aveZ + 18;
        for (let oi = 0; oi < 5; oi++) {
          addSpeedOrb(orbX, STREET_Y + 1.55 + Math.sin((oi / 4) * Math.PI) * 0.55, orbStartZ - oi * 6.5, oi === 4);
        }
      }
      if (chunkRng.chance(0.38) || (cx === 0 && cz === 0)) {
        // Glowing Cyan Wind-Tunnel Updraft Vent (tall rising vortex + twin rings — unmistakable from 100m away!)
        const ux = cx === 0 && cz === 0 ? -9.5 : aveX - 6.8;
        const uz = cx === 0 && cz === 0 ? -24 : aveZ - 26;
        batcher.add('cableSteel', ux, STREET_Y + 0.16, uz, 3.6, 0.24, 3.6);
        batcher.add('trimCyan', ux, STREET_Y + 0.34, uz, 2.7, 0.14, 2.7);
        const vortexCol = new Mesh(this._updraftVortexGeo, this._updraftVortexMat);
        vortexCol.position.set(ux, STREET_Y + 8.5, uz);
        chunkGroup.add(vortexCol);
        const ventRing = new Mesh(this._updraftRingGeo, this.palette.trimCyan);
        ventRing.position.set(ux, STREET_Y + 1.2, uz);
        chunkGroup.add(ventRing);
        const ventRingHigh = new Mesh(this._updraftRingGeo, this.palette.trimCyan);
        ventRingHigh.position.set(ux, STREET_Y + 5.2, uz);
        ventRingHigh.scale.setScalar(0.84);
        chunkGroup.add(ventRingHigh);
        this.animatedRings.push({ mesh: ventRing, chunkKey: key, dynamic: false, updraftBaseY: STREET_Y + 0.9, phase: 0 });
        this.animatedRings.push({ mesh: ventRingHigh, chunkKey: key, dynamic: false, updraftBaseY: STREET_Y + 0.9, phase: 0.5 });
        addRunnersVision(ux, STREET_Y + 3.8, uz, 0, -1);
        this.physics.addTrigger({
          type: 'updraft',
          x: ux,
          y: STREET_Y + 2.8,
          z: uz,
          rx: 2.4,
          ry: 3.2,
          rz: 2.4,
          data: { upSpeed: 36, fwdSpeed: 14 },
          chunkKey: key,
        });
      }
      if (chunkRng.chance(0.48)) {
        const tier = chunkRng.chance(0.22) ? 3 : chunkRng.chance(0.45) ? 2 : 1;
        const kind = tier === 3 ? 'pylon' : tier === 2 ? chunkRng.pick(['glass', 'van']) : chunkRng.pick(['crate', 'barrier']);
        props.push({ tier, kind, x: aveX, y: STREET_Y, z: aveZ });
      }
      if (crowds.length < 2 && chunkRng.chance(0.45)) {
        crowds.push({
          role: chunkRng.pick(['commuter', 'filmer', 'vendor', 'civilian']),
          x: aveX - 6,
          y: STREET_Y,
          z: aveZ + 4,
          patrolSpan: 3.5,
        });
      }
    }
    if ((cx !== 0 || cz !== 0) && localBlocks.length > 0 && chunkRng.chance(0.32)) {
      const targetBlk = chunkRng.pick(localBlocks);
      const type = chunkRng.pick(['ledge', 'hazard', 'pursuit', 'heist', 'escort', 'standoff']);
      const onRoof = targetBlk.topY > 6 && type !== 'pursuit';
      if (onRoof || !inLake) {
        dispatches.push({
          type,
          x: onRoof ? targetBlk.cx : aveX,
          y: onRoof ? targetBlk.topY : STREET_Y,
          z: onRoof ? targetBlk.cz : aveZ,
          radius: 7.0,
          speed: type === 'pursuit' ? 14 : 0,
        });
      }
    }

    // Flush quantized merged Trim-Sheet geometry (1 Macro + 1 Detail draw call per chunk!)
    const centerX = (minWorldX + maxWorldX) * 0.5;
    const centerZ = (minWorldZ + maxWorldZ) * 0.5;
    const flushed = batcher.flushQuantized(chunkGroup, this.trimMaterial, centerX, 0, centerZ);
    for (const g of flushed.disposables) disposables.push(g);

    // Flush studio-sculpted KUBO Voxel Trees in 1 InstancedMesh draw call per chunk!
    let treeMesh = null;
    let treeBudMesh = null;
    if (chunkTrees.length > 0 && this._kuboTree.opaque) {
      treeMesh = new InstancedMesh(this._kuboTree.opaque, this._kuboTreeMat, chunkTrees.length);
      treeMesh.castShadow = false;
      treeMesh.receiveShadow = true;
      treeMesh.frustumCulled = false;
      treeBudMesh = this._kuboTree.emissive
        ? new InstancedMesh(this._kuboTree.emissive, this._kuboTreeEmissiveMat, chunkTrees.length)
        : null;
      if (treeBudMesh) treeBudMesh.frustumCulled = false;
      for (let i = 0; i < chunkTrees.length; i++) {
        const t = chunkTrees[i];
        this._dummy.position.set(t.x, t.y, t.z);
        this._dummy.rotation.set(0, t.yaw, 0);
        this._dummy.scale.set(t.scaleXZ, t.scaleY, t.scaleXZ);
        this._dummy.updateMatrix();
        treeMesh.setMatrixAt(i, this._dummy.matrix);
        if (treeBudMesh) treeBudMesh.setMatrixAt(i, this._dummy.matrix);
      }
      treeMesh.instanceMatrix.needsUpdate = true;
      chunkGroup.add(treeMesh);
      if (treeBudMesh) {
        treeBudMesh.instanceMatrix.needsUpdate = true;
        chunkGroup.add(treeBudMesh);
      }
    }

    // Flush studio-sculpted KUBO Voxel Streetlamps (1 solid + 1 emissive InstancedMesh per chunk!)
    let lampMesh = null;
    let lampGlowMesh = null;
    if (chunkLamps.length > 0 && this._kuboLamp.opaque) {
      lampMesh = new InstancedMesh(this._kuboLamp.opaque, this._kuboMetalMat, chunkLamps.length);
      lampMesh.castShadow = false;
      lampMesh.receiveShadow = true;
      lampMesh.frustumCulled = false;
      lampGlowMesh = this._kuboLamp.emissive
        ? new InstancedMesh(this._kuboLamp.emissive, this._kuboTreeEmissiveMat, chunkLamps.length)
        : null;
      if (lampGlowMesh) lampGlowMesh.frustumCulled = false;
      for (let i = 0; i < chunkLamps.length; i++) {
        const lp = chunkLamps[i];
        this._dummy.position.set(lp.x, lp.y, lp.z);
        this._dummy.rotation.set(0, lp.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        lampMesh.setMatrixAt(i, this._dummy.matrix);
        if (lampGlowMesh) lampGlowMesh.setMatrixAt(i, this._dummy.matrix);
      }
      lampMesh.instanceMatrix.needsUpdate = true;
      chunkGroup.add(lampMesh);
      if (lampGlowMesh) {
        lampGlowMesh.instanceMatrix.needsUpdate = true;
        chunkGroup.add(lampGlowMesh);
      }
    }

    // Flush studio-sculpted KUBO Voxel Rooftop HVAC Units (1 solid + 1 emissive InstancedMesh per chunk!)
    let hvacMesh = null;
    let hvacGlowMesh = null;
    if (chunkHvacs.length > 0 && this._kuboHvac.opaque) {
      hvacMesh = new InstancedMesh(this._kuboHvac.opaque, this._kuboMetalMat, chunkHvacs.length);
      hvacMesh.castShadow = false;
      hvacMesh.receiveShadow = true;
      hvacMesh.frustumCulled = false;
      hvacGlowMesh = this._kuboHvac.emissive
        ? new InstancedMesh(this._kuboHvac.emissive, this._kuboTreeEmissiveMat, chunkHvacs.length)
        : null;
      if (hvacGlowMesh) hvacGlowMesh.frustumCulled = false;
      for (let i = 0; i < chunkHvacs.length; i++) {
        const hv = chunkHvacs[i];
        this._dummy.position.set(hv.x, hv.y, hv.z);
        this._dummy.rotation.set(0, hv.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        hvacMesh.setMatrixAt(i, this._dummy.matrix);
        if (hvacGlowMesh) hvacGlowMesh.setMatrixAt(i, this._dummy.matrix);
      }
      hvacMesh.instanceMatrix.needsUpdate = true;
      chunkGroup.add(hvacMesh);
      if (hvacGlowMesh) {
        hvacGlowMesh.instanceMatrix.needsUpdate = true;
        chunkGroup.add(hvacGlowMesh);
      }
    }

    // Flush studio-sculpted KUBO Voxel Jump-Pads (1 solid + 1 emissive InstancedMesh per chunk!)
    let jumpPadMesh = null;
    let jumpPadGlowMesh = null;
    if (chunkJumpPads.length > 0 && this._kuboJumpPad.opaque) {
      jumpPadMesh = new InstancedMesh(this._kuboJumpPad.opaque, this._kuboMetalMat, chunkJumpPads.length);
      jumpPadMesh.castShadow = false;
      jumpPadMesh.receiveShadow = true;
      jumpPadMesh.frustumCulled = false;
      jumpPadGlowMesh = this._kuboJumpPad.emissive
        ? new InstancedMesh(this._kuboJumpPad.emissive, this._kuboTreeEmissiveMat, chunkJumpPads.length)
        : null;
      if (jumpPadGlowMesh) jumpPadGlowMesh.frustumCulled = false;
      for (let i = 0; i < chunkJumpPads.length; i++) {
        const jp = chunkJumpPads[i];
        this._dummy.position.set(jp.x, jp.y, jp.z);
        this._dummy.rotation.set(0, jp.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        jumpPadMesh.setMatrixAt(i, this._dummy.matrix);
        if (jumpPadGlowMesh) jumpPadGlowMesh.setMatrixAt(i, this._dummy.matrix);
      }
      jumpPadMesh.instanceMatrix.needsUpdate = true;
      chunkGroup.add(jumpPadMesh);
      if (jumpPadGlowMesh) {
        jumpPadGlowMesh.instanceMatrix.needsUpdate = true;
        chunkGroup.add(jumpPadGlowMesh);
      }
    }

    // Flush studio-sculpted KUBO Overdrive Speed Gates (1 solid + 1 emissive InstancedMesh per chunk!)
    let gateMesh = null;
    let gateGlowMesh = null;
    if (chunkGates.length > 0 && this._kuboSpeedGate.opaque) {
      gateMesh = new InstancedMesh(this._kuboSpeedGate.opaque, this._kuboMetalMat, chunkGates.length);
      gateMesh.castShadow = false;
      gateMesh.receiveShadow = true;
      gateMesh.frustumCulled = false;
      gateGlowMesh = this._kuboSpeedGate.emissive
        ? new InstancedMesh(this._kuboSpeedGate.emissive, this._kuboTreeEmissiveMat, chunkGates.length)
        : null;
      if (gateGlowMesh) gateGlowMesh.frustumCulled = false;
      for (let i = 0; i < chunkGates.length; i++) {
        const g = chunkGates[i];
        this._dummy.position.set(g.x, g.y, g.z);
        this._dummy.rotation.set(0, g.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        gateMesh.setMatrixAt(i, this._dummy.matrix);
        if (gateGlowMesh) gateGlowMesh.setMatrixAt(i, this._dummy.matrix);
      }
      gateMesh.instanceMatrix.needsUpdate = true;
      chunkGroup.add(gateMesh);
      if (gateGlowMesh) {
        gateGlowMesh.instanceMatrix.needsUpdate = true;
        chunkGroup.add(gateGlowMesh);
      }
    }

    // Flush studio-sculpted KUBO Shibuya Holo-Billboards (1 solid + 1 emissive InstancedMesh per chunk!)
    let billboardMesh = null;
    let billboardGlowMesh = null;
    if (chunkBillboards.length > 0 && this._kuboBillboard.opaque) {
      billboardMesh = new InstancedMesh(this._kuboBillboard.opaque, this._kuboMetalMat, chunkBillboards.length);
      billboardMesh.castShadow = false;
      billboardMesh.receiveShadow = true;
      billboardMesh.frustumCulled = false;
      billboardGlowMesh = this._kuboBillboard.emissive
        ? new InstancedMesh(this._kuboBillboard.emissive, this._kuboTreeEmissiveMat, chunkBillboards.length)
        : null;
      if (billboardGlowMesh) billboardGlowMesh.frustumCulled = false;
      for (let i = 0; i < chunkBillboards.length; i++) {
        const bb = chunkBillboards[i];
        this._dummy.position.set(bb.x, bb.y, bb.z);
        this._dummy.rotation.set(0, bb.yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        billboardMesh.setMatrixAt(i, this._dummy.matrix);
        if (billboardGlowMesh) billboardGlowMesh.setMatrixAt(i, this._dummy.matrix);
      }
      billboardMesh.instanceMatrix.needsUpdate = true;
      chunkGroup.add(billboardMesh);
      if (billboardGlowMesh) {
        billboardGlowMesh.instanceMatrix.needsUpdate = true;
        chunkGroup.add(billboardGlowMesh);
      }
    }

    this.worldGroup.add(chunkGroup);

    // Compute exact chunk AABB + tall skyscraper occluder footprints for Frustum & 2.5D Occlusion Culling
    let chunkMaxY = 12;
    const occluderTowers = [];
    for (let i = 0; i < flushed.auditBoxes.length; i++) {
      const b = flushed.auditBoxes[i];
      if (b.maxY > chunkMaxY) chunkMaxY = b.maxY;
      if (b.maxY >= 32 && b.maxX - b.minX >= 14 && b.maxZ - b.minZ >= 14) {
        occluderTowers.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, maxY: b.maxY });
      }
    }
    const bounds = new Box3(
      new Vector3(minWorldX - 4, -6, minWorldZ - 4),
      new Vector3(maxWorldX + 4, chunkMaxY + 6, maxWorldZ + 4)
    );

    if (this.destruction && props.length > 0) {
      this.destruction.addChunkProps(key, props);
    }
    if (this.crowds && (crowds.length > 0 || dispatches.length > 0)) {
      this.crowds.addChunkEntities(key, crowds, dispatches);
    }

    for (const a of chunkAuditBoxes) this.solidAuditManifest.push(a);
    for (const r of chunkAuditRamps) this.solidAuditManifest.push(r);

    this.loadedChunks.set(key, {
      key,
      cx,
      cz,
      centerX,
      centerZ,
      bounds,
      occluderTowers,
      macroMesh: flushed.macroMesh,
      detailMesh: flushed.detailMesh,
      treeMesh,
      treeBudMesh,
      lampMesh,
      lampGlowMesh,
      hvacMesh,
      hvacGlowMesh,
      jumpPadMesh,
      jumpPadGlowMesh,
      gateMesh,
      gateGlowMesh,
      billboardMesh,
      billboardGlowMesh,
      quantizedBytes: flushed.quantizedBytes,
      unquantizedBytes: flushed.unquantizedBytes,
      group: chunkGroup,
      disposables,
      rings: chunkRings,
      voxelCount: flushed.totalBlocks,
      auditBoxes: flushed.auditBoxes,
    });
    this.activeVoxelCount += flushed.totalBlocks;
    this.activeQuantizedBytes += flushed.quantizedBytes;
    this.activeUnquantizedBytes += flushed.unquantizedBytes;
    this.totalChunksGenerated++;
  }

  _unloadChunk(key, chunk) {
    this.worldGroup.remove(chunk.group);
    for (const g of chunk.disposables) g.dispose();
    // Dispose any InstancedMesh internal attribute buffers safely
    chunk.group.traverse((obj) => {
      if (obj.isInstancedMesh) {
        obj.dispose();
      }
    });

    this.animatedRings = this.animatedRings.filter((r) => r.chunkKey !== key);
    this.speedOrbs = this.speedOrbs.filter((o) => o.chunkKey !== key);
    this.siphonNodes = this.siphonNodes.filter((n) => n.chunkKey !== key);
    this.runnersVisionMarkers = this.runnersVisionMarkers.filter((m) => m.chunkKey !== key);
    this.solidAuditManifest = this.solidAuditManifest.filter((m) => m.chunkKey !== key);
    this.physics.removeChunk(key);
    if (this.destruction) this.destruction.removeChunkProps(key);
    if (this.crowds) this.crowds.removeChunkEntities(key);

    this.activeVoxelCount = Math.max(0, this.activeVoxelCount - chunk.voxelCount);
    this.activeQuantizedBytes = Math.max(0, this.activeQuantizedBytes - (chunk.quantizedBytes || 0));
    this.activeUnquantizedBytes = Math.max(0, this.activeUnquantizedBytes - (chunk.unquantizedBytes || 0));
    this.loadedChunks.delete(key);
    this.totalChunksUnloaded++;
  }

  _buildRankedCircuitLandmarks() {
    const trackGeo = (g) => {
      this._circuitDisposables.geos.push(g);
      return g;
    };
    const trackMat = (m) => {
      this._circuitDisposables.mats.push(m);
      return m;
    };

    // 4 Checkpoints along the Central North/South Grand Boulevards
    this.checkpoints.forEach((cp, idx) => {
      const arch = new Group();
      arch.position.set(cp.x, cp.y, cp.z);
      const pw = 0.55;
      const ph = 5.4;
      const pillarGeo = trackGeo(new BoxGeometry(pw, ph, pw));
      const pL = new Mesh(pillarGeo, this.palette.concreteSlate);
      pL.position.set(-4.6, ph * 0.5, 0);
      const pR = new Mesh(pillarGeo, this.palette.concreteSlate);
      pR.position.set(4.6, ph * 0.5, 0);
      const barGeo = trackGeo(new BoxGeometry(9.8, 0.52, 0.55));
      const barMat = trackMat(
        new MeshStandardMaterial({
          color: idx === 0 ? 0x00e5ff : 0x475569,
          emissive: idx === 0 ? 0x00e5ff : 0x334155,
          emissiveIntensity: idx === 0 ? 1.75 : 0.45,
        })
      );
      const bar = new Mesh(barGeo, barMat);
      bar.position.set(0, ph + 0.1, 0);
      // Skyward guide beam visible ONLY on the active next sequential checkpoint!
      const beamGeo = trackGeo(new CylinderGeometry(0.45, 2.2, 68, 10, 1, true));
      const beamMat = trackMat(
        new MeshBasicMaterial({
          color: 0x00e5ff,
          transparent: true,
          opacity: 0.16,
          side: DoubleSide,
          depthWrite: false,
          blending: AdditiveBlending,
        })
      );
      const beam = new Mesh(beamGeo, beamMat);
      beam.position.set(0, ph + 34, 0);
      beam.visible = idx === 0;
      arch.add(pL, pR, bar, beam);
      this.circuitGroup.add(arch);
      this.checkpointMeshes.push({ idx, barMat, beam });

      for (const [side, ox] of [
        ['L', -4.6],
        ['R', 4.6],
      ]) {
        const col = this.physics.addBox({
          minX: cp.x + ox - pw * 0.5,
          maxX: cp.x + ox + pw * 0.5,
          minY: cp.y,
          maxY: cp.y + ph,
          minZ: cp.z - pw * 0.5,
          maxZ: cp.z + pw * 0.5,
          tag: 'pillar',
          wallRunnable: false,
        });
        this.solidAuditManifest.push({
          name: `cp_${idx}_pillar_${side}`,
          kind: 'box',
          minX: col.minX,
          maxX: col.maxX,
          minY: col.minY,
          maxY: col.maxY,
          minZ: col.minZ,
          maxZ: col.maxZ,
          colliderId: col.id,
          chunkKey: null,
        });
      }

      this.physics.addTrigger({
        type: 'checkpoint',
        x: cp.x,
        y: cp.y + 2.6,
        z: cp.z,
        rx: 4.1,
        ry: 3.2,
        rz: 1.8,
        data: { index: idx, total: this.checkpoints.length, yaw: cp.yaw ?? Math.PI },
      });
    });

    // Finish Gate
    const f = this.finish;
    const fGroup = new Group();
    fGroup.position.set(f.x, f.y, f.z);
    const fpw = 1.0;
    const fph = 9.5;
    const fPillarGeo = trackGeo(new BoxGeometry(fpw, fph, fpw));
    const fL = new Mesh(fPillarGeo, this.palette.concreteSlate);
    fL.position.set(-6.5, fph * 0.5, 0);
    const fR = new Mesh(fPillarGeo, this.palette.concreteSlate);
    fR.position.set(6.5, fph * 0.5, 0);
    const fTopGeo = trackGeo(new BoxGeometry(14.2, 1.1, 1.1));
    const fTop = new Mesh(fTopGeo, this.palette.trimGold);
    fTop.position.set(0, fph, 0);
    const fPortalGeo = trackGeo(new PlaneGeometry(12.0, 8.8));
    const fPortalMat = trackMat(
      new MeshBasicMaterial({
        color: 0xffb703,
        transparent: true,
        opacity: 0.14,
        side: DoubleSide,
        depthWrite: false,
      })
    );
    this._finishPortalMat = fPortalMat;
    const fPortal = new Mesh(fPortalGeo, fPortalMat);
    fPortal.position.set(0, 4.6, 0);
    const fBeamGeo = trackGeo(new CylinderGeometry(0.6, 3.2, 82, 12, 1, true));
    const fBeamMat = trackMat(
      new MeshBasicMaterial({
        color: 0xffb703,
        transparent: true,
        opacity: 0.2,
        side: DoubleSide,
        depthWrite: false,
        blending: AdditiveBlending,
      })
    );
    this._finishBeam = new Mesh(fBeamGeo, fBeamMat);
    this._finishBeam.position.set(0, fph + 41, 0);
    this._finishBeam.visible = false;
    fGroup.add(fL, fR, fTop, fPortal, this._finishBeam);
    this.circuitGroup.add(fGroup);

    for (const [side, ox] of [
      ['L', -6.5],
      ['R', 6.5],
    ]) {
      const col = this.physics.addBox({
        minX: f.x + ox - fpw * 0.5,
        maxX: f.x + ox + fpw * 0.5,
        minY: f.y,
        maxY: f.y + fph,
        minZ: f.z - fpw * 0.5,
        maxZ: f.z + fpw * 0.5,
        tag: 'pillar',
        wallRunnable: false,
      });
      this.solidAuditManifest.push({
        name: `finish_pillar_${side}`,
        kind: 'box',
        minX: col.minX,
        maxX: col.maxX,
        minY: col.minY,
        maxY: col.maxY,
        minZ: col.minZ,
        maxZ: col.maxZ,
        colliderId: col.id,
        chunkKey: null,
      });
    }

    this.physics.addTrigger({
      type: 'finish',
      x: f.x,
      y: f.y + 4.5,
      z: f.z,
      rx: 5.8,
      ry: 5.2,
      rz: 2.2,
      data: { requiredCheckpoints: this.checkpoints.length },
    });
  }

  setCircuitVisible(visible) {
    if (this.circuitGroup) {
      this.circuitGroup.visible = Boolean(visible);
    }
  }

  // Sandbox Dynamic Spawners (oriented along player running yaw!)
  spawnLaunchRamp(pos, yaw = Math.PI) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let dir = '-z';
    let rotY = Math.PI / 2;
    let w = 7;
    let d = 9;
    if (Math.abs(fx) >= Math.abs(fz)) {
      if (fx >= 0) {
        dir = '+x';
        rotY = 0;
      } else {
        dir = '-x';
        rotY = Math.PI;
      }
      w = 9;
      d = 7;
    } else if (fz >= 0) {
      dir = '+z';
      rotY = -Math.PI / 2;
    }

    const rise = 3.2;
    const len = 9;
    const wid = 7;
    const shape = new Shape();
    shape.moveTo(0, 0);
    shape.lineTo(len, 0);
    shape.lineTo(len, rise);
    shape.closePath();
    const geo = new ExtrudeGeometry(shape, { depth: wid, bevelEnabled: false });
    geo.translate(-len * 0.5, 0, -wid * 0.5);
    geo.rotateY(rotY);
    this._dynamicDisposables.geos.push(geo);

    const mesh = new Mesh(geo, this.palette.ramp);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.castShadow = true;
    this.dynamicGroup.add(mesh);

    this.physics.addRamp({
      minX: pos.x - w * 0.5,
      maxX: pos.x + w * 0.5,
      minZ: pos.z - d * 0.5,
      maxZ: pos.z + d * 0.5,
      baseY: pos.y,
      topY: pos.y + rise,
      dir,
      dynamic: true,
    });
  }

  spawnBoostPad(pos, yaw = Math.PI) {
    const halfW = 2.25;
    const halfD = 3.25;
    const geo = new BoxGeometry(halfW * 2, 0.14, halfD * 2);
    this._dynamicDisposables.geos.push(geo);
    const mesh = new Mesh(geo, this.palette.trimCyan);
    mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    mesh.rotation.y = yaw;
    this.dynamicGroup.add(mesh);

    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    this.physics.addTrigger({
      type: 'boost',
      x: pos.x,
      y: pos.y + 0.6,
      z: pos.z,
      rx: halfW * c + halfD * s,
      ry: 1.2,
      rz: halfW * s + halfD * c,
      data: { speed: 84, dirX: Math.sin(yaw), dirZ: Math.cos(yaw) },
      dynamic: true,
    });
  }

  spawnSpeedRing(pos, yaw = Math.PI, extraData = null) {
    const mesh = new Mesh(this._ringGeo, extraData?.chainId ? this.palette.trimCyan : this.palette.trimGold);
    mesh.position.set(pos.x, pos.y + (extraData?.rawY ? 0 : 3.2), pos.z);
    mesh.rotation.y = yaw;
    this.dynamicGroup.add(mesh);
    const entry = { mesh, chunkKey: null, dynamic: true, chainId: extraData?.chainId || null, triggerId: null };
    this.animatedRings.push(entry);

    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    const trig = this.physics.addTrigger({
      type: 'ring',
      x: mesh.position.x,
      y: mesh.position.y,
      z: mesh.position.z,
      rx: 3.1 * c + 1.6 * s,
      ry: 3.1,
      rz: 3.1 * s + 1.6 * c,
      data: extraData || undefined,
      dynamic: true,
    });
    entry.triggerId = trig.id;
    return { entry, triggerId: trig.id };
  }

  /**
   * Spawns a spontaneous 4-ring Kinetic Arc Chain ahead along the player's heading.
   */
  spawnRingChain(origin, yaw) {
    this.clearRingChain();
    const chainId = `chain_${Date.now()}`;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rings = [];
    for (let i = 1; i <= 4; i++) {
      const dist = i * 20;
      const rx = origin.x + fwdX * dist;
      const rz = origin.z + fwdZ * dist;
      const hit = this.physics.raycastDown(rx, Math.max(origin.y + 12, 40), rz, 60);
      const baseFloor = hit ? hit.y : Math.max(0, origin.y - 3);
      const arcBoost = Math.sin((i / 5) * Math.PI) * 3.5;
      const ry = Math.max(baseFloor + 2.8, origin.y + arcBoost);
      const spawned = this.spawnSpeedRing(
        { x: rx, y: ry, z: rz },
        yaw,
        { chainId, step: i, total: 4, rawY: true }
      );
      rings.push(spawned);
    }
    this._activeRingChain = { id: chainId, rings, cleared: new Set(), ttl: 14.0 };
    return chainId;
  }

  consumeChainRing(triggerId, chainId) {
    const ch = this._activeRingChain;
    if (!ch || ch.id !== chainId) return { active: false, completed: false, count: 0, total: 4 };
    ch.cleared.add(triggerId);
    const found = ch.rings.find((r) => r.triggerId === triggerId);
    if (found?.entry?.mesh) found.entry.mesh.visible = false;
    const completed = ch.cleared.size >= ch.rings.length;
    if (completed) {
      this.clearRingChain();
    }
    return { active: true, completed, count: ch.cleared.size, total: ch.rings.length };
  }

  clearRingChain() {
    const ch = this._activeRingChain;
    if (!ch) return;
    const ids = new Set(ch.rings.map((r) => r.triggerId));
    for (const r of ch.rings) {
      if (r.entry?.mesh) this.dynamicGroup.remove(r.entry.mesh);
    }
    this.animatedRings = this.animatedRings.filter((r) => r.chainId !== ch.id);
    this.physics.triggers = this.physics.triggers.filter((t) => !ids.has(t.id));
    this._activeRingChain = null;
  }

  tickRingChain(dt) {
    if (!this._activeRingChain) return;
    this._activeRingChain.ttl -= dt;
    if (this._activeRingChain.ttl <= 0) {
      this.clearRingChain();
    }
  }

  markCheckpointPassed(idx) {
    const nextIdx = idx + 1;
    for (const cp of this.checkpointMeshes) {
      if (cp.idx <= idx) {
        cp.barMat.color.setHex(0x22c55e);
        cp.barMat.emissive.setHex(0x22c55e);
        cp.barMat.emissiveIntensity = 1.35;
        if (cp.beam) cp.beam.visible = false;
      } else if (cp.idx === nextIdx) {
        cp.barMat.color.setHex(0x00e5ff);
        cp.barMat.emissive.setHex(0x00e5ff);
        cp.barMat.emissiveIntensity = 1.9;
        if (cp.beam) cp.beam.visible = true;
      } else {
        cp.barMat.color.setHex(0x475569);
        cp.barMat.emissive.setHex(0x334155);
        cp.barMat.emissiveIntensity = 0.45;
        if (cp.beam) cp.beam.visible = false;
      }
    }
    const allCleared = nextIdx >= this.checkpoints.length;
    if (this._finishPortalMat) this._finishPortalMat.opacity = allCleared ? 0.34 : 0.14;
    if (this._finishBeam) this._finishBeam.visible = allCleared;
  }

  resetCheckpointVisuals() {
    for (const cp of this.checkpointMeshes) {
      const isFirst = cp.idx === 0;
      cp.barMat.color.setHex(isFirst ? 0x00e5ff : 0x475569);
      cp.barMat.emissive.setHex(isFirst ? 0x00e5ff : 0x334155);
      cp.barMat.emissiveIntensity = isFirst ? 1.75 : 0.45;
      if (cp.beam) cp.beam.visible = isFirst;
    }
    if (this._finishPortalMat) this._finishPortalMat.opacity = 0.14;
    if (this._finishBeam) this._finishBeam.visible = false;
  }

  /**
   * Builds the landmark Grand Solar Lake (308m x 216m animated GLSL water body) and the
   * Monumental Twin-Tower Solar Suspension Bridge spanning straight north-south along x = 0.
   */
  _buildGrandLakeAndBridge() {
    const B = GRAND_LAKE_BOUNDS;
    const trackGeo = (g) => {
      this._lakeDisposables.geos.push(g);
      return g;
    };
    const trackMat = (m) => {
      this._lakeDisposables.mats.push(m);
      return m;
    };
    const batcher = new VoxelBatcher();

    const registerLakeSolid = (name, minX, maxX, minY, maxY, minZ, maxZ, tag = 'bridge', wallRunnable = false) => {
      const col = this.physics.addBox({
        minX,
        maxX,
        minY,
        maxY,
        minZ,
        maxZ,
        tag,
        wallRunnable,
        dynamic: false,
        chunkKey: null,
      });
      this.solidAuditManifest.push({
        name,
        kind: 'box',
        minX,
        maxX,
        minY,
        maxY,
        minZ,
        maxZ,
        colliderId: col.id,
        chunkKey: null,
      });
      return col;
    };

    // 1. Register physics water zone for high-speed water-running & sinking!
    this.physics.addWaterZone({
      minX: B.waterMinX,
      maxX: B.waterMaxX,
      minZ: B.waterMinZ,
      maxZ: B.waterMaxZ,
      surfaceY: B.surfaceY,
      floorY: B.floorY,
      shoreY: STREET_Y,
      chunkKey: null,
    });

    // 2. Animated GLSL Lake Surface Plane (subdivided for smooth vertex waves + runner wake)
    const waterW = B.waterMaxX - B.waterMinX; // 308m
    const waterD = B.waterMaxZ - B.waterMinZ; // 216m
    const waterGeo = trackGeo(new PlaneGeometry(waterW, waterD, 64, 48));
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new Mesh(waterGeo, this.waterMaterial);
    waterMesh.position.set((B.waterMinX + B.waterMaxX) * 0.5, B.surfaceY, (B.waterMinZ + B.waterMaxZ) * 0.5);
    waterMesh.receiveShadow = true;
    this.lakeGroup.add(waterMesh);

    // Solid underwater lakebed basin floor
    const bedGeo = trackGeo(new BoxGeometry(waterW + 8, 1.0, waterD + 8));
    const bedMat = trackMat(new MeshStandardMaterial({ color: 0x082f49, roughness: 0.95 }));
    const bedMesh = new Mesh(bedGeo, bedMat);
    bedMesh.position.set((B.waterMinX + B.waterMaxX) * 0.5, B.floorY - 0.5, (B.waterMinZ + B.waterMaxZ) * 0.5);
    this.lakeGroup.add(bedMesh);

    // 3. Four Solid Lakeside Seawall Promenades framing the basin cleanly (7m wide at y = 0)
    // South promenade: z in [-76, -69]
    batcher.addBounds('sidewalk', B.basinMinX, B.basinMaxX, B.floorY, STREET_Y, B.waterMaxZ, B.basinMaxZ);
    batcher.add('trimCyan', 0, STREET_Y + 0.08, B.waterMaxZ + 0.25, waterW, 0.1, 0.45);
    registerLakeSolid('lake_seawall_south', B.basinMinX, B.basinMaxX, B.floorY, STREET_Y, B.waterMaxZ, B.basinMaxZ, 'plaza', false);

    // North promenade: z in [-299, -292]
    batcher.addBounds('sidewalk', B.basinMinX, B.basinMaxX, B.floorY, STREET_Y, B.basinMinZ, B.waterMinZ);
    batcher.add('trimCyan', 0, STREET_Y + 0.08, B.waterMinZ - 0.25, waterW, 0.1, 0.45);
    registerLakeSolid('lake_seawall_north', B.basinMinX, B.basinMaxX, B.floorY, STREET_Y, B.basinMinZ, B.waterMinZ, 'plaza', false);

    // West promenade: x in [-161, -154]
    batcher.addBounds('sidewalk', B.basinMinX, B.waterMinX, B.floorY, STREET_Y, B.waterMinZ, B.waterMaxZ);
    batcher.add('trimCyan', B.waterMinX - 0.25, STREET_Y + 0.14, (B.waterMinZ + B.waterMaxZ) * 0.5, 0.45, 0.1, waterD - 0.6);
    registerLakeSolid('lake_seawall_west', B.basinMinX, B.waterMinX, B.floorY, STREET_Y, B.waterMinZ, B.waterMaxZ, 'plaza', false);

    // East promenade: x in [154, 161]
    batcher.addBounds('sidewalk', B.waterMaxX, B.basinMaxX, B.floorY, STREET_Y, B.waterMinZ, B.waterMaxZ);
    batcher.add('trimCyan', B.waterMaxX + 0.25, STREET_Y + 0.14, (B.waterMinZ + B.waterMaxZ) * 0.5, 0.45, 0.1, waterD - 0.6);
    registerLakeSolid('lake_seawall_east', B.waterMaxX, B.basinMaxX, B.floorY, STREET_Y, B.waterMinZ, B.waterMaxZ, 'plaza', false);

    // Scenic lakeside waterfront launch ramps (jump straight out onto the lake at speed!)
    const addBridgeRamp = (r, name) => {
      const shape = new Shape();
      shape.moveTo(0, 0);
      shape.lineTo(r.d, 0);
      shape.lineTo(r.d, r.rise);
      shape.closePath();
      const geo = trackGeo(new ExtrudeGeometry(shape, { depth: r.w, bevelEnabled: false }));
      geo.translate(-r.d * 0.5, 0, -r.w * 0.5);
      geo.rotateY(r.dir === '+z' ? -Math.PI / 2 : Math.PI / 2);

      const mesh = new Mesh(geo, r.mat || this.palette.ramp);
      mesh.position.set(r.x, r.y, r.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.lakeGroup.add(mesh);

      const col = this.physics.addRamp({
        minX: r.x - r.w * 0.5,
        maxX: r.x + r.w * 0.5,
        minZ: r.z - r.d * 0.5,
        maxZ: r.z + r.d * 0.5,
        baseY: r.y,
        topY: r.y + r.rise,
        dir: r.dir,
        tag: 'ramp',
        chunkKey: null,
      });
      this.solidAuditManifest.push({
        name,
        kind: 'ramp',
        minX: col.minX,
        maxX: col.maxX,
        baseY: col.baseY,
        topY: col.topY,
        minZ: col.minZ,
        maxZ: col.maxZ,
        dir: col.dir,
        colliderId: col.id,
        chunkKey: null,
      });
    };

    // 4. MONUMENTAL GRAND SOLAR SUSPENSION BRIDGE (South-North along x = 0)
    const deckW = 20; // x in [-10, +10]
    const deckY = B.bridgeDeckY; // 14.0m above street
    const deckZSouth = -99;
    const deckZNorth = -269;
    const deckLen = deckZSouth - deckZNorth; // 170m suspended highway span

    // South Approach Ramp (z: -51 -> -99, y: 0 -> 14)
    addBridgeRamp(
      { x: 0, y: STREET_Y, z: -75, w: deckW, d: 48, rise: deckY, dir: '-z', mat: this.palette.concreteSlate },
      'bridge_approach_south'
    );
    // North Approach Ramp (z: -317 -> -269, y: 0 -> 14)
    addBridgeRamp(
      { x: 0, y: STREET_Y, z: -293, w: deckW, d: 48, rise: deckY, dir: '+z', mat: this.palette.concreteSlate },
      'bridge_approach_north'
    );

    // Main Textured Highway Suspension Deck (solid roadbed + under-truss steel girder)
    const deckGeo = trackGeo(new BoxGeometry(deckW, 1.4, deckLen));
    const deckMesh = new Mesh(deckGeo, this.palette.bridgeDeck);
    deckMesh.position.set(0, deckY - 0.7, (deckZSouth + deckZNorth) * 0.5);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    this.lakeGroup.add(deckMesh);

    // Glowing deck edge trims + steel under-trusses (offset 0.08m outward from deck edge -> zero Z-fighting!)
    batcher.addBounds('concreteSlate', -deckW * 0.5 - 0.88, -deckW * 0.5 - 0.08, deckY - 2.0, deckY + 0.82, deckZNorth, deckZSouth);
    batcher.addBounds('concreteSlate', deckW * 0.5 + 0.08, deckW * 0.5 + 0.88, deckY - 2.0, deckY + 0.82, deckZNorth, deckZSouth);
    batcher.add('trimGold', -deckW * 0.5 - 0.48, deckY + 0.96, (deckZSouth + deckZNorth) * 0.5, 0.35, 0.18, deckLen);
    batcher.add('trimGold', deckW * 0.5 + 0.48, deckY + 0.96, (deckZSouth + deckZNorth) * 0.5, 0.35, 0.18, deckLen);
    registerLakeSolid('bridge_main_deck', -deckW * 0.5, deckW * 0.5, deckY - 1.6, deckY, deckZNorth, deckZSouth, 'bridge', false);

    // Twin Monumental 78m-Tall Climbable H-Frame Suspension Pylon Towers (z = -138 and z = -230)
    const towerZs = [-138, -230];
    const towerTopY = 78;
    const legOffsetX = 11.0;

    for (let tIdx = 0; tIdx < towerZs.length; tIdx++) {
      const tz = towerZs[tIdx];
      // Concrete marine pier footings rising from the lakebed
      for (const side of [-1, 1]) {
        const lx = side * legOffsetX;
        batcher.addBounds('concreteWhite', lx - 2.7, lx + 2.7, B.floorY, deckY - 0.06, tz - 3.7, tz + 3.7);
        registerLakeSolid(
          `bridge_pier_${tIdx}_${side}`,
          lx - 2.7,
          lx + 2.7,
          B.floorY,
          deckY,
          tz - 3.7,
          tz + 3.7,
          'roof',
          true
        );

        // Tall 64m Solar-Vermilion steel pylon shaft (100% 90° wall-climbable!)
        batcher.addBounds('bridgeSteel', lx - 1.9, lx + 1.9, deckY, towerTopY, tz - 2.3, tz + 2.3);
        // Recessed crown trim cleanly below towerTopY -> zero rooftop flashing!
        batcher.add('trimGold', lx, towerTopY - 0.6, tz, 4.3, 0.58, 4.9);
        // Spire beacon antenna
        batcher.addBounds('cableSteel', lx - 0.28, lx + 0.28, towerTopY, towerTopY + 7.5, tz - 0.28, tz + 0.28);
        batcher.add('trimMagenta', lx, towerTopY + 8.0, tz, 0.9, 0.9, 0.9);
        registerLakeSolid(
          `bridge_pylon_${tIdx}_${side}`,
          lx - 1.9,
          lx + 1.9,
          deckY,
          towerTopY,
          tz - 2.3,
          tz + 2.3,
          'roof',
          true
        );
      }

      // Three solid architectural H-frame portal crossbeams connecting the twin legs
      for (const [bIdx, beamY] of [
        [0, 32],
        [1, 52],
        [2, 72],
      ]) {
        batcher.addBounds('bridgeSteel', -legOffsetX + 1.92, legOffsetX - 1.92, beamY, beamY + 3.6, tz - 1.6, tz + 1.6);
        batcher.add('trimCyan', 0, beamY + 3.0, tz, (legOffsetX - 1.96) * 2, 0.36, 3.4);
        registerLakeSolid(
          `bridge_crossbeam_${tIdx}_${bIdx}`,
          -legOffsetX + 1.92,
          legOffsetX - 1.92,
          beamY,
          beamY + 3.6,
          tz - 1.6,
          tz + 1.6,
          'roof',
          false
        );
      }
    }

    // 5. Sweeping Parabolic Catenary Main Suspension Cables & Vertical Suspender Hangers!
    const evalCableY = (z) => {
      if (z >= -138) {
        const u = Math.max(0, Math.min(1, (-69 - z) / (-69 - -138)));
        return 14.5 + 61.0 * Math.pow(u, 1.55);
      }
      if (z <= -230) {
        const u = Math.max(0, Math.min(1, (z - -299) / (-230 - -299)));
        return 14.5 + 61.0 * Math.pow(u, 1.55);
      }
      const t = (z - -138) / (-230 - -138);
      const c = 2 * t - 1;
      return 20.5 + 55.0 * c * c;
    };

    for (const side of [-1, 1]) {
      // Grindable gold bridge deck side guardrail (z = deckZSouth -> deckZNorth)
      const railX = side * (deckW * 0.5 + 0.48);
      this.physics.addRail({
        points: [
          { x: railX, y: deckY + 1.05, z: deckZSouth },
          { x: railX, y: deckY + 1.05, z: deckZNorth },
        ],
        radius: 0.72,
        tag: 'bridge_rail',
        chunkKey: null,
      });

      const cx = side * (deckW * 0.5 + 1.6);
      const pts = [];
      for (let z = -69; z >= -299; z -= 5) {
        pts.push(new Vector3(cx, evalCableY(z), z));
      }
      const curve = new CatmullRomCurve3(pts);
      const cableGeo = trackGeo(new TubeGeometry(curve, 72, 0.42, 8, false));
      const cableMesh = new Mesh(cableGeo, this.palette.cableSteel);
      cableMesh.castShadow = true;
      this.lakeGroup.add(cableMesh);

      // Register the entire 230m sweeping parabolic suspension cable as a grindable electric cable!
      const railPts = curve.getPoints(48).map((p) => ({ x: p.x, y: p.y + 0.44, z: p.z }));
      this.physics.addRail({
        points: railPts,
        radius: 0.95,
        tag: 'suspension_cable',
        chunkKey: null,
      });

      // Concrete waterfront anchorage piers grounding the outer ends of each suspension cable (z = -69 & -299)
      for (const az of [-69, -299]) {
        batcher.addBounds('concreteWhite', cx - 1.6, cx + 1.6, B.floorY, 15.2, az - 2.2, az + 2.2);
        batcher.add('trimGold', cx, 15.28, az, 3.4, 0.24, 4.6);
        registerLakeSolid(
          `bridge_cable_anchor_${side < 0 ? 'w' : 'e'}_${az === -69 ? 's' : 'n'}`,
          cx - 1.6,
          cx + 1.6,
          B.floorY,
          15.2,
          az - 2.2,
          az + 2.2,
          'roof',
          true
        );
      }

      // Vertical suspender cables connecting main cable down to bridge deck every 7m
      for (let z = -98; z >= -270; z -= 7) {
        if (Math.abs(z - -138) < 4 || Math.abs(z - -230) < 4) continue;
        const topY = evalCableY(z);
        if (topY > deckY + 1.5) {
          batcher.addBounds('cableSteel', cx - 0.14, cx + 0.14, deckY + 0.4, topY, z - 0.14, z + 0.14);
        }
      }
    }

    // 6. Bridge Kinetic Boost Pads & Aerial Speed Rings for exhilarating lake crossings!
    for (const bz of [-116, -184, -252]) {
      batcher.add('trimCyan', 0, deckY + 0.12, bz, 6.5, 0.12, 11.0);
      this.physics.addTrigger({
        type: 'boost',
        x: 0,
        y: deckY + 0.6,
        z: bz,
        rx: 3.25,
        ry: 1.4,
        rz: 5.5,
        data: { speed: 92, dirX: 0, dirZ: -1 },
        chunkKey: null,
      });
    }
    for (const rz of [-158, -210]) {
      const ring = new Mesh(this._ringGeo, this.palette.trimGold);
      ring.position.set(0, deckY + 4.4, rz);
      this.lakeGroup.add(ring);
      this.animatedRings.push({ mesh: ring, chunkKey: null, dynamic: false });
      this.physics.addTrigger({
        type: 'ring',
        x: 0,
        y: deckY + 4.4,
        z: rz,
        rx: 3.0,
        ry: 3.0,
        rz: 1.5,
        chunkKey: null,
      });
    }

    // Waterfront speed-launch ramps on South Shore East & West sides for direct lake water-running!
    addBridgeRamp({ x: 46, y: STREET_Y, z: -72, w: 8, d: 8, rise: 2.6, dir: '-z' }, 'lake_south_launch_e');
    addBridgeRamp({ x: -46, y: STREET_Y, z: -72, w: 8, d: 8, rise: 2.6, dir: '-z' }, 'lake_south_launch_w');

    // Scenic floating solar marker buoys across the open lake surface
    for (const [bx, bz] of [
      [-65, -135],
      [65, -135],
      [-95, -210],
      [95, -210],
      [-55, -250],
      [55, -250],
    ]) {
      batcher.addBounds('industrialOrange', bx - 1.2, bx + 1.2, B.surfaceY - 0.5, B.surfaceY + 1.4, bz - 1.2, bz + 1.2);
      batcher.add('trimCyan', bx, B.surfaceY + 1.65, bz, 1.5, 0.36, 1.5);
    }

    // 7. Three Iconic Free-Roam Speed Trap Gates (save per-seed peak KM/H records!)
    const speedTraps = [
      { id: 'bridge_deck', name: 'GRAND BRIDGE DECK', x: 0, y: deckY, z: -184, halfW: 7.9 },
      { id: 'north_boulevard', name: 'NORTH BOULEVARD', x: 0, y: STREET_Y, z: -318, halfW: 8.6 },
      { id: 'east_canyon', name: 'SOLAR CANYON AVE', x: 46, y: STREET_Y, z: -34, halfW: 8.2 },
    ];
    for (const trap of speedTraps) {
      const baseY = trap.y + (trap.id === 'bridge_deck' ? 0.56 : 0.06);
      const topY = baseY + 6.4;
      for (const side of [-1, 1]) {
        const px = trap.x + side * trap.halfW;
        batcher.addBounds('cableSteel', px - 0.36, px + 0.36, baseY, topY, trap.z - 0.36, trap.z + 0.36);
        batcher.add('trimMagenta', px, topY + 0.32, trap.z, 0.85, 0.45, 0.85);
      }
      // Overhead translucent laser scan crossbar (cleanly above pylon tops -> zero Z-fighting)
      batcher.add('trimCyan', trap.x, topY + 0.72, trap.z, trap.halfW * 2.04, 0.24, 0.32);
      this.physics.addTrigger({
        type: 'speedTrap',
        x: trap.x,
        y: trap.y + 3.4,
        z: trap.z,
        rx: trap.halfW - 0.4,
        ry: 4.5,
        rz: 2.2,
        data: { id: trap.id, name: trap.name },
        chunkKey: null,
      });
    }

    const flushed = batcher.flushQuantized(this.lakeGroup, this.trimMaterial, 0, 0, -184);
    for (const g of flushed.disposables) this._lakeDisposables.geos.push(g);
    this._lakeAuditBoxes = flushed.auditBoxes;
  }

  /**
   * Runs per-frame camera Frustum Culling, 2.5D Skyscraper Occlusion Culling,
   * and distance-based LOD0/LOD1 toggling across all loaded chunks.
   */
  updateVisibility(camera) {
    return this.culler.update(camera, this.loadedChunks);
  }

  /**
   * Automated QA detector: finds any two overlapping voxel boxes whose top faces lie within
   * `eps` meters of each other (coplanar Z-fighting / flashing rooftops or overlapping strips).
   */
  findCoplanarTopConflicts(eps = 0.03) {
    const boxes = [...(this._lakeAuditBoxes || [])];
    for (const ch of this.loadedChunks.values()) {
      if (ch.auditBoxes) {
        for (let i = 0; i < ch.auditBoxes.length; i++) boxes.push(ch.auditBoxes[i]);
      }
    }
    const conflicts = [];
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        if (Math.abs(a.maxY - b.maxY) > eps) continue;
        const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
        if (ox <= 0.05) continue;
        const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
        if (oz <= 0.05) continue;
        conflicts.push({
          aMat: a.mat,
          bMat: b.mat,
          yA: Number(a.maxY.toFixed(3)),
          yB: Number(b.maxY.toFixed(3)),
          overlapArea: Number((ox * oz).toFixed(2)),
          x: Number(((Math.max(a.minX, b.minX) + Math.min(a.maxX, b.maxX)) * 0.5).toFixed(1)),
          z: Number(((Math.max(a.minZ, b.minZ) + Math.min(a.maxZ, b.maxZ)) * 0.5).toFixed(1)),
        });
      }
    }
    return conflicts;
  }

  syncWaterEnvironment(fogHex, skyHex, fogNear, fogFar) {
    if (this.waterMaterial) {
      this.waterMaterial.uniforms.uFogColor.value.setHex(fogHex);
      this.waterMaterial.uniforms.uSkyColor.value.setHex(skyHex);
      this.waterMaterial.uniforms.uFogNear.value = fogNear;
      this.waterMaterial.uniforms.uFogFar.value = fogFar;
    }
    if (this.skylineImpostors) {
      this.skylineImpostors.syncEnvironment(fogHex, skyHex, fogNear, fogFar);
    }
  }

  /**
   * Finds the nearest glowing KUBO streetlamp / neon siphon conduit within `radius` meters
   * for inFAMOUS-style Overdrive lightning siphoning!
   */
  sampleSiphonNode(x, y, z, dt = 1 / 60, radius = 9.5) {
    let best = null;
    let bestDistSq = radius * radius;
    for (let i = 0; i < this.siphonNodes.length; i++) {
      const n = this.siphonNodes[i];
      if (n.cooldown > 0) n.cooldown = Math.max(0, n.cooldown - dt);
      if (n.cooldown > 0) continue;
      const dx = n.x - x;
      const dy = (n.y - (y + 1.1)) * 0.6;
      const dz = n.z - z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = n;
      }
    }
    if (best) {
      best.cooldown = 1.6;
    }
    return best;
  }

  /**
   * Checks and collects floating Neon Speed-Orbs near the speedster, returning collected orbs.
   */
  collectSpeedOrbs(x, y, z, dt = 1 / 60, radius = 2.8) {
    const collected = [];
    const rSq = radius * radius;
    for (let i = 0; i < this.speedOrbs.length; i++) {
      const orb = this.speedOrbs[i];
      if (orb.cooldown > 0) {
        orb.cooldown = Math.max(0, orb.cooldown - dt);
        if (orb.cooldown <= 0) orb.mesh.visible = true;
        continue;
      }
      const dx = orb.x - x;
      const dy = orb.y - (y + 1.0);
      const dz = orb.z - z;
      if (dx * dx + dy * dy + dz * dz <= rSq) {
        orb.cooldown = 14.0;
        orb.mesh.visible = false;
        collected.push(orb);
      }
    }
    return collected;
  }

  update(timeSec, playerPos = null, playerSpeed = 0, playerYaw = Math.PI) {
    for (let i = 0; i < this.animatedRings.length; i++) {
      const entry = this.animatedRings[i];
      if (entry.updraftBaseY !== undefined) {
        const cycle = (timeSec * 0.85 + (entry.phase || 0)) % 1;
        entry.mesh.position.y = entry.updraftBaseY + cycle * 11.5;
        entry.mesh.rotation.y = timeSec * 3.4 + i;
        const sc = 1.05 - cycle * 0.32;
        entry.mesh.scale.setScalar(sc);
      } else {
        entry.mesh.rotation.z = timeSec * 2.2 + i;
      }
    }

    // Animate Neon Speed-Orbs (floating crystalline diamonds + glowing spin halos)
    for (let i = 0; i < this.speedOrbs.length; i++) {
      const orb = this.speedOrbs[i];
      if (!orb.mesh.visible) continue;
      orb.mesh.position.y = orb.baseY + Math.sin(timeSec * 4.2 + i * 0.65) * 0.24;
      orb.core.rotation.y = timeSec * 3.1 + i;
      orb.halo.rotation.z = -timeSec * 2.4 + i;
    }

    // Diegetic "Runner's Vision" chevrons: pulse brightly ahead of runner when moving at speed!
    if (playerPos) {
      const fwdX = Math.sin(playerYaw);
      const fwdZ = Math.cos(playerYaw);
      const speedActive = playerSpeed > 14;
      for (let i = 0; i < this.runnersVisionMarkers.length; i++) {
        const rv = this.runnersVisionMarkers[i];
        const dx = rv.x - playerPos.x;
        const dz = rv.z - playerPos.z;
        const distSq = dx * dx + dz * dz;
        if (speedActive && distSq < 92 * 92 && distSq > 9) {
          const dist = Math.sqrt(distSq);
          const forwardDot = (dx * fwdX + dz * fwdZ) / dist;
          if (forwardDot > 0.3) {
            rv.mesh.visible = true;
            const pulse = 1 + Math.sin(timeSec * 9.5 + i) * 0.22;
            rv.mesh.position.y = rv.baseY + Math.sin(timeSec * 6.0 + i) * 0.35;
            rv.mesh.scale.set(1.15 * pulse, 0.48 * pulse, 1.9 * pulse);
            continue;
          }
        }
        rv.mesh.visible = false;
      }
    }

    if (this.waterMaterial) {
      this.waterMaterial.uniforms.uTime.value = timeSec;
      if (playerPos) {
        this.waterMaterial.uniforms.uPlayerPos.value.set(playerPos.x, playerPos.y, playerPos.z);
        this.waterMaterial.uniforms.uPlayerSpeed.value = playerSpeed;
      }
    }
  }

  clearDynamicSpawns() {
    this._activeRingChain = null;
    this.physics.removeDynamic();
    this.animatedRings = this.animatedRings.filter((r) => !r.dynamic);
    while (this.dynamicGroup.children.length > 0) {
      this.dynamicGroup.remove(this.dynamicGroup.children[0]);
    }
    for (const g of this._dynamicDisposables.geos) g.dispose();
    for (const m of this._dynamicDisposables.mats) m.dispose();
    this._dynamicDisposables.geos.length = 0;
    this._dynamicDisposables.mats.length = 0;
  }

  clearWorld() {
    this.clearDynamicSpawns();
    for (const [key, chunk] of Array.from(this.loadedChunks.entries())) {
      this._unloadChunk(key, chunk);
    }
    this.loadedChunks.clear();

    this.lakeGroup.traverse((obj) => {
      if (obj.isInstancedMesh) obj.dispose();
    });
    while (this.lakeGroup.children.length > 0) {
      this.lakeGroup.remove(this.lakeGroup.children[0]);
    }
    for (const g of this._lakeDisposables.geos) g.dispose();
    for (const m of this._lakeDisposables.mats) m.dispose();
    this._lakeDisposables.geos.length = 0;
    this._lakeDisposables.mats.length = 0;

    while (this.circuitGroup.children.length > 0) {
      this.circuitGroup.remove(this.circuitGroup.children[0]);
    }
    for (const g of this._circuitDisposables.geos) g.dispose();
    for (const m of this._circuitDisposables.mats) m.dispose();
    this._circuitDisposables.geos.length = 0;
    this._circuitDisposables.mats.length = 0;

    this.physics.clear();
    if (this.destruction) this.destruction.clearProps();
    if (this.crowds) this.crowds.clearAll();
    this.animatedRings.length = 0;
    this.speedOrbs.length = 0;
    this.siphonNodes.length = 0;
    this.runnersVisionMarkers.length = 0;
    this.checkpointMeshes.length = 0;
    this.solidAuditManifest.length = 0;
    this._lastCenterChunkX = null;
    this._lastCenterChunkZ = null;
    this.activeVoxelCount = 0;
    this.activeQuantizedBytes = 0;
    this.activeUnquantizedBytes = 0;
  }

  dispose() {
    this.clearWorld();
    this._unitBoxGeo.dispose();
    this._ringGeo.dispose();
    this._updraftRingGeo.dispose();
    this._updraftVortexGeo.dispose();
    this._updraftVortexMat.dispose();
    this._orbGeo.dispose();
    this._orbMat.dispose();
    this._orbGoldMat.dispose();
    this._orbHaloGeo.dispose();
    this._orbHaloMat.dispose();
    this._rvChevronGeo.dispose();
    this._rvChevronMat.dispose();
    this._kuboTreeMat.dispose();
    this._kuboMetalMat.dispose();
    this._kuboTreeEmissiveMat.dispose();
    this.waterMaterial.dispose();
    this.trimMaterial.dispose();
    this.skylineImpostors.dispose();
    for (const m of Object.values(this.palette)) m.dispose();
    this.scene.remove(this.worldGroup);
    this.scene.remove(this.lakeGroup);
    this.scene.remove(this.circuitGroup);
    this.scene.remove(this.dynamicGroup);
  }
}
