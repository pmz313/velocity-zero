import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
} from 'three';
import { getProceduralTextures } from './ProceduralTextures.js';

const MAX_DEBRIS = 160;

/**
 * Multi-tier destructible props & bounded 1-draw-call instanced debris pool.
 * Registers solid colliders in PhysicsWorld for every intact prop so players NEVER
 * walk through slow-impact assets (and can even jump on top of crates/vans!),
 * then disables the collider the instant a high-speed impact shatters the prop.
 */
export class DestructionSystem {
  constructor({ scene, physics, eventBus }) {
    this.scene = scene;
    this.physics = physics;
    this.eventBus = eventBus;

    this.propGroup = new Group();
    this.debrisGroup = new Group();
    this.scene.add(this.propGroup);
    this.scene.add(this.debrisGroup);

    /** @type {Array<object>} */
    this.props = [];

    this.stats = {
      tier1Broken: 0,
      tier2Broken: 0,
      tier3Broken: 0,
      totalBroken: 0,
      collateralScore: 0,
    };

    this._geos = {
      t1Crate: new BoxGeometry(1.2, 1.2, 1.2),
      t1Barrier: new BoxGeometry(2.6, 0.96, 0.56),
      t2Glass: new BoxGeometry(3.6, 3.2, 0.36),
      t2Van: new BoxGeometry(2.2, 1.7, 4.2),
      t3Pylon: new CylinderGeometry(0.55, 0.78, 6.2, 6),
      debrisCube: new BoxGeometry(0.42, 0.42, 0.42),
    };

    const tex = getProceduralTextures();
    this._mats = {
      t1Crate: new MeshStandardMaterial({
        color: 0xf97316,
        map: tex.crate.map,
        bumpMap: tex.crate.bumpMap,
        bumpScale: 0.06,
        roughness: 0.44,
        metalness: 0.14,
      }),
      t1Barrier: new MeshStandardMaterial({
        color: 0xfacc15,
        map: tex.crate.map,
        bumpMap: tex.crate.bumpMap,
        bumpScale: 0.05,
        roughness: 0.42,
        metalness: 0.18,
      }),
      t2Glass: new MeshStandardMaterial({
        color: 0x38bdf8,
        map: tex.glassCyan.map,
        emissive: 0x0284c7,
        emissiveIntensity: 0.55,
        roughness: 0.08,
        metalness: 0.55,
        transparent: true,
        opacity: 0.78,
      }),
      t2Van: new MeshStandardMaterial({
        color: 0xe2e8f0,
        map: tex.runnerArmor.map,
        bumpMap: tex.runnerArmor.bumpMap,
        bumpScale: 0.03,
        roughness: 0.28,
        metalness: 0.45,
      }),
      t3Pylon: new MeshStandardMaterial({
        color: 0xff2e97,
        map: tex.industrialOrange.map,
        bumpMap: tex.industrialOrange.bumpMap,
        bumpScale: 0.06,
        emissive: 0x9d174d,
        emissiveIntensity: 0.65,
        roughness: 0.24,
        metalness: 0.52,
      }),
      debris: new MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, flatShading: true }),
    };

    // Bounded 1-draw-call instanced debris pool (slashes up to 160 draw calls -> 1!)
    this._dummy = new Object3D();
    this._tmpColor = new Color();
    this._debrisInst = new InstancedMesh(this._geos.debrisCube, this._mats.debris, MAX_DEBRIS);
    this._debrisInst.count = 0;
    this._debrisInst.frustumCulled = false;
    this._debrisInst.castShadow = false;
    this._debrisInst.receiveShadow = false;
    this.debrisGroup.add(this._debrisInst);

    this.debrisPool = Array.from({ length: MAX_DEBRIS }, () => ({
      active: false,
      life: 0,
      maxLife: 1.5,
      x: 0,
      y: -999,
      z: 0,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      baseScale: 1,
      colorHex: 0xffffff,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      floorY: 0,
    }));
    this._poolCursor = 0;
  }

  addChunkProps(chunkKey, propDefs) {
    for (const def of propDefs) {
      this._createPropInstance(def, false, chunkKey);
    }
  }

  removeChunkProps(chunkKey) {
    const keep = [];
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.chunkKey === chunkKey) {
        this.propGroup.remove(p.mesh);
      } else {
        keep.push(p);
      }
    }
    this.props = keep;
    if (this.physics) this.physics.removePropCollidersForChunk(chunkKey);
  }

  resetAllIntact() {
    for (const p of this.props) {
      if (p.dynamic) {
        this.propGroup.remove(p.mesh);
        if (p.collider) p.collider.active = false;
      } else {
        p.broken = false;
        p.mesh.visible = true;
        if (p.collider) p.collider.active = true;
      }
    }
    this.props = this.props.filter((p) => !p.dynamic);
    if (this.physics) {
      this.physics.propColliders = this.physics.propColliders.filter((pc) => !pc.propRef?.dynamic);
    }
    this.clearDebris();
    this.resetStats();
  }

  resetStats() {
    this.stats.tier1Broken = 0;
    this.stats.tier2Broken = 0;
    this.stats.tier3Broken = 0;
    this.stats.totalBroken = 0;
    this.stats.collateralScore = 0;
  }

  getCleanChaosRating() {
    if (this.stats.totalBroken === 0) return 'PURE CLEAN';
    if (this.stats.totalBroken <= 4) return 'CLEAN LINE';
    if (this.stats.totalBroken <= 12) return 'KINETIC';
    return 'CHAOS';
  }

  spawnProp(tier, pos, yaw = 0) {
    const kind = tier === 3 ? 'pylon' : tier === 2 ? 'glass' : 'crate';
    return this._createPropInstance({ tier, kind, x: pos.x, y: pos.y, z: pos.z, yaw }, true, null);
  }

  _createPropInstance(def, dynamic, chunkKey = null) {
    let geo = this._geos.t1Crate;
    let mat = this._mats.t1Crate;
    let halfW = 0.6;
    let halfH = 0.6;
    let halfD = 0.6;
    let colorHex = 0xf97316;
    let minSpeed = 12;

    if (def.tier === 1 && def.kind === 'barrier') {
      geo = this._geos.t1Barrier;
      mat = this._mats.t1Barrier;
      halfW = 1.3;
      halfH = 0.48;
      halfD = 0.28;
      colorHex = 0xfacc15;
      minSpeed = 11;
    } else if (def.tier === 2 && def.kind === 'van') {
      geo = this._geos.t2Van;
      mat = this._mats.t2Van;
      halfW = 1.1;
      halfH = 0.85;
      halfD = 2.1;
      colorHex = 0xe2e8f0;
      minSpeed = 24;
    } else if (def.tier === 2) {
      geo = this._geos.t2Glass;
      mat = this._mats.t2Glass;
      halfW = 1.8;
      halfH = 1.6;
      halfD = 0.22;
      colorHex = 0x38bdf8;
      minSpeed = 20;
    } else if (def.tier === 3) {
      geo = this._geos.t3Pylon;
      mat = this._mats.t3Pylon;
      halfW = 0.78;
      halfH = 3.1;
      halfD = 0.78;
      colorHex = 0xff2e97;
      minSpeed = 35;
    }

    const yaw = def.yaw ?? 0;
    const mesh = new Mesh(geo, mat);
    mesh.position.set(def.x, def.y + halfH, def.z);
    mesh.rotation.y = yaw;
    mesh.castShadow = def.tier >= 3; // Tier 1-2 props grounded cleanly via 1-draw-call ContactShadows!
    mesh.receiveShadow = true;
    this.propGroup.add(mesh);

    // Axis-aligned bounding extent accounting for rotation so solid collider encloses the prop cleanly
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    const extX = halfW * c + halfD * s;
    const extZ = halfW * s + halfD * c;

    const prop = {
      tier: def.tier,
      kind: def.kind || 'crate',
      x: def.x,
      y: def.y,
      z: def.z,
      extX,
      halfH,
      extZ,
      radius: Math.max(extX, extZ),
      colorHex,
      minSpeed,
      broken: false,
      dynamic,
      chunkKey,
      mesh,
      collider: null,
    };

    if (this.physics) {
      prop.collider = this.physics.addPropCollider({
        minX: def.x - extX,
        maxX: def.x + extX,
        minY: def.y,
        maxY: def.y + halfH * 2,
        minZ: def.z - extZ,
        maxZ: def.z + extZ,
        propRef: prop,
        chunkKey,
      });
    }

    this.props.push(prop);
    return prop;
  }

  /**
   * Checks high-speed impact BEFORE solid pushout slows the runner down;
   * slow impacts remain blocked by PhysicsWorld's solid propCollider (zero walkthrough!).
   */
  checkShattersBeforeMove(controller) {
    const px = controller.pos.x;
    const py = controller.pos.y;
    const pz = controller.pos.z;
    const spd = controller.horizontalSpeed;
    const isPhasing = (controller.phaseTimer || 0) > 0;
    const effectiveSpeed = isPhasing ? 999 : controller.isSliding ? spd + 9 : controller.isBoosting ? spd + 7 : spd;

    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.broken || effectiveSpeed < p.minSpeed) continue;

      const pad = controller.radius + (isPhasing ? 0.85 : 0.55);
      if (
        px >= p.x - p.extX - pad &&
        px <= p.x + p.extX + pad &&
        pz >= p.z - p.extZ - pad &&
        pz <= p.z + p.extZ + pad &&
        py < p.y + p.halfH * 2 + 0.25 &&
        py + controller.getActiveHeight() > p.y
      ) {
        this.shatterProp(p, controller.vel, controller);
      }
    }
  }

  update(dt, controller) {
    this.checkShattersBeforeMove(controller);

    let instCount = 0;
    for (let i = 0; i < this.debrisPool.length; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        continue;
      }
      d.vy -= 28 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < d.floorY + 0.21) {
        d.y = d.floorY + 0.21;
        d.vy = Math.abs(d.vy) * 0.44;
        d.vx *= 0.78;
        d.vz *= 0.78;
      }
      d.rotX += d.rx * dt;
      d.rotY += d.ry * dt;
      d.rotZ += d.rz * dt;
      const s = d.baseScale * Math.max(0.05, Math.min(1, d.life / 0.55));
      this._dummy.position.set(d.x, d.y, d.z);
      this._dummy.rotation.set(d.rotX, d.rotY, d.rotZ);
      this._dummy.scale.setScalar(s);
      this._dummy.updateMatrix();
      this._debrisInst.setMatrixAt(instCount, this._dummy.matrix);
      this._tmpColor.setHex(d.colorHex);
      this._debrisInst.setColorAt(instCount, this._tmpColor);
      instCount++;
    }

    this._debrisInst.count = instCount;
    if (instCount > 0) {
      this._debrisInst.instanceMatrix.needsUpdate = true;
      if (this._debrisInst.instanceColor) this._debrisInst.instanceColor.needsUpdate = true;
    }
  }

  shatterInRadius(center, radius, controller) {
    let count = 0;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      if (p.broken) continue;
      const d = Math.hypot(p.x - center.x, p.z - center.z);
      if (d <= radius) {
        this.shatterProp(p, { x: (p.x - center.x) * 3.5, y: 9, z: (p.z - center.z) * 3.5 }, controller);
        count++;
      }
    }
    return count;
  }

  shatterProp(prop, impactVel, controller) {
    if (prop.broken) return;
    prop.broken = true;
    prop.mesh.visible = false;
    if (prop.collider) {
      prop.collider.active = false;
    }

    this.stats.totalBroken++;
    if (prop.tier === 1) {
      this.stats.tier1Broken++;
      this.stats.collateralScore += 100;
    } else if (prop.tier === 2) {
      this.stats.tier2Broken++;
      this.stats.collateralScore += 350;
      controller?.triggerHitStop(0.032);
      controller?.bumpCombo('TIER 2 SHATTER');
    } else {
      this.stats.tier3Broken++;
      this.stats.collateralScore += 800;
      controller?.triggerHitStop(0.055);
      controller?.bumpCombo('TIER 3 DEMOLITION');
    }

    controller?.addOverdrive(prop.tier * 7);

    const shardCount = prop.tier === 3 ? 18 : prop.tier === 2 ? 12 : 8;
    for (let i = 0; i < shardCount; i++) {
      const d = this.debrisPool[this._poolCursor];
      this._poolCursor = (this._poolCursor + 1) % MAX_DEBRIS;

      d.active = true;
      d.maxLife = 1.2 + Math.random() * 0.9;
      d.life = d.maxLife;
      d.floorY = prop.y;
      d.colorHex = prop.colorHex;
      d.x = prop.x + (Math.random() - 0.5) * prop.extX * 1.6;
      d.y = prop.y + prop.halfH * (0.4 + Math.random() * 0.9);
      d.z = prop.z + (Math.random() - 0.5) * prop.extZ * 1.6;
      d.rotX = Math.random() * Math.PI;
      d.rotY = Math.random() * Math.PI;
      d.rotZ = Math.random() * Math.PI;
      d.baseScale = prop.tier === 3 ? 1.5 : prop.tier === 2 ? 1.15 : 0.85;

      const spread = prop.tier * 6.0 + 5.5;
      d.vx = (impactVel?.x || 0) * 0.58 + (Math.random() - 0.5) * spread;
      d.vy = 5.0 + Math.random() * (prop.tier * 4.8 + 4.5);
      d.vz = (impactVel?.z || 0) * 0.58 + (Math.random() - 0.5) * spread;
      d.rx = (Math.random() - 0.5) * 14;
      d.ry = (Math.random() - 0.5) * 14;
      d.rz = (Math.random() - 0.5) * 14;
    }

    this.eventBus.emit('destruction:shatter', {
      tier: prop.tier,
      kind: prop.kind,
      pos: { x: prop.x, y: prop.y + prop.halfH, z: prop.z },
      colorHex: prop.colorHex,
    });
  }

  getActiveDebrisCount() {
    let n = 0;
    for (let i = 0; i < this.debrisPool.length; i++) if (this.debrisPool[i].active) n++;
    return n;
  }

  getMaxDebrisCount() {
    return MAX_DEBRIS;
  }

  clearDebris() {
    for (let i = 0; i < this.debrisPool.length; i++) {
      this.debrisPool[i].active = false;
    }
    this._debrisInst.count = 0;
  }

  clearProps() {
    for (const p of this.props) {
      this.propGroup.remove(p.mesh);
    }
    this.props.length = 0;
    if (this.physics) this.physics.clearPropColliders();
  }

  dispose() {
    this.clearProps();
    this.clearDebris();
    this._debrisInst.dispose();
    for (const g of Object.values(this._geos)) g.dispose();
    for (const m of Object.values(this._mats)) m.dispose();
    this.scene.remove(this.propGroup);
    this.scene.remove(this.debrisGroup);
  }
}
