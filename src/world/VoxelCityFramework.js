import * as THREE from 'three';
import { getProceduralTextures } from './ProceduralTextures.js';

/**
 * ============================================================================
 * VELOCITY // ZERO — INFINITE SEEDED VOXEL METROPOLIS ENGINE (v5.0)
 * ============================================================================
 * Minecraft-style deterministic infinite chunk streaming + Grand Solar Lake &
 * Monumental Suspension Bridge landmark with custom GLSL animated water shader
 * and local-first procedural PBR textures shared across all infinite chunks.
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
export const WATER_Y = -0.35;

// Grand Solar Lake basin: bx in [-3..3] (322m wide), bz in [-6..-2] (230m long)
// Open water inset by 7m on all 4 edges for continuous dry concrete seawall promenades.
export const GRAND_LAKE_BOUNDS = {
  minBx: -3,
  maxBx: 3,
  minBz: -6,
  maxBz: -2,
  basinMinX: -3 * CELL_PITCH - CELL_PITCH * 0.5, // -161
  basinMaxX: 3 * CELL_PITCH + CELL_PITCH * 0.5, // +161
  basinMinZ: -6 * CELL_PITCH - CELL_PITCH * 0.5, // -299
  basinMaxZ: -2 * CELL_PITCH + CELL_PITCH * 0.5, // -69
  waterMinX: -154,
  waterMaxX: 154,
  waterMinZ: -292,
  waterMaxZ: -76,
  surfaceY: WATER_Y,
  floorY: -6.0,
  bridgeDeckY: 14.0,
};

function isLakeBlock(bx, bz) {
  return (
    bx >= GRAND_LAKE_BOUNDS.minBx &&
    bx <= GRAND_LAKE_BOUNDS.maxBx &&
    bz >= GRAND_LAKE_BOUNDS.minBz &&
    bz <= GRAND_LAKE_BOUNDS.maxBz
  );
}

function isInsideLakeBasin(x, z, pad = 2) {
  return (
    x >= GRAND_LAKE_BOUNDS.basinMinX - pad &&
    x <= GRAND_LAKE_BOUNDS.basinMaxX + pad &&
    z >= GRAND_LAKE_BOUNDS.basinMinZ - pad &&
    z <= GRAND_LAKE_BOUNDS.basinMaxZ + pad
  );
}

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

/**
 * Custom GLSL Animated Water Shader for the Grand Solar Lake:
 * - Multi-directional vertex & normal wave ripples
 * - Fresnel sky reflection + sparkling directional sun glints
 * - Depth-tinted turquoise shallows to deep sapphire center + animated shoreline foam
 * - Live interactive runner hydro-wake rings at `uPlayerPos`!
 */
function createLakeWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, -0.52).normalize() },
      uSkyColor: { value: new THREE.Color(0x93d5ff) },
      uShallowColor: { value: new THREE.Color(0x0ea5e9) },
      uDeepColor: { value: new THREE.Color(0x073b66) },
      uFogColor: { value: new THREE.Color(0xdbeafe) },
      uFogNear: { value: 210 },
      uFogFar: { value: 780 },
      uPlayerPos: { value: new THREE.Vector3(0, 10, 0) },
      uPlayerSpeed: { value: 0 },
      uLakeBounds: {
        value: new THREE.Vector4(
          GRAND_LAKE_BOUNDS.waterMinX,
          GRAND_LAKE_BOUNDS.waterMaxX,
          GRAND_LAKE_BOUNDS.waterMinZ,
          GRAND_LAKE_BOUNDS.waterMaxZ
        ),
      },
    },
    vertexShader: `
      uniform float uTime;
      uniform vec3 uPlayerPos;
      uniform float uPlayerSpeed;
      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.14 + uTime * 2.1) * cos(wp.z * 0.12 - uTime * 1.65) * 0.14;
        float w2 = sin((wp.x * 0.27 - wp.z * 0.22) + uTime * 3.2) * 0.06;
        float distP = length(wp.xz - uPlayerPos.xz);
        float wake = 0.0;
        if (uPlayerSpeed > 4.0 && abs(uPlayerPos.y - wp.y) < 3.5 && distP < 18.0) {
          float falloff = smoothstep(18.0, 0.8, distP);
          wake = sin(distP * 2.6 - uTime * 16.0) * 0.18 * falloff * min(1.0, uPlayerSpeed / 35.0);
        }
        float h = w1 + w2 + wake;
        wp.y += h;
        vWorldPos = wp.xyz;
        vWaveH = h;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSkyColor;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform vec3 uPlayerPos;
      uniform float uPlayerSpeed;
      uniform vec4 uLakeBounds;
      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec2 p = vWorldPos.xz;
        // Analytical multi-octave ripple normal
        float nx = cos(p.x * 0.19 + uTime * 2.2) * 0.11 + cos((p.x * 0.43 + p.y * 0.31) - uTime * 3.6) * 0.07;
        float nz = sin(p.y * 0.17 - uTime * 1.9) * 0.11 + sin((p.y * 0.39 - p.x * 0.29) + uTime * 3.1) * 0.07;
        vec3 N = normalize(vec3(nx, 1.0, nz));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        // Distance to nearest lake shore edge (for depth tint & foam)
        float dx = min(p.x - uLakeBounds.x, uLakeBounds.y - p.x);
        float dz = min(p.y - uLakeBounds.z, uLakeBounds.w - p.y);
        float edgeDist = max(0.0, min(dx, dz));
        float depthFactor = smoothstep(0.0, 26.0, edgeDist);

        // Base turquoise-to-cobalt water tint
        vec3 baseWater = mix(uShallowColor, uDeepColor, depthFactor);

        // Fresnel sky & sun reflections
        float ndotv = max(0.0, dot(N, V));
        float fresnel = pow(1.0 - ndotv, 3.2);
        vec3 col = mix(baseWater, uSkyColor * 1.08, clamp(fresnel * 0.85 + 0.12, 0.0, 0.92));

        // Crisp sun specular sparkle + balanced golden sheen
        vec3 H = normalize(L + V);
        float specTight = pow(max(0.0, dot(N, H)), 160.0) * 1.05;
        float specBroad = pow(max(0.0, dot(N, H)), 22.0) * 0.16;
        col += vec3(1.0, 0.97, 0.86) * (specTight + specBroad);

        // Subtle cyan caustic shimmer on wave crests
        col += vec3(0.0, 0.14, 0.22) * smoothstep(0.05, 0.22, vWaveH);

        // Shoreline animated foam band
        float foamWave = sin(p.x * 0.6 + p.y * 0.6 + uTime * 3.0) * 0.45 + 0.55;
        float shoreFoam = smoothstep(3.6, 0.2, edgeDist) * (0.55 + 0.45 * foamWave);

        // Runner hydro-wake foam ring on surface!
        float distP = length(p - uPlayerPos.xz);
        float wakeFoam = 0.0;
        if (abs(uPlayerPos.y - vWorldPos.y) < 3.0 && distP < 12.0) {
          float ring = smoothstep(0.45, 0.95, sin(distP * 2.8 - uTime * 18.0) * 0.5 + 0.5);
          wakeFoam = smoothstep(12.0, 0.6, distP) * ring * min(1.0, (uPlayerSpeed + 4.0) / 26.0) * 0.88;
        }
        col = mix(col, vec3(0.92, 0.98, 1.0), clamp(shoreFoam + wakeFoam, 0.0, 0.92));

        // Distance fog blend matching Three.js Fog
        float camDist = length(cameraPosition - vWorldPos);
        float fogAmt = smoothstep(uFogNear, uFogFar, camDist);
        col = mix(col, uFogColor, fogAmt);

        gl_FragColor = vec4(col, 0.93);
      }
    `,
  });
}

function createVoxelPalette() {
  const tex = getProceduralTextures();
  return {
    asphalt: new THREE.MeshStandardMaterial({
      color: 0x3a485e,
      map: tex.asphalt.map,
      bumpMap: tex.asphalt.bumpMap,
      bumpScale: 0.06,
      roughness: 0.86,
      metalness: 0.06,
    }),
    sidewalk: new THREE.MeshStandardMaterial({
      color: 0xdbe3ed,
      map: tex.sidewalk.map,
      bumpMap: tex.sidewalk.bumpMap,
      bumpScale: 0.05,
      roughness: 0.78,
      metalness: 0.05,
    }),
    roadLine: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0x64748b, emissiveIntensity: 0.1 }),
    concreteWhite: new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      map: tex.concreteWhite.map,
      bumpMap: tex.concreteWhite.bumpMap,
      bumpScale: 0.07,
      roughness: 0.64,
      metalness: 0.08,
    }),
    concreteCream: new THREE.MeshStandardMaterial({
      color: 0xfaf3e3,
      map: tex.concreteCream.map,
      bumpMap: tex.concreteCream.bumpMap,
      bumpScale: 0.07,
      roughness: 0.66,
      metalness: 0.08,
    }),
    concreteBlue: new THREE.MeshStandardMaterial({
      color: 0xe6effa,
      map: tex.concreteBlue.map,
      bumpMap: tex.concreteBlue.bumpMap,
      bumpScale: 0.07,
      roughness: 0.6,
      metalness: 0.12,
    }),
    concreteSlate: new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      map: tex.concreteSlate.map,
      bumpMap: tex.concreteSlate.bumpMap,
      bumpScale: 0.08,
      roughness: 0.5,
      metalness: 0.28,
    }),
    glassCyan: new THREE.MeshStandardMaterial({
      color: 0xcbe8f8,
      map: tex.glassCyan.map,
      emissive: 0x38bdf8,
      emissiveMap: tex.glassCyan.emissiveMap,
      emissiveIntensity: 0.24,
      roughnessMap: tex.glassCyan.roughnessMap,
      roughness: 0.18,
      metalness: 0.62,
    }),
    glassDark: new THREE.MeshStandardMaterial({
      color: 0xb8c5d6,
      map: tex.glassDark.map,
      emissive: 0x7dd3fc,
      emissiveMap: tex.glassDark.emissiveMap,
      emissiveIntensity: 0.2,
      roughnessMap: tex.glassDark.roughnessMap,
      roughness: 0.2,
      metalness: 0.68,
    }),
    trimCyan: new THREE.MeshStandardMaterial({ color: 0x00d4f0, emissive: 0x00c8e8, emissiveIntensity: 0.92 }),
    trimGold: new THREE.MeshStandardMaterial({ color: 0xf5ad0b, emissive: 0xe69f00, emissiveIntensity: 0.88 }),
    trimMagenta: new THREE.MeshStandardMaterial({ color: 0xec2b8a, emissive: 0xd9207c, emissiveIntensity: 0.95 }),
    parkGrass: new THREE.MeshStandardMaterial({
      color: 0xebf5ec,
      map: tex.parkGrass.map,
      bumpMap: tex.parkGrass.bumpMap,
      bumpScale: 0.08,
      roughness: 0.88,
    }),
    treeBark: new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9, flatShading: true }),
    treeLeaves: new THREE.MeshStandardMaterial({
      color: 0xedf7ee,
      map: tex.treeLeaves.map,
      bumpMap: tex.treeLeaves.bumpMap,
      bumpScale: 0.08,
      roughness: 0.78,
    }),
    waterBlue: new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.18,
      roughness: 0.14,
      metalness: 0.52,
    }),
    industrialOrange: new THREE.MeshStandardMaterial({
      color: 0xf5f5f5,
      map: tex.industrialOrange.map,
      bumpMap: tex.industrialOrange.bumpMap,
      bumpScale: 0.1,
      roughness: 0.56,
      metalness: 0.26,
    }),
    ramp: new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      map: tex.ramp.map,
      bumpMap: tex.ramp.bumpMap,
      bumpScale: 0.08,
      roughness: 0.4,
      metalness: 0.32,
    }),
    bridgeSteel: new THREE.MeshStandardMaterial({
      color: 0xf5f5f5,
      map: tex.bridgeSteel.map,
      bumpMap: tex.bridgeSteel.bumpMap,
      bumpScale: 0.09,
      roughness: 0.42,
      metalness: 0.42,
    }),
    bridgeDeck: new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      map: tex.bridgeDeck.map,
      bumpMap: tex.bridgeDeck.bumpMap,
      bumpScale: 0.06,
      roughness: 0.76,
      metalness: 0.1,
    }),
    cableSteel: new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.32,
      metalness: 0.72,
    }),
    terracottaBrick: new THREE.MeshStandardMaterial({
      color: 0xf5f0ec,
      map: tex.terracottaBrick.map,
      bumpMap: tex.terracottaBrick.bumpMap,
      bumpScale: 0.09,
      roughness: 0.82,
      metalness: 0.05,
    }),
    tokyoSign: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.tokyoSign.map,
      emissive: 0xffffff,
      emissiveMap: tex.tokyoSign.emissiveMap,
      emissiveIntensity: 0.82,
      roughness: 0.26,
      metalness: 0.12,
    }),
  };
}

class VoxelBatcher {
  constructor() {
    this.buckets = new Map();
    this.totalVoxelBlocks = 0;
    this.allBoxes = [];
  }

  add(materialKey, x, y, z, sx, sy, sz) {
    let list = this.buckets.get(materialKey);
    if (!list) {
      list = [];
      this.buckets.set(materialKey, list);
    }
    list.push({ x, y, z, sx, sy, sz });
    this.allBoxes.push({
      mat: materialKey,
      minX: x - sx * 0.5,
      maxX: x + sx * 0.5,
      minY: y - sy * 0.5,
      maxY: y + sy * 0.5,
      minZ: z - sz * 0.5,
      maxZ: z + sz * 0.5,
    });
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
    return { meshes, totalBlocks: this.totalVoxelBlocks, auditBoxes: this.allBoxes };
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
    this.lakeGroup = new THREE.Group();
    this.circuitGroup = new THREE.Group();
    this.dynamicGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.scene.add(this.lakeGroup);
    this.scene.add(this.circuitGroup);
    this.scene.add(this.dynamicGroup);

    // Shared GPU geometries & materials across ALL infinite chunks (zero leak!)
    this.palette = createVoxelPalette();
    this.waterMaterial = createLakeWaterMaterial();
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
    this._lakeDisposables = { geos: [], mats: [] };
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
   * & Monumental Suspension Bridge landmark, and preloads the 5x5 grid around spawn.
   */
  initWorld(seed = DEFAULT_CITY_SEED) {
    this.clearWorld();
    this.seedString = String(seed || DEFAULT_CITY_SEED).trim().toUpperCase().slice(0, 32) || DEFAULT_CITY_SEED;
    this.seedInt = hashSeedString(this.seedString);
    this.totalChunksGenerated = 0;
    this.totalChunksUnloaded = 0;
    this.activeVoxelCount = 0;

    this._buildGrandLakeAndBridge();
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
          batcher.addBounds('concreteWhite', -3, 3, plazaTop, plazaTop + 24, -12, -6);
          batcher.add('trimCyan', 0, plazaTop + 12, -9, 6.4, 1.0, 6.4);
          batcher.add('trimGold', 0, plazaTop + 23.45, -9, 6.4, 0.6, 6.4);
          registerSolid('central_obelisk', -3, 3, plazaTop, plazaTop + 24, -12, -6, 'roof', true);

          addVoxelTree(-12, plazaTop, -12, bRng, 'plaza_nw');
          addVoxelTree(12, plazaTop, -12, bRng, 'plaza_ne');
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
            { role: 'commuter', x: blockCenterX - 6, y: parkTop, z: blockCenterZ + 2, patrolSpan: 3.5 },
            { role: 'filmer', x: blockCenterX + 6, y: parkTop, z: blockCenterZ - 3, patrolSpan: 3 }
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
            // Shibuya rooftop illuminated billboard frame
            batcher.add('tokyoSign', blockCenterX, y1 + 3.2, blockCenterZ + baseD * 0.35, baseW * 0.65, 5.2, 0.8);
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
        if (archStyle !== 'SF_PYRAMID' && archStyle !== 'NYC_BRICK' && topW >= 12 && topD >= 12 && bRng.chance(0.32)) {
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
        } else if (!hasHvac && archStyle !== 'SF_PYRAMID' && topW >= 12 && topD >= 14 && bRng.chance(0.28)) {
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
          // Recessed cleanly below skybridge top deck -> zero flashing!
          batcher.add('trimCyan', (minX + maxX) * 0.5, bridgeY - 0.55, a.cz, maxX - minX, 0.46, 7.4);
          registerSolid(`skybridge_${key}_${lz}`, minX, maxX, bridgeY - 2.2, bridgeY, a.cz - 3.5, a.cz + 3.5, 'glass', false);
        }
      }
    }

    // 4. Boulevard Hyper-Boost Pads, Aerial Rings, Props, Crowds & Dispatches per chunk (dry avenues only)
    const aveX = minWorldX + CELL_PITCH;
    const aveZ = minWorldZ + CELL_PITCH;
    const inLake = isInsideLakeBasin(aveX, aveZ, 8);
    if (!inLake) {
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
      auditBoxes: flushed.auditBoxes,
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
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(len, 0);
    shape.lineTo(len, rise);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: wid, bevelEnabled: false });
    geo.translate(-len * 0.5, 0, -wid * 0.5);
    geo.rotateY(rotY);
    this._dynamicDisposables.geos.push(geo);

    const mesh = new THREE.Mesh(geo, this.palette.ramp);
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
    const geo = new THREE.BoxGeometry(halfW * 2, 0.14, halfD * 2);
    this._dynamicDisposables.geos.push(geo);
    const mesh = new THREE.Mesh(geo, this.palette.trimCyan);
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

  spawnSpeedRing(pos, yaw = Math.PI) {
    const mesh = new THREE.Mesh(this._ringGeo, this.palette.trimGold);
    mesh.position.set(pos.x, pos.y + 3.2, pos.z);
    mesh.rotation.y = yaw;
    this.dynamicGroup.add(mesh);
    this.animatedRings.push({ mesh, chunkKey: null, dynamic: true });

    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    this.physics.addTrigger({
      type: 'ring',
      x: pos.x,
      y: pos.y + 3.2,
      z: pos.z,
      rx: 2.9 * c + 1.5 * s,
      ry: 2.9,
      rz: 2.9 * s + 1.5 * c,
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
    const waterGeo = trackGeo(new THREE.PlaneGeometry(waterW, waterD, 64, 48));
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMaterial);
    waterMesh.position.set((B.waterMinX + B.waterMaxX) * 0.5, B.surfaceY, (B.waterMinZ + B.waterMaxZ) * 0.5);
    waterMesh.receiveShadow = true;
    this.lakeGroup.add(waterMesh);

    // Solid underwater lakebed basin floor
    const bedGeo = trackGeo(new THREE.BoxGeometry(waterW + 8, 1.0, waterD + 8));
    const bedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x082f49, roughness: 0.95 }));
    const bedMesh = new THREE.Mesh(bedGeo, bedMat);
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
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(r.d, 0);
      shape.lineTo(r.d, r.rise);
      shape.closePath();
      const geo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: r.w, bevelEnabled: false }));
      geo.translate(-r.d * 0.5, 0, -r.w * 0.5);
      geo.rotateY(r.dir === '+z' ? -Math.PI / 2 : Math.PI / 2);

      const mesh = new THREE.Mesh(geo, r.mat || this.palette.ramp);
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
    const deckGeo = trackGeo(new THREE.BoxGeometry(deckW, 1.4, deckLen));
    const deckMesh = new THREE.Mesh(deckGeo, this.palette.bridgeDeck);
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
      const cx = side * (deckW * 0.5 + 1.6);
      const pts = [];
      for (let z = -69; z >= -299; z -= 5) {
        pts.push(new THREE.Vector3(cx, evalCableY(z), z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const cableGeo = trackGeo(new THREE.TubeGeometry(curve, 72, 0.42, 8, false));
      const cableMesh = new THREE.Mesh(cableGeo, this.palette.cableSteel);
      cableMesh.castShadow = true;
      this.lakeGroup.add(cableMesh);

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
      const ring = new THREE.Mesh(this._ringGeo, this.palette.trimGold);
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

    const flushed = batcher.flush(this.lakeGroup, this._unitBoxGeo, this.palette, this._dummy);
    this._lakeAuditBoxes = flushed.auditBoxes;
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
    if (!this.waterMaterial) return;
    this.waterMaterial.uniforms.uFogColor.value.setHex(fogHex);
    this.waterMaterial.uniforms.uSkyColor.value.setHex(skyHex);
    this.waterMaterial.uniforms.uFogNear.value = fogNear;
    this.waterMaterial.uniforms.uFogFar.value = fogFar;
  }

  update(timeSec, playerPos = null, playerSpeed = 0) {
    for (let i = 0; i < this.animatedRings.length; i++) {
      this.animatedRings[i].mesh.rotation.z = timeSec * 2.2 + i;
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
    this.waterMaterial.dispose();
    for (const m of Object.values(this.palette)) m.dispose();
    this.scene.remove(this.worldGroup);
    this.scene.remove(this.lakeGroup);
    this.scene.remove(this.circuitGroup);
    this.scene.remove(this.dynamicGroup);
  }
}
