import * as THREE from "three";
import { clamp, lerp, smoothstep } from "../core/math";
import { CAN_LIMIT, type Racer } from "./physics";
import { canGeometry } from "./itemModels";
import type { ItemNotice } from "./items";
import type { TrackModel, TrackPose } from "./trackModel";

interface Drop {
  owner: Racer;
  startS: number;
  startLat: number;
  s: number;
  lat: number;
  age: number;
}

type Pickup = { pose: TrackPose; wait: number; phase: number; drop?: Drop };
const CAPACITY = 96;
const AIR_TIME = 0.74;
const LIFE = 11;

export class CanisterField {
  readonly root = new THREE.Group();
  readonly pickups: Pickup[] = [];
  private cans = new THREE.InstancedMesh(canGeometry(), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.35, metalness: 0.16, emissive: "#690c04",
  }), CAPACITY);
  private rings = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.51, 0.65, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1, 0.12), depthWrite: false, transparent: true, opacity: 0.76 }), CAPACITY,
  );
  private transform = new THREE.Object3D();

  constructor(private track: TrackModel) {
    this.cans.castShadow = true;
    for (const mesh of [this.cans, this.rings]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(mesh);
    }
    const obstacles = [...track.def.items, ...track.def.boosts].map(f => f * track.length);
    const n = Math.round(track.length / 108);
    for (let i = 0; i < n; i++) {
      let s = (i + 0.42) * track.length / n;
      while (obstacles.some(at => Math.abs(at - s) < 15)) s += 17;
      const line = track.racing[track.idx(s)] * 0.36;
      for (const offset of i % 3 === 1 ? [0] : [-3, 3]) {
        this.pickups.push({ pose: track.pose(s, line + offset), wait: 0, phase: i + offset });
      }
    }
  }

  scatter(r: Racer) {
    const lost = r.spillFuel();
    for (let k = 0; k < lost; k++) {
      if (this.pickups.length === CAPACITY) {
        const oldest = this.pickups.findIndex(p => p.drop);
        if (oldest < 0) break;
        this.pickups.splice(oldest, 1);
      }
      const side = k % 2 ? 1 : -1;
      const s = r.s + clamp(r.speed * 0.46, 3, 14) + (k - lost / 2) * 2.1;
      const lat = clamp(r.lateral * 0.6 + side * (2.5 + k * 0.95), 1 - this.track.halfWidth, this.track.halfWidth - 1);
      this.pickups.push({
        pose: this.track.pose(s, lat), phase: k * 1.6, wait: 0,
        drop: { owner: r, startS: r.s, startLat: r.lateral, s, lat, age: 0 },
      });
    }
    return lost;
  }

  update(dt: number, time: number, racers: Racer[], notify: (event: ItemNotice) => void) {
    const obj = this.transform;
    const player = racers.find(r => r.isPlayer);
    let count = 0, rings = 0;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      const d = p.drop;
      p.wait = Math.max(0, p.wait - dt);
      if (p.wait > 0) continue;
      if (d) d.age += dt;
      if (d && d.age > LIFE) {
        this.pickups.splice(i, 1);
        continue;
      }
      const flight = d ? Math.min(1, d.age / AIR_TIME) : 1;
      // Interpolate along the circuit rather than tunnelling through hairpin walls.
      const t = flight * (2 - flight);
      const at = d && flight < 1
        ? this.track.pose(lerp(d.startS, d.s, t), lerp(d.startLat, d.lat, t)) : p.pose;
      const receiver = flight === 1 && racers.find(r =>
        !r.finished && !r.spin.time && r.canisters < CAN_LIMIT && !(d && r === d.owner && d.age < 1.45) &&
        (r.x - at.x) ** 2 + (r.z - at.z) ** 2 < 3.55 && Math.abs(r.y - at.y) < 2.25,
      );
      if (receiver) {
        receiver.canisters++;
        if (d) this.pickups.splice(i, 1);
        else p.wait = 3.6;
        notify({ type: "fuel", r: receiver, x: at.x, y: at.y + 1, z: at.z });
        continue;
      }
      if (player && (player.x - at.x) ** 2 + (player.z - at.z) ** 2 > 215 * 215) continue;
      const phase = 2.65 * time + p.phase;
      const size = d ? 1 - smoothstep(LIFE - 0.65, LIFE, d.age) : 1;
      const bounce = d && d.age > AIR_TIME ? Math.abs(Math.sin((d.age - AIR_TIME) * 11)) * Math.max(0, 0.48 - (d.age - AIR_TIME)) : 0;
      obj.scale.setScalar(size);
      obj.position.set(at.x, at.y + 1.03 + 0.12 * Math.sin(phase) + 8 * flight * (1 - flight) + bounce, at.z);
      obj.rotation.set(Math.PI * 2 * flight, at.heading + Math.sin(phase) * 0.58 + 6.28 * flight, 0.11 * Math.sin(phase * 1.2));
      obj.updateMatrix();
      this.cans.setMatrixAt(count++, obj.matrix);
      if (flight === 1) {
        obj.rotation.set(0, 0, 0);
        obj.position.y = at.y + 0.109;
        obj.updateMatrix();
        this.rings.setMatrixAt(rings++, obj.matrix);
      }
    }
    this.cans.count = count;
    this.rings.count = rings;
    this.cans.instanceMatrix.needsUpdate = this.rings.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    for (const mesh of [this.cans, this.rings]) {
      mesh.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
  }
}