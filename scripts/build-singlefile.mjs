import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const cssPath = path.join(root, 'src/ui/styles.css');
const entryPath = path.join(root, 'src/main.js');
const outHtmlPath = path.join(root, 'dist/velocity-zero.html');

const css = fs.readFileSync(cssPath, 'utf8');

const result = await build({
  entryPoints: [entryPath],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
  legalComments: 'none',
});

const jsBundle = result.outputFiles[0].text;
const safeJs = jsBundle.replace(/<\/script>/gi, '<\\/script>');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no" />
  <meta name="description" content="VELOCITY // ZERO v5.0 — Local-first Three.js Infinite Voxel Metropolis with NYC/SF/Tokyo architecture, Grand Solar Lake & Suspension Bridge, water-running physics, 90-degree skyscraper climbing, and speedster lightning VFX." />
  <title>VELOCITY // ZERO — v5.0 Infinite Voxel Metropolis</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230a0f1c'/%3E%3Cpath d='M5 7h6l5 13 5-13h6L18.5 26h-5L5 7z' fill='%2300e5ff'/%3E%3C/svg%3E" />
  <style>${css}</style>
</head>
<body>
  <div id="viewport-shell">
    <canvas id="game-canvas" aria-label="VELOCITY // ZERO 3D game viewport"></canvas>
    <div id="speed-blur-overlay" aria-hidden="true"></div>
    <canvas id="speedlines-canvas" aria-hidden="true"></canvas>

    <!-- ERROR RECOVERY BANNER -->
    <div id="error-banner" class="is-hidden" role="alert">
      <span id="error-text"></span>
      <button id="error-dismiss" type="button" class="hud-btn">Dismiss</button>
    </div>

    <!-- SPLIT IN-GAME HUD -->
    <div id="hud-root" class="is-hidden">
      <!-- Top Telemetry & Action Bar -->
      <header class="hud-top-bar">
        <div class="hud-plate hud-strip">
          <span id="hud-mode-badge" class="hud-badge is-freeroam">FREE ROAM</span>
          <span id="hud-grace-badge" class="hud-badge is-warning" style="display:none">GRACE</span>
          <span class="hud-divider" aria-hidden="true"></span>
          <span id="hud-timer" class="timer-value">0,0</span>
          <span id="hud-checkpoints" class="sub-stat"></span>
          <span id="hud-seed-badge" class="hud-badge">SOLAR-777</span>
          <span id="hud-clean-rating" class="sub-stat is-hidden">PURE CLEAN</span>
        </div>

        <div class="hud-cluster hud-cluster-actions">
          <button id="btn-hud-restart" type="button" class="hud-btn" aria-label="Restart" title="Restart (R)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
            <span>Reset</span>
          </button>
          <button id="btn-hud-sandbox" type="button" class="hud-btn" aria-label="Sandbox" title="Sandbox (B)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>
            <span>Sandbox</span>
          </button>
          <button id="btn-hud-debug" type="button" class="hud-btn" aria-label="Debug" title="Debug (F3)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/></svg>
            <span>Debug</span>
          </button>
          <button id="btn-hud-mute" type="button" class="hud-btn" aria-label="Toggle Sound">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
            <span id="btn-hud-mute-label">Sound</span>
          </button>
          <button id="btn-hud-pause" type="button" class="hud-btn" aria-label="Menu" title="Menu (Esc)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/></svg>
            <span>Menu</span>
          </button>
        </div>
      </header>

      <!-- Mid-Layer: Directional Compass, Split Delta, Combo Chip, Context Action, Toast Feed -->
      <div class="hud-mid-layer">
        <div class="mid-top-stack">
          <div id="hud-compass" class="hud-compass" aria-label="Compass">
            <span id="compass-heading" class="compass-heading">N</span>
            <span class="compass-sep" aria-hidden="true">·</span>
            <div id="compass-waypoint" class="compass-wp is-hidden">
              <span id="compass-arrow" class="compass-arrow" aria-hidden="true">▲</span>
              <span id="compass-wp-label">CP 1 · 148m</span>
            </div>
            <span id="compass-idle" class="compass-idle">FREE</span>
          </div>
          <div id="split-delta-pill" class="split-delta-pill is-hidden" aria-live="polite"></div>
          <div id="dispatch-banner" class="is-hidden" aria-live="polite">
            <span id="dispatch-dot" class="dispatch-dot"></span>
            <span id="dispatch-text">OP</span>
          </div>
          <div id="combo-pill" class="is-hidden">FLOW x1</div>
        </div>

        <div id="toast-feed" aria-live="polite"></div>

        <button id="context-act-prompt" type="button" class="is-hidden">
          <span class="keycap">F</span>
          <span id="context-act-label">RESCUE</span>
        </button>
      </div>

      <!-- Bottom Dock: Touch Controls + Compact Speedometer -->
      <div class="hud-bottom-dock">
        <div class="touch-layer" aria-label="Touch Controls">
          <div id="touch-stick-base" class="virtual-stick" role="application" aria-label="Move Joystick">
            <div id="touch-stick-knob" class="virtual-stick-knob"></div>
          </div>

          <div class="touch-arc">
            <button id="touch-pad-act" type="button" class="touch-pad pad-act" aria-label="Action">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              <span>ACT</span>
            </button>
            <button id="touch-pad-boost" type="button" class="touch-pad pad-boost" aria-label="Boost">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m13 2-2 6h5l-6 14 2-8H7l6-12Z"/></svg>
              <span>BOOST</span>
            </button>
            <button id="touch-pad-slide" type="button" class="touch-pad pad-slide" aria-label="Slide">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>
              <span>SLIDE</span>
            </button>
            <button id="touch-pad-jump" type="button" class="touch-pad pad-jump" aria-label="Jump">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>
              <span>JMP</span>
            </button>
          </div>
        </div>

        <footer class="hud-bottom-bar">
          <div class="hud-plate telemetry-card">
            <div class="speed-gauge-wrap">
              <svg class="speed-gauge-svg" viewBox="0 0 72 72" aria-hidden="true">
                <circle class="speed-gauge-bg" cx="36" cy="36" r="31"></circle>
                <circle id="hud-speed-arc" class="speed-gauge-arc" cx="36" cy="36" r="31"></circle>
              </svg>
              <div class="speed-gauge-center">
                <span id="hud-speed-num" class="speed-num">0</span>
                <span class="speed-unit">KM/H</span>
              </div>
            </div>

            <div class="telemetry-details">
              <div class="tier-row">
                <span id="hud-tier-pill" class="tier-pill">CRUISE</span>
                <span id="hud-rescues-label" class="sub-stat">OPS 0</span>
              </div>
              <div class="overdrive-bar-track" aria-label="Boost Energy">
                <div id="hud-overdrive-fill" class="overdrive-bar-fill"></div>
              </div>
              <div class="ground-meta-row">
                <span class="ground-indicator">
                  <span id="hud-ground-dot" class="ground-dot"></span>
                  <span id="hud-ground-label">GROUNDED</span>
                </span>
              </div>
            </div>
          </div>

          <div class="hud-plate controls-hint-bar">
            <span><kbd>WASD</kbd>Move</span>
            <span><kbd>Shift</kbd>Boost</span>
            <span><kbd>Space</kbd>Jump</span>
            <span><kbd>E</kbd>Slide</span>
            <span><kbd>Q</kbd>Cam</span>
            <span><kbd>H</kbd>HUD</span>
          </div>
        </footer>
      </div>

      <button id="btn-hud-restore" type="button" class="hud-btn hud-restore-chip" aria-label="Show HUD">
        <span>HUD (H)</span>
      </button>
    </div>

    <!-- CLEAN TITLE SCREEN -->
    <section id="title-overlay" class="overlay-screen" aria-label="Title Screen">
      <div class="title-card" style="max-width: 620px;">
        <div class="brand-header">
          <div>
            <div class="brand-eyebrow">Voxel Metropolis · v5.0</div>
            <h1 class="brand-title">VELOCITY <span class="brand-slash">//</span> ZERO</h1>
            <p class="brand-sub">High-speed free-running across an infinite sunlit voxel city.</p>
          </div>
          <div class="brand-actions">
            <button id="btn-title-mute" type="button" class="hud-btn" aria-label="Toggle Sound">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
              <span id="btn-title-mute-label">Sound</span>
            </button>
          </div>
        </div>

        <div class="seed-panel" aria-label="World Seed">
          <div class="seed-panel-top">
            <span class="sub-stat" style="color: var(--cyan);">World Seed</span>
            <span id="title-pb-text" class="pb-pill">PB --:--.---</span>
          </div>
          <div class="seed-input-group">
            <input id="title-seed-input" type="text" class="seed-input" value="SOLAR-777" maxlength="32" aria-label="World Seed" placeholder="SOLAR-777" />
            <button id="title-seed-random" type="button" class="mini-btn" title="Random Seed">Shuffle</button>
            <button id="title-seed-apply" type="button" class="mini-btn" style="border-color: var(--cyan); color: var(--cyan);">Apply</button>
          </div>
          <div class="seed-presets">
            <button type="button" class="seed-chip" data-seed-preset="SOLAR-777">SOLAR-777</button>
            <button type="button" class="seed-chip" data-seed-preset="APEX-404">APEX-404</button>
            <button type="button" class="seed-chip" data-seed-preset="NEO-9000">NEO-9000</button>
            <button type="button" class="seed-chip" data-seed-preset="ZENITH-1">ZENITH-1</button>
          </div>
        </div>

        <div class="action-row">
          <button id="btn-launch-freeroam" type="button" class="primary-btn">Free Roam</button>
          <button id="btn-launch-ranked" type="button" class="freeroam-btn">Ranked</button>
          <button id="btn-launch-sandbox" type="button" class="secondary-btn">Sandbox</button>
        </div>

        <div class="title-footer">
          <div class="hud-cluster">
            <span class="sub-stat">Layout</span>
            <div class="seg-group" role="group" aria-label="HUD Layout">
              <button type="button" class="seg-btn is-active" data-profile-choice="default">Default</button>
              <button type="button" class="seg-btn" data-profile-choice="left-handed">Left</button>
              <button type="button" class="seg-btn" data-profile-choice="time-trial">Clean</button>
            </div>
          </div>
          <div class="hud-cluster">
            <span class="sub-stat">Touch</span>
            <div class="seg-group" role="group" aria-label="Touch Controls">
              <button type="button" class="seg-btn is-active" data-touch-choice="auto">Auto</button>
              <button type="button" class="seg-btn" data-touch-choice="on">On</button>
              <button type="button" class="seg-btn" data-touch-choice="off">Off</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- FINISH SUMMARY OVERLAY -->
    <section id="finish-overlay" class="overlay-screen is-hidden" aria-label="Run Complete">
      <div class="title-card" style="max-width: 500px;">
        <div>
          <div class="brand-eyebrow">Results</div>
          <h2 id="finish-title" class="brand-title" style="font-size: 28px;">RUN COMPLETE</h2>
          <p id="finish-subtitle" class="brand-sub"></p>
        </div>
        <div id="finish-stats-grid" class="finish-stats-grid"></div>
        <div class="action-row">
          <button id="finish-btn-replay" type="button" class="primary-btn">Retry</button>
          <button id="finish-btn-save-ghost" type="button" class="secondary-btn">Save Ghost</button>
          <button id="finish-btn-title" type="button" class="hud-btn">Title</button>
        </div>
      </div>
    </section>

    <!-- PAUSE MENU DRAWER -->
    <dialog id="pause-drawer" class="vz-drawer" aria-label="Pause Menu">
      <div class="drawer-shell">
        <div class="drawer-panel">
          <div class="drawer-header">
            <div>
              <h2>MENU</h2>
              <div class="sub-stat">Paused</div>
            </div>
            <button id="pause-close" type="button" class="hud-btn" autofocus aria-label="Close">Close</button>
          </div>

          <div class="drawer-section">
            <button id="pause-resume" type="button" class="primary-btn">Resume</button>
            <div class="spawner-grid">
              <button id="pause-restart" type="button" class="mini-btn">Restart</button>
              <button id="pause-open-sandbox" type="button" class="mini-btn">Sandbox</button>
              <button id="pause-mute-btn" type="button" class="mini-btn">Sound: On</button>
              <button id="pause-to-title" type="button" class="mini-btn">Title</button>
            </div>
          </div>

          <div class="drawer-section">
            <h3>World</h3>
            <div class="seed-input-group">
              <input id="pause-seed-input" type="text" class="seed-input" value="SOLAR-777" maxlength="32" aria-label="World Seed" />
              <button id="pause-seed-random" type="button" class="mini-btn">Shuffle</button>
              <button id="pause-seed-apply" type="button" class="mini-btn">Apply</button>
            </div>
            <label class="control-row">
              <span>Mode</span>
              <select id="pause-mode-select">
                <option value="freeroam">Free Roam</option>
                <option value="ranked">Ranked</option>
                <option value="sandbox">Sandbox</option>
              </select>
            </label>
            <label class="control-row">
              <span>Sky</span>
              <select id="pause-weather-select">
                <option value="golden-noon">Noon</option>
                <option value="solar-dawn">Dawn</option>
                <option value="amber-dusk">Dusk</option>
                <option value="neon-overcast">Overcast</option>
              </select>
            </label>
          </div>

          <div class="drawer-section">
            <h3>Settings</h3>
            <label class="control-row">
              <span>Layout</span>
              <select id="pause-profile-select">
                <option value="default">Default</option>
                <option value="left-handed">Left</option>
                <option value="time-trial">Clean</option>
              </select>
            </label>
            <label class="control-row">
              <span>Touch</span>
              <select id="pause-touch-select">
                <option value="auto">Auto</option>
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label class="control-row">
              <span>Quality</span>
              <select id="pause-dpr-select">
                <option value="auto">Auto</option>
                <option value="1">1.0x</option>
                <option value="1.5">1.5x</option>
                <option value="2">2.0x</option>
              </select>
            </label>
            <label class="control-row">
              <span>Volume (<span id="pause-volume-val">65%</span>)</span>
              <input id="pause-volume" type="range" min="0" max="100" step="5" value="65" />
            </label>
            <label class="control-row">
              <span>Sensitivity (<span id="pause-mouse-sens-val">1.0x</span>)</span>
              <input id="pause-mouse-sens" type="range" min="0.3" max="2.5" step="0.1" value="1.0" />
            </label>
            <label class="control-row">
              <span>Deadzone (<span id="pause-deadzone-val">12%</span>)</span>
              <input id="pause-deadzone" type="range" min="4" max="35" step="1" value="12" />
            </label>
            <label class="control-row">
              <span>Auto-Cam</span>
              <input id="pause-autofollow" type="checkbox" checked />
            </label>
          </div>
        </div>
      </div>
    </dialog>

    <!-- SANDBOX DRAWER -->
    <dialog id="sandbox-drawer" class="vz-drawer" aria-label="Sandbox">
      <div class="drawer-shell">
        <div class="drawer-panel">
          <div class="drawer-header">
            <div>
              <h2>SANDBOX</h2>
              <div id="sbx-inline-status" class="sub-stat">Unranked</div>
            </div>
            <button id="sandbox-close" type="button" class="hud-btn" autofocus aria-label="Close">Close</button>
          </div>

          <div id="sbx-ranked-guard" class="ranked-guard-banner is-hidden" role="alert">
            <span>Ranked run active.</span>
            <button id="sbx-confirm-switch" type="button" class="secondary-btn">Switch to Sandbox</button>
          </div>

          <button id="sbx-enter-btn" type="button" class="secondary-btn">Enter Sandbox</button>

          <div class="drawer-tabs" role="tablist" aria-label="Sandbox Tabs">
            <button type="button" class="drawer-tab-btn is-active" data-sbx-tab="mutators" role="tab">Physics</button>
            <button type="button" class="drawer-tab-btn" data-sbx-tab="spawners" role="tab">Spawn</button>
            <button type="button" class="drawer-tab-btn" data-sbx-tab="lab" role="tab">Route</button>
          </div>

          <div class="drawer-tab-pane" data-sbx-pane="mutators">
            <div class="drawer-section">
              <label class="control-row">
                <span>Infinite Boost</span>
                <input id="sbx-inf-overdrive" type="checkbox" />
              </label>
              <label class="control-row">
                <span>Gravity (<span id="sbx-gravity-val">1.00x</span>)</span>
                <input id="sbx-gravity" type="range" min="0.25" max="2.5" step="0.05" value="1" />
              </label>
              <label class="control-row">
                <span>Air Drag (<span id="sbx-air-drag-val">1.00x</span>)</span>
                <input id="sbx-air-drag" type="range" min="0" max="2" step="0.05" value="1" />
              </label>
              <label class="control-row">
                <span>Jump Grace</span>
                <input id="sbx-practice-grace" type="checkbox" />
              </label>
              <label class="control-row">
                <span>Crowds</span>
                <select id="sbx-crowd-mode">
                  <option value="reactive">Reactive</option>
                  <option value="cheer">Cheer</option>
                  <option value="phase">Phase</option>
                  <option value="chaos">Chaos</option>
                </select>
              </label>
              <label class="control-row">
                <span>Speed (<span id="sbx-time-scale-val">1.00x</span>)</span>
                <input id="sbx-time-scale" type="range" min="0.25" max="2" step="0.05" value="1" />
              </label>
            </div>
          </div>

          <div class="drawer-tab-pane is-hidden" data-sbx-pane="spawners">
            <div class="drawer-section">
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-spawn="t1">Crate</button>
                <button type="button" class="mini-btn" data-spawn="t2">Glass</button>
                <button type="button" class="mini-btn" data-spawn="t3">Pylon</button>
                <button type="button" class="mini-btn" data-spawn="ramp">Ramp</button>
                <button type="button" class="mini-btn" data-spawn="boost">Boost</button>
                <button type="button" class="mini-btn" data-spawn="ring">Ring</button>
                <button type="button" class="mini-btn" data-spawn="getaway">Getaway</button>
                <button type="button" class="mini-btn" data-spawn="civilian">Civilian</button>
              </div>
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-sbx-action="reset-world">Reset</button>
                <button id="sbx-weather-btn" type="button" class="mini-btn" data-sbx-action="cycle-weather">Sky: Noon</button>
              </div>
            </div>
          </div>

          <div class="drawer-tab-pane is-hidden" data-sbx-pane="lab">
            <div class="drawer-section">
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-sbx-action="drop-marker">Set Pin</button>
                <button type="button" class="mini-btn" data-sbx-action="warp-marker">Go to Pin</button>
              </div>
              <div id="sbx-checkpoint-warps" class="spawner-grid"></div>
              <div id="sbx-ghost-status" class="sub-stat">No ghost</div>
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-sbx-action="save-ghost">Save Ghost</button>
                <button type="button" class="mini-btn" data-sbx-action="toggle-ghost">Toggle</button>
              </div>
              <button type="button" class="mini-btn danger" data-sbx-action="clear-ghost">Clear Ghost</button>
            </div>
          </div>
        </div>
      </div>
    </dialog>

    <!-- DEBUG DRAWER -->
    <dialog id="debug-drawer" class="vz-drawer vz-drawer-live" aria-label="Debug">
      <div class="drawer-shell">
        <div class="drawer-panel">
          <div class="drawer-header">
            <div>
              <h2>DEBUG</h2>
              <div class="sub-stat">Live</div>
            </div>
            <button id="debug-close" type="button" class="hud-btn" aria-label="Close">Close</button>
          </div>

          <div class="drawer-section">
            <label class="control-row">
              <span>Wireframes</span>
              <input id="dbg-gizmos-toggle" type="checkbox" />
            </label>
            <label class="control-row">
              <span>Speed (<span id="dbg-time-scale-val">1.00x</span>)</span>
              <input id="dbg-time-scale" type="range" min="0.25" max="2" step="0.05" value="1" />
            </label>
            <div class="spawner-grid">
              <button id="dbg-step-pause" type="button" class="mini-btn">Freeze</button>
              <button id="dbg-step-tick" type="button" class="mini-btn">+1 Frame</button>
            </div>
          </div>

          <div class="drawer-section">
            <div id="dbg-kv-grid" class="debug-kv"></div>
          </div>

          <div class="drawer-section">
            <div class="spawner-grid">
              <button id="dbg-export-json" type="button" class="mini-btn">Export JSON</button>
              <button id="dbg-reset-saves" type="button" class="mini-btn danger">Clear Saves</button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  </div>

  <script>${safeJs}</script>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outHtmlPath), { recursive: true });
fs.writeFileSync(outHtmlPath, html, 'utf8');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`Built self-contained single-file HTML: ${outHtmlPath} (${kb} KB)`);
