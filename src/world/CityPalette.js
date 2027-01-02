import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  Int16BufferAttribute,
  Int8BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
  Uint8BufferAttribute,
  Vector3,
  Vector4,
} from 'three';
import {
  getProceduralTextures,
  getCityTrimSheet,
  TRIM_SHEET_COLS,
  TRIM_SHEET_ROWS,
  TRIM_TILE_SPECS,
} from './ProceduralTextures.js';
import { GRAND_LAKE_BOUNDS } from './CitySeedMath.js';
import { applyComicShader, COMIC_CEL_COMMON_GLSL } from '../vfx/ComicShader.js';

/**
 * Custom GLSL Comic-Book Animated Water Shader for the Grand Solar Lake:
 * Graphic 3-band cel-shaded turquoise/cobalt depth tiers, crisp stepped wave crests
 * & sun glints, subtle halftone deep-water sheen, and bold ink-rimmed shoreline &
 * runner hydro-wake foam rings.
 */
export function createLakeWaterMaterial() {
  return new ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new Vector3(0.45, 0.72, -0.52).normalize() },
      uSkyColor: { value: new Color(0x8be2ff) },
      uShallowColor: { value: new Color(0x00d8ff) },
      uDeepColor: { value: new Color(0x09458f) },
      uFogColor: { value: new Color(0xdbeafe) },
      uFogNear: { value: 210 },
      uFogFar: { value: 780 },
      uPlayerPos: { value: new Vector3(0, 10, 0) },
      uPlayerSpeed: { value: 0 },
      uLakeBounds: {
        value: new Vector4(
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

      ${COMIC_CEL_COMMON_GLSL}

      void main() {
        vec2 p = vWorldPos.xz;
        float nx = cos(p.x * 0.19 + uTime * 2.2) * 0.11 + cos((p.x * 0.43 + p.y * 0.31) - uTime * 3.6) * 0.07;
        float nz = sin(p.y * 0.17 - uTime * 1.9) * 0.11 + sin((p.y * 0.39 - p.x * 0.29) + uTime * 3.1) * 0.07;
        vec3 N = normalize(vec3(nx, 1.0, nz));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        float dx = min(p.x - uLakeBounds.x, uLakeBounds.y - p.x);
        float dz = min(p.y - uLakeBounds.z, uLakeBounds.w - p.y);
        float edgeDist = max(0.0, min(dx, dz));
        float depthRaw = smoothstep(0.0, 28.0, edgeDist);

        // Crisp 3-band graphic-novel water depth quantization
        float dBand1 = smoothstep(0.24, 0.32, depthRaw);
        float dBand2 = smoothstep(0.62, 0.70, depthRaw);
        vec3 midWater = mix(uShallowColor, uDeepColor, 0.46);
        vec3 baseWater = mix(uShallowColor, midWater, dBand1);
        baseWater = mix(baseWater, uDeepColor, dBand2);

        // Graphic cel Fresnel sky sheen
        float ndotv = max(0.0, dot(N, V));
        float fresnel = pow(1.0 - ndotv, 2.8);
        float fresBand = smoothstep(0.32, 0.44, fresnel);
        vec3 col = mix(baseWater, uSkyColor * 1.12, fresBand * 0.52 + 0.08);

        // Subtle Ben-Day halftone texture in deeper water
        float camDist = length(cameraPosition - vWorldPos);
        float htDot = vzComicHalftone(gl_FragCoord.xy, 6.2, 0.26);
        col *= 1.0 - dBand2 * htDot * 0.11 * smoothstep(170.0, 30.0, camDist);

        // Stepped graphic comic wave crest highlights & sun glint pills
        float crestBand = smoothstep(0.075, 0.105, vWaveH);
        col = mix(col, vec3(0.45, 0.94, 1.0), crestBand * 0.36);

        vec3 H = normalize(L + V);
        float specRaw = pow(max(0.0, dot(N, H)), 90.0);
        float specCel = smoothstep(0.22, 0.34, specRaw);
        col = mix(col, vec3(1.0, 0.99, 0.88), specCel * 0.88);

        // Comic-book crisp shoreline foam & runner hydro-wake with dark ink contour edge!
        float foamWave = sin(p.x * 0.55 + p.y * 0.55 + uTime * 3.0) * 0.45 + 0.55;
        float shoreField = smoothstep(4.2, 0.15, edgeDist) * (0.58 + 0.42 * foamWave);

        float distP = length(p - uPlayerPos.xz);
        float wakeField = 0.0;
        if (abs(uPlayerPos.y - vWorldPos.y) < 3.0 && distP < 12.5) {
          float ring = smoothstep(0.42, 0.85, sin(distP * 2.8 - uTime * 18.0) * 0.5 + 0.5);
          wakeField = smoothstep(12.5, 0.6, distP) * ring * min(1.0, (uPlayerSpeed + 4.0) / 24.0);
        }
        float foamVal = clamp(shoreField + wakeField, 0.0, 1.0);
        float foamInkBorder = smoothstep(0.22, 0.32, foamVal) * (1.0 - smoothstep(0.42, 0.52, foamVal));
        float foamFill = smoothstep(0.44, 0.54, foamVal);

        col = mix(col, vec3(0.03, 0.05, 0.12), foamInkBorder * 0.82 * smoothstep(180.0, 30.0, camDist));
        col = mix(col, vec3(0.98, 0.99, 1.0), foamFill * 0.95);

        float fogAmt = smoothstep(uFogNear, uFogFar, camDist);
        col = mix(col, uFogColor, fogAmt);

        gl_FragColor = vec4(col, 0.95);
      }
    `,
  });
}

export function createVoxelPalette() {
  const tex = getProceduralTextures();
  const palette = {
    asphalt: new MeshStandardMaterial({
      color: 0x3a485e,
      map: tex.asphalt.map,
      bumpMap: tex.asphalt.bumpMap,
      bumpScale: 0.06,
      roughness: 0.86,
      metalness: 0.06,
    }),
    sidewalk: new MeshStandardMaterial({
      color: 0xdbe3ed,
      map: tex.sidewalk.map,
      bumpMap: tex.sidewalk.bumpMap,
      bumpScale: 0.05,
      roughness: 0.78,
      metalness: 0.05,
    }),
    roadLine: new MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0x64748b, emissiveIntensity: 0.1 }),
    concreteWhite: new MeshStandardMaterial({
      color: 0xf1f5f9,
      map: tex.concreteWhite.map,
      bumpMap: tex.concreteWhite.bumpMap,
      bumpScale: 0.07,
      roughness: 0.64,
      metalness: 0.08,
    }),
    concreteCream: new MeshStandardMaterial({
      color: 0xfaf3e3,
      map: tex.concreteCream.map,
      bumpMap: tex.concreteCream.bumpMap,
      bumpScale: 0.07,
      roughness: 0.66,
      metalness: 0.08,
    }),
    concreteBlue: new MeshStandardMaterial({
      color: 0xe6effa,
      map: tex.concreteBlue.map,
      bumpMap: tex.concreteBlue.bumpMap,
      bumpScale: 0.07,
      roughness: 0.6,
      metalness: 0.12,
    }),
    concreteSlate: new MeshStandardMaterial({
      color: 0xe2e8f0,
      map: tex.concreteSlate.map,
      bumpMap: tex.concreteSlate.bumpMap,
      bumpScale: 0.08,
      roughness: 0.5,
      metalness: 0.28,
    }),
    glassCyan: new MeshStandardMaterial({
      color: 0xcbe8f8,
      map: tex.glassCyan.map,
      emissive: 0x38bdf8,
      emissiveMap: tex.glassCyan.emissiveMap,
      emissiveIntensity: 0.28,
      roughnessMap: tex.glassCyan.roughnessMap,
      roughness: 0.18,
      metalness: 0.62,
    }),
    glassDark: new MeshStandardMaterial({
      color: 0xb8c5d6,
      map: tex.glassDark.map,
      emissive: 0x7dd3fc,
      emissiveMap: tex.glassDark.emissiveMap,
      emissiveIntensity: 0.24,
      roughnessMap: tex.glassDark.roughnessMap,
      roughness: 0.2,
      metalness: 0.68,
    }),
    trimCyan: new MeshStandardMaterial({ color: 0x00e5ff, emissive: 0x00d4ff, emissiveIntensity: 0.96 }),
    trimGold: new MeshStandardMaterial({ color: 0xffd60a, emissive: 0xf5ad0b, emissiveIntensity: 0.92 }),
    trimMagenta: new MeshStandardMaterial({ color: 0xff2a7a, emissive: 0xec2b8a, emissiveIntensity: 0.98 }),
    parkGrass: new MeshStandardMaterial({
      color: 0xebf5ec,
      map: tex.parkGrass.map,
      bumpMap: tex.parkGrass.bumpMap,
      bumpScale: 0.08,
      roughness: 0.88,
    }),
    treeBark: new MeshStandardMaterial({ color: 0x78350f, roughness: 0.9, flatShading: true }),
    treeLeaves: new MeshStandardMaterial({
      color: 0xedf7ee,
      map: tex.treeLeaves.map,
      bumpMap: tex.treeLeaves.bumpMap,
      bumpScale: 0.08,
      roughness: 0.78,
    }),
    waterBlue: new MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.18,
      roughness: 0.14,
      metalness: 0.52,
    }),
    industrialOrange: new MeshStandardMaterial({
      color: 0xf5f5f5,
      map: tex.industrialOrange.map,
      bumpMap: tex.industrialOrange.bumpMap,
      bumpScale: 0.1,
      roughness: 0.56,
      metalness: 0.26,
    }),
    ramp: new MeshStandardMaterial({
      color: 0xf1f5f9,
      map: tex.ramp.map,
      bumpMap: tex.ramp.bumpMap,
      bumpScale: 0.08,
      roughness: 0.4,
      metalness: 0.32,
    }),
    bridgeSteel: new MeshStandardMaterial({
      color: 0xf5f5f5,
      map: tex.bridgeSteel.map,
      bumpMap: tex.bridgeSteel.bumpMap,
      bumpScale: 0.09,
      roughness: 0.42,
      metalness: 0.42,
    }),
    bridgeDeck: new MeshStandardMaterial({
      color: 0xf1f5f9,
      map: tex.bridgeDeck.map,
      bumpMap: tex.bridgeDeck.bumpMap,
      bumpScale: 0.06,
      roughness: 0.76,
      metalness: 0.1,
    }),
    cableSteel: new MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.32,
      metalness: 0.72,
    }),
    terracottaBrick: new MeshStandardMaterial({
      color: 0xf5f0ec,
      map: tex.terracottaBrick.map,
      bumpMap: tex.terracottaBrick.bumpMap,
      bumpScale: 0.09,
      roughness: 0.82,
      metalness: 0.05,
    }),
    tokyoSign: new MeshStandardMaterial({
      color: 0xffffff,
      map: tex.tokyoSign.map,
      emissive: 0xffffff,
      emissiveMap: tex.tokyoSign.emissiveMap,
      emissiveIntensity: 0.88,
      roughness: 0.26,
      metalness: 0.12,
    }),
  };

  applyComicShader(palette.concreteSlate, {
    satBoost: 1.28,
    halftoneStrength: 0.2,
    outlineStrength: 0.88,
    fresnelOutline: 0.38,
  });
  return palette;
}

export const QUANT_SCALE = 64; // 1/64 m (~1.56 cm) precision across +/-511m in Int16
export const QUANT_STEP = 1 / QUANT_SCALE;

/**
 * Single shared Comic-Book PBR Trim-Sheet MeshStandardMaterial covering all 23 city voxel materials.
 * Uses per-vertex `aTile` (col, row), `aEdge` (quantized Uint8 face boundary coords), and world-space
 * tiling UVs to render every city chunk in 1-2 quantized draw calls with 3-band graphic-novel cel
 * shading, shadow Ben-Day halftone dots, and screen-space-constant crisp dark ink outlines!
 */
export function createTrimSheetMaterial() {
  const sheet = getCityTrimSheet();
  const mat = new MeshStandardMaterial({
    color: 0xffffff,
    map: sheet.albedo,
    bumpMap: sheet.bump,
    bumpScale: 0.068,
    roughnessMap: sheet.roughMetal,
    metalnessMap: sheet.roughMetal,
    roughness: 1.0,
    metalness: 1.0,
    emissive: new Color(0xffffff),
    emissiveMap: sheet.emissive,
    emissiveIntensity: 1.08,
    vertexColors: true,
  });

  const invCols = (1 / TRIM_SHEET_COLS).toFixed(6);
  const invRows = (1 / TRIM_SHEET_ROWS).toFixed(6);

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <uv_pars_vertex>',
        `#include <uv_pars_vertex>
        attribute vec2 aTile;
        attribute vec2 aEdge;
        varying vec2 vTrimTile;
        varying vec2 vTrimUv;
        varying vec2 vFaceUv;`
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vTrimTile = aTile;
        vTrimUv = uv;
        vFaceUv = aEdge;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${COMIC_CEL_COMMON_GLSL}`
      )
      .replace(
        '#include <uv_pars_fragment>',
        `#include <uv_pars_fragment>
        varying vec2 vTrimTile;
        varying vec2 vTrimUv;
        varying vec2 vFaceUv;
        vec2 vzTrimAtlasUv(vec2 localUv, vec2 tileCoord) {
          vec2 tileSize = vec2(${invCols}, ${invRows});
          vec2 wrapped = 0.03 + 0.94 * fract(localUv);
          return (floor(tileCoord + 0.5) + wrapped) * tileSize;
        }`
      )
      .replace(
        '#include <bumpmap_pars_fragment>',
        `#ifdef USE_BUMPMAP
          uniform sampler2D bumpMap;
          uniform float bumpScale;
          vec2 dHdxy_fwd() {
            // Single-tap height derivative (3x fewer bump fetches per pixel!)
            float h = bumpScale * texture2D(bumpMap, vzTrimAtlasUv(vTrimUv, vTrimTile)).x;
            return vec2(dFdx(h), dFdy(h));
          }
          vec3 perturbNormalArb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
            vec3 vSigmaX = normalize(dFdx(surf_pos.xyz));
            vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
            vec3 vN = surf_norm;
            vec3 R1 = cross(vSigmaY, vN);
            vec3 R2 = cross(vN, vSigmaX);
            float fDet = dot(vSigmaX, R1) * faceDirection;
            vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
            return normalize(abs(fDet) * surf_norm - vGrad);
          }
        #endif`
      )
      .replace(
        '#include <map_fragment>',
        `vec2 vzAtlasUv = vzTrimAtlasUv(vTrimUv, vTrimTile);
        vec2 vzTileCenterUv = (floor(vTrimTile + 0.5) + 0.5) * vec2(${invCols}, ${invRows});
        #ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D(map, vzAtlasUv);
          diffuseColor *= sampledDiffuseColor;
        #endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        vec4 vzRmTexel = vec4(1.0, 0.7, 0.08, 1.0);
        #ifdef USE_ROUGHNESSMAP
          vzRmTexel = texture2D(roughnessMap, vzTileCenterUv);
          roughnessFactor *= vzRmTexel.g;
        #endif`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = metalness;
        #ifdef USE_METALNESSMAP
          metalnessFactor *= vzRmTexel.b;
        #endif`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#ifdef USE_EMISSIVEMAP
          vec4 emissiveColor = texture2D(emissiveMap, vzAtlasUv);
          totalEmissiveRadiance *= emissiveColor.rgb;
        #endif`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          float vzDist = length(vViewPosition);
          float vzEmissiveL = vzComicLuma(totalEmissiveRadiance);

          // 1. Vibrant 3-band graphic-novel cel shading + Ben-Day halftone shadow dots
          vec3 vzCel = vzApplyComicCelLighting(
            diffuseColor.rgb,
            totalDiffuse,
            totalSpecular,
            totalEmissiveRadiance,
            vzDist,
            1.30,
            0.22
          );

          // 2. Exact screen-space-constant comic ink architectural outlines on every box face edge
          vec2 vzFwEdge = max(fwidth(vFaceUv), vec2(0.0001));
          vec2 vzPxToEdge = min(vFaceUv, 1.0 - vFaceUv) / vzFwEdge;
          float vzEdgePx = min(vzPxToEdge.x, vzPxToEdge.y);
          float vzQuadMinPx = min(1.0 / vzFwEdge.x, 1.0 / vzFwEdge.y);
          float vzSizeMask = smoothstep(4.5, 11.5, vzQuadMinPx);
          float vzLineW = mix(2.25, 0.95, smoothstep(18.0, 200.0, vzDist));
          float vzBoxInk = (1.0 - smoothstep(vzLineW - 0.55, vzLineW + 0.45, vzEdgePx)) * vzSizeMask;

          float vzInkDistFade = smoothstep(235.0, 36.0, vzDist);
          float vzInkAlpha = vzBoxInk * 0.95
            * vzInkDistFade
            * (1.0 - smoothstep(0.8, 1.9, vzEmissiveL));

          outgoingLight = mix(vzCel, vec3(0.005, 0.008, 0.020), vzInkAlpha);
        }
        #include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'vz-trim-sheet-comic-v12';
  return mat;
}

// 6 box face definitions (CCW outward winding) with quantized Int8 normals
const BOX_FACES = [
  // +X (right)
  { nx: 127, ny: 0, nz: 0, dirShade: 0.97, verts: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], uvAxes: [2, 1] },
  // -X (left)
  { nx: -127, ny: 0, nz: 0, dirShade: 0.93, verts: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], uvAxes: [2, 1] },
  // +Y (top)
  { nx: 0, ny: 127, nz: 0, dirShade: 1.05, verts: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], uvAxes: [0, 2] },
  // -Y (bottom)
  { nx: 0, ny: -127, nz: 0, dirShade: 0.66, verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], uvAxes: [0, 2] },
  // +Z (front)
  { nx: 0, ny: 0, nz: 127, dirShade: 0.99, verts: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], uvAxes: [0, 1] },
  // -Z (back)
  { nx: 0, ny: 0, nz: -127, dirShade: 0.91, verts: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], uvAxes: [0, 1] },
];

const EDGE_CORNERS = [
  [0, 0],
  [255, 0],
  [255, 255],
  [0, 255],
];

export class VoxelBatcher {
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
      x,
      y,
      z,
      sx,
      sy,
      sz,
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

  /**
   * Builds a single quantized BufferGeometry (Int16 positions, Int8 normals, Uint8 baked AO vertex colors,
   * Uint8 trim-sheet tile coords, Uint8 comic edge-outline coords) from a list of voxel boxes, baking
   * ground/alley contact AO, urban canyon sky gradient, and sibling-box architectural crevice darkening.
   */
  _buildQuantizedMesh(boxes, occluderBoxes, trimMaterial, originX, originY, originZ, castShadow) {
    if (boxes.length === 0) return null;

    // Count emitted faces (skipping unseen subsurface -Y slab undersides)
    let faceCount = 0;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const skipBottom = b.minY <= -0.8;
      faceCount += skipBottom ? 5 : 6;
    }

    const vertCount = faceCount * 4;
    const idxCount = faceCount * 6;

    const posArr = new Int16Array(vertCount * 3);
    const normArr = new Int8Array(vertCount * 3);
    const colArr = new Uint8Array(vertCount * 3);
    const uvArr = new Float32Array(vertCount * 2);
    const tileArr = new Uint8Array(vertCount * 2);
    const edgeArr = new Uint8Array(vertCount * 2);
    const idxArr = vertCount <= 65535 ? new Uint16Array(idxCount) : new Uint32Array(idxCount);

    let vCursor = 0;
    let iCursor = 0;

    for (let bi = 0; bi < boxes.length; bi++) {
      const b = boxes[bi];
      const spec = TRIM_TILE_SPECS[b.mat] || TRIM_TILE_SPECS.concreteWhite;
      const tileCol = spec.col;
      const tileRow = spec.row;
      const tileU = spec.tileU || 8;
      const tileV = spec.tileV || 8;
      const isEmissiveTrim = b.mat === 'trimCyan' || b.mat === 'trimGold' || b.mat === 'trimMagenta' || b.mat === 'tokyoSign';
      const isFlatRoadOrGrass = b.mat === 'asphalt' || b.mat === 'roadLine' || b.mat === 'parkGrass';
      const isWalkDeck = b.mat === 'sidewalk' || b.mat === 'bridgeDeck';
      const skipBottom = b.minY <= -0.8;
      const dims = [b.sx, b.sy, b.sz];

      // Gather nearby larger architectural sibling boxes for fast concave crevice AO
      const nearby = [];
      if (!isEmissiveTrim && occluderBoxes.length > 0) {
        const pad = 1.6;
        for (let oi = 0; oi < occluderBoxes.length; oi++) {
          const o = occluderBoxes[oi];
          if (o === b) continue;
          if (
            b.maxX + pad >= o.minX &&
            b.minX - pad <= o.maxX &&
            b.maxY + pad >= o.minY &&
            b.minY - pad <= o.maxY &&
            b.maxZ + pad >= o.minZ &&
            b.minZ - pad <= o.maxZ
          ) {
            nearby.push(o);
          }
        }
      }

      for (let fi = 0; fi < 6; fi++) {
        if (fi === 3 && skipBottom) continue;
        const face = BOX_FACES[fi];
        const baseVert = vCursor;
        // Skip box-border ink on flat road/grass slabs and sidewalk/deck top faces so chunk seams stay clean;
        // vertical curbs, skyscrapers, setbacks, ramps, bridges & towers get razor-crisp comic ink outlines!
        const skipFaceOutline = isFlatRoadOrGrass || (isWalkDeck && fi === 2);

        const uSpan = Math.max(0.25, dims[face.uvAxes[0]] / tileU);
        const vSpan = Math.max(0.25, dims[face.uvAxes[1]] / tileV);
        const faceUvs = [
          [0, 0],
          [uSpan, 0],
          [uSpan, vSpan],
          [0, vSpan],
        ];

        for (let vi = 0; vi < 4; vi++) {
          const corner = face.verts[vi];
          const wx = corner[0] ? b.maxX : b.minX;
          const wy = corner[1] ? b.maxY : b.minY;
          const wz = corner[2] ? b.maxZ : b.minZ;

          // Quantized Int16 position relative to chunk origin
          const qx = Math.max(-32767, Math.min(32767, Math.round((wx - originX) * QUANT_SCALE)));
          const qy = Math.max(-32767, Math.min(32767, Math.round((wy - originY) * QUANT_SCALE)));
          const qz = Math.max(-32767, Math.min(32767, Math.round((wz - originZ) * QUANT_SCALE)));

          const p3 = vCursor * 3;
          posArr[p3] = qx;
          posArr[p3 + 1] = qy;
          posArr[p3 + 2] = qz;

          normArr[p3] = face.nx;
          normArr[p3 + 1] = face.ny;
          normArr[p3 + 2] = face.nz;

          // Baked Per-Vertex AO + Urban Canyon Sky Gradient + Concave Crevice Darkening!
          let ao = face.dirShade;
          if (!isEmissiveTrim) {
            // Ground contact AO near street level on vertical faces
            if (face.ny === 0 && wy <= 5.5) {
              const groundT = Math.max(0, Math.min(1, wy / 5.5));
              ao *= 0.74 + 0.26 * groundT;
            }
            // Urban canyon skylight boost as towers climb toward sunlit skyline
            const skyLift = Math.max(0, Math.min(1, (wy - 6) / 48));
            ao *= 0.91 + 0.14 * skyLift;

            // Concave sibling-box crevice darkening (building setbacks, bridge piers, podium corners)
            let creviceHits = 0;
            const probeX = wx + (face.nx / 127) * 0.35;
            const probeY = wy + (face.ny / 127) * 0.35;
            const probeZ = wz + (face.nz / 127) * 0.35;
            for (let ni = 0; ni < nearby.length; ni++) {
              const nb = nearby[ni];
              if (
                probeX >= nb.minX - 0.65 &&
                probeX <= nb.maxX + 0.65 &&
                probeY >= nb.minY - 0.65 &&
                probeY <= nb.maxY + 0.65 &&
                probeZ >= nb.minZ - 0.65 &&
                probeZ <= nb.maxZ + 0.65
              ) {
                creviceHits++;
                if (creviceHits >= 2) break;
              }
            }
            if (creviceHits > 0) {
              ao *= creviceHits >= 2 ? 0.76 : 0.86;
            }
          } else {
            ao = 1.0;
          }

          // Subtle cool-alley / warm-sky color tint baked into vertex AO
          const warmTint = isEmissiveTrim ? 1.0 : 0.98 + Math.max(0, Math.min(1, wy / 65)) * 0.04;
          const coolTint = isEmissiveTrim ? 1.0 : 1.01 - Math.max(0, Math.min(1, wy / 65)) * 0.02;
          colArr[p3] = Math.max(0, Math.min(255, Math.round(ao * warmTint * 255)));
          colArr[p3 + 1] = Math.max(0, Math.min(255, Math.round(ao * 255)));
          colArr[p3 + 2] = Math.max(0, Math.min(255, Math.round(ao * coolTint * 255)));

          const p2 = vCursor * 2;
          uvArr[p2] = faceUvs[vi][0];
          uvArr[p2 + 1] = faceUvs[vi][1];
          tileArr[p2] = tileCol;
          tileArr[p2 + 1] = tileRow;
          if (skipFaceOutline) {
            edgeArr[p2] = 128;
            edgeArr[p2 + 1] = 128;
          } else {
            edgeArr[p2] = EDGE_CORNERS[vi][0];
            edgeArr[p2 + 1] = EDGE_CORNERS[vi][1];
          }
          vCursor++;
        }

        idxArr[iCursor++] = baseVert;
        idxArr[iCursor++] = baseVert + 1;
        idxArr[iCursor++] = baseVert + 2;
        idxArr[iCursor++] = baseVert;
        idxArr[iCursor++] = baseVert + 2;
        idxArr[iCursor++] = baseVert + 3;
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new Int16BufferAttribute(posArr, 3, false));
    geo.setAttribute('normal', new Int8BufferAttribute(normArr, 3, true));
    geo.setAttribute('color', new Uint8BufferAttribute(colArr, 3, true));
    geo.setAttribute('uv', new Float32BufferAttribute(uvArr, 2));
    geo.setAttribute('aTile', new Uint8BufferAttribute(tileArr, 2, false));
    geo.setAttribute('aEdge', new Uint8BufferAttribute(edgeArr, 2, true));
    geo.setIndex(new BufferAttribute(idxArr, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mesh = new Mesh(geo, trimMaterial);
    mesh.position.set(originX, originY, originZ);
    mesh.scale.setScalar(QUANT_STEP);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;

    const quantizedBytes =
      posArr.byteLength +
      normArr.byteLength +
      colArr.byteLength +
      uvArr.byteLength +
      tileArr.byteLength +
      edgeArr.byteLength +
      idxArr.byteLength;
    const unquantizedBytes = vertCount * (12 + 12 + 12 + 8 + 8) + idxArr.byteLength;

    return { mesh, geo, quantizedBytes, unquantizedBytes, triangleCount: faceCount * 2 };
  }

  /**
   * Flushes all accumulated voxels into 1-2 quantized PBR Trim-Sheet draw calls:
   * - `macroMesh` (LOD 0 + LOD 1: roads, sidewalks, towers, bridge structure)
   * - `detailMesh` (LOD 0 only: trees, road lines, neon signs, roof water towers, trim strips)
   */
  flushQuantized(targetGroup, trimMaterial, originX = 0, originY = 0, originZ = 0) {
    const macroBoxes = [];
    const detailBoxes = [];
    const occluders = [];

    for (let i = 0; i < this.allBoxes.length; i++) {
      const b = this.allBoxes[i];
      const spec = TRIM_TILE_SPECS[b.mat] || TRIM_TILE_SPECS.concreteWhite;
      const isSmallDetail =
        Boolean(spec.isDetail) || (b.sx <= 3.6 && b.sz <= 3.6 && b.sy <= 6.5 && b.mat !== 'bridgeSteel');
      if (isSmallDetail) {
        detailBoxes.push(b);
      } else {
        macroBoxes.push(b);
        if (b.sy >= 2.0 && (b.sx >= 3.0 || b.sz >= 3.0)) {
          occluders.push(b);
        }
      }
    }

    const meshes = [];
    const disposables = [];
    let quantizedBytes = 0;
    let unquantizedBytes = 0;

    const macroBuilt = this._buildQuantizedMesh(macroBoxes, occluders, trimMaterial, originX, originY, originZ, true);
    if (macroBuilt) {
      targetGroup.add(macroBuilt.mesh);
      meshes.push(macroBuilt.mesh);
      disposables.push(macroBuilt.geo);
      quantizedBytes += macroBuilt.quantizedBytes;
      unquantizedBytes += macroBuilt.unquantizedBytes;
    }

    const detailBuilt = this._buildQuantizedMesh(detailBoxes, occluders, trimMaterial, originX, originY, originZ, false);
    if (detailBuilt) {
      targetGroup.add(detailBuilt.mesh);
      meshes.push(detailBuilt.mesh);
      disposables.push(detailBuilt.geo);
      quantizedBytes += detailBuilt.quantizedBytes;
      unquantizedBytes += detailBuilt.unquantizedBytes;
    }

    return {
      meshes,
      macroMesh: macroBuilt ? macroBuilt.mesh : null,
      detailMesh: detailBuilt ? detailBuilt.mesh : null,
      disposables,
      totalBlocks: this.totalVoxelBlocks,
      auditBoxes: this.allBoxes,
      quantizedBytes,
      unquantizedBytes,
    };
  }

  flush(targetGroup, unitGeo, palette, dummy) {
    const meshes = [];
    for (const [matKey, items] of this.buckets) {
      if (items.length === 0) continue;
      const mat = palette[matKey] || palette.concreteWhite;
      const inst = new InstancedMesh(unitGeo, mat, items.length);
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
