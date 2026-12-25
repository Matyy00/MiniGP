export type LiveryStyle = "split" | "arrow" | "swoosh" | "stripe" | "halves";

export interface CarStats {
  speed: number;
  accel: number;
  handling: number;
  weight: number;
}

export interface Team {
  id: string;
  name: string;
  car: string;
  tagline: string;
  sponsor: string;
  primary: string;
  secondary: string;
  accent: string;
  accent2: string;
  wheelStripe: string;
  livery: LiveryStyle;
  stats: CarStats;
}

/** Fictional constructors. The palette and performance of each slot stay intact. */
export const TEAMS: Team[] = [
  {
    id: "solaris", name: "Solaris", car: "Flare S9", tagline: "Solarna rakieta", sponsor: "FUSE",
    primary: "#ff8000", secondary: "#1b1c21", accent: "#27c4ff", accent2: "#ffffff", wheelStripe: "#ff9d2e",
    livery: "split", stats: { speed: 5, accel: 3, handling: 4, weight: 3 },
  },
  {
    id: "flux", name: "Aether", car: "Ion FX", tagline: "Srebrna precyzja", sponsor: "ORBIT",
    primary: "#aeb4bd", secondary: "#15171c", accent: "#00d7c3", accent2: "#ffa51f", wheelStripe: "#bfe6ff",
    livery: "arrow", stats: { speed: 4, accel: 4, handling: 3, weight: 4 },
  },
  {
    id: "nox", name: "Noxwave", car: "Nightjar", tagline: "Mistrz zakrętów", sponsor: "KESTO",
    primary: "#1c2659", secondary: "#0e1230", accent: "#e8101c", accent2: "#ffcc00", wheelStripe: "#ffcc00",
    livery: "swoosh", stats: { speed: 4, accel: 3, handling: 5, weight: 2 },
  },
  {
    id: "ignis", name: "Ignis", car: "Veloce V7", tagline: "Dzika prędkość", sponsor: "ARCLITE",
    primary: "#e30613", secondary: "#8e0008", accent: "#ffffff", accent2: "#ffe100", wheelStripe: "#ff3b30",
    livery: "stripe", stats: { speed: 5, accel: 4, handling: 2, weight: 3 },
  },
  {
    id: "onda", name: "Onda", car: "Tide XT", tagline: "Klasyka padoku", sponsor: "SPLASH",
    primary: "#1a5fe0", secondary: "#061640", accent: "#ffffff", accent2: "#58d0ff", wheelStripe: "#58d0ff",
    livery: "swoosh", stats: { speed: 3, accel: 4, handling: 4, weight: 3 },
  },
  {
    id: "kestrel", name: "Kestrel", car: "Aero K2", tagline: "Lekki jak piórko", sponsor: "NIMBO",
    primary: "#f2f5fc", secondary: "#2846d1", accent: "#e8101c", accent2: "#2846d1", wheelStripe: "#ffffff",
    livery: "arrow", stats: { speed: 3, accel: 5, handling: 4, weight: 2 },
  },
  {
    id: "grove", name: "Verdant", car: "Viper GT", tagline: "Zielona błyskawica", sponsor: "LEAF",
    primary: "#00695c", secondary: "#023c35", accent: "#cfe000", accent2: "#ffffff", wheelStripe: "#cfe000",
    livery: "stripe", stats: { speed: 4, accel: 3, handling: 3, weight: 4 },
  },
  {
    id: "arctic", name: "Polar Arc", car: "Frost P4", tagline: "Twardy zawodnik", sponsor: "FROST",
    primary: "#eeeff2", secondary: "#1a1b20", accent: "#e4002b", accent2: "#1a1b20", wheelStripe: "#eeeff2",
    livery: "split", stats: { speed: 3, accel: 4, handling: 3, weight: 5 },
  },
  {
    id: "forge", name: "Forge", car: "Titan X", tagline: "Pancerna maszyna", sponsor: "ALLOY",
    primary: "#8b9097", secondary: "#121316", accent: "#f50537", accent2: "#ffffff", wheelStripe: "#f50537",
    livery: "split", stats: { speed: 4, accel: 2, handling: 4, weight: 5 },
  },
  {
    id: "prism", name: "Prism", car: "Nova Z", tagline: "Zwinna strzała", sponsor: "GLINT",
    primary: "#0a83ff", secondary: "#0b1c48", accent: "#ff5fb8", accent2: "#ffffff", wheelStripe: "#ff5fb8",
    livery: "stripe", stats: { speed: 3, accel: 5, handling: 5, weight: 1 },
  },
  {
    id: "obsidian", name: "Obsidian", car: "Onyx X9", tagline: "Czarny diament", sponsor: "MIRROR",
    primary: "#17181d", secondary: "#f0f1f5", accent: "#d4af62", accent2: "#d4af62", wheelStripe: "#d4af62",
    livery: "halves", stats: { speed: 4, accel: 3, handling: 2, weight: 5 },
  },
];

export const teamById = (id: string) => TEAMS.find((t) => t.id === id) ?? TEAMS[0];
