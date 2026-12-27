import { GRAND_LAKE_BOUNDS, STREET_Y, CELL_PITCH } from '../world/CitySeedMath.js';

export const RIVAL_DIFFICULTIES = {
  cruiser: { label: 'Cruiser', speedMul: 0.84, rubberMax: 0.08, boostFreq: 0.25 },
  apex: { label: 'Apex', speedMul: 1.0, rubberMax: 0.12, boostFreq: 0.45 },
  supersonic: { label: 'Supersonic', speedMul: 1.18, rubberMax: 0.16, boostFreq: 0.68 },
};

const RIVAL_ROSTER = [
  {
    id: 'solaris',
    name: 'SOLARIS',
    suitColor: 0x261722,
    darkColor: 0x160d14,
    accentColor: 0xff3b5c,
    hex: '#ff3b5c',
    baseSpeed: 54.5,
    sprintBonus: 13.5,
    laneOffset: -2.6,
    aggression: 1.06,
  },
  {
    id: 'vortex',
    name: 'VORTEX',
    suitColor: 0x191d36,
    darkColor: 0x0e1224,
    accentColor: 0xa855f7,
    hex: '#a855f7',
    baseSpeed: 50.5,
    sprintBonus: 11.5,
    laneOffset: 2.6,
    aggression: 0.98,
  },
  {
    id: 'kinetic',
    name: 'KINETIC',
    suitColor: 0x122b26,
    darkColor: 0x0a1a17,
    accentColor: 0x22c55e,
    hex: '#22c55e',
    baseSpeed: 46.5,
    sprintBonus: 10.0,
    laneOffset: 0.0,
    aggression: 0.92,
  },
];

/**
 * Builds the smooth elevation-aware Metropolis Grand Prix circuit path
 * through the Grand Solar Suspension Bridge, lakeside avenues, and Finish Gate.
 */
export function buildCircuitPath(spawn, checkpoints, finish) {
  const deckY = GRAND_LAKE_BOUNDS.bridgeDeckY;
  const pts = [
    { x: spawn.x, y: STREET_Y, z: spawn.z, cpIdx: -1 },
    { x: 6.0, y: STREET_Y, z: -2, cpIdx: -1 },
    { x: 6.0, y: STREET_Y, z: -16, cpIdx: -1 },
    { x: 0, y: STREET_Y, z: -32, cpIdx: -1 },
    { x: 0, y: STREET_Y, z: -42, cpIdx: -1 },
    { x: 0, y: deckY * 0.5, z: -66, cpIdx: -1 },
    { x: 0, y: deckY, z: -90, cpIdx: -1 },
    { x: checkpoints[0]?.x ?? 0, y: checkpoints[0]?.y ?? deckY, z: checkpoints[0]?.z ?? -138, cpIdx: 0 },
    { x: checkpoints[1]?.x ?? 0, y: checkpoints[1]?.y ?? deckY, z: checkpoints[1]?.z ?? -230, cpIdx: 1 },
    { x: 0, y: deckY, z: -276, cpIdx: -1 },
    { x: 0, y: deckY * 0.5, z: -292, cpIdx: -1 },
    { x: 0, y: STREET_Y, z: -306, cpIdx: -1 },
    { x: 32, y: STREET_Y, z: -306, cpIdx: -1 },
    { x: 96, y: STREET_Y, z: -303, cpIdx: -1 },
    { x: checkpoints[2]?.x ?? 161, y: checkpoints[2]?.y ?? STREET_Y, z: checkpoints[2]?.z ?? -299, cpIdx: 2 },
    { x: 161, y: STREET_Y, z: -220, cpIdx: -1 },
    { x: 161, y: STREET_Y, z: -145, cpIdx: -1 },
    { x: checkpoints[3]?.x ?? 161, y: checkpoints[3]?.y ?? STREET_Y, z: checkpoints[3]?.z ?? -69, cpIdx: 3 },
    { x: 148, y: STREET_Y, z: -36, cpIdx: -1 },
    { x: 112, y: STREET_Y, z: 4, cpIdx: -1 },
    { x: 66, y: STREET_Y, z: 38, cpIdx: -1 },
    { x: finish?.x ?? CELL_PITCH * 0.5, y: finish?.y ?? STREET_Y, z: finish?.z ?? CELL_PITCH * 1.4, cpIdx: 99 },
  ];

  const cumDist = [0];
  const checkpointDists = new Array(checkpoints.length).fill(0);
  let total = 0;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    total += d;
    cumDist.push(total);
    if (b.cpIdx >= 0 && b.cpIdx < checkpoints.length) {
      checkpointDists[b.cpIdx] = total;
    }
  }

  return {
    points: pts,
    cumDist,
    totalLength: total,
    checkpointDists,
  };
}

/**
 * Pure simulation core for Phase 2 Arcade Racing:
 * - Autonomous AI Speedster Rivals along the seeded Metropolis circuit
 * - Aerodynamic Slipstream Drafting + Slingshot Burst (works behind Rivals AND saved Ghost!)
 * - Live Race Position (1st..4th), Overtake events, and Split Delta vs Lead Rival
 */
export class RivalRaceSystem {
  constructor({ eventBus }) {
    this.eventBus = eventBus;
    this.active = false;
    this.difficulty = 'apex';
    this.path = null;
    this.rivals = [];

    // Live player race telemetry
    this.playerProgressDist = 0;
    this.playerRank = 1;
    this.totalRacers = 1;
    this.lastAnnouncedRank = 1;
    this._overtakeCooldown = 0;

    // Slipstream drafting state
    this.isDrafting = false;
    this.draftCharge = 0; // 0..1
    this.draftTargetName = '';
    this.draftTargetColor = '#00e5ff';
    this.draftDistance = 0;
    this.slingshotTimer = 0;
    this.slingshotCooldown = 0;
    this.slingshotsTriggered = 0;
    this.overtakesCount = 0;
  }

  setDifficulty(diff) {
    this.difficulty = RIVAL_DIFFICULTIES[diff] ? diff : 'apex';
  }

  configureCircuit(spawn, checkpoints, finish) {
    this.path = buildCircuitPath(spawn, checkpoints, finish);
  }

  reset({ active = false, difficulty = null } = {}) {
    if (difficulty) this.setDifficulty(difficulty);
    this.active = Boolean(active);
    this.playerProgressDist = 0;
    this.playerRank = 1;
    this.lastAnnouncedRank = 1;
    this._overtakeCooldown = 0;

    this.isDrafting = false;
    this.draftCharge = 0;
    this.draftTargetName = '';
    this.draftTargetColor = '#00e5ff';
    this.draftDistance = 0;
    this.slingshotTimer = 0;
    this.slingshotCooldown = 0;
    this.slingshotsTriggered = 0;
    this.overtakesCount = 0;

    this.rivals = [];
    if (!this.active || !this.path) {
      this.totalRacers = 1;
      return;
    }

    // Staggered standing grid just ahead of start line so player immediately sees rivals & can draft!
    const startStaggers = [6.5, 4.2, 2.0];
    this.rivals = RIVAL_ROSTER.map((spec, idx) => {
      const startDist = startStaggers[idx] ?? 2.0;
      const sample = this.samplePath(startDist, spec.laneOffset);
      return {
        ...spec,
        progressDist: startDist,
        pos: { x: sample.x, y: sample.y, z: sample.z },
        vel: { x: 0, y: 0, z: 0 },
        yaw: sample.yaw,
        speed: 0,
        tierIdx: 0,
        stridePhase: idx * 1.9,
        boostTimer: 0,
        nextCheckpointIdx: 0,
        splitTimes: [],
        finished: false,
        finishTimeMs: null,
        trailPoints: [],
      };
    });

    this.totalRacers = this.rivals.length + 1;
    this.playerRank = this.totalRacers;
    this.lastAnnouncedRank = this.playerRank;
  }

  samplePath(dist, laneOffset = 0) {
    if (!this.path || this.path.points.length < 2) {
      return { x: 0, y: 0, z: 0, yaw: Math.PI, dirX: 0, dirY: 0, dirZ: -1 };
    }
    const { points, cumDist, totalLength } = this.path;
    const clamped = Math.max(0, Math.min(totalLength, dist));

    let seg = 0;
    for (let i = 0; i < cumDist.length - 1; i++) {
      if (clamped <= cumDist[i + 1] || i === cumDist.length - 2) {
        seg = i;
        break;
      }
    }

    const a = points[seg];
    const b = points[seg + 1];
    const segLen = Math.max(1e-4, cumDist[seg + 1] - cumDist[seg]);
    const t = Math.max(0, Math.min(1, (clamped - cumDist[seg]) / segLen));

    const dx = (b.x - a.x) / segLen;
    const dy = (b.y - a.y) / segLen;
    const dz = (b.z - a.z) / segLen;
    const hLen = Math.max(1e-4, Math.hypot(dx, dz));
    const rightX = -dz / hLen;
    const rightZ = dx / hLen;

    // Narrow lane weaving slightly when climbing the bridge deck so rivals stay cleanly inside the guardrails
    const onBridge = a.y > 4 || b.y > 4;
    const effectiveLane = onBridge ? laneOffset * 0.72 : laneOffset;

    return {
      x: a.x + (b.x - a.x) * t + rightX * effectiveLane,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t + rightZ * effectiveLane,
      dirX: dx,
      dirY: dy,
      dirZ: dz,
      yaw: Math.atan2(dx, dz),
    };
  }

  /**
   * Projects player position onto the circuit path constrained by sequential checkpoint progress
   * so cutting backward or off-route never fakes 1st place.
   */
  projectPlayerProgress(pos, passedCheckpoints) {
    if (!this.path || this.path.points.length < 2) return 0;
    const { points, cumDist, checkpointDists, totalLength } = this.path;

    const minAllowed = passedCheckpoints > 0 ? (checkpointDists[passedCheckpoints - 1] ?? 0) - 25 : 0;
    const maxAllowed =
      passedCheckpoints < checkpointDists.length
        ? (checkpointDists[passedCheckpoints] ?? totalLength) + 18
        : totalLength;

    let bestDist = Math.max(minAllowed, this.playerProgressDist);
    let bestSq = Infinity;

    for (let i = 0; i < points.length - 1; i++) {
      const segStart = cumDist[i];
      const segEnd = cumDist[i + 1];
      if (segEnd < minAllowed || segStart > maxAllowed) continue;

      const a = points[i];
      const b = points[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abSq = abx * abx + abz * abz;
      if (abSq < 1e-5) continue;

      const t = Math.max(0, Math.min(1, ((pos.x - a.x) * abx + (pos.z - a.z) * abz) / abSq));
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dSq = (pos.x - px) * (pos.x - px) + (pos.z - pz) * (pos.z - pz);
      if (dSq < bestSq) {
        bestSq = dSq;
        const rawDist = segStart + (segEnd - segStart) * t;
        bestDist = Math.max(minAllowed, Math.min(maxAllowed, rawDist));
      }
    }

    this.playerProgressDist = bestDist;
    return bestDist;
  }

  /**
   * Steps AI rivals, standings, and slipstream drafting for one fixed physics tick.
   */
  step(dt, controller, runElapsedMs, ghostSample = null) {
    if (this._overtakeCooldown > 0) this._overtakeCooldown = Math.max(0, this._overtakeCooldown - dt);
    if (this.slingshotTimer > 0) this.slingshotTimer = Math.max(0, this.slingshotTimer - dt);
    if (this.slingshotCooldown > 0) this.slingshotCooldown = Math.max(0, this.slingshotCooldown - dt);

    const diffCfg = RIVAL_DIFFICULTIES[this.difficulty] || RIVAL_DIFFICULTIES.apex;
    const passedCount = controller.getPassedCheckpointCount();

    if (this.path) {
      this.projectPlayerProgress(controller.pos, passedCount);
    }

    // 1. Update AI Rivals when Race mode is active
    if (this.active && this.path) {
      const totalLen = this.path.totalLength;
      const cpDists = this.path.checkpointDists;

      for (let i = 0; i < this.rivals.length; i++) {
        const r = this.rivals[i];
        if (r.finished) {
          // Coast gently past finish line
          r.speed *= Math.max(0, 1 - 2.4 * dt);
          r.pos.x += Math.sin(r.yaw) * r.speed * dt;
          r.pos.z += Math.cos(r.yaw) * r.speed * dt;
          continue;
        }

        // Periodic rival turbo surges on straightaways
        if (r.boostTimer > 0) {
          r.boostTimer = Math.max(0, r.boostTimer - dt);
        } else {
          const wave = Math.sin(runElapsedMs * 0.0014 + i * 2.3);
          if (wave > 1 - diffCfg.boostFreq * 0.65) {
            r.boostTimer = 1.6;
          }
        }

        // Fair, subtle rubber-banding so packs stay competitive without teleporting
        const gap = this.playerProgressDist - r.progressDist; // >0 means player is ahead
        const rubberRatio = Math.max(-diffCfg.rubberMax, Math.min(diffCfg.rubberMax, (gap / 140) * diffCfg.rubberMax));
        const desiredSpeed =
          (r.baseSpeed + (r.boostTimer > 0 ? r.sprintBonus : 0)) * diffCfg.speedMul * (1 + rubberRatio);

        const accel = r.speed < desiredSpeed ? 36 : 24;
        r.speed += Math.sign(desiredSpeed - r.speed) * Math.min(Math.abs(desiredSpeed - r.speed), accel * dt);
        r.progressDist += r.speed * dt;

        // Smooth organic lane weave
        const weave = Math.sin(runElapsedMs * 0.0011 + i * 2.1) * 1.15;
        const sample = this.samplePath(r.progressDist, r.laneOffset + weave);
        const prevX = r.pos.x;
        const prevY = r.pos.y;
        const prevZ = r.pos.z;

        r.pos.x = sample.x;
        r.pos.y = sample.y;
        r.pos.z = sample.z;
        r.vel.x = dt > 0 ? (r.pos.x - prevX) / dt : 0;
        r.vel.y = dt > 0 ? (r.pos.y - prevY) / dt : 0;
        r.vel.z = dt > 0 ? (r.pos.z - prevZ) / dt : 0;
        r.yaw = sample.yaw;
        r.stridePhase += r.speed * dt * 0.55;
        r.tierIdx = r.speed >= 72 ? 3 : r.speed >= 56 ? 2 : r.speed >= 36 ? 1 : 0;

        // Record rival checkpoint splits
        while (r.nextCheckpointIdx < cpDists.length && r.progressDist >= cpDists[r.nextCheckpointIdx]) {
          r.splitTimes[r.nextCheckpointIdx] = Math.round(runElapsedMs);
          r.nextCheckpointIdx += 1;
        }

        // Finish check
        if (r.progressDist >= totalLen) {
          r.finished = true;
          r.finishTimeMs = Math.round(runElapsedMs);
          this.eventBus?.emit('race:rivalFinished', {
            id: r.id,
            name: r.name,
            timeMs: r.finishTimeMs,
          });
        }
      }

      // Compute live player rank (1 = 1st place)
      let aheadCount = 0;
      for (const r of this.rivals) {
        if (r.finished && !controller.finished) {
          aheadCount += 1;
        } else if (!controller.finished && r.progressDist > this.playerProgressDist + 0.5) {
          aheadCount += 1;
        }
      }
      this.playerRank = aheadCount + 1;

      if (this.playerRank !== this.lastAnnouncedRank && runElapsedMs > 1800) {
        const gained = this.playerRank < this.lastAnnouncedRank;
        if (gained && this._overtakeCooldown <= 0) {
          this.overtakesCount += 1;
          this._overtakeCooldown = 1.2;
          controller.bumpCombo(`OVERTAKE P${this.playerRank}`, 180);
          this.eventBus?.emit('race:overtake', {
            from: this.lastAnnouncedRank,
            to: this.playerRank,
            pos: { ...controller.pos },
          });
        }
        this.lastAnnouncedRank = this.playerRank;
      }
    }

    // 2. Aerodynamic Slipstream Drafting (works behind AI Rivals in Race AND behind Replay Ghost!)
    this._updateSlipstream(dt, controller, ghostSample);
  }

  _updateSlipstream(dt, controller, ghostSample) {
    const pSpd = controller.horizontalSpeed;
    const pDirX = pSpd > 1.5 ? controller.vel.x / pSpd : Math.sin(controller.yaw);
    const pDirZ = pSpd > 1.5 ? controller.vel.z / pSpd : Math.cos(controller.yaw);

    const candidates = [];
    if (this.active) {
      for (const r of this.rivals) {
        if (!r.finished && r.speed >= 15) {
          candidates.push({
            name: r.name,
            color: r.hex,
            x: r.pos.x,
            y: r.pos.y,
            z: r.pos.z,
            dirX: Math.sin(r.yaw),
            dirZ: Math.cos(r.yaw),
          });
        }
      }
    }
    if (ghostSample && !ghostSample.done && (ghostSample.speed ?? 0) >= 15) {
      candidates.push({
        name: 'PB GHOST',
        color: '#38bdf8',
        x: ghostSample.x,
        y: ghostSample.y,
        z: ghostSample.z,
        dirX: Math.sin(ghostSample.yaw),
        dirZ: Math.cos(ghostSample.yaw),
      });
    }

    let bestTarget = null;
    let bestScore = Infinity;

    if (pSpd >= 16 && !controller.isSinking && !controller.isWallClimbing && candidates.length > 0) {
      for (const c of candidates) {
        const dx = c.x - controller.pos.x;
        const dy = Math.abs(c.y - controller.pos.y);
        const dz = c.z - controller.pos.z;
        if (dy > 5.0) continue;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.8 || dist > 36.0) continue;

        const toX = dx / dist;
        const toZ = dz / dist;
        // Player must be behind the target (target is ahead along target's forward direction)
        const behindTarget = toX * c.dirX + toZ * c.dirZ;
        // Player must be heading roughly the same direction as target
        const headingAlign = pDirX * c.dirX + pDirZ * c.dirZ;
        // Target must be roughly in front of the player
        const aheadOfPlayer = toX * pDirX + toZ * pDirZ;

        if (behindTarget >= 0.72 && headingAlign >= 0.65 && aheadOfPlayer >= 0.72) {
          const score = dist * (1.2 - behindTarget * 0.2);
          if (score < bestScore) {
            bestScore = score;
            bestTarget = { ...c, dist };
          }
        }
      }
    }

    const prevDrafting = this.isDrafting;
    const prevCharge = this.draftCharge;

    if (bestTarget) {
      this.isDrafting = true;
      this.draftTargetName = bestTarget.name;
      this.draftTargetColor = bestTarget.color;
      this.draftDistance = bestTarget.dist;

      const closeness = 1 - Math.max(0, Math.min(1, (bestTarget.dist - 4) / 32));
      this.draftCharge = Math.min(1, this.draftCharge + (0.68 + closeness * 0.45) * dt);

      // Aerodynamic pull + Overdrive recharge!
      const pullAccel = (8.5 + this.draftCharge * 15.5) * dt;
      controller.vel.x += pDirX * pullAccel;
      controller.vel.z += pDirZ * pullAccel;
      controller.addOverdrive((14 + this.draftCharge * 12) * dt);

      // Slingshot triggers automatically at full charge when closing within 8.5m, or on pull-out!
      if (this.draftCharge >= 0.96 && bestTarget.dist <= 9.5 && this.slingshotCooldown <= 0) {
        this._fireSlingshot(controller, pDirX, pDirZ, bestTarget.name);
      }
    } else {
      // Pulling out of the slipstream cone with >= 75% charge triggers SLIPSTREAM SLINGSHOT!
      if (prevDrafting && prevCharge >= 0.75 && pSpd >= 24 && this.slingshotCooldown <= 0) {
        this._fireSlingshot(controller, pDirX, pDirZ, this.draftTargetName || 'RIVAL');
      }
      this.isDrafting = false;
      this.draftCharge = Math.max(0, this.draftCharge - 0.85 * dt);
      if (this.draftCharge <= 0.01) {
        this.draftTargetName = '';
      }
    }
  }

  _fireSlingshot(controller, dirX, dirZ, targetName) {
    const surgeSpeed = Math.min(108, Math.max(controller.horizontalSpeed + 18, 72));
    controller.vel.x = dirX * surgeSpeed;
    controller.vel.z = dirZ * surgeSpeed;
    controller.addOverdrive(28);
    controller.bumpCombo('SLIPSTREAM SLINGSHOT', 220);
    this.draftCharge = 0;
    this.isDrafting = false;
    this.slingshotTimer = 0.75;
    this.slingshotCooldown = 2.6;
    this.slingshotsTriggered += 1;
    this.eventBus?.emit('race:slingshot', {
      targetName,
      speed: surgeSpeed,
      pos: { ...controller.pos },
    });
  }

  /**
   * Returns the fastest rival split time at checkpoint `idx` (for live split deltas in Race mode).
   */
  getLeadRivalSplitMs(cpIdx) {
    if (!this.active || this.rivals.length === 0) return null;
    let fastest = Infinity;
    for (const r of this.rivals) {
      if (typeof r.splitTimes[cpIdx] === 'number' && r.splitTimes[cpIdx] < fastest) {
        fastest = r.splitTimes[cpIdx];
      }
    }
    return Number.isFinite(fastest) ? fastest : null;
  }

  /**
   * Returns sorted leaderboard standings when the player finishes a Race.
   */
  getFinalStandings(playerTimeMs) {
    const entries = [
      {
        id: 'player',
        name: 'YOU',
        isPlayer: true,
        accentColor: '#00e5ff',
        finished: true,
        timeMs: Math.round(playerTimeMs),
        progressDist: this.path ? this.path.totalLength : 9999,
      },
    ];

    const totalLen = this.path ? this.path.totalLength : 1000;
    for (const r of this.rivals) {
      let estTime = r.finishTimeMs;
      if (!r.finished) {
        const remain = Math.max(0, totalLen - r.progressDist);
        const avgSpd = Math.max(25, r.speed || r.baseSpeed);
        estTime = Math.round(playerTimeMs + (remain / avgSpd) * 1000);
      }
      entries.push({
        id: r.id,
        name: r.name,
        isPlayer: false,
        accentColor: r.hex,
        finished: r.finished,
        timeMs: estTime,
        progressDist: r.progressDist,
      });
    }

    entries.sort((a, b) => a.timeMs - b.timeMs);
    return entries.map((e, idx) => ({ ...e, rank: idx + 1 }));
  }
}
