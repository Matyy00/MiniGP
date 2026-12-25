export type TreeKind = "oak" | "tall" | "pine" | "sakura" | "palm" | "bush" | "tuft" | "cypress";
export type LandmarkType =
  | "ferris" | "bull" | "sphere" | "casino" | "arch" | "footbridge" | "sign" | "turbines"
  | "lighthouse" | "yas" | "yachts" | "banking" | "flags" | "torii" | "balloon"
  | "solar" | "pagoda" | "tower"
  | "windmill" | "chalet" | "church" | "greatwall" | "christ" | "fort" | "derrick" | "lantern";

export interface Theme {
  sky: [string, string, string];
  sunColor: string;
  sunDir: [number, number, number];
  sunIntensity: number;
  hemi: [string, string, number];
  fog: [string, number, number];
  grass: [string, string];
  verge: "grass" | "paved" | "sand";
  road: string;
  kerb: [string, string];
  barrier: "white" | "armco" | "tecpro" | "neon";
  gravel: boolean;
  trees: { kinds: TreeKind[]; density: number; near: number };
  foliage: string[];
  buildings?: "monaco" | "favela" | "vegas" | "modern" | "village";
  backdrop: {
    kind: "hills" | "mountains" | "city" | "dunes";
    color: string;
    height: number;
    snow?: boolean;
    /** charakterystyczny element horyzontu — ma dawać klimat jak na plakacie toru */
    feature?: "alps" | "fuji" | "karst" | "mesa" | "palms" | "forest";
  };
  night: boolean;
  clouds: number;
  hills: number;
  saturation: number;
  crowd: string[];
}

export interface Landmark {
  type: LandmarkType;
  at: number;
  side: 1 | -1;
  dist: number;
}

export interface TrackDef {
  id: string;
  name: string;
  circuit: string;
  difficulty: 1 | 2 | 3;
  description: string;
  halfWidth: number;
  runoff: number;
  theme: Theme;
  elevation: [number, number][];
  bridge?: { at: number; height: number };
  /** dodatkowy, wyniesiony wiadukt (np. druga nitka skrzyżowania) */
  crossover?: { at: number; height: number };
  tunnel?: [number, number];
  water?: [number, number][][];
  items: number[];
  boosts: number[];
  grandstands: [number, 1 | -1][];
  landmarks: Landmark[];
  /** kultowe zakręty: nazwa + pozycja na okrążeniu (0..1) — tablice przy torze i spis w menu */
  signature?: { at: number; name: string }[];
  /** feta po przekroczeniu mety przez lidera: fajerwerki albo szał trybun */
  celebration?: "fireworks" | "crowd";
}

const CROWD = ["#ff4d4d", "#ffd23f", "#3fa7ff", "#ffffff", "#41d97b", "#ff8a1f", "#b86bff", "#222831"];

const base: Theme = {
  sky: ["#2f7fe0", "#74bdf5", "#d8f0ff"],
  sunColor: "#fff1d6",
  sunDir: [0.45, 0.75, 0.35],
  sunIntensity: 2.6,
  hemi: ["#cfe8ff", "#5d7a48", 1.35],
  fog: ["#bfe0fb", 180, 950],
  grass: ["#73af46", "#619841"],
  verge: "grass",
  road: "#494e59",
  kerb: ["#e3141f", "#f7f7f7"],
  barrier: "white",
  gravel: true,
  trees: { kinds: ["oak", "oak", "tall", "bush"], density: 1, near: 0.55 },
  foliage: ["#3f9b2f", "#57b83a", "#2f8434", "#6cc43b"],
  backdrop: { kind: "hills", color: "#4f8f6a", height: 60 },
  night: false,
  clouds: 0.45,
  hills: 7,
  saturation: 1.14,
  crowd: CROWD,
};

const theme = (o: Partial<Theme>): Theme => {
  const result = { ...base, ...o };
  if (!result.night) {
    const [x, y, z] = result.sunDir;
    result.sunDir = [x, Math.min(y, Math.hypot(x, z) * 0.55), z];
  }
  return result;
};

export const TRACKS: TrackDef[] = [
  {
    id: "italy", name: "Crown Park GP", circuit: "Parkowe szykany", difficulty: 1,
    signature: [{ at: 0.845, name: "Parabolica" }, { at: 0.648, name: "Ascari" }, { at: 0.114, name: "Curva Grande" }, { at: 0.442, name: "Lesmo" }],
    description: "Świątynia prędkości w królewskim parku. Długie proste i podstępne szykany.",
    halfWidth: 8.5, runoff: 6,
    theme: theme({
      sunDir: [0.55, 0.62, 0.2], sunColor: "#ffe7bd",
      trees: { kinds: ["oak", "tall", "tall", "oak", "bush", "cypress"], density: 1.25, near: 0.8 },
      crowd: ["#e3141f", "#e3141f", "#e3141f", "#ffffff", "#1f9d55", "#ffd23f"],
      backdrop: { kind: "hills", color: "#4f8f6a", height: 60, feature: "forest" },
    }),
    elevation: [[0, 0], [0.3, 1.5], [0.6, -1.5], [0.85, 0]],
    items: [0.19, 0.44, 0.68, 0.87], boosts: [0.06, 0.77],
    grandstands: [[0.015, -1], [0.95, -1], [0.04, 1], [0.34, -1], [0.9, -1]],
    landmarks: [
      { type: "banking", at: 0.56, side: -1, dist: 34 },
      { type: "flags", at: 0.0, side: 1, dist: 8 },
      { type: "arch", at: 0.07, side: 1, dist: 0 },
      { type: "church", at: 0.79, side: -1, dist: 74 },
    ],
  },
  {
    id: "monaco", name: "Azure Bay GP", circuit: "Port i tunel", difficulty: 3,
    signature: [{ at: 0.059, name: "Sainte Dévote" }, { at: 0.26, name: "Loews" }, { at: 0.613, name: "Tabac" }, { at: 0.87, name: "Rascasse" }],
    description: "Wąskie uliczki, tunel, port pełen jachtów. Tu liczy się precyzja.",
    halfWidth: 7, runoff: 2.2,
    theme: theme({
      sky: ["#1f78e6", "#6fc0ff", "#e8f6ff"], fog: ["#cfe9ff", 200, 1000],
      grass: ["#7cba55", "#6dab49"], verge: "paved", barrier: "armco", gravel: false,
      hemi: ["#d9ecff", "#8a8470", 1.4],
      trees: { kinds: ["palm", "palm", "oak", "bush"], density: 0.45, near: 0.3 },
      buildings: "monaco", backdrop: { kind: "mountains", color: "#7a9a82", height: 130, feature: "palms" }, hills: 3,
    }),
    elevation: [[0, 2], [0.07, 3], [0.22, 12], [0.3, 10], [0.36, 6], [0.43, 1], [0.55, 1], [0.7, 1.2], [0.92, 1.5]],
    tunnel: [0.445, 0.565],
    water: [[[0.3, 0.55], [0.47, 0.49], [0.76, 0.43], [1.02, 0.27], [1.14, 0.17], [1.9, 0.17], [1.9, 1.5], [0.3, 1.5], [0.29, 0.97]]],
    items: [0.14, 0.39, 0.66, 0.83], boosts: [0.5],
    grandstands: [[0.015, -1], [0.71, -1], [0.93, 1]],
    landmarks: [
      { type: "casino", at: 0.245, side: -1, dist: 22 },
      { type: "yachts", at: 0.75, side: 1, dist: 30 },
      { type: "yachts", at: 0.66, side: -1, dist: 30 },
      { type: "church", at: 0.46, side: 1, dist: 58 },
    ],
  },
  {
    id: "britain", name: "Cloudfield GP", circuit: "Szybkie łuki", difficulty: 2,
    signature: [{ at: 0.049, name: "Abbey" }, { at: 0.153, name: "The Loop" }, { at: 0.502, name: "Copse" }, { at: 0.62, name: "Becketts" }, { at: 0.917, name: "Club" }],
    description: "Szybkie łuki, zmienne niebo i pełne trybuny kibiców.",
    halfWidth: 8.5, runoff: 6,
    theme: theme({
      sky: ["#4b7fbe", "#94bde0", "#e3ecf3"], clouds: 0.75, sunColor: "#fff4e2", sunIntensity: 2.3,
      fog: ["#c8d9e8", 170, 900], grass: ["#58a843", "#4b9a39"],
      trees: { kinds: ["oak", "oak", "bush"], density: 0.6, near: 0.25 },
      buildings: "village", hills: 5,
      backdrop: { kind: "hills", color: "#5f8f6a", height: 56, feature: "forest" },
    }),
    elevation: [[0, 0], [0.25, 2], [0.5, -1], [0.75, 1.5]],
    items: [0.14, 0.36, 0.63, 0.86], boosts: [0.27, 0.71],
    grandstands: [[0.0, -1], [0.02, 1], [0.12, -1], [0.45, -1], [0.62, -1], [0.93, -1]],
    landmarks: [
      { type: "footbridge", at: 0.3, side: 1, dist: 0 },
      { type: "flags", at: 0.97, side: -1, dist: 6 },
      { type: "balloon", at: 0.5, side: -1, dist: 70 },
      { type: "church", at: 0.63, side: -1, dist: 66 },
    ],
  },
  {
    id: "belgium", name: "Pinecrest GP", circuit: "Leśne podjazdy", difficulty: 2,
    signature: [{ at: 0.068, name: "Eau Rouge" }, { at: 0.132, name: "Les Combes" }, { at: 0.353, name: "Pouhon" }, { at: 0.72, name: "Blanchimont" }, { at: 0.944, name: "Bus Stop" }],
    description: "Stromy podjazd wśród sosen. Za szczytem czeka ostry łuk.",
    halfWidth: 8.5, runoff: 6,
    theme: theme({
      sky: ["#4f7fae", "#98b9d1", "#dbe7ec"], clouds: 0.7, fog: ["#b9ced6", 110, 720],
      sunDir: [-0.45, 0.6, 0.4], sunColor: "#ffecc9",
      grass: ["#4d9636", "#43882f"],
      trees: { kinds: ["pine", "pine", "pine", "oak"], density: 1.9, near: 0.75 },
      foliage: ["#1f5d34", "#2a6e3a", "#347a3c", "#1c5230"],
      backdrop: { kind: "mountains", color: "#41675a", height: 90, feature: "forest" }, hills: 16,
    }),
    // La Source w dół, potem stromy podjazd Eau Rouge / Raidillon aż do Les Combes
    elevation: [[0, 3.2], [0.03, 2.5], [0.05, 2.1], [0.075, 7.6], [0.115, 9.6], [0.2, 13], [0.28, 17], [0.4, 10], [0.55, 1], [0.7, -8], [0.85, -3], [0.95, 1.4]],
    items: [0.2, 0.46, 0.64, 0.82], boosts: [0.17, 0.78],
    grandstands: [[0.0, -1], [0.09, -1], [0.3, -1], [0.95, -1]],
    landmarks: [
      { type: "arch", at: 0.105, side: 1, dist: 0 },
      { type: "balloon", at: 0.25, side: -1, dist: 90 },
      { type: "chalet", at: 0.55, side: -1, dist: 46 },
      { type: "church", at: 0.86, side: 1, dist: 72 },
    ],
  },
  {
    id: "japan", name: "Cherry Blossom GP", circuit: "Kwitnąca ósemka", difficulty: 3,
    signature: [{ at: 0.116, name: "S Curve" }, { at: 0.395, name: "Hairpin" }, { at: 0.463, name: "Spoon" }, { at: 0.634, name: "130R" }, { at: 0.886, name: "Casio" }],
    description: "Słynna ósemka z mostem, kwitnące wiśnie i diabelski młyn.",
    halfWidth: 7.5, runoff: 5,
    theme: theme({
      sky: ["#4a8ee0", "#9fcdf5", "#ffe6ee"], fog: ["#f1dbe6", 170, 900], sunColor: "#fff0e6",
      grass: ["#69b845", "#5aa83b"],
      trees: { kinds: ["sakura", "sakura", "oak", "pine", "bush"], density: 1.05, near: 0.6 },
      backdrop: { kind: "mountains", color: "#6b86a8", height: 120, snow: true, feature: "fuji" },
      buildings: "village",
    }),
    elevation: [[0, 2], [0.15, -1.5], [0.3, 0], [0.41, 2], [0.55, 5], [0.68, 4], [0.8, 2], [0.92, 3]],
    bridge: { at: 0.8024, height: 7.5 },
    // przy ósemce Suzuka to właśnie ten wiadukt prowadzi jedną nitkę nad drugą
    items: [0.17, 0.33, 0.62, 0.9], boosts: [0.75, 0.97],
    grandstands: [[0.0, 1], [0.965, 1], [0.08, -1]],
    landmarks: [
      { type: "ferris", at: 0.985, side: -1, dist: 40 },
      { type: "torii", at: 0.25, side: 1, dist: 0 },
      { type: "lantern", at: 0.08, side: 1, dist: 13 },
      { type: "lantern", at: 0.61, side: -1, dist: 15 },
    ],
  },
  {
    id: "brazil", name: "Sunset Hills GP", circuit: "Złota godzina", difficulty: 2,
    signature: [{ at: 0.085, name: "Senna S" }, { at: 0.536, name: "Ferradura" }, { at: 0.781, name: "Junção" }],
    description: "Kolorowe wzgórza, zachód słońca i kręta sekcja w środku.",
    halfWidth: 7.5, runoff: 5,
    theme: theme({
      sky: ["#3d63b8", "#ff9d6e", "#ffd89a"], sunColor: "#ffc48a", sunDir: [-0.7, 0.42, 0.25], sunIntensity: 2.7,
      hemi: ["#ffd9c2", "#5f6d3f", 1.3], fog: ["#f2b998", 170, 900], clouds: 0.55,
      grass: ["#6fae36", "#629f2f"],
      trees: { kinds: ["palm", "oak", "bush", "oak"], density: 0.7, near: 0.45 },
      buildings: "favela", backdrop: { kind: "mountains", color: "#7b5f86", height: 85, feature: "palms" }, hills: 12,
      crowd: ["#ffdf00", "#009c3b", "#ffdf00", "#002776", "#ffffff", "#009c3b"],
    }),
    elevation: [[0, 4], [0.09, -3], [0.33, -6], [0.45, 2], [0.6, -2], [0.8, -3], [0.9, 3]],
    items: [0.18, 0.4, 0.61, 0.82], boosts: [0.27, 0.93],
    grandstands: [[0.0, -1], [0.96, -1], [0.3, -1], [0.11, -1]],
    landmarks: [
      { type: "balloon", at: 0.2, side: -1, dist: 60 },
      { type: "flags", at: 0.02, side: 1, dist: 6 },
      { type: "christ", at: 0.42, side: -1, dist: 120 },
    ],
    celebration: "crowd",
  },
  {
    id: "austria", name: "Summit Rush GP", circuit: "Górska przełęcz", difficulty: 1,
    signature: [{ at: 0.077, name: "Niki Lauda" }, { at: 0.619, name: "Remus" }, { at: 0.895, name: "Würth" }],
    description: "Krótki, szybki tor wśród gór. Wypatruj ogromnego byka.",
    halfWidth: 8.5, runoff: 6,
    theme: theme({
      sky: ["#1c6ad6", "#62aef0", "#dff3ff"], fog: ["#c3e2fa", 260, 1300], grass: ["#68bd3b", "#58ad31"],
      trees: { kinds: ["pine", "pine", "oak", "bush"], density: 0.8, near: 0.35 },
      foliage: ["#2f7a34", "#3c8d38", "#276d33", "#4a9e36"],
      backdrop: { kind: "mountains", color: "#5f7fa8", height: 230, snow: true, feature: "alps" }, hills: 14, buildings: "village",
      crowd: ["#ff8a1f", "#ff8a1f", "#e3141f", "#ffffff", "#1c2659", "#ffd23f"],
    }),
    elevation: [[0, 0], [0.11, 2], [0.26, 14], [0.37, 12], [0.52, 6], [0.72, 4], [0.9, 0]],
    items: [0.18, 0.44, 0.67, 0.86], boosts: [0.2, 0.55],
    grandstands: [[0.0, -1], [0.96, -1], [0.29, -1], [0.58, -1]],
    landmarks: [
      { type: "bull", at: 0.12, side: 1, dist: 18 },
      { type: "balloon", at: 0.75, side: -1, dist: 80 },
      { type: "chalet", at: 0.34, side: -1, dist: 28 },
      { type: "chalet", at: 0.57, side: 1, dist: 40 },
      { type: "church", at: 0.88, side: -1, dist: 64 },
    ],
  },
  {
    id: "netherlands", name: "Amber Dunes GP", circuit: "Nadmorskie wydmy", difficulty: 2,
    signature: [{ at: 0.095, name: "Tarzan" }, { at: 0.493, name: "Masters" }, { at: 0.849, name: "Arie Luyendyk" }],
    description: "Wydmy nad morzem, pomarańczowe trybuny i wiatraki.",
    halfWidth: 7.5, runoff: 5,
    theme: theme({
      sky: ["#2b7fd6", "#86c3f0", "#eef8ff"], fog: ["#d2e7f5", 180, 1000], clouds: 0.6,
      grass: ["#c9b36a", "#bda65e"], verge: "sand",
      trees: { kinds: ["tuft", "tuft", "tuft", "bush", "oak"], density: 1.6, near: 0.5 },
      foliage: ["#8aa84a", "#6e9a3e", "#a7b85a", "#5c8a36"],
      backdrop: { kind: "dunes", color: "#c7b06d", height: 28 }, hills: 10, buildings: "village",
      crowd: ["#ff7a00", "#ff7a00", "#ff7a00", "#ff9a2e", "#ffffff", "#1b3dff"],
    }),
    elevation: [[0, 0], [0.15, 3], [0.3, -1], [0.45, 5], [0.6, 1], [0.75, 4], [0.9, 0]],
    water: [[[-3, -2], [-0.22, -2], [-0.17, 0.5], [-0.24, 3], [-3, 3]]],
    items: [0.16, 0.37, 0.59, 0.81], boosts: [0.93],
    grandstands: [[0.0, -1], [0.03, 1], [0.3, -1], [0.57, -1], [0.93, -1]],
    landmarks: [
      { type: "turbines", at: 0.45, side: -1, dist: 90 },
      { type: "lighthouse", at: 0.92, side: -1, dist: 45 },
      { type: "flags", at: 0.98, side: 1, dist: 6 },
      { type: "windmill", at: 0.17, side: -1, dist: 52 },
      { type: "windmill", at: 0.68, side: 1, dist: 68 },
    ],
  },
  {
    id: "usa", name: "Neon Strip GP", circuit: "Nocne miasto", difficulty: 2,
    signature: [{ at: 0.411, name: "Sphere Bend" }, { at: 0.62, name: "The Strip" }, { at: 0.96, name: "Turn 17" }],
    description: "Nocny wyścig w świetle neonów, obok gigantycznej świecącej kuli.",
    halfWidth: 8.5, runoff: 3,
    theme: theme({
      sky: ["#05061a", "#1a1248", "#5a2a7a"], sunColor: "#b9c6ff", sunDir: [-0.3, 0.8, -0.4], sunIntensity: 1.5,
      hemi: ["#9fa8ff", "#3a2a4a", 1.5], fog: ["#1d1440", 160, 900],
      grass: ["#2c2c3a", "#272734"], verge: "paved", road: "#424652", kerb: ["#ff1f8f", "#f4f4ff"],
      barrier: "neon", gravel: false,
      trees: { kinds: ["palm"], density: 0.22, near: 0.3 }, foliage: ["#2f7a4a", "#3b8f57"],
      buildings: "vegas", backdrop: { kind: "city", color: "#140f33", height: 110 }, night: true,
      clouds: 0.15, hills: 0, saturation: 1.22,
    }),
    elevation: [[0, 0]],
    items: [0.15, 0.4, 0.6, 0.85], boosts: [0.7, 0.77],
    grandstands: [[0.0, -1], [0.96, -1], [0.55, -1]],
    landmarks: [
      { type: "sphere", at: 0.275, side: -1, dist: 36 },
      { type: "sign", at: 0.74, side: -1, dist: 9 },
    ],
    celebration: "fireworks",
  },
  {
    id: "emirates", name: "Mirage GP", circuit: "Pustynna marina", difficulty: 1,
    signature: [{ at: 0.051, name: "Yas Turn 1" }, { at: 0.49, name: "Marina Chicane" }, { at: 0.945, name: "Turn 20" }],
    description: "Zmierzch nad mariną, hotel mieniący się kolorami i pustynne palmy.",
    halfWidth: 8, runoff: 4,
    theme: theme({
      sky: ["#1b2466", "#8a4fa8", "#ff9f7a"], sunColor: "#ffb38a", sunDir: [-0.75, 0.35, -0.2], sunIntensity: 2.2,
      hemi: ["#c9b3ff", "#8a6b4a", 1.45], fog: ["#9a679d", 170, 950],
      grass: ["#e0b57a", "#d6aa6f"], verge: "paved", barrier: "tecpro", gravel: false,
      trees: { kinds: ["palm", "palm", "bush"], density: 0.45, near: 0.45 }, foliage: ["#2f8a4a", "#48a055"],
      buildings: "modern", backdrop: { kind: "city", color: "#4a2d63", height: 80, feature: "palms" }, hills: 2,
      clouds: 0.3,
    }),
    elevation: [[0, 0]],
    water: [[[0.7, 0.58], [1.9, 0.58], [1.9, 1.2], [1.14, 1.2], [1.12, 0.92], [0.92, 0.83], [0.72, 0.78]]],
    items: [0.15, 0.36, 0.55, 0.82], boosts: [0.3, 0.45],
    grandstands: [[0.0, -1], [0.02, 1], [0.21, -1], [0.51, -1]],
    landmarks: [
      { type: "yas", at: 0.66, side: 1, dist: 0 },
      { type: "yachts", at: 0.72, side: -1, dist: 40 },
      { type: "yachts", at: 0.64, side: -1, dist: 45 },
      { type: "fort", at: 0.31, side: -1, dist: 78 },
    ],
    celebration: "fireworks",
  },
  {
    id: "bahrain", name: "Sakhir Dunes GP", circuit: "Nocna pustynia", difficulty: 2,
    signature: [{ at: 0.105, name: "Turn 1" }, { at: 0.39, name: "Turn 8" }, { at: 0.473, name: "Turn 10" }, { at: 0.732, name: "Turn 13" }],
    description: "Pustynny tor w blasku reflektorów. Długie proste, ostre hamowania i piasek czekający za bandą.",
    halfWidth: 8, runoff: 5.5,
    theme: theme({
      sky: ["#070a22", "#161c4a", "#4a3157"], night: true, clouds: 0.14,
      sunColor: "#c9d8ff", sunDir: [0.42, 0.7, -0.32], sunIntensity: 1.35,
      hemi: ["#93a4dc", "#6a5636", 1.25], fog: ["#241f3c", 150, 820],
      grass: ["#c8a86c", "#bc9a5f"], verge: "sand", road: "#3c4048",
      kerb: ["#e3141f", "#f7f7f7"], barrier: "tecpro", gravel: true,
      trees: { kinds: ["palm", "palm", "tuft", "bush"], density: 0.65, near: 0.5 },
      foliage: ["#3f7a48", "#4f8d52", "#356b40", "#5c9a58"],
      backdrop: { kind: "dunes", color: "#5c4630", height: 26, feature: "palms" }, hills: 7, buildings: "modern",
      crowd: ["#e3141f", "#ffffff", "#0f7a3d", "#111318", "#c8a86c", "#e3141f"],
    }),
    elevation: [[0, 0], [0.18, 1.5], [0.42, -0.8], [0.66, 1.8], [0.86, 0]],
    items: [0.16, 0.38, 0.61, 0.84], boosts: [0.12, 0.72, 0.9],
    grandstands: [[0.005, -1], [0.03, 1], [0.9, -1], [0.46, -1]],
    landmarks: [
      { type: "solar", at: 0.36, side: -1, dist: 78 },
      { type: "flags", at: 0.0, side: 1, dist: 6 },
      { type: "balloon", at: 0.63, side: -1, dist: 70 },
      { type: "fort", at: 0.76, side: -1, dist: 62 },
    ],
    celebration: "fireworks",
  },
  {
    id: "china", name: "Jade Dragon GP", circuit: "Ślimak we mgle", difficulty: 3,
    signature: [{ at: 0.083, name: "Ślimak" }, { at: 0.219, name: "Turn 6" }, { at: 0.809, name: "Turn 14" }],
    description: "Wilgotne powietrze, czerwone pawilony i słynna spirala, która nie wybacza nadmiernej odwagi.",
    halfWidth: 8, runoff: 5,
    theme: theme({
      sky: ["#6d9cbd", "#b9d3de", "#efe9dc"], clouds: 0.8,
      sunColor: "#fff0d8", sunDir: [-0.35, 0.66, 0.32], sunIntensity: 2.05,
      hemi: ["#e8f1f4", "#5e6b50", 1.32], fog: ["#dbe4e4", 120, 720],
      grass: ["#5ba34c", "#4f9540"], road: "#4d5158",
      trees: { kinds: ["oak", "tall", "bush", "sakura"], density: 0.95, near: 0.6 },
      foliage: ["#2f7a3c", "#3d8f45", "#276a36", "#4aa04d"],
      backdrop: { kind: "hills", color: "#6d8578", height: 46, feature: "karst" }, hills: 6, buildings: "village",
      crowd: ["#e6222d", "#ffcf3f", "#e6222d", "#f6f1e6", "#1a1d24"],
    }),
    elevation: [[0, 0.5], [0.12, -1], [0.3, 1.2], [0.55, 0.2], [0.78, 1.6], [0.92, 0.4]],
    items: [0.14, 0.37, 0.58, 0.81], boosts: [0.05, 0.63],
    grandstands: [[0.0, -1], [0.02, 1], [0.11, -1], [0.34, -1], [0.69, 1], [0.93, -1]],
    landmarks: [
      { type: "pagoda", at: 0.44, side: 1, dist: 34 },
      { type: "pagoda", at: 0.66, side: -1, dist: 46 },
      { type: "footbridge", at: 0.24, side: 1, dist: 0 },
      { type: "balloon", at: 0.86, side: -1, dist: 66 },
      { type: "greatwall", at: 0.14, side: -1, dist: 86 },
      { type: "lantern", at: 0.52, side: 1, dist: 14 },
    ],
  },
  {
    id: "cota", name: "Lone Star Hills GP", circuit: "Teksański rollercoaster", difficulty: 2,
    signature: [{ at: 0.061, name: "Big Red" }, { at: 0.413, name: "Turn 11" }, { at: 0.671, name: "Turn 16" }, { at: 0.913, name: "Turn 20" }],
    description: "Podjazd na pierwszą szykanę zapiera dech, a wieża obserwacyjna widać z każdego zakrętu.",
    halfWidth: 8.5, runoff: 6,
    theme: theme({
      sky: ["#2d7fe0", "#8cc6f2", "#f6e8c9"], clouds: 0.52, sunColor: "#fff2cf",
      sunDir: [0.32, 0.82, -0.24], sunIntensity: 2.8,
      hemi: ["#d8ecff", "#8a8a58", 1.3], fog: ["#dce9f2", 210, 1100],
      grass: ["#9aa851", "#89a043"], road: "#4a4e57",
      trees: { kinds: ["oak", "oak", "bush", "tuft"], density: 0.8, near: 0.45 },
      foliage: ["#6f8f36", "#7fa03c", "#5f7d30", "#8fae48"],
      backdrop: { kind: "hills", color: "#8b9468", height: 72, feature: "mesa" }, hills: 9, buildings: "village",
      crowd: ["#d8232a", "#ffffff", "#1b3d8f", "#ffcf3f", "#d8232a", "#0b1220"],
    }),
    elevation: [[0, 0], [0.06, 9.5], [0.17, 11], [0.3, 3], [0.48, -1.5], [0.63, 2.5], [0.82, 1], [0.93, 0.4]],
    items: [0.15, 0.39, 0.62, 0.85], boosts: [0.22, 0.58, 0.95],
    grandstands: [[0.0, -1], [0.025, 1], [0.21, -1], [0.55, -1], [0.9, 1]],
    landmarks: [
      { type: "tower", at: 0.28, side: 1, dist: 44 },
      { type: "flags", at: 0.0, side: -1, dist: 7 },
      { type: "balloon", at: 0.72, side: -1, dist: 78 },
      { type: "arch", at: 0.05, side: 1, dist: 0 },
      { type: "derrick", at: 0.45, side: -1, dist: 52 },
      { type: "derrick", at: 0.85, side: 1, dist: 66 },
    ],
  },
];

export const trackById = (id: string) => TRACKS.find((t) => t.id === id) ?? TRACKS[0];
