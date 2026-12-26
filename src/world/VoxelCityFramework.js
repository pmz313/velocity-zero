import * as THREE from 'three';

/**
 * ============================================================================
 * VELOCITY // ZERO — INFINITE SEEDED VOXEL METROPOLIS ENGINE
 * ============================================================================
 * Minecraft-style deterministic infinite chunk streaming:
 *  - Chunk size: 92m x 92m (2x2 city blocks @ 46m pitch)
 *  - Active sliding window: 5x5 chunks (460m x 460m) with unload hysteresis (radius > 3)
 *  - Frame-budgeted streaming (<= 2 chunks/frame during movement) -> zero frame spikes
 *  - Shared unit voxel geometry & palette across all chunks -> minimal GPU memory & low draw calls
 *  - Exact 1-to-1 PhysicsWorld solid colliders + clean per-chunk unloading (zero memory/collider leaks)
 */

export const DEFAULT_CITY_SEED = 'SOLAR-777';

const BLOCKS_PER_CHUNK = 2;
const BLOCK_SIZE = 32;
const ROAD_WIDTH = 14;
const CELL_PITCH = BLOCK_SIZE + ROAD_WIDTH; // 46m
export const CHUNK_SIZE = BLOCKS_PER_CHUNK * CELL_PITCH; // 92m
const LOAD_RADIUS = 2; // 5x5 = 25 active chunks (~460m x 460m)
const UNLOAD_RADIUS = 3; // Hysteresis prevents border load/unload thrashing
const STREET_Y = 0;

export function hashSeedString(seedInput) {
  const str = String(seedInput ?? DEFAULT_CITY_SEED).trim() || DEFAULT_CITY_SEED;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic 32-bit coordinate hash for Minecraft-style per-chunk / per-block RNG.
 */
function hashCoords(seedInt, x, z, salt = 0) {
  let h = (seedInt ^ Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(salt, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export class SeededRNG {
  constructor(seedInt) {
    this._state = (seedInt >>> 0) || 0x9e3779b9;
  }

  /** Mulberry32 deterministic uniform [0, 1) */
  next() {
    let t = (this._state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min, max) {
    return min + this.next() * (max - min);
  }

  int(min, maxInclusive) {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  chance(probability) {
    return this.next() < probability;
  }

  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
}

export function generateRandomSeedString() {
  const prefixes = ['SOLAR', 'AERO', 'METRO', 'HYPER', 'CYBER', 'ZENITH', 'NOVA', 'APEX'];
  const p = prefixes[Math.floor(Math.random() * prefixes.length)];
  const n = Math.floor(10000 + Math.random() * 89999);
  return `${p}-${n}`;
}

/**
 * Smooth 2D value noise in [0, 1] for coherent multi-block district biomes across infinite chunks.
 */
function sampleDistrictNoise(seedInt, x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const v00 = hashCoords(seedInt, ix, iz, 91) / 4294967296;
  const v10 = hashCoords(seedInt, ix + 1, iz, 91) / 4294967296;
  const v01 = hashCoords(seedInt, ix, iz + 1, 91) / 4294967296;
  const v11 = hashCoords(seedInt, ix + 1, iz + 1, 91) / 4294967296;
  const a = v00 + (v10 - v00) * ux;
  const b = v01 + (v11 - v01) * ux;
  return a + (b - a) * uz;
}

function createVoxelPalette() {
  return {
    asphalt: new THREE.MeshStandardMaterial({ color: 0x263143, roughness: 0.88, metalness: 0.05, flatShading: true }),
    sidewalk: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78, metalness: 0.05, flatShading: true }),
    roadLine: new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x94a3b8, emissiveIntensity: 0.16 }),
    concreteWhite: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.62, metalness: 0.08, flatShading: true }),
    concreteCream: new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.65, metalness: 0.06, flatShading: true }),
    concreteBlue: new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.62, metalness: 0.1, flatShading: true }),
    concreteSlate: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.52, metalness: 0.25, flatShading: true }),
    glassCyan: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.3,
      roughness: 0.15,
      metalness: 0.45,
      flatShading: true,
    }),
    glassDark: new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x0f172a,
      emissiveIntensity: 0.2,
      roughness: 0.2,
      metalness: 0.55,
      flatShading: true,
    }),
    trimCyan: new THREE.MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x00e5ff, emissiveIntensity: 1.35 }),
    trimGold: new THREE.MeshStandardMaterial({ color: 0xffb703, emissive: 0xffb703, emissiveIntensity: 1.4 }),
    trimMagenta: new THREE.MeshStandardMaterial({ color: 0xff2e97, emissive: 0xff2e97, emissiveIntensity: 1.45 }),
    parkGrass: new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.85, flatShading: true }),
    treeBark: new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9, flatShading: true }),
    treeLeaves: new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.78, flatShading: true }),
    waterBlue: new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.25,
      roughness: 0.16,
      metalness: 0.4,
    }),
    industrialOrange: new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.58, metalness: 0.22, flatShading: true }),
    ramp: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.38, metalness: 0.32, flatShading: true }),
  };
}

class VoxelBatcher {
  constructor() {
    this.buckets = new Map();
    this.totalVoxelBlocks = 0;
  }

  add(materialKey, x, y, z, sx, sy, sz) {
    let list = this.buckets.get(materialKey);
    if (!list) {
      list = [];
      this.buckets.set(materialKey, list);
    }
    list.push({ x, y, z, sx, sy, sz });
    this.totalVoxelBlocks++;
  }

  addBounds(materialKey, minX, maxX, minY, maxY, minZ, maxZ) {
    const sx = maxX - minX;
    const sy = maxY - minY;
    const sz = maxZ - minZ;
    if (sx <= 0.01 || sy <= 0.01 || sz <= 0.01) return;
    this.add(materialKey, (minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5, sx, sy, sz);
  }

  flush(targetGroup, unitGeo, palette, dummy) {
    const meshes = [];
    for (const [matKey, items] of this.buckets) {
      if (items.length === 0) continue;
      const mat = palette[matKey] || palette.concreteWhite;
      const inst = new THREE.InstancedMesh(unitGeo, mat, items.length);
      inst.castShadow =
        matKey !== 'asphalt' &&
        matKey !== 'roadLine' &&
        matKey !== 'sidewalk' &&
        matKey !== 'parkGrass' &&
        matKey !== 'trimCyan' &&
        matKey !== 'trimGold' &&
        matKey !== 'trimMagenta';
      inst.receiveShadow = true;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      targetGroup.add(inst);
      meshes.push(inst);
    }
    return { meshes, totalBlocks: this.totalVoxelBlocks };
  }
}

/**
 * Infinite Minecraft-style Seeded Voxel Metropolis World Manager.
 * Continuously streams chunks around the player, disposes out-of-range chunks,
 * maintains Ranked Circuit landmarks around origin, and supports Sandbox spawners.
 */
export class VoxelCityWorld {
  constructor({ scene, physics, destruction, crowds }) {
    this.scene = scene;
    this.physics = physics;
    this.destruction = destruction;
    this.crowds = crowds;

    this.worldGroup = new THREE.Group();
    this.circuitGroup = new THREE.Group();
    this.dynamicGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.scene.add(this.circuitGroup);
    this.scene.add(this.dynamicGroup);

    // Shared GPU geometries & materials across ALL infinite chunks (zero leak!)
    this.palette = createVoxelPalette();
    this._unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this._ringGeo = new THREE.TorusGeometry(2.8, 0.24, 8, 22);
    this._jumpPadGeo = new THREE.CylinderGeometry(1.85, 2.15, 0.34, 14);
    this._jumpHaloGeo = new THREE.RingGeometry(2.15, 2.5, 20);
    this._jumpHaloGeo.rotateX(-Math.PI / 2);
    this._dummy = new THREE.Object3D();

    this.seedString = DEFAULT_CITY_SEED;
    this.seedInt = hashSeedString(DEFAULT_CITY_SEED);

    /** @type {Map<string, object>} */
    this.loadedChunks = new Map();
    this.animatedRings = [];
    this.checkpointMeshes = [];
    this.solidAuditManifest = [];
    this._circuitDisposables = { geos: [], mats: [] };
    this._dynamicDisposables = { geos: [], mats: [] };

    this._lastCenterChunkX = null;
    this._lastCenterChunkZ = null;
    this.totalChunksGenerated = 0;
    this.totalChunksUnloaded = 0;
    this.activeVoxelCount = 0;
    this.chunksChangedThisFrame = false;

    this.spawn = { x: 0, y: 0.6, z: 10, yaw: Math.PI };
    this.fallResetY = -18;
    this.checkpoints = [
      { x: -CELL_PITCH * 0.5, y: STREET_Y, z: -CELL_PITCH, yaw: Math.PI },
      { x: -CELL_PITCH * 0.5, y: STREET_Y, z: -CELL_PITCH * 3, yaw: Math.PI },
      { x: CELL_PITCH * 0.5, y: STREET_Y, z: -CELL_PITCH * 3, yaw: 0 },
      { x: CELL_PITCH * 0.5, y: STREET_Y, z: -CELL_PITCH, yaw: 0 },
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
   * Initializes a brand-new infinite Voxel Metropolis for `seed` and preloads the 5x5 grid around spawn.
   */
  initWorld(seed = DEFAULT_CITY_SEED) {
    this.clearWorld();
    this.seedString = String(seed || DEFAULT_CITY_SEED).trim().toUpperCase().slice(0, 32) || DEFAULT_CITY_SEED;
    this.seedInt = hashSeedString(this.seedString);
    this.totalChunksGenerated = 0;
    this.totalChunksUnloaded = 0;
    this.activeVoxelCount = 0;

    this._buildRankedCircuitLandmarks();
    // Synchronously preload initial 5x5 chunks around spawn (0, 0)
    this.updateStreaming(this.spawn.x, this.spawn.z, Infinity);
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
   * Loads up to `maxLoads` new chunks per frame and unloads chunks beyond UNLOAD_RADIUS.
   */
  updateStreaming(wx, wz, maxLoads = 2) {
    this.chunksChangedThisFrame = false;
    const { cx: pcx, cz: pcz } = this.worldToChunk(wx, wz);

    // 1. Unload far chunks beyond hysteresis radius (releases GPU memory + colliders!)
    for (const [key, chunk] of this.loadedChunks) {
      if (Math.max(Math.abs(chunk.cx - pcx), Math.abs(chunk.cz - pcz)) > UNLOAD_RADIUS) {
        this._unloadChunk(key, chunk);
        this.chunksChangedThisFrame = true;
      }
    }

    // 2. Gather missing chunks within LOAD_RADIUS, sorted nearest-first so ahead-of-player loads immediately!
    const missing = [];
    for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) {
      for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz++) {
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

    this._lastCenterChunkX = pcx;
    this._lastCenterChunkZ = pcz;
    return this.chunksChangedThisFrame;
  }

  _classifyBlockZone(bx, bz, rng) {
    if (bx === 0 && bz === 0) return 'GRAND_PLAZA';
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

    const chunkGroup = new THREE.Group();
    const batcher = new VoxelBatcher();
    const disposables = [];
    const chunkRings = [];
    const chunkAuditBoxes = [];
    const chunkAuditRamps = [];
    const props = [];
    const crowds = [];
    const dispatches = [];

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
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(r.d, 0);
      shape.lineTo(r.d, r.rise);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, { depth: r.w, bevelEnabled: false });
      geo.translate(-r.d * 0.5, 0, -r.w * 0.5);
      geo.rotateY(Math.PI / 2);
      disposables.push(geo);

      const mesh = new THREE.Mesh(geo, this.palette.ramp);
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
      const pad = new THREE.Mesh(this._jumpPadGeo, this.palette.trimMagenta);
      pad.position.set(jp.x, jp.y + 0.17, jp.z);
      chunkGroup.add(pad);

      const halo = new THREE.Mesh(this._jumpHaloGeo, this.palette.trimCyan);
      halo.position.set(jp.x, jp.y + 0.05, jp.z);
      chunkGroup.add(halo);

      this.physics.addTrigger({
        type: 'jump_pad',
        x: jp.x,
        y: jp.y + 0.9,
        z: jp.z,
        rx: 2.0,
        ry: 1.3,
        rz: 2.0,
        data: { upSpeed: jp.upSpeed ?? 34, fwdSpeed: jp.fwdSpeed ?? 14 },
        chunkKey: key,
      });
    };

    const addSpeedRingToChunk = (ring) => {
      const mesh = new THREE.Mesh(this._ringGeo, this.palette.trimGold);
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

    const addVoxelTree = (tx, ty, tz, rng, suffix) => {
      const trunkH = rng.int(4, 6);
      batcher.addBounds('treeBark', tx - 0.8, tx + 0.8, ty, ty + trunkH, tz - 0.8, tz + 0.8);
      registerSolid(`tree_${suffix}`, tx - 0.8, tx + 0.8, ty, ty + trunkH, tz - 0.8, tz + 0.8, 'tree', false);
      batcher.addBounds('treeLeaves', tx - 2.6, tx + 2.6, ty + trunkH - 0.6, ty + trunkH + 2.0, tz - 2.6, tz + 2.6);
      batcher.addBounds('treeLeaves', tx - 1.6, tx + 1.6, ty + trunkH + 2.0, ty + trunkH + 3.6, tz - 1.6, tz + 1.6);
    };

    // 1. Chunk Street Asphalt Foundation Slab (exact 92m x 92m seamless tile!)
    batcher.addBounds('asphalt', minWorldX, maxWorldX, STREET_Y - 4, STREET_Y, minWorldZ, maxWorldZ);
    registerSolid(`street_${key}`, minWorldX, maxWorldX, STREET_Y - 4, STREET_Y, minWorldZ, maxWorldZ, 'street', false);

    // Road lane dividers along chunk avenues
    for (let i = 0; i < BLOCKS_PER_CHUNK; i++) {
      const roadX = minWorldX + i * CELL_PITCH;
      const roadZ = minWorldZ + i * CELL_PITCH;
      const isGrandX = Math.abs(roadX) < CELL_PITCH;
      const isGrandZ = Math.abs(roadZ) < CELL_PITCH;
      batcher.add(isGrandX ? 'trimCyan' : 'roadLine', roadX, STREET_Y + 0.04, (minWorldZ + maxWorldZ) * 0.5, isGrandX ? 0.5 : 0.28, 0.08, CHUNK_SIZE);
      batcher.add(isGrandZ ? 'trimCyan' : 'roadLine', (minWorldX + maxWorldX) * 0.5, STREET_Y + 0.04, roadZ, CHUNK_SIZE, 0.08, isGrandZ ? 0.5 : 0.28);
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

        if (zone === 'GRAND_PLAZA') {
          batcher.addBounds('sidewalk', -swHalf, swHalf, STREET_Y, STREET_Y + 0.4, -swHalf, swHalf);
          batcher.add('trimGold', 0, STREET_Y + 0.44, 0, swHalf * 2 + 0.3, 0.14, swHalf * 2 + 0.3);
          registerSolid('central_plaza_deck', -swHalf, swHalf, STREET_Y, STREET_Y + 0.4, -swHalf, swHalf, 'plaza', false);

          // Climbable 24m Central Solar Obelisk
          batcher.addBounds('concreteWhite', -3, 3, 0.4, 24.4, -12, -6);
          batcher.add('trimCyan', 0, 12.4, -9, 6.4, 1.2, 6.4);
          batcher.add('trimGold', 0, 24.4, -9, 6.5, 0.9, 6.5);
          registerSolid('central_obelisk', -3, 3, 0.4, 24.4, -12, -6, 'roof', true);

          addVoxelTree(-12, 0.4, -12, bRng, 'plaza_nw');
          addVoxelTree(12, 0.4, -12, bRng, 'plaza_ne');
          addVoxelTree(-12, 0.4, 12, bRng, 'plaza_sw');
          addVoxelTree(12, 0.4, 12, bRng, 'plaza_se');

          addJumpPadToChunk({ x: 9, y: 0.4, z: -2, upSpeed: 34, fwdSpeed: 14 });
          addRampToChunk({ x: -8, y: 0.4, z: -4, w: 6, d: 10, rise: 3.6, dir: '-z' }, 'plaza_ramp');

          localBlocks.push({ lx, lz, bx, bz, cx: 0, cz: 0, topY: 0.4, w: BLOCK_SIZE, d: BLOCK_SIZE, zone });
          continue;
        }

        if (zone === 'CIVIC_PARK') {
          batcher.addBounds('sidewalk', blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, STREET_Y + 0.35, blockCenterZ - swHalf, blockCenterZ + swHalf);
          batcher.addBounds('parkGrass', blockCenterX - swHalf + 2, blockCenterX + swHalf - 2, STREET_Y + 0.35, STREET_Y + 0.55, blockCenterZ - swHalf + 2, blockCenterZ + swHalf - 2);
          registerSolid(`park_${bx}_${bz}`, blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, STREET_Y + 0.55, blockCenterZ - swHalf, blockCenterZ + swHalf, 'plaza', false);

          batcher.addBounds('concreteWhite', blockCenterX - 4, blockCenterX + 4, STREET_Y + 0.55, STREET_Y + 1.55, blockCenterZ - 4, blockCenterZ + 4);
          batcher.addBounds('waterBlue', blockCenterX - 3.2, blockCenterX + 3.2, STREET_Y + 1.25, STREET_Y + 1.65, blockCenterZ - 3.2, blockCenterZ + 3.2);
          registerSolid(`fountain_${bx}_${bz}`, blockCenterX - 4, blockCenterX + 4, STREET_Y + 0.55, STREET_Y + 1.6, blockCenterZ - 4, blockCenterZ + 4, 'wall', false);

          addVoxelTree(blockCenterX - 10, STREET_Y + 0.55, blockCenterZ - 10, bRng, `${bx}_${bz}_1`);
          addVoxelTree(blockCenterX + 10, STREET_Y + 0.55, blockCenterZ - 10, bRng, `${bx}_${bz}_2`);
          addVoxelTree(blockCenterX - 10, STREET_Y + 0.55, blockCenterZ + 10, bRng, `${bx}_${bz}_3`);
          addVoxelTree(blockCenterX + 10, STREET_Y + 0.55, blockCenterZ + 10, bRng, `${bx}_${bz}_4`);

          if (bRng.chance(0.6)) {
            addJumpPadToChunk({ x: blockCenterX, y: STREET_Y + 0.55, z: blockCenterZ + 9, upSpeed: 36, fwdSpeed: 16 });
          }
          crowds.push(
            { role: 'commuter', x: blockCenterX - 6, y: STREET_Y + 0.55, z: blockCenterZ + 2, patrolSpan: 3.5 },
            { role: 'filmer', x: blockCenterX + 6, y: STREET_Y + 0.55, z: blockCenterZ - 3, patrolSpan: 3 }
          );

          localBlocks.push({ lx, lz, bx, bz, cx: blockCenterX, cz: blockCenterZ, topY: STREET_Y + 0.55, w: BLOCK_SIZE, d: BLOCK_SIZE, zone });
          continue;
        }

        if (zone === 'INDUSTRIAL_METRO') {
          batcher.addBounds('sidewalk', blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, STREET_Y + 0.35, blockCenterZ - swHalf, blockCenterZ + swHalf);
          registerSolid(`ind_pad_${bx}_${bz}`, blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, STREET_Y + 0.35, blockCenterZ - swHalf, blockCenterZ + swHalf, 'pier', false);

          const h1 = bRng.int(5, 9) * 2;
          const w1 = bRng.int(9, 12) * 2;
          const d1 = bRng.int(8, 12) * 2;
          const mat = bRng.pick(['industrialOrange', 'concreteSlate', 'concreteBlue']);
          batcher.addBounds(mat, blockCenterX - w1 * 0.5, blockCenterX + w1 * 0.5, 0.35, 0.35 + h1, blockCenterZ - d1 * 0.5, blockCenterZ + d1 * 0.5);
          batcher.add('trimGold', blockCenterX, 0.35 + h1 - 0.3, blockCenterZ, w1 + 0.4, 0.6, d1 + 0.4);
          registerSolid(
            `ind_hall_${bx}_${bz}`,
            blockCenterX - w1 * 0.5,
            blockCenterX + w1 * 0.5,
            0.35,
            0.35 + h1,
            blockCenterZ - d1 * 0.5,
            blockCenterZ + d1 * 0.5,
            'container',
            true
          );

          localBlocks.push({ lx, lz, bx, bz, cx: blockCenterX, cz: blockCenterZ, topY: 0.35 + h1, w: w1, d: d1, zone });
          continue;
        }

        // DOWNTOWN_CORE or MIDTOWN Voxel Skyscraper
        const wallPalette = bRng.pick(['concreteWhite', 'concreteCream', 'concreteBlue', 'concreteSlate']);
        const trimPalette = bRng.pick(['trimCyan', 'trimGold', 'trimMagenta']);
        const glassPalette = wallPalette === 'concreteSlate' ? 'glassCyan' : bRng.pick(['glassDark', 'glassCyan']);

        batcher.addBounds('sidewalk', blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, STREET_Y + 0.35, blockCenterZ - swHalf, blockCenterZ + swHalf);
        registerSolid(`sidewalk_${bx}_${bz}`, blockCenterX - swHalf, blockCenterX + swHalf, STREET_Y, STREET_Y + 0.35, blockCenterZ - swHalf, blockCenterZ + swHalf, 'plaza', false);

        const baseW = bRng.int(9, 13) * 2;
        const baseD = bRng.int(9, 13) * 2;
        const baseH = zone === 'DOWNTOWN_CORE' ? bRng.int(14, 24) * 2 : bRng.int(9, 16) * 2;
        const y0 = STREET_Y + 0.35;
        const y1 = y0 + baseH;

        batcher.addBounds(wallPalette, blockCenterX - baseW * 0.5, blockCenterX + baseW * 0.5, y0, y1, blockCenterZ - baseD * 0.5, blockCenterZ + baseD * 0.5);
        for (let wy = y0 + 4; wy < y1 - 3; wy += 6) {
          batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, baseW + 0.35, 2.2, baseD - 1.6);
          batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, baseW - 1.6, 2.2, baseD + 0.35);
        }
        batcher.add(trimPalette, blockCenterX, y1 - 0.35, blockCenterZ, baseW + 0.5, 0.7, baseD + 0.5);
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

        let topY = y1;
        let topW = baseW;
        let topD = baseD;

        if (zone === 'DOWNTOWN_CORE' || bRng.chance(0.68)) {
          const t2W = Math.max(10, baseW - bRng.int(2, 4) * 2);
          const t2D = Math.max(10, baseD - bRng.int(2, 4) * 2);
          const t2H = zone === 'DOWNTOWN_CORE' ? bRng.int(10, 20) * 2 : bRng.int(5, 11) * 2;
          const y2 = y1 + t2H;

          batcher.addBounds(wallPalette, blockCenterX - t2W * 0.5, blockCenterX + t2W * 0.5, y1, y2, blockCenterZ - t2D * 0.5, blockCenterZ + t2D * 0.5);
          for (let wy = y1 + 4; wy < y2 - 3; wy += 6) {
            batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, t2W + 0.35, 2.2, t2D - 1.6);
            batcher.add(glassPalette, blockCenterX, wy, blockCenterZ, t2W - 1.6, 2.2, t2D + 0.35);
          }
          batcher.add(trimPalette, blockCenterX, y2 - 0.35, blockCenterZ, t2W + 0.5, 0.7, t2D + 0.5);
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

          if (zone === 'DOWNTOWN_CORE' && bRng.chance(0.5)) {
            const t3W = Math.max(6, t2W - 4);
            const t3D = Math.max(6, t2D - 4);
            const t3H = bRng.int(4, 8) * 2;
            const y3 = y2 + t3H;
            batcher.addBounds('concreteSlate', blockCenterX - t3W * 0.5, blockCenterX + t3W * 0.5, y2, y3, blockCenterZ - t3D * 0.5, blockCenterZ + t3D * 0.5);
            batcher.add(trimPalette, blockCenterX, y3 - 0.3, blockCenterZ, t3W + 0.4, 0.6, t3D + 0.4);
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
            topY = y3;
            topW = t3W;
            topD = t3D;
          }
        }

        // Rooftop parkour features (never overlapping HVAC vs Ramp)
        let hasHvac = false;
        if (topW >= 12 && topD >= 12 && bRng.chance(0.35)) {
          hasHvac = true;
          const ox = bRng.range(-topW * 0.2, topW * 0.2);
          const oz = bRng.range(-topD * 0.2, topD * 0.2);
          batcher.addBounds('concreteSlate', blockCenterX + ox - 1.5, blockCenterX + ox + 1.5, topY, topY + 2.0, blockCenterZ + oz - 1.5, blockCenterZ + oz + 1.5);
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
        } else if (!hasHvac && topW >= 12 && topD >= 14 && bRng.chance(0.28)) {
          addRampToChunk({ x: blockCenterX, y: topY, z: blockCenterZ - 1.5, w: 6, d: 8, rise: 3.2, dir: '-z' }, `roof_ramp_${bx}_${bz}`);
        }

        if (bRng.chance(0.24)) {
          addSpeedRingToChunk({ x: blockCenterX, y: topY + 4.5, z: blockCenterZ });
        }

        localBlocks.push({ lx, lz, bx, bz, cx: blockCenterX, cz: blockCenterZ, topY, w: baseW, d: baseD, zone });
      }
    }

    // 3. Elevated Voxel Skybridges linking adjacent tall towers inside the chunk
    for (let lz = 0; lz < BLOCKS_PER_CHUNK; lz++) {
      const a = localBlocks.find((b) => b.lx === 0 && b.lz === lz);
      const b = localBlocks.find((b) => b.lx === 1 && b.lz === lz);
      if (a && b && a.topY > 18 && b.topY > 18 && chunkRng.chance(0.42)) {
        const bridgeY = Math.floor(Math.min(a.topY, b.topY) * 0.6);
        const minX = a.cx + a.w * 0.5 - 1;
        const maxX = b.cx - b.w * 0.5 + 1;
        if (maxX > minX + 4) {
          batcher.addBounds('glassCyan', minX, maxX, bridgeY - 2.2, bridgeY, a.cz - 3.5, a.cz + 3.5);
          batcher.add('trimCyan', (minX + maxX) * 0.5, bridgeY - 0.25, a.cz, maxX - minX, 0.5, 7.4);
          registerSolid(`skybridge_${key}_${lz}`, minX, maxX, bridgeY - 2.2, bridgeY, a.cz - 3.5, a.cz + 3.5, 'glass', false);
        }
      }
    }

    // 4. Boulevard Hyper-Boost Pads, Aerial Rings, Props, Crowds & Dispatches per chunk
    const aveX = minWorldX + CELL_PITCH;
    const aveZ = minWorldZ + CELL_PITCH;
    if (chunkRng.chance(0.72)) {
      addBoostToChunk({ x: aveX, y: STREET_Y, z: aveZ - 14, w: 5.5, d: 9.0, speed: 84, dirX: 0, dirZ: -1 });
    }
    if (chunkRng.chance(0.45)) {
      addSpeedRingToChunk({ x: aveX, y: STREET_Y + 5.5, z: aveZ + 12 });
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
    if ((cx !== 0 || cz !== 0) && chunkRng.chance(0.32)) {
      const targetBlk = chunkRng.pick(localBlocks);
      const type = chunkRng.pick(['ledge', 'hazard', 'pursuit', 'heist', 'escort', 'standoff']);
      const onRoof = targetBlk.topY > 6 && type !== 'pursuit';
      dispatches.push({
        type,
        x: onRoof ? targetBlk.cx : aveX,
        y: onRoof ? targetBlk.topY : STREET_Y,
        z: onRoof ? targetBlk.cz : aveZ,
        radius: 7.0,
        speed: type === 'pursuit' ? 14 : 0,
      });
    }

    // Flush instanced voxels for this chunk
    const flushed = batcher.flush(chunkGroup, this._unitBoxGeo, this.palette, this._dummy);
    this.worldGroup.add(chunkGroup);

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
      group: chunkGroup,
      disposables,
      rings: chunkRings,
      voxelCount: flushed.totalBlocks,
    });
    this.activeVoxelCount += flushed.totalBlocks;
    this.totalChunksGenerated++;
  }

  _unloadChunk(key, chunk) {
    this.worldGroup.remove(chunk.group);
    for (const g of chunk.disposables) g.dispose();
    // Dispose InstancedMesh internal attribute buffers safely (shared unitBoxGeo stays alive!)
    chunk.group.traverse((obj) => {
      if (obj.isInstancedMesh) {
        obj.dispose();
      }
    });

    this.animatedRings = this.animatedRings.filter((r) => r.chunkKey !== key);
    this.solidAuditManifest = this.solidAuditManifest.filter((m) => m.chunkKey !== key);
    this.physics.removeChunk(key);
    if (this.destruction) this.destruction.removeChunkProps(key);
    if (this.crowds) this.crowds.removeChunkEntities(key);

    this.activeVoxelCount = Math.max(0, this.activeVoxelCount - chunk.voxelCount);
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
      const arch = new THREE.Group();
      arch.position.set(cp.x, cp.y, cp.z);
      const pw = 0.55;
      const ph = 5.4;
      const pillarGeo = trackGeo(new THREE.BoxGeometry(pw, ph, pw));
      const pL = new THREE.Mesh(pillarGeo, this.palette.concreteSlate);
      pL.position.set(-4.6, ph * 0.5, 0);
      const pR = new THREE.Mesh(pillarGeo, this.palette.concreteSlate);
      pR.position.set(4.6, ph * 0.5, 0);
      const barGeo = trackGeo(new THREE.BoxGeometry(9.8, 0.52, 0.55));
      const barMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x00e5ff, emissiveIntensity: 1.45 })
      );
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set(0, ph + 0.1, 0);
      arch.add(pL, pR, bar);
      this.circuitGroup.add(arch);
      this.checkpointMeshes.push({ idx, barMat });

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
    const fGroup = new THREE.Group();
    fGroup.position.set(f.x, f.y, f.z);
    const fpw = 1.0;
    const fph = 9.5;
    const fPillarGeo = trackGeo(new THREE.BoxGeometry(fpw, fph, fpw));
    const fL = new THREE.Mesh(fPillarGeo, this.palette.concreteSlate);
    fL.position.set(-6.5, fph * 0.5, 0);
    const fR = new THREE.Mesh(fPillarGeo, this.palette.concreteSlate);
    fR.position.set(6.5, fph * 0.5, 0);
    const fTopGeo = trackGeo(new THREE.BoxGeometry(14.2, 1.1, 1.1));
    const fTop = new THREE.Mesh(fTopGeo, this.palette.trimGold);
    fTop.position.set(0, fph, 0);
    const fPortalGeo = trackGeo(new THREE.PlaneGeometry(12.0, 8.8));
    const fPortalMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffb703,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const fPortal = new THREE.Mesh(fPortalGeo, fPortalMat);
    fPortal.position.set(0, 4.6, 0);
    fGroup.add(fL, fR, fTop, fPortal);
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
    });
  }

  // Sandbox Dynamic Spawners
  spawnLaunchRamp(pos) {
    const r = { x: pos.x, y: pos.y, z: pos.z, w: 7, d: 9, rise: 3.2, dir: '-z' };
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(r.d, 0);
    shape.lineTo(r.d, r.rise);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: r.w, bevelEnabled: false });
    geo.translate(-r.d * 0.5, 0, -r.w * 0.5);
    geo.rotateY(Math.PI / 2);
    this._dynamicDisposables.geos.push(geo);

    const mesh = new THREE.Mesh(geo, this.palette.ramp);
    mesh.position.set(r.x, r.y, r.z);
    mesh.castShadow = true;
    this.dynamicGroup.add(mesh);

    this.physics.addRamp({
      minX: r.x - r.w * 0.5,
      maxX: r.x + r.w * 0.5,
      minZ: r.z - r.d * 0.5,
      maxZ: r.z + r.d * 0.5,
      baseY: r.y,
      topY: r.y + r.rise,
      dir: '-z',
      dynamic: true,
    });
  }

  spawnBoostPad(pos, yaw) {
    const geo = new THREE.BoxGeometry(4.5, 0.14, 6.5);
    this._dynamicDisposables.geos.push(geo);
    const mesh = new THREE.Mesh(geo, this.palette.trimCyan);
    mesh.position.set(pos.x, pos.y + 0.08, pos.z);
    this.dynamicGroup.add(mesh);
    this.physics.addTrigger({
      type: 'boost',
      x: pos.x,
      y: pos.y + 0.6,
      z: pos.z,
      rx: 2.25,
      ry: 1.2,
      rz: 3.25,
      data: { speed: 84, dirX: Math.sin(yaw), dirZ: Math.cos(yaw) },
      dynamic: true,
    });
  }

  spawnSpeedRing(pos) {
    const mesh = new THREE.Mesh(this._ringGeo, this.palette.trimGold);
    mesh.position.set(pos.x, pos.y + 3.2, pos.z);
    this.dynamicGroup.add(mesh);
    this.animatedRings.push({ mesh, chunkKey: null, dynamic: true });
    this.physics.addTrigger({
      type: 'ring',
      x: pos.x,
      y: pos.y + 3.2,
      z: pos.z,
      rx: 2.9,
      ry: 2.9,
      rz: 1.5,
      dynamic: true,
    });
  }

  markCheckpointPassed(idx) {
    const cp = this.checkpointMeshes.find((c) => c.idx === idx);
    if (cp) {
      cp.barMat.color.setHex(0x22c55e);
      cp.barMat.emissive.setHex(0x22c55e);
    }
  }

  resetCheckpointVisuals() {
    for (const cp of this.checkpointMeshes) {
      cp.barMat.color.setHex(0x00e5ff);
      cp.barMat.emissive.setHex(0x00e5ff);
    }
  }

  update(timeSec) {
    for (let i = 0; i < this.animatedRings.length; i++) {
      this.animatedRings[i].mesh.rotation.z = timeSec * 2.2 + i;
    }
  }

  clearDynamicSpawns() {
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
    this.checkpointMeshes.length = 0;
    this.solidAuditManifest.length = 0;
    this._lastCenterChunkX = null;
    this._lastCenterChunkZ = null;
    this.activeVoxelCount = 0;
  }

  dispose() {
    this.clearWorld();
    this._unitBoxGeo.dispose();
    this._ringGeo.dispose();
    this._jumpPadGeo.dispose();
    this._jumpHaloGeo.dispose();
    for (const m of Object.values(this.palette)) m.dispose();
    this.scene.remove(this.worldGroup);
    this.scene.remove(this.circuitGroup);
    this.scene.remove(this.dynamicGroup);
  }
}
