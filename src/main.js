import {
  ACESFilmicToneMapping,
  BufferGeometry,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { EventBus } from './core/EventBus.js';
import { StorageManager, MEDAL_TIERS, computeCircuitMedalTimes, evaluateCircuitMedal } from './core/Storage.js';
import { InputManager } from './core/InputManager.js';
import { DebugGizmos } from './core/DebugGizmos.js';
import { PhysicsWorld } from './sim/PhysicsWorld.js';
import { SpeedsterController, createDefaultSimConfig, VELOCITY_TIERS } from './sim/SpeedsterController.js';
import { ReplaySystem } from './sim/ReplaySystem.js';
import { RivalRaceSystem } from './sim/RivalRaceSystem.js';
import { RogueSpeedsterSystem } from './sim/RogueSpeedsterSystem.js';
import { CollapseChaseSystem } from './sim/CollapseChaseSystem.js';
import { VoxelCityWorld } from './world/VoxelCityFramework.js';
import { createProceduralEnvMap } from './world/ProceduralTextures.js';
import { AvatarRig, TIER_COLORS } from './world/AvatarRig.js';
import { RivalVisuals } from './world/RivalVisuals.js';
import { ContactShadows } from './world/ContactShadows.js';
import { DestructionSystem } from './world/DestructionSystem.js';
import { CrowdAndDispatchSystem } from './world/CrowdAndDispatchSystem.js';
import { CityTrafficSystem } from './world/CityTrafficSystem.js';
import { SkyTransitSystem } from './world/SkyTransitSystem.js';
import { getKuboVramStats } from './world/KuboVoxelMesher.js';
import { VfxPool, WEATHER_PRESETS } from './vfx/VfxPool.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { HudController, formatTimeMs } from './ui/HudController.js';
import { MiniMapRenderer } from './ui/MiniMapRenderer.js';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const MAX_SUBSTEPS = 5;

class GameApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.speedLinesCanvas = document.getElementById('speedlines-canvas');
    this.speedBlurOverlay = document.getElementById('speed-blur-overlay');
    this.viewportShell = document.getElementById('viewport-shell');

    this.eventBus = new EventBus();
    this.storage = new StorageManager();
    this.simConfig = createDefaultSimConfig();

    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = SRGBColorSpace;

    this.scene = new Scene();
    const envMap = createProceduralEnvMap(this.renderer);
    if (envMap) {
      this.scene.environment = envMap;
      this.scene.environmentIntensity = 0.62;
    }
    this.camera = new PerspectiveCamera(68, window.innerWidth / Math.max(1, window.innerHeight), 0.15, 1300);

    this.physics = new PhysicsWorld();
    this.controller = new SpeedsterController({
      physics: this.physics,
      eventBus: this.eventBus,
      simConfig: this.simConfig,
    });
    this.replay = new ReplaySystem({ storage: this.storage });
    this.raceSystem = new RivalRaceSystem({ eventBus: this.eventBus });
    this.rogueSystem = new RogueSpeedsterSystem({ eventBus: this.eventBus });
    this.collapseSystem = new CollapseChaseSystem({ eventBus: this.eventBus });
    this.windowFocused = true;
    this._idleRenderAccum = 0;
    this.circuitMedalTimes = null;
    this.sound = new SoundEngine({ storage: this.storage });
    this.vfx = new VfxPool({
      scene: this.scene,
      speedLinesCanvas: this.speedLinesCanvas,
      speedBlurOverlay: this.speedBlurOverlay,
    });
    this.destruction = new DestructionSystem({
      scene: this.scene,
      physics: this.physics,
      eventBus: this.eventBus,
    });
    this.crowds = new CrowdAndDispatchSystem({
      scene: this.scene,
      eventBus: this.eventBus,
      simConfig: this.simConfig,
      destruction: this.destruction,
    });
    this.traffic = new CityTrafficSystem({
      scene: this.scene,
      eventBus: this.eventBus,
    });
    this.skyTransit = new SkyTransitSystem({
      scene: this.scene,
      eventBus: this.eventBus,
    });
    this.world = new VoxelCityWorld({
      scene: this.scene,
      physics: this.physics,
      destruction: this.destruction,
      crowds: this.crowds,
    });

    this.avatar = new AvatarRig({ ghost: false });
    this.ghostRig = new AvatarRig({ ghost: true });
    this.ghostRig.root.visible = false;
    this.rogueRig = new AvatarRig({
      ghost: false,
      suitColor: 0x260914,
      darkColor: 0x12040a,
      plateColor: 0xdc2626,
      accentColor: 0xff2e55,
      enableLight: false,
    });
    this.rogueRig.root.visible = false;
    this.scene.add(this.avatar.root);
    this.scene.add(this.ghostRig.root);
    this.scene.add(this.rogueRig.root);
    // Pre-allocated zero-GC 3D crimson neon ribbon trailing behind Free-Roam Rogue Speedsters
    const rogueTrailGeo = new BufferGeometry();
    this._rogueTrailPositions = new Float32Array(26 * 3);
    rogueTrailGeo.setAttribute('position', new Float32BufferAttribute(this._rogueTrailPositions, 3));
    rogueTrailGeo.setDrawRange(0, 0);
    this.rogueTrailLine = new Line(
      rogueTrailGeo,
      new LineBasicMaterial({ color: 0xff2e55, transparent: true, opacity: 0.92 })
    );
    this.rogueTrailLine.frustumCulled = false;
    this.rogueTrailLine.visible = false;
    this.scene.add(this.rogueTrailLine);
    this.rivalVisuals = new RivalVisuals({ scene: this.scene });
    this.contactShadows = new ContactShadows({ scene: this.scene });
    this._rivalWhooshCooldowns = new Map();

    this.gizmos = new DebugGizmos({ scene: this.scene, physics: this.physics });

    this.input = new InputManager({
      canvas: this.canvas,
      hudRoot: document.getElementById('hud-root'),
      storage: this.storage,
      eventBus: this.eventBus,
    });

    this.hud = new HudController({
      storage: this.storage,
      simConfig: this.simConfig,
      callbacks: {
        onSeedChanged: (seed) => {
          this.initMetropolis(seed, this.mode === 'PLAYING');
          this.hud.pushToast(`Infinite Voxel City · Seed ${seed}`, '#00e5ff');
        },
        onStartRun: (mode) => this.startRun(mode),
        onRestart: () => this.restartRun(),
        onReturnToTitle: () => this.enterTitleScreen(),
        onSettingsChanged: () => this.applyRuntimeSettings(),
        onWeatherChange: (w) => {
          const p = this.vfx.applyWeather(w);
          this.world.syncWaterEnvironment(p.fog, p.skyMid, p.fogNear, p.fogFar);
        },
        onToggleMute: () => this.sound.setMuted(!this.sound.muted),
        onVolumeChange: (vol) => this.sound.setVolume(vol),
        onTriggerAct: () => {
          this.input.actionState.actJustPressed = true;
        },
        onDrawerStateChange: ({ open, name, shouldPauseSim, closedDebug }) => {
          this.drawerPaused = Boolean(open && shouldPauseSim);
          if (closedDebug && this.debugFrozen) {
            this.debugFrozen = false;
            this.hud.syncDebugFreezeLabel(false);
          }
          // Keep gameplay controls LIVE when Debug drawer is open (non-modal)!
          const allowLiveInput = this.mode === 'PLAYING' && (!open || name === 'debug');
          this.input.setGameplayActive(allowLiveInput);
          this.sound.setPaused(this.drawerPaused || this.tabHidden);
          if (open) this.hud.syncSandboxUi(this._describeGhostStatus());
        },
        onSwitchMode: (mode) => this.setRunMode(mode),
        onSandboxSpawn: (kind) => this.handleSandboxSpawn(kind),
        onSandboxResetWorld: () => this.handleSandboxResetWorld(),
        onCycleWeather: () => this.cycleWeather(),
        onDropMarker: () => {
          const m = this.replay.setRouteMarker(this.controller);
          this.gizmos.setRouteMarker(m);
          this.hud.pushToast('Route marker dropped', '#38bdf8');
        },
        onWarpMarker: () => {
          if (!this.replay.routeMarker) {
            this.hud.pushToast('Drop a route marker first', '#facc15');
            return;
          }
          this.world.updateStreaming(this.replay.routeMarker.x, this.replay.routeMarker.z, Infinity);
          this.controller.teleportTo(this.replay.routeMarker, true);
          this._smoothCamY = null;
          this.vfx.resetTrails(this.avatar);
          this.hud.pushToast('Warped to route marker', '#38bdf8');
        },
        onWarpCheckpoint: (idx) => this.warpToCheckpoint(idx),
        onSaveGhost: () => {
          const ok = this.replay.saveCurrentAsGhost(
            this.world.seedString,
            this.simConfig.isSandbox,
            this.runElapsedMs
          );
          this.hud.pushToast(ok ? 'Replay Ghost saved locally' : 'Run a few seconds first', '#38bdf8');
          this.hud.syncSandboxUi(this._describeGhostStatus());
        },
        onToggleGhost: () => {
          this.replay.ghostPlaybackEnabled = !this.replay.ghostPlaybackEnabled;
          this.ghostRig.root.visible = false;
          this.hud.syncSandboxUi(this._describeGhostStatus());
        },
        onClearGhost: () => {
          this.replay.clearGhost();
          this.ghostRig.root.visible = false;
          this.hud.syncSandboxUi(this._describeGhostStatus());
          this.hud.pushToast('Replay Ghost cleared', '#94a3b8');
        },
        onToggleGizmos: (enabled) => this.gizmos.setEnabled(enabled),
        onToggleDebugStepPause: () => {
          this.debugFrozen = !this.debugFrozen;
          return this.debugFrozen;
        },
        onDebugStepSingleTick: () => {
          this.debugFrozen = true;
          this._stepSimulationTick(FIXED_DT);
          this._updateCameraAndRender(FIXED_DT);
        },
        onExportDiagnostics: () => this.exportDiagnostics(),
        onResetSaves: () => {
          this.storage.resetAll();
          this.applyRuntimeSettings();
        },
      },
    });

    this.input.bindTouchControls(this.hud.getTouchElements());
    this.minimap = new MiniMapRenderer(this.hud.getMinimapCanvas());

    this.mode = 'TITLE';
    this.drawerPaused = false;
    this.debugFrozen = false;
    this.tabHidden = false;
    this.contextLost = false;

    this.runElapsedMs = 0;
    this.runSplits = [];
    this.totalTimeSec = 0;
    this.worldTimeSec = 0;
    this._accumulator = 0;
    this._lastRafTime = performance.now();
    this._rafId = null;

    this._fpsFrames = 0;
    this._fpsTimer = 0;
    this.fps = 60;
    this.lastFrameMs = 16.6;
    this._camOrigin = new Vector3();
    this._camActual = new Vector3();
    this._camLookAt = new Vector3();
    this._camShake = 0;
    this._camRoll = 0;
    this._fovKick = 0;
    this._wallCamBlend = 0;
    this._lastWallNormal = null;
    this._smoothCamY = null;
    this._debugUiTimer = 0;

    this._wireCrossCuttingEvents();
    this._wireResilienceGuards();
    this.applyRuntimeSettings();
    this.handleResize();

    this.initMetropolis(this.storage.state.settings.citySeed || 'SOLAR-777', false);
    this.enterTitleScreen();
    this._startLoop();
  }

  _wireCrossCuttingEvents() {
    this.eventBus.on('ui:escapePressed', () => {
      if (this.hud.isAnyDrawerOpen()) {
        this.hud.closeAllDrawers();
      } else if (this.mode === 'PLAYING') {
        this.hud.openDrawer('pause', { viaEscape: true });
      }
    });
    this.eventBus.on('ui:togglePause', () => {
      if (this.mode === 'PLAYING') this.hud.toggleDrawer('pause');
    });
    this.eventBus.on('ui:toggleSandbox', () => {
      if (this.mode === 'PLAYING') this.hud.toggleDrawer('sandbox');
    });
    this.eventBus.on('ui:toggleDebug', () => {
      this.hud.toggleDrawer('debug');
    });
    this.eventBus.on('ui:toggleHudHidden', () => {
      if (this.mode === 'PLAYING' && !this.hud.isAnyDrawerOpen()) {
        this.hud.togglePhotoMode();
      }
    });
    this.eventBus.on('camera:recenter', () => {
      if (this.mode === 'PLAYING') {
        this.controller.recenterCamera();
      }
    });
    this.eventBus.on('game:restart', () => {
      if (this.mode === 'PLAYING' || this.mode === 'FINISHED') {
        this.hud.hideFinish();
        this.hud.closeAllDrawers(false);
        this.restartRun();
      }
    });
    this.eventBus.on('sandbox:quickSpawn', () => {
      if (this.mode === 'PLAYING' && this.simConfig.isSandbox && !this.hud.isAnyDrawerOpen()) {
        this.handleSandboxSpawn(this.hud.getSelectedSpawnKind());
      }
    });
    this.eventBus.on('player:focusEmpty', () => {
      this.hud.pulseEmptyBoost();
      this.sound.playJumpMissed();
    });
    this.eventBus.on('player:flashTimeChange', ({ active, pos }) => {
      this.sound.playFlashTimeToggle(active);
      if (active && pos) {
        this.vfx.spawnShockwave(pos, 0x00c8ff, 7.5, 0.34);
        this.vfx.triggerScreenFlash(0x00c8ff, 0.2);
      }
    });
    this.eventBus.on('traffic:nearMiss', ({ carPos, playerPos, speed, pan, inFlashTime }) => {
      this.sound.playRivalWhoosh(speed, pan);
      this.sound.playLightningSnap();
      this.vfx.spawnLightningStreak(
        new Vector3(playerPos.x, playerPos.y + 0.9, playerPos.z),
        new Vector3(carPos.x, carPos.y, carPos.z),
        0x00d4ff,
        inFlashTime ? 0.32 : 0.14,
        0.24,
        0.085,
        this.camera.position
      );
      this.vfx.spawnSparkBurst(carPos, 0x38bdf8, 8, 9, 4.5);
      this._fovKick = Math.max(this._fovKick, 4);
    });
    this.eventBus.on('traffic:carVault', ({ pos }) => {
      this.sound.playVault();
      this.vfx.spawnShockwave(pos, 0x00c8ff, 4.8, 0.3);
      this.vfx.spawnSparkBurst(pos, 0x7dd3fc, 12, 9, 5);
      this._fovKick = Math.max(this._fovKick, 5);
    });
    this.eventBus.on('sky:monorailVault', ({ pos }) => {
      this.sound.playBoostSurge();
      this.vfx.spawnShockwave(pos, 0x00f0ff, 8.2, 0.38);
      this.vfx.spawnSparkBurst(pos, 0x38bdf8, 18, 12, 6.5);
      this.vfx.triggerScreenFlash(0x00f0ff, 0.2);
      this._fovKick = Math.max(this._fovKick, 9);
      this._camShake = Math.max(this._camShake, 0.16);
    });
    this.eventBus.on('sky:monorailSlipstream', ({ pos }) => {
      this.sound.playPassBy(0, 1.0, 0.11, this.camera.position);
      this.vfx.spawnSparkBurst(pos, 0x7dd3fc, 10, 11, 4.5);
      this._fovKick = Math.max(this._fovKick, 5);
    });
    this.eventBus.on('sky:chopperVault', ({ pos }) => {
      this.sound.playBoostSurge();
      this.vfx.spawnShockwave(pos, 0xffb703, 10.5, 0.45);
      this.vfx.spawnSparkBurst(pos, 0xffd166, 24, 14, 8.0);
      this.vfx.triggerScreenFlash(0xffb703, 0.28);
      this._fovKick = Math.max(this._fovKick, 12);
      this._camShake = Math.max(this._camShake, 0.26);
    });
    this.eventBus.on('player:perfectLanding', ({ pos }) => {
      this.sound.playBoostSurge();
      this.vfx.spawnShockwave(pos, 0xffb703, 9.2, 0.42);
      this.vfx.spawnSparkBurst(pos, 0xffb703, 18, 12, 5.5);
      this.vfx.triggerScreenFlash(0xffb703, 0.24);
      this._fovKick = Math.max(this._fovKick, 10);
      this._camShake = Math.max(this._camShake, 0.24);
      this.hud.pushToast('PERFECT LANDING! +350', '#ffb703');
    });
    this.eventBus.on('player:wallSkim', ({ pos }) => {
      this.vfx.spawnSparkBurst(pos, 0x00e5ff, 10, 9.5, 4.0);
    });
    this.eventBus.on('player:cornerBoost', ({ pos }) => {
      this.sound.playBoostSurge();
      this.vfx.spawnShockwave(pos, 0xffb703, 7.6, 0.36);
      this.vfx.spawnSparkBurst(pos, 0xffb703, 14, 11, 4.5);
      this._fovKick = Math.max(this._fovKick, 8);
      this.hud.pushToast('CORNER DRIFT BOOST! +260', '#ffb703');
    });
    this.eventBus.on('player:railTransfer', ({ pos }) => {
      this.sound.playBoostSurge();
      this.vfx.spawnShockwave(pos, 0x00e5ff, 8.2, 0.38);
      this.vfx.spawnSparkBurst(pos, 0x00e5ff, 16, 12, 5.0);
      this._fovKick = Math.max(this._fovKick, 9);
      this.hud.pushToast('RAIL TRANSFER! +300', '#00e5ff');
    });
    this.eventBus.on('trigger:updraft', ({ pos }) => {
      this.sound.playUpdraftLaunch();
      this.vfx.spawnShockwave(pos, 0x00e5ff, 9.5, 0.45);
      this.vfx.spawnSparkBurst(pos, 0x00e5ff, 18, 9, 14);
      this._fovKick = Math.max(this._fovKick, 9);
      this.hud.pushToast('UPDRAFT LAUNCH!', '#00e5ff');
    });
    this.eventBus.on('trigger:speedTrap', ({ id, name, kmh, pos }) => {
      const rec = this.storage.recordSpeedTrap(this.world.seedString, id, kmh, {
        isSandbox: this.simConfig.isSandbox,
      });
      this.sound.playSpeedTrapFlash(rec.isNewRecord);
      const col = rec.isNewRecord ? 0xffb703 : 0xff2e97;
      this.vfx.spawnShockwave(pos, col, 11.0, 0.48);
      this.vfx.spawnSparkBurst(pos, col, 16, 12, 6);
      this.vfx.triggerScreenFlash(col, rec.isNewRecord ? 0.24 : 0.14);
      const badge = rec.isNewRecord ? ' · NEW RECORD!' : rec.bestKmh > 0 ? ` · PB ${rec.bestKmh}` : '';
      this.hud.pushToast(`${name} · ${kmh} KM/H${badge}`, rec.isNewRecord ? '#ffb703' : '#ff2e97', 2300);
    });
    this.eventBus.on('rogue:spawn', ({ name }) => {
      this.sound.playCheckpoint();
      this.hud.pushToast(`ROGUE SPOTTED · ${name}`, '#ff2e55', 2200);
    });
    this.eventBus.on('rogue:takedown', ({ name, pos }) => {
      this.sound.playFinish();
      this.vfx.spawnShockwave(pos, 0xff2e55, 13.5, 0.6);
      this.vfx.spawnSparkBurst(pos, 0x00e5ff, 26, 15, 7);
      this.vfx.triggerScreenFlash(0xff2e55, 0.3);
      this._fovKick = Math.max(this._fovKick, 12);
      this._camShake = Math.max(this._camShake, 0.34);
      this.hud.pushToast(`TAKEDOWN · ${name} (+1500)`, '#ff2e55', 2400);
    });

    this.eventBus.on('player:footstep', ({ pos, speed, tier, onWater, surfaceTag }) => {
      this.sound.playFootstep(speed, Boolean(onWater), surfaceTag || 'street');
      if (onWater && pos) {
        this.vfx.spawnSparkBurst(pos, 0xe0f2fe, 3, 6.0, 4.2);
      } else if (tier !== VELOCITY_TIERS.CRUISE && pos) {
        this.vfx.spawnSparkBurst(pos, TIER_COLORS[tier], 2, 4.5, 2.5);
      }
    });
    this.eventBus.on('player:waterRunStart', ({ pos }) => {
      this.sound.playWaterSplash(false);
      this.vfx.spawnWaterSplash(pos, false);
    });
    this.eventBus.on('player:waterSinkStart', ({ pos }) => {
      this.sound.playWaterSplash(true);
      this.vfx.spawnWaterSplash(pos, true);
      this.vfx.triggerScreenFlash(0x0ea5e9, 0.34);
      this._camShake = Math.max(this._camShake, 0.25);
      this.hud.pushToast('SINKING!', '#ef4444');
    });
    this.eventBus.on('player:waterRespawn', ({ to }) => {
      this.world.updateStreaming(to.x, to.z, Infinity);
      this.sound.playWaterRespawn();
      this.vfx.resetTrails(this.avatar);
      this.vfx.spawnShockwave(to, 0x00e5ff, 5.5, 0.36);
    });
    this.eventBus.on('player:slideStart', ({ pos, airborne }) => {
      this.sound.playSlide(airborne);
      this.vfx.spawnSparkBurst(pos, airborne ? 0xff2e97 : 0xffb703, 7, 7, 3.5);
    });
    this.eventBus.on('player:wallRunStart', ({ pos }) => {
      this.sound.playWallRun();
      this.vfx.spawnSparkBurst(pos, 0xff2e97, 8, 6.5, 4);
    });
    this.eventBus.on('player:wallClimbStart', ({ pos }) => {
      this.sound.playBoostSurge();
      this.vfx.spawnShockwave(pos, 0x00e5ff, 5.2, 0.34);
      this.vfx.spawnSparkBurst(pos, 0x00e5ff, 12, 9, 5);
      this._fovKick = Math.max(this._fovKick, 6);
    });
    this.eventBus.on('player:rooftopCrest', ({ pos }) => {
      this.sound.playJump(true);
      this.vfx.spawnShockwave(pos, 0xffb703, 6.4, 0.38);
      this.vfx.spawnSparkBurst(pos, 0xffb703, 14, 10, 5);
      this._fovKick = Math.max(this._fovKick, 7);
    });
    this.eventBus.on('player:phaseDash', ({ pos }) => {
      this.sound.playPhaseDash();
      this.vfx.spawnSonicBoom(pos, this.controller.yaw, 0x00d4ff, 9.0, 0.36);
      this.vfx.spawnShockwave(pos, 0x00c8ff, 7.6, 0.36);
      this.vfx.spawnSparkBurst(pos, 0x00c8ff, 18, 13, 4.5);
      this.vfx.triggerScreenFlash(0x00c8ff, 0.24);
      this._fovKick = Math.max(this._fovKick, 9);
      this._camShake = Math.max(this._camShake, 0.18);
    });
    this.eventBus.on('player:railStart', ({ pos }) => {
      this.sound.playRailStart();
      this.vfx.spawnShockwave(pos, 0xffb703, 4.6, 0.3);
      this.vfx.spawnSparkBurst(pos, 0xffb703, 12, 9, 4.5);
    });
    this.eventBus.on('player:vault', ({ pos }) => {
      this.sound.playVault();
      this.vfx.spawnSparkBurst(pos, 0x00e5ff, 9, 8, 4.5);
      this._fovKick = Math.max(this._fovKick, 4);
    });
    this.eventBus.on('player:mantle', ({ pos }) => {
      this.sound.playVault();
      this.vfx.spawnSparkBurst(pos, 0x38bdf8, 10, 8, 4.5);
    });
    this.eventBus.on('player:combo', ({ count }) => {
      this.sound.playCombo(count);
    });
    this.eventBus.on('player:flowBanked', ({ banked, totalFlowScore }) => {
      const isNewBest = this.storage.recordFlowScore(this.world.seedString, totalFlowScore, {
        isSandbox: this.simConfig.isSandbox,
      });
      if (isNewBest) {
        this.hud.refreshTitlePb(this.world.seedString);
        this.sound.playFlowBank();
        this.hud.pushToast(`NEW BEST FLOW · ${totalFlowScore}`, '#ffb703');
      } else if (banked >= 500) {
        this.sound.playFlowBank();
      }
    });
    this.eventBus.on('player:jump', ({ pos, wallJump, slideJump }) => {
      this.sound.playJump(wallJump);
      const col = wallJump ? 0x38bdf8 : slideJump ? 0xffb703 : TIER_COLORS[this.controller.tier];
      this.vfx.spawnShockwave(pos, col, wallJump ? 4.4 : 3.4, 0.28);
      this.vfx.spawnSparkBurst(pos, col, wallJump || slideJump ? 10 : 6, 7.5, 4.5);
      if (slideJump) this._fovKick = Math.max(this._fovKick, 6);
    });
    this.eventBus.on('player:jumpMissed', ({ airTimeMs }) => {
      this.sound.playJumpMissed();
      if (airTimeMs <= 90) {
        this.hud.pushToast(`TOO LATE (+${airTimeMs}ms · 0ms coyote)`, '#ef4444');
      }
    });
    this.eventBus.on('player:land', ({ pos, impactVel, diveConverted }) => {
      this.sound.playLand(impactVel);
      if (impactVel > 11 || diveConverted) {
        const col = diveConverted ? 0xffb703 : 0x00c8ff;
        this.vfx.spawnShockwave(pos, col, diveConverted ? 6.8 : 4.8, 0.36);
        this.vfx.spawnSparkBurst(pos, col, diveConverted ? 16 : 9, 9.5, 4.5);
        this._camShake = Math.max(this._camShake, diveConverted ? 0.28 : 0.16);
      }
      if (diveConverted) {
        this._fovKick = Math.max(this._fovKick, 8);
        this.vfx.triggerScreenFlash(0xffb703, 0.24);
      }
    });
    this.eventBus.on('player:tierChange', ({ to }) => {
      if (to === VELOCITY_TIERS.OVERDRIVE) {
        this.sound.playBoostSurge();
        this._fovKick = Math.max(this._fovKick, 5);
        this.vfx.triggerScreenFlash(0x00c8ff, 0.14);
      } else if (to === VELOCITY_TIERS.SUPERSONIC) {
        this.sound.playSonicBoom(false);
        this.vfx.spawnSonicBoom(this.controller.pos, this.controller.yaw, 0x38bdf8, 12.0, 0.46);
        this.vfx.spawnShockwave(this.controller.pos, 0x00c8ff, 9.5, 0.48);
        this.vfx.spawnSparkBurst(this.controller.pos, 0x7dd3fc, 20, 13, 5.5);
        this.vfx.triggerScreenFlash(0x38bdf8, 0.24);
        this._camShake = Math.max(this._camShake, 0.24);
        this._fovKick = Math.max(this._fovKick, 10);
      } else if (to === VELOCITY_TIERS.HYPER) {
        this.sound.playSonicBoom(true);
        this.vfx.spawnSonicBoom(this.controller.pos, this.controller.yaw, 0xe0f2fe, 15.5, 0.54);
        this.vfx.spawnShockwave(this.controller.pos, 0xbae6fd, 12.5, 0.56);
        this.vfx.spawnSparkBurst(this.controller.pos, 0xe0f2fe, 26, 15, 6);
        this.vfx.triggerScreenFlash(0xbae6fd, 0.28);
        this._camShake = Math.max(this._camShake, 0.3);
        this._fovKick = Math.max(this._fovKick, 13);
      }
    });
    this.eventBus.on('player:fell', () => {
      this.world.updateStreaming(this.controller.pos.x, this.controller.pos.z, Infinity);
      this.vfx.resetTrails(this.avatar);
    });

    this.eventBus.on('trigger:boostPad', ({ pos, isGate }) => {
      this.sound.playBoostSurge();
      if (isGate) {
        this.vfx.spawnSonicBoom(pos, this.controller.yaw, 0xffd166, 12.0, 0.44);
        this.vfx.spawnSparkBurst(pos, 0xffd166, 18, 12, 5.5);
        this.vfx.triggerScreenFlash(0x00f0ff, 0.25);
        this._fovKick = Math.max(this._fovKick, 11);
        this._camShake = Math.max(this._camShake, 0.16);
      } else {
        this.vfx.spawnShockwave(pos, 0x00e5ff, 7.2, 0.36);
        this.vfx.spawnSparkBurst(pos, 0x00e5ff, 12, 10, 4.5);
        this.vfx.triggerScreenFlash(0x00e5ff, 0.2);
        this._fovKick = Math.max(this._fovKick, 8);
      }
    });
    this.eventBus.on('trigger:jumpPad', ({ pos }) => {
      this.sound.playJump(true);
      this.vfx.spawnShockwave(pos, 0xff2e97, 7.5, 0.42);
      this.vfx.spawnSparkBurst(pos, 0xff2e97, 14, 9, 8.5);
      this.vfx.triggerScreenFlash(0xff2e97, 0.18);
    });
    this.eventBus.on('trigger:speedRing', ({ pos, id, data }) => {
      this.sound.playBoostSurge();
      this.vfx.spawnShockwave(pos, data?.chainId ? 0x00e5ff : 0xffb703, 8.5, 0.42);
      this.vfx.spawnSparkBurst(pos, data?.chainId ? 0x00e5ff : 0xffb703, 16, 12, 5);
      this.vfx.triggerScreenFlash(data?.chainId ? 0x00e5ff : 0xffb703, 0.22);
      this._fovKick = Math.max(this._fovKick, 9);

      if (data?.chainId) {
        const res = this.world.consumeChainRing(id, data.chainId);
        if (res.completed) {
          this.controller.addOverdrive(100);
          this.controller.bumpCombo('RING CHAIN JACKPOT', 1200);
          this.sound.playFinish();
          this.vfx.spawnShockwave(pos, 0x00e5ff, 12, 0.55);
          this.hud.pushToast('RING CHAIN JACKPOT! +1200', '#00e5ff', 2200);
        } else if (res.active) {
          this.hud.pushToast(`RING CHAIN ${res.count}/${res.total}`, '#00e5ff', 1000);
        }
      } else if (this.simConfig.isFreeRoam || this.simConfig.isSandbox) {
        this.world.spawnRingChain(pos, this.controller.yaw);
        this.hud.pushToast('RING CHAIN IGNITED! (4 RINGS)', '#ffb703', 1500);
      }
    });
    this.eventBus.on('trigger:checkpoint', ({ index, pos }) => {
      this.sound.playCheckpoint();
      this.world.markCheckpointPassed(index);
      this.runSplits[index] = Math.round(this.runElapsedMs);
      const pb = this.storage.getRecordForSeed(this.world.seedString);
      const rivalSplit = this.raceSystem.active ? this.raceSystem.getLeadRivalSplitMs(index) : null;
      if (this.raceSystem.active && typeof rivalSplit === 'number') {
        this.hud.showSplitDelta(this.runElapsedMs - rivalSplit, 'RIVAL');
      } else if (pb && Array.isArray(pb.splits) && typeof pb.splits[index] === 'number') {
        this.hud.showSplitDelta(this.runElapsedMs - pb.splits[index], 'PB');
      }
      this.vfx.spawnShockwave(pos, 0x22c55e, 7.4, 0.42);
      this.vfx.spawnSparkBurst(pos, 0x22c55e, 10, 8, 5);
    });
    this.eventBus.on('trigger:checkpointOutOfOrder', ({ expected }) => {
      this.sound.playWrongOrder();
      this.hud.pushToast(`PASS CP ${expected + 1} FIRST`, '#ef4444');
    });
    this.eventBus.on('trigger:finishBlocked', ({ passed, required }) => {
      this.sound.playWrongOrder();
      this.hud.pushToast(`CHECKPOINTS ${passed}/${required}`, '#ef4444');
    });
    this.eventBus.on('trigger:finish', () => this._handleCircuitFinish());

    this.eventBus.on('race:overtake', ({ to, pos }) => {
      this.sound.playOvertake();
      if (pos) {
        this.vfx.spawnShockwave(pos, 0x00e5ff, 6.2, 0.34);
        this.vfx.spawnSparkBurst(pos, 0x00e5ff, 10, 9, 4);
      }
      if (to === 1) {
        this.hud.pushToast('TAKING 1ST PLACE!', '#00e5ff');
      }
    });
    this.eventBus.on('race:slingshot', ({ pos }) => {
      this.sound.playSlingshot();
      if (pos) {
        this.vfx.spawnShockwave(pos, 0xffb703, 9.6, 0.44);
        this.vfx.spawnSparkBurst(pos, 0xffb703, 18, 13, 5);
      }
      this.vfx.triggerScreenFlash(0xffb703, 0.24);
      this._fovKick = Math.max(this._fovKick, 11);
      this._camShake = Math.max(this._camShake, 0.2);
      this.hud.pushToast('SLINGSHOT!', '#ffb703');
    });
    this.eventBus.on('race:rivalFinished', () => {});

    this.eventBus.on('destruction:shatter', ({ tier, kind, pos, colorHex }) => {
      this.sound.playShatter(tier, kind);
      this.vfx.spawnShockwave(pos, colorHex, 3.8 + tier * 2.8, 0.34 + tier * 0.08);
      if (tier >= 2) {
        this.vfx.spawnShockwave(pos, 0xffffff, 2.5 + tier * 1.8, 0.26);
        this.vfx.spawnSparkBurst(pos, colorHex, 10 + tier * 6, 12, 6);
        this.vfx.triggerScreenFlash(colorHex, tier === 3 ? 0.26 : 0.14);
        this._camShake = Math.max(this._camShake, tier === 3 ? 0.34 : 0.2);
      } else {
        this.vfx.spawnSparkBurst(pos, colorHex, 7, 8, 4);
      }
      if (this.gizmos.enabled) this.gizmos.rebuildStaticWireframes();
    });

    this.eventBus.on('crowd:nearMiss', ({ pos }) => {
      this.sound.playNearMiss();
      this.controller.bumpCombo('NEAR MISS', 90);
      if (pos) this.vfx.spawnSparkBurst(pos, 0x00e5ff, 6, 6, 3.5);
    });

    this.eventBus.on('dispatch:resolved', ({ label, pos, colorHex }) => {
      this.sound.playDispatchResolved();
      this.controller.bumpCombo(label, 250);
      this.vfx.spawnShockwave(pos, colorHex, 10.5, 0.55);
      this.vfx.spawnSparkBurst(pos, colorHex, 20, 12, 6.5);
      this.vfx.triggerScreenFlash(colorHex, 0.24);
      this._camShake = Math.max(this._camShake, 0.24);
      this.hud.pushToast(`${label.split(' ')[0]} CLEARED`, '#22c55e');
    });

    // v10.0 Speedster Flow, Orbs, Siphon, Graded Landings, Tricks, Charge Launch & Collapse Chase events!
    this.eventBus.on('player:landingGrade', ({ grade, pos }) => {
      this.sound.playLandingGrade(grade);
      if (grade === 'PERFECT') {
        if (this.collapseSystem.active) this.collapseSystem.perfectLandings++;
        this.vfx.triggerGradeBanner('PERFECT LANDING!', '#ffb703', 1.05);
      } else if (grade === 'GREAT') {
        this.vfx.spawnShockwave(pos, 0x00e5ff, 6.8, 0.34);
        this.vfx.spawnSparkBurst(pos, 0x00e5ff, 12, 9, 4.5);
        this._fovKick = Math.max(this._fovKick, 6);
        this.vfx.triggerGradeBanner('GREAT LANDING', '#00e5ff', 0.9);
      } else if (grade === 'GOOD') {
        this.vfx.spawnSparkBurst(pos, 0x7dd3fc, 7, 7, 3.5);
        this.vfx.triggerGradeBanner('GOOD LANDING', '#93c5fd', 0.72);
      }
    });

    this.eventBus.on('player:speedOrb', ({ pos, gold, chain }) => {
      this.sound.playSpeedOrb(chain, gold);
      if (this.collapseSystem.active) this.collapseSystem.orbsCollected++;
      const col = gold ? 0xffd166 : 0x38e8ff;
      this.vfx.spawnShockwave(pos, col, gold ? 6.2 : 3.8, 0.28);
      this.vfx.spawnSparkBurst(pos, col, gold ? 14 : 7, 9, 4.5);
      this._fovKick = Math.max(this._fovKick, gold ? 7 : 3.5);
    });

    this.eventBus.on('player:siphon', ({ from, to }) => {
      this.sound.playSiphon();
      this.vfx.spawnLightningStreak(
        new Vector3(from.x, from.y, from.z),
        new Vector3(to.x, to.y, to.z),
        0x00e5ff,
        0.18,
        0.34,
        0.095,
        this.camera.position
      );
      this.vfx.spawnSparkBurst(to, 0x38bdf8, 6, 6, 3);
    });

    this.eventBus.on('player:airTrick', ({ pos, label }) => {
      this.sound.playAirTrick();
      this.vfx.spawnSparkBurst({ x: pos.x, y: pos.y + 1.0, z: pos.z }, 0x38e8ff, 12, 8.5, 4);
      this.vfx.triggerGradeBanner(label, '#38e8ff', 0.85);
    });

    this.eventBus.on('player:mantleSlide', ({ pos }) => {
      this.sound.playSlide(false);
      this.vfx.spawnShockwave(pos, 0xffb703, 5.8, 0.32);
      this.vfx.spawnSparkBurst(pos, 0xffb703, 14, 10, 4);
      this._fovKick = Math.max(this._fovKick, 7);
      this.vfx.triggerGradeBanner('MANTLE SLIDE!', '#ffb703', 0.85);
    });

    this.eventBus.on('player:chargeLaunch', ({ pos, charge }) => {
      this.sound.playChargeLaunch(charge);
      this.vfx.spawnSonicBoom(pos, this.controller.yaw, charge >= 0.8 ? 0xffd166 : 0x00e5ff, 11 + charge * 5, 0.44);
      this.vfx.spawnShockwave(pos, charge >= 0.8 ? 0xffd166 : 0x00e5ff, 9.5, 0.42);
      this.vfx.spawnSparkBurst(pos, charge >= 0.8 ? 0xffd166 : 0x00e5ff, 22, 13, 5);
      this.vfx.triggerScreenFlash(charge >= 0.8 ? 0xffd166 : 0x00e5ff, 0.25);
      this._fovKick = Math.max(this._fovKick, 11);
      this._camShake = Math.max(this._camShake, 0.26);
      this.vfx.triggerGradeBanner(charge >= 0.8 ? 'MAX LIGHTNING LAUNCH!' : 'LIGHTNING LAUNCH!', '#38e8ff', 0.9);
    });

    this.eventBus.on('collapse:caught', (stats) => {
      this._handleCollapseFinish(stats);
    });
  }

  _wireResilienceGuards() {
    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('focus', () => {
      this.windowFocused = true;
      this._lastRafTime = performance.now();
    });
    window.addEventListener('blur', () => {
      this.windowFocused = false;
    });
    window.addEventListener('error', (event) => {
      this.hud.showError(`Runtime error caught safely: ${event.message || 'Unknown error'}`);
    });
    window.addEventListener('unhandledrejection', (event) => {
      const msg = event.reason?.message || String(event.reason || 'Unhandled promise rejection');
      this.hud.showError(`Async error caught safely: ${msg}`);
    });

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.sound.setPaused(true);
      this.hud.showError('WebGL context lost. Simulation paused — waiting for GPU restore.');
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.hud.pushToast('WebGL context restored', '#22c55e');
      this.sound.setPaused(this.drawerPaused || this.tabHidden);
    });

    document.addEventListener('visibilitychange', () => {
      this.tabHidden = document.hidden;
      this.sound.setPaused(this.tabHidden || this.drawerPaused);
      if (!this.tabHidden) this._lastRafTime = performance.now();
    });

    if (this.viewportShell) {
      if ('contentVisibility' in document.documentElement.style) {
        this.viewportShell.addEventListener('contentvisibilityautostatechange', (e) => {
          this.tabHidden = Boolean(e.skipped) || document.hidden;
          this.sound.setPaused(this.tabHidden || this.drawerPaused);
        });
      } else if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          const visible = entries.at(-1)?.isIntersecting ?? true;
          this.tabHidden = !visible || document.hidden;
          this.sound.setPaused(this.tabHidden || this.drawerPaused);
        });
        io.observe(this.viewportShell);
      }
    }

    const unlock = () => this.sound.ensureUnlocked();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  applyRuntimeSettings() {
    const s = this.storage.state.settings;
    const rawDpr = window.devicePixelRatio || 1;
    const cap = s.dprCap === 'auto' ? 2.0 : Number(s.dprCap) || 2.0;
    this.renderer.setPixelRatio(Math.min(rawDpr, cap));
    this.crowds.setBypassDispatches(s.profile === 'time-trial' || this.simConfig.mode === 'race');
    this.simConfig.autoFollowCamera = s.autoFollowCamera !== false;
    this.simConfig.precisionSteering = s.precisionSteering !== false;
    this.vfx.setReducedMotion(Boolean(s.reducedMotion));
    this.raceSystem.setDifficulty(s.rivalDifficulty || 'apex');
    const p = this.vfx.applyWeather(s.weather);
    this.world.syncWaterEnvironment(p.fog, p.skyMid, p.fogNear, p.fogFar);
    this.hud.applySettingsToUi();
  }

  handleResize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.vfx.resizeOverlay(w, h);
  }

  initMetropolis(seed, startImmediately = false) {
    try {
      const summary = this.world.initWorld(seed);
      const s = this.storage.state.settings;
      const p = this.vfx.applyWeather(s.weather);
      this.world.syncWaterEnvironment(p.fog, p.skyMid, p.fogNear, p.fogFar);
      const isCircuit = this.simConfig.mode === 'ranked' || this.simConfig.mode === 'race';
      this.world.setCircuitVisible(isCircuit);
      this.raceSystem.configureCircuit(summary.spawn, summary.checkpoints, summary.finish);

      // Compute deterministic Seed Medal Thresholds & built-in Gold Pace Ghost
      const circuitPts = [summary.spawn, ...summary.checkpoints, summary.finish];
      let circuitDist = 0;
      for (let i = 0; i < circuitPts.length - 1; i++) {
        circuitDist += Math.hypot(circuitPts[i + 1].x - circuitPts[i].x, circuitPts[i + 1].z - circuitPts[i].z);
      }
      this.circuitMedalTimes = computeCircuitMedalTimes(circuitDist);
      this.replay.configurePaceGhost(summary.seed, circuitPts, this.circuitMedalTimes.GOLD);

      this.controller.fallResetY = summary.fallResetY;
      this.controller.resetToSpawn(summary.spawn);
      this._smoothCamY = null;
      this.avatar.updateFromController(this.controller);
      this.vfx.resetTrails(this.avatar);
      this.skyTransit.resetAround(summary.spawn.x, summary.spawn.z);
      this.raceSystem.reset({ active: this.simConfig.mode === 'race', difficulty: s.rivalDifficulty || 'apex' });
      this.rivalVisuals.reset(this.raceSystem.rivals);
      this.rogueSystem.reset({ active: this.simConfig.mode === 'freeroam' });
      this.rogueRig.root.visible = false;
      this.replay.routeMarker = null;
      this.gizmos.setRouteMarker(null);
      if (this.gizmos.enabled) this.gizmos.rebuildStaticWireframes();
      this.hud.syncSeedUi(summary.seed);
      this.hud.refreshTitlePb(summary.seed);
      this.hud.populateCheckpointWarps(summary.checkpoints);
      if (startImmediately) this.restartRun();
    } catch (err) {
      this.hud.showError(`Failed to initialize Voxel Metropolis: ${err?.message || err}`);
    }
  }

  setRunMode(mode) {
    const cleanMode = ['ranked', 'race', 'freeroam', 'sandbox', 'collapse'].includes(mode) ? mode : 'freeroam';
    this.simConfig.mode = cleanMode;
    this.simConfig.isSandbox = cleanMode === 'sandbox';
    this.simConfig.isFreeRoam = cleanMode === 'freeroam';
    const isCircuit = cleanMode === 'ranked' || cleanMode === 'race';
    this.world.setCircuitVisible(isCircuit);
    this.crowds.setBypassDispatches(
      this.storage.state.settings.profile === 'time-trial' || cleanMode === 'race' || cleanMode === 'collapse'
    );

    if (isCircuit || cleanMode === 'collapse') {
      this.simConfig.infiniteOverdrive = false;
      this.simConfig.gravityScale = 1.0;
      this.simConfig.airDragScale = 1.0;
      this.simConfig.practiceGrace = false;
      this.simConfig.crowdMode = 'reactive';
      this.simConfig.timeScale = 1.0;
      this.world.clearDynamicSpawns();
      this.restartRun();
    } else if (cleanMode === 'freeroam') {
      this.simConfig.infiniteOverdrive = false;
      this.simConfig.gravityScale = 1.0;
      this.simConfig.airDragScale = 1.0;
      this.simConfig.practiceGrace = false;
      this.simConfig.crowdMode = 'chaos';
      this.simConfig.timeScale = 1.0;
      this.raceSystem.reset({ active: false });
      this.rivalVisuals.reset([]);
      this.rogueSystem.reset({ active: true });
      this.collapseSystem.reset({ active: false, startZ: this.world.spawn.z });
      this.vfx.setCollapseState({ active: false });
    } else {
      this.raceSystem.reset({ active: false });
      this.rivalVisuals.reset([]);
      this.rogueSystem.reset({ active: false });
      this.rogueRig.root.visible = false;
      this.collapseSystem.reset({ active: false, startZ: this.world.spawn.z });
      this.vfx.setCollapseState({ active: false });
    }
    this.hud.syncSandboxUi(this._describeGhostStatus());
  }

  startRun(mode = 'freeroam') {
    this.sound.ensureUnlocked();
    const cleanMode = ['ranked', 'race', 'freeroam', 'sandbox', 'collapse'].includes(mode) ? mode : 'freeroam';
    this.simConfig.mode = cleanMode;
    this.simConfig.isSandbox = cleanMode === 'sandbox';
    this.simConfig.isFreeRoam = cleanMode === 'freeroam';
    const isCircuit = cleanMode === 'ranked' || cleanMode === 'race';
    this.world.setCircuitVisible(isCircuit);
    this.crowds.setBypassDispatches(
      this.storage.state.settings.profile === 'time-trial' || cleanMode === 'race' || cleanMode === 'collapse'
    );

    if (cleanMode !== 'sandbox') {
      this.simConfig.infiniteOverdrive = false;
      this.simConfig.gravityScale = 1.0;
      this.simConfig.airDragScale = 1.0;
      this.simConfig.practiceGrace = false;
      this.simConfig.crowdMode = cleanMode === 'freeroam' ? 'chaos' : 'reactive';
      this.simConfig.timeScale = 1.0;
    }
    this.mode = 'PLAYING';
    this.drawerPaused = false;
    this.debugFrozen = false;
    this.hud.showGameplay();
    this.hud.syncSandboxUi(this._describeGhostStatus());
    this.restartRun();
    this.input.setInSession(true);
    this.input.setGameplayActive(true);
  }

  restartRun() {
    try {
      this.mode = 'PLAYING';
      this.runElapsedMs = 0;
      this.runClockStarted = !(this.simConfig.mode === 'ranked' || this.simConfig.mode === 'race');
      this.runSplits = [];
      this._accumulator = 0;
      this._smoothCamY = null;
      this.world.resetCheckpointVisuals();
      this.world.clearRingChain();
      this.world.clearDynamicSpawns();
      const isCircuit = this.simConfig.mode === 'ranked' || this.simConfig.mode === 'race';
      const isCollapse = this.simConfig.mode === 'collapse';
      this.world.setCircuitVisible(isCircuit);
      this.world.updateStreaming(this.world.spawn.x, this.world.spawn.z, Infinity, 1);
      this.destruction.resetAllIntact();
      this.crowds.resetLiveEntities();
      this.traffic.resetAround(this.world.spawn.x, this.world.spawn.z);
      this.skyTransit.resetAround(this.world.spawn.x, this.world.spawn.z);
      this.controller.resetToSpawn(this.world.spawn);
      this.avatar.updateFromController(this.controller);
      this.vfx.resetTrails(this.avatar);
      this.vfx.setDraftCharge(0);
      this.collapseSystem.reset({ active: isCollapse, startZ: this.world.spawn.z });
      this.vfx.setCollapseState({
        active: isCollapse,
        wallZ: this.collapseSystem.wallZ,
        playerX: this.world.spawn.x,
        dangerFactor: 0,
      });
      this.replay.startRun(this.world.seedString, { usePaceFallback: this.simConfig.mode === 'ranked' });
      this.ghostRig.root.visible = false;
      this.raceSystem.reset({
        active: this.simConfig.mode === 'race',
        difficulty: this.storage.state.settings.rivalDifficulty || 'apex',
      });
      this.rivalVisuals.reset(this.raceSystem.rivals);
      this.rogueSystem.reset({ active: this.simConfig.mode === 'freeroam' });
      this.rogueRig.root.visible = false;
      if (this.gizmos.enabled) this.gizmos.rebuildStaticWireframes();
      const openName = this.hud.getOpenDrawerName();
      if (!openName) this.drawerPaused = false;
      this.input.setInSession(true);
      this.input.setGameplayActive(!openName || openName === 'debug');
      if (isCollapse) {
        this.vfx.triggerGradeBanner('OUTRUN THE COLLAPSE!', '#ff2e97', 1.25);
      }
    } catch (err) {
      this.hud.showError(`Restart recovery triggered: ${err?.message || err}`);
    } finally {
      this._lastRafTime = performance.now();
    }
  }

  enterTitleScreen() {
    this.mode = 'TITLE';
    this.drawerPaused = false;
    this.debugFrozen = false;
    this.input.setInSession(false);
    this.input.setGameplayActive(false);
    this.hud.closeAllDrawers(false);
    this.hud.showTitle();
  }

  warpToCheckpoint(idx) {
    const pt =
      idx < 0
        ? this.world.spawn
        : this.world.checkpoints[idx]
        ? {
            x: this.world.checkpoints[idx].x,
            y: this.world.checkpoints[idx].y + 0.3,
            z: this.world.checkpoints[idx].z,
            yaw: this.world.checkpoints[idx].yaw ?? Math.PI,
          }
        : this.world.spawn;

    this.world.updateStreaming(pt.x, pt.z, Infinity);
    this.controller.teleportTo(pt, true);
    this._smoothCamY = null;
    this.vfx.resetTrails(this.avatar);
    this.hud.pushToast(idx < 0 ? 'Warped to Grand Plaza' : `Warped to Checkpoint ${idx + 1}`, '#38bdf8');
  }

  handleSandboxSpawn(kind) {
    const px = this.controller.pos.x;
    const pz = this.controller.pos.z;
    if (
      this._lastSpawnOrigin &&
      Math.hypot(px - this._lastSpawnOrigin.x, pz - this._lastSpawnOrigin.z) < 2.5
    ) {
      this._spawnStreakCount = (this._spawnStreakCount || 0) + 1;
    } else {
      this._lastSpawnOrigin = { x: px, z: pz };
      this._spawnStreakCount = 0;
    }

    const slot = this._spawnStreakCount % 6;
    const dist = 7.5 + slot * 6.2;
    const fwdX = Math.sin(this.controller.yaw);
    const fwdZ = Math.cos(this.controller.yaw);
    const sideOffset = slot === 0 ? 0 : (slot % 2 === 1 ? 1 : -1) * 2.8;
    const x = px + fwdX * dist + fwdZ * sideOffset;
    const z = pz + fwdZ * dist - fwdX * sideOffset;
    const hit = this.physics.raycastDown(x, this.controller.pos.y + 4, z, 22);
    const y = hit ? hit.y : this.controller.pos.y;
    const pos = { x, y, z };

    if (kind === 't1') this.destruction.spawnProp(1, pos, this.controller.yaw);
    else if (kind === 't2') this.destruction.spawnProp(2, pos, this.controller.yaw);
    else if (kind === 't3') this.destruction.spawnProp(3, pos, this.controller.yaw);
    else if (kind === 'ramp') this.world.spawnLaunchRamp(pos, this.controller.yaw);
    else if (kind === 'boost') this.world.spawnBoostPad(pos, this.controller.yaw);
    else if (kind === 'ring') this.world.spawnSpeedRing(pos, this.controller.yaw);
    else if (kind === 'getaway') this.crowds.spawnGetawayAt(pos);
    else if (kind === 'civilian') this.crowds.spawnCivilianAt(pos);

    if (this.gizmos.enabled) this.gizmos.rebuildStaticWireframes();
    this.vfx.spawnShockwave(pos, 0x38bdf8, 4.4, 0.32);
    this.hud.pushToast(`Spawned ${kind.toUpperCase()} ahead`, '#ffb703');
  }

  handleSandboxResetWorld() {
    this.world.clearDynamicSpawns();
    this.destruction.resetAllIntact();
    this.crowds.resetLiveEntities();
    if (this.gizmos.enabled) this.gizmos.rebuildStaticWireframes();
    this.hud.pushToast('Props, spawns & crowds reset', '#38bdf8');
  }

  cycleWeather() {
    const keys = Object.keys(WEATHER_PRESETS);
    const idx = (keys.indexOf(this.vfx.currentWeather) + 1) % keys.length;
    const next = keys[idx];
    this.storage.updateSettings({ weather: next });
    const p = this.vfx.applyWeather(next);
    this.world.syncWaterEnvironment(p.fog, p.skyMid, p.fogNear, p.fogFar);
    this.hud.applySettingsToUi();
    const label = WEATHER_PRESETS[next].label;
    this.hud.pushToast(`Weather: ${label}`, '#ffb703');
    return label;
  }

  _describeGhostStatus() {
    const g = this.replay.activeGhost;
    if (!g || (g.seed && g.seed !== this.world.seedString)) {
      return `No ghost saved for seed ${this.world.seedString}`;
    }
    const label = g.isPaceGhost
      ? `Gold Pace Ghost (${(g.durationMs / 1000).toFixed(2)}s · ${g.seed})`
      : `${g.frames.length} frames (${(g.durationMs / 1000).toFixed(2)}s · ${g.seed})`;
    return `${label} · ${this.replay.ghostPlaybackEnabled ? 'ON' : 'OFF'}`;
  }

  _handleCircuitFinish() {
    if (this.mode !== 'PLAYING') return;
    this.mode = 'FINISHED';
    this.controller.bankFlowScore();
    this.sound.playFinish();
    this.vfx.spawnShockwave(this.controller.pos, 0xffb703, 13, 0.65);
    this.vfx.spawnSparkBurst(this.controller.pos, 0xffb703, 24, 14, 8);
    this.vfx.triggerScreenFlash(0xffb703, 0.32);
    this.input.setInSession(false);
    this.input.setGameplayActive(false);

    const cleanRating = this.destruction.getCleanChaosRating();
    const isRace = this.simConfig.mode === 'race';
    const standings = isRace ? this.raceSystem.getFinalStandings(this.runElapsedMs) : [];
    const playerStanding = standings.find((s) => s.isPlayer);
    const raceRank = playerStanding ? playerStanding.rank : this.raceSystem.playerRank;

    if (isRace && raceRank === 1) {
      this.storage.recordRaceWin(this.world.seedString, { isSandbox: this.simConfig.isSandbox });
    }

    const isOfficial = !this.simConfig.isSandbox && !this.simConfig.isFreeRoam && !this.controller.practiceGraceUsedInRun;
    const earnedMedal = isOfficial ? evaluateCircuitMedal(this.runElapsedMs, this.circuitMedalTimes) : null;
    let nextMedalHint = '';
    if (isOfficial && this.circuitMedalTimes) {
      if (!earnedMedal) {
        nextMedalHint = `BRONZE target: ${formatTimeMs(this.circuitMedalTimes.BRONZE)}`;
      } else {
        const idx = MEDAL_TIERS.findIndex((m) => m.id === earnedMedal.id);
        if (idx > 0) {
          const nextTier = MEDAL_TIERS[idx - 1];
          nextMedalHint = `Next ${nextTier.label}: ${formatTimeMs(this.circuitMedalTimes[nextTier.id])}`;
        } else {
          nextMedalHint = 'MAX TIER · ZERO ACE ACHIEVED';
        }
      }
    }

    const res = this.storage.recordRunResult(
      {
        timeMs: this.runElapsedMs,
        maxSpeed: this.controller.maxSpeedReached,
        cleanRating,
        rescues: this.crowds.stats.dispatchesCleared,
        seed: this.world.seedString,
        splits: this.runSplits.slice(),
        medal: earnedMedal?.id || null,
      },
      {
        isSandbox: this.simConfig.isSandbox || this.simConfig.isFreeRoam,
        practiceGraceUsed: this.controller.practiceGraceUsedInRun,
      }
    );

    if (res.isNewPB) {
      this.replay.saveCurrentAsGhost(this.world.seedString, false, this.runElapsedMs);
    }

    this.hud.showFinish({
      seed: this.world.seedString,
      timeMs: this.runElapsedMs,
      maxSpeed: this.controller.maxSpeedReached,
      cleanRating,
      flowScore: this.controller.flowScore,
      dispatchesCleared: this.crowds.stats.dispatchesCleared,
      isSandbox: this.simConfig.isSandbox,
      practiceGraceUsed: this.controller.practiceGraceUsedInRun,
      isNewPB: res.isNewPB,
      medal: earnedMedal,
      nextMedalHint,
      isRace,
      raceRank,
      standings,
      slingshots: this.raceSystem.slingshotsTriggered,
      overtakes: this.raceSystem.overtakesCount,
    });
  }

  _handleCollapseFinish(stats) {
    if (this.mode !== 'PLAYING') return;
    this.mode = 'FINISHED';
    this.controller.bankFlowScore();
    this.sound.playCollapseCaught();
    this.vfx.triggerScreenFlash(0xff2e97, 0.45);
    this._camShake = Math.max(this._camShake, 0.42);
    this.input.setInSession(false);
    this.input.setGameplayActive(false);

    const rec = this.storage.recordCollapseDistance(this.world.seedString, stats.distanceMeters);
    this.hud.showFinish({
      seed: this.world.seedString,
      timeMs: Math.round((stats.elapsedSec || 0) * 1000),
      maxSpeed: this.controller.maxSpeedReached,
      cleanRating: this.destruction.getCleanChaosRating(),
      flowScore: this.controller.flowScore,
      dispatchesCleared: this.crowds.stats.dispatchesCleared,
      isSandbox: false,
      practiceGraceUsed: false,
      isCollapse: true,
      isNewPB: rec.isNewPB,
      distanceMeters: stats.distanceMeters,
      bestDistance: rec.bestDistance,
      orbsCollected: stats.orbsCollected || 0,
      perfectLandings: stats.perfectLandings || 0,
    });
  }

  exportDiagnostics() {
    const report = this.storage.buildSanitizedDiagnostics(this._buildDebugStats());
    const json = JSON.stringify(report, null, 2);
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `velocity-zero-diagnostics-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.hud.pushToast('Sanitized JSON diagnostics exported', '#22c55e');
    } catch {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(json).catch(() => {});
        this.hud.pushToast('Diagnostics copied to clipboard', '#22c55e');
      }
    }
  }

  _buildDebugStats() {
    const info = this.renderer.info;
    const vfxStats = this.vfx.getPoolStats();
    const lj = this.controller.lastJumpAttempt;
    const ch = this.world.worldToChunk(this.controller.pos.x, this.controller.pos.z);
    return {
      FPS: `${Math.round(this.fps)} (${this.lastFrameMs.toFixed(1)} ms)`,
      'Sim Mode': `${this.simConfig.mode.toUpperCase()} @ ${this.simConfig.timeScale.toFixed(2)}x`,
      State: this.controller.isSinking
        ? 'SINKING (WATER)'
        : this.controller.isChargingLaunch
        ? `CHARGING (${Math.round(this.controller.launchCharge * 100)}%)`
        : this.controller.isGrinding
        ? 'RAIL GRIND'
        : this.controller.isWallClimbing
        ? '90° WALL-CLIMB'
        : this.controller.isOnWater
        ? 'HYDRO-RUN (WATER)'
        : this.controller.isGrounded
        ? 'GROUNDED (0ms coyote)'
        : 'AIRBORNE',
      'Race / Draft': this.raceSystem.active
        ? `P${this.raceSystem.playerRank}/${this.raceSystem.totalRacers} · Draft ${Math.round(this.raceSystem.draftCharge * 100)}%`
        : this.collapseSystem.active
        ? `Dist ${Math.round(this.collapseSystem.distanceMeters)}m · Lead ${Math.round(this.collapseSystem.leadMeters)}m`
        : `Draft ${Math.round(this.raceSystem.draftCharge * 100)}%`,
      'Ground Ray': this.controller.groundHit
        ? `${this.controller.groundHit.distance.toFixed(3)}m (${this.controller.groundHit.tag})`
        : 'NONE',
      'Last Jump': `${lj.allowed ? 'ALLOWED' : 'REJECTED'} (air ${lj.airTimeMs}ms${lj.practiceGraceUsed ? ' GRACE' : ''})`,
      Position: `${this.controller.pos.x.toFixed(1)}, ${this.controller.pos.y.toFixed(1)}, ${this.controller.pos.z.toFixed(1)}`,
      'Chunk Coords': `(${ch.cx}, ${ch.cz}) · ${this.world.loadedChunks.size} live (+${this.world.totalChunksGenerated}/-${this.world.totalChunksUnloaded})`,
      'Culling / LOD': (() => {
        const cs = this.world.culler?.stats;
        if (!cs) return 'N/A';
        return `${cs.visibleChunks} draw (L0:${cs.lod0Chunks} L1:${cs.lod1Chunks}) · Frust-${cs.frustumCulled} · Occ-${cs.occlusionCulled}`;
      })(),
      'Impostors (L2)': `${this.world.skylineImpostors?.activeCount || 0} horizon towers (1 draw)`,
      'Quantized VRAM': `${(this.world.activeQuantizedBytes / 1024).toFixed(0)} KB / ${(
        this.world.activeUnquantizedBytes / 1024
      ).toFixed(0)} KB (-${Math.round(
        (1 - this.world.activeQuantizedBytes / Math.max(1, this.world.activeUnquantizedBytes)) * 100
      )}%)`,
      'KUBO Asset VRAM': (() => {
        const kv = getKuboVramStats();
        return `${(kv.quantizedBytes / 1024).toFixed(0)} KB / ${(kv.unquantizedBytes / 1024).toFixed(0)} KB (-${kv.savingsPct}%)`;
      })(),
      'Sky Transit': (() => {
        const st = this.skyTransit.getStats();
        return `${st.monorailCars} rail cars · ${st.choppers} choppers`;
      })(),
      'Active Voxels': `${this.world.activeVoxelCount} (${this.world.seedString})`,
      Colliders: `${this.physics.solids.length} box · ${this.physics.ramps.length} ramp · ${this.physics.waterZones.length} water`,
      'Draw Calls': String(info.render.calls),
      Triangles: String(info.render.triangles),
      'Debris Pool': `${this.destruction.getActiveDebrisCount()}/${this.destruction.getMaxDebrisCount()} (1 draw)`,
      'Contact Shadows': `${this.contactShadows?.activeCount || 0} baked discs (1 draw)`,
      'VFX Pools': `LT ${vfxStats.lightning} · SW ${vfxStats.shockwaves} · SP ${vfxStats.sparks} (1 draw)`,
      'Audio Voices': String(this.sound.getActiveVoiceCount()),
    };
  }

  _stepSimulationTick(dt, worldDt = dt) {
    const input = this.input.sampleForTick(dt);
    if (!this.runClockStarted) {
      const hasAction =
        Math.abs(input.moveX) > 0.05 ||
        Math.abs(input.moveY) > 0.05 ||
        input.jumpJustPressed ||
        input.boostHeld ||
        input.dashJustPressed;
      if (hasAction) {
        this.runClockStarted = true;
      }
    }
    this.destruction.checkShattersBeforeMove(this.controller);
    this.controller.step(dt, input);

    // Collect floating Neon Speed-Orbs (inFAMOUS-inspired rooftop & avenue speed chains!)
    const orbs = this.world.collectSpeedOrbs(this.controller.pos.x, this.controller.pos.y, this.controller.pos.z, worldDt);
    for (let i = 0; i < orbs.length; i++) {
      this.controller.applySpeedOrb(orbs[i]);
    }

    // Siphon Overdrive lightning from glowing KUBO streetlamps while running past at speed!
    if (this.controller.horizontalSpeed >= 20 && this.controller.overdrive < 99) {
      const node = this.world.sampleSiphonNode(
        this.controller.pos.x,
        this.controller.pos.y,
        this.controller.pos.z,
        worldDt
      );
      if (node) this.controller.applySiphonPulse(node);
    }

    const ghostSample = this.replay.sampleGhost(this.runElapsedMs, this.world.seedString);
    if (this.runClockStarted) {
      this.raceSystem.step(dt, this.controller, this.runElapsedMs, ghostSample);
    }
    if (this.collapseSystem.active) {
      this.collapseSystem.step(worldDt, this.controller);
    }
    this.rogueSystem.step(worldDt, this.controller, this.physics, {
      enabled: this.simConfig.mode === 'freeroam',
      actJustPressed: input.actJustPressed,
    });
    this.traffic.update(worldDt, dt, this.controller);
    this.skyTransit.update(worldDt, dt, this.controller, this.collapseSystem.active);
    this.world.tickRingChain(worldDt);
    this.destruction.update(worldDt, this.controller);
    this.crowds.update(worldDt, this.controller, input.actJustPressed, this.worldTimeSec);
    if (this.runClockStarted) {
      this.runElapsedMs += dt * 1000;
      this.replay.captureTick(this.controller, this.runElapsedMs, dt * 1000);
    }
  }

  _updateCameraAndRender(frameDt, worldFrameDt = frameDt) {
    const activeSpd = this.controller.isWallClimbing ? this.controller.speed : this.controller.horizontalSpeed;
    this.world.update(this.worldTimeSec, this.controller.pos, activeSpd, this.controller.yaw);

    if (this.mode === 'TITLE') {
      const a = this.totalTimeSec * 0.14;
      const radius = 148;
      this.camera.fov += (62 - this.camera.fov) * 0.08;
      this.camera.updateProjectionMatrix();
      this.camera.up.set(0, 1, 0);
      // Showcase the sunlit Grand Solar Lake, Monumental Suspension Bridge, and NYC/SF/Tokyo skyline!
      this.camera.position.set(Math.sin(a) * radius, 64 + Math.sin(a * 1.4) * 7, -145 + Math.cos(a) * radius);
      this.camera.lookAt(0, 26, -175);
      this.avatar.updateFromController(this.controller);
      this.vfx._updatePeripheralMotionBlur(0, false);
    } else {
      // Minecraft-style frame-budgeted infinite chunk streaming around runner!
      const changed = this.world.updateStreaming(this.controller.pos.x, this.controller.pos.z, 2);
      if (changed && this.gizmos.enabled) {
        this.gizmos.rebuildStaticWireframes();
      }

      this.avatar.updateFromController(this.controller);
      const ghostSample = this.replay.sampleGhost(this.runElapsedMs, this.world.seedString);
      this.ghostRig.updateFromGhostSample(ghostSample, this.totalTimeSec);
      const rogue = this.rogueSystem.rogue;
      if (rogue) {
        this.rogueRig.updateFromGhostSample(
          { x: rogue.pos.x, y: rogue.pos.y, z: rogue.pos.z, yaw: rogue.yaw, speed: rogue.speed, tierIdx: 2 },
          this.totalTimeSec
        );
        if (rogue.trail && rogue.trail.length >= 2) {
          const pts = rogue.trail;
          const n = Math.min(26, pts.length);
          const posArr = this._rogueTrailPositions;
          for (let i = 0; i < n; i++) {
            posArr[i * 3] = pts[i].x;
            posArr[i * 3 + 1] = pts[i].y;
            posArr[i * 3 + 2] = pts[i].z;
          }
          const attr = this.rogueTrailLine.geometry.getAttribute('position');
          attr.needsUpdate = true;
          this.rogueTrailLine.geometry.setDrawRange(0, n);
          this.rogueTrailLine.visible = true;
        } else {
          this.rogueTrailLine.visible = false;
        }
        if (Math.random() < 0.45) {
          this.vfx.spawnSparkBurst(
            { x: rogue.pos.x, y: rogue.pos.y + 0.9, z: rogue.pos.z },
            0xff2e55,
            1,
            5.0,
            2.5
          );
        }
      } else {
        this.rogueRig.root.visible = false;
        this.rogueTrailLine.visible = false;
      }
      this.rivalVisuals.update(frameDt, this.raceSystem);
      this.contactShadows.update({
        controller: this.controller,
        crowds: this.crowds,
        destruction: this.destruction,
        raceSystem: this.raceSystem,
      });

      this._fovKick *= Math.max(0, 1 - 7.5 * frameDt);
      const focusFovTighten = (this.controller.focusFactor || 0) * 4.5;
      const targetFov = Math.max(
        60,
        Math.min(
          108,
          68 + Math.min(34, activeSpd * 0.44) + (this.controller.isBoosting ? 5 : 0) + this._fovKick - focusFovTighten
        )
      );
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, 11 * frameDt);
      this.camera.updateProjectionMatrix();

      const wallOff =
        (this.controller.isWallSliding || this.controller.isWallRunning) && this.controller.wallNormal ? 0.28 : 0;
      const ox = this.controller.pos.x + (wallOff ? this.controller.wallNormal.x * wallOff : 0);
      const rawOy = this.controller.pos.y + (this.controller.isSliding ? 1.08 : 1.65) - this.controller.cameraDip;
      // Smooth camera Y continuously (gentle over small curbs, responsive on jumps/drops — never hard-snaps!)
      if (this._smoothCamY === null || Math.abs(rawOy - this._smoothCamY) > 12.0) {
        this._smoothCamY = rawOy;
      } else {
        const yDelta = Math.abs(rawOy - this._smoothCamY);
        const yRate = yDelta > 0.85 ? 24 : 15;
        this._smoothCamY += (rawOy - this._smoothCamY) * (1 - Math.exp(-yRate * frameDt));
      }
      const oy = this._smoothCamY;
      const oz = this.controller.pos.z + (wallOff ? this.controller.wallNormal.z * wallOff : 0);

      // Speed- & turn-responsive camera distance with smooth easing (no abrupt close-snap on sudden stop!)
      const bankPull = Math.abs(this.controller.bankAngle) * 1.5;
      const targetDist = 6.4 + Math.min(3.4, activeSpd * 0.04) + bankPull;
      if (this._smoothCamDist === undefined) {
        this._smoothCamDist = targetDist;
      } else {
        this._smoothCamDist += (targetDist - this._smoothCamDist) * Math.min(1, 8.5 * frameDt);
      }
      const idealDist = this._smoothCamDist;
      const camYaw = this.controller.cameraYaw;
      const camPitch = this.controller.cameraPitch;
      const horizDist = Math.cos(camPitch) * idealDist;
      const normalX = ox + Math.sin(camYaw) * horizDist;
      const normalY = oy + Math.sin(camPitch) * idealDist + 0.58;
      const normalZ = oz + Math.cos(camYaw) * horizDist;
      const normalLookX = ox - Math.sin(camYaw) * 5.2;
      const normalLookY = oy + 0.28;
      const normalLookZ = oz - Math.cos(camYaw) * 5.2;

      if (this.controller.isWallClimbing && this.controller.wallNormal) {
        this._lastWallNormal = { ...this.controller.wallNormal };
      }
      const targetWallBlend = this.controller.isWallClimbing ? 1 : 0;
      this._wallCamBlend += (targetWallBlend - this._wallCamBlend) * Math.min(1, 10.5 * frameDt);

      let desiredX = normalX;
      let desiredY = normalY;
      let desiredZ = normalZ;
      let lookX = normalLookX;
      let lookY = normalLookY;
      let lookZ = normalLookZ;

      if (this._wallCamBlend > 0.01 && this._lastWallNormal) {
        const b = this._wallCamBlend;
        const n = this._lastWallNormal;
        const backDist = 8.4 + Math.min(2.6, activeSpd * 0.03);
        desiredX = normalX + (ox + n.x * backDist - normalX) * b;
        desiredY = normalY + (oy - 2.6 - normalY) * b;
        desiredZ = normalZ + (oz + n.z * backDist - normalZ) * b;
        lookX = normalLookX + (ox - n.x * 2.5 - normalLookX) * b;
        lookY = normalLookY + (oy + 6.5 - normalLookY) * b;
        lookZ = normalLookZ + (oz - n.z * 2.5 - normalLookZ) * b;
      }

      const rawFrac = this.physics.castCameraRay(ox, oy, oz, desiredX, desiredY, desiredZ, 0.36);
      if (this._smoothCamFrac === undefined || rawFrac < this._smoothCamFrac) {
        // Instant pull-in to avoid ever clipping through walls, smooth pull-out when unobstructed
        this._smoothCamFrac = rawFrac;
      } else {
        this._smoothCamFrac += (rawFrac - this._smoothCamFrac) * Math.min(1, 9.0 * frameDt);
      }
      const frac = this._smoothCamFrac;
      let finalX = ox + (desiredX - ox) * frac;
      let finalY = oy + (desiredY - oy) * frac;
      let finalZ = oz + (desiredZ - oz) * frac;

      if (this._camShake > 0.005) {
        finalX += (Math.random() - 0.5) * this._camShake;
        finalY += (Math.random() - 0.5) * this._camShake;
        this._camShake *= Math.max(0, 1 - 12 * frameDt);
      }

      let targetRoll = this.controller.bankAngle * 0.18;
      if (this.controller.isWallRunning && this.controller.wallNormal) {
        const rightX = Math.cos(camYaw);
        const rightZ = -Math.sin(camYaw);
        const side = this.controller.wallNormal.x * rightX + this.controller.wallNormal.z * rightZ;
        targetRoll = side > 0 ? -0.18 : 0.18;
      }
      this._camRoll += (targetRoll - this._camRoll) * Math.min(1, 13 * frameDt);
      this.camera.up.set(Math.sin(this._camRoll), Math.cos(this._camRoll), 0);

      // Zero-lag hard-locked camera position & smooth lookAt so high-speed whip turns stay razor-centered!
      this.camera.position.set(finalX, finalY, finalZ);
      this._camLookAt.set(lookX, lookY, lookZ);
      this.camera.lookAt(this._camLookAt);

      this._camOrigin.set(ox, oy, oz);
      this._camActual.set(finalX, finalY, finalZ);

      this.vfx.setDraftCharge(this.raceSystem.draftCharge);
      this.vfx.setCollapseState({
        active: this.collapseSystem.active,
        wallZ: this.collapseSystem.wallZ,
        playerX: this.controller.pos.x,
        dangerFactor: this.collapseSystem.dangerFactor,
      });
      if (this.collapseSystem.active && this.collapseSystem.dangerFactor > 0.35) {
        this._camShake = Math.max(this._camShake, this.collapseSystem.dangerFactor * 0.08);
      }
      this.vfx.update(frameDt, this.controller, this.avatar, this.camera, worldFrameDt);
      this.sound.updateWind(activeSpd, this.controller.isBoosting, {
        focusFactor: this.controller.focusFactor,
        draftCharge: this.raceSystem.draftCharge,
        launchCharge: this.controller.isChargingLaunch ? this.controller.launchCharge : 0,
        collapseDanger: this.collapseSystem.active ? this.collapseSystem.dangerFactor : 0,
        isGrinding: this.controller.isGrinding,
        isWallSliding: this.controller.isWallSliding,
        comboCount: this.controller.comboCount,
      });

      // 3D Stereo Doppler Rival Pass-By Whooshes!
      if (this.raceSystem.active && this.raceSystem.rivals.length > 0) {
        const camRightX = Math.cos(camYaw);
        const camRightZ = -Math.sin(camYaw);
        for (const r of this.raceSystem.rivals) {
          const prevCd = this._rivalWhooshCooldowns.get(r.id) || 0;
          if (prevCd > 0) {
            this._rivalWhooshCooldowns.set(r.id, Math.max(0, prevCd - frameDt));
            continue;
          }
          const dx = r.pos.x - ox;
          const dz = r.pos.z - oz;
          const d = Math.hypot(dx, dz);
          if (d < 8.5 && Math.abs(r.pos.y - this.controller.pos.y) < 4.5) {
            const relV = Math.hypot(r.vel.x - this.controller.vel.x, r.vel.z - this.controller.vel.z);
            if (relV > 8) {
              const pan = Math.max(-0.9, Math.min(0.9, (dx * camRightX + dz * camRightZ) / 6.5));
              this.sound.playRivalWhoosh(relV, pan);
              this._rivalWhooshCooldowns.set(r.id, 1.8);
            }
          }
        }
      }

      this.gizmos.update(this.controller, this._camOrigin, this._camActual);

      // Compute primary directional compass waypoint + 3D vertical elevation delta
      let wpTarget = null;
      if (this.simConfig.mode === 'ranked' || this.simConfig.mode === 'race') {
        const nextIdx = this.controller.getNextUnpassedCheckpointIndex(this.world.checkpoints.length);
        if (nextIdx >= 0) {
          const cp = this.world.checkpoints[nextIdx];
          wpTarget = { x: cp.x, y: cp.y ?? 0, z: cp.z, label: `CP ${nextIdx + 1}`, color: '#00e5ff' };
        } else {
          wpTarget = { x: this.world.finish.x, y: this.world.finish.y ?? 0, z: this.world.finish.z, label: 'FINISH', color: '#ffb703' };
        }
      } else if (this.rogueSystem.rogue) {
        const rg = this.rogueSystem.rogue;
        wpTarget = { x: rg.pos.x, y: rg.pos.y ?? 0, z: rg.pos.z, label: 'ROGUE', color: '#ff2e55' };
      } else if (this.crowds.nearestDispatchInfo) {
        const d = this.crowds.nearestDispatchInfo;
        wpTarget = {
          x: d.x,
          y: d.y ?? 0,
          z: d.z,
          label: d.label.split(' ')[0],
          color: `#${d.colorHex.toString(16).padStart(6, '0')}`,
        };
      } else if (this.replay.routeMarker) {
        wpTarget = {
          x: this.replay.routeMarker.x,
          y: this.replay.routeMarker.y ?? 0,
          z: this.replay.routeMarker.z,
          label: 'MARKER',
          color: '#38bdf8',
        };
      }

      let waypoint = null;
      if (wpTarget) {
        const dx = wpTarget.x - this.controller.pos.x;
        const dz = wpTarget.z - this.controller.pos.z;
        const dist = Math.round(Math.hypot(dx, dz));
        // Camera forward is (-sin(camYaw), -cos(camYaw)); right is (cos(camYaw), -sin(camYaw))
        const fwdDot = dx * -Math.sin(camYaw) + dz * -Math.cos(camYaw);
        const rightDot = dx * Math.cos(camYaw) + dz * -Math.sin(camYaw);
        const relDeg = (Math.atan2(rightDot, fwdDot) * 180) / Math.PI;
        const altDelta = (wpTarget.y ?? 0) - this.controller.pos.y;
        waypoint = { label: wpTarget.label, distance: dist, relDeg, altDelta, color: wpTarget.color };
      }

      // Live Ranked Pace Gap vs Gold Pace Ghost or PB Ghost (negative = ahead!)
      let ghostDeltaSec = null;
      if (this.simConfig.mode === 'ranked' && this.runClockStarted && ghostSample && !ghostSample.done && wpTarget) {
        const playerToWp = Math.hypot(wpTarget.x - this.controller.pos.x, wpTarget.z - this.controller.pos.z);
        const ghostToWp = Math.hypot(wpTarget.x - ghostSample.x, wpTarget.z - ghostSample.z);
        const refSpeed = Math.max(26, ghostSample.speed || 46);
        ghostDeltaSec = Math.max(-99, Math.min(99, (playerToWp - ghostToWp) / refSpeed));
      }

      const activeNearestAct = this.rogueSystem.rogue?.lockOn
        ? { id: this.rogueSystem.rogue.id, inRange: true, verb: 'LOCK-ON [X/F]' }
        : this.crowds.nearestDispatchInfo;

      const ch = this.world.worldToChunk(this.controller.pos.x, this.controller.pos.z);
      const perks = this.controller.getFlowPerks();
      this.hud.updateTelemetry({
        speed: activeSpd,
        tier: this.controller.tier,
        overdrive: this.controller.overdrive,
        elapsedMs: this.runElapsedMs,
        runClockStarted: this.runClockStarted,
        ghostDeltaSec,
        isFreeRoam: this.simConfig.isFreeRoam,
        isRace: this.simConfig.mode === 'race',
        isCollapse: this.simConfig.mode === 'collapse',
        collapseDist: Math.round(this.collapseSystem.distanceMeters || 0),
        collapseLead: Math.max(0, Math.round(this.collapseSystem.leadMeters || 0)),
        raceRank: this.raceSystem.playerRank,
        totalRacers: this.raceSystem.totalRacers,
        isDrafting: this.raceSystem.isDrafting,
        draftCharge: this.raceSystem.draftCharge,
        draftTargetName: this.raceSystem.draftTargetName,
        chunkLabel: `${ch.cx},${ch.cz}`,
        checkpointsPassed: this.controller.getPassedCheckpointCount(),
        checkpointsTotal: this.world.checkpoints.length,
        cleanRating: this.destruction.getCleanChaosRating(),
        isGrounded: this.controller.isGrounded,
        isOnWater: this.controller.isOnWater,
        isSinking: this.controller.isSinking,
        isGrinding: this.controller.isGrinding,
        isWallRunning: this.controller.isWallRunning,
        isWallClimbing: this.controller.isWallClimbing,
        isWallSliding: this.controller.isWallSliding,
        isFocusing: this.controller.isFocusing,
        dashReady: this.controller.dashCooldown <= 0 && (this.simConfig.infiniteOverdrive || this.controller.overdrive >= 22),
        dispatchesCleared: this.crowds.stats.dispatchesCleared,
        comboCount: this.controller.comboCount,
        flowScore: this.controller.flowScore,
        pendingFlowScore: this.controller.pendingFlowScore,
        flowPerkTier: perks.tierName,
        styleColor: perks.styleColor,
        nearestDispatch: activeNearestAct,
        cameraYaw: camYaw,
        waypoint,
      });

      this.minimap?.render(frameDt, {
        controller: this.controller,
        world: this.world,
        raceSystem: this.raceSystem,
        rogue: this.rogueSystem.rogue,
        ghostSample,
        crowds: this.crowds,
        simConfig: this.simConfig,
        timeSec: this.totalTimeSec,
      });
    }

    // Run per-frame Frustum Culling, 2.5D Skyscraper Occlusion Culling & LOD0/LOD1 toggling!
    this.world.updateVisibility(this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  _startLoop() {
    const loop = (now) => {
      this._rafId = requestAnimationFrame(loop);
      if (this.tabHidden || this.contextLost) {
        this._lastRafTime = now;
        return;
      }

      const rawDt = Math.max(0, (now - this._lastRafTime) / 1000);
      // Throttle idle Title Screen / unfocused window to ~20-24 FPS so background tabs never starve CPU/WebGL!
      if ((this.mode === 'TITLE' || !this.windowFocused) && !this.debugFrozen) {
        this._idleRenderAccum += rawDt;
        const idleStep = this.windowFocused ? 0.042 : 0.1;
        if (this._idleRenderAccum < idleStep) {
          this._lastRafTime = now;
          return;
        }
        this._idleRenderAccum = 0;
      }
      this._lastRafTime = now;
      this.lastFrameMs = rawDt * 1000;

      this._fpsFrames++;
      this._fpsTimer += rawDt;
      if (this._fpsTimer >= 0.4) {
        this.fps = this._fpsFrames / this._fpsTimer;
        this._fpsFrames = 0;
        this._fpsTimer = 0;
      }

      const clampedDt = Math.min(MAX_FRAME_DT, rawDt);
      this.totalTimeSec += clampedDt;
      let worldFrameDt = clampedDt;

      if (this.mode === 'PLAYING' && !this.drawerPaused && !this.debugFrozen) {
        const focusEdge = Boolean(this.input.actionState.focusJustPressed);
        this.input.actionState.focusJustPressed = false;
        const worldScale = this.controller.updateFocusRealtime(clampedDt, this.input.isFocusHeld(), focusEdge);
        const playerScale = this.controller.getPlayerTimeScale();
        const worldRatio = playerScale > 1e-4 ? worldScale / playerScale : 1.0;
        worldFrameDt = clampedDt * worldScale;
        this.worldTimeSec += worldFrameDt;

        this._accumulator += clampedDt * playerScale;
        let steps = 0;
        while (this._accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
          this._stepSimulationTick(FIXED_DT, FIXED_DT * worldRatio);
          this._accumulator -= FIXED_DT;
          steps++;
        }
        if (steps === MAX_SUBSTEPS) this._accumulator = 0;
      } else {
        this.worldTimeSec += clampedDt;
      }

      this._updateCameraAndRender(clampedDt, worldFrameDt);

      this._debugUiTimer += clampedDt;
      if (this._debugUiTimer >= 0.12) {
        this._debugUiTimer = 0;
        this.hud.updateDebugPanel(this._buildDebugStats());
      }
    };

    this._rafId = requestAnimationFrame(loop);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__VELOCITY_ZERO_APP__ = new GameApp();
});
