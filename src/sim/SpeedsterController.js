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

    // Lateral wall-run & true 90° vertical wall-climbing state
    this.isWallRunning = false;
    this.isWallClimbing = false;
    this.wallNormal = null;
    this.wallBox = null;
    this.wallClimbSpeed = 0;
    this.wallStrafeSpeed = 0;
    this._wallCooldown = 0;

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
    this.comboCount = 0;
    this.comboTimer = 0;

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
    this._passedCheckpoints.clear();
    this._triggerCooldowns.clear();
    this.practiceGraceUsedInRun = false;
    this.finished = false;
    this.maxSpeedReached = 0;
    this.overdrive = 100;
    this.comboCount = 0;
    this.comboTimer = 0;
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
    this.isWallRunning = false;
    this.isWallClimbing = false;
    this.wallNormal = null;
    this.wallBox = null;
    this.wallClimbSpeed = 0;
    this.wallStrafeSpeed = 0;
    this._wallCooldown = 0;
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

  bumpCombo(label) {
    this.comboCount++;
    this.comboTimer = 4.8;
    this.eventBus.emit('player:combo', { count: this.comboCount, label });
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

    // Detach cleanly if player pulls backward (S)
    if (input.moveY < -0.25) {
      this.isWallClimbing = false;
      this.vel.x = n.x * 12;
      this.vel.z = n.z * 12;
      this.vel.y = Math.max(-4, this.wallClimbSpeed * 0.35);
      this.wallNormal = null;
      this.wallBox = null;
      this._wallCooldown = 0.25;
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
      // Coast upward smoothly on momentum under wall-gravity before detaching
      this.wallClimbSpeed -= 28 * dt;
      if (this.wallClimbSpeed < 4) {
        this.isWallClimbing = false;
        this.vel.x = n.x * 6;
        this.vel.z = n.z * 6;
        this.vel.y = this.wallClimbSpeed;
        this.wallNormal = null;
        this.wallBox = null;
        this._wallCooldown = 0.2;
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
      this.isWallClimbing = false;
      this.vel.x = tangX * this.wallStrafeSpeed + n.x * 4;
      this.vel.z = tangZ * this.wallStrafeSpeed + n.z * 4;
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
      // Lock yaw & cameraYaw seamlessly onto roof forward direction so W keeps going straight!
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this.cameraYaw = targetCamYaw;
      this.isWallClimbing = false;
      this.isWallRunning = false;
      this.wallNormal = null;
      this.wallBox = null;
      // Zero cooldown on rooftop crest enables instant supersonic multi-tier setback skyscraper chaining!
      this._wallCooldown = 0;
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

    if (this._wallCooldown > 0) {
      this._wallCooldown = Math.max(0, this._wallCooldown - dt);
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      return;
    }

    for (const [id, rem] of this._triggerCooldowns) {
      if (rem - dt <= 0) this._triggerCooldowns.delete(id);
      else this._triggerCooldowns.set(id, rem - dt);
    }

    // 1. Overdrive Boost energy (generous recharge for high-speed metropolis cruising)
    const canBoost = this.config.infiniteOverdrive || this.overdrive > 1.0;
    this.isBoosting = Boolean(input.boostHeld && canBoost);
    if (this.isBoosting && !this.config.infiniteOverdrive) {
      this.overdrive = Math.max(0, this.overdrive - 15 * dt);
    } else if (!this.isBoosting) {
      const regen = this.isGrounded || this.isWallClimbing ? 15 : 8;
      this.overdrive = Math.min(100, this.overdrive + regen * dt);
    }

    // 2. If currently running vertically up a 90° wall, run dedicated vertical surface solver!
    if (this.isWallClimbing) {
      this._stepWallClimb(dt, input);
      return;
    }

    this.wasGrounded = this.isGrounded;

    // 3. Slide / Dive state
    const wantsSlide = Boolean(input.slideHeld);
    if (wantsSlide && !this.isSliding) {
      this.isSliding = true;
      if (this.isGrounded && this.horizontalSpeed > 12) {
        const boost = 10.5;
        this.vel.x += Math.sin(this.yaw) * boost;
        this.vel.z += Math.cos(this.yaw) * boost;
      } else if (!this.isGrounded) {
        this.vel.y = Math.min(this.vel.y, -30);
      }
      this.eventBus.emit('player:slideStart', { pos: { ...this.pos }, airborne: !this.isGrounded });
    } else if (!wantsSlide) {
      this.isSliding = false;
    }

    // 4. Camera-relative desired movement vector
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

    // 5. SUPER-FAST SPEEDSTER ACCELERATION & CRISP TRACTION
    const baseMax = this.isBoosting ? 78 : 44;
    const maxSpeed = this.isSliding ? baseMax * 1.12 : baseMax;
    const curHoriz = Math.hypot(this.vel.x, this.vel.z);

    if (wishMag > 0.05) {
      if (this.isGrounded && !this.isSliding) {
        const accelRate = this.isBoosting ? 105 : 74;
        const targetSpeed = Math.max(curHoriz, Math.min(maxSpeed * wishMag, curHoriz + accelRate * dt));
        if (curHoriz < 1.0) {
          this.vel.x = wishX * targetSpeed;
          this.vel.z = wishZ * targetSpeed;
        } else {
          const curDirX = this.vel.x / curHoriz;
          const curDirZ = this.vel.z / curHoriz;
          const steerBlend = Math.min(1, 15.5 * dt);
          let nx = curDirX + (wishX - curDirX) * steerBlend;
          let nz = curDirZ + (wishZ - curDirZ) * steerBlend;
          const nLen = Math.hypot(nx, nz);
          if (nLen > 0.001) {
            nx /= nLen;
            nz /= nLen;
          } else {
            nx = wishX;
            nz = wishZ;
          }
          const align = curDirX * wishX + curDirZ * wishZ;
          const turnSpeed = align < -0.35 ? Math.max(12, targetSpeed * (1 - 4.5 * dt)) : targetSpeed;
          this.vel.x = nx * turnSpeed;
          this.vel.z = nz * turnSpeed;
        }
      } else {
        const accel = this.isSliding ? 30 : 38;
        this.vel.x += wishX * accel * wishMag * dt;
        this.vel.z += wishZ * accel * wishMag * dt;
      }

      const newHoriz = Math.hypot(this.vel.x, this.vel.z);
      const hardCap = 112; // ~403 km/h Mach burst cap!
      if (newHoriz > hardCap) {
        const s = hardCap / newHoriz;
        this.vel.x *= s;
        this.vel.z *= s;
      } else if (newHoriz > maxSpeed) {
        const bleed = Math.max(0, 1 - (this.isGrounded ? 1.8 : 0.55 * this.config.airDragScale) * dt);
        const clamped = Math.max(maxSpeed, newHoriz * bleed);
        const s = clamped / newHoriz;
        this.vel.x *= s;
        this.vel.z *= s;
      }
    } else {
      const decel = this.isGrounded ? (this.isSliding ? 1.8 : 14.5) : 0.8 * this.config.airDragScale;
      const factor = Math.max(0, 1 - decel * dt);
      this.vel.x *= factor;
      this.vel.z *= factor;
      if (this.isGrounded && Math.hypot(this.vel.x, this.vel.z) < 0.25) {
        this.vel.x = 0;
        this.vel.z = 0;
      }
    }

    const horizSpd = Math.hypot(this.vel.x, this.vel.z);
    if (horizSpd > 0.8) {
      const targetYaw = Math.atan2(this.vel.x, this.vel.z);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, 16 * dt);
      const targetBank = Math.max(-0.55, Math.min(0.55, -diff * 2.5));
      this.bankAngle += (targetBank - this.bankAngle) * Math.min(1, 12 * dt);

      if (
        this.config.autoFollowCamera &&
        this._manualOrbitCooldown <= 0 &&
        Math.abs(input.moveX) > 0.25 &&
        input.moveY >= -0.1
      ) {
        this.cameraYaw -= input.moveX * 0.85 * dt;
      }
    } else {
      this.bankAngle *= Math.max(0, 1 - 12 * dt);
    }

    // 6. CHECK FOR 90° VERTICAL WALL-CLIMB ENGAGEMENT BEFORE SOLID BLOCK!
    // When sprinting fast (>= 16 m/s) or boosting directly into a tall wall, pivot 90° straight up
    // preserving 100% kinetic speed and diagonal entry direction!
    if (
      this._wallCooldown <= 0 &&
      !this.isSliding &&
      input.moveY > 0.25 &&
      (horizSpd >= 16 || (this.isBoosting && horizSpd >= 10))
    ) {
      const probeDist = Math.min(2.2, Math.max(1.05, horizSpd * dt + 0.55));
      const wallHit = this.physics.findClimbableWall(this.pos, wishX, wishZ, probeDist, this.radius);
      if (wallHit && this.pos.y < wallHit.topY - 0.6) {
        this.isWallClimbing = true;
        this.isWallRunning = false;
        this.isGrounded = false;
        this.wallNormal = wallHit.normal;
        this.wallBox = wallHit.box;
        // Convert horizontal sprint momentum 1:1 into vertical climb + preserved tangential diagonal speed!
        const tangX = wallHit.normal.z;
        const tangZ = -wallHit.normal.x;
        const alongWall = this.vel.x * tangX + this.vel.z * tangZ;
        const intoWall = Math.max(0, -(this.vel.x * wallHit.normal.x + this.vel.z * wallHit.normal.z));
        this.wallClimbSpeed = Math.max(26, Math.min(86, Math.max(intoWall, horizSpd) + (this.isBoosting ? 8 : 2)));
        this.wallStrafeSpeed = Math.abs(input.moveX) > 0.1 ? alongWall * 0.75 : alongWall * 0.2;
        this.bumpCombo('90° WALL-CLIMB');
        this.eventBus.emit('player:wallClimbStart', { pos: { ...this.pos }, normal: wallHit.normal });
        this._stepWallClimb(dt, input);
        return;
      }
    }

    // 7. STRICT ZERO-COYOTE-TIME GROUND VERIFICATION BEFORE JUMP
    const preGround = this.physics.raycastDown(this.pos.x, this.pos.y + 0.16, this.pos.z, 0.34);
    if (this.vel.y <= 0.15 && preGround && preGround.distance <= 0.24) {
      this.isGrounded = true;
      this.groundHit = preGround;
      this.airTime = 0;
      this.groundedTicks++;
    } else if (this.vel.y > 0.15) {
      this.isGrounded = false;
      this.groundHit = preGround;
    }

    // 8. JUMP CHECK — STRICT isGrounded === true ON ACTIVE TICK (ZERO COYOTE TIME)
    if (input.jumpJustPressed) {
      const practiceGraceAllowed =
        this.config.isSandbox && this.config.practiceGrace && this.airTime > 0 && this.airTime <= 0.12;
      const wallJumpAllowed = this.isWallRunning && this.wallNormal !== null;
      const canJump = this.isGrounded || wallJumpAllowed || practiceGraceAllowed;

      this.lastJumpAttempt = {
        allowed: canJump,
        groundedAtTick: this.isGrounded,
        airTimeMs: Math.round(this.airTime * 1000),
        practiceGraceUsed: !this.isGrounded && !wallJumpAllowed && practiceGraceAllowed,
        tick: this.tickCount,
      };

      if (canJump) {
        if (this.lastJumpAttempt.practiceGraceUsed) {
          this.practiceGraceUsedInRun = true;
        }
        const slideJumpBonus = this.isSliding && this.isGrounded ? 10.5 : 0;
        const jumpVel = this.isBoosting ? 19.5 : 16.5;
        this.vel.y = jumpVel;
        if (slideJumpBonus > 0) {
          this.vel.x += Math.sin(this.yaw) * slideJumpBonus;
          this.vel.z += Math.cos(this.yaw) * slideJumpBonus;
          this.isSliding = false;
          this.bumpCombo('SLIDE LAUNCH');
        }
        if (wallJumpAllowed && !this.isGrounded) {
          this.vel.x += this.wallNormal.x * 18.0;
          this.vel.z += this.wallNormal.z * 18.0;
          this.isWallRunning = false;
          this._wallCooldown = 0.22;
          this.bumpCombo('WALL-KICK');
        }
        this.isGrounded = false;
        this.groundedTicks = 0;
        this.landingSquash = -0.26;
        this.eventBus.emit('player:jump', {
          pos: { ...this.pos },
          speed: horizSpd,
          wallJump: wallJumpAllowed && !this.wasGrounded,
          slideJump: slideJumpBonus > 0,
          practiceGrace: this.lastJumpAttempt.practiceGraceUsed,
        });
      } else {
        this.eventBus.emit('player:jumpMissed', {
          airTimeMs: this.lastJumpAttempt.airTimeMs,
        });
      }
    }

    if (!this.isGrounded && !input.jumpHeld && this.vel.y > 6.5) {
      this.vel.y *= Math.max(0.76, 1 - 6.5 * dt);
    }

    // 9. Gravity & Lateral Wall-Run lift
    const baseGravity = 36.0 * this.config.gravityScale;
    let gravity = baseGravity;
    if (this.isWallRunning && this.vel.y < 0) {
      gravity = baseGravity * 0.2;
      this.vel.y = Math.max(this.vel.y, -2.0);
    }
    if (!this.isGrounded) {
      this.vel.y -= gravity * dt;
      this.vel.y = Math.max(this.vel.y, -74);
      this.airTime += dt;
    }

    // 10. Anti-tunneling substeps (up to 8 substeps at Hyper/Supersonic speeds!)
    const totalHorizStep = Math.hypot(this.vel.x * dt, this.vel.z * dt);
    const subSteps = totalHorizStep > 0.35 ? Math.min(8, Math.ceil(totalHorizStep / 0.35)) : 1;
    const subDt = dt / subSteps;
    let latestWall = null;

    for (let s = 0; s < subSteps; s++) {
      this.pos.x += this.vel.x * subDt;
      this.pos.z += this.vel.z * subDt;
      this.pos.y += this.vel.y * subDt;

      this.physics.resolveCeiling(this.pos, this.vel, this.radius, this.getActiveHeight());
      const res = this.physics.resolveHorizontal(this.pos, this.radius, this.getActiveHeight(), true);
      if (res.wallNormal) latestWall = res.wallNormal;

      if (res.blockedNormal) {
        const vn = this.vel.x * res.blockedNormal.x + this.vel.z * res.blockedNormal.z;
        if (vn < 0) {
          this.vel.x -= res.blockedNormal.x * vn;
          this.vel.z -= res.blockedNormal.z * vn;
        }
      }
    }

    // 11. Post-move ground raycast & landing resolution
    const prevGroundTag = this.groundHit?.tag || null;
    const probeDist = this.isGrounded ? 0.72 : Math.max(0.45, Math.abs(this.vel.y) * dt + 0.34);
    const ground = this.physics.raycastDown(this.pos.x, this.pos.y + 0.42, this.pos.z, probeDist);
    this.groundHit = ground;

    if (ground && this.vel.y <= 0.15 && this.pos.y <= ground.y + 0.3) {
      const impactVel = -this.vel.y;
      const wasAirborne = !this.isGrounded;
      this.pos.y = ground.y;
      this.vel.y = 0;
      this.isGrounded = true;
      this.isWallRunning = false;
      this.wallNormal = null;
      this.airTime = 0;
      this.groundedTicks++;

      if (wasAirborne && impactVel > 4.5) {
        this.landingSquash = Math.min(0.45, impactVel * 0.018);
        this.cameraDip = Math.min(0.5, impactVel * 0.015);
        const diveConverted = this.isSliding && impactVel > 10;
        if (diveConverted) {
          const diveBoost = Math.min(24, impactVel * 0.62);
          this.vel.x += Math.sin(this.yaw) * diveBoost;
          this.vel.z += Math.cos(this.yaw) * diveBoost;
          this.addOverdrive(22);
          this.bumpCombo('DIVE SURGE');
        }
        this.eventBus.emit('player:land', {
          pos: { ...this.pos },
          impactVel,
          diveConverted,
        });
      }
    } else {
      if (this.wasGrounded && prevGroundTag === 'ramp' && horizSpd > 14 && this.vel.y <= 0.5) {
        this.vel.y = Math.min(18.5, horizSpd * 0.36);
      }
      this.isGrounded = false;
      this.groundedTicks = 0;
      if (latestWall && this._wallCooldown <= 0 && horizSpd > 14 && this.vel.y > -16) {
        if (!this.isWallRunning) {
          this.eventBus.emit('player:wallRunStart', { pos: { ...this.pos } });
        }
        this.isWallRunning = true;
        this.wallNormal = latestWall;
        const vn = this.vel.x * latestWall.x + this.vel.z * latestWall.z;
        if (vn < 0) {
          this.vel.x -= latestWall.x * vn;
          this.vel.z -= latestWall.z * vn;
        }
      } else {
        this.isWallRunning = false;
        this.wallNormal = null;
      }
    }

    if (this.pos.y < this.fallResetY) {
      this.teleportTo(this.lastCheckpoint, true);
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
        });
      }
    } else if (this.isWallRunning) {
      this.stridePhase += (6.5 + this.horizontalSpeed * 0.44) * dt;
    }

    const targetPitch = this.isSliding ? -0.46 : Math.min(0.56, this.horizontalSpeed * 0.0085);
    this.pitchLean += (targetPitch - this.pitchLean) * Math.min(1, 11 * dt);
    this.landingSquash *= Math.max(0, 1 - 12 * dt);
    this.cameraDip *= Math.max(0, 1 - 9 * dt);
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
        this.addOverdrive(45);
        this.bumpCombo('HYPER BOOST PAD');
        this.eventBus.emit('trigger:boostPad', { pos: { x: t.x, y: t.y, z: t.z } });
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
      } else if (t.type === 'ring') {
        this._triggerCooldowns.set(t.id, 1.0);
        const cur = Math.max(82, this.horizontalSpeed + 24);
        const dirX = Math.sin(this.yaw);
        const dirZ = Math.cos(this.yaw);
        this.vel.x = dirX * cur;
        this.vel.z = dirZ * cur;
        this.addOverdrive(55);
        this.bumpCombo('MACH SPEED RING');
        this.eventBus.emit('trigger:speedRing', { pos: { x: t.x, y: t.y, z: t.z }, id: t.id });
      } else if (t.type === 'checkpoint') {
        const idx = t.data.index ?? 0;
        if (!this._passedCheckpoints.has(idx)) {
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
      } else if (t.type === 'finish' && !this.finished && !this.config.isFreeRoam) {
        this.finished = true;
        this.eventBus.emit('trigger:finish', { pos: { x: t.x, y: t.y, z: t.z } });
      }
    }
  }

  getPassedCheckpointCount() {
    return this._passedCheckpoints.size;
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
    ];
  }
}
