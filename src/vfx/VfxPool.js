import * as THREE from 'three';
import { TIER_COLORS } from '../world/AvatarRig.js';
import { VELOCITY_TIERS } from '../sim/SpeedsterController.js';

const RIBBON_SEGMENTS = 26;
const MAX_AFTERIMAGES = 8;
const MAX_SHOCKWAVES = 16;
const MAX_SPARKS = 110;

export const WEATHER_PRESETS = {
  'golden-noon': {
    label: 'Golden Noon',
    skyTop: 0x38bdf8,
    skyHorizon: 0xfff3d1,
    fog: 0xdbeafe,
    fogNear: 210,
    fogFar: 780,
    sunColor: 0xfff8e7,
    sunIntensity: 2.15,
    hemiSky: 0xbae6fd,
    hemiGround: 0xfde68a,
    hemiIntensity: 0.96,
  },
  'solar-dawn': {
    label: 'Solar Dawn',
    skyTop: 0x0284c7,
    skyHorizon: 0xfdba74,
    fog: 0xffedd5,
    fogNear: 190,
    fogFar: 700,
    sunColor: 0xffd199,
    sunIntensity: 2.05,
    hemiSky: 0x7dd3fc,
    hemiGround: 0xfca5a5,
    hemiIntensity: 0.92,
  },
  'amber-dusk': {
    label: 'Amber Dusk',
    skyTop: 0x1e3a8a,
    skyHorizon: 0xfb7185,
    fog: 0xfecdd3,
    fogNear: 180,
    fogFar: 680,
    sunColor: 0xffb703,
    sunIntensity: 1.95,
    hemiSky: 0x93c5fd,
    hemiGround: 0xfb923c,
    hemiIntensity: 0.88,
  },
  'neon-overcast': {
    label: 'Solar Overcast',
    skyTop: 0x64748b,
    skyHorizon: 0xe2e8f0,
    fog: 0xcbd5e1,
    fogNear: 170,
    fogFar: 640,
    sunColor: 0xe0f2fe,
    sunIntensity: 1.75,
    hemiSky: 0xe2e8f0,
    hemiGround: 0x94a3b8,
    hemiIntensity: 1.05,
  },
};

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
      opacity: 0.72,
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
    this.material.opacity = Math.min(0.9, Math.max(0.0, (speed - 7) / 25));
    this._rebuildGeometry(Math.min(0.28, 0.055 + speed * 0.0042));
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

export class VfxPool {
  constructor({ scene, speedLinesCanvas, speedBlurOverlay }) {
    this.scene = scene;
    this.speedLinesCanvas = speedLinesCanvas;
    this.speedLinesCtx = speedLinesCanvas ? speedLinesCanvas.getContext('2d') : null;
    this.speedBlurOverlay = speedBlurOverlay || null;
    this._lastBlurPx = -1;

    this.vfxGroup = new THREE.Group();
    this.scene.add(this.vfxGroup);

    // 1. Lighting & Solar-Cyber Sky
    this.hemiLight = new THREE.HemisphereLight(0xbae6fd, 0xfde68a, 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff8e7, 2.15);
    this.sunLight.position.set(55, 95, 45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this._skyGeo = new THREE.SphereGeometry(920, 20, 14);
    this._skyMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, side: THREE.BackSide, fog: false });
    this._skyMesh = new THREE.Mesh(this._skyGeo, this._skyMat);
    this.scene.add(this._skyMesh);

    this._sunDiscGeo = new THREE.CircleGeometry(38, 20);
    this._sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb, fog: false });
    this._sunDisc = new THREE.Mesh(this._sunDiscGeo, this._sunDiscMat);
    this._sunDisc.position.set(160, 240, -280);
    this.scene.add(this._sunDisc);

    // 2. Twin velocity-tiered shoulder ribbons
    this.ribbonL = new PooledRibbon(this.scene);
    this.ribbonR = new PooledRibbon(this.scene);
    this._anchorL = new THREE.Vector3();
    this._anchorR = new THREE.Vector3();

    // 3. Supersonic speed-cone aura around runner
    this._sonicConeGeo = new THREE.ConeGeometry(1.45, 2.8, 16, 1, true);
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

    // 4. Overdrive / Supersonic afterimage ghost pool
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

    // 5. Pooled shockwave rings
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

    // 6. Pooled kinetic burst sparks (footsteps, slides, wall-runs, landings, shatters)
    this._sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.38);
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
    this._skyMat.color.setHex(p.skyTop);
    this.sunLight.color.setHex(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;
  }

  resetTrails(avatarRig) {
    avatarRig.getRibbonAnchors(this._anchorL, this._anchorR);
    this.ribbonL.reset(this._anchorL);
    this.ribbonR.reset(this._anchorR);
    this._sonicCone.visible = false;
    this._screenFlash = 0;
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
    sw.mat.opacity = 0.9;
    sw.mesh.position.set(pos.x, pos.y + 0.14, pos.z);
    sw.mesh.scale.setScalar(0.5);
    sw.mesh.visible = true;
  }

  spawnSparkBurst(pos, colorHex = TIER_COLORS.CRUISE, count = 8, speed = 8, upBias = 4) {
    for (let i = 0; i < count; i++) {
      const sp = this.sparks[this._sparkCursor];
      this._sparkCursor = (this._sparkCursor + 1) % MAX_SPARKS;
      sp.active = true;
      sp.maxLife = 0.22 + Math.random() * 0.26;
      sp.life = sp.maxLife;
      sp.mat.color.setHex(colorHex);
      sp.mat.opacity = 0.95;
      sp.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.45,
        pos.y + 0.18 + Math.random() * 0.35,
        pos.z + (Math.random() - 0.5) * 0.45
      );
      const ang = Math.random() * Math.PI * 2;
      const mag = (0.4 + Math.random() * 0.75) * speed;
      sp.vx = Math.cos(ang) * mag;
      sp.vy = upBias * (0.45 + Math.random() * 0.85);
      sp.vz = Math.sin(ang) * mag;
      sp.mesh.rotation.set(Math.random() * 3, ang, 0);
      sp.mesh.scale.setScalar(0.75 + Math.random() * 0.7);
      sp.mesh.visible = true;
    }
  }

  update(dt, controller, avatarRig, camera) {
    this._skyMesh.position.set(controller.pos.x, controller.pos.y, controller.pos.z);
    this._sunDisc.position.set(controller.pos.x + 160, controller.pos.y + 210, controller.pos.z - 280);
    this._sunDisc.lookAt(camera.position);

    this.sunLight.position.set(controller.pos.x + 42, controller.pos.y + 72, controller.pos.z + 36);
    this.sunLight.target.position.set(controller.pos.x, controller.pos.y, controller.pos.z - 12);
    this.sunLight.target.updateMatrixWorld();

    const tierColor = TIER_COLORS[controller.tier] ?? TIER_COLORS.CRUISE;
    const activeSpd = controller.isWallClimbing ? controller.speed : controller.horizontalSpeed;

    // 1. Twin shoulder ribbons
    avatarRig.getRibbonAnchors(this._anchorL, this._anchorR);
    this.ribbonL.push(this._anchorL, activeSpd, tierColor);
    this.ribbonR.push(this._anchorR, activeSpd, tierColor);

    // 2. Supersonic / Hyper speed-cone halo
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
      const baseOp = controller.tier === VELOCITY_TIERS.HYPER ? 0.34 : 0.24;
      this._sonicConeMat.opacity = baseOp + Math.sin(performance.now() * 0.028) * 0.08;
    } else {
      this._sonicCone.visible = false;
    }

    // 3. Continuous friction sparks during slides, lateral wall-runs, or 90° vertical wall-climbing
    if (
      (controller.isSliding && controller.isGrounded && activeSpd > 14) ||
      controller.isWallRunning ||
      controller.isWallClimbing
    ) {
      this._slideSparkTimer -= dt;
      if (this._slideSparkTimer <= 0) {
        this._slideSparkTimer = controller.isWallClimbing ? 0.032 : 0.045;
        this.spawnSparkBurst(
          { x: controller.pos.x, y: controller.pos.y + (controller.isWallClimbing ? 0.3 : controller.isWallRunning ? 0.9 : 0.1), z: controller.pos.z },
          controller.isWallClimbing ? 0x00e5ff : controller.isWallRunning ? 0xff2e97 : 0xffb703,
          controller.isWallClimbing ? 3 : 2,
          6.5,
          controller.isWallClimbing ? -4.5 : 3.2
        );
      }
    }

    // 4. Afterimages
    if (controller.tier !== VELOCITY_TIERS.CRUISE && activeSpd > 34) {
      this._afterimageTimer -= dt;
      if (this._afterimageTimer <= 0) {
        this._afterimageTimer =
          controller.tier === VELOCITY_TIERS.HYPER
            ? 0.025
            : controller.tier === VELOCITY_TIERS.SUPERSONIC
            ? 0.038
            : 0.068;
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
      else a.mat.opacity = (a.life / a.maxLife) * 0.46;
    }

    // 5. Shockwave rings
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

    // 6. Kinetic spark particles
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

    // 7. Real peripheral radial motion blur when moving super fast (> 42 m/s ~ 150 km/h)
    this._updatePeripheralMotionBlur(activeSpd, controller.isBoosting);

    // 8. Decay screen flash & draw radial speed warp + chromatic streak blur
    if (this._screenFlash > 0.005) {
      this._screenFlash = Math.max(0, this._screenFlash - dt * 1.45);
    }
    this._drawSpeedOverlay(activeSpd, controller.tier);
  }

  _updatePeripheralMotionBlur(speed, isBoosting) {
    if (!this.speedBlurOverlay) return;
    // Smoothly ramp peripheral optical blur from 0px at 42 m/s (151 km/h) up to 9.5px at 100+ m/s (360+ km/h)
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

  _drawSpeedOverlay(speed, tier) {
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

    // Radial speed lines + chromatic warp streaks kick in above 40 m/s (~144 km/h)
    const intensity = Math.min(1, Math.max(0, (speed - 40) / 54));
    if (intensity <= 0.02) return;

    // Soft radial motion-tunnel peripheral wash at Supersonic/Hyper speeds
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

    const count = Math.floor(24 + intensity * 52);
    const t = performance.now() * 0.012;

    const drawStreakPass = (color, offsetAngle, widthScale) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = (1.5 + intensity * 2.4) * widthScale;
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

    // Subtle chromatic split cyan/magenta radial warp streaks when exceeding Supersonic!
    if (intensity > 0.45) {
      const caAlpha = ((intensity - 0.45) * 0.42).toFixed(2);
      drawStreakPass(`rgba(0, 229, 255, ${caAlpha})`, -0.008, 0.9);
      drawStreakPass(`rgba(255, 46, 151, ${caAlpha})`, 0.008, 0.9);
    }

    const primaryColor =
      tier === VELOCITY_TIERS.HYPER
        ? `rgba(255, 255, 255, ${(0.28 + intensity * 0.48).toFixed(2)})`
        : tier === VELOCITY_TIERS.SUPERSONIC
        ? `rgba(255, 46, 151, ${(0.24 + intensity * 0.42).toFixed(2)})`
        : tier === VELOCITY_TIERS.OVERDRIVE
        ? `rgba(255, 183, 3, ${(0.2 + intensity * 0.34).toFixed(2)})`
        : `rgba(0, 229, 255, ${(0.18 + intensity * 0.28).toFixed(2)})`;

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
    for (const s of this.shockwaves) if (s.active) activeRings++;
    for (const a of this.afterimages) if (a.life > 0) activeAfter++;
    for (const sp of this.sparks) if (sp.active) activeSparks++;
    return {
      shockwaves: `${activeRings}/${MAX_SHOCKWAVES}`,
      afterimages: `${activeAfter}/${MAX_AFTERIMAGES}`,
      sparks: `${activeSparks}/${MAX_SPARKS}`,
    };
  }

  dispose() {
    this.ribbonL.dispose(this.scene);
    this.ribbonR.dispose(this.scene);
    this._sonicConeGeo.dispose();
    this._sonicConeMat.dispose();
    this._afterimageGeo.dispose();
    this._ringGeo.dispose();
    this._sparkGeo.dispose();
    this._skyGeo.dispose();
    this._skyMat.dispose();
    this._sunDiscGeo.dispose();
    this._sunDiscMat.dispose();
    for (const a of this.afterimages) a.mat.dispose();
    for (const s of this.shockwaves) s.mat.dispose();
    for (const sp of this.sparks) sp.mat.dispose();
    this.scene.remove(this.vfxGroup);
    this.scene.remove(this.hemiLight);
    this.scene.remove(this.sunLight);
    this.scene.remove(this.sunLight.target);
    this.scene.remove(this._skyMesh);
    this.scene.remove(this._sunDisc);
  }
}
