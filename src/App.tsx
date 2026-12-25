import { useCallback, useEffect, useRef, useState } from "react";
import { audio } from "./game/core/audio";
import { input } from "./game/core/input";
import { DRIVERS, driverById } from "./game/data/drivers";
import { TEAMS } from "./game/data/teams";
import { TRACKS, trackById } from "./game/data/tracks";
import { Engine, type Quality } from "./game/engine/Engine";
import type { RaceResult, RaceView } from "./game/engine/RaceView";
import type { ReplayData } from "./game/engine/replay";
import type { ReplayView } from "./game/engine/ReplayView";
import { CarSelect } from "./ui/CarSelect";
import { DriverSelect } from "./ui/DriverSelect";
import { Hud } from "./ui/Hud";
import { PauseMenu } from "./ui/PauseMenu";
import { ReplayBar, type ReplayCaption } from "./ui/ReplayBar";
import { Results } from "./ui/Results";
import { DemoControls, TitleScreen } from "./ui/TitleScreen";
import { TrackSelect } from "./ui/TrackSelect";
import { trackArt } from "./ui/trackArt";

export interface Selection {
  teamId: string;
  driverId: string;
  trackId: string;
  cls: number;
  laps: number;
  items: boolean;
}

export interface Settings {
  sound: boolean;
  music: boolean;
  rumble: boolean;
  quality: Quality;
}

type Screen = "loading" | "title" | "demo" | "car" | "driver" | "track" | "race" | "results" | "replay";

function load<T extends object>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* brak dostępu do pamięci przeglądarki */
  }
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const attractTrack = useRef<string | null>(null);
  const pausedRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>("loading");
  const [preview, setPreview] = useState(4);
  const [loading, setLoading] = useState<string | null>(null);
  const [race, setRace] = useState<RaceView | null>(null);
  const [paused, setPaused] = useState(false);
  const [results, setResults] = useState<RaceResult[]>([]);
  const [newRecord, setNewRecord] = useState(false);
  const [replay, setReplay] = useState<ReplayData | null>(null);
  const [caption, setCaption] = useState<ReplayCaption | null>(null);
  const replayView = useRef<ReplayView | null>(null);
  const [records, setRecords] = useState<Record<string, number>>(() => load("minigp-records", {}));
  const [sel, setSel] = useState<Selection>(() => {
    const saved = load<Selection>("minigp-selection", { teamId: "ignis", driverId: "voss", trackId: "italy", cls: 1, laps: 3, items: true });
    // Migrate stored selections by grid slot without resetting personal records.
    const oldTeams = ["mclauren", "merkseds", "redox", "ferrano", "willams", "racingox", "astor", "hass", "audo", "alpino", "cadillak"];
    const oldDrivers = ["morris", "piastro", "ruzzel", "antonello", "verstapen", "hadjari", "leclair", "hammerton", "albion", "sanz", "lawton", "lindblom", "alonzo", "strolle", "gaslo", "colapinta", "okon", "bearmann", "hulkenburg", "bortoletti", "peres", "bottaz"];
    const teamId = TEAMS[oldTeams.indexOf(saved.teamId)]?.id ?? saved.teamId;
    const driverId = DRIVERS[oldDrivers.indexOf(saved.driverId)]?.id ?? saved.driverId;
    return {
      teamId: TEAMS.find(t => t.id === teamId)?.id ?? TEAMS[0].id,
      driverId: driverById(driverId).id,
      trackId: trackById(saved.trackId).id,
      cls: [0, 1, 2].includes(saved.cls) ? saved.cls : 1,
      laps: [1, 2, 3, 5].includes(saved.laps) ? saved.laps : 3,
      items: saved.items !== false,
    };
  });
  const [settings, setSettings] = useState<Settings>(() =>
    load<Settings>("minigp-settings", { sound: true, music: true, rumble: true, quality: "high" }),
  );

  useEffect(() => {
    let cancelled = false;
    let created: Engine | null = null;
    const fonts = Promise.all(
      ['600 20px "Barlow Condensed"', 'italic 800 20px "Barlow Condensed"', 'italic 900 20px "Barlow Condensed"', 'italic 900 20px "Exo 2"'].map((f) =>
        document.fonts.load(f, "ABCĄŻ123"),
      ),
    ).catch(() => []);
    Promise.race([fonts, new Promise((r) => setTimeout(r, 2500))]).then(() => {
      if (cancelled || !host.current) return;
      try {
        created = new Engine(host.current);
      } catch (e) {
        console.error(e);
        setError("Nie udało się uruchomić grafiki 3D (WebGL 2). Włącz akcelerację sprzętową w przeglądarce.");
        return;
      }
      engine.current = created;
      if (window.location.search.includes("debug")) (window as unknown as { minigp: Engine }).minigp = created;
      setReady(true);
      setScreen("title");
    });
    return () => {
      cancelled = true;
      created?.dispose();
      engine.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    audio.setSound(settings.sound);
    audio.setMusic(settings.music);
    input.rumbleEnabled = settings.rumble;
    save("minigp-settings", settings);
  }, [settings]);

  useEffect(() => {
    if (ready) engine.current?.setQuality(settings.quality);
  }, [ready, settings.quality]);

  useEffect(() => save("minigp-selection", sel), [sel]);

  // tło 3D dla menu: w tytule i w podglądzie toru leci prawdziwy wyścig (attract mode)
  useEffect(() => {
    const e = engine.current;
    if (!e || !ready) return;
    if (screen === "title" || screen === "demo") {
      audio.music("menu");
      const track = TRACKS[preview];
      if (attractTrack.current === track.id) return;
      attractTrack.current = track.id;
      const timer = window.setTimeout(() => {
        e.startRace(
          { trackId: track.id, teamId: "ignis", driverId: "voss", cls: 1, laps: 99, items: true, attract: true },
          track.theme.sky,
          track.theme.grass[0],
        );
      }, 30);
      return () => clearTimeout(timer);
    }
    attractTrack.current = null;
    if (screen === "track") {
      audio.music("menu");
      e.idle();
    }
    if (screen === "car" || screen === "driver") {
      audio.music("menu");
      e.showroom(sel.teamId, sel.driverId, screen);
    }
  }, [ready, screen, sel.teamId, sel.driverId, preview]);

  const setPause = useCallback((value: boolean) => {
    const view = engine.current?.race;
    if (!view || view.config.attract) return;
    pausedRef.current = value;
    input.clearActions();
    view.paused = value;
    setPaused(value);
    audio.suspendVoices(value);
    if (value) input.stopRumble();
  }, []);

  const unpause = () => {
    input.clearActions();
    pausedRef.current = false;
    setPaused(false);
    audio.suspendVoices(false);
  };

  const startRace = (selection: Selection) => {
    const e = engine.current;
    if (!e) return;
    const track = trackById(selection.trackId);
    unpause();
    attractTrack.current = null;
    setRace(null);
    setScreen("race");
    setLoading(track.name);
    requestAnimationFrame(() =>
      window.setTimeout(() => {
        const view = e.startRace({ ...selection }, track.theme.sky, track.theme.grass[0]);
        view.onFinish = (list) => {
          const me = list.find((r) => r.isPlayer);
          const old = load<Record<string, number>>("minigp-records", {});
          const better = !!me && me.best > 0 && (!old[track.id] || me.best < old[track.id]);
          if (better && me) {
            const next = { ...old, [track.id]: me.best };
            save("minigp-records", next);
            setRecords(next);
          }
          setNewRecord(better);
          setResults(list);
          setReplay(view.replay);
          e.podium(list.slice(0, 3));
          setRace(null);
          setScreen("results");
        };
        setRace(view);
        setLoading(null);
      }, 40),
    );
  };

  const startReplay = () => {
    const e = engine.current;
    const data = replay;
    if (!e || !data) return;
    const track = trackById(data.trackId);
    unpause();
    setCaption({ title: "Skrót wyścigu", sub: track.name, index: 0, total: data.clips.length, progress: 0, kind: "start" });
    setScreen("replay");
    setLoading("Skrót wyścigu");
    requestAnimationFrame(() =>
      window.setTimeout(() => {
        const view = e.playReplay(data, track.theme.sky, track.theme.grass[0]);
        replayView.current = view;
        view.onClip = (clip, index, total) =>
          setCaption((c) => (c ? { ...c, title: clip.title, sub: clip.sub, index, total, kind: clip.kind } : c));
        view.onProgress = (done, total) =>
          setCaption((c) => (c ? { ...c, progress: done / Math.max(0.01, total) } : c));
        view.onDone = () => {
          replayView.current = null;
          setCaption(null);
          setScreen("results");
          e.podium(results.slice(0, 3));
        };
        setLoading(null);
      }, 40),
    );
  };

  const skipReplay = useCallback(() => {
    const view = replayView.current;
    if (view) view.skip();
    else setScreen("results");
  }, []);

  const leaveRace = (to: Screen) => {
    unpause();
    setRace(null);
    setScreen(to);
  };

  // pauza podczas wyścigu
  useEffect(() => {
    if (screen !== "race") return;
    const off = input.onMenu((a) => {
      if (a === "pause" || a === "escape") setPause(!pausedRef.current);
    });
    const blur = () => setPause(true);
    window.addEventListener("blur", blur);
    window.addEventListener("gamepaddisconnected", blur);
    return () => {
      off();
      window.removeEventListener("blur", blur);
      window.removeEventListener("gamepaddisconnected", blur);
    };
  }, [screen, setPause]);

  const patchSettings = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  const patchSel = (patch: Partial<Selection>) => setSel((s) => ({ ...s, ...patch }));
  const previewTeam = (teamId: string) =>
    setSel((s) => ({
      ...s,
      teamId,
      driverId: driverById(s.driverId).teamId === teamId ? s.driverId : DRIVERS.find((d) => d.teamId === teamId)!.id,
    }));

  return (
    <main className="relative h-full w-full overflow-hidden text-white">
      <div ref={host} className="absolute inset-0" />

      {screen === "title" && <TitleScreen onPlay={() => setScreen("car")} settings={settings} onSettings={patchSettings}
        preview={preview} onDemo={() => setScreen("demo")} />}
      {screen === "demo" && <DemoControls preview={preview} setPreview={setPreview} onClose={() => setScreen("title")} />}
      {screen === "car" && (
        <CarSelect
          teamId={sel.teamId}
          onPreview={previewTeam}
          onPick={(id) => {
            previewTeam(id);
            setScreen("driver");
          }}
          onBack={() => setScreen("title")}
        />
      )}
      {screen === "driver" && (
        <DriverSelect
          teamId={sel.teamId}
          driverId={sel.driverId}
          onPreview={(driverId) => patchSel({ driverId })}
          onPick={(driverId) => {
            patchSel({ driverId });
            setScreen("track");
          }}
          onBack={() => setScreen("car")}
        />
      )}
      {screen === "track" && (
        <TrackSelect
          sel={sel}
          records={records}
          onChange={patchSel}
          onStart={(trackId) => {
            const next = { ...sel, trackId };
            setSel(next);
            startRace(next);
          }}
          onBack={() => setScreen("driver")}
        />
      )}

      {screen === "race" && race && <Hud race={race} track={trackById(sel.trackId)} onPause={() => setPause(true)} />}
      {screen === "race" && paused && (
        <PauseMenu
          settings={settings}
          onSettings={patchSettings}
          onResume={() => setPause(false)}
          onRestart={() => startRace(sel)}
          onTracks={() => leaveRace("track")}
          onMenu={() => leaveRace("title")}
        />
      )}
      {screen === "replay" && caption && <ReplayBar caption={caption} onSkip={skipReplay} />}
      {screen === "results" && (
        <Results
          results={results}
          track={trackById(sel.trackId)}
          newRecord={newRecord}
          onReplay={replay && replay.clips.length > 1 ? startReplay : undefined}
          onAgain={() => startRace(sel)}
          onTracks={() => setScreen("track")}
          onMenu={() => setScreen("title")}
        />
      )}

      {(loading || screen === "loading") && (
        <div className="absolute inset-0 z-30 isolate flex flex-col items-center justify-center gap-4 bg-[#0b1020] p-6 text-center">
          {loading && <img src={trackArt(trackById(sel.trackId))} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover blur-[5px] opacity-40" />}
          <div className="text-4xl font-display font-black italic uppercase text-white">{loading || "MINI GP"}</div>
          <div className="kerb-stripe h-2 w-60 -skew-x-12 animate-pulse" />
          <div className="text-lg uppercase tracking-[0.2em] text-white/90">{error ?? "Wczytywanie..."}</div>
        </div>
      )}
    </main>
  );
}
