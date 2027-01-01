import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  RingGeometry,
} from 'three';

const MAX_PEDS = 64;

const PED_STATES = {
  STROLL: 'STROLL',
  NOTICE: 'NOTICE',
  REACT: 'REACT',
  RESCUED: 'RESCUED',
  STAGGER: 'STAGGER',
};

const ROLE_COLORS = {
  commuter: 0x64748b,
  filmer: 0x0ea5e9,
  vendor: 0xf59e0b,
  civilian: 0x22c55e,
};

const DISPATCH_META = {
  ledge: { label: 'LEDGE EXTRACTION', verb: 'EXTRACT CIVILIAN', color: 0x22c55e },
  hazard: { label: 'HAZARD CONTAINMENT', verb: 'EMP CONTAIN', color: 0xf59e0b },
  pursuit: { label: 'PURSUIT INTERCEPTION', verb: 'TACKLE GETAWAY', color: 0xef4444 },
  heist: { label: 'HEIST TAKEDOWN', verb: 'NEUTRALIZE CREW', color: 0xff2e97 },
  escort: { label: 'EVACUATION ESCORT', verb: 'CLEAR & ESCORT', color: 0x06b6d4 },
  standoff: { label: 'VERTICAL STANDOFF', verb: 'BREACH STANDOFF', color: 0xa855f7 },
};

/**
 * Reactive Urban Crowds (InstancedMesh batched -> 2 draw calls total for up to 64 pedestrians!)
 * + Emergent Rescue/Crime-Fighting Dispatches with staggered decimated AI updates.
 */
export class CrowdAndDispatchSystem {
  constructor({ scene, eventBus, simConfig, destruction }) {
    this.scene = scene;
    this.eventBus = eventBus;
    this.config = simConfig;
    this.destruction = destruction;

    this.dispatchGroup = new Group();
    this.scene.add(this.dispatchGroup);

    this.pedestrians = [];
    this.dispatches = [];
    this._aiTickCounter = 0;

    this.bypassDispatches = false;
    this.inRangeDispatch = null;
    this.nearestDispatchInfo = null;

    this.stats = {
      rescuesCompleted: 0,
      dispatchesCleared: 0,
      nearMisses: 0,
      staggers: 0,
    };

    // Instanced pedestrian meshes (slashes up to 64 individual draw calls down to 2!)
    this._pedBodyGeo = new BoxGeometry(0.46, 0.92, 0.28);
    this._pedHeadGeo = new BoxGeometry(0.28, 0.28, 0.28);
    this._pedBodyMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, flatShading: true });
    this._pedHeadMat = new MeshStandardMaterial({ color: 0xfde68a, roughness: 0.6, flatShading: true });

    this._bodyInst = new InstancedMesh(this._pedBodyGeo, this._pedBodyMat, MAX_PEDS);
    this._bodyInst.count = 0;
    this._bodyInst.castShadow = false;
    this._bodyInst.frustumCulled = false;

    this._headInst = new InstancedMesh(this._pedHeadGeo, this._pedHeadMat, MAX_PEDS);
    this._headInst.count = 0;
    this._headInst.frustumCulled = false;

    this.scene.add(this._bodyInst);
    this.scene.add(this._headInst);

    this._dummy = new Object3D();
    this._tmpColor = new Color();

    // Shared dispatch geometries & materials
    this._beaconBeamGeo = new CylinderGeometry(0.18, 0.72, 26, 8, 1, true);
    this._beaconRingGeo = new RingGeometry(1.1, 1.5, 20);
    this._beaconRingGeo.rotateX(-Math.PI / 2);
    this._targetGeo = new OctahedronGeometry(0.85, 0);

    this._dispatchMats = {};
    for (const [type, meta] of Object.entries(DISPATCH_META)) {
      this._dispatchMats[type] = {
        beam: new MeshBasicMaterial({
          color: meta.color,
          transparent: true,
          opacity: 0.26,
          side: DoubleSide,
          depthWrite: false,
        }),
        solid: new MeshStandardMaterial({
          color: meta.color,
          emissive: meta.color,
          emissiveIntensity: 0.9,
          flatShading: true,
        }),
      };
    }
  }

  setBypassDispatches(bypass) {
    this.bypassDispatches = Boolean(bypass);
    this.dispatchGroup.visible = !this.bypassDispatches;
    if (this.bypassDispatches) {
      this.inRangeDispatch = null;
      this.nearestDispatchInfo = null;
    }
  }

  clearAll() {
    this._clearEntities();
    this.resetStats();
  }

  resetStats() {
    this.stats.rescuesCompleted = 0;
    this.stats.dispatchesCleared = 0;
    this.stats.nearMisses = 0;
    this.stats.staggers = 0;
    this.inRangeDispatch = null;
    this.nearestDispatchInfo = null;
  }

  resetLiveEntities() {
    this.resetStats();
    // Keep chunk entities intact, remove Sandbox dynamic spawns, re-activate resolved dispatches
    const keepPeds = this.pedestrians.filter((p) => !p.dynamic);
    this.pedestrians = keepPeds;
    this._rebuildPedestrianColors();
    const keepDisps = [];
    for (const d of this.dispatches) {
      if (d.dynamic) {
        this.dispatchGroup.remove(d.group);
      } else {
        d.resolved = false;
        d.group.visible = true;
        keepDisps.push(d);
      }
    }
    this.dispatches = keepDisps;
    this._syncPedestrianInstances(0);
    this.dispatchGroup.visible = !this.bypassDispatches;
  }

  addChunkEntities(chunkKey, crowdDefs, dispatchDefs) {
    for (const def of crowdDefs) {
      this._spawnPedestrian(def, false, chunkKey);
    }
    for (const def of dispatchDefs) {
      this._spawnDispatch(def, false, chunkKey);
    }
    this._syncPedestrianInstances(0);
  }

  removeChunkEntities(chunkKey) {
    const prevPedLen = this.pedestrians.length;
    this.pedestrians = this.pedestrians.filter((p) => p.chunkKey !== chunkKey);
    if (this.pedestrians.length !== prevPedLen) {
      this._rebuildPedestrianColors();
      this._syncPedestrianInstances(0);
    }

    const keepDisps = [];
    for (const d of this.dispatches) {
      if (d.chunkKey === chunkKey) {
        this.dispatchGroup.remove(d.group);
      } else {
        keepDisps.push(d);
      }
    }
    this.dispatches = keepDisps;
  }

  _rebuildPedestrianColors() {
    for (let i = 0; i < this.pedestrians.length; i++) {
      this.pedestrians[i].bucket = i % 4;
      this._tmpColor.setHex(ROLE_COLORS[this.pedestrians[i].role] || ROLE_COLORS.commuter);
      this._bodyInst.setColorAt(i, this._tmpColor);
    }
    if (this._bodyInst.instanceColor) this._bodyInst.instanceColor.needsUpdate = true;
  }

  spawnCivilianAt(pos) {
    this._spawnPedestrian({ role: 'civilian', x: pos.x, y: pos.y, z: pos.z, patrolSpan: 3 }, true, null);
    this._syncPedestrianInstances(0);
    return this._spawnDispatch({ type: 'ledge', x: pos.x, y: pos.y, z: pos.z, radius: 5.5 }, true, null);
  }

  spawnGetawayAt(pos) {
    return this._spawnDispatch({ type: 'pursuit', x: pos.x, y: pos.y, z: pos.z, radius: 6.0, speed: 12 }, true, null);
  }

  _spawnPedestrian(def, dynamic, chunkKey = null) {
    let idx = this.pedestrians.length;
    const role = def.role || 'commuter';

    if (idx >= MAX_PEDS) {
      if (!dynamic) return null;
      // Recycle farthest non-dynamic pedestrian slot so Sandbox Spawn Civilian always shows a civilian!
      let farIdx = -1;
      let farDistSq = -1;
      for (let i = 0; i < this.pedestrians.length; i++) {
        const p = this.pedestrians[i];
        if (p.dynamic) continue;
        const dSq = (p.x - def.x) * (p.x - def.x) + (p.z - def.z) * (p.z - def.z);
        if (dSq > farDistSq) {
          farDistSq = dSq;
          farIdx = i;
        }
      }
      if (farIdx < 0) farIdx = 0;
      idx = farIdx;
    }

    this._tmpColor.setHex(ROLE_COLORS[role] || ROLE_COLORS.commuter);
    this._bodyInst.setColorAt(idx, this._tmpColor);
    if (this._bodyInst.instanceColor) this._bodyInst.instanceColor.needsUpdate = true;

    const ped = {
      role,
      originX: def.x,
      originZ: def.z,
      x: def.x,
      y: def.y,
      z: def.z,
      rotY: 0,
      patrolSpan: def.patrolSpan ?? 4.5,
      patrolAngle: Math.random() * Math.PI * 2,
      state: PED_STATES.STROLL,
      stateTimer: 0,
      nearMissCooldown: 0,
      bucket: idx % 4,
      dynamic,
      chunkKey,
    };
    if (idx < this.pedestrians.length) {
      this.pedestrians[idx] = ped;
    } else {
      this.pedestrians.push(ped);
    }
    this._bodyInst.count = this.pedestrians.length;
    this._headInst.count = this.pedestrians.length;
    return ped;
  }

  _syncPedestrianInstances(timeSec) {
    const count = this.pedestrians.length;
    this._bodyInst.count = count;
    this._headInst.count = count;
    if (count === 0) return;

    const d = this._dummy;
    for (let i = 0; i < count; i++) {
      const p = this.pedestrians[i];
      const hop = p.state === PED_STATES.REACT ? Math.abs(Math.sin(timeSec * 9 + i)) * 0.42 : 0;
      const tilt = p.state === PED_STATES.STAGGER ? Math.sin(timeSec * 14) * 0.45 : 0;

      d.position.set(p.x, p.y + 0.62 + hop, p.z);
      d.rotation.set(0, p.rotY, tilt);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this._bodyInst.setMatrixAt(i, d.matrix);

      d.position.set(p.x, p.y + 1.28 + hop, p.z);
      d.updateMatrix();
      this._headInst.setMatrixAt(i, d.matrix);
    }
    this._bodyInst.instanceMatrix.needsUpdate = true;
    this._headInst.instanceMatrix.needsUpdate = true;
  }

  _spawnDispatch(def, dynamic, chunkKey = null) {
    const type = DISPATCH_META[def.type] ? def.type : 'ledge';
    const meta = DISPATCH_META[type];
    const mats = this._dispatchMats[type];

    const group = new Group();
    group.position.set(def.x, def.y, def.z);

    const beam = new Mesh(this._beaconBeamGeo, mats.beam);
    beam.position.y = 13;
    group.add(beam);

    const ring = new Mesh(this._beaconRingGeo, mats.solid);
    ring.position.y = 0.08;
    group.add(ring);

    const marker = new Mesh(this._targetGeo, mats.solid);
    marker.position.y = 1.65;
    group.add(marker);

    this.dispatchGroup.add(group);

    this._nextDispatchId = (this._nextDispatchId || 0) + 1;
    const disp = {
      id: `disp_${chunkKey || 'dyn'}_${this._nextDispatchId}`,
      type,
      label: meta.label,
      verb: meta.verb,
      colorHex: meta.color,
      x: def.x,
      y: def.y,
      z: def.z,
      originX: def.x,
      originZ: def.z,
      radius: def.radius ?? 5.5,
      patrolSpeed: def.speed ?? (type === 'pursuit' ? 11 : 0),
      patrolPhase: Math.random() * Math.PI * 2,
      resolved: false,
      dynamic,
      chunkKey,
      group,
      marker,
      ring,
    };
    this.dispatches.push(disp);
    return disp;
  }

  update(dt, controller, actJustPressed, timeSec) {
    this._aiTickCounter++;
    const bucket = this._aiTickCounter % 4;
    const mode = this.config.crowdMode || 'reactive';

    const px = controller.pos.x;
    const py = controller.pos.y;
    const pz = controller.pos.z;
    const spd = controller.horizontalSpeed;

    // 1. Staggered decimated pedestrian AI update
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.nearMissCooldown > 0) p.nearMissCooldown = Math.max(0, p.nearMissCooldown - dt);
      if (p.bucket !== bucket) continue;

      const stepDt = dt * 4;
      const dx = px - p.x;
      const dz = pz - p.z;
      const distSq = dx * dx + dz * dz;
      const dy = Math.abs(py - p.y);

      if (p.stateTimer > 0) {
        p.stateTimer -= stepDt;
        if (p.stateTimer <= 0 && p.state !== PED_STATES.RESCUED) {
          p.state = PED_STATES.STROLL;
        }
      }

      if (dy < 3.0 && distSq < 256) {
        const dist = Math.sqrt(distSq);
        if (dist < 14) p.rotY = Math.atan2(dx, dz);

        const gustRadius = spd >= 34 ? 6.2 : 3.8;
        if (dist < 1.15 && mode !== 'phase' && mode !== 'cheer' && spd > 12) {
          if (p.state !== PED_STATES.STAGGER) {
            p.state = PED_STATES.STAGGER;
            p.stateTimer = 2.0;
            this.stats.staggers++;
          }
        } else if (dist < gustRadius && spd >= 22 && p.nearMissCooldown <= 0) {
          p.nearMissCooldown = 3.2;
          p.state = PED_STATES.REACT;
          p.stateTimer = 2.4;
          p.rotY += Math.PI * 1.4; // spun around by the Speed Force slipstream gust!
          this.stats.nearMisses++;
          controller.addOverdrive(14);
          controller.bumpCombo(spd >= 42 ? 'WIND-SHOCK SKIM' : 'PED SKIM', spd >= 42 ? 175 : 150);
          this.eventBus.emit('crowd:nearMiss', {
            pos: { x: p.x, y: p.y + 1.2, z: p.z },
            role: p.role,
            windShock: spd >= 34,
          });
        } else if (dist < 12 && p.state === PED_STATES.STROLL) {
          p.state = mode === 'cheer' ? PED_STATES.REACT : PED_STATES.NOTICE;
          p.stateTimer = 1.6;
        }
      } else if (p.state === PED_STATES.STROLL) {
        p.patrolAngle += stepDt * 0.55;
        p.x = p.originX + Math.cos(p.patrolAngle) * p.patrolSpan;
        p.z = p.originZ + Math.sin(p.patrolAngle) * (p.patrolSpan * 0.45);
      }
    }

    this._syncPedestrianInstances(timeSec);

    // 2. Emergent Rescue / Crime-Fighting Dispatches
    if (this.bypassDispatches) {
      this.inRangeDispatch = null;
      this.nearestDispatchInfo = null;
      return;
    }

    if (mode === 'chaos' && this._aiTickCounter % 240 === 0) {
      for (const d of this.dispatches) {
        if (d.resolved) {
          d.resolved = false;
          d.group.visible = true;
        }
      }
    }

    let closest = null;
    let closestDist = Infinity;
    let activeInRange = null;

    for (let i = 0; i < this.dispatches.length; i++) {
      const d = this.dispatches[i];
      if (d.resolved) continue;

      if (d.patrolSpeed > 0) {
        d.patrolPhase += dt * 1.1;
        d.x = d.originX + Math.sin(d.patrolPhase) * 6.5;
        d.z = d.originZ + Math.cos(d.patrolPhase * 0.7) * 5.0;
        d.group.position.x = d.x;
        d.group.position.z = d.z;
      }

      d.marker.rotation.y = timeSec * 2.6;
      d.marker.position.y = 1.65 + Math.sin(timeSec * 4 + i) * 0.28;
      d.ring.scale.setScalar(1 + Math.sin(timeSec * 5 + i) * 0.12);

      const dist = Math.hypot(px - d.x, (py - d.y) * 0.65, pz - d.z);
      if (dist < closestDist) {
        closestDist = dist;
        closest = d;
      }
      if (dist <= d.radius) {
        activeInRange = d;
      }
    }

    this.inRangeDispatch = activeInRange;
    this.nearestDispatchInfo = closest
      ? {
          id: closest.id,
          type: closest.type,
          label: closest.label,
          verb: closest.verb,
          x: closest.x,
          y: closest.y,
          z: closest.z,
          distance: Math.round(closestDist),
          inRange: Boolean(activeInRange && activeInRange.id === closest.id),
          colorHex: closest.colorHex,
        }
      : null;

    if (actJustPressed && activeInRange) {
      this._resolveDispatch(activeInRange, controller);
    }
  }

  _resolveDispatch(disp, controller) {
    disp.resolved = true;
    disp.group.visible = false;
    this.stats.dispatchesCleared++;
    if (disp.type === 'ledge' || disp.type === 'escort') {
      this.stats.rescuesCompleted++;
    }

    if (this.destruction && (disp.type === 'hazard' || disp.type === 'heist' || disp.type === 'standoff')) {
      this.destruction.shatterInRadius(disp, 9.0, controller);
    }
    controller.addOverdrive(50);
    controller.triggerHitStop(0.05);

    for (const p of this.pedestrians) {
      if (Math.hypot(p.x - disp.x, p.z - disp.z) < 9) {
        p.state = PED_STATES.RESCUED;
      }
    }

    this.eventBus.emit('dispatch:resolved', {
      id: disp.id,
      type: disp.type,
      label: disp.label,
      pos: { x: disp.x, y: disp.y + 1.5, z: disp.z },
      colorHex: disp.colorHex,
    });
  }

  _clearEntities() {
    this.pedestrians.length = 0;
    this._bodyInst.count = 0;
    this._headInst.count = 0;
    for (const d of this.dispatches) this.dispatchGroup.remove(d.group);
    this.dispatches.length = 0;
  }

  dispose() {
    this._clearEntities();
    this._pedBodyGeo.dispose();
    this._pedHeadGeo.dispose();
    this._pedBodyMat.dispose();
    this._pedHeadMat.dispose();
    this._beaconBeamGeo.dispose();
    this._beaconRingGeo.dispose();
    this._targetGeo.dispose();
    for (const pair of Object.values(this._dispatchMats)) {
      pair.beam.dispose();
      pair.solid.dispose();
    }
    this.scene.remove(this._bodyInst);
    this.scene.remove(this._headInst);
    this.scene.remove(this.dispatchGroup);
  }
}
