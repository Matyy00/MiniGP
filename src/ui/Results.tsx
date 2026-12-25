import { useEffect, useRef } from "react";
import { Clapperboard, RotateCcw, Timer, Trophy } from "lucide-react";
import "./results.css";
import type { RaceResult } from "../game/engine/RaceView";
import { driverById } from "../game/data/drivers";
import { teamById } from "../game/data/teams";
import type { TrackDef } from "../game/data/tracks";
import { formatTime } from "../game/core/math";
import { cn } from "../utils/cn";
import { BigButton, Hints } from "./common";
import { HelmetIcon } from "./graphics";
import { useMenuNav } from "./useMenuNav";

export function Results({
  results, track, newRecord, onReplay, onAgain, onTracks, onMenu,
}: {
  results: RaceResult[];
  track: TrackDef;
  newRecord: boolean;
  onReplay?: () => void;
  onAgain: () => void;
  onTracks: () => void;
  onMenu: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { confirmDelay: 550, onBack: onMenu });
  const mine = useRef<HTMLLIElement>(null);
  useEffect(() => {
    mine.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const me = results.find((r) => r.isPlayer);
  const title = !me ? "Wyniki" : me.place === 1 ? "Zwycięstwo!" : me.place <= 3 ? "Podium!" : `${me.place}. miejsce`;

  return (
    <div ref={ref} className="finish-overlay">
      <section className="race-results">
        <header className="anim-rise">
          <div className="finish-track">{track.name}</div>
          <h1>{title}</h1>
        </header>
        <ol className="scroll-thin">
          {results.map((r, i) => {
            const d = driverById(r.driverId);
            const t = teamById(r.teamId);
            return (
              <li key={r.driverId} ref={r.isPlayer ? mine : undefined}
                className={cn("anim-rise", r.isPlayer && "my-time")} style={{ animationDelay: `${i * 36}ms` }}>
                <i>{r.place}</i>
                <span className="team-paint" style={{ background: t.primary }} />
                <HelmetIcon driver={d} />
                <strong>{d.first} {d.last}</strong>
                <small>{t.name}</small>
                <time>{r.place === 1 ? formatTime(r.time) : `+${(r.time - results[0].time).toFixed(3)}`}</time>
              </li>
            );
          })}
        </ol>
        {me && me.best > 0 && (
          <div className={cn("lap-result", newRecord && "record-lap")}>
            {newRecord ? <Trophy /> : <Timer />}{newRecord ? "Nowy rekord okrążenia!" : "Twoje najlepsze okrążenie"} <strong>{formatTime(me.best)}</strong>
          </div>
        )}
        <div className="result-actions">
          {onReplay && (
            <BigButton autoFocusNav variant="red" onClick={onReplay}><Clapperboard /> Skrót wyścigu</BigButton>
          )}
          <BigButton autoFocusNav={!onReplay} variant={onReplay ? undefined : "red"} onClick={onAgain}><RotateCcw /> Rewanż</BigButton>
          <BigButton onClick={onTracks}>Wybór toru</BigButton>
          <BigButton variant="dark" onClick={onMenu}>Menu</BigButton>
        </div>
        <Hints />
      </section>
    </div>
  );
}
