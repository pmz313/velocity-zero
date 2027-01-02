import {
  Color,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
} from 'three';
import { CELL_PITCH, STREET_Y, isInsideLakeBasin } from './CitySeedMath.js';
import { buildKuboModelGeometries } from './KuboVoxelMesher.js';
import { applyComicShader } from '../vfx/ComicShader.js';

const MAX_CARS = 28;
const CAR_COLORS = [
  0xf8fafc, // comic crisp pearl white
  0x1e293b, // midnight ink navy
  0x00b4ff, // electric metro cyan
  0xffcc00, // central city comic taxi yellow
  0xff2442, // pop-art crimson coupe
  0x6366f1, // cobalt indigo
  0x10b981, // vibrant cyber emerald
];

/**
 * Living City Avenue Traffic — KUBO Voxel Studio sculpted Cyber Cruisers (3 InstancedMesh draw calls total!).
 * Patrols the deterministic N-S and E-W avenues around the runner, freezes to 0.12x
 * during Flash-Time (V), grants Speed Force Near-Miss boosts + lightning snaps when
 * skimming past at high speed, and supports clean roof-vault bounces!
 */
export class CityTrafficSystem {
  constructor({ scene, eventBus }) {
    this.scene = scene;
    this.eventBus = eventBus;

    // Grounded KUBO Cyber Cruiser voxel model split cleanly into paintable body, trim/wheels/glass, and emissive lights
    const kuboCar = buildKuboModelGeometries('cyber-cruiser', {
      targetW: 2.02,
      targetH: 1.44,
      targetD: 4.32,
      centerY: false,
      paintOrigIndices: [1, 2],
    });
    this._bodyGeo = kuboCar.paint;
    this._cabinGeo = kuboCar.opaque;
    this._lightGeo = kuboCar.emissive;

    this._bodyMat = applyComicShader(
      new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.26,
        metalness: 0.54,
        flatShading: true,
      }),
      { cacheKey: 'kubo-car', satBoost: 1.34, halftoneStrength: 0.2, outlineStrength: 0.92, fresnelOutline: 0.55 }
    );
    this._cabinMat = applyComicShader(
      new MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.42,
        flatShading: true,
      }),
      { cacheKey: 'kubo-solid', satBoost: 1.3, halftoneStrength: 0.22, outlineStrength: 0.9, fresnelOutline: 0.45 }
    );
    this._lightMat = new MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
    });

    this._bodyInst = new InstancedMesh(this._bodyGeo, this._bodyMat, MAX_CARS);
    this._cabinInst = new InstancedMesh(this._cabinGeo, this._cabinMat, MAX_CARS);
    this._lightInst = new InstancedMesh(this._lightGeo, this._lightMat, MAX_CARS);
    this._bodyInst.frustumCulled = false;
    this._cabinInst.frustumCulled = false;
    this._lightInst.frustumCulled = false;
    this._bodyInst.castShadow = false;
    this._bodyInst.receiveShadow = true;
    this._cabinInst.receiveShadow = true;

    this.scene.add(this._bodyInst);
    this.scene.add(this._cabinInst);
    this.scene.add(this._lightInst);

    this._dummy = new Object3D();
    this._tmpColor = new Color();
    this.cars = [];
    this.nearMissCount = 0;

    for (let i = 0; i < MAX_CARS; i++) {
      this._tmpColor.setHex(CAR_COLORS[i % CAR_COLORS.length]);
      this._bodyInst.setColorAt(i, this._tmpColor);
      this.cars.push({
        active: false,
        axis: i % 2 === 0 ? 'z' : 'x',
        dir: i % 4 < 2 ? 1 : -1,
        x: 0,
        y: STREET_Y,
        z: 0,
        speed: 11 + (i % 5) * 2.4,
        nearMissCd: 0,
        vaultCd: 0,
      });
    }
    if (this._bodyInst.instanceColor) this._bodyInst.instanceColor.needsUpdate = true;
  }

  resetAround(px, pz) {
    this.nearMissCount = 0;
    for (let i = 0; i < MAX_CARS; i++) {
      this._spawnCar(this.cars[i], i, px, pz, true);
    }
    this._syncMatrices();
  }

  _pickRoadCoord(centerVal, offsetIdx) {
    const baseCell = Math.round((centerVal + CELL_PITCH * 0.5) / CELL_PITCH);
    const cell = baseCell + offsetIdx;
    return cell * CELL_PITCH - CELL_PITCH * 0.5;
  }

  _spawnCar(car, idx, px, pz, initial = false) {
    const axis = idx % 2 === 0 ? 'z' : 'x';
    const dir = (idx + Math.floor(Math.random() * 2)) % 2 === 0 ? 1 : -1;
    const laneSign = dir > 0 ? 1 : -1;
    const laneOff = laneSign * 3.2;

    for (let attempt = 0; attempt < 8; attempt++) {
      const roadOffset = ((idx + attempt) % 5) - 2; // -2..+2 avenues around player
      const spread = initial ? (Math.random() - 0.5) * 220 : (Math.random() < 0.72 ? 1 : -1) * (88 + Math.random() * 68);
      let x = 0;
      let z = 0;
      if (axis === 'z') {
        x = this._pickRoadCoord(px, roadOffset) + laneOff;
        z = pz + spread;
      } else {
        z = this._pickRoadCoord(pz, roadOffset) + laneOff;
        x = px + spread;
      }

      // Keep clear of Grand Solar Lake basin and right on top of player's spawn
      if (isInsideLakeBasin(x, z, 12)) continue;
      if (Math.hypot(x - px, z - pz) < 26) continue;

      car.active = true;
      car.axis = axis;
      car.dir = dir;
      car.x = x;
      car.y = STREET_Y;
      car.z = z;
      car.speed = 11 + (idx % 5) * 2.4 + Math.random() * 3.0;
      car.nearMissCd = 0;
      car.vaultCd = 0;
      return;
    }
    car.active = false;
  }

  update(worldDt, playerDt, controller) {
    const px = controller.pos.x;
    const py = controller.pos.y;
    const pz = controller.pos.z;
    const activeSpd = controller.isWallClimbing ? controller.speed : controller.horizontalSpeed;

    for (let i = 0; i < MAX_CARS; i++) {
      const c = this.cars[i];
      if (!c.active) {
        if (Math.random() < 0.08) this._spawnCar(c, i, px, pz, false);
        continue;
      }

      if (c.nearMissCd > 0) c.nearMissCd = Math.max(0, c.nearMissCd - playerDt);
      if (c.vaultCd > 0) c.vaultCd = Math.max(0, c.vaultCd - playerDt);

      // Advance car along its avenue at worldDt (nearly FREEZES at 0.12x during Flash-Time!)
      if (c.axis === 'z') {
        c.z += c.dir * c.speed * worldDt;
      } else {
        c.x += c.dir * c.speed * worldDt;
      }

      const dx = c.x - px;
      const dz = c.z - pz;
      const dist = Math.hypot(dx, dz);

      if (dist > 185 || isInsideLakeBasin(c.x, c.z, 8)) {
        this._spawnCar(c, i, px, pz, false);
        continue;
      }

      // 1. Car Roof Vault (jumping onto a cruiser roof pops the speedster upward in style!)
      const halfX = c.axis === 'z' ? 1.15 : 2.35;
      const halfZ = c.axis === 'z' ? 2.35 : 1.15;
      const inFootprint = Math.abs(dx) < halfX + controller.radius && Math.abs(dz) < halfZ + controller.radius;
      if (inFootprint && c.vaultCd <= 0 && py >= c.y + 0.55 && py <= c.y + 1.85 && controller.vel.y <= 3) {
        c.vaultCd = 0.8;
        controller.pos.y = c.y + 1.55;
        controller.vel.y = Math.max(15.5, controller.isBoosting ? 18.5 : 15.5);
        controller.isGrounded = false;
        controller.airDashAvailable = true;
        controller.addOverdrive(14);
        controller.bumpCombo('CAR VAULT', 150);
        this.eventBus.emit('traffic:carVault', { pos: { x: c.x, y: c.y + 1.4, z: c.z }, speed: activeSpd });
        continue;
      }

      // 2. High-Speed Slipstream Near-Miss (Flash weaving past cars at 95+ km/h!)
      if (
        c.nearMissCd <= 0 &&
        activeSpd >= 24 &&
        py <= c.y + 2.8 &&
        dist < 6.2 &&
        !controller.isSinking
      ) {
        c.nearMissCd = 2.4;
        this.nearMissCount++;
        controller.addOverdrive(12);
        controller.bumpCombo(controller.focusFactor > 0.35 ? 'FLASH-TIME WEAVE' : 'TRAFFIC NEAR-MISS', 130);
        const rightX = Math.cos(controller.cameraYaw);
        const rightZ = -Math.sin(controller.cameraYaw);
        const pan = Math.max(-0.9, Math.min(0.9, (dx * rightX + dz * rightZ) / 4.2));
        this.eventBus.emit('traffic:nearMiss', {
          carPos: { x: c.x, y: c.y + 0.9, z: c.z },
          playerPos: { ...controller.pos },
          speed: activeSpd,
          pan,
          inFlashTime: controller.focusFactor > 0.35,
        });
      }
    }

    this._syncMatrices();
  }

  _syncMatrices() {
    let drawn = 0;
    for (let i = 0; i < MAX_CARS; i++) {
      const c = this.cars[i];
      if (!c.active) continue;
      const yaw = c.axis === 'z' ? (c.dir > 0 ? 0 : Math.PI) : c.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;

      // All 3 KUBO cruiser parts share the exact same grounded local origin (y = 0 at tire base)
      this._dummy.position.set(c.x, c.y, c.z);
      this._dummy.rotation.set(0, yaw, 0);
      this._dummy.scale.set(1, 1, 1);
      this._dummy.updateMatrix();
      this._bodyInst.setMatrixAt(drawn, this._dummy.matrix);
      this._cabinInst.setMatrixAt(drawn, this._dummy.matrix);
      this._lightInst.setMatrixAt(drawn, this._dummy.matrix);

      drawn++;
    }
    this._bodyInst.count = drawn;
    this._cabinInst.count = drawn;
    this._lightInst.count = drawn;
    this._bodyInst.instanceMatrix.needsUpdate = true;
    this._cabinInst.instanceMatrix.needsUpdate = true;
    this._lightInst.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this._bodyInst);
    this.scene.remove(this._cabinInst);
    this.scene.remove(this._lightInst);
    this._bodyMat.dispose();
    this._cabinMat.dispose();
    this._lightMat.dispose();
  }
}
