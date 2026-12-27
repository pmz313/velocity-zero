import { generateRandomSeedString } from '../world/VoxelCityFramework.js';
import { WEATHER_PRESETS } from '../vfx/VfxPool.js';

export function formatTimeMs(ms) {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatSplitDeltaMs(deltaMs) {
  const sign = deltaMs <= 0 ? '-' : '+';
  const absSec = Math.abs(deltaMs) / 1000;
  return `${sign}${absSec.toFixed(2)}s`;
}

const COMPASS_CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/**
 * Split-layer HUD & native <dialog> Drawer Controller for Infinite Voxel Metropolis.
 */
export class HudController {
  constructor({ storage, simConfig, callbacks }) {
    this.storage = storage;
    this.simConfig = simConfig;
    this.cb = callbacks;
    this._lastTelemetry = {};
    this._splitTimer = null;
    this.photoMode = false;

    this._cacheElements();
    this._bindEvents();
    this.applySettingsToUi();
    this.refreshTitlePb();
  }

  _cacheElements() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hudRoot: $('hud-root'),
      titleOverlay: $('title-overlay'),
      finishOverlay: $('finish-overlay'),
      errorBanner: $('error-banner'),
      errorText: $('error-text'),
      errorDismiss: $('error-dismiss'),

      titlePbText: $('title-pb-text'),
      titleSeedInput: $('title-seed-input'),
      titleSeedRandom: $('title-seed-random'),
      titleSeedApply: $('title-seed-apply'),
      seedPresets: document.querySelectorAll('[data-seed-preset]'),
      btnTitleMute: $('btn-title-mute'),
      btnTitleMuteLabel: $('btn-title-mute-label'),
      btnLaunchRanked: $('btn-launch-ranked'),
      btnLaunchFreeroam: $('btn-launch-freeroam'),
      btnLaunchSandbox: $('btn-launch-sandbox'),
      profileSegs: document.querySelectorAll('[data-profile-choice]'),
      touchSegs: document.querySelectorAll('[data-touch-choice]'),

      // Top HUD bar
      seedBadge: $('hud-seed-badge'),
      modeBadge: $('hud-mode-badge'),
      graceBadge: $('hud-grace-badge'),
      timerValue: $('hud-timer'),
      cpValue: $('hud-checkpoints'),
      cleanValue: $('hud-clean-rating'),

      btnRestart: $('btn-hud-restart'),
      btnSandbox: $('btn-hud-sandbox'),
      btnDebug: $('btn-hud-debug'),
      btnMute: $('btn-hud-mute'),
      btnMuteLabel: $('btn-hud-mute-label'),
      btnPause: $('btn-hud-pause'),
      btnHudRestore: $('btn-hud-restore'),

      // Mid HUD & Compass
      hudCompass: $('hud-compass'),
      compassHeading: $('compass-heading'),
      compassWaypoint: $('compass-waypoint'),
      compassArrow: $('compass-arrow'),
      compassWpLabel: $('compass-wp-label'),
      compassIdle: $('compass-idle'),
      splitDeltaPill: $('split-delta-pill'),
      dispatchBanner: $('dispatch-banner'),
      dispatchDot: $('dispatch-dot'),
      dispatchText: $('dispatch-text'),
      comboPill: $('combo-pill'),
      contextActBtn: $('context-act-prompt'),
      contextActLabel: $('context-act-label'),
      toastFeed: $('toast-feed'),

      // Bottom Telemetry + SVG Arc Gauge
      speedNum: $('hud-speed-num'),
      speedArc: $('hud-speed-arc'),
      tierPill: $('hud-tier-pill'),
      overdriveFill: $('hud-overdrive-fill'),
      groundDot: $('hud-ground-dot'),
      groundLabel: $('hud-ground-label'),
      rescuesLabel: $('hud-rescues-label'),

      // Touch Controls
      stickBase: $('touch-stick-base'),
      stickKnob: $('touch-stick-knob'),
      padJump: $('touch-pad-jump'),
      padBoost: $('touch-pad-boost'),
      padSlide: $('touch-pad-slide'),
      padAct: $('touch-pad-act'),

      // Pause Drawer
      pauseDrawer: $('pause-drawer'),
      pauseClose: $('pause-close'),
      pauseResume: $('pause-resume'),
      pauseRestart: $('pause-restart'),
      pauseOpenSandbox: $('pause-open-sandbox'),
      pauseMuteBtn: $('pause-mute-btn'),
      pauseToTitle: $('pause-to-title'),
      pauseSeedInput: $('pause-seed-input'),
      pauseSeedRandom: $('pause-seed-random'),
      pauseSeedApply: $('pause-seed-apply'),
      pauseModeSelect: $('pause-mode-select'),
      pauseProfileSelect: $('pause-profile-select'),
      pauseDprSelect: $('pause-dpr-select'),
      pauseTouchSelect: $('pause-touch-select'),
      pauseWeatherSelect: $('pause-weather-select'),
      pauseVolume: $('pause-volume'),
      pauseVolumeVal: $('pause-volume-val'),
      pauseMouseSens: $('pause-mouse-sens'),
      pauseMouseSensVal: $('pause-mouse-sens-val'),
      pauseDeadzone: $('pause-deadzone'),
      pauseDeadzoneVal: $('pause-deadzone-val'),
      pauseAutoFollow: $('pause-autofollow'),

      // Sandbox Drawer
      sandboxDrawer: $('sandbox-drawer'),
      sandboxClose: $('sandbox-close'),
      sbxInlineStatus: $('sbx-inline-status'),
      sbxRankedGuard: $('sbx-ranked-guard'),
      sbxConfirmSwitch: $('sbx-confirm-switch'),
      sbxEnterBtn: $('sbx-enter-btn'),
      sbxWeatherBtn: $('sbx-weather-btn'),
      sbxTabs: document.querySelectorAll('[data-sbx-tab]'),
      sbxPanes: document.querySelectorAll('[data-sbx-pane]'),
      sbxInfOverdrive: $('sbx-inf-overdrive'),
      sbxGravity: $('sbx-gravity'),
      sbxGravityVal: $('sbx-gravity-val'),
      sbxAirDrag: $('sbx-air-drag'),
      sbxAirDragVal: $('sbx-air-drag-val'),
      sbxPracticeGrace: $('sbx-practice-grace'),
      sbxCrowdMode: $('sbx-crowd-mode'),
      sbxTimeScale: $('sbx-time-scale'),
      sbxTimeScaleVal: $('sbx-time-scale-val'),
      sbxCheckpointWarps: $('sbx-checkpoint-warps'),
      sbxGhostStatus: $('sbx-ghost-status'),

      // Debug Drawer
      debugDrawer: $('debug-drawer'),
      debugClose: $('debug-close'),
      dbgGizmosToggle: $('dbg-gizmos-toggle'),
      dbgTimeScale: $('dbg-time-scale'),
      dbgTimeScaleVal: $('dbg-time-scale-val'),
      dbgStepPause: $('dbg-step-pause'),
      dbgStepTick: $('dbg-step-tick'),
      dbgExportJson: $('dbg-export-json'),
      dbgResetSaves: $('dbg-reset-saves'),
      dbgKv: $('dbg-kv-grid'),

      // Finish Modal
      finishTitle: $('finish-title'),
      finishSub: $('finish-subtitle'),
      finishStats: $('finish-stats-grid'),
      finishReplay: $('finish-btn-replay'),
      finishSaveGhost: $('finish-btn-save-ghost'),
      finishTitleBtn: $('finish-btn-title'),
    };
  }

  getTouchElements() {
    return {
      stickBase: this.el.stickBase,
      stickKnob: this.el.stickKnob,
      btnJump: this.el.padJump,
      btnBoost: this.el.padBoost,
      btnSlide: this.el.padSlide,
      btnAct: this.el.padAct,
    };
  }

  refreshTitlePb(seedOverride = null) {
    const seed = seedOverride || this.storage.state.settings.citySeed || 'SOLAR-777';
    const rec = this.storage.getRecordForSeed(seed);
    if (this.el.titlePbText) {
      this.el.titlePbText.textContent = rec
        ? `PB (${rec.seed}) ${formatTimeMs(rec.bestTimeMs)} · ${rec.cleanRating}`
        : `RANKED PB (${seed}) · NOT SET YET`;
    }
  }

  setSandboxStatus(msg) {
    if (this.el.sbxInlineStatus) {
      this.el.sbxInlineStatus.textContent = msg;
    }
  }

  setPhotoMode(hidden) {
    this.photoMode = Boolean(hidden);
    this.el.hudRoot.classList.toggle('photo-hidden', this.photoMode);
  }

  togglePhotoMode() {
    this.setPhotoMode(!this.photoMode);
    if (!this.photoMode) {
      this.pushToast('HUD restored (H to hide)', '#00e5ff');
    }
  }

  showSplitDelta(deltaMs) {
    if (!this.el.splitDeltaPill) return;
    const isAhead = deltaMs <= 0;
    this.el.splitDeltaPill.textContent = `SPLIT ${formatSplitDeltaMs(deltaMs)}`;
    this.el.splitDeltaPill.className = `split-delta-pill ${isAhead ? 'is-ahead' : 'is-behind'}`;
    if (this._splitTimer) clearTimeout(this._splitTimer);
    this._splitTimer = setTimeout(() => {
      this.el.splitDeltaPill?.classList.add('is-hidden');
    }, 2800);
  }

  _bindEvents() {
    this.el.errorDismiss.addEventListener('click', () => {
      this.el.errorBanner.classList.add('is-hidden');
    });

    const toggleMuteAll = () => {
      this.cb.onToggleMute();
      this.applySettingsToUi();
    };

    const applySeed = (rawSeed, closeDrawersAfter = false) => {
      const cleaned = String(rawSeed || '').trim().toUpperCase().slice(0, 32) || 'SOLAR-777';
      this.storage.updateSettings({ citySeed: cleaned });
      this.syncSeedUi(cleaned);
      this.refreshTitlePb(cleaned);
      if (closeDrawersAfter) this.closeAllDrawers(false);
      this.cb.onSeedChanged(cleaned);
    };

    this.el.titleSeedRandom?.addEventListener('click', () => applySeed(generateRandomSeedString(), false));
    this.el.titleSeedApply?.addEventListener('click', () => applySeed(this.el.titleSeedInput?.value, false));
    this.el.titleSeedInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) applySeed(this.el.titleSeedInput.value, false);
    });
    this.el.seedPresets.forEach((btn) => {
      btn.addEventListener('click', () => applySeed(btn.dataset.seedPreset, false));
    });

    this.el.pauseSeedRandom?.addEventListener('click', () => applySeed(generateRandomSeedString(), true));
    this.el.pauseSeedApply?.addEventListener('click', () => applySeed(this.el.pauseSeedInput?.value, true));
    this.el.pauseSeedInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) applySeed(this.el.pauseSeedInput.value, true);
    });

    this.el.btnTitleMute?.addEventListener('click', toggleMuteAll);
    this.el.pauseMuteBtn?.addEventListener('click', toggleMuteAll);
    this.el.btnMute.addEventListener('click', toggleMuteAll);
    this.el.btnHudRestore?.addEventListener('click', () => this.setPhotoMode(false));

    this.el.btnLaunchFreeroam.addEventListener('click', () => this.cb.onStartRun('freeroam'));
    this.el.btnLaunchRanked.addEventListener('click', () => this.cb.onStartRun('ranked'));
    this.el.btnLaunchSandbox.addEventListener('click', () => this.cb.onStartRun('sandbox'));

    this.el.profileSegs.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.storage.updateSettings({ profile: btn.dataset.profileChoice });
        this.applySettingsToUi();
        this.cb.onSettingsChanged();
      });
    });

    this.el.touchSegs.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.storage.updateSettings({ touchControlsOverride: btn.dataset.touchChoice });
        this.applySettingsToUi();
      });
    });

    this.el.btnRestart.addEventListener('click', () => this.cb.onRestart());
    this.el.btnSandbox.addEventListener('click', () => this.toggleDrawer('sandbox'));
    this.el.btnDebug.addEventListener('click', () => this.toggleDrawer('debug'));
    this.el.btnPause.addEventListener('click', () => this.toggleDrawer('pause'));
    this.el.contextActBtn.addEventListener('click', () => this.cb.onTriggerAct());

    this.el.sbxTabs.forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.sbxTab;
        this.el.sbxTabs.forEach((b) => b.classList.toggle('is-active', b === tabBtn));
        this.el.sbxPanes.forEach((p) => p.classList.toggle('is-hidden', p.dataset.sbxPane !== target));
      });
    });

    const wireDialog = (dlg, closeBtn, modal = true) => {
      closeBtn.addEventListener('click', () => this.closeAllDrawers());
      if (modal) {
        dlg.addEventListener('click', (e) => {
          const panel = dlg.querySelector('.drawer-panel');
          if (panel && !panel.contains(e.target)) this.closeAllDrawers();
        });
      }
      dlg.addEventListener('cancel', (e) => {
        e.preventDefault();
        this.closeAllDrawers();
      });
    };

    wireDialog(this.el.pauseDrawer, this.el.pauseClose, true);
    wireDialog(this.el.sandboxDrawer, this.el.sandboxClose, true);
    wireDialog(this.el.debugDrawer, this.el.debugClose, false);

    this.el.pauseResume.addEventListener('click', () => this.closeAllDrawers());
    this.el.pauseRestart.addEventListener('click', () => {
      this.closeAllDrawers();
      this.cb.onRestart();
    });
    this.el.pauseOpenSandbox.addEventListener('click', () => {
      this.closeAllDrawers(false);
      this.openDrawer('sandbox');
    });
    this.el.pauseToTitle.addEventListener('click', () => {
      this.closeAllDrawers(false);
      this.cb.onReturnToTitle();
    });

    this.el.pauseModeSelect.addEventListener('change', (e) => {
      this.closeAllDrawers(false);
      this.cb.onStartRun(e.target.value);
    });

    this.el.pauseProfileSelect.addEventListener('change', (e) => {
      this.storage.updateSettings({ profile: e.target.value });
      this.applySettingsToUi();
      this.cb.onSettingsChanged();
    });

    this.el.pauseDprSelect.addEventListener('change', (e) => {
      this.storage.updateSettings({ dprCap: e.target.value });
      this.cb.onSettingsChanged();
    });

    this.el.pauseTouchSelect.addEventListener('change', (e) => {
      this.storage.updateSettings({ touchControlsOverride: e.target.value });
      this.applySettingsToUi();
    });

    this.el.pauseWeatherSelect.addEventListener('change', (e) => {
      this.storage.updateSettings({ weather: e.target.value });
      this.cb.onWeatherChange(e.target.value);
      this.applySettingsToUi();
    });

    this.el.pauseVolume?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      if (this.el.pauseVolumeVal) this.el.pauseVolumeVal.textContent = `${pct}%`;
      this.cb.onVolumeChange(pct / 100);
    });

    this.el.pauseMouseSens?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      this.storage.updateSettings({ mouseSensitivity: val });
      if (this.el.pauseMouseSensVal) this.el.pauseMouseSensVal.textContent = `${val.toFixed(1)}x`;
    });

    this.el.pauseDeadzone?.addEventListener('input', (e) => {
      const pct = Number(e.target.value);
      this.storage.updateSettings({ stickDeadzone: pct / 100 });
      if (this.el.pauseDeadzoneVal) this.el.pauseDeadzoneVal.textContent = `${pct}%`;
    });

    this.el.pauseAutoFollow?.addEventListener('change', (e) => {
      this.storage.updateSettings({ autoFollowCamera: e.target.checked });
      this.cb.onSettingsChanged();
    });

    this.el.sbxConfirmSwitch?.addEventListener('click', () => {
      this.cb.onSwitchMode('sandbox');
      this.setSandboxStatus('Switched to unranked Sandbox · PBs safe');
      this.syncSandboxUi();
    });

    this.el.sbxEnterBtn.addEventListener('click', () => {
      this.cb.onSwitchMode(this.simConfig.isSandbox ? 'freeroam' : 'sandbox');
      this.setSandboxStatus(this.simConfig.isSandbox ? 'Sandbox active · PBs isolated' : 'Returned to Free Roam');
      this.syncSandboxUi();
    });

    // Protect active Ranked runs from accidental one-click Sandbox conversion!
    const ensureSandboxForMutator = () => {
      if (this.simConfig.mode === 'ranked') {
        this.el.sbxRankedGuard?.classList.remove('is-hidden');
        this.setSandboxStatus('Confirm switch above to unlock Sandbox');
        this.syncSandboxUi();
        return false;
      }
      if (!this.simConfig.isSandbox) this.cb.onSwitchMode('sandbox');
      return true;
    };

    this.el.sbxInfOverdrive.addEventListener('change', (e) => {
      if (!ensureSandboxForMutator()) return;
      this.simConfig.infiniteOverdrive = e.target.checked;
      this.syncSandboxUi();
    });

    this.el.sbxGravity.addEventListener('input', (e) => {
      if (!ensureSandboxForMutator()) return;
      this.simConfig.gravityScale = Number(e.target.value);
      this.el.sbxGravityVal.textContent = `${this.simConfig.gravityScale.toFixed(2)}x`;
    });

    this.el.sbxAirDrag.addEventListener('input', (e) => {
      if (!ensureSandboxForMutator()) return;
      this.simConfig.airDragScale = Number(e.target.value);
      this.el.sbxAirDragVal.textContent = `${this.simConfig.airDragScale.toFixed(2)}x`;
    });

    this.el.sbxPracticeGrace.addEventListener('change', (e) => {
      if (!ensureSandboxForMutator()) return;
      this.simConfig.practiceGrace = e.target.checked;
      this.syncSandboxUi();
    });

    this.el.sbxCrowdMode.addEventListener('change', (e) => {
      if (!ensureSandboxForMutator()) return;
      this.simConfig.crowdMode = e.target.value;
    });

    const syncTimeScale = (val) => {
      const clamped = Math.min(2.0, Math.max(0.25, Number(val)));
      this.simConfig.timeScale = clamped;
      this.el.sbxTimeScale.value = String(clamped);
      this.el.dbgTimeScale.value = String(clamped);
      this.el.sbxTimeScaleVal.textContent = `${clamped.toFixed(2)}x`;
      this.el.dbgTimeScaleVal.textContent = `${clamped.toFixed(2)}x`;
    };
    this.el.sbxTimeScale.addEventListener('input', (e) => {
      if (!ensureSandboxForMutator()) return;
      syncTimeScale(e.target.value);
    });
    this.el.dbgTimeScale.addEventListener('input', (e) => syncTimeScale(e.target.value));

    document.querySelectorAll('[data-spawn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!ensureSandboxForMutator()) return;
        this.cb.onSandboxSpawn(btn.dataset.spawn);
        this.setSandboxStatus(`Spawned ${btn.textContent.trim()} ahead`);
        this.syncSandboxUi();
      });
    });

    document.querySelectorAll('[data-sbx-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.sbxAction;
        if (act === 'reset-world') {
          this.cb.onSandboxResetWorld();
          this.setSandboxStatus('Props, spawns & crowds reset');
        } else if (act === 'cycle-weather') {
          const label = this.cb.onCycleWeather();
          if (label) this.setSandboxStatus(`Atmosphere: ${label}`);
        } else if (act === 'drop-marker') {
          this.cb.onDropMarker();
          this.setSandboxStatus('Route marker dropped at runner');
        } else if (act === 'warp-marker') {
          this.closeAllDrawers();
          this.cb.onWarpMarker();
        } else if (act === 'save-ghost') {
          this.cb.onSaveGhost();
          this.syncSandboxUi();
        } else if (act === 'toggle-ghost') {
          this.cb.onToggleGhost();
          this.syncSandboxUi();
        } else if (act === 'clear-ghost') {
          this.cb.onClearGhost();
          this.syncSandboxUi();
        }
      });
    });

    this.el.dbgGizmosToggle.addEventListener('change', (e) => this.cb.onToggleGizmos(e.target.checked));
    this.el.dbgStepPause.addEventListener('click', () => {
      const paused = this.cb.onToggleDebugStepPause();
      this.syncDebugFreezeLabel(paused);
    });
    this.el.dbgStepTick.addEventListener('click', () => {
      this.cb.onDebugStepSingleTick();
      this.syncDebugFreezeLabel(true);
    });
    this.el.dbgExportJson.addEventListener('click', () => this.cb.onExportDiagnostics());
    this.el.dbgResetSaves.addEventListener('click', () => {
      this.cb.onResetSaves();
      this.refreshTitlePb();
      this.syncSandboxUi();
      this.pushToast('Local saves cleared');
    });

    this.el.finishReplay.addEventListener('click', () => {
      this.hideFinish();
      this.cb.onRestart();
    });
    this.el.finishSaveGhost.addEventListener('click', () => {
      this.cb.onSaveGhost();
      this.pushToast('Run saved as local Replay Ghost');
    });
    this.el.finishTitleBtn.addEventListener('click', () => {
      this.hideFinish();
      this.cb.onReturnToTitle();
    });
  }

  syncDebugFreezeLabel(frozen) {
    if (this.el.dbgStepPause) {
      this.el.dbgStepPause.textContent = frozen ? 'Resume Sim' : 'Freeze Sim';
    }
  }

  applySettingsToUi() {
    const s = this.storage.state.settings;
    this.el.hudRoot.classList.toggle('profile-left-handed', s.profile === 'left-handed');
    this.el.hudRoot.classList.toggle('profile-time-trial', s.profile === 'time-trial');

    this.el.profileSegs.forEach((b) => b.classList.toggle('is-active', b.dataset.profileChoice === s.profile));
    this.el.touchSegs.forEach((b) => b.classList.toggle('is-active', b.dataset.touchChoice === s.touchControlsOverride));

    this.el.pauseProfileSelect.value = s.profile;
    this.el.pauseDprSelect.value = s.dprCap;
    this.el.pauseTouchSelect.value = s.touchControlsOverride;
    this.el.pauseWeatherSelect.value = s.weather;

    const volPct = Math.round((s.masterVolume ?? 0.65) * 100);
    if (this.el.pauseVolume) this.el.pauseVolume.value = String(volPct);
    if (this.el.pauseVolumeVal) this.el.pauseVolumeVal.textContent = `${volPct}%`;

    const sens = s.mouseSensitivity ?? 1.0;
    if (this.el.pauseMouseSens) this.el.pauseMouseSens.value = String(sens);
    if (this.el.pauseMouseSensVal) this.el.pauseMouseSensVal.textContent = `${sens.toFixed(1)}x`;

    const dzPct = Math.round((s.stickDeadzone ?? 0.12) * 100);
    if (this.el.pauseDeadzone) this.el.pauseDeadzone.value = String(dzPct);
    if (this.el.pauseDeadzoneVal) this.el.pauseDeadzoneVal.textContent = `${dzPct}%`;

    if (this.el.pauseAutoFollow) this.el.pauseAutoFollow.checked = s.autoFollowCamera !== false;

    const weatherLabel = WEATHER_PRESETS[s.weather]?.label || 'Golden Noon';
    if (this.el.sbxWeatherBtn) this.el.sbxWeatherBtn.textContent = `Weather: ${weatherLabel}`;

    const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    const showTouch = s.touchControlsOverride === 'on' || (s.touchControlsOverride === 'auto' && coarse);
    this.el.hudRoot.classList.toggle('touch-visible', showTouch);

    document.querySelectorAll('.drawer-shell').forEach((sh) => {
      sh.classList.toggle('dock-left', s.profile === 'left-handed');
    });

    const muteLabel = s.soundMuted ? 'Muted' : 'Audio';
    if (this.el.btnMuteLabel) this.el.btnMuteLabel.textContent = muteLabel;
    this.el.btnMute.classList.toggle('is-active', !s.soundMuted);
    if (this.el.btnTitleMuteLabel) this.el.btnTitleMuteLabel.textContent = muteLabel;
    this.el.btnTitleMute?.classList.toggle('is-active', !s.soundMuted);
    if (this.el.pauseMuteBtn) this.el.pauseMuteBtn.textContent = s.soundMuted ? 'Audio: MUTED' : 'Audio: ON';

    this.syncSeedUi(s.citySeed || 'SOLAR-777');
  }

  syncSeedUi(seedStr) {
    if (this.el.titleSeedInput) this.el.titleSeedInput.value = seedStr;
    if (this.el.pauseSeedInput) this.el.pauseSeedInput.value = seedStr;
    if (this.el.seedBadge) this.el.seedBadge.textContent = `SEED ${seedStr}`;
  }

  syncSandboxUi(ghostInfo) {
    const c = this.simConfig;
    const modeLabel = c.isSandbox ? 'SANDBOX' : c.isFreeRoam ? 'FREE ROAM' : 'RANKED';
    const modeClass = c.isSandbox ? 'is-sandbox' : c.isFreeRoam ? 'is-freeroam' : 'is-ranked';

    this.el.modeBadge.textContent = modeLabel;
    this.el.modeBadge.className = `hud-badge ${modeClass}`;
    this.el.graceBadge.style.display = c.isSandbox && c.practiceGrace ? 'inline-flex' : 'none';
    this.el.btnSandbox.classList.toggle('is-active', c.isSandbox);
    this.el.pauseModeSelect.value = c.mode;

    const isRanked = c.mode === 'ranked';
    this.el.sbxRankedGuard?.classList.toggle('is-hidden', !isRanked);
    this.el.sbxEnterBtn.classList.toggle('is-hidden', isRanked);
    this.el.sbxEnterBtn.textContent = c.isSandbox ? 'Exit Sandbox -> Free Roam' : 'Activate Sandbox Mode';

    this.el.sbxInfOverdrive.checked = c.infiniteOverdrive;
    this.el.sbxGravity.value = String(c.gravityScale);
    this.el.sbxGravityVal.textContent = `${c.gravityScale.toFixed(2)}x`;
    this.el.sbxAirDrag.value = String(c.airDragScale);
    this.el.sbxAirDragVal.textContent = `${c.airDragScale.toFixed(2)}x`;
    this.el.sbxPracticeGrace.checked = c.practiceGrace;
    this.el.sbxCrowdMode.value = c.crowdMode;

    // Keep BOTH Sandbox & Debug Time Scale sliders 100% synchronized!
    const tsStr = String(c.timeScale);
    const tsLabel = `${c.timeScale.toFixed(2)}x`;
    this.el.sbxTimeScale.value = tsStr;
    this.el.sbxTimeScaleVal.textContent = tsLabel;
    this.el.dbgTimeScale.value = tsStr;
    this.el.dbgTimeScaleVal.textContent = tsLabel;

    if (ghostInfo) this.el.sbxGhostStatus.textContent = ghostInfo;
  }

  populateCheckpointWarps(checkpoints) {
    this.el.sbxCheckpointWarps.innerHTML = '';
    const spawnBtn = document.createElement('button');
    spawnBtn.type = 'button';
    spawnBtn.className = 'mini-btn';
    spawnBtn.textContent = 'Grand Plaza';
    spawnBtn.addEventListener('click', () => {
      this.closeAllDrawers();
      this.cb.onWarpCheckpoint(-1);
    });
    this.el.sbxCheckpointWarps.appendChild(spawnBtn);

    checkpoints.forEach((_, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn';
      btn.textContent = `CP ${idx + 1}`;
      btn.addEventListener('click', () => {
        this.closeAllDrawers();
        this.cb.onWarpCheckpoint(idx);
      });
      this.el.sbxCheckpointWarps.appendChild(btn);
    });
  }

  showTitle() {
    this.setPhotoMode(false);
    this.refreshTitlePb();
    this.el.titleOverlay.classList.remove('is-hidden');
    this.el.hudRoot.classList.add('is-hidden');
    this.el.finishOverlay.classList.add('is-hidden');
  }

  showGameplay() {
    this.setPhotoMode(false);
    this.el.titleOverlay.classList.add('is-hidden');
    this.el.finishOverlay.classList.add('is-hidden');
    this.el.hudRoot.classList.remove('is-hidden');
  }

  showFinish(summary) {
    this.setPhotoMode(false);
    this.el.finishTitle.textContent = summary.isSandbox
      ? 'SANDBOX CIRCUIT COMPLETE'
      : summary.isNewPB
      ? 'NEW PERSONAL BEST'
      : 'CIRCUIT COMPLETE';

    this.el.finishSub.textContent = summary.isSandbox
      ? 'Tagged SANDBOX — ranked Personal Best leaderboards remain protected.'
      : summary.practiceGraceUsed
      ? 'Practice Grace was used — unranked completion.'
      : `Strict Zero-Coyote-Time Ranked Run · Seed ${summary.seed}`;

    this.el.finishStats.innerHTML = `
      <div class="stat-tile"><div class="stat-tile-label">Final Time</div><div class="stat-tile-val">${formatTimeMs(summary.timeMs)}</div></div>
      <div class="stat-tile"><div class="stat-tile-label">Peak Speed</div><div class="stat-tile-val">${Math.round(summary.maxSpeed * 3.6)} km/h</div></div>
      <div class="stat-tile"><div class="stat-tile-label">Line Rating</div><div class="stat-tile-val">${summary.cleanRating}</div></div>
      <div class="stat-tile"><div class="stat-tile-label">Dispatches</div><div class="stat-tile-val">${summary.dispatchesCleared}</div></div>
    `;
    this.el.finishOverlay.classList.remove('is-hidden');
  }

  hideFinish() {
    this.el.finishOverlay.classList.add('is-hidden');
  }

  isAnyDrawerOpen() {
    return this.el.pauseDrawer.open || this.el.sandboxDrawer.open || this.el.debugDrawer.open;
  }

  getOpenDrawerName() {
    if (this.el.pauseDrawer.open) return 'pause';
    if (this.el.sandboxDrawer.open) return 'sandbox';
    if (this.el.debugDrawer.open) return 'debug';
    return null;
  }

  openDrawer(name) {
    const map = { pause: this.el.pauseDrawer, sandbox: this.el.sandboxDrawer, debug: this.el.debugDrawer };
    const dlg = map[name];
    if (!dlg || dlg.open) return;
    this.closeAllDrawers(false);
    if (name === 'debug') {
      // Non-modal so player can drive runner & orbit camera LIVE while inspecting telemetry!
      dlg.show();
    } else {
      dlg.showModal();
    }
    this.el.hudRoot.classList.add('drawer-open');
    this.cb.onDrawerStateChange({ open: true, name, shouldPauseSim: name !== 'debug' });
  }

  toggleDrawer(name) {
    const map = { pause: this.el.pauseDrawer, sandbox: this.el.sandboxDrawer, debug: this.el.debugDrawer };
    const dlg = map[name];
    if (!dlg) return;
    if (dlg.open) this.closeAllDrawers();
    else this.openDrawer(name);
  }

  closeAllDrawers(notifyResume = true) {
    const wasDebugOpen = this.el.debugDrawer.open;
    for (const dlg of [this.el.pauseDrawer, this.el.sandboxDrawer, this.el.debugDrawer]) {
      if (dlg.open) dlg.close();
    }
    this.el.hudRoot.classList.remove('drawer-open');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (wasDebugOpen) {
      this.syncDebugFreezeLabel(false);
    }
    if (notifyResume) {
      this.cb.onDrawerStateChange({ open: false, name: null, shouldPauseSim: false, closedDebug: wasDebugOpen });
    }
  }

  updateTelemetry(t) {
    const prev = this._lastTelemetry;
    const kmh = Math.round(t.speed * 3.6);
    if (prev.kmh !== kmh) {
      prev.kmh = kmh;
      this.el.speedNum.textContent = String(kmh);
      const frac = Math.min(1, kmh / 380);
      this.el.speedArc.style.strokeDashoffset = (146 * (1 - frac)).toFixed(1);
    }

    if (prev.tier !== t.tier) {
      prev.tier = t.tier;
      this.el.tierPill.textContent = t.tier;
      this.el.tierPill.className = `tier-pill tier-${t.tier}`;
      this.el.speedArc.style.stroke =
        t.tier === 'HYPER'
          ? '#ffffff'
          : t.tier === 'SUPERSONIC'
          ? 'var(--pink)'
          : t.tier === 'OVERDRIVE'
          ? 'var(--gold)'
          : 'var(--cyan)';
    }

    const odPct = Math.round(t.overdrive);
    if (prev.odPct !== odPct) {
      prev.odPct = odPct;
      this.el.overdriveFill.style.transform = `scaleX(${(odPct / 100).toFixed(3)})`;
    }

    const isOpenWorld = t.isFreeRoam || this.simConfig.isSandbox;
    const timeStr = isOpenWorld ? `CHUNK ${t.chunkLabel}` : formatTimeMs(t.elapsedMs);
    if (prev.timeStr !== timeStr) {
      prev.timeStr = timeStr;
      this.el.timerValue.textContent = timeStr;
    }

    const cpStr = isOpenWorld ? 'INFINITE' : `CP ${t.checkpointsPassed}/${t.checkpointsTotal}`;
    if (prev.cpStr !== cpStr) {
      prev.cpStr = cpStr;
      this.el.cpValue.textContent = cpStr;
    }

    if (prev.cleanRating !== t.cleanRating) {
      prev.cleanRating = t.cleanRating;
      this.el.cleanValue.textContent = t.cleanRating;
    }

    const groundKey = t.isSinking
      ? 'S'
      : t.isWallClimbing
      ? 'C'
      : t.isOnWater
      ? 'H'
      : t.isGrounded
      ? 'G'
      : t.isWallRunning
      ? 'W'
      : 'A';
    if (prev.groundKey !== groundKey) {
      prev.groundKey = groundKey;
      this.el.groundDot.classList.toggle('is-air', t.isSinking || (!t.isGrounded && !t.isWallRunning && !t.isWallClimbing));
      this.el.groundLabel.textContent = t.isSinking
        ? 'SINKING · RESPAWNING NEARBY'
        : t.isWallClimbing
        ? '90° WALL-CLIMB ACTIVE'
        : t.isOnWater
        ? 'HYDRO-RUN · KEEP MOVING!'
        : t.isGrounded
        ? 'GROUNDED · JUMP LIVE'
        : t.isWallRunning
        ? 'WALL-RUN ACTIVE'
        : 'AIRBORNE · 0ms COYOTE';
    }

    const rescueStr = `OPS ${t.dispatchesCleared}`;
    if (prev.rescueStr !== rescueStr) {
      prev.rescueStr = rescueStr;
      this.el.rescuesLabel.textContent = rescueStr;
    }

    const comboKey = t.comboCount > 0 ? `${t.comboCount}` : '0';
    if (prev.comboKey !== comboKey) {
      prev.comboKey = comboKey;
      this.el.comboPill.classList.toggle('is-hidden', t.comboCount <= 0);
      if (t.comboCount > 0) this.el.comboPill.textContent = `FLOW x${t.comboCount}`;
    }

    // Directional Compass + Waypoint Chevron
    if (this.el.compassHeading && typeof t.cameraYaw === 'number') {
      // cameraYaw = 0 faces North (-Z), -PI/2 faces East (+X), PI faces South (+Z), +PI/2 faces West (-X)
      const deg = ((-t.cameraYaw * 180) / Math.PI % 360 + 360) % 360;
      const cardIdx = Math.round(deg / 45) % 8;
      const card = COMPASS_CARDINALS[cardIdx];
      if (prev.compassCard !== card) {
        prev.compassCard = card;
        this.el.compassHeading.textContent = card;
      }

      const wp = t.waypoint;
      const wpKey = wp ? `${wp.label}:${wp.distance}:${Math.round(wp.relDeg / 4)}:${wp.color}` : 'none';
      if (prev.wpKey !== wpKey) {
        prev.wpKey = wpKey;
        if (!wp) {
          this.el.compassWaypoint?.classList.add('is-hidden');
          this.el.compassIdle?.classList.remove('is-hidden');
        } else {
          this.el.compassWaypoint?.classList.remove('is-hidden');
          this.el.compassIdle?.classList.add('is-hidden');
          if (this.el.compassArrow) {
            this.el.compassArrow.style.transform = `rotate(${Math.round(wp.relDeg)}deg)`;
            this.el.compassArrow.style.color = wp.color || 'var(--gold)';
          }
          if (this.el.compassWpLabel) {
            this.el.compassWpLabel.textContent = `${wp.label} · ${wp.distance}m`;
          }
        }
      }
    }

    const d = t.nearestDispatch;
    const dispKey = d ? `${d.id}:${d.distance}:${d.inRange}` : 'none';
    if (prev.dispKey !== dispKey) {
      prev.dispKey = dispKey;
      if (!d) {
        this.el.dispatchBanner.classList.add('is-hidden');
        this.el.contextActBtn.classList.add('is-hidden');
        this.el.padAct?.classList.remove('is-highlighted');
      } else {
        this.el.dispatchBanner.classList.remove('is-hidden');
        this.el.dispatchBanner.classList.toggle('is-in-range', d.inRange);
        this.el.dispatchDot.style.background = `#${d.colorHex.toString(16).padStart(6, '0')}`;
        this.el.dispatchText.textContent = `${d.label} · ${d.distance}m`;
        this.el.contextActBtn.classList.toggle('is-hidden', !d.inRange);
        this.el.padAct?.classList.toggle('is-highlighted', d.inRange);
        if (d.inRange) this.el.contextActLabel.textContent = d.verb;
      }
    }
  }

  updateDebugPanel(stats) {
    if (!this.el.debugDrawer.open) return;
    this.el.dbgKv.innerHTML = Object.entries(stats)
      .map(([k, v]) => `<span>${k}</span><span>${v}</span>`)
      .join('');
  }

  pushToast(message, accent = '#00e5ff') {
    const div = document.createElement('div');
    div.className = 'hud-toast';
    div.style.borderColor = accent;
    div.textContent = message;
    this.el.toastFeed.appendChild(div);
    while (this.el.toastFeed.children.length > 3) {
      this.el.toastFeed.firstChild.remove();
    }
    setTimeout(() => div.remove(), 2100);
  }

  showError(msg) {
    this.el.errorText.textContent = msg;
    this.el.errorBanner.classList.remove('is-hidden');
  }
}
