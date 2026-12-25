import { useRef } from "react";
import { House, Map, Play, RotateCcw } from "lucide-react";
import { BigButton, Hints } from "./common";
import { ControlsTable } from "./TitleScreen";
import { useMenuNav } from "./useMenuNav";
import type { Settings } from "../App";
import { QUALITY_LABEL, QUALITY_NEXT } from "../game/engine/Engine";

export function PauseMenu({
  settings, onSettings, onResume, onRestart, onTracks, onMenu,
}: {
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  onResume: () => void;
  onRestart: () => void;
  onTracks: () => void;
  onMenu: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { onBack: onResume, escapeBack: false });
  return (
    <div ref={ref} className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="anim-rise flex max-h-full w-full max-w-4xl flex-col gap-6 overflow-y-auto rounded-2xl border border-white/15 bg-[#10162e]/95 p-6 shadow-2xl md:flex-row">
        <div className="flex w-full flex-col gap-2.5 md:w-72">
          <h2 className="text-4xl font-display font-black italic text-white">PAUZA</h2>
          <div className="bg-red-500 mb-2 h-1.5 w-32 -skew-x-12" />
          <BigButton autoFocusNav variant="red" onClick={onResume}><Play fill="currentColor" />Wznów</BigButton>
          <BigButton onClick={onRestart}><RotateCcw />Od nowa</BigButton>
          <BigButton onClick={onTracks}><Map />Zmień tor</BigButton>
          <BigButton onClick={onMenu}><House />Menu główne</BigButton>
          <div className="mt-2 flex flex-col gap-2">
            {(["sound", "music", "rumble"] as const).map((k) => (
              <BigButton key={k} variant="dark" className="!text-lg" onClick={() => onSettings({ [k]: !settings[k] })}>
                {{ sound: "Dźwięk", music: "Muzyka", rumble: "Wibracje" }[k]}:{" "}
                <span className={settings[k] ? "text-emerald-300" : "text-red-400"}>{settings[k] ? "WŁ" : "WYŁ"}</span>
              </BigButton>
            ))}
            <BigButton variant="dark" className="!text-lg" onClick={() => onSettings({ quality: QUALITY_NEXT[settings.quality] })}>
              Grafika: <span className="text-cyan-200">{QUALITY_LABEL[settings.quality]}</span>
            </BigButton>
          </div>
        </div>
        <div className="flex-1">
          <ControlsTable />
          <div className="mt-4">
            <Hints />
          </div>
        </div>
      </div>
    </div>
  );
}
