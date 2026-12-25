import { useEffect } from "react";
import { Film, SkipForward } from "lucide-react";
import "./replay.css";

export interface ReplayCaption {
  title: string;
  sub: string;
  index: number;
  total: number;
  progress: number;
  kind: string;
}

/** Nakładka na powtórkę: podpisy kolejnych momentów, pasek postępu i „pomiń”. */
export function ReplayBar({ caption, onSkip }: { caption: ReplayCaption; onSkip: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "Enter" || e.code === "Space") {
        e.preventDefault();
        onSkip();
      }
    };
    window.addEventListener("keydown", key);
    const pad = setInterval(() => {
      const buttons = navigator.getGamepads?.() ?? [];
      for (const b of buttons) {
        if (b?.buttons.some((x) => x.pressed)) {
          onSkip();
          return;
        }
      }
    }, 120);
    return () => {
      window.removeEventListener("keydown", key);
      clearInterval(pad);
    };
  }, [onSkip]);

  const pct = Math.round(Math.min(1, Math.max(0, caption.progress)) * 100);

  return (
    <div className="replay-layer pointer-events-none">
      <div className="replay-bars" />
      <div className="replay-top">
        <span className="replay-tag">
          <Film size={16} /> Skrót wyścigu
        </span>
        <span className="replay-count">
          {caption.index + 1} / {caption.total}
        </span>
      </div>
      <div className="replay-caption">
        <div className="replay-kicker">{caption.title}</div>
        <div className="replay-sub">{caption.sub}</div>
      </div>
      <div className="replay-progress">
        <i style={{ width: `${pct}%` }} />
      </div>
      <button type="button" className="replay-skip pointer-events-auto" onClick={onSkip}>
        <SkipForward size={18} /> Pomiń
      </button>
    </div>
  );
}
