import * as THREE from "three";
import { trees } from "./art";
import type { Theme, TreeKind } from "../data/tracks";

// atlas column + row * 4, width, height, horizontal offset of trunk base
const kinds: Record<TreeKind, [number, number, number, number]> = {
  oak: [0, 10.4, 9, 0], tall: [1, 6.6, 12, 0], pine: [2, 7.4, 11.4, 0],
  cypress: [3, 3.3, 12.4, 0], sakura: [4, 12, 9.8, 0], palm: [6, 8.5, 11.7, -0.27],
  bush: [7, 4.7, 1.95, 0], tuft: [7, 2.55, 1.12, 0],
};

export class Grove {
  private batches = new Map<number, THREE.Matrix4[]>();
  private time = { value: 0 };
  private aspect = new THREE.Vector3();
  private sun: THREE.Quaternion;

  constructor(private theme: Theme) {
    const [x, , z] = theme.sunDir;
    this.sun = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(x, z));
  }

  add(kind: TreeKind, x: number, y: number, z: number, scale: number, rnd: () => number) {
    let [tile, width, height] = kinds[kind];
    if (kind === "sakura" && rnd() > 0.52) {
      tile = 5;
      width *= 0.78;
    }
    const batch = this.batches.get(tile) ?? [];
    this.aspect.set(width * scale, height * scale * (0.88 + rnd() * 0.3), 1);
    batch.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.32, z), this.sun, this.aspect));
    this.batches.set(tile, batch);
  }

  build(rnd: () => number) {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      map: trees, alphaTest: 0.46, shadowSide: THREE.DoubleSide,
      color: this.theme.night ? "#857fa7" : this.theme.sunColor,
    });
    // Face the camera in the colour pass. The shadow pass uses the original
    // sun-facing matrices, so shadows don't swivel when the camera turns.
    const sunXZ = new THREE.Vector2(this.theme.sunDir[0], this.theme.sunDir[2]).normalize();
    const glowStrength = this.theme.night ? 0.14 : 0.62;
    mat.onBeforeCompile = shader => {
      shader.uniforms.breeze = this.time;
      shader.uniforms.uSunXZ = { value: sunXZ };
      shader.uniforms.uGlow = { value: glowStrength };
      shader.uniforms.uWarm = { value: new THREE.Color(this.theme.sunColor) };
      shader.vertexShader = "uniform float breeze;\nuniform vec2 uSunXZ;\nvarying float vSunGlow;\n" + shader.vertexShader.replace("#include <project_vertex>", `
        vec3 centre = instanceMatrix[3].xyz;
        vec2 direction = normalize(cameraPosition.xz - centre.xz);
        vec2 right = vec2(direction.y, -direction.x);
        float width = length(instanceMatrix[0].xyz);
        float wave = 0.011 * position.y * sin(breeze * 1.65 + centre.x * 0.44 + centre.z);
        // światło przechodzące przez liście: im słońce bardziej za drzewem, tym mocniejszy poblask
        vSunGlow = pow(max(dot(direction, uSunXZ), 0.0), 3.0) * (0.65 + 0.35 * position.y);
        centre.xz += right * width * (position.x + wave);
        centre.y += position.y * instanceMatrix[1].y;
        vec4 mvPosition = modelViewMatrix * vec4(centre, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        if (mvPosition.z < -490.0) gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
      `);
      // rozproszenie podpowierzchniowe (subsurface scattering) dla listowia
      shader.fragmentShader = "uniform float uGlow;\nuniform vec3 uWarm;\nvarying float vSunGlow;\n" + shader.fragmentShader.replace(
        "#include <tonemapping_fragment>",
        `gl_FragColor.rgb *= 1.0 + vSunGlow * uGlow;
         gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * uWarm * 1.22, vSunGlow * uGlow * 0.55);
         #include <tonemapping_fragment>`,
      );
    };
    for (const [tile, matrices] of this.batches) {
      const geo = new THREE.PlaneGeometry(1, 1).translate(tile === 6 ? kinds.palm[3] : 0, 0.5, 0);
      const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
      for (let v = 0; v < uv.count; v++) {
        uv.setXY(v, ((tile % 4) + uv.getX(v)) / 4, (1 - Math.floor(tile / 4) + uv.getY(v)) / 2);
      }
      const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
      matrices.forEach((matrix, index) => {
        mesh.setMatrixAt(index, matrix);
        const shade = 0.67 + rnd() * 0.51;
        mesh.setColorAt(index, new THREE.Color(shade, shade, shade * (0.91 + rnd() * 0.24)));
      });
      mesh.castShadow = true;
      group.add(mesh);
    }
    this.batches.clear();
    return group;
  }

  update(t: number) {
    this.time.value = t;
  }
}