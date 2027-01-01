import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  SphereGeometry,
  Vector3,
} from 'three';
import { TIER_COLORS } from '../world/AvatarRig.js';
import { VELOCITY_TIERS } from '../sim/SpeedsterController.js';
import {
  WEATHER_PRESETS,
  createSkyDomeMaterial,
  createElectricTrailMaterial,
  createLightningBoltMaterial,
  createShockwaveMaterial,
  createMachConeMaterial,
} from './Shaders.js';

export { WEATHER_PRESETS };

const RIBBON_SEGMENTS = 44;
const MAX_AFTERIMAGES = 10;
const MAX_SHOCKWAVES = 20;
const MAX_SPARKS = 180;
const MAX_LIGHTNING_BOLTS = 6;
const BOLT_SEGMENTS = 10;

class PooledRibbon {
  constructor(scene, { phaseOffset = 0, freqScale = 1.0, widthScale = 1.0, opacityScale = 1.0 } = {}) {
    this.points = Array.from({ length: RIBBON_SEGMENTS }, () => new Vector3());
    this.positions = new Float32Array(RIBBON_SEGMENTS * 2 * 3);
    this.widthScale = widthScale;
    this.opacityScale = opacityScale;
    this._tan = new Vector3();
    this._view = new Vector3();
    this._side = new Vector3(0, 1, 0);

    const uvs = new Float32Array(RIBBON_SEGMENTS * 2 * 2);
    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      const u = i / (RIBBON_SEGMENTS - 1);
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
    }

    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new BufferAttribute(uvs, 2));

    const indices = [];
    for (let i = 0; i < RIBBON_SEGMENTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.geometry.setIndex(indices);

    this.material = createElectricTrailMaterial({ phaseOffset, freqScale });
    this.mesh = new Mesh(this.geometry, this.material);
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
    this.material.uniforms.uSpeedNorm.value = 0;
    this._rebuildGeometry(0, null);
  }

  push(anchor, speed, tierColor, timeSec, camPos = null) {
    if (!this._initialized) {
      this.reset(anchor);
      return;
    }
    for (let i = RIBBON_SEGMENTS - 1; i > 0; i--) {
      this.points[i].copy(this.points[i - 1]);
    }
    this.points[0].copy(anchor);
    const speedNorm = Math.min(1.0, Math.max(0.0, (speed - 8) / 72));
    this.material.uniforms.uColor.value.setHex(tierColor);
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uSpeedNorm.value = speedNorm;
    this.material.uniforms.uOpacity.value = Math.min(0.62, Math.max(0.0, (speed - 6) / 24)) * this.opacityScale;
    const baseHalfW = Math.min(0.22, 0.06 + speed * 0.0022) * this.widthScale;
    this._rebuildGeometry(baseHalfW, camPos);
  }

  _rebuildGeometry(baseHalfWidth, camPos) {
    const pos = this.positions;
    const tan = this._tan;
    const view = this._view;
    const side = this._side;

    for (let i = 0; i < RIBBON_SEGMENTS; i++) {
      const p = this.points[i];
      const taper = 1 - i / (RIBBON_SEGMENTS - 1);
      let hw = baseHalfWidth * (0.24 + 0.76 * taper);

      if (camPos && baseHalfWidth > 0.001) {
        view.subVectors(camPos, p);
        const distToCam = view.length();
        // Smoothly taper width to 0 before any trailing segment approaches the camera near plane!
        const nearFade = Math.max(0, Math.min(1, (distToCam - 2.1) / 2.4));
        hw *= nearFade;

        const prev = i > 0 ? this.points[i - 1] : p;
        const next = i < RIBBON_SEGMENTS - 1 ? this.points[i + 1] : p;
        tan.subVectors(prev, next);
        if (tan.lengthSq() > 1e-6 && distToCam > 1e-4) {
          side.crossVectors(tan, view);
          if (side.lengthSq() > 1e-6) {
            side.normalize();
          } else {
            side.set(0, 1, 0);
          }
        } else {
          side.set(0, 1, 0);
        }
      } else {
        side.set(0, 1, 0);
      }

      const sx = side.x * hw;
      const sy = side.y * hw;
      const sz = side.z * hw;
      const idx = i * 6;
      pos[idx] = p.x + sx;
      pos[idx + 1] = p.y + sy;
      pos[idx + 2] = p.z + sz;
      pos[idx + 3] = p.x - sx;
      pos[idx + 4] = p.y - sy;
      pos[idx + 5] = p.z - sz;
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

    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);

    this.material = createLightningBoltMaterial();
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    group.add(this.mesh);

    this.active = false;
    this.life = 0;
    this.maxLife = 0.13;
    this.start = new Vector3();
    this.end = new Vector3();
    this.jitter = 0.45;
    this.halfWidth = 0.14;
    this._spine = Array.from({ length: BOLT_SEGMENTS }, () => new Vector3());
    this._tmpDir = new Vector3();
    this._tmpToCam = new Vector3();
    this._tmpSide = new Vector3();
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

    this.vfxGroup = new Group();
    this.scene.add(this.vfxGroup);

    // 1. Balanced Multi-Light Rig & Custom GLSL Atmospheric Sky Dome
    this.hemiLight = new HemisphereLight(0x9fd4f5, 0xd6c396, 0.68);
    this.scene.add(this.hemiLight);

    this.sunLight = new DirectionalLight(0xfff5e0, 1.52);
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

    // Balanced architectural cool rim light so obsidian hero & glass towers pop in shadow
    this.rimLight = new DirectionalLight(0x38bdf8, 0.54);
    this.rimLight.position.set(-70, 58, 85);
    this.scene.add(this.rimLight);

    // Dynamic under-boot electric-blue bounce light (illuminates streets, walls & water beneath the hero)
    this.runnerLight = new PointLight(TIER_COLORS.CRUISE, 0.95, 18, 1.65);
    this.scene.add(this.runnerLight);

    this._skyGeo = new SphereGeometry(960, 28, 18);
    this._skyMat = createSkyDomeMaterial();
    this._skyMesh = new Mesh(this._skyGeo, this._skyMat);
    this.scene.add(this._skyMesh);

    // 2. Quad GLSL flowing electric trails (sleek twin shoulder streams + whip-thin boot streams)
    this.ribbonL = new PooledRibbon(this.scene, { phaseOffset: 0.0, freqScale: 1.0, widthScale: 0.78, opacityScale: 0.92 });
    this.ribbonR = new PooledRibbon(this.scene, { phaseOffset: 2.35, freqScale: 1.08, widthScale: 0.78, opacityScale: 0.92 });
    this.ribbonFootL = new PooledRibbon(this.scene, { phaseOffset: 1.15, freqScale: 1.32, widthScale: 0.45, opacityScale: 0.75 });
    this.ribbonFootR = new PooledRibbon(this.scene, { phaseOffset: 3.9, freqScale: 1.38, widthScale: 0.45, opacityScale: 0.75 });
    this._anchorL = new Vector3();
    this._anchorR = new Vector3();
    this._anchorFootL = new Vector3();
    this._anchorFootR = new Vector3();

    // 3. Pooled Volumetric 3D glowing speedster lightning ribbons!
    this.lightningBolts = Array.from({ length: MAX_LIGHTNING_BOLTS }, () => new PooledLightningBolt(this.vfxGroup));
    this._boltCursor = 0;
    this._boltSpawnTimer = 0;
    this._tmpStart = new Vector3();
    this._tmpEnd = new Vector3();

    // 4. Custom GLSL Swirling Supersonic / Hyper Mach Vapor Cone
    this._sonicConeGeo = new ConeGeometry(1.65, 3.4, 22, 1, true);
    this._sonicConeGeo.rotateX(Math.PI / 2);
    this._sonicConeMat = createMachConeMaterial();
    this._sonicCone = new Mesh(this._sonicConeGeo, this._sonicConeMat);
    this._sonicCone.visible = false;
    this.vfxGroup.add(this._sonicCone);

    // 5. Overdrive / Supersonic afterimage ghost pool
    this._afterimageGeo = new CapsuleGeometry(0.32, 1.05, 4, 8);
    this.afterimages = [];
    for (let i = 0; i < MAX_AFTERIMAGES; i++) {
      const mat = new MeshBasicMaterial({
        color: TIER_COLORS.OVERDRIVE,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: AdditiveBlending,
      });
      const mesh = new Mesh(this._afterimageGeo, mat);
      mesh.visible = false;
      this.vfxGroup.add(mesh);
      this.afterimages.push({ mesh, mat, life: 0, maxLife: 0.3 });
    }
    this._afterimageCursor = 0;
    this._afterimageTimer = 0;

    // 6. Pooled GLSL feathered shockwave & water-ripple rings
    this._ringGeo = new PlaneGeometry(2.0, 2.0);
    this._ringGeo.rotateX(-Math.PI / 2);
    this.shockwaves = [];
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = createShockwaveMaterial();
      const mesh = new Mesh(this._ringGeo, mat);
      mesh.visible = false;
      this.vfxGroup.add(mesh);
      this.shockwaves.push({ mesh, mat, active: false, life: 0, maxLife: 0.45, maxScale: 6 });
    }
    this._ringCursor = 0;

    // 7. Pooled velocity-aligned kinetic sparks & hydro-spray needles
    this._sparkGeo = new BoxGeometry(0.09, 0.09, 0.68);
    this.sparks = [];
    for (let i = 0; i < MAX_SPARKS; i++) {
      const mat = new MeshBasicMaterial({
        color: TIER_COLORS.CRUISE,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: AdditiveBlending,
      });
      const mesh = new Mesh(this._sparkGeo, mat);
      mesh.visible = false;
      this.vfxGroup.add(mesh);
      this.sparks.push({ mesh, mat, active: false, life: 0, maxLife: 0.35, vx: 0, vy: 0, vz: 0 });
    }
    this._sparkCursor = 0;
    this._sparkLookTarget = new Vector3();
    this._slideSparkTimer = 0;
    this._waterWakeTimer = 0;
    this._screenFlash = 0;
    this._screenFlashColor = 'rgba(0, 200, 255, ';

    this.currentWeather = 'golden-noon';
    this.applyWeather('golden-noon');
  }

  applyWeather(presetId) {
    const resolvedId = presetId === 'cyber-dusk' ? 'amber-dusk' : presetId;
    const p = WEATHER_PRESETS[resolvedId] || WEATHER_PRESETS['golden-noon'];
    this.currentWeather = resolvedId in WEATHER_PRESETS ? resolvedId : 'golden-noon';
    this.scene.background = new Color(p.skyHorizon);
    this.scene.fog = new Fog(p.fog, p.fogNear, p.fogFar);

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
    this.rimLight.intensity = p.rimIntensity ?? 0.54;
    return p;
  }

  resetTrails(avatarRig) {
    avatarRig.getTrailAnchors(this._anchorL, this._anchorR, this._anchorFootL, this._anchorFootR);
    this.ribbonL.reset(this._anchorL);
    this.ribbonR.reset(this._anchorR);
    this.ribbonFootL.reset(this._anchorFootL);
    this.ribbonFootR.reset(this._anchorFootR);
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

  triggerScreenFlash(hex = 0x00c8ff, strength = 0.24) {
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

    // Electric-blue under-boot ground/wall bounce light paired with AvatarRig.heroLight
    this.runnerLight.position.set(controller.pos.x, controller.pos.y + 0.42, controller.pos.z);
    this.runnerLight.color.setHex(controller.isOnWater ? 0x38bdf8 : 0x00b4ff);
    const flicker = activeSpd > 16 ? 0.9 + Math.sin(this._elapsedSec * 34) * 0.1 : 1.0;
    this.runnerLight.intensity =
      (0.75 + Math.min(1.65, activeSpd * 0.022) + (controller.isBoosting ? 0.65 : 0)) * flicker;

    // 1. Quad GLSL camera-facing electric trails (shoulders + boots)
    const camPos = camera ? camera.position : null;
    const trailColor = controller.isOnWater ? 0x38bdf8 : tierColor;
    avatarRig.getTrailAnchors(this._anchorL, this._anchorR, this._anchorFootL, this._anchorFootR);
    this.ribbonL.push(this._anchorL, activeSpd, trailColor, this._elapsedSec, camPos);
    this.ribbonR.push(this._anchorR, activeSpd, trailColor, this._elapsedSec, camPos);
    this.ribbonFootL.push(this._anchorFootL, activeSpd, trailColor, this._elapsedSec, camPos);
    this.ribbonFootR.push(this._anchorFootR, activeSpd, trailColor, this._elapsedSec, camPos);

    // 2. Crisp hero electric-blue lightning micro-arcs along boots/shoulders at Cruise+ speeds
    if ((activeSpd > 22 || controller.isBoosting) && !controller.isSinking) {
      this._boltSpawnTimer -= dt;
      const tierRate =
        controller.tier === VELOCITY_TIERS.HYPER
          ? 0.13
          : controller.tier === VELOCITY_TIERS.SUPERSONIC
          ? 0.17
          : controller.tier === VELOCITY_TIERS.OVERDRIVE
          ? 0.22
          : 0.28;
      if (this._boltSpawnTimer <= 0) {
        this._boltSpawnTimer = tierRate;
        const fwdX = Math.sin(controller.yaw);
        const fwdZ = Math.cos(controller.yaw);
        const rightX = Math.cos(controller.yaw);
        const rightZ = -Math.sin(controller.yaw);
        const side = Math.random() < 0.5 ? -1 : 1;
        const trailLen = Math.min(5.0, 1.8 + activeSpd * 0.044);
        const boltWidth = controller.tier === VELOCITY_TIERS.HYPER ? 0.088 : 0.068;

        if (controller.isWallClimbing && controller.wallNormal) {
          this._tmpStart.set(
            controller.pos.x + rightX * side * 0.28,
            controller.pos.y + 0.65,
            controller.pos.z + rightZ * side * 0.28
          );
          this._tmpEnd.set(
            this._tmpStart.x + (Math.random() - 0.5) * 0.65,
            this._tmpStart.y - trailLen * 0.85,
            this._tmpStart.z + (Math.random() - 0.5) * 0.65
          );
          this.spawnLightningStreak(this._tmpStart, this._tmpEnd, trailColor, 0.09, 0.22, boltWidth, camPos);
        } else {
          const hOff = 0.28 + Math.random() * 0.92;
          const wOff = side * (0.22 + Math.random() * 0.2);
          this._tmpStart.set(
            controller.pos.x + rightX * wOff,
            controller.pos.y + hOff,
            controller.pos.z + rightZ * wOff
          );
          this._tmpEnd.set(
            this._tmpStart.x - fwdX * trailLen + rightX * (Math.random() - 0.5) * 0.65,
            Math.max(controller.pos.y + 0.16, this._tmpStart.y + (Math.random() - 0.5) * 0.42),
            this._tmpStart.z - fwdZ * trailLen + rightZ * (Math.random() - 0.5) * 0.65
          );
          this.spawnLightningStreak(this._tmpStart, this._tmpEnd, trailColor, 0.095, 0.2, boltWidth, camPos);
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
      this._sonicConeMat.uniforms.uColor.value.setHex(controller.tier === VELOCITY_TIERS.HYPER ? 0xbae6fd : 0x38bdf8);
      this._sonicConeMat.uniforms.uTime.value = this._elapsedSec;
      this._sonicCone.position.set(
        controller.pos.x + Math.sin(controller.yaw) * 0.85,
        controller.pos.y + 1.0,
        controller.pos.z + Math.cos(controller.yaw) * 0.85
      );
      this._sonicCone.rotation.y = controller.yaw;
      this._sonicCone.rotation.x = controller.isWallClimbing ? -Math.PI * 0.5 : 0;
      const baseOp = controller.tier === VELOCITY_TIERS.HYPER ? 0.24 : 0.16;
      this._sonicConeMat.uniforms.uOpacity.value = baseOp + Math.sin(this._elapsedSec * 26) * 0.04;
    } else {
      this._sonicCone.visible = false;
    }

    // 5. Continuous sparks during slides, rail grinding, sharp carving, wall-runs, wall-slides, or 90° climbs
    if (
      controller.isGrinding ||
      controller.isWallSliding ||
      (controller.isSliding && controller.isGrounded && activeSpd > 14) ||
      (controller.isGrounded && !controller.isOnWater && Math.abs(controller.bankAngle) > 0.34 && activeSpd > 28) ||
      controller.isWallRunning ||
      controller.isWallClimbing
    ) {
      this._slideSparkTimer -= dt;
      if (this._slideSparkTimer <= 0) {
        this._slideSparkTimer = controller.isGrinding ? 0.022 : controller.isWallClimbing ? 0.028 : 0.04;
        const sparkColor = controller.isGrinding
          ? Math.random() < 0.55
            ? 0xffb703
            : 0x00c8ff
          : controller.isWallClimbing
          ? 0x00c8ff
          : controller.isWallRunning || controller.isWallSliding
          ? 0x38bdf8
          : tierColor;
        this.spawnSparkBurst(
          {
            x: controller.pos.x,
            y:
              controller.pos.y +
              (controller.isGrinding ? 0.08 : controller.isWallClimbing ? 0.3 : controller.isWallRunning || controller.isWallSliding ? 0.85 : 0.12),
            z: controller.pos.z,
          },
          sparkColor,
          controller.isGrinding || controller.isWallClimbing ? 3 : 2,
          controller.isGrinding ? 9.0 : 7.5,
          controller.isWallClimbing ? -4.5 : controller.isWallSliding ? 4.8 : 3.6
        );
      }
    }

    // 6. Afterimages (boosted during Phase Dash & high velocity tiers)
    const isPhasing = (controller.phaseTimer || 0) > 0;
    if (isPhasing || (controller.tier !== VELOCITY_TIERS.CRUISE && activeSpd > 34)) {
      this._afterimageTimer -= dt;
      if (this._afterimageTimer <= 0) {
        this._afterimageTimer = isPhasing
          ? 0.018
          : controller.tier === VELOCITY_TIERS.HYPER
          ? 0.022
          : controller.tier === VELOCITY_TIERS.SUPERSONIC
          ? 0.036
          : 0.064;
        const a = this.afterimages[this._afterimageCursor];
        this._afterimageCursor = (this._afterimageCursor + 1) % MAX_AFTERIMAGES;
        a.life = a.maxLife;
        a.mat.color.setHex(isPhasing ? 0x00c8ff : tierColor);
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

    // 10. Decay screen flash & draw Focus vignette + Slipstream Draft tunnel + radial speed needles!
    if (this._screenFlash > 0.005) {
      this._screenFlash = Math.max(0, this._screenFlash - dt * 1.45);
    }
    this._drawSpeedOverlay(activeSpd, controller.tier, controller.focusFactor || 0, this._draftCharge || 0);
  }

  setDraftCharge(charge = 0) {
    this._draftCharge = Math.max(0, Math.min(1, charge));
  }

  setReducedMotion(enabled) {
    this.reducedMotion = Boolean(enabled);
    if (this.reducedMotion && this.speedBlurOverlay) {
      this.speedBlurOverlay.style.opacity = '0';
      this.speedBlurOverlay.style.backdropFilter = 'none';
      this.speedBlurOverlay.style.webkitBackdropFilter = 'none';
      this._lastBlurPx = 0;
    }
  }

  _updatePeripheralMotionBlur(speed, isBoosting) {
    if (!this.speedBlurOverlay) return;
    if (this.reducedMotion) {
      if (this._lastBlurPx !== 0) {
        this._lastBlurPx = 0;
        this.speedBlurOverlay.style.opacity = '0';
        this.speedBlurOverlay.style.backdropFilter = 'none';
        this.speedBlurOverlay.style.webkitBackdropFilter = 'none';
      }
      return;
    }
    const norm = Math.min(1, Math.max(0, (speed - 20) / 72));
    const boostAdd = isBoosting && speed > 16 ? 2.1 : 0;
    const blurPx = norm > 0.01 || boostAdd > 0 ? Number((Math.pow(norm, 1.38) * 12.8 + boostAdd).toFixed(1)) : 0;
    if (blurPx !== this._lastBlurPx) {
      this._lastBlurPx = blurPx;
      if (blurPx <= 0.15) {
        this.speedBlurOverlay.style.opacity = '0';
        this.speedBlurOverlay.style.backdropFilter = 'none';
        this.speedBlurOverlay.style.webkitBackdropFilter = 'none';
      } else {
        this.speedBlurOverlay.style.opacity = String(Math.min(0.92, 0.42 + norm * 0.5).toFixed(2));
        const val = `blur(${blurPx}px) saturate(${(1 + norm * 0.22).toFixed(2)})`;
        this.speedBlurOverlay.style.backdropFilter = val;
        this.speedBlurOverlay.style.webkitBackdropFilter = val;
      }
    }
  }

  _drawSpeedOverlay(speed, tier, focusFactor = 0, draftCharge = 0) {
    const canvas = this.speedLinesCanvas;
    const ctx = this.speedLinesCtx;
    if (!canvas || !ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);

    if (!this.reducedMotion && this._screenFlash > 0.01) {
      const grad = ctx.createRadialGradient(cx, cy, maxR * 0.42, cx, cy, maxR);
      grad.addColorStop(0, `${this._screenFlashColor}0)`);
      grad.addColorStop(1, `${this._screenFlashColor}${this._screenFlash.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Kinetic Focus (Slow-Mo) unmistakable electric-blue time-dilation frame even at 0 KM/H!
    if (focusFactor > 0.02) {
      const fAlpha = this.reducedMotion ? 0.6 : 1.0;
      const fGrad = ctx.createRadialGradient(cx, cy, maxR * 0.3, cx, cy, maxR * 1.02);
      fGrad.addColorStop(0, 'rgba(0, 200, 255, 0)');
      fGrad.addColorStop(0.58, `rgba(14, 165, 233, ${(focusFactor * 0.14 * fAlpha).toFixed(3)})`);
      fGrad.addColorStop(0.86, `rgba(37, 99, 235, ${(focusFactor * 0.32 * fAlpha).toFixed(3)})`);
      fGrad.addColorStop(1, `rgba(0, 212, 255, ${(focusFactor * 0.56 * fAlpha).toFixed(3)})`);
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle inner focus perimeter hairline
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${(focusFactor * 0.45 * fAlpha).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.restore();
    }

    // Slipstream Drafting aerodynamic cyan-gold tunnel arcs!
    if (draftCharge > 0.04) {
      const dtTime = performance.now() * 0.01;
      ctx.save();
      const dAlpha = this.reducedMotion ? 0.45 : 1.0;
      ctx.strokeStyle =
        draftCharge >= 0.75
          ? `rgba(255, 183, 3, ${((0.22 + draftCharge * 0.34) * dAlpha).toFixed(2)})`
          : `rgba(0, 200, 255, ${((0.18 + draftCharge * 0.3) * dAlpha).toFixed(2)})`;
      ctx.lineWidth = 1.4 + draftCharge * 1.2;
      ctx.beginPath();
      const draftLines = 16;
      for (let i = 0; i < draftLines; i++) {
        const ang = (i / draftLines) * Math.PI * 2 + Math.sin(dtTime + i) * 0.04;
        const inner = maxR * (0.42 + ((i * 19 + Math.floor(dtTime * 18)) % 14) * 0.018);
        const outer = inner + maxR * (0.18 + draftCharge * 0.14);
        ctx.moveTo(cx + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
        ctx.lineTo(cx + Math.cos(ang) * outer, cy + Math.sin(ang) * outer);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (this.reducedMotion) return;

    // Subtle cinematic peripheral motion-focus vignette darkening above 22 m/s
    const focusNorm = Math.min(1, Math.max(0, (speed - 22) / 70));
    if (focusNorm > 0.03) {
      const vig = ctx.createRadialGradient(cx, cy, maxR * 0.44, cx, cy, maxR * 1.02);
      vig.addColorStop(0, 'rgba(6, 12, 24, 0)');
      vig.addColorStop(0.76, `rgba(6, 12, 24, ${(focusNorm * 0.14).toFixed(3)})`);
      vig.addColorStop(1, `rgba(4, 9, 20, ${(focusNorm * 0.32).toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    // Sleek outer-edge radial speed needles (> 36 m/s ~ 130 km/h) — keeps central sightline crystal clear!
    const intensity = Math.min(1, Math.max(0, (speed - 36) / 56));
    if (intensity <= 0.02) return;

    const t = performance.now() * 0.016;
    const count = Math.floor(24 + intensity * 38);
    const drawNeedlePass = (color, offsetAngle, widthScale) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = (1.0 + intensity * 1.55) * widthScale;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + offsetAngle + Math.sin(t + i * 1.7) * 0.02;
        const inner = maxR * (0.58 - intensity * 0.12 + ((i * 37 + Math.floor(t * 14)) % 17) * 0.013);
        const outer = maxR * 1.08;
        ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
        ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      }
      ctx.stroke();
    };

    if (intensity > 0.44) {
      const caAlpha = ((intensity - 0.44) * 0.28).toFixed(2);
      drawNeedlePass(`rgba(0, 200, 255, ${caAlpha})`, -0.006, 0.85);
      drawNeedlePass(`rgba(96, 165, 250, ${caAlpha})`, 0.006, 0.85);
    }

    const primaryColor =
      tier === VELOCITY_TIERS.HYPER
        ? `rgba(224, 244, 255, ${(0.22 + intensity * 0.36).toFixed(2)})`
        : tier === VELOCITY_TIERS.SUPERSONIC
        ? `rgba(96, 184, 255, ${(0.18 + intensity * 0.32).toFixed(2)})`
        : tier === VELOCITY_TIERS.OVERDRIVE
        ? `rgba(34, 224, 255, ${(0.16 + intensity * 0.28).toFixed(2)})`
        : `rgba(0, 200, 255, ${(0.14 + intensity * 0.22).toFixed(2)})`;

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
    this.ribbonFootL.dispose(this.scene);
    this.ribbonFootR.dispose(this.scene);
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
