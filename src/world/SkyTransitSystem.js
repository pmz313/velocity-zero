import {
  AdditiveBlending,
  ConeGeometry,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
} from 'three';
import { CELL_PITCH } from './CitySeedMath.js';
import { buildKuboModelGeometries } from './KuboVoxelMesher.js';
import { applyComicShader } from '../vfx/ComicShader.js';

const MONORAIL_TRAINS = 2;
const CARS_PER_TRAIN = 3;
const TOTAL_CARS = MONORAIL_TRAINS * CARS_PER_TRAIN;
const CAR_LENGTH = 11.2;
const CAR_SPACING = 12.1;
const CAR_WIDTH = 3.8;
const CAR_HEIGHT = 3.4;
const MONORAIL_ALTITUDE = 19.5;

const MAX_CHOPPERS = 4;

/**
 * Elevated Living-Skyline Transit & Patrol System (100% KUBO Voxel Studio sculpted, InstancedMesh batched):
 * 1. Articulated 3-car Cyber-Monorail Express trains gliding along elevated avenue corridors
 *    - Roof-vaultable at Mach speed (MONORAIL VAULT +250 + air-dash recharge!)
 *    - Freezes to 0.12x during Flash-Time (V) for cinematic mid-air train-hopping
 * 2. Patrol Hover-Choppers orbiting high-rise skyline corridors with volumetric searchlight cones
 *    - Locks searchlight beams toward the runner during Collapse Chase
 *    - High-altitude roof bounce (CHOPPER VAULT +400 + instant Supersonic boost!)
 */
export class SkyTransitSystem {
  constructor({ scene, eventBus }) {
    this.scene = scene;
    this.eventBus = eventBus;

    const kuboRail = buildKuboModelGeometries('cyber-monorail', {
      targetW: CAR_WIDTH,
      targetH: CAR_HEIGHT,
      targetD: CAR_LENGTH,
      centerY: false,
      splitGlass: true,
    });
    const kuboChopper = buildKuboModelGeometries('sky-chopper', {
      targetW: 5.4,
      targetH: 2.9,
      targetD: 5.8,
      centerY: false,
      splitGlass: true,
    });

    this._hullMat = applyComicShader(
      new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.32,
        metalness: 0.52,
        flatShading: true,
      }),
      { cacheKey: 'kubo-solid', satBoost: 1.3, halftoneStrength: 0.22, outlineStrength: 0.9, fresnelOutline: 0.45, maxOutlineDist: 240 }
    );
    this._glassMat = applyComicShader(
      new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.14,
        metalness: 0.35,
        transparent: true,
        opacity: 0.8,
        flatShading: true,
      }),
      { cacheKey: 'kubo-glass', satBoost: 1.28, halftoneStrength: 0.12, outlineStrength: 0.85, fresnelOutline: 0.65, maxOutlineDist: 240 }
    );
    this._emissiveMat = new MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
    });

    // Cyber-Monorail Express InstancedMeshes (3 draw calls total for all 6 cars!)
    this._railOpaque = new InstancedMesh(kuboRail.opaque, this._hullMat, TOTAL_CARS);
    this._railGlass = kuboRail.glass
      ? new InstancedMesh(kuboRail.glass, this._glassMat, TOTAL_CARS)
      : null;
    this._railGlow = kuboRail.emissive
      ? new InstancedMesh(kuboRail.emissive, this._emissiveMat, TOTAL_CARS)
      : null;
    this._railOpaque.frustumCulled = false;
    this._railOpaque.castShadow = false;
    this._railOpaque.receiveShadow = true;
    this.scene.add(this._railOpaque);
    if (this._railGlass) {
      this._railGlass.frustumCulled = false;
      this.scene.add(this._railGlass);
    }
    if (this._railGlow) {
      this._railGlow.frustumCulled = false;
      this.scene.add(this._railGlow);
    }

    // Patrol Hover-Chopper InstancedMeshes (3 draw calls + 1 volumetric searchlight cone!)
    this._chopOpaque = new InstancedMesh(kuboChopper.opaque, this._hullMat, MAX_CHOPPERS);
    this._chopGlass = kuboChopper.glass
      ? new InstancedMesh(kuboChopper.glass, this._glassMat, MAX_CHOPPERS)
      : null;
    this._chopGlow = kuboChopper.emissive
      ? new InstancedMesh(kuboChopper.emissive, this._emissiveMat, MAX_CHOPPERS)
      : null;
    this._chopOpaque.frustumCulled = false;
    this._chopOpaque.castShadow = false;
    this._chopOpaque.receiveShadow = false;
    this.scene.add(this._chopOpaque);
    if (this._chopGlass) {
      this._chopGlass.frustumCulled = false;
      this.scene.add(this._chopGlass);
    }
    if (this._chopGlow) {
      this._chopGlow.frustumCulled = false;
      this.scene.add(this._chopGlow);
    }

    this._beamGeo = new ConeGeometry(5.6, 26, 12, 1, true);
    this._beamGeo.translate(0, -13, 0);
    this._beamMat = new MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.11,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this._beamInst = new InstancedMesh(this._beamGeo, this._beamMat, MAX_CHOPPERS);
    this._beamInst.frustumCulled = false;
    this.scene.add(this._beamInst);

    this._dummy = new Object3D();
    this._time = 0;
    this.monorailVaults = 0;
    this.chopperVaults = 0;

    // 2 orthogonal express monorail corridors straddling the avenue grid cleanly
    this.trains = [
      {
        axis: 'z',
        dir: -1,
        laneCoord: -CELL_PITCH * 0.5, // Avenue corridor west of spawn boulevard
        headPos: 20,
        y: MONORAIL_ALTITUDE,
        speed: 31,
        vaultCd: 0,
        slipCd: 0,
      },
      {
        axis: 'x',
        dir: 1,
        laneCoord: -CELL_PITCH * 1.5, // Cross-town elevated skyline avenue
        headPos: -70,
        y: MONORAIL_ALTITUDE + 5.5,
        speed: 28,
        vaultCd: 0,
        slipCd: 0,
      },
    ];

    this.choppers = [];
    for (let i = 0; i < MAX_CHOPPERS; i++) {
      this.choppers.push({
        angle: (i / MAX_CHOPPERS) * Math.PI * 2,
        orbitRadius: 68 + (i % 2) * 34,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.18 + i * 0.03),
        baseY: 42 + (i % 3) * 7,
        x: 0,
        y: 44,
        z: 0,
        yaw: 0,
        vaultCd: 0,
      });
    }
  }

  _snapAvenue(val, offsetCells = 0) {
    const base = Math.round((val + CELL_PITCH * 0.5) / CELL_PITCH);
    return (base + offsetCells) * CELL_PITCH - CELL_PITCH * 0.5;
  }

  resetAround(px, pz) {
    this._time = 0;
    this.monorailVaults = 0;
    this.chopperVaults = 0;

    this.trains[0].laneCoord = this._snapAvenue(px, 0);
    this.trains[0].headPos = pz - 28;
    this.trains[0].vaultCd = 0;
    this.trains[0].slipCd = 0;

    this.trains[1].laneCoord = this._snapAvenue(pz, -1);
    this.trains[1].headPos = px - 56;
    this.trains[1].vaultCd = 0;
    this.trains[1].slipCd = 0;

    for (let i = 0; i < MAX_CHOPPERS; i++) {
      const ch = this.choppers[i];
      ch.angle = (i / MAX_CHOPPERS) * Math.PI * 2 + 0.35;
      ch.x = px + Math.cos(ch.angle) * ch.orbitRadius;
      ch.z = pz + Math.sin(ch.angle) * ch.orbitRadius;
      ch.y = ch.baseY;
      ch.yaw = -ch.angle;
      ch.vaultCd = 0;
    }

    this._syncMatrices(px, pz, false);
  }

  update(worldDt, playerDt, controller, collapseActive = false) {
    this._time += worldDt;
    const px = controller.pos.x;
    const py = controller.pos.y;
    const pz = controller.pos.z;
    const activeSpd = controller.isWallClimbing ? controller.speed : controller.horizontalSpeed;

    // 1. Update Elevated Cyber-Monorail Trains
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      if (tr.vaultCd > 0) tr.vaultCd = Math.max(0, tr.vaultCd - playerDt);
      if (tr.slipCd > 0) tr.slipCd = Math.max(0, tr.slipCd - playerDt);

      tr.headPos += tr.dir * tr.speed * worldDt;

      // Wrap train seamlessly onto nearby avenues as player traverses infinite metropolis
      const playerAlong = tr.axis === 'z' ? pz : px;
      const playerCross = tr.axis === 'z' ? px : pz;
      if (Math.abs(tr.laneCoord - playerCross) > CELL_PITCH * 2.2) {
        tr.laneCoord = this._snapAvenue(playerCross, ti === 0 ? 0 : -1);
      }
      if ((tr.dir < 0 && tr.headPos < playerAlong - 190) || (tr.dir > 0 && tr.headPos > playerAlong + 190)) {
        tr.headPos = playerAlong - tr.dir * 175;
      }

      // Check car-by-car roof vault & slipstream near-miss
      for (let ci = 0; ci < CARS_PER_TRAIN; ci++) {
        const carAlong = tr.headPos - tr.dir * ci * CAR_SPACING;
        const cx = tr.axis === 'z' ? tr.laneCoord : carAlong;
        const cz = tr.axis === 'z' ? carAlong : tr.laneCoord;
        const dx = px - cx;
        const dz = pz - cz;
        const halfX = tr.axis === 'z' ? CAR_WIDTH * 0.55 : CAR_LENGTH * 0.52;
        const halfZ = tr.axis === 'z' ? CAR_LENGTH * 0.52 : CAR_WIDTH * 0.55;

        const inFootprint = Math.abs(dx) < halfX + controller.radius && Math.abs(dz) < halfZ + controller.radius;
        const roofY = tr.y + CAR_HEIGHT;

        if (
          inFootprint &&
          tr.vaultCd <= 0 &&
          py >= roofY - 1.35 &&
          py <= roofY + 1.45 &&
          controller.vel.y <= 5
        ) {
          tr.vaultCd = 0.65;
          this.monorailVaults++;
          controller.pos.y = roofY + 0.15;
          controller.vel.y = Math.max(19.5, controller.isBoosting ? 23.0 : 19.5);
          // Carry a slice of the express train's kinetic velocity forward!
          if (tr.axis === 'z') controller.vel.z += tr.dir * 8.5;
          else controller.vel.x += tr.dir * 8.5;
          controller.isGrounded = false;
          controller.airDashAvailable = true;
          controller.addOverdrive(20);
          controller.bumpCombo('MONORAIL VAULT', 250);
          this.eventBus.emit('sky:monorailVault', {
            pos: { x: cx, y: roofY, z: cz },
            speed: activeSpd,
          });
          break;
        }

        const dist3 = Math.hypot(dx, py - (tr.y + 1.5), dz);
        if (tr.slipCd <= 0 && activeSpd >= 26 && dist3 < 8.5 && py >= tr.y - 3.5) {
          tr.slipCd = 2.6;
          controller.addOverdrive(14);
          controller.bumpCombo('MONORAIL SLIPSTREAM', 140);
          this.eventBus.emit('sky:monorailSlipstream', {
            pos: { x: cx, y: tr.y + 1.6, z: cz },
            speed: activeSpd,
          });
          break;
        }
      }
    }

    // 2. Update Skyline Patrol Hover-Choppers
    for (let i = 0; i < MAX_CHOPPERS; i++) {
      const ch = this.choppers[i];
      if (ch.vaultCd > 0) ch.vaultCd = Math.max(0, ch.vaultCd - playerDt);
      ch.angle += ch.orbitSpeed * worldDt;
      const targetX = px + Math.cos(ch.angle) * ch.orbitRadius;
      const targetZ = pz + Math.sin(ch.angle) * ch.orbitRadius;
      const followRate = Math.min(1, worldDt * 1.45);
      const prevX = ch.x;
      const prevZ = ch.z;
      ch.x += (targetX - ch.x) * followRate;
      ch.z += (targetZ - ch.z) * followRate;
      ch.y = ch.baseY + Math.sin(this._time * 1.4 + i * 1.7) * 2.2;
      const vx = ch.x - prevX;
      const vz = ch.z - prevZ;
      if (vx * vx + vz * vz > 1e-6) {
        ch.yaw = Math.atan2(vx, vz);
      }

      // High-altitude Chopper Roof-Bounce!
      const dx = px - ch.x;
      const dz = pz - ch.z;
      const roofY = ch.y + 2.85;
      if (
        ch.vaultCd <= 0 &&
        Math.abs(dx) < 3.4 + controller.radius &&
        Math.abs(dz) < 3.4 + controller.radius &&
        py >= ch.y - 0.8 &&
        py <= roofY + 1.5
      ) {
        ch.vaultCd = 1.0;
        this.chopperVaults++;
        controller.pos.y = roofY + 0.25;
        controller.vel.y = 26.5;
        controller.isGrounded = false;
        controller.airDashAvailable = true;
        controller.addOverdrive(30);
        controller.bumpCombo('CHOPPER VAULT', 400);
        this.eventBus.emit('sky:chopperVault', {
          pos: { x: ch.x, y: roofY, z: ch.z },
          speed: activeSpd,
        });
      }
    }

    this._syncMatrices(px, pz, collapseActive);
  }

  _syncMatrices(px, pz, collapseActive) {
    // Sync Cyber-Monorail cars
    let carIdx = 0;
    for (let ti = 0; ti < this.trains.length; ti++) {
      const tr = this.trains[ti];
      const yaw = tr.axis === 'z' ? (tr.dir > 0 ? 0 : Math.PI) : tr.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      for (let ci = 0; ci < CARS_PER_TRAIN; ci++) {
        const carAlong = tr.headPos - tr.dir * ci * CAR_SPACING;
        const cx = tr.axis === 'z' ? tr.laneCoord : carAlong;
        const cz = tr.axis === 'z' ? carAlong : tr.laneCoord;
        this._dummy.position.set(cx, tr.y, cz);
        this._dummy.rotation.set(0, yaw, 0);
        this._dummy.scale.set(1, 1, 1);
        this._dummy.updateMatrix();
        this._railOpaque.setMatrixAt(carIdx, this._dummy.matrix);
        if (this._railGlass) this._railGlass.setMatrixAt(carIdx, this._dummy.matrix);
        if (this._railGlow) this._railGlow.setMatrixAt(carIdx, this._dummy.matrix);
        carIdx++;
      }
    }
    this._railOpaque.count = carIdx;
    this._railOpaque.instanceMatrix.needsUpdate = true;
    if (this._railGlass) {
      this._railGlass.count = carIdx;
      this._railGlass.instanceMatrix.needsUpdate = true;
    }
    if (this._railGlow) {
      this._railGlow.count = carIdx;
      this._railGlow.instanceMatrix.needsUpdate = true;
    }

    // Sync Patrol Hover-Choppers + downward volumetric searchlight beams
    this._beamMat.color.setHex(collapseActive ? 0xff4d6d : 0xbae6fd);
    this._beamMat.opacity = collapseActive ? 0.16 : 0.095;
    for (let i = 0; i < MAX_CHOPPERS; i++) {
      const ch = this.choppers[i];
      this._dummy.position.set(ch.x, ch.y, ch.z);
      this._dummy.rotation.set(0.08, ch.yaw, Math.sin(this._time * 1.2 + i) * 0.07);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      this._chopOpaque.setMatrixAt(i, this._dummy.matrix);
      if (this._chopGlass) this._chopGlass.setMatrixAt(i, this._dummy.matrix);
      if (this._chopGlow) this._chopGlow.setMatrixAt(i, this._dummy.matrix);

      // Searchlight cone angled gently toward the runner during Collapse Chase, sweeping otherwise
      const sweepPitch = collapseActive
        ? Math.max(-0.55, Math.min(0.55, (pz - ch.z) * 0.006))
        : Math.sin(this._time * 0.9 + i * 2.1) * 0.28;
      const sweepRoll = collapseActive
        ? Math.max(-0.55, Math.min(0.55, (ch.x - px) * 0.006))
        : Math.cos(this._time * 0.8 + i * 1.5) * 0.25;
      this._dummy.position.set(ch.x, ch.y + 0.5, ch.z);
      this._dummy.rotation.set(sweepPitch, 0, sweepRoll);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      this._beamInst.setMatrixAt(i, this._dummy.matrix);
    }
    this._chopOpaque.count = MAX_CHOPPERS;
    this._chopOpaque.instanceMatrix.needsUpdate = true;
    if (this._chopGlass) {
      this._chopGlass.count = MAX_CHOPPERS;
      this._chopGlass.instanceMatrix.needsUpdate = true;
    }
    if (this._chopGlow) {
      this._chopGlow.count = MAX_CHOPPERS;
      this._chopGlow.instanceMatrix.needsUpdate = true;
    }
    this._beamInst.count = MAX_CHOPPERS;
    this._beamInst.instanceMatrix.needsUpdate = true;
  }

  getStats() {
    return {
      monorailCars: TOTAL_CARS,
      choppers: MAX_CHOPPERS,
      monorailVaults: this.monorailVaults,
      chopperVaults: this.chopperVaults,
    };
  }

  dispose() {
    this.scene.remove(this._railOpaque);
    if (this._railGlass) this.scene.remove(this._railGlass);
    if (this._railGlow) this.scene.remove(this._railGlow);
    this.scene.remove(this._chopOpaque);
    if (this._chopGlass) this.scene.remove(this._chopGlass);
    if (this._chopGlow) this.scene.remove(this._chopGlow);
    this.scene.remove(this._beamInst);

    this._railOpaque.dispose();
    if (this._railGlass) this._railGlass.dispose();
    if (this._railGlow) this._railGlow.dispose();
    this._chopOpaque.dispose();
    if (this._chopGlass) this._chopGlass.dispose();
    if (this._chopGlow) this._chopGlow.dispose();
    this._beamInst.dispose();

    this._hullMat.dispose();
    this._glassMat.dispose();
    this._emissiveMat.dispose();
    this._beamGeo.dispose();
    this._beamMat.dispose();
  }
}
