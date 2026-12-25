import * as THREE from "three";
import type { DriveInput } from "../core/input";
import { smoothstep } from "../core/math";
import { driverById } from "../data/drivers";
import { teamById } from "../data/teams";
import { CarModel } from "./carModel";
import { box } from "./meshParts";
import { DriverFigure } from "./driverFigure";
import { buildPaddock, disposeScene } from "./paddock";
import { Confetti, ParticleSystem } from "./particles";
import { defaultPost } from "./postfx";
import { bannerTexture } from "./textures";
import type { GameView } from "./view";

export class PodiumView implements GameView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 600);
  private figures: DriverFigure[] = [];
  private cars: CarModel[] = [];
  private confetti: Confetti;
  private spray = new ParticleSystem(700, false);
  /** lśniące kropelki szampana — additive, więc bloom robi z nich złotą chmurę */
  private fizz = new ParticleSystem(600, true);
  private post = defaultPost();
  private time = 0;
  private width = 1280;
  private height = 720;

  constructor(env: THREE.Texture, podium: { driverId: string; teamId: string }[]) {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.64;
    this.post.atmo = 0.28;
    this.post.fogColor = "#2a3350";
    this.post.fogDensity = 0.0016;
    this.post.fogHeight = 40;
    buildPaddock(this.scene);

    const spots = [
      { x: 0, h: 1.5, color: "#ffcc33" },
      { x: -2.5, h: 1.05, color: "#cfd6e0" },
      { x: 2.5, h: 0.75, color: "#d9925b" },
    ];
    podium.slice(0, 3).forEach((e, i) => {
      const s = spots[i];
      const team = teamById(e.teamId);
      const driver = driverById(e.driverId);
      const block = new THREE.Mesh(box(2.3, s.h, 2, 0.12), new THREE.MeshStandardMaterial({ color: "#f4f6fb", roughness: 0.4 }));
      block.position.set(s.x, 0.22 + s.h / 2, 1);
      block.castShadow = block.receiveShadow = true;
      const trim = new THREE.Mesh(box(2.36, 0.16, 2.06, 0.05), new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.3, metalness: 0.6 }));
      trim.position.set(s.x, 0.22 + s.h, 1);
      const num = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 0.55),
        new THREE.MeshBasicMaterial({ map: bannerTexture(`pod-${i}`, `P${i + 1}`, "#141826", s.color, 320, 128) }),
      );
      num.position.set(s.x, 0.22 + s.h / 2, 2.012);
      this.scene.add(block, trim, num);

      const fig = new DriverFigure(driver, team);
      fig.root.position.set(s.x, 0.22 + s.h + 0.08, 1);
      fig.pose = i === 0 ? "cheer" : "wave";
      this.figures.push(fig);
      this.scene.add(fig.root);

      const car = new CarModel(team, driver);
      car.root.position.set([0, -5.6, 5.6][i], 0.02, [-4.2, -0.8, -0.8][i]);
      car.root.rotation.y = [0, 0.75, -0.75][i];
      car.helmet.visible = false;
      this.cars.push(car);
      this.scene.add(car.root);
    });
    this.confetti = new Confetti(new THREE.Vector3(0, 0, 1), 12);
    this.scene.add(this.confetti.mesh, this.spray.points, this.fizz.points);
    this.camera.position.set(0, 7, 22);
  }

  update(dt: number, _drive: DriveInput) {
    this.time += dt;
    const e = smoothstep(0, 1, this.time / 2.8);
    const aspect = this.width / this.height;
    const narrow = aspect < 1.1;
    const a = Math.sin(this.time * 0.22) * 0.32;
    const radius = (narrow ? Math.max(19, 13.5 / aspect) : Math.max(12.5, 21.6 / aspect)) + (1 - e) * 5;
    this.camera.position.set(Math.sin(a) * radius, 3.6 + (1 - e) * 4, Math.cos(a) * radius + 1);
    this.camera.lookAt(0, 2, 0.5);
    this.camera.setViewOffset(this.width, this.height, narrow ? 0 : this.width * 0.226, narrow ? this.height * 0.31 : 0, this.width, this.height);

    this.figures.forEach((f) => f.update(dt));
    this.cars.forEach((c, i) =>
      c.update(dt, { speed: 0, steer: Math.sin(this.time + i) * 0.5, drift: 0, accel: 0, bounce: 0, boost: false, braking: false, halo: false, time: this.time, hop: 0 }),
    );
    this.confetti.update(dt, this.time);
    // fontanny szampana: mgiełka + lśniące kropelki (HDR) i iskry
    if (this.figures.length && this.time > 0.8) {
      for (const [i, dir] of [[0, 1], [0, -1], [1, 1], [2, -1]] as const) {
        const f = this.figures[i];
        if (!f || (i > 0 && this.time % 4 < 2)) continue;
        const bx = f.root.position.x + dir * 0.65;
        const by = f.root.position.y + 2.05;
        const bz = f.root.position.z + 0.15;
        for (let k = 0; k < 2; k++)
          this.spray.emit(bx, by, bz, {
            vx: dir * (0.8 + Math.random() * 1.8), vy: 3 + Math.random() * 2.2, vz: (Math.random() - 0.3) * 1.6,
            life: 0.85, size: 0.1 + Math.random() * 0.1, color: [1.1, 0.95, 0.6], alpha: 0.9, gravity: 9,
          });
        for (let k = 0; k < 3; k++)
          this.fizz.emit(bx, by, bz, {
            vx: dir * (0.6 + Math.random() * 2.6), vy: 3.4 + Math.random() * 3.4, vz: (Math.random() - 0.35) * 2.2,
            life: 0.5 + Math.random() * 0.45, size: 0.055 + Math.random() * 0.06,
            color: [4.6, 3.5, 1.4], alpha: 1, gravity: 9.5, drag: 0.4, streak: true,
          });
      }
    }
    this.spray.update(dt);
    this.fizz.update(dt);
    this.post.focus = this.camera.position.distanceTo(new THREE.Vector3(0, 2, 1));
    this.post.range = 6;
    this.post.dof = 1;
    this.post.bloom = 0.55;
    this.post.vignette = 0.34;
  }

  postParams() {
    return this.post;
  }

  resize(width: number, height: number, pixelHeight: number) {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const scale = pixelHeight / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.spray.setScale(scale);
    this.fizz.setScale(scale);
  }

  dispose() {
    this.figures.forEach((f) => f.dispose());
    this.cars.forEach((c) => c.dispose());
    this.confetti.dispose();
    this.spray.dispose();
    this.fizz.dispose();
    disposeScene(this.scene);
  }
}
