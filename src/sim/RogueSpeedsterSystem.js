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

    // Make crisp 90° avenue turns — bias toward player's corridor when > 80m away & steer clear of lake basin
    const nextCheckX = r.pos.x + r.dirX * 26;
    const nextCheckZ = r.pos.z + r.dirZ * 26;
    const headingAway = dist > 85 && r.dirX * dxToP + r.dirZ * dzToP < -0.25 * dist;
    if (r.turnTimer <= 0 || headingAway || isInsideLakeBasin(nextCheckX, nextCheckZ, 12)) {
      r.turnTimer = 3.4 + (this.rosterIndex % 3) * 0.7;
      const cands = [
        { x: -r.dirZ, z: r.dirX },
        { x: r.dirZ, z: -r.dirX },
      ];
      if (headingAway) cands.push({ x: -r.dirX, z: -r.dirZ });
      let best = cands[0];
      let bestScore = Infinity;
      for (const c of cands) {
        const tx = r.pos.x + c.x * 36;
        const tz = r.pos.z + c.z * 36;
        if (isInsideLakeBasin(tx, tz, 12)) continue;
        const targetDist = Math.hypot(tx - controller.pos.x, tz - controller.pos.z);
        // Sweet spot around 55m from player so chases stay intense & visual
        const score = Math.abs(targetDist - 55);
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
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
    const hit = physics?.raycastDown?.(r.pos.x, r.pos.y + 8, r.pos.z, 18);
    r.pos.y = hit ? hit.y : STREET_Y;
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
