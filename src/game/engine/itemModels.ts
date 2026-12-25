import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { box, colored, type Vec } from "./meshParts";
import { smoothstep } from "../core/math";
import { TOSS_DURATION, TOSS_RELEASE, type Throwable, type Toss } from "./physics";

const gold = new THREE.Color(1.75, 0.91, 0.08);
const rubber = "#191927";

export function canGeometry(oil = false) {
  const shell = oil ? "#272048" : "#ff222d";
  const rim = oil ? "#9550fa" : "#b7061c";
  const parts: THREE.BufferGeometry[] = [
    colored(box(0.91, 0.95, 0.48, 0.1), shell, [0, -0.11, 0]),
    colored(new THREE.BoxGeometry(0.87, 0.065, 0.48), rim, [0, -0.51, 0]),
    colored(new THREE.BoxGeometry(0.59, 0.095, 0.21), shell, [-0.115, 0.565, 0]),
    colored(new THREE.CylinderGeometry(0.125, 0.125, 0.14, 10), rubber, [0.325, 0.385, 0], [0, 0, -0.4]),
    colored(new THREE.CylinderGeometry(0.14, 0.14, 0.075, 10), gold, [0.356, 0.46, 0], [0, 0, -0.4]),
  ];
  for (const x of [-0.35, 0.125]) {
    parts.push(colored(new THREE.BoxGeometry(0.115, 0.22, 0.21), shell, [x, 0.43, 0]));
  }
  const shape = new THREE.Shape([[0, 0.21], [-0.225, -0.165], [-0.04, -0.165], [-0.1, -0.435], [0.24, -0.025], [0.06, -0.025], [0.17, 0.21]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const side of [-1, 1]) {
    const z = side * 0.245;
    const rot: Vec = [0, side > 0 ? 0 : Math.PI, 0];
    parts.push(colored(new THREE.CircleGeometry(0.32, 16), oil ? "#8d70e0" : "#790f24", [0, -0.1, z], rot));
    parts.push(colored(new THREE.ShapeGeometry(shape), oil ? "#140b1c" : gold, [0, 0, side * 0.265], rot));
  }
  return mergeGeometries(parts)!;
}

function bottle() {
  const body = [[0, -0.82], [0.22, -0.82], [0.25, -0.75], [0.25, 0.06], [0.23, 0.17], [0.12, 0.34], [0.098, 0.42], [0.098, 0.75]];
  return mergeGeometries([
    colored(new THREE.LatheGeometry(body.map(([x, y]) => new THREE.Vector2(x, y)), 18), "#07824f"),
    colored(new THREE.CylinderGeometry(0.11, 0.15, 0.43, 14), gold, [0, 0.53, 0]),
    colored(new THREE.CylinderGeometry(0.14, 0.14, 0.11, 14), "#ffdca1", [0, 0.79, 0]),
    colored(new THREE.CylinderGeometry(0.256, 0.256, 0.39, 18), gold, [0, -0.26, 0]),
    colored(new THREE.CylinderGeometry(0.26, 0.26, 0.3, 18), "#fff6d5", [0, -0.26, 0]),
    colored(new THREE.CylinderGeometry(0.263, 0.263, 0.09, 18), "#482246", [0, -0.26, 0]),
  ])!;
}

function rollingTyre(homing: boolean) {
  const band = homing ? new THREE.Color(2.5, 0.04, 0.05) : gold;
  const parts = [colored(new THREE.TorusGeometry(0.52, 0.24, 12, 28), rubber)];
  for (const z of [-0.236, 0.236]) {
    parts.push(colored(new THREE.TorusGeometry(0.52, 0.044, 6, 28), band, [0, 0, z]));
  }
  for (let i = 0; i < 20; i++) {
    const tread = new THREE.BoxGeometry(0.11, 0.032, 0.26).translate(0, 0.743, 0);
    parts.push(colored(tread, i % 5 === 0 ? band : "#373745", undefined, [0, 0, i * Math.PI / 10]));
  }
  return mergeGeometries(parts)!.rotateY(Math.PI / 2);
}

const propGeometries = new Map<Throwable, THREE.BufferGeometry>();
const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.39, metalness: 0.18 });

export function throwingProp(item: Throwable) {
  let geo = propGeometries.get(item);
  if (!geo) {
    geo = item === "champagne" ? bottle() : item === "oil" ? canGeometry(true) : rollingTyre(item === "homing");
    propGeometries.set(item, geo);
  }
  const mesh = new THREE.Mesh(geo, propMat);
  mesh.castShadow = true;
  return mesh;
}

const up = new THREE.Vector3(0, 1, 0);
const shoulder = new THREE.Vector3(-0.235, 1, -0.08);
const armGeo = new THREE.CylinderGeometry(0.084, 0.094, 1, 9);
const elbowGeo = new THREE.SphereGeometry(0.092, 10, 8);
const gloveGeo = mergeGeometries([
  colored(new THREE.SphereGeometry(0.107, 12, 8), "#292e42"),
  colored(new THREE.SphereGeometry(0.055, 8, 6), "#dae5ff", [0.07, -0.01, 0.045]),
  colored(new THREE.CylinderGeometry(0.096, 0.091, 0.075, 10), "#e4f2ff", [0, -0.08, 0]),
])!;

/** A keyframed throwing arm. Its clock also determines the projectile's release. */
export class ThrowArm {
  readonly root = new THREE.Group();
  private upper: THREE.Mesh;
  private fore: THREE.Mesh;
  private elbow: THREE.Mesh;
  private glove = new THREE.Mesh(gloveGeo, propMat);
  private sleeve: THREE.MeshStandardMaterial;
  private prop?: THREE.Mesh;
  private previous: Toss | null = null;
  private dir = new THREE.Vector3();

  constructor(color: string) {
    this.sleeve = new THREE.MeshStandardMaterial({ color, roughness: 0.57 });
    this.upper = new THREE.Mesh(armGeo, this.sleeve);
    this.fore = new THREE.Mesh(armGeo, this.sleeve);
    this.elbow = new THREE.Mesh(elbowGeo, this.sleeve);
    this.root.add(this.upper, this.fore, this.elbow, this.glove);
    this.root.visible = false;
    this.root.children.forEach(child => child.castShadow = true);
  }

  private limb(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    mesh.position.addVectors(a, b).multiplyScalar(0.5);
    this.dir.subVectors(b, a);
    mesh.scale.y = this.dir.length();
    mesh.quaternion.setFromUnitVectors(up, this.dir.normalize());
  }

  update(toss: Toss | null) {
    if (this.previous !== toss) {
      this.previous = toss;
      this.prop?.removeFromParent();
      this.prop = toss ? throwingProp(toss.item) : undefined;
      if (this.prop) this.root.add(this.prop);
    }
    this.root.visible = !!toss;
    if (!toss) return 0;
    const t = toss.elapsed;
    const lift = smoothstep(0, 0.15, t) * (1 - smoothstep(0.28, TOSS_DURATION, t));
    const swing = (toss.backward ? -1 : 1) * (smoothstep(0.12, 0.34, t) * 2 - 1);
    this.elbow.position.set(-0.32 - 0.31 * lift, 0.99 + 0.36 * lift, 0.07 + 0.21 * swing * lift);
    this.glove.position.set(-0.15 - 0.52 * lift, 1.01 + lift * (0.78 - 0.17 * swing * swing), 0.3 + (0.48 * swing - 0.3) * lift);
    this.limb(this.upper, shoulder, this.elbow.position);
    this.limb(this.fore, this.elbow.position, this.glove.position);
    this.glove.rotation.x = swing;
    if (this.prop) {
      this.prop.visible = t < TOSS_RELEASE;
      this.prop.position.copy(this.glove.position);
      this.prop.position.y += 0.31;
      this.prop.scale.setScalar(0.51 * lift);
      this.prop.rotation.set(swing * 0.65, 1.16, 0.24);
    }
    return lift;
  }

  dispose() {
    this.sleeve.dispose();
  }
}