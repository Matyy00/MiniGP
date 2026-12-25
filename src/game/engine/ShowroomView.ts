import * as THREE from "three";
import type { DriveInput } from "../core/input";
import { clamp, dampAngle, smoothstep } from "../core/math";
import { driverById } from "../data/drivers";
import { teamById } from "../data/teams";
import { CarModel } from "./carModel";
import { DriverFigure } from "./driverFigure";
import { buildGarage, disposeScene } from "./paddock";
import { garage } from "./art";
import { defaultPost } from "./postfx";
import type { GameView } from "./view";

export type ShowMode = "car" | "driver";

export class ShowroomView implements GameView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 600);
  private car: CarModel | null = null;
  private figure: DriverFigure | null = null;
  private turntable = new THREE.Group();
  private post = defaultPost();
  private mode: ShowMode = "car";
  private time = 0;
  private enter = 1;
  private yaw = -0.2;
  private width = 1280;
  private height = 720;
  private firstFrame = true;
  private lookAt = new THREE.Vector3(0, 0.8, 0);
  private key = "";

  constructor(env: THREE.Texture) {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.48;
    // w garażu mgła tylko delikatnie – scena jest zamknięta
    this.post.atmo = 0.16;
    this.post.fogColor = "#20263a";
    this.post.fogDensity = 0.004;
    this.post.fogHeight = 8;
    this.post.bloom = 0.8;
    buildGarage(this.scene);
    this.scene.add(this.turntable);
    this.camera.position.set(7, 3, 9);
  }

  set(teamId: string, driverId: string, mode: ShowMode) {
    this.mode = mode;
    const key = `${teamId}:${driverId}`;
    if (key === this.key) return;
    const [oldTeam, oldDriver] = this.key.split(":");
    this.key = key;
    const team = teamById(teamId);
    const driver = driverById(driverId);
    this.car?.dispose();
    this.car = new CarModel(team, driver);
    this.turntable.add(this.car.root);
    if (oldTeam !== teamId) this.enter = 0;
    this.figure?.dispose();
    this.figure = new DriverFigure(driver, team);
    this.figure.pose = "wave";
    this.figure.root.position.set(2.02, 0, 1.25);
    this.scene.add(this.figure.root);
    if (oldDriver !== driverId) this.figure.pop();
  }

  update(dt: number, _drive: DriveInput) {
    this.time += dt;
    this.enter = Math.min(1, this.enter + dt * 1.6);
    const mode = this.mode;
    const aspect = this.width / this.height;
    const narrow = aspect < 1.1;
    const showDriver = mode !== "car";

    const wantPos = showDriver ? new THREE.Vector3(3.4, 2.45, 10.4) : new THREE.Vector3(6.2, 3.46, 8.1);
    wantPos.multiplyScalar(narrow ? Math.max(1.24, 1.14 / aspect) : clamp(1.82 / aspect, 0.78, 1.74));
    const wantLook = showDriver ? new THREE.Vector3(0.32, 1.15, 0.46) : new THREE.Vector3(0, 0.85, 0);
    const k = this.firstFrame ? 1 : 1 - Math.exp(-dt * 6);
    this.firstFrame = false;
    this.camera.position.lerp(wantPos, k);
    this.lookAt.lerp(wantLook, k);
    this.camera.lookAt(this.lookAt);
    this.camera.setViewOffset(this.width, this.height, narrow ? 0 : -this.width * 0.227, this.height * (narrow ? 0.265 : -0.014), this.width, this.height);

    if (this.car) {
      if (mode === "car") this.yaw -= dt * 0.32;
      else this.yaw = dampAngle(this.yaw, -0.43 + Math.sin(this.time * 0.4) * 0.12, 5, dt);
      const e = smoothstep(0, 1, this.enter);
      this.car.root.rotation.y = this.yaw + (1 - e) * 0.72;
      this.car.root.position.set(showDriver ? -0.81 : 0, 0, (showDriver ? -0.45 : 0) - (1 - e) * 1.1);
      this.car.helmet.visible = !showDriver;
      this.car.update(dt, {
        speed: (1 - e) * 30, steer: Math.sin(this.time * 0.9) * 0.6, drift: 0, accel: 0, bounce: 0,
        boost: false, braking: false, halo: false, time: this.time, hop: 0,
      });
    }
    if (this.figure) {
      this.figure.root.visible = showDriver;
      const cycle = this.time % 6;
      this.figure.pose = cycle < 2.6 ? "wave" : cycle < 3.6 ? "cheer" : "idle";
      this.figure.update(dt);
      const f = this.figure.root.position;
      this.figure.root.rotation.y = Math.atan2(this.camera.position.x - f.x, this.camera.position.z - f.z);
    }
    this.post.focus = this.camera.position.distanceTo(this.lookAt);
    this.post.range = 7;
    this.post.dof = 0.33;
    this.post.bloom = 0.31;
    this.post.vignette = 0.25;
    this.post.saturation = 1.04;
  }

  postParams() {
    return this.post;
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.firstFrame = true;
    this.camera.aspect = width / height;
    const portrait = this.camera.aspect < 1.1;
    const u = Math.min(1, this.camera.aspect * (portrait ? 1.06 : 0.5625));
    const v = portrait ? 1.85 : Math.min(1, 16 / (9 * this.camera.aspect));
    garage.repeat.set(u, v);
    garage.offset.set(0.68 * (1 - u), (portrait ? 1 : 0.65) * (1 - v));
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.car?.dispose();
    this.figure?.dispose();
    disposeScene(this.scene);
  }
}
