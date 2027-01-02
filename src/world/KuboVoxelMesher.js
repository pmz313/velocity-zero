import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Int8BufferAttribute,
  Uint8BufferAttribute,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
} from 'three';
import { KUBO_VOXEL_ASSETS } from './KuboVoxelAssets.js';

// Baked 4-neighbor voxel AO curve (0..3 occluders)
const AO_TABLE = [1.0, 0.84, 0.69, 0.54];

// 6 cardinal directions described in (axis, sign, uAxis, vAxis, shade)
// Ensures outward CCW winding for greedy quads spanning [u0..u0+wu] x [v0..v0+hv]
const SLICE_SPECS = [
  { axis: 0, sign: 1, uAxis: 2, vAxis: 1, flipWinding: true, shade: 0.93 },   // +X
  { axis: 0, sign: -1, uAxis: 2, vAxis: 1, flipWinding: false, shade: 0.87 }, // -X
  { axis: 1, sign: 1, uAxis: 0, vAxis: 2, flipWinding: true, shade: 1.0 },    // +Y
  { axis: 1, sign: -1, uAxis: 0, vAxis: 2, flipWinding: false, shade: 0.68 }, // -Y
  { axis: 2, sign: 1, uAxis: 0, vAxis: 1, flipWinding: false, shade: 0.96 },  // +Z
  { axis: 2, sign: -1, uAxis: 0, vAxis: 1, flipWinding: true, shade: 0.84 },  // -Z
];

function decodeBase64(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function createAccumulator() {
  return { pos: [], norm: [], col: [], idx: [] };
}

let _kuboQuantizedBytes = 0;
let _kuboUnquantizedBytes = 0;
let _kuboCachedGeometries = 0;

export function getKuboVramStats() {
  return {
    cachedGeometries: _kuboCachedGeometries,
    quantizedBytes: _kuboQuantizedBytes,
    unquantizedBytes: _kuboUnquantizedBytes,
    savingsPct:
      _kuboUnquantizedBytes > 0
        ? Math.round((1 - _kuboQuantizedBytes / _kuboUnquantizedBytes) * 100)
        : 0,
  };
}

function finalizeGeometry(acc) {
  if (acc.idx.length === 0) return null;
  const geo = new BufferGeometry();
  const vertCount = acc.pos.length / 3;

  // Position remains Float32 for sub-centimeter world-scale accuracy;
  // Normal is quantized to normalized Int8 (-127..127 -> 3 B/vert vs 12 B/vert);
  // Color (with baked AO) is quantized to normalized Uint8 (0..255 -> 3 B/vert vs 12 B/vert).
  const posArr = new Float32Array(acc.pos);
  const normArr = new Int8Array(acc.norm.length);
  for (let i = 0; i < acc.norm.length; i++) {
    normArr[i] = Math.max(-127, Math.min(127, Math.round(acc.norm[i] * 127)));
  }
  const colArr = new Uint8Array(acc.col.length);
  for (let i = 0; i < acc.col.length; i++) {
    colArr[i] = Math.max(0, Math.min(255, Math.round(acc.col[i] * 255)));
  }

  geo.setAttribute('position', new Float32BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new Int8BufferAttribute(normArr, 3, true));
  geo.setAttribute('color', new Uint8BufferAttribute(colArr, 3, true));
  const indexAttr =
    vertCount > 65535
      ? new Uint32BufferAttribute(acc.idx, 1)
      : new Uint16BufferAttribute(acc.idx, 1);
  geo.setIndex(indexAttr);
  geo.computeBoundingSphere();

  const indexBytes = indexAttr.array.byteLength;
  _kuboQuantizedBytes += posArr.byteLength + normArr.byteLength + colArr.byteLength + indexBytes;
  _kuboUnquantizedBytes += vertCount * 36 + indexBytes;
  _kuboCachedGeometries++;

  return geo;
}

const _geoCache = new Map();

/**
 * Builds EXTERIOR-ONLY, AO-PRESERVING 2D GREEDY-MESHED Three.js BufferGeometries
 * from a compiled KUBO voxel asset!
 * 1) Flood-fills exterior empty space (with 1-voxel padded border) so hollowed internal
 *    cavities emit ZERO invisible backside triangles.
 * 2) Greedily merges coplanar adjacent faces with matching (bucket, color, 4-corner AO)
 *    into single quads — cutting triangle count by ~80-90% with pixel-identical KUBO visuals!
 */
export function buildKuboModelGeometries(
  assetKey,
  {
    targetW,
    targetH,
    targetD,
    centerY = true,
    splitGlass = false,
    paintOrigIndices = null,
    cacheKey = null,
  } = {}
) {
  const fullKey =
    cacheKey ||
    `${assetKey}|${targetW}|${targetH}|${targetD}|${centerY ? 1 : 0}|${splitGlass ? 1 : 0}|${
      paintOrigIndices ? paintOrigIndices.join(',') : ''
    }`;
  if (_geoCache.has(fullKey)) return _geoCache.get(fullKey);

  const asset = KUBO_VOXEL_ASSETS[assetKey];
  if (!asset) throw new Error(`Unknown KUBO voxel asset: ${assetKey}`);

  const { w, h, d, p, b64 } = asset;
  const dims = [w, h, d];
  const bytes = decodeBase64(b64);
  const grid = new Uint8Array(w * h * d);
  const voxelCount = bytes.length >> 2;
  for (let i = 0; i < voxelCount; i++) {
    const x = bytes[i * 4];
    const y = bytes[i * 4 + 1];
    const z = bytes[i * 4 + 2];
    const c = bytes[i * 4 + 3];
    grid[x + w * (z + d * y)] = c;
  }

  const getCell = (x, y, z) => {
    if (x < 0 || x >= w || y < 0 || y >= h || z < 0 || z >= d) return 0;
    return grid[x + w * (z + d * y)];
  };

  // Pre-convert palette hexes to linear RGB
  const tmpColor = new Color();
  const paletteRgb = [null];
  const paletteType = [null];
  const paletteOrig = [0];
  for (let i = 0; i < p.length; i++) {
    tmpColor.set(p[i].h);
    paletteRgb.push([tmpColor.r, tmpColor.g, tmpColor.b]);
    paletteType.push(p[i].t);
    paletteOrig.push(p[i].o);
  }
  const paintSet = paintOrigIndices ? new Set(paintOrigIndices) : null;

  const isOpaqueSolid = (c) => {
    if (c === 0) return false;
    return !splitGlass || paletteType[c] !== 'g';
  };

  // 1. Exterior BFS flood-fill on a 1-voxel padded grid so sealed hollow interiors emit 0 faces!
  const pw = w + 2;
  const ph = h + 2;
  const pd = d + 2;
  const exterior = new Uint8Array(pw * ph * pd);
  const pIdx = (px, py, pz) => px + pw * (pz + pd * py);
  const queue = new Int32Array(pw * ph * pd);
  let qHead = 0;
  let qTail = 0;
  exterior[0] = 1;
  queue[qTail++] = 0;

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const px = idx % pw;
    const rem = (idx - px) / pw;
    const pz = rem % pd;
    const py = (rem - pz) / pd;

    const tryPush = (nx, ny, nz) => {
      if (nx < 0 || nx >= pw || ny < 0 || ny >= ph || nz < 0 || nz >= pd) return;
      const nIdx = pIdx(nx, ny, nz);
      if (exterior[nIdx]) return;
      const gx = nx - 1;
      const gy = ny - 1;
      const gz = nz - 1;
      if (gx >= 0 && gx < w && gy >= 0 && gy < h && gz >= 0 && gz < d) {
        if (isOpaqueSolid(getCell(gx, gy, gz))) return;
      }
      exterior[nIdx] = 1;
      queue[qTail++] = nIdx;
    };
    tryPush(px + 1, py, pz);
    tryPush(px - 1, py, pz);
    tryPush(px, py + 1, pz);
    tryPush(px, py - 1, pz);
    tryPush(px, py, pz + 1);
    tryPush(px, py, pz - 1);
  }

  const isExteriorEmpty = (x, y, z) => {
    if (x < 0 || x >= w || y < 0 || y >= h || z < 0 || z >= d) return true;
    return exterior[pIdx(x + 1, y + 1, z + 1)] === 1;
  };

  const sx = (targetW ?? w * 0.1) / w;
  const sy = (targetH ?? h * 0.1) / h;
  const sz = (targetD ?? d * 0.1) / d;
  const ox = -w * 0.5;
  const oy = centerY ? -h * 0.5 : 0;
  const oz = -d * 0.5;

  const buckets = {
    opaque: createAccumulator(),
    emissive: createAccumulator(),
    glass: createAccumulator(),
    paint: createAccumulator(),
  };
  const bucketIdMap = { opaque: 0, emissive: 1, glass: 2, paint: 3 };
  const bucketNames = ['opaque', 'emissive', 'glass', 'paint'];

  const coord = [0, 0, 0];
  const nbCoord = [0, 0, 0];
  const aoCoord = [0, 0, 0];

  // 2. AO-Preserving 2D Greedy Meshing across all 6 cardinal directions
  for (let s = 0; s < 6; s++) {
    const spec = SLICE_SPECS[s];
    const { axis, sign, uAxis, vAxis, flipWinding, shade } = spec;
    const dimA = dims[axis];
    const dimU = dims[uAxis];
    const dimV = dims[vAxis];
    const mask = new Int32Array(dimU * dimV);

    const nDir = [0, 0, 0];
    nDir[axis] = sign;

    for (let a = 0; a < dimA; a++) {
      mask.fill(0);

      for (let v = 0; v < dimV; v++) {
        for (let u = 0; u < dimU; u++) {
          coord[axis] = a;
          coord[uAxis] = u;
          coord[vAxis] = v;
          const c = getCell(coord[0], coord[1], coord[2]);
          if (c === 0) continue;

          nbCoord[0] = coord[0] + nDir[0];
          nbCoord[1] = coord[1] + nDir[1];
          nbCoord[2] = coord[2] + nDir[2];
          const nb = getCell(nbCoord[0], nbCoord[1], nbCoord[2]);

          const type = paletteType[c];
          const orig = paletteOrig[c];
          let bucketName = 'opaque';
          if (type === 'e') bucketName = 'emissive';
          else if (splitGlass && type === 'g') bucketName = 'glass';
          else if (paintSet && paintSet.has(orig)) bucketName = 'paint';

          // Cull interior solid faces AND sealed hollow cavities!
          if (bucketName === 'glass') {
            if (nb !== 0 && paletteType[nb] === 'g') continue;
            if (!isExteriorEmpty(nbCoord[0], nbCoord[1], nbCoord[2])) continue;
          } else {
            if (isOpaqueSolid(nb)) continue;
            if (!isExteriorEmpty(nbCoord[0], nbCoord[1], nbCoord[2])) continue;
          }

          // Compute 4 corner AO indices (0..3) at (u0,v0), (u1,v0), (u1,v1), (u0,v1)
          let aoPack = 0;
          if (type !== 'e') {
            const cornerSigns = [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ];
            for (let k = 0; k < 4; k++) {
              const [su, sv] = cornerSigns[k];
              aoCoord[0] = nbCoord[0];
              aoCoord[1] = nbCoord[1];
              aoCoord[2] = nbCoord[2];
              aoCoord[uAxis] += su;
              const s1 = isOpaqueSolid(getCell(aoCoord[0], aoCoord[1], aoCoord[2])) ? 1 : 0;

              aoCoord[0] = nbCoord[0];
              aoCoord[1] = nbCoord[1];
              aoCoord[2] = nbCoord[2];
              aoCoord[vAxis] += sv;
              const s2 = isOpaqueSolid(getCell(aoCoord[0], aoCoord[1], aoCoord[2])) ? 1 : 0;

              let cn = 0;
              if (!(s1 && s2)) {
                aoCoord[uAxis] += su;
                cn = isOpaqueSolid(getCell(aoCoord[0], aoCoord[1], aoCoord[2])) ? 1 : 0;
              }
              const occ = s1 && s2 ? 3 : s1 + s2 + cn;
              aoPack |= occ << (k * 2);
            }
          }

          // Pack (bucket: 2 bits, color: 8 bits, aoPack: 8 bits) + 1 (non-zero sentinel)
          mask[u + v * dimU] = ((bucketIdMap[bucketName] << 16) | (c << 8) | aoPack) + 1;
        }
      }

      // Greedy rectangle merge over the 2D slice mask!
      for (let v = 0; v < dimV; v++) {
        for (let u = 0; u < dimU; ) {
          const key = mask[u + v * dimU];
          if (key === 0) {
            u++;
            continue;
          }
          // Expand width along U only when AO is uniform along U (preserves crisp recessed corners!)
          const aoPack0 = (key - 1) & 255;
          const a0 = aoPack0 & 3;
          const a1 = (aoPack0 >> 2) & 3;
          const a2 = (aoPack0 >> 4) & 3;
          const a3 = (aoPack0 >> 6) & 3;
          const canMergeU = a0 === a1 && a3 === a2;
          const canMergeV = a0 === a3 && a1 === a2;

          let wu = 1;
          if (canMergeU) {
            while (u + wu < dimU && mask[u + wu + v * dimU] === key) {
              wu++;
            }
          }
          // Expand height along V only when AO is uniform along V
          let hv = 1;
          if (canMergeV) {
            outer: while (v + hv < dimV) {
              for (let du = 0; du < wu; du++) {
                if (mask[u + du + (v + hv) * dimU] !== key) break outer;
              }
              hv++;
            }
          }
          // Clear consumed rectangle in mask
          for (let dv = 0; dv < hv; dv++) {
            for (let du = 0; du < wu; du++) {
              mask[u + du + (v + dv) * dimU] = 0;
            }
          }

          const packed = key - 1;
          const bId = (packed >> 16) & 3;
          const c = (packed >> 8) & 255;
          const aoPack = packed & 255;
          const acc = buckets[bucketNames[bId]];
          const rgb = paletteRgb[c];
          const isEmissive = paletteType[c] === 'e';

          const aPos = sign > 0 ? a + 1 : a;
          const quadUV = [
            [u, v],
            [u + wu, v],
            [u + wu, v + hv],
            [u, v + hv],
          ];
          const baseVert = acc.pos.length / 3;
          const aoVals = [1, 1, 1, 1];

          for (let k = 0; k < 4; k++) {
            const p3 = [0, 0, 0];
            p3[axis] = aPos;
            p3[uAxis] = quadUV[k][0];
            p3[vAxis] = quadUV[k][1];
            acc.pos.push((p3[0] + ox) * sx, (p3[1] + oy) * sy, (p3[2] + oz) * sz);
            acc.norm.push(nDir[0], nDir[1], nDir[2]);

            let mult = 1.0;
            if (!isEmissive) {
              const ao = AO_TABLE[(aoPack >> (k * 2)) & 3];
              aoVals[k] = ao;
              mult = ao * shade;
            }
            acc.col.push(rgb[0] * mult, rgb[1] * mult, rgb[2] * mult);
          }

          const flipDiag = aoVals[0] + aoVals[2] > aoVals[1] + aoVals[3];
          if (!flipWinding) {
            if (flipDiag) {
              acc.idx.push(baseVert, baseVert + 1, baseVert + 2, baseVert, baseVert + 2, baseVert + 3);
            } else {
              acc.idx.push(baseVert + 1, baseVert + 2, baseVert + 3, baseVert + 1, baseVert + 3, baseVert);
            }
          } else {
            if (flipDiag) {
              acc.idx.push(baseVert, baseVert + 2, baseVert + 1, baseVert, baseVert + 3, baseVert + 2);
            } else {
              acc.idx.push(baseVert + 1, baseVert + 3, baseVert + 2, baseVert + 1, baseVert, baseVert + 3);
            }
          }

          u += wu;
        }
      }
    }
  }

  const result = {
    opaque: finalizeGeometry(buckets.opaque),
    emissive: finalizeGeometry(buckets.emissive),
    glass: finalizeGeometry(buckets.glass),
    paint: finalizeGeometry(buckets.paint),
  };
  _geoCache.set(fullKey, result);
  return result;
}
