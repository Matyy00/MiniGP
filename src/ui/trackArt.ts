import { TRACK_POINTS } from "../game/data/trackPoints";
import { TRACKS, type TrackDef } from "../game/data/tracks";

const posters = import.meta.glob<string>("../assets/gp*.webp", { eager: true, import: "default" });

const cache = new Map<string, string>();

/**
 * Plakat toru. Starsze tory mają ręcznie robione grafiki (gp1..gp10.webp),
 * nowsze dostają plakat rysowany z motywu toru: niebo, słońce, wzgórza i linia toru.
 */
export function trackArt(track: TrackDef) {
  const poster = posters[`../assets/gp${TRACKS.indexOf(track) + 1}.webp`];
  if (poster) return poster;
  const cached = cache.get(track.id);
  if (cached) return cached;
  const url = drawPoster(track);
  cache.set(track.id, url);
  return url;
}

function drawPoster(track: TrackDef) {
  const W = 640;
  const H = 900;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const { theme: th } = track;

  // niebo
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, th.sky[0]);
  sky.addColorStop(0.55, th.sky[1]);
  sky.addColorStop(1, th.sky[2]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // słońce / księżyc
  const [sx, sy, sz] = th.sunDir;
  const sunX = W * (0.5 + Math.atan2(sx, Math.max(0.001, sz)) * 0.32);
  const sunY = H * (0.44 - sy * 0.2);
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 210);
  glow.addColorStop(0, th.sunColor);
  glow.addColorStop(0.22, `${th.sunColor}aa`);
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.beginPath();
  ctx.arc(sunX, sunY, th.night ? 24 : 34, 0, Math.PI * 2);
  ctx.fillStyle = th.night ? "#e9edff" : th.sunColor;
  ctx.fill();

  // gwiazdy
  if (th.night) {
    for (let i = 0; i < 180; i++) {
      const r = Math.random();
      ctx.fillStyle = `rgba(255,255,255,${0.18 + r * 0.7})`;
      const size = r > 0.9 ? 2.2 : 1.1;
      ctx.fillRect((i * 97.13) % W, (i * 53.7) % (H * 0.62), size, size);
    }
  }

  // wzgórza / wydmy
  const horizon = H * 0.6;
  const fog = th.fog[0];
  const layers = th.backdrop.kind === "city" ? 3 : 4;
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1);
    const base = horizon + t * 66 - 26;
    const amp = th.backdrop.height * (0.9 + t * 0.8) * 1.35;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, base);
    for (let x = 0; x <= W; x += 8) {
      const wave =
        Math.sin(x * 0.006 + l * 2.1) * 0.55 +
        Math.sin(x * 0.017 + l * 1.3) * 0.28 +
        Math.sin(x * 0.041 + l * 0.7) * 0.17;
      ctx.lineTo(x, base - wave * amp * 0.36);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = mixColor(fog, th.backdrop.color, 0.25 + t * 0.55);
    ctx.globalAlpha = 0.55 + t * 0.4;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ziemia
  const ground = ctx.createLinearGradient(0, horizon + 40, 0, H);
  ground.addColorStop(0, mixColor(fog, th.grass[0], 0.5));
  ground.addColorStop(1, th.grass[1]);
  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.moveTo(0, horizon + 52);
  ctx.lineTo(W, horizon + 44);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // linia toru
  const flat = TRACK_POINTS[track.id];
  if (flat) {
    const pts: [number, number][] = [];
    for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    const size = Math.min(W * 0.82, H * 0.5);
    const scale = size / Math.max(maxX - minX, maxZ - minZ);
    const ox = W / 2 - ((minX + maxX) / 2) * scale;
    const oy = H * 0.66 - ((minZ + maxZ) / 2) * scale;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    ctx.translate(-(minX + maxX) / 2, -(minZ + maxZ) / 2);
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(4,8,18,0.55)";
    ctx.lineWidth = 5.4 / scale;
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = 2.6 / scale;
    ctx.stroke();
    ctx.restore();
  }

  // winieta i podpis
  const vignette = ctx.createRadialGradient(W / 2, H * 0.5, H * 0.22, W / 2, H * 0.5, H * 0.78);
  vignette.addColorStop(0, "transparent");
  vignette.addColorStop(1, "rgba(3,6,14,0.72)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  return canvas.toDataURL("image/jpeg", 0.86);
}

function mixColor(a: string, b: string, t: number) {
  const pa = parse(a);
  const pb = parse(b);
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function parse(color: string): [number, number, number] {
  const hex = color.replace("#", "");
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}
