import * as THREE from 'three';
import { getProceduralTextures } from './ProceduralTextures.js';
import { GRAND_LAKE_BOUNDS } from './CitySeedMath.js';

/**
 * Custom GLSL Animated Water Shader for the Grand Solar Lake:
 * Multi-directional waves, Fresnel sky reflection, sun glints, depth tint,
 * shoreline foam, and live runner hydro-wake rings.
 */
export function createLakeWaterMaterial() {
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
        float nx = cos(p.x * 0.19 + uTime * 2.2) * 0.11 + cos((p.x * 0.43 + p.y * 0.31) - uTime * 3.6) * 0.07;
        float nz = sin(p.y * 0.17 - uTime * 1.9) * 0.11 + sin((p.y * 0.39 - p.x * 0.29) + uTime * 3.1) * 0.07;
        vec3 N = normalize(vec3(nx, 1.0, nz));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        float dx = min(p.x - uLakeBounds.x, uLakeBounds.y - p.x);
        float dz = min(p.y - uLakeBounds.z, uLakeBounds.w - p.y);
        float edgeDist = max(0.0, min(dx, dz));
        float depthFactor = smoothstep(0.0, 26.0, edgeDist);

        vec3 baseWater = mix(uShallowColor, uDeepColor, depthFactor);
        float ndotv = max(0.0, dot(N, V));
        float fresnel = pow(1.0 - ndotv, 3.2);
        vec3 col = mix(baseWater, uSkyColor * 1.08, clamp(fresnel * 0.85 + 0.12, 0.0, 0.92));

        vec3 H = normalize(L + V);
        float specTight = pow(max(0.0, dot(N, H)), 160.0) * 1.05;
        float specBroad = pow(max(0.0, dot(N, H)), 22.0) * 0.16;
        col += vec3(1.0, 0.97, 0.86) * (specTight + specBroad);
        col += vec3(0.0, 0.14, 0.22) * smoothstep(0.05, 0.22, vWaveH);

        float foamWave = sin(p.x * 0.6 + p.y * 0.6 + uTime * 3.0) * 0.45 + 0.55;
        float shoreFoam = smoothstep(3.6, 0.2, edgeDist) * (0.55 + 0.45 * foamWave);

        float distP = length(p - uPlayerPos.xz);
        float wakeFoam = 0.0;
        if (abs(uPlayerPos.y - vWorldPos.y) < 3.0 && distP < 12.0) {
          float ring = smoothstep(0.45, 0.95, sin(distP * 2.8 - uTime * 18.0) * 0.5 + 0.5);
          wakeFoam = smoothstep(12.0, 0.6, distP) * ring * min(1.0, (uPlayerSpeed + 4.0) / 26.0) * 0.88;
        }
        col = mix(col, vec3(0.92, 0.98, 1.0), clamp(shoreFoam + wakeFoam, 0.0, 0.92));

        float camDist = length(cameraPosition - vWorldPos);
        float fogAmt = smoothstep(uFogNear, uFogFar, camDist);
        col = mix(col, uFogColor, fogAmt);

        gl_FragColor = vec4(col, 0.93);
      }
    `,
  });
}

export function createVoxelPalette() {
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
