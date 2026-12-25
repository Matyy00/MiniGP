import * as THREE from "three";
import { clamp, damp, wrapAngle } from "../core/math";
import { driverById } from "../data/drivers";
import { teamById } from "../data/teams";
import { trackById } from "../data/tracks";
import { CarModel } from "./carModel";
import { celebrationOf, Fireworks, type Celebration } from "./celebrate";
import { disposeScene } from "./paddock";
import { defaultPost, type PostParams } from "./postfx";
import { FRAME_STRIDE, clipAt, totalLength, type ReplayClip, type ReplayData } from "./replay";
import { buildScenery, type Scenery } from "./scenery";
import { TrackModel } from "./trackModel";
import { buildTrackVisual, type TrackVisual } from "./trackScene";
import type { GameView } from "./view";

const CAM: Record<ReplayClip["kind"], number> = { start: 0, overtake: 1, drift: 2, crash: 2, finish: 3 };

/**
 * Powtórka: odtwarza zapisane klatki wyścigu, tnie je na "ciekawe momenty"
 * i za każdym razem ustawia inną kamerę (trybuny, pościg, niski przelot, orbita
 * przy mecie). Na końcu odpala fetę wybraną dla toru.
 */
export class ReplayView implements GameView {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private model: TrackModel;
  private visual: TrackVisual;
  private scenery: Scenery;
  private cars: CarModel[] = [];
  private post = defaultPost();
  private time = 0;
  private clipIndex = -1;
  private showStarted = false;
  private celebration: Celebration;
  private fireworks: Fireworks | null = null;
  private cheer = 0;
  private sun: THREE.DirectionalLight;
  private now: Float32Array;
  private prev: Float32Array;
  private camPos = new THREE.Vector3();
  private camAim = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private sunVec: THREE.Vector3;
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private initialised = false;
  paused = false;
  onDone: (() => void) | null = null;
  onClip: ((clip: ReplayClip, index: number, total: number) => void) | null = null;
  onProgress: ((done: number, total: number) => void) | null = null;

  constructor(private data: ReplayData, env: THREE.Texture, detail = 1) {
    const def = trackById(data.trackId);
    const th = def.theme;
    this.celebration = celebrationOf(def);
    this.model = new TrackModel(def);
    this.visual = buildTrackVisual(this.model);
    this.scenery = buildScenery(this.model, this.visual.groundHeight, detail);
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.12, 4200);
    this.scene.fog = new THREE.Fog(th.fog[0], th.fog[1] * 0.48, th.fog[2] * 0.63);
    this.scene.environment = env;
    this.scene.environmentIntensity = th.night ? 0.7 : 0.52;
    this.post.atmo = th.night ? 0.72 : 0.55;
    this.post.fogColor = th.fog[0];
    this.post.fogDensity = th.night ? 0.0013 : th.fog[2] > 1000 ? 0.00042 : 0.00062;
    this.post.fogHeight = th.night ? 46 : 78;
    this.post.sunColor = th.sunColor;
    this.post.sunDir = th.sunDir;
    this.post.saturation = th.saturation + 0.05;
    this.post.bloom = th.night ? 1.02 : 0.86;
    this.post.vignette = 0.34;
    this.scene.add(this.visual.group, this.scenery.group);

    const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2] * 0.8);
    const rim = new THREE.DirectionalLight(th.night ? "#ff52c0" : "#a8caff", th.night ? 1.4 : 0.58);
    rim.position.set(-th.sunDir[0], 0.32, -th.sunDir[2]);
    this.sun = new THREE.DirectionalLight(th.sunColor, th.sunIntensity * (th.night ? 1 : 1.52));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -46;
    sc.right = sc.top = 46;
    sc.near = 1;
    sc.far = 260;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00023;
    this.sun.shadow.normalBias = 0.031;
    const bounce = new THREE.DirectionalLight(th.grass[0], th.night ? 0.24 : 0.32);
    bounce.position.set(0.2, -1, 0.15);
    this.scene.add(hemi, rim, this.sun, this.sun.target, bounce);

    for (const c of data.cars) {
      const car = new CarModel(teamById(c.teamId), driverById(c.driverId));
      this.cars.push(car);
      this.scene.add(car.root);
    }

    this.now = new Float32Array(data.cars.length * FRAME_STRIDE);
    this.prev = new Float32Array(data.cars.length * FRAME_STRIDE);

    if (this.celebration === "fireworks") {
      this.fireworks = new Fireworks();
      const i = this.model.idx(0);
      const p = this.model.pose(0, 0);
      this.fireworks.place(p.x, p.z, this.model.rx[i], this.model.rz[i]);
      this.scene.add(this.fireworks.group);
    }

    this.sunVec = new THREE.Vector3(...th.sunDir).normalize();
    this.sample(this.time, this.now);
    this.sample(this.time, this.prev);
    this.pose(0, 0);
  }

  // ------------------------------------------------------------------ próbkowanie

  private sample(t: number, out: Float32Array) {
    const { frames, rate, cars } = this.data;
    const n = Math.floor(frames.length / (cars.length * FRAME_STRIDE));
    if (n < 1) return;
    const f = clamp(t * rate, 0, n - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(i0 + 1, n - 1);
    const k = f - i0;
    for (let c = 0; c < cars.length; c++) {
      const a = (i0 * cars.length + c) * FRAME_STRIDE;
      const b = (i1 * cars.length + c) * FRAME_STRIDE;
      const o = c * FRAME_STRIDE;
      out[o] = frames[a] + (frames[b] - frames[a]) * k;
      out[o + 1] = frames[a + 1] + (frames[b + 1] - frames[a + 1]) * k;
      out[o + 2] = frames[a + 2] + (frames[b + 2] - frames[a + 2]) * k;
      out[o + 3] = frames[a + 3] + wrapAngle(frames[b + 3] - frames[a + 3]) * k;
      out[o + 4] = frames[a + 4] + (frames[b + 4] - frames[a + 4]) * k;
    }
  }

  private pose(dt: number, focus: number) {
    const count = this.data.cars.length;
    for (let c = 0; c < count; c++) {
      const car = this.cars[c];
      const o = c * FRAME_STRIDE;
      const x = this.now[o];
      const y = this.now[o + 1];
      const z = this.now[o + 2];
      const yaw = this.now[o + 3];
      const dx = x - this.prev[o];
      const dz = z - this.prev[o + 2];
      const speed = dt > 1e-4 ? Math.min(120, Math.hypot(dx, dz) / dt) : 0;
      const turn = wrapAngle(yaw - this.prev[o + 3]);
      const far = (x - this.camera.position.x) ** 2 + (z - this.camera.position.z) ** 2 > 160 ** 2;
      car.root.position.set(x, y, z);
      car.root.rotation.set(0, yaw, 0, "YXZ");
      car.root.visible = true;
      car.update(Math.max(dt, 1e-3), {
        speed,
        steer: clamp(turn * 12, -1, 1),
        drift: 0,
        accel: 0,
        bounce: 0.01 * Math.min(1, speed / 20),
        boost: false,
        ot: false,
        toss: null,
        braking: false,
        halo: false,
        time: this.time + c,
        hop: 0,
      }, c !== focus && far);
    }
  }

  // ------------------------------------------------------------------ kamera

  private frame(dt: number, clip: ReplayClip, local: number) {
    const f = Math.min(clip.focus, this.data.cars.length - 1);
    const o = f * FRAME_STRIDE;
    const px = this.now[o];
    const py = this.now[o + 1];
    const pz = this.now[o + 2];
    const yaw = this.now[o + 3];
    this.fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const kind = CAM[clip.kind];
    this.tmp.set(px, py, pz);
    if (kind === 0) {
      // szeroki plan z góry, z przodu stawki — jak z kamerki nad torem
      const near = this.model.distanceTo(px, pz, 60);
      const s = near.i >= 0 ? near.i * this.model.ds : 0;
      const p = this.model.pose(s + 26, 0);
      this.camPos.set(p.x, this.model.height(s + 26) + 9.5, p.z);
      this.aim.copy(this.tmp).addScaledVector(this.fwd, 9);
      this.aim.y += 1;
    } else if (kind === 1) {
      // pościg z boku — widać oba samochody
      this.camPos.copy(this.tmp).addScaledVector(this.fwd, -8.2).addScaledVector(this.right, 5.2);
      this.camPos.y += 3.1;
      this.aim.copy(this.tmp).addScaledVector(this.fwd, 4);
      this.aim.y += 0.9;
    } else if (kind === 2) {
      // niski, filmowy przelot obok samochodu
      this.camPos.copy(this.tmp).addScaledVector(this.fwd, -2.4).addScaledVector(this.right, 9.5);
      this.camPos.y += 1.35;
      this.aim.copy(this.tmp);
      this.aim.y += 0.7;
    } else {
      // orbita wokół zwycięzcy
      const a = local * 0.42 + 0.6;
      this.camPos.set(px + Math.sin(a) * 12.5, py + 3.4 + Math.min(4, local * 0.55), pz + Math.cos(a) * 12.5);
      this.aim.copy(this.tmp);
      this.aim.y += 0.8;
    }
    if (!this.initialised) {
      this.initialised = true;
      this.camera.position.copy(this.camPos);
      this.camAim.copy(this.aim);
    } else {
      const k = Math.min(1, dt * (kind === 0 ? 9 : 4.5));
      this.camera.position.lerp(this.camPos, k);
      this.camAim.lerp(this.aim, Math.min(1, dt * 7));
    }
    // kamera nie wchodzi w bandy ani w ziemię
    const near = this.model.distanceTo(px, pz, 80);
    const hint = near.i >= 0 ? near.i : 0;
    const loc = this.model.locate(this.camera.position.x, this.camera.position.z, hint);
    const lim = (loc.lateral > 0 ? this.model.barR[loc.i] : this.model.barL[loc.i]) + 1.2;
    if (Math.abs(loc.lateral) > lim && Math.abs(loc.lateral) < this.model.halfWidth + 3) {
      const over = loc.lateral - Math.sign(loc.lateral) * lim;
      this.camera.position.x -= this.model.rx[loc.i] * over;
      this.camera.position.z -= this.model.rz[loc.i] * over;
    }
    const ground = this.model.height(loc.s) + 0.9;
    if (this.camera.position.y < ground) this.camera.position.y = ground;
    this.camera.lookAt(this.camAim);
    this.camera.fov = damp(this.camera.fov, kind === 2 ? 44 : kind === 1 ? 62 : 56, 4, dt);
    this.camera.updateProjectionMatrix();
    this.sun.target.position.copy(this.tmp);
    this.sun.position.copy(this.tmp).addScaledVector(this.sunVec, 120);
    this.post.focus = this.camera.position.distanceTo(this.tmp);
    this.post.range = 40;
    this.post.dof = 0.35;
    this.post.flash = 0;
    this.post.speed = 0;
    this.post.splash = 0;
  }

  // ------------------------------------------------------------------ pętla

  update(dt: number) {
    if (this.paused) return;
    const total = Math.max(0.1, totalLength(this.data));
    this.time = Math.min(total, this.time + dt);
    const { clip, index, local, dataTime } = clipAt(this.data, Math.min(this.time, total - 1e-3));
    const cut = index !== this.clipIndex;
    if (cut) {
      this.sample(dataTime, this.prev);
      this.sample(dataTime, this.now);
      this.clipIndex = index;
      this.initialised = false;
      this.onClip?.(clip, index, this.data.clips.length);
      if (clip.kind === "finish") this.showStarted = false;
    } else {
      this.prev.set(this.now);
      this.sample(dataTime, this.now);
    }
    this.pose(dt, clip.focus);
    if (clip.kind === "finish") {
      this.cheer = Math.min(1, this.cheer + dt * 1.6);
      if (!this.showStarted && local > 0.5) {
        this.showStarted = true;
        this.fireworks?.start(14);
      }
    } else {
      this.cheer = Math.max(0, this.cheer - dt * 0.8);
    }
    this.scenery.cheer(this.cheer);
    this.fireworks?.update(dt);
    this.frame(dt, clip, local);
    this.scenery.update(this.time, dt, this.camera);
    this.visual.update(this.time, this.camera);
    this.onProgress?.(Math.min(this.time, total), total);
    if (this.time >= total) {
      this.time = total;
      this.onDone?.();
    }
  }

  skip() {
    this.time = Math.max(0.1, totalLength(this.data));
  }

  get progress() {
    return this.time / Math.max(0.1, totalLength(this.data));
  }

  postParams(): PostParams {
    return this.post;
  }

  resize(width: number, height: number) {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    for (const car of this.cars) car.dispose();
    this.fireworks?.dispose();
    disposeScene(this.scene);
  }
}
