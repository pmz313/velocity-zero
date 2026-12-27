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
      btnLaunchRace: $('btn-launch-race'),
      btnLaunchFreeroam: $('btn-launch-freeroam'),
      btnLaunchSandbox: $('btn-launch-sandbox'),
      profileSegs: document.querySelectorAll('[data-profile-choice]'),
      touchSegs: document.querySelectorAll('[data-touch-choice]'),

      // Top HUD bar
      seedBadge: $('hud-seed-badge'),
      modeBadge: $('hud-mode-badge'),
      racePosBadge: $('hud-race-pos'),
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

      // Mini-Map Radar
      minimapCanvas: $('minimap-canvas'),

      // Mid HUD & Compass
      hudCompass: $('hud-compass'),
      compassHeading: $('compass-heading'),
      compassWaypoint: $('compass-waypoint'),
      compassArrow: $('compass-arrow'),
      compassWpLabel: $('compass-wp-label'),
      compassIdle: $('compass-idle'),
      splitDeltaPill: $('split-delta-pill'),
      draftBarPill: $('draft-bar-pill'),
      draftBarLabel: $('draft-bar-label'),
      draftBarFill: $('draft-bar-fill'),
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
      dashBadge: $('hud-dash-badge'),
      rescuesLabel: $('hud-rescues-label'),

      // Touch Controls
      stickBase: $('touch-stick-base'),
      stickKnob: $('touch-stick-knob'),
      padJump: $('touch-pad-jump'),
      padBoost: $('touch-pad-boost'),
      padSlide: $('touch-pad-slide'),
      padDash: $('touch-pad-dash'),
      padFocus: $('touch-pad-focus'),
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
      pauseRivalDiff: $('pause-rival-diff'),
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
      finishStandings: $('finish-standings'),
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
      btnDash: this.el.padDash,
      btnFocus: this.el.padFocus,
      btnAct: this.el.padAct,
    };
  }

  getMinimapCanvas() {
    return this.el.minimapCanvas;
  }

  refreshTitlePb(seedOverride = null) {
    const seed = seedOverride || this.storage.state.settings.citySeed || 'SOLAR-777';
    const rec = this.storage.getRecordForSeed(seed);
    const bestFlow = this.storage.getBestFlowForSeed(seed);
    const wins = this.storage.getRaceWinsForSeed(seed);
    if (this.el.titlePbText) {
      const parts = [rec ? `PB ${formatTimeMs(rec.bestTimeMs)}` : 'PB --:--.---'];
      if (wins > 0) parts.push(`${wins}W`);
      if (bestFlow > 0) parts.push(`FLOW ${bestFlow}`);
      this.el.titlePbText.textContent = parts.join(' · ');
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
      this.pushToast('HUD shown', '#00e5ff');
    }
  }

  showSplitDelta(deltaMs, labelPrefix = '') {
    if (!this.el.splitDeltaPill) return;
    const isAhead = deltaMs <= 0;
    const prefix = labelPrefix ? `${labelPrefix} ` : '';
    this.el.splitDeltaPill.textContent = `${prefix}${formatSplitDeltaMs(deltaMs)}`;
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
    this.el.btnLaunchRace?.addEventListener('click', () => this.cb.onStartRun('race'));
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

    this.el.pauseRivalDiff?.addEventListener('change', (e) => {
      this.storage.updateSettings({ rivalDifficulty: e.target.value });
      this.cb.onSettingsChanged();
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
      this.setSandboxStatus('Sandbox active');
      this.syncSandboxUi();
    });

    this.el.sbxEnterBtn.addEventListener('click', () => {
      this.cb.onSwitchMode(this.simConfig.isSandbox ? 'freeroam' : 'sandbox');
      this.setSandboxStatus(this.simConfig.isSandbox ? 'Sandbox active' : 'Free Roam');
      this.syncSandboxUi();
    });

    // Protect active Ranked / Race runs from accidental one-click Sandbox conversion!
    const ensureSandboxForMutator = () => {
      if (this.simConfig.mode === 'ranked' || this.simConfig.mode === 'race') {
        this.el.sbxRankedGuard?.classList.remove('is-hidden');
        this.setSandboxStatus('Confirm switch above');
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
        this.setSandboxStatus(`Spawned ${btn.textContent.trim()}`);
        this.syncSandboxUi();
      });
    });

    document.querySelectorAll('[data-sbx-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.sbxAction;
        if (act === 'reset-world') {
          this.cb.onSandboxResetWorld();
          this.setSandboxStatus('World reset');
        } else if (act === 'cycle-weather') {
          const label = this.cb.onCycleWeather();
          if (label) this.setSandboxStatus(`Sky: ${label}`);
        } else if (act === 'drop-marker') {
          this.cb.onDropMarker();
          this.setSandboxStatus('Pin set');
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
      this.pushToast('Saves cleared');
    });

    this.el.finishReplay.addEventListener('click', () => {
      this.hideFinish();
      this.cb.onRestart();
    });
    this.el.finishSaveGhost.addEventListener('click', () => {
      this.cb.onSaveGhost();
      this.pushToast('Ghost saved');
    });
    this.el.finishTitleBtn.addEventListener('click', () => {
      this.hideFinish();
      this.cb.onReturnToTitle();
    });
  }

  syncDebugFreezeLabel(frozen) {
    if (this.el.dbgStepPause) {
      this.el.dbgStepPause.textContent = frozen ? 'Resume' : 'Freeze';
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
    if (this.el.pauseRivalDiff) this.el.pauseRivalDiff.value = s.rivalDifficulty || 'apex';

    const shortWeather = { 'golden-noon': 'Noon', 'solar-dawn': 'Dawn', 'amber-dusk': 'Dusk', 'neon-overcast': 'Overcast' };
    const weatherLabel = shortWeather[s.weather] || WEATHER_PRESETS[s.weather]?.label || 'Noon';
    if (this.el.sbxWeatherBtn) this.el.sbxWeatherBtn.textContent = `Sky: ${weatherLabel}`;

    const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    const showTouch = s.touchControlsOverride === 'on' || (s.touchControlsOverride === 'auto' && coarse);
    this.el.hudRoot.classList.toggle('touch-visible', showTouch);

    document.querySelectorAll('.drawer-shell').forEach((sh) => {
      sh.classList.toggle('dock-left', s.profile === 'left-handed');
    });

    const muteLabel = s.soundMuted ? 'Muted' : 'Sound';
    if (this.el.btnMuteLabel) this.el.btnMuteLabel.textContent = muteLabel;
    this.el.btnMute.classList.toggle('is-active', !s.soundMuted);
    if (this.el.btnTitleMuteLabel) this.el.btnTitleMuteLabel.textContent = muteLabel;
    this.el.btnTitleMute?.classList.toggle('is-active', !s.soundMuted);
    if (this.el.pauseMuteBtn) this.el.pauseMuteBtn.textContent = s.soundMuted ? 'Sound: Off' : 'Sound: On';

    this.syncSeedUi(s.citySeed || 'SOLAR-777');
  }

  syncSeedUi(seedStr) {
    if (this.el.titleSeedInput) this.el.titleSeedInput.value = seedStr;
    if (this.el.pauseSeedInput) this.el.pauseSeedInput.value = seedStr;
    if (this.el.seedBadge) this.el.seedBadge.textContent = seedStr;
  }

  syncSandboxUi(ghostInfo) {
    const c = this.simConfig;
    const isRace = c.mode === 'race';
    const modeLabel = c.isSandbox ? 'SANDBOX' : c.isFreeRoam ? 'FREE ROAM' : isRace ? 'RACE' : 'RANKED';
    const modeClass = c.isSandbox ? 'is-sandbox' : c.isFreeRoam ? 'is-freeroam' : isRace ? 'is-race' : 'is-ranked';

    this.el.modeBadge.textContent = modeLabel;
    this.el.modeBadge.className = `hud-badge ${modeClass}`;
    this.el.racePosBadge?.classList.toggle('is-hidden', !isRace);
    this.el.graceBadge.style.display = c.isSandbox && c.practiceGrace ? 'inline-flex' : 'none';
    this.el.btnSandbox.classList.toggle('is-active', c.isSandbox);
    this.el.pauseModeSelect.value = c.mode;

    const isCompetitive = c.mode === 'ranked' || c.mode === 'race';
    this.el.sbxRankedGuard?.classList.toggle('is-hidden', !isCompetitive);
    this.el.sbxEnterBtn.classList.toggle('is-hidden', isCompetitive);
    this.el.sbxEnterBtn.textContent = c.isSandbox ? 'Exit Sandbox' : 'Enter Sandbox';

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
    spawnBtn.textContent = 'Plaza';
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
    const hintBar = document.getElementById('controls-hint-bar');
    if (hintBar) {
      hintBar.classList.remove('is-faded');
      if (this._hintFadeTimer) clearTimeout(this._hintFadeTimer);
      this._hintFadeTimer = setTimeout(() => {
        hintBar.classList.add('is-faded');
      }, 5500);
    }
  }

  showFinish(summary) {
    this.setPhotoMode(false);
    const ord = ['1ST', '2ND', '3RD', '4TH'];
    if (summary.isRace && summary.raceRank) {
      const place = ord[(summary.raceRank || 1) - 1] || `${summary.raceRank}TH`;
      this.el.finishTitle.textContent = summary.raceRank === 1 ? '1ST PLACE VICTORY!' : `${place} PLACE FINISH`;
      this.el.finishSub.textContent = summary.isNewPB
        ? `Seed ${summary.seed} · New Personal Best!`
        : `Seed ${summary.seed} · ${summary.slingshots || 0} Slingshots · ${summary.overtakes || 0} Overtakes`;
    } else {
      this.el.finishTitle.textContent = summary.isSandbox
        ? 'SANDBOX RUN'
        : summary.isNewPB
        ? 'NEW BEST'
        : 'RUN COMPLETE';

      this.el.finishSub.textContent = summary.isSandbox
        ? 'Unranked Sandbox'
        : summary.practiceGraceUsed
        ? 'Unranked (Jump Grace)'
        : `Seed ${summary.seed}`;
    }

    if (this.el.finishStandings) {
      if (summary.isRace && Array.isArray(summary.standings) && summary.standings.length > 0) {
        this.el.finishStandings.classList.remove('is-hidden');
        this.el.finishStandings.innerHTML = summary.standings
          .map(
            (s) => `
            <div class="standing-row ${s.isPlayer ? 'is-player' : ''}">
              <span><span class="standing-dot" style="background:${s.accentColor}"></span>#${s.rank} ${s.name}</span>
              <span>${formatTimeMs(s.timeMs)}</span>
            </div>`
          )
          .join('');
      } else {
        this.el.finishStandings.classList.add('is-hidden');
        this.el.finishStandings.innerHTML = '';
      }
    }

    this.el.finishStats.innerHTML = `
      <div class="stat-tile"><div class="stat-tile-label">Time</div><div class="stat-tile-val">${formatTimeMs(summary.timeMs)}</div></div>
      <div class="stat-tile"><div class="stat-tile-label">Top Speed</div><div class="stat-tile-val">${Math.round(summary.maxSpeed * 3.6)} km/h</div></div>
      <div class="stat-tile"><div class="stat-tile-label">Flow Score</div><div class="stat-tile-val">${summary.flowScore || 0}</div></div>
      <div class="stat-tile"><div class="stat-tile-label">Ops · Line</div><div class="stat-tile-val">${summary.dispatchesCleared} · ${summary.cleanRating}</div></div>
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
    const timeStr = isOpenWorld ? `${t.chunkLabel}` : formatTimeMs(t.elapsedMs);
    if (prev.timeStr !== timeStr) {
      prev.timeStr = timeStr;
      this.el.timerValue.textContent = timeStr;
    }

    const cpStr = isOpenWorld ? '' : `CP ${t.checkpointsPassed}/${t.checkpointsTotal}`;
    if (prev.cpStr !== cpStr) {
      prev.cpStr = cpStr;
      this.el.cpValue.textContent = cpStr;
      this.el.cpValue.classList.toggle('is-hidden', !cpStr);
    }

    // Live Race Position Pill (P1/4 .. P4/4)
    const racePosStr = t.isRace ? `P${t.raceRank || 1}/${t.totalRacers || 4}` : '';
    if (prev.racePosStr !== racePosStr && this.el.racePosBadge) {
      prev.racePosStr = racePosStr;
      this.el.racePosBadge.textContent = racePosStr;
      this.el.racePosBadge.classList.toggle('is-hidden', !racePosStr);
    }

    // Live Slipstream Draft Bar
    const draftPct = Math.round((t.draftCharge || 0) * 100);
    const showDraft = Boolean(t.isDrafting) || draftPct >= 8;
    const draftKey = showDraft ? `${draftPct}:${t.draftTargetName || ''}` : 'off';
    if (prev.draftKey !== draftKey && this.el.draftBarPill) {
      prev.draftKey = draftKey;
      this.el.draftBarPill.classList.toggle('is-hidden', !showDraft);
      if (showDraft) {
        const ready = draftPct >= 75;
        this.el.draftBarPill.classList.toggle('is-ready', ready);
        if (this.el.draftBarLabel) {
          this.el.draftBarLabel.textContent = ready
            ? `SLINGSHOT READY · ${t.draftTargetName || 'RIVAL'}`
            : `SLIPSTREAM ${draftPct}% · ${t.draftTargetName || 'RIVAL'}`;
        }
        if (this.el.draftBarFill) {
          this.el.draftBarFill.style.transform = `scaleX(${(draftPct / 100).toFixed(3)})`;
        }
      }
    }

    if (prev.cleanRating !== t.cleanRating) {
      prev.cleanRating = t.cleanRating;
      this.el.cleanValue.textContent = t.cleanRating;
    }

    const groundKey = t.isSinking
      ? 'S'
      : t.isGrinding
      ? 'R'
      : t.isWallClimbing
      ? 'C'
      : t.isWallSliding
      ? 'D'
      : t.isOnWater
      ? 'H'
      : t.isGrounded
      ? 'G'
      : t.isWallRunning
      ? 'W'
      : 'A';
    if (prev.groundKey !== groundKey) {
      prev.groundKey = groundKey;
      this.el.groundDot.classList.toggle(
        'is-air',
        t.isSinking || (!t.isGrounded && !t.isGrinding && !t.isWallRunning && !t.isWallClimbing && !t.isWallSliding)
      );
      this.el.groundLabel.textContent = t.isSinking
        ? 'SINKING'
        : t.isGrinding
        ? 'GRINDING'
        : t.isWallClimbing
        ? 'WALL-CLIMB'
        : t.isWallSliding
        ? 'WALL-SLIDE'
        : t.isOnWater
        ? 'HYDRO-RUN'
        : t.isGrounded
        ? 'GROUNDED'
        : t.isWallRunning
        ? 'WALL-RUN'
        : 'AIRBORNE';
    }

    const dashState = t.isFocusing ? 'FOCUS' : t.dashReady ? 'DASH' : 'CD';
    if (prev.dashState !== dashState && this.el.dashBadge) {
      prev.dashState = dashState;
      this.el.dashBadge.textContent = dashState;
      this.el.dashBadge.style.color =
        dashState === 'FOCUS' ? 'var(--cyan)' : dashState === 'DASH' ? 'var(--gold)' : 'var(--text-muted)';
    }

    const totalFlow = (t.flowScore || 0) + (t.pendingFlowScore || 0);
    const scoreStr = totalFlow > 0 ? `FLOW ${totalFlow}` : `OPS ${t.dispatchesCleared}`;
    if (prev.scoreStr !== scoreStr) {
      prev.scoreStr = scoreStr;
      this.el.rescuesLabel.textContent = scoreStr;
    }

    const comboKey = t.comboCount > 0 ? `${t.comboCount}:${t.pendingFlowScore}:${t.flowPerkTier || ''}` : '0';
    if (prev.comboKey !== comboKey) {
      prev.comboKey = comboKey;
      this.el.comboPill.classList.toggle('is-hidden', t.comboCount <= 0);
      if (t.comboCount > 0) {
        const perk = t.flowPerkTier ? ` · ${t.flowPerkTier}` : '';
        this.el.comboPill.textContent = `FLOW x${t.comboCount} · +${t.pendingFlowScore || 0}${perk}`;
      }
    }

    // Directional Compass + Waypoint Chevron (single clean tracker for CPs, Dispatches & Pins)
    if (this.el.compassHeading && typeof t.cameraYaw === 'number') {
      const deg = (((-t.cameraYaw * 180) / Math.PI) % 360 + 360) % 360;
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

    // Deduplicate dispatch UI: Compass tracks distance/direction; show Action prompt cleanly when in range!
    const d = t.nearestDispatch;
    const dispKey = d ? `${d.id}:${d.inRange}` : 'none';
    if (prev.dispKey !== dispKey) {
      prev.dispKey = dispKey;
      if (!d || !d.inRange) {
        this.el.contextActBtn.classList.add('is-hidden');
        this.el.padAct?.classList.remove('is-highlighted');
      } else {
        this.el.contextActBtn.classList.remove('is-hidden');
        this.el.padAct?.classList.add('is-highlighted');
        this.el.contextActLabel.textContent = d.verb.split(' ')[0];
      }
    }
  }

  updateDebugPanel(stats) {
    if (!this.el.debugDrawer.open) return;
    this.el.dbgKv.innerHTML = Object.entries(stats)
      .map(([k, v]) => `<span>${k}</span><span>${v}</span>`)
      .join('');
  }

  pushToast(message, accent = '#00e5ff', durationMs = 1350) {
    if (!this.el.toastFeed || !message) return;
    const now = performance.now();
    if (this._lastToastMsg === message && now - (this._lastToastAt || 0) < 600) return;
    this._lastToastMsg = message;
    this._lastToastAt = now;

    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.el.toastFeed.innerHTML = '';

    const div = document.createElement('div');
    div.className = 'hud-toast';
    div.style.borderColor = accent;
    div.textContent = message;
    this.el.toastFeed.appendChild(div);

    this._toastTimer = setTimeout(() => {
      div.classList.add('is-fading');
      setTimeout(() => div.remove(), 180);
    }, durationMs);
  }

  showError(msg) {
    this.el.errorText.textContent = msg;
    this.el.errorBanner.classList.remove('is-hidden');
  }
}
