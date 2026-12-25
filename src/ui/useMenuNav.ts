import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { input, type Device, type MenuAction } from "../game/core/input";
import { audio } from "../game/core/audio";

interface Options {
  onBack?: () => void;
  /** czy Escape działa jak "wstecz" */
  escapeBack?: boolean;
  /** przez tyle ms od otwarcia ignorujemy "zatwierdź" (np. trzymany gaz na padzie) */
  confirmDelay?: number;
  /** przycisk Start na padzie działa jak "zatwierdź" */
  startConfirms?: boolean;
}

/** Nawigacja po elementach [data-nav] klawiaturą i padem (przestrzennie, jak w konsolach). */
export function useMenuNav(ref: RefObject<HTMLElement | null>, options: Options = {}) {
  const opts = useRef(options);
  opts.current = options;

  useLayoutEffect(() => {
    const openedAt = performance.now();
    const items = () =>
      [...(ref.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? [])].filter((el) => el.offsetParent !== null);
    // Przewijamy tylko listę, w której leży element — i to zawsze o tyle, by
    // kafelek był widoczny w CAŁOŚCI (samo scrollIntoView({block:"nearest"})
    // nie rusza listy, gdy element jest przycięty przy krawędzi).
    const reveal = (el: HTMLElement) => {
      const box = el.closest<HTMLElement>("[data-scroll]");
      if (!box) {
        el.scrollIntoView({ block: "center", inline: "nearest" });
        return;
      }
      const pad = 10;
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      let delta = 0;
      if (r.bottom > b.bottom - pad) delta = r.bottom - b.bottom + pad;
      else if (r.top < b.top + pad) delta = r.top - b.top - pad;
      if (Math.abs(delta) > 0.5) box.scrollBy({ top: delta, behavior: "smooth" });
    };
    const focus = (el: HTMLElement | undefined) => {
      if (!el) return;
      el.focus({ preventScroll: true });
      reveal(el);
    };
    focus(ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? items()[0]);

    const off = input.onMenu((raw: MenuAction) => {
      if (raw === "pause" && !opts.current.startConfirms) return;
      const action: MenuAction = raw === "pause" ? "confirm" : raw;
      if (action === "back" || action === "escape") {
        if (action === "escape" && opts.current.escapeBack === false) return;
        if (opts.current.onBack) {
          audio.sfx("back");
          opts.current.onBack();
        }
        return;
      }
      const list = items();
      if (!list.length) return;
      const current = list.includes(document.activeElement as HTMLElement) ? (document.activeElement as HTMLElement) : null;
      if (action === "confirm") {
        if (performance.now() - openedAt < (opts.current.confirmDelay ?? 0)) return;
        (current ?? list.find((el) => el.hasAttribute("data-autofocus")) ?? list[0]).click();
        return;
      }
      if (!current) {
        focus(list.find((el) => el.hasAttribute("data-autofocus")) ?? list[0]);
        return;
      }
      const c = current.getBoundingClientRect();
      const cx = c.left + c.width / 2;
      const cy = c.top + c.height / 2;
      const horizontal = action === "left" || action === "right";
      const sign = action === "right" || action === "down" ? 1 : -1;
      let best: HTMLElement | undefined;
      let bestScore = Infinity;
      let bestOverlaps = false;
      for (const el of list) {
        if (el === current) continue;
        const r = el.getBoundingClientRect();
        const dx = r.left + r.width / 2 - cx;
        const dy = r.top + r.height / 2 - cy;
        const main = (horizontal ? dx : dy) * sign;
        const cross = Math.abs(horizontal ? dy : dx);
        if (main <= 4) continue;
        // elementy w tym samym rzędzie / kolumnie mają pierwszeństwo
        const mid = horizontal ? r.top + r.height / 2 : r.left + r.width / 2;
        const overlaps = horizontal ? mid > c.top && mid < c.bottom : mid > c.left && mid < c.right;
        // w poziomie nie przeskakujemy do innych rzędów, jeśli w tym coś jest
        if (horizontal && bestOverlaps && !overlaps) continue;
        const score = main + cross * (overlaps ? 0.35 : 2.6);
        if ((horizontal && overlaps && !bestOverlaps) || score < bestScore) {
          bestScore = score;
          best = el;
          bestOverlaps = overlaps;
        }
      }
      if (best) {
        focus(best);
        audio.sfx("tick");
      }
    });
    return off;
  }, [ref]);
}

export function useDevice(): Device {
  const [device, setDevice] = useState<Device>(input.device);
  useEffect(() => input.onDevice((d) => setDevice(d)), []);
  return device;
}
