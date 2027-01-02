/**
 * Pure decoupled SpeedsterController simulation core.
 * Features:
 * - Strict 60 Hz fixed-timestep & strict ZERO COYOTE TIME on horizontal surfaces
 * - TRUE 90° VERTICAL WALL-RUNNING & SKYSCRAPER CLIMBING:
 *     Sprint/Boost into any tall vertical wall -> seamlessly pivot 90° up the facade,
 *     carve diagonally, wall-kick off, or crest seamlessly over the 90° rooftop lip!
 * - High-velocity speedster tiers: CRUISE -> OVERDRIVE -> SUPERSONIC -> HYPER (up to ~390 km/h!)
 * - Dynamic anti-tunneling substeps (up to 8 substeps at Mach speeds)
 * - Snappy traction, variable jump-cut, slide-launch, dive-surge, and Free-Roam 360° support
 */

export const VELOCITY_TIERS = {
  CRUISE: 'CRUISE',
  OVERDRIVE: 'OVERDRIVE',
  SUPERSONIC: 'SUPERSONIC',
  HYPER: 'HYPER',
};

export const WATER_RUN_MIN_SPEED = 20; // m/s (~72 km/h) minimum speed to hydroplane on water

export function createDefaultSimConfig() {
  return {
    mode: 'freeroam', // 'ranked' | 'freeroam' | 'sandbox'
    isSandbox: false,
    isFreeRoam: true,
    infiniteOverdrive: false,
    gravityScale: 1.0,
    airDragScale: 1.0,
    practiceGrace: false, // STRICT NO-COYOTE-TIME DEFAULT (false). Only opt-in in Sandbox.
    crowdMode: 'reactive', // 'reactive' | 'cheer' | 'phase' | 'chaos'
    timeScale: 1.0,
    autoFollowCamera: true,
    precisionSteering: true,
  };
}

export class SpeedsterController {
  constructor({ physics, eventBus, simConfig }) {
    this.physics = physics;
    this.eventBus = eventBus;
    this.config = simConfig;

    this.radius = 0.42;
    this.standHeight = 1.85;
    this.slideHeight = 0.95;

    this.pos = { x: 0, y: 2, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = Math.PI;
    this.cameraYaw = 0;
    this.cameraPitch = 0.22;
    this._manualOrbitCooldown = 0;

    this.isGrounded = false;
    this.wasGrounded = false;
    this.isSliding = false;
    this.isBoosting = false;

    // Water-running & sinking state
    this.isOnWater = false;
    this.isSinking = false;
    this.sinkTimer = 0;
    this.activeWaterZone = null;
    this.lastDrySafePos = { x: 0, y: 0.6, z: 10, yaw: Math.PI };

    // Lateral wall-run, wall-slide & true 90° vertical wall-climbing state
    this.isWallRunning = false;
    this.isWallClimbing = false;
    this.isWallSliding = false;
    this.wallNormal = null;
    this.wallBox = null;
    this.wallClimbSpeed = 0;
    this.wallStrafeSpeed = 0;
    this.wallRunDir = 1;
    this.wallRunSpeed = 0;
    this.wallRunVertVel = 0;
    this._wallRunTimer = 0;
    this._wallCooldown = 0;
    this._lastWallBoxId = -1;
    this._sameWallCooldown = 0;

    // Electric Rail & Suspension-Cable Grinding state
    this.isGrinding = false;
    this.activeRail = null;
    this.railDist = 0;
    this.railDir = 1;
    this.railSpeed = 0;
    this._railCooldown = 0;
    this._railBonusTimer = 0;

    // Speed Vault / Ledge Mantle & Pre-Land Jump Buffer (ZERO coyote time!)
    this._vaultCooldown = 0;
    this._vaultAnimTimer = 0;
    this._jumpBufferTimer = 0;

    // Speedster Pack: Kinetic Focus (Slow-Mo), Phase Dash, Precision Landing Roll & Wall Skim
    this.isFocusing = false;
    this.focusFactor = 0;
    this._focusPulseTimer = 0;
    this.phaseTimer = 0;
    this.dashCooldown = 0;
    this.airDashAvailable = true;
    this._steerHoldTime = 0;
    this._steerSign = 0;
    this._isBraking = false;
    this._airCarrySpeed = 0;
    this._lastFallSpeed = 0;
    this._storedFallEnergy = 0;
    this._storedFallTimer = 0;
    this._landingCoastTimer = 0;
    this._momentumSurfTimer = 0;
    this._slideTapBuffer = 0;
    this._postLandRollWindow = 0;
    this._postLandImpactVel = 0;
    this._wallSkimCooldown = 0;
    this._lastSkimBoxId = null;
    this._lastRailId = null;
    this._railTransferWindow = 0;
    this._driftTurnAccum = 0;
    this._driftCooldown = 0;
    this._quickTurnCooldown = 0;
    this._quickTurnTimer = 0;
    this._quickTurnTargetYaw = Math.PI;
    this._turnAngVel = 0;
    this._lastTurnSign = 1;
    this._postTurnAlignTimer = 0;
    this._postTurnHeading = Math.PI;
    this._hairpinPivotTimer = 0;

    // v10.0 Inspired Parkour & Speedster Pack: Crouch-Charge Launch, Air-Tricks, Graded Landings, Siphon & Orbs
    this.isChargingLaunch = false;
    this.launchCharge = 0;
    this.airTrickTimer = 0;
    this.airTrickType = 0;
    this.airTrickSpin = 0;
    this._airTrickCooldown = 0;
    this._airTrickCycle = 0;
    this.lastLandingGrade = null;
    this.landingGradeTimer = 0;
    this.siphonGlowTimer = 0;
    this.orbChainCount = 0;
    this.orbChainTimer = 0;
    this.mantleSlideTimer = 0;

    this.speed = 0;
    this.horizontalSpeed = 0;
    this.maxSpeedReached = 0;
    this.tier = VELOCITY_TIERS.CRUISE;
    this.overdrive = 100;
    this.stridePhase = 0;
    this.bankAngle = 0;
    this.pitchLean = 0;
    this.landingSquash = 0;
    this.hitStopTimer = 0;
    this.cameraDip = 0;

    // Flow Score, Style Ranks (D->ZERO) & Unique-Move Combo Multiplier Perks
    this.comboCount = 0;
    this.comboTimer = 0;
    this.comboUniqueMoves = new Set();
    this.flowScore = 0;
    this.pendingFlowScore = 0;
    this.bestFlowChain = 0;
    this.lastTrickLabel = '';

    // Grounding & strict zero-coyote-time diagnostics
    this.airTime = 0;
    this.groundedTicks = 0;
    this.groundHit = null;
    this.lastJumpAttempt = {
      allowed: true,
      groundedAtTick: true,
      airTimeMs: 0,
      practiceGraceUsed: false,
      tick: 0,
    };
    this.practiceGraceUsedInRun = false;
    this.tickCount = 0;

    this._triggerCooldowns = new Map();
    this._passedCheckpoints = new Set();
    this.spawnPoint = { x: 0, y: 2, z: 0, yaw: Math.PI };
    this.lastCheckpoint = { x: 0, y: 2, z: 0, yaw: Math.PI, index: -1 };
    this.fallResetY = -28;
    this.finished = false;
  }

  resetToSpawn(spawn) {
    if (spawn) {
      this.spawnPoint = { x: spawn.x, y: spawn.y, z: spawn.z, yaw: spawn.yaw ?? Math.PI };
    }
    this.lastCheckpoint = { ...this.spawnPoint, index: -1 };
    this.lastDrySafePos = { ...this.spawnPoint };
    this._passedCheckpoints.clear();
    this._triggerCooldowns.clear();
    this.practiceGraceUsedInRun = false;
    this.finished = false;
    this.maxSpeedReached = 0;
    this.overdrive = 100;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.comboUniqueMoves.clear();
    this.flowScore = 0;
    this.pendingFlowScore = 0;
    this.bestFlowChain = 0;
    this.lastTrickLabel = '';
    this.tickCount = 0;
    this.teleportTo(this.spawnPoint, true);
  }

  teleportTo(point, zeroVel = true) {
    this.pos.x = point.x;
    this.pos.y = point.y;
    this.pos.z = point.z;
    if (typeof point.yaw === 'number') {
      this.yaw = point.yaw;
      this.cameraYaw = point.yaw - Math.PI;
    }
    if (zeroVel) {
      this.vel.x = 0;
      this.vel.y = 0;
      this.vel.z = 0;
      this.speed = 0;
      this.horizontalSpeed = 0;
    }
    this.isGrounded = false;
    this.wasGrounded = false;
    this.isSliding = false;
    this.isChargingLaunch = false;
    this.launchCharge = 0;
    this.airTrickTimer = 0;
    this.airTrickType = 0;
    this.airTrickSpin = 0;
    this._airTrickCooldown = 0;
    this.lastLandingGrade = null;
    this.landingGradeTimer = 0;
    this.siphonGlowTimer = 0;
    this.orbChainCount = 0;
    this.orbChainTimer = 0;
    this.mantleSlideTimer = 0;
    this.isOnWater = false;
    this.isSinking = false;
    this.sinkTimer = 0;
    this.activeWaterZone = null;
    this.isWallRunning = false;
    this.isWallClimbing = false;
    this.isWallSliding = false;
    this.wallNormal = null;
    this.wallBox = null;
    this.wallClimbSpeed = 0;
    this.wallStrafeSpeed = 0;
    this.wallRunDir = 1;
    this.wallRunSpeed = 0;
    this.wallRunVertVel = 0;
    this._wallRunTimer = 0;
    this._wallCooldown = 0;
    this._lastWallBoxId = -1;
    this._sameWallCooldown = 0;
    this.isGrinding = false;
    this.activeRail = null;
    this.railDist = 0;
    this.railDir = 1;
    this.railSpeed = 0;
    this._railCooldown = 0;
    this._railBonusTimer = 0;
    this._lastRailId = null;
    this._railTransferWindow = 0;
    this._driftTurnAccum = 0;
    this._driftCooldown = 0;
    this._quickTurnCooldown = 0;
    this._quickTurnTimer = 0;
    this._quickTurnTargetYaw = this.yaw;
    this._turnAngVel = 0;
    this._lastTurnSign = 1;
    this._postTurnAlignTimer = 0;
    this._postTurnHeading = this.yaw;
    this._hairpinPivotTimer = 0;
    this._vaultCooldown = 0;
    this._vaultAnimTimer = 0;
    this._jumpBufferTimer = 0;
    this._steerHoldTime = 0;
    this._steerSign = 0;
    this._isBraking = false;
    this._airCarrySpeed = 0;
    this._lastFallSpeed = 0;
    this._storedFallEnergy = 0;
    this._storedFallTimer = 0;
    this._landingCoastTimer = 0;
    this._momentumSurfTimer = 0;
    this.isFocusing = false;
    this.focusFactor = 0;
    this.phaseTimer = 0;
    this.dashCooldown = 0;
    this.airDashAvailable = true;
    this.airTime = 0;
    this.landingSquash = 0;
    this.hitStopTimer = 0;
    this.cameraDip = 0;
  }

  triggerHitStop(durationSec = 0.045) {
    this.hitStopTimer = Math.max(this.hitStopTimer, durationSec);
  }

  addOverdrive(amount) {
    this.overdrive = Math.min(100, Math.max(0, this.overdrive + amount));
  }

  getStyleRank() {
    const c = this.comboCount;
    const u = this.comboUniqueMoves.size;
    if (c >= 12 && u >= 5) return { rank: 'ZERO', color: '#00e5ff', uniqueCount: u, regenBonus: 0.35 };
    if (c >= 9 && u >= 4) return { rank: 'S', color: '#ff2e97', uniqueCount: u, regenBonus: 0.25 };
    if (c >= 6 && u >= 3) return { rank: 'A', color: '#ffb703', uniqueCount: u, regenBonus: 0.15 };
    if (c >= 4 && u >= 2) return { rank: 'B', color: '#38bdf8', uniqueCount: u, regenBonus: 0.08 };
    if (c >= 2) return { rank: 'C', color: '#cbd5e1', uniqueCount: u, regenBonus: 0 };
    if (c >= 1) return { rank: 'D', color: '#94a3b8', uniqueCount: u, regenBonus: 0 };
    return { rank: '', color: '#94a3b8', uniqueCount: 0, regenBonus: 0 };
  }

  getFlowPerks() {
    const style = this.getStyleRank();
    if (this.comboCount >= 10) {
      return {
        regenMul: 1.35 + style.regenBonus,
        speedBonus: 10,
        drainMul: 0.75,
        tierName: `${style.rank || 'S'} · OVERFLOW`,
        styleRank: style.rank,
        styleColor: style.color,
        uniqueCount: style.uniqueCount,
      };
    }
    if (this.comboCount >= 6) {
      return {
        regenMul: 1.25 + style.regenBonus,
        speedBonus: 6,
        drainMul: 0.88,
        tierName: `${style.rank || 'A'} · SURGE`,
        styleRank: style.rank,
        styleColor: style.color,
        uniqueCount: style.uniqueCount,
      };
    }
    if (this.comboCount >= 3) {
      return {
        regenMul: 1.2 + style.regenBonus,
        speedBonus: 0,
        drainMul: 1.0,
        tierName: `${style.rank || 'B'} · SYNC`,
        styleRank: style.rank,
        styleColor: style.color,
        uniqueCount: style.uniqueCount,
      };
    }
    return {
      regenMul: 1.0 + style.regenBonus,
      speedBonus: 0,
      drainMul: 1.0,
      tierName: style.rank ? `${style.rank} RANK` : '',
      styleRank: style.rank,
      styleColor: style.color,
      uniqueCount: style.uniqueCount,
    };
  }

  getEffectiveTimeScale(baseTimeScale = this.config.timeScale) {
    // True Flash-Time: city world slows to 0.12x near-frozen time while runner keeps 0.78x speed!
    const worldMul = 1 - this.focusFactor * 0.88;
    return Math.max(0.08, (baseTimeScale || 1.0) * worldMul);
  }

  getPlayerTimeScale(baseTimeScale = this.config.timeScale) {
    const playerMul = 1 - this.focusFactor * 0.22;
    return Math.max(0.2, (baseTimeScale || 1.0) * playerMul);
  }

  updateFocusRealtime(realDt, focusHeld, focusJustPressed = false) {
    const hasEnergy = this.config.infiniteOverdrive || this.overdrive > 3.5;
    if (focusJustPressed && !this.isSinking) {
      if (hasEnergy) {
        this._focusPulseTimer = 0.24;
      } else {
        this.eventBus.emit('player:focusEmpty', { pos: { ...this.pos } });
      }
    }
    if (this._focusPulseTimer > 0) {
      this._focusPulseTimer = Math.max(0, this._focusPulseTimer - realDt);
    }
    const prevFocusing = this.isFocusing;
    const wantsFocus = (Boolean(focusHeld) || this._focusPulseTimer > 0) && !this.isSinking && hasEnergy;
    this.isFocusing = wantsFocus;
    if (this.isFocusing !== prevFocusing) {
      this.eventBus.emit('player:flashTimeChange', { active: this.isFocusing, pos: { ...this.pos } });
    }
    const target = wantsFocus ? 1 : 0;
    this.focusFactor += (target - this.focusFactor) * Math.min(1, 14 * realDt);
    if (this.focusFactor < 0.005) this.focusFactor = 0;
    if (wantsFocus && !this.config.infiniteOverdrive) {
      const perks = this.getFlowPerks();
      this.overdrive = Math.max(0, this.overdrive - 20 * perks.drainMul * realDt);
      if (this.overdrive <= 1.0) {
        this.isFocusing = false;
        this._focusPulseTimer = 0;
        this.eventBus.emit('player:flashTimeChange', { active: false, pos: { ...this.pos } });
      }
    }
    return this.getEffectiveTimeScale();
  }

  bumpCombo(label, basePoints = 100) {
    this.comboCount++;
    this.comboTimer = 4.8;
    const moveKey = String(label || 'TRICK').split('·')[0].trim().toUpperCase();
    this.comboUniqueMoves.add(moveKey);
    const uniqueCount = this.comboUniqueMoves.size;
    const countMult = 1 + (this.comboCount - 1) * 0.25;
    const varietyMult = 1 + Math.max(0, uniqueCount - 1) * 0.18;
    const gained = Math.round(basePoints * countMult * varietyMult);
    this.pendingFlowScore += gained;
    this.lastTrickLabel = label;
    const perks = this.getFlowPerks();
    this.eventBus.emit('player:combo', {
      count: this.comboCount,
      label,
      gained,
      pendingFlowScore: this.pendingFlowScore,
      flowScore: this.flowScore,
      perkTier: perks.tierName,
      styleRank: perks.styleRank,
      styleColor: perks.styleColor,
      uniqueCount,
    });
  }

  bankFlowScore() {
    if (this.pendingFlowScore <= 0) return 0;
    const banked = this.pendingFlowScore;
    this.flowScore += banked;
    if (banked > this.bestFlowChain) this.bestFlowChain = banked;
    this.pendingFlowScore = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.comboUniqueMoves.clear();
    this.eventBus.emit('player:flowBanked', {
      banked,
      totalFlowScore: this.flowScore,
      bestFlowChain: this.bestFlowChain,
    });
    return banked;
  }

  getActiveHeight() {
    return this.isSliding ? this.slideHeight : this.standHeight;
  }

  /**
   * Dedicated 90-degree vertical wall-running & skyscraper climbing tick.
   * Preserves full kinetic momentum, diagonal entry direction, and synchronized cameraYaw
   * so transitioning Street -> 90° Wall -> Rooftop -> Setback Wall is completely seamless.
   */
  _stepWallClimb(dt, input) {
    const n = this.wallNormal;
    const box = this.wallBox;
    if (!n || !box) {
      this.isWallClimbing = false;
      return false;
    }

    // Smoothly align cameraYaw with the wall's inward direction (-n.x, -n.z)
    // so cresting the 90° roof edge continues in the EXACT direction the player is pushing!
    const targetCamYaw = Math.atan2(n.x, n.z);
    let camDiff = targetCamYaw - this.cameraYaw;
    while (camDiff > Math.PI) camDiff -= Math.PI * 2;
    while (camDiff < -Math.PI) camDiff += Math.PI * 2;
    this.cameraYaw += camDiff * Math.min(1, 10 * dt);

    // Wall-kick jump off the 90° facade (preserves climb + lateral momentum!)
    if (input.jumpJustPressed) {
      const tangX = n.z;
      const tangZ = -n.x;
      const kickOut = Math.max(22, this.isBoosting ? 30 : 24);
      const kickUp = Math.max(20, this.wallClimbSpeed * 0.65);
      this.vel.x = n.x * kickOut + tangX * this.wallStrafeSpeed * 0.75;
      this.vel.z = n.z * kickOut + tangZ * this.wallStrafeSpeed * 0.75;
      this.vel.y = kickUp;
      this.isWallClimbing = false;
      this.isWallRunning = false;
      this.wallNormal = null;
      this.wallBox = null;
      this._wallCooldown = 0.24;
      this.landingSquash = -0.28;
      this.lastJumpAttempt = {
        allowed: true,
        groundedAtTick: false,
        airTimeMs: 0,
        practiceGraceUsed: false,
        tick: this.tickCount,
      };
      this.bumpCombo('90° WALL-KICK');
      this.eventBus.emit('player:jump', {
        pos: { ...this.pos },
        speed: this.speed,
        wallJump: true,
        slideJump: false,
        practiceGrace: false,
      });
      return true;
    }

    // Detach cleanly if player pulls backward (S) — strong outward kick + cooldown so it never snaps into 0 KM/H wall-run!
    if (input.moveY < -0.25) {
      const kickOut = Math.max(18, Math.min(28, this.wallClimbSpeed * 0.45));
      this.isWallClimbing = false;
      this.isWallRunning = false;
      this.isWallSliding = false;
      this.pos.x += n.x * 0.16;
      this.pos.z += n.z * 0.16;
      this.vel.x = n.x * kickOut;
      this.vel.z = n.z * kickOut;
      this.vel.y = Math.max(5.5, Math.min(13, this.wallClimbSpeed * 0.3));
      this.yaw = Math.atan2(n.x, n.z);
      this._lastWallBoxId = box.id;
      this._sameWallCooldown = 0.48;
      this.wallNormal = null;
      this.wallBox = null;
      this._wallCooldown = 0.36;
      return true;
    }

    // Preserve & build climb momentum! Boost supercharges straight up the skyscraper
    const maxClimb = this.isBoosting ? 86 : 56;
    const climbAccel = this.isBoosting ? 118 : 80;
    if (input.moveY > 0.05) {
      if (this.wallClimbSpeed < maxClimb) {
        this.wallClimbSpeed = Math.min(maxClimb, this.wallClimbSpeed + climbAccel * input.moveY * dt);
      } else {
        // Gentle overspeed bleed above cap so Hyper boost momentum carries far up tall towers
        this.wallClimbSpeed = Math.max(maxClimb, this.wallClimbSpeed * (1 - 0.6 * dt));
      }
    } else {
      // Coast upward smoothly on momentum under wall-gravity before detaching with lively horizontal carry
      this.wallClimbSpeed -= 24 * dt;
      if (this.wallClimbSpeed < 5) {
        const tangX = n.z;
        const tangZ = -n.x;
        this.isWallClimbing = false;
        this.vel.x = n.x * 16 + tangX * this.wallStrafeSpeed * 0.85;
        this.vel.z = n.z * 16 + tangZ * this.wallStrafeSpeed * 0.85;
        this.vel.y = Math.max(3.5, this.wallClimbSpeed);
        this._lastWallBoxId = box.id;
        this._sameWallCooldown = 0.38;
        this.wallNormal = null;
        this.wallBox = null;
        this._wallCooldown = 0.22;
        return true;
      }
    }

    // Horizontal tangent axis along wall face (right when facing into wall -n)
    const tangX = n.z;
    const tangZ = -n.x;
    if (Math.abs(input.moveX) > 0.05) {
      const targetStrafe = input.moveX * (this.isBoosting ? 42 : 28);
      this.wallStrafeSpeed += (targetStrafe - this.wallStrafeSpeed) * Math.min(1, 12 * dt);
    } else {
      // Stabilize straight-up climb rapidly when player is holding pure W (no accidental side-slip!)
      this.wallStrafeSpeed *= Math.max(0, 1 - 12 * dt);
    }

    // Integrate upward + lateral motion pinned flush to the 90° facade
    const prevY = this.pos.y;
    this.pos.y += this.wallClimbSpeed * dt;
    this.pos.x += tangX * this.wallStrafeSpeed * dt;
    this.pos.z += tangZ * this.wallStrafeSpeed * dt;

    // Overhead ceiling guard (skybridges, bridge crossbeams, overhangs) — never clip through undersides!
    if (this.wallClimbSpeed > 0) {
      const climbVelProbe = { y: this.wallClimbSpeed };
      if (this.physics.resolveCeiling(this.pos, climbVelProbe, this.radius, this.getActiveHeight())) {
        this.isWallClimbing = false;
        this.vel.x = n.x * 14 + tangX * this.wallStrafeSpeed * 0.6;
        this.vel.z = n.z * 14 + tangZ * this.wallStrafeSpeed * 0.6;
        this.vel.y = -2.0;
        this._lastWallBoxId = box.id;
        this._sameWallCooldown = 0.35;
        this.wallNormal = null;
        this.wallBox = null;
        this._wallCooldown = 0.24;
        return true;
      }
    }

    // Keep runner flush outside the wall face at exact radius distance
    const offset = this.radius + 0.04;
    if (n.x > 0.5) this.pos.x = box.maxX + offset;
    else if (n.x < -0.5) this.pos.x = box.minX - offset;
    else if (n.z > 0.5) this.pos.z = box.maxZ + offset;
    else if (n.z < -0.5) this.pos.z = box.minZ - offset;

    // Face directly into wall plane + subtle diagonal lean matching strafe direction
    this.yaw = Math.atan2(-n.x, -n.z);
    this.bankAngle = Math.max(-0.48, Math.min(0.48, -this.wallStrafeSpeed * 0.016));

    // Check if running laterally off the horizontal side edge of the building face
    const margin = 0.35;
    const offHorizontalEdge =
      Math.abs(n.x) > 0.5
        ? this.pos.z < box.minZ - margin || this.pos.z > box.maxZ + margin
        : this.pos.x < box.minX - margin || this.pos.x > box.maxX + margin;

    if (offHorizontalEdge) {
      // Carry full diagonal + vertical momentum smoothly off the corner edge!
      const sideSign = Math.sign(this.wallStrafeSpeed) || 1;
      const carrySide = Math.max(18, Math.abs(this.wallStrafeSpeed));
      this.isWallClimbing = false;
      this.vel.x = tangX * sideSign * carrySide + n.x * 5;
      this.vel.z = tangZ * sideSign * carrySide + n.z * 5;
      this.vel.y = Math.max(8, this.wallClimbSpeed * 0.55);
      this.wallNormal = null;
      this.wallBox = null;
      this._wallCooldown = 0.14;
      return true;
    }

    // CRESTING THE 90° ROOFTOP EDGE!
    // Maintain 100% climb momentum + exact forward direction seamlessly onto the rooftop!
    if (this.pos.y >= box.maxY - 0.15 && prevY <= box.maxY + 0.8) {
      const carrySpeed = Math.max(28, this.wallClimbSpeed);
      this.pos.y = box.maxY + 0.05;
      this.pos.x -= n.x * (this.radius + 0.85);
      this.pos.z -= n.z * (this.radius + 0.85);
      this.vel.x = -n.x * carrySpeed + tangX * this.wallStrafeSpeed * 0.65;
      this.vel.z = -n.z * carrySpeed + tangZ * this.wallStrafeSpeed * 0.65;
      this.vel.y = Math.min(7.5, this.wallClimbSpeed * 0.1);
      // Smoothly align yaw & post-turn heading onto roof forward direction (no single-frame camera snap!)
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      let crestCamDiff = targetCamYaw - this.cameraYaw;
      while (crestCamDiff > Math.PI) crestCamDiff -= Math.PI * 2;
      while (crestCamDiff < -Math.PI) crestCamDiff += Math.PI * 2;
      this.cameraYaw += Math.sign(crestCamDiff) * Math.min(Math.abs(crestCamDiff), 10.5 * dt);
      this._postTurnHeading = this.yaw;
      this._postTurnAlignTimer = 0.28;
      this.isWallClimbing = false;
      this.isWallRunning = false;
      this.wallNormal = null;
      this.wallBox = null;
      // Zero cooldown on rooftop crest enables instant supersonic multi-tier setback skyscraper chaining!
      this._wallCooldown = 0;
      this._momentumSurfTimer = 0.7;
      this._airCarrySpeed = Math.max(this._airCarrySpeed, carrySpeed);
      this.addOverdrive(18);
      this.bumpCombo('90° ROOFTOP CREST');
      this.eventBus.emit('player:rooftopCrest', { pos: { ...this.pos }, speed: carrySpeed });
      return true;
    }

    this.vel.x = tangX * this.wallStrafeSpeed;
    this.vel.y = this.wallClimbSpeed;
    this.vel.z = tangZ * this.wallStrafeSpeed;
    this.horizontalSpeed = Math.hypot(this.wallClimbSpeed, this.wallStrafeSpeed);
    this.speed = this.horizontalSpeed;
    this._airCarrySpeed = Math.max(this._airCarrySpeed, this.horizontalSpeed);
    if (this.speed > this.maxSpeedReached) this.maxSpeedReached = this.speed;

    const prevSin = Math.sin(this.stridePhase);
    this.stridePhase += (6.2 + this.speed * 0.44) * dt;
    const nextSin = Math.sin(this.stridePhase);
    if ((prevSin < 0 && nextSin >= 0) || (prevSin > 0 && nextSin <= 0)) {
      this.eventBus.emit('player:footstep', {
        pos: { ...this.pos },
        speed: this.speed,
        tier: this.tier,
        wallClimb: true,
      });
    }

    this._updateTier();
    this._processTriggers();
    return true;
  }

  /**
   * Dedicated magnetic lateral wall-running solver.
   * Locks boots smoothly onto tall skyscraper facades when approaching at parallel/glancing angles,
   * arrests downward falls into a flat/boosted horizontal glide, recharges Overdrive,
   * supports explosive canyon-crossing Wall-Run Jumps, seamless 90° climb transitions,
   * and 100%-momentum building-end launches!
   */
  _stepWallRun(dt, input) {
    const n = this.wallNormal;
    const box = this.wallBox;
    if (!n || !box) {
      this.isWallRunning = false;
      return false;
    }

    this._wallRunTimer += dt;
    const flowPerks = this.getFlowPerks();
    const maxRunSpd = (this.isBoosting ? 84 : 50) + flowPerks.speedBonus;

    // Travel direction along wall face
    const tangX = n.z * this.wallRunDir;
    const tangZ = -n.x * this.wallRunDir;

    // Compute player's camera-relative wish vector to detect intentional pull-off or climb transition
    const camFwdX = -Math.sin(this.cameraYaw);
    const camFwdZ = -Math.cos(this.cameraYaw);
    const camRightX = Math.cos(this.cameraYaw);
    const camRightZ = -Math.sin(this.cameraYaw);
    let wishX = camFwdX * input.moveY + camRightX * input.moveX;
    let wishZ = camFwdZ * input.moveY + camRightZ * input.moveX;
    const wishMag = Math.hypot(wishX, wishZ);
    if (wishMag > 0.001) {
      wishX /= wishMag;
      wishZ /= wishMag;
    }
    const wishOutOfWall = wishMag > 0.15 ? wishX * n.x + wishZ * n.z : 0;

    // Smoothly align camera slightly open (~10° away from facade) so oncoming rooftops & walls are crystal clear
    if (this.config.autoFollowCamera && this._manualOrbitCooldown <= 0) {
      const sideSign = n.x * (-tangZ) + n.z * tangX >= 0 ? 1 : -1;
      const travelCamYaw = Math.atan2(-tangX, -tangZ) + sideSign * 0.14;
      let camDiff = travelCamYaw - this.cameraYaw;
      while (camDiff > Math.PI) camDiff -= Math.PI * 2;
      while (camDiff < -Math.PI) camDiff += Math.PI * 2;
      this.cameraYaw += camDiff * Math.min(1, 5.2 * dt);
    }

    // 1. EXPLOSIVE WALL-RUN JUMP (Space) — chain skyscraper-to-skyscraper across streets!
    if (input.jumpJustPressed) {
      const kickOut = this.isBoosting ? 22.0 : 18.0;
      const carryFwd = Math.max(26, this.wallRunSpeed * 1.06);
      const kickUp = this.isBoosting ? 20.5 : 17.8;
      this.pos.x += n.x * 0.16;
      this.pos.z += n.z * 0.16;
      this.vel.x = tangX * carryFwd + n.x * kickOut;
      this.vel.z = tangZ * carryFwd + n.z * kickOut;
      this.vel.y = kickUp;
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this.isWallRunning = false;
      this.isWallClimbing = false;
      this.isWallSliding = false;
      this.airDashAvailable = true;
      this._lastWallBoxId = box.id;
      this._sameWallCooldown = 0.42;
      this._wallCooldown = 0.12; // short global cooldown lets you immediately catch the OPPOSITE skyscraper!
      this.wallNormal = null;
      this.wallBox = null;
      this.landingSquash = -0.26;
      this._momentumSurfTimer = 0.7;
      this._airCarrySpeed = Math.max(this._airCarrySpeed, Math.hypot(this.vel.x, this.vel.z));
      this.lastJumpAttempt = {
        allowed: true,
        groundedAtTick: false,
        airTimeMs: 0,
        practiceGraceUsed: false,
        tick: this.tickCount,
      };
      this.bumpCombo('WALL-RUN JUMP', 150);
      this.eventBus.emit('player:jump', {
        pos: { ...this.pos },
        speed: Math.hypot(this.vel.x, this.vel.z),
        wallJump: true,
        slideJump: false,
        practiceGrace: false,
      });
      return true;
    }

    // 2. Clean intentional detach on S or hard steer away from facade (preserves 95% forward speed!)
    if (input.moveY < -0.35 || (this._wallRunTimer > 0.14 && wishOutOfWall > 0.78)) {
      const carryFwd = Math.max(18, this.wallRunSpeed * 0.95);
      this.pos.x += n.x * 0.18;
      this.pos.z += n.z * 0.18;
      this.vel.x = tangX * carryFwd + n.x * 13;
      this.vel.z = tangZ * carryFwd + n.z * 13;
      this.vel.y = Math.max(3.5, this.wallRunVertVel);
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this.isWallRunning = false;
      this._lastWallBoxId = box.id;
      this._sameWallCooldown = 0.45;
      this._wallCooldown = 0.22;
      this.wallNormal = null;
      this.wallBox = null;
      this._momentumSurfTimer = 0.65;
      this._airCarrySpeed = Math.max(this._airCarrySpeed, carryFwd);
      return true;
    }

    // 3. Seamless transition from Lateral Wall-Run -> 90° Vertical Wall-Climb if steering hard INTO the wall!
    if (this._wallRunTimer > 0.22 && wishOutOfWall < -0.78 && input.moveY > 0.4) {
      this.isWallRunning = false;
      this.isWallClimbing = true;
      this.wallClimbSpeed = Math.max(28, Math.min(84, this.wallRunSpeed * 0.95 + 6));
      this.wallStrafeSpeed = this.wallRunDir * Math.min(18, this.wallRunSpeed * 0.25);
      this.bumpCombo('WALL-TO-CLIMB', 150);
      this.eventBus.emit('player:wallClimbStart', { pos: { ...this.pos }, normal: n });
      this._stepWallClimb(dt, input);
      return true;
    }

    // 4. Accelerate / preserve tangential wall-run momentum & recharge Overdrive
    if (input.moveY >= -0.05) {
      const accel = this.isBoosting ? 54 : 30;
      if (this.wallRunSpeed < maxRunSpd) {
        this.wallRunSpeed = Math.min(maxRunSpd, this.wallRunSpeed + accel * dt);
      } else {
        this.wallRunSpeed = Math.max(maxRunSpd, this.wallRunSpeed * (1 - 0.4 * dt));
      }
    } else {
      this.wallRunSpeed = Math.max(12, this.wallRunSpeed - 10 * dt);
    }
    this.addOverdrive(18 * flowPerks.regenMul * dt);

    // Smooth vertical glide: arrests drop fast, almost flat flight while boosting!
    const targetVert = this.isBoosting ? 0.65 : -0.35;
    if (this.wallRunVertVel < targetVert) {
      this.wallRunVertVel += (targetVert - this.wallRunVertVel) * Math.min(1, 7.5 * dt);
    }
    const wallRunGrav = (this.isBoosting ? 0.85 : 3.6) * this.config.gravityScale;
    this.wallRunVertVel = Math.max(-7.5, this.wallRunVertVel - wallRunGrav * dt);

    // 5. Integrate flush along facade
    const prevX = this.pos.x;
    const prevZ = this.pos.z;
    this.pos.x += tangX * this.wallRunSpeed * dt;
    this.pos.z += tangZ * this.wallRunSpeed * dt;
    this.pos.y += this.wallRunVertVel * dt;

    // Pin cleanly at radius distance outside facade so we never drift off or clip in!
    const offset = this.radius + 0.04;
    if (n.x > 0.5) this.pos.x = box.maxX + offset;
    else if (n.x < -0.5) this.pos.x = box.minX - offset;
    else if (n.z > 0.5) this.pos.z = box.maxZ + offset;
    else if (n.z < -0.5) this.pos.z = box.minZ - offset;

    // Overhead ceiling guard
    const ceilProbe = { y: this.wallRunVertVel };
    if (this.physics.resolveCeiling(this.pos, ceilProbe, this.radius, this.getActiveHeight())) {
      this.wallRunVertVel = Math.min(this.wallRunVertVel, -1.5);
    }

    // Check if we ran into another perpendicular solid ahead along the facade!
    const horizRes = this.physics.resolveHorizontal(this.pos, this.radius, this.getActiveHeight(), false);
    if (horizRes.blockedNormal) {
      const bn = horizRes.blockedNormal;
      const dotSame = bn.x * n.x + bn.z * n.z;
      if (Math.abs(dotSame) < 0.5) {
        // Hit a perpendicular wall ahead — check if climbable -> seamless 90° Wall-Climb!
        const climbHit = this.physics.findClimbableWall(this.pos, tangX, tangZ, 1.25, this.radius, 0.55);
        if (climbHit && this.pos.y < climbHit.topY - 0.8 && input.moveY > 0.2) {
          this.isWallRunning = false;
          this.isWallClimbing = true;
          this.wallNormal = climbHit.normal;
          this.wallBox = climbHit.box;
          this.wallClimbSpeed = Math.max(28, Math.min(84, this.wallRunSpeed));
          this.wallStrafeSpeed = 0;
          this.bumpCombo('CORNER WALL-CLIMB', 160);
          this.eventBus.emit('player:wallClimbStart', { pos: { ...this.pos }, normal: climbHit.normal });
          this._stepWallClimb(dt, input);
          return true;
        }
        // Otherwise bounce cleanly outward preserving speed
        this.isWallRunning = false;
        this.vel.x = bn.x * Math.max(20, this.wallRunSpeed * 0.82) + n.x * 8;
        this.vel.z = bn.z * Math.max(20, this.wallRunSpeed * 0.82) + n.z * 8;
        this.vel.y = Math.max(4.5, this.wallRunVertVel);
        this.wallNormal = null;
        this.wallBox = null;
        this._wallCooldown = 0.2;
        this._momentumSurfTimer = 0.6;
        return true;
      }
    }

    // 6. Rooftop lip crest if wall-run carried up near top of building
    if (this.pos.y >= box.maxY - 0.9 && this.wallRunVertVel >= -1.8) {
      const carrySpd = Math.max(24, this.wallRunSpeed);
      this.pos.y = box.maxY + 0.05;
      this.pos.x -= n.x * (this.radius + 0.75);
      this.pos.z -= n.z * (this.radius + 0.75);
      this.vel.x = tangX * carrySpd * 0.85 - n.x * carrySpd * 0.52;
      this.vel.z = tangZ * carrySpd * 0.85 - n.z * carrySpd * 0.52;
      this.vel.y = 4.2;
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this.isWallRunning = false;
      this.wallNormal = null;
      this.wallBox = null;
      this._wallCooldown = 0.1;
      this._momentumSurfTimer = 0.7;
      this._airCarrySpeed = Math.max(this._airCarrySpeed, carrySpd);
      this.bumpCombo('WALL-RUN CREST', 150);
      this.eventBus.emit('player:rooftopCrest', { pos: { ...this.pos }, speed: carrySpd });
      return true;
    }

    // 7. Reached the horizontal end of the building facade -> 100% momentum corner launch!
    const edgeMargin = 0.22;
    const offEdge =
      Math.abs(n.x) > 0.5
        ? this.pos.z < box.minZ - edgeMargin || this.pos.z > box.maxZ + edgeMargin
        : this.pos.x < box.minX - edgeMargin || this.pos.x > box.maxX + edgeMargin;

    if (offEdge) {
      const carrySpd = Math.max(22, this.wallRunSpeed);
      this.isWallRunning = false;
      this.vel.x = tangX * carrySpd + n.x * 3.5;
      this.vel.z = tangZ * carrySpd + n.z * 3.5;
      this.vel.y = Math.max(this.wallRunVertVel, 5.4);
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this._lastWallBoxId = box.id;
      this._sameWallCooldown = 0.24;
      this.wallNormal = null;
      this.wallBox = null;
      this._wallCooldown = 0.04; // instant seamless continuation onto the NEXT aligned building facade!
      this._momentumSurfTimer = 0.7;
      this._airCarrySpeed = Math.max(this._airCarrySpeed, carrySpd);
      return true;
    }

    // 8. Smooth ground touchdown while wall-running -> keep 100% forward speed seamlessly!
    const groundBelow = this.physics.raycastDown(this.pos.x, this.pos.y + 0.3, this.pos.z, 0.55);
    if (groundBelow && this.pos.y <= groundBelow.y + 0.14 && this.wallRunVertVel <= 0.6) {
      const carrySpd = Math.max(20, this.wallRunSpeed);
      this.pos.y = groundBelow.y;
      this.vel.x = tangX * carrySpd;
      this.vel.z = tangZ * carrySpd;
      this.vel.y = 0;
      this.yaw = Math.atan2(tangX, tangZ);
      this.isWallRunning = false;
      this.isGrounded = true;
      this.groundHit = groundBelow;
      this.wallNormal = null;
      this.wallBox = null;
      this._lastWallBoxId = box.id;
      this._sameWallCooldown = 0.35;
      this._wallCooldown = 0.16;
      this._momentumSurfTimer = 0.65;
      this._airCarrySpeed = 0;
      return true;
    }

    // Update kinematics, stride & footstep ticks
    this.vel.x = tangX * this.wallRunSpeed;
    this.vel.z = tangZ * this.wallRunSpeed;
    this.vel.y = this.wallRunVertVel;
    this.yaw = Math.atan2(tangX, tangZ);
    this.horizontalSpeed = this.wallRunSpeed;
    this.speed = Math.hypot(this.wallRunSpeed, this.wallRunVertVel);
    this._airCarrySpeed = Math.max(this._airCarrySpeed, this.wallRunSpeed);
    if (this.horizontalSpeed > this.maxSpeedReached) this.maxSpeedReached = this.horizontalSpeed;

    const prevSin = Math.sin(this.stridePhase);
    this.stridePhase += (6.6 + this.wallRunSpeed * 0.44) * dt;
    const nextSin = Math.sin(this.stridePhase);
    if ((prevSin < 0 && nextSin >= 0) || (prevSin > 0 && nextSin <= 0)) {
      this.eventBus.emit('player:footstep', {
        pos: { ...this.pos },
        speed: this.wallRunSpeed,
        tier: this.tier,
        wallClimb: true,
      });
    }

    // Safety guard against zero-movement hang
    if (Math.hypot(this.pos.x - prevX, this.pos.z - prevZ) < 1e-4 && this.wallRunSpeed < 8) {
      this.isWallRunning = false;
      this.wallNormal = null;
      this.wallBox = null;
      this._wallCooldown = 0.25;
      return true;
    }

    this._updateTier();
    this._processTriggers();
    return true;
  }

  /**
   * Dedicated Electric Rail & Suspension-Cable Grinding tick.
   * Rides arc-length curves smoothly, accelerates downhill, recharges Overdrive,
   * and launches with full tangent velocity on Jump or rail end!
   */
  _stepRailGrind(dt, input) {
    const rail = this.activeRail;
    if (!rail) {
      this.isGrinding = false;
      return false;
    }

    this.airDashAvailable = true;
    const perks = this.getFlowPerks();

    // Sample current position & tangent along the rail/cable
    const cur = this.physics.sampleRailAtDistance(rail, this.railDist);
    const dirX = cur.tx * this.railDir;
    const dirY = cur.ty * this.railDir;
    const dirZ = cur.tz * this.railDir;

    // Jump off rail -> crisp RAIL LAUNCH!
    if (input.jumpJustPressed) {
      const launchSpd = Math.max(32, this.railSpeed + 8);
      this.vel.x = dirX * launchSpd;
      this.vel.z = dirZ * launchSpd;
      this.vel.y = Math.max(18.5, dirY * launchSpd + 14.5);
      this._lastRailId = rail.id;
      this._railTransferWindow = 1.45;
      this.isGrinding = false;
      this.activeRail = null;
      this._railCooldown = 0.3;
      this.landingSquash = -0.26;
      this.lastJumpAttempt = {
        allowed: true,
        groundedAtTick: true,
        airTimeMs: 0,
        practiceGraceUsed: false,
        tick: this.tickCount,
      };
      this.bumpCombo('RAIL LAUNCH', 200);
      this.eventBus.emit('player:railEnd', { pos: { ...this.pos }, jumped: true });
      this.eventBus.emit('player:jump', {
        pos: { ...this.pos },
        speed: launchSpd,
        wallJump: false,
        slideJump: false,
        railJump: true,
        practiceGrace: false,
      });
      return true;
    }

    // Phase Dash directly off rail -> explosive electric launch!
    if (input.dashJustPressed && this._tryPhaseDash(input, dirX, dirZ, 1)) {
      this._lastRailId = rail.id;
      this._railTransferWindow = 1.45;
      this.isGrinding = false;
      this.activeRail = null;
      this._railCooldown = 0.34;
      this.eventBus.emit('player:railEnd', { pos: { ...this.pos }, jumped: false });
      return true;
    }

    // Slope gravity + Speedster rail acceleration!
    const maxRailSpd = (this.isBoosting ? 86 : 52) + perks.speedBonus;
    const accel = this.isBoosting ? 72 : 24;
    if (this.railSpeed < maxRailSpd) {
      this.railSpeed = Math.min(maxRailSpd, this.railSpeed + accel * dt);
    } else {
      this.railSpeed = Math.max(maxRailSpd, this.railSpeed * (1 - 0.35 * dt));
    }
    // Downhill slope (dirY < 0) boosts speed dramatically — exhilarating on the 78m suspension bridge cables!
    this.railSpeed = Math.max(26, Math.min(108, this.railSpeed - dirY * 26 * dt));

    // Rapid Overdrive recharge while grinding electric rails
    this.addOverdrive(26 * perks.regenMul * dt);

    // Advance along rail arc-length
    this.railDist += this.railDir * this.railSpeed * dt;
    const reachedEnd = this.railDist <= 0 || this.railDist >= rail.totalLength;
    const sample = this.physics.sampleRailAtDistance(rail, this.railDist);

    this.pos.x = sample.x;
    this.pos.y = sample.y;
    this.pos.z = sample.z;

    const fx = sample.tx * this.railDir;
    const fy = sample.ty * this.railDir;
    const fz = sample.tz * this.railDir;
    this.vel.x = fx * this.railSpeed;
    this.vel.y = fy * this.railSpeed;
    this.vel.z = fz * this.railSpeed;
    this.horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.speed = this.railSpeed;
    if (this.speed > this.maxSpeedReached) this.maxSpeedReached = this.speed;

    if (this.horizontalSpeed > 0.5) {
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      if (this.config.autoFollowCamera && this._manualOrbitCooldown <= 0) {
        const desiredCamYaw = Math.atan2(-this.vel.x, -this.vel.z);
        let camDiff = desiredCamYaw - this.cameraYaw;
        while (camDiff > Math.PI) camDiff -= Math.PI * 2;
        while (camDiff < -Math.PI) camDiff += Math.PI * 2;
        this.cameraYaw += camDiff * Math.min(1, 8 * dt);
      }
    }
    this.bankAngle = Math.max(-0.35, Math.min(0.35, -input.moveX * 0.32));

    this._railBonusTimer += dt;
    if (this._railBonusTimer >= 1.35) {
      this._railBonusTimer = 0;
      this.bumpCombo('RAIL GRIND', 110);
    }

    if (reachedEnd) {
      this._lastRailId = rail.id;
      this._railTransferWindow = 1.45;
      this.vel.y = Math.max(7.5, fy * this.railSpeed + 4.0);
      this.isGrinding = false;
      this.activeRail = null;
      this._railCooldown = 0.25;
      this.eventBus.emit('player:railEnd', { pos: { ...this.pos }, jumped: false });
    }

    this._updateTier();
    this._processTriggers();
    return true;
  }

  /**
   * Speedster Phase Dash / Blink Burst:
   * Spends Overdrive for an instant high-velocity forward surge + 0.25s phase window
   * that shatters ANY Tier 1–3 destructible prop/glass/pylon regardless of prior speed.
   */
  _tryPhaseDash(input, wishX, wishZ, wishMag) {
    if (this.dashCooldown > 0) return false;
    const perks = this.getFlowPerks();
    const cost = this.config.infiniteOverdrive ? 0 : Math.round(25 * perks.drainMul);
    if (!this.config.infiniteOverdrive && this.overdrive < cost) return false;

    const onSurface = this.isGrounded || this.isGrinding || this.isWallRunning || this.isWallClimbing || this.isWallSliding;
    if (!onSurface && !this.airDashAvailable) return false;

    if (!onSurface) {
      this.airDashAvailable = false;
    }

    // Grounded/surface dash uses input direction (if pressed) or facing yaw;
    // Airborne dash strictly surges along facing yaw to preserve ballistic jump feel!
    let dx = Math.sin(this.yaw);
    let dz = Math.cos(this.yaw);
    if (onSurface && wishMag > 0.15) {
      dx = wishX;
      dz = wishZ;
    }

    const curHoriz = Math.hypot(this.vel.x, this.vel.z);
    const dashSpeed = Math.min(108, Math.max(64 + perks.speedBonus, curHoriz + 28));
    this.vel.x = dx * dashSpeed;
    this.vel.z = dz * dashSpeed;
    if (!this.isGrounded) {
      this.vel.y = Math.max(this.vel.y, 4.5);
    }
    this.yaw = Math.atan2(dx, dz);
    this.isWallClimbing = false;
    this.isWallRunning = false;
    this.isWallSliding = false;
    this.wallNormal = null;
    this.wallBox = null;
    this.overdrive = Math.max(0, this.overdrive - cost);
    this.phaseTimer = 0.26;
    this.dashCooldown = 0.72;
    this.landingSquash = -0.24;
    this.bumpCombo('PHASE DASH', 180);
    this.eventBus.emit('player:phaseDash', {
      pos: { ...this.pos },
      dir: { x: dx, z: dz },
      speed: dashSpeed,
      airborne: !onSurface,
    });
    return true;
  }

  _updateTier() {
    const prevTier = this.tier;
    if (this.speed >= 86) {
      this.tier = VELOCITY_TIERS.HYPER;
    } else if (this.speed >= 62) {
      this.tier = VELOCITY_TIERS.SUPERSONIC;
    } else if (this.speed >= 36 || (this.isBoosting && this.speed >= 26)) {
      this.tier = VELOCITY_TIERS.OVERDRIVE;
    } else {
      this.tier = VELOCITY_TIERS.CRUISE;
    }
    if (this.tier !== prevTier) {
      this.eventBus.emit('player:tierChange', { from: prevTier, to: this.tier, speed: this.speed });
    }
  }

  step(dt, input) {
    this.tickCount++;

    if (Math.abs(input.camDeltaX) > 1e-5 || Math.abs(input.camDeltaY) > 1e-5) {
      this.cameraYaw -= input.camDeltaX;
      this.cameraPitch = Math.min(1.05, Math.max(-0.32, this.cameraPitch + input.camDeltaY));
      this._manualOrbitCooldown = 1.1;
    } else if (this._manualOrbitCooldown > 0) {
      this._manualOrbitCooldown = Math.max(0, this._manualOrbitCooldown - dt);
    }

    if (this._wallCooldown > 0) this._wallCooldown = Math.max(0, this._wallCooldown - dt);
    if (this._sameWallCooldown > 0) this._sameWallCooldown = Math.max(0, this._sameWallCooldown - dt);
    if (this._railCooldown > 0) this._railCooldown = Math.max(0, this._railCooldown - dt);
    if (this._railTransferWindow > 0) this._railTransferWindow = Math.max(0, this._railTransferWindow - dt);
    if (this._driftCooldown > 0) this._driftCooldown = Math.max(0, this._driftCooldown - dt);
    if (this._quickTurnCooldown > 0) this._quickTurnCooldown = Math.max(0, this._quickTurnCooldown - dt);
    if (this._vaultCooldown > 0) this._vaultCooldown = Math.max(0, this._vaultCooldown - dt);
    if (this._vaultAnimTimer > 0) this._vaultAnimTimer = Math.max(0, this._vaultAnimTimer - dt);
    if (this.phaseTimer > 0) this.phaseTimer = Math.max(0, this.phaseTimer - dt);
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this._jumpBufferTimer > 0) this._jumpBufferTimer = Math.max(0, this._jumpBufferTimer - dt);
    if (this._storedFallTimer > 0) {
      this._storedFallTimer = Math.max(0, this._storedFallTimer - dt);
      if (this._storedFallTimer <= 0) this._storedFallEnergy = 0;
    }
    if (this._landingCoastTimer > 0) this._landingCoastTimer = Math.max(0, this._landingCoastTimer - dt);
    if (this._momentumSurfTimer > 0) this._momentumSurfTimer = Math.max(0, this._momentumSurfTimer - dt);

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.bankFlowScore();
      }
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      return;
    }

    for (const [id, rem] of this._triggerCooldowns) {
      if (rem - dt <= 0) this._triggerCooldowns.delete(id);
      else this._triggerCooldowns.set(id, rem - dt);
    }

    // 1. Overdrive Boost energy (with Flow Combo & Style Rank regeneration perks!)
    const flowPerks = this.getFlowPerks();
    const canBoost = this.config.infiniteOverdrive || this.overdrive > 1.0;
    this.isBoosting = Boolean(input.boostHeld && canBoost);
    if (this.isBoosting && !this.config.infiniteOverdrive) {
      this.overdrive = Math.max(0, this.overdrive - 15 * flowPerks.drainMul * dt);
    } else if (!this.isBoosting && !this.isFocusing) {
      const baseRegen = this.isGrounded || this.isWallClimbing || this.isWallRunning || this.isGrinding ? 15 : 8;
      this.overdrive = Math.min(100, this.overdrive + baseRegen * flowPerks.regenMul * dt);
    }

    // 2. If currently grinding an electric rail or suspension bridge cable, run dedicated rail solver!
    if (this.isGrinding) {
      this._stepRailGrind(dt, input);
      return;
    }

    // 2a. If currently running vertically up a 90° wall, run dedicated vertical surface solver!
    if (this.isWallClimbing) {
      this.airDashAvailable = true;
      this._stepWallClimb(dt, input);
      return;
    }

    // 2a-bis. If currently magnetic lateral wall-running along a skyscraper facade, run dedicated wall-run solver!
    if (this.isWallRunning && this.wallBox && this.wallNormal) {
      this.airDashAvailable = true;
      this._stepWallRun(dt, input);
      return;
    }

    // 2b. If currently sinking in deep water, apply heavy water drag & submerge, then respawn nearby!
    if (this.isSinking) {
      this.sinkTimer += dt;
      this.isGrounded = false;
      this.isOnWater = false;
      this.isSliding = false;
      this.isBoosting = false;
      const waterDrag = Math.max(0, 1 - 6.8 * dt);
      this.vel.x *= waterDrag;
      this.vel.z *= waterDrag;
      this.vel.y = Math.max(-4.8, this.vel.y - 9.5 * dt);
      this.pos.x += this.vel.x * dt;
      this.pos.y += this.vel.y * dt;
      this.pos.z += this.vel.z * dt;
      this.horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);
      this.speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
      this._updateTier();

      const wz = this.activeWaterZone || this.physics.sampleWaterAt(this.pos.x, this.pos.z);
      const depthReached = wz ? this.pos.y <= wz.surfaceY - 2.35 : true;
      if (depthReached || this.sinkTimer >= 0.85) {
        const shore = wz ? this.physics.findNearestDryShore(this.pos.x, this.pos.z, wz) : null;
        let respawn = shore || this.lastDrySafePos || this.lastCheckpoint;
        // Prefer lastDrySafePos if it is even closer than the shoreline edge (e.g., bridge pier/ramp)
        if (shore && this.lastDrySafePos) {
          const dShore = Math.hypot(shore.x - this.pos.x, shore.z - this.pos.z);
          const dDry = Math.hypot(this.lastDrySafePos.x - this.pos.x, this.lastDrySafePos.z - this.pos.z);
          if (dDry < dShore && dDry < 55) {
            respawn = this.lastDrySafePos;
          }
        }
        const sinkPos = { ...this.pos };
        this.teleportTo(respawn, true);
        this.eventBus.emit('player:waterRespawn', { from: sinkPos, to: { ...respawn } });
      }
      return;
    }

    this.wasGrounded = this.isGrounded;
    this.wasOnWater = this.isOnWater;

    // 3. Slide / Dive, Crouch-Charge Launch, Air-Tricks & Precision Landing Roll rhythm buffer (0ms coyote untouched!)
    if (this._slideTapBuffer > 0) this._slideTapBuffer = Math.max(0, this._slideTapBuffer - dt);
    if (this._postLandRollWindow > 0) this._postLandRollWindow = Math.max(0, this._postLandRollWindow - dt);
    if (this._wallSkimCooldown > 0) this._wallSkimCooldown = Math.max(0, this._wallSkimCooldown - dt);
    if (this._airTrickCooldown > 0) this._airTrickCooldown = Math.max(0, this._airTrickCooldown - dt);
    if (this.landingGradeTimer > 0) this.landingGradeTimer = Math.max(0, this.landingGradeTimer - dt);
    if (this.siphonGlowTimer > 0) this.siphonGlowTimer = Math.max(0, this.siphonGlowTimer - dt);
    if (this.mantleSlideTimer > 0) this.mantleSlideTimer = Math.max(0, this.mantleSlideTimer - dt);
    if (this.orbChainTimer > 0) {
      this.orbChainTimer = Math.max(0, this.orbChainTimer - dt);
      if (this.orbChainTimer <= 0) this.orbChainCount = 0;
    }
    if (this.airTrickTimer > 0) {
      this.airTrickTimer = Math.max(0, this.airTrickTimer - dt);
      this.airTrickSpin = Math.min(1, 1 - this.airTrickTimer / 0.48);
      if (this.airTrickTimer <= 0) this.airTrickType = 0;
    }

    const wantsSlide = Boolean(input.slideHeld);
    if (input.slideJustPressed) {
      if (!this.isGrounded) {
        this._slideTapBuffer = 0.14;
      } else if (this._postLandRollWindow > 0 && this._postLandImpactVel >= 11.5) {
        this._triggerPrecisionLanding(this._postLandImpactVel);
        this._postLandRollWindow = 0;
        this._postLandImpactVel = 0;
      }
    }

    // 3a. Sonic-Frontiers-inspired Crouch-Charge Lightning Launch (Hold E + Shift while slow/stationary!)
    const canCharge =
      this.isGrounded &&
      !this.isOnWater &&
      this.horizontalSpeed < 7.5 &&
      wantsSlide &&
      Boolean(input.boostHeld);
    if (canCharge) {
      if (!this.isChargingLaunch) {
        this.isChargingLaunch = true;
        this.launchCharge = 0.08;
        this.eventBus.emit('player:chargeStart', { pos: { ...this.pos } });
      }
      this.launchCharge = Math.min(1.0, this.launchCharge + dt / 0.82);
      // Damp residual drift to coil cleanly on the spot
      this.vel.x *= Math.max(0, 1 - 14 * dt);
      this.vel.z *= Math.max(0, 1 - 14 * dt);
      // Allow aiming the launch direction with A/D or camera forward
      if (Math.abs(input.moveX) > 0.15) {
        this.yaw -= input.moveX * 2.8 * dt;
      } else {
        const camAimYaw = this.cameraYaw + Math.PI;
        let diff = camAimYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += diff * Math.min(1, 8 * dt);
      }
      this.isSliding = true;
      this.landingSquash = 0.18 + this.launchCharge * 0.22;
    } else if (this.isChargingLaunch) {
      const charge = this.launchCharge;
      this.isChargingLaunch = false;
      this.launchCharge = 0;
      if (charge >= 0.22 && this.isGrounded) {
        const launchSpd = 32 + charge * 40; // Up to 72 m/s (~259 km/h) instant burst!
        this.vel.x = Math.sin(this.yaw) * launchSpd;
        this.vel.z = Math.cos(this.yaw) * launchSpd;
        this.horizontalSpeed = launchSpd;
        this.speed = launchSpd;
        this._momentumSurfTimer = 0.95;
        this._landingCoastTimer = 0.35;
        this.isSliding = false;
        this.landingSquash = -0.26;
        this.bumpCombo(charge >= 0.85 ? 'MAX LIGHTNING LAUNCH' : 'LIGHTNING LAUNCH', Math.round(180 + charge * 180));
        this.eventBus.emit('player:chargeLaunch', { pos: { ...this.pos }, charge, speed: launchSpd });
      }
    }

    // 3b. Bomb-Rush-inspired Expressive Mid-Air Tricks (F while airborne — ZERO air-steering, pure style & Flow!)
    if (
      !this.isGrounded &&
      !this.isWallRunning &&
      !this.isWallClimbing &&
      !this.isGrinding &&
      this.airTime > 0.16 &&
      this._airTrickCooldown <= 0 &&
      Boolean(input.actJustPressed)
    ) {
      this._airTrickCycle = (this._airTrickCycle % 3) + 1;
      this.airTrickType = this._airTrickCycle; // 1: 360 Corkscrew, 2: Lightning Frontflip, 3: Speed-Force Pose
      this.airTrickTimer = 0.48;
      this.airTrickSpin = 0;
      this._airTrickCooldown = 0.56;
      const trickNames = ['', '360° CORKSCREW', 'LIGHTNING FLIP', 'SPEED-FORCE POSE'];
      const label = trickNames[this.airTrickType];
      this.addOverdrive(14);
      this.bumpCombo(label, 210);
      this.eventBus.emit('player:airTrick', {
        pos: { ...this.pos },
        type: this.airTrickType,
        label,
      });
    }

    if (!this.isChargingLaunch && wantsSlide && !this.isSliding) {
      this.isSliding = true;
      this._driftTurnAccum = 0;
      if (this.isGrounded && this.horizontalSpeed > 12) {
        const boost = 10.5;
        this.vel.x += Math.sin(this.yaw) * boost;
        this.vel.z += Math.cos(this.yaw) * boost;
      } else if (!this.isGrounded) {
        this.vel.y = Math.min(this.vel.y, -30);
      }
      this.eventBus.emit('player:slideStart', { pos: { ...this.pos }, airborne: !this.isGrounded });
    } else if (!this.isChargingLaunch && !wantsSlide && this.isSliding) {
      // Release slide after carving a sharp corner >= 33° -> fire Kinetic Corner Drift Boost!
      if (this.isGrounded && this._driftTurnAccum >= 0.58 && this._driftCooldown <= 0 && this.horizontalSpeed >= 24) {
        this._triggerCornerDriftBoost();
      }
      this._driftTurnAccum = 0;
      this.isSliding = false;
    } else if (!this.isChargingLaunch && !wantsSlide) {
      this.isSliding = false;
      this._driftTurnAccum = 0;
    }

    // 3b. Stationary Pivot-Turn (A/D at < 3.0 m/s) & Smooth Quick-180° Flick (S tap when slow)
    const preHoriz = Math.hypot(this.vel.x, this.vel.z);
    let didStationaryTurn = false;
    if (this._postTurnAlignTimer > 0) this._postTurnAlignTimer = Math.max(0, this._postTurnAlignTimer - dt);
    if (this._quickTurnTimer > 0) {
      this._quickTurnTimer = Math.max(0, this._quickTurnTimer - dt);
      let qDiff = this._quickTurnTargetYaw - this.yaw;
      while (qDiff > Math.PI) qDiff -= Math.PI * 2;
      while (qDiff < -Math.PI) qDiff += Math.PI * 2;
      const step = Math.sign(qDiff) * Math.min(Math.abs(qDiff), 14.5 * dt);
      this.yaw += step;
      if (this.config.autoFollowCamera && this._manualOrbitCooldown <= 0) {
        const targetCam = this._quickTurnTargetYaw - Math.PI;
        let cDiff = targetCam - this.cameraYaw;
        while (cDiff > Math.PI) cDiff -= Math.PI * 2;
        while (cDiff < -Math.PI) cDiff += Math.PI * 2;
        this.cameraYaw += Math.sign(cDiff) * Math.min(Math.abs(cDiff), 14.5 * dt);
      }
      if (Math.abs(qDiff) < 0.02) this._quickTurnTimer = 0;
    }
    if (this.isGrounded && !this.isOnWater && preHoriz < 3.0) {
      if (Math.abs(input.moveX) > 0.15 && Math.abs(input.moveY) < 0.25) {
        const pivotStep = input.moveX * 3.8 * dt;
        this.yaw -= pivotStep;
        if (this.config.autoFollowCamera && this._manualOrbitCooldown <= 0) {
          this.cameraYaw = this.yaw - Math.PI;
        }
        didStationaryTurn = true;
      } else if (input.moveY < -0.78 && Math.abs(input.moveX) < 0.25 && this._quickTurnCooldown <= 0) {
        this._quickTurnTargetYaw = this.yaw + Math.PI;
        this._quickTurnTimer = 0.26;
        this._quickTurnCooldown = 0.48;
        didStationaryTurn = true;
      }
    }

    // Track continuous lateral steer hold & detect clean lateral release (prevents D->W camera-lag yank!)
    const prevSteerSign = this._steerSign;
    const curSteerSign = Math.abs(input.moveX) > 0.12 ? Math.sign(input.moveX) : 0;
    if (curSteerSign !== 0 && this.isGrounded) {
      this._postTurnAlignTimer = 0;
      if (curSteerSign !== this._steerSign) {
        this._steerHoldTime = dt;
        this._steerSign = curSteerSign;
      } else {
        this._steerHoldTime = Math.min(0.6, this._steerHoldTime + dt);
      }
    } else {
      if (prevSteerSign !== 0 && this.isGrounded && preHoriz > 4.0) {
        this._postTurnHeading = Math.atan2(this.vel.x, this.vel.z);
        this._postTurnAlignTimer = 0.34;
      }
      this._steerHoldTime = 0;
      this._steerSign = 0;
    }

    // 4. Camera-relative desired movement vector (with seamless post-turn heading lock on straight W!)
    const camFwdX = -Math.sin(this.cameraYaw);
    const camFwdZ = -Math.cos(this.cameraYaw);
    const camRightX = Math.cos(this.cameraYaw);
    const camRightZ = -Math.sin(this.cameraYaw);

    let wishX = didStationaryTurn ? 0 : camFwdX * input.moveY + camRightX * input.moveX;
    let wishZ = didStationaryTurn ? 0 : camFwdZ * input.moveY + camRightZ * input.moveX;
    // After finishing a sharp lateral turn and releasing A/D into pure W, lock straight onto the runner's
    // turned heading while the camera glides behind — eliminates backward camera-lag pull into walls!
    if (
      !didStationaryTurn &&
      this._postTurnAlignTimer > 0 &&
      this._manualOrbitCooldown <= 0 &&
      input.moveY > 0.45 &&
      Math.abs(input.moveX) < 0.12 &&
      preHoriz > 4.0
    ) {
      wishX = Math.sin(this._postTurnHeading);
      wishZ = Math.cos(this._postTurnHeading);
    }
    const wishMag = Math.hypot(wishX, wishZ);
    if (wishMag > 0.001) {
      wishX /= wishMag;
      wishZ /= wishMag;
    }

    // 5. CONTROLLED, SILKY-SMOOTH SPEEDSTER ACCELERATION & C1 ANGULAR-VELOCITY CARVING!
    const baseMax = (this.isBoosting ? 80 : 45) + flowPerks.speedBonus;
    const maxSpeed = this.isSliding ? baseMax * 1.12 : baseMax;
    // 5a. Phase Dash / Blink Burst trigger (BEFORE reading curHoriz so ground accel preserves the surge!)
    if (input.dashJustPressed) {
      this._tryPhaseDash(input, wishX, wishZ, wishMag);
    }

    const curHoriz = Math.hypot(this.vel.x, this.vel.z);
    this._isBraking = false;

    if (wishMag > 0.05) {
      if (this.isGrounded && !this.isSliding) {
        const accelRate = this.isBoosting ? 102 : 76;
        // Snappy athletic launch off standstill while staying easy to modulate at street speed
        const minLaunchSpd = this.isBoosting ? 12.5 : 8.5;
        const nextSpd =
          curHoriz < minLaunchSpd * wishMag
            ? Math.max(curHoriz + accelRate * dt, minLaunchSpd * wishMag)
            : curHoriz + accelRate * dt;
        const targetSpeed = Math.max(curHoriz, Math.min(maxSpeed * wishMag, nextSpd));

        if (curHoriz < 1.2) {
          this.vel.x = wishX * targetSpeed;
          this.vel.z = wishZ * targetSpeed;
          this._turnAngVel = 0;
        } else {
          const curAng = Math.atan2(this.vel.x, this.vel.z);
          const wishAng = Math.atan2(wishX, wishZ);
          let angDiff = wishAng - curAng;
          while (angDiff > Math.PI) angDiff -= Math.PI * 2;
          while (angDiff < -Math.PI) angDiff += Math.PI * 2;
          // Deterministic tie-breaker near exact ±180° reversal so sign never jitters
          if (Math.abs(Math.abs(angDiff) - Math.PI) < 0.06) {
            angDiff = this._lastTurnSign * Math.PI;
          }
          const align = Math.cos(angDiff);
          const isPureReverse = input.moveY < -0.55 && Math.abs(input.moveX) < 0.25;

          // Active Kinetic Braking ONLY on pure S reversal above 24 m/s (with hysteresis latch so 180° pivot completes smoothly!)
          if (this._hairpinPivotTimer > 0) this._hairpinPivotTimer = Math.max(0, this._hairpinPivotTimer - dt);
          if (!this.isOnWater && isPureReverse && align < -0.7 && curHoriz > 24 && this._hairpinPivotTimer <= 0) {
            this._isBraking = true;
            this._turnAngVel *= Math.max(0, 1 - 14 * dt);
            const brakeDecel = this.isBoosting ? 104 : 84;
            const braked = Math.max(20, curHoriz - brakeDecel * dt);
            const scale = braked / curHoriz;
            this.vel.x *= scale;
            this.vel.z *= scale;
            if (braked <= 24.5) {
              // Commit cleanly into the 180° turnaround pivot without oscillating at the 24 m/s boundary!
              this._hairpinPivotTimer = 0.55;
            }
          } else {
            if (isPureReverse && align < -0.5 && curHoriz <= 24.5) {
              this._hairpinPivotTimer = Math.max(this._hairpinPivotTimer, 0.45);
            }
            // Smooth C1 Angular-Velocity Steering:
            // - Short taps (0-140ms): effortless lane weaving at 200-350 KM/H with zero frame-1 snap
            // - Sustained hold (>140ms): authoritative, silky 90° & 135° corner carving with bounded jerk
            const speedNorm = Math.min(1, curHoriz / 80);
            const isHairpin = align < -0.25;
            const baseLo = this.isOnWater
              ? this.isBoosting
                ? 5.8
                : 4.5
              : this.isBoosting
              ? 6.4
              : 5.0;
            const baseHi = this.isOnWater
              ? this.isBoosting
                ? 10.2
                : 7.8
              : this.isBoosting
              ? isHairpin
                ? 13.5
                : 10.8
              : isHairpin
              ? 10.8
              : 8.6;
            const holdRamp =
              this.config.precisionSteering !== false
                ? Math.min(1, Math.max(0, (this._steerHoldTime - 0.03) / 0.2))
                : 1;
            const highSpeedDamp = 1 - 0.14 * speedNorm * (1 - holdRamp);
            const maxTurnRate = (baseLo + (baseHi - baseLo) * (isHairpin ? Math.max(0.75, holdRamp) : holdRamp)) * highSpeedDamp;

            // Smooth proportional angular velocity target with finite C1 angular acceleration
            // Use snappier counter-damping when straightening out (e.g. D -> W) so exit overshoot stays < 5°!
            const desiredAngVel = Math.max(-maxTurnRate, Math.min(maxTurnRate, angDiff * 13.5));
            const isStraightening = this._postTurnAlignTimer > 0 && Math.abs(angDiff) < 0.35;
            const angAccel = isStraightening ? 175 : this.isBoosting ? 84 : 68;
            const dv = desiredAngVel - this._turnAngVel;
            const maxDv = angAccel * dt;
            if (Math.abs(dv) <= maxDv) this._turnAngVel = desiredAngVel;
            else this._turnAngVel += Math.sign(dv) * maxDv;

            let stepAng = this._turnAngVel * dt;
            // Prevent overshooting wishAng when settling into a straight line
            if (Math.abs(angDiff) < Math.abs(stepAng) && Math.sign(angDiff) === Math.sign(stepAng)) {
              stepAng = angDiff;
              this._turnAngVel = angDiff / Math.max(dt, 1e-4);
            }
            if (Math.abs(stepAng) > 0.002) {
              this._lastTurnSign = Math.sign(stepAng);
            }
            const nextAng = curAng + stepAng;

            // Keep 100% kinetic speed through 90° cuts; smooth controlled scrub only on >120° hairpins
            const hairpinCut = this.isBoosting ? -0.52 : -0.45;
            const hairpinBleed = this.isBoosting ? 1.5 : 2.4;
            const turnSpeed =
              align < hairpinCut
                ? Math.max(this.isBoosting ? 24 : 18, targetSpeed * (1 - hairpinBleed * dt))
                : targetSpeed;
            this.vel.x = Math.sin(nextAng) * turnSpeed;
            this.vel.z = Math.cos(nextAng) * turnSpeed;
          }
        }
      } else if (this.isGrounded && this.isSliding) {
        // Silky high-grip arcade drift-carving during ground slides (no double-turn, zero speed fighting!)
        const slideAccel = this.isBoosting ? 58 : 34;
        const slideSpd = Math.max(curHoriz, Math.min(maxSpeed, curHoriz + slideAccel * wishMag * dt));
        if (curHoriz > 3.5) {
          const curAng = Math.atan2(this.vel.x, this.vel.z);
          const wishAng = Math.atan2(wishX, wishZ);
          let angDiff = wishAng - curAng;
          while (angDiff > Math.PI) angDiff -= Math.PI * 2;
          while (angDiff < -Math.PI) angDiff += Math.PI * 2;
          if (Math.abs(Math.abs(angDiff) - Math.PI) < 0.06) {
            angDiff = this._lastTurnSign * Math.PI;
          }
          const maxCarveRate = this.isBoosting ? 12.2 : 9.0;
          const desiredAngVel = Math.max(-maxCarveRate, Math.min(maxCarveRate, angDiff * 12.5));
          const angAccel = this.isBoosting ? 76 : 60;
          const dv = desiredAngVel - this._turnAngVel;
          const maxDv = angAccel * dt;
          if (Math.abs(dv) <= maxDv) this._turnAngVel = desiredAngVel;
          else this._turnAngVel += Math.sign(dv) * maxDv;

          let carveStep = this._turnAngVel * dt;
          if (Math.abs(angDiff) < Math.abs(carveStep) && Math.sign(angDiff) === Math.sign(carveStep)) {
            carveStep = angDiff;
            this._turnAngVel = angDiff / Math.max(dt, 1e-4);
          }
          if (Math.abs(carveStep) > 0.002) this._lastTurnSign = Math.sign(carveStep);
          const nextAng = curAng + carveStep;
          this.vel.x = Math.sin(nextAng) * slideSpd;
          this.vel.z = Math.cos(nextAng) * slideSpd;
          if (curHoriz >= 24 && Math.abs(input.moveX) > 0.35) {
            this._driftTurnAccum += Math.abs(carveStep);
            if (this._driftTurnAccum >= 0.72 && this._driftCooldown <= 0) {
              this._triggerCornerDriftBoost();
              this._driftTurnAccum = 0;
            }
          }
        } else {
          this.vel.x = wishX * slideSpd;
          this.vel.z = wishZ * slideSpd;
        }
      } else {
        // Ballistic jump physics: preserve launch direction and horizontal momentum mid-air!
        // Only allow a small nudge when jumping straight up from a standstill (curHoriz < 1.2).
        this._turnAngVel *= Math.max(0, 1 - 12 * dt);
        if (curHoriz < 1.2) {
          const standHopAccel = 10;
          this.vel.x += wishX * standHopAccel * wishMag * dt;
          this.vel.z += wishZ * standHopAccel * wishMag * dt;
          const hopSpd = Math.hypot(this.vel.x, this.vel.z);
          if (hopSpd > 6) {
            const s = 6 / hopSpd;
            this.vel.x *= s;
            this.vel.z *= s;
          }
        }
      }

      // Unleash banked fall energy if the player presses movement within 280ms of touchdown!
      if (this.isGrounded && this._storedFallTimer > 0 && this._storedFallEnergy > 0 && !this._isBraking) {
        const curSpdNow = Math.hypot(this.vel.x, this.vel.z);
        if (this._storedFallEnergy > curSpdNow + 1.0) {
          const dirX = curSpdNow > 4 ? this.vel.x * 0.45 + wishX * curSpdNow * 0.55 : wishX;
          const dirZ = curSpdNow > 4 ? this.vel.z * 0.45 + wishZ * curSpdNow * 0.55 : wishZ;
          const len = Math.hypot(dirX, dirZ) || 1;
          const surgeSpd = Math.min(114, this._storedFallEnergy);
          this.vel.x = (dirX / len) * surgeSpd;
          this.vel.z = (dirZ / len) * surgeSpd;
          this._momentumSurfTimer = Math.max(this._momentumSurfTimer, 0.7);
        }
        this._storedFallEnergy = 0;
        this._storedFallTimer = 0;
      }

      const newHoriz = Math.hypot(this.vel.x, this.vel.z);
      const hardCap = 114; // ~410 km/h Mach burst cap!
      if (newHoriz > hardCap) {
        const s = hardCap / newHoriz;
        this.vel.x *= s;
        this.vel.z *= s;
      } else if (newHoriz > maxSpeed && this.phaseTimer <= 0) {
        // Momentum Surf: preserve high speed from drops, vaults, wall-runs & boosts instead of chopping it!
        const groundBleed = this._momentumSurfTimer > 0 ? 0.35 : 1.35;
        const bleed = Math.max(0, 1 - (this.isGrounded ? groundBleed : 0.08 * this.config.airDragScale) * dt);
        const clamped = Math.max(maxSpeed, newHoriz * bleed);
        const s = clamped / newHoriz;
        this.vel.x *= s;
        this.vel.z *= s;
      }
    } else {
      this._turnAngVel *= Math.max(0, 1 - 16 * dt);
      const decel = this.isGrounded
        ? this.isSliding
          ? 1.8
          : this.isOnWater
          ? 22.0 // releasing throttle on water rapidly sheds speed -> triggers sinking!
          : this._landingCoastTimer > 0
          ? 2.2 // soft landing coast so brief key release during touchdown never hits invisible mud!
          : 12.6 // crisp controlled stop when deliberately releasing keys on rooftops
        : 0.06 * this.config.airDragScale; // preserve horizontal momentum while falling!
      const factor = Math.max(0, 1 - decel * dt);
      this.vel.x *= factor;
      this.vel.z *= factor;
      if (this.isGrounded && Math.hypot(this.vel.x, this.vel.z) < 0.25) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }

    const horizSpd = Math.hypot(this.vel.x, this.vel.z);
    if (!this.isGrounded) {
      if (horizSpd > this._airCarrySpeed) {
        this._airCarrySpeed = horizSpd;
      }
      if (this.vel.y < -1.0 && -this.vel.y > this._lastFallSpeed) {
        this._lastFallSpeed = -this.vel.y;
      }
    }

    if (horizSpd > 0.8) {
      const targetYaw = Math.atan2(this.vel.x, this.vel.z);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * (1 - Math.exp(-(this.isBoosting ? 24 : 18) * dt));

      // Smooth C1 speedster banking driven by continuous angular velocity (zero frame-1 S-curve twitch!)
      if (this.isGrounded) {
        const speedWeight = Math.min(1, horizSpd / 28);
        const rawBank = -this._turnAngVel * 0.068 * speedWeight;
        const targetBank = Math.max(-0.64, Math.min(0.64, rawBank));
        this.bankAngle += (targetBank - this.bankAngle) * (1 - Math.exp(-12 * dt));
      } else {
        this.bankAngle *= Math.exp(-8 * dt);
      }

      // Smooth, non-spiraling auto-follow camera:
      // - Pause auto-follow while pulling S / S+A / S+D so 135°/180° turn-backs never chase their own camera!
      // - During diagonal W+D hold: gentle follow so diagonals carve sweeping arcs instead of dizzying spirals
      // - On post-turn release (D->W): swift spring catch-up directly behind the new heading!
      if (this.config.autoFollowCamera && this._manualOrbitCooldown <= 0 && !this._isBraking && input.moveY >= -0.15) {
        const desiredCamYaw = Math.atan2(-this.vel.x, -this.vel.z);
        let camDiff = desiredCamYaw - this.cameraYaw;
        while (camDiff > Math.PI) camDiff -= Math.PI * 2;
        while (camDiff < -Math.PI) camDiff += Math.PI * 2;

        const absCamDiff = Math.abs(camDiff);
        const isDiagonal = Math.abs(input.moveX) > 0.2 && input.moveY > 0.2;
        const isPureStrafe = Math.abs(input.moveX) > 0.2 && Math.abs(input.moveY) <= 0.2;
        const steerRamp = Math.min(1, Math.max(0, (this._steerHoldTime - 0.04) / 0.2));

        let maxCamRate;
        if (this._postTurnAlignTimer > 0) {
          // Swift smooth catch-up right after completing a sharp turn so camera swings behind new avenue
          maxCamRate = Math.min(10.5, 5.8 + absCamDiff * 4.5);
        } else if (isDiagonal) {
          // Progressive W+D cornering: surgical on short taps, authoritative 90° street-corner sweep on hold!
          const diagBase = this.isBoosting ? 2.1 + 2.8 * steerRamp : 1.4 + 1.6 * steerRamp;
          maxCamRate = Math.min(8.2, diagBase + Math.max(0, absCamDiff - 0.35) * 3.2);
        } else if (isPureStrafe) {
          // Crisp follow on pure A/D 90° cuts so camera never falls >45° behind the runner
          maxCamRate = Math.min(9.5, (this.isBoosting ? 3.2 : 2.4) + absCamDiff * 3.6);
        } else {
          // Straightaway centering
          maxCamRate = Math.min(10.0, (this.isBoosting ? 7.6 : 5.4) + absCamDiff * 2.2);
        }

        const camStep = Math.sign(camDiff) * Math.min(absCamDiff, maxCamRate * dt);
        this.cameraYaw += camStep;
      }
    } else {
      this.bankAngle *= Math.exp(-14 * dt);
    }

    // 5b. PARKOUR PACK: SEAMLESS SPEED VAULT (obstacles/cars/HVAC) & LEDGE MANTLE (rooftop lip catch)!
    if (this._vaultCooldown <= 0 && !this.isSliding && wishMag > 0.15) {
      const moveDirX = horizSpd > 2 ? this.vel.x / horizSpd : wishX;
      const moveDirZ = horizSpd > 2 ? this.vel.z / horizSpd : wishZ;
      const probeDist = Math.min(2.1, Math.max(0.95, horizSpd * dt + 0.6));

      if (!this.isGrounded && this.vel.y <= 11.5 && (horizSpd >= 3.0 || this._airCarrySpeed >= 6) && input.moveY > 0.25) {
        const ledge = this.physics.findVaultOrMantleLedge(this.pos, moveDirX, moveDirZ, this.radius, 0.52, 2.45, probeDist);
        if (ledge) {
          const carrySpd = Math.min(114, Math.max(20, Math.max(horizSpd, this._airCarrySpeed * 0.96)));
          // Blend travel direction with inward rooftop normal so mantling feels fluid, never snapping awkwardly!
          const bx = moveDirX * 0.55 - ledge.normal.x * 0.45;
          const bz = moveDirZ * 0.55 - ledge.normal.z * 0.45;
          const bl = Math.hypot(bx, bz) || 1;
          const mantleSlide = Boolean(input.slideHeld);
          const finalSpd = mantleSlide ? Math.min(116, carrySpd + 9.5) : carrySpd;
          this.pos.x = ledge.landX;
          this.pos.y = ledge.topY + 0.05;
          this.pos.z = ledge.landZ;
          this.vel.x = (bx / bl) * finalSpd;
          this.vel.z = (bz / bl) * finalSpd;
          this.vel.y = mantleSlide ? 0.45 : 2.6;
          this.yaw = Math.atan2(this.vel.x, this.vel.z);
          this.isGrounded = mantleSlide;
          this.isSliding = mantleSlide;
          this.isWallRunning = false;
          this.isWallSliding = false;
          this.airDashAvailable = true;
          this._vaultCooldown = 0.26;
          this._vaultAnimTimer = 0.24;
          if (mantleSlide) this.mantleSlideTimer = 0.55;
          this._momentumSurfTimer = mantleSlide ? 0.9 : 0.7;
          this._airCarrySpeed = Math.max(this._airCarrySpeed, finalSpd);
          this.landingSquash = mantleSlide ? 0.28 : -0.18;
          this.addOverdrive(mantleSlide ? 18 : 12);
          this.bumpCombo(mantleSlide ? 'MANTLE SLIDE' : 'LEDGE MANTLE', mantleSlide ? 230 : 150);
          this.eventBus.emit(mantleSlide ? 'player:mantleSlide' : 'player:mantle', {
            pos: { ...this.pos },
            topY: ledge.topY,
            speed: finalSpd,
          });
        }
      } else if (this.isGrounded && horizSpd >= 10 && input.moveY > 0.3) {
        const obs = this.physics.findVaultOrMantleLedge(this.pos, moveDirX, moveDirZ, this.radius, 0.6, 1.95, probeDist);
        if (obs && obs.depthAlongDir <= 6.5) {
          const vaultCap = Math.min(114, Math.max(maxSpeed, horizSpd + 5.5));
          const vaultSpd = Math.min(vaultCap, Math.max(horizSpd + 5.5, 24));
          this.pos.x = obs.landX;
          this.pos.y = obs.topY + 0.08;
          this.pos.z = obs.landZ;
          this.vel.x = moveDirX * vaultSpd;
          this.vel.z = moveDirZ * vaultSpd;
          this.vel.y = 7.4;
          this.isGrounded = false;
          this.airDashAvailable = true;
          this._vaultCooldown = 0.28;
          this._vaultAnimTimer = 0.26;
          this._momentumSurfTimer = 0.7;
          this._airCarrySpeed = Math.max(this._airCarrySpeed, vaultSpd);
          this.landingSquash = -0.22;
          this.addOverdrive(10);
          this.bumpCombo('SPEED VAULT', 120);
          this.eventBus.emit('player:vault', { pos: { ...this.pos }, topY: obs.topY });
        }
      }
    }

    // 6. CLEAN ANGLE-SEPARATED WALL ENGAGEMENT:
    //    - Head-on (wish intoWall >= 0.72 AND actual velocity moving into wall) -> 90° Vertical Wall-Climb!
    //    - Glancing / Parallel alongside tall facade -> Dedicated Magnetic Lateral Wall-Run!
    const ignoreSameWallId = this._sameWallCooldown > 0 ? this._lastWallBoxId : -1;
    if (
      this._wallCooldown <= 0 &&
      !this.isSliding &&
      input.moveY > 0.25 &&
      (horizSpd >= 16 || (this.isBoosting && horizSpd >= 10))
    ) {
      const probeDist = Math.min(2.4, Math.max(1.1, horizSpd * dt + 0.6));
      const wallHit = this.physics.findClimbableWall(this.pos, wishX, wishZ, probeDist, this.radius, 0.72);
      if (wallHit && wallHit.box.id !== ignoreSameWallId && this.pos.y < wallHit.topY - 0.6) {
        const velIntoWall =
          horizSpd > 1.0 ? -(this.vel.x * wallHit.normal.x + this.vel.z * wallHit.normal.z) / horizSpd : 0;
        const intentionalApproach =
          velIntoWall >= 0.45 || (wallHit.dist <= this.radius + 0.16 && wallHit.intoWall >= 0.85);
        if (intentionalApproach) {
          this.isWallClimbing = true;
          this.isWallRunning = false;
          this.isWallSliding = false;
          this.isGrounded = false;
          this.isOnWater = false;
          this.airDashAvailable = true;
          this.wallNormal = wallHit.normal;
          this.wallBox = wallHit.box;
          const tangX = wallHit.normal.z;
          const tangZ = -wallHit.normal.x;
          const alongWall = this.vel.x * tangX + this.vel.z * tangZ;
          const intoWall = Math.max(0, -(this.vel.x * wallHit.normal.x + this.vel.z * wallHit.normal.z));
          this.wallClimbSpeed = Math.max(26, Math.min(86, Math.max(intoWall, horizSpd, this._airCarrySpeed) + (this.isBoosting ? 8 : 2)));
          this.wallStrafeSpeed = Math.abs(input.moveX) > 0.1 ? alongWall * 0.75 : alongWall * 0.2;
          this.bumpCombo('90° WALL-CLIMB', 140);
          this.eventBus.emit('player:wallClimbStart', { pos: { ...this.pos }, normal: wallHit.normal });
          this._stepWallClimb(dt, input);
          return;
        }
      }
    }

    // 6b. Magnetic Lateral Wall-Run Entry (speed-scaled probe so high-speed approaches lock cleanly with ZERO speed dip!)
    const engageLateralWallRun = (latHit, fromGround) => {
      this.isWallRunning = true;
      this.isWallClimbing = false;
      this.isWallSliding = false;
      this.isGrounded = false;
      this.isOnWater = false;
      this.airDashAvailable = true;
      this.wallNormal = latHit.normal;
      this.wallBox = latHit.box;
      this.wallRunDir = latHit.wallRunDir;
      const entrySpd = Math.max(horizSpd, this._airCarrySpeed);
      this.wallRunSpeed = Math.max(24, Math.min(114, entrySpd * 1.04));
      if (fromGround) {
        this.pos.y += 0.36;
        this.wallRunVertVel = 4.4;
      } else {
        // Smoothly arrest downward fall velocity into an exhilarating horizontal wall-run glide!
        this.wallRunVertVel = Math.max(-1.6, Math.min(8.5, this.vel.y * 0.45 + 3.0));
      }
      this._wallRunTimer = 0;
      this._lastFallSpeed = 0;
      this._momentumSurfTimer = 0.7;
      this.bumpCombo('WALL-RUN', 120);
      this.eventBus.emit('player:wallRunStart', { pos: { ...this.pos }, normal: latHit.normal });
      this._stepWallRun(dt, input);
    };

    if (this._wallCooldown <= 0 && !this.isSliding && !this.isWallClimbing) {
      const canAirWallRun =
        !this.isGrounded &&
        (horizSpd >= 9.5 || this._airCarrySpeed >= 12) &&
        this.vel.y > -34 &&
        (input.moveY >= -0.1 || Math.abs(input.moveX) > 0.12);
      const canGroundWallRun = this.isGrounded && !this.isOnWater && horizSpd >= 18 && input.moveY > 0.25;
      if (canAirWallRun || canGroundWallRun) {
        const probeMax = canAirWallRun
          ? Math.min(2.4, Math.max(1.15, horizSpd * dt + 0.7))
          : Math.min(1.05, Math.max(0.55, horizSpd * dt + 0.25));
        const latHit = this.physics.findLateralWall(
          this.pos,
          this.vel.x,
          this.vel.z,
          probeMax,
          this.radius,
          ignoreSameWallId
        );
        // On ground, require a deliberate >= 20° commit (intoWall >= 0.34) near the facade so shallow street turns
        // glide cleanly along sidewalks instead of accidentally lifting off the road into a wall-run!
        const groundContactReach = this.radius + Math.max(0.55, horizSpd * dt * 0.9);
        const passesGroundAngle =
          !canGroundWallRun || (latHit && latHit.intoWall >= 0.34 && latHit.dist <= groundContactReach);
        if (latHit && passesGroundAngle) {
          engageLateralWallRun(latHit, canGroundWallRun);
          return;
        }
      }
    }

    // 7. STRICT ZERO-COYOTE-TIME GROUND VERIFICATION BEFORE JUMP (includes water hydroplane!)
    const preGround = this.physics.raycastDown(this.pos.x, this.pos.y + 0.16, this.pos.z, 0.34);
    const preWater = this.physics.sampleWaterAt(this.pos.x, this.pos.z);
    if (this.vel.y <= 0.15 && preGround && preGround.distance <= 0.24) {
      this.isGrounded = true;
      this.isOnWater = false;
      this.groundHit = preGround;
      this.airTime = 0;
      this.airDashAvailable = true;
      this.groundedTicks++;
    } else if (
      this.vel.y <= 0.15 &&
      preWater &&
      Math.abs(this.pos.y - preWater.surfaceY) <= 0.28 &&
      horizSpd >= WATER_RUN_MIN_SPEED
    ) {
      this.isGrounded = true;
      this.isOnWater = true;
      this.groundHit = {
        y: preWater.surfaceY,
        distance: Math.max(0, this.pos.y - preWater.surfaceY),
        normal: { x: 0, y: 1, z: 0 },
        tag: 'water',
        id: preWater.id,
      };
      this.airTime = 0;
      this.airDashAvailable = true;
      this.groundedTicks++;
    } else if (this.vel.y > 0.15) {
      this.isGrounded = false;
      this.isOnWater = false;
      this.groundHit = preGround;
    }

    // 8. JUMP CHECK — STRICT isGrounded === true ON ACTIVE TICK (ZERO COYOTE TIME!)
    // Pre-land jump buffer (~90ms) ONLY fires when isGrounded === true after landing — NEVER mid-air!
    const executeJump = ({ wallJumpAllowed = false, wallSlideJump = false, practiceGraceUsed = false, buffered = false }) => {
      if (practiceGraceUsed) {
        this.practiceGraceUsedInRun = true;
      }
      const slideJumpBonus = this.isSliding && this.isGrounded ? 10.5 : 0;
      const jumpVel = this.isBoosting ? 19.5 : 16.5;
      this.vel.y = wallSlideJump ? 18.0 : jumpVel;
      if (slideJumpBonus > 0) {
        this.vel.x += Math.sin(this.yaw) * slideJumpBonus;
        this.vel.z += Math.cos(this.yaw) * slideJumpBonus;
        this.isSliding = false;
        this.bumpCombo('SLIDE LAUNCH', 140);
      }
      if ((wallJumpAllowed || wallSlideJump) && !this.isGrounded && this.wallNormal) {
        const kickOut = wallSlideJump ? 20.0 : 18.5;
        const n = this.wallNormal;
        const tangX = n.z;
        const tangZ = -n.x;
        const along = this.vel.x * tangX + this.vel.z * tangZ;
        this.pos.x += n.x * 0.14;
        this.pos.z += n.z * 0.14;
        this.vel.x = n.x * kickOut + tangX * along;
        this.vel.z = n.z * kickOut + tangZ * along;
        this.yaw = Math.atan2(this.vel.x, this.vel.z);
        this.isWallRunning = false;
        this.isWallSliding = false;
        this.wallNormal = null;
        this.wallBox = null;
        this._wallCooldown = wallSlideJump ? 0.36 : 0.24;
        this.bumpCombo(wallSlideJump ? 'WALL-SLIDE KICK' : 'WALL-KICK', 140);
      }
      this._airCarrySpeed = Math.max(this._airCarrySpeed, Math.hypot(this.vel.x, this.vel.z));
      this._lastFallSpeed = 0;
      this.isGrounded = false;
      this.isOnWater = false;
      this.groundedTicks = 0;
      this._jumpBufferTimer = 0;
      this.landingSquash = -0.26;
      this.eventBus.emit('player:jump', {
        pos: { ...this.pos },
        speed: Math.hypot(this.vel.x, this.vel.z),
        wallJump: (wallJumpAllowed || wallSlideJump) && !this.wasGrounded,
        slideJump: slideJumpBonus > 0,
        buffered,
        practiceGrace: practiceGraceUsed,
      });
    };

    if (input.jumpJustPressed) {
      const practiceGraceAllowed =
        this.config.isSandbox && this.config.practiceGrace && this.airTime > 0 && this.airTime <= 0.12;
      const wallJumpAllowed = this.isWallRunning && this.wallNormal !== null;
      const wallSlideJump = this.isWallSliding && this.wallNormal !== null;
      const canJump = this.isGrounded || wallJumpAllowed || wallSlideJump || practiceGraceAllowed;

      this.lastJumpAttempt = {
        allowed: canJump,
        groundedAtTick: this.isGrounded,
        airTimeMs: Math.round(this.airTime * 1000),
        practiceGraceUsed: !this.isGrounded && !wallJumpAllowed && !wallSlideJump && practiceGraceAllowed,
        tick: this.tickCount,
      };

      if (canJump) {
        executeJump({
          wallJumpAllowed,
          wallSlideJump,
          practiceGraceUsed: this.lastJumpAttempt.practiceGraceUsed,
          buffered: false,
        });
      } else {
        // Arm a 90ms pre-land buffer ONLY when actively descending (vel.y < -2.0).
        // Still emits jumpMissed immediately and NEVER grants coyote time!
        if (this.vel.y < -2.0) {
          this._jumpBufferTimer = 0.09;
        }
        this.eventBus.emit('player:jumpMissed', {
          airTimeMs: this.lastJumpAttempt.airTimeMs,
        });
      }
    } else if (this._jumpBufferTimer > 0 && this.isGrounded) {
      // Buffered pre-land jump triggers on exact frame 1 of real ground contact!
      this.lastJumpAttempt = {
        allowed: true,
        groundedAtTick: true,
        airTimeMs: 0,
        practiceGraceUsed: false,
        tick: this.tickCount,
      };
      executeJump({ buffered: true });
    }

    if (!this.isGrounded && !input.jumpHeld && this.vel.y > 6.5) {
      this.vel.y *= Math.max(0.76, 1 - 6.5 * dt);
    }

    // 9. Gravity & Controlled Wall-Slide Braking
    const baseGravity = 36.0 * this.config.gravityScale;
    let gravity = baseGravity;
    if (this.isWallSliding && this.vel.y < 0) {
      // Controlled skyscraper descent with friction sparks!
      gravity = baseGravity * 0.35;
      this.vel.y = Math.max(this.vel.y, -11.5);
    }
    if (!this.isGrounded) {
      this.vel.y -= gravity * dt;
      this.vel.y = Math.max(this.vel.y, -74);
      this.airTime += dt;
      if (this.vel.y < -1.0 && -this.vel.y > this._lastFallSpeed) {
        this._lastFallSpeed = -this.vel.y;
      }
    }

    // 10. Anti-tunneling substeps (up to 8 substeps at Hyper/Supersonic speeds!)
    const preMoveVelX = this.vel.x;
    const preMoveVelZ = this.vel.z;
    const totalHorizStep = Math.hypot(this.vel.x * dt, this.vel.z * dt);
    const subSteps = totalHorizStep > 0.35 ? Math.min(8, Math.ceil(totalHorizStep / 0.35)) : 1;
    const subDt = dt / subSteps;
    let latestWall = null;
    let hitSolidDuringMove = false;

    for (let s = 0; s < subSteps; s++) {
      this.pos.x += this.vel.x * subDt;
      this.pos.z += this.vel.z * subDt;
      this.pos.y += this.vel.y * subDt;

      this.physics.resolveCeiling(this.pos, this.vel, this.radius, this.getActiveHeight());
      const res = this.physics.resolveHorizontal(this.pos, this.radius, this.getActiveHeight(), true);
      if (res.wallNormal) latestWall = res.wallNormal;

      if (res.blockedNormal) {
        hitSolidDuringMove = true;
        const bn = res.blockedNormal;
        const vn = this.vel.x * bn.x + this.vel.z * bn.z;
        if (vn < 0) {
          const preSpd = Math.hypot(this.vel.x, this.vel.z);
          this.vel.x -= bn.x * vn;
          this.vel.z -= bn.z * vn;
          // Preserve glancing/sliding momentum when skimming facades or rooftop corners!
          const tangSpd = Math.hypot(this.vel.x, this.vel.z);
          const minTangRatio = this.isGrounded ? 0.85 : 0.45;
          if (tangSpd > 2.5 && preSpd > tangSpd && tangSpd > Math.abs(vn) * minTangRatio) {
            const preserved = Math.min(preSpd * 0.96, Math.max(tangSpd, preSpd * 0.92));
            const scale = preserved / tangSpd;
            this.vel.x *= scale;
            this.vel.z *= scale;
          }
        }
      }
    }

    // 10a. POST-SUBSTEP SEAMLESS PARKOUR CATCH:
    // If high-speed aerial motion contacted a skyscraper wall or rooftop lip during substeps,
    // immediately mantle or lock into Magnetic Lateral Wall-Run on THIS EXACT TICK with ZERO speed dip!
    if (!this.isGrounded && !this.isSliding && !this.isWallClimbing) {
      if (hitSolidDuringMove && this._vaultCooldown <= 0 && input.moveY > 0.25 && this.vel.y <= 11.5) {
        const preSpd = Math.hypot(preMoveVelX, preMoveVelZ);
        const dirX = preSpd > 2 ? preMoveVelX / preSpd : wishX;
        const dirZ = preSpd > 2 ? preMoveVelZ / preSpd : wishZ;
        if (preSpd >= 4 || this._airCarrySpeed >= 6) {
          const postLedge = this.physics.findVaultOrMantleLedge(this.pos, dirX, dirZ, this.radius, 0.45, 2.45, 1.15);
          if (postLedge) {
            const carrySpd = Math.min(114, Math.max(20, Math.max(preSpd, this._airCarrySpeed * 0.96)));
            const bx = dirX * 0.55 - postLedge.normal.x * 0.45;
            const bz = dirZ * 0.55 - postLedge.normal.z * 0.45;
            const bl = Math.hypot(bx, bz) || 1;
            this.pos.x = postLedge.landX;
            this.pos.y = postLedge.topY + 0.05;
            this.pos.z = postLedge.landZ;
            this.vel.x = (bx / bl) * carrySpd;
            this.vel.z = (bz / bl) * carrySpd;
            this.vel.y = 2.6;
            this.yaw = Math.atan2(this.vel.x, this.vel.z);
            this.airDashAvailable = true;
            this._vaultCooldown = 0.26;
            this._vaultAnimTimer = 0.24;
            this._momentumSurfTimer = 0.7;
            this._airCarrySpeed = Math.max(this._airCarrySpeed, carrySpd);
            this.addOverdrive(12);
            this.bumpCombo('LEDGE MANTLE', 150);
            this.eventBus.emit('player:mantle', { pos: { ...this.pos }, topY: postLedge.topY });
          }
        }
      }
      if (
        latestWall &&
        this._wallCooldown <= 0 &&
        this.vel.y > -34 &&
        (input.moveY >= -0.1 || Math.abs(input.moveX) > 0.12) &&
        Math.max(Math.hypot(preMoveVelX, preMoveVelZ), this._airCarrySpeed) >= 10
      ) {
        const postLat = this.physics.findLateralWall(
          this.pos,
          preMoveVelX,
          preMoveVelZ,
          1.1,
          this.radius,
          ignoreSameWallId
        );
        if (postLat) {
          engageLateralWallRun(postLat, false);
          return;
        }
      }
    }

    // 10b. PARKOUR PACK: Snap onto Electric Grind Rails & Suspension Bridge Cables when jumping/dropping onto them!
    if (!this.isGrounded && this._railCooldown <= 0 && !this.isWallClimbing && this.vel.y <= 5.5) {
      const railHit = this.physics.findGrindRail(this.pos, 0.85);
      if (railHit) {
        const vx = this.vel.x;
        const vz = this.vel.z;
        const speedMag = Math.hypot(vx, vz);
        const facingX = speedMag > 1.5 ? vx / speedMag : Math.sin(this.yaw);
        const facingZ = speedMag > 1.5 ? vz / speedMag : Math.cos(this.yaw);
        const dot = facingX * railHit.tangent.x + facingZ * railHit.tangent.z;
        const isTransfer =
          this._railTransferWindow > 0 && this._lastRailId !== null && railHit.rail.id !== this._lastRailId;
        this.isGrinding = true;
        this.activeRail = railHit.rail;
        this.railDist = railHit.distAlong;
        this.railDir = dot >= 0 ? 1 : -1;
        this.railSpeed = Math.min(112, Math.max(30, Math.max(speedMag, this._airCarrySpeed) + (isTransfer ? 20 : 6)));
        this._railBonusTimer = 0;
        this._railTransferWindow = 0;
        this.isGrounded = false;
        this.isOnWater = false;
        this.isSliding = false;
        this.isWallRunning = false;
        this.isWallSliding = false;
        this.airDashAvailable = true;
        this._jumpBufferTimer = 0;
        this.pos.x = railHit.point.x;
        this.pos.y = railHit.point.y;
        this.pos.z = railHit.point.z;
        if (isTransfer) {
          this.addOverdrive(22);
          this.bumpCombo('RAIL TRANSFER', 300);
          this.eventBus.emit('player:railTransfer', { pos: { ...this.pos }, speed: this.railSpeed });
        } else {
          this.addOverdrive(16);
          this.bumpCombo(railHit.rail.tag === 'suspension_cable' ? 'CABLE GRIND' : 'RAIL GRIND', 140);
        }
        this.eventBus.emit('player:railStart', { pos: { ...this.pos }, tag: railHit.rail.tag, isTransfer });
        this._stepRailGrind(dt, input);
        return;
      }
    }

    // 11. Post-move ground & WATER-SURFACE HYDROPLANE / SINKING resolution
    const prevGroundTag = this.groundHit?.tag || null;
    const probeDist = this.isGrounded ? 0.72 : Math.max(0.45, Math.abs(this.vel.y) * dt + 0.34);
    const ground = this.physics.raycastDown(this.pos.x, this.pos.y + 0.42, this.pos.z, probeDist);
    const waterZone = this.physics.sampleWaterAt(this.pos.x, this.pos.z);
    const postHorizSpd = Math.hypot(this.vel.x, this.vel.z);

    if (ground && this.vel.y <= 0.15 && this.pos.y <= ground.y + 0.3) {
      // CRITICAL: Check !this.wasGrounded (previous tick's true airborne state), NOT !this.isGrounded
      // which Section 7 may have already set true when descending within 0.24m of the floor!
      const wasAirborne = !this.wasGrounded;
      const impactVel = Math.max(-this.vel.y, this._lastFallSpeed);
      this.pos.y = ground.y;
      this.vel.y = 0;
      this.isGrounded = true;
      this.isOnWater = false;
      this.groundHit = ground;
      this.isWallRunning = false;
      this.isWallSliding = false;
      this.wallNormal = null;
      this.wallBox = null;
      this.airTime = 0;
      this.airDashAvailable = true;
      this.groundedTicks++;

      // Remember latest dry solid ground for nearby respawn!
      if (!waterZone || ground.y >= waterZone.surfaceY + 1.5) {
        this.lastDrySafePos = { x: this.pos.x, y: this.pos.y + 0.4, z: this.pos.z, yaw: this.yaw };
      }

      if (wasAirborne && impactVel > 3.5) {
        this.landingSquash = Math.min(0.4, impactVel * 0.015);
        this.cameraDip = Math.min(0.42, impactVel * 0.012);

        // SEAMLESS FALL-TO-FORWARD MOMENTUM CARRY (ZERO STALLS, ZERO MAX-SPEED CHOP!):
        // Never cap airborne carry down to base maxSpeed on touchdown — preserve & surf full speed!
        const speedCeiling = Math.min(114, Math.max(maxSpeed, postHorizSpd, this._airCarrySpeed));
        const fallConvert = Math.min(48, impactVel * 1.15);
        const preserved = Math.max(postHorizSpd, this._airCarrySpeed * 0.96);

        if (wishMag > 0.08) {
          const carryDirX = postHorizSpd > 6 ? this.vel.x * 0.55 + wishX * postHorizSpd * 0.45 : wishX;
          const carryDirZ = postHorizSpd > 6 ? this.vel.z * 0.55 + wishZ * postHorizSpd * 0.45 : wishZ;
          const carryLen = Math.hypot(carryDirX, carryDirZ) || 1;
          const nx = carryDirX / carryLen;
          const nz = carryDirZ / carryLen;
          const carriedSpd = Math.min(speedCeiling, Math.max(preserved + fallConvert * 0.35, fallConvert + 14));
          this.vel.x = nx * carriedSpd;
          this.vel.z = nz * carriedSpd;
          this.yaw = Math.atan2(nx, nz);
          this._momentumSurfTimer = 0.75;
          this._storedFallEnergy = 0;
          this._storedFallTimer = 0;
        } else {
          // Player briefly released movement while landing: preserve 100% horizontal carry, soften coast for 260ms,
          // and bank fall energy for 280ms so pressing W right after touchdown unleashes the full drop surge!
          if (preserved > postHorizSpd + 1.0 && postHorizSpd > 1.5) {
            const restored = Math.min(speedCeiling, preserved);
            const scale = restored / postHorizSpd;
            this.vel.x *= scale;
            this.vel.z *= scale;
          }
          this._storedFallEnergy = Math.min(speedCeiling, Math.max(preserved, fallConvert + 14));
          this._storedFallTimer = 0.28;
          this._landingCoastTimer = 0.26;
          this._momentumSurfTimer = 0.65;
        }

        let perfectLanding = false;
        let landingGrade = null;
        if (impactVel >= 11.5 && (this._slideTapBuffer > 0 || input.slideJustPressed)) {
          perfectLanding = true;
          landingGrade = 'PERFECT';
          this._slideTapBuffer = 0;
          this._triggerPrecisionLanding(impactVel);
        } else if (impactVel >= 11.5) {
          this._postLandRollWindow = 0.15;
          this._postLandImpactVel = impactVel;
        }
        const diveConverted = !perfectLanding && this.isSliding && impactVel > 9.5;
        if (diveConverted) {
          landingGrade = 'GREAT';
          const diveBoost = Math.min(26, impactVel * 0.68);
          this.vel.x += Math.sin(this.yaw) * diveBoost;
          this.vel.z += Math.cos(this.yaw) * diveBoost;
          this._momentumSurfTimer = 0.9;
          this.addOverdrive(20);
          this.bumpCombo('GREAT LANDING', 210);
          this.lastLandingGrade = 'GREAT';
          this.landingGradeTimer = 1.15;
          this.eventBus.emit('player:landingGrade', {
            grade: 'GREAT',
            pos: { ...this.pos },
            impactVel,
          });
        } else if (!perfectLanding && impactVel >= 11.5 && Math.hypot(this.vel.x, this.vel.z) >= 34) {
          landingGrade = 'GREAT';
          const greatBoost = Math.min(14, impactVel * 0.36);
          this.vel.x += Math.sin(this.yaw) * greatBoost;
          this.vel.z += Math.cos(this.yaw) * greatBoost;
          this._momentumSurfTimer = 0.85;
          this.addOverdrive(14);
          this.bumpCombo('GREAT LANDING', 180);
          this.lastLandingGrade = 'GREAT';
          this.landingGradeTimer = 1.05;
          this.eventBus.emit('player:landingGrade', {
            grade: 'GREAT',
            pos: { ...this.pos },
            impactVel,
          });
        } else if (!perfectLanding && impactVel >= 8.5 && wishMag > 0.15) {
          landingGrade = 'GOOD';
          const goodBoost = Math.min(8, impactVel * 0.22);
          this.vel.x += Math.sin(this.yaw) * goodBoost;
          this.vel.z += Math.cos(this.yaw) * goodBoost;
          this.addOverdrive(8);
          this.lastLandingGrade = 'GOOD';
          this.landingGradeTimer = 0.9;
          this.eventBus.emit('player:landingGrade', {
            grade: 'GOOD',
            pos: { ...this.pos },
            impactVel,
          });
        }
        this.eventBus.emit('player:land', {
          pos: { ...this.pos },
          impactVel,
          diveConverted,
          perfectLanding,
          landingGrade,
        });
      }
      this._airCarrySpeed = 0;
      this._lastFallSpeed = 0;

      // Execute armed pre-land jump buffer on exact frame 1 of real landing!
      if (this._jumpBufferTimer > 0) {
        this.lastJumpAttempt = {
          allowed: true,
          groundedAtTick: true,
          airTimeMs: 0,
          practiceGraceUsed: false,
          tick: this.tickCount,
        };
        executeJump({ buffered: true });
      }
    } else if (waterZone && this.vel.y <= 0.35 && this.pos.y <= waterZone.surfaceY + 0.32) {
      // Over the Grand Solar Lake at surface level!
      if (postHorizSpd >= WATER_RUN_MIN_SPEED) {
        const impactVel = -this.vel.y;
        this.pos.y = waterZone.surfaceY;
        this.vel.y = 0;
        this.isGrounded = true;
        this.isOnWater = true;
        this.activeWaterZone = waterZone;
        this.groundHit = {
          y: waterZone.surfaceY,
          distance: 0,
          normal: { x: 0, y: 1, z: 0 },
          tag: 'water',
          id: waterZone.id,
        };
        this.isWallRunning = false;
        this.isWallSliding = false;
        this.wallNormal = null;
        this.wallBox = null;
        this.airTime = 0;
        this.airDashAvailable = true;
        this.groundedTicks++;
        this._airCarrySpeed = 0;
        if (!this.wasOnWater) {
          this.bumpCombo('HYDRO-RUN', 150);
          this.eventBus.emit('player:waterRunStart', { pos: { ...this.pos }, speed: postHorizSpd, impactVel });
        }
        if (this._jumpBufferTimer > 0) {
          this.lastJumpAttempt = {
            allowed: true,
            groundedAtTick: true,
            airTimeMs: 0,
            practiceGraceUsed: false,
            tick: this.tickCount,
          };
          executeJump({ buffered: true });
        }
      } else {
        // Too slow or stopped on water -> surface tension breaks and runner sinks!
        this.isSinking = true;
        this.isOnWater = false;
        this.isGrounded = false;
        this.isSliding = false;
        this.isWallSliding = false;
        this.sinkTimer = 0;
        this.activeWaterZone = waterZone;
        this.groundHit = null;
        this.vel.x *= 0.35;
        this.vel.z *= 0.35;
        this.vel.y = Math.min(this.vel.y, -2.4);
        this.eventBus.emit('player:waterSinkStart', { pos: { ...this.pos }, speed: postHorizSpd });
      }
    } else {
      this.groundHit = ground;
      if (this.wasGrounded && prevGroundTag === 'ramp' && horizSpd > 14 && this.vel.y <= 0.5) {
        this.vel.y = Math.min(18.5, horizSpd * 0.36);
      }
      this.isGrounded = false;
      this.isOnWater = false;
      this.groundedTicks = 0;
      const wallTangSpd = latestWall
        ? Math.abs(this.vel.x * latestWall.z - this.vel.z * latestWall.x)
        : 0;
      const wishAwayFromWall = latestWall && wishMag > 0.15 ? wishX * latestWall.x + wishZ * latestWall.z : 0;
      // Only engage Wall-Slide when dropping slowly horizontally against a facade (never snag fast forward falls!)
      if (
        latestWall &&
        this._wallCooldown <= 0 &&
        this.vel.y < -5.5 &&
        postHorizSpd < 12 &&
        wallTangSpd < 8 &&
        wishAwayFromWall <= 0.25
      ) {
        // Controlled Wall-Slide down tall skyscraper facades!
        this.isWallRunning = false;
        this.isWallSliding = true;
        this.airDashAvailable = true;
        this.wallNormal = latestWall;
      } else {
        this.isWallRunning = false;
        this.isWallSliding = false;
        this.wallNormal = null;
      }
    }

    if (this.pos.y < this.fallResetY) {
      this.teleportTo(this.lastDrySafePos || this.lastCheckpoint, true);
      this.eventBus.emit('player:fell', { checkpoint: this.lastCheckpoint.index });
    }

    this._processTriggers();

    this.horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    if (this.horizontalSpeed > this.maxSpeedReached) {
      this.maxSpeedReached = this.horizontalSpeed;
    }

    this._updateTier();

    if (this.isGrounded && !this.isSliding && this.horizontalSpeed > 1.2) {
      const prevSin = Math.sin(this.stridePhase);
      this.stridePhase += (5.2 + this.horizontalSpeed * 0.42) * dt;
      const nextSin = Math.sin(this.stridePhase);
      if ((prevSin < 0 && nextSin >= 0) || (prevSin > 0 && nextSin <= 0)) {
        this.eventBus.emit('player:footstep', {
          pos: { ...this.pos },
          speed: this.horizontalSpeed,
          tier: this.tier,
          onWater: this.isOnWater,
          surfaceTag: this.isOnWater ? 'water' : this.groundHit?.tag || 'street',
        });
      }
    } else if (this.isWallRunning) {
      this.stridePhase += (6.5 + this.horizontalSpeed * 0.44) * dt;
    }

    const targetPitch = this.isSliding ? -0.46 : Math.min(0.56, this.horizontalSpeed * 0.0085);
    this.pitchLean += (targetPitch - this.pitchLean) * Math.min(1, 11 * dt);
    this.landingSquash *= Math.max(0, 1 - 12 * dt);
    this.cameraDip *= Math.max(0, 1 - 9 * dt);
    this._checkWallSkim();
  }

  _triggerCornerDriftBoost() {
    this._driftCooldown = 0.9;
    const spd = Math.hypot(this.vel.x, this.vel.z);
    const dirX = spd > 1 ? this.vel.x / spd : Math.sin(this.yaw);
    const dirZ = spd > 1 ? this.vel.z / spd : Math.cos(this.yaw);
    const boosted = Math.min(110, Math.max(54, spd + 18));
    this.vel.x = dirX * boosted;
    this.vel.z = dirZ * boosted;
    this.horizontalSpeed = boosted;
    this.speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    this.addOverdrive(18);
    this.bumpCombo('CORNER DRIFT BOOST', 260);
    this.eventBus.emit('player:cornerBoost', { pos: { ...this.pos }, speed: boosted });
  }

  _triggerPrecisionLanding(impactVel) {
    const dirX = this.horizontalSpeed > 2 ? this.vel.x / this.horizontalSpeed : Math.sin(this.yaw);
    const dirZ = this.horizontalSpeed > 2 ? this.vel.z / this.horizontalSpeed : Math.cos(this.yaw);
    const burst = Math.min(26, 16 + impactVel * 0.35);
    this.vel.x += dirX * burst;
    this.vel.z += dirZ * burst;
    this.horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    this._momentumSurfTimer = 1.0;
    this.landingSquash = 0.38;
    this.lastLandingGrade = 'PERFECT';
    this.landingGradeTimer = 1.3;
    this.addOverdrive(26);
    this.bumpCombo('PERFECT LANDING', 350);
    this.eventBus.emit('player:perfectLanding', {
      pos: { ...this.pos },
      impactVel,
      burst,
    });
    this.eventBus.emit('player:landingGrade', {
      grade: 'PERFECT',
      pos: { ...this.pos },
      impactVel,
    });
  }

  /**
   * inFAMOUS-inspired Neon Speed-Orb collection: accelerates runner, refills Overdrive,
   * and increments musical chain streak!
   */
  applySpeedOrb(orb) {
    this.orbChainCount = Math.min(24, this.orbChainCount + 1);
    this.orbChainTimer = 2.6;
    const kick = orb?.gold ? 9.0 : 4.8;
    const spd = Math.hypot(this.vel.x, this.vel.z);
    const dirX = spd > 1 ? this.vel.x / spd : Math.sin(this.yaw);
    const dirZ = spd > 1 ? this.vel.z / spd : Math.cos(this.yaw);
    const nextSpd = Math.min(116, Math.max(spd + kick, 32));
    this.vel.x = dirX * nextSpd;
    this.vel.z = dirZ * nextSpd;
    this.horizontalSpeed = nextSpd;
    this.speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    this._momentumSurfTimer = Math.max(this._momentumSurfTimer, 0.75);
    this.addOverdrive(orb?.gold ? 22 : 10);
    this.bumpCombo(orb?.gold ? 'APEX SPEED ORB' : 'SPEED ORB', orb?.gold ? 180 : 85);
    this.eventBus.emit('player:speedOrb', {
      pos: { x: orb.x, y: orb.y, z: orb.z },
      gold: Boolean(orb?.gold),
      chain: this.orbChainCount,
    });
  }

  /**
   * inFAMOUS-inspired Architecture Energy Siphoning: drains electric blue arcs from
   * glowing KUBO streetlamps while running past at speed!
   */
  applySiphonPulse(node) {
    this.siphonGlowTimer = 0.42;
    this.addOverdrive(11);
    this.eventBus.emit('player:siphon', {
      from: { x: node.x, y: node.y, z: node.z },
      to: { x: this.pos.x, y: this.pos.y + 1.2, z: this.pos.z },
    });
  }

  _checkWallSkim() {
    if (
      this._wallSkimCooldown > 0 ||
      this.horizontalSpeed < 42 ||
      this.isWallClimbing ||
      this.isWallRunning ||
      this.isWallSliding ||
      this.isGrinding
    ) {
      return;
    }
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    for (const side of [-1, 1]) {
      const hit = this.physics.findClimbableWall(this.pos, rightX * side, rightZ * side, 1.35, this.radius);
      if (hit && hit.box && hit.box.id !== this._lastSkimBoxId && hit.topY - this.pos.y >= 4.0) {
        this._wallSkimCooldown = 1.6;
        this._lastSkimBoxId = hit.box.id;
        this.addOverdrive(12);
        this.bumpCombo('WALL SKIM', 180);
        this.eventBus.emit('player:wallSkim', {
          pos: { x: this.pos.x + rightX * side * 0.65, y: this.pos.y + 1.0, z: this.pos.z + rightZ * side * 0.65 },
          side,
          speed: this.horizontalSpeed,
        });
        return;
      }
    }
  }

  _processTriggers() {
    const hits = this.physics.queryTriggers(this.pos.x, this.pos.y, this.pos.z, this.getActiveHeight() * 0.5);
    for (let i = 0; i < hits.length; i++) {
      const t = hits[i];
      if (this._triggerCooldowns.has(t.id)) continue;

      if (t.type === 'boost') {
        this._triggerCooldowns.set(t.id, 0.38);
        const boostSpd = Math.max(76, t.data.speed ?? 78);
        const dx = t.data.dirX ?? Math.sin(this.yaw);
        const dz = t.data.dirZ ?? Math.cos(this.yaw);
        const curSpd = Math.max(boostSpd, this.horizontalSpeed + 22);
        this.vel.x = dx * curSpd;
        this.vel.z = dz * curSpd;
        this.addOverdrive(t.data?.isGate ? 55 : 45);
        this.bumpCombo(t.data?.isGate ? 'OVERDRIVE GATE' : 'HYPER BOOST PAD', t.data?.isGate ? 200 : 120);
        this.eventBus.emit('trigger:boostPad', { pos: { x: t.x, y: t.y, z: t.z }, isGate: Boolean(t.data?.isGate) });
      } else if (t.type === 'jump_pad') {
        this._triggerCooldowns.set(t.id, 0.45);
        this.vel.y = Math.max(this.vel.y, t.data.upSpeed ?? 28);
        const fwd = t.data.fwdSpeed ?? 16;
        this.vel.x += Math.sin(this.yaw) * fwd;
        this.vel.z += Math.cos(this.yaw) * fwd;
        this.isGrounded = false;
        this.isWallClimbing = false;
        this.addOverdrive(28);
        this.bumpCombo('SKY LAUNCH');
        this.eventBus.emit('trigger:jumpPad', { pos: { x: t.x, y: t.y, z: t.z } });
      } else if (t.type === 'updraft') {
        this._triggerCooldowns.set(t.id, 0.65);
        this.vel.y = Math.max(this.vel.y, t.data.upSpeed ?? 36);
        const fwd = t.data.fwdSpeed ?? 14;
        this.vel.x += Math.sin(this.yaw) * fwd;
        this.vel.z += Math.cos(this.yaw) * fwd;
        this.isGrounded = false;
        this.isWallClimbing = false;
        this.airDashAvailable = true;
        this.addOverdrive(22);
        this.bumpCombo('UPDRAFT LAUNCH', 220);
        this.eventBus.emit('trigger:updraft', { pos: { x: t.x, y: t.y, z: t.z } });
      } else if (t.type === 'speedTrap') {
        this._triggerCooldowns.set(t.id, 4.5);
        const kmh = Math.round(Math.hypot(this.vel.x, this.vel.z) * 3.6);
        if (kmh >= 60) {
          this.addOverdrive(25);
          this.bumpCombo(`SPEED TRAP · ${kmh} KM/H`, 300);
          this.eventBus.emit('trigger:speedTrap', {
            id: t.data?.id || 'trap',
            name: t.data?.name || 'SPEED TRAP',
            kmh,
            pos: { x: t.x, y: t.y, z: t.z },
          });
        }
      } else if (t.type === 'ring') {
        this._triggerCooldowns.set(t.id, 1.0);
        const cur = Math.max(82, this.horizontalSpeed + 24);
        const dirX = Math.sin(this.yaw);
        const dirZ = Math.cos(this.yaw);
        this.vel.x = dirX * cur;
        this.vel.z = dirZ * cur;
        this.addOverdrive(55);
        this.bumpCombo(t.data?.chainId ? 'RING CHAIN' : 'MACH SPEED RING', t.data?.chainId ? 220 : 140);
        this.eventBus.emit('trigger:speedRing', { pos: { x: t.x, y: t.y, z: t.z }, id: t.id, data: t.data || null });
      } else if (t.type === 'checkpoint') {
        if (this.config.isFreeRoam || this.config.isSandbox) continue;
        const idx = t.data.index ?? 0;
        const expectedIdx = this._passedCheckpoints.size;
        if (idx > expectedIdx) {
          const skipKey = `cp_skip_${idx}`;
          if (!this._triggerCooldowns.has(skipKey)) {
            this._triggerCooldowns.set(skipKey, 1.8);
            this.eventBus.emit('trigger:checkpointOutOfOrder', {
              attempted: idx,
              expected: expectedIdx,
              total: t.data.total ?? 1,
              pos: { x: t.x, y: t.y, z: t.z },
            });
          }
          continue;
        }
        if (idx === expectedIdx && !this._passedCheckpoints.has(idx)) {
          this._passedCheckpoints.add(idx);
          this.lastCheckpoint = {
            x: t.x,
            y: t.y + 0.5,
            z: t.z,
            yaw: t.data.yaw ?? this.yaw,
            index: idx,
          };
          this.addOverdrive(35);
          this.eventBus.emit('trigger:checkpoint', {
            index: idx,
            total: t.data.total ?? 1,
            pos: { x: t.x, y: t.y, z: t.z },
          });
        }
      } else if (t.type === 'finish' && !this.finished && !this.config.isFreeRoam && !this.config.isSandbox) {
        const required = t.data?.requiredCheckpoints ?? 0;
        if (this._passedCheckpoints.size < required) {
          if (!this._triggerCooldowns.has('finish_blocked_toast')) {
            this._triggerCooldowns.set('finish_blocked_toast', 1.4);
            this.eventBus.emit('trigger:finishBlocked', {
              passed: this._passedCheckpoints.size,
              required,
              pos: { x: t.x, y: t.y, z: t.z },
            });
          }
          continue;
        }
        this.finished = true;
        this.eventBus.emit('trigger:finish', { pos: { x: t.x, y: t.y, z: t.z } });
      }
    }
  }

  recenterCamera() {
    this.cameraYaw = this.yaw - Math.PI;
    this.cameraPitch = 0.22;
    this._manualOrbitCooldown = 0;
  }

  getPassedCheckpointCount() {
    return this._passedCheckpoints.size;
  }

  getNextUnpassedCheckpointIndex(total) {
    for (let i = 0; i < total; i++) {
      if (!this._passedCheckpoints.has(i)) return i;
    }
    return -1;
  }

  toCompactFrame(elapsedMs) {
    const tierIdx =
      this.tier === VELOCITY_TIERS.HYPER
        ? 3
        : this.tier === VELOCITY_TIERS.SUPERSONIC
        ? 2
        : this.tier === VELOCITY_TIERS.OVERDRIVE
        ? 1
        : 0;
    return [
      Math.round(elapsedMs),
      Math.round(this.pos.x * 100) / 100,
      Math.round(this.pos.y * 100) / 100,
      Math.round(this.pos.z * 100) / 100,
      Math.round(this.yaw * 1000) / 1000,
      Math.round(this.speed * 10) / 10,
      tierIdx,
      this.isWallClimbing ? 1 : 0,
    ];
  }
}
