import * as THREE from "three";
import type { Team } from "../data/teams";
import type { Driver } from "../data/drivers";
import { createHelmet } from "./carModel";
import { bannerTexture, blobShadowTexture, contrast } from "./textures";

export type Pose = "idle" | "wave" | "cheer";

/** Stojący kierowca w stylu "chibi": duży kask, kombinezon w barwach zespołu. */
export class DriverFigure {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private head: THREE.Group;
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  pose: Pose = "idle";
  private t = Math.random() * 10;
  private popT = 1;

  constructor(driver: Driver, team: Team) {
    const mat = (color: THREE.ColorRepresentation, rough = 0.6) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 });
      this.owned.push(m);
      return m;
    };
    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = this.body) => {
      this.owned.push(geo);
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      o.receiveShadow = true;
      parent.add(o);
      return o;
    };
    const suit = mat(team.primary);
    const dark = mat(team.secondary);
    const accent = mat(team.accent, 0.45);
    const black = mat("#17181d", 0.5);
    for (const s of [1, -1]) {
      mesh(new THREE.CapsuleGeometry(0.15, 0.36, 6, 14), dark, s * 0.18, 0.45, 0);
      const boot = mesh(new THREE.SphereGeometry(0.17, 16, 12), black, s * 0.19, 0.13, 0.06);
      boot.scale.set(1, 0.72, 1.4);
      mesh(new THREE.TorusGeometry(0.152, 0.025, 8, 20), accent, s * 0.18, 0.3, 0).rotation.x = Math.PI / 2;
    }
    const torso = mesh(new THREE.CapsuleGeometry(0.3, 0.34, 8, 20), suit, 0, 1.02, 0);
    torso.scale.set(1.08, 1, 0.84);
    const belt = mesh(new THREE.TorusGeometry(0.3, 0.045, 8, 28), black, 0, 0.8, 0);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.07, 0.83, 1);
    for (const s of [1, -1]) {
      const stripe = mesh(new THREE.BoxGeometry(0.055, 0.5, 0.06), accent, s * 0.22, 1.04, 0.225);
      stripe.rotation.z = s * 0.09;
    }
    const label = bannerTexture(`suit-${team.id}`, team.sponsor, team.primary, contrast(team.primary), 512, 160);
    const lm = new THREE.MeshStandardMaterial({ map: label, roughness: 0.6 });
    this.owned.push(lm);
    mesh(new THREE.PlaneGeometry(0.36, 0.12), lm, 0, 1.14, 0.262);
    // naramienniki, karbonowy HANS i paski na nogawkach
    for (const s of [1, -1]) {
      const pad = mesh(new THREE.SphereGeometry(0.135, 14, 10), accent, s * 0.27, 1.27, 0.03);
      pad.scale.set(1, 0.62, 1.05);
      mesh(new THREE.BoxGeometry(0.032, 0.3, 0.05), accent, s * 0.31, 0.45, 0.05);
      mesh(new THREE.BoxGeometry(0.11, 0.055, 0.03), accent, s * 0.12, 1.0, 0.27);
    }
    const hans = mesh(new THREE.BoxGeometry(0.5, 0.1, 0.17), black, 0, 1.36, -0.14);
    hans.rotation.x = -0.2;
    mesh(new THREE.TorusGeometry(0.17, 0.05, 8, 24), accent, 0, 1.42, 0).rotation.x = Math.PI / 2;

    for (const [arm, s] of [[this.armL, 1], [this.armR, -1]] as const) {
      arm.position.set(s * 0.37, 1.24, 0);
      mesh(new THREE.CapsuleGeometry(0.1, 0.38, 6, 12), suit, 0, -0.25, 0, arm);
      mesh(new THREE.SphereGeometry(0.125, 14, 12), black, 0, -0.56, 0, arm);
      mesh(new THREE.TorusGeometry(0.1, 0.028, 8, 16), accent, 0, -0.45, 0, arm).rotation.x = Math.PI / 2;
      this.body.add(arm);
    }
    this.head = createHelmet(driver, team);
    this.head.scale.setScalar(1.55);
    this.head.position.set(0, 1.88, 0.02);
    this.body.add(this.head);

    const sm = new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false });
    this.owned.push(sm);
    const sg = new THREE.PlaneGeometry(1.5, 1.5);
    this.owned.push(sg);
    const shadow = new THREE.Mesh(sg, sm);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    this.root.add(this.body, shadow);
  }

  pop() {
    this.popT = 0;
  }

  update(dt: number) {
    this.t += dt;
    this.popT = Math.min(1, this.popT + dt * 2.4);
    const t = this.t;
    let zl = 0.14 + Math.sin(t * 2) * 0.04;
    let zr = -0.14 - Math.sin(t * 2) * 0.04;
    let y = 0;
    let headTilt = Math.sin(t * 1.3) * 0.06;
    if (this.pose === "wave") {
      zr = -2.55 + Math.sin(t * 9) * 0.35;
      headTilt = 0.1;
    } else if (this.pose === "cheer") {
      zl = 2.55 + Math.sin(t * 10) * 0.2;
      zr = -2.55 - Math.sin(t * 10) * 0.2;
      y = Math.abs(Math.sin(t * 5)) * 0.35;
    }
    const k = Math.min(1, dt * 12);
    this.armL.rotation.z += (zl - this.armL.rotation.z) * k;
    this.armR.rotation.z += (zr - this.armR.rotation.z) * k;
    const pop = this.popT < 1 ? Math.sin(this.popT * Math.PI) : 0;
    this.body.position.y = y + pop * 0.45;
    this.body.rotation.y = this.popT < 1 ? (1 - Math.pow(1 - this.popT, 3)) * Math.PI * 2 : Math.sin(t * 0.7) * 0.08;
    this.body.scale.y = 1 + Math.sin(t * 2.2) * 0.012;
    this.head.rotation.z = headTilt;
    this.head.rotation.y = Math.sin(t * 0.9) * 0.15;
  }

  dispose() {
    this.owned.forEach((o) => o.dispose());
    this.root.removeFromParent();
  }
}
