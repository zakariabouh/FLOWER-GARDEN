/**
 * 100% procedural Web Audio API soundscape for HIGAN — The Living Garden.
 * Combines gentle night wind, soft pond water, Hirajoshi pentatonic chimes/koto,
 * warm atmospheric pad, and tactile flower-touch harmonic feedback.
 */
export class GardenAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private muted = false;
  private initialized = false;
  private lastTouchSoundTime = 0;
  private ambientTimerId = 0;

  // Japanese Hirajoshi pentatonic scale frequencies (D minor pentatonic flavor: D, E, F, A, Bb)
  private readonly hirajoshiNotes = [
    293.66, // D4
    329.63, // E4
    349.23, // F4
    440.0, // A4
    466.16, // Bb4
    587.33, // D5
    659.25, // E5
    698.46, // F5
    880.0, // A5
    932.33, // Bb5
  ];

  public initAndResume(): void {
    if (!this.initialized) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);

      this.setupWindAndWater();
      this.setupAtmosphericPad();
      this.scheduleAmbientChimes();

      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.applyMuteState();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    this.applyMuteState();
  }

  public toggleMute(): boolean {
    if (!this.initialized) {
      this.muted = false;
      this.initAndResume();
      return this.muted;
    }
    this.muted = !this.muted;
    this.applyMuteState();
    return this.muted;
  }

  private applyMuteState(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(
      this.muted ? 0.0001 : 0.72,
      now,
      0.28,
    );
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Pink-ish warm filtered noise
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.05) * 0.45;
    }
    return buffer;
  }

  private setupWindAndWater(): void {
    const ctx = this.ctx!;
    const noiseBuffer = this.createNoiseBuffer(4.0);

    // Gentle night breeze
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 340;
    this.windFilter.Q.value = 1.6;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.11;

    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain!);
    windSrc.start();

    // Soft pond water lapping
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = noiseBuffer;
    waterSrc.loop = true;
    waterSrc.playbackRate.value = 0.85;

    this.waterFilter = ctx.createBiquadFilter();
    this.waterFilter.type = 'lowpass';
    this.waterFilter.frequency.value = 520;
    this.waterFilter.Q.value = 2.2;

    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.065;

    // LFO modulating water shimmer
    const waterLfo = ctx.createOscillator();
    waterLfo.frequency.value = 0.14;
    const waterLfoGain = ctx.createGain();
    waterLfoGain.gain.value = 180;
    waterLfo.connect(waterLfoGain);
    waterLfoGain.connect(this.waterFilter.frequency);
    waterLfo.start();

    waterSrc.connect(this.waterFilter);
    this.waterFilter.connect(waterGain);
    waterGain.connect(this.masterGain!);
    waterSrc.start();
  }

  private setupAtmosphericPad(): void {
    const ctx = this.ctx!;
    // Subtle deep D2 + A2 harmonic bed (shakuhachi/pad warmth)
    const droneFreqs = [73.42, 110.0, 146.83];
    droneFreqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 1 ? 'triangle' : 'sine';
      osc.frequency.value = freq;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;

      const gain = ctx.createGain();
      gain.gain.value = i === 0 ? 0.045 : 0.022;

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07 + i * 0.03;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.012;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      lfo.start();

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain!);
      osc.start();
    });
  }

  private scheduleAmbientChimes(): void {
    const trigger = () => {
      if (this.ctx && !this.muted && this.ctx.state === 'running') {
        const note =
          this.hirajoshiNotes[
            Math.floor(Math.random() * this.hirajoshiNotes.length)
          ];
        this.playBellTone(note, 0.035, (Math.random() - 0.5) * 0.6, 3.6);
      }
      this.ambientTimerId = window.setTimeout(
        trigger,
        3200 + Math.random() * 5200,
      );
    };
    this.ambientTimerId = window.setTimeout(trigger, 1800);
  }

  /**
   * Modulate live wind sound intensity from physics/shake/tilt.
   */
  public setWindIntensity(intensity: number): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(2.5, intensity));
    this.windFilter.frequency.setTargetAtTime(300 + clamped * 460, now, 0.12);
    this.windGain.gain.setTargetAtTime(0.09 + clamped * 0.16, now, 0.12);
  }

  /**
   * Play delicate koto / crystal chime + soft rustle when touching or swiping flowers.
   */
  public playFlowerTouch(
    intensity = 0.7,
    panX = 0,
    isSwipe = false,
  ): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastTouchSoundTime < (isSwipe ? 95 : 55)) return;
    this.lastTouchSoundTime = nowMs;

    const noteIdx = Math.floor(Math.random() * this.hirajoshiNotes.length);
    const freq = this.hirajoshiNotes[noteIdx] * (isSwipe ? 1 : 0.998 + Math.random() * 0.004);
    const vol = Math.min(0.14, 0.04 + intensity * 0.075);

    this.playBellTone(freq, vol, Math.max(-0.85, Math.min(0.85, panX)), isSwipe ? 1.8 : 2.9);

    // Subtle fifth harmonic particle shimmer on stronger touches
    if (intensity > 0.55) {
      this.playBellTone(
        freq * 1.5,
        vol * 0.35,
        Math.max(-0.85, Math.min(0.85, -panX * 0.5)),
        2.2,
      );
    }
  }

  /**
   * Play a gentle wind gust & sweeping chime cascade when phone shakes or gust triggers.
   */
  public playWindGust(): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    [0, 2, 4, 6, 8].forEach((idx, i) => {
      window.setTimeout(() => {
        if (!this.ctx || this.muted) return;
        const freq = this.hirajoshiNotes[idx % this.hirajoshiNotes.length];
        this.playBellTone(freq, 0.055, (i - 2) * 0.3, 3.2);
      }, i * 95);
    });
  }

  private playBellTone(
    freq: number,
    peakGain: number,
    pan: number,
    decaySec: number,
  ): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2.0, now);

    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(peakGain * 0.22, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, now + decaySec * 0.45);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, now);

    osc.connect(env);
    overtone.connect(overtoneGain);
    overtoneGain.connect(panner);
    env.connect(panner);
    panner.connect(this.masterGain!);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + decaySec + 0.05);
    overtone.stop(now + decaySec + 0.05);
  }

  public dispose(): void {
    if (this.ambientTimerId) {
      window.clearTimeout(this.ambientTimerId);
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
