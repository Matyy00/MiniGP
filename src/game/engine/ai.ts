import { computeSteer, idleInput, type Racer, type RacerInput } from "./physics";
import type { TrackModel } from "./trackModel";
import { clamp, damp, mod } from "../core/math";

export interface Hazard {
  s: number;
  lateral: number;
}

export class AIDriver {
  private latOffset = (Math.random() - 0.5) * 4;
  private offsetTimer = 2 + Math.random() * 4;
  private itemTimer = 0;
  private stuck = 0;
  private smoothLat = 0;

  constructor(readonly skill: number) {}

  update(r: Racer, track: TrackModel, racers: Racer[], hazards: Hazard[], dt: number): RacerInput {
    const inp = idleInput();
    const n = track.n;
    const speed = r.speed;

    this.offsetTimer -= dt;
    if (this.offsetTimer <= 0) {
      this.offsetTimer = 3 + Math.random() * 4;
      this.latOffset = (Math.random() - 0.5) * (track.halfWidth * 0.45);
    }

    // Cel na linii wyścigowej (w poślizgu patrzymy trochę bliżej, żeby nie wyrzucało na zewnątrz łuku)
    const look = (r.drift.active ? 7 : 10) + speed * (r.drift.active ? 0.23 : 0.32);
    const j = track.idx(r.s + look);
    const widthLimit = Math.max(2.5, Math.min(track.halfWidth - 1.8, Math.min(track.barL[j], track.barR[j]) - 2.6));
    let lat = track.racing[j] * 0.62 + this.latOffset * (Math.abs(track.curv[j]) > 0.012 ? 0.4 : 1);
    if (r.champagne > 0) lat += Math.sin(r.champagne * 4 + r.id) * 2.3;

    // unikanie rywali i oleju
    for (const o of racers) {
      if (o === r) continue;
      let ahead = mod(o.s - r.s, track.length);
      if (ahead > track.length / 2) ahead -= track.length;
      if (ahead > 3 && ahead < 18 && Math.abs(o.lateral - lat) < 3.2 && o.vf < r.vf + 4) {
        lat = o.lateral + (o.lateral > 0 ? -3.8 : 3.8);
      } else if (Math.abs(ahead) <= 3.5 && Math.abs(o.lateral - r.lateral) < 4.2) {
        const away = Math.sign(r.lateral - o.lateral) || (r.id % 2 ? 1 : -1);
        lat = o.lateral + away * 3.8;
      }
    }
    for (const h of hazards) {
      const ahead = mod(h.s - r.s, track.length);
      if (ahead > 2 && ahead < 24 && Math.abs(h.lateral - lat) < 2.6 && this.skill > 0.9) lat = h.lateral + (h.lateral > 0 ? -3.6 : 3.6);
    }
    lat = clamp(lat, -widthLimit, widthLimit);
    if (this.smoothLat === 0 && Math.abs(r.lateral) < 1) this.smoothLat = lat;
    // jeśli bolid jest mocno poza drogą, szybciej wróć do środka
    this.smoothLat = damp(this.smoothLat, lat, r.surface === "grass" || r.surface === "gravel" ? 4 : 3, dt);

    const target = track.pose(r.s + look, this.smoothLat);
    const desiredVa = Math.atan2(target.x - r.x, target.z - r.z);

    // Planowanie prędkości: przyspieszenie dośrodkowe v = sqrt(aLat * R) = sqrt(aLat / c)
    const aLatMax = 39.8 * (0.85 + this.skill * 0.18);
    let vmax = r.stats.top * 1.5;
    const brakeDecel = 23.2; // hamuje odrobinę później niż wcześniej
    const horizon = speed * speed / (2 * brakeDecel) + 28;
    for (let d = 0; d < horizon; d += 4) {
      const c = Math.abs(track.curv[mod(r.idx + Math.round(d / track.ds), n)]);
      if (c < 1 / 320) continue;
      const vc = Math.sqrt(aLatMax / c);
      vmax = Math.min(vmax, Math.sqrt(vc * vc + 2 * brakeDecel * d));
    }

    inp.throttle = speed < vmax ? 1 : 0;
    inp.brake = speed > vmax + 3.5 ? 0.9 : 0;
    inp.steer = computeSteer(r, desiredVa, r.drift.active ? 1.9 : 2.9);

    const curvAt = (dist: number) => track.curv[mod(r.idx + Math.round(dist / track.ds), n)];
    if (!r.drift.active) {
      const c1 = curvAt(14);
      const decentSpot = Math.abs(r.lateral) < track.halfWidth - 1.2;
      if (Math.abs(c1) > 0.011 && decentSpot && speed > 23 && !r.spin.time && !r.slow && Math.random() < dt * 4.6 * this.skill) {
        inp.drift = true;
        inp.driftPressed = true;
        inp.steer = Math.sign(c1) * Math.max(0.25, Math.abs(inp.steer));
        inp.throttle = 1;
        inp.brake = 0;
      }
    } else {
      // Hold through both halves of a chicane and release on the straight.
      let curve = 0;
      for (let d = 4; d <= 32; d += 7) curve = Math.max(curve, Math.abs(curvAt(d)));
      inp.drift = speed > 14 && (r.drift.holdTime < 0.55 || curve > 0.006);
      inp.throttle = 1;
      inp.brake = 0;
    }

    // OVERTAKE z zapasu na prostych (pełen pasek OT)
    if (r.ot.charge >= 1 && !r.drift.active && r.ot.active <= 0 && Math.random() < dt * 0.9) {
      let straight = true;
      for (let d = 0; d < 85; d += 10) if (Math.abs(curvAt(d)) > 1 / 140) straight = false;
      if (straight) inp.otPressed = true;
    }

    // przedmioty
    if (r.item && r.roll <= 0) {
      this.itemTimer += dt;
      const someoneAhead = racers.some((o) => o !== r && o.progress - r.progress > 4 && o.progress - r.progress < 45 && Math.abs(o.lateral - r.lateral) < 4);
      const someoneBehind = racers.some((o) => o !== r && r.progress - o.progress > 2 && r.progress - o.progress < 25);
      const wait = 1.5 + (r.id % 4) * 0.8;
      let use = false;
      if (r.item === "tyre") use = (someoneAhead && this.itemTimer > 1) || this.itemTimer > 9;
      else if (r.item === "oil") use = (someoneBehind && this.itemTimer > 1) || this.itemTimer > 8;
      else use = this.itemTimer > wait;
      if (use) {
        inp.itemPressed = true;
        this.itemTimer = 0;
      }
    } else this.itemTimer = 0;

    // ratunek, gdy utknie
    if (speed < 4 && r.spin.time <= 0) this.stuck += dt;
    else this.stuck = 0;
    if (this.stuck > 1.6) {
      inp.throttle = 0;
      inp.brake = 1;
      inp.steer = -inp.steer;
      if (this.stuck > 3.4) {
        r.place_at(track, r.s, track.racing[r.idx] * 0.5);
        this.stuck = 0;
      }
    }
    return inp;
  }
}
