import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { box, colored, type Vec } from "./meshParts";
import { ThrowArm } from "./itemModels";
import type { Toss } from "./physics";
import type { Team } from "../data/teams";
import type { Driver } from "../data/drivers";
import { carShadowTexture, DECALS, decalTexture, helmetTexture, LIVERY_REGIONS, liveryTexture, softDotTexture, visorTexture } from "./textures";

export interface Section {
  z: number;
  w: number;
  yb: number;
  yt: number;
  n?: number;
  x?: number;
}

/** Gładka bryła rozpięta na superelipsach (przekroje wzdłuż osi Z). */
export function loft(sections: Section[], segments = 28, region: [number, number] = [0, 1]) {
  const s = [...sections].sort((a, b) => a.z - b.z);
  const zMin = s[0].z;
  const zMax = s[s.length - 1].z;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ring = (sec: Section) => {
    const n = sec.n ?? 3;
    const pts: [number, number, number][] = [];
    for (let j = 0; j <= segments; j++) {
      const t = (j / segments) * Math.PI * 2;
      const c = Math.cos(t);
      const sn = Math.sin(t);
      pts.push([
        (sec.x ?? 0) + (sec.w / 2) * Math.sign(c) * Math.pow(Math.abs(c), 2 / n),
        (sec.yb + sec.yt) / 2 + ((sec.yt - sec.yb) / 2) * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n),
        sec.z,
      ]);
    }
    return pts;
  };
  const vOf = (z: number) => (z - zMin) / (zMax - zMin);
  s.forEach((sec) =>
    ring(sec).forEach(([x, y, z], j) => {
      pos.push(x, y, z);
      uv.push(region[0] + (j / segments) * region[1], vOf(z));
    }),
  );
  const R = segments + 1;
  for (let i = 0; i < s.length - 1; i++)
    for (let j = 0; j < segments; j++) {
      const a = i * R + j;
      idx.push(a, a + 1, a + R, a + 1, a + R + 1, a + R);
    }
  [s[0], s[s.length - 1]].forEach((sec, k) => {
    const base = pos.length / 3;
    const capU = region[0] + region[1] * 0.75;
    pos.push(sec.x ?? 0, (sec.yb + sec.yt) / 2, sec.z);
    uv.push(capU, vOf(sec.z));
    ring(sec).forEach(([x, y, z]) => {
      pos.push(x, y, z);
      uv.push(capU, vOf(z));
    });
    for (let j = 0; j < segments; j++) {
      if (k === 0) idx.push(base, base + 2 + j, base + 1 + j);
      else idx.push(base, base + 1 + j, base + 2 + j);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.getAttribute("normal") as THREE.BufferAttribute;
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  for (let i = 0; i < s.length; i++) {
    const a = i * R;
    const b = a + segments;
    va.fromBufferAttribute(nrm, a).add(vb.fromBufferAttribute(nrm, b)).normalize();
    nrm.setXYZ(a, va.x, va.y, va.z);
    nrm.setXYZ(b, va.x, va.y, va.z);
  }
  return geo;
}

/** Płaska płyta o obrysie w płaszczyźnie (z, y), grubość wzdłuż X. */
function sidePlate(points: [number, number][], thickness: number) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
  g.translate(0, 0, -thickness / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

function arm(a: Vec, b: Vec, r = 0.035) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  const m = va.add(vb).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}

export const WHEELS = {
  front: { r: 0.5, w: 0.46, x: 1.03, z: 1.42 },
  rear: { r: 0.58, w: 0.62, x: 1.07, z: -1.28 },
};

function wheelGeometry(R: number, W: number, stripe: string, accent: string) {
  const rimR = R * 0.6;
  const profile = [
    [rimR, -W * 0.45], [R * 0.8, -W * 0.5], [R * 0.92, -W * 0.49], [R * 0.98, -W * 0.41], [R, -W * 0.3],
    [R, W * 0.3], [R * 0.98, W * 0.41], [R * 0.92, W * 0.49], [R * 0.8, W * 0.5], [rimR, W * 0.45],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const parts: THREE.BufferGeometry[] = [colored(new THREE.LatheGeometry(profile, 36), "#1b1b21", undefined, [0, 0, Math.PI / 2])];
  parts.push(colored(new THREE.CylinderGeometry(rimR * 1.02, rimR * 1.02, W * 0.86, 24, 1, true), "#2a2c33", undefined, [0, 0, Math.PI / 2]));
  for (const s of [1, -1]) {
    const face: Vec = [0, (s * Math.PI) / 2, 0];
    parts.push(colored(new THREE.RingGeometry(R * 0.75, R * 0.824, 36), stripe, [s * (W * 0.503), 0, 0], face));
    parts.push(colored(new THREE.RingGeometry(R * 0.86, R * 0.875, 36), "#6b6971", [s * (W * 0.50), 0, 0], face));
    for (const offset of [0.12, 0.29]) {
      parts.push(colored(new THREE.CylinderGeometry(R + 0.001, R + 0.001, 0.013, 36, 1, true), "#0b0d12", [s * W * offset, 0, 0], [0, 0, Math.PI / 2]));
    }
    parts.push(colored(new THREE.CircleGeometry(rimR, 24), "#34363e", [s * W * 0.36, 0, 0], face));
    parts.push(colored(new THREE.TorusGeometry(rimR * 0.92, R * 0.042, 6, 28), "#acaeb9", [s * W * 0.45, 0, 0], face));
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const spoke = new THREE.BoxGeometry(0.052, rimR * 0.9, R * 0.064);
      spoke.translate(0, rimR * 0.45, 0);
      parts.push(colored(spoke, k % 2 ? "#667181" : "#a2a9b8", [s * W * 0.4, 0, 0], [a, 0, 0]));
    }
    parts.push(colored(new THREE.CylinderGeometry(R * 0.15, R * 0.18, 0.08, 14), accent, [s * W * 0.47, 0, 0], [0, 0, Math.PI / 2]));
    parts.push(colored(new THREE.CylinderGeometry(0.048, 0.048, 0.025, 6), "#1e2736", [s * (W * 0.47 + 0.046), 0, 0], [0, 0, Math.PI / 2]));
  }
  return mergeGeometries(parts)!;
}

function bodyGeometry() {
  const nose = loft(
    [
      { z: 2.46, w: 0.2, yb: 0.36, yt: 0.5, n: 2.4 },
      { z: 2.3, w: 0.34, yb: 0.33, yt: 0.58, n: 2.6 },
      { z: 1.85, w: 0.47, yb: 0.31, yt: 0.68 },
      { z: 1.35, w: 0.62, yb: 0.29, yt: 0.8, n: 3.2 },
      { z: 0.75, w: 0.84, yb: 0.25, yt: 0.9, n: 3.4 },
      { z: 0.4, w: 0.92, yb: 0.24, yt: 0.9, n: 3.4 },
      { z: -0.45, w: 0.94, yb: 0.24, yt: 0.87, n: 3.4 },
      { z: -0.9, w: 0.84, yb: 0.26, yt: 0.82 },
    ],
    36,
    LIVERY_REGIONS.nose,
  );
  const cover = loft(
    [
      { z: -0.46, w: 0.4, yb: 0.72, yt: 1.37, n: 2.3 },
      { z: -0.66, w: 0.5, yb: 0.62, yt: 1.4, n: 2.5 },
      { z: -1.0, w: 0.72, yb: 0.45, yt: 1.2, n: 2.8 },
      { z: -1.5, w: 0.66, yb: 0.34, yt: 0.98 },
      { z: -2.02, w: 0.36, yb: 0.38, yt: 0.72 },
    ],
    28,
    LIVERY_REGIONS.cover,
  );
  const pods = [1, -1].map((s) =>
    loft(
      [
        { x: s * 0.62, z: 0.56, w: 0.42, yb: 0.3, yt: 0.66, n: 4 },
        { x: s * 0.62, z: 0.32, w: 0.55, yb: 0.25, yt: 0.75, n: 4 },
        { x: s * 0.62, z: -0.4, w: 0.56, yb: 0.24, yt: 0.73, n: 3.6 },
        { x: s * 0.6, z: -1.05, w: 0.45, yb: 0.25, yt: 0.6 },
        { x: s * 0.52, z: -1.62, w: 0.2, yb: 0.3, yt: 0.45 },
      ],
      28,
      LIVERY_REGIONS.pod,
    ),
  );
  return mergeGeometries([nose, cover, ...pods])!;
}

function partsGeometry(team: Team) {
  const { primary: P, secondary: S, accent: A, accent2: A2 } = team;
  const carbon = "#1b1c21";
  const dark = "#08090b";
  const metal = "#8c929c";
  const out: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, c: THREE.ColorRepresentation, p?: Vec, r?: Vec, s?: Vec) => out.push(colored(g, c, p, r, s));

  // podłoga
  const floor = new THREE.Shape(
    ([[0.34, 1.3], [0.8, 0.62], [0.9, -0.7], [0.66, -1.78], [-0.66, -1.78], [-0.9, -0.7], [-0.8, 0.62], [-0.34, 1.3]] as [number, number][])
      .map(([x, z]) => new THREE.Vector2(x, -z)),
  );
  add(new THREE.ExtrudeGeometry(floor, { depth: 0.09, bevelEnabled: false }), carbon, [0, 0.18, 0], [-Math.PI / 2, 0, 0]);

  // kokpit
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 28), dark, [0, 0.89, 0.03], undefined, [1, 1, 1.45]);
  const rim = new THREE.CatmullRomCurve3(
    Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * 0.31, 0.9 + Math.max(0, -Math.sin(a)) * 0.07, 0.03 + Math.sin(a) * 0.45);
    }),
    true,
  );
  add(new THREE.TubeGeometry(rim, 40, 0.045, 8, true), team.livery === "halves" ? carbon : A);

  // przednie skrzydło
  add(box(2.36, 0.07, 0.46), carbon, [0, 0.2, 2.36]);
  add(box(2.36, 0.055, 0.09), A, [0, 0.205, 2.6]);
  for (const s of [1, -1]) {
    add(box(0.88, 0.05, 0.25), P, [s * 0.72, 0.31, 2.22], [-0.38, 0, 0]);
    add(box(0.8, 0.04, 0.13), S, [s * 0.76, 0.4, 2.08], [-0.55, 0, 0]);
    add(sidePlate([[2.04, 0.13], [2.66, 0.13], [2.63, 0.3], [2.4, 0.52], [2.08, 0.52]], 0.07), carbon, [s * 1.22, 0, 0]);
    add(new THREE.BoxGeometry(0.06, 0.19, 0.33), carbon, [s * 0.49, 0.307, 2.25], [0.12, 0, 0]);
    add(new THREE.BoxGeometry(0.09, 0.04, 0.55), P, [s * 1.22, 0.15, 2.36]);
    add(box(0.05, 0.22, 0.16), carbon, [s * 0.11, 0.3, 2.32]);
  }

  // tylne skrzydło
  add(box(1.68, 0.09, 0.46), S, [0, 1.32, -2.02], [0.12, 0, 0]);
  add(box(1.68, 0.33, 0.074), carbon, [0, 1.39, -2.33], [0.28, 0, 0]);
  add(box(1.68, 0.044, 0.15), A, [0, 1.56, -2.28], [0.28, 0, 0]);
  add(box(1.68, 0.038, 0.10), P, [0, 1.22, -2.38]);
  for (const s of [1, -1]) add(sidePlate([[-1.72, 0.7], [-2.34, 0.58], [-2.44, 1.6], [-1.86, 1.6], [-1.72, 1.3]], 0.075), P, [s * 0.87, 0, 0]);
  add(box(0.1, 0.72, 0.18), carbon, [0, 0.98, -2.0]);
  add(box(1.62, 0.05, 0.2), carbon, [0, 0.66, -2.12]);
  add(box(1.15, 0.2, 0.36), carbon, [0, 0.3, -1.84]);
  for (let i = -3; i <= 3; i++) {
    add(new THREE.BoxGeometry(0.035, 0.21, 0.53), dark, [i * 0.205, 0.25, -1.96], [0.14, 0.05 * i, 0]);
  }
  for (const s of [-1, 1]) {
    add(arm([s * 0.57, 0.58, -1.36], [s * 0.36, 0.4, -1.99], 0.04), metal);
    add(arm([s * 0.33, 0.5, -1.93], [s * 0.21, 1.3, -2.15], 0.042), dark);
    add(new THREE.BoxGeometry(0.66, 0.035, 0.075), P, [s * 0.47, 0.69, -2.19]);
    for (const h of [0.85, 1.5]) add(new THREE.CylinderGeometry(0.023, 0.023, 0.018, 8), metal, [s * 0.926, h, -2.25], [0, 0, Math.PI / 2]);
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.195, 0.023, 0.042), dark, [s * 0.633, 0.742 - i * 0.004, 0.08 - i * 0.096], [0.12, s * 0.17, 0]);
  }
  add(box(0.285, 0.215, 0.22), dark, [0, 0.39, -2.08]);
  add(new THREE.CylinderGeometry(0.1, 0.11, 0.3, 14), metal, [0, 0.64, -2.05], [Math.PI / 2, 0, 0]);
  add(new THREE.TorusGeometry(0.1, 0.018, 6, 20), "#b4a8a2", [0, 0.64, -2.199]);
  add(new THREE.CircleGeometry(0.075, 14), dark, [0, 0.64, -2.202], [0, Math.PI, 0]);

  // płetwa rekina
  add(sidePlate([[-0.72, 1.1], [-0.95, 1.33], [-1.74, 1.2], [-1.86, 0.82]], 0.035), team.livery === "split" ? S : P);

  // wloty powietrza
  add(new THREE.CircleGeometry(0.12, 20), dark, [0, 1.17, -0.448], undefined, [1, 1.3, 1]);
  add(new THREE.TorusGeometry(0.13, 0.025, 6, 24), A, [0, 1.17, -0.45], undefined, [1, 1.3, 1]);
  for (const s of [1, -1]) add(box(0.3, 0.22, 0.03, 0.08), dark, [s * 0.63, 0.5, 0.565]);

  // zawieszenie
  for (const s of [1, -1]) {
    add(arm([s * 0.2, 0.4, 1.78], [s * 0.86, 0.46, 1.44]), carbon);
    add(arm([s * 0.3, 0.45, 1.05], [s * 0.86, 0.46, 1.4]), carbon);
    add(arm([s * 0.24, 0.72, 1.4], [s * 0.86, 0.64, 1.42]), carbon);
    add(arm([s * 0.3, 0.75, 1.2], [s * 0.82, 0.4, 1.45], 0.028), metal);
    add(arm([s * 0.4, 0.4, -0.95], [s * 0.82, 0.52, -1.28], 0.042), carbon);
    add(arm([s * 0.3, 0.72, -1.5], [s * 0.82, 0.68, -1.28], 0.042), carbon);
    add(arm([s * 0.25, 0.55, -1.75], [s * 0.82, 0.55, -1.3], 0.035), carbon);
    // lusterka
    add(arm([s * 0.36, 0.86, 0.5], [s * 0.6, 0.99, 0.48], 0.025), carbon);
    add(box(0.23, 0.12, 0.13, 0.05), P, [s * 0.68, 1.01, 0.48]);
    add(box(0.18, 0.085, 0.01), "#9fc7ff", [s * 0.68, 1.01, 0.412]);
  }

  // T-cam
  add(box(0.05, 0.2, 0.09), carbon, [0, 1.46, -0.64]);
  add(box(0.34, 0.055, 0.1), carbon, [0, 1.57, -0.64]);
  for (const s of [1, -1]) add(box(0.065, 0.06, 0.105), A2, [s * 0.15, 1.57, -0.64]);

  // tułów kierowcy i kierownica
  add(
    loft([
      { z: -0.33, w: 0.5, yb: 0.6, yt: 1.02, n: 2.6 },
      { z: -0.1, w: 0.56, yb: 0.6, yt: 1.08, n: 2.4 },
      { z: 0.12, w: 0.36, yb: 0.65, yt: 0.95, n: 2.4 },
    ], 18),
    lumSuit(P),
  );
  add(new THREE.TorusGeometry(0.13, 0.03, 8, 20), carbon, [0, 1.0, 0.31], [-0.35, 0, 0]);
  add(new THREE.SphereGeometry(0.095, 10, 8), carbon, [0.14, 1.01, 0.3]);
  add(arm([0.24, 0.96, -0.08], [0.15, 1.0, 0.28], 0.084), lumSuit(P));

  for (const s of [1, -1]) {
    // osłony nad przednimi kołami (2022+) — wiszą nad oponą, nie dotykają jej
    add(box(0.34, 0.026, 0.78, 0.06), carbon, [s * 0.99, 1.07, 1.42], [0.05, 0, -s * 0.06]);
    add(box(0.3, 0.05, 0.03), A, [s * 0.99, 1.075, 1.8], [0.05, 0, -s * 0.06]);
    add(box(0.22, 0.04, 0.1), carbon, [s * 0.8, 1.04, 1.1], [0.05, 0, -s * 0.06]);
    // kanały hamulcowe przy tarczach
    add(box(0.15, 0.26, 0.3, 0.05), dark, [s * 0.78, 0.44, 1.34]);
    add(box(0.14, 0.22, 0.26, 0.05), dark, [s * 0.78, 0.5, -1.2]);
    // kierownice strug (bargeboardy)
    add(box(0.02, 0.3, 0.34, 0.02), carbon, [s * 0.7, 0.5, 1.12], [0, 0, s * 0.2]);
    add(box(0.02, 0.24, 0.24, 0.02), P, [s * 0.76, 0.46, 1.02], [0, 0, s * 0.28]);
    // kamerki na nosie + rurka pitota
    add(box(0.075, 0.07, 0.17, 0.03), dark, [s * 0.29, 0.57, 2.06], [0.1, 0, -s * 0.18]);
    add(box(0.02, 0.05, 0.02), carbon, [s * 0.22, 0.55, 2.02]);
  }
  add(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 6), metal, [0, 0.63, 2.16], [Math.PI / 2.1, 0, 0]);
  // światło deszczowe
  add(box(0.11, 0.05, 0.02), "#ff3a24", [0, 0.44, -2.192]);
  return mergeGeometries(out)!;
}

function lumSuit(c: string) {
  return new THREE.Color(c).multiplyScalar(0.8);
}

// At racing distance a single mesh replaces the driver, suspension and wheels.
function distantCar(team: Team, driver: Driver) {
  const parts = [
    colored(new THREE.BoxGeometry(1.62, 0.62, 2.2), team.primary, [0, 0.54, -0.46]),
    colored(new THREE.BoxGeometry(0.59, 0.49, 2.42), team.primary, [0, 0.55, 1.13]),
    colored(new THREE.BoxGeometry(2.45, 0.2, 0.45), team.accent, [0, 0.26, 2.34]),
    colored(new THREE.BoxGeometry(1.74, 0.36, 0.53), team.secondary, [0, 1.39, -2.06]),
    colored(new THREE.BoxGeometry(1.78, 0.09, 0.56), team.accent, [0, 1.57, -2.06]),
    colored(new THREE.BoxGeometry(0.47, 0.78, 1.5), team.primary, [0, 0.94, -1.28], [-0.32, 0, 0]),
    colored(new THREE.IcosahedronGeometry(0.44, 0), driver.helmet.base, [0, 1.32, 0]),
    colored(new THREE.BoxGeometry(0.63, 0.23, 0.21), "#161b3e", [0, 1.33, 0.33]),
  ];
  for (const s of [-1, 1]) {
    parts.push(colored(new THREE.BoxGeometry(0.1, 0.75, 0.56), team.primary, [s * 0.84, 1.18, -2.06]));
    for (const w of Object.values(WHEELS)) {
      parts.push(colored(new THREE.CylinderGeometry(w.r, w.r, w.w, 10), "#1a1e2b", [s * w.x, w.r, w.z], [0, 0, Math.PI / 2]));
    }
  }
  return mergeGeometries(parts)!;
}

function decalPlane(region: readonly [number, number, number, number], w: number, h: number, pos: Vec, matrix: THREE.Matrix4) {
  const g = new THREE.PlaneGeometry(w, h);
  const [x, y, rw, rh] = region;
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (x + uv.getX(i) * rw) / 1024, 1 - (y + (1 - uv.getY(i)) * rh) / 512);
  }
  g.applyMatrix4(matrix);
  g.translate(...pos);
  return g;
}

function decalGeometry() {
  const rot = (x: number, y = 0) => new THREE.Matrix4().makeRotationY(y).multiply(new THREE.Matrix4().makeRotationX(x));
  const flat = new THREE.Matrix4().makeRotationX(0.21).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  const parts = [
    decalPlane(DECALS.nose, 0.47, 0.7, [0, 0.789, 1.5], flat),
    decalPlane(DECALS.rear, 1.62, 0.295, [0, 1.402, -2.372], rot(-0.28, Math.PI)),
  ];
  for (const s of [1, -1]) {
    const side = rot(0, (s * Math.PI) / 2);
    parts.push(decalPlane(DECALS.side, 1.2, 0.2, [s * 0.915, 0.5, -0.3], side));
    parts.push(decalPlane(DECALS.number, 0.44, 0.37, [s * 0.928, 1.2, -2.07], side));
    parts.push(decalPlane(DECALS.wing, 0.8, 0.17, [s * 0.66, 0.242, 2.36], rot(-Math.PI / 2)));
    parts.push(decalPlane(DECALS.side, 0.62, 0.1, [s * 1.268, 0.25, 2.36], side));
  }
  return mergeGeometries(parts)!;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
const cachedGeo = (key: string, make: () => THREE.BufferGeometry) => {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
};

const partsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.2, side: THREE.DoubleSide });
const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.57, metalness: 0.14 });
const matCache = new Map<string, THREE.Material>();
const cachedMat = <T extends THREE.Material>(key: string, make: () => T) => {
  let m = matCache.get(key) as T | undefined;
  if (!m) {
    m = make();
    matCache.set(key, m);
  }
  return m;
};

export function createHelmet(driver: Driver, team: Team) {
  const g = new THREE.Group();
  const mat = cachedMat(`helmet-${driver.id}-${team.id}`, () =>
    new THREE.MeshStandardMaterial({ map: helmetTexture(driver, team.sponsor), roughness: 0.22, metalness: 0.15 }),
  );
  const shell = new THREE.Mesh(cachedGeo("helmet", () => new THREE.SphereGeometry(0.34, 36, 24)), mat);
  shell.scale.set(1, 0.97, 1.07);
  shell.castShadow = true;
  const visor = new THREE.Mesh(
    cachedGeo("visor", () => new THREE.SphereGeometry(0.348, 32, 10, Math.PI / 2 - 1.175, 2.35, 1.23, 0.66)),
    cachedMat("visor", () => new THREE.MeshStandardMaterial({ map: visorTexture(), roughness: 0.115, metalness: 0.46 })),
  );
  visor.scale.copy(shell.scale);
  const tear = new THREE.Mesh(
    cachedGeo("visorStrip", () => new THREE.SphereGeometry(0.352, 32, 2, Math.PI / 2 - 1.18, 2.36, 1.19, 0.064)),
    cachedMat(`strip-${driver.helmet.accent}`, () => new THREE.MeshStandardMaterial({ color: driver.helmet.accent, roughness: 0.3 })),
  );
  tear.scale.copy(shell.scale);
  shell.receiveShadow = visor.receiveShadow = true;
  const pins = cachedGeo("visor-pins", () => mergeGeometries([-1, 1].flatMap(s => [
    colored(new THREE.CylinderGeometry(0.048, 0.048, 0.02, 16), "#191a28", [s * 0.332, 0.035, 0.112], [0, 0, -s * Math.PI / 2]),
    colored(new THREE.CylinderGeometry(0.03, 0.03, 0.015, 10), "#cfced9", [s * 0.346, 0.035, 0.112], [0, 0, -s * Math.PI / 2]),
  ]))!);
  g.add(new THREE.Mesh(pins, partsMat));
  g.add(shell, visor, tear);
  return g;
}

const flameGeometry = (r: number, len: number) => {
  const g = new THREE.ConeGeometry(r, len, 12, 5, true).rotateX(-Math.PI / 2).translate(0, 0, -len / 2);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, -p.getZ(i) / len);
    col.set([1, 1 - t * 0.55, 1 - t * 0.8, Math.pow(1 - t, 0.8) * 0.85], i * 4);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 4));
  return g;
};
const flameMat = (r: number, g: number, b: number) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const FLAMES = {
  boost: [flameMat(2.6, 0.75, 0.06), flameMat(3, 2.2, 0.8)],
  ot: [flameMat(0.12, 0.7, 2.8), flameMat(1.4, 2.4, 3)],
};

export interface CarAnim {
  speed: number;
  steer: number;
  drift: number;
  accel: number;
  bounce: number;
  boost: boolean;
  ot?: boolean;
  toss?: Toss | null;
  braking: boolean;
  halo: boolean;
  time: number;
  hop: number;
}

export class CarModel {
  readonly root = new THREE.Group();
  readonly chassis = new THREE.Group();
  readonly helmet: THREE.Group;
  private pivots: THREE.Group[] = [];
  private spinners: { mesh: THREE.Object3D; r: number }[] = [];
  private shadow: THREE.Mesh;
  private rain: THREE.Mesh;
  private halo: THREE.Mesh;
  private haloMat: THREE.MeshBasicMaterial;
  private roll = 0;
  private pitch = 0;
  private flame = new THREE.Group();
  private distant: THREE.Mesh;
  private spill = new THREE.Mesh(
    cachedGeo("glow", () => new THREE.PlaneGeometry(2, 3.8).rotateX(-Math.PI / 2)),
    new THREE.MeshBasicMaterial({ map: softDotTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
  );
  private throwing: ThrowArm;
  private resting: THREE.Mesh;
  private brakeMat: THREE.MeshStandardMaterial;
  private brakeGlow = 0;

  constructor(public team: Team, public driver: Driver) {
    this.distant = new THREE.Mesh(cachedGeo(`far-${team.id}-${driver.id}`, () => distantCar(team, driver)),
      cachedMat("far", () => new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.distant.visible = false;
    this.root.add(this.distant);
    const paint = cachedMat(`paint-${team.id}`, () =>
      // lakier: metalik + przezroczysty clearcoat, czyli wyraźne odbicia otoczenia
      new THREE.MeshPhysicalMaterial({
        map: liveryTexture(team), roughness: 0.34, metalness: 0.42,
        clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.45,
      }),
    );
    const body = new THREE.Mesh(cachedGeo("body", bodyGeometry), paint);
    const parts = new THREE.Mesh(cachedGeo(`parts-${team.id}`, () => partsGeometry(team)), partsMat);
    const decals = new THREE.Mesh(
      cachedGeo("decals", decalGeometry),
      cachedMat(`decal-${team.id}-${driver.id}`, () =>
        new THREE.MeshStandardMaterial({
          map: decalTexture(team, driver), transparent: true, alphaTest: 0.25, roughness: 0.3,
          polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        }),
      ),
    );
    body.castShadow = parts.castShadow = true;
    body.receiveShadow = parts.receiveShadow = true;
    this.helmet = createHelmet(driver, team);
    this.helmet.scale.setScalar(1.16);
    this.helmet.position.set(0, 1.36, -0.05);
    this.rain = new THREE.Mesh(
      cachedGeo("rain", () => mergeGeometries(Array.from({length: 12}, (_, i) =>
        new THREE.BoxGeometry(0.042, 0.04, 0.025).translate((i % 4 - 1.5) * 0.055, (Math.floor(i / 4) - 1) * 0.055, 0)))!),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.04, 0.04) }),
    );
    this.rain.position.set(0, 0.39, -2.2);
    this.haloMat = new THREE.MeshBasicMaterial({ color: "#ffe45c", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.halo = new THREE.Mesh(cachedGeo("halo", () => new THREE.TorusGeometry(0.75, 0.07, 10, 40)), this.haloMat);
    this.halo.rotation.x = Math.PI / 2;
    this.halo.position.set(0, 1.9, -0.1);
    this.halo.visible = false;
    this.flame.add(
      new THREE.Mesh(cachedGeo("flameOuter", () => flameGeometry(0.2, 1.5)), FLAMES.boost[0]),
      new THREE.Mesh(cachedGeo("flameInner", () => flameGeometry(0.1, 0.8)), FLAMES.boost[1]),
    );
    this.flame.position.set(0, 0.64, -2.2);
    this.flame.visible = false;
    this.throwing = new ThrowArm(team.primary);
    this.resting = new THREE.Mesh(cachedGeo(`arm-${team.id}`, () => mergeGeometries([
      colored(new THREE.SphereGeometry(0.095, 10, 8), "#1b1c21", [-0.14, 1.01, 0.3]),
      colored(arm([-0.24, 0.96, -0.08], [-0.15, 1, 0.28], 0.084), lumSuit(team.primary)),
    ])!), partsMat);
    this.chassis.add(body, parts, decals, this.helmet, this.rain, this.halo, this.flame, this.resting, this.throwing.root);
    // kierowca w kokpicie: ramiona, HANS, pasy i kierownica
    const cockpit = cachedGeo(`driver-${team.id}-${driver.id}`, () => mergeGeometries([
      colored(new THREE.BoxGeometry(0.46, 0.44, 0.3), lumSuit(team.primary), [0, 0.98, 0]),
      colored(new THREE.BoxGeometry(0.54, 0.15, 0.3), team.secondary, [0, 1.16, 0]),
      colored(new THREE.BoxGeometry(0.075, 0.12, 0.25), "#1a1c22", [0.235, 1.19, -0.01]),
      colored(new THREE.BoxGeometry(0.075, 0.12, 0.25), "#1a1c22", [-0.235, 1.19, -0.01]),
      colored(new THREE.BoxGeometry(0.055, 0.33, 0.035), team.accent, [0.105, 1.0, 0.155], [0.12, 0, 0.2]),
      colored(new THREE.BoxGeometry(0.055, 0.33, 0.035), team.accent, [-0.105, 1.0, 0.155], [0.12, 0, -0.2]),
      colored(arm([0.245, 1.12, 0.02], [0.155, 0.965, 0.35], 0.072), lumSuit(team.primary)),
      colored(arm([-0.15, 0.965, 0.34], [-0.245, 1.0, 0.1], 0.072), lumSuit(team.primary)),
      colored(new THREE.SphereGeometry(0.082, 10, 8), "#15171d", [0.155, 0.955, 0.37]),
      colored(new THREE.SphereGeometry(0.082, 10, 8), "#15171d", [-0.15, 0.955, 0.36]),
      colored(new THREE.TorusGeometry(0.155, 0.026, 8, 22), "#191b22", [0, 0.95, 0.42], [-1.0, 0, 0]),
      colored(new THREE.BoxGeometry(0.12, 0.1, 0.05), team.accent, [0, 0.94, 0.41]),
    ])!);
    const cockpitMesh = new THREE.Mesh(cockpit, partsMat);
    cockpitMesh.castShadow = true;
    this.chassis.add(cockpitMesh);

    // tarcze hamulcowe i zaciski — widoczne przez szprychy, świecą przy hamowaniu
    this.brakeMat = new THREE.MeshStandardMaterial({
      color: "#2c2f36", metalness: 0.65, roughness: 0.42, emissive: new THREE.Color("#ff4a12"), emissiveIntensity: 0.12,
    });
    const brakes = new THREE.Mesh(cachedGeo("brake-discs", () => mergeGeometries([
      ...([[WHEELS.front.x, WHEELS.front.z, 0.27], [WHEELS.rear.x, WHEELS.rear.z, 0.31]] as [number, number, number][])
        .flatMap(([x, z, r]) => [1, -1].map((s) => {
          const disc = new THREE.CylinderGeometry(r, r, 0.045, 20).rotateZ(Math.PI / 2).translate(s * x * 0.9, r, z);
          const caliper = new THREE.BoxGeometry(0.1, r * 1.5, r * 0.55).translate(s * x * 0.82, r + r * 0.35, z - r * 0.55);
          return mergeGeometries([disc, caliper])!;
        })),
    ])!), this.brakeMat);
    brakes.castShadow = false;
    this.chassis.add(brakes);

    for (const [key, cfg] of Object.entries(WHEELS)) {
      const geo = cachedGeo(`wheel-${key}-${team.id}`, () => wheelGeometry(cfg.r, cfg.w, team.wheelStripe, team.accent));
      for (const s of [1, -1]) {
        const pivot = new THREE.Group();
        pivot.position.set(s * cfg.x, cfg.r, cfg.z);
        const mesh = new THREE.Mesh(geo, wheelMat);
        mesh.castShadow = mesh.receiveShadow = true;
        pivot.add(mesh);
        this.root.add(pivot);
        this.spinners.push({ mesh, r: cfg.r });
        if (key === "front") this.pivots.push(pivot);
      }
    }
    this.shadow = new THREE.Mesh(
      cachedGeo("blob", () => new THREE.PlaneGeometry(4.6, 6.9).rotateX(-Math.PI / 2)),
      cachedMat("blob", () =>
        new THREE.MeshBasicMaterial({ map: carShadowTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
      ),
    );
    this.shadow.position.y = 0.04;
    this.shadow.renderOrder = 2;
    this.spill.renderOrder = 3;
    this.root.add(this.chassis, this.shadow, this.spill);
  }

  update(dt: number, a: CarAnim, distant = false) {
    if (distant !== this.distant.visible) {
      this.distant.visible = distant;
      this.chassis.visible = !distant;
      for (const w of this.spinners) w.mesh.parent!.visible = !distant;
    }
    if (distant) {
      this.spill.visible = false;
      this.shadow.position.y = 0.068;
      return;
    }
    for (const w of this.spinners) w.mesh.rotation.x += (a.speed * dt) / w.r;
    const steer = a.steer * 0.4 - a.drift * 0.25;
    for (const p of this.pivots) p.rotation.y += (-steer - p.rotation.y) * Math.min(1, dt * 14);
    const k = Math.min(1, dt * 7);
    this.roll += (-a.steer * Math.min(1, Math.abs(a.speed) / 30) * 0.055 - a.drift * 0.04 - this.roll) * k;
    this.pitch += (THREE.MathUtils.clamp(-a.accel * 0.0014, -0.074, 0.074) - this.pitch) * k;
    this.chassis.rotation.z = this.roll;
    this.chassis.rotation.x = this.pitch;
    this.chassis.position.y = a.bounce + Math.sin(a.time * 47) * 0.006 * Math.min(1, Math.abs(a.speed) / 20);
    const lift = this.throwing.update(a.toss ?? null);
    this.resting.visible = !a.toss;
    this.helmet.rotation.y += (-a.steer * 0.32 - lift * (a.toss?.backward ? 0.93 : 0.23) - this.helmet.rotation.y) * k;
    this.helmet.rotation.x = -lift * 0.17;
    this.helmet.rotation.z = this.roll * 1.6 - lift * 0.21;
    this.brakeGlow += ((a.braking && Math.abs(a.speed) > 11 ? 1.9 : 0.12) - this.brakeGlow) * Math.min(1, dt * 7);
    this.brakeMat.emissiveIntensity = this.brakeGlow;
    this.shadow.position.y = 0.068 - a.hop;
    this.spill.visible = a.braking || a.boost;
    if (this.spill.visible) {
      this.spill.position.set(0, this.shadow.position.y + 0.05, a.boost ? -3.9 : -2.25);
      // kolory ponad 1.0 – dopiero one dają prawdziwą poświatę w bloomie
      if (a.ot) this.spill.material.color.setRGB(0.12, 0.72, 3.1);
      else if (a.boost) this.spill.material.color.setRGB(3.1, 1.05, 0.16);
      else this.spill.material.color.setRGB(1.6, 0.13, 0.09);
      this.spill.material.opacity = a.boost ? 0.52 : 0.18;
      this.spill.scale.set(a.boost ? 1.35 : 1, a.boost ? 1.9 : 1, 1);
    }
    const blink = a.boost || a.braking ? (Math.sin(a.time * 30) > 0 ? 6 : 0.6) : 0.9;
    (this.rain.material as THREE.MeshBasicMaterial).color.setRGB(blink, blink * 0.04, blink * 0.04);
    this.flame.visible = a.boost;
    if (a.boost) {
      const set = a.ot ? FLAMES.ot : FLAMES.boost;
      this.flame.children.forEach((c, i) => ((c as THREE.Mesh).material = set[i]));
      const flicker = 0.85 + Math.random() * 0.35;
      const w = a.ot ? 1.42 : 1.04;
      this.flame.scale.set(w + Math.random() * 0.25, w + Math.random() * 0.25, flicker * (a.ot ? 1.84 : 1.3));
    }
    this.halo.visible = a.halo;
    if (a.halo) {
      this.haloMat.color.setHSL((a.time * 0.9) % 1, 1, 0.62).multiplyScalar(2.2);
      this.halo.rotation.z = a.time * 5;
      this.halo.position.y = 1.9 + Math.sin(a.time * 8) * 0.06;
    }
  }

  dispose() {
    this.throwing.dispose();
    this.brakeMat.dispose();
    this.spill.material.dispose();
    this.haloMat.dispose();
    (this.rain.material as THREE.Material).dispose();
    this.root.removeFromParent();
  }
}
