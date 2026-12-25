import { useRef } from "react";
import { TEAMS, teamById } from "../game/data/teams";
import { Header, NavButton, SidePanel, SelectionActions } from "./common";
import { useMenuNav } from "./useMenuNav";

export function CarSelect({
  teamId, onPreview, onPick, onBack,
}: {
  teamId: string;
  onPreview: (id: string) => void;
  onPick: (id: string) => void;
  onBack: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { onBack });
  const team = teamById(teamId);
  const stats = ["Prędkość", "Przyspieszenie", "Sterowność", "Waga"];
  const barColor = ["nox", "obsidian", "grove", "forge"].includes(team.id) ? team.accent2 : team.primary;
  return (
    <div ref={ref} className="absolute inset-0">
      <SidePanel>
        <Header step={0} title="Wybierz bolid" />
        <div className="garage-choices team-grid scroll-thin">
          {TEAMS.map((t, i) => (
            <NavButton key={t.id} className="garage-option team-btn" style={{ animationDelay: `${i * 18}ms` }}
              autoFocusNav={t.id === teamId} aria-pressed={t.id === teamId}
              onFocus={() => onPreview(t.id)} onClick={() => onPick(t.id)}>
              <i style={{ background: `linear-gradient(100deg,${t.primary} 54%,${t.secondary} 55% 73%,${t.accent} 74% 84%,transparent 85%)` }} />
              <span><b>{t.name}</b><small>{t.car}</small></span>
            </NavButton>
          ))}
        </div>
        <div className="garage-summary">
          <div className="garage-id"><strong>{team.name}</strong><small>{team.tagline}</small></div>
          <div className="car-specs">
            {Object.values(team.stats).map((value, i) => (
              <div className="car-spec" key={stats[i]}>
                <span>{stats[i]}</span>
                <div aria-label={`${value}/5`}>{[1, 2, 3, 4, 5].map(k => <i key={k} style={{ backgroundColor: k <= value ? barColor : undefined }} />)}</div>
              </div>
            ))}
          </div>
        </div>
        <SelectionActions back={onBack} next={() => onPick(teamId)} />
      </SidePanel>
    </div>
  );
}
