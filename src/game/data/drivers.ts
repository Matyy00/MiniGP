export type PerkId = "ot" | "drift" | "speed" | "accel" | "grip" | "tough" | "start" | "slip" | "luck";

export const PERKS: Record<PerkId, { name: string; desc: string }> = {
  ot: { name: "Energia", desc: "Zapas OVERTAKE ładuje się szybciej" },
  drift: { name: "Drifter", desc: "OVERTAKE z driftu ładuje się 28% szybciej" },
  speed: { name: "Rakieta", desc: "+2% prędkości maksymalnej" },
  accel: { name: "Sprinter", desc: "Lepsze przyspieszenie" },
  grip: { name: "Chirurg", desc: "Ostrzejsze skręcanie" },
  tough: { name: "Twardziel", desc: "Szybciej wraca po obróceniu" },
  start: { name: "Starter", desc: "Mocniejszy start rakietowy" },
  slip: { name: "Cień", desc: "Silniejszy tunel aerodynamiczny" },
  luck: { name: "Farciarz", desc: "Lepsze przedmioty w skrzynkach" },
};

export type HelmetPattern = "stripes" | "waves" | "flames" | "star" | "rings" | "split";

export interface Driver {
  id: string;
  first: string;
  last: string;
  code: string;
  num: number;
  teamId: string;
  perk: PerkId;
  helmet: { base: string; stripe: string; accent: string; pattern: HelmetPattern };
}

const d = (
  id: string, first: string, last: string, code: string, num: number, teamId: string,
  perk: PerkId, base: string, stripe: string, accent: string, pattern: HelmetPattern,
): Driver => ({ id, first, last, code, num, teamId, perk, helmet: { base, stripe, accent, pattern } });

/** Original Mini GP grid, two drivers per constructor. */
export const DRIVERS: Driver[] = [
  d("blaze", "Juno", "Blaze", "BLZ", 28, "solaris", "drift", "#e6ff2a", "#1b3dff", "#101010", "waves"),
  d("swift", "Remy", "Swift", "SWF", 65, "solaris", "grip", "#1d2c73", "#ff8000", "#a8e8ff", "stripes"),
  d("vale", "Sora", "Vale", "VAL", 92, "flux", "start", "#1c2b57", "#ffffff", "#00d7c3", "split"),
  d("drift", "Vera", "Drift", "DRI", 35, "flux", "accel", "#f6f7fb", "#00c2ff", "#ff2d55", "waves"),
  d("storm", "Dax", "Storm", "STM", 56, "nox", "speed", "#121a45", "#ff7a00", "#ffffff", "flames"),
  d("rook", "Lea", "Rook", "ROK", 24, "nox", "luck", "#ffffff", "#2152ff", "#e8101c", "rings"),
  d("voss", "Kira", "Voss", "VOS", 27, "ignis", "grip", "#e30613", "#ffffff", "#182654", "stripes"),
  d("slate", "Oren", "Slate", "SLT", 62, "ignis", "tough", "#ffe100", "#6b1fd1", "#ff2bd6", "star"),
  d("kade", "Rio", "Kade", "KAD", 19, "onda", "slip", "#eef2ff", "#e8101c", "#1a5fe0", "stripes"),
  d("finch", "Eira", "Finch", "FCH", 72, "onda", "ot", "#e51c1c", "#ffd500", "#111111", "flames"),
  d("pike", "Tessa", "Pike", "PIK", 38, "kestrel", "drift", "#17191f", "#f2f5fc", "#2846d1", "star"),
  d("fen", "Ina", "Fen", "FEN", 86, "kestrel", "accel", "#ffdd00", "#0b4dd8", "#ffffff", "waves"),
  d("moss", "Noa", "Moss", "MSS", 69, "grove", "start", "#0c5ed6", "#ffd400", "#e8101c", "rings"),
  d("lynx", "Tao", "Lynx", "LYN", 32, "grove", "tough", "#121418", "#e8101c", "#ffffff", "stripes"),
  d("quill", "Ezra", "Quill", "QIL", 53, "prism", "ot", "#f6f6f6", "#1542ad", "#e4002b", "split"),
  d("cruz", "Nina", "Cruz", "CRZ", 48, "prism", "luck", "#93d5ff", "#ffffff", "#ffcf33", "star"),
  d("frost", "Rune", "Frost", "FRO", 25, "arctic", "slip", "#ff6fb3", "#141414", "#ffffff", "waves"),
  d("valeen", "Jade", "Valeen", "VLN", 74, "arctic", "accel", "#e4002b", "#ffffff", "#141414", "rings"),
  d("kross", "Ivo", "Kross", "KRO", 36, "forge", "tough", "#16171b", "#ffcc00", "#e8101c", "stripes"),
  d("drake", "Ari", "Drake", "DRK", 98, "forge", "drift", "#ffd800", "#009b3a", "#002776", "flames"),
  d("flint", "Zia", "Flint", "FLN", 51, "obsidian", "tough", "#f3f3f3", "#006847", "#ce1126", "split"),
  d("shade", "Leon", "Shade", "SHD", 79, "obsidian", "ot", "#ffffff", "#58b7ff", "#0a2a66", "waves"),
];

export const driverById = (id: string) => DRIVERS.find((x) => x.id === id) ?? DRIVERS[0];
