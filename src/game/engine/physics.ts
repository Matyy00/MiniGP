import type { Team } from "../data/teams";
import type { Driver } from "../data/drivers";
import type { TrackModel } from "./trackModel";
import { clamp, damp, dampAngle, lerp, smoothstep, wrapAngle } from "../core/math";

export type ItemType = "turbo" | "triple" | "oil" | "tyre" | "homing" | "halo" | "sc" | "champagne";

export type Throwable = "tyre" | "homing" | "oil" | "champagne";
export interface Toss { item: Throwable; backward: boolean; elapsed: number }
export const TOSS_RELEASE = 0.25;
export const TOSS_DURATION = 0.63;
export const CAN_LIMIT = 10;
export const CAN_BONUS = 0.005;

export const OT_DURATION = 3.2;
export const OT_RECHARGE = 13;
/** Maksymalna liczba sekund OVERTAKE, które można naładować w jednym drifcie. */
export const DRIFT_OT_MAX = 4.2;
/** Progi naładowania driftu (w sekundach OVERTAKE) dla poziomów iskier 1/2/3. */
export const DRIFT_LEVEL_AT = [0, 0.85, 1.95, 3.2];
/** Minimalny czas OVERTAKE po czystym puszczeniu driftu (dla każdego driftu nagroda). */
export const DRIFT_MIN_OT = 0.75;
const CAR_RADIUS = 1.3;

export interface RacerInput {
  steer: number;
  throttle: number;
  brake: number;
  drift: boolean;
  driftPressed: boolean;
  otPressed: boolean;
  itemPressed: boolean;
  lookBack: boolean;
}

export const idleInput = (): RacerInput => ({
  steer: 0, throttle: 0, brake: 0, drift: false, driftPressed: false, otPressed: false, itemPressed: false, lookBack: false,
});

export type RaceEvent =
  | { type: "wall"; r: Racer; power: number; x: number; y: number; z: number }
  | { type: "bump"; a: Racer; b: Racer; power: number; x: number; y: number; z: number }
  | { type: "ot"; r: Racer; level?: number; seconds?: number; fromDrift?: boolean }
  | { type: "hop" | "land" | "driftStart" | "transfer" | "spin"; r: Racer }
  | { type: "driftLevel"; r: Racer; level: number };

export type Emit = (e: RaceEvent) => void;

export interface Stats {
  top: number;
  accel: number;
  turn: number;
  mass: number;
}

export function deriveStats(team: Team, driver: Driver, cls: number): Stats {
  const s = team.stats;
  return {
    top: [42, 49, 56][cls] * (1 + (s.speed - 3) * 0.022) * (driver.perk === "speed" ? 1.02 : 1),
    accel: [18, 21, 24][cls] * (1 + (s.accel - 3) * 0.085) * (driver.perk === "accel" ? 1.1 : 1),
    turn: 2.12 * (1 + (s.handling - 3) * 0.062) * (driver.perk === "grip" ? 1.06 : 1),
    mass: 1 + (s.weight - 3) * 0.2,
  };
}

export class Racer {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vz = 0;
  vf = 0;
  heading = 0;
  visualYaw = 0;
  hop = 0;
  hopV = 0;
  airborne = false;
  idx = 0;
  s = 0;
  lateral = 0;
  lapCount = -1;
  progress = 0;
  steer = 0;
  accel = 0;
  drift = { active: false, dir: 0, ot: 0, level: 0, pending: 0, wiggleTimer: 0, offTime: 0, holdTime: 0 };
  boost = { time: 0, power: 0 };
  ot = { charge: 0.35, active: 0, dur: OT_DURATION, power: 1 };
  spin = { time: 0, dur: 1, dir: 1 };
  invuln = 0;
  halo = 0;
  slow = 0;
  champagne = 0;
  stall = 0;
  slipstream = 0;
  wallCooldown = 0;
  bumpCooldown = 0;
  surface: "road" | "kerb" | "grass" | "gravel" = "road";
  canisters = 0;
  toss: Toss | null = null;
  item: ItemType | null = null;
  itemCount = 0;
  roll = 0;
  padCooldown = 0;
  finished = false;
  finishTime = 0;
  lapStart = 0;
  lastLap = 0;
  bestLap = 0;
  place = 1;
  readonly stats: Stats;

  constructor(public readonly id: number, public readonly team: Team, public readonly driver: Driver, public readonly isPlayer: boolean, cls: number) {
    this.stats = deriveStats(team, driver, cls);
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  get boosting() {
    return this.boost.time > 0 || this.ot.active > 0 || this.halo > 0;
  }

  get fuelBonus() {
    return this.canisters * CAN_BONUS;
  }

  spillFuel() {
    const lost = Math.ceil(this.canisters / 3);
    this.canisters -= lost;
    return lost;
  }

  place_at(track: TrackModel, s: number, lateral: number) {
    const p = track.pose(s, lateral);
    this.x = p.x;
    this.z = p.z;
    this.y = p.y;
    this.heading = p.heading;
    this.visualYaw = this.steer = this.hop = this.hopV = 0;
    this.airborne = false;
    this.resetDrift();
    this.s = ((s % track.length) + track.length) % track.length;
    this.idx = track.idx(this.s);
    this.lateral = lateral;
    this.vx = this.vz = this.vf = 0;
    this.progress = this.lapCount * track.length + this.s;
  }

  applyBoost(time: number, power: number) {
    this.boost.power = this.boost.time > 0 ? Math.max(power, this.boost.power) : power;
    this.boost.time = Math.max(this.boost.time, time);
    if (this.spin.time <= 0) {
      this.vx += Math.sin(this.heading) * 3.5 * power;
      this.vz += Math.cos(this.heading) * 3.5 * power;
    }
  }

  /** Extend the active burst without consuming the manual reserve. */
  startOvertake(seconds: number, power: number) {
    const had = this.ot.active > 0;
    this.ot.active = Math.min(7.5, this.ot.active + seconds);
    this.ot.dur = this.ot.active;
    this.ot.power = had ? Math.max(this.ot.power, power) : power;
  }

  resetDrift() {
    this.drift.active = false;
    this.drift.dir = 0;
    this.drift.pending = 0;
    this.drift.ot = 0;
    this.drift.level = 0;
    this.drift.wiggleTimer = 0;
    this.drift.offTime = 0;
    this.drift.holdTime = 0;
  }

  spinOut(emit: Emit) {
    if (this.halo > 0 || this.invuln > 0 || this.spin.time > 0 || this.finished) return false;
    this.spin.dur = this.driver.perk === "tough" ? 0.9 : 1.3;
    this.spin.time = this.spin.dur;
    this.spin.dir = Math.random() > 0.5 ? 1 : -1;
    this.resetDrift();
    this.boost.time = 0;
    this.ot.active = 0;
    this.vx *= 0.55;
    this.vz *= 0.55;
    emit({ type: "spin", r: this });
    return true;
  }
}

export function stepRacer(r: Racer, inp: RacerInput, track: TrackModel, dt: number, emit: Emit, canDrive: boolean, speedScale = 1) {
  const st = r.stats;
  const perk = r.driver.perk;
  const prevVf = r.vf;
  if (!canDrive) {
    r.steer = damp(r.steer, inp.steer, 12, dt);
    return;
  }

  r.boost.time = Math.max(0, r.boost.time - dt);
  r.invuln = Math.max(0, r.invuln - dt);
  r.halo = Math.max(0, r.halo - dt);
  r.slow = Math.max(0, r.slow - dt);
  r.champagne = Math.max(0, r.champagne - dt);
  r.stall = Math.max(0, r.stall - dt);
  r.wallCooldown = Math.max(0, r.wallCooldown - dt);
  r.bumpCooldown = Math.max(0, r.bumpCooldown - dt);
  r.padCooldown = Math.max(0, r.padCooldown - dt);
  if (r.spin.time > 0) {
    r.spin.time -= dt;
    if (r.spin.time <= 0) {
      r.spin.time = 0;
      r.invuln = 1.8;
    }
  }

  // ---------------- OVERTAKE (nitro)
  if (r.ot.active > 0) {
    r.ot.active = Math.max(0, r.ot.active - dt);
    if (r.ot.active <= 0) r.ot.power = 1;
  } else {
    // zasobnik ręcznego OVERTAKE (Shift / X) ładuje się, gdy OT nie jest używany
    const rate = (perk === "ot" ? 1.25 : 1) * (r.drift.active ? 1.45 : 1) * (r.slipstream > 0.6 ? 2.2 : 1);
    r.ot.charge = Math.min(1, r.ot.charge + (dt / OT_RECHARGE) * rate);
  }
  const spinning = r.spin.time > 0;
  if (inp.otPressed && !spinning && r.ot.charge >= 0.999 && r.ot.active <= 0) {
    r.ot.charge = 0;
    r.startOvertake(OT_DURATION, 1.05);
    r.vx += Math.sin(r.heading) * 4;
    r.vz += Math.cos(r.heading) * 4;
    emit({ type: "ot", r, level: 2, seconds: OT_DURATION });
  }

  const steerIn = spinning ? 0 : clamp(inp.steer, -1, 1);
  const wheelspin = smoothstep(0, 1.72, r.stall);
  const throttle = spinning ? 0 : inp.throttle * (1 - 0.84 * wheelspin);
  const brake = spinning ? 0 : inp.brake;
  const d = r.drift;
  r.steer = damp(r.steer, steerIn, d.active ? 16 : 13, dt);

  // ---------------- nawierzchnia
  const hw = track.halfWidth;
  const al = Math.abs(r.lateral);
  const kerbHere = al > hw - 0.4 && al < hw + 1.75 && !!(r.lateral > 0 ? track.kerbR[r.idx] : track.kerbL[r.idx]);
  const off = !kerbHere && al > hw + 0.4;
  const gravel = off && track.gravel[r.idx] !== 0 && Math.sign(r.lateral) === track.gravel[r.idx];
  r.surface = kerbHere ? "kerb" : gravel ? "gravel" : off ? "grass" : "road";

  const fx = Math.sin(r.heading);
  const fz = Math.cos(r.heading);
  const speed = r.speed;
  const forward = r.vx * fx + r.vz * fz;
  let va = speed > 1 && forward > 0 ? Math.atan2(r.vx, r.vz) : r.heading;
  // Preserve momentum when changing slip angle, including the frame of the release.
  let vf = d.active ? speed : forward;
  if (!d.active && forward > 0) vf = lerp(speed, forward, Math.min(1, 20 * dt));
  const kick = updateDrift(r, inp, track, dt, emit, steerIn, vf, off);
  vf += kick;

  const boosting = r.boosting;
  let max = st.top * speedScale * (1 + r.fuelBonus);
  if (r.slipstream > 0.8) max *= perk === "slip" ? 1.09 : 1.06;
  if (r.ot.active > 0) max *= 1 + 0.24 * r.ot.power;
  if (r.boost.time > 0) max *= 1 + 0.24 * r.boost.power;
  if (r.halo > 0) max *= 1.13;
  if (r.slow > 0) max *= 0.66;
  if (off && !boosting) max *= gravel ? 0.46 : 0.62;
  else if (kerbHere) max *= 0.985;
  let driftOnStraight = 0;
  if (d.active) {
    const curvature = Math.abs(track.curv[track.idx(r.s + speed * 0.16)]);
    max *= 0.99 - smoothstep(0.032, 0.07, curvature) * 0.26;
    // Drift kosztuje prędkość: im dłużej go trzymasz i im prostszy jest łuk,
    // tym większa strata. Na prostej drift jest więc czystą stratą czasu.
    driftOnStraight = 1 - smoothstep(0.006, 0.05, curvature);
    const scrub = 0.05 + 0.06 * (d.ot / DRIFT_OT_MAX) + 0.11 * driftOnStraight;
    max *= 1 - Math.min(0.24, scrub);
  }

  const slope = ((track.height(r.s + 3) - track.height(r.s - 3)) / 6) * (fx * track.tx[r.idx] + fz * track.tz[r.idx]);
  const acc = st.accel * (r.ot.active > 0 ? 1.85 : r.boost.time > 0 ? 1.6 : r.halo > 0 ? 1.3 : 1);
  if (throttle > 0 && vf < max) {
    const ratio = clamp(vf / max, 0, 1);
    vf = Math.min(max, vf + acc * throttle * (1 - 0.62 * ratio * ratio) * dt);
  }
  if (boosting && vf < max && !spinning) vf = Math.min(max, vf + st.accel * (r.ot.active > 0 ? 1.5 : 1) * (1 - brake) * dt);
  if (brake > 0) {
    if (vf > 0.5) vf -= 36 * brake * dt;
    else vf = Math.max(-13, vf - st.accel * 0.55 * brake * dt);
  }
  if (d.active) vf -= (2.1 + 2.7 * driftOnStraight + 1.1 * (d.ot / DRIFT_OT_MAX)) * dt;
  if (throttle <= 0 && brake <= 0 && !boosting) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (4 + Math.abs(vf) * 0.1) * dt);
  if (vf > max) vf = Math.max(max, vf - ((vf - max) * (boosting ? 1.4 : 2.3) + 3) * dt);
  // A nudge from the next row shouldn't turn a mistimed launch into a boost.
  if (wheelspin > 0) vf = Math.min(vf, st.top * (1 - 0.935 * wheelspin));
  vf -= slope * 14 * dt;
  if (spinning) vf *= Math.exp(-1.5 * dt);

  if (d.active) {
    va -= driftTurn(r, track, va, vf) * dt;
    r.heading = va;
  } else {
    const yaw = r.steer * st.turn * smoothstep(0.3, 11, Math.abs(vf)) * (1 - 0.2 * clamp(Math.abs(vf) / st.top, 0, 1.2));
    if (!spinning) r.heading -= yaw * dt * (vf < 0 ? -1 : 1);
    va = vf < 0 ? r.heading : dampAngle(va, r.heading, 11.5, dt);
  }
  const slip = -d.dir * (0.36 + 0.1 * r.steer * d.dir) * smoothstep(6, 21, vf);
  r.visualYaw = damp(r.visualYaw, d.active ? slip : 0, d.active ? 11 : 14, dt);
  r.vx = Math.sin(va) * vf;
  r.vz = Math.cos(va) * vf;
  r.vf = vf * Math.cos(va - r.heading);
  r.x += r.vx * dt;
  r.z += r.vz * dt;
  updateProgress(r, track);
  collideWalls(r, track, dt, emit);
  r.y = track.height(r.s) + r.hop;
  r.accel = damp(r.accel, (r.vf - prevVf) / Math.max(dt, 1e-3), 8, dt);
}

function updateDrift(r: Racer, inp: RacerInput, track: TrackModel, dt: number, emit: Emit, steer: number, speed: number, off: boolean) {
  const d = r.drift;
  if (!d.active && !r.airborne && !inp.driftPressed) return 0;
  const curve = track.curv[track.idx(r.s + Math.max(4, speed * 0.22))];
  if (inp.driftPressed && !d.active && speed > 11 && !r.spin.time && !r.slow && !r.airborne) {
    r.hopV = 4.4;
    r.hop = 0.05;
    r.airborne = true;
    emit({ type: "hop", r });
    d.active = true;
    d.dir = Math.abs(steer) > 0.15 ? Math.sign(steer) : Math.abs(curve) > 0.004 ? Math.sign(curve) : 0;
    emit({ type: "driftStart", r });
  }
  if (r.airborne) {
    r.hopV -= 28 * dt;
    r.hop += r.hopV * dt;
    if (r.hop <= 0) {
      r.hop = 0;
      r.airborne = false;
      emit({ type: "land", r });
    }
  }
  if (!d.active) return 0;
  d.holdTime += dt;
  d.offTime = off && !r.boosting ? d.offTime + dt : 0;
  if (r.spin.time > 0 || d.offTime > 0.45 || speed < 7 || r.slow > 0) {
    r.resetDrift();
    return 0;
  }
  if (!inp.drift) {
    const seconds = clamp(d.ot, DRIFT_MIN_OT, DRIFT_OT_MAX);
    const level = Math.max(1, d.level);
    const kick = 4 + d.ot * 1.6;
    r.startOvertake(seconds, clamp(0.62 + d.ot * 0.15, 0.68, 1.28));
    r.resetDrift();
    emit({ type: "ot", r, level, seconds, fromDrift: true });
    return kick;
  }

  // A tap opens the line. Sustained countersteer transfers the rear axle,
  // sooner if the road is already bending the other way. No new hop or OT.
  if (!d.dir && Math.abs(steer) > 0.2) d.dir = Math.sign(steer);
  const chicane = curve * d.dir < -0.005;
  const opposing = steer * d.dir < (chicane ? -0.23 : -0.48);
  d.pending = opposing ? d.pending + dt : 0;
  d.wiggleTimer = Math.max(0, d.wiggleTimer - dt);
  if (d.pending >= (chicane ? 0.07 : 0.15)) {
    d.dir = -d.dir;
    d.pending = 0;
    d.wiggleTimer = 0.32;
    emit({ type: "transfer", r });
  }
  // Ładowanie OVERTAKE zależy od tego, jak bardzo droga faktycznie skręca —
  // drift na prostej prawie nic nie daje.
  const bendAmt = smoothstep(0.008, 0.05, Math.abs(curve));
  const rate = (0.95 + Math.max(0, r.steer * d.dir) * 0.75 + (d.wiggleTimer > 0 ? 0.5 : 0))
    * (r.driver.perk === "drift" ? 1.28 : 1) * (0.2 + 0.8 * bendAmt);
  d.ot = Math.min(DRIFT_OT_MAX, d.ot + dt * rate * smoothstep(8, 22, speed) * (off ? 0.45 : 1));
  const level = d.ot >= DRIFT_LEVEL_AT[3] ? 3 : d.ot >= DRIFT_LEVEL_AT[2] ? 2 : d.ot >= DRIFT_LEVEL_AT[1] ? 1 : 0;
  if (level > d.level) {
    d.level = level;
    emit({ type: "driftLevel", r, level });
  }
  return 0;
}

/** Blend driver input with a bounded correction towards a point on the current
 * lane. Increase the correction at the edges, never snap position to the road. */
function driftTurn(r: Racer, track: TrackModel, va: number, speed: number) {
  const d = r.drift;
  if (!d.dir) return 0;
  const look = clamp(4 + speed * 0.28, 9, 21);
  const edge = smoothstep(0.45, 0.94, Math.abs(r.lateral) / track.halfWidth);
  const aim = track.pose(r.s + look, r.lateral * (0.78 - edge * 0.54));
  const dx = aim.x - r.x, dz = aim.z - r.z;
  const chord = Math.max(5, Math.hypot(dx, dz));
  const limit = r.stats.turn * 1.72;
  const guide = clamp(2 * speed * Math.sin(va - Math.atan2(dx, dz)) / chord, -limit, limit);
  const bend = track.curv[track.idx(r.s + look * 0.55)] * speed;
  const intoCorner = smoothstep(0, 1.85, bend * d.dir);
  const correction = 0.36 + 0.18 * intoCorner + 0.29 * edge;
  const stick = d.pending > 0 ? r.steer * 0.45 : r.steer;
  const intent = 0.14 * d.dir * (1 - Math.abs(stick)) + (0.82 + 0.45 * intoCorner) * stick;
  const yaw = lerp(intent * r.stats.turn, guide, correction);
  return clamp(yaw, -limit, limit) * smoothstep(4, 14, speed);
}

export function computeSteer(r: Racer, targetVa: number, gain = 2.6) {
  return clamp(-wrapAngle(targetVa - r.heading) * gain, -1, 1);
}

export function updateProgress(r: Racer, track: TrackModel) {
  const loc = track.locate(r.x, r.z, r.idx);
  const L = track.length;
  const ds = loc.s - r.s;
  if (ds < -L / 2) r.lapCount++;
  else if (ds > L / 2) r.lapCount--;
  r.idx = loc.i;
  r.s = loc.s;
  r.lateral = loc.lateral;
  r.progress = r.lapCount * L + r.s;
}

function collideWalls(r: Racer, track: TrackModel, dt: number, emit: Emit) {
  const right = track.barR[r.idx] - CAR_RADIUS;
  const left = track.barL[r.idx] - CAR_RADIUS;
  if (r.lateral <= right && r.lateral >= -left) return;
  const side = r.lateral > 0 ? 1 : -1;
  const lim = side > 0 ? right : left;
  const nx = track.rx[r.idx] * side;
  const nz = track.rz[r.idx] * side;
  const pen = Math.abs(r.lateral) - lim;
  r.x -= nx * pen;
  r.z -= nz * pen;
  r.lateral = side * lim;
  const vn = r.vx * nx + r.vz * nz;
  // banda "prowadzi": nos płynnie ustawia się w kierunku jazdy po torze
  const diff = wrapAngle(Math.atan2(track.tx[r.idx], track.tz[r.idx]) - r.heading);
  const rate = (2.4 + clamp(vn * 0.3, 0, 5)) * dt;
  r.heading += clamp(diff, -rate, rate);
  if (vn > 0) {
    r.vx -= nx * vn * 1.4;
    r.vz -= nz * vn * 1.4;
    const loss = 1 - clamp(vn / 70, 0.004, 0.3);
    r.vx *= loss;
    r.vz *= loss;
  }
  r.vf = r.vx * Math.sin(r.heading) + r.vz * Math.cos(r.heading);
  if (vn > 2.5 && r.wallCooldown <= 0) {
    r.wallCooldown = 0.22;
    emit({ type: "wall", r, power: vn, x: r.x + nx * 1.3, y: r.y + 0.6, z: r.z + nz * 1.3 });
  }
  if (vn > 6) {
    // mocne uderzenie w bandę przerywa drift bez premii OVERTAKE
    r.resetDrift();
  }
}

/** Kolizje bolid-bolid: każdy samochód to dwa okręgi; cięższy przepycha lżejszego. */
export function collideRacers(list: Racer[], emit: Emit) {
  const circles = list.map((r) => {
    const h = r.heading + r.visualYaw;
    const s = Math.sin(h);
    const c = Math.cos(h);
    return [
      [r.x + s * 1.2, r.z + c * 1.2],
      [r.x - s * 1.05, r.z - c * 1.05],
    ];
  });
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (Math.abs(a.y - b.y) > 2.2 || (a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 36) continue;
      let pen = 0;
      let nx = 0;
      let nz = 0;
      let px = 0;
      let pz = 0;
      for (const ca of circles[i])
        for (const cb of circles[j]) {
          const dx = ca[0] - cb[0];
          const dz = ca[1] - cb[1];
          const dist = Math.hypot(dx, dz) || 0.001;
          if (2.36 - dist > pen) {
            pen = 2.36 - dist;
            nx = dx / dist;
            nz = dz / dist;
            px = (ca[0] + cb[0]) / 2;
            pz = (ca[1] + cb[1]) / 2;
          }
        }
      if (pen <= 0) continue;
      const weight = (r: Racer) => r.stats.mass * (r.halo > 0 ? 4 : 1) * (r.ot.active > 0 || r.boost.time > 0 ? 1.7 : 1);
      const ma = weight(a);
      const mb = weight(b);
      const wa = mb / (ma + mb);
      const wb = ma / (ma + mb);
      a.x += nx * pen * wa;
      a.z += nz * pen * wa;
      b.x -= nx * pen * wb;
      b.z -= nz * pen * wb;
      const vrel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (vrel < 0) {
        const J = (-1.55 * vrel) / (1 / ma + 1 / mb);
        a.vx += (nx * J) / ma;
        a.vz += (nz * J) / ma;
        b.vx -= (nx * J) / mb;
        b.vz -= (nz * J) / mb;
      }
      // lekkie otarcia tylko rozsuwają; "boing" dopiero przy wyraźnym uderzeniu lub z OT / Halo
      const special = a.halo > 0 || b.halo > 0 || (a.ot.active > 0) !== (b.ot.active > 0);
      if ((vrel < -2.2 || (special && vrel < -0.5)) && a.bumpCooldown <= 0 && b.bumpCooldown <= 0) {
        a.bumpCooldown = b.bumpCooldown = 0.55;
        // sprężyste "boing" jak w kart racerach
        const kick = 3.8;
        a.vx += nx * kick * wa;
        a.vz += nz * kick * wa;
        b.vx -= nx * kick * wb;
        b.vz -= nz * kick * wb;
        if (a.halo > 0 && b.halo <= 0) b.spinOut(emit);
        else if (b.halo > 0 && a.halo <= 0) a.spinOut(emit);
        else {
          if (a.ot.active > 0 && b.ot.active <= 0) { b.vx -= nx * 5; b.vz -= nz * 5; }
          if (b.ot.active > 0 && a.ot.active <= 0) { a.vx += nx * 5; a.vz += nz * 5; }
        }
        emit({ type: "bump", a, b, power: Math.abs(vrel) + 3, x: px, y: a.y + 0.7, z: pz });
      }
      a.vf = a.vx * Math.sin(a.heading) + a.vz * Math.cos(a.heading);
      b.vf = b.vx * Math.sin(b.heading) + b.vz * Math.cos(b.heading);
    }
}

export function updateSlipstream(list: Racer[], dt: number) {
  for (const r of list) {
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    const found =
      r.vf > 22 &&
      list.some((o) => {
        if (o === r || Math.abs(o.y - r.y) > 2) return false;
        const dx = o.x - r.x;
        const dz = o.z - r.z;
        const along = dx * fx + dz * fz;
        return along > 3.5 && along < 22 && Math.abs(dx * -fz + dz * fx) < 2.4;
      });
    r.slipstream = found ? Math.min(1.5, r.slipstream + dt) : Math.max(0, r.slipstream - dt * 2.5);
  }
}
