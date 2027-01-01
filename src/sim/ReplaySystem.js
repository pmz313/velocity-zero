/**
 * Deterministic Replay Ghost & Sandbox Route Lab + Future Netcode Adapter Hook.
 * Shares one compact quantized frame schema: [tMs, x, y, z, yaw, speed, tierIdx].
 */

export class ReplaySystem {
  constructor({ storage }) {
    this.storage = storage;
    this.recording = true;
    this.currentFrames = [];
    this._recordAccumMs = 0;

    this.activeGhost = null;
    this.ghostPlaybackEnabled = true;
    this.routeMarker = null;

    this.netAdapter = {
      connected: false,
      onLocalSnapshot: null,
      getRemoteSnapshots: () => [],
    };
  }

  configurePaceGhost(seed, circuitPoints, goldTimeMs) {
    if (!Array.isArray(circuitPoints) || circuitPoints.length < 2 || !Number.isFinite(goldTimeMs) || goldTimeMs <= 0) {
      this.paceGhost = null;
      return null;
    }
    const segLens = [];
    let totalLen = 0;
    for (let i = 0; i < circuitPoints.length - 1; i++) {
      const a = circuitPoints[i];
      const b = circuitPoints[i + 1];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      segLens.push(d);
      totalLen += d;
    }
    if (totalLen < 10) {
      this.paceGhost = null;
      return null;
    }
    const avgSpd = totalLen / (goldTimeMs / 1000);
    const frames = [];
    const stepMs = 150;
    const sampleCount = Math.min(2400, Math.max(20, Math.ceil(goldTimeMs / stepMs)));
    for (let s = 0; s <= sampleCount; s++) {
      const tMs = Math.min(goldTimeMs, Math.round((s / sampleCount) * goldTimeMs));
      const targetDist = (tMs / goldTimeMs) * totalLen;
      let acc = 0;
      let idx = 0;
      while (idx < segLens.length - 1 && acc + segLens[idx] < targetDist) {
        acc += segLens[idx++];
      }
      const a = circuitPoints[idx];
      const b = circuitPoints[Math.min(circuitPoints.length - 1, idx + 1)];
      const segD = Math.max(0.001, segLens[idx] || 1);
      const frac = Math.max(0, Math.min(1, (targetDist - acc) / segD));
      const x = a.x + (b.x - a.x) * frac;
      const y = (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * frac;
      const z = a.z + (b.z - a.z) * frac;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      frames.push([tMs, x, y, z, yaw, avgSpd, 1, 0]);
    }
    this.paceGhost = {
      seed,
      isSandbox: false,
      isPaceGhost: true,
      durationMs: Math.round(goldTimeMs),
      frames,
    };
    return this.paceGhost;
  }

  startRun(currentSeed = null, { usePaceFallback = false } = {}) {
    this.currentFrames = [];
    this._recordAccumMs = 0;
    const saved = this.storage.getGhost(currentSeed);
    if (saved) {
      this.activeGhost = saved;
    } else if (usePaceFallback && this.paceGhost && this.paceGhost.seed === currentSeed) {
      this.activeGhost = this.paceGhost;
    } else {
      this.activeGhost = null;
    }
  }

  captureTick(controller, elapsedMs, dtMs) {
    this._recordAccumMs += dtMs;
    if (this._recordAccumMs >= 50 && this.currentFrames.length < 7000) {
      this._recordAccumMs = 0;
      const frame = controller.toCompactFrame(elapsedMs);
      if (this.recording) {
        this.currentFrames.push(frame);
      }
      if (this.netAdapter.connected && typeof this.netAdapter.onLocalSnapshot === 'function') {
        this.netAdapter.onLocalSnapshot(frame);
      }
    }
  }

  saveCurrentAsGhost(seed, isSandbox, durationMs) {
    if (this.currentFrames.length < 3) return false;
    const payload = {
      seed,
      isSandbox: Boolean(isSandbox),
      durationMs: Math.round(durationMs),
      frames: this.currentFrames.slice(),
    };
    const ok = this.storage.saveGhost(payload);
    if (ok) this.activeGhost = payload;
    return ok;
  }

  clearGhost(seed = null) {
    this.storage.clearGhost(seed);
    this.activeGhost = null;
  }

  setRouteMarker(controller) {
    this.routeMarker = {
      x: controller.pos.x,
      y: controller.pos.y + 0.1,
      z: controller.pos.z,
      yaw: controller.yaw,
    };
    return this.routeMarker;
  }

  sampleGhost(elapsedMs, currentSeed = null) {
    if (!this.ghostPlaybackEnabled || !this.activeGhost || this.activeGhost.frames.length < 2) {
      return null;
    }
    if (currentSeed && this.activeGhost.seed && this.activeGhost.seed !== currentSeed) {
      return null;
    }
    const frames = this.activeGhost.frames;
    if (elapsedMs <= frames[0][0]) {
      const f = frames[0];
      return { x: f[1], y: f[2], z: f[3], yaw: f[4], speed: f[5], tierIdx: f[6], wallClimbing: Boolean(f[7]) };
    }
    const last = frames[frames.length - 1];
    if (elapsedMs >= last[0]) {
      return {
        x: last[1],
        y: last[2],
        z: last[3],
        yaw: last[4],
        speed: last[5],
        tierIdx: last[6],
        wallClimbing: Boolean(last[7]),
        done: true,
      };
    }

    let lo = 0;
    let hi = frames.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid][0] <= elapsedMs) lo = mid;
      else hi = mid;
    }
    const a = frames[lo];
    const b = frames[hi];
    const span = Math.max(1, b[0] - a[0]);
    const t = Math.min(1, Math.max(0, (elapsedMs - a[0]) / span));

    let dyaw = b[4] - a[4];
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;

    return {
      x: a[1] + (b[1] - a[1]) * t,
      y: a[2] + (b[2] - a[2]) * t,
      z: a[3] + (b[3] - a[3]) * t,
      yaw: a[4] + dyaw * t,
      speed: a[5] + (b[5] - a[5]) * t,
      tierIdx: a[6],
      wallClimbing: Boolean(a[7]),
      done: false,
    };
  }
}
