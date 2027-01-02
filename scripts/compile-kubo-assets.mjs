import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const inDir = path.join(rootDir, 'assets', 'kubo', 'out');
const outPath = path.join(rootDir, 'src', 'world', 'KuboVoxelAssets.js');

const MODELS = [
  'cyber-cruiser',
  'kinetic-crate',
  'cyber-barrier',
  'metro-van',
  'holo-kiosk',
  'plasma-pylon',
  'cyber-tree',
  'cyber-pedestrian',
  'dispatch-drone',
  'cyber-lamp',
  'rooftop-hvac',
  'jump-pad',
  'speed-gate',
  'holo-billboard',
  'cyber-monorail',
  'sky-chopper',
];

const compiled = {};

for (const key of MODELS) {
  const filePath = path.join(inDir, `${key}.json`);
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const usedPaletteIndices = new Set();
  let minX = 255, minY = 255, minZ = 255;
  let maxX = 0, maxY = 0, maxZ = 0;

  for (const [x, y, z, c] of raw.voxels) {
    usedPaletteIndices.add(c);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  // Remap palette slots to dense 1..K indices (saves bytes and keeps original KUBO index for paint splits)
  const sortedOrig = [...usedPaletteIndices].sort((a, b) => a - b);
  const remap = new Map();
  const palette = sortedOrig.map((origIdx, i) => {
    remap.set(origIdx, i + 1);
    const entry = raw.palette[origIdx - 1];
    return {
      o: origIdx,
      h: entry.hex,
      t: entry.type === 'emissive' ? 'e' : entry.type === 'glass' ? 'g' : entry.type === 'metal' ? 'm' : 'd',
    };
  });

  // Pack voxels as 4 bytes per voxel (local x, y, z, dense color) encoded in base64!
  const bytes = new Uint8Array(raw.voxels.length * 4);
  for (let i = 0; i < raw.voxels.length; i++) {
    const [x, y, z, c] = raw.voxels[i];
    bytes[i * 4] = x - minX;
    bytes[i * 4 + 1] = y - minY;
    bytes[i * 4 + 2] = z - minZ;
    bytes[i * 4 + 3] = remap.get(c);
  }

  compiled[key] = {
    name: raw.name,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    d: maxZ - minZ + 1,
    p: palette,
    b64: Buffer.from(bytes).toString('base64'),
  };
}

const code = `/**
 * Auto-generated from KUBO Voxel Studio specs (assets/kubo/*.json) via scripts/compile-kubo-assets.mjs.
 * Compact base64-packed voxel grids + material-typed palettes for zero-fetch single-file Three.js meshing.
 */
export const KUBO_VOXEL_ASSETS = ${JSON.stringify(compiled)};
`;

fs.writeFileSync(outPath, code, 'utf8');
const kb = (Buffer.byteLength(code, 'utf8') / 1024).toFixed(1);
console.log(`Compiled ${MODELS.length} KUBO voxel assets -> ${outPath} (${kb} KB)`);
