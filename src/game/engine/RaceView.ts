import * as THREE from "three";
import { audio } from "../core/audio";
import { input, type DriveInput } from "../core/input";
import { clamp, damp, dampAngle, mod, smoothstep, wrapAngle } from "../core/math";
import { DRIVERS, driverById } from "../data/drivers";
import { TEAMS, teamById } from "../data/teams";
import { trackById } from "../data/tracks";
import { AIDriver } from "./ai";
import { CarModel } from "./carModel";
import { softDotTexture } from "./textures";
import { ItemSystem, type ItemNotice } from "./items";
import { FIRST_LIGHT, GRID_SIZE, gridSlot, LAST_LIGHT, launchTiming, LIGHT_INTERVAL } from "./launch";
import { celebrationOf, Fireworks } from "./celebrate";
import { disposeScene } from "./paddock";
import { ParticleSystem, SkidMarks } from "./particles";
import {
  collideRacers, DRIFT_OT_MAX, idleInput, Racer, stepRacer, updateProgress, updateSlipstream,
  type ItemType, type RaceEvent, type RacerInput,
} from "./physics";
import { defaultPost, type PostParams } from "./postfx";
import { ReplayRecorder, type ReplayData } from "./replay";
import { buildScenery, type Scenery } from "./scenery";
import { TrackModel } from "./trackModel";
import { buildTrackVisual, type TrackVisual } from "./trackScene";
import type { GameView } from "./view";

export interface RaceConfig {
  trackId: string;
  teamId: string;
  driverId: string;
  cls: number;
  laps: number;
  items: boolean;
  attract?: boolean;
}

export type Phase = "intro" | "countdown" | "racing" | "finished";
export type Tone = "info" | "good" | "bad" | "gold";

export interface Standing {
  id: number;
  code: string;
  color: string;
  gap: string;
  isPlayer: boolean;
}

export interface HudState {
  phase: Phase;
  lights: number;
  gasHeld: number;
  place: number;
  total: number;
  lap: number;
  laps: number;
  time: number;
  lapTime: number;
  bestLap: number;
  lastLap: number;
  speed: number;
  gear: number;
  ot: number;
  otMode: "reserve" | "drift" | "active";
  otActive: boolean;
  item: ItemType | null;
  itemCount: number;
  canisters: number;
  lost: number;
  rolling: boolean;
  drift: number;
  driftDir: number;
  driftCharge: number;
  slipstream: boolean;
  wrongWay: boolean;
  champagne: number;
  halo: boolean;
  slowed: boolean;
  message: { id: number; text: string; tone: Tone } | null;
  standings: Standing[];
}

export interface RaceResult {
  place: number;
  driverId: string;
  teamId: string;
  isPlayer: boolean;
  time: number;
  best: number;
}

const ITEM_NAMES: Record<ItemType, string> = {
  turbo: "Turbo", triple: "Potrójne turbo", oil: "Olej", tyre: "Opona", homing: "Czerwona opona",
  halo: "Halo", sc: "Safety Car", champagne: "Szampan",
};

interface Entry {
  r: Racer;
  car: CarModel;
  ai: AIDriver | null;
  reached: number;
  lastInput: RacerInput;
  fxTimer: number;
}

export class RaceView implements GameView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.4, 3000);
  readonly model: TrackModel;
  private visual: TrackVisual;
  private scenery: Scenery;
  private entries: Entry[] = [];
  private player: Entry;
  private items: ItemSystem;
  private smoke = new ParticleSystem(900, false);
  private sparks = new ParticleSystem(900, true);
  private skids = new SkidMarks();
  private sun: THREE.DirectionalLight;
  private flare!: THREE.Sprite;
  private sunDirV = new THREE.Vector3(0.45, 0.75, 0.35);
  private post = defaultPost();
  private phase: Phase = "intro";
  private phaseTime = 0;
  private raceTime = 0;
  private time = 0;
  private lights = 0;
  private goAt = 0;
  private throttleSince: number | null = null;
  private camYaw = 0;
  private camY = 0;
  private camMode = 0;
  private shake = 0;
  private boostZoom = 0;
  private tailLift = 0;
  private camBack = false;
  private hudTimer = 0;
  private loss = { amount: 0, until: 0 };
  private wrongTimer = 0;
  private kerbTimer = 0;
  private msg: HudState["message"] = null;
  private msgId = 0;
  private gear = 1;
  private flash = 0;
  private finishSent = false;
  private rec = new ReplayRecorder();
  private fireworks: Fireworks | null = null;
  private celebrating = false;
  private cheer = 0;
  replay: ReplayData | null = null;
  private shot = { index: 0, time: 0, target: 0, pos: new THREE.Vector3() };
  private racers: Racer[] = [];
  private mapPath: { path: Path2D; scale: number; ox: number; oz: number; size: number } | null = null;
  private tmp = new THREE.Vector3();

  paused = false;
  onHud: ((h: HudState) => void) | null = null;
  onFinish: ((r: RaceResult[]) => void) | null = null;
  minimap: HTMLCanvasElement | null = null;

  constructor(readonly config: RaceConfig, env: THREE.Texture, detail = 1) {
    const def = trackById(config.trackId);
    const th = def.theme;
    this.model = new TrackModel(def);
    this.visual = buildTrackVisual(this.model);
    this.scenery = buildScenery(this.model, this.visual.groundHeight, detail);
    this.scene.fog = new THREE.Fog(th.fog[0], th.fog[1] * 0.48, th.fog[2] * 0.63);
    this.scene.environment = env;
    // mocniejszy probe = wyraźniejsze odbicia w lakierze i na asfalcie
    this.scene.environmentIntensity = th.night ? 0.7 : 0.52;

    // mgła wolumetryczna + rozpraszanie słońca w post-processingu
    this.post.atmo = th.night ? 0.72 : 0.55;
    this.post.fogColor = th.fog[0];
    this.post.fogDensity = th.night ? 0.0013 : th.fog[2] > 1000 ? 0.00042 : 0.00062;
    this.post.fogHeight = th.night ? 46 : 78;
    this.post.sunColor = th.sunColor;
    this.post.sunDir = th.sunDir;
    this.post.saturation = th.saturation + 0.05;
    this.post.bloom = th.night ? 1.0 : 0.9;
    this.scene.add(this.visual.group, this.scenery.group, this.smoke.points, this.sparks.points, this.skids.mesh);

    const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2] * 0.8);
    const rim = new THREE.DirectionalLight(th.night ? "#ff52c0" : "#a8caff", th.night ? 1.4 : 0.58);
    rim.position.set(-th.sunDir[0], 0.32, -th.sunDir[2]);
    this.sun = new THREE.DirectionalLight(th.sunColor, th.sunIntensity * (th.night ? 1 : 1.52));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    // ciaśniejszy frustum cienia = ostrzejszy texel przy tej samej mapie 2048²
    sc.left = sc.bottom = -42;
    sc.right = sc.top = 42;
    sc.near = 1;
    sc.far = 240;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00023;
    this.sun.shadow.normalBias = 0.031;
    // delikatne światło "odbite" od trawy — modeluje dół auta i bandy
    const bounce = new THREE.DirectionalLight(th.grass[0], th.night ? 0.24 : 0.32);
    bounce.position.set(0.2, -1, 0.15);
    this.scene.add(hemi, rim, this.sun, this.sun.target, bounce);

    // flara słońca – widoczna tylko gdy kamera patrzy w stronę światła
    const flareColor = new THREE.Color(th.sunColor).multiplyScalar(th.night ? 1.25 : 1.9);
    this.flare = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softDotTexture(), color: flareColor, blending: THREE.AdditiveBlending, fog: false,
        transparent: true, depthWrite: false, depthTest: false, opacity: 0,
      }),
    );
    this.flare.scale.set(320, 320, 1);
    this.flare.frustumCulled = false;
    this.flare.renderOrder = 5;
    this.scene.add(this.flare);
    this.sunDirV.set(...th.sunDir).normalize();

    this.items = new ItemSystem(this.model, config.items);
    this.scene.add(this.items.group);
    if (celebrationOf(def) === "fireworks" && !config.attract) {
      this.fireworks = new Fireworks();
      const p0 = this.model.pose(0, 0);
      this.fireworks.place(p0.x, p0.z, this.model.rx[0], this.model.rz[0]);
      this.scene.add(this.fireworks.group);
    }

    // stawka: gracz + 9 rywali z różnych zespołów
    const playerDriver = driverById(config.driverId);
    const playerTeam = teamById(config.teamId);
    const otherTeams = TEAMS.filter((t) => t.id !== playerTeam.id).sort(() => Math.random() - 0.5);
    const used = new Set([playerDriver.id]);
    const rivals = otherTeams.slice(0, GRID_SIZE - 1).map((team) => {
      const own = DRIVERS.filter((d) => d.teamId === team.id && !used.has(d.id));
      const pool = own.length ? own : DRIVERS.filter((d) => !used.has(d.id));
      const driver = pool[Math.floor(Math.random() * pool.length)];
      used.add(driver.id);
      return { team, driver };
    });
    const playerSlot = config.attract ? 0 : 6;
    const grid = [...rivals];
    grid.splice(playerSlot, 0, { team: playerTeam, driver: playerDriver });
    grid.forEach(({ team, driver }, slot) => {
      const isPlayer = slot === playerSlot && !config.attract;
      const r = new Racer(slot, team, driver, isPlayer, config.cls);
      const pos = gridSlot(slot, this.model.halfWidth);
      r.place_at(this.model, pos.s, pos.lateral);
      r.place = slot + 1;
      const car = new CarModel(team, driver);
      this.scene.add(car.root);
      const skill = [0.9, 0.96, 1.0][config.cls] * (1.02 - slot * 0.008) + Math.random() * 0.03;
      const entry: Entry = { r, car, ai: isPlayer ? null : new AIDriver(skill), reached: -1, lastInput: idleInput(), fxTimer: Math.random() };
      this.entries.push(entry);
    });
    this.player = this.entries[playerSlot];
    this.racers = this.entries.map(entry => entry.r);
    this.camYaw = this.player.r.heading;
    this.camY = this.player.r.y + 10;
    if (config.attract) {
      this.phase = "racing";
      this.entries.forEach((e) => {
        e.r.vx = Math.sin(e.r.heading) * 30;
        e.r.vz = Math.cos(e.r.heading) * 30;
      });
    } else {
      audio.startEngine();
      audio.tempo = 1;
      audio.music(th.night ? "night" : "race");
    }
    this.syncCars(0);
    this.updateCamera(0.016, false);
  }

  private message(text: string, tone: Tone = "info") {
    this.msg = { id: ++this.msgId, text, tone };
  }

  skipIntro() {
    if (this.phase !== "intro") return;
    this.phase = "countdown";
    this.phaseTime = 0;
    this.goAt = LAST_LIGHT + 0.8 + Math.random() * 0.38;
  }

  private results(): RaceResult[] {
    const L = this.model.length;
    return this.entries
      .map((e) => ({
        e,
        time: e.r.finished ? e.r.finishTime : this.raceTime + Math.max(1, this.config.laps * L - e.r.progress) / (e.r.stats.top * 0.82),
      }))
      .sort((a, b) => a.time - b.time)
      .map(({ e, time }, i) => ({
        place: i + 1, driverId: e.r.driver.id, teamId: e.r.team.id, isPlayer: e.r.isPlayer, time, best: e.r.bestLap,
      }));
  }

  // ------------------------------------------------------------------ pętla

  update(dt: number, drive: DriveInput) {
    if (this.paused) return;
    this.time += dt;
    this.phaseTime += dt;
    const attract = !!this.config.attract;
    const p = this.player.r;

    if (this.phase === "intro") {
      if (this.phaseTime > 4.4 || (this.phaseTime > 0.7 && (drive.throttle > 0.5 || drive.driftPressed))) this.skipIntro();
    } else if (this.phase === "countdown") {
      const lit = clamp(Math.floor((this.phaseTime - FIRST_LIGHT) / LIGHT_INTERVAL) + 1, 0, 5);
      if (lit !== this.lights) {
        this.lights = lit;
        this.visual.setLights(lit);
        audio.sfx("count");
        input.rumble(0.15, 0.4, 90);
      }
      // Count gas held from the intro too. Hysteresis rejects trigger noise.
      if (drive.throttle > 0.28) this.throttleSince ??= this.phaseTime;
      else if (drive.throttle < 0.12) this.throttleSince = null;
      if (this.phaseTime >= this.goAt) this.start();
    } else this.raceTime += dt;

    if (drive.cameraPressed) this.camMode = (this.camMode + 1) % 3;
    if (drive.otPressed && this.phase === "racing" && p.ot.active <= 0 && p.ot.charge < 1 && !attract) audio.sfx("back");
    this.camBack = drive.lookBack;

    const racers = this.racers;
    const racingNow = this.phase === "racing" || this.phase === "finished";

    // sterowanie
    const wantItem: { r: Racer; backward: boolean }[] = [];
    for (const e of this.entries) {
      let inp: RacerInput;
      // Don't run AI stuck recovery or steering until lights out.
      if (!racingNow) inp = { ...idleInput(), steer: e === this.player ? drive.steer : 0 };
      else if (e.ai) inp = e.ai.update(e.r, this.model, racers, this.items.hazards, dt);
      else if (e.r.finished) inp = this.autopilot.update(e.r, this.model, racers, [], dt);
      else inp = { ...idleInput(), ...drive };
      if (racingNow && inp.itemPressed && e.r.item) wantItem.push({ r: e.r, backward: inp.brake > 0.5 || inp.lookBack });
      e.lastInput = inp;
    }

    // fizyka (dwa podkroki)
    const emit = (ev: RaceEvent) => this.handleEvent(ev);
    const sub = dt / 2;
    for (let k = 0; k < 2; k++) {
      for (const e of this.entries) {
        let scale = 1;
        if (e.ai && !attract) {
          // lekka "guma": rywale trzymają się w kontakcie z graczem
          scale = [0.916, 0.973, 1.009][this.config.cls] * clamp(1 + (p.progress - e.r.progress) / 900, 0.93, 1.09) * (0.58 + e.ai.skill * 0.45);
        } else if (e.r.finished) scale = 0.7;
        else if (attract) scale = 0.86 + (e.r.id % 4) * 0.02;
        if (k !== 0) e.lastInput.driftPressed = e.lastInput.otPressed = false;
        stepRacer(e.r, e.lastInput, this.model, sub, emit, racingNow, scale);
      }
      if (racingNow) {
        collideRacers(racers, emit);
        for (const e of this.entries) updateProgress(e.r, this.model);
      }
    }
    updateSlipstream(racers, dt);
    if (racingNow) this.items.update(dt, this.time, racers, wantItem, emit, (n) => this.handleItem(n));
    else this.items.update(0, this.time, [], [], emit, () => {});

    this.updateLaps();
    this.updatePlaces();
    if (!attract) {
      this.rec.sample(this.time, this.entries.map((e) => ({
        x: e.r.x, y: e.r.y, z: e.r.z, heading: e.r.heading, place: e.r.place,
      })));
    }
    this.cheer = damp(this.cheer, this.celebrating ? 1 : 0, this.celebrating ? 2.4 : 0.7, dt);
    this.scenery.cheer(this.cheer);
    this.fireworks?.update(dt);
    this.syncCars(dt);
    this.effects(dt);
    this.updateCamera(dt, attract);
    this.updateFlare();
    this.scenery.update(this.time, dt, this.camera);
    this.visual.update(this.time, this.camera);
    this.smoke.update(dt);
    this.sparks.update(dt);
    this.updateSun();
    this.flash = Math.max(0, this.flash - dt * 2.2);

    if (!attract) {
      this.feedback(dt);
      this.hudTimer -= dt;
      if (this.hudTimer <= 0) {
        this.hudTimer = 0.05;
        this.publishHud();
      }
      this.drawMinimap();
      if (this.phase === "finished" && !this.finishSent && (this.phaseTime > 6 || racers.every((r) => r.finished))) {
        if (this.phaseTime > 4) {
          this.finishSent = true;
          this.replay = this.rec.build(this.config.trackId, this.entries.map((e) => ({
            teamId: e.r.team.id,
            driverId: e.r.driver.id,
            code: e.r.driver.code,
            color: e.r.team.primary,
            isPlayer: e.r.isPlayer,
          })), celebrationOf(this.model.def));
          this.onFinish?.(this.results());
        }
      }
    }
  }

  private autopilot = new AIDriver(0.95);

  private start() {
    this.phase = "racing";
    this.phaseTime = 0;
    this.lights = 0;
    this.visual.setLights(0);
    audio.sfx("go");
    input.rumble(0.8, 0.8, 260);
    this.message("START!", "good");
    for (const e of this.entries) {
      e.r.lapStart = 0;
      const lead = e.ai ? 0.28 + 2 * Math.random() / e.ai.skill
        : this.throttleSince === null ? null : this.goAt - this.throttleSince;
      const launch = launchTiming(lead, e.r.driver.perk === "start");
      e.r.stall = launch.wheelspin;
      if (launch.duration > 0) e.r.applyBoost(launch.duration, launch.power);
      if (!e.r.isPlayer) continue;
      if (launch.quality > 0) {
        const perfect = launch.quality > 0.8;
        this.message(perfect ? "IDEALNY START!" : launch.quality > 0.5 ? "ŚWIETNY START!" : "DOBRY START!", perfect ? "gold" : "good");
        audio.sfx("boost");
        input.rumble(0.4 + launch.quality * 0.6, 1, 350 + 250 * launch.quality);
      } else if (launch.wheelspin > 0) {
        this.message("ZA WCZEŚNIE!", "bad");
        audio.sfx("spin");
      }
    }
  }

  private updateLaps() {
    for (const e of this.entries) {
      const r = e.r;
      if (r.lapCount <= e.reached) continue;
      e.reached = r.lapCount;
      if (r.lapCount < 1 || r.finished) continue;
      r.lastLap = this.raceTime - r.lapStart;
      r.lapStart = this.raceTime;
      const record = !r.bestLap || r.lastLap < r.bestLap;
      if (record) r.bestLap = r.lastLap;
      if (!this.config.attract && r.lapCount >= this.config.laps) {
        r.finished = true;
        r.finishTime = this.raceTime;
        r.item = null;
        r.roll = 0;
        if (!this.celebrating) {
          // pierwszy zawodnik na mecie = lider: trybuny wstają, a na nocnych torach niebo się zapala
          this.celebrating = true;
          this.fireworks?.start(16);
          this.rec.finish(this.time);
        }
        if (r.isPlayer) {
          this.phase = "finished";
          this.phaseTime = 0;
          const place = this.entries.filter((o) => o.r.finished).length;
          this.message(place === 1 ? "ZWYCIĘSTWO!" : `META!  P${place}`, place <= 3 ? "gold" : "info");
          audio.sfx("finish");
          audio.tempo = 1;
          audio.music("menu");
          input.rumble(0.7, 1, 900);
        }
      } else if (r.isPlayer) {
        const left = this.config.laps - r.lapCount;
        if (left === 1) {
          this.message("OSTATNIE OKRĄŻENIE!", "gold");
          audio.sfx("final");
          audio.tempo = 1.14;
        } else {
          this.message(record && r.lapCount > 1 ? "REKORD OKRĄŻENIA!" : `OKRĄŻENIE ${r.lapCount + 1}/${this.config.laps}`, record && r.lapCount > 1 ? "good" : "info");
          audio.sfx("lap");
        }
        input.rumble(0.25, 0.5, 200);
      }
    }
  }

  private updatePlaces() {
    const key = (r: Racer) => (r.finished ? 1e9 - r.finishTime : r.progress);
    [...this.entries].sort((a, b) => key(b.r) - key(a.r)).forEach((e, i) => (e.r.place = i + 1));
  }

  private syncCars(dt: number) {
    for (const e of this.entries) {
      const { r, car } = e;
      const distanceSq = (r.x - this.camera.position.x) ** 2 + (r.z - this.camera.position.z) ** 2;
      if (!r.isPlayer && !this.config.attract && distanceSq > 260 ** 2) {
        car.root.visible = false;
        continue;
      }
      let yaw = r.heading + r.visualYaw;
      if (r.spin.time > 0) {
        const t = 1 - r.spin.time / r.spin.dur;
        yaw += r.spin.dir * (1 - Math.pow(1 - t, 2.2)) * Math.PI * 4;
      }
      car.root.position.set(r.x, r.y, r.z);
      // pochylenie wzdłuż nawierzchni
      const fx = Math.sin(r.heading);
      const fz = Math.cos(r.heading);
      const along = fx * this.model.tx[r.idx] + fz * this.model.tz[r.idx];
      const slope = ((this.model.height(r.s + 2) - this.model.height(r.s - 2)) / 4) * along;
      car.root.rotation.set(-Math.atan(slope), yaw, 0, "YXZ");
      const rough = r.surface === "kerb" ? 0.05 : r.surface === "road" ? 0 : 0.085;
      const moving = Math.min(1, Math.abs(r.vf) / 15);
      const lod = !r.isPlayer && distanceSq > 45 ** 2 && !r.toss && (distanceSq > 72 ** 2 || !r.boosting);
      car.update(dt, {
        speed: r.vf,
        steer: r.steer,
        drift: -r.visualYaw / 0.46,
        accel: r.accel,
        bounce: rough * moving * Math.abs(Math.sin(this.time * 34 + r.id)) + (r.spin.time > 0 ? Math.sin((1 - r.spin.time / r.spin.dur) * Math.PI) * 0.45 : 0),
        boost: r.boosting && r.halo <= 0,
        ot: r.ot.active > 0,
        toss: r.toss,
        braking: e.lastInput.brake > 0.3,
        halo: r.halo > 0,
        time: this.time + r.id,
        hop: r.hop,
      }, lod);
      car.root.visible = !(r.invuln > 0 && r.spin.time <= 0 && Math.sin(this.time * 34) > 0.45);
      const slowScale = r.slow > 0 ? 0.82 : 1;
      car.root.scale.setScalar(damp(car.root.scale.x, slowScale, 8, dt || 1));
    }
  }

  private effects(dt: number) {
    const th = this.model.def.theme;
    const cam = this.camera.position;
    for (const e of this.entries) {
      const r = e.r;
      const near = (r.x - cam.x) ** 2 + (r.z - cam.z) ** 2 < 120 * 120;
      const yaw = e.car.root.rotation.y;
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      const world = (lx: number, ly: number, lz: number) => this.tmp.set(r.x + lx * cos + lz * sin, r.y + ly, r.z - lx * sin + lz * cos);
      const speed = r.speed;
      const skidding = !r.airborne && speed > 10 && (r.drift.active || r.spin.time > 0 || (e.lastInput.brake > 0.5 && r.vf > 22));
      for (const [w, lx] of [[0, -1.07], [1, 1.07]] as const) {
        const key = r.id * 2 + w;
        if (skidding && near) {
          const q = world(lx, 0, -1.28);
          this.skids.add(key, q.x, this.model.height(r.s) + 0.06, q.z, r.vx / speed, r.vz / speed, 0.24);
        } else this.skids.stop(key);
      }
      e.fxTimer -= dt;
      if (e.fxTimer > 0 || !near) continue;
      e.fxTimer = 0.028;
      const rand = (k: number) => (Math.random() - 0.5) * k;
      for (const lx of [-1.1, 1.1]) {
        if (r.drift.active || (r.spin.time > 0 && speed > 5) || r.stall > 0) {
          const q = world(lx, 0.3, -1.6);
          if (Math.random() < 0.6)
            this.smoke.emit(q.x, q.y, q.z, {
              vx: r.vx * 0.25 + rand(3), vz: r.vz * 0.25 + rand(3), vy: 1 + Math.random(), life: 0.55, size: 0.7, grow: 3.4,
              color: r.stall > 0 ? [0.08, 0.08, 0.09] : [0.78, 0.8, 0.85], alpha: 0.34, drag: 2,
            });
        }
        if (r.drift.active && !r.airborne) {
          const lv = r.drift.level;
          const color: [number, number, number] = lv === 0 ? [1.6, 1.4, 1] : lv === 1 ? [0.25, 1.4, 5] : lv === 2 ? [5, 1.7, 0.1] : [3.4, 0.4, 5];
          for (let k = 0; k < (lv ? 5 : 2); k++) {
            const q = world(lx * 1.22, 0.16, -1.65);
            this.sparks.emit(q.x, q.y, q.z, {
              vx: r.vx * 0.72 + rand(9), vz: r.vz * 0.72 + rand(9), vy: 1 + Math.random() * 3.4, life: 0.18, size: lv ? 0.66 : 0.37,
              color, gravity: 18, streak: true,
            });
          }
          if (lv) {
            const q = world(lx * 1.2, 0.35, -1.6);
            this.sparks.emit(q.x, q.y, q.z, { vx: r.vx, vz: r.vz, life: 0.05, size: 1.12 + Math.random() * 0.28, color, alpha: 0.38 });
          }
        }
        if ((r.surface === "grass" || r.surface === "gravel") && speed > 10) {
          const q = world(lx, 0.2, -1.6);
          const dust = new THREE.Color(r.surface === "gravel" || th.verge === "sand" ? "#d9bd86" : th.verge === "paved" ? "#8a8d96" : "#6f8f45");
          this.smoke.emit(q.x, q.y, q.z, { vx: rand(4), vz: rand(4), vy: 2 + Math.random() * 2, life: 0.6, size: 0.55, grow: 2.2, color: [dust.r, dust.g, dust.b], alpha: 0.75, gravity: 6, drag: 1.5 });
        }
      }
      if (r.champagne > 2.2) {
        // Szampan: strumień drobnych, lśniących kropli z butelki (additive +
        // bloom), mgiełka pyłu i złote iskry opadające na asfalt.
        const f = smoothstep(2.2, 4.15, r.champagne);
        const q = world(0.62, 1.78, 0.05);
        for (let k = 0; k < 3; k++)
          this.sparks.emit(q.x, q.y, q.z, {
            vx: r.vx * 0.92 + rand(5.5) + 2.1 * f, vy: 4.2 + Math.random() * 6.4 * f, vz: r.vz * 0.92 + rand(5.5),
            life: 0.3 + Math.random() * 0.34, size: 0.08 + Math.random() * 0.09,
            color: [4.3, 3.15, 1.15], alpha: 1, gravity: 10, drag: 0.35, streak: true,
          });
        if (Math.random() < 0.7) {
          const m = world(0.55 + rand(0.45), 1.72, 0);
          this.smoke.emit(m.x, m.y, m.z, {
            vx: r.vx * 0.7 + rand(2.4), vz: r.vz * 0.7 + rand(2.4), vy: 1.1 + Math.random() * 1.8,
            life: 0.5, size: 0.4, grow: 2.7, color: [1.55, 1.22, 0.6], alpha: 0.3, gravity: 3, drag: 1.4,
          });
        }
      }
      if (r.boosting && Math.random() < 0.5) {
        const q = world(rand(0.1), 0.64, -3.3);
        this.sparks.emit(q.x, q.y, q.z, {
          vx: r.vx * 0.7 + rand(3), vz: r.vz * 0.7 + rand(3), vy: rand(2), life: 0.22, size: 0.31, streak: true,
          color: r.ot.active > 0 ? [0.3, 1.4, 4] : [4, 1.4, 0.2],
        });
        // gorący rdzeń płomienia – mocno HDR, żeby bloom zrobił aureolę
        const c = world(rand(0.12), 0.66, -3.45);
        this.sparks.emit(c.x, c.y, c.z, {
          vx: r.vx * 0.6 + rand(1.6), vz: r.vz * 0.6 + rand(1.6), vy: rand(1.4), life: 0.13,
          size: 1.05, alpha: 0.6, color: r.ot.active > 0 ? [0.55, 1.9, 5.6] : [5.6, 2.0, 0.28],
        });
      }
      if (r.isPlayer && r.slipstream > 0.2) {
        const q = world(rand(5), 0.4 + Math.random() * 1.8, 2 + rand(4));
        this.sparks.emit(q.x, q.y, q.z, { vx: r.vx * 0.45, vz: r.vz * 0.45, life: 0.18, size: 0.16, color: [0.9, 1.2, 1.6], alpha: 0.8 });
      }
    }
  }

  private burst(x: number, y: number, z: number, color: [number, number, number], count: number, power: number) {
    for (let i = 0; i < count; i++)
      this.sparks.emit(x, y, z, {
        vx: (Math.random() - 0.5) * power, vz: (Math.random() - 0.5) * power, vy: Math.random() * power * 0.6,
        life: 0.23 + Math.random() * 0.23, size: 0.28 + Math.random() * 0.41, color, gravity: 16, drag: 1, streak: i % 4 !== 0,
      });
  }

  private near(r: Racer) {
    return (r.x - this.player.r.x) ** 2 + (r.z - this.player.r.z) ** 2 < 35 * 35;
  }

  private carIndex(r: Racer) {
    return this.entries.findIndex((e) => e.r === r);
  }

  private handleEvent(ev: RaceEvent) {
    const attract = !!this.config.attract;
    const sound = !attract;
    switch (ev.type) {
      case "wall": {
        this.burst(ev.x, ev.y, ev.z, [5, 2.6, 0.6], clamp(Math.floor(ev.power), 5, 26), 12);
        if (ev.power > 13) this.rec.mark("crash", this.time, this.carIndex(ev.r), `${ev.r.driver.code} w bandach`);
        if (ev.r.isPlayer) {
          const k = clamp(ev.power / 22, 0.15, 1);
          audio.sfx("wall", k);
          input.rumble(k, 0.35 + k * 0.6, 120 + k * 220);
          this.shake = Math.max(this.shake, k * 0.55);
        }
        break;
      }
      case "bump": {
        this.burst(ev.x, ev.y, ev.z, [5, 4, 1.2], 14, 11);
        this.burst(ev.x, ev.y + 0.6, ev.z, [3, 3, 3.5], 4, 5);
        const mine = ev.a.isPlayer || ev.b.isPlayer;
        const k = clamp(ev.power / 18, 0.3, 1);
        if (mine) {
          audio.sfx("bump", k);
          input.rumble(k * 0.85, 0.7, 180);
          this.shake = Math.max(this.shake, k * 0.35);
        } else if (sound && this.near(ev.a)) audio.sfx("bump", k * 0.3);
        break;
      }
      case "land":
        if (ev.r.isPlayer) {
          audio.sfx("land");
          input.rumble(0.12, 0.35, 60);
        }
        break;
      case "ot":
        if (ev.r.isPlayer) {
          audio.sfx("ot");
          input.rumble(0.3 + (ev.level ?? 1) * 0.14, 0.85, ev.fromDrift ? 380 : 550);
          this.flash = Math.max(this.flash, 0.14);
          this.shake = Math.max(this.shake, 0.16);
          if (!ev.fromDrift) this.message("OVERTAKE!", "good");
          else if ((ev.level ?? 1) >= 3) this.message("MEGA OVERTAKE!", "gold");
          else if ((ev.level ?? 1) === 2) this.message("OVERTAKE!", "info");
        }
        break;
      case "transfer":
        if (ev.r.isPlayer) {
          audio.sfx("land");
          input.rumble(0.16, 0.52, 85);
        }
        break;
      case "driftLevel":
        if (ev.level >= 2) this.rec.mark("drift", this.time, this.carIndex(ev.r), `${ev.r.driver.code} w długim poślizgu`);
        if (ev.r.isPlayer) {
          audio.sfx("tick");
          input.rumble(0, 0.6, 80);
        }
        break;
      case "spin":
        this.burst(ev.r.x, ev.r.y + 1.2, ev.r.z, [5, 4, 0.6], 18, 9);
        if (ev.r.isPlayer) {
          audio.sfx("spin");
          input.rumble(1, 1, 700);
          this.shake = 0.7;
        } else if (sound && this.near(ev.r)) audio.sfx("spin");
        break;
    }
  }

  private handleItem(n: ItemNotice) {
    const mine = n.r.isPlayer;
    if (this.config.attract && n.type !== "box") return;
    switch (n.type) {
      case "fuel":
        this.burst(n.x, n.y, n.z, [3, 1.55, 0.12], 12, 7);
        if (mine) {
          audio.sfx("fuel", n.r.canisters);
          input.rumble(0.08, 0.38, 75);
        }
        break;
      case "splash":
        this.burst(n.x, n.y + 0.85, n.z, [2.2, 1.6, 0.52], 32, 13);
        if (mine || n.hitPlayer || this.near(n.r)) audio.sfx("splash");
        if (n.hitPlayer) {
          input.rumble(0.3, 0.6, 350);
          this.message(`SZAMPAN od ${n.r.driver.code}!`, "bad");
        }
        break;
      case "box":
        for (let i = 0; i < 22; i++)
          this.sparks.emit(n.x, n.y, n.z, {
            vx: (Math.random() - 0.5) * 10, vz: (Math.random() - 0.5) * 10, vy: Math.random() * 7,
            life: 0.55, size: 0.34, color: [[4, 0.8, 1.8], [4, 2.6, 0.4], [0.5, 3.6, 2], [0.8, 1.6, 5]][i % 4] as [number, number, number], gravity: 14,
          });
        if (mine) input.rumble(0.2, 0.55, 110);
        break;
      case "tick":
        if (mine) audio.sfx("roll");
        break;
      case "rolled":
        if (mine) {
          audio.sfx("item");
          input.rumble(0, 0.5, 120);
        }
        break;
      case "pad":
        if (mine) {
          audio.sfx("boost");
          input.rumble(0.45, 0.8, 300);
          this.message("DRS!", "good");
        }
        break;
      case "use": {
        const item = n.item!;
        if (item === "sc") {
          audio.sfx("sc");
          this.flash = 0.7;
          this.message("SAFETY CAR!", mine ? "good" : "bad");
          if (!mine) input.rumble(0.6, 0.6, 600);
        }
        if (!mine) break;
        if (item === "turbo" || item === "triple") {
          audio.sfx("boost");
          input.rumble(0.5, 0.9, 350);
        } else if (item === "halo") {
          audio.sfx("shield");
          input.rumble(0.3, 0.6, 400);
          this.message("HALO AKTYWNE!", "gold");
        } else if (item === "tyre" || item === "homing" || item === "oil" || item === "champagne") {
          audio.sfx(item === "oil" ? "use" : "throw");
          input.rumble(0.3, 0.4, 130);
        } else audio.sfx("use");
        break;
      }
      case "hit":
        if (mine) {
          if (n.lost) this.loss = { amount: n.lost, until: this.time + 1.55 };
          this.message(`${ITEM_NAMES[n.item].toUpperCase()} od ${n.by.driver.code}!`, "bad");
        }
        else if (n.by.isPlayer) {
          this.message(`TRAFIONY: ${n.r.driver.code}!`, "good");
          audio.sfx("select");
          input.rumble(0.2, 0.5, 150);
        }
        break;
    }
  }

  private feedback(dt: number) {
    const r = this.player.r;
    const racing = this.phase === "racing";
    const inp = this.player.lastInput;
    const speed01 = Math.min(1.45, Math.abs(r.vf) / r.stats.top);
    const revving = this.phase === "countdown" ? (this.throttleSince !== null ? 0.42 + Math.sin(this.time * 30) * 0.03 : 0) : speed01;
    this.gear = audio.updateEngine(revving, this.phase === "countdown" ? (this.throttleSince !== null ? 1 : 0) : inp.throttle, r.boosting);
    const slip = !racing || r.airborne ? 0
      : r.spin.time > 0 ? 1
      : r.drift.active ? 0.62 + r.drift.level * 0.1
      : inp.brake > 0.5 && r.vf > 22 ? 0.55
      : Math.abs(r.steer) > 0.7 && Math.abs(r.vf) > r.stats.top * 0.82 ? 0.28
      : 0;
    audio.setTyre(slip, Math.min(1, Math.abs(r.vf) / r.stats.top), r.surface);
    const camDir = this.camera.getWorldDirection(this.tmp);
    const rx = -camDir.z;
    const rz = camDir.x;
    audio.setRivals(
      this.entries
        .filter((e) => e !== this.player)
        .map((e) => {
          const dx = e.r.x - r.x;
          const dz = e.r.z - r.z;
          const dist = Math.hypot(dx, dz);
          return { dist, speed01: e.r.speed / r.stats.top, pan: (dx * rx + dz * rz) / (dist + 3) };
        })
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 2),
    );

    this.kerbTimer -= dt;
    if (racing && this.kerbTimer <= 0) {
      this.kerbTimer = 0.085;
      const moving = Math.abs(r.vf) > 8;
      if (r.surface === "kerb" && moving) input.rumble(0.14, 0.42, 45);
      else if ((r.surface === "grass" || r.surface === "gravel") && moving) input.rumble(0.34, 0.2, 90);
      else if (r.drift.active) input.rumble(0.03, 0.2 + r.drift.level * 0.05, 90);
      else if (r.ot.active > 0 || r.boost.time > 0) input.rumble(0.07, 0.28, 90);
    }

    const dot = Math.sin(r.heading) * this.model.tx[r.idx] + Math.cos(r.heading) * this.model.tz[r.idx];
    if (racing && dot < -0.3 && r.vf > 4) this.wrongTimer += dt;
    else this.wrongTimer = 0;
  }

  // ------------------------------------------------------------------ kamera

  /** Flara słońca tuż przed kamerą – liczona z kierunku światła w motywie toru. */
  private updateFlare() {
    const camDir = this.camera.getWorldDirection(this.tmp);
    const facing = camDir.dot(this.sunDirV);
    this.flare.position.copy(this.camera.position).addScaledVector(this.sunDirV, 620);
    const glow = this.config.attract ? 0.55 : 1;
    (this.flare.material as THREE.SpriteMaterial).opacity = clamp((facing - 0.55) * 2.2, 0, 1) * 0.6 * glow;
  }

  private updateCamera(dt: number, attract: boolean) {
    const r = this.player.r;
    const cam = this.camera;
    const portrait = 1 - smoothstep(0.44, 0.98, cam.aspect);
    const post: PostParams = this.post;
    const night = this.model.def.theme.night;
    post.saturation = this.model.def.theme.saturation;
    post.bloom = night ? 0.72 : 0.32;
    post.flash = this.flash;
    post.splash = smoothstep(0.05, 1.25, r.champagne);
    post.speed = 0;
    post.vignette = 0.26;

    if (attract) {
      this.cinematic(dt);
      return;
    }
    if (this.phase === "intro") {
      const e = smoothstep(0, 1, this.phaseTime / 4.4);
      const a = r.heading + (1 - e) * Math.PI * 1.15;
      const radius = 8.4 + (1 - e) * 24;
      cam.position.set(r.x - Math.sin(a) * radius, r.y + 3.5 + (1 - e) * 11, r.z - Math.cos(a) * radius);
      cam.lookAt(r.x + Math.sin(r.heading) * 4.5 * e, r.y + 1.2, r.z + Math.cos(r.heading) * 4.5 * e);
      cam.fov = 58 + e * 6 + portrait * 22;
      cam.updateProjectionMatrix();
      this.camYaw = r.heading;
      this.camY = r.y + 3.5;
      post.focus = radius;
      post.range = 14 + e * 30;
      post.dof = 1;
      return;
    }
    if (this.phase === "finished") {
      const a = this.camYaw + this.phaseTime * 0.55;
      const radius = 8.5;
      this.tmp.set(r.x - Math.sin(a) * radius, r.y + 2.8, r.z - Math.cos(a) * radius);
      cam.position.lerp(this.tmp, Math.min(1, dt * 4));
      cam.lookAt(r.x, r.y + 1, r.z);
      cam.fov = damp(cam.fov, 55 + 23 * portrait, 3, dt);
      cam.updateProjectionMatrix();
      post.focus = cam.position.distanceTo(this.tmp.set(r.x, r.y, r.z));
      post.range = 8;
      post.dof = 1;
      return;
    }

    const velYaw = r.speed > 7 && r.vf > 0 ? Math.atan2(r.vx, r.vz) : r.heading;
    const target = r.heading + wrapAngle(velYaw - r.heading) * 0.4 + r.visualYaw * 0.13;
    this.camYaw = dampAngle(this.camYaw, target, r.spin.time > 0 ? 1 : r.drift.active ? 12 : 7.5, dt);
    let tail = 0;
    const hx = Math.sin(this.camYaw);
    const hz = Math.cos(this.camYaw);
    for (const e of this.entries) {
      if (e === this.player) continue;
      const along = (e.r.x - r.x) * hx + (e.r.z - r.z) * hz;
      const side = Math.abs((e.r.x - r.x) * -hz + (e.r.z - r.z) * hx);
      if (along < -1 && along > -12 && side < 3.6) tail = Math.max(tail, (1 - smoothstep(7, 12, -along)) * (1 - smoothstep(2.4, 3.6, side)));
    }
    this.tailLift = damp(this.tailLift, this.camBack ? 0 : tail, 4, dt);
    const dist = [8.4, 11.6, 6.4][this.camMode] + this.tailLift * 0.5;
    const gridView = this.phase === "countdown" ? 1 : 1 - smoothstep(0, 1.25, this.raceTime);
    const height = [3.8, 5.3, 2.7][this.camMode] + this.tailLift * 1.35 + gridView * 1.05;
    this.boostZoom = damp(this.boostZoom, r.boosting ? 1 : 0, 5, dt);
    const back = this.camBack ? -1 : 1;
    const sin = Math.sin(this.camYaw);
    const cos = Math.cos(this.camYaw);
    const d = dist + this.boostZoom * 0.6;
    let cx = r.x - sin * d * back;
    let cz = r.z - cos * d * back;
    cx -= this.model.rx[r.idx] * r.lateral * gridView * 0.33;
    cz -= this.model.rz[r.idx] * r.lateral * gridView * 0.33;
    // kamera zostaje w korytarzu toru (tunel, bandy)
    const loc = this.model.locate(cx, cz, this.model.idx(r.s - d * back));
    const lim = (loc.lateral > 0 ? this.model.barR[loc.i] : this.model.barL[loc.i]) + 0.3;
    if (Math.abs(loc.lateral) > lim) {
      const over = loc.lateral - Math.sign(loc.lateral) * lim;
      cx -= this.model.rx[loc.i] * over;
      cz -= this.model.rz[loc.i] * over;
    }
    const groundY = this.model.height(loc.s);
    const wantY = Math.max(r.y - r.hop * 0.7 + height, groundY + 1.7);
    this.camY = damp(this.camY, wantY, 9, dt);
    this.shake = Math.max(0, this.shake - dt * 1.7);
    const sh = this.shake * this.shake;
    cam.position.set(cx + (Math.random() - 0.5) * sh * 1.4, this.camY + (Math.random() - 0.5) * sh * 1.2, cz + (Math.random() - 0.5) * sh * 1.4);
    const centreGrid = gridView * portrait * r.lateral * 0.46;
    cam.lookAt(r.x + sin * 5 * back - centreGrid * this.model.rx[r.idx],
      r.y - r.hop * 0.5 + 1.15, r.z + cos * 5 * back - centreGrid * this.model.rz[r.idx]);
    cam.rotateZ(-r.visualYaw * 0.052);
    const speed01 = clamp(Math.abs(r.vf) / r.stats.top, 0, 1.3);
    const fov = 60 + speed01 * 8 + this.boostZoom * 13 + portrait * 23;
    cam.fov = damp(cam.fov, fov, 6, dt);
    cam.updateProjectionMatrix();
    for (const e of this.entries) {
      // bolid wchodzący w obiektyw jest na moment ukrywany
      if (e !== this.player && e.car.root.position.distanceToSquared(cam.position) < 3.6 * 3.6) e.car.root.visible = false;
    }
    post.focus = dist + 1;
    post.range = 48;
    post.dof = 0.68;
    post.speed = this.boostZoom * (r.ot.active > 0 ? 1 : 0.75);
  }

  /** Ujęcia "telewizyjne" w tle menu. */
  private cinematic(dt: number) {
    const s = this.shot;
    s.time -= dt;
    if (s.time <= 0) {
      s.index = (s.index + 1) % 4;
      s.time = s.index === 3 ? 2.25 : 5.4;
      const sorted = [...this.entries].sort((a, b) => b.r.progress - a.r.progress);
      s.target = this.entries.indexOf(sorted[s.index === 1 ? 0 : Math.floor(Math.random() * 3)]);
      const r = this.entries[s.target].r;
      const q = this.model.pose(r.s + 55, (this.model.barR[this.model.idx(r.s + 55)] + 0.5) * (Math.random() > 0.5 ? 0.9 : -0.9));
      s.pos.set(q.x, q.y + 3.2, q.z);
    }
    const r = this.entries[s.target].r;
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    const cam = this.camera;
    let fov = 46;
    if (s.index === 1) {
      // niskie ujęcie z przodu, jak na okładce
      cam.position.set(r.x + fx * 8.5 + fz * 2.6, r.y + 2.1, r.z + fz * 8.5 - fx * 2.6);
      cam.lookAt(r.x - fx * 2, r.y + 0.6, r.z - fz * 2);
      fov = 44;
    } else if (s.index === 2) {
      cam.position.set(r.x - fx * 15 - fz * 2, r.y + 7.5, r.z - fz * 15 + fx * 2);
      cam.lookAt(r.x + fx * 7, r.y, r.z + fz * 7);
      fov = 58;
    } else if (s.index === 3) {
      cam.position.copy(s.pos);
      cam.lookAt(r.x, r.y + 0.7, r.z);
      fov = 38;
    } else {
      cam.position.set(r.x - fz * 8 + fx * 3, r.y + 2.2, r.z + fx * 8 + fz * 3);
      cam.lookAt(r.x + fx * 1.5, r.y + 0.6, r.z + fz * 1.5);
      fov = 48;
    }
    const loc = this.model.locate(cam.position.x, cam.position.z, this.model.idx(r.s + (s.index === 2 ? -15 : 6)));
    const ground = this.model.height(loc.s) + 1.4;
    if (cam.position.y < ground) cam.position.y = ground;
    cam.fov = fov + (1 - smoothstep(0.4, 1, cam.aspect)) * 36;
    cam.updateProjectionMatrix();
    this.post.focus = cam.position.distanceTo(this.tmp.set(r.x, r.y + 0.6, r.z));
    this.post.range = 9;
    this.post.dof = 1;
  }

  private updateSun() {
    const r = this.config.attract ? this.entries[this.shot.target].r : this.player.r;
    const dir = this.model.def.theme.sunDir;
    const len = Math.hypot(...dir);
    const texel = 110 / 2048;
    const fx = Math.round((r.x + Math.sin(r.heading) * 18) / texel) * texel;
    const fz = Math.round((r.z + Math.cos(r.heading) * 18) / texel) * texel;
    this.sun.target.position.set(fx, r.y, fz);
    this.sun.position.set(fx + (dir[0] / len) * 110, r.y + (dir[1] / len) * 110, fz + (dir[2] / len) * 110);
  }

  // ------------------------------------------------------------------ HUD

  private publishHud() {
    if (!this.onHud) return;
    const r = this.player.r;
    const order = [...this.entries].sort((a, b) => a.r.place - b.r.place);
    const leader = order[0].r;
    this.onHud({
      phase: this.phase,
      lights: this.lights,
      gasHeld: this.phase === "countdown" && this.throttleSince !== null ? this.phaseTime - this.throttleSince : 0,
      place: r.place,
      total: this.entries.length,
      lap: clamp(this.player.reached + 1, 1, this.config.laps),
      laps: this.config.laps,
      time: r.finished ? r.finishTime : this.raceTime,
      lapTime: this.phase === "racing" ? this.raceTime - r.lapStart : 0,
      bestLap: r.bestLap,
      lastLap: r.lastLap,
      speed: Math.round(r.speed * 5.9),
      gear: r.vf < -0.5 ? -1 : Math.abs(r.vf) < 1 ? 0 : this.gear,
      ot:
        r.drift.active ? r.drift.ot / DRIFT_OT_MAX
        : r.ot.active > 0 ? Math.min(1, r.ot.active / Math.max(0.1, r.ot.dur))
        : r.ot.charge,
      otMode: r.drift.active ? "drift" : r.ot.active > 0 ? "active" : "reserve",
      otActive: r.ot.active > 0,
      item: r.item,
      itemCount: r.itemCount,
      canisters: r.canisters,
      lost: this.time < this.loss.until ? this.loss.amount : 0,
      rolling: r.roll > 0,
      drift: r.drift.active ? r.drift.level : 0,
      driftDir: r.drift.dir,
      driftCharge: r.drift.active ? r.drift.ot / DRIFT_OT_MAX : 0,
      slipstream: r.slipstream > 0.6,
      wrongWay: this.wrongTimer > 1.1,
      champagne: r.champagne,
      halo: r.halo > 0,
      slowed: r.slow > 0,
      message: this.msg,
      standings: order.map((e) => ({
        id: e.r.id,
        code: e.r.driver.code,
        color: e.r.team.id === "obsidian" ? e.r.team.accent : e.r.team.id === "nox" ? "#3b55c9" : e.r.team.primary,
        gap:
          this.phase === "countdown" ? ""
          : e.r === leader ? "LIDER"
          : e.r.finished ? `+${(e.r.finishTime - leader.finishTime).toFixed(1)}`
          : `+${(Math.max(0, leader.progress - e.r.progress) / Math.max(28, leader.speed)).toFixed(1)}`,
        isPlayer: e.r.isPlayer,
      })),
    });
  }

  private drawMinimap() {
    const canvas = this.minimap;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    const size = canvas.width;
    if (!this.mapPath || this.mapPath.size !== size) {
      const { minX, maxX, minZ, maxZ } = this.model.bounds;
      const scale = (size - 24) / Math.max(maxX - minX, maxZ - minZ);
      const ox = size / 2 - ((minX + maxX) / 2) * scale;
      const oz = size / 2 - ((minZ + maxZ) / 2) * scale;
      const path = new Path2D();
      for (let i = 0; i <= this.model.n; i += 3) {
        const k = mod(i, this.model.n);
        const x = this.model.x[k] * scale + ox;
        const y = this.model.z[k] * scale + oz;
        if (i) path.lineTo(x, y);
        else path.moveTo(x, y);
      }
      path.closePath();
      this.mapPath = { path, scale, ox, oz, size };
    }
    const { path, scale, ox, oz } = this.mapPath;
    g.clearRect(0, 0, size, size);
    g.lineJoin = g.lineCap = "round";
    g.strokeStyle = "rgba(8,10,20,0.75)";
    g.lineWidth = size * 0.05;
    g.stroke(path);
    g.strokeStyle = "#f4f6fb";
    g.lineWidth = size * 0.022;
    g.stroke(path);
    const m = this.model;
    g.strokeStyle = "#ff2a2a";
    g.lineWidth = size * 0.02;
    g.beginPath();
    g.moveTo((m.x[0] - m.rx[0] * 26) * scale + ox, (m.z[0] - m.rz[0] * 26) * scale + oz);
    g.lineTo((m.x[0] + m.rx[0] * 26) * scale + ox, (m.z[0] + m.rz[0] * 26) * scale + oz);
    g.stroke();
    const list = [...this.entries].sort((a) => (a === this.player ? 1 : -1));
    for (const e of list) {
      const me = e === this.player;
      g.beginPath();
      g.arc(e.r.x * scale + ox, e.r.z * scale + oz, size * (me ? 0.034 : 0.024), 0, Math.PI * 2);
      g.fillStyle = e.r.team.primary;
      g.fill();
      g.lineWidth = size * (me ? 0.014 : 0.007);
      g.strokeStyle = me ? "#ffffff" : "#0b0d16";
      g.stroke();
    }
  }

  // ------------------------------------------------------------------ widok

  postParams() {
    return this.post;
  }

  resize(width: number, height: number, pixelHeight: number) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const scale = pixelHeight / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.smoke.setScale(scale);
    this.sparks.setScale(scale);
  }

  dispose() {
    if (!this.config.attract) {
      audio.stopEngine();
      audio.tempo = 1;
      input.stopRumble();
    }
    this.fireworks?.dispose();
    this.entries.forEach((e) => e.car.dispose());
    this.items.dispose();
    this.smoke.dispose();
    this.sparks.dispose();
    this.skids.dispose();
    this.sun.shadow.map?.dispose();
    disposeScene(this.scene);
  }
}
