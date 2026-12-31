---
name: velocity-zero-ship
description: >-
  Audit, build, visually QA in a headless browser, and ship VELOCITY // ZERO
  single-file HTML builds to GitHub and Google Drive. Use when verifying
  physics/rendering changes, debugging WebGL performance, or publishing an
  updated build of velocity-zero.
---

# VELOCITY // ZERO — Build, QA & Release Runbook

## 1. Headless Audit & Single-File Production Build
Run from `/home/antigravity/velocity-zero`:

```bash
npm run audit && npm run build && cp dist/velocity-zero.html index.html
```

Verify:
- `AUDIT PASSED` with `0` collider walkthroughs, strict `0ms` coyote time, ballistic jumps, quantized VRAM savings (`>= 40%`), and 1-draw-call instanced pools.
- `dist/velocity-zero.html` builds cleanly and is mirrored to `index.html`.
- When editing `src/` with shell scripts, always use single-quoted heredocs (`<<'EOF'`) so `$1` / `${...}` template literals are never expanded by bash.

## 2. Live Headless Browser Visual QA
1. Ensure a background HTTP server is serving `/home/antigravity/velocity-zero/dist` on port `8765` (`IsDaemon: true`).
2. Invoke the `browser` subagent (`Model: "flash"`) against `http://localhost:8765/velocity-zero.html?v=<bump>` at viewport **`854×480`**.
3. Verify:
   - **0 console errors, 0 WebGL shader errors, 0 uncaught page errors**.
   - Interactive UI flows (Title Screen, Gameplay HUD, Pause/Sandbox/Debug drawers) with zero vertical clipping or button overflow.
   - Live Debug Drawer metrics (`Draw Calls`, `Culling / LOD`, `Quantized VRAM`, `Contact Shadows`, `Debris Pool`).
4. Always inspect the host-verified screenshot via `view_file` before shipping.

## 3. Commit, Push & Sync Google Drive
```bash
git add -A && git commit -m "<type>(vX.Y): <concise summary>" && git push origin main
gdrive mutate update 1Y_rBjJz_PM3yrJPGZS8BlesACRw7BVxu /home/antigravity/velocity-zero/dist/velocity-zero.html --mime-type text/html
```
