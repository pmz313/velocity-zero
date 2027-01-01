/**
 * Pure simulation collision & trigger world (decoupled from Three.js scene graph).
 * Features:
 * - 2D Spatial Hash Grid (24m cells) for O(1) collision & raycast lookups across infinite voxel cities
 * - Per-chunk tagging & O(1) unload (`removeChunk(chunkKey)`) for Minecraft-style infinite streaming
 * - Solid AABBs with exact horizontal, ceiling, top-surface, and 90° vertical wall-climb queries
 * - Full 3D solid sloped ramps (walkable slope top, solid side walls & solid back face)
 * - Dynamic standable/solid destructible prop colliders
 * - Exact downward raycasts for strict zero-coyote-time grounding & camera pullback
 */

const CELL_SIZE = 24;

export class PhysicsWorld {
  constructor() {
    /** @type {Array<object>} */
    this.solids = [];
    /** @type {Array<object>} */
    this.ramps = [];
    /** @type {Array<object>} */
    this.triggers = [];
    /** @type {Array<object>} */
    this.propColliders = [];
    /** @type {Array<object>} */
    this.waterZones = [];
    /** @type {Array<object>} */
    this.rails = [];

    /** @type {Map<string, Array<object>>} */
    this._solidGrid = new Map();
    /** @type {Array<object>} */
    this._largeSolids = [];
    this._queryStamp = 1;
    this._nextId = 1;
  }

  clear() {
    this.solids.length = 0;
    this.ramps.length = 0;
    this.triggers.length = 0;
    this.propColliders.length = 0;
    this.waterZones.length = 0;
    this.rails.length = 0;
    this._solidGrid.clear();
    this._largeSolids.length = 0;
    this._nextId = 1;
  }

  _cellKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _indexSolid(box) {
    const spanX = box.maxX - box.minX;
    const spanZ = box.maxZ - box.minZ;
    if (spanX > 96 || spanZ > 96) {
      this._largeSolids.push(box);
      return;
    }
    const minCx = Math.floor(box.minX / CELL_SIZE);
    const maxCx = Math.floor(box.maxX / CELL_SIZE);
    const minCz = Math.floor(box.minZ / CELL_SIZE);
    const maxCz = Math.floor(box.maxZ / CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = this._cellKey(cx, cz);
        let bucket = this._solidGrid.get(key);
        if (!bucket) {
          bucket = [];
          this._solidGrid.set(key, bucket);
        }
        bucket.push(box);
      }
    }
  }

  _rebuildSolidGrid() {
    this._solidGrid.clear();
    this._largeSolids.length = 0;
    for (let i = 0; i < this.solids.length; i++) {
      this._indexSolid(this.solids[i]);
    }
  }

  _querySolidsNear(x, z, r, out) {
    out.length = 0;
    const stamp = ++this._queryStamp;
    for (let i = 0; i < this._largeSolids.length; i++) {
      const b = this._largeSolids[i];
      b._q = stamp;
      out.push(b);
    }
    const minCx = Math.floor((x - r) / CELL_SIZE);
    const maxCx = Math.floor((x + r) / CELL_SIZE);
    const minCz = Math.floor((z - r) / CELL_SIZE);
    const maxCz = Math.floor((z + r) / CELL_SIZE);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this._solidGrid.get(this._cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (b._q !== stamp) {
            b._q = stamp;
            out.push(b);
          }
        }
      }
    }
    return out;
  }

  addBox({
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    tag = 'building',
    wallRunnable = true,
    dynamic = false,
    chunkKey = null,
  }) {
    const id = this._nextId++;
    const box = { id, kind: 'box', minX, maxX, minY, maxY, minZ, maxZ, tag, wallRunnable, dynamic, chunkKey, _q: 0 };
    this.solids.push(box);
    this._indexSolid(box);
    return box;
  }

  addRamp({ minX, maxX, minZ, maxZ, baseY, topY, dir = '-z', tag = 'ramp', dynamic = false, chunkKey = null }) {
    const id = this._nextId++;
    const ramp = { id, kind: 'ramp', minX, maxX, minZ, maxZ, baseY, topY, dir, tag, dynamic, chunkKey };
    this.ramps.push(ramp);
    return ramp;
  }

  addPropCollider({ minX, maxX, minY, maxY, minZ, maxZ, propRef, chunkKey = null }) {
    const id = this._nextId++;
    const pc = { id, kind: 'prop', minX, maxX, minY, maxY, minZ, maxZ, propRef, chunkKey, active: true };
    this.propColliders.push(pc);
    return pc;
  }

  clearPropColliders() {
    this.propColliders.length = 0;
  }

  removePropCollidersForChunk(chunkKey) {
    this.propColliders = this.propColliders.filter((pc) => pc.chunkKey !== chunkKey);
  }

  addTrigger({ type, x, y, z, rx, ry, rz, data = {}, dynamic = false, chunkKey = null }) {
    const id = this._nextId++;
    const trig = { id, type, x, y, z, rx, ry, rz, data, dynamic, chunkKey };
    this.triggers.push(trig);
    return trig;
  }

  addWaterZone({ minX, maxX, minZ, maxZ, surfaceY = -0.35, floorY = -6.0, shoreY = 0.0, chunkKey = null }) {
    const id = this._nextId++;
    const wz = { id, kind: 'water', minX, maxX, minZ, maxZ, surfaceY, floorY, shoreY, chunkKey };
    this.waterZones.push(wz);
    return wz;
  }

  sampleWaterAt(x, z) {
    for (let i = 0; i < this.waterZones.length; i++) {
      const w = this.waterZones[i];
      if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ) {
        return w;
      }
    }
    return null;
  }

  /**
   * Computes the closest dry lakeside promenade / shore point outside `waterZone`
   * so a runner who sinks in the lake respawns right on the nearest shoreline!
   */
  findNearestDryShore(x, z, waterZone) {
    if (!waterZone) return null;
    const pad = 4.2;
    const clampX = Math.max(waterZone.minX + 6, Math.min(waterZone.maxX - 6, x));
    const clampZ = Math.max(waterZone.minZ + 6, Math.min(waterZone.maxZ - 6, z));

    const candidates = [
      // South shore (facing South inland away from lake)
      { x: clampX, y: waterZone.shoreY + 0.5, z: waterZone.maxZ + pad, yaw: 0 },
      // North shore (facing North inland away from lake)
      { x: clampX, y: waterZone.shoreY + 0.5, z: waterZone.minZ - pad, yaw: Math.PI },
      // West shore (facing West inland away from lake)
      { x: waterZone.minX - pad, y: waterZone.shoreY + 0.5, z: clampZ, yaw: -Math.PI * 0.5 },
      // East shore (facing East inland away from lake)
      { x: waterZone.maxX + pad, y: waterZone.shoreY + 0.5, z: clampZ, yaw: Math.PI * 0.5 },
    ];

    let best = candidates[0];
    let bestDistSq = Infinity;
    for (const c of candidates) {
      const dSq = (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = c;
      }
    }
    return best;
  }

  /**
   * Registers a grindable 3D polyline rail or suspension cable (arc-length parameterized).
   */
  addRail({ points, radius = 0.72, tag = 'rail', chunkKey = null, dynamic = false }) {
    if (!Array.isArray(points) || points.length < 2) return null;
    const pts = points.map((p) => ({ x: p.x, y: p.y, z: p.z }));
    const cumDist = [0];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let total = 0;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
      if (i > 0) {
        const prev = pts[i - 1];
        total += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
        cumDist.push(total);
      }
    }
    if (total < 1.0) return null;

    const id = this._nextId++;
    const rail = {
      id,
      kind: 'rail',
      points: pts,
      cumDist,
      totalLength: total,
      radius,
      tag,
      chunkKey,
      dynamic,
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
    };
    this.rails.push(rail);
    return rail;
  }

  sampleRailAtDistance(rail, dist) {
    const clamped = Math.max(0, Math.min(rail.totalLength, dist));
    const cum = rail.cumDist;
    const pts = rail.points;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= clamped) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const segLen = Math.max(1e-5, cum[hi] - cum[lo]);
    const t = Math.max(0, Math.min(1, (clamped - cum[lo]) / segLen));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    return {
      x: a.x + dx * t,
      y: a.y + dy * t,
      z: a.z + dz * t,
      tx: dx / len,
      ty: dy / len,
      tz: dz / len,
      dist: clamped,
    };
  }

  findGrindRail(pos, snapRadius = 1.05) {
    let best = null;
    let bestDistSq = Infinity;

    for (let rIdx = 0; rIdx < this.rails.length; rIdx++) {
      const rail = this.rails[rIdx];
      const pad = rail.radius + snapRadius;
      if (
        pos.x < rail.minX - pad ||
        pos.x > rail.maxX + pad ||
        pos.y < rail.minY - 1.2 ||
        pos.y > rail.maxY + 1.55 ||
        pos.z < rail.minZ - pad ||
        pos.z > rail.maxZ + pad
      ) {
        continue;
      }

      const pts = rail.points;
      const cum = rail.cumDist;
      const maxSq = pad * pad;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const abz = b.z - a.z;
        const abLenSq = abx * abx + aby * aby + abz * abz;
        if (abLenSq < 1e-6) continue;

        const apx = pos.x - a.x;
        const apy = pos.y - a.y;
        const apz = pos.z - a.z;
        const t = Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / abLenSq));
        const cx = a.x + abx * t;
        const cy = a.y + aby * t;
        const cz = a.z + abz * t;

        // Require feet near or above rail (don't snap up from deep underneath)
        const dy = pos.y - cy;
        if (dy < -0.55 || dy > 1.35) continue;

        const dSq = (pos.x - cx) * (pos.x - cx) + dy * dy + (pos.z - cz) * (pos.z - cz);
        if (dSq <= maxSq && dSq < bestDistSq) {
          const segLen = Math.sqrt(abLenSq);
          bestDistSq = dSq;
          best = {
            rail,
            distAlong: cum[i] + segLen * t,
            point: { x: cx, y: cy, z: cz },
            tangent: { x: abx / segLen, y: aby / segLen, z: abz / segLen },
            distSq: dSq,
          };
        }
      }
    }

    return best;
  }

  /**
   * Unloads all solids, ramps, triggers, prop colliders, water zones, and rails owned by a streaming chunk.
   */
  removeChunk(chunkKey) {
    const prevSolids = this.solids.length;
    this.solids = this.solids.filter((s) => s.chunkKey !== chunkKey);
    this.ramps = this.ramps.filter((r) => r.chunkKey !== chunkKey);
    this.triggers = this.triggers.filter((t) => t.chunkKey !== chunkKey);
    this.propColliders = this.propColliders.filter((pc) => pc.chunkKey !== chunkKey);
    this.waterZones = this.waterZones.filter((w) => w.chunkKey !== chunkKey);
    this.rails = this.rails.filter((r) => r.chunkKey !== chunkKey);
    if (this.solids.length !== prevSolids) {
      this._rebuildSolidGrid();
    }
  }

  removeDynamic() {
    this.solids = this.solids.filter((s) => !s.dynamic);
    this.ramps = this.ramps.filter((r) => !r.dynamic);
    this.triggers = this.triggers.filter((t) => !t.dynamic);
    this.rails = this.rails.filter((r) => !r.dynamic);
    this._rebuildSolidGrid();
  }

  sampleRampHeight(ramp, x, z, expand = 0) {
    if (
      x < ramp.minX - expand ||
      x > ramp.maxX + expand ||
      z < ramp.minZ - expand ||
      z > ramp.maxZ + expand
    ) {
      return null;
    }
    const cx = Math.min(ramp.maxX, Math.max(ramp.minX, x));
    const cz = Math.min(ramp.maxZ, Math.max(ramp.minZ, z));
    let t = 0;
    if (ramp.dir === '-z') {
      t = (ramp.maxZ - cz) / Math.max(0.001, ramp.maxZ - ramp.minZ);
    } else if (ramp.dir === '+z') {
      t = (cz - ramp.minZ) / Math.max(0.001, ramp.maxZ - ramp.minZ);
    } else if (ramp.dir === '+x') {
      t = (cx - ramp.minX) / Math.max(0.001, ramp.maxX - ramp.minX);
    } else {
      t = (ramp.maxX - cx) / Math.max(0.001, ramp.maxX - ramp.minX);
    }
    t = Math.min(1, Math.max(0, t));
    return ramp.baseY + (ramp.topY - ramp.baseY) * t;
  }

  getRampNormal(ramp) {
    const rise = ramp.topY - ramp.baseY;
    const run = ramp.dir === '-z' || ramp.dir === '+z' ? ramp.maxZ - ramp.minZ : ramp.maxX - ramp.minX;
    const len = Math.hypot(rise, run) || 1;
    if (ramp.dir === '-z') return { x: 0, y: run / len, z: rise / len };
    if (ramp.dir === '+z') return { x: 0, y: run / len, z: -rise / len };
    if (ramp.dir === '+x') return { x: -rise / len, y: run / len, z: 0 };
    return { x: rise / len, y: run / len, z: 0 };
  }

  raycastDown(x, startY, z, maxDist, footRadius = 0.28) {
    let bestY = -Infinity;
    let bestHit = null;

    const candidates = this._tmpRayCandidates || (this._tmpRayCandidates = []);
    this._querySolidsNear(x, z, footRadius + 1.0, candidates);

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (x + footRadius < b.minX || x - footRadius > b.maxX || z + footRadius < b.minZ || z - footRadius > b.maxZ) {
        continue;
      }
      if (b.maxY <= startY + 0.08 && b.maxY >= startY - maxDist && b.maxY > bestY) {
        bestY = b.maxY;
        bestHit = {
          y: b.maxY,
          distance: Math.max(0, startY - b.maxY),
          normal: { x: 0, y: 1, z: 0 },
          tag: b.tag,
          id: b.id,
        };
      }
    }

    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      const ry = this.sampleRampHeight(r, x, z, footRadius);
      if (ry !== null && ry <= startY + 0.42 && ry >= startY - maxDist && ry > bestY) {
        bestY = ry;
        bestHit = {
          y: ry,
          distance: Math.max(0, startY - ry),
          normal: this.getRampNormal(r),
          tag: r.tag,
          id: r.id,
        };
      }
    }

    for (let i = 0; i < this.propColliders.length; i++) {
      const pc = this.propColliders[i];
      if (!pc.active) continue;
      if (x + footRadius < pc.minX || x - footRadius > pc.maxX || z + footRadius < pc.minZ || z - footRadius > pc.maxZ) {
        continue;
      }
      if (pc.maxY <= startY + 0.08 && pc.maxY >= startY - maxDist && pc.maxY > bestY) {
        bestY = pc.maxY;
        bestHit = {
          y: pc.maxY,
          distance: Math.max(0, startY - pc.maxY),
          normal: { x: 0, y: 1, z: 0 },
          tag: 'prop',
          id: pc.id,
        };
      }
    }

    return bestHit;
  }

  findClimbableWall(pos, dirX, dirZ, maxDist = 1.15, radius = 0.42, minIntoWall = 0.72) {
    const candidates = this._tmpWallCandidates || (this._tmpWallCandidates = []);
    this._querySolidsNear(pos.x, pos.z, maxDist + radius + 1.5, candidates);

    const probeY = pos.y + 0.9;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (!b.wallRunnable) continue;
      if (b.maxY - b.minY < 2.2) continue;
      if (probeY < b.minY - 0.3 || pos.y > b.maxY + 0.35) continue;

      const cx = Math.min(b.maxX, Math.max(b.minX, pos.x));
      const cz = Math.min(b.maxZ, Math.max(b.minZ, pos.z));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist + radius || dist < 1e-5) continue;

      let nx = 0;
      let nz = 0;
      if (Math.abs(dx) >= Math.abs(dz)) {
        nx = Math.sign(dx) || 1;
      } else {
        nz = Math.sign(dz) || 1;
      }

      const intoWall = -(dirX * nx + dirZ * nz);
      if (intoWall < minIntoWall) continue;

      const surfaceDist = Math.abs(nx !== 0 ? pos.x - cx : pos.z - cz);
      if (surfaceDist < bestScore) {
        bestScore = surfaceDist;
        best = {
          box: b,
          normal: { x: nx, z: nz },
          contactX: cx,
          contactZ: cz,
          dist: surfaceDist,
          topY: b.maxY,
          intoWall,
        };
      }
    }

    return best;
  }

  /**
   * Finds a tall wallRunnable facade beside the runner suitable for magnetic lateral wall-running.
   * Accepts parallel or shallow-glancing approaches (never competes with head-on 90° wall-climbing).
   */
  findLateralWall(pos, velX, velZ, maxDist = 0.95, radius = 0.42, ignoreBoxId = -1) {
    const candidates = this._tmpWallCandidates || (this._tmpWallCandidates = []);
    this._querySolidsNear(pos.x, pos.z, maxDist + radius + 1.5, candidates);

    const spd = Math.hypot(velX, velZ);
    if (spd < 6.0) return null;
    const dirX = velX / spd;
    const dirZ = velZ / spd;

    const probeY = pos.y + 0.95;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (!b.wallRunnable || b.id === ignoreBoxId) continue;
      if (b.maxY - b.minY < 3.0) continue;
      if (probeY < b.minY + 0.25 || pos.y > b.maxY - 0.55) continue;

      const cx = Math.min(b.maxX, Math.max(b.minX, pos.x));
      const cz = Math.min(b.maxZ, Math.max(b.minZ, pos.z));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist + radius || dist < 1e-5) continue;

      let nx = 0;
      let nz = 0;
      if (Math.abs(dx) >= Math.abs(dz)) {
        nx = Math.sign(dx) || 1;
      } else {
        nz = Math.sign(dz) || 1;
      }

      // Ensure runner is actually beside the facade span (not floating past its corner)
      const faceMargin = 0.2;
      if (Math.abs(nx) > 0.5) {
        if (pos.z < b.minZ + faceMargin || pos.z > b.maxZ - faceMargin) continue;
      } else {
        if (pos.x < b.minX + faceMargin || pos.x > b.maxX - faceMargin) continue;
      }

      const intoWall = -(dirX * nx + dirZ * nz);
      // Reject head-on approaches (>= 0.72 belongs to 90° climb) and steep retreats away from wall
      if (intoWall >= 0.72 || intoWall < -0.35) continue;

      // Tangent axis along the wall face (+1 right-hand when facing into wall -n)
      const tangX = nz;
      const tangZ = -nx;
      const along = velX * tangX + velZ * tangZ;
      if (Math.abs(along) < 8.5) continue;

      const surfaceDist = Math.abs(nx !== 0 ? pos.x - cx : pos.z - cz);
      if (surfaceDist < bestScore) {
        bestScore = surfaceDist;
        best = {
          box: b,
          normal: { x: nx, z: nz },
          contactX: cx,
          contactZ: cz,
          dist: surfaceDist,
          topY: b.maxY,
          intoWall,
          wallRunDir: along >= 0 ? 1 : -1,
          alongSpeed: Math.abs(along),
        };
      }
    }

    return best;
  }

  hasClearHeadroom(x, baseY, z, radius = 0.34, height = 1.72, ignoreBoxId = -1) {
    const candidates = this._tmpHeadroomCandidates || (this._tmpHeadroomCandidates = []);
    this._querySolidsNear(x, z, radius + 0.5, candidates);
    const minY = baseY + 0.08;
    const maxY = baseY + height;
    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (b.id === ignoreBoxId) continue;
      if (maxY <= b.minY || minY >= b.maxY) continue;
      if (x + radius > b.minX && x - radius < b.maxX && z + radius > b.minZ && z - radius < b.maxZ) {
        return false;
      }
    }
    return true;
  }

  /**
   * Probes ahead for a waist-high obstacle (Speed Vault) or rooftop edge (Ledge Mantle)
   * whose top surface sits within [minDeltaY, maxDeltaY] above the runner's feet and has clear headroom.
   */
  findVaultOrMantleLedge(pos, dirX, dirZ, radius = 0.42, minDeltaY = 0.65, maxDeltaY = 2.05, probeDist = 1.05) {
    const candidates = this._tmpLedgeCandidates || (this._tmpLedgeCandidates = []);
    this._querySolidsNear(pos.x, pos.z, probeDist + radius + 1.2, candidates);

    let best = null;
    let bestScore = Infinity;

    const consider = (b, isProp) => {
      const deltaY = b.maxY - pos.y;
      if (deltaY < minDeltaY || deltaY > maxDeltaY) return;

      const cx = Math.min(b.maxX, Math.max(b.minX, pos.x));
      const cz = Math.min(b.maxZ, Math.max(b.minZ, pos.z));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist > probeDist + radius || dist < 1e-5) return;

      let nx = 0;
      let nz = 0;
      if (Math.abs(dx) >= Math.abs(dz)) {
        nx = Math.sign(dx) || 1;
      } else {
        nz = Math.sign(dz) || 1;
      }

      const intoFace = -(dirX * nx + dirZ * nz);
      if (intoFace < 0.35) return;

      const stepIn = Math.min(0.65, Math.max(0.24, Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * 0.45));
      const landX = Math.min(b.maxX - 0.15, Math.max(b.minX + 0.15, cx - nx * stepIn));
      const landZ = Math.min(b.maxZ - 0.15, Math.max(b.minZ + 0.15, cz - nz * stepIn));

      if (!this.hasClearHeadroom(landX, b.maxY + 0.04, landZ, 0.32, 1.72, b.id)) return;

      const score = dist + Math.abs(deltaY - 1.15) * 0.25;
      if (score < bestScore) {
        bestScore = score;
        best = {
          box: b,
          topY: b.maxY,
          deltaY,
          normal: { x: nx, z: nz },
          landX,
          landZ,
          isProp,
          depthAlongDir: Math.abs(nx) > 0.5 ? b.maxX - b.minX : b.maxZ - b.minZ,
        };
      }
    };

    for (let i = 0; i < candidates.length; i++) {
      consider(candidates[i], false);
    }
    for (let i = 0; i < this.propColliders.length; i++) {
      const pc = this.propColliders[i];
      if (!pc.active) continue;
      consider(pc, true);
    }

    return best;
  }

  resolveCeiling(pos, vel, radius, height) {
    if (vel.y <= 0) return false;
    const headY = pos.y + height;
    const candidates = this._tmpCeilCandidates || (this._tmpCeilCandidates = []);
    this._querySolidsNear(pos.x, pos.z, radius + 1.0, candidates);

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (pos.x + radius <= b.minX || pos.x - radius >= b.maxX || pos.z + radius <= b.minZ || pos.z - radius >= b.maxZ) {
        continue;
      }
      if (pos.y < b.minY && headY > b.minY) {
        pos.y = b.minY - height;
        vel.y = 0;
        return true;
      }
    }
    return false;
  }

  resolveHorizontal(pos, radius, height, allowStepUp = true, footRadius = 0.28) {
    let wallNormal = null;
    let wallBox = null;
    let blockedNormal = null;
    const CURB_STEP_HEIGHT = 0.72;
    const PROP_STEP_HEIGHT = 0.36;

    const candidates = this._tmpHorizCandidates || (this._tmpHorizCandidates = []);
    this._querySolidsNear(pos.x, pos.z, radius + 1.5, candidates);

    const resolveBox = (b, canWallRun, maxStepHeight = CURB_STEP_HEIGHT) => {
      // Recompute live vertical bounds so chained curb/terrace steps resolve cleanly in one tick
      const minY = pos.y + 0.08;
      const maxY = pos.y + height;
      if (maxY <= b.minY || minY >= b.maxY) return;

      const cx = Math.min(b.maxX, Math.max(b.minX, pos.x));
      const cz = Math.min(b.maxZ, Math.max(b.minZ, pos.z));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        const stepDelta = b.maxY - pos.y;
        if (allowStepUp && stepDelta >= 0 && stepDelta <= maxStepHeight) {
          // Steppable street curb / terrace: never block horizontally!
          // Match raycastDown footRadius so brushing parallel along a curb never pops airborne,
          // while crossing onto the curb elevates pos.y seamlessly with zero velocity loss.
          if (distSq <= footRadius * footRadius) {
            pos.y = b.maxY;
          }
          return;
        }

        let nx = 0;
        let nz = 0;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist;
          nz = dz / dist;
          const pen = radius - dist;
          pos.x += nx * pen;
          pos.z += nz * pen;
        } else {
          const penLeft = Math.abs(pos.x - b.minX);
          const penRight = Math.abs(b.maxX - pos.x);
          const penFront = Math.abs(pos.z - b.minZ);
          const penBack = Math.abs(b.maxZ - pos.z);
          const minPen = Math.min(penLeft, penRight, penFront, penBack);
          if (minPen === penLeft) {
            pos.x = b.minX - radius;
            nx = -1;
          } else if (minPen === penRight) {
            pos.x = b.maxX + radius;
            nx = 1;
          } else if (minPen === penFront) {
            pos.z = b.minZ - radius;
            nz = -1;
          } else {
            pos.z = b.maxZ + radius;
            nz = 1;
          }
        }
        blockedNormal = { x: nx, z: nz };
        if (canWallRun && b.maxY - b.minY >= 2.2) {
          wallNormal = { x: nx, z: nz };
          wallBox = b;
        }
      } else if (!wallNormal && canWallRun && b.maxY - b.minY >= 2.5) {
        const wallR = radius + 0.52;
        if (distSq < wallR * wallR && distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          wallNormal = { x: dx / dist, z: dz / dist };
          wallBox = b;
        }
      }
    };

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < candidates.length; i++) {
        const b = candidates[i];
        resolveBox(b, b.wallRunnable, CURB_STEP_HEIGHT);
      }

      for (let i = 0; i < this.ramps.length; i++) {
        const r = this.ramps[i];
        const minY = pos.y + 0.08;
        const maxY = pos.y + height;
        if (maxY <= r.baseY || minY >= r.topY) continue;
        const cx = Math.min(r.maxX, Math.max(r.minX, pos.x));
        const cz = Math.min(r.maxZ, Math.max(r.minZ, pos.z));
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const distSq = dx * dx + dz * dz;
        if (distSq >= radius * radius) continue;

        const slopeY = this.sampleRampHeight(r, cx, cz, 0.05);
        if (slopeY === null) continue;

        if (pos.y >= slopeY - 0.75) {
          if (pos.y < slopeY) pos.y = slopeY;
        } else {
          resolveBox(
            { minX: r.minX, maxX: r.maxX, minY: r.baseY, maxY: r.topY, minZ: r.minZ, maxZ: r.maxZ },
            false,
            0.35
          );
        }
      }

      for (let i = 0; i < this.propColliders.length; i++) {
        const pc = this.propColliders[i];
        if (!pc.active) continue;
        resolveBox(pc, false, PROP_STEP_HEIGHT);
      }
    }

    return { wallNormal, wallBox, blockedNormal };
  }

  castCameraRay(ox, oy, oz, tx, ty, tz, padding = 0.36) {
    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    let minT = 1.0;

    const midX = (ox + tx) * 0.5;
    const midZ = (oz + tz) * 0.5;
    const halfLen = Math.hypot(dx, dz) * 0.5 + padding + 2;
    const candidates = this._tmpCamCandidates || (this._tmpCamCandidates = []);
    this._querySolidsNear(midX, midZ, halfLen, candidates);

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      // Only ignore a solid if the camera origin is strictly embedded inside the unpadded solid itself.
      // Standing or wall-sliding flush against a wall (0.42m > 0.36m pad) must still collide cleanly!
      if (
        ox > b.minX + 0.04 &&
        ox < b.maxX - 0.04 &&
        oy > b.minY + 0.04 &&
        oy < b.maxY - 0.04 &&
        oz > b.minZ + 0.04 &&
        oz < b.maxZ - 0.04
      ) {
        continue;
      }

      const minX = b.minX - padding;
      const maxX = b.maxX + padding;
      const minY = b.minY - padding;
      const maxY = b.maxY + padding;
      const minZ = b.minZ - padding;
      const maxZ = b.maxZ + padding;

      let tmin = 0;
      let tmax = minT;

      if (Math.abs(dx) < 1e-6) {
        if (ox < minX || ox > maxX) continue;
      } else {
        let t1 = (minX - ox) / dx;
        let t2 = (maxX - ox) / dx;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }

      if (Math.abs(dy) < 1e-6) {
        if (oy < minY || oy > maxY) continue;
      } else {
        let t1 = (minY - oy) / dy;
        let t2 = (maxY - oy) / dy;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }

      if (Math.abs(dz) < 1e-6) {
        if (oz < minZ || oz > maxZ) continue;
      } else {
        let t1 = (minZ - oz) / dz;
        let t2 = (maxZ - oz) / dz;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }

      if (tmin > 0.05 && tmin < minT) {
        minT = tmin;
      }
    }

    return Math.max(0.18, minT);
  }

  queryTriggers(x, y, z, halfH = 0.9) {
    const cy = y + halfH;
    const hits = [];
    for (let i = 0; i < this.triggers.length; i++) {
      const t = this.triggers[i];
      if (
        Math.abs(x - t.x) <= t.rx + 0.55 &&
        Math.abs(cy - t.y) <= t.ry + halfH &&
        Math.abs(z - t.z) <= t.rz + 0.55
      ) {
        hits.push(t);
      }
    }
    return hits;
  }
}
