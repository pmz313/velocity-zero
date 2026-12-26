import assert from 'node:assert/strict';
import * as THREE from 'three';
import { EventBus } from '../src/core/EventBus.js';
import { PhysicsWorld } from '../src/sim/PhysicsWorld.js';
import { SpeedsterController, createDefaultSimConfig } from '../src/sim/SpeedsterController.js';
import { VoxelCityWorld } from '../src/world/VoxelCityFramework.js';
import { DestructionSystem } from '../src/world/DestructionSystem.js';
import { CrowdAndDispatchSystem } from '../src/world/CrowdAndDispatchSystem.js';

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

function createTestRig(seed = 'SOLAR-777') {
  const scene = new THREE.Scene();
  const bus = new EventBus();
  const physics = new PhysicsWorld();
  const cfg = createDefaultSimConfig();
  const destruction = new DestructionSystem({ scene, physics, eventBus: bus });
  const crowds = new CrowdAndDispatchSystem({ scene, eventBus: bus, simConfig: cfg });
  const world = new VoxelCityWorld({ scene, physics, destruction, crowds });
  const summary = world.initWorld(seed);
  const ctrl = new SpeedsterController({ physics, eventBus: bus, simConfig: cfg });
  ctrl.resetToSpawn(world.spawn);
  return { scene, bus, physics, cfg, destruction, crowds, world, summary, ctrl };
}

function disposeRig(rig) {
  rig.world.dispose();
  rig.destruction.dispose();
  rig.crowds.dispose();
}

// 1. SEED DETERMINISM AUDIT
{
  const rigA1 = createTestRig('SOLAR-777');
  const hashA1 = rigA1.physics.solids.map((b) => `${b.minX},${b.maxY},${b.minZ}`).join('|');
  const voxelsA1 = rigA1.world.activeVoxelCount;
  const chunksA1 = rigA1.world.loadedChunks.size;
  disposeRig(rigA1);

  const rigA2 = createTestRig('SOLAR-777');
  const hashA2 = rigA2.physics.solids.map((b) => `${b.minX},${b.maxY},${b.minZ}`).join('|');
  assert.equal(rigA2.world.loadedChunks.size, 25, 'Initial 5x5 preload MUST load exactly 25 chunks');
  assert.equal(rigA2.world.activeVoxelCount, voxelsA1, 'Same seed MUST produce identical voxel count');
  assert.equal(hashA2, hashA1, 'Same seed MUST produce bit-for-bit identical solid geometry');
  assert.ok(voxelsA1 >= 1500, `Initial 5x5 Metropolis window must be voxel-dense (>= 1500), got ${voxelsA1}`);
  disposeRig(rigA2);

  const rigB = createTestRig('APEX-404');
  const hashB = rigB.physics.solids.map((b) => `${b.minX},${b.maxY},${b.minZ}`).join('|');
  assert.notEqual(hashB, hashA1, 'Different seed MUST generate a distinct city layout');
  disposeRig(rigB);
}

// 2. ZERO-WALKTHROUGH COLLIDER AUDIT ACROSS ALL LOADED CHUNKS (BOXES, 3D RAMPS, TIER 2/3 PROPS)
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

  for (const item of world.solidAuditManifest) {
    if (item.kind === 'box') {
      const h = item.maxY - item.minY;
      if (item.maxY <= 0.1 || h < 1.5) continue;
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

      ctrl.teleportTo({ x: midX, y: item.baseY + 0.02, z: item.maxZ + 1.5, yaw: Math.PI }, true);
      ctrl.cameraYaw = 0;
      let maxYReached = item.baseY;
      for (let t = 0; t < 50; t++) {
        ctrl.step(DT, { ...IDLE, moveY: 1 });
        if (ctrl.pos.y > maxYReached) maxYReached = ctrl.pos.y;
      }
      assert.ok(
        maxYReached > item.baseY + (item.topY - item.baseY) * 0.6,
        `Failed to climb ramp ${item.name}: maxYReached=${maxYReached.toFixed(2)}`
      );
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

// 3. 90° WALL-CLIMB, MULTI-TIER SETBACK CHAINING, HYPER VELOCITY & INFINITE CHUNK STREAMING BENCHMARK
{
  const rig = createTestRig('SOLAR-777');
  const { bus, physics, cfg, destruction, crowds, world, ctrl } = rig;

  let climbed = false;
  let crestCount = 0;
  let climbEntrySpeed = 0;
  let crestCarrySpeed = 0;
  bus.on('player:wallClimbStart', () => {
    climbed = true;
    climbEntrySpeed = ctrl.wallClimbSpeed;
  });
  bus.on('player:rooftopCrest', ({ speed }) => {
    crestCount++;
    crestCarrySpeed = speed;
  });

  // Test A: Oblique approach into Central Solar Obelisk -> momentum + cameraYaw sync + rooftop crest
  ctrl.teleportTo({ x: 0, y: 0.5, z: 6, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0.25;
  ctrl.vel.z = -48;
  let peakY = 0;
  for (let i = 0; i < 95; i++) {
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    if (ctrl.pos.y > peakY) peakY = ctrl.pos.y;
  }
  assert.equal(climbed, true, 'Sprinting into 90° Solar Obelisk MUST engage vertical wall-climbing');
  assert.ok(climbEntrySpeed >= 48 * 0.98, `Wall entry must preserve momentum (${climbEntrySpeed.toFixed(1)} vs 48)`);
  assert.ok(crestCount >= 1, 'Climbing the 24.4m Obelisk MUST crest cleanly onto the roof');
  assert.ok(crestCarrySpeed >= 48, `Rooftop crest must carry full momentum, got ${crestCarrySpeed.toFixed(1)} m/s`);
  assert.ok(Math.abs(ctrl.cameraYaw) < 0.05, `cameraYaw must align to wall direction (0 rad), got ${ctrl.cameraYaw.toFixed(3)}`);
  assert.ok(peakY >= 24.2, `Expected runner to reach obelisk roof >= 24.2m, reached ${peakY.toFixed(2)}m`);

  // Test B: Multi-tier setback skyscraper chaining (Street -> Tier 1 -> Crest -> Tier 2 -> Crest)
  const tieredTower = physics.solids.find((b) => b.tag === 'roof' && b.maxY >= 52 && b.minY >= 20);
  assert.ok(tieredTower, 'Metropolis must contain multi-tier setback skyscrapers');
  const cx = (tieredTower.minX + tieredTower.maxX) * 0.5;
  const cz = (tieredTower.minZ + tieredTower.maxZ) * 0.5;
  const basePodium = physics.solids.find(
    (b) =>
      b.tag === 'roof' &&
      b.minY < 2 &&
      b.maxY === tieredTower.minY &&
      cx >= b.minX &&
      cx <= b.maxX &&
      cz >= b.minZ &&
      cz <= b.maxZ
  );
  assert.ok(basePodium, 'Setback tower must have matching base podium');
  ctrl.teleportTo({ x: cx, y: 0.4, z: basePodium.maxZ + 6, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  cfg.infiniteOverdrive = true;
  const crestsBefore = crestCount;
  let chainPeakY = 0;
  for (let i = 0; i < 190; i++) {
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    if (ctrl.pos.y > chainPeakY) chainPeakY = ctrl.pos.y;
  }
  assert.ok(
    crestCount >= crestsBefore + 2 && chainPeakY >= tieredTower.maxY - 0.2,
    `Multi-tier setback chaining must crest >= 2 tiers (got +${crestCount - crestsBefore}, peakY=${chainPeakY.toFixed(1)} vs ${tieredTower.maxY})`
  );

  // Test C: Hyper-Velocity + Minecraft-style Infinite Chunk Streaming across > 1,400m!
  ctrl.teleportTo({ x: -23, y: 0.2, z: 0, yaw: Math.PI }, true);
  ctrl.cameraYaw = 0;
  let peakSpeed = 0;
  let maxActiveChunks = 0;
  let maxSolids = 0;
  const initialSolids = physics.solids.length;
  const t0 = performance.now();

  // 1,500 ticks (~25s at ~85 m/s along an infinite boulevard, turning East halfway -> ~2,000m traveled!)
  for (let i = 0; i < 1500; i++) {
    if (i === 750) {
      // Turn East at an intersection avenue to stream across X chunks as well
      ctrl.cameraYaw = -Math.PI / 2;
    }
    destruction.checkShattersBeforeMove(ctrl);
    ctrl.step(DT, { ...IDLE, moveY: 1, boostHeld: true });
    world.updateStreaming(ctrl.pos.x, ctrl.pos.z, 2);
    destruction.update(DT, ctrl);
    crowds.update(DT, ctrl);

    if (ctrl.speed > peakSpeed) peakSpeed = ctrl.speed;
    if (world.loadedChunks.size > maxActiveChunks) maxActiveChunks = world.loadedChunks.size;
    if (physics.solids.length > maxSolids) maxSolids = physics.solids.length;
  }

  const elapsedMs = performance.now() - t0;
  const msPerTick = elapsedMs / 1500;
  const distTraveled = Math.hypot(ctrl.pos.x - -23, ctrl.pos.z);

  assert.ok(peakSpeed >= 78, `Expected Hyper velocity >= 78 m/s (280 km/h), got ${peakSpeed.toFixed(1)} m/s`);
  assert.ok(distTraveled >= 900, `Expected runner to travel >= 900m across infinite city, traveled ${distTraveled.toFixed(0)}m`);
  assert.ok(
    world.totalChunksGenerated >= 65,
    `Infinite streaming must continuously generate new chunks (>= 65), got ${world.totalChunksGenerated}`
  );
  assert.ok(
    world.totalChunksUnloaded >= 35,
    `Infinite streaming must continuously unload distant chunks (>= 35), got ${world.totalChunksUnloaded}`
  );
  assert.ok(
    maxActiveChunks <= 49,
    `Active loaded chunk window must stay bounded (<= 49), peaked at ${maxActiveChunks}`
  );
  assert.ok(
    physics.solids.length <= initialSolids * 2.2,
    `Collider count must stay bounded without memory leak (${physics.solids.length} vs initial ${initialSolids})`
  );
  assert.ok(
    crowds.pedestrians.length <= 64,
    `Batched pedestrian pool must stay capped at <= 64, got ${crowds.pedestrians.length}`
  );
  assert.ok(msPerTick < 1.0, `Infinite streaming + sim tick too slow: ${msPerTick.toFixed(4)} ms/tick (budget < 1.0 ms)`);

  console.log(
    `AUDIT PASSED [v4.0 INFINITE]: Seed determinism verified, ${totalBoxesTested} solid boxes, ${totalRampsTested} 3D ramps, ${totalPropsTested} intact props (0 walkthroughs), 90° wall-climb + setback chaining (${chainPeakY.toFixed(1)}m), ${Math.round(peakSpeed * 3.6)} km/h Hyper velocity, streamed ${distTraveled.toFixed(0)}m (+${world.totalChunksGenerated} gen / -${world.totalChunksUnloaded} unload, active=${world.loadedChunks.size}, maxActive=${maxActiveChunks}, solids=${physics.solids.length}), perf=${msPerTick.toFixed(4)} ms/tick!`
  );

  disposeRig(rig);
}
