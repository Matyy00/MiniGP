import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Theme, TreeKind } from "../data/tracks";
import { mulberry32 } from "../core/math";

// Prawdziwe, niskopoligonowe modele drzew (bez billboardów).
// Każdy gatunek składa się z pnia i kilku brył korony, złączonych w jedną
// geometrię z kolorami wierzchołków — dzięki temu cały las to kilka draw calli.

const TRUNK_DAY = "#5d4531";
const TRUNK_NIGHT = "#3b2d24";
const PALM_TRUNK = "#8a7355";

interface Part {
  geo: THREE.BufferGeometry;
  color: THREE.ColorRepresentation;
}

export function buildTree(kind: TreeKind, theme: Theme, seed = 1): THREE.BufferGeometry {
  const rnd = mulberry32(seed + kind.length * 977);
  const foliage = theme.foliage;
  const pick = (i: number) => foliage[i % foliage.length];
  const trunk = theme.night ? TRUNK_NIGHT : TRUNK_DAY;
  const parts: Part[] = [];

  const blob = (r: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, squash = 0.86) => {
    const geo = new THREE.IcosahedronGeometry(r, 1);
    geo.scale(1, squash, 1);
    geo.translate(x, y, z);
    parts.push({ geo, color });
  };
  const cone = (r: number, h: number, y: number, color: THREE.ColorRepresentation, seg = 7) => {
    const geo = new THREE.ConeGeometry(r, h, seg, 1);
    geo.translate(0, y, 0);
    parts.push({ geo, color });
  };
  const cylinder = (rTop: number, rBottom: number, h: number, y: number, color: THREE.ColorRepresentation, seg = 7) => {
    const geo = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1);
    geo.translate(0, y, 0);
    parts.push({ geo, color });
  };

  switch (kind) {
    case "oak": {
      cylinder(0.24, 0.46, 3.6, 1.8, trunk);
      // konary
      for (const [dx, dz, ry] of [[0.35, 0.2, 0.6], [-0.3, -0.25, -0.7]] as const) {
        const branch = new THREE.CylinderGeometry(0.1, 0.18, 1.9, 5);
        branch.rotateZ(ry);
        branch.rotateY(dx);
        branch.translate(dx * 1.6, 4.1, dz * 1.6);
        parts.push({ geo: branch, color: trunk });
      }
      blob(2.7, 0, 5.4, 0, pick(0), 0.82);
      blob(2.1, 1.5, 4.6, 0.9, pick(1), 0.8);
      blob(1.9, -1.6, 4.8, -0.8, pick(2), 0.8);
      blob(1.7, 0.3, 6.5, -0.5, pick(3), 0.78);
      break;
    }
    case "tall": {
      cylinder(0.2, 0.4, 4.6, 2.3, trunk);
      blob(1.9, 0, 6.4, 0, pick(0), 1.05);
      blob(1.5, 0.6, 8.1, 0.3, pick(1), 1.1);
      blob(1.2, -0.5, 9.2, -0.2, pick(2), 1.02);
      break;
    }
    case "pine": {
      cylinder(0.18, 0.34, 2.8, 1.4, trunk);
      cone(2.7, 3.4, 3.6, pick(0), 8);
      cone(2.1, 3.2, 5.6, pick(1), 8);
      cone(1.4, 2.9, 7.4, pick(2), 8);
      break;
    }
    case "cypress": {
      cylinder(0.16, 0.28, 1.4, 0.7, trunk);
      const body = new THREE.ConeGeometry(1.35, 9.4, 8, 1);
      body.translate(0, 5.9, 0);
      parts.push({ geo: body, color: pick(0) });
      const tip = new THREE.ConeGeometry(0.72, 3.4, 7, 1);
      tip.translate(0, 9.6, 0);
      parts.push({ geo: tip, color: pick(1) });
      break;
    }
    case "sakura": {
      const trunkGeo = new THREE.CylinderGeometry(0.2, 0.42, 3.8, 7);
      trunkGeo.rotateZ(0.07);
      trunkGeo.translate(0, 1.9, 0);
      parts.push({ geo: trunkGeo, color: theme.night ? "#3a2a26" : "#6b4a3c" });
      const blossom = ["#ffd1e2", "#ffb7d2", "#ffe1ec", "#f7a8c6"];
      blob(2.6, 0, 5.4, 0, blossom[0], 0.8);
      blob(2.0, 1.7, 4.5, 0.7, blossom[1], 0.78);
      blob(1.9, -1.8, 4.7, -0.6, blossom[2], 0.78);
      blob(1.5, 0.2, 6.6, 0.2, blossom[3], 0.76);
      break;
    }
    case "palm": {
      // pień z kilku odcinków, lekko łukowaty
      let y = 0;
      let lean = 0;
      for (let i = 0; i < 6; i++) {
        const h = 1.5 - i * 0.06;
        const r0 = 0.42 - i * 0.045;
        const seg = new THREE.CylinderGeometry(r0 - 0.03, r0, h, 7, 1);
        seg.rotateZ(lean);
        seg.translate(Math.sin(lean) * y * 0.5, y + h / 2, 0);
        parts.push({ geo: seg, color: PALM_TRUNK });
        lean += 0.045;
        y += h;
      }
      const crownY = y + 0.2;
      const crownX = Math.sin(lean) * y * 0.35;
      // liście: spłaszczone, wygięte kliny
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const frond = new THREE.ConeGeometry(0.55, 3.9, 4, 1);
        frond.scale(1, 1, 0.24);
        frond.rotateX(Math.PI / 2);
        frond.rotateX(-0.42);
        frond.rotateY(a);
        frond.translate(crownX + Math.sin(a) * 1.7, crownY - 0.15 - Math.abs(Math.cos(a)) * 0.25, Math.cos(a) * 1.7);
        parts.push({ geo: frond, color: i % 2 ? pick(0) : pick(1) });
      }
      const crown = new THREE.IcosahedronGeometry(0.62, 0);
      crown.translate(crownX, crownY, 0);
      parts.push({ geo: crown, color: pick(2) });
      for (const [cx, cz] of [[0.5, 0.35], [-0.45, 0.4], [0.1, -0.6]] as const) {
        const nut = new THREE.IcosahedronGeometry(0.24, 0);
        nut.translate(crownX + cx, crownY - 0.5, cz);
        parts.push({ geo: nut, color: "#6b5330" });
      }
      break;
    }
    case "bush": {
      blob(1.15, 0, 0.95, 0, pick(1), 0.82);
      blob(0.85, 0.8, 0.75, 0.35, pick(2), 0.86);
      blob(0.7, -0.75, 0.7, -0.3, pick(3), 0.84);
      break;
    }
    case "tuft":
    default: {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const blade = new THREE.ConeGeometry(0.16, 0.95 + rnd() * 0.4, 4, 1);
        blade.rotateZ((rnd() - 0.5) * 0.5);
        blade.rotateX((rnd() - 0.5) * 0.5);
        blade.translate(Math.cos(a) * 0.22, 0.48, Math.sin(a) * 0.22);
        parts.push({ geo: blade, color: i % 2 ? pick(0) : pick(2) });
      }
      break;
    }
  }

  const colored = parts.map(({ geo, color }) => {
    // mieszamy bryły indeksowane i nieindeksowane, więc ujednolicamy je przed scaleniem
    let g = geo;
    if (g.index) {
      const flat = g.toNonIndexed();
      g.dispose();
      g = flat;
    }
    g.deleteAttribute("uv");
    const position = g.getAttribute("position");
    const c = new THREE.Color(color);
    const data = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const k = 1 + (rnd() - 0.5) * 0.18;
      // lekko ciemniejsze liście w środku bryły – daje wrażenie objętości
      data[i * 3] = c.r * k;
      data[i * 3 + 1] = c.g * k;
      data[i * 3 + 2] = c.b * k;
    }
    g.setAttribute("color", new THREE.BufferAttribute(data, 3));
    return g;
  });

  const merged = mergeGeometries(colored)!;
  colored.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/** Wspólny materiał lasu: wiatr, delikatny prześwit liści i brak połysku. */
export function foliageMaterial(theme: Theme, time: { value: number }) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uSunXZ = { value: new THREE.Vector2(theme.sunDir[0], theme.sunDir[2]).normalize() };
    shader.uniforms.uGlow = { value: theme.night ? 0.16 : 0.5 };
    shader.uniforms.uWarm = { value: new THREE.Color(theme.sunColor) };
    shader.vertexShader = `uniform float uTime;\nuniform vec2 uSunXZ;\nvarying float vSunGlow;\n` + shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       float sway = sin(uTime * 0.85 + instanceMatrix[3].x * 0.18 + instanceMatrix[3].z * 0.23);
       transformed.x += sway * 0.045 * max(0.0, position.y - 1.6);
       transformed.z += cos(uTime * 0.7 + instanceMatrix[3].z * 0.21) * 0.035 * max(0.0, position.y - 1.6);
       vec2 toCam = normalize(cameraPosition.xz - instanceMatrix[3].xz);
       vSunGlow = pow(max(dot(toCam, uSunXZ), 0.0), 3.0) * step(2.2, position.y);`,
    );
    shader.fragmentShader = `uniform float uGlow;\nuniform vec3 uWarm;\nvarying float vSunGlow;\n` + shader.fragmentShader.replace(
      "#include <tonemapping_fragment>",
      `gl_FragColor.rgb *= 1.0 + vSunGlow * uGlow;
       gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * uWarm * 1.15, vSunGlow * uGlow * 0.4);
       #include <tonemapping_fragment>`,
    );
  };
  return mat;
}
