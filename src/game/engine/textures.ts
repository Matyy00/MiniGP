import * as THREE from "three";
import { mulberry32 } from "../core/math";
import type { Team } from "../data/teams";
import type { Driver } from "../data/drivers";

export const FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';

const cache = new Map<string, THREE.CanvasTexture>();

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function makeTexture(key: string, w: number, h: number, draw: Draw, repeat = false, srgb = true) {
  const found = cache.get(key);
  if (found) return found;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

export function lum(hex: string) {
  const c = new THREE.Color(hex);
  return c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
}
export const contrast = (bg: string) => (lum(bg) > 0.35 ? "#14161b" : "#ffffff");

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export function asphaltTexture(base: string) {
  return makeTexture(`asphalt-${base}`, 1024, 2048, (g, w, h) => {
    const rnd = mulberry32(7);
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#eff1f5";
    for (const x of [18, w - 39]) g.fillRect(x, 0, 21, h);
    const image = g.getImageData(0, 0, w, h);
    const pixels = image.data;
    // Fine aggregate, with intermittent fine longitudinal rubber streaks.
    const stripes = Array.from({ length: w }, () => rnd() * 6 - 3);
    for (let i = 0; i < pixels.length; i += 4) {
      const grain = (rnd() + rnd() - 1) * 30 + stripes[(i / 4) % w];
      const delta = pixels[i] > 220 && rnd() > 0.97 ? -95 : grain;
      pixels[i] += delta;
      pixels[i + 1] += delta;
      pixels[i + 2] += delta;
    }
    g.putImageData(image, 0, 0);
    for (let k = 0; k < 40; k++) {
      const x = w * (0.08 + rnd() * 0.7);
      const y = rnd() * h;
      const rubber = g.createLinearGradient(0, y - 580, 0, y + 580);
      rubber.addColorStop(0, "#05091d00");
      rubber.addColorStop(0.5, "#05091321");
      rubber.addColorStop(1, "#05091d00");
      g.fillStyle = rubber;
      const width = 3 + rnd() * 25;
      for (const off of [0, 120]) g.fillRect(x + off, Math.max(0, y - 580), width, 1160);
    }
  }, true);
}

export function detailTexture() {
  return makeTexture("detail", 256, 256, (g, w, h) => {
    const rnd = mulberry32(11);
    g.fillStyle = "#e8e8e8";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const v = Math.floor(200 + rnd() * 55);
      g.fillStyle = `rgb(${v},${v},${v})`;
      const x = rnd() * w;
      const y = rnd() * h;
      g.fillRect(x, y, 2, 2 + rnd() * 5);
    }
  }, true);
}

export function checkerTexture() {
  return makeTexture("checker", 256, 32, (g, w, h) => {
    const s = 16;
    for (let x = 0; x < w / s; x++)
      for (let y = 0; y < h / s; y++) {
        g.fillStyle = (x + y) % 2 ? "#111318" : "#f6f7f9";
        g.fillRect(x * s, y * s, s, s);
      }
  }, true);
}

export const AD_COUNT = 10;
const ADS: [string, string, string][] = [
  ["MINI GP", "#e10600", "#ffffff"],
  ["GRIDGRIP", "#ffd400", "#111111"],
  ["TURBO COLA", "#c4002f", "#ffffff"],
  ["LEAF", "#00875a", "#ffffff"],
  ["MIRROR", "#0b3b24", "#e9c56b"],
  ["AETHER", "#f4f5f7", "#14161b"],
  ["LIGHTSPEED", "#ffcc00", "#d40511"],
  ["FUSE", "#ffffff", "#2563eb"],
  ["ORBIT", "#001e2b", "#00d7c3"],
  ["KESTO", "#1c2659", "#ffcc00"],
];

export function adTexture() {
  return makeTexture("ads", 1024, 128 * AD_COUNT, (g, w) => {
    ADS.forEach(([text, bg, fg], i) => {
      const y = i * 128;
      g.fillStyle = bg;
      g.fillRect(0, y, w, 128);
      g.fillStyle = fg;
      g.globalAlpha = 0.18;
      for (let k = 0; k < 6; k++) {
        g.beginPath();
        g.moveTo(40 + k * 26, y + 128);
        g.lineTo(100 + k * 26, y);
        g.lineTo(112 + k * 26, y);
        g.lineTo(52 + k * 26, y + 128);
        g.fill();
      }
      g.globalAlpha = 1;
      g.font = `italic 900 92px ${FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, w / 2 + 60, y + 68, w - 260);
    });
  });
}

export function crowdTexture(colors: string[]) {
  return makeTexture(`crowd-${colors.join("")}`, 512, 256, (g, w, h) => {
    const rnd = mulberry32(5);
    g.fillStyle = "#3a3f4b";
    g.fillRect(0, 0, w, h);
    const rows = 9;
    for (let r = 0; r < rows; r++) {
      const y = 12 + (r * h) / rows;
      g.fillStyle = "#676d7a";
      g.fillRect(0, y + 16, w, 7);
      for (let x = 6; x < w; x += 11 + rnd() * 3) {
        g.fillStyle = colors[Math.floor(rnd() * colors.length)];
        roundRect(g, x - 5, y + 3, 10, 14, 4);
        g.fill();
        g.fillStyle = rnd() > 0.3 ? "#f1c9a5" : "#8d5b3f";
        g.beginPath();
        g.arc(x, y - 1 + rnd() * 3, 4.4, 0, Math.PI * 2);
        g.fill();
      }
    }
  }, true);
}

export function windowTexture(kind: "day" | "night" | "glass") {
  const map = makeTexture(`win-${kind}`, 128, 256, (g, w, h) => {
    const rnd = mulberry32(21);
    g.fillStyle = kind === "night" ? "#4a4668" : kind === "glass" ? "#9fc4e8" : "#f4f1ea";
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 4; x++) {
        const px = 6 + x * 31;
        const py = 6 + y * 31;
        if (kind === "glass") {
          g.fillStyle = rnd() > 0.5 ? "#4d7fb5" : "#5f92c4";
          g.fillRect(px - 5, py, 30, 27);
        } else {
          g.fillStyle = kind === "night" ? "#17152b" : "#47617f";
          g.fillRect(px + 2, py + 3, 17, 21);
          if (kind === "day") {
            g.fillStyle = rnd() > 0.5 ? "#5b9a78" : "#c9694e";
            g.fillRect(px - 3, py + 3, 4, 21);
            g.fillRect(px + 20, py + 3, 4, 21);
            g.fillStyle = "#cfc9bc";
            g.fillRect(px - 2, py + 25, 26, 3);
          }
        }
      }
  }, true);
  const emissive =
    kind === "day"
      ? null
      : makeTexture(`winE-${kind}`, 128, 256, (g, w, h) => {
          const rnd = mulberry32(33);
          g.fillStyle = "#000";
          g.fillRect(0, 0, w, h);
          const cols = ["#ffd58a", "#ff5fc8", "#55e6ff", "#ffe9b8", "#ffd58a"];
          for (let y = 0; y < 8; y++)
            for (let x = 0; x < 4; x++) {
              if (rnd() > (kind === "night" ? 0.55 : 0.35)) continue;
              g.fillStyle = cols[Math.floor(rnd() * cols.length)];
              g.fillRect(8 + x * 31, 9 + y * 31, 17, 21);
            }
        }, true);
  return { map, emissive };
}

export function softDotTexture() {
  return makeTexture("dot", 64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.45, "rgba(255,255,255,0.75)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }, false, false);
}

export function blobShadowTexture() {
  return makeTexture("blob", 128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    gr.addColorStop(0, "rgba(0,0,0,0.62)");
    gr.addColorStop(0.6, "rgba(0,0,0,0.38)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  });
}

export function carShadowTexture() {
  return makeTexture("car-contact", 256, 384, (g, w, h) => {
    const shadow = (x: number, z: number, a: number, b: number, alpha: number) => {
      g.save();
      g.translate(w / 2 + x * w / 4.6, h / 2 + z * h / 6.9);
      g.scale(a * w / 4.6, b * h / 6.9);
      const fill = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      fill.addColorStop(0, `rgba(0,2,12,${alpha})`);
      fill.addColorStop(0.38, `rgba(0,1,10,${alpha * 0.86})`);
      fill.addColorStop(1, "rgba(0,1,10,0)");
      g.fillStyle = fill;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    };
    shadow(0, 0, 2.1, 3.25, 0.81);
    shadow(0, -0.2, 1.3, 2.4, 0.84);
    shadow(0, 2.32, 1.65, 0.76, 0.66);
    for (const x of [-1.04, 1.04]) for (const z of [1.42, -1.28]) {
      shadow(x, z, 0.75, 0.98, 0.61);
      shadow(x, z, 0.46, 0.51, 0.99);
    }
  });
}

export function kerbTexture() {
  return makeTexture("kerb-detail", 128, 128, (g, w, h) => {
    const rnd = mulberry32(247);
    const paint = g.createLinearGradient(0, 0, w, 0);
    paint.addColorStop(0, "#aeb3c6");
    paint.addColorStop(0.18, "#f4f6ff");
    paint.addColorStop(0.85, "#fff");
    paint.addColorStop(1, "#b2b6c7");
    g.fillStyle = paint;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#070e2b55";
    g.fillRect(0, 0, w, 1);
    g.fillStyle = "#242b3b21";
    for (let i = 0; i < 360; i++) g.fillRect(rnd() * w, rnd() * h, rnd() * 2, rnd() * 3);
  });
}

export function itemBoxTexture() {
  return makeTexture("itembox", 128, 128, (g) => {
    const gr = g.createLinearGradient(0, 0, 128, 128);
    gr.addColorStop(0, "#ff3d81");
    gr.addColorStop(0.35, "#ffb02e");
    gr.addColorStop(0.65, "#35e0a1");
    gr.addColorStop(1, "#3d8bff");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "rgba(255,255,255,0.95)";
    g.lineWidth = 10;
    g.strokeRect(5, 5, 118, 118);
    g.font = `italic 900 100px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 12;
    g.strokeStyle = "#1a1c3a";
    g.strokeText("?", 62, 70);
    g.fillStyle = "#ffffff";
    g.fillText("?", 62, 70);
  });
}

export function chevronTexture() {
  return makeTexture("chevron", 128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = "rgba(0,210,255,0.28)";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#eaffff";
    g.lineWidth = 20;
    g.lineJoin = "miter";
    g.beginPath();
    g.moveTo(8, 100);
    g.lineTo(64, 38);
    g.lineTo(120, 100);
    g.stroke();
  }, true);
}

export function fenceTexture() {
  return makeTexture("fence", 64, 64, (g) => {
    g.clearRect(0, 0, 64, 64);
    g.strokeStyle = "rgba(205,215,230,0.95)";
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(64, 64);
    g.moveTo(64, 0);
    g.lineTo(0, 64);
    g.stroke();
    g.fillStyle = "rgba(180,190,205,1)";
    g.fillRect(0, 0, 64, 3);
  }, true);
}

export function bannerTexture(key: string, text: string, bg: string, fg: string, w = 1024, h = 128) {
  return makeTexture(`banner-${key}`, w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#e10600";
    for (let x = 0; x < w; x += 48) g.fillRect(x, h - 12, 24, 12);
    g.fillStyle = "#ffffff";
    for (let x = 24; x < w; x += 48) g.fillRect(x, h - 12, 24, 12);
    g.fillStyle = fg;
    g.font = `italic 900 ${Math.floor(h * 0.68)}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, w / 2, h * 0.46, w - 40);
  });
}

// ---------------------------------------------------------------- malowania

export type LiveryPart = "nose" | "cover" | "pod";
/** Fragmenty atlasu (u) używane przez poszczególne bryły karoserii. */
export const LIVERY_REGIONS: Record<LiveryPart, [number, number]> = {
  nose: [0, 0.5],
  cover: [0.5, 0.25],
  pod: [0.75, 0.25],
};

export function liveryTexture(team: Team) {
  return makeTexture(`livery-${team.id}`, 1024, 1024, (g, W, H) => {
    const { primary: P, secondary: S, accent: A, accent2: A2 } = team;
    (Object.keys(LIVERY_REGIONS) as LiveryPart[]).forEach((part) => {
      const [r0, rw] = LIVERY_REGIONS[part];
      g.save();
      g.beginPath();
      g.rect(r0 * W, 0, rw * W, H);
      g.clip();
      // wielokąt w przestrzeni (u wokół przekroju, v od tyłu do przodu)
      const poly = (pts: [number, number][], color: string) => {
        for (const shift of [-1, 0, 1]) {
          g.fillStyle = color;
          g.beginPath();
          pts.forEach(([u, v], i) => {
            const x = (r0 + (u + shift) * rw) * W;
            const y = (1 - v) * H;
            if (i) g.lineTo(x, y);
            else g.moveTo(x, y);
          });
          g.closePath();
          g.fill();
        }
      };
      const rect = (u0: number, u1: number, v0: number, v1: number, c: string) =>
        poly([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], c);
      /** To samo na obu bokach (u=0 prawy, u=0.5 lewy; dodatnie = w górę). */
      const sides = (pts: [number, number][], c: string) => {
        poly(pts, c);
        poly(pts.map(([u, v]) => [0.5 - u, v] as [number, number]), c);
      };

      rect(0, 1, 0, 1, P);

      if (team.livery === "split") {
        if (part === "nose") {
          sides([[-0.12, 0], [0.12, 0], [-0.02, 0.55], [-0.12, 0.7]], S);
          sides([[0.12, 0], [0.145, 0], [0.012, 0.56], [-0.1, 0.74], [-0.12, 0.72], [-0.005, 0.54]], A);
          rect(0.205, 0.295, 0.0, 0.5, S);
          rect(0, 1, 0.955, 1, S);
        } else if (part === "cover") {
          rect(0, 1, 0, 1, S);
          rect(0.19, 0.31, 0, 1, P);
          sides([[0.05, 0], [0.14, 0], [0.02, 1], [-0.07, 1]], P);
          sides([[0.14, 0], [0.165, 0], [0.045, 1], [0.02, 1]], A);
        } else {
          sides([[-0.2, 0], [0.04, 0], [-0.08, 1], [-0.2, 1]], S);
          sides([[0.04, 0], [0.07, 0], [-0.05, 1], [-0.08, 1]], A);
        }
      } else if (team.livery === "arrow") {
        if (part === "nose") {
          sides([[-0.2, 0], [0.08, 0], [-0.1, 0.8], [-0.2, 0.8]], S);
          sides([[0.095, 0], [0.12, 0], [-0.065, 0.82], [-0.09, 0.82]], A);
          poly([[0.19, 0.6], [0.25, 0.7], [0.31, 0.6], [0.31, 0.66], [0.25, 0.76], [0.19, 0.66]], A2);
          rect(0.21, 0.29, 0.0, 0.45, S);
          rect(0, 1, 0.95, 1, A);
        } else if (part === "cover") {
          rect(0, 1, 0, 1, S);
          sides([[0.02, 0], [0.04, 0], [0.16, 1], [0.14, 1]], A);
          sides([[0.075, 0], [0.085, 0], [0.205, 1], [0.195, 1]], A);
          rect(0.23, 0.27, 0, 1, P);
        } else {
          sides([[-0.2, 0], [0.2, 0], [0.2, 0.62], [-0.2, 0.3]], S);
          sides([[-0.2, 0.3], [0.2, 0.62], [0.2, 0.68], [-0.2, 0.36]], A);
        }
      } else if (team.livery === "swoosh") {
        if (part === "nose") {
          sides([[-0.14, 0.95], [-0.12, 0.6], [0.02, 0.3], [0.16, 0.0], [0.04, 0.0], [-0.06, 0.3], [-0.16, 0.6]], A);
          sides([[-0.05, 0.62], [0.07, 0.3], [0.2, 0.02], [0.17, 0.0], [0.04, 0.3], [-0.08, 0.62]], A2);
          rect(0.17, 0.33, 0.93, 1, A2);
          rect(0.23, 0.27, 0.55, 0.93, A);
        } else if (part === "cover") {
          sides([[-0.1, 1], [0.02, 0.6], [0.2, 0.1], [0.2, 0.55], [0.08, 0.9], [0.04, 1]], A);
          sides([[0.04, 1], [0.08, 0.9], [0.2, 0.55], [0.2, 0.68], [0.11, 1]], A2);
          sides([[-0.2, 0], [-0.04, 0], [-0.2, 0.7]], S);
        } else {
          sides([[-0.2, 0], [0.12, 0], [-0.04, 0.5], [-0.12, 1], [-0.2, 1]], S);
          sides([[0.12, 0], [0.19, 0], [0.02, 0.5], [-0.06, 1], [-0.12, 1], [-0.04, 0.5]], A);
        }
      } else if (team.livery === "stripe") {
        if (part === "nose") {
          rect(0.215, 0.285, 0, 1, A);
          rect(0.19, 0.205, 0, 1, A2);
          rect(0.295, 0.31, 0, 1, A2);
          sides([[0.0, 0], [0.028, 0], [-0.05, 0.98], [-0.075, 0.98]], A);
          sides([[-0.2, 0], [-0.04, 0], [-0.12, 0.7], [-0.2, 0.7]], S);
        } else if (part === "cover") {
          rect(0.21, 0.29, 0, 1, A);
          sides([[-0.2, 0], [0.04, 0], [-0.06, 1], [-0.2, 1]], S);
          sides([[0.04, 0], [0.065, 0], [-0.035, 1], [-0.06, 1]], A);
        } else {
          sides([[-0.2, 0], [-0.03, 0], [-0.03, 1], [-0.2, 1]], S);
          sides([[-0.03, 0], [0.01, 0], [0.01, 1], [-0.03, 1]], A);
        }
      } else {
        // halves: asymetryczne malowanie (prawa strona jasna)
        rect(-0.25, 0.25, 0, 1, S);
        rect(0.232, 0.268, 0, 1, A);
        if (part === "pod") sides([[-0.04, 0], [-0.02, 0], [-0.02, 1], [-0.04, 1]], A);
      }
      // spód: włókno węglowe
      rect(0.635, 0.865, 0, 1, "#17181d");
      g.restore();
    });
  });
}

/** Regiony atlasu naklejek [x, y, w, h] w pikselach 1024x512. */
export const DECALS = {
  nose: [0, 0, 256, 384],
  side: [256, 0, 768, 128],
  number: [256, 128, 192, 160],
  wing: [448, 128, 512, 96],
  rear: [256, 324, 768, 144],
} as const;

export function decalTexture(team: Team, driver: Driver) {
  return makeTexture(`decal-${team.id}-${driver.id}`, 1024, 512, (g) => {
    g.textAlign = "center";
    g.textBaseline = "middle";
    // panel na nosie
    const panelBg = lum(team.primary) > 0.45 ? "#15171c" : "#f7f8fa";
    g.fillStyle = team.accent2 === panelBg ? team.accent : team.accent2;
    g.beginPath();
    g.moveTo(24, 12);
    g.lineTo(232, 12);
    g.lineTo(212, 290);
    g.quadraticCurveTo(128, 390, 44, 290);
    g.closePath();
    g.fill();
    g.fillStyle = panelBg;
    g.beginPath();
    g.moveTo(40, 26);
    g.lineTo(216, 26);
    g.lineTo(198, 282);
    g.quadraticCurveTo(128, 362, 58, 282);
    g.closePath();
    g.fill();
    const ink = contrast(panelBg);
    g.fillStyle = ink;
    g.strokeStyle = ink;
    g.lineWidth = 5;
    g.beginPath();
    g.ellipse(128, 74, 34, 24, 0, 0, Math.PI * 2);
    g.stroke();
    g.font = `italic 900 34px ${FONT}`;
    g.fillText(team.name.charAt(0), 128, 76);
    g.font = `800 italic 36px ${FONT}`;
    g.fillText(team.sponsor, 128, 128, 150);
    g.font = `italic 900 150px ${FONT}`;
    g.fillText(String(driver.num), 124, 222, 150);
    // napis boczny
    g.font = `italic 900 104px ${FONT}`;
    g.lineWidth = 12;
    g.strokeStyle = "rgba(0,0,0,0.35)";
    g.strokeText(team.name.toUpperCase(), 640, 68, 740);
    g.fillStyle = contrast(team.primary);
    g.fillText(team.name.toUpperCase(), 640, 68, 740);
    // numer na endplate
    g.font = `italic 900 142px ${FONT}`;
    g.lineWidth = 14;
    g.strokeStyle = "#14161b";
    g.strokeText(String(driver.num), 352, 212, 170);
    g.fillStyle = "#ffffff";
    g.fillText(String(driver.num), 352, 212, 170);
    // sponsor na skrzydle
    g.font = `italic 900 82px ${FONT}`;
    g.fillStyle = "#ffffff";
    g.fillText(team.sponsor, 704, 178, 490);
    // The wing is seen head-on by the chase camera.
    g.fillStyle = "#0a1020";
    g.fillRect(256, 324, 768, 144);
    g.save();
    g.transform(1, 0, -0.28, 1, 110, 0);
    for (const x of [302, 927]) {
      g.fillStyle = team.primary;
      g.fillRect(x, 338, 30, 116);
      g.fillStyle = team.accent;
      g.fillRect(x + 40, 338, 15, 116);
    }
    g.restore();
    g.font = 'italic 900 121px "Exo 2", sans-serif';
    g.fillStyle = "#f8fbff";
    g.fillText(team.name.toUpperCase(), 640, 392, 495);
  });
}

export function visorTexture() {
  return makeTexture("visor-reflections", 256, 128, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#081124");
    sky.addColorStop(0.28, "#294474");
    sky.addColorStop(0.57, "#132755");
    sky.addColorStop(0.59, "#030819");
    sky.addColorStop(1, "#17203f");
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    const highlight = g.createLinearGradient(0, 0, w, 30);
    highlight.addColorStop(0.08, "#050a1cb0");
    highlight.addColorStop(0.52, "#060f3538");
    highlight.addColorStop(0.69, "#0283ecb3");
    highlight.addColorStop(0.705, "#71dcffe0");
    highlight.addColorStop(0.73, "#168af895");
    highlight.addColorStop(0.91, "#000823d6");
    g.fillStyle = highlight;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#060c1d";
    g.lineWidth = 11;
    g.strokeRect(0, 0, w, h);
  });
}

export function helmetTexture(driver: Driver, sponsor: string) {
  return makeTexture(`helmet-${driver.id}-${sponsor}`, 512, 256, (g, w, h) => {
    const { base, stripe, accent, pattern } = driver.helmet;
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    const wrap = (fn: (ox: number) => void) => [-w, 0, w].forEach(fn);
    if (pattern === "stripes") {
      g.fillStyle = stripe;
      g.fillRect(100, 0, 56, 80);
      g.fillRect(356, 0, 56, 180);
      g.fillStyle = accent;
      g.fillRect(92, 0, 8, 80);
      g.fillRect(156, 0, 8, 80);
      g.fillRect(0, 162, w, 16);
    } else if (pattern === "waves") {
      for (const [color, y0, th] of [[stripe, 40, 30], [accent, 78, 9], [stripe, 165, 26]] as const) {
        g.fillStyle = color;
        g.beginPath();
        for (let x = 0; x <= w; x += 8) g.lineTo(x, y0 + Math.sin((x / w) * Math.PI * 8) * 13);
        for (let x = w; x >= 0; x -= 8) g.lineTo(x, y0 + th + Math.sin((x / w) * Math.PI * 8 + 0.7) * 13);
        g.fill();
      }
    } else if (pattern === "flames") {
      g.fillStyle = stripe;
      g.fillRect(0, 0, w, 44);
      wrap((ox) => {
        for (const side of [256, 0]) {
          const dir = side === 256 ? 1 : -1;
          g.fillStyle = stripe;
          g.beginPath();
          const x = side + ox;
          g.moveTo(x + 130 * dir, 40);
          g.quadraticCurveTo(x + 50 * dir, 80, x - 60 * dir, 70);
          g.quadraticCurveTo(x + 10 * dir, 110, x + 40 * dir, 112);
          g.quadraticCurveTo(x, 145, x - 40 * dir, 160);
          g.quadraticCurveTo(x + 80 * dir, 175, x + 130 * dir, 140);
          g.fill();
        }
      });
      g.fillStyle = accent;
      g.fillRect(0, 180, w, 14);
    } else if (pattern === "star") {
      g.fillStyle = stripe;
      g.fillRect(0, 0, w, 52);
      g.fillRect(0, 168, w, 30);
      const star = (cx: number, cy: number, r: number) => {
        g.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
          const rr = i % 2 ? r * 0.45 : r;
          g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        g.fill();
      };
      g.fillStyle = accent;
      [0, 256, 512, 384].forEach((x) => star(x, 100, 34));
      star(128, 30, 22);
    } else if (pattern === "rings") {
      g.fillStyle = accent;
      g.fillRect(0, 0, w, 34);
      g.fillStyle = stripe;
      g.fillRect(0, 34, w, 34);
      g.fillRect(0, 158, w, 20);
      g.fillStyle = accent;
      g.fillRect(0, 178, w, 12);
    } else {
      g.fillStyle = stripe;
      g.beginPath();
      g.moveTo(128, 0);
      g.lineTo(384, 0);
      g.lineTo(420, 256);
      g.lineTo(200, 256);
      g.fill();
      g.strokeStyle = accent;
      g.lineWidth = 16;
      g.beginPath();
      g.moveTo(128, 0);
      g.lineTo(200, 256);
      g.moveTo(384, 0);
      g.lineTo(420, 256);
      g.stroke();
    }
    g.fillStyle = "rgba(0,0,0,0.25)";
    g.fillRect(0, 205, w, 51);
    // sponsor na czole
    g.fillStyle = "#ffffff";
    g.fillRect(84, 76, 88, 22);
    g.fillStyle = "#15171c";
    g.font = `900 20px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(sponsor, 128, 88, 82);
    // numer po bokach
    g.font = `italic 900 54px ${FONT}`;
    g.lineWidth = 8;
    g.strokeStyle = "#111";
    g.fillStyle = "#fff";
    for (const x of [0, 256, 512]) {
      g.strokeText(String(driver.num), x, 134);
      g.fillText(String(driver.num), x, 134);
    }
    g.fillStyle = accent;
    g.fillRect(0, 184, w, 6);
    g.fillStyle = "#111827";
    g.fillRect(0, 191, w, 12);
    for (let i = -1; i <= 1; i++) {
      roundRect(g, 377 + i * 19, 161, 14, 7, 3);
      g.fill();
    }
    g.font = `italic 900 62px ${FONT}`;
    g.lineWidth = 9;
    g.strokeText(String(driver.num), 384, 98, 92);
    g.fillStyle = "#fff";
    g.fillText(String(driver.num), 384, 98, 92);
  });
}
