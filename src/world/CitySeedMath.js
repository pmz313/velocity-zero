/**
 * Pure deterministic constants, hashing, PRNG, district biome noise,
 * and Grand Solar Lake bounds for the Infinite Voxel Metropolis.
 */

export const DEFAULT_CITY_SEED = 'SOLAR-777';

export const BLOCKS_PER_CHUNK = 2;
export const BLOCK_SIZE = 32;
export const ROAD_WIDTH = 14;
export const CELL_PITCH = BLOCK_SIZE + ROAD_WIDTH; // 46m
export const CHUNK_SIZE = BLOCKS_PER_CHUNK * CELL_PITCH; // 92m
export const LOAD_RADIUS = 2; // 5x5 = 25 active chunks (~460m x 460m)
export const UNLOAD_RADIUS = 3; // Hysteresis prevents border load/unload thrashing
export const STREET_Y = 0;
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

export function isLakeBlock(bx, bz) {
  return (
    bx >= GRAND_LAKE_BOUNDS.minBx &&
    bx <= GRAND_LAKE_BOUNDS.maxBx &&
    bz >= GRAND_LAKE_BOUNDS.minBz &&
    bz <= GRAND_LAKE_BOUNDS.maxBz
  );
}

export function isInsideLakeBasin(x, z, pad = 2) {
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

export function hashCoords(seedInt, x, z, salt = 0) {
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

export function sampleDistrictNoise(seedInt, x, z) {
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
