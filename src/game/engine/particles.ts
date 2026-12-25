import * as THREE from "three";
import { softDotTexture } from "./textures";

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  size: number; grow: number;
  r: number; g: number; b: number; a: number;
  gravity: number; drag: number;
  streak: boolean;
}

export interface EmitOptions {
  vx?: number; vy?: number; vz?: number;
  life: number; size: number; grow?: number;
  color: [number, number, number]; alpha?: number;
  gravity?: number; drag?: number;
  streak?: boolean;
}

export class ParticleSystem {
  readonly points: THREE.Points;
  private list: Particle[] = [];
  private cursor = 0;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private velocity: Float32Array;
  private material: THREE.ShaderMaterial;

  constructor(private max: number, additive: boolean) {
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.velocity = new Float32Array(max * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aVelocity", new THREE.BufferAttribute(this.velocity, 3).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: softDotTexture() }, scale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aColor; attribute float aSize; uniform float scale; varying vec4 vColor;
        attribute vec3 aVelocity;
        varying vec2 axis;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 velocity = mat3(modelViewMatrix) * aVelocity;
          vec2 projected = velocity.xy - mv.xy * velocity.z / min(-0.1, mv.z);
          axis = length(projected) > 0.01 ? normalize(projected) : vec2(0.0);
          gl_PointSize = clamp(aSize * scale / max(0.5, -mv.z), 0.0, 260.0);
          gl_Position = projectionMatrix * mv;
          vColor.a *= smoothstep(1.5, 6.0, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; varying vec4 vColor; varying vec2 axis;
        void main() {
          float a;
          if (dot(axis,axis) > 0.1) {
            vec2 p = (gl_PointCoord - 0.5) * vec2(2., -2.);
            float side = abs(dot(p, vec2(-axis.y, axis.x)));
            float along = dot(p, axis);
            a = (1.0 - smoothstep(0.035, 0.175, side)) * (1.0 - abs(along));
            a += 0.22 * max(0., 1. - 1.7 * length(p));
          } else a = texture2D(map, gl_PointCoord).a;
          a *= vColor.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb, a);
        }`,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    for (let i = 0; i < max; i++)
      this.list.push({ x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, grow: 0, r: 1, g: 1, b: 1, a: 0, gravity: 0, drag: 0, streak: false });
  }

  setScale(scale: number) {
    this.material.uniforms.scale.value = scale;
  }

  emit(x: number, y: number, z: number, o: EmitOptions) {
    const p = this.list[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    p.x = x; p.y = y; p.z = z;
    p.vx = o.vx ?? 0; p.vy = o.vy ?? 0; p.vz = o.vz ?? 0;
    p.life = p.max = o.life;
    p.size = o.size; p.grow = o.grow ?? 0;
    [p.r, p.g, p.b] = o.color;
    p.a = o.alpha ?? 1;
    p.gravity = o.gravity ?? 0;
    p.drag = o.drag ?? 0;
    p.streak = !!o.streak;
  }

  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      const p = this.list[i];
      if (p.life <= 0) {
        this.size[i] = 0;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      p.life -= dt;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt;
      const t = Math.max(0, p.life / p.max);
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.g; this.col[i * 4 + 2] = p.b;
      this.col[i * 4 + 3] = p.a * Math.min(1, t * 2);
      this.velocity[i * 3] = p.streak ? p.vx : 0;
      this.velocity[i * 3 + 1] = p.streak ? p.vy : 0;
      this.velocity[i * 3 + 2] = p.streak ? p.vz : 0;
      this.size[i] = p.life > 0 ? p.size : 0;
    }
    const g = this.points.geometry;
    (g.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute("aColor") as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute("aSize") as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute("aVelocity") as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

/** Ślady opon w buforze cyklicznym. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private cursor = 0;
  private last = new Map<number, [number, number, number, number, number, number]>();

  constructor(private max = 1400) {
    this.pos = new Float32Array(max * 6 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: "#050506", transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** key: unikalny identyfikator koła; dir: kierunek jazdy (do wyznaczenia szerokości). */
  add(key: number, x: number, y: number, z: number, dx: number, dz: number, width = 0.22) {
    const lx = x - dz * width;
    const lz = z + dx * width;
    const rx = x + dz * width;
    const rz = z - dx * width;
    const prev = this.last.get(key);
    this.last.set(key, [lx, y, lz, rx, y, rz]);
    if (!prev || Math.hypot(prev[0] - lx, prev[2] - lz) > 4) return;
    const o = this.cursor * 18;
    this.pos.set([prev[0], prev[1], prev[2], prev[3], prev[4], prev[5], lx, y, lz, prev[3], prev[4], prev[5], rx, y, rz, lx, y, lz], o);
    this.cursor = (this.cursor + 1) % this.max;
    (this.mesh.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }

  stop(key: number) {
    this.last.delete(key);
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private data: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; s: THREE.Vector3 }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(private center: THREE.Vector3, private spread: number, count = 320) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.16, 0.26),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      count,
    );
    const colors = ["#ff3b5c", "#ffd23f", "#3fa7ff", "#41d97b", "#b86bff", "#ffffff", "#ff8a1f"];
    for (let i = 0; i < count; i++) {
      this.data.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6) });
      this.reset(i, Math.random() * 12);
      this.mesh.setColorAt(i, new THREE.Color(colors[i % colors.length]));
    }
    this.mesh.frustumCulled = false;
  }

  setCenter(c: THREE.Vector3) {
    this.center.copy(c);
    this.data.forEach((_, i) => this.reset(i, Math.random() * 10));
  }

  private reset(i: number, extraHeight: number) {
    const d = this.data[i];
    d.p.set(this.center.x + (Math.random() - 0.5) * this.spread, this.center.y + 7 + extraHeight, this.center.z + (Math.random() - 0.5) * this.spread);
    d.v.set((Math.random() - 0.5) * 1.2, -1.4 - Math.random() * 1.6, (Math.random() - 0.5) * 1.2);
  }

  update(dt: number, t: number) {
    this.data.forEach((d, i) => {
      d.p.addScaledVector(d.v, dt);
      d.p.x += Math.sin(t * 3 + d.s.x) * dt * 0.8;
      if (d.p.y < this.center.y - 0.5) this.reset(i, Math.random() * 3);
      d.r.set(d.s.x + t * d.s.y, d.s.y + t * d.s.z * 0.5, d.s.z);
      this.q.setFromEuler(d.r);
      this.m.compose(d.p, this.q, this.one);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}
