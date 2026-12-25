import * as THREE from "three";
import { clamp } from "../core/math";

// Analytical sky and strip lights. Widening each highlight with roughness is
// cheaper than rendering and filtering an entire second 3D scene per track.
export function lightProbe(sky: [string, string, string], ground: string) {
  const [top, mid, horizon] = sky.map(c => new THREE.Color(c));
  const floor = new THREE.Color(ground);
  const ambient = mid.clone().lerp(floor, 0.43);
  const lights = [
    [0.67, 0.72, 0.28, 0.33, 0.092],
    [-0.82, 0.43, -0.37, 0.108, 0.32],
    [0, 0.81, -0.59, 0.34, 0.085],
  ];
  const n = new THREE.Vector3();
  const color = new THREE.Color();
  const size = 64;
  const half = THREE.DataUtils.toHalfFloat;

  function level(lod: number) {
    const width = size >> lod;
    const spread = 1 - Math.sqrt(1 - Math.min(1, lod / 5));
    const blur = 0.012 + spread * spread * 0.75;
    const faces = Array.from({ length: 6 }, (_, face) => {
      const data = new Uint16Array(width * width * 4);
      for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
        const u = (2 * x + 1) / width - 1, v = (2 * y + 1) / width - 1;
        switch (face) {
          case 0: n.set(1, -v, -u); break;
          case 1: n.set(-1, -v, u); break;
          case 2: n.set(u, 1, v); break;
          case 3: n.set(u, -1, -v); break;
          case 4: n.set(u, -v, 1); break;
          case 5: n.set(-u, -v, -1); break;
        }
        n.normalize();
        if (n.y < 0) color.copy(floor).lerp(horizon, clamp(1 + n.y / (0.08 + blur), 0, 1));
        else if (n.y < 0.3) color.copy(horizon).lerp(mid, n.y / 0.3);
        else color.copy(mid).lerp(top, (n.y - 0.3) / 0.7);
        color.lerp(ambient, spread * 0.76);
        for (const [lx, ly, lz, a, b] of lights) {
          if (n.x * lx + n.y * ly + n.z * lz < 0.42) continue;
          const side = (n.x * lz - n.z * lx) / Math.hypot(lx, lz);
          const height = n.y - ly;
          const edge = Math.max(Math.abs(side) - a, Math.abs(height) - b);
          const falloff = clamp(0.5 - edge / (blur * 2), 0, 1);
          color.addScalar(4.6 * falloff * a * b / ((a + blur) * (b + blur)));
        }
        const k = (y * width + x) * 4;
        data[k] = half(color.r); data[k + 1] = half(color.g); data[k + 2] = half(color.b); data[k + 3] = half(1);
      }
      return new THREE.DataTexture(data, width, width, THREE.RGBAFormat, THREE.HalfFloatType);
    });
    const cube = new THREE.CubeTexture(faces);
    cube.type = THREE.HalfFloatType;
    return cube;
  }

  const env = level(0);
  env.mipmaps = Array.from({ length: Math.log2(size) }, (_, i) => level(i + 1));
  env.generateMipmaps = false;
  env.isPMREMTexture = true;
  env.needsUpdate = true;
  return env;
}