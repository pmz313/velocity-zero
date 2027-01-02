/**
 * Local-first persistence manager for VELOCITY // ZERO (Infinite Voxel Metropolis).
 * Schema-validated localStorage wrapper with strict Sandbox/Free-Roam PB isolation
 * and sanitized JSON diagnostic export.
 */

const STORAGE_KEY = 'velocity_zero_v4_metropolis';
const SCHEMA_VERSION = 4;

export const MEDAL_TIERS = [
  { id: 'ZERO', label: 'ZERO ACE', avgSpeed: 60, color: '#00e5ff' },
  { id: 'GOLD', label: 'GOLD', avgSpeed: 46, color: '#ffb703' },
  { id: 'SILVER', label: 'SILVER', avgSpeed: 34, color: '#e2e8f0' },
  { id: 'BRONZE', label: 'BRONZE', avgSpeed: 22, color: '#f97316' },
];

export function computeCircuitMedalTimes(totalDistanceMeters) {
  const dist = Math.max(240, Number(totalDistanceMeters) || 1200);
  return {
    ZERO: Math.round((dist / 60) * 1000),
    GOLD: Math.round((dist / 46) * 1000),
    SILVER: Math.round((dist / 34) * 1000),
    BRONZE: Math.round((dist / 22) * 1000),
  };
}

export function evaluateCircuitMedal(timeMs, medalTimes) {
  if (!medalTimes || !Number.isFinite(timeMs) || timeMs <= 0) return null;
  if (timeMs <= medalTimes.ZERO) return MEDAL_TIERS[0];
  if (timeMs <= medalTimes.GOLD) return MEDAL_TIERS[1];
  if (timeMs <= medalTimes.SILVER) return MEDAL_TIERS[2];
  if (timeMs <= medalTimes.BRONZE) return MEDAL_TIERS[3];
  return null;
}

export function createDefaultSave() {
  return {
    version: SCHEMA_VERSION,
    // Ranked Circuit PBs keyed by seed — Sandbox & Free-Roam runs never write here.
    record: null, // Legacy / latest overall record mirror for backwards compatibility
    recordsBySeed: {}, // { [seed]: { bestTimeMs, maxSpeed, cleanRating, rescues, seed, splits, medal, recordedAt } }
    bestFlowBySeed: {}, // { [seed]: number }
    bestCollapseBySeed: {}, // { [seed]: number } (meters survived)
    raceWinsBySeed: {}, // { [seed]: number }
    speedTrapsBySeed: {}, // { [seed]: { [trapId]: bestKmh } }
    settings: {
      profile: 'default', // 'default' | 'left-handed' | 'time-trial'
      dprCap: 'auto', // 'auto' | '1' | '1.5' | '2'
      soundMuted: false,
      masterVolume: 0.65,
      stickDeadzone: 0.12,
      touchControlsOverride: 'auto', // 'auto' | 'on' | 'off'
      mouseSensitivity: 1.0,
      autoFollowCamera: true,
      precisionSteering: true,
      reducedMotion: false,
      weather: 'golden-noon',
      citySeed: 'SOLAR-777',
      rivalDifficulty: 'apex', // 'cruiser' | 'apex' | 'supersonic'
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
  const splits = Array.isArray(rec.splits)
    ? rec.splits.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0).slice(0, 16)
    : [];
  const medal = ['ZERO', 'GOLD', 'SILVER', 'BRONZE'].includes(rec.medal) ? rec.medal : null;
  return {
    bestTimeMs: Math.round(rec.bestTimeMs),
    maxSpeed: typeof rec.maxSpeed === 'number' && Number.isFinite(rec.maxSpeed) ? Number(rec.maxSpeed.toFixed(1)) : 0,
    cleanRating: typeof rec.cleanRating === 'string' ? rec.cleanRating.slice(0, 24) : 'CLEAN',
    rescues: typeof rec.rescues === 'number' && Number.isFinite(rec.rescues) ? Math.max(0, Math.floor(rec.rescues)) : 0,
    seed: typeof rec.seed === 'string' ? rec.seed.slice(0, 32) : 'SOLAR-777',
    splits,
    medal,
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
      if (isPlainObject(parsed.recordsBySeed)) {
        for (const [k, v] of Object.entries(parsed.recordsBySeed)) {
          const valid = validateRecord(v);
          if (valid) base.recordsBySeed[k.slice(0, 32)] = valid;
        }
      }
      if (isPlainObject(parsed.bestFlowBySeed)) {
        for (const [k, v] of Object.entries(parsed.bestFlowBySeed)) {
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
            base.bestFlowBySeed[k.slice(0, 32)] = Math.round(v);
          }
        }
      }
      if (isPlainObject(parsed.bestCollapseBySeed)) {
        for (const [k, v] of Object.entries(parsed.bestCollapseBySeed)) {
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
            base.bestCollapseBySeed[k.slice(0, 32)] = Math.round(v);
          }
        }
      }
      if (isPlainObject(parsed.raceWinsBySeed)) {
        for (const [k, v] of Object.entries(parsed.raceWinsBySeed)) {
          if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
            base.raceWinsBySeed[k.slice(0, 32)] = Math.floor(v);
          }
        }
      }
      if (isPlainObject(parsed.speedTrapsBySeed)) {
        for (const [seedK, traps] of Object.entries(parsed.speedTrapsBySeed)) {
          if (!isPlainObject(traps)) continue;
          const cleanSeed = seedK.slice(0, 32);
          base.speedTrapsBySeed[cleanSeed] = {};
          for (const [trapId, kmh] of Object.entries(traps)) {
            if (typeof kmh === 'number' && Number.isFinite(kmh) && kmh > 0 && kmh < 999) {
              base.speedTrapsBySeed[cleanSeed][trapId.slice(0, 32)] = Math.round(kmh);
            }
          }
        }
      }
      if (base.record && !base.recordsBySeed[base.record.seed]) {
        base.recordsBySeed[base.record.seed] = base.record;
      }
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
        if (typeof s.autoFollowCamera === 'boolean') {
          base.settings.autoFollowCamera = s.autoFollowCamera;
        }
        if (typeof s.precisionSteering === 'boolean') {
          base.settings.precisionSteering = s.precisionSteering;
        }
        if (typeof s.reducedMotion === 'boolean') {
          base.settings.reducedMotion = s.reducedMotion;
        }
        const normWeather = s.weather === 'cyber-dusk' ? 'amber-dusk' : s.weather;
        if (['golden-noon', 'solar-dawn', 'amber-dusk', 'neon-overcast'].includes(normWeather)) {
          base.settings.weather = normWeather;
        }
        if (typeof s.citySeed === 'string' && s.citySeed.trim().length > 0) {
          base.settings.citySeed = s.citySeed.trim().toUpperCase().slice(0, 32);
        }
        if (['cruiser', 'apex', 'supersonic'].includes(s.rivalDifficulty)) {
          base.settings.rivalDifficulty = s.rivalDifficulty;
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

  getRecordForSeed(seed) {
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    return this.state.recordsBySeed?.[key] || (this.state.record?.seed === key ? this.state.record : null);
  }

  getBestFlowForSeed(seed) {
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    return this.state.bestFlowBySeed?.[key] || 0;
  }

  getBestCollapseForSeed(seed) {
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    return this.state.bestCollapseBySeed?.[key] || 0;
  }

  recordCollapseDistance(seed, distMeters) {
    const d = Math.max(0, Math.round(Number(distMeters) || 0));
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    const prev = this.getBestCollapseForSeed(key);
    const isNewPB = d > prev;
    if (isNewPB) {
      if (!this.state.bestCollapseBySeed) this.state.bestCollapseBySeed = {};
      this.state.bestCollapseBySeed[key] = d;
      this.save();
    }
    return { isNewPB, bestDistance: Math.max(prev, d) };
  }

  getRaceWinsForSeed(seed) {
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    return this.state.raceWinsBySeed?.[key] || 0;
  }

  getSpeedTrapRecord(seed, trapId) {
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    return this.state.speedTrapsBySeed?.[key]?.[trapId] || 0;
  }

  recordSpeedTrap(seed, trapId, speedKmh, { isSandbox = false } = {}) {
    const kmh = Math.round(Number(speedKmh) || 0);
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    const prev = this.getSpeedTrapRecord(key, trapId);
    if (isSandbox || kmh <= 0) {
      return { isNewRecord: false, bestKmh: Math.max(prev, kmh), prevKmh: prev };
    }
    const isNewRecord = kmh > prev;
    if (isNewRecord) {
      if (!this.state.speedTrapsBySeed) this.state.speedTrapsBySeed = {};
      if (!this.state.speedTrapsBySeed[key]) this.state.speedTrapsBySeed[key] = {};
      this.state.speedTrapsBySeed[key][trapId] = kmh;
      this.save();
    }
    return { isNewRecord, bestKmh: isNewRecord ? kmh : prev, prevKmh: prev };
  }

  recordRaceWin(seed, { isSandbox = false } = {}) {
    if (isSandbox) return 0;
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    const next = this.getRaceWinsForSeed(key) + 1;
    this.state.raceWinsBySeed[key] = next;
    this.save();
    return next;
  }

  recordFlowScore(seed, score, { isSandbox = false } = {}) {
    if (isSandbox || !Number.isFinite(score) || score <= 0) return false;
    const key = String(seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    const prev = this.getBestFlowForSeed(key);
    if (score > prev) {
      this.state.bestFlowBySeed[key] = Math.round(score);
      this.save();
      return true;
    }
    return false;
  }

  recordRunResult(result, { isSandbox, practiceGraceUsed }) {
    if (isSandbox || practiceGraceUsed) {
      return { saved: false, isNewPB: false, reason: 'SANDBOX_ISOLATED' };
    }
    const seedKey = String(result.seed || this.state.settings.citySeed || 'SOLAR-777').slice(0, 32);
    const existing = this.getRecordForSeed(seedKey);
    const isNewPB = !existing || result.timeMs < existing.bestTimeMs;
    if (isNewPB) {
      const rec = {
        bestTimeMs: Math.round(result.timeMs),
        maxSpeed: Number(result.maxSpeed.toFixed(1)),
        cleanRating: result.cleanRating,
        rescues: result.rescues,
        seed: seedKey,
        splits: Array.isArray(result.splits) ? result.splits.map((n) => Math.round(n)) : [],
        medal: result.medal || null,
        recordedAt: new Date().toISOString(),
      };
      this.state.recordsBySeed[seedKey] = rec;
      this.state.record = rec;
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

  getGhost(seed = null) {
    const g = this.state.ghost || null;
    if (!g) return null;
    if (seed && g.seed && g.seed !== seed) return null;
    return g;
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
      version: '5.0.0-grand-metropolis',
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
      rankedRecord: this.getRecordForSeed(this.state.settings.citySeed)
        ? {
            bestTimeMs: this.getRecordForSeed(this.state.settings.citySeed).bestTimeMs,
            seed: this.state.settings.citySeed,
          }
        : null,
      rankedSeedCount: Object.keys(this.state.recordsBySeed || {}).length,
      ghostFrames: this.state.ghost ? this.state.ghost.frames.length : 0,
      ghostSeed: this.state.ghost ? this.state.ghost.seed : null,
      runtime: runtimeStats,
    };
  }
}
