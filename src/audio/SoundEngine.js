/**
 * Pure Web Audio API procedural sound synthesizer (v5.7).
 * Zero external audio files, capped voice count, master Kinetic Focus lowpass time-dilation filter,
 * speed-mapped wind & Overdrive/Slipstream hum, velocity-reactive Solar-Cyber synth pulse bed,
 * continuous metallic rail-grind/wall-slide sparks bed, stereo Doppler rival whooshes, and crisp SFX.
 */

const MAX_VOICES = 16;

export class SoundEngine {
  constructor({ storage }) {
    this.storage = storage;
    this.ctx = null;
    this.masterGain = null;
    this.focusFilter = null;
    this.windGain = null;
    this.windFilter = null;
    this.humOsc = null;
    this.humGain = null;
    this.grindFilter = null;
    this.grindGain = null;
    this.grindOsc = null;
    this.grindOscGain = null;
    this.synthOsc = null;
    this.synthFifthOsc = null;
    this.synthFilter = null;
    this.synthGain = null;
    this.synthLfo = null;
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

        // Master Kinetic Focus time-dilation lowpass filter (sweeps 18.5 kHz -> 780 Hz in slow-mo!)
        this.focusFilter = this.ctx.createBiquadFilter();
        this.focusFilter.type = 'lowpass';
        this.focusFilter.frequency.value = 18500;
        this.focusFilter.Q.value = 0.7;
        this.focusFilter.connect(this.masterGain);

        this._buildNoiseBuffer();
        this._initContinuousBeds();
      } catch {
        this.ctx = null;
      }
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _getBusDest() {
    return this.focusFilter || this.masterGain;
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
    const bus = this._getBusDest();

    // 1. Dynamic wind bed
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
    this.windGain.connect(bus);
    src.start();
    this._windSource = src;

    // 2. Turbine Overdrive & Slipstream Draft harmonic hum
    this.humOsc = this.ctx.createOscillator();
    this.humOsc.type = 'sine';
    this.humOsc.frequency.value = 110;
    this.humGain = this.ctx.createGain();
    this.humGain.gain.value = 0.0;
    this.humOsc.connect(this.humGain);
    this.humGain.connect(bus);
    this.humOsc.start();

    // 3. Continuous metallic Rail-Grind & Wall-Slide friction bed
    const grindSrc = this.ctx.createBufferSource();
    grindSrc.buffer = this._noiseBuffer;
    grindSrc.loop = true;
    this.grindFilter = this.ctx.createBiquadFilter();
    this.grindFilter.type = 'bandpass';
    this.grindFilter.frequency.value = 2400;
    this.grindFilter.Q.value = 3.2;
    this.grindGain = this.ctx.createGain();
    this.grindGain.gain.value = 0.0;
    grindSrc.connect(this.grindFilter);
    this.grindFilter.connect(this.grindGain);
    this.grindGain.connect(bus);
    grindSrc.start();
    this._grindSource = grindSrc;

    this.grindOsc = this.ctx.createOscillator();
    this.grindOsc.type = 'sawtooth';
    this.grindOsc.frequency.value = 260;
    this.grindOscGain = this.ctx.createGain();
    this.grindOscGain.gain.value = 0.0;
    this.grindOsc.connect(this.grindOscGain);
    this.grindOscGain.connect(bus);
    this.grindOsc.start();

    // 4. Velocity-Reactive Solar-Cyber Synth Pulse Bed (D2 + A2 harmonic fifth through LFO-modulated lowpass!)
    this.synthOsc = this.ctx.createOscillator();
    this.synthOsc.type = 'sawtooth';
    this.synthOsc.frequency.value = 73.42; // D2
    this.synthFifthOsc = this.ctx.createOscillator();
    this.synthFifthOsc.type = 'triangle';
    this.synthFifthOsc.frequency.value = 110.0; // A2

    this.synthFilter = this.ctx.createBiquadFilter();
    this.synthFilter.type = 'lowpass';
    this.synthFilter.frequency.value = 180;
    this.synthFilter.Q.value = 2.4;

    this.synthGain = this.ctx.createGain();
    this.synthGain.gain.value = 0.0;

    // Rhythmic speed-reactive LFO driving synth filter cutoff
    this.synthLfo = this.ctx.createOscillator();
    this.synthLfo.type = 'sine';
    this.synthLfo.frequency.value = 2.4;
    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.value = 95;
    this.synthLfo.connect(lfoDepth);
    lfoDepth.connect(this.synthFilter.frequency);

    this.synthOsc.connect(this.synthFilter);
    this.synthFifthOsc.connect(this.synthFilter);
    this.synthFilter.connect(this.synthGain);
    this.synthGain.connect(bus);

    this.synthOsc.start();
    this.synthFifthOsc.start();
    this.synthLfo.start();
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

  updateWind(speed, isBoosting, opts = null) {
    if (!this.ctx || !this.windGain || !this.windFilter || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const focusFactor = opts?.focusFactor || 0;
    const draftCharge = opts?.draftCharge || 0;
    const launchCharge = opts?.launchCharge || 0;
    const collapseDanger = opts?.collapseDanger || 0;
    const isGrinding = Boolean(opts?.isGrinding);
    const isWallSliding = Boolean(opts?.isWallSliding);
    const comboCount = opts?.comboCount || 0;

    // 1. Kinetic Focus master low-pass time-dilation sweep
    if (this.focusFilter) {
      const targetCut = 18500 - focusFactor * 17680; // 18.5 kHz -> 820 Hz
      this.focusFilter.frequency.setTargetAtTime(Math.max(680, targetCut), now, 0.05);
      this.focusFilter.Q.setTargetAtTime(0.7 + focusFactor * 1.1, now, 0.05);
    }

    // 2. Speed-mapped wind bed (+ Collapse Storm roar when wall closes in!)
    const norm = Math.min(1, Math.max(0, (speed - 6) / 56));
    const targetGain = Math.min(0.42, norm * norm * (isBoosting ? 0.34 : 0.21) + collapseDanger * 0.16);
    const targetFreq = 220 + norm * 1750 + (isBoosting ? 460 : 0) + draftCharge * 320 - collapseDanger * 110;
    this.windGain.gain.setTargetAtTime(targetGain, now, 0.06);
    this.windFilter.frequency.setTargetAtTime(Math.max(120, targetFreq), now, 0.06);

    // 3. Turbine Overdrive + Slipstream Draft + Crouch-Charge Lightning Coil whine!
    if (this.humOsc && this.humGain) {
      const speedHum = speed > 22 ? Math.min(0.06, ((speed - 22) / 36) * 0.05 + (isBoosting ? 0.018 : 0)) : 0;
      const draftHum = draftCharge * 0.045;
      const chargeHum = launchCharge > 0.02 ? 0.035 + launchCharge * 0.075 : 0;
      const collapseHum = collapseDanger * 0.04;
      this.humGain.gain.setTargetAtTime(Math.min(0.12, speedHum + draftHum + chargeHum + collapseHum), now, 0.05);
      const targetHz =
        launchCharge > 0.02
          ? 160 + launchCharge * 540
          : 105 + norm * 140 + (isBoosting ? 35 : 0) + draftCharge * 95 - collapseDanger * 38;
      this.humOsc.frequency.setTargetAtTime(Math.max(55, targetHz), now, 0.05);
    }

    // 4. Continuous metallic Rail-Grind & Wall-Slide sparks synth
    if (this.grindGain && this.grindFilter && this.grindOsc && this.grindOscGain) {
      const grindActive = isGrinding || isWallSliding;
      const gTarget = grindActive ? (isGrinding ? 0.14 : 0.09) : 0.0;
      const gFreq = isGrinding ? 2100 + Math.min(1600, speed * 22) : 1350;
      this.grindGain.gain.setTargetAtTime(gTarget, now, 0.04);
      this.grindFilter.frequency.setTargetAtTime(gFreq, now, 0.05);
      this.grindOscGain.gain.setTargetAtTime(isGrinding ? 0.032 : 0.0, now, 0.04);
      this.grindOsc.frequency.setTargetAtTime(220 + Math.min(260, speed * 3.4), now, 0.05);
    }

    // 5. Velocity-Reactive Solar-Cyber Synth Pulse Bed (scales energy smoothly with speed & Flow combo)
    if (this.synthGain && this.synthFilter && this.synthLfo && this.synthOsc && this.synthFifthOsc) {
      const synthNorm = Math.min(1, Math.max(0, (speed - 14) / 62));
      const targetSynthGain = synthNorm > 0.02 ? 0.014 + synthNorm * (isBoosting ? 0.044 : 0.03) : 0.0;
      const targetSynthCut = 180 + synthNorm * 1150 + (isBoosting ? 420 : 0) + Math.min(400, comboCount * 55);
      const lfoHz = 2.2 + synthNorm * 4.4 + (isBoosting ? 1.2 : 0);
      // Slight harmonic transposition on high Flow chains (D -> E -> G)
      const rootHz = comboCount >= 6 ? 98.0 : comboCount >= 3 ? 82.41 : 73.42;
      this.synthGain.gain.setTargetAtTime(targetSynthGain, now, 0.12);
      this.synthFilter.frequency.setTargetAtTime(targetSynthCut, now, 0.1);
      this.synthLfo.frequency.setTargetAtTime(lfoHz, now, 0.12);
      this.synthOsc.frequency.setTargetAtTime(rootHz, now, 0.18);
      this.synthFifthOsc.frequency.setTargetAtTime(rootHz * 1.498, now, 0.18);
    }
  }

  _canSpawnVoice() {
    return Boolean(this.ctx && !this.muted && this.ctx.state === 'running' && this._activeVoices < MAX_VOICES);
  }

  _playTone({ freqStart, freqEnd, duration, type = 'triangle', gain = 0.14, delay = 0, pan = 0 }) {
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

    let panner = null;
    osc.connect(g);
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      g.connect(panner);
      panner.connect(this._getBusDest());
    } else {
      g.connect(this._getBusDest());
    }
    this._activeVoices++;
    osc.onended = () => {
      this._activeVoices = Math.max(0, this._activeVoices - 1);
      osc.disconnect();
      g.disconnect();
      if (panner) panner.disconnect();
    };
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _playNoiseBurst({ freq = 900, freqEnd = null, duration = 0.16, gain = 0.18, pan = 0 }) {
    if (!this._canSpawnVoice() || !this._noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    if (freqEnd && freqEnd !== freq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), now + duration);
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    let panner = null;
    src.connect(filter);
    filter.connect(g);
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      g.connect(panner);
      panner.connect(this._getBusDest());
    } else {
      g.connect(this._getBusDest());
    }
    this._activeVoices++;
    src.onended = () => {
      this._activeVoices = Math.max(0, this._activeVoices - 1);
      src.disconnect();
      filter.disconnect();
      g.disconnect();
      if (panner) panner.disconnect();
    };
    src.start(now, Math.random() * 1.2, duration + 0.02);
  }

  playRivalWhoosh(relSpeed = 24, pan = 0) {
    const intensity = Math.min(1, Math.max(0.25, relSpeed / 45));
    this._playNoiseBurst({
      freq: 1750,
      freqEnd: 260,
      duration: 0.24,
      gain: 0.16 * intensity,
      pan,
    });
    this._playTone({
      freqStart: 420 + intensity * 180,
      freqEnd: 135,
      duration: 0.22,
      type: 'sine',
      gain: 0.09 * intensity,
      pan,
    });
  }

  playFootstep(speed, onWater = false, surfaceTag = 'street') {
    if (onWater || surfaceTag === 'water') {
      this._playNoiseBurst({ freq: 1450 + Math.min(1200, speed * 14), duration: 0.08, gain: 0.11 });
      this._playTone({ freqStart: 220, freqEnd: 110, duration: 0.05, type: 'sine', gain: 0.05 });
      return;
    }
    const pitchBoost = Math.min(95, speed * 1.85);
    if (surfaceTag === 'glass') {
      // Crystalline high-Q skybridge tap
      this._playTone({ freqStart: 1320 + pitchBoost * 3.5, freqEnd: 940, duration: 0.045, type: 'sine', gain: 0.055 });
      this._playNoiseBurst({ freq: 3400, duration: 0.025, gain: 0.045 });
      return;
    }
    if (surfaceTag === 'roof' || surfaceTag === 'bridge') {
      // Resonant metallic steel-deck / rooftop tap
      this._playTone({ freqStart: 260 + pitchBoost * 1.6, freqEnd: 130, duration: 0.05, type: 'triangle', gain: 0.068 });
      this._playNoiseBurst({ freq: 2100 + pitchBoost * 4, duration: 0.032, gain: 0.05 });
      return;
    }
    const pitch = 115 + pitchBoost;
    this._playTone({ freqStart: pitch, freqEnd: 52, duration: 0.055, type: 'triangle', gain: 0.068 });
  }

  playUpdraftLaunch() {
    this._playNoiseBurst({ freq: 420, freqEnd: 2400, duration: 0.36, gain: 0.18 });
    this._playTone({ freqStart: 240, freqEnd: 880, duration: 0.32, type: 'sine', gain: 0.11 });
  }

  playSpeedTrapFlash(isNewRecord = false) {
    this._playTone({ freqStart: 784, freqEnd: 1175, duration: 0.14, type: 'triangle', gain: 0.13 });
    if (isNewRecord) {
      this._playTone({ freqStart: 1046, freqEnd: 1568, duration: 0.22, type: 'sine', gain: 0.14, delay: 0.07 });
    }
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

  playSonicBoom(heavy = false) {
    // Deep Mach barrier sub-bass punch + broadband thunderclap crack!
    this._playTone({ freqStart: heavy ? 115 : 95, freqEnd: 26, duration: heavy ? 0.42 : 0.32, type: 'sine', gain: heavy ? 0.24 : 0.18 });
    this._playNoiseBurst({ freq: heavy ? 1900 : 1450, duration: heavy ? 0.28 : 0.2, gain: heavy ? 0.22 : 0.16 });
    this._playTone({ freqStart: 620, freqEnd: 180, duration: 0.18, type: 'sawtooth', gain: 0.08, delay: 0.02 });
  }

  playFlashTimeToggle(entering = true) {
    if (entering) {
      // Iconic Flash-Time temporal pitch-drop swell
      this._playTone({ freqStart: 320, freqEnd: 58, duration: 0.34, type: 'sine', gain: 0.18 });
      this._playNoiseBurst({ freq: 950, duration: 0.2, gain: 0.11 });
    } else {
      // Crisp snap-back into normal time
      this._playTone({ freqStart: 90, freqEnd: 520, duration: 0.18, type: 'triangle', gain: 0.13 });
      this._playNoiseBurst({ freq: 2400, duration: 0.1, gain: 0.09 });
    }
  }

  playLightningSnap() {
    this._playNoiseBurst({ freq: 3800, duration: 0.075, gain: 0.12 });
    this._playTone({ freqStart: 1480, freqEnd: 520, duration: 0.07, type: 'sawtooth', gain: 0.065 });
  }

  playSpeedOrb(chain = 1, gold = false) {
    // Ascending pentatonic musical shimmer (D major pentatonic) that climbs with chain streak!
    const scale = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1479.98];
    const base = scale[(Math.max(1, chain) - 1) % scale.length];
    this._playTone({ freqStart: base, freqEnd: base * 1.12, duration: 0.13, type: 'sine', gain: 0.11 });
    if (gold) {
      this._playTone({ freqStart: base * 1.5, freqEnd: base * 2.0, duration: 0.2, type: 'triangle', gain: 0.1, delay: 0.04 });
    }
  }

  playSiphon() {
    this._playTone({ freqStart: 420, freqEnd: 1180, duration: 0.11, type: 'triangle', gain: 0.075 });
    this._playNoiseBurst({ freq: 3400, duration: 0.06, gain: 0.06 });
  }

  playLandingGrade(grade) {
    if (grade === 'PERFECT') {
      this._playTone({ freqStart: 587.33, freqEnd: 587.33, duration: 0.18, type: 'triangle', gain: 0.12 });
      this._playTone({ freqStart: 880.0, freqEnd: 880.0, duration: 0.22, type: 'sine', gain: 0.11, delay: 0.04 });
      this._playTone({ freqStart: 1174.66, freqEnd: 1174.66, duration: 0.26, type: 'sine', gain: 0.1, delay: 0.08 });
    } else if (grade === 'GREAT') {
      this._playTone({ freqStart: 523.25, freqEnd: 783.99, duration: 0.16, type: 'triangle', gain: 0.1 });
      this._playTone({ freqStart: 783.99, freqEnd: 1046.5, duration: 0.18, type: 'sine', gain: 0.09, delay: 0.04 });
    } else {
      this._playTone({ freqStart: 440, freqEnd: 587.33, duration: 0.12, type: 'sine', gain: 0.08 });
    }
  }

  playAirTrick() {
    this._playNoiseBurst({ freq: 1850, duration: 0.15, gain: 0.11 });
    this._playTone({ freqStart: 360, freqEnd: 980, duration: 0.18, type: 'triangle', gain: 0.1 });
  }

  playChargeLaunch(charge = 1) {
    const heavy = charge >= 0.75;
    this.playSonicBoom(heavy);
    this._playTone({ freqStart: 220, freqEnd: 1320, duration: 0.24, type: 'sawtooth', gain: 0.12 });
  }

  playCollapseCaught() {
    this._playTone({ freqStart: 140, freqEnd: 32, duration: 0.65, type: 'sawtooth', gain: 0.22 });
    this._playNoiseBurst({ freq: 420, duration: 0.55, gain: 0.22 });
  }

  getActiveVoiceCount() {
    return this._activeVoices;
  }

  dispose() {
    try {
      if (this._windSource) this._windSource.stop();
      if (this._grindSource) this._grindSource.stop();
      if (this.humOsc) this.humOsc.stop();
      if (this.grindOsc) this.grindOsc.stop();
      if (this.synthOsc) this.synthOsc.stop();
      if (this.synthFifthOsc) this.synthFifthOsc.stop();
      if (this.synthLfo) this.synthLfo.stop();
      if (this.ctx) this.ctx.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}
