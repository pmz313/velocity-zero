import assert from 'node:assert/strict';
import * as THREE from 'three';
import { EventBus } from '../src/core/EventBus.js';
import { computeCircuitMedalTimes, evaluateCircuitMedal } from '../src/core/Storage.js';
import { PhysicsWorld } from '../src/sim/PhysicsWorld.js';
import { SpeedsterController, createDefaultSimConfig, WATER_RUN_MIN_SPEED } from '../src/sim/SpeedsterController.js';
import { RivalRaceSystem } from '../src/sim/RivalRaceSystem.js';
import { ReplaySystem } from '../src/sim/ReplaySystem.js';
import { RogueSpeedsterSystem } from '../src/sim/RogueSpeedsterSystem.js';
import { CollapseChaseSystem } from '../src/sim/CollapseChaseSystem.js';
import { VoxelCityWorld, GRAND_LAKE_BOUNDS, WATER_Y } from '../src/world/VoxelCityFramework.js';
import { DestructionSystem } from '../src/world/DestructionSystem.js';
import { CrowdAndDispatchSystem } from '../src/world/CrowdAndDispatchSystem.js';
import { ContactShadows } from '../src/world/ContactShadows.js';
import { SkyTransitSystem } from '../src/world/SkyTransitSystem.js';
import { KUBO_VOXEL_ASSETS } from '../src/world/KuboVoxelAssets.js';
import { buildKuboModelGeometries, getKuboVramStats } from '../src/world/KuboVoxelMesher.js';
import { SoundEngine } from '../src/audio/SoundEngine.js';

const DT = 1 / 60;
const IDLE = {
  moveX: 0,
  moveY: 0,
  camDeltaX: 0,
  camDeltaY: 0,
  jumpHeld: false,
  jumpJustPressed: false,
  boostHeld: false,
  slideHeld: false,
  actJustPressed: false,
};

function createTestRig(seed = 'SOLAR-777', { full5x5 = true } = {}) {
  const scene = new THREE.Scene();
  const bus = new EventBus();
  const physics = new PhysicsWorld();
  const cfg = createDefaultSimConfig();
  const destruction = new DestructionSystem({ scene, physics, eventBus: bus });
  const crowds = new CrowdAndDispatchSystem({ scene, eventBus: bus, simConfig: cfg });
  const world = new VoxelCityWorld({ scene, physics, destruction, crowds });
  const summary = world.initWorld(seed, { preloadRadius: full5x5 ? 2 : 1 });
  const ctrl = new SpeedsterController({ physics, eventBus: bus, simConfig: cfg });
  ctrl.resetToSpawn(world.spawn);
  return { scene, bus, physics, cfg, destruction, crowds, world, summary, ctrl };
}

function disposeRig(rig) {
  rig.world.dispose();
  rig.destruction.dispose();
  rig.crowds.dispose();
}

// 1. SEED DETERMINISM + FAST 3x3 BOOT AUDIT
{
  const fastBoot = createTestRig('SOLAR-777', { full5x5: false });
  assert.equal(fastBoot.world.loadedChunks.size, 9, 'Default fast boot MUST preload inner 3x3 (9 chunks) synchronously');
  fastBoot.world.updateStreaming(fastBoot.world.spawn.x, fastBoot.world.spawn.z, Infinity);
  assert.equal(fastBoot.world.loadedChunks.size, 25, 'Streaming expansion MUST complete full 5x5 (25 chunks)');
  disposeRig(fastBoot);

  const rigA1 = createTestRig('SOLAR-777');
  const hashA1 = rigA1.physics.solids.map((b) => `${b.minX},${b.maxY},${b.minZ}`).join('|');
  const voxelsA1 = rigA1.world.activeVoxelCount;
  disposeRig(rigA1);

  const rigA2 = createTestRig('SOLAR-777');
  const hashA2 = rigA2.physics.solids.map((b) => `${b.minX},${b.maxY},${b.minZ}`).join('|');
  assert.equal(rigA2.world.loadedChunks.size, 25, 'Full 5x5 preload MUST load exactly 25 chunks');
  assert.equal(rigA2.world.activeVoxelCount, voxelsA1, 'Same seed MUST produce identical voxel count');
  assert.equal(hashA2, hashA1, 'Same seed MUST produce bit-for-bit identical solid geometry');
  assert.ok(rigA2.physics.waterZones.length >= 1, 'Grand Solar Lake water zone MUST be registered');
  const zConflicts = rigA2.world.findCoplanarTopConflicts(0.03);
  assert.equal(
    zConflicts.length,
    0,
    `Detected ${zConflicts.length} coplanar rooftop/surface Z-fighting overlaps! First 5: ${JSON.stringify(zConflicts.slice(0, 5))}`
  );
  disposeRig(rigA2);

  const rigB = createTestRig('APEX-404');
  const hashB = rigB.physics.solids.map((b) => `${b.minX},${b.maxY},${b.minZ}`).join('|');
  assert.notEqual(hashB, hashA1, 'Different seed MUST generate a distinct city layout');
  disposeRig(rigB);
}

// 2. ZERO-WALKTHROUGH COLLIDER AUDIT (BOXES, 3D RAMPS [-z & +z], BRIDGE & TIER 2/3 PROPS)
let totalBoxesTested = 0;
let totalRampsTested = 0;
let totalPropsTested = 0;
{
  const rig = createTestRig('SOLAR-777');
  const { physics, cfg, destruction, world, ctrl } = rig;

  assert.equal(
    physics.propColliders.length,
    destruction.props.length,
    'Every intact destructible prop must have a matching solid collider'
  );

  const manifestSnapshot = [...world.solidAuditManifest];
  for (const item of manifestSnapshot) {
    if (item.kind === 'box') {
      const h = item.maxY - item.minY;
      if (item.maxY <= 0.1 || h < 1.5) continue;
      // Skip thin bridge deck slab edge test against approach ramps
      if (item.name === 'bridge_main_deck') continue;
      const testY = Math.min(item.maxY - 1.2, item.minY + 0.5);
      const startX = (item.minX + item.maxX) * 0.5;
      const startZ = item.maxZ + 1.1;
      ctrl.teleportTo({ x: startX, y: testY, z: startZ, yaw: Math.PI }, true);
      ctrl.cameraYaw = 0;

      const prevG = cfg.gravityScale;
      cfg.gravityScale = 0;
      for (let t = 0; t < 25; t++) {
        ctrl.vel.z = -8;
        ctrl.step(DT, { ...IDLE, moveY: 0.2 });
      }
      cfg.gravityScale = prevG;

      const outside =
        ctrl.pos.z >= item.maxZ + ctrl.radius - 0.06 ||
        ctrl.pos.z <= item.minZ - ctrl.radius + 0.06 ||
        ctrl.pos.x <= item.minX - ctrl.radius + 0.06 ||
        ctrl.pos.x >= item.maxX + ctrl.radius - 0.06 ||
        ctrl.pos.y >= item.maxY - 0.05;
      assert.ok(
        outside,
        `Walkthrough detected on ${item.name}! pos=(${ctrl.pos.x.toFixed(2)},${ctrl.pos.y.toFixed(2)},${ctrl.pos.z.toFixed(2)})`
      );
      totalBoxesTested++;
    } else if (item.kind === 'ramp') {
      const midX = (item.minX + item.maxX) * 0.5;
      const isPlusZ = item.dir === '+z';
      if (item.name === 'bridge_approach_north') {
        world.updateStreaming(midX, item.minZ, Infinity);
      }
      if (!isPlusZ) {
        // Test solid back face (-z climb ramp has solid vertical back face at minZ)
        if (!item.name.startsWith('bridge_approach')) {
          ctrl.teleportTo({ x: midX, y: item.baseY, z: item.minZ - 1.1, yaw: 0 }, true);
          ctrl.cameraYaw = Math.PI;
          const prevG = cfg.gravityScale;
          cfg.gravityScale = 0;
          for (let t = 0; t < 25; t++) {
            ctrl.vel.z = 8;
            ctrl.step(DT, { ...IDLE, moveY: 0.2 });
          }
          cfg.gravityScale = prevG;
          assert.ok(
            ctrl.pos.z <= item.minZ - ctrl.radius + 0.06,
            `Walkthrough detected on ramp back face ${item.name}! pos.z=${ctrl.pos.z.toFixed(3)}, minZ=${item.minZ}`
          );
        }
        // Climb up slope from maxZ toward minZ
        ctrl.teleportTo({ x: midX, y: item.baseY + 0.02, z: item.maxZ + 1.5, yaw: Math.PI }, true);
        ctrl.cameraYaw = 0;
      } else {
        // Climb up +z slope from minZ toward maxZ
        ctrl.teleportTo({ x: midX, y: item.baseY + 0.02, z: item.minZ - 1.5, yaw: 0 }, true);
        ctrl.cameraYaw = Math.PI;
      }
      let maxYReached = item.baseY;
      const steps = item.name.startsWith('bridge_approach') ? 110 : 50;
      for (let t = 0; t < steps; t++) {
        ctrl.step(DT, { ...IDLE, moveY: 1 });
        if (ctrl.pos.y > maxYReached) maxYReached = ctrl.pos.y;
      }
      assert.ok(
        maxYReached > item.baseY + (item.topY - item.baseY) * 0.6,
        `Failed to climb ramp ${item.name}: maxYReached=${maxYReached.toFixed(2)}`
      );
      if (item.name === 'bridge_approach_north') {
        world.updateStreaming(0, 10, Infinity);
      }
      totalRampsTested++;
    }
  }

  for (const prop of destruction.props) {
    if (prop.tier < 2) continue;
    ctrl.teleportTo({ x: prop.x, y: prop.y, z: prop.z + prop.extZ + 1.1, yaw: Math.PI }, true);
    ctrl.cameraYaw = 0;
    for (let t = 0; t < 12; t++) {
      ctrl.vel.z = -5;
      ctrl.step(DT, { ...IDLE, moveY: 0.2 });
    }
    assert.equal(prop.broken, false, `Slow walk should not shatter Tier ${prop.tier} prop`);
    assert.ok(
      ctrl.pos.z >= prop.z + prop.extZ + ctrl.radius - 0.12,
      `Walked through intact Tier ${prop.tier} prop (${prop.kind})!`
    );
    totalPropsTested++;
  }

  disposeRig(rig);
}

// 3. WATER-RUNNING, SINKING & NEARBY SHORE RESPAWN + SHARP TURNING + BRIDGE PYLON CLIMB + INFINITE STREAMING
{
  const rig = createTestRig('SOLAR-777');
  const { bus, physics, cfg, destruction, crowds, world, ctrl } = rig;

  // Test A: Water-Running over the Grand Solar Lake at speed -> Stop -> Sink -> Respawn Nearby!
  let waterRunStarted = false;
  let waterSinkStarted = false;
  let waterRespawned = false;
  let respawnTarget = null;
  bus.on('player:waterRunStart', () => {
    waterRunStarted = true;
  });
  bus.on('player:waterSinkStart', () => {
    waterSinkStarted = true;
  });
  bus.on('player:waterRespawn', ({ to }) => {
    waterRespawned = true;
    respawnTarget = to;
  });

  // Launch fast across open lake water (east side of bridge: x = 75, z = -120)
  ctrl.teleportTo({ x: 75, y: WATER_Y + 0.05, z: -120, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  ctrl.vel.z = -46;
  let ranOnWaterTicks = 0;
  for (let i = 0; i < 45; i++) {
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    if (ctrl.isOnWater && ctrl.isGrounded) ranOnWaterTicks++;
  }
  assert.equal(waterRunStarted, true, 'Running fast across the Grand Solar Lake MUST engage water-running');
  assert.ok(ranOnWaterTicks >= 40, `Expected sustained hydroplaning ticks >= 40, got ${ranOnWaterTicks}`);
  assert.ok(Math.abs(ctrl.pos.y - WATER_Y) < 0.05, `Water-running height must track WATER_Y (${WATER_Y}), got ${ctrl.pos.y}`);

  // Verify zero-coyote jump right off the water surface!
  ctrl.step(DT, { ...IDLE, moveY: 1, jumpJustPressed: true, jumpHeld: true });
  assert.equal(ctrl.lastJumpAttempt.allowed, true, 'Jumping off the water surface while hydroplaning MUST succeed');
  assert.ok(ctrl.vel.y > 14, `Expected upward jump velocity off water, got ${ctrl.vel.y}`);

  // Now drop back onto the lake at x = 95, z = -180 and STOP -> MUST sink and respawn nearby!
  const sinkX = 95;
  const sinkZ = -180;
  ctrl.teleportTo({ x: sinkX, y: WATER_Y + 0.05, z: sinkZ, yaw: Math.PI }, true);
  ctrl.lastDrySafePos = { x: 0, y: 0.6, z: 10, yaw: Math.PI }; // far away spawn to prove nearby shore wins!
  ctrl.vel.z = -WATER_RUN_MIN_SPEED - 6;
  // Run briefly then release throttle completely
  for (let i = 0; i < 5; i++) ctrl.step(DT, { ...IDLE, moveY: 1 });
  for (let i = 0; i < 120 && !waterRespawned; i++) {
    ctrl.step(DT, IDLE);
  }
  assert.equal(waterSinkStarted, true, 'Stopping on water MUST break surface tension and begin sinking');
  assert.equal(waterRespawned, true, 'Sinking in the lake MUST automatically respawn the runner nearby');
  assert.equal(physics.sampleWaterAt(respawnTarget.x, respawnTarget.z), null, 'Respawn point MUST be on dry land');
  const distToSink = Math.hypot(respawnTarget.x - sinkX, respawnTarget.z - sinkZ);
  assert.ok(
    distToSink <= 75,
    `Nearby shore respawn must be close to sink spot (<= 75m, NOT back at origin 200m+ away), got ${distToSink.toFixed(1)}m`
  );
  // Verify shoreline respawn faces INLAND away from lake center (0, -184), not back into water!
  const lakeCx = (GRAND_LAKE_BOUNDS.waterMinX + GRAND_LAKE_BOUNDS.waterMaxX) * 0.5;
  const lakeCz = (GRAND_LAKE_BOUNDS.waterMinZ + GRAND_LAKE_BOUNDS.waterMaxZ) * 0.5;
  const awayX = respawnTarget.x - lakeCx;
  const awayZ = respawnTarget.z - lakeCz;
  const faceDot = Math.sin(respawnTarget.yaw) * awayX + Math.cos(respawnTarget.yaw) * awayZ;
  assert.ok(
    faceDot > 0,
    `Shoreline water respawn MUST face inland away from lake (dot=${faceDot.toFixed(2)}, yaw=${respawnTarget.yaw.toFixed(2)})`
  );

  // Test B1: Street Curb Traversal — Zero Sticking on Plaza, Sidewalk, Park & Parallel Curb Glide!
  {
    const curbBoxes = world.solidAuditManifest.filter(
      (item) =>
        item.kind === 'box' &&
        (item.name === 'central_plaza_deck' ||
          item.name.startsWith('sidewalk_') ||
          item.name.startsWith('park_sw_') ||
          item.name.startsWith('park_'))
    );
    assert.ok(curbBoxes.length >= 6, `Expected >= 6 street curb colliders to audit, found ${curbBoxes.length}`);

    // Run straight across central plaza curb from street (clear lane x=4) at walk & turbo without losing speed!
    const plaza = curbBoxes.find((b) => b.name === 'central_plaza_deck');
    assert.ok(plaza, 'central_plaza_deck must exist');
    for (const turbo of [false, true]) {
      ctrl.teleportTo({ x: 4, y: 0.01, z: plaza.maxZ + 2.5, yaw: Math.PI }, true);
      ctrl.cameraYaw = 0;
      ctrl.vel.z = turbo ? -65 : -14;
      const ticks = turbo ? 8 : 20;
      for (let i = 0; i < ticks; i++) {
        ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: turbo });
      }
      assert.ok(
        ctrl.pos.z < plaza.maxZ - 0.5,
        `Runner got stuck on central_plaza_deck curb (turbo=${turbo})! pos.z=${ctrl.pos.z.toFixed(2)}, maxZ=${plaza.maxZ}`
      );
      assert.ok(
        Math.abs(ctrl.pos.y - plaza.maxY) < 0.05,
        `Runner did not step cleanly onto plaza curb (turbo=${turbo})! pos.y=${ctrl.pos.y.toFixed(2)}, expected=${plaza.maxY}`
      );
    }

    // Run straight across a Civic Park outer curb + inner grass terrace without sticking!
    const parkGrass = curbBoxes.find((b) => b.name.startsWith('park_') && !b.name.startsWith('park_sw_'));
    if (parkGrass) {
      const px = (parkGrass.minX + parkGrass.maxX) * 0.5;
      ctrl.teleportTo({ x: px, y: 0.01, z: parkGrass.maxZ + 4.5, yaw: Math.PI }, true);
      ctrl.cameraYaw = 0;
      ctrl.vel.z = -24;
      for (let i = 0; i < 28; i++) {
        ctrl.step(DT, { ...IDLE, moveY: 1 });
      }
      assert.ok(
        ctrl.pos.z < parkGrass.maxZ - 0.8,
        `Runner got stuck on Civic Park curb (${parkGrass.name})! pos.z=${ctrl.pos.z.toFixed(2)}, maxZ=${parkGrass.maxZ}`
      );
      assert.ok(
        ctrl.pos.y >= parkGrass.maxY - 0.05,
        `Runner failed to step onto Civic Park terrace! pos.y=${ctrl.pos.y.toFixed(2)}, expected=${parkGrass.maxY}`
      );
    }

    // Run parallel alongside the plaza curb at 0.34m distance (between footRadius 0.28 and body radius 0.42):
    // MUST stay smoothly grounded on street with ZERO curb-snag pop or bounce!
    ctrl.teleportTo({ x: plaza.maxX + 0.34, y: 0.01, z: plaza.maxZ - 2.0, yaw: Math.PI }, true);
    ctrl.cameraYaw = 0;
    ctrl.vel.z = -30;
    let airbornePopTicks = 0;
    for (let i = 0; i < 20; i++) {
      ctrl.step(DT, { ...IDLE, moveY: 1 });
      if (!ctrl.isGrounded || ctrl.pos.y > 0.1) airbornePopTicks++;
    }
    assert.equal(
      airbornePopTicks,
      0,
      `Running parallel alongside a street curb must NOT pop airborne or snag (${airbornePopTicks} glitch ticks)`
    );
  }

  // Test B2: Controlled Progressive Ground Steering, Active S Braking, Fall-to-Forward Carry & Magnetic Wall-Running!
  const runCornerTest = (boostHeld) => {
    ctrl.teleportTo({ x: 23, y: 0.01, z: 10, yaw: Math.PI }, true);
    ctrl.cameraYaw = 0;
    ctrl.step(DT, IDLE); // ground on street
    ctrl.vel.z = boostHeld ? -80 : -45;
    const startCamYaw = ctrl.cameraYaw;
    let ticksTo90 = 999;
    let peakVelX = 0;
    let degAtTick6 = 0;
    let camDeltaAt16 = 0;
    for (let i = 1; i <= 32; i++) {
      ctrl.step(DT, { ...IDLE, moveX: 0.707, moveY: 0.707, boostHeld });
      if (ctrl.vel.x > peakVelX) peakVelX = ctrl.vel.x;
      const headingDeg = (Math.atan2(ctrl.vel.x, -ctrl.vel.z) * 180) / Math.PI;
      if (i === 6) degAtTick6 = headingDeg;
      if (i === 16) camDeltaAt16 = Math.abs(ctrl.cameraYaw - startCamYaw);
      if (ticksTo90 === 999 && headingDeg >= 85) ticksTo90 = i;
    }
    return {
      ticksTo90,
      peakVelX,
      degAtTick6,
      camDeltaAt16,
      heading: Math.atan2(ctrl.vel.x, ctrl.vel.z),
      camDelta: Math.abs(ctrl.cameraYaw - startCamYaw),
    };
  };
  const normalCorner = runCornerTest(false);
  const turboCorner = runCornerTest(true);
  const headingAfterTurn = turboCorner.heading;
  assert.ok(
    turboCorner.degAtTick6 >= 18 && turboCorner.degAtTick6 <= 68,
    `Short 100ms lane weave must stay controllable without spin-out (degAtTick6=${turboCorner.degAtTick6.toFixed(1)}°)`
  );
  assert.ok(
    turboCorner.ticksTo90 <= 24 && turboCorner.ticksTo90 < normalCorner.ticksTo90,
    `Sustained Turbo 90° carve MUST complete crisply and faster than normal (turbo=${turboCorner.ticksTo90} vs normal=${normalCorner.ticksTo90} ticks)`
  );
  assert.ok(
    turboCorner.peakVelX >= 70,
    `Sharp 90° turbo right carve at 288 km/h must carry full velocity eastward (peakVelX=${turboCorner.peakVelX.toFixed(1)})`
  );
  assert.ok(
    turboCorner.camDeltaAt16 > normalCorner.camDeltaAt16 + 0.1 && turboCorner.camDelta > 1.2,
    `Turbo cornering camera chase MUST track faster mid-turn and settle cleanly (mid turbo=${turboCorner.camDeltaAt16.toFixed(2)} vs normal=${normalCorner.camDeltaAt16.toFixed(2)}, end=${turboCorner.camDelta.toFixed(2)} rad)`
  );

  // Test B3: Active S Kinetic Braking (pulling backward from high sprint speed decelerates crisply instead of violent snap)
  ctrl.teleportTo({ x: 23, y: 0.01, z: 10, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  ctrl.step(DT, IDLE);
  ctrl.vel.z = -50;
  for (let i = 0; i < 12; i++) {
    ctrl.step(DT, { ...IDLE, moveY: -1 });
  }
  const brakedSpd = Math.hypot(ctrl.vel.x, ctrl.vel.z);
  assert.ok(
    brakedSpd < 40 && ctrl.vel.z < 0,
    `Holding S at 180 km/h MUST actively brake cleanly before reversing (vel.z=${ctrl.vel.z.toFixed(1)}, spd=${brakedSpd.toFixed(1)})`
  );

  // Test B4: Falling MUST NOT stop momentum!
  // B4a: Vertical drop onto street while holding W converts into forward sprint carry!
  ctrl.teleportTo({ x: 23, y: 32, z: 10, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  ctrl.isGrounded = false;
  ctrl.vel.x = 0;
  ctrl.vel.y = -28;
  ctrl.vel.z = -4;
  let landedCarrySpd = 0;
  for (let i = 0; i < 90; i++) {
    ctrl.step(DT, { ...IDLE, moveY: 1 });
    if (ctrl.isGrounded) {
      landedCarrySpd = Math.hypot(ctrl.vel.x, ctrl.vel.z);
      break;
    }
  }
  assert.ok(ctrl.isGrounded, 'Runner must land on street during fall-carry test');
  assert.ok(
    landedCarrySpd >= 34,
    `Landing from a fall while holding W MUST carry strong forward momentum (>= 34 m/s), got ${landedCarrySpd.toFixed(1)} m/s`
  );

  // B4b: High-speed aerial landing (295 km/h) WITHOUT Shift held MUST NOT chop speed down to base 45 m/s maxSpeed!
  ctrl.teleportTo({ x: 23, y: 18, z: 10, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  ctrl.isGrounded = false;
  ctrl.vel.x = 0;
  ctrl.vel.y = -18;
  ctrl.vel.z = -82;
  let hyperLandSpd = 0;
  for (let i = 0; i < 80; i++) {
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: false });
    if (ctrl.isGrounded) {
      hyperLandSpd = Math.hypot(ctrl.vel.x, ctrl.vel.z);
      break;
    }
  }
  assert.ok(
    hyperLandSpd >= 76,
    `Landing from 82 m/s flight without Shift MUST preserve & surf momentum (>= 76 m/s, NOT chop to 45 m/s), got ${hyperLandSpd.toFixed(1)} m/s`
  );

  // B4c: Delayed-W Touchdown — dropping straight down while IDLE, then pressing W 100ms AFTER landing unleashes banked fall energy!
  ctrl.teleportTo({ x: 23, y: 28, z: 10, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  ctrl.isGrounded = false;
  ctrl.vel.x = 0;
  ctrl.vel.y = -26;
  ctrl.vel.z = 0;
  for (let i = 0; i < 90 && !ctrl.isGrounded; i++) {
    ctrl.step(DT, IDLE);
  }
  assert.ok(ctrl.isGrounded, 'Runner must land on street for delayed-W fall-bank test');
  for (let i = 0; i < 5; i++) ctrl.step(DT, IDLE); // 83ms brief pause after touchdown
  ctrl.step(DT, { ...IDLE, moveY: 1 }); // press W!
  const bankedReleaseSpd = Math.hypot(ctrl.vel.x, ctrl.vel.z);
  assert.ok(
    bankedReleaseSpd >= 34,
    `Pressing W within 280ms of landing from a drop MUST unleash banked fall energy (>= 34 m/s), got ${bankedReleaseSpd.toFixed(1)} m/s`
  );

  // Test B5: Magnetic Lateral Wall-Running along skyscraper facade (ZERO speed dip!) + Wall-Run Jump!
  physics.addBox({ minX: 700, maxX: 716, minY: 0, maxY: 45, minZ: 680, maxZ: 740, tag: 'building', wallRunnable: true });
  ctrl.teleportTo({ x: 698.4, y: 18, z: 734, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  ctrl.isGrounded = false;
  ctrl.vel.x = 12; // high-speed glancing approach toward west face (normal -1, 0)
  ctrl.vel.y = -12; // falling!
  ctrl.vel.z = -58; // fast parallel travel north (~210 km/h)!
  let wallRunTicks = 0;
  let minSpdDuringWallRun = Infinity;
  for (let i = 0; i < 24; i++) {
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    if (ctrl.isWallRunning) wallRunTicks++;
    if (ctrl.horizontalSpeed < minSpdDuringWallRun) minSpdDuringWallRun = ctrl.horizontalSpeed;
  }
  assert.ok(
    wallRunTicks >= 20,
    `High-speed glancing approach onto tall facade MUST lock immediately into lateral wall-run (got ${wallRunTicks}/24 ticks)`
  );
  assert.ok(
    minSpdDuringWallRun >= 54,
    `Locking into lateral wall-run from high speed MUST have ZERO speed dip (minSpd=${minSpdDuringWallRun.toFixed(1)} m/s)`
  );
  // Wall-Run Jump launches cleanly outward & upward while preserving forward momentum!
  ctrl.step(DT, { ...IDLE, moveY: 1, jumpJustPressed: true, jumpHeld: true, boostHeld: true });
  assert.equal(ctrl.isWallRunning, false, 'Wall-Run Jump must detach from facade');
  assert.ok(
    ctrl.vel.y >= 17 && ctrl.vel.x <= -14 && ctrl.vel.z <= -45,
    `Wall-Run Jump must kick outward, upward, and carry full forward momentum (vel=${ctrl.vel.x.toFixed(1)},${ctrl.vel.y.toFixed(1)},${ctrl.vel.z.toFixed(1)})`
  );

  // Test C: Climb the 78m Grand Solar Suspension Bridge Pylon Tower straight from the bridge deck!
  let climbedPylon = false;
  bus.on('player:wallClimbStart', () => {
    climbedPylon = true;
  });
  ctrl.teleportTo({ x: 9.6, y: 14.1, z: -124, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  cfg.infiniteOverdrive = true;
  let pylonPeakY = 0;
  for (let i = 0; i < 160; i++) {
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    if (ctrl.pos.y > pylonPeakY) pylonPeakY = ctrl.pos.y;
  }
  assert.equal(climbedPylon, true, 'Runner MUST be able to 90° wall-climb the Suspension Bridge Pylon towers');
  assert.ok(pylonPeakY >= 77.5, `Expected runner to crest the 78m Suspension Bridge Pylon, reached ${pylonPeakY.toFixed(1)}m`);

  // Test D: Hyper-Velocity + Minecraft-style Infinite Chunk Streaming across > 1,200m!
  ctrl.teleportTo({ x: -207, y: 0.2, z: 0, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  let peakSpeed = 0;
  let maxActiveChunks = 0;
  const initialSolids = physics.solids.length;
  const t0 = performance.now();

  for (let i = 0; i < 1500; i++) {
    if (i === 750) {
      ctrl.cameraYaw = -Math.PI / 2;
    }
    destruction.checkShattersBeforeMove(ctrl);
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    world.updateStreaming(ctrl.pos.x, ctrl.pos.z, 2);
    destruction.update(DT, ctrl);
    crowds.update(DT, ctrl);

    if (ctrl.speed > peakSpeed) peakSpeed = ctrl.speed;
    if (world.loadedChunks.size > maxActiveChunks) maxActiveChunks = world.loadedChunks.size;
  }

  const elapsedMs = performance.now() - t0;
  const msPerTick = elapsedMs / 1500;
  const distTraveled = Math.hypot(ctrl.pos.x - -207, ctrl.pos.z);

  assert.ok(peakSpeed >= 78, `Expected Hyper velocity >= 78 m/s (280 km/h), got ${peakSpeed.toFixed(1)} m/s`);
  assert.ok(distTraveled >= 900, `Expected runner to travel >= 900m, traveled ${distTraveled.toFixed(0)}m`);
  assert.ok(world.totalChunksGenerated >= 65, `Expected >= 65 chunks generated, got ${world.totalChunksGenerated}`);
  assert.ok(world.totalChunksUnloaded >= 35, `Expected >= 35 chunks unloaded, got ${world.totalChunksUnloaded}`);
  assert.ok(maxActiveChunks <= 49, `Active chunks must stay bounded (<= 49), peaked at ${maxActiveChunks}`);
  assert.ok(physics.solids.length <= initialSolids * 2.5, `Colliders must stay bounded (${physics.solids.length})`);
  assert.ok(msPerTick < 1.0, `Simulation tick too slow: ${msPerTick.toFixed(4)} ms/tick`);

  // Test E: Ranked Anti-Skip, Directional Spawners, Pedestrian Cap Recycling, Wall-Climb Ceiling Guard & Recenter
  {
    const rigE = createTestRig('SOLAR-777');
    const { bus: busE, physics: physE, cfg: cfgE, crowds: crowdsE, world: worldE, ctrl: ctrlE } = rigE;

    // E1. Ranked Circuit anti-skip: 0/4 checkpoints MUST NOT finish!
    cfgE.mode = 'ranked';
    cfgE.isFreeRoam = false;
    cfgE.isSandbox = false;
    let blockedCount = 0;
    busE.on('trigger:finishBlocked', () => blockedCount++);
    ctrlE.teleportTo({ x: worldE.finish.x, y: worldE.finish.y + 0.2, z: worldE.finish.z + 2.5, yaw: Math.PI }, true);
    ctrlE.cameraYaw = 0;
    for (let i = 0; i < 15; i++) ctrlE.step(DT, { ...IDLE, moveY: 1 });
    assert.equal(ctrlE.finished, false, 'Ranked Finish Gate MUST NOT finish with 0/4 checkpoints');
    assert.ok(blockedCount >= 1, 'Crossing Finish Gate early MUST emit trigger:finishBlocked');

    // Pass all 4 checkpoints, then cross finish -> MUST finish cleanly!
    for (const cp of worldE.checkpoints) {
      ctrlE.teleportTo({ x: cp.x, y: cp.y + 0.3, z: cp.z, yaw: Math.PI }, true);
      ctrlE.step(DT, IDLE);
    }
    assert.equal(ctrlE.getPassedCheckpointCount(), worldE.checkpoints.length, 'All 4 checkpoints must register in Ranked');
    ctrlE.teleportTo({ x: worldE.finish.x, y: worldE.finish.y + 0.2, z: worldE.finish.z, yaw: Math.PI }, true);
    ctrlE.step(DT, IDLE);
    assert.equal(ctrlE.finished, true, 'Ranked Finish Gate MUST succeed after all 4 checkpoints');

    // E2. Directional Sandbox Spawners (East yaw = +PI/2 -> dir='+x')
    const rampsBefore = physE.ramps.length;
    worldE.spawnLaunchRamp({ x: 50, y: 0, z: 50 }, Math.PI / 2);
    assert.equal(physE.ramps[rampsBefore].dir, '+x', 'East-facing Launch Ramp must orient dir=+x');
    const trigsBefore = physE.triggers.length;
    worldE.spawnBoostPad({ x: 60, y: 0, z: 50 }, Math.PI / 2);
    assert.ok(
      physE.triggers[trigsBefore].rx > physE.triggers[trigsBefore].rz,
      'East-facing Boost Pad trigger must rotate rx > rz'
    );

    // E3. Pedestrian cap recycling + unique dispatch IDs
    for (let i = 0; i < 20; i++) {
      crowdsE.spawnCivilianAt({ x: i * 3, y: 0, z: 12 });
    }
    const dynCivilians = crowdsE.pedestrians.filter((p) => p.dynamic && p.role === 'civilian').length;
    assert.ok(dynCivilians >= 15, `Expected dynamic civilians to recycle static slots at cap, got ${dynCivilians}`);
    const dispIds = new Set(crowdsE.dispatches.map((d) => d.id));
    assert.equal(dispIds.size, crowdsE.dispatches.length, 'Every dispatch ID MUST be globally unique');

    // E4. Wall-climb overhead ceiling guard
    physE.addBox({ minX: 400, maxX: 410, minY: 0, maxY: 30, minZ: 400, maxZ: 410, tag: 'roof', wallRunnable: true });
    physE.addBox({ minX: 396, maxX: 410, minY: 10, maxY: 12, minZ: 400, maxZ: 410, tag: 'roof', wallRunnable: false });
    ctrlE.finished = false;
    ctrlE.teleportTo({ x: 399.5, y: 6.5, z: 405, yaw: Math.PI / 2 }, true);
    ctrlE.cameraYaw = -Math.PI / 2;
    ctrlE.vel.x = 30;
    for (let i = 0; i < 25; i++) ctrlE.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    assert.ok(ctrlE.pos.y <= 9.0, `Wall-climb MUST NOT clip through overhead ceiling at y=10 (pos.y=${ctrlE.pos.y.toFixed(2)})`);

    // E5. Camera Recenter
    ctrlE.yaw = 1.25;
    ctrlE.cameraYaw = 0;
    ctrlE.cameraPitch = 0.85;
    ctrlE.recenterCamera();
    assert.ok(Math.abs(ctrlE.cameraYaw - (1.25 - Math.PI)) < 1e-6, 'recenterCamera must align behind runner yaw');
    assert.ok(Math.abs(ctrlE.cameraPitch - 0.22) < 1e-6, 'recenterCamera must reset pitch to 0.22');

    // E6. Ballistic jump physics: preserve launch direction and momentum mid-air (no mid-air steering!)
    for (const boostHeld of [false, true]) {
      ctrlE.teleportTo({ x: 23, y: 110, z: 0, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.isGrounded = false;
      const launchSpeed = boostHeld ? 68 : 40;
      ctrlE.vel.x = 0;
      ctrlE.vel.y = 8;
      ctrlE.vel.z = -launchSpeed;
      for (let i = 0; i < 18; i++) {
        // Hold hard right/diagonal mid-air — runner MUST keep original northward trajectory & speed!
        ctrlE.step(DT, { ...IDLE, moveX: 0.707, moveY: 0.707, boostHeld });
      }
      assert.equal(ctrlE.isGrounded, false, `Runner should remain airborne during ballistic jump test (boost=${boostHeld})`);
      const driftDeg = Math.abs((Math.atan2(ctrlE.vel.x, -ctrlE.vel.z) * 180) / Math.PI);
      const airSpeed = Math.hypot(ctrlE.vel.x, ctrlE.vel.z);
      assert.ok(
        driftDeg < 0.5,
        `Mid-air jump MUST keep launch direction without curving (boost=${boostHeld}, drifted ${driftDeg.toFixed(2)}°)`
      );
      assert.ok(
        airSpeed >= launchSpeed * 0.96,
        `Mid-air jump MUST preserve launch momentum (boost=${boostHeld}, got ${airSpeed.toFixed(1)} / ${launchSpeed} m/s)`
      );
    }

    // F. PARKOUR PACK & SPEEDSTER PACK (with STRICT ZERO COYOTE TIME!)
    {
      // F1. Strict Zero Coyote Time: stepping off a rooftop ledge -> 1 tick later jump MUST be denied!
      physE.addBox({ minX: 500, maxX: 510, minY: 0, maxY: 20, minZ: 500, maxZ: 510, tag: 'roof', wallRunnable: true });
      ctrlE.teleportTo({ x: 505, y: 20.02, z: 500.2, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.step(DT, IDLE);
      assert.equal(ctrlE.isGrounded, true, 'Runner must start grounded on test ledge');
      ctrlE.vel.z = -18;
      // Step off the edge until airborne
      for (let i = 0; i < 6 && ctrlE.isGrounded; i++) {
        ctrlE.step(DT, { ...IDLE, moveY: 1 });
      }
      assert.equal(ctrlE.isGrounded, false, 'Runner must be airborne right after stepping off ledge');
      ctrlE.step(DT, { ...IDLE, moveY: 1, jumpJustPressed: true, jumpHeld: true });
      assert.equal(
        ctrlE.lastJumpAttempt.allowed,
        false,
        'STRICT ZERO COYOTE TIME violated: jump after stepping off ledge MUST be rejected!'
      );

      // F2. Pre-Land Jump Buffer (~90ms): pressing Space while descending just before ground fires jump on landing!
      ctrlE.teleportTo({ x: 505, y: 20.45, z: 505, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.isGrounded = false;
      ctrlE.vel.y = -12;
      // Press Space 2-3 ticks before touching y=20.0 -> rejected mid-air, buffered, then fires on touchdown!
      ctrlE.step(DT, { ...IDLE, jumpJustPressed: true, jumpHeld: true });
      assert.equal(ctrlE.lastJumpAttempt.allowed, false, 'Mid-air press before landing must still not jump mid-air');
      let bufferedFired = false;
      for (let i = 0; i < 6; i++) {
        ctrlE.step(DT, { ...IDLE, jumpHeld: true });
        if (ctrlE.vel.y >= 14) bufferedFired = true;
      }
      assert.equal(bufferedFired, true, 'Pre-land jump buffer MUST execute crisp jump on exact landing tick');

      // F3. Speed Vault (waist-high 1.1m barrier) & Ledge Mantle (rooftop edge catch)
      physE.addBox({ minX: 536, maxX: 550, minY: -2, maxY: 0, minZ: 536, maxZ: 548, tag: 'ground' });
      physE.addBox({ minX: 540, maxX: 546, minY: 0, maxY: 1.1, minZ: 540, maxZ: 541.5, tag: 'prop', wallRunnable: false });
      let vaulted = false;
      busE.on('player:vault', () => (vaulted = true));
      ctrlE.teleportTo({ x: 543, y: 0.01, z: 542.6, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.step(DT, IDLE); // grounded
      ctrlE.vel.z = -18;
      for (let i = 0; i < 6; i++) ctrlE.step(DT, { ...IDLE, moveY: 1 });
      assert.equal(vaulted, true, 'Sprinting into a 1.1m barrier MUST trigger Speed Vault');
      assert.ok(ctrlE.pos.y >= 1.1, `Speed Vault must elevate runner over obstacle (pos.y=${ctrlE.pos.y.toFixed(2)})`);

      physE.addBox({ minX: 560, maxX: 572, minY: 0, maxY: 14, minZ: 560, maxZ: 572, tag: 'roof', wallRunnable: true });
      let mantled = false;
      busE.on('player:mantle', () => (mantled = true));
      ctrlE.teleportTo({ x: 566, y: 12.8, z: 573.1, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.isGrounded = false;
      ctrlE.vel.z = -14;
      ctrlE.vel.y = 1;
      for (let i = 0; i < 5; i++) ctrlE.step(DT, { ...IDLE, moveY: 1 });
      assert.equal(mantled, true, 'Jumping into rooftop edge within 1.2m below lip MUST trigger Ledge Mantle');
      assert.ok(ctrlE.pos.y >= 14.0, `Ledge Mantle must pull runner cleanly onto roof (pos.y=${ctrlE.pos.y.toFixed(2)})`);

      // F4. Electric Rail & Suspension Bridge Cable Grinding + Rail Launch!
      const bridgeCable = physE.rails.find((r) => r.tag === 'suspension_cable');
      assert.ok(bridgeCable, 'Grand Solar Suspension Bridge parabolic cables MUST be registered as grind rails');
      const midPt = physE.sampleRailAtDistance(bridgeCable, bridgeCable.totalLength * 0.25);
      ctrlE.teleportTo({ x: midPt.x, y: midPt.y + 0.55, z: midPt.z, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.isGrounded = false;
      ctrlE.vel.z = -24;
      ctrlE.vel.y = -2;
      ctrlE.overdrive = 40;
      for (let i = 0; i < 12; i++) ctrlE.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
      assert.equal(ctrlE.isGrinding, true, 'Dropping onto Suspension Bridge cable MUST engage Electric Rail Grinding');
      assert.ok(ctrlE.overdrive > 45, 'Rail grinding MUST recharge Overdrive energy');
      ctrlE.step(DT, { ...IDLE, moveY: 1, jumpJustPressed: true, jumpHeld: true });
      assert.equal(ctrlE.isGrinding, false, 'Jumping off a grind rail MUST launch cleanly off the rail');
      assert.ok(ctrlE.vel.y >= 14, `Rail Launch must impart strong upward velocity (got ${ctrlE.vel.y.toFixed(1)})`);

      // F5. Wall-Slide Braking & Wall-Slide Kick
      ctrlE.teleportTo({ x: 559.5, y: 11.0, z: 566, yaw: Math.PI / 2 }, true);
      ctrlE.cameraYaw = -Math.PI / 2;
      ctrlE.isGrounded = false;
      ctrlE.vel.x = 6;
      ctrlE.vel.y = -18;
      for (let i = 0; i < 10; i++) ctrlE.step(DT, IDLE);
      assert.equal(ctrlE.isWallSliding, true, 'Falling against a tall skyscraper wall MUST engage Wall-Slide braking');
      assert.ok(ctrlE.vel.y >= -13, `Wall-Slide must clamp downward fall speed (got ${ctrlE.vel.y.toFixed(1)})`);
      ctrlE.step(DT, { ...IDLE, jumpJustPressed: true, jumpHeld: true });
      assert.ok(ctrlE.vel.y >= 14 && ctrlE.vel.x < -10, 'Wall-Slide Kick MUST launch away from wall and upward');

      // F6. Kinetic Focus (Slow-Mo), Phase Dash (Instant Tier-3 Shatter!), and Flow Score + Perks
      ctrlE.overdrive = 100;
      for (let i = 0; i < 15; i++) ctrlE.updateFocusRealtime(DT, true);
      assert.ok(
        ctrlE.getEffectiveTimeScale(1.0) < 0.55 && ctrlE.overdrive < 100,
        `Kinetic Focus MUST slow effective time scale (<0.55x) while draining Overdrive (scale=${ctrlE.getEffectiveTimeScale(1.0).toFixed(2)})`
      );
      ctrlE.updateFocusRealtime(DT, false);

      // Phase Dash through an intact Tier 3 Pylon from low speed -> MUST shatter instantly!
      physE.addBox({ minX: 594, maxX: 606, minY: -2, maxY: 0, minZ: 594, maxZ: 608, tag: 'ground' });
      const t3Prop = rigE.destruction.spawnProp(3, { x: 600, y: 0, z: 600 }, 0);
      ctrlE.teleportTo({ x: 600, y: 0.05, z: 602.5, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.overdrive = 100;
      ctrlE.dashCooldown = 0;
      ctrlE.step(DT, IDLE);
      ctrlE.step(DT, { ...IDLE, moveY: 1, dashJustPressed: true });
      assert.ok(ctrlE.phaseTimer > 0 && ctrlE.horizontalSpeed >= 60, 'Phase Dash MUST surge speed >= 60 m/s with active phaseTimer');
      for (let i = 0; i < 5; i++) {
        rigE.destruction.checkShattersBeforeMove(ctrlE);
        ctrlE.step(DT, { ...IDLE, moveY: 1 });
      }
      assert.equal(t3Prop.broken, true, 'Active Phase Dash MUST shatter an intact Tier 3 Pylon on contact');

      // Flow Score banking & perks
      const banked = ctrlE.bankFlowScore();
      assert.ok(banked > 0 && ctrlE.flowScore >= banked, `Flow Score MUST bank positive trick points (banked=${banked})`);
    }

    // G. PHASE 2 ARCADE RACING: Anti-Skip Sequential Checkpoints, AI Rivals & Slipstream Drafting/Slingshot!
    {
      rigE.cfg.mode = 'race';
      rigE.cfg.isFreeRoam = false;
      rigE.cfg.isSandbox = false;
      ctrlE.resetToSpawn(rigE.world.spawn);

      let outOfOrderFired = false;
      busE.on('trigger:checkpointOutOfOrder', () => (outOfOrderFired = true));

      // Attempt to skip CP 1 & CP 2 by jumping directly into CP 3 -> MUST be rejected!
      const cp3 = rigE.world.checkpoints[2];
      ctrlE.teleportTo({ x: cp3.x, y: cp3.y + 0.4, z: cp3.z, yaw: Math.PI }, true);
      ctrlE.step(DT, IDLE);
      assert.equal(outOfOrderFired, true, 'Passing CP 3 before CP 1 MUST emit trigger:checkpointOutOfOrder');
      assert.equal(
        ctrlE.getPassedCheckpointCount(),
        0,
        'Out-of-order checkpoint skip MUST NOT increment passed checkpoint count'
      );

      // Now pass CP 1 in proper order -> MUST be credited!
      const cp1 = rigE.world.checkpoints[0];
      ctrlE.teleportTo({ x: cp1.x, y: cp1.y + 0.4, z: cp1.z, yaw: Math.PI }, true);
      ctrlE.step(DT, IDLE);
      assert.equal(ctrlE.getPassedCheckpointCount(), 1, 'Passing CP 1 in order MUST be credited');

      // AI Rivals + Slipstream Drafting + Slingshot Burst!
      const race = new RivalRaceSystem({ eventBus: busE });
      race.configureCircuit(rigE.world.spawn, rigE.world.checkpoints, rigE.world.finish);
      race.reset({ active: true, difficulty: 'apex' });
      assert.equal(race.rivals.length, 3, 'Race mode MUST spawn 3 autonomous AI speedster rivals');

      // Advance rivals 3.2 seconds onto the bridge approach
      let elapsedMs = 0;
      ctrlE.resetToSpawn(rigE.world.spawn);
      for (let i = 0; i < 192; i++) {
        elapsedMs += DT * 1000;
        race.step(DT, ctrlE, elapsedMs, null);
      }
      const leadRival = race.rivals[0];
      assert.ok(
        leadRival.progressDist > 120,
        `AI Rivals must sprint along the circuit path (SOLARIS dist=${leadRival.progressDist.toFixed(1)}m)`
      );

      // Position player 12m directly behind lead rival matching heading -> MUST engage Slipstream Drafting!
      let slingshotFired = false;
      busE.on('race:slingshot', () => (slingshotFired = true));
      const fwdX = Math.sin(leadRival.yaw);
      const fwdZ = Math.cos(leadRival.yaw);
      ctrlE.overdrive = 20;
      ctrlE.vel.x = fwdX * 42;
      ctrlE.vel.z = fwdZ * 42;
      ctrlE.horizontalSpeed = 42;
      ctrlE.yaw = leadRival.yaw;

      for (let i = 0; i < 58; i++) {
        const rx = Math.sin(leadRival.yaw);
        const rz = Math.cos(leadRival.yaw);
        ctrlE.pos.x = leadRival.pos.x - rx * 12.5;
        ctrlE.pos.y = leadRival.pos.y;
        ctrlE.pos.z = leadRival.pos.z - rz * 12.5;
        ctrlE.vel.x = rx * 42;
        ctrlE.vel.z = rz * 42;
        ctrlE.horizontalSpeed = 42;
        elapsedMs += DT * 1000;
        race.step(DT, ctrlE, elapsedMs, null);
      }
      assert.equal(race.isDrafting, true, 'Tailing behind an AI rival MUST engage Slipstream Drafting');
      assert.ok(race.draftCharge >= 0.78, `Drafting must charge slipstream meter (got ${race.draftCharge.toFixed(2)})`);
      assert.ok(ctrlE.overdrive > 30, 'Slipstream drafting MUST recharge Overdrive energy');

      // Pull out laterally outside slipstream cone -> MUST fire SLIPSTREAM SLINGSHOT!
      ctrlE.pos.x += 18;
      elapsedMs += DT * 1000;
      race.step(DT, ctrlE, elapsedMs, null);
      assert.equal(slingshotFired, true, 'Pulling out at >=75% draft charge MUST trigger SLIPSTREAM SLINGSHOT');
      assert.ok(
        Math.hypot(ctrlE.vel.x, ctrlE.vel.z) >= 65,
        'Slingshot burst MUST propel speedster >= 65 m/s'
      );

      const standings = race.getFinalStandings(24500);
      assert.equal(standings.length, 4, 'Final race standings must include Player + 3 AI rivals');
      assert.equal(standings[0].rank, 1, 'Sorted standings must start at rank 1');
    }

    // H. RENDERING OPTIMIZATION PASS: Quantized Trim-Sheet Chunks, Baked Vertex AO, LOD0/1/2 Impostors & Culling!
    {
      const sampleChunk = rigE.world.loadedChunks.values().next().value;
      assert.ok(sampleChunk?.macroMesh, 'Chunks MUST build quantized merged Trim-Sheet macroMesh');
      const posAttr = sampleChunk.macroMesh.geometry.getAttribute('position');
      const normAttr = sampleChunk.macroMesh.geometry.getAttribute('normal');
      const colAttr = sampleChunk.macroMesh.geometry.getAttribute('color');
      const tileAttr = sampleChunk.macroMesh.geometry.getAttribute('aTile');
      assert.ok(posAttr.array instanceof Int16Array, 'Chunk positions MUST be Int16 quantized');
      assert.ok(normAttr.array instanceof Int8Array, 'Chunk normals MUST be Int8 quantized');
      assert.ok(colAttr.array instanceof Uint8Array, 'Chunk baked AO vertex colors MUST be Uint8 quantized');
      assert.ok(tileAttr.array instanceof Uint8Array, 'Trim-sheet tile indices MUST be Uint8 quantized');

      const vramSavedPct = Math.round(
        (1 - rigE.world.activeQuantizedBytes / Math.max(1, rigE.world.activeUnquantizedBytes)) * 100
      );
      assert.ok(vramSavedPct >= 40, `Quantized chunk buffers MUST save >= 40% VRAM (got -${vramSavedPct}%)`);
      assert.ok(
        rigE.world.skylineImpostors.activeCount >= 80,
        `LOD 2 Skyline Billboard Impostors must populate horizon towers (got ${rigE.world.skylineImpostors.activeCount})`
      );

      // Frustum Culling + LOD0/LOD1 toggling
      const testCam = new THREE.PerspectiveCamera(68, 16 / 9, 0.15, 1300);
      testCam.position.set(0, 12, 10);
      testCam.lookAt(0, 12, -120);
      testCam.updateMatrixWorld();
      const vis = rigE.world.updateVisibility(testCam);
      assert.ok(
        vis.frustumCulled >= 8 && vis.visibleChunks < vis.totalChunks,
        `Frustum culling must hide behind-camera chunks (culled=${vis.frustumCulled}/${vis.totalChunks})`
      );
      assert.ok(
        vis.lod0Chunks > 0 && vis.lod1Chunks > 0,
        `3-tier LOD must separate near LOD0 (${vis.lod0Chunks}) and mid LOD1 (${vis.lod1Chunks}) chunks`
      );

      // Verify 2.5D Skyscraper Occlusion Culling hides a far chunk fully shadowed behind a tall closer tower
      const syntheticChunks = new Map();
      const makeFakeChunk = (key, cx, cz, maxY, towers = []) => ({
        key,
        centerX: cx,
        centerZ: cz,
        bounds: new THREE.Box3(new THREE.Vector3(cx - 20, -4, cz - 20), new THREE.Vector3(cx + 20, maxY, cz + 20)),
        occluderTowers: towers,
        macroMesh: { castShadow: true },
        detailMesh: { visible: true },
        group: { visible: true },
      });
      syntheticChunks.set(
        'near',
        makeFakeChunk('near', 0, -40, 95, [{ minX: -35, maxX: 35, minZ: -52, maxZ: -28, maxY: 95 }])
      );
      syntheticChunks.set('hidden_behind', makeFakeChunk('hidden_behind', 0, -180, 35, []));
      testCam.position.set(0, 8, 0);
      testCam.lookAt(0, 8, -100);
      testCam.updateMatrixWorld();
      const occRes = rigE.world.culler.update(testCam, syntheticChunks);
      assert.equal(
        occRes.occlusionCulled,
        1,
        '2.5D Skyscraper Occlusion Culling MUST cull a far chunk completely behind a closer skyscraper'
      );
      assert.equal(syntheticChunks.get('hidden_behind').group.visible, false, 'Occluded chunk must be hidden');

      // H2. Part 2 Optimizations: 1-Draw Instanced Debris Pool, Baked ContactShadows, Reactive SoundEngine
      assert.ok(
        rigE.destruction._debrisInst instanceof THREE.InstancedMesh,
        'Debris pool MUST use a single InstancedMesh draw call'
      );
      rigE.destruction.update(DT, ctrlE);
      const activeDebris = rigE.destruction.getActiveDebrisCount();
      assert.ok(
        activeDebris > 0 && rigE.destruction._debrisInst.count === activeDebris,
        `Instanced debris pool MUST update active instance count after shatter (active=${activeDebris}, inst=${rigE.destruction._debrisInst.count})`
      );

      ctrlE.resetToSpawn(rigE.world.spawn);
      ctrlE.step(DT, IDLE);
      const contactShadows = new ContactShadows({ scene: rigE.scene });
      contactShadows.update({
        controller: ctrlE,
        crowds: crowdsE,
        destruction: rigE.destruction,
        raceSystem: null,
      });
      assert.ok(
        contactShadows.mesh instanceof THREE.InstancedMesh,
        'ContactShadows MUST batch all shadow discs into 1 InstancedMesh'
      );
      assert.ok(
        contactShadows.activeCount >= 5,
        `ContactShadows must populate baked shadow discs around player/pedestrians/props (got ${contactShadows.activeCount})`
      );
      contactShadows.dispose();

      const sound = new SoundEngine({ storage: { state: { settings: { soundMuted: false } } } });
      sound.updateWind(68, true, {
        focusFactor: 0.72,
        draftCharge: 0.85,
        isGrinding: true,
        isWallSliding: false,
        comboCount: 5,
      });
      sound.playRivalWhoosh(45, -0.65);
      sound.dispose();
    }

    // I. v6.0 QUALITY-OF-LIFE & FUN-FACTOR PACK AUDIT
    {
      // I1. Precision Landing Kinetic Roll (buffers Slide right before touchdown; 0ms coyote time untouched!)
      let perfectLanded = false;
      busE.on('player:perfectLanding', () => (perfectLanded = true));
      ctrlE.teleportTo({ x: 23, y: 12.0, z: 10, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.isGrounded = false;
      ctrlE.vel.z = -32;
      ctrlE.vel.y = -20;
      ctrlE.overdrive = 20;
      let landTick = 0;
      for (let i = 0; i < 45 && !perfectLanded; i++) {
        // Press Slide just before hitting street y=0
        const nearGround = ctrlE.pos.y < 1.8 && ctrlE.vel.y < -12;
        ctrlE.step(DT, {
          ...IDLE,
          moveY: 1,
          slideHeld: nearGround,
          slideJustPressed: nearGround && landTick === 0,
        });
        if (nearGround) landTick++;
      }
      assert.equal(perfectLanded, true, 'Tapping Slide right before high drop MUST trigger Precision Landing Kinetic Roll');
      assert.ok(ctrlE.horizontalSpeed >= 46, `Precision Landing must boost speed >= 46 m/s (got ${ctrlE.horizontalSpeed.toFixed(1)})`);
      assert.ok(ctrlE.overdrive >= 35, 'Precision Landing must grant bonus Overdrive');

      // I2. High-Speed Wall Skim Near-Miss Bonus
      let wallSkimmed = false;
      busE.on('player:wallSkim', () => (wallSkimmed = true));
      physE.addBox({ minX: 700, maxX: 716, minY: 0, maxY: 45, minZ: 680, maxZ: 740, tag: 'building', wallRunnable: true });
      physE.addBox({ minX: 690, maxX: 700, minY: -2, maxY: 0, minZ: 680, maxZ: 740, tag: 'ground' });
      ctrlE.teleportTo({ x: 698.5, y: 0.02, z: 732, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.step(DT, IDLE);
      ctrlE.vel.z = -52;
      ctrlE.overdrive = 30;
      for (let i = 0; i < 12 && !wallSkimmed; i++) {
        ctrlE.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
      }
      assert.equal(wallSkimmed, true, 'Sprinting past a skyscraper wall at >=42 m/s MUST trigger WALL SKIM near-miss bonus');

      // I3. Grindable Rooftop Sky-Cables & Spontaneous 4-Ring Kinetic Chains
      const skyCables = physE.rails.filter((r) => r.tag === 'rooftop_cable');
      assert.ok(skyCables.length >= 4, `Metropolis chunks MUST generate grindable rooftop_cable rails (found ${skyCables.length})`);
      const chainId = worldE.spawnRingChain({ x: 0, y: 8, z: -20 }, Math.PI);
      assert.ok(chainId, 'Passing a world speed ring MUST spawn a 4-ring Spontaneous Kinetic Chain');
      assert.equal(worldE._activeRingChain.rings.length, 4, 'Spontaneous Kinetic Chain MUST create 4 aerial rings');
      const ringTriggerIds = worldE._activeRingChain.rings.map((r) => r.triggerId);
      let chainRes = null;
      for (const tid of ringTriggerIds) {
        chainRes = worldE.consumeChainRing(tid, chainId);
      }
      assert.ok(chainRes && chainRes.completed && chainRes.count === 4, 'Clearing all 4 chain rings MUST complete the Ring Chain Jackpot');

      // I4. Ranked Circuit Medals & Built-in Gold Pace Ghost
      const medalTimes = computeCircuitMedalTimes(1200);
      assert.equal(evaluateCircuitMedal(medalTimes.ZERO - 100, medalTimes)?.id, 'ZERO', 'Sub-ZERO time must earn ZERO ACE medal');
      assert.equal(evaluateCircuitMedal(medalTimes.GOLD - 100, medalTimes)?.id, 'GOLD', 'Sub-GOLD time must earn GOLD medal');
      assert.equal(evaluateCircuitMedal(medalTimes.SILVER - 100, medalTimes)?.id, 'SILVER', 'Sub-SILVER time must earn SILVER medal');
      assert.equal(evaluateCircuitMedal(medalTimes.BRONZE - 100, medalTimes)?.id, 'BRONZE', 'Sub-BRONZE time must earn BRONZE medal');
      assert.equal(evaluateCircuitMedal(medalTimes.BRONZE + 5000, medalTimes), null, 'Over-BRONZE time must earn no medal');

      const mockStorage = { state: { ghost: null }, getGhost() { return null; }, saveGhost() {} };
      const replay = new ReplaySystem({ storage: mockStorage });
      replay.configurePaceGhost(
        'SOLAR-777',
        [worldE.spawn, ...worldE.checkpoints, worldE.finish],
        medalTimes.GOLD
      );
      replay.startRun('SOLAR-777', { usePaceFallback: true });
      assert.ok(replay.activeGhost?.isPaceGhost, 'Ranked mode with no saved PB ghost MUST auto-load built-in Gold Pace Ghost');
      const sampled = replay.sampleGhost(medalTimes.GOLD * 0.5);
      assert.ok(sampled && Number.isFinite(sampled.x), 'Gold Pace Ghost MUST sample smooth interpolated 3D position');

      // I5. Free-Roam Rogue Speedster Boss Encounters
      let rogueDefeatedEvt = false;
      busE.on('rogue:takedown', () => (rogueDefeatedEvt = true));
      const rogueSys = new RogueSpeedsterSystem({ eventBus: busE });
      const rogue = rogueSys.spawnNear(ctrlE);
      assert.ok(rogue && rogue.name, 'RogueSpeedsterSystem.spawnNear MUST spawn a named crimson rival');
      // Place player right beside Rogue with active Phase Dash -> MUST execute Takedown!
      ctrlE.pos.x = rogue.pos.x;
      ctrlE.pos.y = rogue.pos.y;
      ctrlE.pos.z = rogue.pos.z + 4.0;
      ctrlE.phaseTimer = 0.25;
      ctrlE.overdrive = 15;
      rogueSys.step(DT, ctrlE, physE, { enabled: true, actJustPressed: false });
      assert.equal(rogueDefeatedEvt, true, 'Phase Dashing through a Free-Roam Rogue Speedster MUST execute a takedown');
      assert.equal(rogueSys.stats.defeated, 1, 'Rogue takedown must increment defeated counter');
      assert.equal(ctrlE.overdrive, 100, 'Rogue takedown must refill Overdrive to 100%');
    }

    // J. v7.0 NEXT-WAVE QOL & FUN-FACTOR PACK AUDIT
    {
      // J1. Kinetic Style Ranks (D -> C -> B -> A -> S -> ZERO) & unique-move multiplier
      ctrlE.bankFlowScore();
      const moves = [
        'SPEED VAULT',
        'WALL-RUN',
        'CABLE GRIND',
        'PERFECT LANDING',
        'PHASE DASH',
        'WALL SKIM',
        'CORNER DRIFT BOOST',
        'RAIL TRANSFER',
        'UPDRAFT LAUNCH',
        'RING CHAIN',
        'HYDRO-RUN',
        'SKY LAUNCH',
      ];
      for (const m of moves) ctrlE.bumpCombo(m, 100);
      const rank = ctrlE.getStyleRank();
      assert.equal(rank.rank, 'ZERO', `12+ combo with 5+ unique moves MUST achieve ZERO style rank (got ${rank.rank})`);
      assert.ok(rank.regenBonus >= 0.3, 'ZERO style rank must grant Overdrive regen bonus');
      ctrlE.bankFlowScore();

      // J2. Stationary Pivot-Turn (A/D) & Quick-180° Flick (S)
      ctrlE.teleportTo({ x: 4, y: 0.02, z: 10, yaw: Math.PI }, true);
      ctrlE.step(DT, IDLE);
      const yawBeforePivot = ctrlE.yaw;
      for (let i = 0; i < 10; i++) ctrlE.step(DT, { ...IDLE, moveX: 1 });
      assert.ok(Math.abs(ctrlE.yaw - yawBeforePivot) > 0.4, 'Holding D while stationary MUST smoothly pivot runner yaw');
      ctrlE.vel.x = 0;
      ctrlE.vel.z = 0;
      ctrlE.horizontalSpeed = 0;
      const yawBefore180 = ctrlE.yaw;
      ctrlE.step(DT, { ...IDLE, moveY: -1 });
      const firstTickTurn = Math.abs(ctrlE.yaw - yawBefore180);
      assert.ok(firstTickTurn < 0.45, `Stationary 180° Quick-Turn MUST rotate smoothly, not snap in 1 frame (firstTick=${firstTickTurn.toFixed(2)} rad)`);
      for (let i = 0; i < 16; i++) ctrlE.step(DT, IDLE);
      let turned180 = ctrlE.yaw - yawBefore180;
      while (turned180 > Math.PI) turned180 -= Math.PI * 2;
      while (turned180 < -Math.PI) turned180 += Math.PI * 2;
      assert.ok(Math.abs(turned180) > 2.8, `Tapping S while stationary MUST smoothly complete 180° Quick-Turn (got ${Math.abs(turned180).toFixed(2)} rad)`);

      // J3. Kinetic Corner Drift Boost
      let cornerBoosted = false;
      busE.on('player:cornerBoost', () => (cornerBoosted = true));
      ctrlE.teleportTo({ x: 23, y: 0.02, z: 10, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.step(DT, IDLE);
      ctrlE.vel.z = -44;
      ctrlE.horizontalSpeed = 44;
      for (let i = 0; i < 14 && !cornerBoosted; i++) {
        ctrlE.step(DT, { ...IDLE, moveX: 1, moveY: 0.3, slideHeld: true, boostHeld: true });
      }
      assert.equal(cornerBoosted, true, 'Hard corner carve during high-speed ground slide MUST trigger CORNER DRIFT BOOST');

      // J4. Rail-Switch Transfer ("Trick Transfer")
      let railTransferred = false;
      busE.on('player:railTransfer', () => (railTransferred = true));
      const rA = physE.addRail({
        points: [{ x: 800, y: 4, z: 800 }, { x: 800, y: 4, z: 770 }],
        radius: 0.9,
        tag: 'street_rail',
      });
      const rB = physE.addRail({
        points: [{ x: 804, y: 4, z: 775 }, { x: 804, y: 4, z: 745 }],
        radius: 0.9,
        tag: 'street_rail',
      });
      ctrlE.teleportTo({ x: 804, y: 4.2, z: 770, yaw: Math.PI }, true);
      ctrlE.isGrounded = false;
      ctrlE.vel.z = -28;
      ctrlE.vel.y = -1;
      ctrlE._lastRailId = rA.id;
      ctrlE._railTransferWindow = 1.2;
      ctrlE._railCooldown = 0;
      ctrlE.step(DT, { ...IDLE, moveY: 1 });
      assert.equal(railTransferred, true, 'Landing on a different rail within 1.45s of exiting a rail MUST trigger RAIL TRANSFER');

      // J5. Wind-Tunnel Updraft Vents & 3 Iconic Speed Trap Gates
      const updrafts = physE.triggers.filter((t) => t.type === 'updraft');
      assert.ok(updrafts.length >= 1, `World MUST spawn Wind-Tunnel Updraft Vents (found ${updrafts.length})`);
      let updraftFired = false;
      busE.on('trigger:updraft', () => (updraftFired = true));
      const u = updrafts[0];
      ctrlE.teleportTo({ x: u.x, y: u.y, z: u.z, yaw: Math.PI }, true);
      ctrlE.step(DT, IDLE);
      assert.equal(updraftFired, true, 'Entering an Updraft Vent MUST emit trigger:updraft');
      assert.ok(ctrlE.vel.y >= 34, `Updraft Vent MUST launch runner strongly upward (got vel.y=${ctrlE.vel.y.toFixed(1)})`);

      const traps = physE.triggers.filter((t) => t.type === 'speedTrap');
      assert.equal(traps.length, 3, `World MUST place 3 iconic Speed Trap Gates (found ${traps.length})`);
      let trapKmh = 0;
      busE.on('trigger:speedTrap', ({ kmh }) => (trapKmh = kmh));
      const tr = traps[0];
      ctrlE.teleportTo({ x: tr.x, y: tr.y, z: tr.z, yaw: Math.PI }, true);
      ctrlE.vel.z = -65;
      ctrlE.step(DT, IDLE);
      assert.ok(trapKmh >= 200, `Blasting through a Speed Trap Gate at 65 m/s MUST flash >= 200 KM/H (got ${trapKmh})`);

      // J6. Rogue 3D Slipstream Ribbon Trail & 14.5m LOCK-ON range
      const rogueSys2 = new RogueSpeedsterSystem({ eventBus: busE });
      const rg2 = rogueSys2.spawnNear(ctrlE);
      for (let i = 0; i < 12; i++) rogueSys2.step(DT, ctrlE, physE, { enabled: true, actJustPressed: false });
      assert.ok(rg2.trail.length >= 3, `Rogue Speedster MUST record 3D slipstream ribbon trail points (got ${rg2.trail.length})`);
      ctrlE.pos.x = rg2.pos.x;
      ctrlE.pos.y = rg2.pos.y;
      ctrlE.pos.z = rg2.pos.z + 12.0;
      rogueSys2.step(DT, ctrlE, physE, { enabled: true, actJustPressed: false });
      assert.equal(rg2.lockOn, true, 'Being within 14.5m of Rogue Speedster MUST engage LOCK-ON');
    }

    // K. KUBO VOXEL STUDIO GREEDY-MESHED ASSETS AUDIT (ALL 11 ASSETS!)
    {
      const kuboKeys = [
        'cyber-cruiser',
        'kinetic-crate',
        'cyber-barrier',
        'metro-van',
        'holo-kiosk',
        'plasma-pylon',
        'cyber-tree',
        'cyber-pedestrian',
        'dispatch-drone',
        'cyber-lamp',
        'rooftop-hvac',
      ];
      for (const k of kuboKeys) {
        const parts = buildKuboModelGeometries(k, {
          splitGlass: k === 'holo-kiosk',
          paintOrigIndices: k === 'cyber-cruiser' || k === 'cyber-pedestrian' ? [1, 2] : k === 'dispatch-drone' ? [1] : null,
        });
        let tris = 0;
        for (const geo of Object.values(parts)) {
          if (geo) tris += geo.index.count / 3;
        }
        assert.ok(tris >= 80 && tris <= 1200, `KUBO asset "${k}" greedy-meshed tris must stay crisp & bounded (80..1200), got ${tris}`);
        assert.ok(parts.emissive !== null, `KUBO asset "${k}" must include glowing emissive accent geometry`);
      }
      const cruiser = buildKuboModelGeometries('cyber-cruiser', { paintOrigIndices: [1, 2] });
      assert.ok(cruiser.paint && cruiser.opaque && cruiser.emissive, 'cyber-cruiser must split paint, trim/glass, and emissive parts');
    }

    // L. v10.0 PARKOUR FLOW, ORBS, SIPHON, CROUCH-CHARGE, AIR TRICKS & COLLAPSE CHASE AUDIT
    {
      // L1. Crouch-Charge Lightning Launch (Hold E + Shift from standstill -> release launches > 60 m/s!)
      let chargeLaunched = false;
      busE.on('player:chargeLaunch', () => (chargeLaunched = true));
      ctrlE.teleportTo({ x: 0, y: 0.05, z: 10, yaw: Math.PI }, true);
      ctrlE.cameraYaw = 0;
      ctrlE.hitStopTimer = 0;
      for (let i = 0; i < 30 && !ctrlE.isGrounded; i++) ctrlE.step(DT, IDLE);
      assert.equal(ctrlE.isGrounded, true, 'Runner must be grounded before Crouch-Charge test');
      for (let i = 0; i < 54; i++) ctrlE.step(DT, { ...IDLE, slideHeld: true, boostHeld: true });
      assert.equal(ctrlE.isChargingLaunch, true, 'Holding E+Shift while stationary MUST enter Crouch-Charge stance');
      assert.ok(ctrlE.launchCharge >= 0.9, `Expected near-full launch charge after 0.9s (got ${ctrlE.launchCharge.toFixed(2)})`);
      ctrlE.step(DT, { ...IDLE, slideHeld: false, boostHeld: false });
      assert.equal(chargeLaunched, true, 'Releasing Crouch-Charge MUST emit player:chargeLaunch');
      assert.ok(ctrlE.horizontalSpeed >= 60, `Full Crouch-Charge launch MUST blast >= 60 m/s (got ${ctrlE.horizontalSpeed.toFixed(1)})`);

      // L2. Mid-Air Expressive Tricks (F while airborne — ZERO air-steering velocity change!)
      let airTricked = false;
      busE.on('player:airTrick', () => (airTricked = true));
      ctrlE.teleportTo({ x: 0, y: 80, z: 0, yaw: Math.PI }, true);
      ctrlE.isGrounded = false;
      ctrlE.vel.x = 0;
      ctrlE.vel.y = 4;
      ctrlE.vel.z = -44;
      for (let i = 0; i < 12; i++) ctrlE.step(DT, IDLE);
      const vxBefore = ctrlE.vel.x;
      ctrlE.step(DT, { ...IDLE, actJustPressed: true, moveX: 1 });
      assert.equal(airTricked, true, 'Pressing F while airborne MUST trigger Mid-Air Expressive Trick');
      assert.ok(ctrlE.airTrickType >= 1, 'airTrickType must be active during mid-air trick animation');
      assert.ok(Math.abs(ctrlE.vel.x - vxBefore) < 0.05, 'Mid-Air Trick MUST keep ballistic jump trajectory (zero air-steering!)');

      // L3. Neon Speed-Orb Collection & Architecture Siphoning
      assert.ok(worldE.speedOrbs.length > 0, 'World MUST spawn Neon Speed-Orb chains');
      assert.ok(worldE.siphonNodes.length > 0, 'World MUST register KUBO streetlamp Overdrive Siphon nodes');
      const orb0 = worldE.speedOrbs[0];
      const collected = worldE.collectSpeedOrbs(orb0.x, orb0.y - 1.0, orb0.z, DT);
      assert.ok(collected.length >= 1, 'Passing through a Neon Speed-Orb MUST collect it');
      ctrlE.overdrive = 40;
      ctrlE.applySpeedOrb(collected[0]);
      assert.ok(ctrlE.overdrive >= 50, 'Collecting a Neon Speed-Orb MUST refill Overdrive');
      const sNode = worldE.siphonNodes[0];
      const foundNode = worldE.sampleSiphonNode(sNode.x + 2, 0.6, sNode.z, DT);
      assert.ok(foundNode, 'Running near a glowing KUBO streetlamp MUST sample a Siphon Conduit');
      ctrlE.applySiphonPulse(foundNode);
      assert.ok(ctrlE.siphonGlowTimer > 0, 'Siphoning a streetlamp MUST activate suit siphon glow');

      // L4. Collapse Chase System ("Outrun the Collapse")
      const collapseSys = new CollapseChaseSystem({ eventBus: busE });
      let collapseCaught = false;
      busE.on('collapse:caught', () => (collapseCaught = true));
      collapseSys.reset({ active: true, startZ: 10 });
      ctrlE.teleportTo({ x: 0, y: 0.6, z: 10, yaw: Math.PI }, true);
      ctrlE.vel.z = -12;
      ctrlE.horizontalSpeed = 12;
      for (let i = 0; i < 400 && !collapseCaught; i++) {
        ctrlE.pos.z -= 8 * DT; // slow runner gets overtaken by 34+ m/s Collapse Wall!
        collapseSys.step(DT, ctrlE);
      }
      assert.equal(collapseCaught, true, 'Collapse Storm Wall MUST overtake and catch a slow runner');
      assert.ok(collapseSys.distanceMeters > 0, 'Collapse Chase MUST track distance survived');
    }

    // M. v11.0 Game-Dev CLI Pipeline Verification: 16 KUBO Assets, Quantized KUBO VRAM, Speed Gates & SkyTransit!
    {
      const kuboKeys = Object.keys(KUBO_VOXEL_ASSETS);
      assert.equal(kuboKeys.length, 16, `Expected 16 compiled KUBO voxel assets, found ${kuboKeys.length}`);
      const pass3Keys = ['jump-pad', 'speed-gate', 'holo-billboard', 'cyber-monorail', 'sky-chopper'];
      for (const k of pass3Keys) {
        const g = buildKuboModelGeometries(k, { targetW: 4, targetH: 4, targetD: 4, centerY: false, splitGlass: true });
        assert.ok(g.opaque && g.opaque.index.count > 0, `KUBO Pass 3 asset ${k} MUST produce opaque greedy geometry`);
        assert.ok(g.emissive && g.emissive.index.count > 0, `KUBO Pass 3 asset ${k} MUST produce emissive neon accents`);
        assert.ok(
          g.opaque.getAttribute('normal').array instanceof Int8Array,
          `KUBO asset ${k} normals MUST be quantized to Int8Array`
        );
        assert.ok(
          g.opaque.getAttribute('color').array instanceof Uint8Array,
          `KUBO asset ${k} vertex colors MUST be quantized to Uint8Array`
        );
      }
      const kuboVram = getKuboVramStats();
      assert.ok(
        kuboVram.savingsPct >= 40,
        `Quantized KUBO mesher MUST achieve >= 40% VRAM reduction (got ${kuboVram.savingsPct}%)`
      );

      // Verify Overdrive Speed Gate trigger on launch boulevard (x=0, z=-34)
      const gateTrigger = rigE.physics.triggers.find((t) => t.type === 'boost' && t.data?.isGate);
      assert.ok(gateTrigger, 'Chunk (0,0) launch boulevard MUST contain a sculpted KUBO Overdrive Speed Gate trigger');
      let gateFired = false;
      busE.on('trigger:boostPad', ({ isGate }) => {
        if (isGate) gateFired = true;
      });
      ctrlE.teleportTo({ x: gateTrigger.x, y: 0.6, z: gateTrigger.z, yaw: Math.PI }, true);
      ctrlE.step(DT, IDLE);
      assert.equal(gateFired, true, 'Passing through a KUBO Overdrive Speed Gate MUST emit isGate boost event');

      // Verify SkyTransitSystem: Elevated Cyber-Monorail roof-vault + Patrol Hover-Chopper roof-vault!
      const skySys = new SkyTransitSystem({ scene: rigE.scene, eventBus: busE });
      skySys.resetAround(0, 0);
      let railVaulted = false;
      let chopperVaulted = false;
      busE.on('sky:monorailVault', () => (railVaulted = true));
      busE.on('sky:chopperVault', () => (chopperVaulted = true));

      const tr0 = skySys.trains[0];
      const railX = tr0.axis === 'z' ? tr0.laneCoord : tr0.headPos;
      const railZ = tr0.axis === 'z' ? tr0.headPos : tr0.laneCoord;
      ctrlE.teleportTo({ x: railX, y: tr0.y + 3.6, z: railZ, yaw: Math.PI }, true);
      ctrlE.vel.y = -2;
      skySys.update(DT, DT, ctrlE, false);
      assert.equal(railVaulted, true, 'Landing on top of a KUBO Cyber-Monorail car MUST trigger MONORAIL VAULT');
      assert.ok(ctrlE.vel.y >= 19, `Monorail vault MUST launch runner upward (vel.y=${ctrlE.vel.y})`);

      const ch0 = skySys.choppers[0];
      ctrlE.teleportTo({ x: ch0.x, y: ch0.y + 2.9, z: ch0.z, yaw: Math.PI }, true);
      ctrlE.vel.y = -1;
      skySys.update(DT, DT, ctrlE, true);
      assert.equal(chopperVaulted, true, 'Landing on top of a Patrol Hover-Chopper MUST trigger CHOPPER VAULT');
      assert.ok(ctrlE.vel.y >= 26, `Chopper vault MUST launch runner skyward (vel.y=${ctrlE.vel.y})`);

      skySys.dispose();
    }

    // N. Controller Sharp-Turn Smoothness, 135°/180° Hairpins, D->W Zero-Pullback & Corner Wall-Snatch Regression!
    {
      const flatPhys = new PhysicsWorld();
      flatPhys.addBox({ minX: -1000, maxX: 1000, minY: -2, maxY: 0, minZ: -1000, maxZ: 1000, tag: 'ground', wallRunnable: false });
      const flatBus = new EventBus();
      const flatCfg = createDefaultSimConfig();
      flatCfg.infiniteOverdrive = true;
      const c = new SpeedsterController({ physics: flatPhys, eventBus: flatBus, simConfig: flatCfg });
      const wrapPi = (a) => {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
      };

      // N1. D -> W Zero Backward Yank & C1 Angular Jerk Bound
      c.resetToSpawn({ x: 0, y: 0.2, z: 0, yaw: Math.PI });
      for (let i = 0; i < 80; i++) c.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
      for (let i = 0; i < 20; i++) c.step(DT, { ...IDLE, moveX: 1, boostHeld: true });
      const turnedHeading = Math.atan2(c.vel.x, c.vel.z);
      for (let i = 0; i < 25; i++) c.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
      const postWHeading = Math.atan2(c.vel.x, c.vel.z);
      const pullbackDeg = Math.abs((wrapPi(postWHeading - turnedHeading) * 180) / Math.PI);
      assert.ok(pullbackDeg < 5.0, `Switching D -> W after a sharp turn MUST NOT yank backward (got ${pullbackDeg.toFixed(1)}°)`);

      // N2. 135° S + D Hairpin MUST carve cleanly instead of straight-line braking lockout
      c.resetToSpawn({ x: 0, y: 0.2, z: 0, yaw: Math.PI });
      for (let i = 0; i < 80; i++) c.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
      const pre135 = Math.atan2(c.vel.x, c.vel.z);
      let brakeCount = 0;
      for (let i = 0; i < 40; i++) {
        c.step(DT, { ...IDLE, moveX: Math.SQRT1_2, moveY: -Math.SQRT1_2, boostHeld: true });
        if (c._isBraking) brakeCount++;
      }
      const turned135Deg = Math.abs((wrapPi(Math.atan2(c.vel.x, c.vel.z) - pre135) * 180) / Math.PI);
      assert.equal(brakeCount, 0, '135° S+D hairpin MUST NOT lock into straight-line braking');
      assert.ok(turned135Deg >= 115, `135° S+D hairpin MUST carve decisively (turned ${turned135Deg.toFixed(1)}°)`);

      // N3. Pure 180° S Reversal MUST complete without braking-threshold oscillation
      c.resetToSpawn({ x: 0, y: 0.2, z: 0, yaw: Math.PI });
      for (let i = 0; i < 80; i++) c.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
      const pre180 = Math.atan2(c.vel.x, c.vel.z);
      let completed180 = false;
      for (let i = 0; i < 90; i++) {
        c.step(DT, { ...IDLE, moveY: -1, boostHeld: true });
        if (Math.abs(wrapPi(Math.atan2(c.vel.x, c.vel.z) - pre180)) > Math.PI * 0.85) {
          completed180 = true;
          break;
        }
      }
      assert.equal(completed180, true, 'Pure S reversal MUST brake cleanly and complete a 180° turnaround within 1.5s');

      // N4. Street Corner Turn Past Building Wall MUST NOT accidentally snatch into 90° Wall-Climb
      flatPhys.addBox({ minX: 4, maxX: 24, minY: 0, maxY: 40, minZ: -40, maxZ: 0, tag: 'wall', wallRunnable: true });
      c.resetToSpawn({ x: 2.4, y: 0.2, z: -10, yaw: Math.PI });
      c.vel.x = 0;
      c.vel.z = -45;
      c.horizontalSpeed = 45;
      c.isGrounded = true;
      let cornerSnatches = 0;
      for (let i = 0; i < 35; i++) {
        const turnIn = c.pos.z < -34 ? Math.SQRT1_2 : 0;
        const fwd = c.pos.z < -34 ? Math.SQRT1_2 : 1;
        c.step(DT, { ...IDLE, moveX: turnIn, moveY: fwd, boostHeld: true });
        if (c.isWallClimbing) cornerSnatches++;
      }
      assert.equal(cornerSnatches, 0, 'Turning right around a street corner beside a building MUST NOT snatch into 90° wall-climb');
    }

    disposeRig(rigE);
  }

  const vramSavings = Math.round(
    (1 - world.activeQuantizedBytes / Math.max(1, world.activeUnquantizedBytes)) * 100
  );
  const kuboVram = getKuboVramStats();
  console.log(
    `AUDIT PASSED [v11.0 GAME-DEV CLI PIPELINE · 16 KUBO ASSETS · SKY TRANSIT]: Fast 3x3 boot + 5x5 determinism verified, ${totalBoxesTested} solid boxes, ${totalRampsTested} 3D ramps, ${totalPropsTested} intact props (0 walkthroughs, 0 Z-fighting), 16 Quantized KUBO Assets (-${kuboVram.savingsPct}% KUBO VRAM), Chunk Trim-Sheet (-${vramSavings}% VRAM), ${world.skylineImpostors.activeCount} LOD2 Impostors, Overdrive Speed Gates, Cyber-Monorail & Hover-Chopper Vaults, ${Math.round(peakSpeed * 3.6)} km/h Hyper velocity, streamed ${distTraveled.toFixed(0)}m (+${world.totalChunksGenerated}/-${world.totalChunksUnloaded}, active=${world.loadedChunks.size}), perf=${msPerTick.toFixed(4)} ms/tick!`
  );

  disposeRig(rig);
}
