/**
 * Pure Web Audio API procedural sound synthesizer.
 * Zero external audio files, capped voice count, speed-mapped wind & Overdrive hum,
 * footsteps, slide hiss, wall-run shimmer, combo chimes, multi-tier shatter, and finish chords.
 */

const MAX_VOICES = 16;

export class SoundEngine {
  constructor({ storage }) {
    this.storage = storage;
    this.ctx = null;
    this.masterGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.humOsc = null;
    this.humGain = null;
    this._noiseBuffer = null;
    this._activeVoices = 0;
    this.muted = Boolean(storage.state.settings.soundMuted);
    this.volume = storage.state.settings.masterVolume ?? 0.65;
  }

  ensureUnlocked() {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.ctx.destination);
        this._buildNoiseBuffer();
        this._initContinuousBeds();
      } catch {
        this.ctx = null;
      }
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _buildNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }
    this._noiseBuffer = buf;
  }

  _initContinuousBeds() {
    if (!this.ctx || !this._noiseBuffer) return;
    // Dynamic wind bed
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 260;
    this.windFilter.Q.value = 0.85;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.0;

    src.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    src.start();
    this._windSource = src;

    // Subtle turbine Overdrive hum
    this.humOsc = this.ctx.createOscillator();
    this.humOsc.type = 'sine';
    this.humOsc.frequency.value = 110;
    this.humGain = this.ctx.createGain();
    this.humGain.gain.value = 0.0;
    this.humOsc.connect(this.humGain);
    this.humGain.connect(this.masterGain);
    this.humOsc.start();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.storage.updateSettings({ soundMuted: this.muted });
    if (!this.muted) {
      this.ensureUnlocked();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(vol) {
    this.volume = Math.min(1, Math.max(0, Number(vol) || 0));
    this.storage.updateSettings({ masterVolume: this.volume });
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setPaused(paused) {
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    } else if (!paused && !this.muted && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  updateWind(speed, isBoosting) {
    if (!this.ctx || !this.windGain || !this.windFilter || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const norm = Math.min(1, Math.max(0, (speed - 6) / 48));
    const targetGain = norm * norm * (isBoosting ? 0.35 : 0.22);
    const targetFreq = 220 + norm * 1750 + (isBoosting ? 460 : 0);
    this.windGain.gain.setTargetAtTime(targetGain, now, 0.06);
    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.06);

    if (this.humOsc && this.humGain) {
      const humLevel = speed > 24 ? Math.min(0.065, ((speed - 24) / 30) * 0.055 + (isBoosting ? 0.02 : 0)) : 0;
      this.humGain.gain.setTargetAtTime(humLevel, now, 0.08);
      this.humOsc.frequency.setTargetAtTime(105 + norm * 140 + (isBoosting ? 35 : 0), now, 0.08);
    }
  }

  _canSpawnVoice() {
    return Boolean(this.ctx && !this.muted && this.ctx.state === 'running' && this._activeVoices < MAX_VOICES);
  }

  _playTone({ freqStart, freqEnd, duration, type = 'triangle', gain = 0.14, delay = 0 }) {
    if (!this._canSpawnVoice()) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(g);
    g.connect(this.masterGain);
    this._activeVoices++;
    osc.onended = () => {
      this._activeVoices = Math.max(0, this._activeVoices - 1);
      osc.disconnect();
      g.disconnect();
    };
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _playNoiseBurst({ freq = 900, duration = 0.16, gain = 0.18 }) {
    if (!this._canSpawnVoice() || !this._noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    this._activeVoices++;
    src.onended = () => {
      this._activeVoices = Math.max(0, this._activeVoices - 1);
      src.disconnect();
      filter.disconnect();
      g.disconnect();
    };
    src.start(now, Math.random() * 1.2, duration + 0.02);
  }

  playFootstep(speed, onWater = false) {
    if (onWater) {
      this._playNoiseBurst({ freq: 1450 + Math.min(1200, speed * 14), duration: 0.08, gain: 0.11 });
      this._playTone({ freqStart: 220, freqEnd: 110, duration: 0.05, type: 'sine', gain: 0.05 });
      return;
    }
    const pitch = 115 + Math.min(95, speed * 1.85);
    this._playTone({ freqStart: pitch, freqEnd: 52, duration: 0.055, type: 'triangle', gain: 0.068 });
  }

  playWaterSplash(heavy = true) {
    this._playNoiseBurst({ freq: heavy ? 620 : 1200, duration: heavy ? 0.42 : 0.22, gain: heavy ? 0.22 : 0.14 });
    this._playTone({
      freqStart: heavy ? 190 : 280,
      freqEnd: heavy ? 52 : 120,
      duration: heavy ? 0.32 : 0.14,
      type: 'sine',
      gain: heavy ? 0.16 : 0.09,
    });
  }

  playWaterRespawn() {
    this._playTone({ freqStart: 320, freqEnd: 640, duration: 0.18, type: 'triangle', gain: 0.11 });
    this._playTone({ freqStart: 480, freqEnd: 880, duration: 0.16, type: 'sine', gain: 0.08, delay: 0.06 });
  }

  playSlide(airborne = false) {
    if (airborne) {
      this._playTone({ freqStart: 540, freqEnd: 120, duration: 0.22, type: 'sawtooth', gain: 0.09 });
    } else {
      this._playNoiseBurst({ freq: 1850, duration: 0.18, gain: 0.12 });
    }
  }

  playWallRun() {
    this._playTone({ freqStart: 320, freqEnd: 520, duration: 0.14, type: 'sine', gain: 0.08 });
  }

  playCombo(count) {
    const base = 440 * Math.pow(1.06, Math.min(12, count));
    this._playTone({ freqStart: base, freqEnd: base * 1.25, duration: 0.14, type: 'sine', gain: 0.09 });
  }

  playJump(wallJump = false) {
    this._playTone({
      freqStart: wallJump ? 280 : 195,
      freqEnd: wallJump ? 720 : 510,
      duration: 0.15,
      type: 'sine',
      gain: 0.14,
    });
  }

  playJumpMissed() {
    this._playTone({ freqStart: 135, freqEnd: 88, duration: 0.07, type: 'square', gain: 0.05 });
  }

  playLand(impactVel) {
    const g = Math.min(0.24, 0.07 + impactVel * 0.0075);
    this._playTone({ freqStart: 125, freqEnd: 40, duration: 0.12, type: 'sine', gain: g });
  }

  playBoostSurge() {
    this._playTone({ freqStart: 230, freqEnd: 920, duration: 0.28, type: 'sawtooth', gain: 0.12 });
    this._playTone({ freqStart: 345, freqEnd: 1180, duration: 0.24, type: 'triangle', gain: 0.09, delay: 0.04 });
  }

  playShatter(tier, kind = 'crate') {
    const dur = tier === 3 ? 0.38 : tier === 2 ? 0.25 : 0.15;
    const freq = kind === 'glass' ? 2400 : tier === 3 ? 360 : 1100;
    this._playNoiseBurst({ freq, duration: dur, gain: 0.14 + tier * 0.06 });
    if (kind === 'glass') {
      this._playTone({ freqStart: 1900, freqEnd: 2900, duration: 0.14, type: 'sine', gain: 0.08 });
    }
    this._playTone({
      freqStart: tier === 3 ? 95 : 155,
      freqEnd: 34,
      duration: dur,
      type: 'triangle',
      gain: 0.12 + tier * 0.05,
    });
  }

  playNearMiss() {
    this._playTone({ freqStart: 780, freqEnd: 1240, duration: 0.13, type: 'sine', gain: 0.11 });
  }

  playCheckpoint() {
    this._playTone({ freqStart: 523.25, freqEnd: 523.25, duration: 0.14, type: 'triangle', gain: 0.13, delay: 0 });
    this._playTone({ freqStart: 659.25, freqEnd: 659.25, duration: 0.18, type: 'triangle', gain: 0.13, delay: 0.09 });
  }

  playDispatchResolved() {
    this._playTone({ freqStart: 440, freqEnd: 440, duration: 0.12, type: 'triangle', gain: 0.13, delay: 0 });
    this._playTone({ freqStart: 554.37, freqEnd: 554.37, duration: 0.12, type: 'triangle', gain: 0.13, delay: 0.08 });
    this._playTone({ freqStart: 880, freqEnd: 880, duration: 0.25, type: 'sine', gain: 0.14, delay: 0.16 });
  }

  playFinish() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._playTone({ freqStart: f, freqEnd: f, duration: 0.28, type: 'triangle', gain: 0.14, delay: idx * 0.08 });
    });
  }

  playPhaseDash() {
    this._playNoiseBurst({ freq: 2200, duration: 0.16, gain: 0.17 });
    this._playTone({ freqStart: 190, freqEnd: 1120, duration: 0.2, type: 'sawtooth', gain: 0.12 });
    this._playTone({ freqStart: 620, freqEnd: 1680, duration: 0.15, type: 'sine', gain: 0.09, delay: 0.03 });
  }

  playRailStart() {
    this._playNoiseBurst({ freq: 2650, duration: 0.14, gain: 0.14 });
    this._playTone({ freqStart: 520, freqEnd: 940, duration: 0.14, type: 'triangle', gain: 0.1 });
  }

  playVault() {
    this._playTone({ freqStart: 240, freqEnd: 620, duration: 0.12, type: 'triangle', gain: 0.11 });
    this._playNoiseBurst({ freq: 1400, duration: 0.09, gain: 0.08 });
  }

  playFlowBank() {
    this._playTone({ freqStart: 587.33, freqEnd: 587.33, duration: 0.12, type: 'sine', gain: 0.09, delay: 0 });
    this._playTone({ freqStart: 880, freqEnd: 880, duration: 0.18, type: 'sine', gain: 0.1, delay: 0.07 });
  }

  playOvertake() {
    this._playTone({ freqStart: 523.25, freqEnd: 783.99, duration: 0.13, type: 'triangle', gain: 0.12, delay: 0 });
    this._playTone({ freqStart: 783.99, freqEnd: 1046.5, duration: 0.18, type: 'sine', gain: 0.11, delay: 0.07 });
  }

  playSlingshot() {
    this._playNoiseBurst({ freq: 2400, duration: 0.22, gain: 0.17 });
    this._playTone({ freqStart: 280, freqEnd: 1320, duration: 0.26, type: 'sawtooth', gain: 0.13 });
    this._playTone({ freqStart: 587.33, freqEnd: 1567.98, duration: 0.22, type: 'triangle', gain: 0.1, delay: 0.04 });
  }

  playWrongOrder() {
    this._playTone({ freqStart: 210, freqEnd: 150, duration: 0.12, type: 'square', gain: 0.08, delay: 0 });
    this._playTone({ freqStart: 165, freqEnd: 115, duration: 0.14, type: 'square', gain: 0.08, delay: 0.09 });
  }

  getActiveVoiceCount() {
    return this._activeVoices;
  }

  dispose() {
    try {
      if (this._windSource) this._windSource.stop();
      if (this.humOsc) this.humOsc.stop();
      if (this.ctx) this.ctx.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
