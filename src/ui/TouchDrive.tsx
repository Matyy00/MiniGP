import { useEffect, type PointerEvent } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { input } from "../game/core/input";
import { clamp } from "../game/core/math";

// Slide a thumb across a single captured region to change direction mid-drift.
export function TouchDrive() {
  useEffect(() => () => input.clearActions(), []);
  const touch = (e: PointerEvent<HTMLButtonElement>) => {
    const target = e.currentTarget;
    if (e.type === "pointerdown") target.setPointerCapture(e.pointerId);
    else if (!target.hasPointerCapture(e.pointerId)) return;
    const box = target.getBoundingClientRect();
    switch (target.dataset.control) {
      case "turn": {
        const steer = clamp(((e.clientX - box.left) / box.width - 0.5) * 4, -1, 1);
        input.touch(e.pointerId, { steer });
        target.style.setProperty("--thumb", `${50 + steer * 30}%`);
        break;
      }
      case "gas": {
        const drift = e.clientY < box.top + box.height * 0.5;
        input.touch(e.pointerId, { throttle: 1, drift });
        target.dataset.held = drift ? "drift" : "gas";
        break;
      }
      case "brake": input.touch(e.pointerId, { brake: 1 }); break;
    }
  };
  const reset = (e: PointerEvent<HTMLButtonElement>) => {
    input.touch(e.pointerId);
    e.currentTarget.style.removeProperty("--thumb");
    delete e.currentTarget.dataset.held;
  };
  const events = { onPointerDown: touch, onPointerMove: touch, onLostPointerCapture: reset, onPointerUp: reset, onPointerCancel: reset };
  return (
    <div className="touch-drive" onContextMenu={e => e.preventDefault()}>
      <button type="button" data-control="turn" aria-label="Skręt" {...events}>
        <ChevronLeft /><ChevronRight />
      </button>
      <button type="button" data-control="brake" aria-label="Hamulec" {...events}><ChevronDown /></button>
      <button type="button" data-control="gas" aria-label="Gaz, przesuń w górę do driftu" {...events}>
        <span>Drift</span><span>Gaz</span>
      </button>
    </div>
  );
}