import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, CornerDownLeft, Gamepad2, Maximize, Minimize, Monitor, Music2, Play, Settings2, Settings as Gear, Vibrate, Volume2, VolumeX, X } from "lucide-react";
import type { Settings } from "../App";
import { QUALITY_LABEL, QUALITY_NEXT } from "../game/engine/Engine";
import { TRACKS } from "../game/data/tracks";
import { input } from "../game/core/input";
import { mulberry32 } from "../game/core/math";
import { NavButton } from "./common";
import { TrackMap } from "./graphics";
import { useDevice, useMenuNav } from "./useMenuNav";
import { Wordmark } from "./Wordmark";
import "./title.css";

interface Preferences {
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
}

type Panel = "controls" | "settings";

const rows = [
  ["Gaz", "W / ↑", "RT / R2 lub A"],
  ["Hamulec / wsteczny", "S / ↓", "LT / L2 lub B"],
  ["Skręt", "A D / ← →", "Lewa gałka / krzyżak"],
  ["Drift", "Spacja", "A / Krzyżyk (lub R1)"],
  ["OVERTAKE z zapasu", "Shift", "X"],
  ["Użyj przedmiotu", "E / Enter", "LB / L1"],
  ["Patrz w tył", "Q", "Y"],
  ["Kamera", "C", "Select / View"],
  ["Pauza", "Esc / P", "Start"],
];

export function ControlsTable() {
  return (
    <table className="drive-table w-full text-left">
      <thead><tr><th>Akcja</th><th>Klawiatura</th><th>Pad</th></tr></thead>
      <tbody>
        {rows.map(([a, k, p]) => (
          <tr key={a}><td>{a}</td><td>{k}</td><td>{p}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

const audioSettings = [
  ["sound", "Dźwięk", Volume2],
  ["music", "Muzyka", Music2],
  ["rumble", "Wibracje", Vibrate],
] as const;

function Options({ settings, onSettings }: Preferences) {
  return (
    <div className="option-list">
      {audioSettings.map(([key, label, Icon]) => (
        <NavButton key={key} autoFocusNav={key === "sound"} role="switch" aria-checked={settings[key]}
          onClick={() => {
            onSettings({ [key]: !settings[key] });
            if (key === "rumble") {
              if (settings.rumble) input.stopRumble();
              else {
                input.rumbleEnabled = true;
                input.rumble(0.35, 0.7, 180);
              }
            }
          }}>
          <Icon />{label}<i className="switch" />
        </NavButton>
      ))}
      <NavButton onClick={() => onSettings({ quality: QUALITY_NEXT[settings.quality] })}>
        <Monitor />Grafika
        <strong>{QUALITY_LABEL[settings.quality]}</strong><Settings2 size={20} />
      </NavButton>
      <p>Tryb szybki ogranicza efekty i rozdzielczość, żeby poprawić płynność jazdy.</p>
    </div>
  );
}

function MenuDialog({ mode, onClose, ...prefs }: Preferences & { mode: Panel; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { onBack: onClose });
  return (
    <div ref={ref} className="menu-dimmer" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="panel-name" className={`menu-panel anim-rise scroll-thin ${mode}`}>
        <header>
          <h2 id="panel-name">{mode === "controls" ? "Sterowanie" : "Ustawienia"}</h2>
          <NavButton autoFocusNav={mode === "controls"} onClick={onClose} aria-label="Zamknij"><X /></NavButton>
        </header>
        {mode === "controls" ? (
          <>
            <ControlsTable />
            <div className="drive-tips">
              <p className="touch-note"><b>Ekran dotykowy.</b> Przesuń palec z gazu na drift i z powrotem. Dotknij przedmiotu lub wskaźnika OT, aby go użyć.</p>
              <p><b>Start.</b> Wciśnij gaz tuż przed zgaśnięciem świateł. Zbyt wczesne dodanie gazu spowalnia start.</p>
              <p><b>Drift.</b> Trzymaj Spację lub A (Krzyżyk) i skręcaj. Krótka kontra poszerza łuk, dłuższa przenosi drift na drugą stronę. Puść przycisk, żeby odpalić OVERTAKE.</p>
              <p><b>Gaz na padzie.</b> Najlepiej R2 / RT. Jeśli wozisz się na A (Krzyżyk), drift startuje w momencie wciśnięcia — puść i wciśnij ponownie albo użyj R1.</p>
              <p><b>Kanistry.</b> Każdy zwiększa prędkość maksymalną o 0,5%. Po trafieniu oponą wypada jedna trzecia zapasu, zaokrąglona w górę. Możesz ją odzyskać.</p>
              <p><b>Przedmioty.</b> Zwykłą oponę możesz rzucić za siebie, przytrzymując widok do tyłu.</p>
            </div>
          </>
        ) : <Options {...prefs} />}
        <NavButton className="return-btn" onClick={onClose}>
          <ChevronLeft strokeWidth={3} /> Wstecz
        </NavButton>
      </section>
    </div>
  );
}

function FullScreenButton() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const update = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  if (!document.fullscreenEnabled || failed) return null;
  const label = full ? "Opuść pełny ekran" : "Pełny ekran";
  const toggle = () => {
    const operation = full ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    operation.catch(() => setFailed(true));
  };
  return <NavButton title={label} aria-label={label} onClick={toggle}>{full ? <Minimize /> : <Maximize />}</NavButton>;
}

function MenuHints() {
  const pad = useDevice() === "gamepad";
  return (
    <div className="menu-hints">
      <div>{pad ? <kbd>LS</kbd> : <><kbd><ArrowUp /></kbd><kbd><ArrowDown /></kbd></>}<span>Nawigacja</span></div>
      <div>{pad ? <kbd>A</kbd> : <kbd>Enter <CornerDownLeft /></kbd>}<span>Wybierz</span></div>
    </div>
  );
}

function Arrows() {
  return <svg viewBox="0 0 46 30" className="race-arrows" aria-hidden="true">
    <path d="M0 1h9l10 14L9 29H0l10-14Z" opacity=".4" />
    <path d="M13 1h9l10 14-10 14h-9l10-14Z" opacity=".72" />
    <path d="M26 1h9l10 14-10 14h-9l10-14Z" />
  </svg>;
}

interface MenuProps extends Preferences {
  preview: number;
  onPlay: () => void;
  onDemo: () => void;
}

function TitleMenu({ settings, onSettings, onPlay, onDemo, preview, open }: MenuProps & { open: (panel: Panel) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { startConfirms: true });
  const label = settings.sound ? "Wycisz" : "Włącz dźwięk";
  return (
    <div className="title-ui" ref={ref}>
      <div className="title-content">
        <Wordmark />
        <nav className="menu-actions" aria-label="Menu główne">
          <NavButton className="racer-btn play-btn" onClick={onPlay} autoFocusNav>
            <span><Play fill="currentColor" strokeWidth={1.7} />Graj<Arrows /></span>
          </NavButton>
          <NavButton className="racer-btn" onClick={() => open("controls")}>
            <span><Gamepad2 />Sterowanie<ChevronRight /></span>
          </NavButton>
          <NavButton className="racer-btn" onClick={() => open("settings")}>
            <span><Gear />Ustawienia<ChevronRight /></span>
          </NavButton>
        </nav>
      </div>
      <div className="title-tools">
        <NavButton aria-label={label} title={label} onClick={() => onSettings({ sound: !settings.sound })}>
          {settings.sound ? <Volume2 /> : <VolumeX />}
        </NavButton>
        <FullScreenButton />
      </div>
      <footer className="title-footer">
        <MenuHints />
        <NavButton className="demo-link" onClick={onDemo}>
          <TrackMap id={TRACKS[preview].id} />
          <span><small>Wyścig pokazowy</small>{TRACKS[preview].name}</span>
          <i><Play size={15} fill="currentColor" /></i>
        </NavButton>
      </footer>
    </div>
  );
}

const random = mulberry32(35);
const petals = Array.from({ length: 16 }, (_, i) => <i key={i} style={{
  "--origin": `${6 + random() * 111}%`, "--size": `${5 + random() ** 2 * 20}px`,
  "--period": `${6 + random() * 7}s`, animationDelay: `${-random() * 13}s`,
} as CSSProperties} />);

export function TitleScreen(props: MenuProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  // płatki tylko tam, gdzie w tle faktycznie kwitną wiśnie
  const cherry = TRACKS[props.preview]?.theme.trees.kinds.includes("sakura");
  return (
    <div className="title-stage">
      <div className="title-art" />
      {cherry && <div aria-hidden="true" className="petals">{petals}</div>}
      <div className="title-shade" />
      {panel ? <MenuDialog mode={panel} settings={props.settings} onSettings={props.onSettings} onClose={() => setPanel(null)} />
        : <TitleMenu {...props} open={setPanel} />}
    </div>
  );
}

export function DemoControls({ preview, setPreview, onClose }: {
  preview: number; setPreview: (next: number) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { onBack: onClose });
  return (
    <div className="demo-strip" ref={ref}>
      <NavButton className="return-btn" autoFocusNav onClick={onClose}><ChevronLeft />Menu</NavButton>
      <div>
        <NavButton aria-label="Poprzedni tor" onClick={() => setPreview((preview + TRACKS.length - 1) % TRACKS.length)}><ChevronLeft /></NavButton>
        <span key={preview} className="anim-rise">{TRACKS[preview].name}</span>
        <NavButton aria-label="Następny tor" onClick={() => setPreview((preview + 1) % TRACKS.length)}><ChevronRight /></NavButton>
      </div>
    </div>
  );
}