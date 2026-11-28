/**
 * AAA Procedural Spatial Audio, Foley & Interactive Frontier Music Engine for Iron Horses.
 *
 * Mastering Chain:
 *   Dry Bus + Parallel Western Canyon Convolution Reverb (`ConvolverNode`, 1.85s stereo IR)
 *   -> Master Bus -> DynamicsCompressorNode -> AudioDestination
 *
 * Foley Layers:
 * - Authentic 4-beat double-acting steam cylinder chug (`CHUG-a-chug-a`): resonant boiler sub-thump,
 *   filtered pressurized steam exhaust valve release, and subtle iron siderod clank
 * - Continuous dynamic ambient beds: subtle prairie desert wind, simmering locomotive firebox hiss,
 *   and rushing river splash/spray when fording water
 * - 5-pipe Nathan/Hancock brass steam chime whistle (`[1.0, 1.189, 1.335, 1.498, 1.782]`) with breathy
 *   steam attack, subtle LFO vibrato, pitch drop-off, and sweeping Monument Valley canyon reverb tail
 * - 7-partial inharmonic cast-bronze locomotive bell with crisp clapper strike transient + canyon echo
 * - Leather whip-crack lasso throw, steam surge safety-valve roar, and rock-smash rumble
 *
 * Interactive Multi-Track Music Engine:
 * - Exploration Mode: Physically modeled Karplus-Strong plucked acoustic Western guitar arpeggios
 *   + warm upright bass notes in a sunlit D Dorian frontier progression (calm, non-fatiguing)
 * - Action Mode (County Fair Derby & 12-Wrangler Giant Hunt): 4-part orchestral homage to Rossini's
 *   *William Tell Overture* finale — galloping cello/bass ostinato, crisp snare + timpani percussion,
 *   warm French horn chords, and soaring brass/violin lead melody routed through hall reverb!
 */
export class SteamAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Pre-synthesized Karplus-Strong acoustic guitar pitch cache (zero GC allocations during playback!)
  private guitarCache = new Map<number, AudioBuffer>();

  // Continuous ambient bed nodes (prairie wind + simmering boiler + river water rush)
  private windGain: GainNode | null = null;
  private boilerGain: GainNode | null = null;
  private waterGain: GainNode | null = null;

  private muted = false;
  private musicEnabled = true;
  private chugAccum = 0;
  private chugBeat = 0;
  private lastBumpTime = 0;
  private lastVentTime = 0;

  // Interactive Music Sequencer
  private musicMode: 'explore' | 'action' = 'explore';
  private actionTimer: number | null = null;
  private actionStep = 0;
  private exploreTimer: number | null = null;
  private exploreStep = 0;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.syncMusicSchedulers();
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master limiter/compressor for punchy cinematic loudness without clipping
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.16;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : 0.88;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = masterGain;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;
    dryBus.connect(masterGain);
    this.dryBus = dryBus;

    // Procedural Stereo Western Canyon Convolution Reverb (1.85s desert slapback + warm diffuse tail)
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createCanyonImpulseResponse(ctx, 1.85);
    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = 'lowpass';
    reverbFilter.frequency.value = 2800;
    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.42;
    reverbSend.connect(convolver);
    convolver.connect(reverbFilter);
    reverbFilter.connect(masterGain);
    this.reverbSend = reverbSend;

    // 2s white noise buffer for steam, splashes, wind, snare, and whip cracks
    const sr = ctx.sampleRate;
    const buf = ctx.createBuffer(1, sr * 2, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    this.initAmbientBeds(ctx);
    this.syncMusicSchedulers();
  }

  private createCanyonImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const ir = ctx.createBuffer(2, length, sr);

    for (let ch = 0; ch < 2; ch++) {
      const channel = ir.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        // Exponential diffuse canyon decay
        let env = Math.exp(-t * 2.6) * 0.48;
        // Subtle distinct mesa-wall early reflections at ~115ms and ~260ms
        const slap1 = Math.exp(-(((t - (0.115 + ch * 0.014)) / 0.018) ** 2)) * 0.45;
        const slap2 = Math.exp(-(((t - (0.265 + ch * 0.022)) / 0.028) ** 2)) * 0.24;
        env += slap1 + slap2;
        channel[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return ir;
  }

  private initAmbientBeds(ctx: AudioContext): void {
    if (!this.noiseBuffer || !this.dryBus) return;

    // 1. Subtle warm Western prairie breeze
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 1.4;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.012;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.dryBus);
    windSrc.start();
    this.windGain = windGain;

    // 2. Pressurized locomotive boiler simmer (fades in when mounted)
    const boilerSrc = ctx.createBufferSource();
    boilerSrc.buffer = this.noiseBuffer;
    boilerSrc.loop = true;
    const boilerFilter = ctx.createBiquadFilter();
    boilerFilter.type = 'bandpass';
    boilerFilter.frequency.value = 1850;
    boilerFilter.Q.value = 0.9;
    const boilerGain = ctx.createGain();
    boilerGain.gain.value = 0.0001;
    boilerSrc.connect(boilerFilter);
    boilerFilter.connect(boilerGain);
    boilerGain.connect(this.dryBus);
    boilerSrc.start();
    this.boilerGain = boilerGain;

    // 3. Dynamic river fording water rush (swells smoothly when splashing through the river!)
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = this.noiseBuffer;
    waterSrc.loop = true;
    const waterFilter = ctx.createBiquadFilter();
    waterFilter.type = 'bandpass';
    waterFilter.frequency.value = 680;
    waterFilter.Q.value = 0.65;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.0001;
    waterSrc.connect(waterFilter);
    waterFilter.connect(waterGain);
    waterGain.connect(this.dryBus);
    waterSrc.start();
    this.waterGain = waterGain;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.88, this.ctx.currentTime, 0.04);
    }
    if (m) {
      this.stopAllMusic();
    } else {
      this.syncMusicSchedulers();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled) {
      this.stopAllMusic();
    } else {
      this.syncMusicSchedulers();
    }
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  /** Smoothly modulates ambient wind, boiler simmer, and river water-fording foley each frame */
  updateAmbient(mounted: boolean, speed: number, inWater: boolean, scale: number): void {
    if (this.ctx?.state !== 'running') return;
    const now = this.ctx.currentTime;
    const absSpeed = Math.abs(speed);

    if (this.windGain) {
      const targetWind = this.muted ? 0 : 0.011 + Math.min(0.028, absSpeed * 0.00075);
      this.windGain.gain.setTargetAtTime(targetWind, now, 0.14);
    }
    if (this.boilerGain) {
      const targetBoiler = this.muted || !mounted ? 0 : 0.016 + Math.min(0.025, absSpeed * 0.0008);
      this.boilerGain.gain.setTargetAtTime(targetBoiler, now, 0.12);
    }
    if (this.waterGain) {
      const targetWater =
        this.muted || !inWater ? 0 : Math.min(0.11, (0.015 + absSpeed * 0.0042) * Math.sqrt(scale));
      this.waterGain.gain.setTargetAtTime(targetWater, now, 0.08);
    }
  }

  /** Called each frame while riding a locomotive to produce authentic 4-beat steam cylinder chugs */
  updateChug(dt: number, speed: number, scale: number): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const absSpeed = Math.abs(speed);
    if (absSpeed < 1.0) return;

    const chugsPerSec = Math.min(12.5, 2.4 + (absSpeed * 0.31) / Math.max(0.8, Math.sqrt(scale)));
    this.chugAccum = Math.min(1.5, this.chugAccum + dt * chugsPerSec);
    if (this.chugAccum >= 1) {
      this.chugAccum -= 1;
      const accent = this.chugBeat === 0 ? 1.25 : this.chugBeat === 2 ? 1.05 : 0.82;
      this.chugBeat = (this.chugBeat + 1) % 4;
      this.playChugPuff(scale, Math.min(1, absSpeed / 26), accent);
    }
  }

  private playChugPuff(scale: number, intensity: number, accent: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.dryBus) return;
    const now = this.ctx.currentTime;
    const sizeFactor = Math.max(0.75, Math.sqrt(scale));

    // Layer 1: Pressurized cylinder steam exhaust burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.max(240, 860 / sizeFactor), now);
    bp.frequency.exponentialRampToValueAtTime(Math.max(150, 420 / sizeFactor), now + 0.11);
    bp.Q.value = 1.45;

    const gain = this.ctx.createGain();
    const vol = (0.048 + intensity * 0.055) * Math.min(1.45, sizeFactor) * accent;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.115);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.dryBus);
    src.start(now);
    src.stop(now + 0.13);

    // Layer 2: Resonant cast-iron boiler cylinder sub-thump
    const thump = this.ctx.createOscillator();
    thump.type = 'triangle';
    const baseHz = Math.max(42, 82 / sizeFactor);
    thump.frequency.setValueAtTime(baseHz * 1.35, now);
    thump.frequency.exponentialRampToValueAtTime(baseHz * 0.65, now + 0.075);

    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime((0.04 + intensity * 0.04) * accent, now + 0.008);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    thump.connect(tg);
    tg.connect(this.dryBus);
    thump.start(now);
    thump.stop(now + 0.095);

    // Layer 3: Subtle metallic siderod clank on beat 0 & 2 at higher speeds
    if (accent > 1.0 && intensity > 0.35) {
      const clank = this.ctx.createOscillator();
      clank.type = 'square';
      clank.frequency.value = 1480 / sizeFactor;
      const cf = this.ctx.createBiquadFilter();
      cf.type = 'bandpass';
      cf.frequency.value = 1800;
      cf.Q.value = 5.0;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.006 * intensity, now);
      cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.03);
      clank.connect(cf);
      cf.connect(cg);
      cg.connect(this.dryBus);
      clank.start(now);
      clank.stop(now + 0.036);
    }
  }

  /** Authentic 5-pipe Nathan/Hancock Brass Steam Chime Whistle with canyon reverb echo! */
  playWhistle(pitch = 1.0, duration = 0.85): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.dryBus || !this.reverbSend || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const baseFreq = 278 * pitch;
    // Authentic American 5-chime railroad chord (minor 7th / 6th brass whistle harmonic voicing!)
    const chimeRatios = [1.0, 1.189, 1.335, 1.498, 1.782];

    const whistleBus = this.ctx.createGain();
    whistleBus.gain.setValueAtTime(0.001, now);
    whistleBus.gain.linearRampToValueAtTime(0.115, now + 0.065);
    whistleBus.gain.setValueAtTime(0.105, now + duration * 0.72);
    whistleBus.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200 * pitch, now);
    lp.frequency.linearRampToValueAtTime(1400 * pitch, now + duration);

    whistleBus.connect(lp);
    lp.connect(this.dryBus);
    // Route whistle heavily into Western canyon reverb so it echoes across Monument Valley!
    const revGain = this.ctx.createGain();
    revGain.gain.value = 0.85;
    lp.connect(revGain);
    revGain.connect(this.reverbSend);

    // Subtle breathy steam vibrato LFO
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5.4;
    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.value = 2.6 * pitch;
    lfo.connect(lfoDepth);
    lfo.start(now);
    lfo.stop(now + duration + 0.04);

    chimeRatios.forEach((ratio, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = pitch < 0.72 || idx === 0 ? 'sawtooth' : 'triangle';
      const targetHz = baseFreq * ratio;
      // Classic steam-pressure rise on attack and sag on release!
      osc.frequency.setValueAtTime(targetHz * 0.94, now);
      osc.frequency.exponentialRampToValueAtTime(targetHz, now + 0.085);
      osc.frequency.setValueAtTime(targetHz, now + duration * 0.74);
      osc.frequency.exponentialRampToValueAtTime(targetHz * 0.91, now + duration);
      lfoDepth.connect(osc.frequency);

      const pipeGain = this.ctx.createGain();
      pipeGain.gain.value = idx < 3 ? 0.28 : 0.17;
      osc.connect(pipeGain);
      pipeGain.connect(whistleBus);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    });

    // High-pressure rushing steam jet underneath the brass pipes
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400 * Math.min(1.3, pitch);
      bp.Q.value = 1.1;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.038, now + 0.04);
      ng.gain.exponentialRampToValueAtTime(0.001, now + duration);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.dryBus);
      n.start(now);
      n.stop(now + duration + 0.02);
    }
  }

  /** Rich 7-partial inharmonic cast-bronze locomotive bell with canyon reverb ring-out */
  playBell(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.dryBus || !this.reverbSend || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const partials: [number, number, number][] = [
      [587.3, 0.075, 1.45], // Hum tone
      [1174.7, 0.095, 1.18], // Prime strike
      [1404.0, 0.062, 0.92], // Minor third tierce (classic bronze bell signature!)
      [1762.0, 0.044, 0.72], // Quint
      [2349.3, 0.052, 0.56], // Nominal octave
      [3140.0, 0.025, 0.34], // Upper shimmer
      [4210.0, 0.014, 0.18], // Clapper metallic ping
    ];

    const bellBus = this.ctx.createGain();
    bellBus.gain.value = 0.85;
    bellBus.connect(this.dryBus);
    bellBus.connect(this.reverbSend);

    for (const [freq, amp, decay] of partials) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + decay);
      osc.connect(g);
      g.connect(bellBus);
      osc.start(now);
      osc.stop(now + decay + 0.03);
    }
  }

  /** Crisp Western hemp-rope whoosh + leather whip-crack on lasso throw/cinch */
  playLassoThrow(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer || !this.dryBus || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Swishing rope sweep
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(360, now);
    bp.frequency.exponentialRampToValueAtTime(1950, now + 0.12);
    bp.frequency.exponentialRampToValueAtTime(480, now + 0.24);
    bp.Q.value = 2.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.115, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.dryBus);
    src.start(now);
    src.stop(now + 0.27);

    // Subtle crisp leather snap transient at apex of throw
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, now + 0.11);
    cg.gain.linearRampToValueAtTime(0.085, now + 0.116);
    cg.gain.exponentialRampToValueAtTime(0.0008, now + 0.155);
    crack.connect(hp);
    hp.connect(cg);
    cg.connect(this.dryBus);
    crack.start(now + 0.11);
    crack.stop(now + 0.165);
  }

  /** Deep tectonic sandstone shatter sound when Giants smash boulders */
  playBoulderSmash(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer || !this.dryBus || !this.reverbSend || this.ctx.state !== 'running') {
      return;
    }
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.28);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.18, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    sub.connect(sg);
    sg.connect(this.dryBus);
    sub.start(now);
    sub.stop(now + 0.32);

    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.26);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.14, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    crunch.connect(lp);
    lp.connect(cg);
    cg.connect(this.dryBus);
    cg.connect(this.reverbSend);
    crunch.start(now);
    crunch.stop(now + 0.3);
  }

  /** Heavy cast-iron thud + metallic resonance clank on locomotive-to-locomotive or obstacle impacts */
  playMetalBump(intensity = 0.7): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.dryBus || !this.reverbSend || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastBumpTime < 0.16) return;
    this.lastBumpTime = now;
    const amp = Math.max(0.2, Math.min(1.0, intensity));

    // Low iron chassis impact thud
    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(118, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.14);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.14 * amp, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thud.connect(tg);
    tg.connect(this.dryBus);
    thud.start(now);
    thud.stop(now + 0.18);

    // Resonant forged-steel buffer clank (two inharmonic metallic partials)
    for (const [hz, dur, vol] of [
      [540, 0.18, 0.048],
      [1190, 0.11, 0.028],
    ] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = hz * (0.95 + Math.random() * 0.1);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = hz;
      bp.Q.value = 4.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol * amp, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + dur);
      osc.connect(bp);
      bp.connect(g);
      g.connect(this.dryBus);
      g.connect(this.reverbSend);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }
  }

  /** Satisfying splintering timber crunch when plowing through frontier freight crates */
  playWoodCrash(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer || !this.dryBus || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, now);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.19);
    bp.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.dryBus);
    src.start(now);
    src.stop(now + 0.23);

    const crack = this.ctx.createOscillator();
    crack.type = 'triangle';
    crack.frequency.setValueAtTime(220, now);
    crack.frequency.exponentialRampToValueAtTime(64, now + 0.09);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.11, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    crack.connect(cg);
    cg.connect(this.dryBus);
    crack.start(now);
    crack.stop(now + 0.11);
  }

  /** Pressurized steam blowoff / drift-vent hiss */
  playSteamVent(duration = 0.42): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer || !this.dryBus || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastVentTime < 0.22) return;
    this.lastVentTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2800, now);
    hp.frequency.exponentialRampToValueAtTime(1250, now + duration);
    hp.Q.value = 0.85;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.dryBus);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  /** Triumphant Western brass fanfare on tame, hybrid birth, upgrade, or race finish */
  playSuccessFanfare(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.dryBus || !this.reverbSend || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const chordSeq: [number, number, number][] = [
      [523.25, 0.0, 0.26],
      [659.25, 0.085, 0.26],
      [783.99, 0.17, 0.28],
      [1046.5, 0.26, 0.62],
    ];
    for (const [freq, delay, dur] of chordSeq) {
      this.playBrassVoice(freq, now + delay, dur, 0.085, 0.55);
    }
  }

  /** Warm orchestral brass voice (detuned sawtooth pair + dynamic brass filter envelope) */
  private playBrassVoice(
    freq: number,
    startTime: number,
    duration: number,
    volume: number,
    reverbMix: number,
  ): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend) return;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 1.4, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.min(5200, freq * 4.4), startTime + 0.035);
    filter.frequency.exponentialRampToValueAtTime(freq * 2.0, startTime + duration);
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0008, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.018);
    gain.gain.setValueAtTime(volume * 0.85, startTime + duration * 0.65);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    for (const detune of [-5, 5]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    }

    filter.connect(gain);
    gain.connect(this.dryBus);
    if (reverbMix > 0) {
      const rev = this.ctx.createGain();
      rev.gain.value = reverbMix;
      gain.connect(rev);
      rev.connect(this.reverbSend);
    }
  }

  /** Physically-modeled Karplus-Strong plucked acoustic Western guitar string (cached per pitch — zero GC!) */
  private playAcousticGuitarNote(freq: number, startTime: number, duration: number, volume: number): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend) return;
    const key = Math.round(freq * 10);
    let buffer = this.guitarCache.get(key);
    if (!buffer) {
      const sr = this.ctx.sampleRate;
      const period = Math.max(2, Math.round(sr / freq));
      const totalSamples = Math.floor(sr * 1.6);
      buffer = this.ctx.createBuffer(1, totalSamples, sr);
      const out = buffer.getChannelData(0);

      // Excite string with warm low-passed noise burst
      const ring = new Float32Array(period);
      let prev = 0;
      for (let i = 0; i < period; i++) {
        const white = Math.random() * 2 - 1;
        ring[i] = 0.55 * white + 0.45 * prev;
        prev = ring[i]!;
      }

      let ptr = 0;
      const damp = 0.9945;
      for (let i = 0; i < totalSamples; i++) {
        const curr = ring[ptr]!;
        const next = ring[(ptr + 1) % period]!;
        out[i] = curr;
        ring[ptr] = 0.5 * (curr + next) * damp;
        ptr = (ptr + 1) % period;
      }
      this.guitarCache.set(key, buffer);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    // Warm acoustic dreadnought guitar body resonance EQ
    const body = this.ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 210;
    body.gain.value = 4.5;
    body.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    src.connect(body);
    body.connect(gain);
    gain.connect(this.dryBus);

    const rev = this.ctx.createGain();
    rev.gain.value = 0.52;
    gain.connect(rev);
    rev.connect(this.reverbSend);

    src.start(startTime);
    src.stop(startTime + duration + 0.02);
  }

  /** Orchestral snare + timpani hit for the galloping William Tell action score */
  private playPercussionHit(isAccent: boolean, startTime: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.dryBus || !this.reverbSend) return;

    // Crisp orchestral snare brush/tap
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = isAccent ? 2200 : 3200;
    hp.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isAccent ? 0.048 : 0.022, startTime);
    g.gain.exponentialRampToValueAtTime(0.0008, startTime + (isAccent ? 0.095 : 0.05));
    src.connect(hp);
    hp.connect(g);
    g.connect(this.dryBus);
    src.start(startTime);
    src.stop(startTime + 0.11);

    // Resonant timpani boom on strong beats
    if (isAccent) {
      const timp = this.ctx.createOscillator();
      timp.type = 'sine';
      timp.frequency.setValueAtTime(118, startTime);
      timp.frequency.exponentialRampToValueAtTime(78, startTime + 0.14);
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0.075, startTime);
      tg.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.16);
      timp.connect(tg);
      tg.connect(this.dryBus);
      timp.start(startTime);
      timp.stop(startTime + 0.18);
    }
  }

  private syncMusicSchedulers(): void {
    if (this.muted || !this.musicEnabled || !this.ctx || this.ctx.state !== 'running') {
      this.stopAllMusic();
      return;
    }
    if (this.musicMode === 'action') {
      this.stopExploreMusic();
      if (this.actionTimer === null) this.runActionScore();
    } else {
      this.stopActionMusic();
      if (this.exploreTimer === null) this.runExploreScore();
    }
  }

  private stopExploreMusic(): void {
    if (this.exploreTimer !== null) {
      window.clearInterval(this.exploreTimer);
      this.exploreTimer = null;
    }
  }

  private stopActionMusic(): void {
    if (this.actionTimer !== null) {
      window.clearInterval(this.actionTimer);
      this.actionTimer = null;
    }
  }

  private stopAllMusic(): void {
    this.stopExploreMusic();
    this.stopActionMusic();
  }

  /** Sunlit Frontier Acoustic Guitar & Upright Bass Exploration Score (D Dorian / Western) */
  private runExploreScore(): void {
    // 32-step sparse sunlit frontier arpeggio (Dm -> C -> G -> A7)
    const D3 = 146.83;
    const G3 = 196.0;
    const A3 = 220.0;
    const C4 = 261.63;
    const D4 = 293.66;
    const E4 = 329.63;
    const F4 = 349.23;
    const G4 = 392.0;
    const A4 = 440.0;
    const Cs4 = 277.18;

    const guitarPattern: number[] = [
      D3,
      0,
      A3,
      D4,
      F4,
      0,
      D4,
      A3,
      C4,
      0,
      G3,
      C4,
      E4,
      0,
      C4,
      G3,
      G3,
      0,
      D4,
      G4,
      A4,
      0,
      G4,
      D4,
      A3,
      0,
      Cs4,
      E4,
      A4,
      0,
      E4,
      0,
    ];
    const bassRoots: Record<number, number> = {
      0: 73.42, // D2
      8: 65.41, // C2
      16: 98.0, // G2
      24: 110.0, // A2
    };

    this.exploreTimer = window.setInterval(() => {
      if (this.muted || !this.musicEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const step = this.exploreStep % guitarPattern.length;
      this.exploreStep++;

      const now = this.ctx.currentTime + 0.02;
      const note = guitarPattern[step]!;
      if (note > 0) {
        this.playAcousticGuitarNote(note, now, 1.45, 0.045);
      }

      const bassHz = bassRoots[step];
      if (bassHz && this.dryBus) {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = bassHz;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 260;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.055, now + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 1.8);
        osc.connect(lp);
        lp.connect(g);
        g.connect(this.dryBus);
        osc.start(now);
        osc.stop(now + 1.85);
      }
    }, 390);
  }

  /**
   * 4-Part Orchestral *William Tell Overture* Finale (Rossini, public domain):
   * Brass lead + French horn harmony + galloping cello/bass ostinato + snare/timpani cadence!
   */
  private runActionScore(): void {
    const E4 = 329.63;
    const A4 = 440.0;
    const B4 = 493.88;
    const Cs5 = 554.37;
    const D5 = 587.33;
    const E5 = 659.25;

    const leadMelody = [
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
    // Warm A-major / E-major orchestral bass gallop roots
    const bassOstinato = [
      110.0, 0, 164.81, 0, 110.0, 0, 164.81, 0, 110.0, 0, 110.0, 0, 123.47, 0, 138.59, 0, 110.0, 0, 164.81, 0,
      110.0, 0, 110.0, 0, 164.81, 0, 164.81, 0, 110.0, 0, 110.0, 0, 110.0, 0, 164.81, 0, 110.0, 0, 110.0, 0,
      123.47, 0, 138.59, 0, 146.83, 0, 164.81, 0, 164.81, 0, 138.59, 0, 123.47, 0, 110.0, 0, 110.0, 0, 164.81,
      0, 110.0, 0, 0, 0,
    ];
    // French horn harmony accents on chord downbeats
    const hornChords: Record<number, number> = {
      0: 220.0,
      10: 277.18,
      14: 329.63,
      24: 329.63,
      28: 220.0,
      44: 293.66,
      48: 329.63,
      54: 220.0,
    };

    this.actionStep = 0;
    this.actionTimer = window.setInterval(() => {
      if (this.muted || !this.musicEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const idx = this.actionStep % leadMelody.length;
      this.actionStep++;

      const now = this.ctx.currentTime + 0.015;
      const lead = leadMelody[idx]!;
      if (lead > 0) {
        this.playBrassVoice(lead, now, 0.12, 0.044, 0.38);
      }

      const bass = bassOstinato[idx]!;
      if (bass > 0 && this.dryBus) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = bass;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 420;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.055, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
        osc.connect(lp);
        lp.connect(g);
        g.connect(this.dryBus);
        osc.start(now);
        osc.stop(now + 0.16);
      }

      const horn = hornChords[idx];
      if (horn) {
        this.playBrassVoice(horn, now, 0.24, 0.028, 0.55);
      }

      // Galloping snare & timpani rhythm (da-da-DUM!)
      if (idx % 4 === 0) {
        this.playPercussionHit(true, now);
      } else if (idx % 2 === 1) {
        this.playPercussionHit(false, now);
      }
    }, 122);
  }

  /** Switches interactive soundtrack to the 4-part orchestral William Tell gallop! */
  startGallopFanfare(): void {
    this.musicMode = 'action';
    if (this.muted || !this.musicEnabled) return;
    this.unlock();
    this.syncMusicSchedulers();
  }

  /** Smoothly returns interactive soundtrack to sunlit Western acoustic guitar exploration */
  stopFanfare(): void {
    this.musicMode = 'explore';
    this.stopActionMusic();
    this.syncMusicSchedulers();
  }

  dispose(): void {
    this.stopAllMusic();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
