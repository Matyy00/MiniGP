import * as THREE from "three";

export interface PostParams {
  focus: number;
  range: number;
  dof: number;
  bloom: number;
  speed: number;
  saturation: number;
  vignette: number;
  flash: number;
  splash: number;
  /** kierunek słońca (świat) – potrzebny do rozpraszania w mgle */
  sunDir: [number, number, number];
  sunColor: string;
  /** kolor i gęstość mgły wolumetrycznej (wysokościowej) */
  fogColor: string;
  fogDensity: number;
  fogHeight: number;
  atmo: number;
}

export const defaultPost = (): PostParams => ({
  focus: 12, range: 45, dof: 1, bloom: 0.7, speed: 0, saturation: 1.12, vignette: 0.28, flash: 0, splash: 0,
  sunDir: [0.45, 0.75, 0.35], sunColor: "#fff1d6", fogColor: "#bfe0fb", fogDensity: 0.0011, fogHeight: 60, atmo: 0.5,
});

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const COPY = /* glsl */ `
  uniform sampler2D tMap;
  uniform float threshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tMap, vUv).rgb;
    if (threshold > 0.0) {
      float l = max(c.r, max(c.g, c.b));
      c *= smoothstep(threshold, threshold + 0.6, l);
    }
    gl_FragColor = vec4(min(c, vec3(8.0)), 1.0);
  }
`;

const BLUR = /* glsl */ `
  uniform sampler2D tMap;
  uniform vec2 dir;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tMap, vUv).rgb * 0.227027;
    c += texture2D(tMap, vUv + dir * 1.3846).rgb * 0.316216;
    c += texture2D(tMap, vUv - dir * 1.3846).rgb * 0.316216;
    c += texture2D(tMap, vUv + dir * 3.2308).rgb * 0.070270;
    c += texture2D(tMap, vUv - dir * 3.2308).rgb * 0.070270;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const COMPOSITE = /* glsl */ `
  uniform sampler2D tScene, tBlur, tBloom, tBloomWide, tDepth;
  uniform float near, far, focus, range, dof, bloom, speed, saturation, vignette, flash, time;
  uniform float aspect, splash;
  uniform mat4 invProj, camMatrix;
  uniform vec3 camPos, atmoSun, atmoSunCol, atmoFog;
  uniform float fogDensity, fogHeight, atmo;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n) * 43758.5453); }

  vec3 toSRGB(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }

  void main() {
    vec2 uv = vUv;
    if (splash > 0.0) {
      vec2 wav = uv * vec2(36.0 * aspect, 23.0);
      uv += splash * 0.0065 * sin(wav.yx + sin(wav * 1.7) + time * 2.5);
    }
    vec3 col = texture2D(tScene, uv).rgb;

    float d = texture2D(tDepth, uv).x;
    float viewZ = (near * far) / ((far - near) * d - far);
    float dist = -viewZ;
    if (dof > 0.001) {
      float farBlur = smoothstep(focus + range, focus + range * 3.2, dist);
      float nearBlur = 1.0 - smoothstep(focus * 0.25, focus * 0.6, dist);
      float coc = clamp(max(farBlur, nearBlur) * dof, 0.0, 1.0);
      col = mix(col, texture2D(tBlur, uv).rgb, coc);
    }

    vec2 dirc = uv - vec2(0.5, 0.52);
    float r = length(dirc * vec2(aspect, 1.0));

    // ---- mgła wolumetryczna: wysokościowa, z rozpraszaniem w stronę słońca
    // niebo nie jest zamglone – mgła liczy się tylko dla geometrii
    float skyMask = smoothstep(0.99985, 0.99999, texture2D(tDepth, uv).x);
    float atmoAmt = atmo * (1.0 - skyMask);
    if (atmoAmt > 0.001) {
      vec4 vp = invProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
      vec3 viewDir = normalize(vp.xyz / vp.w);
      vec3 rayDir = normalize(mat3(camMatrix) * viewDir);
      float rayLen = min(dist / max(0.22, -viewDir.z), 900.0);
      float tau = 0.0;
      vec3 inscatter = vec3(0.0);
      float stepLen = rayLen / 4.0;
      for (int i = 0; i < 4; i++) {
        vec3 pos = camPos + rayDir * ((float(i) + 0.5) * stepLen);
        float h = max(pos.y, 0.0);
        float dens = fogDensity * exp(-h / max(fogHeight, 1.0));
        float dd = dens * stepLen;
        float mu = max(dot(rayDir, atmoSun), 0.0);
        inscatter += (atmoFog + atmoSunCol * (0.22 + 1.5 * pow(mu, 5.0))) * dd;
        tau += dd;
      }
      float trans = exp(-tau);
      col = col * mix(1.0, trans, atmoAmt) + inscatter * atmoAmt * 0.62;
    }

    if (speed > 0.01) {
      float amt = speed * 0.07;
      float w = smoothstep(0.25, 0.85, r);
      vec3 acc = col;
      for (int i = 1; i <= 5; i++) acc += texture2D(tScene, uv - dirc * amt * float(i) / 5.0).rgb;
      col = mix(col, acc / 6.0, w);
      float a = atan(dirc.y, dirc.x * aspect);
      float seg = floor(a * 70.0);
      float line = step(0.86, hash(seg + floor(time * 24.0) * 7.13));
      float thin = smoothstep(0.5, 0.0, abs(fract(a * 70.0) - 0.5));
      col += vec3(0.75, 0.9, 1.0) * line * thin * smoothstep(0.5, 1.05, r) * speed * 0.55;
    }

    // dwuwarstwowy bloom: ciasna poświata + szeroka aureola (efekty HDR)
    col += texture2D(tBloom, uv).rgb * bloom;
    col += texture2D(tBloomWide, uv).rgb * bloom * 0.62;
    if (splash > 0.0) {
      vec2 d = vec2(0.0035, 0.005) * splash;
      vec3 smear = texture2D(tScene, uv + d).rgb + texture2D(tScene, uv - d).rgb;
      smear += texture2D(tScene, uv + vec2(d.x, -d.y)).rgb + texture2D(tScene, uv + vec2(-d.x, d.y)).rgb;
      col = mix(col, smear * 0.19 + vec3(0.19, 0.135, 0.046), splash * 0.82);
    }

    // miękkie zagięcie świateł
    col = mix(col, 1.0 - 0.2 * exp(-(col - 0.8) / 0.2), step(0.8, col));

    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = max(mix(vec3(l), col, saturation), 0.0);
    col += (1.0 - smoothstep(0.0, 0.35, l)) * vec3(-0.002, 0.001, 0.008);
    col *= 1.0 - vignette * smoothstep(0.45, 1.15, r);
    col = mix(col, vec3(1.0), flash);

    vec3 srgb = toSRGB(col);
    srgb = mix(srgb, srgb * srgb * (3.0 - 2.0 * srgb), 0.12);
    srgb += (hash(dot(uv, vec2(12.9898, 78.233)) + time) - 0.5) / 255.0;
    gl_FragColor = vec4(srgb, 1.0);
  }
`;

export class PostFX {
  private sceneRT: THREE.WebGLRenderTarget;
  private halfA: THREE.WebGLRenderTarget;
  private halfB: THREE.WebGLRenderTarget;
  private qA: THREE.WebGLRenderTarget;
  private qB: THREE.WebGLRenderTarget;
  private wideA: THREE.WebGLRenderTarget;
  private wideB: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private copy: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private composite: THREE.ShaderMaterial;
  private w = 1;
  private h = 1;
  high = true;

  constructor() {
    const opts = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.sceneRT = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(4, 4),
    });
    this.halfA = new THREE.WebGLRenderTarget(2, 2, opts);
    this.halfB = new THREE.WebGLRenderTarget(2, 2, opts);
    this.qA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.qB = new THREE.WebGLRenderTarget(1, 1, opts);
    // 1/8 rozdzielczości: tania, szeroka aureola wokół najjaśniejszych pikseli
    this.wideA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.wideB = new THREE.WebGLRenderTarget(1, 1, opts);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.copy = mat(COPY, { tMap: { value: null }, threshold: { value: 0 } });
    this.blur = mat(BLUR, { tMap: { value: null }, dir: { value: new THREE.Vector2() } });
    this.composite = mat(COMPOSITE, {
      tScene: { value: null }, tBlur: { value: null }, tBloom: { value: null }, tBloomWide: { value: null }, tDepth: { value: null },
      near: { value: 0.3 }, far: { value: 3000 }, focus: { value: 10 }, range: { value: 40 }, dof: { value: 1 },
      bloom: { value: 0.7 }, speed: { value: 0 }, saturation: { value: 1.1 }, vignette: { value: 0.3 },
      flash: { value: 0 }, splash: { value: 0 }, time: { value: 0 }, aspect: { value: 1.7 },
      invProj: { value: new THREE.Matrix4() }, camMatrix: { value: new THREE.Matrix4() },
      camPos: { value: new THREE.Vector3() }, atmoSun: { value: new THREE.Vector3(0, 1, 0) },
      atmoSunCol: { value: new THREE.Color("#fff1d6") }, atmoFog: { value: new THREE.Color("#bfe0fb") },
      fogDensity: { value: 0.0011 }, fogHeight: { value: 60 }, atmo: { value: 0.5 },
    });
    this.quad = new THREE.Mesh(geo, this.copy);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  useLdr() {
    for (const rt of [this.sceneRT, this.halfA, this.halfB, this.qA, this.qB, this.wideA, this.wideB]) rt.texture.type = THREE.UnsignedByteType;
    this.setQuality(false);
  }

  setQuality(high: boolean) {
    this.high = high;
    const samples = high ? 4 : 0;
    if (this.sceneRT.samples !== samples) {
      this.sceneRT.samples = samples;
      this.sceneRT.dispose();
    }
  }

  setSize(width: number, height: number) {
    this.w = Math.max(4, Math.floor(width));
    this.h = Math.max(4, Math.floor(height));
    this.sceneRT.setSize(this.w, this.h);
    this.halfA.setSize(this.w >> 1, this.h >> 1);
    this.halfB.setSize(this.w >> 1, this.h >> 1);
    this.qA.setSize(this.w >> 2, this.h >> 2);
    this.qB.setSize(this.w >> 2, this.h >> 2);
    this.wideA.setSize(this.w >> 3, this.h >> 3);
    this.wideB.setSize(this.w >> 3, this.h >> 3);
  }

  private pass(r: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    r.setRenderTarget(target);
    r.render(this.quadScene, this.quadCam);
  }

  private blurPass(r: THREE.WebGLRenderer, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, scale: number) {
    this.blur.uniforms.tMap.value = a.texture;
    this.blur.uniforms.dir.value.set(scale / a.width, 0);
    this.pass(r, this.blur, b);
    this.blur.uniforms.tMap.value = b.texture;
    this.blur.uniforms.dir.value.set(0, scale / a.height);
    this.pass(r, this.blur, a);
  }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, p: PostParams, time: number) {
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    const u = this.composite.uniforms;
    const dof = this.high ? p.dof : 0;
    const bloom = this.high ? p.bloom : 0;
    if (this.high) {
      this.copy.uniforms.tMap.value = this.sceneRT.texture;
      this.copy.uniforms.threshold.value = 0;
      this.pass(r, this.copy, this.halfA);
      if (bloom > 0) {
        this.copy.uniforms.tMap.value = this.halfA.texture;
        this.copy.uniforms.threshold.value = 1.28;
        this.pass(r, this.copy, this.qA);
        this.blurPass(r, this.qA, this.qB, 1);
        this.blurPass(r, this.qA, this.qB, 2.2);
        // szeroka aureola z nieco niższym progiem — daje miękkie, filmowe halo
        this.copy.uniforms.tMap.value = this.halfA.texture;
        this.copy.uniforms.threshold.value = 1.05;
        this.pass(r, this.copy, this.wideA);
        this.blurPass(r, this.wideA, this.wideB, 1.6);
        this.blurPass(r, this.wideA, this.wideB, 3.1);
      }
      if (dof > 0) {
        this.blurPass(r, this.halfA, this.halfB, 1);
        this.blurPass(r, this.halfA, this.halfB, 1.8);
      }
    }
    u.tScene.value = this.sceneRT.texture;
    u.tDepth.value = this.sceneRT.depthTexture;
    u.tBlur.value = this.halfA.texture;
    u.tBloom.value = this.qA.texture;
    u.tBloomWide.value = this.wideA.texture;
    u.near.value = camera.near;
    u.far.value = camera.far;
    u.focus.value = p.focus;
    u.range.value = p.range;
    u.dof.value = dof;
    u.bloom.value = bloom;
    u.speed.value = p.speed;
    u.saturation.value = p.saturation;
    u.vignette.value = p.vignette;
    u.flash.value = p.flash;
    u.splash.value = p.splash;
    u.time.value = time % 100;
    u.aspect.value = this.w / this.h;
    // atmosfera: macierze kamery do odtworzenia promienia z bufora głębi
    camera.updateMatrixWorld();
    u.invProj.value.copy(camera.projectionMatrixInverse);
    u.camMatrix.value.copy(camera.matrixWorld);
    u.camPos.value.setFromMatrixPosition(camera.matrixWorld);
    u.atmoSun.value.set(...p.sunDir).normalize();
    u.atmoSunCol.value.set(p.sunColor);
    u.atmoFog.value.set(p.fogColor);
    u.fogDensity.value = p.fogDensity;
    u.fogHeight.value = p.fogHeight;
    u.atmo.value = this.high ? p.atmo : 0;
    this.pass(r, this.composite, null);
  }

  dispose() {
    [this.sceneRT, this.halfA, this.halfB, this.qA, this.qB, this.wideA, this.wideB].forEach((t) => t.dispose());
    this.sceneRT.depthTexture?.dispose();
    [this.copy, this.blur, this.composite].forEach((m) => m.dispose());
    this.quad.geometry.dispose();
  }
}
