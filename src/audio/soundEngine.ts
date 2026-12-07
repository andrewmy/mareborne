/**
 * Zero-dependency Web Audio synthesizer for weighty melee combat, metallic deflects,
 * Baltic forest wind, spatial witch insect warnings, and Mare hoof-thunder.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private windGain: GainNode | null = null;
  private buzzGain: GainNode | null = null;
  muted = false;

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
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.72;
    this.masterGain.connect(this.ctx.destination);

    // Precompute 1.5s white noise buffer for whooshes, scuffs, and wind
    const sampleRate = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sampleRate * 1.5, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    this.startAmbientBeds();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  setSuspended(suspended: boolean): void {
    if (!this.ctx || this.ctx.state === 'closed') return;
    if (suspended) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend();
      }
    } else if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private startAmbientBeds(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // Subtle Baltic twilight wind
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 1.4;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.045;
    windSrc.connect(windFilter).connect(this.windGain).connect(this.masterGain);
    windSrc.start();

    // Spatial witch shrine buzzing fly drone (gain driven by proximity)
    const buzzOsc = this.ctx.createOscillator();
    buzzOsc.type = 'sawtooth';
    buzzOsc.frequency.value = 168;
    const buzzFilter = this.ctx.createBiquadFilter();
    buzzFilter.type = 'bandpass';
    buzzFilter.frequency.value = 920;
    buzzFilter.Q.value = 4.5;
    this.buzzGain = this.ctx.createGain();
    this.buzzGain.gain.value = 0;
    buzzOsc.connect(buzzFilter).connect(this.buzzGain).connect(this.masterGain);
    buzzOsc.start();
  }

  setWitchProximity(proximity: number): void {
    if (!this.ctx || !this.buzzGain) return;
    const target = Math.max(0, Math.min(1, proximity)) * 0.048;
    this.buzzGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  playWhoosh(heavy = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 240 : 460, now);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 75 : 155, now + (heavy ? 0.34 : 0.22));
    filter.Q.value = 1.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.44 : 0.3, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.34 : 0.22));

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.36);

    // Sub air-displacement thump so every swing carries physical mass
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(heavy ? 115 : 140, now);
    sub.frequency.exponentialRampToValueAtTime(heavy ? 38 : 58, now + (heavy ? 0.24 : 0.14));
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(heavy ? 0.32 : 0.16, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.24 : 0.14));
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.26);
  }

  playHit(heavy = false, crit = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Sub-bass weight punch
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(crit ? 140 : heavy ? 120 : 145, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + (heavy ? 0.24 : 0.16));

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(crit ? 0.72 : heavy ? 0.65 : 0.45, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.26 : 0.17));
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.28);

    // 2. Crisp 45ms percussive crack
    if (this.noiseBuffer) {
      const crackSrc = this.ctx.createBufferSource();
      crackSrc.buffer = this.noiseBuffer;
      const crackFilter = this.ctx.createBiquadFilter();
      crackFilter.type = 'bandpass';
      crackFilter.frequency.value = heavy ? 1150 : 1450;
      crackFilter.Q.value = 1.2;
      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(heavy ? 0.42 : 0.28, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      crackSrc.connect(crackFilter).connect(crackGain).connect(this.masterGain);
      crackSrc.start(now);
      crackSrc.stop(now + 0.06);
    }

    // 3. Forged-iron impact ring (boosted on heavy/crit)
    for (const freq of [540, 890]) {
      const clang = this.ctx.createOscillator();
      clang.type = 'triangle';
      clang.frequency.setValueAtTime(freq, now);
      clang.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.14);
      const clangGain = this.ctx.createGain();
      clangGain.gain.setValueAtTime(crit ? 0.24 : heavy ? 0.16 : 0.08, now);
      clangGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      clang.connect(clangGain).connect(this.masterGain);
      clang.start(now);
      clang.stop(now + 0.16);
    }
  }

  playDeflect(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Bright iron-on-iron FM clang
    for (const freq of [920, 1480, 2190]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.32);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.35);
    }
  }

  playBlock(guardBreak = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(guardBreak ? 220 : 310, now);
    osc.frequency.exponentialRampToValueAtTime(guardBreak ? 55 : 95, now + 0.2);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 650;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(filter).connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playBossTell(delayed = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(delayed ? 72 : 95, now);
    osc.frequency.linearRampToValueAtTime(delayed ? 128 : 112, now + 0.28);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(filter).connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  playSlam(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.38);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.65, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  playColossalSlam(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.62);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.8, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.68);

    // Timber crunch overtone
    const crunch = this.ctx.createOscillator();
    crunch.type = 'sawtooth';
    crunch.frequency.setValueAtTime(160, now);
    crunch.frequency.exponentialRampToValueAtTime(48, now + 0.25);
    const crunchGain = this.ctx.createGain();
    crunchGain.gain.setValueAtTime(0.28, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    crunch.connect(crunchGain).connect(this.masterGain);
    crunch.start(now);
    crunch.stop(now + 0.3);
  }

  playJump(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.linearRampToValueAtTime(620, now + 0.12);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.16);
  }

  playFootstep(sprint = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(sprint ? 96 : 82, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.068);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(sprint ? 0.095 : 0.055, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.08);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = sprint ? 420 : 320;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(sprint ? 0.095 : 0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      src.connect(filter).connect(gain).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.07);
    }
  }

  playRoll(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 540;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.2);
  }

  playDodge(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.2;
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.14);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.16);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.12);
    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.08, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(oscGain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playHeal(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const [idx, freq] of [440, 554, 659].entries()) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.14, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.32);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.34);
    }
  }

  playWitchTrap(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.42);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  /**
   * Visceral shatter crack, pressurized blood spray, debris clatter, and descending witch shriek
   * when a disguised mimic is struck and shatters into blood.
   */
  playMimicBloodSplat(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(115, now);
    thump.frequency.exponentialRampToValueAtTime(32, now + 0.34);
    const thumpGain = this.ctx.createGain();
    thumpGain.gain.setValueAtTime(0.55, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    thump.connect(thumpGain).connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.38);

    // Timber & stone shatter crunch
    const crunch = this.ctx.createOscillator();
    crunch.type = 'sawtooth';
    crunch.frequency.setValueAtTime(230, now);
    crunch.frequency.exponentialRampToValueAtTime(52, now + 0.18);
    const crunchGain = this.ctx.createGain();
    crunchGain.gain.setValueAtTime(0.36, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    crunch.connect(crunchGain).connect(this.masterGain);
    crunch.start(now);
    crunch.stop(now + 0.2);

    if (this.noiseBuffer) {
      // Crisp shatter crack
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const crackBp = this.ctx.createBiquadFilter();
      crackBp.type = 'bandpass';
      crackBp.frequency.value = 1850;
      crackBp.Q.value = 1.1;
      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(0.42, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      crack.connect(crackBp).connect(crackGain).connect(this.masterGain);
      crack.start(now);
      crack.stop(now + 0.1);

      // Pressurized arterial blood spray sweep
      const wet = this.ctx.createBufferSource();
      wet.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(1150, now);
      bp.frequency.exponentialRampToValueAtTime(260, now + 0.42);
      const wetGain = this.ctx.createGain();
      wetGain.gain.setValueAtTime(0.38, now);
      wetGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      wet.connect(bp).connect(wetGain).connect(this.masterGain);
      wet.start(now);
      wet.stop(now + 0.46);
    }

    const shriek = this.ctx.createOscillator();
    shriek.type = 'sawtooth';
    shriek.frequency.setValueAtTime(580, now);
    shriek.frequency.exponentialRampToValueAtTime(130, now + 0.46);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.22, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    shriek.connect(lp).connect(sGain).connect(this.masterGain);
    shriek.start(now);
    shriek.stop(now + 0.5);

    // Staggered stone/wood debris clatter ticks
    const clatterSpecs = [
      { delay: 0.24, freq: 1420, gain: 0.11 },
      { delay: 0.33, freq: 1080, gain: 0.09 },
      { delay: 0.44, freq: 1580, gain: 0.08 },
      { delay: 0.56, freq: 920, gain: 0.07 },
    ];
    for (const clatter of clatterSpecs) {
      const t = now + clatter.delay;
      const tick = this.ctx.createOscillator();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(clatter.freq, t);
      tick.frequency.exponentialRampToValueAtTime(clatter.freq * 0.65, t + 0.045);
      const tGain = this.ctx.createGain();
      tGain.gain.setValueAtTime(clatter.gain, t);
      tGain.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
      tick.connect(tGain).connect(this.masterGain);
      tick.start(t);
      tick.stop(t + 0.055);
    }
  }

  playMareCall(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Spectral rising whinny + hoof thud
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.linearRampToValueAtTime(780, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.55);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.26, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  /**
   * Sharp double front-hoof plant on stone before Mother Mare vaults into her handstand kick.
   */
  playMareHoofPlant(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    for (const [idx, delay] of [0, 0.038].entries()) {
      const start = now + delay;
      const thud = this.ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(idx === 0 ? 155 : 135, start);
      thud.frequency.exponentialRampToValueAtTime(46, start + 0.11);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.26, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      thud.connect(gain).connect(this.masterGain);
      thud.start(start);
      thud.stop(start + 0.13);
    }

    if (this.noiseBuffer) {
      const skid = this.ctx.createBufferSource();
      skid.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(620, now + 0.13);
      bp.Q.value = 1.4;
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.18, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      skid.connect(bp).connect(sGain).connect(this.masterGain);
      skid.start(now);
      skid.stop(now + 0.15);
    }
  }

  /**
   * Fiery double-hoof head-kick impact, layering tear-crunch and cauterizing hiss when a head is torn off.
   */
  playMareHeadKick(headSevered: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(headSevered ? 150 : 128, now);
    sub.frequency.exponentialRampToValueAtTime(
      headSevered ? 22 : 28,
      now + (headSevered ? 0.48 : 0.34),
    );
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(headSevered ? 0.88 : 0.68, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (headSevered ? 0.5 : 0.36));
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.52);

    // Double-hoof iron crack
    for (const [idx, delay] of [0, 0.032].entries()) {
      const start = now + delay;
      const ring = this.ctx.createOscillator();
      ring.type = 'triangle';
      ring.frequency.setValueAtTime(idx === 0 ? 640 : 960, start);
      ring.frequency.exponentialRampToValueAtTime(320, start + 0.18);
      const rGain = this.ctx.createGain();
      rGain.gain.setValueAtTime(headSevered ? 0.28 : 0.2, start);
      rGain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
      ring.connect(rGain).connect(this.masterGain);
      ring.start(start);
      ring.stop(start + 0.22);
    }

    if (headSevered) {
      // Visceral bone/timber tear crunch
      const crunch = this.ctx.createOscillator();
      crunch.type = 'sawtooth';
      crunch.frequency.setValueAtTime(240, now);
      crunch.frequency.exponentialRampToValueAtTime(48, now + 0.28);
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(0.42, now);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      crunch.connect(cGain).connect(this.masterGain);
      crunch.start(now);
      crunch.stop(now + 0.32);

      // Searing cauterization hiss
      if (this.noiseBuffer) {
        const hiss = this.ctx.createBufferSource();
        hiss.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2400, now);
        bp.frequency.exponentialRampToValueAtTime(850, now + 0.48);
        bp.Q.value = 1.6;
        const hGain = this.ctx.createGain();
        hGain.gain.setValueAtTime(0.001, now);
        hGain.gain.linearRampToValueAtTime(0.32, now + 0.04);
        hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        hiss.connect(bp).connect(hGain).connect(this.masterGain);
        hiss.start(now);
        hiss.stop(now + 0.5);
      }

      // Triumphal horn overtone
      for (const freq of [220, 330, 440]) {
        const horn = this.ctx.createOscillator();
        horn.type = 'triangle';
        horn.frequency.setValueAtTime(freq, now + 0.03);
        horn.frequency.exponentialRampToValueAtTime(freq * 0.98, now + 0.55);
        const hornGain = this.ctx.createGain();
        hornGain.gain.setValueAtTime(0.11, now + 0.03);
        hornGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
        horn.connect(hornGain).connect(this.masterGain);
        horn.start(now + 0.03);
        horn.stop(now + 0.58);
      }
    }
  }

  playStaggerBreak(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.5);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.54);
  }

  playCritImpact(finalHit = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(150, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + (finalHit ? 0.36 : 0.24));
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(finalHit ? 0.85 : 0.68, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (finalHit ? 0.38 : 0.26));
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.4);

    if (this.noiseBuffer) {
      const crack = this.ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = finalHit ? 1050 : 1320;
      filter.Q.value = 1.0;
      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(finalHit ? 0.48 : 0.34, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      crack.connect(filter).connect(crackGain).connect(this.masterGain);
      crack.start(now);
      crack.stop(now + 0.09);
    }

    const chord = finalHit ? [330, 660, 990, 1480] : [440, 660, 1120];
    for (const freq of chord) {
      const ring = this.ctx.createOscillator();
      ring.type = 'triangle';
      ring.frequency.setValueAtTime(freq, now);
      ring.frequency.exponentialRampToValueAtTime(freq * 0.9, now + (finalHit ? 0.34 : 0.2));
      const rGain = this.ctx.createGain();
      rGain.gain.setValueAtTime(finalHit ? 0.19 : 0.14, now);
      rGain.gain.exponentialRampToValueAtTime(0.001, now + (finalHit ? 0.35 : 0.22));
      ring.connect(rGain).connect(this.masterGain);
      ring.start(now);
      ring.stop(now + (finalHit ? 0.36 : 0.24));
    }
  }

  playDeathToll(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.connect(this.masterGain);

    for (const [idx, freq] of [65, 97.5, 130, 195].entries()) {
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.94, now + 2.6);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.38 : 0.16, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.75);
      osc.connect(gain).connect(filter);
      osc.start(now);
      osc.stop(now + 2.8);
    }

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(46, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 2.4);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.5, now + 0.1);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 2.5);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 2.6);
  }

  playChainRattle(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const clinks = [1680, 2120, 1840, 2380];
    for (const [idx, freq] of clinks.entries()) {
      const start = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.84, start + 0.085);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.09);
      osc.connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.095);

      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = freq * 1.15;
        bp.Q.value = 2.4;
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.08, start);
        nGain.gain.exponentialRampToValueAtTime(0.001, start + 0.045);
        src.connect(bp).connect(nGain).connect(this.masterGain);
        src.start(start);
        src.stop(start + 0.05);
      }
    }
  }

  playChainScrape(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(2600, now + 0.42);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.46);

    const rumble = this.ctx.createOscillator();
    rumble.type = 'sawtooth';
    rumble.frequency.setValueAtTime(92, now);
    rumble.frequency.exponentialRampToValueAtTime(64, now + 0.4);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 280;
    const rGain = this.ctx.createGain();
    rGain.gain.setValueAtTime(0.16, now);
    rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    rumble.connect(lp).connect(rGain).connect(this.masterGain);
    rumble.start(now);
    rumble.stop(now + 0.44);
  }

  playJumpHeavyCrash(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(112, now);
    sub.frequency.exponentialRampToValueAtTime(19, now + 0.55);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.95, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.58);

    const crunch = this.ctx.createOscillator();
    crunch.type = 'triangle';
    crunch.frequency.setValueAtTime(220, now);
    crunch.frequency.exponentialRampToValueAtTime(42, now + 0.3);
    const crunchGain = this.ctx.createGain();
    crunchGain.gain.setValueAtTime(0.44, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    crunch.connect(crunchGain).connect(this.masterGain);
    crunch.start(now);
    crunch.stop(now + 0.34);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1150;
      bp.Q.value = 1.0;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.48, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      src.connect(bp).connect(nGain).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.14);
    }

    for (const freq of [520, 860]) {
      const ring = this.ctx.createOscillator();
      ring.type = 'triangle';
      ring.frequency.setValueAtTime(freq, now);
      ring.frequency.exponentialRampToValueAtTime(freq * 0.9, now + 0.18);
      const rGain = this.ctx.createGain();
      rGain.gain.setValueAtTime(0.12, now);
      rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      ring.connect(rGain).connect(this.masterGain);
      ring.start(now);
      ring.stop(now + 0.2);
    }
  }

  /**
   * Heavy earth-push thud and rising air whoosh as Trīsgalvis launches into a jump-slam.
   */
  playBossJumpTakeoff(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.24);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.42, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.27);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(160, now);
      bp.frequency.exponentialRampToValueAtTime(440, now + 0.28);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.28, now + 0.04);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(bp).connect(nGain).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.3);
    }
  }

  /**
   * Colossal seismic tremor crash when Trīsgalvis lands a jump-slam onto stone.
   */
  playBossJumpTremor(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(105, now);
    sub.frequency.exponentialRampToValueAtTime(18, now + 0.68);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.95, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.72);

    const crunch = this.ctx.createOscillator();
    crunch.type = 'triangle';
    crunch.frequency.setValueAtTime(185, now);
    crunch.frequency.exponentialRampToValueAtTime(34, now + 0.42);
    const crunchGain = this.ctx.createGain();
    crunchGain.gain.setValueAtTime(0.48, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    crunch.connect(crunchGain).connect(this.masterGain);
    crunch.start(now);
    crunch.stop(now + 0.46);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 920;
      bp.Q.value = 1.0;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.52, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(bp).connect(nGain).connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.18);
    }

    const rumble = this.ctx.createOscillator();
    rumble.type = 'sawtooth';
    rumble.frequency.setValueAtTime(68, now);
    rumble.frequency.exponentialRampToValueAtTime(24, now + 0.58);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 220;
    const rGain = this.ctx.createGain();
    rGain.gain.setValueAtTime(0.28, now);
    rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    rumble.connect(lp).connect(rGain).connect(this.masterGain);
    rumble.start(now);
    rumble.stop(now + 0.62);
  }

  /**
   * Muffled heavy body impact onto stone (knee drop when `soft`, full collapse when false).
   */
  playBodyCollapse(colossal = false, soft = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = colossal ? (soft ? 0.34 : 0.62) : soft ? 0.22 : 0.36;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(colossal ? (soft ? 86 : 74) : soft ? 105 : 88, now);
    sub.frequency.exponentialRampToValueAtTime(colossal ? 21 : 28, now + dur);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(colossal ? (soft ? 0.56 : 0.82) : soft ? 0.32 : 0.48, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + dur + 0.03);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = colossal ? (soft ? 320 : 420) : soft ? 460 : 560;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(colossal ? (soft ? 0.26 : 0.42) : soft ? 0.14 : 0.24, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.85);
      src.connect(lp).connect(nGain).connect(this.masterGain);
      src.start(now);
      src.stop(now + dur * 0.9);
    }

    if (colossal && !soft) {
      const creak = this.ctx.createOscillator();
      creak.type = 'sawtooth';
      creak.frequency.setValueAtTime(118, now);
      creak.frequency.exponentialRampToValueAtTime(38, now + 0.35);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 340;
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(0.22, now);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      creak.connect(lp).connect(cGain).connect(this.masterGain);
      creak.start(now);
      creak.stop(now + 0.4);
    }
  }

  /**
   * Solemn resonant low horn/bell chord for Trīsgalvis's defeat.
   */
  playBossDeathToll(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    filter.connect(this.masterGain);

    for (const [idx, freq] of [55, 82.5, 110, 165].entries()) {
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 3.1);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.4 : 0.18, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
      osc.connect(gain).connect(filter);
      osc.start(now);
      osc.stop(now + 3.25);
    }

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(42, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 2.9);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.55, now + 0.14);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 3.0);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 3.05);
  }

  /**
   * Airy rising shimmer and staggered crystalline chimes as a fallen body dissolves into sparkly dust.
   */
  playDustDissolve(colossal = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const shimmerDur = colossal ? 2.1 : 1.6;

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.8;
      bp.frequency.setValueAtTime(600, now);
      bp.frequency.exponentialRampToValueAtTime(2400, now + shimmerDur);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(colossal ? 0.16 : 0.12, now + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.001, now + shimmerDur);
      src.connect(bp).connect(gain).connect(this.masterGain);
      src.start(now);
      src.stop(now + shimmerDur + 0.05);
    }

    const chimes = colossal
      ? [880, 1046, 1318, 1568, 1760, 2093, 2637, 1975]
      : [880, 1046, 1318, 1568, 1760, 2093];
    for (const [idx, freq] of chimes.entries()) {
      const start = now + 0.08 + idx * (colossal ? 0.2 : 0.17);
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, start + 0.45);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(colossal ? 0.055 : 0.045, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.48);
      osc.connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.5);
    }
  }
}
