import * as THREE from "three";
import { TOSS_DURATION, TOSS_RELEASE, type Emit, type ItemType, type Racer, type Toss } from "./physics";
import { throwingProp } from "./itemModels";
import { CanisterField } from "./canisters";
import type { TrackModel } from "./trackModel";
import type { Hazard } from "./ai";
import { clamp, dampAngle, lerp, mod } from "../core/math";
import { chevronTexture, itemBoxTexture } from "./textures";

export type ItemNotice =
  | { type: "box" | "fuel"; r: Racer; x: number; y: number; z: number }
  | { type: "rolled" | "use" | "pad" | "tick"; r: Racer; item?: ItemType }
  | { type: "hit"; r: Racer; by: Racer; item: ItemType; lost: number }
  | { type: "splash"; r: Racer; x: number; y: number; z: number; hitPlayer: boolean };

interface Box { x: number; y: number; z: number; timer: number; mesh: THREE.Group; phase: number }
interface Oil extends Hazard { x: number; y: number; z: number; age: number; owner: Racer; mesh: THREE.Mesh }
interface Tyre {
  x: number; z: number; y: number; vx: number; vz: number; idx: number; s: number;
  homing: boolean; target: Racer | null; bounces: number; age: number; owner: Racer; mesh: THREE.Mesh;
}
interface Bottle {
  oil: boolean; age: number; owner: Racer; mesh: THREE.Mesh;
  x: number; y: number; z: number; endS: number; endLat: number;
}
interface Pad { s: number; lateral: number }

export class ItemSystem {
  readonly group = new THREE.Group();
  private boxes: Box[] = [];
  private oils: Oil[] = [];
  private tyres: Tyre[] = [];
  private pads: Pad[] = [];
  private bottles: Bottle[] = [];
  private fuel?: CanisterField;
  private padTex: THREE.Texture;
  private padMat: THREE.MeshBasicMaterial;
  private scCooldown = 12;
  private tickTimer = 0;
  private boxGeo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
  private boxMat = new THREE.MeshStandardMaterial({ map: itemBoxTexture(), emissive: "#757575", emissiveMap: itemBoxTexture(), transparent: true, opacity: 0.91, roughness: 0.22, metalness: 0.2 });
  private coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.1, 1.4), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  private oilGeo: THREE.BufferGeometry;
  private oilMat = new THREE.MeshStandardMaterial({ color: "#0a0a12", metalness: 0.95, roughness: 0.12, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  private sheenMat = new THREE.MeshBasicMaterial({ color: "#7a4dff", transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  private sheenGeo = new THREE.RingGeometry(0.55, 0.9, 24).rotateX(-Math.PI / 2);

  constructor(private track: TrackModel, enabled: boolean) {
    const g = new THREE.CircleGeometry(1.35, 24);
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 1; i < p.count; i++) {
      const k = 0.78 + Math.sin(i * 2.7) * 0.18 + Math.sin(i * 1.3) * 0.12;
      p.setXY(i, p.getX(i) * k, p.getY(i) * k);
    }
    this.oilGeo = g.rotateX(-Math.PI / 2);
    const def = track.def;
    if (enabled) {
      this.fuel = new CanisterField(track);
      this.group.add(this.fuel.root);
      for (const f of def.items) {
        const s = f * track.length;
        for (const k of [-0.6, -0.2, 0.2, 0.6]) {
          const pose = track.pose(s, k * track.halfWidth);
          const mesh = new THREE.Group();
          const shell = new THREE.Mesh(this.boxGeo, this.boxMat);
          shell.castShadow = true;
          mesh.add(shell);
          const core = new THREE.Mesh(this.boxGeo, this.coreMat);
          core.scale.setScalar(0.42);
          mesh.add(core);
          mesh.position.set(pose.x, pose.y + 1.3, pose.z);
          this.group.add(mesh);
          this.boxes.push({ x: pose.x, y: pose.y, z: pose.z, timer: 0, mesh, phase: Math.random() * 6 });
        }
      }
    }
    this.padTex = chevronTexture().clone();
    this.padTex.needsUpdate = true;
    this.padTex.repeat.set(1, 3);
    this.padMat = new THREE.MeshBasicMaterial({ map: this.padTex, transparent: true, depthWrite: false, opacity: 0.85, color: new THREE.Color(0.75, 1.05, 1.25), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    for (const f of def.boosts) {
      const s = f * track.length;
      const lateral = track.racing[track.idx(s)] * 0.6;
      this.pads.push({ s, lateral });
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const steps = 6;
      for (let k = 0; k <= steps; k++) {
        const ss = s - 4 + (k / steps) * 8;
        for (const [c, off] of [[0, -2.1], [1, 2.1]]) {
          const q = track.pose(ss, lateral + off);
          pos.push(q.x, q.y + 0.08, q.z);
          uv.push(c, k / steps);
        }
        if (k < steps) {
          const a = k * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      this.group.add(new THREE.Mesh(geo, this.padMat));
    }
  }

  get hazards(): Hazard[] {
    return this.oils;
  }

  private roll(r: Racer, total: number): ItemType {
    let f = total > 1 ? (r.place - 1) / (total - 1) : 0;
    if (r.driver.perk === "luck") f = Math.min(1, f + 0.22);
    const table: [ItemType, number][] =
      f < 0.15 ? [["oil", 45], ["tyre", 35], ["turbo", 20]]
      : f < 0.45 ? [["turbo", 28], ["tyre", 24], ["oil", 18], ["homing", 18], ["champagne", 12]]
      : f < 0.75 ? [["turbo", 18], ["triple", 20], ["homing", 28], ["halo", 10], ["champagne", 14], ["tyre", 10]]
      : [["triple", 30], ["halo", 25], ["sc", 14], ["homing", 21], ["turbo", 10]];
    const usable = table.filter(([t]) => t !== "sc" || this.scCooldown <= 0);
    let x = Math.random() * usable.reduce((s, [, w]) => s + w, 0);
    for (const [t, w] of usable) {
      x -= w;
      if (x <= 0) return t;
    }
    return "turbo";
  }

  private use(r: Racer, racers: Racer[], backward: boolean, notify: (n: ItemNotice) => void) {
    const item = r.item;
    if (!item || r.roll > 0 || r.toss || r.spin.time > 0 || r.finished) return;
    switch (item) {
      case "turbo":
      case "triple":
        r.applyBoost(1.35, 1.1);
        break;
      case "oil":
      case "champagne":
      case "tyre":
      case "homing":
        r.toss = { item, backward: item === "oil" || (item === "tyre" && backward), elapsed: 0 };
        break;
      case "halo":
        r.halo = 7;
        r.spin.time = 0;
        r.slow = 0;
        r.champagne = 0;
        break;
      case "sc":
        this.scCooldown = 25;
        racers.forEach((o) => {
          if (o !== r && !o.finished && o.halo <= 0) {
            o.slow = 4.2;
            o.boost.time = 0;
            o.ot.active = 0;
          }
        });
        break;
    }
    r.itemCount--;
    if (r.itemCount <= 0) r.item = null;
    notify({ type: "use", r, item });
  }

  private release(r: Racer, cast: Toss, racers: Racer[]) {
    const { item, backward } = cast;
    const h = r.heading + r.visualYaw;
    const dir = backward ? -1 : 1;
    const x = r.x - Math.cos(h) * 0.67 + Math.sin(h) * dir * 0.22;
    const z = r.z + Math.sin(h) * 0.67 + Math.cos(h) * dir * 0.22;
    const mesh = throwingProp(item);
    this.group.add(mesh);
    if (item === "oil" || item === "champagne") {
      const oil = item === "oil";
      const endS = r.s + r.vf * 0.32 + (oil ? -5.5 : 11);
      const endLat = clamp(r.lateral, 1 - this.track.halfWidth, this.track.halfWidth - 1);
      this.bottles.push({ owner: r, oil, age: 0, mesh, x, z, y: r.y + 2.05, endS, endLat });
      return;
    }
    const homing = item === "homing";
    const speed = dir > 0 ? Math.max(r.stats.top * 1.3, r.speed + 18) : 30;
    const target = homing ? racers.filter(o => o !== r && !o.finished && o.progress > r.progress)
      .sort((a, b) => a.progress - b.progress)[0] ?? null : null;
    this.tyres.push({
      x, z, y: r.y, idx: r.idx, s: r.s, age: 0, bounces: 0, owner: r, mesh, target, homing,
      vx: Math.sin(r.heading) * dir * speed, vz: Math.cos(r.heading) * dir * speed,
    });
  }

  private updateThrows(dt: number, racers: Racer[], notify: (n: ItemNotice) => void) {
    for (const r of racers) {
      const cast = r.toss;
      if (!cast) continue;
      const held = cast.elapsed < TOSS_RELEASE;
      cast.elapsed += dt;
      if (held && cast.elapsed >= TOSS_RELEASE) this.release(r, cast, racers);
      if (cast.elapsed >= TOSS_DURATION) r.toss = null;
    }
    for (let i = this.bottles.length - 1; i >= 0; i--) {
      const b = this.bottles[i];
      const at = this.track.pose(b.endS, b.endLat);
      b.age += dt;
      const t = Math.min(1, b.age / 0.32);
      b.mesh.position.set(lerp(b.x, at.x, t), lerp(b.y, at.y + 0.38, t) + t * (1 - t) * 6.5, lerp(b.z, at.z, t));
      b.mesh.rotation.set((b.oil ? -1 : 1) * (0.2 + t * 7.5), at.heading, 0.24 + t * 1.8, "YXZ");
      b.mesh.scale.setScalar(0.51 + 0.68 * Math.sin(t * Math.PI));
      if (t < 1) continue;
      b.mesh.removeFromParent();
      this.bottles.splice(i, 1);
      if (b.oil) {
        const mesh = new THREE.Mesh(this.oilGeo, this.oilMat);
        mesh.add(new THREE.Mesh(this.sheenGeo, this.sheenMat));
        mesh.position.set(at.x, at.y + 0.08, at.z);
        mesh.rotation.y = at.heading;
        this.group.add(mesh);
        this.oils.push({ ...at, s: mod(b.endS, this.track.length), lateral: b.endLat, age: 0, owner: b.owner, mesh });
        if (this.oils.length > 24) this.removeOil(0);
      } else {
        let hitPlayer = false;
        for (const o of racers) {
          if (o === b.owner || o.finished || o.progress <= b.owner.progress || o.halo > 0) continue;
          o.champagne = 4.5;
          hitPlayer ||= o.isPlayer;
        }
        notify({ type: "splash", r: b.owner, ...at, hitPlayer });
      }
    }
  }

  private removeTyre(i: number) {
    this.tyres[i].mesh.removeFromParent();
    this.tyres.splice(i, 1);
  }

  private removeOil(i: number) {
    this.oils[i].mesh.removeFromParent();
    this.oils.splice(i, 1);
  }

  update(
    dt: number, time: number, racers: Racer[], wantUse: { r: Racer; backward: boolean }[],
    emit: Emit, notify: (n: ItemNotice) => void,
  ) {
    const track = this.track;
    this.scCooldown -= dt;
    this.padTex.offset.y = -(time * 2.4) % 1;
    for (const { r, backward } of wantUse) this.use(r, racers, backward, notify);

    this.updateThrows(dt, racers, notify);
    this.fuel?.update(dt, time, racers, notify);
    this.tickTimer -= dt;
    const tick = this.tickTimer <= 0;
    if (tick) this.tickTimer = 0.09;
    for (const r of racers) {
      if (r.roll > 0) {
        r.roll -= dt;
        if (r.roll <= 0) {
          r.roll = 0;
          r.item = this.roll(r, racers.length);
          r.itemCount = r.item === "triple" ? 3 : 1;
          notify({ type: "rolled", r, item: r.item });
        } else if (tick) notify({ type: "tick", r });
      }
      if (r.padCooldown <= 0 && r.hop < 0.4) {
        for (const p of this.pads) {
          let ds = mod(r.s - p.s, track.length);
          if (ds > track.length / 2) ds -= track.length;
          if (Math.abs(ds) < 4.2 && Math.abs(r.lateral - p.lateral) < 3.1) {
            r.padCooldown = 1;
            r.applyBoost(0.8, 0.9);
            notify({ type: "pad", r });
          }
        }
      }
    }

    for (const b of this.boxes) {
      if (b.timer > 0) {
        b.timer -= dt;
        const k = clamp(1 - b.timer * 3, 0, 1);
        b.mesh.visible = b.timer <= 0.33;
        b.mesh.scale.setScalar(Math.max(0.01, k));
      } else {
        b.mesh.scale.setScalar(1);
        b.mesh.visible = true;
        for (const r of racers) {
          if ((r.x - b.x) ** 2 + (r.z - b.z) ** 2 < 4.4 && Math.abs(r.y - b.y) < 2.5) {
            b.timer = 2.6;
            b.mesh.visible = false;
            notify({ type: "box", r, x: b.x, y: b.y + 1.3, z: b.z });
            if (!r.item && r.roll <= 0 && !r.finished) r.roll = 1.3;
            break;
          }
        }
      }
      b.mesh.rotation.set(Math.sin(time * 1.4 + b.phase) * 0.35, time * 1.6 + b.phase, Math.cos(time + b.phase) * 0.25);
      b.mesh.position.y = b.y + 1.3 + Math.sin(time * 2.4 + b.phase) * 0.18;
    }

    for (let i = this.oils.length - 1; i >= 0; i--) {
      const o = this.oils[i];
      o.age += dt;
      o.mesh.scale.setScalar(Math.min(1, 0.28 + o.age * 5));
      if (o.age > 45) {
        this.removeOil(i);
        continue;
      }
      for (const r of racers) {
        if (r === o.owner && o.age < 1.2) continue;
        if (r.hop > 0.35 || Math.abs(r.y - o.y) > 2) continue;
        if ((r.x - o.x) ** 2 + (r.z - o.z) ** 2 < 4.2) {
          if (r.spinOut(emit)) notify({ type: "hit", r, by: o.owner, item: "oil", lost: 0 });
          this.removeOil(i);
          break;
        }
      }
    }

    for (let i = this.tyres.length - 1; i >= 0; i--) {
      const t = this.tyres[i];
      t.age += dt;
      if (t.age > (t.homing ? 9 : 7)) {
        this.removeTyre(i);
        continue;
      }
      const speed = Math.hypot(t.vx, t.vz);
      if (t.homing) {
        let tx: number;
        let tz: number;
        const tg = t.target;
        if (tg && (tg.x - t.x) ** 2 + (tg.z - t.z) ** 2 < 24 * 24 && Math.abs(tg.y - t.y) < 3) {
          tx = tg.x;
          tz = tg.z;
        } else {
          const q = track.pose(t.s + 11, track.racing[track.idx(t.s + 11)] * 0.6);
          tx = q.x;
          tz = q.z;
        }
        const h = dampAngle(Math.atan2(t.vx, t.vz), Math.atan2(tx - t.x, tz - t.z), 9, dt);
        t.vx = Math.sin(h) * speed;
        t.vz = Math.cos(h) * speed;
      }
      t.x += t.vx * dt;
      t.z += t.vz * dt;
      const loc = track.locate(t.x, t.z, t.idx);
      t.idx = loc.i;
      t.s = loc.s;
      const side = Math.sign(loc.lateral);
      const bar = (side > 0 ? track.barR[t.idx] : track.barL[t.idx]) - 0.8;
      if (Math.abs(loc.lateral) > bar) {
        const nx = track.rx[t.idx] * side;
        const nz = track.rz[t.idx] * side;
        const vn = t.vx * nx + t.vz * nz;
        t.x -= nx * (Math.abs(loc.lateral) - bar);
        t.z -= nz * (Math.abs(loc.lateral) - bar);
        if (vn > 0) {
          t.vx -= 2 * vn * nx;
          t.vz -= 2 * vn * nz;
          t.bounces++;
        }
      }
      if (t.bounces > 4) {
        this.removeTyre(i);
        continue;
      }
      t.y = track.height(t.s);
      const flight = Math.min(1, t.age / 0.29);
      const height = lerp(2.05, 0.78, flight) + flight * (1 - flight) * 4.25;
      t.mesh.position.set(t.x, t.y + height, t.z);
      t.mesh.scale.setScalar(lerp(0.51, 1, flight));
      t.mesh.rotation.set(t.age * speed * 1.32, Math.atan2(t.vx, t.vz) + 1.16 * (1 - flight), 0.24 * (1 - flight), "YXZ");
      if (t.age < 0.065) continue;

      let dead = false;
      for (const r of racers) {
        if (r === t.owner && t.age < 0.9) continue;
        if (Math.abs(r.y - t.y) > 2.5) continue;
        if ((r.x - t.x) ** 2 + (r.z - t.z) ** 2 < 4.6) {
          if (r.spinOut(emit)) {
            const lost = this.fuel?.scatter(r) ?? 0;
            notify({ type: "hit", r, by: t.owner, item: t.homing ? "homing" : "tyre", lost });
          }
          dead = true;
          break;
        }
      }
      for (let k = this.oils.length - 1; k >= 0 && !dead; k--) {
        const o = this.oils[k];
        if (Math.abs(o.y - t.y) < 2.5 && (o.x - t.x) ** 2 + (o.z - t.z) ** 2 < 2.6) {
          this.removeOil(k);
          dead = true;
        }
      }
      if (dead) this.removeTyre(i);
    }
  }

  dispose() {
    this.fuel?.dispose();
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.group.removeFromParent();
    this.padMat.dispose();
    [this.boxGeo, this.oilGeo, this.sheenGeo].forEach((g) => g.dispose());
    [this.boxMat, this.coreMat, this.oilMat, this.sheenMat].forEach((m) => m.dispose());
    this.padTex.dispose();
  }
}
