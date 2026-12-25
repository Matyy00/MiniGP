import * as THREE from "three";
import type { Theme, TreeKind } from "../data/tracks";
import { buildTree, foliageMaterial } from "./foliage";

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Las z prawdziwych modeli 3D. Każdy gatunek to jedno `InstancedMesh`,
 * więc gęstość nie zwiększa liczby draw calli.
 */
export class Grove {
  private batches = new Map<TreeKind, THREE.Matrix4[]>();
  private time = { value: 0 };
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private scaleV = new THREE.Vector3();

  constructor(private theme: Theme) {}

  add(kind: TreeKind, x: number, y: number, z: number, scale: number, rnd: () => number) {
    const s = scale * (0.9 + rnd() * 0.24);
    this.pos.set(x, y - 0.06, z);
    this.quat.setFromAxisAngle(UP, rnd() * Math.PI * 2);
    this.scaleV.set(s, s * (0.92 + rnd() * 0.2), s);
    const batch = this.batches.get(kind) ?? [];
    batch.push(new THREE.Matrix4().compose(this.pos, this.quat, this.scaleV));
    this.batches.set(kind, batch);
  }

  build(rnd: () => number, castShadow = true) {
    const group = new THREE.Group();
    const material = foliageMaterial(this.theme, this.time);
    let seed = 3;
    for (const [kind, matrices] of this.batches) {
      const geometry = buildTree(kind, this.theme, seed++);
      const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
      matrices.forEach((matrix, index) => {
        mesh.setMatrixAt(index, matrix);
        // lekka zmienność odcienia, żeby las nie wyglądał jak kopia
        const shade = 0.86 + rnd() * 0.3;
        mesh.setColorAt(index, new THREE.Color(shade, shade * (0.97 + rnd() * 0.08), shade * 0.96));
      });
      mesh.name = `foliage-${kind}`;
      mesh.userData.foliage = kind;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.batches.clear();
    return group;
  }

  update(t: number) {
    this.time.value = t;
  }
}
