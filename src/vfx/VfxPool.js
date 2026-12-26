import * as THREE from 'three';
import { TIER_COLORS } from '../world/AvatarRig.js';
import { VELOCITY_TIERS } from '../sim/SpeedsterController.js';

const RIBBON_SEGMENTS = 34;
const MAX_AFTERIMAGES = 10;
const MAX_SHOCKWAVES = 20;
const MAX_SPARKS = 180;
const MAX_LIGHTNING_BOLTS = 24;
const BOLT_SEGMENTS = 10;

export const WEATHER_PRESETS = {
  'golden-noon': {
    label: 'Golden Noon',
    skyTop: 0x1678d8,
    skyMid: 0x67b8f0,
    skyHorizon: 0xf7e7c4,
    fog: 0xd8e6f5,
    fogNear: 220,
    fogFar: 820,
    sunColor: 0xfff5e0,
    sunIntensity: 1.52,
    hemiSky: 0x9fd4f5,
    hemiGround: 0xd6c396,
    hemiIntensity: 0.68,
    rimColor: 0x38bdf8,
  },
  'solar-dawn': {
    label: 'Solar Dawn',
    skyTop: 0x0b5f92,
    skyMid: 0x3898d8,
    skyHorizon: 0xf5b076,
    fog: 0xf5e2cd,
    fogNear: 200,
    fogFar: 740,
    sunColor: 0xffcda0,
    sunIntensity: 1.44,
    hemiSky: 0x7bc2e8,
    hemiGround: 0xd49690,
    hemiIntensity: 0.65,
    rimColor: 0xfb923c,
  },
  'amber-dusk': {
    label: 'Amber Dusk',
    skyTop: 0x172554,
    skyMid: 0x3b72cc,
    skyHorizon: 0xe86e82,
    fog: 0xf0c2ca,
    fogNear: 190,
    fogFar: 700,
    sunColor: 0xf5b030,
    sunIntensity: 1.38,
    hemiSky: 0x88b4e6,
    hemiGround: 0xd98448,
    hemiIntensity: 0.62,
    rimColor: 0xff2e97,
  },
  'neon-overcast': {
    label: 'Solar Overcast',
    skyTop: 0x475569,
    skyMid: 0x8999ae,
    skyHorizon: 0xd8e0ea,
    fog: 0xc2ccd8,
    fogNear: 185,
    fogFar: 680,
    sunColor: 0xdbeafe,
    sunIntensity: 1.22,
    hemiSky: 0xcbd5e1,
    hemiGround: 0x8290a2,
    hemiIntensity: 0.72,
    rimColor: 0x00e5ff,
  },
};

function createSkyDomeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSkyTop: { value: new THREE.Color(0x1678d8) },
      uSkyMid: { value: new THREE.Color(0x67b8f0) },
      uSkyHorizon: { value: new THREE.Color(0xf7e7c4) },
      uSunColor: { value: new THREE.Color(0xfff5e0) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.56, -0.69).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyMid;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float y = clamp(d.y, 0.0, 1.0);

        // Smooth Rayleigh atmospheric gradient
        vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.24, y));
        col = mix(col, uSkyTop, smoothstep(0.2, 0.78, y));

        // Drifting high-altitude procedural clouds
        if (d.y > 0.04) {
          vec2 cloudUv = d.xz / (d.y + 0.22) * 1.45 + vec2(uTime * 0.012, -uTime * 0.008);
          float cl = fbm(cloudUv);
          float cloudMask = smoothstep(0.52, 0.78, cl) * smoothstep(0.04, 0.22, d.y) * smoothstep(0.95, 0.35, d.y);
          vec3 cloudCol = mix(vec3(0.96, 0.95, 0.93), uSunColor, 0.25);
          col = mix(col, cloudCol, cloudMask * 0.55);
        }

        // Balanced Mie solar corona + sun disc (reduced glare)
        float sunDot = max(0.0, dot(d, normalize(uSunDir)));
        col += uSunColor * pow(sunDot, 12.0) * 0.2;
        col += uSunColor * pow(sunDot, 110.0) * 0.42;
        col += vec3(1.0, 0.98, 0.92) * smoothstep(0.9968, 0.999, sunDot) * 1.15;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL Flowing Energy Plasma Ribbon Shader:
 * Blazing white-hot core along centerline + smooth edge glow + traveling plasma surges!
 */
function createPlasmaRibbonMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(TIER_COLORS.CRUISE) },
      uOpacity: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float distCenter = abs(vUv.y - 0.5) * 2.0;
        float core = exp(-distCenter * distCenter * 9.0);
        float glow = exp(-distCenter * distCenter * 2.6);
        float pulse = 0.78 + 0.22 * sin(vUv.x * 24.0 - uTime * 22.0);
        float tailFade = pow(1.0 - vUv.x, 1.35);
        vec3 col = mix(uColor, vec3(1.0), core * 0.72) * pulse;
        float alpha = (glow * 0.78 + core * 0.5) * tailFade * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL Volumetric Lightning Bolt Ribbon Shader:
 * Bright white-hot jagged electric filament core with vivid colored plasma halo.
 */
function createLightningBoltMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(TIER_COLORS.CRUISE) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = abs(vUv.y - 0.5) * 2.0;
        float core = exp(-d * d * 12.0);
        float halo = exp(-d * d * 2.4);
        float endFade = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        vec3 col = mix(uColor, vec3(1.0, 1.0, 1.0), core * 0.88);
        float alpha = (core * 1.1 + halo * 0.65) * endFade * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL Feathered Energy Shockwave Ring Shader.
 */
function createShockwaveMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(TIER_COLORS.CRUISE) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ring = smoothstep(0.58, 0.88, r) * smoothstep(1.0, 0.9, r);
        float innerGlow = smoothstep(0.42, 0.86, r) * smoothstep(1.0, 0.85, r) * 0.45;
        vec3 col = mix(uColor, vec3(1.0), ring * 0.65);
        gl_FragColor = vec4(col, (ring + innerGlow) * uOpacity);
      }
    `,
  });
}

/**
 * Custom GLSL Swirling Supersonic / Hyper Mach Vapor Cone Shader.
 */
function createMachConeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0xff2e97) },
      uOpacity: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float streak = sin(vUv.x * 38.0 + uTime * 24.0) * 0.5 + 0.5;
        float band = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
        float rim = smoothstep(0.18, 0.65, vUv.y) * (0.65 + 0.35 * streak);
        vec3 col = mix(uColor, vec3(1.0), streak * 0.45 * vUv.y);
        gl_FragColor = vec4(col, band * rim * uOpacity);
      }
    `,
  });
}

class PooledRibbon {
  constructor(scene) {
    this.points = Array.from({ length: RIBBON_SEGMENTS }, () => new THREE.Vector3());
    this.positions = new Float32Array(RIBBON_SEGMENTS * 2 * 3);
    const uvs = new Float32Array(RIBBON_SEGMENTS * 2 * 2);
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      const u = i / (RIBBON_SEGMENTS - 1);
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

    const indices = [];
    for (let i = 0; i < RIBBON_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.geometry.setIndex(indices);

    this.material = createPlasmaRibbonMaterial();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._initialized = false;
  }

  reset(anchor) {
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      this.points[i].copy(anchor);
    }
    this._initialized = true;
    this.material.uniforms.uOpacity.value = 0;
    this._rebuildGeometry(0);
  }

  push(anchor, speed, tierColor, timeSec) {
    if (!this._initialized) {
      this.reset(anchor);
      return;
    }
    for (let i = RIBBON_SEGMENTS - 1; i > 0; i--) {
      this.points[i].copy(this.points[i - 1]);
    }
    this.points[0].copy(anchor);
    this.material.uniforms.uColor.value.setHex(tierColor);
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uOpacity.value = Math.min(0.95, Math.max(0.0, (speed - 6) / 22));
    this._rebuildGeometry(Math.min(0.42, 0.08 + speed * 0.0056));
  }

  _rebuildGeometry(baseHalfWidth) {
    const pos = this.positions;
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      const p = this.points[i];
      const taper = 1 - i / (RIBBON_SEGMENTS - 1);
      const hw = baseHalfWidth * (0.25 + 0.75 * taper);
      const idx = i * 6;
      pos[idx] = p.x;
      pos[idx + 1] = p.y + hw;
      pos[idx + 2] = p.z;
      pos[idx + 3] = p.x;
      pos[idx + 4] = p.y - hw;
      pos[idx + 5] = p.z;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }

  dispose(scene) {
    scene.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Pooled Volumetric 3D Glowing Lightning Bolt Ribbon (replaces 1px WebGL Line!).
 * Uses a 2-strip crossed ribbon quad with custom additive white-core plasma shader.
 */
class PooledLightningBolt {
  constructor(group) {
    // 2 vertices per segment -> BOLT_SEGMENTS * 2 vertices
    this.positions = new Float32Array(BOLT_SEGMENTS * 2 * 3);
    const uvs = new Float32Array(BOLT_SEGMENTS * 2 * 2);
    for (let i = 0; i < BOLT_SEGMENTS; i++) {
      const u = i / (BOLT_SEGMENTS - 1);
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
    }
    const indices = [];
    for (let i = 0; i < BOLT_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);

    this.material = createLightningBoltMaterial();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    group.add(this.mesh);

    this.active = false;
    this.life = 0;
    this.maxLife = 0.13;
    this.start = new THREE.Vector3();
    this.end = new THREE.Vector3();
    this.jitter = 0.45;
    this.halfWidth = 0.14;
    this._spine = Array.from({ length: BOLT_SEGMENTS }, () => new THREE.Vector3());
    this._tmpDir = new THREE.Vector3();
    this._tmpToCam = new THREE.Vector3();
    this._tmpSide = new THREE.Vector3();
  }

  spawn(startVec, endVec, colorHex, duration = 0.13, jitter = 0.48, halfWidth = 0.15, camPos = null) {
    this.active = true;
    this.life = duration;
    this.maxLife = duration;
    this.start.copy(startVec);
    this.end.copy(endVec);
    this.jitter = jitter;
    this.halfWidth = halfWidth;
    this.material.uniforms.uColor.value.setHex(colorHex);
    this.material.uniforms.uOpacity.value = 1.0;
    this._rebuildJaggedRibbon(camPos);
    this.mesh.visible = true;
  }

  _rebuildJaggedRibbon(camPos) {
    for (let i = 0; i < BOLT_SEGMENTS; i++) {
      const t = i / (BOLT_SEGMENTS - 1);
      const envelope = Math.sin(t * Math.PI);
      const j = this.jitter * envelope;
      this._spine[i].set(
        this.start.x + (this.end.x - this.start.x) * t + (Math.random() - 0.5) * 2 * j,
        this.start.y + (this.end.y - this.start.y) * t + (Math.random() - 0.5) * 2 * j,
        this.start.z + (this.end.z - this.start.z) * t + (Math.random() - 0.5) * 2 * j
      );
    }

    const pos = this.positions;
    for (let i = 0; i < BOLT_SEGMENTS; i++) {
      const p = this._spine[i];
      const next = this._spine[Math.min(BOLT_SEGMENTS - 1, i + 1)];
      const prev = this._spine[Math.max(0, i - 1)];
      this._tmpDir.subVectors(next, prev);
      if (this._tmpDir.lengthSq() < 1e-6) this._tmpDir.set(0, 1, 0);
      else this._tmpDir.normalize();

      if (camPos) {
        this._tmpToCam.subVectors(camPos, p).normalize();
      } else {
        this._tmpToCam.set(0, 0.5, 1).normalize();
      }
      this._tmpSide.crossVectors(this._tmpDir, this._tmpToCam);
      if (this._tmpSide.lengthSq() < 1e-5) this._tmpSide.set(1, 0, 0);
      else this._tmpSide.normalize();

      const t = i / (BOLT_SEGMENTS - 1);
      const hw = this.halfWidth * (0.45 + 0.55 * Math.sin(t * Math.PI));
      const idx = i * 6;
      pos[idx] = p.x + this._tmpSide.x * hw;
      pos[idx + 1] = p.y + this._tmpSide.y * hw;
      pos[idx + 2] = p.z + this._tmpSide.z * hw;
      pos[idx + 3] = p.x - this._tmpSide.x * hw;
      pos[idx + 4] = p.y - this._tmpSide.y * hw;
      pos[idx + 5] = p.z - this._tmpSide.z * hw;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }

  update(dt, camPos) {
    if (!this.active) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.active = false;
      this.mesh.visible = false;
      return;
    }
    if (Math.random() < 0.48) {
      this._rebuildJaggedRibbon(camPos);
    }
    this.material.uniforms.uOpacity.value = Math.pow(this.life / this.maxLife, 0.72);
  }

  dispose(group) {
    group.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class VfxPool {
  constructor({ scene, speedLinesCanvas, speedBlurOverlay }) {
    this.scene = scene;
    this.speedLinesCanvas = speedLinesCanvas;
    this.speedLinesCtx = speedLinesCanvas ? speedLinesCanvas.getContext('2d') : null;
    this.speedBlurOverlay = speedBlurOverlay || null;
    this._lastBlurPx = -1;
    this._elapsedSec = 0;

    this.vfxGroup = new THREE.Group();
    this.scene.add(this.vfxGroup);

    // 1. Balanced Multi-Light Rig & Custom GLSL Atmospheric Sky Dome
    this.hemiLight = new THREE.HemisphereLight(0x9fd4f5, 0xd6c396, 0.68);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.52);
    this.sunLight.position.set(60, 108, -75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 320;
    const d = 88;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim light (reduced intensity for balanced contrast)
    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.34);
    this.rimLight.position.set(-70, 55, 85);
    this.scene.add(this.rimLight);

    // Subtle dynamic Speedster Aura Light (toned down to avoid blown-out ground highlights)
    this.runnerLight = new THREE.PointLight(TIER_COLORS.CRUISE, 0.55, 18, 1.8);
    this.scene.add(this.runnerLight);

    this._skyGeo = new THREE.SphereGeometry(960, 28, 18);
    this._skyMat = createSkyDomeMaterial();
    this._skyMesh = new THREE.Mesh(this._skyGeo, this._skyMat);
    this.scene.add(this._skyMesh);

    // 2. Twin GLSL plasma energy shoulder ribbons
    this.ribbonL = new PooledRibbon(this.scene);
    this.ribbonR = new PooledRibbon(this.scene);
    this._anchorL = new THREE.Vector3();
    this._anchorR = new THREE.Vector3();

    // 3. Pooled Volumetric 3D glowing speedster lightning ribbons!
    this.lightningBolts = Array.from({ length: MAX_LIGHTNING_BOLTS }, () => new PooledLightningBolt(this.vfxGroup));
    this._boltCursor = 0;
    this._boltSpawnTimer = 0;
    this._tmpStart = new THREE.Vector3();
    this._tmpEnd = new THREE.Vector3();
    this._tmpMid = new THREE.Vector3();
    this._tmpBranchEnd = new THREE.Vector3();

    // 4. Custom GLSL Swirling Supersonic / Hyper Mach Vapor Cone
    this._sonicConeGeo = new THREE.ConeGeometry(1.65, 3.4, 22, 1, true);
    this._sonicConeGeo.rotateX(Math.PI / 2);
    this._sonicConeMat = createMachConeMaterial();
    this._sonicCone = new THREE.Mesh(this._sonicConeGeo, this._sonicConeMat);
    this._sonicCone.visible = false;
    this.vfxGroup.add(this._sonicCone);

    // 5. Overdrive / Supersonic afterimage ghost pool
    this._afterimageGeo = new THREE.CapsuleGeometry(0.32, 1.05, 4, 8);
    this.afterimages = [];
    for (let i = 0; i < MAX_AFTERIMAGES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: TIER_COLORS.OVERDRIVE,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this._afterimageGeo, mat);
      mesh.visible = false;
      this.vfxGroup.add(mesh);
      this.afterimages.push({ mesh, mat, life: 0, maxLife: 0.3 });
    }
    this._afterimageCursor = 0;
    this._afterimageTimer = 0;

    // 6. Pooled GLSL feathered shockwave & water-ripple rings
    this._ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
    this._ringGeo.rotateX(-Math.PI / 2);
    this.shockwaves = [];
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = createShockwaveMaterial();
      const mesh = new THREE.Mesh(this._ringGeo, mat);
      mesh.visible = false;
      this.vfxGroup.add(mesh);
      this.shockwaves.push({ mesh, mat, active: false, life: 0, maxLife: 0.45, maxScale: 6 });
    }
    this._ringCursor = 0;

    // 7. Pooled velocity-aligned kinetic sparks & hydro-spray needles
    this._sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.68);
    this.sparks = [];
    for (let i = 0; i < MAX_SPARKS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: TIER_COLORS.CRUISE,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this._sparkGeo, mat);
      mesh.visible = false;
      this.vfxGroup.add(mesh);
      this.sparks.push({ mesh, mat, active: false, life: 0, maxLife: 0.35, vx: 0, vy: 0, vz: 0 });
    }
    this._sparkCursor = 0;
    this._sparkLookTarget = new THREE.Vector3();
    this._slideSparkTimer = 0;
    this._waterWakeTimer = 0;
    this._screenFlash = 0;
    this._screenFlashColor = 'rgba(0, 229, 255, ';

    this.currentWeather = 'golden-noon';
    this.applyWeather('golden-noon');
  }

  applyWeather(presetId) {
    const p = WEATHER_PRESETS[presetId] || WEATHER_PRESETS['golden-noon'];
    this.currentWeather = presetId in WEATHER_PRESETS ? presetId : 'golden-noon';
    this.scene.background = new THREE.Color(p.skyHorizon);
    this.scene.fog = new THREE.Fog(p.fog, p.fogNear, p.fogFar);

    this._skyMat.uniforms.uSkyTop.value.setHex(p.skyTop);
    this._skyMat.uniforms.uSkyMid.value.setHex(p.skyMid);
    this._skyMat.uniforms.uSkyHorizon.value.setHex(p.skyHorizon);
    this._skyMat.uniforms.uSunColor.value.setHex(p.sunColor);

    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;
    this.rimLight.color.setHex(p.rimColor);
    return p;
  }

  resetTrails(avatarRig) {
    avatarRig.getRibbonAnchors(this._anchorL, this._anchorR);
    this.ribbonL.reset(this._anchorL);
    this.ribbonR.reset(this._anchorR);
    this._sonicCone.visible = false;
    this._screenFlash = 0;
    for (const b of this.lightningBolts) {
      b.active = false;
      b.mesh.visible = false;
    }
    for (const a of this.afterimages) {
      a.life = 0;
      a.mesh.visible = false;
    }
    for (const s of this.shockwaves) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const sp of this.sparks) {
      sp.active = false;
      sp.mesh.visible = false;
    }
  }

  triggerScreenFlash(hex = 0x00e5ff, strength = 0.24) {
    const r = (hex >> 16) & 255;
    const g = (hex >> 8) & 255;
    const b = hex & 255;
    this._screenFlashColor = `rgba(${r}, ${g}, ${b}, `;
    this._screenFlash = Math.max(this._screenFlash, strength * 0.85);
  }

  spawnShockwave(pos, colorHex = TIER_COLORS.CRUISE, maxScale = 6.5, duration = 0.42) {
    const sw = this.shockwaves[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % MAX_SHOCKWAVES;
    sw.active = true;
    sw.life = duration;
    sw.maxLife = duration;
    sw.maxScale = maxScale;
    sw.mat.uniforms.uColor.value.setHex(colorHex);
    sw.mat.uniforms.uOpacity.value = 0.92;
    sw.mesh.position.set(pos.x, pos.y + 0.16, pos.z);
    sw.mesh.scale.setScalar(0.5);
    sw.mesh.visible = true;
  }

  spawnSparkBurst(pos, colorHex = TIER_COLORS.CRUISE, count = 8, speed = 8, upBias = 4) {
    for (let i = 0; i < count; i++) {
      const sp = this.sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % MAX_SPARKS;
      sp.active = true;
      sp.maxLife = 0.22 + Math.random() * 0.28;
      sp.life = sp.maxLife;
      sp.mat.color.setHex(colorHex);
      sp.mat.opacity = 0.95;
      sp.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.48,
        pos.y + 0.18 + Math.random() * 0.35,
        pos.z + (Math.random() - 0.5) * 0.48
      );
      const ang = Math.random() * Math.PI * 2;
      const mag = (0.45 + Math.random() * 0.85) * speed;
      sp.vx = Math.cos(ang) * mag;
      sp.vy = upBias * (0.45 + Math.random() * 0.9);
      sp.vz = Math.sin(ang) * mag;
      const stretch = 0.7 + Math.random() * 0.95;
      sp.mesh.scale.set(0.85, 0.85, stretch);
      this._sparkLookTarget.set(sp.mesh.position.x + sp.vx, sp.mesh.position.y + sp.vy, sp.mesh.position.z + sp.vz);
      sp.mesh.lookAt(this._sparkLookTarget);
      sp.mesh.visible = true;
    }
  }

  spawnWaterSplash(pos, heavy = true) {
    this.spawnShockwave(pos, 0x38bdf8, heavy ? 11.5 : 6.0, heavy ? 0.56 : 0.35);
    this.spawnShockwave(pos, 0xe0f2fe, heavy ? 7.8 : 4.0, heavy ? 0.42 : 0.26);
    this.spawnSparkBurst(pos, 0xe0f2fe, heavy ? 26 : 11, heavy ? 11 : 7.5, heavy ? 10 : 6.0);
    this.spawnSparkBurst(pos, 0x38bdf8, heavy ? 16 : 7, heavy ? 8.5 : 5.5, heavy ? 8.0 : 4.2);
  }

  spawnLightningStreak(startVec, endVec, colorHex, duration = 0.13, jitter = 0.5, halfWidth = 0.16, camPos = null) {
    const bolt = this.lightningBolts[this._boltCursor];
    this._boltCursor = (this._boltCursor + 1) % MAX_LIGHTNING_BOLTS;
    bolt.spawn(startVec, endVec, colorHex, duration, jitter, halfWidth, camPos);
  }

  update(dt, controller, avatarRig, camera) {
    this._elapsedSec += dt;
    this._skyMat.uniforms.uTime.value = this._elapsedSec;
    this._skyMesh.position.set(controller.pos.x, controller.pos.y, controller.pos.z);

    // Track player with directional sun shadow frustum (snapped to 2m texel grid to prevent shadow shimmer!)
    const sx = Math.round(controller.pos.x * 0.5) * 2;
    const sy = Math.round(controller.pos.y * 0.5) * 2;
    const sz = Math.round(controller.pos.z * 0.5) * 2;
    this.sunLight.position.set(sx + 58, sy + 96, sz - 72);
    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.target.updateMatrixWorld();

    const tierColor = TIER_COLORS[controller.tier] ?? TIER_COLORS.CRUISE;
    const activeSpd = controller.isWallClimbing ? controller.speed : controller.horizontalSpeed;

    // Subtle dynamic electric speedster aura light (calm, non-glaring)
    this.runnerLight.position.set(controller.pos.x, controller.pos.y + 1.4, controller.pos.z);
    this.runnerLight.color.setHex(controller.isOnWater ? 0x38bdf8 : tierColor);
    const flicker = activeSpd > 20 ? 0.88 + Math.random() * 0.24 : 1.0;
    this.runnerLight.intensity = (0.32 + Math.min(1.35, activeSpd * 0.017) + (controller.isBoosting ? 0.45 : 0)) * flicker;

    // 1. Twin GLSL plasma energy shoulder ribbons
    avatarRig.getRibbonAnchors(this._anchorL, this._anchorR);
    this.ribbonL.push(this._anchorL, activeSpd, tierColor, this._elapsedSec);
    this.ribbonR.push(this._anchorR, activeSpd, tierColor, this._elapsedSec);

    // 2. VOLUMETRIC 3D GLOWING SPEEDSTER LIGHTNING STREAKS + FORKED SUB-ARCS!
    const camPos = camera ? camera.position : null;
    if (activeSpd > 12 && !controller.isSinking) {
      this._boltSpawnTimer -= dt;
      const tierRate =
        controller.tier === VELOCITY_TIERS.HYPER
          ? 0.016
          : controller.tier === VELOCITY_TIERS.SUPERSONIC
          ? 0.022
          : controller.tier === VELOCITY_TIERS.OVERDRIVE
          ? 0.032
          : 0.048;
      if (this._boltSpawnTimer <= 0) {
        this._boltSpawnTimer = tierRate;
        const fwdX = Math.sin(controller.yaw);
        const fwdZ = Math.cos(controller.yaw);
        const rightX = Math.cos(controller.yaw);
        const rightZ = -Math.sin(controller.yaw);

        const burstCount =
          controller.tier === VELOCITY_TIERS.HYPER
            ? 3
            : controller.tier === VELOCITY_TIERS.SUPERSONIC || Math.abs(controller.bankAngle) > 0.22
            ? 2
            : 1;

        for (let b = 0; b < burstCount; b++) {
          const side = Math.random() < 0.5 ? -1 : 1;
          const trailLen = Math.min(13.0, 2.8 + activeSpd * 0.125);
          const boltCol =
            b === 0 && controller.tier === VELOCITY_TIERS.HYPER
              ? 0x00e5ff
              : controller.isOnWater
              ? 0x38bdf8
              : tierColor;
          const boltWidth = controller.tier === VELOCITY_TIERS.HYPER ? 0.2 : 0.14 + Math.min(0.06, activeSpd * 0.0008);

          if (controller.isWallClimbing && controller.wallNormal) {
            this._tmpStart.set(
              controller.pos.x + (Math.random() - 0.5) * 0.9,
              controller.pos.y + 0.5 + Math.random() * 1.0,
              controller.pos.z + (Math.random() - 0.5) * 0.9
            );
            this._tmpEnd.set(
              this._tmpStart.x + (Math.random() - 0.5) * 1.9,
              this._tmpStart.y - trailLen * 0.78,
              this._tmpStart.z + (Math.random() - 0.5) * 1.9
            );
            this.spawnLightningStreak(this._tmpStart, this._tmpEnd, boltCol, 0.13, 0.58, boltWidth, camPos);
          } else if (Math.random() < 0.34 && controller.isGrounded) {
            // Surface-snap ground/water arc from boots outward!
            this._tmpStart.set(
              controller.pos.x + rightX * side * 0.3,
              controller.pos.y + 0.35 + Math.random() * 0.85,
              controller.pos.z + rightZ * side * 0.3
            );
            const lateralReach = (1.7 + Math.random() * 2.5) * side;
            this._tmpEnd.set(
              controller.pos.x - fwdX * (1.8 + Math.random() * 3.0) + rightX * lateralReach,
              controller.pos.y + 0.1,
              controller.pos.z - fwdZ * (1.8 + Math.random() * 3.0) + rightZ * lateralReach
            );
            this.spawnLightningStreak(this._tmpStart, this._tmpEnd, boltCol, 0.12, 0.52, boltWidth * 0.9, camPos);
          } else {
            // Trailing high-voltage speedster lightning ribbon ripping back from shoulders/limbs!
            const hOff = 0.35 + Math.random() * 1.25;
            const wOff = side * (0.28 + Math.random() * 0.45);
            this._tmpStart.set(
              controller.pos.x + rightX * wOff,
              controller.pos.y + hOff,
              controller.pos.z + rightZ * wOff
            );
            this._tmpEnd.set(
              this._tmpStart.x - fwdX * trailLen + rightX * (Math.random() - 0.5) * 2.2,
              Math.max(controller.pos.y + 0.15, this._tmpStart.y + (Math.random() - 0.5) * 1.15),
              this._tmpStart.z - fwdZ * trailLen + rightZ * (Math.random() - 0.5) * 2.2
            );
            this.spawnLightningStreak(this._tmpStart, this._tmpEnd, boltCol, 0.14, 0.45 + activeSpd * 0.005, boltWidth, camPos);

            // Forked secondary branch at Overdrive+ speeds!
            if (activeSpd > 38 && Math.random() < 0.42) {
              this._tmpMid.lerpVectors(this._tmpStart, this._tmpEnd, 0.45);
              this._tmpBranchEnd.set(
                this._tmpMid.x - fwdX * (trailLen * 0.45) + rightX * side * (1.3 + Math.random() * 1.4),
                Math.max(controller.pos.y + 0.12, this._tmpMid.y + (Math.random() - 0.5) * 1.2),
                this._tmpMid.z - fwdZ * (trailLen * 0.45) + rightZ * side * (1.3 + Math.random() * 1.4)
              );
              this.spawnLightningStreak(this._tmpMid, this._tmpBranchEnd, boltCol, 0.1, 0.35, boltWidth * 0.65, camPos);
            }
          }
        }
      }
    }
    for (let i = 0; i < this.lightningBolts.length; i++) {
      this.lightningBolts[i].update(dt, camPos);
    }

    // 3. Water-running continuous hydro-spray rooster tail & expanding wake rings!
    if (controller.isOnWater && activeSpd > 16) {
      this._waterWakeTimer -= dt;
      if (this._waterWakeTimer <= 0) {
        this._waterWakeTimer = 0.036;
        const fwdX = Math.sin(controller.yaw);
        const fwdZ = Math.cos(controller.yaw);
        const rightX = Math.cos(controller.yaw);
        const rightZ = -Math.sin(controller.yaw);
        for (const side of [-1, 1]) {
          this.spawnSparkBurst(
            {
              x: controller.pos.x - fwdX * 0.4 + rightX * side * 0.42,
              y: controller.pos.y + 0.08,
              z: controller.pos.z - fwdZ * 0.4 + rightZ * side * 0.42,
            },
            Math.random() < 0.55 ? 0xe0f2fe : 0x38bdf8,
            2,
            7.0,
            6.2
          );
        }
        if (Math.random() < 0.45) {
          this.spawnShockwave(controller.pos, 0x7dd3fc, 4.8, 0.36);
        }
      }
    }

    // 4. Custom GLSL Swirling Supersonic / Hyper Mach Vapor Cone
    if (controller.tier === VELOCITY_TIERS.SUPERSONIC || controller.tier === VELOCITY_TIERS.HYPER) {
      this._sonicCone.visible = true;
      this._sonicConeMat.uniforms.uColor.value.setHex(controller.tier === VELOCITY_TIERS.HYPER ? 0x38bdf8 : 0xff2e97);
      this._sonicConeMat.uniforms.uTime.value = this._elapsedSec;
      this._sonicCone.position.set(
        controller.pos.x + Math.sin(controller.yaw) * 0.35,
        controller.pos.y + 1.0,
        controller.pos.z + Math.cos(controller.yaw) * 0.35
      );
      this._sonicCone.rotation.y = controller.yaw;
      this._sonicCone.rotation.x = controller.isWallClimbing ? -Math.PI * 0.5 : 0;
      const baseOp = controller.tier === VELOCITY_TIERS.HYPER ? 0.52 : 0.36;
      this._sonicConeMat.uniforms.uOpacity.value = baseOp + Math.sin(this._elapsedSec * 26) * 0.08;
    } else {
      this._sonicCone.visible = false;
    }

    // 5. Continuous friction sparks during slides, sharp carving turns, lateral wall-runs, or 90° climbs
    if (
      (controller.isSliding && controller.isGrounded && activeSpd > 14) ||
      (controller.isGrounded && !controller.isOnWater && Math.abs(controller.bankAngle) > 0.34 && activeSpd > 28) ||
      controller.isWallRunning ||
      controller.isWallClimbing
    ) {
      this._slideSparkTimer -= dt;
      if (this._slideSparkTimer <= 0) {
        this._slideSparkTimer = controller.isWallClimbing ? 0.028 : 0.04;
        this.spawnSparkBurst(
          {
            x: controller.pos.x,
            y: controller.pos.y + (controller.isWallClimbing ? 0.3 : controller.isWallRunning ? 0.9 : 0.12),
            z: controller.pos.z,
          },
          controller.isWallClimbing ? 0x00e5ff : controller.isWallRunning ? 0xff2e97 : tierColor,
          controller.isWallClimbing ? 3 : 2,
          7.5,
          controller.isWallClimbing ? -4.5 : 3.6
        );
      }
    }

    // 6. Afterimages
    if (controller.tier !== VELOCITY_TIERS.CRUISE && activeSpd > 34) {
      this._afterimageTimer -= dt;
      if (this._afterimageTimer <= 0) {
        this._afterimageTimer =
          controller.tier === VELOCITY_TIERS.HYPER
            ? 0.022
            : controller.tier === VELOCITY_TIERS.SUPERSONIC
            ? 0.036
            : 0.064;
        const a = this.afterimages[this._afterimageCursor];
        this._afterimageCursor = (this._afterimageCursor + 1) % MAX_AFTERIMAGES;
        a.life = a.maxLife;
        a.mat.color.setHex(tierColor);
        a.mesh.position.set(controller.pos.x, controller.pos.y + 0.95, controller.pos.z);
        a.mesh.rotation.y = controller.yaw;
        a.mesh.rotation.x = controller.isWallClimbing ? -Math.PI * 0.5 : 0;
        a.mesh.visible = true;
      }
    }

    for (let i = 0; i < this.afterimages.length; i++) {
      const a = this.afterimages[i];
      if (a.life <= 0) continue;
      a.life -= dt;
      if (a.life <= 0) a.mesh.visible = false;
      else a.mat.opacity = (a.life / a.maxLife) * 0.44;
    }

    // 7. GLSL Feathered Shockwave & Ripple Rings
    for (let i = 0; i < this.shockwaves.length; i++) {
      const s = this.shockwaves[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
      } else {
        const p = 1 - s.life / s.maxLife;
        s.mesh.scale.setScalar(0.5 + p * s.maxScale);
        s.mat.uniforms.uOpacity.value = (1 - p) * (1 - p) * 0.95;
      }
    }

    // 8. Velocity-aligned kinetic sparks & hydro-spray needles
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        sp.mesh.visible = false;
      } else {
        sp.vy -= 18 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
        this._sparkLookTarget.set(sp.mesh.position.x + sp.vx, sp.mesh.position.y + sp.vy, sp.mesh.position.z + sp.vz);
        sp.mesh.lookAt(this._sparkLookTarget);
        sp.mat.opacity = (sp.life / sp.maxLife) * 0.95;
      }
    }

    // 9. Stronger peripheral optical motion blur ramping from 18 m/s (~65 km/h) up to 16.5px at Hyper!
    this._updatePeripheralMotionBlur(activeSpd, controller.isBoosting);

    // 10. Decay screen flash & draw dual-pass peripheral lightning streaks + radial motion blur needles!
    if (this._screenFlash > 0.005) {
      this._screenFlash = Math.max(0, this._screenFlash - dt * 1.45);
    }
    this._drawSpeedOverlay(activeSpd, controller.tier, controller.isOnWater);
  }

  _updatePeripheralMotionBlur(speed, isBoosting) {
    if (!this.speedBlurOverlay) return;
    // Stronger peripheral blur: engages smoothly above 18 m/s (~65 km/h) and ramps up to 16.5px at Hyper!
    const norm = Math.min(1, Math.max(0, (speed - 18) / 72));
    const boostAdd = isBoosting && speed > 16 ? 2.4 : 0;
    const blurPx = norm > 0.01 || boostAdd > 0 ? Number((Math.pow(norm, 1.35) * 14.2 + boostAdd).toFixed(1)) : 0;
    if (blurPx !== this._lastBlurPx) {
      this._lastBlurPx = blurPx;
      if (blurPx <= 0.15) {
        this.speedBlurOverlay.style.opacity = '0';
        this.speedBlurOverlay.style.backdropFilter = 'none';
        this.speedBlurOverlay.style.webkitBackdropFilter = 'none';
      } else {
        this.speedBlurOverlay.style.opacity = String(Math.min(1, 0.45 + norm * 0.55).toFixed(2));
        const val = `blur(${blurPx}px) saturate(${(1 + norm * 0.25).toFixed(2)})`;
        this.speedBlurOverlay.style.backdropFilter = val;
        this.speedBlurOverlay.style.webkitBackdropFilter = val;
      }
    }
  }

  _drawSpeedOverlay(speed, tier, isOnWater = false) {
    const canvas = this.speedLinesCanvas;
    const ctx = this.speedLinesCtx;
    if (!canvas || !ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);

    if (this._screenFlash > 0.01) {
      const grad = ctx.createRadialGradient(cx, cy, maxR * 0.42, cx, cy, maxR);
      grad.addColorStop(0, `${this._screenFlashColor}0)`);
      grad.addColorStop(1, `${this._screenFlashColor}${this._screenFlash.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle cinematic peripheral motion-focus vignette darkening above 20 m/s
    const focusNorm = Math.min(1, Math.max(0, (speed - 20) / 70));
    if (focusNorm > 0.03) {
      const vig = ctx.createRadialGradient(cx, cy, maxR * 0.36, cx, cy, maxR * 1.02);
      vig.addColorStop(0, 'rgba(6, 12, 24, 0)');
      vig.addColorStop(0.7, `rgba(6, 12, 24, ${(focusNorm * 0.16).toFixed(3)})`);
      vig.addColorStop(1, `rgba(4, 9, 20, ${(focusNorm * 0.38).toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    // Dual-pass glowing peripheral electric lightning streaks + micro-forks (> 22 m/s ~ 80 km/h)!
    const elecIntensity = Math.min(1, Math.max(0, (speed - 22) / 60));
    const t = performance.now() * 0.016;
    if (elecIntensity > 0.03) {
      const boltCount = Math.floor(5 + elecIntensity * 13);
      const glowColor = isOnWater
        ? `rgba(56, 189, 248, ${(0.42 + elecIntensity * 0.5).toFixed(2)})`
        : tier === VELOCITY_TIERS.HYPER
        ? `rgba(0, 229, 255, ${(0.5 + elecIntensity * 0.45).toFixed(2)})`
        : tier === VELOCITY_TIERS.SUPERSONIC
        ? `rgba(255, 46, 151, ${(0.45 + elecIntensity * 0.5).toFixed(2)})`
        : tier === VELOCITY_TIERS.OVERDRIVE
        ? `rgba(255, 183, 3, ${(0.4 + elecIntensity * 0.5).toFixed(2)})`
        : `rgba(0, 229, 255, ${(0.36 + elecIntensity * 0.44).toFixed(2)})`;

      const paths = [];
      for (let i = 0; i < boltCount; i++) {
        const seed = Math.floor(t * 1.5) * 31 + i * 73;
        const ang = ((seed % 360) / 360) * Math.PI * 2;
        const rStart = maxR * (0.54 - elecIntensity * 0.14);
        const rEnd = maxR * 1.05;
        const perpX = -Math.sin(ang);
        const perpY = Math.cos(ang);
        const segs = 6;
        const pts = [];
        for (let s = 0; s <= segs; s++) {
          const frac = s / segs;
          const r = rStart + (rEnd - rStart) * frac;
          const jag = s === 0 || s === segs ? 0 : Math.sin(seed * 1.9 + s * 9.7) * (15 + elecIntensity * 28);
          pts.push([cx + Math.cos(ang) * r + perpX * jag, cy + Math.sin(ang) * r + perpY * jag]);
        }
        paths.push({ pts, ang, perpX, perpY, seed });
      }

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Pass 1: Wide colored outer plasma halo
      ctx.strokeStyle = glowColor;
      ctx.lineWidth = 4.2 + elecIntensity * 3.8;
      ctx.shadowBlur = 14;
      ctx.shadowColor = glowColor;
      ctx.beginPath();
      for (const { pts } of paths) {
        for (let s = 0; s < pts.length; s++) {
          if (s === 0) ctx.moveTo(pts[s][0], pts[s][1]);
          else ctx.lineTo(pts[s][0], pts[s][1]);
        }
      }
      ctx.stroke();

      // Pass 2: Crisp white-hot electric core + forked sub-sparks
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.55 + elecIntensity * 0.42).toFixed(2)})`;
      ctx.lineWidth = 1.4 + elecIntensity * 1.1;
      ctx.shadowBlur = 4;
      ctx.beginPath();
      for (const { pts, ang, perpX, perpY, seed } of paths) {
        for (let s = 0; s < pts.length; s++) {
          if (s === 0) ctx.moveTo(pts[s][0], pts[s][1]);
          else ctx.lineTo(pts[s][0], pts[s][1]);
        }
        // Forked micro-branch from midpoint
        const mid = pts[3];
        const forkSign = seed % 2 === 0 ? 1 : -1;
        const fx = mid[0] + (Math.cos(ang) * 32 + perpX * forkSign * 26);
        const fy = mid[1] + (Math.sin(ang) * 32 + perpY * forkSign * 26);
        ctx.moveTo(mid[0], mid[1]);
        ctx.lineTo(fx, fy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Tapered aerodynamic radial speed needles + chromatic warp streaks (> 32 m/s ~ 115 km/h)
    const intensity = Math.min(1, Math.max(0, (speed - 32) / 58));
    if (intensity <= 0.02) return;

    const count = Math.floor(32 + intensity * 64);
    const drawNeedlePass = (color, offsetAngle, widthScale) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = (1.4 + intensity * 2.4) * widthScale;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + offsetAngle + Math.sin(t + i * 1.7) * 0.025;
        const inner = maxR * (0.44 - intensity * 0.14 + ((i * 37 + Math.floor(t * 14)) % 19) * 0.013);
        const outer = maxR * 1.08;
        ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
        ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      }
      ctx.stroke();
    };

    if (intensity > 0.38) {
      const caAlpha = ((intensity - 0.38) * 0.42).toFixed(2);
      drawNeedlePass(`rgba(0, 229, 255, ${caAlpha})`, -0.008, 0.9);
      drawNeedlePass(`rgba(255, 46, 151, ${caAlpha})`, 0.008, 0.9);
    }

    const primaryColor =
      tier === VELOCITY_TIERS.HYPER
        ? `rgba(255, 255, 255, ${(0.28 + intensity * 0.46).toFixed(2)})`
        : tier === VELOCITY_TIERS.SUPERSONIC
        ? `rgba(255, 46, 151, ${(0.24 + intensity * 0.4).toFixed(2)})`
        : tier === VELOCITY_TIERS.OVERDRIVE
        ? `rgba(255, 183, 3, ${(0.2 + intensity * 0.34).toFixed(2)})`
        : `rgba(0, 229, 255, ${(0.18 + intensity * 0.28).toFixed(2)})`;

    drawNeedlePass(primaryColor, 0, 1.0);
  }

  resizeOverlay(width, height) {
    if (!this.speedLinesCanvas) return;
    this.speedLinesCanvas.width = Math.max(1, Math.floor(width));
    this.speedLinesCanvas.height = Math.max(1, Math.floor(height));
  }

  getPoolStats() {
    let activeRings = 0;
    let activeAfter = 0;
    let activeSparks = 0;
    let activeBolts = 0;
    for (const s of this.shockwaves) if (s.active) activeRings++;
    for (const a of this.afterimages) if (a.life > 0) activeAfter++;
    for (const sp of this.sparks) if (sp.active) activeSparks++;
    for (const b of this.lightningBolts) if (b.active) activeBolts++;
    return {
      shockwaves: `${activeRings}/${MAX_SHOCKWAVES}`,
      afterimages: `${activeAfter}/${MAX_AFTERIMAGES}`,
      sparks: `${activeSparks}/${MAX_SPARKS}`,
      lightning: `${activeBolts}/${MAX_LIGHTNING_BOLTS}`,
    };
  }

  dispose() {
    this.ribbonL.dispose(this.scene);
    this.ribbonR.dispose(this.scene);
    for (const b of this.lightningBolts) b.dispose(this.vfxGroup);
    this._sonicConeGeo.dispose();
    this._sonicConeMat.dispose();
    this._afterimageGeo.dispose();
    this._ringGeo.dispose();
    this._sparkGeo.dispose();
    this._skyGeo.dispose();
    this._skyMat.dispose();
    for (const a of this.afterimages) a.mat.dispose();
    for (const s of this.shockwaves) s.mat.dispose();
    for (const sp of this.sparks) sp.mat.dispose();
    this.scene.remove(this.vfxGroup);
    this.scene.remove(this.hemiLight);
    this.scene.remove(this.sunLight);
    this.scene.remove(this.sunLight.target);
    this.scene.remove(this.rimLight);
    this.scene.remove(this.runnerLight);
    this.scene.remove(this._skyMesh);
  }
}
