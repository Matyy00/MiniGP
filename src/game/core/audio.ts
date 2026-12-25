import { clamp } from "./math";

export type Sfx =
  | "tick" | "select" | "back" | "count" | "go" | "bump" | "wall" | "boost" | "ot" | "item" | "roll"
  | "use" | "spin" | "lap" | "final" | "finish" | "splash" | "mini" | "throw" | "shield" | "sc" | "land" | "fuel";

export type MusicStyle = "menu" | "race" | "night" | null;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface EngineVoice {
  o1: OscillatorNode;
  o2: OscillatorNode;
  o3: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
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
  private skid: { g: GainNode; src: AudioBufferSourceNode } | null = null;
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
    const o1 = c.createOscillator();
    const o2 = c.createOscillator();
    const o3 = c.createOscillator();
    o1.type = "sawtooth";
    o2.type = "square";
    o3.type = "sawtooth";
    const g2 = c.createGain();
    g2.gain.value = 0.55;
    const g3 = c.createGain();
    g3.gain.value = 0.22;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 3;
    const gain = c.createGain();
    gain.gain.value = 0;
    o1.connect(filter);
    o2.connect(g2).connect(filter);
    o3.connect(g3).connect(filter);
    filter.connect(gain).connect(this.engineBus);
    o1.start();
    o2.start();
    o3.start();
    this.engine = { o1, o2, o3, filter, gain };

    for (let i = 0; i < 2; i++) {
      const o = c.createOscillator();
      o.type = "sawtooth";
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 1400;
      const g = c.createGain();
      g.gain.value = 0;
      const p = c.createStereoPanner();
      o.connect(f).connect(g).connect(p).connect(this.engineBus);
      o.start();
      this.rivals.push({ o, g, p });
    }

    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2300;
    bp.Q.value = 5;
    const sg = c.createGain();
    sg.gain.value = 0;
    src.connect(bp).connect(sg).connect(this.engineBus);
    src.start();
    this.skid = { g: sg, src };
  }

  stopEngine() {
    if (this.engine) {
      const { o1, o2, o3, gain } = this.engine;
      gain.gain.value = 0;
      o1.stop();
      o2.stop();
      o3.stop();
      gain.disconnect();
      this.engine = null;
    }
    this.rivals.forEach((r) => {
      r.o.stop();
      r.p.disconnect();
    });
    this.rivals = [];
    if (this.skid) {
      this.skid.src.stop();
      this.skid.g.disconnect();
      this.skid = null;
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
    if (this.engine && this.ctx) {
      const t = this.ctx.currentTime;
      const f = 62 + rpm * 250 + (boost ? 45 : 0);
      this.engine.o1.frequency.setTargetAtTime(f, t, 0.035);
      this.engine.o2.frequency.setTargetAtTime(f * 0.5, t, 0.035);
      this.engine.o3.frequency.setTargetAtTime(f * 2.02, t, 0.035);
      this.engine.filter.frequency.setTargetAtTime(500 + rpm * 2200 + throttle * 900, t, 0.05);
      this.engine.gain.gain.setTargetAtTime(0.035 + throttle * 0.04 + (boost ? 0.025 : 0), t, 0.06);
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

  setSkid(v: number) {
    if (this.skid && this.ctx) this.skid.g.gain.setTargetAtTime(clamp(v, 0, 1) * 0.09, this.ctx.currentTime, 0.05);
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

  private schedule() {
    const c = this.ctx;
    const style = this.musicStyle;
    if (!c || !style || !this.musicOn || !this.soundOn) return;
    const bpm = (style === "menu" ? 112 : style === "night" ? 122 : 138) * this.tempo;
    const dur = 60 / bpm / 4;
    if (this.nextNote < c.currentTime) this.nextNote = c.currentTime + 0.05;
    const prog =
      style === "race" ? [[48, 4], [45, 3], [41, 4], [43, 4]]
      : style === "night" ? [[45, 3], [41, 4], [48, 4], [43, 4]]
      : [[41, 4], [43, 4], [40, 3], [45, 3]];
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
      if (style !== "menu" || beat % 2 === 0)
        this.tone(midi(root + 24 + chord[arp[s % 8]]), dur * 0.9, "square", style === "menu" ? 0.022 : 0.018, when, undefined, bus);
      const melody = [12, -1, -1, 7, -1, 12, -1, 14, 16, -1, 14, -1, 12, -1, 7, -1];
      if (bar % 2 === 1 && melody[beat] >= 0)
        this.tone(midi(root + 24 + (melody[beat] === 16 ? 12 + third : melody[beat])), dur * 1.8, "sawtooth", 0.022, when, undefined, bus);
      if (style !== "menu") {
        if (beat % 4 === 0) this.tone(130, 0.11, "sine", 0.3, when, 42, bus);
        if (beat === 4 || beat === 12) this.burst(0.13, 0.11, "bandpass", 1900, 1500, when, 0.8, bus);
      } else if (beat === 0 || beat === 10) {
        this.tone(110, 0.14, "sine", 0.18, when, 45, bus);
      }
      if (beat % 4 === 2) this.burst(0.04, 0.05, "highpass", 8000, 7000, when, 1, bus);
      this.nextNote += dur;
      this.step++;
    }
  }
}

export const audio = new AudioEngine();
