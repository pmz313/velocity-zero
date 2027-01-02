import { CELL_PITCH, STREET_Y, isInsideLakeBasin } from '../world/CitySeedMath.js';

const ROGUE_ROSTER = [
  { name: 'CRIMSON BOLT', accentColor: '#ff2e55', accentHex: 0xff2e55, baseSpeed: 42 },
  { name: 'PHANTOM APEX', accentColor: '#f43f5e', accentHex: 0xf43f5e, baseSpeed: 46 },
  { name: 'VOID RUNNER', accentColor: '#e11d48', accentHex: 0xe11d48, baseSpeed: 50 },
];

/**
 * Pure simulation Free-Roam Rogue Speedster Boss Encounter system.
 * Periodically spawns a rogue rival tearing along nearby city avenues with a crimson trail.
 * Players can slipstream-draft behind the Rogue and execute a takedown via Phase Dash (X)
 * or Context Action (F) within 9.5m for a massive Flow payout and full Overdrive refill.
 */
export class RogueSpeedsterSystem {
  constructor({ eventBus }) {
    this.eventBus = eventBus;
    this.rogue = null;
    this.spawnTimer = 14.0;
    this.rosterIndex = 0;
    this.stats = {
      defeated: 0,
      spawned: 0,
    };
  }

  reset({ active = false } = {}) {
    this.rogue = null;
    this.spawnTimer = active ? 12.0 : 9999;
  }

  spawnNear(controller) {
    const profile = ROGUE_ROSTER[this.rosterIndex % ROGUE_ROSTER.length];
    this.rosterIndex++;
    const fwdX = Math.sin(controller.yaw);
    const fwdZ = Math.cos(controller.yaw);
    const rawX = controller.pos.x + fwdX * 88;
    const rawZ = controller.pos.z + fwdZ * 88;
    // Snap cleanly onto a dry city avenue corridor
    let ax = Math.round(rawX / CELL_PITCH) * CELL_PITCH + CELL_PITCH * 0.5;
    let az = Math.round(rawZ / CELL_PITCH) * CELL_PITCH + CELL_PITCH * 0.5;
    if (isInsideLakeBasin(ax, az, 12)) {
      ax = ax >= 0 ? 140 : -140;
    }

    const dirX = Math.abs(fwdX) >= Math.abs(fwdZ) ? (fwdX >= 0 ? 1 : -1) : 0;
    const dirZ = dirX === 0 ? (fwdZ >= 0 ? 1 : -1) : 0;
    const yaw = Math.atan2(dirX, dirZ);

    this.rogue = {
      id: `rogue_${this.rosterIndex}`,
      name: profile.name,
      accentColor: profile.accentColor,
      accentHex: profile.accentHex,
      baseSpeed: profile.baseSpeed,
      pos: { x: ax, y: STREET_Y, z: az },
      vel: { x: dirX * profile.baseSpeed, y: 0, z: dirZ * profile.baseSpeed },
      dirX,
      dirZ,
      yaw,
      speed: profile.baseSpeed,
      stridePhase: 0,
      turnTimer: 3.6,
      ttl: 72.0,
      inRange: false,
      lockOn: false,
      distToPlayer: 88,
      trail: [{ x: ax, y: STREET_Y + 0.9, z: az }],
      _trailAccum: 0,
    };
    this.stats.spawned++;
    this.eventBus.emit('rogue:spawn', {
      name: this.rogue.name,
      pos: { ...this.rogue.pos },
    });
    return this.rogue;
  }

  step(dt, controller, physics, { enabled = false, actJustPressed = false } = {}) {
    if (!enabled) {
      if (this.rogue) this.rogue = null;
      return null;
    }

    if (!this.rogue) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && controller.horizontalSpeed > 8) {
        this.spawnNear(controller);
      }
      return null;
    }

    const r = this.rogue;
    r.ttl -= dt;
    r.turnTimer -= dt;

    // Smart pursuit rubber-banding so the Rogue stays thrillingly within 35-95m and catchable!
    const dxToP = controller.pos.x - r.pos.x;
    const dzToP = controller.pos.z - r.pos.z;
    const dist = Math.hypot(dxToP, dzToP);
    r.distToPlayer = dist;
    r.lockOn = dist <= 14.5 && Math.abs(controller.pos.y - r.pos.y) < 6.5;
    r.inRange = r.lockOn;

    if (r.ttl <= 0 || dist > 360) {
      this.rogue = null;
      this.spawnTimer = 14.0;
      return null;
    }

    // Check Takedown: Phase Dash collision OR F (Act) within 14.5m LOCK-ON range!
    const phaseTakedown =
      (controller.phaseTimer || 0) > 0 && dist <= 12.5 && Math.abs(controller.pos.y - r.pos.y) < 6.0;
    const actTakedown = actJustPressed && r.lockOn;
    if (phaseTakedown || actTakedown) {
      const defeated = { ...r, pos: { ...r.pos } };
      this.rogue = null;
      this.spawnTimer = 20.0;
      this.stats.defeated++;
      controller.addOverdrive(100);
      controller.triggerHitStop(0.055);
      controller.bumpCombo(`ROGUE TAKEDOWN · ${defeated.name}`, 1500);
      this.eventBus.emit('rogue:takedown', {
        name: defeated.name,
        pos: defeated.pos,
        method: phaseTakedown ? 'PHASE_DASH' : 'TAKEDOWN',
      });
      return null;
    }

    // Make crisp 90° avenue turns ONLY at street intersections so Rogues NEVER phase through buildings!
    const nearestAveX = Math.round((r.pos.x - CELL_PITCH * 0.5) / CELL_PITCH) * CELL_PITCH + CELL_PITCH * 0.5;
    const nearestAveZ = Math.round((r.pos.z - CELL_PITCH * 0.5) / CELL_PITCH) * CELL_PITCH + CELL_PITCH * 0.5;
    const atIntersection = Math.abs(r.pos.x - nearestAveX) < 4.5 && Math.abs(r.pos.z - nearestAveZ) < 4.5;

    const nextCheckX = r.pos.x + r.dirX * 26;
    const nextCheckZ = r.pos.z + r.dirZ * 26;
    const lakeAhead = isInsideLakeBasin(nextCheckX, nextCheckZ, 12);
    const headingAway = dist > 85 && r.dirX * dxToP + r.dirZ * dzToP < -0.25 * dist;

    if ((atIntersection && (r.turnTimer <= 0 || headingAway || lakeAhead)) || lakeAhead) {
      r.turnTimer = 3.2 + (this.rosterIndex % 3) * 0.6;
      const cands = atIntersection
        ? [
            { x: -r.dirZ, z: r.dirX },
            { x: r.dirZ, z: -r.dirX },
          ]
        : [];
      if (headingAway || lakeAhead || !atIntersection) {
        cands.push({ x: -r.dirX, z: -r.dirZ });
      }
      let best = cands[0] || { x: -r.dirX, z: -r.dirZ };
      let bestScore = Infinity;
      for (const c of cands) {
        const tx = (atIntersection ? nearestAveX : r.pos.x) + c.x * 36;
        const tz = (atIntersection ? nearestAveZ : r.pos.z) + c.z * 36;
        if (isInsideLakeBasin(tx, tz, 12)) continue;
        const targetDist = Math.hypot(tx - controller.pos.x, tz - controller.pos.z);
        const score = Math.abs(targetDist - 55);
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (atIntersection) {
        r.pos.x = nearestAveX;
        r.pos.z = nearestAveZ;
      }
      r.dirX = best.x;
      r.dirZ = best.z;
    }

    const rubber = dist > 95 ? -10 : dist > 68 ? -5 : dist < 24 ? 5 : 0;
    const targetSpd = Math.max(28, Math.min(56, r.baseSpeed + rubber));
    r.speed += (targetSpd - r.speed) * Math.min(1, 3.6 * dt);
    r.vel.x = r.dirX * r.speed;
    r.vel.z = r.dirZ * r.speed;
    r.pos.x += r.vel.x * dt;
    r.pos.z += r.vel.z * dt;
    // Gently pull lateral drift onto the dry avenue centerline so Rogues stay centered in lanes
    if (r.dirX !== 0) {
      r.pos.z += (nearestAveZ - r.pos.z) * Math.min(1, 8 * dt);
    } else if (r.dirZ !== 0) {
      r.pos.x += (nearestAveX - r.pos.x) * Math.min(1, 8 * dt);
    }
    const hit = physics?.raycastDown?.(r.pos.x, STREET_Y + 3.5, r.pos.z, 8);
    r.pos.y = hit && hit.y < STREET_Y + 2.5 ? hit.y : STREET_Y;
    r.yaw = Math.atan2(r.dirX, r.dirZ);
    r.stridePhase += (7 + r.speed * 0.35) * dt;

    // Sample 24-point 3D neon crimson slipstream ribbon trail behind Rogue
    r._trailAccum = (r._trailAccum || 0) + dt;
    if (r._trailAccum >= 0.045) {
      r._trailAccum = 0;
      r.trail.push({ x: r.pos.x, y: r.pos.y + 0.95, z: r.pos.z });
      if (r.trail.length > 26) r.trail.shift();
    }

    // Bonus: tailing in the Rogue's crimson slipstream recharges Overdrive!
    if (dist > 4 && dist < 30 && controller.horizontalSpeed > 22) {
      const toRogueX = (r.pos.x - controller.pos.x) / dist;
      const toRogueZ = (r.pos.z - controller.pos.z) / dist;
      const pFwdX = Math.sin(controller.yaw);
      const pFwdZ = Math.cos(controller.yaw);
      if (toRogueX * pFwdX + toRogueZ * pFwdZ > 0.76) {
        controller.addOverdrive(18 * dt);
      }
    }

    return r;
  }
}
