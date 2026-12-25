import { clamp } from "./math";

export type Sfx =
  | "tick" | "select" | "back" | "count" | "go" | "bump" | "wall" | "boost" | "ot" | "item" | "roll"
  | "use" | "spin" | "lap" | "final" | "finish" | "splash" | "mini" | "throw" | "shield" | "sc" | "land" | "fuel";

export type MusicStyle = "menu" | "race" | "night" | null;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface EngineVoice {
  oscs: OscillatorNode[];
  muls: number[];
  filter: BiquadFilterNode;
  peak: BiquadFilterNode;
  gain: GainNode;
  intakeFilter: BiquadFilterNode;
  intakeGain: GainNode;
  windGain: GainNode;
  turbo: OscillatorNode;
  turboGain: GainNode;
}

interface TyreVoice {
  source: AudioBufferSourceNode;
  squealFilter: BiquadFilterNode;
  squealGain: GainNode;
  rollFilter: BiquadFilterNode;
  rollGain: GainNode;
  gravelFilter: BiquadFilterNode;
  gravelGain: GainNode;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private engineBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private engine: EngineVoice | null = null;
  private rivals: { o: OscillatorNode; g: GainNode; p: StereoPannerNode }[] = [];
  private tyre: TyreVoice | null = null;
  private musicStyle: MusicStyle = null;
  private musicTimer: number | null = null;
  private nextNote = 0;
  private step = 0;
  soundOn = true;
  musicOn = true;
  /** przyspieszenie muzyki (ostatnie okrążenie) */
  tempo = 1;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.engineBus = this.ctx.createGain();
      this.engineBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.master);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.apply();
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this.ctx?.suspend().catch(() => {});
        else this.ctx?.resume().catch(() => {});
      });
    }
    if (this.ctx.state === "suspended" && !document.hidden) this.ctx.resume().catch(() => {});
  }

  private apply() {
    if (!this.ctx) return;
    this.master.gain.value = this.soundOn ? 0.85 : 0;
    this.musicBus.gain.value = this.musicOn ? 0.55 : 0;
  }

  setSound(on: boolean) {
    this.soundOn = on;
    this.apply();
  }

  setMusic(on: boolean) {
    this.musicOn = on;
    this.apply();
  }

  /** Wycisza silniki podczas pauzy (dźwięki menu nadal słychać). */
  suspendVoices(paused: boolean) {
    if (!this.ctx) return;
    this.engineBus.gain.setTargetAtTime(paused ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo?: number, bus?: GainNode) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus ?? this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, when = 0, q = 1, bus?: GainNode) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + when;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus ?? this.sfxBus);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  sfx(name: Sfx, k = 1) {
    if (!this.ctx) return;
    switch (name) {
      case "tick": this.tone(1200, 0.05, "square", 0.05); break;
      case "fuel":
        this.tone(midi(71 + k), 0.12, "sine", 0.15);
        this.tone(midi(78 + k), 0.23, "triangle", 0.13, 0.065);
        break;
      case "select": this.tone(660, 0.09, "square", 0.08); this.tone(990, 0.14, "square", 0.08, 0.07); break;
      case "back": this.tone(520, 0.09, "square", 0.07); this.tone(330, 0.13, "square", 0.07, 0.07); break;
      case "count": this.tone(440, 0.3, "square", 0.16); this.tone(880, 0.3, "sine", 0.06); break;
      case "go": this.tone(880, 0.8, "square", 0.18); this.tone(1320, 0.8, "sine", 0.1); break;
      case "bump": this.tone(150, 0.18, "sine", 0.45 * k, 0, 45); this.burst(0.12, 0.25 * k, "bandpass", 1400, 500); break;
      case "wall": this.tone(100, 0.22, "triangle", 0.45 * k, 0, 40); this.burst(0.2, 0.35 * k, "lowpass", 2200, 300); break;
      case "land": this.tone(110, 0.1, "sine", 0.18, 0, 60); break;
      case "boost": this.burst(0.8, 0.35, "bandpass", 350, 3200, 0, 1.4); this.tone(160, 0.6, "sawtooth", 0.08, 0, 520); break;
      case "ot":
        this.burst(1.2, 0.4, "bandpass", 250, 4200, 0, 2);
        this.tone(220, 0.9, "sawtooth", 0.1, 0, 1100);
        this.tone(1320, 0.12, "square", 0.08);
        this.tone(1760, 0.18, "square", 0.08, 0.1);
        break;
      case "mini": this.tone(500 + k * 200, 0.25, "triangle", 0.2, 0, 900 + k * 300); this.burst(0.4, 0.2, "highpass", 900, 4000); break;
      case "item": [72, 76, 79, 84].forEach((n, i) => this.tone(midi(n), 0.14, "square", 0.08, i * 0.06)); break;
      case "roll": this.tone(900 + Math.random() * 500, 0.04, "square", 0.045); break;
      case "use": this.tone(700, 0.12, "triangle", 0.2, 0, 1200); break;
      case "throw": this.burst(0.35, 0.3, "bandpass", 1800, 400, 0, 3); this.tone(420, 0.2, "triangle", 0.15, 0, 180); break;
      case "shield": [67, 71, 74, 79, 83].forEach((n, i) => this.tone(midi(n), 0.3, "triangle", 0.12, i * 0.05)); break;
      case "sc": for (let i = 0; i < 4; i++) { this.tone(880, 0.18, "sawtooth", 0.08, i * 0.36, 660); this.tone(660, 0.18, "sawtooth", 0.08, i * 0.36 + 0.18, 880); } break;
      case "spin": this.tone(760, 0.9, "triangle", 0.25, 0, 130); this.burst(0.7, 0.2, "bandpass", 2400, 800, 0, 4); break;
      case "splash": this.burst(0.5, 0.35, "lowpass", 3000, 400); break;
      case "lap": this.tone(midi(79), 0.15, "square", 0.1); this.tone(midi(86), 0.3, "square", 0.1, 0.12); break;
      case "final": [79, 83, 86, 91].forEach((n, i) => this.tone(midi(n), 0.2, "square", 0.11, i * 0.11)); break;
      case "finish":
        [[72, 0], [76, 0.14], [79, 0.28], [84, 0.46], [83, 0.72], [84, 0.9]].forEach(([n, t]) => {
          this.tone(midi(n), 0.35, "square", 0.1, t);
          this.tone(midi(n - 12), 0.35, "sawtooth", 0.06, t);
        });
        this.burst(2.2, 0.12, "bandpass", 1500, 900, 0.3, 0.6);
        break;
    }
  }

  startEngine() {
    const c = this.ctx;
    if (!c || this.engine) return;
    const bus = this.engineBus;

    // --- silnik: dwa lekko rozstrojone piły + sub + trzecia harmoniczna.
    // Rozstrojenie daje "bicie", które brzmi jak kilka cylindrów naraz.
    const mix = c.createGain();
    mix.gain.value = 0.55;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 900;
    filter.Q.value = 4.2;
    // lekki garb w okolicach 800 Hz dodaje "mięsa" bez mulenia
    const peak = c.createBiquadFilter();
    peak.type = "peaking";
    peak.frequency.value = 820;
    peak.Q.value = 1.4;
    peak.gain.value = 6;
    const gain = c.createGain();
    gain.gain.value = 0;

    const oscs: OscillatorNode[] = [];
    const muls: number[] = [];
    const addOsc = (type: OscillatorType, mul: number, level: number, detune: number) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = 80 * mul;
      o.detune.value = detune;
      const g = c.createGain();
      g.gain.value = level;
      o.connect(g).connect(mix);
      o.start();
      oscs.push(o);
      muls.push(mul);
    };
    addOsc("sawtooth", 1, 0.5, -7);
    addOsc("sawtooth", 1, 0.46, 8);
    addOsc("square", 3, 0.09, 0);
    addOsc("sine", 0.5, 0.55, 0);
    mix.connect(filter).connect(peak).connect(gain).connect(bus);

    // --- zasysane powietrze i wiatr od prędkości (jeden szum, trzy filtry)
    const noise = c.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const intakeFilter = c.createBiquadFilter();
    intakeFilter.type = "bandpass";
    intakeFilter.frequency.value = 1200;
    intakeFilter.Q.value = 0.75;
    const intakeGain = c.createGain();
    intakeGain.gain.value = 0;
    noise.connect(intakeFilter).connect(intakeGain).connect(bus);

    const windFilter = c.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 680;
    const windGain = c.createGain();
    windGain.gain.value = 0;
    noise.connect(windFilter).connect(windGain).connect(bus);

    // --- turbo przy OVERTAKE
    const turbo = c.createOscillator();
    turbo.type = "sine";
    turbo.frequency.value = 1700;
    const turboGain = c.createGain();
    turboGain.gain.value = 0;
    turbo.connect(turboGain).connect(bus);
    turbo.start();

    noise.start();
    this.engine = { oscs, muls, filter, peak, gain, intakeFilter, intakeGain, windGain, turbo, turboGain };

    // --- opony: pisk (wąski bandpass), toczenie (dół) i chrzęst żwiru/trawy
    const tyres = c.createBufferSource();
    tyres.buffer = this.noise;
    tyres.loop = true;
    const squealFilter = c.createBiquadFilter();
    squealFilter.type = "bandpass";
    squealFilter.frequency.value = 2100;
    squealFilter.Q.value = 8;
    const squealGain = c.createGain();
    squealGain.gain.value = 0;
    tyres.connect(squealFilter).connect(squealGain).connect(bus);

    const rollFilter = c.createBiquadFilter();
    rollFilter.type = "lowpass";
    rollFilter.frequency.value = 520;
    rollFilter.Q.value = 0.9;
    const rollGain = c.createGain();
    rollGain.gain.value = 0;
    tyres.connect(rollFilter).connect(rollGain).connect(bus);

    const gravelFilter = c.createBiquadFilter();
    gravelFilter.type = "bandpass";
    gravelFilter.frequency.value = 1150;
    gravelFilter.Q.value = 1.1;
    const gravelGain = c.createGain();
    gravelGain.gain.value = 0;
    tyres.connect(gravelFilter).connect(gravelGain).connect(bus);

    tyres.start();
    this.tyre = { source: tyres, squealFilter, squealGain, rollFilter, rollGain, gravelFilter, gravelGain };

    // rywale – dwa tła z panoramą
    for (let i = 0; i < 2; i++) {
      const o = c.createOscillator();
      o.type = "sawtooth";
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 1400;
      const g = c.createGain();
      g.gain.value = 0;
      const p = c.createStereoPanner();
      o.connect(f).connect(g).connect(p).connect(bus);
      o.start();
      this.rivals.push({ o, g, p });
    }
  }

  stopEngine() {
    if (this.engine) {
      const { oscs, gain, turbo, intakeGain, windGain } = this.engine;
      gain.gain.value = 0;
      intakeGain.gain.value = 0;
      windGain.gain.value = 0;
      oscs.forEach((o) => o.stop());
      turbo.stop();
      gain.disconnect();
      this.engine = null;
    }
    this.rivals.forEach((r) => {
      r.o.stop();
      r.p.disconnect();
    });
    this.rivals = [];
    if (this.tyre) {
      this.tyre.source.stop();
      this.tyre.squealGain.disconnect();
      this.tyre.rollGain.disconnect();
      this.tyre.gravelGain.disconnect();
      this.tyre = null;
    }
  }

  /** speed01: 0..1 względem prędkości maksymalnej. Zwraca bieg (1-8). */
  updateEngine(speed01: number, throttle: number, boost: boolean) {
    const gears = [0, 0.13, 0.24, 0.36, 0.48, 0.6, 0.73, 0.87, 1.6];
    let gear = 1;
    while (gear < 8 && speed01 > gears[gear]) gear++;
    const lo = gears[gear - 1];
    const hi = gears[gear];
    const rpm = clamp((gear === 1 ? 0.2 : 0.5) + ((speed01 - lo) / (hi - lo)) * (gear === 1 ? 0.8 : 0.5), 0, 1.1);
    const thr = clamp(throttle, 0, 1);
    if (this.engine && this.ctx) {
      const e = this.engine;
      const t = this.ctx.currentTime;
      const f = 58 + rpm * 258 + (boost ? 38 : 0);
      e.oscs.forEach((o, i) => o.frequency.setTargetAtTime(f * e.muls[i], t, 0.028));
      e.filter.frequency.setTargetAtTime(340 + rpm * 2450 + thr * 1250, t, 0.045);
      e.peak.frequency.setTargetAtTime(clamp(f * 4.4, 380, 4200), t, 0.05);
      e.peak.gain.setTargetAtTime(4 + thr * 5, t, 0.08);
      e.gain.gain.setTargetAtTime(0.035 + thr * 0.052 + rpm * 0.012 + (boost ? 0.022 : 0), t, 0.055);
      e.intakeFilter.frequency.setTargetAtTime(760 + rpm * 2200 + thr * 500, t, 0.06);
      e.intakeGain.gain.setTargetAtTime(0.012 + thr * 0.042 + rpm * 0.012, t, 0.06);
      e.windGain.gain.setTargetAtTime(Math.min(1, speed01) ** 2 * 0.055, t, 0.12);
      e.turboGain.gain.setTargetAtTime(boost ? 0.018 : 0, t, 0.1);
      e.turbo.frequency.setTargetAtTime(1500 + Math.min(1, speed01) * 900, t, 0.1);
    }
    return gear;
  }

  setRivals(list: { dist: number; speed01: number; pan: number }[]) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.rivals.forEach((v, i) => {
      const r = list[i];
      if (!r) {
        v.g.gain.setTargetAtTime(0, t, 0.1);
        return;
      }
      const vol = clamp(1 - r.dist / 45, 0, 1);
      v.g.gain.setTargetAtTime(vol * vol * 0.05, t, 0.08);
      v.o.frequency.setTargetAtTime(70 + ((r.speed01 * 5) % 1) * 130 + r.speed01 * 180, t, 0.06);
      v.p.pan.setTargetAtTime(clamp(r.pan, -1, 1), t, 0.08);
    });
  }

  /** Opony: pisk (0..1), toczenie (0..1) i rodzaj nawierzchni. */
  setTyre(squeal: number, roll = 0.4, surface: "road" | "kerb" | "grass" | "gravel" = "road") {
    if (!this.tyre || !this.ctx) return;
    const t = this.ctx.currentTime;
    const rough = surface === "grass" || surface === "gravel";
    const sq = clamp(squeal, 0, 1) * (rough ? 0.22 : 1);
    const rl = clamp(roll, 0, 1);
    this.tyre.squealFilter.frequency.setTargetAtTime(1550 + sq * 1650, t, 0.05);
    this.tyre.squealGain.gain.setTargetAtTime(sq * sq * 0.115, t, 0.04);
    this.tyre.rollFilter.frequency.setTargetAtTime(rough ? 900 : 480, t, 0.09);
    this.tyre.rollGain.gain.setTargetAtTime(rl * rl * (rough ? 0.075 : 0.032), t, 0.09);
    this.tyre.gravelFilter.frequency.setTargetAtTime(surface === "gravel" ? 1350 : 900, t, 0.08);
    this.tyre.gravelGain.gain.setTargetAtTime(rough ? 0.012 + rl * 0.055 : 0, t, 0.07);
  }

  setSkid(v: number) {
    this.setTyre(v, v > 0.2 ? 0.5 : 0.15, "road");
  }

  music(style: MusicStyle) {
    if (style === this.musicStyle && this.musicTimer !== null) return;
    this.musicStyle = style;
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (!style) return;
    this.step = 0;
    this.nextNote = 0;
    this.musicTimer = window.setInterval(() => this.schedule(), 40);
  }

  /** Swingujący podkład jazzowy do menu: ride, walking bass, comping i wibrafon. */
  private scheduleJazz() {
    const c = this.ctx;
    if (!c) return;
    const bpm = 126 * this.tempo;
    const slot = 60 / bpm / 3; // triolowa ósemka – daje swing
    if (this.nextNote < c.currentTime) this.nextNote = c.currentTime + 0.08;
    const bars: { voicing: number[]; walk: number[] }[] = [
      { voicing: [58, 62, 65, 69], walk: [43, 50, 53, 48] }, // Gm7
      { voicing: [58, 64, 67, 70], walk: [36, 43, 46, 45] }, // C7
      { voicing: [57, 60, 64, 67], walk: [41, 48, 45, 43] }, // Fmaj7
      { voicing: [57, 60, 62, 65], walk: [38, 45, 41, 40] }, // Dm7
    ];
    const melody = [
      [72, -1, -1, 69, -1, 74, -1, -1, 72, -1, -1, -1],
      [70, -1, -1, -1, 67, -1, -1, 72, -1, -1, 69, -1],
      [65, -1, 69, -1, 72, -1, -1, 77, -1, 74, -1, 72],
      [69, -1, -1, 65, -1, -1, 62, -1, 65, -1, -1, -1],
    ];
    while (this.nextNote < c.currentTime + 0.2) {
      const s = this.step % 48;
      const bar = Math.floor(s / 12);
      const k = s % 12;
      const when = this.nextNote - c.currentTime;
      const bus = this.musicBus;
      const chord = bars[bar];
      // ride: wzór swingowy – na raz i na drugiej trioli
      if (k === 0 || k === 2 || k === 3 || k === 5 || k === 6 || k === 8 || k === 9 || k === 11) {
        const accent = k % 3 === 0;
        this.burst(accent ? 0.09 : 0.06, accent ? 0.03 : 0.02, "highpass", 7600, 6200, when, 1.1, bus);
        this.tone(accent ? 3200 : 2500, 0.028, "triangle", accent ? 0.009 : 0.006, when, undefined, bus);
      }
      // szczotki na 2 i 4
      if (k === 3 || k === 9) this.burst(0.13, 0.026, "bandpass", 1400, 1100, when, 1.3, bus);
      // walking bass
      if (k % 3 === 0) {
        const n = chord.walk[k / 3];
        this.tone(midi(n), slot * 2.6, "triangle", 0.14, when, undefined, bus);
        this.tone(midi(n - 12), slot * 2.4, "sine", 0.09, when, undefined, bus);
      }
      // comping
      if (k === 2 || k === 8 || (bar % 2 === 1 && k === 11)) {
        const vel = k === 2 ? 0.05 : 0.038;
        chord.voicing.forEach((n, i) => this.tone(midi(n), slot * 2.3, "triangle", vel - i * 0.006, when + i * 0.007, undefined, bus));
        this.tone(midi(chord.voicing[0] - 12), slot * 1.7, "sine", 0.032, when, undefined, bus);
      }
      // wibrafon
      const note = melody[bar][k];
      if (note > 0) {
        this.tone(midi(note), slot * 5.5, "sine", 0.055, when, undefined, bus);
        this.tone(midi(note + 12), slot * 3.2, "sine", 0.016, when, undefined, bus);
      }
      this.nextNote += slot;
      this.step++;
    }
  }

  private schedule() {
    const c = this.ctx;
    const style = this.musicStyle;
    if (!c || !style || !this.musicOn || !this.soundOn) return;
    if (style === "menu") {
      this.scheduleJazz();
      return;
    }
    const bpm = (style === "night" ? 122 : 138) * this.tempo;
    const dur = 60 / bpm / 4;
    if (this.nextNote < c.currentTime) this.nextNote = c.currentTime + 0.05;
    const prog = style === "night" ? [[45, 3], [41, 4], [48, 4], [43, 4]] : [[48, 4], [45, 3], [41, 4], [43, 4]];
    while (this.nextNote < c.currentTime + 0.18) {
      const s = this.step % 64;
      const bar = Math.floor(s / 16);
      const beat = s % 16;
      const [root, third] = prog[bar];
      const chord = [0, third, 7, 12];
      const when = this.nextNote - c.currentTime;
      const bus = this.musicBus;
      if (beat % 2 === 0) this.tone(midi(root + (beat % 4 === 2 ? 12 : 0)), dur * 1.7, "triangle", 0.16, when, undefined, bus);
      const arp = [0, 2, 1, 2, 3, 2, 1, 2];
      this.tone(midi(root + 24 + chord[arp[s % 8]]), dur * 0.9, "square", 0.018, when, undefined, bus);
      const melody = [12, -1, -1, 7, -1, 12, -1, 14, 16, -1, 14, -1, 12, -1, 7, -1];
      if (bar % 2 === 1 && melody[beat] >= 0)
        this.tone(midi(root + 24 + (melody[beat] === 16 ? 12 + third : melody[beat])), dur * 1.8, "sawtooth", 0.022, when, undefined, bus);
      if (beat % 4 === 0) this.tone(130, 0.11, "sine", 0.3, when, 42, bus);
      if (beat === 4 || beat === 12) this.burst(0.13, 0.11, "bandpass", 1900, 1500, when, 0.8, bus);
      if (beat % 4 === 2) this.burst(0.04, 0.05, "highpass", 8000, 7000, when, 1, bus);
      this.nextNote += dur;
      this.step++;
    }
  }
}

export const audio = new AudioEngine();
