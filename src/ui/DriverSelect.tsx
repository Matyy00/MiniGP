import { useRef } from "react";
import { DRIVERS, driverById, PERKS, type Driver } from "../game/data/drivers";
import { teamById } from "../game/data/teams";
import { Header, NavButton, SidePanel, SelectionActions } from "./common";
import { HelmetIcon } from "./graphics";
import { useMenuNav } from "./useMenuNav";

export function DriverSelect({
  teamId, driverId, onPreview, onPick, onBack,
}: {
  teamId: string;
  driverId: string;
  onPreview: (id: string) => void;
  onPick: (id: string) => void;
  onBack: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useMenuNav(ref, { onBack });
  const team = teamById(teamId);
  const driver = driverById(driverId);
  const own = DRIVERS.filter((d) => d.teamId === teamId);
  const others = DRIVERS.filter((d) => d.teamId !== teamId);

  const card = (d: Driver, big: boolean) => (
    <NavButton key={d.id} className={`garage-option ${big ? "team-driver" : "other-driver"}`}
      onFocus={() => onPreview(d.id)} onClick={() => onPick(d.id)}
      autoFocusNav={d.id === driverId} aria-pressed={d.id === driverId} aria-label={`${d.first} ${d.last}`}>
      <HelmetIcon driver={d} />
      <span>{big && <small>{d.first}</small>}<b>{d.last}</b></span>
      <em>{d.num}</em>
    </NavButton>
  );

  return (
    <div ref={ref} className="absolute inset-0">
      <SidePanel>
        <Header step={1} title="Wybierz kierowcę" />
        <div className="garage-choices driver-grid scroll-thin">
          <h2>Kierowcy zespołu {team.name}</h2>
          <div className="team-pair">{own.map(d => card(d, true))}</div>
          <h2>Pozostali kierowcy</h2>
          <div className="roster">{others.map(d => card(d, false))}</div>
        </div>
        <div className="garage-summary driver-data">
          <div className="garage-id"><strong>{driver.first} {driver.last}</strong><small>#{driver.num} &bull; {driver.code}</small></div>
          <div className="driver-perk"><b>{PERKS[driver.perk].name}</b> {PERKS[driver.perk].desc}</div>
        </div>
        <SelectionActions back={onBack} next={() => onPick(driverId)} />
      </SidePanel>
    </div>
  );
}
