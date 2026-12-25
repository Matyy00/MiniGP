import { useEffect, useRef, useState, type ReactNode } from "react";
import { TRACKS, trackById } from "../game/data/tracks";
import { teamById } from "../game/data/teams";
import { driverById } from "../game/data/drivers";
import { ChevronDown, ChevronLeft, ChevronsRight, Star, Timer } from "lucide-react";
import { trackArt } from "./trackArt";
import { formatTime } from "../game/core/math";
import { BigButton, Header, Hints, NavButton } from "./common";
import { HelmetIcon, TrackMap } from "./graphics";
import { useMenuNav } from "./useMenuNav";
import type { Selection } from "../App";

export function TrackSelect({
  sel, records, onChange, onStart, onBack,
}: {
  sel: Selection;
  records: Record<string, number>;
  onChange: (patch: Partial<Selection>) => void;
  onStart: (trackId: string) => void;
  onBack: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { onBack });
  const [more, setMore] = useState({ above: false, below: false });
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const update = () =>
      setMore({ above: el.scrollTop > 6, below: el.scrollTop + el.clientHeight < el.scrollHeight - 6 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);
  const track = trackById(sel.trackId);
  const team = teamById(sel.teamId);
  const driver = driverById(sel.driverId);
  const record = records[track.id];

  const option = (active: boolean, label: ReactNode, onClick: () => void, key: string) => (
    <NavButton
      key={key}
      onClick={onClick}
      aria-pressed={active}
    >
      {label}
    </NavButton>
  );

  return (
    <div ref={ref} className="track-picker">
      <div className="track-backdrop" style={{ backgroundImage: `url(${trackArt(track)})` }} />
      <div className="track-heading">
        <Header step={2} title="Wybierz tor" />
        <div className="starting-driver">
          <HelmetIcon driver={driver} />
          <div><strong>{driver.first} {driver.last}</strong><span><i style={{ background: team.primary }} />{team.name}</span></div>
        </div>
      </div>
      <div className="race-options">
        <div><span>Klasa</span>
          {["F3", "F2", "F1"].map((c, i) => option(sel.cls === i, c, () => onChange({ cls: i }), c))}
        </div>
        <div><span>Okrążenia</span>
          {[1, 2, 3, 5].map(l => option(sel.laps === l, l, () => onChange({ laps: l }), `l${l}`))}
        </div>
        <div><span>Przedmioty</span>
          {option(sel.items, "Wł", () => onChange({ items: true }), "on")}
          {option(!sel.items, "Wył", () => onChange({ items: false }), "off")}
        </div>
      </div>
      <div className="track-body">
        <div className="track-column">
        <div ref={grid} data-scroll className="track-grid scroll-thin">
          {TRACKS.map((t, i) => (
            <NavButton key={t.id} autoFocusNav={t.id === sel.trackId} aria-pressed={t.id === sel.trackId}
              onFocus={() => onChange({ trackId: t.id })} onClick={() => onStart(t.id)}
              style={{ animationDelay: `${i * 24}ms` }} className="gp-tile">
              <img src={trackArt(t)} alt="" draggable={false} />
              <TrackMap id={t.id} />
              <span>{t.name}</span>
              <div aria-label={`Trudność: ${t.difficulty} z 3`}>{[1, 2, 3].map(level => <Star key={level} strokeWidth={2.5} fill={level <= t.difficulty ? "currentColor" : "none"} opacity={level <= t.difficulty ? 1 : 0.48} />)}</div>
            </NavButton>
          ))}
        </div>
        {(more.above || more.below) && (
          <div className="track-more" data-above={more.above || undefined} data-below={more.below || undefined}>
            <ChevronDown size={15} /> {TRACKS.length} torów — przewiń, aby zobaczyć wszystkie
          </div>
        )}
        </div>
        <aside className="selected-track">
          <div className="route-graphic"><TrackMap id={track.id} /></div>
          <div className="route-details" key={track.id}>
            <small>{track.circuit}</small>
            <h2>{track.name}</h2>
            <p>{track.description}</p>
            {track.signature?.length ? (
              <p className="signature-corners">
                <span>Kultowe zakręty</span>
                {track.signature.map((sig) => <b key={sig.name}>{sig.name}</b>)}
              </p>
            ) : null}
            <div className="lap-record"><Timer />Rekord <b>{record ? formatTime(record) : "--:--.---"}</b></div>
          </div>
          <BigButton variant="red" onClick={() => onStart(track.id)}>Start <ChevronsRight /></BigButton>
        </aside>
      </div>
      <div className="setup-footer">
        <BigButton variant="dark" onClick={onBack}><ChevronLeft /> Wstecz</BigButton>
        <Hints confirm="Start" />
      </div>
    </div>
  );
}
