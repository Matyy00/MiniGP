import * as THREE from "three";
import type { TrackDef } from "../data/tracks";
import { mulberry32 } from "../core/math";

/** Feta po przekroczeniu mety przez lidera. */
export type Celebration = "fireworks" | "crowd";

export const celebrationOf = (def: TrackDef): Celebration =>
  def.celebration ?? (def.theme.night ? "fireworks" : "crowd");

const MAX = 1600;
const BURST = 78;

interface Shell {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  fuse: number;
  color: THREE.Color;
  trail: number;
}

/**
 * Fajerwerki nad torem: rakiety startują zza band, wznoszą się i rozkwitają
 * na niebie. Cząstki są w HDR (kanały > 1), więc bloom robi z nich prawdziwą
 * poświatę, a jedna lampa błyskowa oświetla trybuny i asfalt.
 */
export class Fireworks {
  readonly group = new THREE.Group();
  private geo = new THREE.BufferGeometry();
  private px = new Float32Array(MAX);
  private py = new Float32Array(MAX);
  private pz = new Float32Array(MAX);
  private vx = new Float32Array(MAX);
  private vy = new Float32Array(MAX);
  private vz = new Float32Array(MAX);
  private cr = new Float32Array(MAX);
  private cg = new Float32Array(MAX);
  private cb = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private full = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private size = new Float32Array(MAX);
  private alive = 0;
  private shells: Shell[] = [];
  private rnd = mulberry32(90210);
  private light: THREE.PointLight;
  private show = 0;
  private next = 0;
  private clock = 0;
  private origin = new THREE.Vector3();
  private side = new THREE.Vector3(1, 0, 0);
  private kick = 0;

  constructor() {
    const pos = new Float32Array(MAX * 3);
    const col = new Float32Array(MAX * 3);
    const size = new Float32Array(MAX);
    const alpha = new Float32Array(MAX);
    this.geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (460.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r2 = dot(d, d);
          if (r2 > 0.25) discard;
          float a = smoothstep(0.25, 0.0, r2);
          gl_FragColor = vec4(vColor * (0.5 + 1.9 * a), a * vAlpha);
        }`,
    });
    const points = new THREE.Points(this.geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 4;
    this.group.add(points);
    this.light = new THREE.PointLight("#ffd9a8", 0, 320, 1.7);
    this.group.add(this.light);
  }

  /** Ustawia miejsce pokazu (środek prostej startowej i kierunek "w bok"). */
  place(x: number, z: number, sx: number, sz: number) {
    this.origin.set(x, 0, z);
    const len = Math.hypot(sx, sz) || 1;
    this.side.set(sx / len, 0, sz / len);
  }

  /** Odpala pokaz na `seconds` sekund. */
  start(seconds = 10) {
    this.show = Math.max(this.show, seconds);
    this.next = 0;
  }

  get active() {
    return this.show > 0 || this.shells.length > 0;
  }

  private spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    color: THREE.Color, life: number, size: number, grav: number, drag: number,
  ) {
    if (this.alive >= MAX) return;
    const i = this.alive++;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.cr[i] = color.r; this.cg[i] = color.g; this.cb[i] = color.b;
    this.life[i] = life; this.full[i] = life;
    this.size[i] = size; this.grav[i] = grav; this.drag[i] = drag;
  }

  private launch() {
    const r = this.rnd();
    const spread = 46 + this.rnd() * 70;
    const back = 30 + this.rnd() * 90;
    const hue = [[1.0, 0.32, 0.3], [1.0, 0.78, 0.28], [0.35, 0.62, 1.0], [0.55, 1.0, 0.5], [0.95, 0.4, 1.0], [1.0, 1.0, 0.92]][Math.floor(r * 6)];
    const color = new THREE.Color(hue[0], hue[1], hue[2]).multiplyScalar(2.6 + this.rnd() * 1.4);
    const x = this.origin.x + this.side.x * (this.rnd() < 0.5 ? -spread : spread) + (this.rnd() - 0.5) * 40;
    const z = this.origin.z + this.side.z * (this.rnd() < 0.5 ? -spread : spread) - back * 0.35;
    this.shells.push({
      x, y: this.origin.y + 1, z,
      vx: (this.rnd() - 0.5) * 5, vy: 46 + this.rnd() * 17, vz: (this.rnd() - 0.5) * 5,
      fuse: 0.95 + this.rnd() * 0.5, color, trail: 0,
    });
  }

  private burst(s: Shell) {
    const { color, x, y, z } = s;
    const count = BURST;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 * (1 + Math.floor(this.rnd() * 2) * 0.5);
      const b = Math.acos(2 * this.rnd() - 1);
      const sp = 15 + this.rnd() * 13;
      const px = Math.sin(b) * Math.cos(a);
      const pz = Math.sin(b) * Math.sin(a);
      const py = Math.cos(b);
      const tint = color.clone().offsetHSL((this.rnd() - 0.5) * 0.06, 0, (this.rnd() - 0.5) * 0.12);
      this.spawn(x, y, z, px * sp, py * sp, pz * sp, tint, 1.15 + this.rnd() * 0.85, 2.6 + this.rnd() * 1.6, 8.6, 0.972);
    }
    // iskry "złotego deszczu"
    for (let k = 0; k < 26; k++) {
      const a = this.rnd() * Math.PI * 2;
      const sp = 4 + this.rnd() * 8;
      const gold = new THREE.Color(1.5, 1.05, 0.45);
      this.spawn(x, y, z, Math.cos(a) * sp, (this.rnd() - 0.2) * 6, Math.sin(a) * sp, gold, 1.8 + this.rnd(), 1.9, 5.2, 0.985);
    }
    this.light.position.set(x, y, z);
    this.kick = Math.max(this.kick, 1);
    this.light.color.copy(color);
  }

  update(dt: number) {
    this.clock += dt;
    if (this.show > 0) {
      this.show -= dt;
      this.next -= dt;
      if (this.next <= 0) {
        this.launch();
        this.next = 0.42 + this.rnd() * 0.5;
      }
    }
    // rakiety
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.fuse -= dt;
      s.vy -= 16 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.trail -= dt;
      if (s.trail <= 0) {
        s.trail = 0.018;
        this.spawn(s.x, s.y, s.z, (this.rnd() - 0.5) * 1.4, -1.6 - this.rnd(), (this.rnd() - 0.5) * 1.4,
          s.color.clone().multiplyScalar(0.55), 0.34, 1.7, 1.4, 0.94);
      }
      if (s.fuse <= 0) {
        this.burst(s);
        this.shells.splice(i, 1);
      }
    }
    // cząstki
    for (let i = this.alive - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = --this.alive;
        if (i !== last) {
          this.px[i] = this.px[last]; this.py[i] = this.py[last]; this.pz[i] = this.pz[last];
          this.vx[i] = this.vx[last]; this.vy[i] = this.vy[last]; this.vz[i] = this.vz[last];
          this.cr[i] = this.cr[last]; this.cg[i] = this.cg[last]; this.cb[i] = this.cb[last];
          this.life[i] = this.life[last]; this.full[i] = this.full[last];
          this.drag[i] = this.drag[last]; this.grav[i] = this.grav[last]; this.size[i] = this.size[last];
        }
        continue;
      }
      const d = Math.pow(this.drag[i], dt * 60);
      this.vx[i] *= d; this.vz[i] *= d;
      this.vy[i] = this.vy[i] * d - this.grav[i] * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
    }
    // bufory
    const pos = this.geo.getAttribute("position") as THREE.BufferAttribute;
    const col = this.geo.getAttribute("aColor") as THREE.BufferAttribute;
    const size = this.geo.getAttribute("aSize") as THREE.BufferAttribute;
    const alpha = this.geo.getAttribute("aAlpha") as THREE.BufferAttribute;
    const p = pos.array as Float32Array;
    const c = col.array as Float32Array;
    const s = size.array as Float32Array;
    const a = alpha.array as Float32Array;
    for (let i = 0; i < this.alive; i++) {
      const k = this.life[i] / this.full[i];
      p[i * 3] = this.px[i];
      p[i * 3 + 1] = this.py[i];
      p[i * 3 + 2] = this.pz[i];
      const fade = Math.min(1, k * 1.7);
      c[i * 3] = this.cr[i] * fade;
      c[i * 3 + 1] = this.cg[i] * fade;
      c[i * 3 + 2] = this.cb[i] * fade;
      s[i] = this.size[i] * (0.35 + 0.65 * k);
      a[i] = Math.min(1, k * 1.5);
    }
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = alpha.needsUpdate = true;
    this.geo.setDrawRange(0, this.alive);
    this.kick = Math.max(0, this.kick - dt * 2.4);
    this.light.intensity = this.kick * 900;
  }

  dispose() {
    this.geo.dispose();
    (this.geo as THREE.BufferGeometry & { dispose(): void }).dispose();
    const points = this.group.children[0] as THREE.Points;
    (points.material as THREE.Material).dispose();
  }
}
