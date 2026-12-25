import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mod, mulberry32 } from "../core/math";
import type { TrackModel } from "./trackModel";
import { colored } from "./meshParts";
import { makeTexture, softDotTexture } from "./textures";

function batch(parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, transforms: THREE.Matrix4[], shadow = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
  transforms.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = shadow;
  parent.add(mesh);
}

type Board = "left" | "right" | "50" | "100";
function boardTexture(label: Board) {
  return makeTexture(`turn-${label}`, 256, 192, (ctx, w, h) => {
    const turn = label === "right" || label === "left";
    ctx.fillStyle = turn ? "#15182a" : "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = turn ? "#ffe13f" : "#15253a";
    ctx.lineWidth = 7;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = ctx.strokeStyle;
    if (turn) {
      if (label === "left") {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.beginPath();
      ctx.moveTo(47, 23);
      for (const [x, y] of [[143, 23], [211, 96], [143, 169], [47, 169], [115, 96]]) ctx.lineTo(x, y);
      ctx.fill();
    } else {
      ctx.font = 'italic 900 152px "Barlow Condensed", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText(label, 124, 149, 216);
    }
  });
}

/** The boards face the approach, not the local tangent at the apex. */
export function cornerBoards(model: TrackModel, parent: THREE.Group) {
  const labels: Record<Board, THREE.Matrix4[]> = { left: [], right: [], "50": [], "100": [] };
  const frames: THREE.Matrix4[] = [];
  function board(s: number, side: number, label: Board) {
    const i = model.idx(s);
    if (s < 12 || s > model.length - 56 || model.lift[i] > 0.4) return;
    const tunnel = model.def.tunnel;
    if (tunnel && i / model.n > tunnel[0] && i / model.n < tunnel[1]) return;
    const distance = (side > 0 ? model.barR[i] : model.barL[i]);
    const at = model.pose(s, side * (distance + 0.18));
    const approach = model.pose(s - 18);
    const yaw = Math.atan2(approach.x - at.x, approach.z - at.z);
    const turn = label === "left" || label === "right";
    const m = new THREE.Matrix4().makeRotationY(yaw);
    m.setPosition(at.x, at.y + (turn ? 1.81 : 2.98), at.z);
    frames.push(m);
    labels[label].push(m);
  }

  let last = 0;
  for (let i = 0; i < model.n; i++) {
    const c = model.curv[i];
    if (Math.abs(c) < 1 / 46) continue;
    const start = i * model.ds;
    const outside = -Math.sign(c);
    while (i + 1 < model.n && model.curv[i + 1] * -outside > 1 / 71) i++;
    if (i * model.ds - start < 9) continue;
    const middle = (start + i * model.ds) * 0.5;
    if (start - last > 85) board(start - 50, outside, "50");
    if (start - last > 155) board(start - 100, outside, "100");
    for (const offset of [-5, 0, 5]) board(middle + offset, outside, c > 0 ? "right" : "left");
    last = i * model.ds;
  }
  const metal = new THREE.MeshStandardMaterial({ color: "#333945", metalness: 0.55, roughness: 0.4 });
  batch(parent, mergeGeometries([
    new THREE.BoxGeometry(1.84, 1.41, 0.085), new THREE.BoxGeometry(0.095, 2, 0.095).translate(0, -1, -0.06),
  ])!, metal, frames);
  for (const key of Object.keys(labels) as Board[]) {
    if (labels[key].length === 0) continue;
    const mat = new THREE.MeshBasicMaterial({ map: boardTexture(key) });
    batch(parent, new THREE.PlaneGeometry(1.81, 1.38).translate(0, 0, 0.05), mat, labels[key], false);
  }
}

/**
 * Tablice z nazwami kultowych zakrętów (Eau Rouge, Parabolica, Loews…).
 * Stoją po zewnętrznej stronie zakrętu, tuż przed szczytem, przodem do
 * nadjeżdżających bolidów — jak w prawdziwym wyścigu.
 */
export function cornerNames(model: TrackModel, parent: THREE.Group) {
  const list = model.def.signature ?? [];
  if (!list.length) return;
  const { n } = model;
  const postGeos = mergeGeometries([
    new THREE.BoxGeometry(0.13, 3.5, 0.13).translate(-2.55, -1.75, -0.12),
    new THREE.BoxGeometry(0.13, 3.5, 0.13).translate(2.55, -1.75, -0.12),
    new THREE.BoxGeometry(6.5, 1.86, 0.1),
  ])!;
  const metal = new THREE.MeshStandardMaterial({ color: "#2c3240", metalness: 0.55, roughness: 0.42 });
  const frames: THREE.Matrix4[] = [];
  const perName = new Map<string, THREE.Matrix4[]>();
  for (const sig of list) {
    // szukamy faktycznego szczytu zakrętu w okolicy podanej pozycji
    const start = model.idx((((sig.at % 1) + 1) % 1) * model.length);
    let apex = start;
    let best = 0;
    const span = Math.max(5, Math.round(0.024 * n));
    for (let d = -span; d <= span; d++) {
      const i = mod(start + d, n);
      const c = Math.abs(model.curv[i]);
      if (c > best) {
        best = c;
        apex = i;
      }
    }
    const c = model.curv[apex];
    const side = c >= 0 ? -1 : 1;
    const s = (apex - Math.round(0.02 * n) + n) % n * model.ds;
    const i = model.idx(s);
    if (model.lift[i] > 0.6) continue;
    const tun = model.def.tunnel;
    if (tun && i / n > tun[0] - 0.01 && i / n < tun[1] + 0.01) continue;
    const dist = (side > 0 ? model.barR[i] : model.barL[i]) + 1.15;
    const at = model.pose(s, side * dist);
    const approach = model.pose(s - 26);
    const yaw = Math.atan2(approach.x - at.x, approach.z - at.z);
    const m = new THREE.Matrix4().makeRotationY(yaw);
    m.setPosition(at.x, at.y + 3.42, at.z);
    frames.push(m);
    const bucket = perName.get(sig.name);
    if (bucket) bucket.push(m);
    else perName.set(sig.name, [m]);
  }
  if (!frames.length) return;
  batch(parent, postGeos, metal, frames);
  for (const [name, mats] of perName) {
    const tex = makeTexture(`corner-name-${name}`, 1024, 256, (ctx, w, h) => {
      ctx.fillStyle = "#0d1b3a";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#d81f34";
      ctx.fillRect(0, h - 26, w, 26);
      ctx.fillStyle = "#eef3fb";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      let size = 138;
      do {
        ctx.font = `italic 900 ${size}px "Barlow Condensed", sans-serif`;
        if (ctx.measureText(name).width <= w - 70) break;
        size -= 6;
      } while (size > 48);
      ctx.fillText(name, w / 2, h / 2 - 12);
    });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.05 });
    batch(parent, new THREE.PlaneGeometry(6.42, 1.6).translate(0, 0, 0.056), mat, mats, false);
  }
}

export function floodlights(parent: THREE.Group, poles: THREE.Matrix4[], night: boolean) {
  const frame = mergeGeometries([
    colored(new THREE.CylinderGeometry(0.095, 0.185, 9.2, 8), "#364558", [0, 3.87, 0]),
    colored(new THREE.BoxGeometry(0.24, 0.16, 2.4), "#434c5b", [0, 8.36, 1.03]),
    colored(new THREE.BoxGeometry(0.12, 0.14, 1.74), "#202936", [0, 7.87, 0.68], [-0.59, 0, 0]),
    colored(new THREE.BoxGeometry(2.5, 0.96, 0.39), "#18232f", [0, 8.34, 2.12], [0.63, 0, 0]),
  ])!;
  batch(parent, frame, new THREE.MeshLambertMaterial({ vertexColors: true }), poles);
  const map = makeTexture("lamp-lenses", 256, 96, ctx => {
    ctx.fillStyle = "#171d26";
    ctx.fillRect(0, 0, 256, 96);
    for (let i = 0; i < 10; i++) {
      const x = 26 + i % 5 * 51, y = i < 5 ? 24 : 72;
      const g = ctx.createRadialGradient(x, y, 1, x, y, 21);
      g.addColorStop(0, "white");
      g.addColorStop(0.78, "#ffedbf");
      g.addColorStop(1, "#a8bcd6");
      ctx.fillStyle = g;
      ctx.fillRect(x - 21, y - 20, 42, 40);
    }
  });
  const face = new THREE.PlaneGeometry(2.35, 0.84).translate(0, 0, 0.205).rotateX(0.63).translate(0, 8.34, 2.12);
  batch(parent, face, new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1, 1, 1).multiplyScalar(night ? 4.2 : 1.16) }), poles, false);
  if (night) {
    // widoczne smugi światła spod lamp (addytywne, tanie, ładnie łapią bloom)
    const beam = new THREE.ConeGeometry(8.5, 26, 16, 1, true)
      .rotateX(Math.PI * 0.63)
      .translate(0, 8.1, 2.3);
    batch(parent, beam, new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.42, 0.62, 1.0), transparent: true, opacity: 0.055,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    }), poles, false);
    const pool = new THREE.PlaneGeometry(22, 29).rotateX(-Math.PI / 2).translate(0, 0.105, 11.4);
    const glow = new THREE.MeshBasicMaterial({
      color: "#72b1ff", map: softDotTexture(), transparent: true, blending: THREE.AdditiveBlending, opacity: 0.16, depthWrite: false,
    });
    batch(parent, pool, glow, poles, false);
  }
}

export function blossomWind(parent: THREE.Group) {
  const rand = mulberry32(246);
  const count = 280;
  const petals = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 6),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), count,
  );
  petals.frustumCulled = false;
  petals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const obj = new THREE.Object3D();
  const locations = Array.from({ length: count }, (_, i) => {
    petals.setColorAt(i, new THREE.Color(i % 2 ? "#ff7da9" : "#ffdee7").multiplyScalar(1.45));
    return { x: rand() * 84, y: rand() * 15, z: rand() * 84, size: 0.042 + rand() * 0.088 };
  });
  parent.add(petals);
  return (time: number, _dt: number, camera: THREE.Camera) => {
    const c = camera.position;
    locations.forEach((p, i) => {
      const x = mod(p.x - c.x - time * 2.8, 84) - 42;
      const z = mod(p.z - c.z - time, 84) - 42;
      const y = mod(p.y - c.y - time * 1.9, 15) - 5;
      const flutter = time * 3 + i;
      obj.position.set(c.x + x, c.y + y + Math.sin(flutter) * 0.2, c.z + z);
      obj.rotation.set(flutter, i + time, flutter * 0.68);
      obj.scale.set(p.size, p.size * 0.53, p.size);
      obj.updateMatrix();
      petals.setMatrixAt(i, obj.matrix);
    });
    petals.instanceMatrix.needsUpdate = true;
  };
}