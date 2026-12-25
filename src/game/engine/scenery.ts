import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TrackModel } from "./trackModel";
import { Grove } from "./grove";
import { blossomWind, cornerBoards, floodlights } from "./trackside";
import { panorama } from "./art";
import { fbm, mulberry32 } from "../core/math";
import { adTexture, AD_COUNT, bannerTexture, crowdTexture, windowTexture } from "./textures";
import { box, colored } from "./meshParts";

type Updater = (t: number, dt: number, cam: THREE.Camera) => void;

export interface Scenery {
  group: THREE.Group;
  update: Updater;
  /** 0 = spokój, 1 = trybuny szaleją (feta po przekroczeniu mety). */
  cheer: (amount: number) => void;
}

const C = (c: string) => new THREE.Color(c);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function skyDome(model: TrackModel) {
  const th = model.def.theme;
  const uniforms = {
    top: { value: C(th.sky[0]) }, mid: { value: C(th.sky[1]) }, hor: { value: C(th.sky[2]) },
    sunCol: { value: C(th.sunColor) }, sunDir: { value: new THREE.Vector3(...th.sunDir).normalize() },
    clouds: { value: th.clouds }, time: { value: 0 }, night: { value: th.night ? 1 : 0 },
    panorama: { value: panorama },
    horizon: { value: th.backdrop.snow ? 0.065 : th.backdrop.kind === "mountains" ? 0.196 : 0.299 },
    day: { value: th.night || model.def.id === "emirates" || model.def.id === "brazil" ? 0 : 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top, mid, hor, sunCol, sunDir;
      uniform float clouds, time, night, horizon, day;
      uniform sampler2D panorama;
      varying vec3 vDir;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(hor, mid, smoothstep(0.0, 0.17, h));
        col = mix(col, top, smoothstep(0.14, 0.65, h));
        float sun = max(dot(d, sunDir), 0.0);
        float azimuth = atan(d.x, d.z) * 0.63662;
        vec2 uv = vec2(azimuth + 0.54 + time * 0.00064 * smoothstep(0.28, 0.68, h), horizon + h * 1.14);
        vec3 sky = textureLod(panorama, uv, 0.7).rgb;
        sky = mix(hor, sky, smoothstep(-0.035, 0.09, d.y));
        float cloud = smoothstep(0.08, 0.8, sky.r);
        vec3 lit = mix(sky, mix(mid, hor, cloud), 0.05 + clouds * 0.15);
        vec3 dusk = mix(col, hor, cloud * clouds * 0.68);
        col = mix(col, mix(dusk, lit, day), 1.0 - smoothstep(0.72, 1.0, uv.y));
        col += sunCol * (pow(sun, 1350.0) * 4.0 + pow(sun, 20.0) * 0.34) * (1.0 - night * 0.75);
        if (night > 0.5) {
          vec2 g = floor(vec2(azimuth,h) * 250.0);
          col += vec3(0.9) * step(0.997, h21(g)) * smoothstep(0.08, 0.3, h);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

interface Exclusion {
  x: number;
  z: number;
  r: number;
}

export function buildScenery(
  model: TrackModel,
  groundHeight: (x: number, z: number) => number,
  detail = 1,
): Scenery {
  const def = model.def;
  const th = def.theme;
  const group = new THREE.Group();
  const updaters: Updater[] = [];
  const rnd = mulberry32(1234);
  const excl: Exclusion[] = [];
  const free = (x: number, z: number, margin: number) =>
    model.clearOf(x, z, margin) && !excl.some((e) => (e.x - x) ** 2 + (e.z - z) ** 2 < (e.r + margin) ** 2);
  const { minX, maxX, minZ, maxZ } = model.bounds;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const extent = Math.max(maxX - minX, maxZ - minZ) / 2;

  const std = (color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.65, ...extra });
  const glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // ---------------- niebo
  const sky = skyDome(model);
  group.add(sky.mesh);
  updaters.push((t, _dt, cam) => {
    sky.uniforms.time.value = t;
    sky.mesh.position.copy(cam.position);
  });

  // ---------------- tło: góry / wzgórza / miasto
  {
    const bd = th.backdrop;
    const fog = C(th.fog[0]);
    if (bd.kind !== "city" && !bd.snow) {
      for (const [ring, mixAmt] of [[0, 0.28], [1, 0.58]] as const) {
        const R = extent + 520 + ring * 260;
        const segs = 220;
        const layers = 7;
        const pos: number[] = [];
        const col: number[] = [];
        const idx: number[] = [];
        const base = C(bd.color);
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const wrap = i === segs ? 0 : a;
          const sharp = bd.kind === "mountains" ? 1 : 0.35;
          const nz = fbm(Math.cos(wrap) * 6 + ring * 9 + 20, Math.sin(wrap) * 6 + 20);
          const peak = Math.min(bd.height * 0.53, 52) * (1 + ring * 0.45) * (0.35 + Math.pow(nz, 1.6) * 1.6 * sharp + (1 - sharp) * nz);
          for (let l = 0; l < layers; l++) {
            const t = l / (layers - 1);
            const y = -30 + (peak + 30) * t;
            const rr = R + (1 - t) * -60 + (fbm(i * 0.4, l * 1.7) - 0.5) * 26;
            pos.push(cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr);
            const c = base.clone().multiplyScalar(0.72 + fbm(i * 0.23 + l, l * 0.9) * 0.5);
            c.lerp(fog, mixAmt * 1.17);
            col.push(c.r, c.g, c.b);
          }
        }
        for (let i = 0; i < segs; i++)
          for (let l = 0; l < layers - 1; l++) {
            const a = i * layers + l;
            idx.push(a, a + layers, a + 1, a + 1, a + layers, a + layers + 1);
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
        g.setIndex(idx);
        group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })));
      }
    } else if (bd.kind === "city") {
      const win = windowTexture(th.night ? "night" : "glass");
      const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 3);
      const tint = C(bd.color).lerp(fog, 0.25);
      const mat = new THREE.MeshBasicMaterial({ map: win.emissive ?? win.map, fog: false, color: new THREE.Color(1, 1, 1) });
      const count = 200;
      const inst = new THREE.InstancedMesh(geo, mat, count);
      const baseInst = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: tint, fog: false }), count);
      const m = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rnd() * 0.02;
        const R = extent + 430 + rnd() * 260;
        const w = 18 + rnd() * 30;
        const h = bd.height * (0.25 + rnd() * rnd() * 1.3);
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
        m.compose(new THREE.Vector3(cx + Math.cos(a) * R, -8, cz + Math.sin(a) * R), q, new THREE.Vector3(w, h, w));
        baseInst.setMatrixAt(i, m);
        m.compose(new THREE.Vector3(cx + Math.cos(a) * (R - 0.6), -8, cz + Math.sin(a) * (R - 0.6)), q, new THREE.Vector3(w * 0.96, h * 0.97, w * 0.96));
        inst.setMatrixAt(i, m);
        inst.setColorAt(i, C(th.night ? "#cfc6ff" : "#8f7fb5").multiplyScalar(th.night ? 0.8 + rnd() * 0.6 : 0.7));
      }
      mat.blending = THREE.AdditiveBlending;
      mat.transparent = true;
      mat.depthWrite = false;
      group.add(baseInst, inst);
    }
  }

  /** Ustawia grupę przy torze: lokalna oś +Z patrzy na tor. */
  const beside = (at: number, side: number, dist: number) => {
    const s = at * model.length;
    const i = model.idx(s);
    const bar = side > 0 ? model.barR[i] : model.barL[i];
    const p = model.pose(s, side * (bar + dist));
    const g = new THREE.Group();
    g.position.set(p.x, groundHeight(p.x, p.z), p.z);
    g.rotation.y = Math.atan2(-model.rx[i] * side, -model.rz[i] * side);
    group.add(g);
    return { g, x: p.x, z: p.z, i, s };
  };
  /** Odsuwa obiekt od jezdni, jeśli jego dolna część na nią wchodzi.
   *  Mierzy realne wierzchołki (nie bounding box) i powtarza korektę, żeby
   *  poradzić sobie także z obiektami stojącymi przy innym odcinku toru. */
  const pushOffRoad = (obj: THREE.Object3D, at: number, side: number) => {
    const v = new THREE.Vector3();
    for (let iter = 0; iter < 8; iter++) {
      obj.updateMatrixWorld(true);
      let worst = Infinity;
      let wx = 0;
      let wz = 0;
      let wj = -1;
      obj.traverse((m) => {
        const mesh = m as THREE.Mesh;
        if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
        const pos = mesh.geometry.getAttribute("position");
        if (!pos) return;
        const stride = Math.max(1, Math.floor(pos.count / 700));
        for (let k = 0; k < pos.count; k += stride) {
          v.fromBufferAttribute(pos as THREE.BufferAttribute, k).applyMatrix4(mesh.matrixWorld);
          const near = model.distanceTo(v.x, v.z, 70);
          if (near.i < 0) continue;
          const j = near.i;
          const surf = model.base[j] + model.lift[j];
          if (v.y < surf - 0.4 || v.y > surf + 2.6) continue;
          const lat = Math.hypot(model.x[j] - v.x, model.z[j] - v.z) - model.halfWidth;
          if (lat < worst) { worst = lat; wx = v.x; wz = v.z; wj = j; }
        }
      });
      if (wj < 0 || worst > 0.4) return;
      let ux = wx - model.x[wj];
      let uz = wz - model.z[wj];
      const len = Math.hypot(ux, uz);
      if (len < 1e-3) {
        const i = model.idx(at * model.length);
        ux = model.rx[i] * side;
        uz = model.rz[i] * side;
      } else {
        ux /= len;
        uz /= len;
      }
      const push = 0.8 - worst;
      obj.position.x += ux * push;
      obj.position.z += uz * push;
    }
  };

  /** Ostatnia linia obrony: żaden stojący obiekt nie może wchodzić na asfalt.
   *  Przesuwa całe grupy na zewnątrz toru, pomijając siatki instancjonowane
   *  (ich geometria-wzorzec leży w początku układu) i wielkie batche. */
  const settleOffRoad = () => {
    group.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    const box = new THREE.Box3();
    const mid = new THREE.Vector3();
    const measure = (child: THREE.Object3D) => {
      child.updateMatrixWorld(true);
      let worst = Infinity;
      let wx = 0;
      let wz = 0;
      let wj = -1;
      child.traverse((m) => {
        const mesh = m as THREE.Mesh;
        if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
        const pos = mesh.geometry.getAttribute("position");
        if (!pos) return;
        const stride = Math.max(1, Math.floor(pos.count / 420));
        for (let k = 0; k < pos.count; k += stride) {
          v.fromBufferAttribute(pos as THREE.BufferAttribute, k).applyMatrix4(mesh.matrixWorld);
          const near = model.distanceTo(v.x, v.z, 80);
          if (near.i < 0) continue;
          const j = near.i;
          const surf = model.base[j] + model.lift[j];
          if (v.y < surf - 0.5 || v.y > surf + 2.4) continue;
          const lat = Math.hypot(model.x[j] - v.x, model.z[j] - v.z) - model.halfWidth;
          if (lat < worst) { worst = lat; wx = v.x; wz = v.z; wj = j; }
        }
      });
      return { worst, wx, wz, wj };
    };
    for (const child of group.children) {
      if ((child as THREE.Sprite).isSprite || (child as THREE.Points).isPoints || child.type === "LOD") continue;
      box.setFromObject(child);
      if (!Number.isFinite(box.min.x)) continue;
      // batche (setki metrów) przesuwałyby wszystkie swoje elementy naraz
      if (box.max.x - box.min.x > 90 || box.max.z - box.min.z > 90) continue;
      for (let iter = 0; iter < 6; iter++) {
        const hit = measure(child);
        if (hit.wj < 0 || hit.worst > 0.25) break;
        box.setFromObject(child);
        box.getCenter(mid);
        const j = hit.wj;
        let ux = mid.x - model.x[j];
        let uz = mid.z - model.z[j];
        let len = Math.hypot(ux, uz);
        if (len < 0.5) {
          ux = model.rx[j];
          uz = model.rz[j];
          len = 1;
        }
        ux /= len;
        uz /= len;
        const radius = Math.min(26, 0.5 * Math.max(box.max.x - box.min.x, box.max.z - box.min.z));
        const need = model.halfWidth + radius + 1.5 - len;
        const shift = Math.max(0.45, Math.min(need, 34));
        child.position.x += ux * shift;
        child.position.z += uz * shift;
      }
    }
  };

  /** Obiekt rozpięty nad torem (lokalna oś Z wzdłuż jazdy, X w poprzek). */
  const across = (at: number) => {
    const s = at * model.length;
    const p = model.pose(s);
    const i = model.idx(s);
    const g = new THREE.Group();
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.heading;
    group.add(g);
    return { g, i, half: Math.max(model.barL[i], model.barR[i]) + 1.2 };
  };

  // ---------------- trybuny z kibicami
  const person = mergeGeometries([
    colored(new THREE.CylinderGeometry(0.286, 0.22, 0.68, 6), "#ffffff", [0, 0.45, 0]),
    colored(new THREE.IcosahedronGeometry(0.245, 0), "#f3d0b0", [0, 1.02, 0]),
    colored(new THREE.CylinderGeometry(0.19, 0.256, 0.14, 7), "#e1e6f2", [0, 1.17, 0]),
    colored(new THREE.BoxGeometry(0.36, 0.05, 0.19), "#ffffff", [0, 1.12, 0.21]),
    colored(new THREE.BoxGeometry(0.145, 0.48, 0.165), "#ffffff", [-0.37, 0.68, 0], [0, 0, 0.7]),
    colored(new THREE.BoxGeometry(0.145, 0.48, 0.165), "#ffffff", [0.37, 0.68, 0], [0, 0, -0.7]),
    // czapka z daszkiem i szalik — kibic wygląda jak kibic, nie jak słupek
    colored(new THREE.SphereGeometry(0.19, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), "#ffffff", [0, 1.16, 0]),
    colored(new THREE.BoxGeometry(0.26, 0.035, 0.16), "#ffffff", [0, 1.19, 0.2]),
    colored(new THREE.BoxGeometry(0.3, 0.09, 0.2), "#ffffff", [0, 1.05, 0.02]),
  ])!;
  const crowdTime = { value: 0 };
  const cheer = { value: 0 };
  const crowdMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  crowdMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = crowdTime;
    sh.uniforms.uCheer = cheer;
    sh.vertexShader = "uniform float uTime; uniform float uCheer;\n" + sh.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       float ph = float(gl_InstanceID) * 2.39;
       if (color.g < 0.75) vColor.rgb = color * (0.45 + fract(ph * 2.35) * 0.65);
       float arms = step(0.3, abs(position.x));
       if (arms > 0.5 && fract(ph) < 0.6 - 0.6 * uCheer) transformed.y -= 0.29;
       if (arms > 0.5) transformed.y += sin(ph + uTime * (3.5 + 5.0 * uCheer)) * (0.125 + 0.26 * uCheer);
       transformed.y += max(0.0, sin(uTime * (7.0 + 5.0 * uCheer) + ph)) * (0.22 + 0.36 * uCheer) * step(0.45 - 0.4 * uCheer, fract(ph * 0.13));
       transformed.y += uCheer * 0.16 * max(0.0, sin(uTime * 11.0 + ph * 3.1));`,
    );
  };
  updaters.push((t) => (crowdTime.value = t));
  const concrete = std("#c9ccd4", { roughness: 0.9 });
  const roofMat = std("#e8eaf0", { metalness: 0.3, roughness: 0.45 });
  const steel = std("#2b303d", { metalness: 0.5 });
  const adMat = new THREE.MeshBasicMaterial({ map: adTexture() });
  def.grandstands.forEach(([at, side], gi) => {
    for (const extra of [3.2, 6, 10]) {
      const s = at * model.length;
      const i = model.idx(s);
      const bar = side > 0 ? model.barR[i] : model.barL[i];
      const corners: [number, number][] = [[-17, 0], [17, 0], [-17, 11], [17, 11], [0, 6]];
      const ok = corners.every(([along, deep]) => {
        const p = model.pose(s + along, side * (bar + extra + deep));
        return model.clearOf(p.x, p.z, 1) && !model.inWater(p.x, p.z);
      });
      if (!ok) continue;
      const standBefore = group.children.length;
      const { g, x, z } = beside(at, side, extra);
      excl.push({ x: model.pose(s, side * (bar + extra + 5)).x, z: model.pose(s, side * (bar + extra + 5)).z, r: 20 });
      g.position.y = Math.max(groundHeight(x, z), model.height(s) - 0.4);
      const W = 34;
      const rows = detail >= 2 ? 9 : detail >= 1 ? 7 : 5;
      const cols = detail >= 2 ? 32 : 26;
      const people = new THREE.InstancedMesh(person, crowdMat, rows * cols);
      const m = new THREE.Matrix4();
      let k = 0;
      for (let r = 0; r < rows; r++) {
        mesh(new THREE.BoxGeometry(W, 0.9 + r * 0.8, 1.35), concrete, g, 0, (0.9 + r * 0.8) / 2 - 0.2, -r * 1.35, r === rows - 1);
        for (let c = 0; c < cols; c++) {
          m.makeTranslation(-W / 2 + 0.8 + c * ((W - 1.6) / (cols - 1)) + (rnd() - 0.5) * 0.25, 0.7 + r * 0.8, -r * 1.35);
          people.setMatrixAt(k, m);
          people.setColorAt(k, C(th.crowd[Math.floor(rnd() * th.crowd.length)]));
          k++;
        }
      }
      people.receiveShadow = true;
      const crowd = new THREE.LOD();
      const distant = new THREE.Mesh(new THREE.PlaneGeometry(W, 10), new THREE.MeshLambertMaterial({ map: crowdTexture(th.crowd), side: THREE.DoubleSide }));
      distant.rotation.x = -0.96;
      distant.position.set(0, 4.35, -3.6);
      crowd.addLevel(people, 0);
      crowd.addLevel(distant, 96, 0.12);
      g.add(crowd);
      const depth = rows * 1.35;
      const roof = mesh(new THREE.BoxGeometry(W + 1.5, 0.25, depth + 1), roofMat, g, 0, 9.6, -depth / 2 + 0.6);
      roof.rotation.x = 0.08;
      mesh(new THREE.BoxGeometry(W + 1.5, 0.55, 0.3), std(th.kerb[0]), g, 0, 9.3, 1.15);
      for (const px of [-W / 2, -W / 6, W / 6, W / 2]) mesh(new THREE.CylinderGeometry(0.14, 0.14, 9.4, 8), steel, g, px, 4.7, -depth + 0.4);
      mesh(new THREE.BoxGeometry(W, 4, 0.2), std("#3b4050"), g, 0, 7, -depth + 0.2);
      const truss: THREE.BufferGeometry[] = [];
      for (const x of [-16, -8, 0, 8, 16]) {
        truss.push(new THREE.BoxGeometry(0.19, 0.29, depth + 0.5).rotateX(0.08).translate(x, 9.36, -3.85));
        truss.push(new THREE.BoxGeometry(0.13, 0.17, 5).rotateX(-0.58).translate(x, 8.38, -6.9));
      }
      for (let x = -W / 2; x <= W / 2; x += 2) truss.push(new THREE.BoxGeometry(0.07, 1.55, 0.07).translate(x, 0.92, 0.68));
      for (const y of [1.22, 1.69]) truss.push(new THREE.BoxGeometry(W + 0.1, 0.065, 0.07).translate(0, y, 0.68));
      mesh(mergeGeometries(truss), steel, g);
      const banner = new THREE.PlaneGeometry(W, 1.3);
      const uv = banner.getAttribute("uv") as THREE.BufferAttribute;
      const ad = gi % AD_COUNT;
      for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * 4, 1 - (ad + 1 - uv.getY(q)) / AD_COUNT);
      const tex = adTexture();
      tex.wrapS = THREE.RepeatWrapping;
      mesh(banner, adMat, g, 0, 0.35, 0.72, false);
      // trybuna na łuku nie może wchodzić na asfalt
      for (const obj of group.children.slice(standBefore)) {
        obj.name = "grandstand";
        pushOffRoad(obj, at, side);
      }
      break;
    }
  });

  // ---------------- punkty charakterystyczne
  for (const lm of def.landmarks) {
    const before = group.children.length;
    switch (lm.type) {
      case "ferris": {
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 26 });
        const R = 22;
        const wheel = new THREE.Group();
        wheel.position.y = R + 4;
        const white = std("#f4f6fb", { metalness: 0.4, roughness: 0.4 });
        for (const dz of [-1.6, 1.6]) {
          mesh(new THREE.TorusGeometry(R, 0.35, 8, 64), white, wheel, 0, 0, dz);
          mesh(new THREE.TorusGeometry(R * 0.6, 0.18, 6, 48), white, wheel, 0, 0, dz);
          for (let k = 0; k < 12; k++) {
            const spoke = mesh(new THREE.CylinderGeometry(0.12, 0.12, R * 2, 6), white, wheel, 0, 0, dz);
            spoke.rotation.z = (k / 12) * Math.PI;
          }
        }
        const cabins: THREE.Mesh[] = [];
        const cabinColors = ["#ff4d6d", "#ffd23f", "#3fa7ff", "#41d97b", "#b86bff", "#ff8a1f"];
        for (let k = 0; k < 16; k++) {
          const c = mesh(box(3, 2.6, 2.6, 0.8), std(cabinColors[k % 6]), wheel);
          cabins.push(c);
        }
        for (const sx of [-1, 1])
          for (const dz of [-2.6, 2.6]) {
            const leg = mesh(new THREE.CylinderGeometry(0.4, 0.55, R + 8, 8), white, g, sx * 7, (R + 4) / 2, dz);
            leg.rotation.z = sx * 0.27;
          }
        g.add(wheel);
        updaters.push((t) => {
          wheel.rotation.z = t * 0.16;
          cabins.forEach((c, k) => {
            const a = (k / 16) * Math.PI * 2;
            c.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
            c.rotation.z = -wheel.rotation.z;
          });
        });
        break;
      }
      case "bull": {
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 18 });
        const red = std("#c4202b", { metalness: 0.45, roughness: 0.35 });
        const gold = std("#f4c542", { metalness: 0.8, roughness: 0.25 });
        const bull = new THREE.Group();
        const bodyM = mesh(new THREE.CapsuleGeometry(2.2, 3.6, 10, 24), red, bull, 0, 6.2, 0);
        bodyM.rotation.x = Math.PI / 2 - 0.22;
        mesh(new THREE.SphereGeometry(2.3, 20, 16), red, bull, 0, 6.8, 1.6);
        const head = mesh(new THREE.SphereGeometry(1.4, 20, 16), red, bull, 0, 6.2, 4.4);
        head.scale.set(0.9, 1, 1.15);
        mesh(new THREE.ConeGeometry(0.9, 1.8, 14), std("#7c1017"), bull, 0, 5.6, 5.6).rotation.x = Math.PI / 2 + 0.4;
        for (const s of [1, -1]) {
          const horn = mesh(new THREE.TorusGeometry(1.3, 0.24, 8, 20, Math.PI * 0.65), gold, bull, s * 1.5, 7.2, 4.4);
          horn.rotation.set(0, s > 0 ? 0 : Math.PI, -0.45);
          const front = mesh(new THREE.CapsuleGeometry(0.55, 2.4, 6, 12), red, bull, s * 1.4, 3.8, 2.8);
          front.rotation.x = -0.75;
          const back = mesh(new THREE.CapsuleGeometry(0.7, 3, 6, 12), red, bull, s * 1.4, 3.0, -2.1);
          back.rotation.x = 0.45;
          mesh(new THREE.SphereGeometry(0.2, 8, 8), gold, bull, s * 0.65, 6.7, 5.55);
        }
        const tail = mesh(new THREE.TorusGeometry(1.8, 0.18, 6, 24, Math.PI * 0.7), red, bull, 0, 7.6, -3.6);
        tail.rotation.set(0, Math.PI / 2, 0.3);
        bull.scale.setScalar(1.15);
        g.add(bull);
        mesh(box(8, 1.6, 12, 0.4), std("#6f747e"), g, 0, 0.6, 0.5);
        const arch = mesh(new THREE.TorusGeometry(11, 0.7, 10, 48, Math.PI), std("#3c4250", { metalness: 0.6 }), g, 0, 0, -1);
        arch.scale.y = 1.35;
        break;
      }
      case "sphere": {
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 34 });
        const uniforms = { time: { value: 0 } };
        const mat = new THREE.ShaderMaterial({
          uniforms,
          vertexShader: `varying vec3 vN; void main(){ vN = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
          fragmentShader: /* glsl */ `
            uniform float time; varying vec3 vN;
            vec3 pal(float t) { return 0.5 + 0.5 * cos(6.2831 * (t + vec3(0.0, 0.33, 0.67))); }
            void main() {
              float lon = atan(vN.x, vN.z), lat = asin(vN.y);
              float mode = mod(floor(time / 7.0), 3.0);
              vec3 c;
              if (mode < 1.0) {
                float w = sin(lon * 3.0 + time * 1.3) + sin(lat * 7.0 - time * 1.7) + sin((lon + lat) * 4.0 + time);
                c = pal(w * 0.17 + time * 0.06) * 1.6;
              } else if (mode < 2.0) {
                c = vec3(1.7, 1.25, 0.05);
                vec2 p = vec2(lon, lat);
                float blink = step(0.12, fract(time * 0.35));
                float eyes = step(length((p - vec2(-0.38, 0.28)) * vec2(1.0, 1.0 / max(blink, 0.12))), 0.13) + step(length((p - vec2(0.38, 0.28)) * vec2(1.0, 1.0 / max(blink, 0.12))), 0.13);
                float mouth = step(abs(length(p - vec2(0.0, 0.05)) - 0.55), 0.06) * step(p.y, -0.1);
                c = mix(c, vec3(0.03), clamp(eyes + mouth, 0.0, 1.0));
              } else {
                float st = step(0.5, fract(lon * 2.2 - time * 0.8 + lat * 1.3));
                c = mix(vec3(0.1, 0.8, 1.8), vec3(1.8, 0.1, 0.9), st);
              }
              vec2 led = fract(vec2(lon * 38.0, lat * 38.0)) - 0.5;
              c *= 0.55 + 0.45 * smoothstep(0.55, 0.2, length(led));
              gl_FragColor = vec4(c, 1.0);
            }`,
        });
        const ball = mesh(new THREE.SphereGeometry(25, 64, 40), mat, g, 0, 19, 0, false);
        ball.receiveShadow = false;
        mesh(new THREE.CylinderGeometry(24, 26, 4, 40), std("#1b1d2b"), g, 0, 1, 0);
        updaters.push((t) => (uniforms.time.value = t));
        break;
      }
      case "casino": {
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 24 });
        const cream = std("#f4e3c1");
        const green = std("#4fae9a", { metalness: 0.5, roughness: 0.35 });
        const gold = std("#e7b84a", { metalness: 0.8, roughness: 0.3 });
        mesh(box(30, 12, 12, 0.5), cream, g, 0, 6, -2);
        mesh(box(32, 0.8, 13.4, 0.2), std("#d9c29a"), g, 0, 12.2, -2);
        for (const sx of [-12, 12]) {
          mesh(box(7, 19, 8, 0.5), cream, g, sx, 9.5, 0);
          mesh(new THREE.SphereGeometry(3.6, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), green, g, sx, 19, 0);
          mesh(new THREE.ConeGeometry(0.3, 3, 8), gold, g, sx, 23.8, 0);
        }
        mesh(new THREE.SphereGeometry(5, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), green, g, 0, 12.4, -2);
        for (let k = -4; k <= 4; k++) {
          mesh(new THREE.CylinderGeometry(0.35, 0.4, 7, 10), cream, g, k * 1.8, 3.5, 4.6);
          mesh(new THREE.PlaneGeometry(1.1, 3), glow(1.6, 1.1, 0.45), g, k * 1.8 + 0.9, 3.2, 4.02, false);
        }
        mesh(box(18, 1.2, 2.2, 0.2), gold, g, 0, 7.4, 4.4);
        break;
      }
      case "arch": {
        const { g, half } = across(lm.at);
        const colors = def.id === "belgium" ? ["#e3141f", "#ffd400"] : ["#e3141f", "#f4f6fb"];
        for (let k = 0; k < 16; k++) {
          const seg = mesh(new THREE.TorusGeometry(half, 1.0, 10, 8, Math.PI / 16), std(colors[k % 2], { roughness: 0.4 }), g);
          seg.rotation.z = (k / 16) * Math.PI;
          seg.scale.y = 0.78;
        }
        const label = def.name.toUpperCase();
        const tex = bannerTexture(`arch-${label}`, label, "#10131c", "#ffffff", 768, 128);
        for (const s of [1, -1]) {
          const b = mesh(new THREE.PlaneGeometry(11, 1.85), new THREE.MeshBasicMaterial({ map: tex }), g, 0, half * 0.78 - 0.1, s * 1.05, false);
          b.rotation.y = s > 0 ? 0 : Math.PI;
        }
        break;
      }
      case "footbridge": {
        const { g, half } = across(lm.at);
        for (const s of [1, -1]) {
          mesh(box(2.2, 9, 3, 0.3), std("#dfe3ea"), g, s * (half + 0.8), 4.5, 0);
          mesh(box(2.4, 1.2, 3.2, 0.2), std("#1757d6"), g, s * (half + 0.8), 9.6, 0);
        }
        mesh(box(half * 2 + 2, 1.6, 2.6, 0.2), std("#dfe3ea"), g, 0, 7.8, 0);
        const tex = bannerTexture("bridge", def.name.toUpperCase(), "#1757d6", "#ffffff", 1024, 110);
        for (const s of [1, -1]) {
          const b = mesh(new THREE.PlaneGeometry(half * 2 - 2, 1.5), new THREE.MeshBasicMaterial({ map: tex }), g, 0, 7.8, s * 1.32, false);
          b.rotation.y = s > 0 ? 0 : Math.PI;
        }
        break;
      }
      case "torii": {
        const { g, half } = across(lm.at);
        const red = std("#d8321f", { roughness: 0.45 });
        for (const s of [1, -1]) {
          mesh(new THREE.CylinderGeometry(0.75, 0.85, 11, 14), red, g, s * (half + 0.4), 5.5, 0);
          mesh(new THREE.CylinderGeometry(1.05, 1.15, 0.8, 14), std("#23252c"), g, s * (half + 0.4), 0.4, 0);
        }
        mesh(box(half * 2 + 3, 0.9, 1, 0.15), red, g, 0, 8.6, 0);
        mesh(box(half * 2 + 6, 1.2, 1.4, 0.2), red, g, 0, 11, 0);
        mesh(box(half * 2 + 7, 0.5, 1.7, 0.15), std("#23252c"), g, 0, 11.8, 0);
        break;
      }
      case "sign": {
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 6 });
        const back = model.pose(lm.at * model.length);
        g.rotation.y = back.heading + Math.PI + lm.side * 0.45;
        for (const s of [1, -1]) mesh(new THREE.CylinderGeometry(0.18, 0.18, 7, 8), steel, g, s * 2.4, 3.5, 0);
        const c = document.createElement("canvas");
        c.width = 512;
        c.height = 320;
        const cx2 = c.getContext("2d")!;
        cx2.fillStyle = "#ffd23f";
        cx2.beginPath();
        cx2.moveTo(256, 4);
        cx2.lineTo(508, 160);
        cx2.lineTo(256, 316);
        cx2.lineTo(4, 160);
        cx2.fill();
        cx2.fillStyle = "#fdfdfd";
        cx2.beginPath();
        cx2.moveTo(256, 24);
        cx2.lineTo(478, 160);
        cx2.lineTo(256, 296);
        cx2.lineTo(34, 160);
        cx2.fill();
        cx2.textAlign = "center";
        cx2.fillStyle = "#1c3fbf";
        cx2.font = '800 34px "Barlow Condensed", sans-serif';
        cx2.fillText("WELCOME TO FABULOUS", 256, 112);
        cx2.fillStyle = "#e3141f";
        cx2.font = 'italic 900 80px "Barlow Condensed", sans-serif';
        cx2.fillText("NEON STRIP", 256, 192);
        cx2.fillStyle = "#1c3fbf";
        cx2.font = '800 34px "Barlow Condensed", sans-serif';
        cx2.fillText("MINI GP", 256, 240);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.userData.owned = true;
        const sm = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4, color: new THREE.Color(1.35, 1.35, 1.35), side: THREE.DoubleSide });
        mesh(new THREE.PlaneGeometry(9, 5.6), sm, g, 0, 8.6, 0.1, false);
        break;
      }
      case "turbines": {
        for (let k = 0; k < 5; k++) {
          const { g } = beside(lm.at + k * 0.035, lm.side, lm.dist + k * 14 + (k % 2) * 30);
          const white = std("#eef1f6", { roughness: 0.4 });
          mesh(new THREE.CylinderGeometry(0.6, 1.4, 38, 12), white, g, 0, 19, 0);
          const rotor = new THREE.Group();
          rotor.position.set(0, 38, 1.4);
          mesh(new THREE.SphereGeometry(1.2, 12, 10), white, rotor);
          for (let b = 0; b < 3; b++) {
            const blade = new THREE.Group();
            blade.rotation.z = (b / 3) * Math.PI * 2;
            mesh(box(1.1, 17, 0.25, 0.1), white, blade, 0, 9, 0);
            rotor.add(blade);
          }
          g.add(rotor);
          updaters.push((t) => (rotor.rotation.z = t * 0.9 + k));
        }
        break;
      }
      case "lighthouse": {
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 8 });
        for (let k = 0; k < 6; k++)
          mesh(new THREE.CylinderGeometry(3 - (k + 1) * 0.25, 3 - k * 0.25, 4, 20), std(k % 2 ? "#f4f6fb" : "#d8222c"), g, 0, 2 + k * 4, 0);
        mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.2, 16), glow(2.6, 2.2, 1.0), g, 0, 25, 0, false);
        mesh(new THREE.ConeGeometry(2.1, 2.2, 16), std("#d8222c"), g, 0, 27.2, 0);
        break;
      }
      case "yas": {
        const { g, half } = across(lm.at);
        const count = 15;
        const mats: THREE.MeshBasicMaterial[] = [];
        for (let k = 0; k < count; k++) {
          const t = k / (count - 1);
          const rz = (t - 0.5) * 58;
          const bulge = 1 + Math.sin(t * Math.PI) * 0.3;
          const mat = glow(1, 1, 1);
          mats.push(mat);
          const rib = mesh(new THREE.TorusGeometry(half + 1.5, 0.22, 6, 48, Math.PI), mat, g, 0, 0, rz, false);
          rib.scale.y = 0.62 * bulge + Math.sin(t * Math.PI * 3) * 0.05;
        }
        for (let a = 0.5; a < 6; a++) {
          const ang = (a / 6) * Math.PI;
          const pts = Array.from({ length: 20 }, (_, k) => {
            const t = k / 19;
            const bulge = 1 + Math.sin(t * Math.PI) * 0.3;
            return new THREE.Vector3(Math.cos(ang) * (half + 1.5), Math.sin(ang) * (half + 1.5) * (0.62 * bulge + Math.sin(t * Math.PI * 3) * 0.05), (t - 0.5) * 58);
          });
          mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.14, 5), std("#dfe4ff", { metalness: 0.7, roughness: 0.3 }), g, 0, 0, 0, false);
        }
        for (const s of [1, -1]) {
          for (let k = 0; k < 3; k++) mesh(box(8, 14 - k * 2, 14, 2.5), std("#d7dcf2", { metalness: 0.45, roughness: 0.25 }), g, s * (half + 9 + k * 2), 7 - k, (k - 1) * 17);
        }
        updaters.push((t) => mats.forEach((m, k) => m.color.setHSL((t * 0.12 + k * 0.045) % 1, 0.9, 0.6).multiplyScalar(2)));
        break;
      }
      case "yachts": {
        const i = model.idx(lm.at * model.length);
        let placed = 0;
        for (let d = lm.dist; d < lm.dist + 150 && placed < 3; d += 13) {
          for (const side of [lm.side, -lm.side]) {
            const p = model.pose(lm.at * model.length + (rnd() - 0.5) * 50, side * (model.halfWidth + d));
            if (!model.inWater(p.x, p.z) || !free(p.x, p.z, 8) || placed >= 3) continue;
            placed++;
            excl.push({ x: p.x, z: p.z, r: 11 });
            const yacht = new THREE.Group();
            yacht.position.set(p.x, -1.1, p.z);
            yacht.rotation.y = Math.atan2(model.tx[i], model.tz[i]) + (rnd() - 0.5) * 0.7;
            const shape = new THREE.Shape();
            shape.moveTo(-2.6, -8);
            shape.lineTo(2.6, -8);
            shape.quadraticCurveTo(3.2, 3, 0, 10);
            shape.quadraticCurveTo(-3.2, 3, -2.6, -8);
            const hull = new THREE.ExtrudeGeometry(shape, { depth: 1.8, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3 });
            hull.rotateX(Math.PI / 2);
            mesh(hull, std("#f7f9fc", { roughness: 0.25, metalness: 0.2 }), yacht, 0, 2, 0);
            mesh(box(4, 1.5, 7, 0.6), std("#eef2f8"), yacht, 0, 2.9, -1.5);
            mesh(box(4.1, 0.55, 6, 0.2), std("#1d2c4f", { roughness: 0.1, metalness: 0.7 }), yacht, 0, 3.05, -1.4);
            mesh(box(3, 1.2, 4, 0.5), std("#eef2f8"), yacht, 0, 4.2, -2);
            mesh(box(2.6, 0.2, 2.6, 0.05), std(["#1757d6", "#e3141f", "#111827"][placed % 3]), yacht, 0, 5.4, -2.4);
            mesh(new THREE.CylinderGeometry(0.07, 0.07, 3, 6), steel, yacht, 0, 6.3, -2);
            group.add(yacht);
            const phase = rnd() * 6;
            updaters.push((t) => {
              yacht.position.y = -1.1 + Math.sin(t * 1.3 + phase) * 0.18;
              yacht.rotation.z = Math.sin(t * 0.9 + phase) * 0.025;
            });
          }
        }
        break;
      }
      case "banking": {
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 34 });
        const profile: THREE.Vector2[] = [new THREE.Vector2(62, 0), new THREE.Vector2(68, 1.5), new THREE.Vector2(73, 5), new THREE.Vector2(76, 10), new THREE.Vector2(77.5, 10), new THREE.Vector2(77.5, 0)];
        const lathe = new THREE.LatheGeometry(profile, 40, -0.42, 0.84);
        const bank = mesh(lathe, new THREE.MeshStandardMaterial({ color: "#b4b2a8", roughness: 0.95, side: THREE.DoubleSide }), g, 0, 0, 0);
        bank.position.set(0, -0.4, 70);
        bank.rotation.y = Math.PI;
        const bands: [number, number, number, number, string][] = [[77.4, 10, 77.4, 10.9, "#e3141f"], [72.95, 5, 73.6, 5.9, "#f4f6fb"], [76, 10.02, 77.5, 10.05, "#f4f6fb"]];
        for (const [r0, y0, r1, y1, color] of bands) {
          const band = mesh(new THREE.LatheGeometry([new THREE.Vector2(r0 - 0.15, y0), new THREE.Vector2(r1 - 0.15, y1)], 40, -0.42, 0.84), new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide }), g, 0, 0, 0, false);
          band.position.copy(bank.position);
          band.rotation.y = Math.PI;
        }
        break;
      }
      case "flags": {
        const flagTime = { value: 0 };
        updaters.push((t) => (flagTime.value = t));
        const geo = new THREE.PlaneGeometry(3.2, 2, 14, 1).translate(1.6, 0, 0);
        const c = document.createElement("canvas");
        c.width = 96;
        c.height = 60;
        const f = c.getContext("2d")!;
        for (let col = 0; col < 8; col++) for (let row = 0; row < 5; row++) {
          f.fillStyle = (row + col) % 2 ? "#fafaff" : "#151928";
          f.fillRect(col * 12, row * 12, 12, 12);
        }
        f.fillStyle = "#fa1632";
        f.fillRect(0, 0, 8, 60);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.userData.owned = true;
        const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uTime = flagTime;
          sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
             transformed.z += sin(position.x * 2.4 - uTime * 6.0 + modelMatrix[3][0]) * 0.22 * position.x / 1.6;`,
          );
        };
        for (let k = 0; k < 8; k++) {
          const s = lm.at + (k - 3.5) * 0.008;
          const { g, x, z } = beside((s + 1) % 1, lm.side, 2.2);
          if (!model.clearOf(x, z, 0.5)) {
            g.removeFromParent();
            continue;
          }
          g.position.y = model.height(s * model.length);
          mesh(new THREE.CylinderGeometry(0.08, 0.1, 9, 8), steel, g, 0, 4.5, 0);
          const flag = mesh(geo, mat, g, 0, 7.9, 0, false);
          flag.rotation.y = Math.PI / 2;
        }
        break;
      }
      case "balloon": {
        const { g } = beside(lm.at, lm.side, lm.dist);
        const balloon = new THREE.Group();
        const colors = ["#ff4d6d", "#ffd23f", "#3fa7ff", "#ffffff"];
        for (let k = 0; k < 12; k++) {
          const slice = new THREE.SphereGeometry(7, 4, 18, (k / 12) * Math.PI * 2, Math.PI / 6);
          mesh(slice, std(colors[k % colors.length], { roughness: 0.55 }), balloon, 0, 0, 0, false).scale.y = 1.18;
        }
        mesh(box(2.2, 1.6, 2.2, 0.3), std("#8a5a32"), balloon, 0, -11, 0, false);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(new THREE.CylinderGeometry(0.05, 0.05, 4, 4), steel, balloon, sx * 0.9, -8.6, sz * 0.9, false);
        balloon.position.y = 46;
        g.add(balloon);
        updaters.push((t) => {
          balloon.position.y = 46 + Math.sin(t * 0.4) * 3;
          balloon.rotation.y = t * 0.08;
        });
        break;
      }
      case "solar": {
        // pustynna farma paneli – Bahrajn
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 52 });
        const cells = new THREE.MeshStandardMaterial({
          color: "#16233f", metalness: 0.86, roughness: 0.16, envMapIntensity: 1.9,
          emissive: "#0a1730", emissiveIntensity: 0.6,
        });
        const frame = std("#98a2b6", { metalness: 0.7, roughness: 0.35 });
        const rows = 6;
        const cols = 9;
        const panelGeo = box(4.1, 0.13, 2.3);
        const panels = new THREE.InstancedMesh(panelGeo, cells, rows * cols);
        const postGeo = new THREE.CylinderGeometry(0.07, 0.09, 2.4, 6);
        const posts = new THREE.InstancedMesh(postGeo, frame, rows * cols);
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.62, 0, 0));
        const one = new THREE.Vector3(1, 1, 1);
        // panele, które wypadłyby na torze (farma stoi przy dwóch odcinkach),
        // po prostu pomijamy
        const cosY = Math.cos(g.rotation.y);
        const sinY = Math.sin(g.rotation.y);
        let k = 0;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const px = (c - (cols - 1) / 2) * 5.1;
            const pz = (r - (rows - 1) / 2) * 4.3;
            const wx = g.position.x + px * cosY + pz * sinY;
            const wz = g.position.z - px * sinY + pz * cosY;
            if (!model.clearOf(wx, wz, 3) || model.inWater(wx, wz)) continue;
            m.compose(new THREE.Vector3(px, 2.1, pz), q, one);
            panels.setMatrixAt(k, m);
            m.compose(new THREE.Vector3(px + 1.6, 1.15, pz), new THREE.Quaternion(), one);
            posts.setMatrixAt(k, m);
            k++;
          }
        }
        panels.count = k;
        posts.count = k;
        panels.castShadow = true;
        panels.receiveShadow = true;
        panels.instanceMatrix.needsUpdate = true;
        posts.instanceMatrix.needsUpdate = true;
        g.add(panels, posts);
        const cabinMat = std("#d9dde6", { metalness: 0.4, roughness: 0.5 });
        for (const [lx, lz] of [[-cols * 2.4, rows * 2.6], [cols * 2.4, -rows * 2.6], [-cols * 2.4, -rows * 2.6]] as const) {
          const wx = g.position.x + lx * cosY + lz * sinY;
          const wz = g.position.z - lx * sinY + lz * cosY;
          if (!model.clearOf(wx, wz, 3) || model.inWater(wx, wz)) continue;
          mesh(box(2.2, 1.4, 1.2, 0.2), cabinMat, g, lx, 0.7, lz);
          break;
        }
        break;
      }
      case "pagoda": {
        // chiński pawilon: kamienna podstawa, czerwone ściany, złote dachy
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 16 });
        const stone = std("#b8b3a6", { roughness: 0.9 });
        const red = std("#b7242c", { roughness: 0.55, emissive: "#3a0708", emissiveIntensity: 0.35 });
        const roof = std("#2b6b52", { roughness: 0.45, metalness: 0.15 });
        const gold = std("#e0b23c", { metalness: 0.85, roughness: 0.22 });
        const lantern = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.1, 0.35) });
        mesh(box(13, 1.1, 13, 0.2), stone, g, 0, 0.55, 0);
        let y = 1.1;
        for (let t = 0; t < 4; t++) {
          const w = 9.4 - t * 1.9;
          const h = 3.5 - t * 0.25;
          mesh(box(w, h, w), red, g, 0, y + h / 2, 0);
          for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
            const light = mesh(new THREE.SphereGeometry(0.32, 10, 8), lantern, g, (sx * w) / 2.1, y + h * 0.72, (sz * w) / 2.1, false);
            light.scale.y = 1.35;
          }
          y += h;
          const eave = mesh(new THREE.ConeGeometry(w * 0.92, 1.35, 4, 1), roof, g, 0, y + 0.5, 0);
          eave.rotation.y = Math.PI / 4;
          y += 1.15;
          mesh(new THREE.TorusGeometry(w * 0.62, 0.09, 5, 24), gold, g, 0, y - 0.15, 0, false).rotation.x = Math.PI / 2;
        }
        mesh(new THREE.CylinderGeometry(0.16, 0.16, 3.4, 8), gold, g, 0, y + 1.7, 0);
        mesh(new THREE.SphereGeometry(0.55, 14, 12), gold, g, 0, y + 3.5, 0);
        break;
      }
      case "tower": {
        // wieża obserwacyjna w stylu COTA
        const { g, x, z } = beside(lm.at, lm.side, lm.dist);
        excl.push({ x, z, r: 20 });
        const steelT = std("#3a4250", { metalness: 0.72, roughness: 0.32 });
        const white = std("#eef2f8", { metalness: 0.25, roughness: 0.42 });
        const glass = new THREE.MeshStandardMaterial({
          color: "#9fd4ff", metalness: 0.4, roughness: 0.08, emissive: "#1b4a70", emissiveIntensity: 0.8,
        });
        mesh(new THREE.CylinderGeometry(5.4, 6.4, 4, 16), white, g, 0, 2, 0);
        mesh(new THREE.CylinderGeometry(1.9, 2.7, 40, 14), steelT, g, 0, 24, 0);
        mesh(new THREE.CylinderGeometry(7.6, 6.4, 4.6, 20), glass, g, 0, 46, 0, false);
        mesh(new THREE.CylinderGeometry(8.2, 8.2, 0.7, 20), white, g, 0, 48.7, 0);
        const ring = mesh(new THREE.TorusGeometry(7.9, 0.34, 8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.1, 0.35, 0.4) }), g, 0, 45.2, 0, false);
        ring.rotation.x = Math.PI / 2;
        mesh(new THREE.CylinderGeometry(0.25, 0.45, 9, 8), white, g, 0, 53, 0);
        mesh(new THREE.SphereGeometry(0.7, 12, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.5, 0.45) }), g, 0, 57.6, 0, false);
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 5), white, g, Math.cos(ang) * 7.1, 51.5, Math.sin(ang) * 7.1);
        }
        break;
      }
    }
    // ozdoba nie może wchodzić na jezdnię
    for (const obj of group.children.slice(before)) {
      obj.name = `lm-${lm.type}`;
      pushOffRoad(obj, lm.at, lm.side);
    }
  }

  // ---------------- latarnie / reflektory
  {
    const step = th.night ? 34 : 74;
    const poles: THREE.Matrix4[] = [];

    let k = 0;
    for (let s = 20; s < model.length; s += step, k++) {
      const side = k % 2 ? 1 : -1;
      const i = model.idx(s);
      const tun = def.tunnel;
      if (model.lift[i] > 0.5 || (tun && s / model.length > tun[0] - 0.01 && s / model.length < tun[1] + 0.01)) continue;
      const bar = side > 0 ? model.barR[i] : model.barL[i];
      const p = model.pose(s, side * (bar + 1.6));
      if (!model.clearOf(p.x, p.z, 0.8) || model.inWater(p.x, p.z)) continue;
      const yaw = Math.atan2(-model.rx[i] * side, -model.rz[i] * side);
      poles.push(new THREE.Matrix4().makeRotationY(yaw).setPosition(p.x, p.y, p.z));
      excl.push({ x: p.x, z: p.z, r: 2.5 });
    }
    floodlights(group, poles, th.night || def.id === "emirates");
  }
  cornerBoards(model, group);
  if (def.id === "japan") updaters.push(blossomWind(group));

  // ---------------- budynki
  if (th.buildings) {
    const kind = th.buildings;
    const win = windowTexture(kind === "vegas" ? "night" : kind === "modern" ? "glass" : "day");
    const palettes: Record<string, string[]> = {
      monaco: ["#fff1d6", "#ffd9c0", "#ffe8a3", "#f6f2ea", "#ffc7b0", "#e9f0ff"],
      favela: ["#ff6b4a", "#ffd23f", "#4ac6ff", "#7be06b", "#ff8ad8", "#ffffff", "#b88cff"],
      vegas: ["#b9a8ff", "#ff9fe0", "#9fe8ff", "#ffd9a0", "#ffffff"],
      modern: ["#d9e4ff", "#ffffff", "#ffd9c9"],
      village: ["#f7f1e3", "#e9d6b8", "#ffffff", "#f0e0d0"],
    };
    const variants = [1, 2, 4].map((rep) => {
      const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      const uv = g.getAttribute("uv") as THREE.BufferAttribute;
      const nrm = g.getAttribute("normal") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        if (Math.abs(nrm.getY(i)) > 0.5) uv.setXY(i, 0.01, 0.01);
        else uv.setXY(i, uv.getX(i) * (rep > 2 ? 2 : 1), uv.getY(i) * rep * 0.5);
      }
      return g;
    });
    const mat = new THREE.MeshLambertMaterial({
      map: win.map,
      ...(win.emissive ? { emissiveMap: win.emissive, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: kind === "vegas" ? 1.6 : 0.8 } : {}),
    });
    type B = { x: number; y: number; z: number; w: number; h: number; d: number; a: number; c: string };
    const lists: B[][] = [[], [], []];
    const spacing = { monaco: 15, favela: 10, vegas: 30, modern: 42, village: 34 }[kind];
    const margin = kind === "modern" ? 160 : 140;
    for (let gx = minX - margin; gx < maxX + margin; gx += spacing)
      for (let gz = minZ - margin; gz < maxZ + margin; gz += spacing) {
        const x = gx + (rnd() - 0.5) * spacing * 0.5;
        const z = gz + (rnd() - 0.5) * spacing * 0.5;
        const near = model.distanceTo(x, z, 110);
        if (model.inWater(x, z)) continue;
        let w = 8 + rnd() * 6;
        let d = 8 + rnd() * 5;
        let h = 6;
        let need = 5;
        if (kind === "monaco") {
          if (near.dist > 100 && rnd() > 0.35) continue;
          h = 7 + rnd() * 15 + (near.dist > 45 ? rnd() * 12 : 0);
          need = w * 0.75 + 2;
        } else if (kind === "favela") {
          if (near.dist < 26 || fbm(x / 70, z / 70) < 0.53) continue;
          w = 5 + rnd() * 3;
          d = 5 + rnd() * 2;
          h = 3 + rnd() * 4;
          need = 16;
        } else if (kind === "vegas") {
          if (rnd() > 0.65) continue;
          w = 12 + rnd() * 10;
          d = 12 + rnd() * 10;
          h = 16 + rnd() * rnd() * 70;
          need = w * 0.75 + 7;
        } else if (kind === "modern") {
          if (near.dist < 55 || rnd() > 0.45) continue;
          w = 10 + rnd() * 8;
          d = 10 + rnd() * 8;
          h = 14 + rnd() * 36;
          need = 40;
        } else {
          if (near.dist < 28 || rnd() > 0.16) continue;
          w = 6 + rnd() * 4;
          d = 6 + rnd() * 3;
          h = 4 + rnd() * 3;
          need = 20;
        }
        if (!free(x, z, need)) continue;
        const i = near.i >= 0 ? near.i : 0;
        const a = near.i >= 0 ? Math.atan2(model.tx[i], model.tz[i]) : rnd() * 3;
        const colors = palettes[kind];
        lists[h < 9 ? 0 : h < 26 ? 1 : 2].push({ x, y: groundHeight(x, z) - 0.5, z, w, h, d, a, c: colors[Math.floor(rnd() * colors.length)] });
        excl.push({ x, z, r: Math.max(w, d) * 0.6 });
      }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    lists.forEach((list, v) => {
      if (!list.length) return;
      const inst = new THREE.InstancedMesh(variants[v], mat, list.length);
      list.forEach((b, i) => {
        q.setFromAxisAngle(up, b.a);
        m.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
        inst.setMatrixAt(i, m);
        inst.setColorAt(i, C(b.c));
      });
      inst.castShadow = kind !== "vegas";
      inst.receiveShadow = true;
      group.add(inst);
    });
    // dachy
    const all = lists.flat();
    if (all.length && kind !== "vegas" && kind !== "modern") {
      const pyramid = kind === "village" || kind === "favela";
      const roofGeo = pyramid
        ? new THREE.ConeGeometry(0.78, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0)
        : new THREE.BoxGeometry(1.08, 1, 1.08).translate(0, 0.5, 0);
      const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshLambertMaterial(), all.length);
      all.forEach((b, i) => {
        q.setFromAxisAngle(up, b.a);
        m.compose(new THREE.Vector3(b.x, b.y + b.h, b.z), q, new THREE.Vector3(b.w, pyramid ? 2.6 : 0.7, b.d));
        roofs.setMatrixAt(i, m);
        roofs.setColorAt(i, C(["#c8583c", "#b8492f", "#d56f45", "#8f4a3a"][i % 4]));
      });
      roofs.castShadow = true;
      group.add(roofs);
    }
  }

  // Trees share an atlas; the number of draw calls doesn't depend on forest density.
  {
    const kinds = th.trees.kinds;
    const grove = new Grove(th);
    // las w tle nie rzuca cieni – oszczędza całą jedną generację mapy cieni
    const forestGrove = new Grove(th);
    const put = (x: number, z: number, scale: number) => {
      const kind = kinds[Math.floor(rnd() * kinds.length)];
      grove.add(kind, x, groundHeight(x, z), z, scale, rnd);
    };
    const putFar = (x: number, z: number, scale: number) => {
      const kind = kinds[Math.floor(rnd() * kinds.length)];
      forestGrove.add(kind, x, groundHeight(x, z), z, scale, rnd);
    };
    // szpaler przy bandach
    const step = Math.max(3, Math.round(6 / model.ds));
    for (let i = 0; i < model.n; i += step) {
      for (const side of [1, -1]) {
        if (rnd() > th.trees.near) continue;
        const bar = side > 0 ? model.barR[i] : model.barL[i];
        // korona drzewa ma teraz realną szerokość, więc trzymamy ją dalej od bandy
        const off = side * (bar + 5.2 + rnd() * 7.5);
        const x = model.x[i] + model.rx[i] * off + (rnd() - 0.5) * 3;
        const z = model.z[i] + model.rz[i] * off + (rnd() - 0.5) * 3;
        const tun = def.tunnel;
        if (tun && i / model.n > tun[0] - 0.015 && i / model.n < tun[1] + 0.015) continue;
        if (!free(x, z, 4.6) || model.inWater(x, z) || model.lift[i] > 0.5) continue;
        put(x, z, 0.8 + rnd() * 0.42);
      }
    }
    // las w tle
    const margin = 210;
    const area = (maxX - minX + margin * 2) * (maxZ - minZ + margin * 2);
    const count = Math.min(1500, Math.floor((area / 1150) * th.trees.density));
    for (let k = 0, made = 0; k < count * 2 && made < count; k++) {
      const x = minX - margin + rnd() * (maxX - minX + margin * 2);
      const z = minZ - margin + rnd() * (maxZ - minZ + margin * 2);
      if (fbm(x / 60 + 3, z / 60) < 0.42 && rnd() < 0.8) continue;
      if (model.inWater(x, z) || !free(x, z, 10)) continue;
      putFar(x, z, 0.9 + rnd() * 0.8);
      made++;
    }
    group.add(grove.build(rnd));
    group.add(forestGrove.build(rnd, false));
    updaters.push(t => {
      grove.update(t);
      forestGrove.update(t);
    });
  }

  // Pit timing boxes and hospitality decks on clear start straights.
  {
    const s = model.length - 20;
    const i = model.idx(s);
    const windows = windowTexture(th.night ? "night" : "glass");
    const glass = std("#6180ab", { map: windows.map, roughness: 0.24, metalness: 0.38 });
    for (const side of [1, -1]) {
      const bar = side > 0 ? model.barR[i] : model.barL[i];
      const p = model.pose(s, side * (bar + 6.5));
      const ok = [-13, 0, 13].every(d => {
        const x = p.x + model.tx[i] * d, z = p.z + model.tz[i] * d;
        return free(x, z, 4.2) && !model.inWater(x, z);
      });
      if (!ok) continue;
      const { g } = beside(s / model.length, side, 6.5);
      mesh(new THREE.BoxGeometry(29, 5.5, 8), steel, g, 0, 2.25, 0);
      mesh(new THREE.BoxGeometry(30, 0.54, 8.75), roofMat, g, 0, 5.2, 0);
      mesh(new THREE.BoxGeometry(30, 0.3, 9), std(th.kerb[0]), g, 0, 4.88, 0);
      mesh(new THREE.BoxGeometry(28.8, 2.25, 8.1), glass, g, 0, 3.6, 0);
      mesh(new THREE.PlaneGeometry(27, 2.2), new THREE.MeshLambertMaterial({ map: crowdTexture(th.crowd) }), g, 0, 6.48, 0.65, false);
      mesh(new THREE.BoxGeometry(29, 0.4, 6), roofMat, g, 0, 8, 0);
      for (const x of [-13.5, -4.5, 4.5, 13.5]) mesh(new THREE.BoxGeometry(0.22, 3, 0.22), steel, g, x, 6.48, 1.1);
    }
  }

  // ---------------- detale toru: posterunki sędziów, mury z opon, telebimy
  {
    const steelD = std("#3a4150", { metalness: 0.45, roughness: 0.5 });
    const orange = std("#ff7a1a", { roughness: 0.55, emissive: "#ff4d00", emissiveIntensity: 0.18 });
    const white = std("#eef1f6", { roughness: 0.7 });
    const dark = std("#20242e", { roughness: 0.8 });
    const tyreMat = std("#191a1f", { roughness: 0.95 });
    const flagCloth = (color: string) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
    const waving: { pivot: THREE.Object3D; phase: number }[] = [];
    const flagColors = [th.kerb[0], th.kerb[1], "#ffd23f", "#3fa7ff", "#ff4d4d", "#41d97b"];

    // sędzia z chorągiewką — jedna geometria, wiele instancji w scenie
    const marshal = mergeGeometries([
      colored(new THREE.CylinderGeometry(0.28, 0.24, 0.72, 6), "#ff7a1a", [0, 0.5, 0]),
      colored(new THREE.CylinderGeometry(0.235, 0.255, 0.42, 6), "#23262f", [0, 0.16, 0]),
      colored(new THREE.IcosahedronGeometry(0.2, 0), "#f0c9a4", [0, 1.03, 0]),
      colored(new THREE.SphereGeometry(0.205, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), "#f2f4f8", [0, 1.09, 0]),
      colored(new THREE.BoxGeometry(0.11, 0.46, 0.13), "#ff7a1a", [-0.31, 0.72, 0], [0, 0, 0.55]),
      colored(new THREE.BoxGeometry(0.11, 0.46, 0.13), "#ff7a1a", [0.31, 0.72, 0], [0, 0, -0.55]),
    ])!;
    const marshalMat = new THREE.MeshLambertMaterial({ vertexColors: true });

    const posts = detail >= 2 ? 14 : detail >= 1 ? 10 : 0;
    for (let k = 0; k < posts; k++) {
      const at = (k + 0.35) / posts;
      const side = k % 2 ? 1 : -1;
      const s = at * model.length;
      const i = model.idx(s);
      const bar = side > 0 ? model.barR[i] : model.barL[i];
      const probe = model.pose(s, side * (bar + 4.6));
      if (!free(probe.x, probe.z, 0.5) || model.inWater(probe.x, probe.z)) continue;
      const { g } = beside(at, side, 7.2);
      g.position.y = Math.min(groundHeight(g.position.x, g.position.z), model.height(s) + 0.3);
      for (const [lx, lz] of [[-1.35, -0.95], [1.35, -0.95], [-1.35, 0.95], [1.35, 0.95]])
        mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.4, 6), steelD, g, lx, 1.2, lz);
      mesh(new THREE.BoxGeometry(3.4, 0.14, 2.6), white, g, 0, 2.44, 0);
      mesh(new THREE.BoxGeometry(3.4, 0.3, 0.12), orange, g, 0, 2.3, 1.26);
      mesh(new THREE.BoxGeometry(3.2, 1.55, 0.1), white, g, 0, 1.6, -1.08);
      mesh(new THREE.BoxGeometry(2.5, 0.85, 0.06), dark, g, 0, 1.78, -1.0, false);
      mesh(marshal, marshalMat, g, 0.55, 0, 0.25);
      const pivot = new THREE.Group();
      pivot.position.set(-0.5, 0.78, 0.3);
      g.add(pivot);
      mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.15, 5), steelD, pivot, 0, 0.55, 0);
      mesh(new THREE.PlaneGeometry(0.9, 0.55), flagCloth(flagColors[k % flagColors.length]), pivot, 0.48, 1.0, 0, false);
      waving.push({ pivot, phase: rnd() * 6.2 });
    }

    // mury z opon na wyjściach z zakrętów
    const tyreGeo = new THREE.TorusGeometry(0.36, 0.135, 6, 12).rotateX(Math.PI / 2);
    const stacks: { x: number; y: number; z: number; tint: number }[] = [];
    const wallSpots = detail >= 2 ? 10 : detail >= 1 ? 7 : 0;
    for (let k = 0; k < wallSpots; k++) {
      const at = (k + 0.73) / wallSpots;
      const s = at * model.length;
      const i = model.idx(s);
      if (Math.abs(model.curv[i]) < 0.016) continue;
      for (const side of [1, -1]) {
        const bar = side > 0 ? model.barR[i] : model.barL[i];
        for (let n = 0; n < 3; n++) {
          const p = model.pose(s + n * 1.7, side * (bar + 1.7));
          if (model.inWater(p.x, p.z) || !model.clearOf(p.x, p.z, 0.4)) continue;
          const h = model.height(s + n * 1.7);
          for (let layer = 0; layer < 3; layer++) stacks.push({ x: p.x, y: h + 0.16 + layer * 0.28, z: p.z, tint: (layer + n + k) % 5 });
        }
      }
    }
    if (stacks.length) {
      const tyres = new THREE.InstancedMesh(tyreGeo, tyreMat, stacks.length);
      const m = new THREE.Matrix4();
      const tints = ["#ffffff", "#e10600", "#ffd23f", "#3fa7ff", "#191a1f"];
      stacks.forEach((st, idx) => {
        m.identity().setPosition(st.x, st.y, st.z);
        tyres.setMatrixAt(idx, m);
        tyres.setColorAt(idx, C(tints[st.tint]));
      });
      tyres.castShadow = true;
      tyres.receiveShadow = true;
      group.add(tyres);
    }

    // telebimy z żywym obrazem
    const screenTex = bannerTexture("live", "MINIGP  LIVE", "#0b1220", "#ffd23f", 512, 192);
    const screens = (detail >= 2 ? [[0.34, 1], [0.71, -1], [0.12, -1]] : detail >= 1 ? [[0.34, 1], [0.71, -1]] : []) as [number, 1 | -1][];
    for (const [at, side] of screens) {
      const s = at * model.length;
      const i = model.idx(s);
      const bar = side > 0 ? model.barR[i] : model.barL[i];
      const probe = model.pose(s, side * (bar + 6));
      if (!free(probe.x, probe.z, 5) || model.inWater(probe.x, probe.z)) continue;
      const { g } = beside(at, side, 11);
      g.position.y = Math.min(groundHeight(g.position.x, g.position.z), model.height(s) + 0.5);
      for (const lx of [-3.4, 3.4]) mesh(new THREE.BoxGeometry(0.3, 6.6, 0.3), steelD, g, lx, 3.3, 0);
      mesh(new THREE.BoxGeometry(0.16, 0.16, 1.6), steelD, g, 0, 1.4, 0.5);
      mesh(new THREE.BoxGeometry(7.7, 4.5, 0.4), dark, g, 0, 5.3, 0);
      mesh(new THREE.PlaneGeometry(7.2, 3.95), new THREE.MeshBasicMaterial({ map: screenTex }), g, 0, 5.3, 0.22, false);
      mesh(new THREE.PlaneGeometry(10.4, 5.6), new THREE.MeshBasicMaterial({
        map: screenTex, transparent: true, opacity: th.night ? 0.4 : 0.16, blending: THREE.AdditiveBlending, depthWrite: false,
      }), g, 0, 5.3, 0.26, false);
    }

    // chorągiewki na bandach trybun
    def.grandstands.forEach(([at, side], gi) => {
      const s = at * model.length;
      const i = model.idx(s);
      const bar = side > 0 ? model.barR[i] : model.barL[i];
      const flagCount = detail >= 2 ? 6 : detail >= 1 ? 4 : 0;
      for (let n = 0; n < flagCount; n++) {
        const p = model.pose(s - 12 + n * 6, side * (bar + 4.2));
        if (!free(p.x, p.z, 0.4) || model.inWater(p.x, p.z)) continue;
        const pivot = new THREE.Group();
        pivot.position.set(p.x, model.height(s - 12 + n * 6) + 0.2, p.z);
        group.add(pivot);
        mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 5), steelD, pivot, 0, 1.7, 0, false);
        mesh(new THREE.PlaneGeometry(1.5, 0.95), flagCloth(flagColors[(gi + n) % flagColors.length]), pivot, 0.78, 3.0, 0, false);
        waving.push({ pivot, phase: rnd() * 6.2 });
      }
    });

    if (waving.length) {
      updaters.push((t) => {
        for (const w of waving) {
          w.pivot.rotation.z = Math.sin(t * 5.4 + w.phase) * 0.2;
          w.pivot.rotation.y = Math.sin(t * 2.7 + w.phase * 1.7) * 0.5;
        }
      });
    }
  }

  settleOffRoad();

  return {
    group,
    update(t, dt, cam) {
      for (const u of updaters) u(t, dt, cam);
    },
    cheer(amount: number) {
      cheer.value = clamp01(amount);
    },
  };
}
