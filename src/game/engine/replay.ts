import type { TrackDef } from "../data/tracks";
import type { Celebration } from "./celebrate";

/** Jedna klatka nagrania = 5 liczb na zawodnika: x, y, z, kierunek, pozycja. */
export const FRAME_STRIDE = 5;

export interface ReplayCar {
  teamId: string;
  driverId: string;
  code: string;
  color: string;
  isPlayer: boolean;
}

export type ClipKind = "start" | "overtake" | "drift" | "crash" | "finish";

export interface ReplayClip {
  kind: ClipKind;
  from: number;
  to: number;
  focus: number;
  title: string;
  sub: string;
}

export interface ReplayData {
  trackId: string;
  cars: ReplayCar[];
  rate: number;
  duration: number;
  frames: Float32Array;
  clips: ReplayClip[];
  celebration: Celebration;
}

export interface RecorderCar {
  x: number;
  y: number;
  z: number;
  heading: number;
  place: number;
}

/**
 * Zapisuje przebieg wyścigu (10 razy na sekundę) i wybiera z niego najciekawsze
 * momenty: start, wyprzedzenia, drifty, kolizje i metę. Z tego powstaje skrót,
 * który odtwarza się po wynikach.
 */
export class ReplayRecorder {
  readonly rate = 10;
  private rows: number[] = [];
  private clock = -1;
  private last = 0;
  private marks: { kind: ClipKind; t: number; focus: number; note: string }[] = [];
  finishedAt = -1;

  get frames() {
    return this.rows.length;
  }

  sample(t: number, cars: RecorderCar[]) {
    if (this.clock >= 0 && t - this.clock < 1 / this.rate - 1e-6) return;
    this.clock = t;
    this.last = t;
    for (const c of cars) this.rows.push(c.x, c.y, c.z, c.heading, c.place);
  }

  mark(kind: ClipKind, t: number, focus: number, note = "") {
    if (this.marks.some((m) => m.kind === kind && Math.abs(m.t - t) < 2.6)) return;
    this.marks.push({ kind, t, focus, note });
  }

  finish(t: number) {
    if (this.finishedAt < 0) this.finishedAt = t;
  }

  build(trackId: string, cars: ReplayCar[], celebration: Celebration): ReplayData {
    const perFrame = cars.length * FRAME_STRIDE;
    const count = Math.floor(this.rows.length / perFrame);
    const frames = new Float32Array(count * perFrame);
    frames.set(this.rows.slice(0, frames.length));
    const duration = Math.max(this.last, count / this.rate);
    const data: ReplayData = { trackId, cars, rate: this.rate, duration, frames, clips: [], celebration };
    if (count < 8) return data;

    const placeAt = (f: number, car: number) => frames[(f * cars.length + car) * FRAME_STRIDE + 4];
    const player = Math.max(0, cars.findIndex((c) => c.isPlayer));
    const clips: ReplayClip[] = [];
    const add = (clip: ReplayClip) => {
      const from = Math.max(0.2, clip.from);
      const to = Math.min(duration - 0.15, clip.to);
      if (to - from < 1.5) return;
      for (const c of clips) {
        if (Math.min(c.to, to) - Math.max(c.from, from) > -0.5) return;
      }
      clips.push({ ...clip, from, to });
    };

    // start — pierwsze metry i pierwsze zakręty
    add({
      kind: "start", from: 0.5, to: Math.min(6.2, duration * 0.5), focus: player,
      title: "START WYŚCIGU", sub: "Światła gasną i cała stawka rusza",
    });

    // meta + feta (dodawana przed akcjami, żeby nigdy nie wypadła)
    if (this.finishedAt > 0) {
      let winner = 0;
      for (let c = 0; c < cars.length; c++) if (placeAt(count - 1, c) === 1) winner = c;
      add({
        kind: "finish", from: this.finishedAt - 2.4, to: duration, focus: winner,
        title: "META", sub: `${cars[winner].code} wygrywa wyścig`,
      });
    }

    // wyprzedzenia: szukamy największych skoków pozycji
    const jumps: { f: number; car: number; gain: number; place: number }[] = [];
    for (let f = 2; f < count - 2; f++) {
      for (let c = 0; c < cars.length; c++) {
        const prev = placeAt(f - 1, c);
        const now = placeAt(f, c);
        if (prev > now && now <= 6) jumps.push({ f, car: c, gain: prev - now, place: now });
      }
    }
    jumps.sort((a, b) => b.gain - a.gain || (a.car === player ? -1 : 1));
    const taken: number[] = [];
    for (const j of jumps) {
      if (clips.filter((c) => c.kind === "overtake").length >= 2) break;
      const t = j.f / this.rate;
      if (taken.some((u) => Math.abs(u - t) < 8)) continue;
      taken.push(t);
      const code = cars[j.car].code;
      add({
        kind: "overtake", from: t - 2.1, to: t + 2.5, focus: j.car,
        title: j.car === player ? "TWOJE WYPRZEDZENIE" : "WYPRZEDZENIE",
        sub: `${code} wskakuje na P${j.place}`,
      });
    }

    // drift / kolizja / inne smaczki zgłoszone w trakcie wyścigu
    for (const m of this.marks) {
      if (clips.length >= 6) break;
      const code = cars[m.focus]?.code ?? "";
      const title = m.kind === "crash" ? "KOLIZJA" : m.kind === "drift" ? "DRIFT" : "AKCJA";
      add({
        kind: m.kind, from: m.t - 1.4, to: m.t + 2.1, focus: m.focus,
        title, sub: m.note || code,
      });
    }

    clips.sort((a, b) => a.from - b.from);
    let budget = 46;
    data.clips = clips.filter((c) => {
      const len = c.to - c.from;
      if (len > budget) return false;
      budget -= len;
      return true;
    });
    return data;
  }
}

/** Mapuje czas skrótu (sklejone klipy) na klip i czas nagrania. */
export function clipAt(data: ReplayData, timeline: number) {
  if (data.clips.length === 0) {
    const clip: ReplayClip = {
      kind: "finish", from: 0, to: Math.max(1, data.duration), focus: 0,
      title: "POWTÓRKA", sub: "",
    };
    return { clip, index: 0, local: timeline, dataTime: timeline };
  }
  let acc = 0;
  for (let i = 0; i < data.clips.length; i++) {
    const c = data.clips[i];
    const len = Math.max(0.1, c.to - c.from);
    if (timeline < acc + len) return { clip: c, index: i, local: timeline - acc, dataTime: c.from + (timeline - acc) };
    acc += len;
  }
  const c = data.clips[data.clips.length - 1];
  return { clip: c, index: data.clips.length - 1, local: c.to - c.from, dataTime: c.to };
}

export function totalLength(data: ReplayData) {
  return data.clips.reduce((sum, c) => sum + (c.to - c.from), 0);
}

export function trackLabel(def: TrackDef) {
  return def.name;
}
