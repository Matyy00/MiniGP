import { useEffect, useRef, useState } from "react";
import type { RaceView, HudState } from "../game/engine/RaceView";
import type { TrackDef } from "../game/data/tracks";
import { CAN_BONUS, CAN_LIMIT, DRIFT_LEVEL_AT, DRIFT_MIN_OT, DRIFT_OT_MAX, type ItemType } from "../game/engine/physics";
import { formatTime } from "../game/core/math";
import { cn } from "../utils/cn";
import { FuelIcon, ITEM_LABEL, ItemIcon } from "./graphics";
import { Glyph } from "./common";
import { Spray } from "./Spray";
import { input } from "../game/core/input";
import { TouchDrive } from "./TouchDrive";
import { useDevice } from "./useMenuNav";
import "./hud.css";

const ROLL: ItemType[] = ["turbo", "tyre", "oil", "halo", "homing", "triple", "champagne", "sc", "turbo"];

const LEVEL_COLORS = ["#e2e8f0", "#38bdf8", "#fb923c", "#e879f9"];

function Gauge({ h }: { h: HudState }) {
  const segments = 24;
  const driftMode = h.otMode === "drift";
  const activeMode = h.otMode === "active";
  const ready = !driftMode && !activeMode && h.ot >= 1;
  const color = activeMode ? "#ff4fd8" : driftMode ? LEVEL_COLORS[h.drift] : ready ? "#2ee6ff" : "#1f8fd0";
  const label = activeMode ? "OVERTAKE!" : driftMode ? "DRIFT" : ready ? "OT gotowy" : `OT ${Math.floor(h.ot * 100)}%`;
  return (
    <div className="speed-dial relative h-52 w-52" onPointerDown={() => input.tap("ot")}>
      <svg viewBox="0 0 200 200" className={cn("absolute inset-0", (ready || activeMode) && "anim-glow")}>
        <circle cx="100" cy="100" r="88" fill="rgba(8,12,28,0.84)" />
        {Array.from({ length: segments }, (_, i) => {
          const a0 = (135 + (i * 270) / segments + 1) * (Math.PI / 180);
          const a1 = (135 + ((i + 1) * 270) / segments - 1) * (Math.PI / 180);
          const on = h.ot >= (i + 0.5) / segments;
          return (
            <path
              key={i}
              d={`M ${100 + Math.cos(a0) * 86} ${100 + Math.sin(a0) * 86} A 86 86 0 0 1 ${100 + Math.cos(a1) * 86} ${100 + Math.sin(a1) * 86}`}
              fill="none"
              stroke={on ? color : "rgba(255,255,255,0.14)"}
              strokeWidth="13"
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
        <div className="text-xl font-black italic leading-none text-yellow-300">{h.gear < 0 ? "R" : h.gear === 0 ? "N" : h.gear}</div>
        <div className="text-6xl font-black italic leading-[0.95] tabular-nums">{h.speed}</div>
        <div className="text-sm uppercase tracking-[0.3em] text-white/60">km/h</div>
      </div>
      <div
        className={cn(
          "absolute -bottom-1 left-1/2 flex -translate-x-1/2 -skew-x-12 items-center gap-1.5 whitespace-nowrap px-3 py-0.5 text-lg font-black italic uppercase shadow-lg",
          activeMode ? "bg-fuchsia-500 text-white" : driftMode ? "bg-slate-950/95" : ready ? "bg-cyan-300 text-slate-900" : "bg-slate-900/90 text-white/60",
        )}
        style={driftMode && h.drift >= 1 ? { background: color, color: h.drift === 1 || h.drift === 2 ? "#111" : "#fff" } : undefined}
      >
        {label}
        {ready && <Glyph k="Shift" pad="X" />}
      </div>
    </div>
  );
}

function ItemSlot({ h }: { h: HudState }) {
  return (
    <div className="item-slot flex w-24 flex-col items-center gap-1" onPointerDown={() => input.tap("item")}>
      <div
        className={cn(
          "relative h-24 w-24 overflow-hidden rounded-2xl border-4 bg-slate-950/70 shadow-xl",
          h.item ? "border-yellow-300" : h.rolling ? "border-cyan-300" : "border-white/30",
        )}
      >
        {h.rolling ? (
          <div className="anim-roulette">
            {ROLL.map((t, i) => (
              <ItemIcon key={i} type={t} className="h-[5.5rem] w-full p-2" />
            ))}
          </div>
        ) : h.item ? (
          <div key={h.item} className="anim-pop h-full w-full">
            <ItemIcon type={h.item} className="h-full w-full p-2" />
            {h.item === "triple" && <span className="absolute bottom-0 right-1.5 text-2xl font-black italic text-white hud-shadow">×{h.itemCount}</span>}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-4xl font-black italic text-white/20">?</div>
        )}
      </div>
      <div className="flex h-6 items-center gap-1.5 whitespace-nowrap text-sm uppercase text-white hud-shadow">
        {h.item && !h.rolling && (
          <>
            {ITEM_LABEL[h.item]} <Glyph k="E" pad="LB" />
          </>
        )}
      </div>
    </div>
  );
}

function Lights({ count, held }: { count: number; held: number }) {
  const early = held > 1.65 || (held > 0 && count < 4);
  return (
    <div className="launch-display absolute left-1/2 flex -translate-x-1/2 flex-col items-center">
      <div className="lamp-bank" aria-label={`Światła startowe: ${count} z 5`}>
        {[1, 2, 3, 4, 5].map(i => (
          <div key={i} className={i <= count ? "is-lit" : undefined}><i /><i /></div>
        ))}
      </div>
      <div className={cn("launch-tip", early && "early")}>
        <span className="gas-key"><Glyph k="W" pad="RT" /></span>
        {early ? "Za wcześnie! Puść gaz i spróbuj ponownie" : held > 0 ? "Trzymaj gaz!" : "Wciśnij gaz tuż przed zgaśnięciem świateł"}
      </div>
    </div>
  );
}

function Fuel({ count, lost }: { count: number; lost: number }) {
  return (
    <div className="fuel-count" aria-label={`Kanistry: ${count} z ${CAN_LIMIT}`}>
      <FuelIcon className="h-9 w-8" />
      <div className="anim-pop" key={count}>
        <div className="text-xl leading-none font-black italic">{count}<span className="text-sm text-white/60">/{CAN_LIMIT}</span></div>
        <div className="font-black italic text-amber-300 leading-tight">+{(count * CAN_BONUS * 100).toFixed(1).replace(".", ",")}%</div>
      </div>
      {lost > 0 && <span className="fuel-loss">-{lost}</span>}
    </div>
  );
}

function DriftMeter({ h }: { h: HudState }) {
  const color = LEVEL_COLORS[h.drift];
  return (
    <div className="drift-meter" style={{ color }}>
      <div className="flex items-center justify-between gap-3 font-black italic uppercase">
        <span className="inline-flex items-center gap-2">
          <svg viewBox="0 0 40 24" className="h-5 w-7 transition-transform duration-150" style={{ transform: `scaleX(${h.driftDir})` }} aria-hidden="true">
            <path d="M0 2h10l9 10-9 10H0l9-10zM16 2h10l9 10-9 10H16l9-10z" fill="currentColor" />
          </svg>
          Drift {h.drift > 0 && "I".repeat(h.drift)}
        </span>
        <span>{Math.max(DRIFT_MIN_OT, h.driftCharge * DRIFT_OT_MAX).toFixed(1).replace(".", ",")} s OT</span>
      </div>
      <div className="mt-1 relative h-2 w-full -skew-x-12 overflow-hidden bg-white/15">
        <div className="h-full bg-current transition-[width] duration-75" style={{ width: `${h.driftCharge * 100}%` }} />
        {DRIFT_LEVEL_AT.slice(1).map(v => <i key={v} className="absolute inset-y-0 w-0.5 bg-white/90" style={{ left: `${100 * v / DRIFT_OT_MAX}%` }} />)}
      </div>
      <div className="mt-1 text-center text-sm font-semibold uppercase tracking-wide text-white/85">Puść drift, aby włączyć OVERTAKE</div>
    </div>
  );
}

export function Hud({ race, track, onPause }: { race: RaceView; track: TrackDef; onPause: () => void }) {
  const [h, setH] = useState<HudState | null>(null);
  const touch = useDevice() !== "gamepad" && window.matchMedia("(pointer: coarse)").matches;
  const map = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    race.onHud = setH;
    race.minimap = map.current;
    return () => {
      race.onHud = null;
      race.minimap = null;
    };
  }, [race]);

  const inRace = h && h.phase !== "intro";
  return (
    <div className={cn("race-hud pointer-events-none absolute inset-0 text-white", touch && "touch-hud")}>
      {h && h.champagne > 0 && <Spray remaining={h.champagne} />}
      <canvas ref={map} width={320} height={320} className={cn("race-map absolute right-3 top-3 drop-shadow-xl", !inRace && "opacity-0")} />

      {h && h.phase === "intro" && (
        <div className="absolute bottom-10 left-6 md:left-12 pointer-events-auto" onPointerDown={() => race.skipIntro()}>
          <div className="anim-slide flex items-center gap-3">
            <span className="race-title font-black italic uppercase leading-none hud-shadow">{track.name}</span>
          </div>
          <div className="kerb-stripe anim-slide my-2 h-3 w-80 -skew-x-12" />
          <div className="anim-slide text-2xl uppercase tracking-[0.25em] hud-shadow">{track.circuit}</div>
          <div className="mt-4 flex items-center gap-2 text-lg hud-shadow">
            {touch ? "Dotknij, aby pominąć" : <><Glyph k="W / Spacja" pad="RT" /> pomiń</>}
          </div>
        </div>
      )}

      {h && inRace && (
        <>
          {(h.halo || h.slowed) && (
            <div className="absolute inset-0" style={{ boxShadow: `inset 0 0 130px 26px ${h.halo ? "rgba(255,214,60,0.55)" : "rgba(255,160,0,0.45)"}` }} />
          )}

          {/* pozycja i klasyfikacja */}
          <div className="race-places absolute left-3 top-3 md:left-5">
            <div className="flex items-end gap-1">
              <span className="outline-text inline-block text-8xl font-black italic leading-[0.8]" style={{ color: h.place === 1 ? "#ffd23f" : h.place === 2 ? "#e4ebf5" : h.place === 3 ? "#ffab6b" : "#fff" }}>
                {h.place}
              </span>
              <span className="text-3xl font-black italic hud-shadow">/{h.total}</span>
            </div>
            <div className="mt-2 hidden w-36 overflow-hidden rounded-lg bg-slate-950/75 sm:block">
              {h.standings.map((s, i) => (
                <div key={s.id} className={cn("flex items-center gap-1.5 px-1.5 text-base leading-6", s.isPlayer && "bg-white text-slate-900")}>
                  <span className="w-4 text-right tabular-nums opacity-70">{i + 1}</span>
                  <span className="h-4 w-1.5 -skew-x-12" style={{ background: s.color }} />
                  <span className="font-black italic">{s.code}</span>
                  <span className="ml-auto text-sm tabular-nums opacity-70">{s.gap}</span>
                </div>
              ))}
            </div>
          </div>

          {/* okrążenia i czas */}
          <div className="race-laps absolute left-1/2 top-3 flex -translate-x-1/2 flex-col items-center">
            <div className="flex -skew-x-12 items-stretch overflow-hidden shadow-xl">
              <div className="bg-red-600 px-3 py-0.5 text-2xl font-black italic">
                OKR. {h.lap}/{h.laps}
              </div>
              <div className="min-w-32 bg-slate-950/80 px-3 py-0.5 text-center text-2xl font-black italic tabular-nums">{formatTime(h.time)}</div>
            </div>
            <div className="mt-1 flex gap-3 text-base tabular-nums hud-shadow">
              {h.lastLap > 0 && <span>Ostatnie {formatTime(h.lastLap)}</span>}
              {h.bestLap > 0 && <span className="text-fuchsia-300">Najlepsze {formatTime(h.bestLap)}</span>}
            </div>
          </div>

          <button type="button" onClick={onPause} aria-label="Pauza" className="race-pause pointer-events-auto absolute right-4">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor"><rect x="3" y="2" width="4" height="14" rx="1"/><rect x="11" y="2" width="4" height="14" rx="1"/></svg>
          </button>

          {h.phase === "countdown" && <Lights count={h.lights} held={h.gasHeld} />}

          {h.message && (
            <div key={h.message.id} className="absolute inset-x-0 top-[22%] flex justify-center">
              <div
                className={cn(
                  "anim-msg outline-text px-4 text-center text-5xl font-black italic uppercase md:text-7xl",
                  h.message.tone === "good" && "text-cyan-300",
                  h.message.tone === "bad" && "text-red-400",
                  h.message.tone === "gold" && "text-yellow-300",
                  h.message.tone === "info" && "text-white",
                )}
              >
                {h.message.text}
              </div>
            </div>
          )}

          {h.wrongWay && (
            <div className="anim-blink absolute inset-x-0 top-[36%] text-center">
              <span className="-skew-x-12 bg-red-600 px-6 py-1 text-4xl font-black italic">⟲ ZŁY KIERUNEK!</span>
            </div>
          )}

          {h.otMode === "drift" ? <DriftMeter h={h} /> : h.slipstream && !h.otActive ? (
            <div className="race-tip">Tunel aerodynamiczny</div>
          ) : !touch && h.time < 9 && h.time > 2.2 && !h.otActive && h.phase === "racing" && (
            <div className="race-tip">
              <Glyph k="Spacja" pad="RB" />
              <span>Trzymaj drift przez szykanę. Puść, aby użyć OT.</span>
            </div>
          )}

          {race.config.items && (
            <div className="race-items absolute bottom-3 left-4 flex items-start gap-3 md:left-6">
              <ItemSlot h={h} />
              <Fuel count={h.canisters} lost={h.lost} />
            </div>
          )}
          <div className="dial-anchor absolute bottom-4 right-4 md:right-6">
            <Gauge h={h} />
          </div>
          {touch && h.phase !== "finished" && <TouchDrive />}
        </>
      )}
    </div>
  );
}
