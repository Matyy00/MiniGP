import { clamp } from "../core/math";

export const GRID_SIZE = 10;
export const FIRST_LIGHT = 0.7;
export const LIGHT_INTERVAL = 0.68;
export const LAST_LIGHT = FIRST_LIGHT + 4 * LIGHT_INTERVAL;

// The painted boxes and the racers share the same staggered grid.
export function gridSlot(index: number, width: number) {
  return {
    s: -7 - index * 4.8,
    lateral: (index % 2 === 0 ? -1 : 1) * Math.min(3.1, width * 0.4),
  };
}

/** Seconds of continuous throttle immediately before lights out. */
export function launchTiming(lead: number | null, starter = false) {
  const quality = lead === null ? 0 : clamp(1 - lead / (starter ? 1.95 : 1.65), 0, 1);
  const strength = quality * (starter ? 1.12 : 1);
  return {
    quality,
    duration: 1.55 * strength,
    power: 1.18 * strength,
    wheelspin: lead === null ? 0 : clamp((lead - 2) * 0.9, 0, 2.1),
  };
}