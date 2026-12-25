import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { colored } from "./meshParts";
import { Grove } from "./grove";
import { TRACKS } from "../data/tracks";
import { garage } from "./art";
import { adTexture, AD_COUNT, asphaltTexture } from "./textures";
import { mulberry32 } from "../core/math";

export function buildGarage(scene: THREE.Scene) {
  scene.background = garage;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ color: "#00071b", opacity: 0.64, depthWrite: false }),
  );
  floor.receiveShadow = true;
  const key = new THREE.DirectionalLight("#ffe4cb", 3.05);
  key.position.set(8, 8.5, -3.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.far = 30;
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.radius = 3.5;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.016;
  const rim = new THREE.DirectionalLight("#83caff", 1.8);
  rim.position.set(-4, 3, -9);
  const fill = new THREE.DirectionalLight("#e1edff", 1.15);
  fill.position.set(0, 7, 9);
  scene.add(floor, key, rim, fill, new THREE.HemisphereLight("#deeeff", "#5e6278", 1.12));
}

export function buildPaddock(scene: THREE.Scene) {
  const group = new THREE.Group();
  const rnd = mulberry32(77);

  const sky = new THREE.SphereGeometry(300, 32, 20);
  const p = sky.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(p.count * 3);
  const top = new THREE.Color("#1f6fd8");
  const mid = new THREE.Color("#6fbdf5");
  const hor = new THREE.Color("#e4f5ff");
  for (let i = 0; i < p.count; i++) {
    const h = Math.max(0, p.getY(i) / 300);
    const c = h < 0.18 ? hor.clone().lerp(mid, h / 0.18) : mid.clone().lerp(top, Math.min(1, (h - 0.18) / 0.5));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  sky.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  group.add(new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })));

  const grass = new THREE.Mesh(
    new THREE.CircleGeometry(290, 64).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: "#5cb238", roughness: 1 }),
  );
  grass.position.y = -0.06;
  grass.receiveShadow = true;
  group.add(grass);

  const tex = asphaltTexture("#545863").clone();
  tex.needsUpdate = true;
  tex.userData.owned = true;
  tex.repeat.set(3, 1.6);
  const asphalt = new THREE.Mesh(
    new THREE.CircleGeometry(17, 72).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82 }),
  );
  asphalt.receiveShadow = true;
  group.add(asphalt);

  const flat: THREE.BufferGeometry[] = [];
  const ring = (r0: number, r1: number, segs: number, y: number, cols: string[]) => {
    for (let i = 0; i < segs; i++) {
      const g = new THREE.RingGeometry(r0, r1, Math.max(3, Math.ceil(96 / segs)), 1, (i / segs) * Math.PI * 2, (Math.PI * 2) / segs);
      flat.push(colored(g, cols[i % cols.length], [0, y, 0], [-Math.PI / 2, 0, 0]));
    }
  };
  ring(4.35, 5.05, 36, 0.035, ["#e3141f", "#f7f7f7"]);
  ring(17, 18.6, 60, 0.02, ["#e3141f", "#f7f7f7"]);
  ring(5.3, 5.42, 1, 0.02, ["#f7f7f7"]);
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(4.3, 4.45, 0.22, 64),
    new THREE.MeshStandardMaterial({ color: "#3b3f4a", roughness: 0.5, metalness: 0.3 }),
  );
  disc.position.y = 0.11;
  disc.receiveShadow = true;
  group.add(disc);
  ring(3.95, 4.05, 1, 0.226, ["#f7f7f7"]);

  // banda z białą górą, jak na torze
  for (let i = 0; i < 46; i++) {
    const a = Math.PI * 0.55 + (i / 46) * Math.PI * 1.55;
    const r = 20;
    const w = (Math.PI * 1.55 * r) / 46 + 0.15;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const rot: [number, number, number] = [0, a, 0];
    flat.push(colored(new THREE.BoxGeometry(w, 0.95, 0.7), i % 9 < 2 ? "#1d63c4" : "#30343e", [x, 0.48, z], rot));
    flat.push(colored(new THREE.CylinderGeometry(0.38, 0.38, w, 10), "#f3f5f8", [x, 0.98, z], [0, a, Math.PI / 2]));
  }
  const solid = new THREE.Mesh(mergeGeometries(flat)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }));
  solid.receiveShadow = true;
  solid.castShadow = true;
  group.add(solid);

  const ads = adTexture();
  const adMat = new THREE.MeshStandardMaterial({ map: ads, roughness: 0.6 });
  for (let i = 0; i < 11; i++) {
    const a = Math.PI * 0.68 + (i / 11) * Math.PI * 1.35;
    const g = new THREE.PlaneGeometry(5.4, 1.2);
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    const ad = i % AD_COUNT;
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (ad + 1 - uv.getY(k)) / AD_COUNT);
    const m = new THREE.Mesh(g, adMat);
    m.position.set(Math.sin(a) * 21.2, 2, Math.cos(a) * 21.2);
    m.rotation.y = a + Math.PI;
    group.add(m);
  }

  const grove = new Grove(TRACKS[0].theme);
  for (let i = 0; i < 125; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 28 + rnd() * 50;
    grove.add(i % 3 === 1 ? "sakura" : i % 2 ? "oak" : "tall", Math.sin(a) * r, 0, Math.cos(a) * r, 0.8 + rnd() * 0.8, rnd);
  }
  group.add(grove.build(rnd));

  const pole = new THREE.MeshStandardMaterial({ color: "#2b303d", metalness: 0.5, roughness: 0.4 });
  const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.8, 0.7) });
  const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.3, 0.2) });
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * 0.72 + (i / 9) * Math.PI * 1.35;
    const x = Math.sin(a) * 23;
    const z = Math.cos(a) * 23;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 6.5, 8), pole);
    post.position.set(x, 3.25, z);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), i % 3 === 2 ? red : bulb);
    lamp.position.set(x, 6.7, z);
    group.add(post, lamp);
  }

  const hemi = new THREE.HemisphereLight("#d5ecff", "#6b7f4a", 1.45);
  const sun = new THREE.DirectionalLight("#fff0d2", 2.6);
  sun.position.set(9, 14, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera;
  c.left = c.bottom = -10;
  c.right = c.top = 10;
  c.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  const rim = new THREE.DirectionalLight("#8fd0ff", 1.1);
  rim.position.set(-8, 5, -10);
  scene.add(group, hemi, sun, rim);
  scene.fog = new THREE.Fog("#cfe9ff", 60, 210);
}

export function disposeScene(scene: THREE.Scene) {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      const map = (m as THREE.MeshBasicMaterial).map;
      // tekstury tworzone na potrzeby jednej sceny (nie te z pamięci podręcznej)
      if (map?.userData.owned) map.dispose();
      m.dispose();
    }
    const light = o as THREE.DirectionalLight;
    light.shadow?.map?.dispose();
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
  });
  scene.clear();
}
