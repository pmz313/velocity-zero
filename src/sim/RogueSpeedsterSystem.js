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
      turnTimer: 4.5,
      ttl: 65.0,
      inRange: false,
      distToPlayer: 88,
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

    // Rubber-banded cruise speed so the chase stays thrilling & catchable with Boost/Overdrive
    const dxToP = controller.pos.x - r.pos.x;
    const dzToP = controller.pos.z - r.pos.z;
    const dist = Math.hypot(dxToP, dzToP);
    r.distToPlayer = dist;
    r.inRange = dist <= 9.5 && Math.abs(controller.pos.y - r.pos.y) < 5.5;

    if (r.ttl <= 0 || dist > 380) {
      this.rogue = null;
      this.spawnTimer = 16.0;
      return null;
    }

    // Check Takedown: Phase Dash collision OR F (Act) within 9.5m!
    const phaseTakedown = (controller.phaseTimer || 0) > 0 && dist <= 8.5 && Math.abs(controller.pos.y - r.pos.y) < 5.0;
    const actTakedown = actJustPressed && r.inRange;
    if (phaseTakedown || actTakedown) {
      const defeated = { ...r, pos: { ...r.pos } };
      this.rogue = null;
      this.spawnTimer = 22.0;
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

    // Make crisp 90° avenue turns periodically (and steer clear of lake basin)
    const nextCheckX = r.pos.x + r.dirX * 26;
    const nextCheckZ = r.pos.z + r.dirZ * 26;
    if (r.turnTimer <= 0 || isInsideLakeBasin(nextCheckX, nextCheckZ, 12)) {
      r.turnTimer = 4.2 + (this.rosterIndex % 3) * 0.9;
      // Rotate 90° toward a direction that keeps the chase engaging around the player
      const cand1 = { x: -r.dirZ, z: r.dirX };
      const cand2 = { x: r.dirZ, z: -r.dirX };
      const d1 = Math.hypot(r.pos.x + cand1.x * 30 - controller.pos.x, r.pos.z + cand1.z * 30 - controller.pos.z);
      const d2 = Math.hypot(r.pos.x + cand2.x * 30 - controller.pos.x, r.pos.z + cand2.z * 30 - controller.pos.z);
      const chosen = d1 <= d2 && !isInsideLakeBasin(r.pos.x + cand1.x * 30, r.pos.z + cand1.z * 30, 12) ? cand1 : cand2;
      r.dirX = chosen.x;
      r.dirZ = chosen.z;
    }

    const rubber = dist > 110 ? -6 : dist < 24 ? 6 : 0;
    const targetSpd = Math.max(30, Math.min(58, r.baseSpeed + rubber));
    r.speed += (targetSpd - r.speed) * Math.min(1, 3.2 * dt);
    r.vel.x = r.dirX * r.speed;
    r.vel.z = r.dirZ * r.speed;
    r.pos.x += r.vel.x * dt;
    r.pos.z += r.vel.z * dt;
    const hit = physics?.raycastDown?.(r.pos.x, r.pos.y + 8, r.pos.z, 18);
    r.pos.y = hit ? hit.y : STREET_Y;
    r.yaw = Math.atan2(r.dirX, r.dirZ);
    r.stridePhase += (7 + r.speed * 0.35) * dt;

    // Bonus: tailing in the Rogue's crimson slipstream recharges Overdrive!
    if (dist > 4 && dist < 26 && controller.horizontalSpeed > 24) {
      const toRogueX = (r.pos.x - controller.pos.x) / dist;
      const toRogueZ = (r.pos.z - controller.pos.z) / dist;
      const pFwdX = Math.sin(controller.yaw);
      const pFwdZ = Math.cos(controller.yaw);
      if (toRogueX * pFwdX + toRogueZ * pFwdZ > 0.78) {
        controller.addOverdrive(16 * dt);
      }
    }

    return r;
  }
}
