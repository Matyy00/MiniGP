import { clamp } from "./math";

export type MenuAction = "up" | "down" | "left" | "right" | "confirm" | "back" | "escape" | "pause";
export type Device = "keyboard" | "gamepad";

export interface DriveInput {
  steer: number; // -1 (lewo) .. 1 (prawo)
  throttle: number;
  brake: number;
  drift: boolean;
  driftPressed: boolean;
  itemPressed: boolean;
  otPressed: boolean;
  lookBack: boolean;
  cameraPressed: boolean;
}

export const emptyDrive = (): DriveInput => ({
  steer: 0, throttle: 0, brake: 0, drift: false, driftPressed: false,
  itemPressed: false, otPressed: false, lookBack: false, cameraPressed: false,
});

const KEYS = {
  gas: ["ArrowUp", "KeyW"],
  brake: ["ArrowDown", "KeyS"],
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  drift: ["Space"],
  ot: ["ShiftLeft", "ShiftRight", "KeyN"],
  item: ["KeyE", "KeyX", "Enter", "Numpad0"],
  look: ["KeyQ", "KeyB"],
  camera: ["KeyC"],
};

const PREVENT = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Enter", "NumpadEnter", "Backspace", "Escape"]);

class InputManager {
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private menuListeners = new Set<(a: MenuAction) => void>();
  private deviceListeners = new Set<(d: Device, padName: string) => void>();
  private padPrev: boolean[] = [];
  private navDir: MenuAction | null = null;
  private navTimer = 0;
  private rumbleUntil = 0;
  private rumblePower = 0;
  private fingers = new Map<number, Partial<DriveInput>>();
  private touchDrift = false;
  device: Device = "keyboard";
  padName = "";
  rumbleEnabled = true;
  onGesture: (() => void) | null = null;

  attach() {
    const down = (e: KeyboardEvent) => this.keyDown(e);
    const up = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
      if (PREVENT.has(e.code)) e.preventDefault();
    };
    const blur = () => {
      this.keys.clear();
      this.clearActions();
    };
    const pointer = () => this.onGesture?.();
    const padOn = (e: GamepadEvent) => {
      this.padName = e.gamepad.id;
      this.setDevice("gamepad");
    };
    const padOff = () => {
      this.padName = "";
      this.setDevice("keyboard");
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    window.addEventListener("pointerdown", pointer);
    window.addEventListener("gamepadconnected", padOn);
    window.addEventListener("gamepaddisconnected", padOff);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      window.removeEventListener("pointerdown", pointer);
      window.removeEventListener("gamepadconnected", padOn);
      window.removeEventListener("gamepaddisconnected", padOff);
    };
  }

  private setDevice(d: Device) {
    if (this.device === d) return;
    this.device = d;
    this.deviceListeners.forEach((f) => f(d, this.padName));
  }

  clearActions() {
    this.fingers.clear();
    this.justPressed.clear();
    this.touchDrift = false;
  }

  touch(id: number, drive?: Partial<DriveInput>) {
    if (drive) this.fingers.set(id, drive);
    else this.fingers.delete(id);
  }

  tap(action: "item" | "ot") {
    this.justPressed.add(KEYS[action][0]);
  }

  onDevice(fn: (d: Device, padName: string) => void) {
    this.deviceListeners.add(fn);
    return () => {
      this.deviceListeners.delete(fn);
    };
  }

  onMenu(fn: (a: MenuAction) => void) {
    this.menuListeners.add(fn);
    return () => {
      this.menuListeners.delete(fn);
    };
  }

  private emit(a: MenuAction) {
    // kopia: słuchacze dodani w trakcie obsługi nie dostają tego samego zdarzenia
    [...this.menuListeners].forEach((f) => {
      if (this.menuListeners.has(f)) f(a);
    });
  }

  private keyDown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (PREVENT.has(e.code)) e.preventDefault();
    this.onGesture?.();
    this.setDevice("keyboard");
    this.keys.add(e.code);
    if (!e.repeat) this.justPressed.add(e.code);

    if (KEYS.left.includes(e.code)) this.emit("left");
    else if (KEYS.right.includes(e.code)) this.emit("right");
    else if (KEYS.gas.includes(e.code)) this.emit("up");
    else if (KEYS.brake.includes(e.code)) this.emit("down");
    else if (!e.repeat) {
      if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") this.emit("confirm");
      else if (e.code === "Escape") this.emit("escape");
      else if (e.code === "Backspace") this.emit("back");
      else if (e.code === "KeyP") this.emit("pause");
    }
  }

  private getPad(): Gamepad | null {
    let pads: (Gamepad | null)[] = [];
    try {
      pads = navigator.getGamepads?.() ?? [];
    } catch {
      // np. ramka bez uprawnienia "gamepad"
      return null;
    }
    let fallback: Gamepad | null = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (p.mapping === "standard") return p;
      fallback ??= p;
    }
    return fallback;
  }

  /** Wywoływane raz na klatkę. Zwraca połączony stan sterowania i emituje zdarzenia menu z pada. */
  poll(dt: number): DriveInput {
    const has = (list: string[]) => list.some((k) => this.keys.has(k));
    const hit = (list: string[]) => list.some((k) => this.justPressed.has(k));

    const out: DriveInput = {
      steer: (has(KEYS.right) ? 1 : 0) - (has(KEYS.left) ? 1 : 0),
      throttle: has(KEYS.gas) ? 1 : 0,
      brake: has(KEYS.brake) ? 1 : 0,
      drift: has(KEYS.drift),
      driftPressed: hit(KEYS.drift),
      itemPressed: hit(KEYS.item),
      otPressed: hit(KEYS.ot),
      lookBack: has(KEYS.look),
      cameraPressed: hit(KEYS.camera),
    };
    this.justPressed.clear();

    const pad = this.getPad();
    if (pad) {
      this.padName = pad.id;
      const btn = pad.buttons.map((b) => b.pressed || b.value > 0.5);
      const val = (i: number) => pad.buttons[i]?.value ?? 0;
      const edge = (i: number) => !!btn[i] && !this.padPrev[i];
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;

      if (btn.some((b) => b) || Math.abs(ax) > 0.35 || Math.abs(ay) > 0.35) {
        this.setDevice("gamepad");
        if (btn.some((b, i) => b && !this.padPrev[i])) this.onGesture?.();
      }

      const dz = 0.12;
      let steer = Math.abs(ax) > dz ? Math.sign(ax) * Math.pow((Math.abs(ax) - dz) / (1 - dz), 1.35) : 0;
      if (btn[14]) steer = -1;
      if (btn[15]) steer = 1;
      if (Math.abs(steer) > Math.abs(out.steer)) out.steer = clamp(steer, -1, 1);
      out.throttle = Math.max(out.throttle, val(7), btn[0] ? 1 : 0);
      out.brake = Math.max(out.brake, val(6), btn[1] ? 1 : 0);
      // drift: A (Xbox) / Krzyżyk (PlayStation, przycisk 0). R1 zostaje jako zapas.
      out.drift ||= !!(btn[0] || btn[5]);
      out.driftPressed ||= edge(0) || edge(5);
      out.itemPressed ||= edge(4);
      out.otPressed ||= edge(2);
      out.lookBack ||= !!btn[3];
      out.cameraPressed ||= edge(8);

      // nawigacja po menu
      let dir: MenuAction | null = null;
      if (btn[12] || ay < -0.55) dir = "up";
      else if (btn[13] || ay > 0.55) dir = "down";
      else if (btn[14] || ax < -0.55) dir = "left";
      else if (btn[15] || ax > 0.55) dir = "right";
      if (dir !== this.navDir) {
        this.navDir = dir;
        this.navTimer = 0.36;
        if (dir) this.emit(dir);
      } else if (dir) {
        this.navTimer -= dt;
        if (this.navTimer <= 0) {
          this.navTimer = 0.14;
          this.emit(dir);
        }
      }
      const a = edge(0);
      const b = edge(1);
      const start = edge(9);
      this.padPrev = btn;
      if (a) this.emit("confirm");
      if (b) this.emit("back");
      if (start) this.emit("pause");
    } else {
      this.padPrev = [];
    }
    let drifting = false;
    for (const drive of this.fingers.values()) {
      if (drive.steer !== undefined) out.steer = drive.steer;
      if (drive.throttle) out.throttle = drive.throttle;
      if (drive.brake) out.brake = drive.brake;
      if (drive.drift) drifting = true;
    }
    out.driftPressed ||= drifting && !this.touchDrift;
    out.drift ||= drifting;
    this.touchDrift = drifting;
    return out;
  }

  /** Wibracje: silnik mocny (niskie częstotliwości) i słaby (wysokie). */
  rumble(strong: number, weak: number, ms: number) {
    if (!this.rumbleEnabled || this.device !== "gamepad") return;
    const pad = this.getPad();
    if (!pad) return;
    const now = performance.now();
    const power = strong + weak * 0.6;
    if (now < this.rumbleUntil && power < this.rumblePower * 0.9) return;
    this.rumbleUntil = now + ms;
    this.rumblePower = power;
    const anyPad = pad as unknown as {
      vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> };
      hapticActuators?: { pulse?: (v: number, ms: number) => Promise<unknown> }[];
    };
    try {
      if (anyPad.vibrationActuator?.playEffect) {
        anyPad.vibrationActuator
          .playEffect("dual-rumble", {
            startDelay: 0,
            duration: ms,
            strongMagnitude: clamp(strong, 0, 1),
            weakMagnitude: clamp(weak, 0, 1),
          })
          .catch(() => {});
      } else {
        anyPad.hapticActuators?.[0]?.pulse?.(clamp(Math.max(strong, weak), 0, 1), ms)?.catch(() => {});
      }
    } catch {
      /* brak obsługi wibracji */
    }
  }

  stopRumble() {
    this.rumbleUntil = 0;
    this.rumblePower = 0;
    const pad = this.getPad() as unknown as { vibrationActuator?: { reset?: () => Promise<unknown> } } | null;
    pad?.vibrationActuator?.reset?.()?.catch(() => {});
  }
}

export const input = new InputManager();
