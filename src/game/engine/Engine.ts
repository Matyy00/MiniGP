import * as THREE from "three";
import { input } from "../core/input";
import { audio } from "../core/audio";
import { PostFX } from "./postfx";
import { lightProbe } from "./lightProbe";
import { PodiumView } from "./PodiumView";
import { RaceView, type RaceConfig } from "./RaceView";
import { ReplayView } from "./ReplayView";
import type { ReplayData } from "./replay";
import { ShowroomView, type ShowMode } from "./ShowroomView";
import type { GameView } from "./view";

export type Quality = "ultra" | "high" | "low";

export const QUALITY_LABEL: Record<Quality, string> = { ultra: "Ultra", high: "Wysoka", low: "Szybka" };
export const QUALITY_NEXT: Record<Quality, Quality> = { ultra: "high", high: "low", low: "ultra" };

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  private post = new PostFX();
  private view: GameView | null = null;
  private raf = 0;
  private last = performance.now();
  private time = 0;
  private envs = new Map<string, THREE.Texture>();
  private observer: ResizeObserver;
  private quality: Quality = "high";
  private scale = 1;
  private frames = 0;
  private frameTime = 0;
  private reduced = false;
  private dirty = true;
  private hdr: boolean;
  private detach: () => void;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.hdr = this.renderer.extensions.has("EXT_color_buffer_float");
    if (!this.hdr) this.post.useLdr();
    this.renderer.shadowMap.enabled = true;
    // miękkie, filtrowane cienie kierunkowe (PCF z interpolacją)
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.domElement.className = "absolute inset-0 h-full w-full block";
    container.appendChild(this.renderer.domElement);
    this.detach = input.attach();
    input.onGesture = () => audio.unlock();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.raf = requestAnimationFrame(this.loop);
  }

  private env(key: string, sky: [string, string, string], ground: string) {
    const found = this.envs.get(key);
    if (found) return found;
    const tex = lightProbe(sky, ground);
    this.envs.set(key, tex);
    return tex;
  }

  private menuEnv() {
    return this.env("menu", ["#1f6fd8", "#6fbdf5", "#e4f5ff"], "#4d5a40");
  }

  private setView(view: GameView | null) {
    this.view?.dispose();
    this.view = view;
    this.frames = this.frameTime = 0;
    this.last = performance.now();
    this.resize();
  }

  get race() {
    return this.view instanceof RaceView ? this.view : null;
  }

  idle() {
    this.setView(null);
    this.renderer.clear();
  }

  showroom(teamId: string, driverId: string, mode: ShowMode) {
    if (!(this.view instanceof ShowroomView)) this.setView(new ShowroomView(this.menuEnv()));
    (this.view as ShowroomView).set(teamId, driverId, mode);
  }

  get detail() {
    return this.quality === "ultra" ? 2 : this.quality === "high" ? 1 : 0;
  }

  startRace(config: RaceConfig, sky: [string, string, string], ground: string) {
    this.setView(null);
    const view = new RaceView(config, this.env(config.trackId, sky, ground), this.detail);
    this.setView(view);
    this.renderer.compile(view.scene, view.camera);
    this.last = performance.now();
    return view;
  }

  playReplay(data: ReplayData, sky: [string, string, string], ground: string) {
    this.setView(null);
    const view = new ReplayView(data, this.env(data.trackId, sky, ground), this.detail);
    this.setView(view);
    this.renderer.compile(view.scene, view.camera);
    this.last = performance.now();
    return view;
  }

  podium(list: { driverId: string; teamId: string }[]) {
    this.setView(new PodiumView(this.menuEnv(), list));
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.scale = 1;
    this.reduced = false;
    this.post.setQuality(q !== "low" && this.hdr);
    this.resize();
  }

  private resize() {
    this.dirty = true;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const base = this.quality === "ultra" ? Math.min(window.devicePixelRatio || 1, 2) : this.quality === "high" ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 0.85);
    // nie więcej niż ~3,2 mln pikseli, żeby płynność była dobra także na 4K
    const cap = Math.sqrt(3_200_000 / (w * h));
    const ratio = Math.min(base, cap) * this.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w * ratio, h * ratio);
    this.view?.resize(w, h, h * ratio);
    this.view?.scene.traverse(o => {
      if (!(o instanceof THREE.DirectionalLight) || !o.castShadow) return;
      const size = this.reduced ? 512 : this.quality === "low" || this.view instanceof ShowroomView ? 1024 : this.quality === "ultra" ? 4096 : 2048;
      if (o.shadow.mapSize.x === size) return;
      o.shadow.mapSize.set(size, size);
      o.shadow.map?.dispose();
      o.shadow.map = null;
    });
  }

  private adapt(dt: number) {
    this.frames++;
    this.frameTime += Math.min(dt, 0.5);
    if (this.frameTime < 1.8 || this.frames < 6) return;
    const fps = this.frames / this.frameTime;
    this.frames = 0;
    this.frameTime = 0;
    const oldScale = this.scale;
    const low = this.reduced;
    if (fps < 22) {
      this.reduced = true;
      this.scale = Math.min(this.scale, 0.68);
    } else if (fps < 41) this.scale = Math.max(0.65, this.scale * 0.88);
    else if (fps > 57) {
      if (this.scale >= 1) this.reduced = false;
      else this.scale = Math.min(1, this.scale * 1.06);
    }
    if (low !== this.reduced) this.post.setQuality(this.hdr && this.quality === "high" && !this.reduced);
    if (oldScale !== this.scale || low !== this.reduced) this.resize();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const raw = (now - this.last) / 1000;
    const dt = Math.min(0.12, Math.max(0, raw));
    this.last = now;
    const drive = input.poll(dt);
    const view = this.view;
    if (!view || document.hidden) return;
    if (view instanceof RaceView && view.paused && !this.dirty) return;
    // A dropped render frame must not skip a chicane, a collision or a light.
    const steps = Math.max(1, Math.ceil(dt * 50));
    for (let i = 0; i < steps; i++) {
      view.update(dt / steps, drive);
      if (view !== this.view) return;
      drive.driftPressed = drive.itemPressed = drive.otPressed = drive.cameraPressed = false;
    }
    this.adapt(raw);
    this.time += dt;
    this.dirty = false;
    this.post.render(this.renderer, view.scene, view.camera, view.postParams(), this.time);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.detach();
    input.clearActions();
    input.onGesture = null;
    this.setView(null);
    this.envs.forEach((t) => t.dispose());
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
