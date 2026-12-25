import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TrackModel } from "./trackModel";
import { GRID_SIZE, gridSlot } from "./launch";
import { fbm, mod, mulberry32, smoothstep } from "../core/math";
import { AD_COUNT, adTexture, asphaltTexture, bannerTexture, checkerTexture, detailTexture, fenceTexture, kerbTexture } from "./textures";

export interface TrackVisual {
  group: THREE.Group;
  groundHeight: (x: number, z: number) => number;
  setLights: (count: number) => void;
  update: (time: number, camera: THREE.Camera) => void;
}

class GeoBuilder {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  vertex(p: [number, number, number], c?: THREE.Color, uv: [number, number] = [0, 0]) {
    this.pos.push(...p);
    this.uv.push(...uv);
    if (c) this.col.push(c.r, c.g, c.b);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number) {
    // a-b w poprzek, c-d o krok dalej
    this.idx.push(a, b, c, b, d, c);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
  get empty() {
    return this.idx.length === 0;
  }
}

export function buildTrackVisual(model: TrackModel): TrackVisual {
  const { n, ds, halfWidth: hw } = model;
  const theme = model.def.theme;
  const group = new THREE.Group();
  const updaters: ((t: number) => void)[] = [];
  const rnd = mulberry32(99);
  const C = (c: string) => new THREE.Color(c);

  /** Punkt przy próbce i (indeks może wykraczać poza zakres), z przesunięciem bocznym i wysokością. */
  const P = (i: number, lat: number, h: number): [number, number, number] => {
    const k = mod(i, n);
    return [model.x[k] + model.rx[k] * lat, model.base[k] + model.lift[k] + h, model.z[k] + model.rz[k] * lat];
  };
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = false, receive = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    group.add(m);
    return m;
  };

  // Share the large vertex buffers, but cull the road, terrain and shadow
  // casters by sector instead of submitting the entire circuit every frame.
  const sectors: THREE.Mesh[] = [];
  const tiled = (geo: THREE.BufferGeometry, mat: THREE.Material, casts = false) => {
    const p = geo.getAttribute("position");
    const indices = geo.getIndex()!.array;
    const cells = new Map<number, { box: THREE.Box3; indices: number[] }>();
    const v = new THREE.Vector3();
    for (let k = 0; k < indices.length; k += 3) {
      const first = indices[k];
      const key = Math.floor(p.getX(first) / 132) + 1024 * Math.floor(p.getZ(first) / 132);
      let cell = cells.get(key);
      if (!cell) cells.set(key, cell = { box: new THREE.Box3(), indices: [] });
      for (let j = k; j < k + 3; j++) {
        cell.indices.push(indices[j]);
        cell.box.expandByPoint(v.fromBufferAttribute(p, indices[j]));
      }
    }
    for (const cell of cells.values()) {
      const tile = new THREE.BufferGeometry();
      for (const [key, attr] of Object.entries(geo.attributes)) tile.setAttribute(key, attr);
      tile.setIndex(cell.indices);
      tile.boundingBox = cell.box;
      tile.boundingSphere = cell.box.getBoundingSphere(new THREE.Sphere());
      sectors.push(add(tile, mat, casts));
    }
  };

  // ---------------- asfalt
  {
    const b = new GeoBuilder();
    const repeat = model.length / Math.max(1, Math.round(model.length / 34));
    const cols = 9;
    for (let i = 0; i <= n; i++) {
      for (let c = 0; c < cols; c++) {
        const lat = -hw + (c / (cols - 1)) * hw * 2;
        const line = model.racing[mod(i, n)];
        const edge = smoothstep(0.72, 1, Math.abs(lat) / hw);
        const shade = (1 - 0.14 * Math.exp(-(((lat - line) / 2.4) ** 2))) * (1 - edge * 0.17);
        const accent = theme.night ? 0.68 * edge * (0.5 + Math.sin(i * 0.15) * 0.5) : 0;
        const col = new THREE.Color(shade + accent * 1.5, shade, shade + accent * 2.5);
        b.vertex(P(i, lat, 0.03), col, [c / (cols - 1), (i * ds) / repeat]);
      }
      if (i > 0)
        for (let c = 0; c < cols - 1; c++) {
          const a = (i - 1) * cols + c;
          b.quad(a, a + 1, a + cols, a + cols + 1);
        }
    }
    tiled(b.build(), new THREE.MeshStandardMaterial({
      map: asphaltTexture(theme.road), vertexColors: true,
      roughness: theme.night ? 0.42 : 0.62, metalness: 0.14, envMapIntensity: theme.night ? 1.7 : 1.25,
    }));
  }

  // ---------------- ślady gumy w zakrętach (jak na referencji)
  {
    const b = new GeoBuilder();
    const dark = C("#000000");
    let i = 0;
    while (i < n) {
      if (Math.abs(model.curv[i]) < 1 / 75) {
        i++;
        continue;
      }
      let e = i;
      while (e < n && Math.abs(model.curv[e]) >= 1 / 75) e++;
      const sign = Math.sign(model.curv[i]);
      const count = 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < count; k++) {
        const off = (rnd() - 0.5) * 6 - sign * rnd() * 2;
        const from = i - 8 - Math.floor(rnd() * 12);
        const to = e + 4 + Math.floor(rnd() * 14);
        for (const wheel of [-1.05, 1.05]) {
          let prev = -1;
          for (let j = from; j <= to; j++) {
            const t = (j - from) / (to - from);
            const lat = Math.max(-hw + 0.6, Math.min(hw - 0.6, model.racing[mod(j, n)] + off + wheel + Math.sin(t * 6 + k) * 0.35));
            const w = 0.24 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.03;
            const a = b.vertex(P(j, lat - w, 0.045), dark);
            b.vertex(P(j, lat + w, 0.045), dark);
            if (prev >= 0) b.quad(prev, prev + 1, a, a + 1);
            prev = a;
          }
        }
      }
      i = e + 1;
    }
    if (!b.empty) {
      const m = add(b.build(), new THREE.MeshBasicMaterial({ color: "#050507", transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false, false);
      m.renderOrder = 1;
    }
  }

  // ---------------- krawężniki
  {
    const b = new GeoBuilder();
    const colors = theme.kerb.map(C);
    for (const side of [1, -1]) {
      const flags = side > 0 ? model.kerbR : model.kerbL;
      for (let i = 0; i < n; i++) {
        if (!flags[i] || !flags[(i + 1) % n]) continue;
        const col = colors[i % 2];
        const profile: [number, number][] = [[hw - 0.12, 0.04], [hw + 0.3, 0.15], [hw + 1.35, 0.17], [hw + 1.72, 0.02]];
        const ordered = side > 0 ? profile : [...profile].reverse();
        const base = ordered.map(([o, h]) => b.vertex(P(i, side * o, h), col, [(o - hw + 0.12) / 1.84, 0]));
        const next = ordered.map(([o, h]) => b.vertex(P(i + 1, side * o, h), col, [(o - hw + 0.12) / 1.84, 1]));
        for (let c = 0; c < ordered.length - 1; c++) b.quad(base[c], base[c + 1], next[c], next[c + 1]);
      }
    }
    if (!b.empty) add(b.build(), new THREE.MeshStandardMaterial({ map: kerbTexture(), vertexColors: true, roughness: 0.42, metalness: 0.1, envMapIntensity: 1.2 }));
  }

  // ---------------- pobocze (trawa / chodnik / żwir)
  {
    const b = new GeoBuilder();
    const g1 = C(theme.grass[0]);
    const g2 = C(theme.grass[1]);
    const paved1 = C(theme.night ? "#3a3b4a" : "#9a9ca3");
    const paved2 = C(theme.night ? "#42344f" : "#8c8f98");
    const gravel = C("#d9bd86");
    for (const side of [1, -1]) {
      for (let i = 0; i < n; i++) {
        const bar = side > 0 ? model.barR : model.barL;
        const o1 = Math.max(hw, bar[i] + 0.3);
        const o2 = Math.max(hw, bar[(i + 1) % n] + 0.3);
        const stripe = Math.floor(i / 7) % 2 === 0;
        let col = theme.verge === "paved" ? (stripe ? paved1 : paved2) : stripe ? g1 : g2;
        if (model.gravel[i] === side && bar[i] > hw + 3.2) col = gravel;
        const lats = side > 0 ? [hw - 0.05, o1] : [-o1, -(hw - 0.05)];
        const lats2 = side > 0 ? [hw - 0.05, o2] : [-o2, -(hw - 0.05)];
        const ao = col.clone().multiplyScalar(0.57);
        const verge = (j: number, lat: number) => b.vertex(P(j, lat, 0), Math.abs(lat) > hw ? ao : col, [lat / 4, (j * ds) / 4]);
        const a = lats.map(l => verge(i, l));
        const c = lats2.map(l => verge(i + 1, l));
        b.quad(a[0], a[1], c[0], c[1]);
      }
    }
    add(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, map: detailTexture(), roughness: 0.95 }));
  }

  // ---------------- bandy
  {
    const b = new GeoBuilder();
    const neon = new GeoBuilder();
    const dark = C(theme.barrier === "armco" ? "#1d63c4" : theme.barrier === "neon" ? "#1b1830" : "#30343e");
    const darker = C("#22252d");
    const top = C(theme.barrier === "neon" ? "#2a2740" : "#f3f5f8");
    const blocks = [C("#1c5fd0"), C("#e2222b"), C("#eef0f4")];
    const pink = new THREE.Color(2.6, 0.25, 1.5);
    const cyan = new THREE.Color(0.2, 1.8, 2.6);
    for (const side of [1, -1]) {
      const bar = side > 0 ? model.barR : model.barL;
      for (let i = 0; i < n; i++) {
        const tec = blocks[Math.floor(i / 3) % 3];
        const face = theme.barrier === "tecpro" ? tec : theme.barrier === "armco" && Math.floor(i / 6) % 5 === 0 ? top : dark;
        const groups: { pts: [number, number][]; col: THREE.Color }[] = [
          { pts: [[0, -0.7], [0, 0.19]], col: darker },
          { pts: [[0, 0.19], [0, 0.76]], col: face },
          { pts: [[0, 0.76], [0, 0.8]], col: darker },
          { pts: [[0, 0.8], [0.08, 0.98], [0.28, 1.09], [0.5, 1.03], [0.62, 0.84]], col: top },
          { pts: [[0.62, 0.84], [0.66, -0.7]], col: darker },
        ];
        for (const grp of groups) {
          const ordered = side > 0 ? grp.pts : [...grp.pts].reverse();
          const a = ordered.map(([o, h]) => b.vertex(P(i, side * (bar[i] + o), h), grp.col));
          const c = ordered.map(([o, h]) => b.vertex(P(i + 1, side * (bar[(i + 1) % n] + o), h), grp.col));
          for (let k = 0; k < ordered.length - 1; k++) b.quad(a[k], a[k + 1], c[k], c[k + 1]);
        }
        if (theme.barrier === "neon") {
          const col = Math.floor(i / 22) % 2 ? pink : cyan;
          const lats = side > 0 ? [0.12, 0.44] : [0.44, 0.12];
          const a = lats.map((o) => neon.vertex(P(i, side * (bar[i] + o), 1.12), col));
          const c = lats.map((o) => neon.vertex(P(i + 1, side * (bar[(i + 1) % n] + o), 1.12), col));
          neon.quad(a[0], a[1], c[0], c[1]);
        }
      }
    }
    tiled(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.08 }), true);
    if (!neon.empty) add(neon.build(), new THREE.MeshBasicMaterial({ vertexColors: true }), false, false);
  }

  // ---------------- siatka ochronna i słupki
  if (theme.barrier !== "white") {
    const b = new GeoBuilder();
    const posts: THREE.Matrix4[] = [];
    for (const side of [1, -1]) {
      const bar = side > 0 ? model.barR : model.barL;
      for (let i = 0; i < n; i++) {
        const tun = model.def.tunnel;
        if (tun && i / n > tun[0] - 0.004 && i / n < tun[1] + 0.004) continue;
        const o1 = side * (bar[i] + 0.55);
        const o2 = side * (bar[(i + 1) % n] + 0.55);
        const u1 = (i * ds) / 1.2;
        const u2 = ((i + 1) * ds) / 1.2;
        const a = b.vertex(P(i, o1, 1.0), undefined, [u1, 0]);
        const bb = b.vertex(P(i, o1, 3.1), undefined, [u1, 1.75]);
        const c = b.vertex(P(i + 1, o2, 1.0), undefined, [u2, 0]);
        const d = b.vertex(P(i + 1, o2, 3.1), undefined, [u2, 1.75]);
        b.quad(a, bb, c, d);
        if (i % 4 === 0) posts.push(new THREE.Matrix4().makeTranslation(...P(i, o1, 1.6)));
      }
    }
    add(b.build(), new THREE.MeshBasicMaterial({ map: fenceTexture(), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }), false, false);
    const inst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.07, 3.1, 6), new THREE.MeshStandardMaterial({ color: "#8b93a3", metalness: 0.6, roughness: 0.4 }), posts.length);
    posts.forEach((m, i) => inst.setMatrixAt(i, m));
    group.add(inst);
  }

  // ---------------- reklamy na prostych
  {
    const b = new GeoBuilder();
    const step = Math.round(11 / ds);
    for (const side of [1, -1]) {
      const bar = side > 0 ? model.barR : model.barL;
      for (let i = side > 0 ? 3 : 6; i < n - step; i += step) {
        let straight = true;
        for (let d = -2; d <= step + 2; d++) if (Math.abs(model.curv[mod(i + d, n)]) > 1 / 260 || model.lift[mod(i + d, n)] > 0.5) straight = false;
        const frac = i / n;
        const tun = model.def.tunnel;
        if (!straight || rnd() < 0.25 || (tun && frac > tun[0] - 0.02 && frac < tun[1] + 0.02)) continue;
        const ad = Math.floor(rnd() * AD_COUNT);
        const v0 = 1 - (ad + 1) / AD_COUNT;
        const v1 = 1 - ad / AD_COUNT;
        const segs = 4;
        const len = step - 1;
        for (let k = 0; k < segs; k++) {
          const ia = i + (k / segs) * len;
          const ib = i + ((k + 1) / segs) * len;
          const corner = (fi: number, h: number): [number, number, number] => {
            const i0 = Math.floor(fi);
            const t = fi - i0;
            const lat = side * (bar[mod(i0, n)] + 0.72);
            const p = P(i0, lat, h);
            const q = P(i0 + 1, lat, h);
            return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
          };
          const ua = side > 0 ? 1 - k / segs : k / segs;
          const ub = side > 0 ? 1 - (k + 1) / segs : (k + 1) / segs;
          const a = b.vertex(corner(ia, 0.9), undefined, [ua, v0]);
          const c = b.vertex(corner(ib, 0.9), undefined, [ub, v0]);
          const d = b.vertex(corner(ib, 2.25), undefined, [ub, v1]);
          const e = b.vertex(corner(ia, 2.25), undefined, [ua, v1]);
          b.idx.push(a, c, d, a, d, e);
        }
      }
    }
    if (!b.empty) add(b.build(), new THREE.MeshStandardMaterial({ map: adTexture(), side: THREE.DoubleSide, roughness: 0.6 }), true);
  }

  // ---------------- linia startu i pola startowe
  {
    const b = new GeoBuilder();
    for (let c = 0; c <= 1; c++) {
      const h = 0.06;
      b.vertex(P(c ? 1 : -1, -hw + 0.4, h), undefined, [0, c]);
      b.vertex(P(c ? 1 : -1, hw - 0.4, h), undefined, [(hw * 2) / 8, c]);
    }
    b.quad(0, 1, 2, 3);
    add(b.build(), new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    const g = new GeoBuilder();
    const white = C("#ffffff");
    const line = (s: number, lat0: number, lat1: number, len: number) => {
      const p0 = model.pose(s, lat0);
      const p1 = model.pose(s, lat1);
      const q0 = model.pose(s - len, lat0);
      const q1 = model.pose(s - len, lat1);
      const a = g.vertex([q0.x, q0.y + 0.07, q0.z], white);
      const bb = g.vertex([q1.x, q1.y + 0.07, q1.z], white);
      const c = g.vertex([p0.x, p0.y + 0.07, p0.z], white);
      const d = g.vertex([p1.x, p1.y + 0.07, p1.z], white);
      g.quad(a, bb, c, d);
    };
    for (let k = 0; k < GRID_SIZE; k++) {
      const slot = gridSlot(k, hw);
      const s = slot.s + 2.9;
      const lat = slot.lateral;
      line(s, lat - 1.75, lat + 1.75, 0.22);
      line(s, lat - 1.75, lat - 1.56, 2.15);
      line(s, lat + 1.56, lat + 1.75, 2.15);
      line(s - 5.55, lat - 1.75, lat - 1.56, 0.68);
      line(s - 5.55, lat + 1.56, lat + 1.75, 0.68);
    }
    add(g.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  }

  // ---------------- bramka startowa ze światłami
  const lamps: THREE.MeshBasicMaterial[] = [];
  {
    const s = 5;
    const pose = model.pose(s);
    const gantry = new THREE.Group();
    gantry.position.set(pose.x, pose.y, pose.z);
    gantry.rotation.y = pose.heading;
    const steel = new THREE.MeshStandardMaterial({ color: "#232733", metalness: 0.55, roughness: 0.4 });
    const half = hw + 1.6;
    for (const sd of [1, -1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8.4, 0.6), steel);
      post.position.set(sd * half, 4.2, 0);
      post.castShadow = true;
      gantry.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.6, 1.9, 0.5), steel);
    beam.position.y = 8.3;
    beam.castShadow = true;
    gantry.add(beam);
    const tex = bannerTexture(`gantry-${model.def.id}`, `MINI GP  •  ${model.def.name}`, "#10131c", "#ffffff", 1024, 110);
    for (const sd of [1, -1]) {
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 1.7), new THREE.MeshBasicMaterial({ map: tex }));
      banner.position.set(0, 8.3, sd * 0.262);
      banner.rotation.y = sd > 0 ? 0 : Math.PI;
      gantry.add(banner);
    }
    const pod = new THREE.BoxGeometry(0.82, 1.45, 0.34);
    const lampGeo = new THREE.SphereGeometry(0.27, 16, 10);
    for (let i = 0; i < 5; i++) {
      // kolejność od lewej patrząc od strony stawki
      const x = (2 - i) * 1.25;
      const box = new THREE.Mesh(pod, steel);
      box.position.set(x, 6.55, 0);
      gantry.add(box);
      const mat = new THREE.MeshBasicMaterial({ color: "#2a0606" });
      lamps.push(mat);
      for (const dy of [0.34, -0.34]) {
        const lamp = new THREE.Mesh(lampGeo, mat);
        lamp.position.set(x, 6.55 + dy, -0.13);
        lamp.scale.z = 0.5;
        gantry.add(lamp);
      }
    }
    group.add(gantry);
  }

  // ---------------- most (Japonia)
  if (model.def.bridge) {
    const b = new GeoBuilder();
    const concrete = C("#b9bcc4");
    const trim = C("#e2222b");
    const pillars: THREE.BufferGeometry[] = [];
    const under = new GeoBuilder();
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (model.lift[i] < 0.4 && model.lift[j] < 0.4) continue;
      for (const side of [1, -1]) {
        const bar = side > 0 ? model.barR : model.barL;
        const lat1 = side * (bar[i] + 0.64);
        const lat2 = side * (bar[j] + 0.64);
        const strips: [number, number, THREE.Color][] = [[-0.05, -0.45, trim], [-0.45, -1.3, concrete]];
        for (const [h0, h1, col] of strips) {
          const a = b.vertex(P(i, lat1, h1), col);
          const bb = b.vertex(P(i, lat1, h0), col);
          const c = b.vertex(P(j, lat2, h1), col);
          const d = b.vertex(P(j, lat2, h0), col);
          b.quad(a, bb, c, d);
        }
      }
      // spód płyty: beton z poprzecznymi belkami
      const tone = C(i % 4 === 0 ? "#3b3f4a" : "#777c89");
      const a = under.vertex(P(i, -(model.barL[i] + 0.6), -1.3), tone);
      const bb = under.vertex(P(i, model.barR[i] + 0.6, -1.3), tone);
      const c = under.vertex(P(j, -(model.barL[j] + 0.6), -1.3), tone);
      const d = under.vertex(P(j, model.barR[j] + 0.6, -1.3), tone);
      under.quad(a, bb, c, d);
      if (i % 6 === 0 && model.lift[i] > 2.6) {
        for (const side of [1, -1]) {
          const bar = side > 0 ? model.barR[i] : model.barL[i];
          const [px, py, pz] = P(i, side * (bar - 0.2), 0);
          let blocked = false;
          for (let k = 0; k < n; k++) {
            if (model.lift[k] > 1) continue;
            if ((model.x[k] - px) ** 2 + (model.z[k] - pz) ** 2 < (hw + 2.5) ** 2) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
          const ground = model.base[i] - 0.6;
          const height = py - 1.3 - ground;
          const g = new THREE.CylinderGeometry(0.7, 0.8, height, 10);
          g.translate(px, ground + height / 2, pz);
          pillars.push(g);
        }
      }
    }
    add(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), true);
    add(under.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false);
    if (pillars.length) add(mergeGeometries(pillars)!, new THREE.MeshStandardMaterial({ color: "#a9adb6", roughness: 0.85 }), true);
  }

  // ---------------- tunel (Monako)
  if (model.def.tunnel) {
    const [a, bEnd] = model.def.tunnel;
    const i0 = Math.round(a * n);
    const i1 = Math.round(bEnd * n);
    const b = new GeoBuilder();
    const glow = new GeoBuilder();
    const wall = C("#e6d7b8");
    const roof = C("#565a66");
    const out = C("#cfc3ad");
    const light = new THREE.Color(3.2, 2.3, 1.1);
    const prof = (i: number, extra: number): [number, number][] => {
      const l = model.barL[mod(i, n)] + 0.9 + extra;
      const r = model.barR[mod(i, n)] + 0.9 + extra;
      const pts: [number, number][] = [[-l, -0.5], [-l, 4.6]];
      for (let k = 1; k < 8; k++) {
        const t = k / 8;
        pts.push([-l + (l + r) * t, 4.6 + Math.sin(Math.PI * t) * (2.6 + extra)]);
      }
      pts.push([r, 4.6], [r, -0.5]);
      return pts;
    };
    for (let i = i0; i < i1; i++) {
      for (const [extra, col] of [[0, null], [0.7, out]] as const) {
        const p = prof(i, extra);
        const q = prof(i + 1, extra);
        for (let k = 0; k < p.length - 1; k++) {
          const c = col ?? (k === 0 || k === p.length - 2 ? wall : roof);
          const v0 = b.vertex(P(i, p[k][0], p[k][1]), c);
          const v1 = b.vertex(P(i, p[k + 1][0], p[k + 1][1]), c);
          const v2 = b.vertex(P(i + 1, q[k][0], q[k][1]), c);
          const v3 = b.vertex(P(i + 1, q[k + 1][0], q[k + 1][1]), c);
          b.quad(v0, v1, v2, v3);
        }
      }
      if (i % 6 < 2) {
        // świetlówki pod sufitem
        const v0 = glow.vertex(P(i, -0.45, 7.05), light);
        const v1 = glow.vertex(P(i, 0.45, 7.05), light);
        const v2 = glow.vertex(P(i + 1, -0.45, 7.05), light);
        const v3 = glow.vertex(P(i + 1, 0.45, 7.05), light);
        glow.quad(v0, v1, v2, v3);
      }
      if (i % 3 === 0) {
        for (const side of [1, -1]) {
          const bar = side > 0 ? model.barR[mod(i, n)] : model.barL[mod(i, n)];
          const lat = side * (bar + 0.82);
          const v0 = glow.vertex(P(i, lat, 3.55), light);
          const v1 = glow.vertex(P(i, lat, 4.1), light);
          const v2 = glow.vertex(P(i + 1, lat, 3.55), light);
          const v3 = glow.vertex(P(i + 1, lat, 4.1), light);
          glow.quad(v0, v1, v2, v3);
        }
      }
    }
    // czoła portali
    for (const i of [i0, i1]) {
      const p = prof(i, 0);
      const q = prof(i, 0.7);
      for (let k = 0; k < p.length - 1; k++) {
        const v0 = b.vertex(P(i, p[k][0], p[k][1]), C("#f0e6d0"));
        const v1 = b.vertex(P(i, p[k + 1][0], p[k + 1][1]), C("#f0e6d0"));
        const v2 = b.vertex(P(i, q[k][0], q[k][1]), C("#f0e6d0"));
        const v3 = b.vertex(P(i, q[k + 1][0], q[k + 1][1]), C("#f0e6d0"));
        b.quad(v0, v1, v2, v3);
      }
    }
    add(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, emissive: "#2a2118", emissiveIntensity: 0.55 }), true);
    add(glow.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, false);
  }

  // ---------------- teren
  const coarse: [number, number, number][] = [];
  for (let i = 0; i < n; i += 12) coarse.push([model.x[i], model.z[i], model.base[i]]);
  const corridor = hw + model.def.runoff + 3;
  const groundHeight = (x: number, z: number) => {
    let sw = 0;
    let sh = 0;
    for (const [px, pz, h] of coarse) {
      const w = 1 / ((px - x) ** 2 + (pz - z) ** 2 + 150) ** 2;
      sw += w;
      sh += w * h;
    }
    const far = sh / sw;
    const near = model.distanceTo(x, z, 64);
    const hill = (fbm(x / 90, z / 90) - 0.42) * theme.hills * 2;
    let y: number;
    if (near.i >= 0) {
      const t = smoothstep(corridor, corridor + 40, near.dist);
      const hn = model.base[near.i] - 0.4;
      y = hn + (far - 0.6 - hn) * t + hill * smoothstep(corridor + 8, corridor + 70, near.dist);
    } else y = far - 0.6 + hill;
    if (near.dist > corridor && model.inWater(x, z)) y = -3;
    return y;
  };
  {
    const margin = 260;
    const { minX, maxX, minZ, maxZ } = model.bounds;
    const cell = 7;
    const nx = Math.ceil((maxX - minX + margin * 2) / cell);
    const nz = Math.ceil((maxZ - minZ + margin * 2) / cell);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
    const col = new Float32Array((nx + 1) * (nz + 1) * 3);
    const uv = new Float32Array((nx + 1) * (nz + 1) * 2);
    const g1 = C(theme.grass[0]);
    const g2 = C(theme.grass[1]);
    const g3 = g1.clone().multiplyScalar(0.82);
    const sand = C("#e2cd97");
    const rock = C("#8d8f86");
    const tmp = new THREE.Color();
    for (let iz = 0; iz <= nz; iz++)
      for (let ix = 0; ix <= nx; ix++) {
        const k = iz * (nx + 1) + ix;
        const x = minX - margin + ix * cell;
        const z = minZ - margin + iz * cell;
        const y = groundHeight(x, z);
        pos.set([x, y, z], k * 3);
        uv.set([x / 9, z / 9], k * 2);
        const noise = fbm(x / 34 + 7, z / 34);
        tmp.copy(g1).lerp(g2, smoothstep(0.4, 0.6, noise)).lerp(g3, smoothstep(0.55, 0.78, fbm(x / 120, z / 120 + 3)));
        if (theme.buildings === "monaco" && noise > 0.55) tmp.lerp(rock, 0.6);
        if (model.water.length && y < -0.9 && !theme.night) tmp.copy(sand);
        col.set([tmp.r, tmp.g, tmp.b], k * 3);
      }
    const idx: number[] = [];
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        const a = iz * (nx + 1) + ix;
        idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    tiled(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: detailTexture() }));

    const skirt = new THREE.Mesh(
      new THREE.CircleGeometry(3200, 48).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: g2, roughness: 1 }),
    );
    skirt.position.set((minX + maxX) / 2, -9, (minZ + maxZ) / 2);
    group.add(skirt);
  }

  // ---------------- woda
  if (model.water.length) {
    const uniforms = {
      time: { value: 0 },
      deep: { value: C(theme.night ? "#0c1140" : "#0c6fb4") },
      skyc: { value: C(theme.sky[1]) },
      sunDir: { value: new THREE.Vector3(...theme.sunDir).normalize() },
      sunCol: { value: C(theme.sunColor) },
      fogColor: { value: C(theme.fog[0]) },
      fogNear: { value: theme.fog[1] },
      fogFar: { value: theme.fog[2] },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform float time, fogNear, fogFar; uniform vec3 deep, skyc, sunDir, sunCol, fogColor; varying vec3 vW;
        void main() {
          vec2 p = vW.xz;
          float dx = cos(p.x * 0.35 + time * 1.4) * 0.09 + cos((p.x + p.y) * 0.9 + time * 2.1) * 0.07 + cos(p.x * 2.3 - p.y * 0.7 + time * 3.0) * 0.04;
          float dz = cos(p.y * 0.31 - time * 1.1) * 0.09 + cos((p.x + p.y) * 0.9 + time * 2.1) * 0.07 - cos(p.y * 2.1 + p.x * 0.4 - time * 2.6) * 0.04;
          vec3 nr = normalize(vec3(-dx, 1.0, -dz));
          vec3 v = normalize(cameraPosition - vW);
          float fr = pow(1.0 - max(dot(nr, v), 0.0), 3.0);
          vec3 c = mix(deep, skyc, 0.15 + fr * 0.75);
          float spec = pow(max(dot(reflect(-sunDir, nr), v), 0.0), 120.0);
          c += sunCol * spec * 2.5;
          float fog = smoothstep(fogNear, fogFar, length(cameraPosition - vW));
          gl_FragColor = vec4(mix(c, fogColor, fog), 1.0);
        }`,
    });
    for (const poly of model.water) {
      const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
      const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.y = -1.15;
      group.add(m);
    }
    updaters.push((t) => (uniforms.time.value = t));
  }

  return {
    group,
    groundHeight,
    setLights(count: number) {
      lamps.forEach((m, i) => {
        if (i < count) m.color.setRGB(4, 0.12, 0.08);
        else m.color.set("#2a0606");
      });
    },
    update(t, camera) {
      for (const sector of sectors) {
        const sphere = sector.geometry.boundingSphere!;
        sector.visible = sphere.center.distanceToSquared(camera.position) < (sphere.radius + 420) ** 2;
      }
      updaters.forEach((u) => u(t));
    },
  };
}
