/**
 * Local-first persistence manager for VELOCITY // ZERO (Infinite Voxel Metropolis).
 * Schema-validated localStorage wrapper with strict Sandbox/Free-Roam PB isolation
 * and sanitized JSON diagnostic export.
 */

const STORAGE_KEY = 'velocity_zero_v4_metropolis';
const SCHEMA_VERSION = 4;

export function createDefaultSave() {
  return {
    version: SCHEMA_VERSION,
    // Ranked Circuit PB ONLY — Sandbox & Free-Roam runs never write here.
    record: null, // { bestTimeMs, maxSpeed, cleanRating, rescues, seed, recordedAt }
    settings: {
      profile: 'default', // 'default' | 'left-handed' | 'time-trial'
      dprCap: 'auto', // 'auto' | '1' | '1.5' | '2'
      soundMuted: false,
      masterVolume: 0.65,
      stickDeadzone: 0.12,
      touchControlsOverride: 'auto', // 'auto' | 'on' | 'off'
      mouseSensitivity: 1.0,
      weather: 'golden-noon',
      citySeed: 'SOLAR-777',
    },
    ghost: null, // { seed, isSandbox, durationMs, frames: [...] }
  };
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function validateRecord(rec) {
  if (!isPlainObject(rec)) return null;
  if (typeof rec.bestTimeMs !== 'number' || !Number.isFinite(rec.bestTimeMs) || rec.bestTimeMs <= 0) {
    return null;
  }
  return {
    bestTimeMs: Math.round(rec.bestTimeMs),
    maxSpeed: typeof rec.maxSpeed === 'number' && Number.isFinite(rec.maxSpeed) ? Number(rec.maxSpeed.toFixed(1)) : 0,
    cleanRating: typeof rec.cleanRating === 'string' ? rec.cleanRating.slice(0, 24) : 'CLEAN',
    rescues: typeof rec.rescues === 'number' && Number.isFinite(rec.rescues) ? Math.max(0, Math.floor(rec.rescues)) : 0,
    seed: typeof rec.seed === 'string' ? rec.seed.slice(0, 32) : 'SOLAR-777',
    recordedAt: typeof rec.recordedAt === 'string' ? rec.recordedAt.slice(0, 32) : '',
  };
}

function validateGhost(ghost) {
  if (!isPlainObject(ghost) || !Array.isArray(ghost.frames)) return null;
  if (ghost.frames.length < 2 || ghost.frames.length > 7200) return null;
  return {
    seed: typeof ghost.seed === 'string' ? ghost.seed.slice(0, 32) : 'SOLAR-777',
    isSandbox: Boolean(ghost.isSandbox),
    durationMs: typeof ghost.durationMs === 'number' && Number.isFinite(ghost.durationMs) ? ghost.durationMs : 0,
    frames: ghost.frames.filter(
      (f) => Array.isArray(f) && f.length >= 6 && f.every((n) => typeof n === 'number' && Number.isFinite(n))
    ),
  };
}

export class StorageManager {
  constructor() {
    this.available = this._probeLocalStorage();
    this.state = this.load();
    this.lastError = null;
  }

  _probeLocalStorage() {
    try {
      const k = '__vz_probe__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return true;
    } catch {
      return false;
    }
  }

  load() {
    const base = createDefaultSave();
    if (!this.available) return base;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed) || parsed.version !== SCHEMA_VERSION) return base;

      base.record = validateRecord(parsed.record);
      base.ghost = validateGhost(parsed.ghost);

      if (isPlainObject(parsed.settings)) {
        const s = parsed.settings;
        if (['default', 'left-handed', 'time-trial'].includes(s.profile)) base.settings.profile = s.profile;
        if (['auto', '1', '1.5', '2'].includes(String(s.dprCap))) base.settings.dprCap = String(s.dprCap);
        if (typeof s.soundMuted === 'boolean') base.settings.soundMuted = s.soundMuted;
        if (typeof s.masterVolume === 'number' && Number.isFinite(s.masterVolume)) {
          base.settings.masterVolume = Math.min(1, Math.max(0, s.masterVolume));
        }
        if (typeof s.stickDeadzone === 'number' && Number.isFinite(s.stickDeadzone)) {
          base.settings.stickDeadzone = Math.min(0.35, Math.max(0.04, s.stickDeadzone));
        }
        if (['auto', 'on', 'off'].includes(s.touchControlsOverride)) {
          base.settings.touchControlsOverride = s.touchControlsOverride;
        }
        if (typeof s.mouseSensitivity === 'number' && Number.isFinite(s.mouseSensitivity)) {
          base.settings.mouseSensitivity = Math.min(2.5, Math.max(0.3, s.mouseSensitivity));
        }
        if (['golden-noon', 'solar-dawn', 'amber-dusk', 'neon-overcast'].includes(s.weather)) {
          base.settings.weather = s.weather;
        }
        if (typeof s.citySeed === 'string' && s.citySeed.trim().length > 0) {
          base.settings.citySeed = s.citySeed.trim().toUpperCase().slice(0, 32);
        }
      }

      return base;
    } catch (err) {
      this.lastError = String(err?.message || err);
      return base;
    }
  }

  save() {
    if (!this.available) return false;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      return true;
    } catch (err) {
      this.lastError = String(err?.message || err);
      return false;
    }
  }

  recordRunResult(result, { isSandbox, practiceGraceUsed }) {
    if (isSandbox || practiceGraceUsed) {
      return { saved: false, isNewPB: false, reason: 'SANDBOX_ISOLATED' };
    }
    const existing = this.state.record;
    const isNewPB = !existing || result.timeMs < existing.bestTimeMs;
    if (isNewPB) {
      this.state.record = {
        bestTimeMs: Math.round(result.timeMs),
        maxSpeed: Number(result.maxSpeed.toFixed(1)),
        cleanRating: result.cleanRating,
        rescues: result.rescues,
        seed: result.seed || this.state.settings.citySeed,
        recordedAt: new Date().toISOString(),
      };
      this.save();
    }
    return { saved: isNewPB, isNewPB, reason: isNewPB ? 'NEW_PB' : 'SLOWER_THAN_PB' };
  }

  saveGhost(ghostPayload) {
    const validated = validateGhost(ghostPayload);
    if (!validated) return false;
    this.state.ghost = validated;
    return this.save();
  }

  getGhost() {
    return this.state.ghost || null;
  }

  clearGhost() {
    this.state.ghost = null;
    this.save();
  }

  updateSettings(patch) {
    Object.assign(this.state.settings, patch);
    this.save();
  }

  resetAll() {
    this.state = createDefaultSave();
    if (this.available) {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch (err) {
        this.lastError = String(err?.message || err);
      }
    }
    return this.state;
  }

  buildSanitizedDiagnostics(runtimeStats) {
    return {
      app: 'VELOCITY // ZERO',
      version: '4.0.0-infinite-voxel',
      schemaVersion: SCHEMA_VERSION,
      exportedAtUtc: new Date().toISOString(),
      storageAvailable: this.available,
      lastStorageError: this.lastError,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: Math.round((window.devicePixelRatio || 1) * 100) / 100,
        coarsePointer: window.matchMedia?.('(pointer: coarse)')?.matches ?? false,
      },
      settings: { ...this.state.settings },
      rankedRecord: this.state.record ? { bestTimeMs: this.state.record.bestTimeMs, seed: this.state.record.seed } : null,
      ghostFrames: this.state.ghost ? this.state.ghost.frames.length : 0,
      runtime: runtimeStats,
    };
  }
}
