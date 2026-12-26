import * as THREE from 'three';
import { TIER_COLORS } from '../world/AvatarRig.js';
import { VELOCITY_TIERS } from '../sim/SpeedsterController.js';

const RIBBON_SEGMENTS = 32;
const MAX_AFTERIMAGES = 10;
const MAX_SHOCKWAVES = 20;
const MAX_SPARKS = 160;
const MAX_LIGHTNING_BOLTS = 20;
const BOLT_SEGMENTS = 9;

export const WEATHER_PRESETS = {
  'golden-noon': {
    label: 'Golden Noon',
    skyTop: 0x0c7ce8,
    skyMid: 0x60c5ff,
    skyHorizon: 0xfff3d1,
    fog: 0xdbeafe,
    fogNear: 220,
    fogFar: 820,
    sunColor: 0xfff8e7,
    sunIntensity: 2.35,
    hemiSky: 0xbae6fd,
    hemiGround: 0xfde68a,
    hemiIntensity: 0.92,
    rimColor: 0x38bdf8,
  },
  'solar-dawn': {
    label: 'Solar Dawn',
    skyTop: 0x0369a1,
    skyMid: 0x38bdf8,
    skyHorizon: 0xfdba74,
    fog: 0xffedd5,
    fogNear: 200,
    fogFar: 740,
    sunColor: 0xffd199,
    sunIntensity: 2.25,
    hemiSky: 0x7dd3fc,
    hemiGround: 0xfca5a5,
    hemiIntensity: 0.9,
    rimColor: 0xfb923c,
  },
  'amber-dusk': {
    label: 'Amber Dusk',
    skyTop: 0x172554,
    skyMid: 0x3b82f6,
    skyHorizon: 0xfb7185,
    fog: 0xfecdd3,
    fogNear: 190,
    fogFar: 700,
    sunColor: 0xffb703,
    sunIntensity: 2.1,
    hemiSky: 0x93c5fd,
    hemiGround: 0xfb923c,
    hemiIntensity: 0.85,
    rimColor: 0xff2e97,
  },
  'neon-overcast': {
    label: 'Solar Overcast',
    skyTop: 0x475569,
    skyMid: 0x94a3b8,
    skyHorizon: 0xe2e8f0,
    fog: 0xcbd5e1,
    fogNear: 185,
    fogFar: 680,
    sunColor: 0xe0f2fe,
    sunIntensity: 1.85,
    hemiSky: 0xe2e8f0,
    hemiGround: 0x94a3b8,
    hemiIntensity: 1.02,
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
      uSkyTop: { value: new THREE.Color(0x0c7ce8) },
      uSkyMid: { value: new THREE.Color(0x60c5ff) },
      uSkyHorizon: { value: new THREE.Color(0xfff3d1) },
      uSunColor: { value: new THREE.Color(0xfff8e7) },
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
          vec3 cloudCol = mix(vec3(1.0, 0.98, 0.95), uSunColor, 0.35);
          col = mix(col, cloudCol, cloudMask * 0.62);
        }

        // Mie solar corona + crisp glowing sun disc
        float sunDot = max(0.0, dot(d, normalize(uSunDir)));
        col += uSunColor * pow(sunDot, 10.0) * 0.34;
        col += uSunColor * pow(sunDot, 96.0) * 0.75;
        col += vec3(1.0, 0.99, 0.94) * smoothstep(0.9965, 0.9988, sunDot) * 2.2;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

class PooledRibbon {
  constructor(scene) {
    this.points = Array.from({ length: RIBBON_SEGMENTS }, () => new THREE.Vector3());
    this.positions = new Float32Array(RIBBON_SEGMENTS * 2 * 3);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const indices = [];
    for (let i = 0; i < RIBBON_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.geometry.setIndex(indices);

    this.material = new THREE.MeshBasicMaterial({
      color: TIER_COLORS.CRUISE,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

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
    this._rebuildGeometry(0);
  }

  push(anchor, speed, tierColor) {
    if (!this._initialized) {
      this.reset(anchor);
      return;
    }
    for (let i = RIBBON_SEGMENTS - 1; i > 0; i--) {
      this.points[i].copy(this.points[i - 1]);
    }
    this.points[0].copy(anchor);
    this.material.color.setHex(tierColor);
    this.material.opacity = Math.min(0.96, Math.max(0.0, (speed - 6) / 22));
    this._rebuildGeometry(Math.min(0.36, 0.065 + speed * 0.0052));
  }

  _rebuildGeometry(baseHalfWidth) {
    const pos = this.positions;
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      const p = this.points[i];
      const taper = 1 - i / (RIBBON_SEGMENTS - 1);
      const hw = baseHalfWidth * taper;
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
 * Pooled 3D jagged speedster lightning streak (zero runtime allocations).
 * Crackles behind shoulders/boots/limbs and snaps arcs onto nearby ground/water/walls!
 */
class PooledLightningBolt {
  constructor(group) {
    this.positions = new Float32Array(BOLT_SEGMENTS * 3);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({
      color: TIER_COLORS.CRUISE,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.line = new THREE.Line(this.geometry, this.material);
    this.line.visible = false;
    this.line.frustumCulled = false;
    group.add(this.line);

    this.active = false;
    this.life = 0;
    this.maxLife = 0.12;
    this.start = new THREE.Vector3();
    this.end = new THREE.Vector3();
    this.jitter = 0.45;
  }

  spawn(startVec, endVec, colorHex, duration = 0.11, jitter = 0.48) {
    this.active = true;
    this.life = duration;
    this.maxLife = duration;
    this.start.copy(startVec);
    this.end.copy(endVec);
    this.jitter = jitter;
    this.material.color.setHex(colorHex);
    this.material.opacity = 1.0;
    this._rebuildJaggedPath();
    this.line.visible = true;
  }

  _rebuildJaggedPath() {
    const pos = this.positions;
    for (let i = 0; i < BOLT_SEGMENTS; i++) {
      const t = i / (BOLT_SEGMENTS - 1);
      const envelope = Math.sin(t * Math.PI); // 0 at ends, max in middle
      const j = this.jitter * envelope;
      const x = this.start.x + (this.end.x - this.start.x) * t + (Math.random() - 0.5) * 2 * j;
      const y = this.start.y + (this.end.y - this.start.y) * t + (Math.random() - 0.5) * 2 * j;
      const z = this.start.z + (this.end.z - this.start.z) * t + (Math.random() - 0.5) * 2 * j;
      const idx = i * 3;
      pos[idx] = x;
      pos[idx + 1] = y;
      pos[idx + 2] = z;
    }
    this.geometry.attributes.position.needsUpdate = true;
  }

  update(dt) {
    if (!this.active) return;
    this.life -= dt;
    if (this.life <= 0) {
      this.active = false;
      this.line.visible = false;
      return;
    }
    // Re-crackle mid-life for authentic electric flicker!
    if (Math.random() < 0.45) {
      this._rebuildJaggedPath();
    }
    this.material.opacity = Math.pow(this.life / this.maxLife, 0.75);
  }

  dispose(group) {
    group.remove(this.line);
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

    // 1. Upgraded Multi-Light Rig & Custom GLSL Atmospheric Sky Dome
    this.hemiLight = new THREE.HemisphereLight(0xbae6fd, 0xfde68a, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff8e7, 2.35);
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

    // Cool Solar-Cyber Rim Backlight for architectural & bridge silhouette definition
    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.62);
    this.rimLight.position.set(-70, 55, 85);
    this.scene.add(this.rimLight);

    // Dynamic Speedster Electric Aura Light casting real tier-colored light onto roads/water/walls!
    this.runnerLight = new THREE.PointLight(TIER_COLORS.CRUISE, 1.2, 24, 1.5);
    this.scene.add(this.runnerLight);

    this._skyGeo = new THREE.SphereGeometry(960, 28, 18);
    this._skyMat = createSkyDomeMaterial();
    this._skyMesh = new THREE.Mesh(this._skyGeo, this._skyMat);
    this.scene.add(this._skyMesh);

    // 2. Twin velocity-tiered shoulder ribbons
    this.ribbonL = new PooledRibbon(this.scene);
    this.ribbonR = new PooledRibbon(this.scene);
    this._anchorL = new THREE.Vector3();
    this._anchorR = new THREE.Vector3();

    // 3. Pooled 3D crackling speedster lightning streaks!
    this.lightningBolts = Array.from({ length: MAX_LIGHTNING_BOLTS }, () => new PooledLightningBolt(this.vfxGroup));
    this._boltCursor = 0;
    this._boltSpawnTimer = 0;
    this._tmpStart = new THREE.Vector3();
    this._tmpEnd = new THREE.Vector3();

    // 4. Supersonic / Hyper speed-cone aura around runner
    this._sonicConeGeo = new THREE.ConeGeometry(1.55, 3.1, 18, 1, true);
    this._sonicConeGeo.rotateX(Math.PI / 2);
    this._sonicConeMat = new THREE.MeshBasicMaterial({
      color: 0xff2e97,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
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

    // 6. Pooled shockwave & water-ripple rings
    this._ringGeo = new THREE.RingGeometry(0.72, 1.0, 24);
    this._ringGeo.rotateX(-Math.PI / 2);
    this.shockwaves = [];
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: TIER_COLORS.CRUISE,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this._ringGeo, mat);
      mesh.visible = false;
      this.vfxGroup.add(mesh);
      this.shockwaves.push({ mesh, mat, active: false, life: 0, maxLife: 0.45, maxScale: 6 });
    }
    this._ringCursor = 0;

    // 7. Pooled kinetic sparks & hydro-spray droplets
    this._sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.42);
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
      b.line.visible = false;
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

  triggerScreenFlash(hex = 0x00e5ff, strength = 0.28) {
    const r = (hex >> 16) & 255;
    const g = (hex >> 8) & 255;
    const b = hex & 255;
    this._screenFlashColor = `rgba(${r}, ${g}, ${b}, `;
    this._screenFlash = Math.max(this._screenFlash, strength);
  }

  spawnShockwave(pos, colorHex = TIER_COLORS.CRUISE, maxScale = 6.5, duration = 0.42) {
    const sw = this.shockwaves[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % MAX_SHOCKWAVES;
    sw.active = true;
    sw.life = duration;
    sw.maxLife = duration;
    sw.maxScale = maxScale;
    sw.mat.color.setHex(colorHex);
    sw.mat.opacity = 0.92;
    sw.mesh.position.set(pos.x, pos.y + 0.14, pos.z);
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
      const mag = (0.4 + Math.random() * 0.8) * speed;
      sp.vx = Math.cos(ang) * mag;
      sp.vy = upBias * (0.45 + Math.random() * 0.9);
      sp.vz = Math.sin(ang) * mag;
      sp.mesh.rotation.set(Math.random() * 3, ang, 0);
      sp.mesh.scale.setScalar(0.75 + Math.random() * 0.75);
      sp.mesh.visible = true;
    }
  }

  spawnWaterSplash(pos, heavy = true) {
    this.spawnShockwave(pos, 0x38bdf8, heavy ? 11.0 : 5.8, heavy ? 0.55 : 0.34);
    this.spawnShockwave(pos, 0xe0f2fe, heavy ? 7.5 : 3.8, heavy ? 0.42 : 0.26);
    this.spawnSparkBurst(pos, 0xe0f2fe, heavy ? 22 : 9, heavy ? 10 : 7, heavy ? 9.5 : 5.5);
    this.spawnSparkBurst(pos, 0x38bdf8, heavy ? 14 : 6, heavy ? 8 : 5, heavy ? 7.5 : 4.0);
  }

  spawnLightningStreak(startVec, endVec, colorHex, duration = 0.12, jitter = 0.5) {
    const bolt = this.lightningBolts[this._boltCursor];
    this._boltCursor = (this._boltCursor + 1) % MAX_LIGHTNING_BOLTS;
    bolt.spawn(startVec, endVec, colorHex, duration, jitter);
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

    // Dynamic electric speedster aura point light illuminating surrounding street/water/walls
    this.runnerLight.position.set(controller.pos.x, controller.pos.y + 1.4, controller.pos.z);
    this.runnerLight.color.setHex(controller.isOnWater ? 0x38bdf8 : tierColor);
    const flicker = activeSpd > 20 ? 0.85 + Math.random() * 0.35 : 1.0;
    this.runnerLight.intensity = (0.7 + Math.min(3.8, activeSpd * 0.045) + (controller.isBoosting ? 1.2 : 0)) * flicker;

    // 1. Twin shoulder ribbons
    avatarRig.getRibbonAnchors(this._anchorL, this._anchorR);
    this.ribbonL.push(this._anchorL, activeSpd, tierColor);
    this.ribbonR.push(this._anchorR, activeSpd, tierColor);

    // 2. 3D CRACKLING SPEEDSTER LIGHTNING STREAKS while running!
    if (activeSpd > 14 && !controller.isSinking) {
      this._boltSpawnTimer -= dt;
      const tierRate =
        controller.tier === VELOCITY_TIERS.HYPER
          ? 0.016
          : controller.tier === VELOCITY_TIERS.SUPERSONIC
          ? 0.024
          : controller.tier === VELOCITY_TIERS.OVERDRIVE
          ? 0.036
          : 0.055;
      if (this._boltSpawnTimer <= 0) {
        this._boltSpawnTimer = tierRate;
        const fwdX = Math.sin(controller.yaw);
        const fwdZ = Math.cos(controller.yaw);
        const rightX = Math.cos(controller.yaw);
        const rightZ = -Math.sin(controller.yaw);

        const burstCount =
          controller.tier === VELOCITY_TIERS.HYPER
            ? 3
            : controller.tier === VELOCITY_TIERS.SUPERSONIC || Math.abs(controller.bankAngle) > 0.24
            ? 2
            : 1;

        for (let b = 0; b < burstCount; b++) {
          const side = Math.random() < 0.5 ? -1 : 1;
          const trailLen = Math.min(11.5, 2.4 + activeSpd * 0.11);
          const boltCol =
            b === 0 && controller.tier === VELOCITY_TIERS.HYPER
              ? 0x00e5ff
              : Math.random() < 0.28
              ? 0xffffff
              : tierColor;

          if (controller.isWallClimbing && controller.wallNormal) {
            // Vertical wall-climb lightning arcs snapping down the skyscraper face!
            this._tmpStart.set(
              controller.pos.x + (Math.random() - 0.5) * 0.9,
              controller.pos.y + 0.5 + Math.random() * 1.0,
              controller.pos.z + (Math.random() - 0.5) * 0.9
            );
            this._tmpEnd.set(
              this._tmpStart.x + (Math.random() - 0.5) * 1.8,
              this._tmpStart.y - trailLen * 0.75,
              this._tmpStart.z + (Math.random() - 0.5) * 1.8
            );
            this.spawnLightningStreak(this._tmpStart, this._tmpEnd, boltCol, 0.12, 0.58);
          } else if (Math.random() < 0.35 && controller.isGrounded) {
            // Ground/water surface-snap electric arc from boots outward onto street/lake!
            this._tmpStart.set(
              controller.pos.x + rightX * side * 0.3,
              controller.pos.y + 0.35 + Math.random() * 0.85,
              controller.pos.z + rightZ * side * 0.3
            );
            const lateralReach = (1.6 + Math.random() * 2.4) * side;
            this._tmpEnd.set(
              controller.pos.x - fwdX * (1.8 + Math.random() * 2.8) + rightX * lateralReach,
              controller.pos.y + 0.08,
              controller.pos.z - fwdZ * (1.8 + Math.random() * 2.8) + rightZ * lateralReach
            );
            this.spawnLightningStreak(
              this._tmpStart,
              this._tmpEnd,
              controller.isOnWater ? 0x38bdf8 : boltCol,
              0.11,
              0.52
            );
          } else {
            // Trailing high-voltage speedster lightning streak ripping back from shoulders/limbs!
            const hOff = 0.35 + Math.random() * 1.25;
            const wOff = side * (0.28 + Math.random() * 0.45);
            this._tmpStart.set(
              controller.pos.x + rightX * wOff,
              controller.pos.y + hOff,
              controller.pos.z + rightZ * wOff
            );
            this._tmpEnd.set(
              this._tmpStart.x - fwdX * trailLen + rightX * (Math.random() - 0.5) * 2.1,
              Math.max(controller.pos.y + 0.15, this._tmpStart.y + (Math.random() - 0.5) * 1.1),
              this._tmpStart.z - fwdZ * trailLen + rightZ * (Math.random() - 0.5) * 2.1
            );
            this.spawnLightningStreak(this._tmpStart, this._tmpEnd, boltCol, 0.13, 0.44 + activeSpd * 0.005);
          }
        }
      }
    }
    for (let i = 0; i < this.lightningBolts.length; i++) {
      this.lightningBolts[i].update(dt);
    }

    // 3. Water-running continuous hydro-spray rooster tail & expanding wake rings!
    if (controller.isOnWater && activeSpd > 16) {
      this._waterWakeTimer -= dt;
      if (this._waterWakeTimer <= 0) {
        this._waterWakeTimer = 0.038;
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
            6.5,
            5.8
          );
        }
        if (Math.random() < 0.42) {
          this.spawnShockwave(controller.pos, 0x7dd3fc, 4.4, 0.34);
        }
      }
    }

    // 4. Supersonic / Hyper speed-cone halo
    if (controller.tier === VELOCITY_TIERS.SUPERSONIC || controller.tier === VELOCITY_TIERS.HYPER) {
      this._sonicCone.visible = true;
      this._sonicConeMat.color.setHex(controller.tier === VELOCITY_TIERS.HYPER ? 0xffffff : 0xff2e97);
      this._sonicCone.position.set(
        controller.pos.x + Math.sin(controller.yaw) * 0.35,
        controller.pos.y + 1.0,
        controller.pos.z + Math.cos(controller.yaw) * 0.35
      );
      this._sonicCone.rotation.y = controller.yaw;
      this._sonicCone.rotation.x = controller.isWallClimbing ? -Math.PI * 0.5 : 0;
      const baseOp = controller.tier === VELOCITY_TIERS.HYPER ? 0.36 : 0.25;
      this._sonicConeMat.opacity = baseOp + Math.sin(performance.now() * 0.028) * 0.08;
    } else {
      this._sonicCone.visible = false;
    }

    // 5. Continuous friction sparks during slides, sharp carving turns, lateral wall-runs, or 90° climbs
    if (
      (controller.isSliding && controller.isGrounded && activeSpd > 14) ||
      (controller.isGrounded && !controller.isOnWater && Math.abs(controller.bankAngle) > 0.36 && activeSpd > 30) ||
      controller.isWallRunning ||
      controller.isWallClimbing
    ) {
      this._slideSparkTimer -= dt;
      if (this._slideSparkTimer <= 0) {
        this._slideSparkTimer = controller.isWallClimbing ? 0.03 : 0.042;
        this.spawnSparkBurst(
          {
            x: controller.pos.x,
            y: controller.pos.y + (controller.isWallClimbing ? 0.3 : controller.isWallRunning ? 0.9 : 0.12),
            z: controller.pos.z,
          },
          controller.isWallClimbing ? 0x00e5ff : controller.isWallRunning ? 0xff2e97 : tierColor,
          controller.isWallClimbing ? 3 : 2,
          7.0,
          controller.isWallClimbing ? -4.5 : 3.5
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
      else a.mat.opacity = (a.life / a.maxLife) * 0.48;
    }

    // 7. Shockwave & ripple rings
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
        s.mat.opacity = (1 - p) * 0.88;
      }
    }

    // 8. Kinetic spark & hydro-spray particles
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
        sp.mat.opacity = (sp.life / sp.maxLife) * 0.95;
      }
    }

    // 9. Real peripheral radial motion blur when moving super fast (> 42 m/s ~ 150 km/h)
    this._updatePeripheralMotionBlur(activeSpd, controller.isBoosting);

    // 10. Decay screen flash & draw radial speed warp + peripheral electric lightning streaks!
    if (this._screenFlash > 0.005) {
      this._screenFlash = Math.max(0, this._screenFlash - dt * 1.45);
    }
    this._drawSpeedOverlay(activeSpd, controller.tier, controller.isOnWater);
  }

  _updatePeripheralMotionBlur(speed, isBoosting) {
    if (!this.speedBlurOverlay) return;
    const norm = Math.min(1, Math.max(0, (speed - 42) / 56));
    const boostAdd = isBoosting && speed > 36 ? 1.4 : 0;
    const blurPx = norm > 0.02 || boostAdd > 0 ? Number((norm * norm * 8.5 + boostAdd).toFixed(1)) : 0;
    if (blurPx !== this._lastBlurPx) {
      this._lastBlurPx = blurPx;
      if (blurPx <= 0.1) {
        this.speedBlurOverlay.style.opacity = '0';
        this.speedBlurOverlay.style.backdropFilter = 'none';
        this.speedBlurOverlay.style.webkitBackdropFilter = 'none';
      } else {
        this.speedBlurOverlay.style.opacity = String(Math.min(1, 0.35 + norm * 0.65).toFixed(2));
        const val = `blur(${blurPx}px) saturate(${(1 + norm * 0.45).toFixed(2)})`;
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
      const grad = ctx.createRadialGradient(cx, cy, maxR * 0.4, cx, cy, maxR);
      grad.addColorStop(0, `${this._screenFlashColor}0)`);
      grad.addColorStop(1, `${this._screenFlashColor}${this._screenFlash.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Peripheral electric lightning streaks kick in early (> 28 m/s ~ 100 km/h) and intensify at Hyper!
    const elecIntensity = Math.min(1, Math.max(0, (speed - 28) / 56));
    const t = performance.now() * 0.015;
    if (elecIntensity > 0.04) {
      const boltCount = Math.floor(4 + elecIntensity * 12);
      const boltColor =
        isOnWater
          ? `rgba(125, 211, 252, ${(0.35 + elecIntensity * 0.55).toFixed(2)})`
          : tier === VELOCITY_TIERS.HYPER
          ? `rgba(224, 242, 254, ${(0.45 + elecIntensity * 0.5).toFixed(2)})`
          : tier === VELOCITY_TIERS.SUPERSONIC
          ? `rgba(255, 110, 199, ${(0.38 + elecIntensity * 0.52).toFixed(2)})`
          : tier === VELOCITY_TIERS.OVERDRIVE
          ? `rgba(255, 210, 63, ${(0.35 + elecIntensity * 0.5).toFixed(2)})`
          : `rgba(0, 229, 255, ${(0.3 + elecIntensity * 0.45).toFixed(2)})`;

      ctx.save();
      ctx.strokeStyle = boltColor;
      ctx.lineWidth = 1.6 + elecIntensity * 2.0;
      ctx.shadowBlur = 10;
      ctx.shadowColor = boltColor;
      ctx.beginPath();
      for (let i = 0; i < boltCount; i++) {
        const seed = Math.floor(t * 1.4) * 31 + i * 73;
        const ang = ((seed % 360) / 360) * Math.PI * 2;
        const rStart = maxR * (0.58 - elecIntensity * 0.12);
        const rEnd = maxR * 1.04;
        const perpX = -Math.sin(ang);
        const perpY = Math.cos(ang);
        const segs = 5;
        for (let s = 0; s <= segs; s++) {
          const frac = s / segs;
          const r = rStart + (rEnd - rStart) * frac;
          const jag = s === 0 || s === segs ? 0 : Math.sin(seed * 1.7 + s * 9.3) * (14 + elecIntensity * 26);
          const px = cx + Math.cos(ang) * r + perpX * jag;
          const py = cy + Math.sin(ang) * r + perpY * jag;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Radial speed lines + chromatic warp streaks kick in above 38 m/s (~136 km/h)
    const intensity = Math.min(1, Math.max(0, (speed - 38) / 54));
    if (intensity <= 0.02) return;

    if (intensity > 0.25) {
      const tunnelAlpha = (intensity - 0.25) * 0.26;
      const tunnelGrad = ctx.createRadialGradient(cx, cy, maxR * 0.38, cx, cy, maxR);
      tunnelGrad.addColorStop(0, 'rgba(0, 229, 255, 0)');
      tunnelGrad.addColorStop(
        1,
        tier === VELOCITY_TIERS.HYPER
          ? `rgba(255, 255, 255, ${tunnelAlpha.toFixed(3)})`
          : tier === VELOCITY_TIERS.SUPERSONIC
          ? `rgba(255, 46, 151, ${tunnelAlpha.toFixed(3)})`
          : `rgba(0, 229, 255, ${tunnelAlpha.toFixed(3)})`
      );
      ctx.fillStyle = tunnelGrad;
      ctx.fillRect(0, 0, w, h);
    }

    const count = Math.floor(28 + intensity * 56);
    const drawStreakPass = (color, offsetAngle, widthScale) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = (1.5 + intensity * 2.5) * widthScale;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + offsetAngle + Math.sin(t + i * 1.7) * 0.03;
        const inner = maxR * (0.48 - intensity * 0.14 + ((i * 37 + Math.floor(t * 14)) % 19) * 0.013);
        const outer = maxR * 1.08;
        ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
        ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      }
      ctx.stroke();
    };

    if (intensity > 0.42) {
      const caAlpha = ((intensity - 0.42) * 0.44).toFixed(2);
      drawStreakPass(`rgba(0, 229, 255, ${caAlpha})`, -0.008, 0.9);
      drawStreakPass(`rgba(255, 46, 151, ${caAlpha})`, 0.008, 0.9);
    }

    const primaryColor =
      tier === VELOCITY_TIERS.HYPER
        ? `rgba(255, 255, 255, ${(0.3 + intensity * 0.5).toFixed(2)})`
        : tier === VELOCITY_TIERS.SUPERSONIC
        ? `rgba(255, 46, 151, ${(0.26 + intensity * 0.44).toFixed(2)})`
        : tier === VELOCITY_TIERS.OVERDRIVE
        ? `rgba(255, 183, 3, ${(0.22 + intensity * 0.36).toFixed(2)})`
        : `rgba(0, 229, 255, ${(0.2 + intensity * 0.3).toFixed(2)})`;

    drawStreakPass(primaryColor, 0, 1.0);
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
