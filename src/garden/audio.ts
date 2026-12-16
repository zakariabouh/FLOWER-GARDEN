/**
 * 100% procedural Web Audio API soundscape for HIGAN — The Living Garden.
 * Adapts seamlessly between Night (nocturnal drone, Hirajoshi chimes, calm pond)
 * and Morning (airy sunlit breeze, bright water, gentle morning pentatonic phrases).
 */
export class GardenAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private padGain: GainNode | null = null;
  private muted = false;
  private initialized = false;
  private lastTouchSoundTime = 0;
  private ambientTimerId = 0;
  private dayFactor = 0;

  // Night: Japanese Hirajoshi (D, E, F, A, Bb)
  private readonly hirajoshiNotes = [
    293.66, 329.63, 349.23, 440.0, 466.16, 587.33, 659.25, 698.46, 880.0,
    932.33,
  ];

  // Morning: Brighter Yo / Major Pentatonic (D, E, G, A, B)
  private readonly morningNotes = [
    293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 880.0,
    987.77, 1174.66,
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

  public setDayFactor(dayFactor: number): void {
    this.dayFactor = Math.max(0, Math.min(1, dayFactor));
    if (!this.ctx || !this.waterFilter || !this.padGain) return;
    const now = this.ctx.currentTime;
    // Brighter water stream in morning, deeper serene drone at night
    this.waterFilter.frequency.setTargetAtTime(480 + this.dayFactor * 420, now, 0.4);
    this.padGain.gain.setTargetAtTime(0.075 - this.dayFactor * 0.035, now, 0.4);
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
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.075;
    this.padGain.connect(this.masterGain!);

    const droneFreqs = [73.42, 110.0, 146.83];
    droneFreqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 1 ? 'triangle' : 'sine';
      osc.frequency.value = freq;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;

      const gain = ctx.createGain();
      gain.gain.value = i === 0 ? 0.55 : 0.28;

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07 + i * 0.03;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.14;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      lfo.start();

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.padGain!);
      osc.start();
    });
  }

  private getCurrentScale(): number[] {
    return this.dayFactor > 0.5 ? this.morningNotes : this.hirajoshiNotes;
  }

  private scheduleAmbientChimes(): void {
    const trigger = () => {
      if (this.ctx && !this.muted && this.ctx.state === 'running') {
        const scale = this.getCurrentScale();
        const note = scale[Math.floor(Math.random() * scale.length)];
        this.playBellTone(note, 0.035, (Math.random() - 0.5) * 0.65, 3.6);

        // Morning adds an occasional delicate two-note birdsong-like harmonic echo
        if (this.dayFactor > 0.6 && Math.random() < 0.45) {
          const second = scale[Math.min(scale.length - 1, Math.floor(Math.random() * scale.length))];
          window.setTimeout(() => {
            if (this.ctx && !this.muted) {
              this.playBellTone(second * 1.5, 0.02, (Math.random() - 0.5) * 0.7, 1.4);
            }
          }, 220);
        }
      }
      this.ambientTimerId = window.setTimeout(
        trigger,
        (this.dayFactor > 0.5 ? 2500 : 3400) + Math.random() * 4400,
      );
    };
    this.ambientTimerId = window.setTimeout(trigger, 1800);
  }

  public setWindIntensity(intensity: number): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(2.5, intensity));
    const dayAirOffset = this.dayFactor * 140;
    this.windFilter.frequency.setTargetAtTime(
      300 + dayAirOffset + clamped * 460,
      now,
      0.12,
    );
    this.windGain.gain.setTargetAtTime(0.09 + clamped * 0.16, now, 0.12);
  }

  public playFlowerTouch(
    intensity = 0.7,
    panX = 0,
    isSwipe = false,
  ): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastTouchSoundTime < (isSwipe ? 95 : 55)) return;
    this.lastTouchSoundTime = nowMs;

    const scale = this.getCurrentScale();
    const noteIdx = Math.floor(Math.random() * scale.length);
    const freq = scale[noteIdx] * (isSwipe ? 1 : 0.998 + Math.random() * 0.004);
    const vol = Math.min(0.14, 0.04 + intensity * 0.075);

    this.playBellTone(freq, vol, Math.max(-0.85, Math.min(0.85, panX)), isSwipe ? 1.8 : 2.9);

    if (intensity > 0.55) {
      this.playBellTone(
        freq * 1.5,
        vol * 0.35,
        Math.max(-0.85, Math.min(0.85, -panX * 0.5)),
        2.2,
      );
    }
  }

  public playWindGust(): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const scale = this.getCurrentScale();
    [0, 2, 4, 6, 8].forEach((idx, i) => {
      window.setTimeout(() => {
        if (!this.ctx || this.muted) return;
        const freq = scale[idx % scale.length];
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
