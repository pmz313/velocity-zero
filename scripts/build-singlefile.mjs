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
          <span id="hud-course-label" class="sub-stat" style="color:#fff">Voxel Metropolis</span>
          <span id="hud-seed-badge" class="hud-badge">SEED SOLAR-777</span>
          <span id="hud-mode-badge" class="hud-badge is-freeroam">FREE ROAM</span>
          <span id="hud-grace-badge" class="hud-badge is-warning" style="display:none">NON-STANDARD GRACE</span>
          <span class="hud-divider" aria-hidden="true"></span>
          <span id="hud-timer" class="timer-value">FREE ROAM</span>
          <span id="hud-checkpoints" class="sub-stat">EXPLORE</span>
          <span id="hud-clean-rating" class="sub-stat">PURE CLEAN</span>
        </div>

        <div class="hud-cluster hud-cluster-actions">
          <button id="btn-hud-restart" type="button" class="hud-btn" aria-label="Instant Restart" title="Instant Restart (R)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
            <span>Reset</span>
          </button>
          <button id="btn-hud-sandbox" type="button" class="hud-btn" aria-label="Open Sandbox Playground" title="Sandbox Playground (B)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>
            <span>Sandbox</span>
          </button>
          <button id="btn-hud-debug" type="button" class="hud-btn" aria-label="Open Debug Drawer" title="Debug Drawer (F3 / \`)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/></svg>
            <span>Debug</span>
          </button>
          <button id="btn-hud-mute" type="button" class="hud-btn" aria-label="Toggle Sound">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
            <span id="btn-hud-mute-label">Audio</span>
          </button>
          <button id="btn-hud-pause" type="button" class="hud-btn" aria-label="Pause Menu" title="Pause (Esc / P)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/></svg>
            <span>Menu</span>
          </button>
        </div>
      </header>

      <!-- Mid-Layer: Directional Compass, Waypoint/Dispatch Beacon, Split Delta, Combo Chip, Context Action, Toast Feed -->
      <div class="hud-mid-layer">
        <div class="mid-top-stack">
          <div id="hud-compass" class="hud-compass" aria-label="Directional Compass">
            <span id="compass-heading" class="compass-heading">N</span>
            <span class="compass-sep" aria-hidden="true">·</span>
            <div id="compass-waypoint" class="compass-wp is-hidden">
              <span id="compass-arrow" class="compass-arrow" aria-hidden="true">▲</span>
              <span id="compass-wp-label">CP 1 · 148m</span>
            </div>
            <span id="compass-idle" class="compass-idle">EXPLORE</span>
          </div>
          <div id="split-delta-pill" class="split-delta-pill is-hidden" aria-live="polite"></div>
          <div id="dispatch-banner" class="is-hidden" aria-live="polite">
            <span id="dispatch-dot" class="dispatch-dot"></span>
            <span id="dispatch-text">DISPATCH</span>
          </div>
          <div id="combo-pill" class="is-hidden">FLOW x1</div>
        </div>

        <div id="toast-feed" aria-live="polite"></div>

        <button id="context-act-prompt" type="button" class="is-hidden">
          <span class="keycap">F</span>
          <span id="context-act-label">EXTRACT CIVILIAN</span>
        </button>
      </div>

      <!-- Bottom Dock: Ergonomic Touch Controls + Arc Speedometer Telemetry -->
      <div class="hud-bottom-dock">
        <div class="touch-layer" aria-label="Touch Controls">
          <div id="touch-stick-base" class="virtual-stick" role="application" aria-label="Virtual Movement Joystick">
            <div id="touch-stick-knob" class="virtual-stick-knob"></div>
          </div>

          <div class="touch-arc">
            <button id="touch-pad-act" type="button" class="touch-pad pad-act" aria-label="Rescue or Takedown">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              <span>ACT</span>
            </button>
            <button id="touch-pad-boost" type="button" class="touch-pad pad-boost" aria-label="Overdrive Boost">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m13 2-2 6h5l-6 14 2-8H7l6-12Z"/></svg>
              <span>BOOST</span>
            </button>
            <button id="touch-pad-slide" type="button" class="touch-pad pad-slide" aria-label="Slide or Dive">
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
              <div class="overdrive-bar-track" aria-label="Overdrive Energy">
                <div id="hud-overdrive-fill" class="overdrive-bar-fill"></div>
              </div>
              <div class="ground-meta-row">
                <span class="ground-indicator">
                  <span id="hud-ground-dot" class="ground-dot"></span>
                  <span id="hud-ground-label">GROUNDED · JUMP LIVE</span>
                </span>
              </div>
            </div>
          </div>

          <div class="hud-plate controls-hint-bar">
            <span><kbd>WASD</kbd>Run / 90° Wall-Climb</span>
            <span><kbd>Shift</kbd>Turbo</span>
            <span><kbd>Space</kbd>Jump</span>
            <span><kbd>E/C</kbd>Slide</span>
            <span><kbd>F</kbd>Act</span>
            <span><kbd>Q</kbd>Center Cam</span>
            <span><kbd>H</kbd>Hide HUD</span>
            <span><kbd>B</kbd>Sandbox</span>
          </div>
        </footer>
      </div>

      <button id="btn-hud-restore" type="button" class="hud-btn hud-restore-chip" aria-label="Show HUD">
        <span>Show HUD (H)</span>
      </button>
    </div>

    <!-- STREAMLINED TITLE SCREEN (INFINITE VOXEL METROPOLIS) -->
    <section id="title-overlay" class="overlay-screen" aria-label="Title Screen">
      <div class="title-card" style="max-width: 720px;">
        <div class="brand-header">
          <div>
            <div class="brand-eyebrow">Infinite Voxel Metropolis · Grand Solar Lake &amp; Suspension Bridge</div>
            <h1 class="brand-title">VELOCITY <span class="brand-slash">//</span> ZERO</h1>
            <p class="brand-sub">Tear across NYC Art Deco spires, SF quartz pyramids, and Tokyo neon towers at 400 km/h—climb 90° skyscrapers and suspension pylons, carve razor-sharp turbo turns, and hydro-run across the sunlit lake.</p>
          </div>
          <div class="brand-actions">
            <span class="hud-badge is-ranked">v5.0 GRAND</span>
            <button id="btn-title-mute" type="button" class="hud-btn" aria-label="Toggle Sound">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
              <span id="btn-title-mute-label">Audio</span>
            </button>
          </div>
        </div>

        <div class="seed-panel" aria-label="Infinite Metropolis World Seed">
          <div class="seed-panel-top">
            <span class="sub-stat" style="color: var(--cyan);">Metropolis World Seed (Infinite Chunks)</span>
            <span id="title-pb-text" class="pb-pill">RANKED CIRCUIT PB · NOT SET YET</span>
          </div>
          <div class="seed-input-group">
            <input id="title-seed-input" type="text" class="seed-input" value="SOLAR-777" maxlength="32" aria-label="World Seed" placeholder="Enter seed (e.g. SOLAR-777)" />
            <button id="title-seed-random" type="button" class="mini-btn" title="Generate random Minecraft-style seed">Random</button>
            <button id="title-seed-apply" type="button" class="mini-btn" style="border-color: var(--cyan); color: var(--cyan);">Generate</button>
          </div>
          <div class="seed-presets">
            <span class="sub-stat">Presets:</span>
            <button type="button" class="seed-chip" data-seed-preset="SOLAR-777">SOLAR-777</button>
            <button type="button" class="seed-chip" data-seed-preset="APEX-404">APEX-404</button>
            <button type="button" class="seed-chip" data-seed-preset="NEO-9000">NEO-9000</button>
            <button type="button" class="seed-chip" data-seed-preset="ZENITH-1">ZENITH-1</button>
          </div>
        </div>

        <div class="action-row">
          <button id="btn-launch-freeroam" type="button" class="primary-btn">Free Roam Infinite</button>
          <button id="btn-launch-ranked" type="button" class="freeroam-btn">Ranked Circuit</button>
          <button id="btn-launch-sandbox" type="button" class="secondary-btn">Sandbox Playground</button>
        </div>

        <div class="title-footer">
          <div class="hud-cluster">
            <span class="sub-stat">Profile</span>
            <div class="seg-group" role="group" aria-label="Control Profile">
              <button type="button" class="seg-btn is-active" data-profile-choice="default">Default</button>
              <button type="button" class="seg-btn" data-profile-choice="left-handed">Left-Handed</button>
              <button type="button" class="seg-btn" data-profile-choice="time-trial">Time-Trial</button>
            </div>
          </div>
          <div class="hud-cluster">
            <span class="sub-stat">Touch HUD</span>
            <div class="seg-group" role="group" aria-label="Touch Controls Visibility">
              <button type="button" class="seg-btn is-active" data-touch-choice="auto">Auto</button>
              <button type="button" class="seg-btn" data-touch-choice="on">Always Show</button>
              <button type="button" class="seg-btn" data-touch-choice="off">Hide</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- FINISH SUMMARY OVERLAY -->
    <section id="finish-overlay" class="overlay-screen is-hidden" aria-label="Run Complete">
      <div class="title-card" style="max-width: 560px;">
        <div>
          <div class="brand-eyebrow">Telemetry Summary</div>
          <h2 id="finish-title" class="brand-title" style="font-size: 28px;">CIRCUIT COMPLETE</h2>
          <p id="finish-subtitle" class="brand-sub"></p>
        </div>
        <div id="finish-stats-grid" class="finish-stats-grid"></div>
        <div class="action-row">
          <button id="finish-btn-replay" type="button" class="primary-btn">Run Again</button>
          <button id="finish-btn-save-ghost" type="button" class="secondary-btn">Save Ghost</button>
          <button id="finish-btn-title" type="button" class="hud-btn">Title Screen</button>
        </div>
      </div>
    </section>

    <!-- PAUSE MENU DRAWER -->
    <dialog id="pause-drawer" class="vz-drawer" aria-label="Pause Menu">
      <div class="drawer-shell">
        <div class="drawer-panel">
          <div class="drawer-header">
            <div>
              <h2>SESSION MENU</h2>
              <div class="sub-stat">Simulation Paused</div>
            </div>
            <button id="pause-close" type="button" class="hud-btn" autofocus aria-label="Close Pause Menu">Close</button>
          </div>

          <div class="drawer-section">
            <h3>Navigation</h3>
            <button id="pause-resume" type="button" class="primary-btn">Resume Session</button>
            <div class="spawner-grid">
              <button id="pause-restart" type="button" class="mini-btn">Restart Run</button>
              <button id="pause-open-sandbox" type="button" class="mini-btn">Sandbox Lab</button>
            </div>
            <div class="spawner-grid">
              <button id="pause-mute-btn" type="button" class="mini-btn">Audio: ON</button>
              <button id="pause-to-title" type="button" class="mini-btn">Title Screen</button>
            </div>
          </div>

          <div class="drawer-section">
            <h3>World Seed &amp; Mode</h3>
            <div class="seed-input-group">
              <input id="pause-seed-input" type="text" class="seed-input" value="SOLAR-777" maxlength="32" aria-label="Pause World Seed" />
              <button id="pause-seed-random" type="button" class="mini-btn">Rand</button>
              <button id="pause-seed-apply" type="button" class="mini-btn">Build</button>
            </div>
            <label class="control-row">
              <span>Play Mode</span>
              <select id="pause-mode-select">
                <option value="freeroam">Free Roam Infinite</option>
                <option value="ranked">Ranked Circuit</option>
                <option value="sandbox">Sandbox Playground</option>
              </select>
            </label>
            <label class="control-row">
              <span>Atmosphere</span>
              <select id="pause-weather-select">
                <option value="golden-noon">Golden Noon</option>
                <option value="solar-dawn">Solar Dawn</option>
                <option value="amber-dusk">Amber Dusk</option>
                <option value="neon-overcast">Solar Overcast</option>
              </select>
            </label>
          </div>

          <div class="drawer-section">
            <h3>Controls, Audio &amp; Display</h3>
            <label class="control-row">
              <span>HUD Profile</span>
              <select id="pause-profile-select">
                <option value="default">Default</option>
                <option value="left-handed">Left-Handed</option>
                <option value="time-trial">Time-Trial</option>
              </select>
            </label>
            <label class="control-row">
              <span>Touch HUD</span>
              <select id="pause-touch-select">
                <option value="auto">Auto</option>
                <option value="on">Always Show</option>
                <option value="off">Hide</option>
              </select>
            </label>
            <label class="control-row">
              <span>Resolution Cap</span>
              <select id="pause-dpr-select">
                <option value="auto">Auto (&lt;= 2.0x)</option>
                <option value="1">1.0x (Battery)</option>
                <option value="1.5">1.5x (Balanced)</option>
                <option value="2">2.0x (Crisp)</option>
              </select>
            </label>
            <label class="control-row">
              <span>Volume (<span id="pause-volume-val">65%</span>)</span>
              <input id="pause-volume" type="range" min="0" max="100" step="5" value="65" />
            </label>
            <label class="control-row">
              <span>Mouse Sens (<span id="pause-mouse-sens-val">1.0x</span>)</span>
              <input id="pause-mouse-sens" type="range" min="0.3" max="2.5" step="0.1" value="1.0" />
            </label>
            <label class="control-row">
              <span>Stick Deadzone (<span id="pause-deadzone-val">12%</span>)</span>
              <input id="pause-deadzone" type="range" min="4" max="35" step="1" value="12" />
            </label>
            <label class="control-row">
              <span>Auto-Follow Camera</span>
              <input id="pause-autofollow" type="checkbox" checked />
            </label>
          </div>
        </div>
      </div>
    </dialog>

    <!-- SANDBOX PLAYGROUND DRAWER (TABBED · UNBLURRED LIVE PREVIEW) -->
    <dialog id="sandbox-drawer" class="vz-drawer" aria-label="Sandbox Velocity Playground">
      <div class="drawer-shell">
        <div class="drawer-panel">
          <div class="drawer-header">
            <div>
              <h2>VELOCITY PLAYGROUND</h2>
              <div id="sbx-inline-status" class="sub-stat">Live Viewport · Unranked Sandbox</div>
            </div>
            <button id="sandbox-close" type="button" class="hud-btn" autofocus aria-label="Close Sandbox Drawer">Close</button>
          </div>

          <div id="sbx-ranked-guard" class="ranked-guard-banner is-hidden" role="alert">
            <span>Ranked Circuit active — confirm to switch into unranked Sandbox without corrupting PBs.</span>
            <button id="sbx-confirm-switch" type="button" class="secondary-btn">Switch Ranked -> Sandbox</button>
          </div>

          <button id="sbx-enter-btn" type="button" class="secondary-btn">Activate Sandbox Mode</button>

          <div class="drawer-tabs" role="tablist" aria-label="Sandbox Sections">
            <button type="button" class="drawer-tab-btn is-active" data-sbx-tab="mutators" role="tab">Physics</button>
            <button type="button" class="drawer-tab-btn" data-sbx-tab="spawners" role="tab">Spawners</button>
            <button type="button" class="drawer-tab-btn" data-sbx-tab="lab" role="tab">Route &amp; Ghost</button>
          </div>

          <div class="drawer-tab-pane" data-sbx-pane="mutators">
            <div class="drawer-section">
              <h3>Real-Time Physics Mutators</h3>
              <label class="control-row">
                <span>Infinite Overdrive Energy</span>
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
                <span>Practice Grace (Non-Standard)</span>
                <input id="sbx-practice-grace" type="checkbox" />
              </label>
              <label class="control-row">
                <span>Crowd &amp; Collateral</span>
                <select id="sbx-crowd-mode">
                  <option value="reactive">Reactive</option>
                  <option value="cheer">Cheer-Only</option>
                  <option value="phase">Phase-Through</option>
                  <option value="chaos">Chaos Heat</option>
                </select>
              </label>
              <label class="control-row">
                <span>Time Scale (<span id="sbx-time-scale-val">1.00x</span>)</span>
                <input id="sbx-time-scale" type="range" min="0.25" max="2" step="0.05" value="1" />
              </label>
            </div>
          </div>

          <div class="drawer-tab-pane is-hidden" data-sbx-pane="spawners">
            <div class="drawer-section">
              <h3>Spawn Ahead (Faces Your Heading)</h3>
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-spawn="t1">Tier 1 Crate</button>
                <button type="button" class="mini-btn" data-spawn="t2">Tier 2 Glass</button>
                <button type="button" class="mini-btn" data-spawn="t3">Tier 3 Pylon</button>
                <button type="button" class="mini-btn" data-spawn="ramp">Launch Ramp</button>
                <button type="button" class="mini-btn" data-spawn="boost">Boost Pad</button>
                <button type="button" class="mini-btn" data-spawn="ring">Speed Ring</button>
                <button type="button" class="mini-btn" data-spawn="getaway">Getaway Target</button>
                <button type="button" class="mini-btn" data-spawn="civilian">At-Risk Civilian</button>
              </div>
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-sbx-action="reset-world">Reset World</button>
                <button id="sbx-weather-btn" type="button" class="mini-btn" data-sbx-action="cycle-weather">Weather: Golden Noon</button>
              </div>
            </div>
          </div>

          <div class="drawer-tab-pane is-hidden" data-sbx-pane="lab">
            <div class="drawer-section">
              <h3>Route &amp; Ghost Lab</h3>
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-sbx-action="drop-marker">Drop Marker</button>
                <button type="button" class="mini-btn" data-sbx-action="warp-marker">Warp Marker</button>
              </div>
              <div id="sbx-checkpoint-warps" class="spawner-grid"></div>
              <div id="sbx-ghost-status" class="sub-stat">No ghost saved for this seed</div>
              <div class="spawner-grid">
                <button type="button" class="mini-btn" data-sbx-action="save-ghost">Save Ghost</button>
                <button type="button" class="mini-btn" data-sbx-action="toggle-ghost">Toggle Ghost</button>
              </div>
              <button type="button" class="mini-btn danger" data-sbx-action="clear-ghost">Clear Ghost</button>
            </div>
          </div>
        </div>
      </div>
    </dialog>

    <!-- DEBUG DRAWER (NON-MODAL LIVE INPUT PASS-THROUGH) -->
    <dialog id="debug-drawer" class="vz-drawer vz-drawer-live" aria-label="Debug & Diagnostics Drawer">
      <div class="drawer-shell">
        <div class="drawer-panel">
          <div class="drawer-header">
            <div>
              <h2>DEBUG &amp; TELEMETRY</h2>
              <div class="sub-stat">Live Controls Active · Unblurred</div>
            </div>
            <button id="debug-close" type="button" class="hud-btn" aria-label="Close Debug Drawer">Close</button>
          </div>

          <div class="drawer-section">
            <h3>Gizmos &amp; Time Stepping</h3>
            <label class="control-row">
              <span>Ground-Ray &amp; Collider Wireframes</span>
              <input id="dbg-gizmos-toggle" type="checkbox" />
            </label>
            <label class="control-row">
              <span>Time Scale (<span id="dbg-time-scale-val">1.00x</span>)</span>
              <input id="dbg-time-scale" type="range" min="0.25" max="2" step="0.05" value="1" />
            </label>
            <div class="spawner-grid">
              <button id="dbg-step-pause" type="button" class="mini-btn">Freeze Sim</button>
              <button id="dbg-step-tick" type="button" class="mini-btn">+1 Tick (60Hz)</button>
            </div>
          </div>

          <div class="drawer-section">
            <h3>Live Counters &amp; Zero-Coyote Telemetry</h3>
            <div id="dbg-kv-grid" class="debug-kv"></div>
          </div>

          <div class="drawer-section">
            <h3>Diagnostics &amp; Storage</h3>
            <button id="dbg-export-json" type="button" class="mini-btn">Export Sanitized JSON</button>
            <button id="dbg-reset-saves" type="button" class="mini-btn danger">Reset All Local Saves</button>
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
