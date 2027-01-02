import {
  InstancedMesh,
  PlaneGeometry,
  ShaderMaterial,
  InstancedBufferAttribute,
  Color,
  Object3D,
  DoubleSide,
} from 'three';
import {
  CELL_PITCH,
  BLOCKS_PER_CHUNK,
  LOAD_RADIUS,
  STREET_Y,
  SeededRNG,
  hashCoords,
  sampleDistrictNoise,
  isLakeBlock,
} from './CitySeedMath.js';

const MAX_IMPOSTORS = 260;
const IMPOSTOR_MIN_RING = LOAD_RADIUS + 1; // 3 (starts just beyond live 3D chunks!)
const IMPOSTOR_MAX_RING = LOAD_RADIUS + 4; // 6 (~650m distant horizon skyline!)

/**
 * LOD 2 Distant Skyline Billboard Impostors:
 * Renders up to 260 distant procedural horizon skyscrapers (NYC Art Deco, SF Pyramids, Tokyo Towers)
 * beyond the active 5x5 3D chunk grid in ONE SINGLE draw call using cylindrical Y-axis billboards
 * with procedural silhouette cutouts, lit windows, neon strips, and aerial perspective haze.
 */
export class SkylineImpostors {
  constructor({ scene }) {
    this.scene = scene;
    this.seedInt = 1;
    this._lastPcx = null;
    this._lastPcz = null;
    this.activeCount = 0;

    // Unit quad anchored at bottom-center (y in [0, 1], x in [-0.5, 0.5])
    this._geo = new PlaneGeometry(1, 1, 1, 1);
    this._geo.translate(0, 0.5, 0);

    this._styleAttr = new InstancedBufferAttribute(new Float32Array(MAX_IMPOSTORS * 4), 4);
    this._colorAttr = new InstancedBufferAttribute(new Float32Array(MAX_IMPOSTORS * 3), 3);
    this._geo.setAttribute('aStyle', this._styleAttr);
    this._geo.setAttribute('aTint', this._colorAttr);

    this._mat = new ShaderMaterial({
      transparent: false,
      depthWrite: true,
      side: DoubleSide,
      uniforms: {
        uFogColor: { value: new Color(0xdbeafe) },
        uSkyColor: { value: new Color(0x93d5ff) },
        uFogNear: { value: 240 },
        uFogFar: { value: 840 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aStyle; // x=archType(0=ArtDeco,1=Pyramid,2=Tokyo), y=width, z=height, w=seed
        attribute vec3 aTint;
        varying vec2 vUv;
        varying vec4 vStyle;
        varying vec3 vTint;
        varying float vCamDist;

        void main() {
          vUv = uv;
          vStyle = aStyle;
          vTint = aTint;

          // Instance world anchor (base center of distant tower)
          vec3 worldAnchor = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          vec3 toCam = cameraPosition - worldAnchor;
          toCam.y = 0.0;
          float lenXZ = max(0.001, length(toCam));
          vec3 fwd = toCam / lenXZ;
          vec3 right = vec3(fwd.z, 0.0, -fwd.x);

          // Cylindrical Y-axis billboard expansion
          vec3 worldPos = worldAnchor
            + right * (position.x * aStyle.y)
            + vec3(0.0, position.y * aStyle.z, 0.0);

          vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
          vCamDist = length(mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor;
        uniform vec3 uSkyColor;
        uniform float uFogNear;
        uniform float uFogFar;

        varying vec2 vUv;
        varying vec4 vStyle;
        varying vec3 vTint;
        varying float vCamDist;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        void main() {
          float arch = vStyle.x;
          float seed = vStyle.w;
          float cx = abs(vUv.x - 0.5) * 2.0; // 0 at center, 1 at edge
          float y = vUv.y;

          // Architectural silhouette alpha-cutout
          float halfW = 0.96;
          if (arch < 0.5) {
            // NYC Art Deco stepped setbacks + crown spire
            if (y > 0.90) halfW = 0.06;
            else if (y > 0.78) halfW = 0.36;
            else if (y > 0.56) halfW = 0.68;
            else halfW = 0.94;
          } else if (arch < 1.5) {
            // San Francisco Transamerica tapered pyramid + spire
            if (y > 0.88) halfW = 0.05;
            else halfW = mix(0.95, 0.14, y / 0.88);
          } else {
            // Tokyo Shinjuku twin-crown high-rise
            if (y > 0.86) {
              if (cx < 0.18 || cx > 0.88) discard;
              halfW = 0.90;
            } else {
              halfW = 0.92;
            }
          }

          if (cx > halfW) discard;

          // Comic-book 2-band cel shading + crisp graphic window blocks
          float vBand = smoothstep(0.45, 0.52, y);
          float hBand = smoothstep(0.55, 0.62, cx);
          float shade = mix(0.80, 1.12, vBand) * mix(1.04, 0.82, hBand);
          vec3 baseCol = vTint * shade;

          vec2 winGrid = floor(vec2(vUv.x * 10.0, y * 22.0));
          float wMask = step(0.22, fract(vUv.x * 10.0)) * step(0.28, fract(y * 22.0));
          float lit = step(0.60, hash21(winGrid + vec2(seed * 17.0, seed * 31.0))) * wMask * step(y, 0.84);
          vec3 winCol = arch > 1.5 ? vec3(0.15, 0.94, 1.0) : vec3(1.0, 0.90, 0.45);
          baseCol = mix(baseCol, winCol, lit * 0.54);

          // Tokyo vertical neon edge stripe
          if (arch > 1.5 && cx > 0.72 && cx < 0.84 && y > 0.18 && y < 0.78) {
            vec3 neon = fract(seed * 7.3) > 0.5 ? vec3(0.0, 0.94, 1.0) : vec3(1.0, 0.18, 0.54);
            baseCol = mix(baseCol, neon, 0.76);
          }

          // Crisp comic ink silhouette outline along vertical & setback edges
          float sideEdge = smoothstep(halfW - 0.085, halfW - 0.02, cx);
          float topEdge = smoothstep(0.96, 0.99, y);
          float setbackEdge = arch < 0.5
            ? (smoothstep(0.015, 0.0, abs(y - 0.56)) + smoothstep(0.015, 0.0, abs(y - 0.78)))
            : 0.0;
          float inkBorder = clamp(max(max(sideEdge, topEdge), setbackEdge), 0.0, 1.0);
          baseCol = mix(baseCol, vec3(0.04, 0.07, 0.16), inkBorder * 0.78);

          // Smooth aerial perspective fog blending into the distant sky horizon
          float fogT = clamp((vCamDist - uFogNear) / max(1.0, uFogFar - uFogNear), 0.0, 1.0);
          vec3 hazeCol = mix(uFogColor, uSkyColor, smoothstep(0.1, 0.9, y) * 0.35);
          float baseBlend = 1.0 - smoothstep(0.0, 0.24, y);
          vec3 finalCol = mix(baseCol, hazeCol, clamp(fogT * 0.78 + baseBlend * 0.72, 0.0, 1.0));

          // Soft fade out right at the far horizon edge
          float alpha = 1.0 - smoothstep(uFogFar * 0.84, uFogFar * 1.02, vCamDist);
          if (alpha < 0.02) discard;

          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });

    this.mesh = new InstancedMesh(this._geo, this._mat, MAX_IMPOSTORS);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.scene.add(this.mesh);

    this._dummy = new Object3D();
  }

  setSeed(seedInt) {
    this.seedInt = seedInt;
    this._lastPcx = null;
    this._lastPcz = null;
  }

  syncEnvironment(fogHex, skyMidHex, fogNear, fogFar) {
    this._mat.uniforms.uFogColor.value.setHex(fogHex);
    this._mat.uniforms.uSkyColor.value.setHex(skyMidHex);
    this._mat.uniforms.uFogNear.value = Math.max(180, fogNear);
    this._mat.uniforms.uFogFar.value = Math.max(760, fogFar + 120);
  }

  /**
   * Rebuilds the outer horizon billboard ring ONLY when the runner enters a new chunk.
   */
  updateForChunk(pcx, pcz) {
    if (pcx === this._lastPcx && pcz === this._lastPcz) return;
    this._lastPcx = pcx;
    this._lastPcz = pcz;

    const styleArr = this._styleAttr.array;
    const colorArr = this._colorAttr.array;
    let count = 0;

    for (let dz = -IMPOSTOR_MAX_RING; dz <= IMPOSTOR_MAX_RING && count < MAX_IMPOSTORS; dz++) {
      for (let dx = -IMPOSTOR_MAX_RING; dx <= IMPOSTOR_MAX_RING && count < MAX_IMPOSTORS; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dz));
        if (ring < IMPOSTOR_MIN_RING || ring > IMPOSTOR_MAX_RING) continue;

        const cx = pcx + dx;
        const cz = pcz + dz;
        const rng = new SeededRNG(hashCoords(this.seedInt, cx, cz, 91));
        const startBx = cx * BLOCKS_PER_CHUNK;
        const startBz = cz * BLOCKS_PER_CHUNK;

        // Pick 1-2 signature landmark skyscrapers per distant chunk for a bold, uncluttered skyline
        const picks = ring <= IMPOSTOR_MIN_RING + 1 ? 2 : 1;
        for (let p = 0; p < picks && count < MAX_IMPOSTORS; p++) {
          const lx = p === 0 ? 0 : 1;
          const lz = rng.chance(0.5) ? 0 : 1;
          const bx = startBx + lx;
          const bz = startBz + lz;
          if (isLakeBlock(bx, bz)) continue;

          const noise = sampleDistrictNoise(this.seedInt, bx * 0.24, bz * 0.24);
          if (noise < 0.24) continue; // Respect civic parks

          const wx = bx * CELL_PITCH + rng.range(-4, 4);
          const wz = bz * CELL_PITCH + rng.range(-4, 4);
          const isDowntown = noise > 0.56;
          const height = isDowntown ? rng.range(52, 118) : rng.range(26, 56);
          const width = isDowntown ? rng.range(22, 34) : rng.range(18, 28);
          const archType = rng.chance(0.38) ? 0 : rng.chance(0.5) ? 2 : 1; // 0=ArtDeco, 1=Pyramid, 2=Tokyo

          const skirt = 36;
          this._dummy.position.set(wx, STREET_Y - skirt, wz);
          this._dummy.rotation.set(0, 0, 0);
          this._dummy.scale.set(1, 1, 1);
          this._dummy.updateMatrix();
          this.mesh.setMatrixAt(count, this._dummy.matrix);

          const s4 = count * 4;
          styleArr[s4] = archType;
          styleArr[s4 + 1] = width;
          styleArr[s4 + 2] = height + skirt;
          styleArr[s4 + 3] = rng.next();

          // Architectural facade tint matching NYC/SF/Tokyo districts
          const c3 = count * 3;
          if (archType === 0) {
            // Warm Art Deco limestone / terracotta
            colorArr[c3] = 0.72 + rng.range(-0.06, 0.08);
            colorArr[c3 + 1] = 0.7 + rng.range(-0.05, 0.06);
            colorArr[c3 + 2] = 0.68 + rng.range(-0.04, 0.06);
          } else if (archType === 1) {
            // Crushed SF quartz white-silver
            colorArr[c3] = 0.8;
            colorArr[c3 + 1] = 0.84;
            colorArr[c3 + 2] = 0.9;
          } else {
            // Cool Tokyo slate-cyan glass
            colorArr[c3] = 0.44;
            colorArr[c3 + 1] = 0.58;
            colorArr[c3 + 2] = 0.74;
          }

          count++;
        }
      }
    }

    this.activeCount = count;
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this._styleAttr.needsUpdate = true;
    this._colorAttr.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this._geo.dispose();
    this._mat.dispose();
  }
}
