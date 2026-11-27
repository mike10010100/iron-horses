/**
 * Procedural Web Audio synthesizer for Iron Horses:
 * - Steam chug-chug rhythm tied to locomotive wheel speed
 * - Breed-pitched steam whistles (Western 4-4-0 chord, deep Giant foghorn, sleek Streamliner horn, newborn toot)
 * - Brass locomotive bell
 * - Lasso throw whoosh & catch cinch
 * - River splash & William Tell Overture finale race fanfare (Rossini, public domain homage to the reel!)
 */
export class SteamAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private musicEnabled = true;
  private chugAccum = 0;
  private musicTimer: number | null = null;
  private musicStep = 0;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    // Reusable 1s white noise buffer for steam chugs & splashes
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sr; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (m) this.stopFanfare();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled) this.stopFanfare();
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  /** Called each frame while riding a locomotive to produce rhythmic steam chugs */
  updateChug(dt: number, speed: number, scale: number): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const absSpeed = Math.abs(speed);
    if (absSpeed < 1.2) return;
    const chugsPerSec = Math.min(11, 2.2 + (absSpeed * 0.28) / Math.max(0.8, Math.sqrt(scale)));
    this.chugAccum += dt * chugsPerSec;
    if (this.chugAccum >= 1) {
      this.chugAccum -= 1;
      this.playChugPuff(scale, Math.min(1, absSpeed / 26));
    }
  }

  private playChugPuff(scale: number, intensity: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = Math.max(220, 780 / Math.sqrt(scale));
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    const vol = (0.045 + intensity * 0.055) * Math.min(1.4, Math.sqrt(scale));
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.13);
  }

  /** Rich multi-pipe locomotive steam whistle scaled by breed pitch */
  playWhistle(pitch = 1.0, duration = 0.72): void {
    if (this.muted) return;
    this.unlock();
    if (this.ctx?.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Classic 3-chime steam locomotive triad!
    const baseFreq = 310 * pitch;
    const ratios = [1.0, 1.25, 1.5];
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.11, now + 0.06);
    master.gain.setValueAtTime(0.1, now + duration * 0.75);
    master.gain.exponentialRampToValueAtTime(0.001, now + duration);
    master.connect(this.ctx.destination);

    for (const r of ratios) {
      const osc = this.ctx.createOscillator();
      osc.type = pitch < 0.7 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * r * 0.96, now);
      osc.frequency.linearRampToValueAtTime(baseFreq * r, now + 0.08);
      osc.frequency.setValueAtTime(baseFreq * r, now + duration * 0.78);
      osc.frequency.linearRampToValueAtTime(baseFreq * r * 0.93, now + duration);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800 * pitch;

      osc.connect(filter);
      filter.connect(master);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    // Airy steam hiss under the whistle
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'highpass';
      bp.frequency.value = 1600;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.025, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + duration);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      n.start(now);
      n.stop(now + duration);
    }
  }

  /** Classic locomotive brass bell clang */
  playBell(): void {
    if (this.muted) return;
    this.unlock();
    if (this.ctx?.state !== 'running') return;
    const now = this.ctx.currentTime;
    const freqs = [880, 1318, 2110];
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freqs[i]!;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08 / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.85 / (i + 0.8));
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.9);
    }
  }

  playLassoThrow(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.14);
    bp.frequency.exponentialRampToValueAtTime(500, now + 0.25);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.28);
  }

  playSuccessFanfare(): void {
    if (this.muted) return;
    this.unlock();
    if (this.ctx?.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      const t = now + idx * 0.09;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.1, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /**
   * Playful brass/chiptune homage to Rossini's William Tell Overture finale
   * (public domain — the exact musical energy of the bonkbureau reel!)
   */
  startGallopFanfare(): void {
    if (this.muted || !this.musicEnabled) return;
    this.unlock();
    if (this.musicTimer !== null) return;
    // Iconic gallop motif (E4-E4-E4, E4-E4-E4, E4-A4-B4-C#5 ...)
    const E4 = 329.63;
    const A4 = 440.0;
    const B4 = 493.88;
    const Cs5 = 554.37;
    const D5 = 587.33;
    const E5 = 659.25;
    const melody = [
      E4,
      E4,
      E4,
      0,
      E4,
      E4,
      E4,
      0,
      E4,
      E4,
      A4,
      0,
      B4,
      0,
      Cs5,
      0,
      E4,
      E4,
      E4,
      0,
      E4,
      E4,
      A4,
      0,
      Cs5,
      0,
      B4,
      0,
      A4,
      0,
      0,
      0,
      E4,
      E4,
      E4,
      0,
      E4,
      E4,
      A4,
      0,
      B4,
      0,
      Cs5,
      0,
      D5,
      0,
      B4,
      0,
      E5,
      0,
      Cs5,
      0,
      B4,
      0,
      A4,
      0,
      A4,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ];
    this.musicStep = 0;
    this.musicTimer = window.setInterval(() => {
      if (this.muted || !this.musicEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const freq = melody[this.musicStep % melody.length]!;
      this.musicStep++;
      if (!freq) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.055, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.115);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.125);
    }, 125);
  }

  stopFanfare(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}
