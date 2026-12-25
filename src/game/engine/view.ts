import type * as THREE from "three";
import type { DriveInput } from "../core/input";
import type { PostParams } from "./postfx";

export interface GameView {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  update(dt: number, drive: DriveInput): void;
  postParams(): PostParams;
  resize(width: number, height: number, pixelHeight: number): void;
  dispose(): void;
}
