import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type Vec = [number, number, number];

/** Przygotowuje fragment do scalenia: bez indeksów i UV, z kolorem wierzchołków. */
export function colored(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, pos?: Vec, rot?: Vec, scale?: Vec) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute("uv");
  if (scale) g.scale(...scale);
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  if (pos) g.translate(...pos);
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}

export const box = (w: number, h: number, d: number, r = 0.03) =>
  new RoundedBoxGeometry(w, h, d, r > 0.1 ? 2 : 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
