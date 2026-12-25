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
  const bd = th.backdrop;
  const fog = th.fog[0];
  const horizon = H * 0.585;
  const rnd = seeded(hash(track.id + track.name));
  const mix = (a: string, b: string, t: number) => mixColor(a, b, t);
  /** kolor + alfa (mixColor zwraca rgb(), więc nie doklejamy hex-alpha) */
  const alpha = (color: string, a: number) => {
    const digits = color.startsWith("#") ? parse(color) : color.replace(/[^\d,.]/g, "").split(",").map(Number);
    return `rgba(${digits[0] | 0},${digits[1] | 0},${digits[2] | 0},${Math.max(0, Math.min(1, a))})`;
  };
  const layerColor = (t: number) => mix(mix(fog, bd.color, 0.55 + t * 0.4), fog, 0.55 - t * 0.5);

  // ---------------- niebo
  const sky = ctx.createLinearGradient(0, 0, 0, horizon + 140);
  sky.addColorStop(0, th.sky[0]);
  sky.addColorStop(0.52, th.sky[1]);
  sky.addColorStop(0.88, th.sky[2]);
  sky.addColorStop(1, mix(th.sky[2], th.sunColor, th.night ? 0.12 : 0.35));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // gwiazdy
  if (th.night) {
    for (let i = 0; i < 260; i++) {
      const r = rnd();
      ctx.fillStyle = `rgba(255,255,255,${0.14 + r * 0.7})`;
      const size = r > 0.94 ? 2.3 : 1.1;
      ctx.fillRect(rnd() * W, rnd() * (horizon - 40), size, size);
    }
  }

  // ---------------- słońce / księżyc
  const [sx, sy, sz] = th.sunDir;
  const sunX = Math.min(W * 0.85, Math.max(W * 0.15, W * (0.5 + Math.atan2(sx, Math.max(0.001, sz)) * 0.3)));
  const sunY = horizon - 30 - Math.max(0, sy) * horizon * 0.72;
  const haloR = th.night ? 170 : 320;
  const halo = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, haloR);
  halo.addColorStop(0, th.sunColor);
  halo.addColorStop(0.12, alpha(th.sunColor, 0.72));
  halo.addColorStop(0.4, alpha(th.sunColor, 0.26));
  halo.addColorStop(1, "transparent");
  ctx.globalAlpha = th.night ? 0.75 : 0.95;
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - haloR, sunY - haloR, haloR * 2, haloR * 2);
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(sunX, sunY, th.night ? 20 : 30, 0, Math.PI * 2);
  ctx.fillStyle = th.night ? "#f2f5ff" : mix(th.sunColor, "#ffffff", 0.35);
  ctx.fill();

  // ---------------- chmury (miękkie, spłaszczone kłęby)
  const softBlob = (x: number, y: number, r: number, color: string, a: number, squash: number) => {
    for (let i = 4; i >= 0; i--) {
      const rr = r * (1 + i * 0.34);
      const g3 = ctx.createRadialGradient(x, y, 0, x, y, rr);
      g3.addColorStop(0, alpha(color, a * (i === 0 ? 1 : 0.22)));
      g3.addColorStop(1, alpha(color, 0));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, squash);
      ctx.translate(-x, -y);
      ctx.fillStyle = g3;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      ctx.restore();
    }
  };
  if (!th.night && th.clouds > 0.15) {
    const clouds = Math.round(3 + th.clouds * 5);
    const cloudCol = mix(mix(th.sky[1], "#ffffff", 0.6), th.sunColor, 0.18);
    for (let c = 0; c < clouds; c++) {
      const by = horizon * (0.16 + rnd() * 0.6);
      const bx = rnd() * W;
      const w = 70 + rnd() * 110;
      const puffs = 7 + Math.round(rnd() * 4);
      for (let k = 0; k < puffs; k++) {
        const t = k / (puffs - 1);
        const cx2 = bx + (t - 0.5) * w * 2.1;
        const cy2 = by + Math.sin(t * 3.1 + c) * 9 + (rnd() - 0.5) * 8;
        const r = w * (0.24 + Math.sin(t * Math.PI) * 0.3) * (0.8 + rnd() * 0.4);
        softBlob(cx2, cy2, r, cloudCol, 0.5, 0.52);
      }
    }
  }

  // ---------------- poświata miasta / pustynnych reflektorów przy horyzoncie
  const glowTint = th.night ? "#ff9a3c" : "#ffd9a0";
  const horizonGlow = ctx.createLinearGradient(0, horizon - 110, 0, horizon + 40);
  horizonGlow.addColorStop(0, "transparent");
  horizonGlow.addColorStop(1, alpha(glowTint, th.night ? 0.35 : 0.19));
  ctx.fillStyle = horizonGlow;
  ctx.fillRect(0, horizon - 110, W, 150);

  // ---------------- miasto
  if (bd.kind === "city") {
    for (let k = 0; k < 30; k++) {
      const w = 16 + rnd() * 32;
      const h = 40 + rnd() * rnd() * 215;
      const x = rnd() * (W + 40) - 20;
      const base = horizon + 26;
      ctx.fillStyle = mix(th.night ? "#0a0a1e" : fog, bd.color, 0.55);
      ctx.fillRect(x, base - h, w, h);
      if (th.night) {
        for (let row = 0; row < Math.floor(h / 12); row++)
          for (let col = 0; col < Math.floor(w / 10); col++) {
            if (rnd() < 0.55) continue;
            ctx.fillStyle = `rgba(${(210 + rnd() * 45) | 0},${(185 + rnd() * 55) | 0},255,${0.3 + rnd() * 0.55})`;
            ctx.fillRect(x + 2 + col * 10, base - h + 4 + row * 12, 4, 5);
          }
      }
    }
  }

  // ---------------- charakterystyczny element krajobrazu
  if (bd.feature === "fuji") {
    const px = W * 0.66;
    const base = horizon + 40;
    const peak = horizon - 210;
    const half = 260;
    ctx.beginPath();
    ctx.moveTo(px - half, base);
    ctx.quadraticCurveTo(px - half * 0.3, base - (base - peak) * 0.78, px, peak);
    ctx.quadraticCurveTo(px + half * 0.3, base - (base - peak) * 0.78, px + half, base);
    ctx.closePath();
    ctx.fillStyle = mix(mix(fog, bd.color, 0.75), "#2b3d63", 0.35);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(px - half, peak + 86);
    ctx.lineTo(px - half * 0.22, peak + 34);
    ctx.lineTo(px - half * 0.04, peak + 70);
    ctx.lineTo(px + half * 0.16, peak + 30);
    ctx.lineTo(px + half * 0.4, peak + 78);
    ctx.lineTo(px + half, peak + 54);
    ctx.lineTo(px + half, peak - 60);
    ctx.lineTo(px - half, peak - 60);
    ctx.closePath();
    ctx.fillStyle = "#f7fbff";
    ctx.globalAlpha = 0.94;
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 0.55;
    for (const [ox2, oy2, r] of [[-120, 74, 54], [120, 50, 44]] as [number, number, number][]) {
      const cl = ctx.createRadialGradient(px + ox2, peak + oy2, 4, px + ox2, peak + oy2, r * 2.2);
      cl.addColorStop(0, "#ffffffcc");
      cl.addColorStop(1, "transparent");
      ctx.fillStyle = cl;
      ctx.fillRect(px + ox2 - r * 2.2, peak + oy2 - r * 2.2, r * 4.4, r * 4.4);
    }
    ctx.globalAlpha = 1;
  }

  if (bd.feature === "alps" || bd.feature === "karst") {
    const layers = 3;
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1);
      const base = horizon + 26 - t * 16;
      const amp = (bd.feature === "alps" ? 210 : 118) * (1 - t * 0.3);
      ctx.beginPath();
      ctx.moveTo(-10, H);
      ctx.lineTo(-10, base);
      if (bd.feature === "alps") {
        const step = 54;
        for (let x = -10; x <= W + 10; x += step) {
          const n = Math.abs(Math.sin(x * 0.0125 + l * 2.3) * 0.62 + Math.sin(x * 0.031 + l * 1.7) * 0.38);
          ctx.lineTo(x, base - n * amp - 14 - l * 6);
        }
      } else {
        const step = 118;
        for (let x = -10; x <= W + 10; x += step) {
          const n = 0.55 + Math.sin(x * 0.008 + l * 2.1) * 0.28 + Math.sin(x * 0.02 + l) * 0.17;
          ctx.quadraticCurveTo(x + step * 0.5, base - n * amp, x + step, base - n * amp * 0.45);
        }
      }
      ctx.lineTo(W + 10, H);
      ctx.closePath();
      ctx.fillStyle = layerColor(t);
      ctx.globalAlpha = 0.62 + t * 0.34;
      ctx.fill();
      ctx.globalAlpha = 1;

      // śnieżne czapy (alpy) albo mgła między warstwami (kras)
      if (bd.feature === "alps" && t < 0.9) {
        for (let k = 0; k < 12; k++) {
          const x = rnd() * W;
          const y = base - amp * (0.45 + rnd() * 0.5) - 14;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 11 + rnd() * 10, y + 20);
          ctx.lineTo(x - 11 - rnd() * 10, y + 20);
          ctx.closePath();
          ctx.fillStyle = "rgba(248,252,255,0.88)";
          ctx.fill();
        }
      }
      if (bd.feature === "karst") {
        const mist = ctx.createLinearGradient(0, base - 30, 0, base + 46);
        mist.addColorStop(0, "transparent");
        mist.addColorStop(1, alpha(fog, 0.6));
        ctx.fillStyle = mist;
        ctx.fillRect(0, base - 30, W, 76);
      }
    }
    // pagoda wśród krasowych wzgórz
    if (bd.feature === "karst") {
      const px = W * 0.235;
      const base = horizon + 34;
      const ink = mix(layerColor(0.9), "#101d18", 0.45);
      ctx.fillStyle = ink;
      for (let k = 0; k < 4; k++) {
        const w = 30 - k * 5;
        const y = base - k * 26 - 26;
        ctx.beginPath();
        ctx.moveTo(px - w, y);
        ctx.quadraticCurveTo(px - w * 0.2, y - 16, px, y - 12);
        ctx.quadraticCurveTo(px + w * 0.2, y - 16, px + w, y);
        ctx.lineTo(px + w * 0.62, y + 8);
        ctx.lineTo(px - w * 0.62, y + 8);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillRect(px - 2, base - 130, 4, 30);
    }
  }

  if (bd.feature === "mesa") {
    for (let layer = 0; layer < 2; layer++) {
      const back = layer === 0;
      const n = back ? 6 : 4;
      for (let k = 0; k < n; k++) {
        const w = (back ? 160 : 120) + rnd() * 120;
        const h = (back ? 62 : 92) + rnd() * (back ? 70 : 80);
        const x = rnd() * (W + 120) - 60;
        const base = horizon + 8 + (back ? 0 : 30);
        const body = back
          ? mix(mix(fog, "#8a5f34", 0.42), fog, 0.35)
          : mix(mix(fog, "#9a6a3c", 0.72), "#2f1a09", 0.12);
        // stroma podstawa + płaski szczyt
        ctx.beginPath();
        ctx.moveTo(x, base);
        ctx.lineTo(x + w * 0.18, base - h);
        ctx.lineTo(x + w * 0.82, base - h);
        ctx.lineTo(x + w, base);
        ctx.closePath();
        ctx.fillStyle = body;
        ctx.fill();
        // piargi u podstawy (szersze, jaśniejsze)
        ctx.beginPath();
        ctx.moveTo(x - w * 0.12, base);
        ctx.lineTo(x + w * 0.16, base - h * 0.34);
        ctx.lineTo(x + w * 0.84, base - h * 0.34);
        ctx.lineTo(x + w * 1.12, base);
        ctx.closePath();
        ctx.fillStyle = alpha(mix(body, "#d8b184", 0.35), back ? 0.5 : 0.72);
        ctx.fill();
        // zacieniona ściana
        ctx.beginPath();
        ctx.moveTo(x + w * 0.62, base - h);
        ctx.lineTo(x + w * 0.82, base - h);
        ctx.lineTo(x + w, base);
        ctx.lineTo(x + w * 0.78, base);
        ctx.closePath();
        ctx.fillStyle = alpha("#2a1707", back ? 0.16 : 0.3);
        ctx.fill();
        // rozświetlona krawędź szczytu
        ctx.beginPath();
        ctx.moveTo(x + w * 0.18, base - h);
        ctx.lineTo(x + w * 0.82, base - h);
        ctx.lineTo(x + w * 0.81, base - h + 5);
        ctx.lineTo(x + w * 0.19, base - h + 5);
        ctx.closePath();
        ctx.fillStyle = alpha(mix(th.sunColor, "#ffffff", 0.45), back ? 0.2 : 0.34);
        ctx.fill();
      }
    }
    for (let k = 0; k < 28; k++) {
      const y = horizon + 34 + rnd() * 120;
      const x = rnd() * W;
      ctx.fillStyle = alpha(mix("#4a5f33", "#101a0c", 0.4), 0.45);
      ctx.beginPath();
      ctx.ellipse(x, y, 3 + rnd() * 8, 2 + rnd() * 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------------- wydmy / wzgórza
  const layers = bd.kind === "city" ? 2 : bd.kind === "dunes" ? 3 : 4;
  for (let l = 0; l < layers; l++) {
    const t = l / Math.max(1, layers - 1);
    const base = horizon + 18 + t * 74;
    const amp = bd.height * (0.7 + t * 0.95) * 1.25;
    ctx.beginPath();
    ctx.moveTo(-10, H);
    ctx.lineTo(-10, base);
    for (let x = -10; x <= W + 10; x += 8) {
      const wave =
        Math.sin(x * 0.0058 + l * 2.2) * 0.58 +
        Math.sin(x * 0.016 + l * 1.35) * 0.26 +
        Math.sin(x * 0.043 + l * 0.8) * 0.16;
      ctx.lineTo(x, base - wave * amp * 0.45);
    }
    ctx.lineTo(W + 10, H);
    ctx.closePath();
    ctx.fillStyle = layerColor(t * 0.8);
    ctx.globalAlpha = 0.72 + t * 0.28;
    ctx.fill();
    ctx.globalAlpha = 1;
    // rozświetlona krawędź wydmy
    if (bd.kind === "dunes" && l > 0) {
      ctx.strokeStyle = alpha(mix(th.sunColor, "#ffffff", 0.3), 0.33);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // ---------------- ziemia
  const ground = ctx.createLinearGradient(0, horizon + 40, 0, H);
  ground.addColorStop(0, mix(fog, th.grass[0], 0.46));
  ground.addColorStop(0.5, mix(th.grass[0], "#8a8560", 0.2));
  ground.addColorStop(1, mix(th.grass[1], "#060d09", 0.5));
  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.moveTo(-10, horizon + 58);
  ctx.lineTo(W + 10, horizon + 46);
  ctx.lineTo(W + 10, H);
  ctx.lineTo(-10, H);
  ctx.closePath();
  ctx.fill();

  // drobna faktura trawy / piasku
  for (let k = 0; k < 220; k++) {
    const y = horizon + 60 + rnd() * (H - horizon);
    const len = 12 + rnd() * 46;
    const x = rnd() * W;
    ctx.strokeStyle = alpha(rnd() > 0.5 ? th.grass[1] : mix(th.grass[0], "#ffffff", 0.25), 0.11 + rnd() * 0.16);
    ctx.lineWidth = 1 + rnd();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len * 0.35, y - 2 - rnd() * 3);
    ctx.stroke();
  }

  // ---------------- palmy / las przy horyzoncie
  if (bd.feature === "palms" || bd.feature === "forest") {
    const ink = mix(th.grass[1], "#08150f", 0.7);
    const count = bd.feature === "palms" ? 9 : 30;
    for (let k = 0; k < count; k++) {
      const x = (k + 0.35 + rnd() * 0.6) * (W / (count + 0.4)) - 14;
      const base = horizon + 44 + rnd() * 26;
      const s = (bd.feature === "palms" ? 0.42 : 0.3) * (0.75 + rnd() * 0.7);
      ctx.save();
      ctx.translate(x, base);
      ctx.scale(s, s);
      ctx.fillStyle = ink;
      if (bd.feature === "palms") {
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.quadraticCurveTo(6, -80, 2, -150);
        ctx.lineTo(12, -150);
        ctx.quadraticCurveTo(14, -78, 5, 0);
        ctx.closePath();
        ctx.fill();
        for (let f = 0; f < 7; f++) {
          const a = -Math.PI / 2 + (f - 3) * 0.4;
          ctx.save();
          ctx.translate(7, -150);
          ctx.rotate(a);
          ctx.beginPath();
          ctx.moveTo(0, -9);
          ctx.quadraticCurveTo(70, -22, 138, 26);
          ctx.quadraticCurveTo(74, 2, 0, 9);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -170);
        ctx.lineTo(52, 0);
        ctx.lineTo(-52, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ---------------- linia toru (ostatnia warstwa)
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
    const size = Math.min(W * 0.8, H * 0.46);
    const scale = size / Math.max(maxX - minX, maxZ - minZ);
    const ox = W / 2 - ((minX + maxX) / 2) * scale;
    const oy = H * 0.7 - ((minZ + maxZ) / 2) * scale;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    ctx.translate(-(minX + maxX) / 2, -(minZ + maxZ) / 2);
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(3,7,16,0.68)";
    ctx.lineWidth = 6.6 / scale;
    ctx.stroke();
    ctx.shadowColor = "rgba(160,210,255,0.9)";
    ctx.shadowBlur = 14 / scale;
    ctx.strokeStyle = "rgba(255,255,255,0.96)";
    ctx.lineWidth = 2.7 / scale;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // ---------------- winieta
  const vignette = ctx.createRadialGradient(W / 2, H * 0.52, H * 0.24, W / 2, H * 0.52, H * 0.82);
  vignette.addColorStop(0, "transparent");
  vignette.addColorStop(1, "rgba(3,6,14,0.76)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  return canvas.toDataURL("image/jpeg", 0.9);
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2147480000;
}

/** Prosty deterministyczny generator (plakat musi być identyczny przy każdym renderze). */
function seeded(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function mixColor(a: string, b: string, t: number) {
  const pa = parse(a);
  const pb = parse(b);
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function parse(color: string): [number, number, number] {
  if (color.startsWith("rgb")) {
    const parts = color.replace(/[^\d.,]/g, " ").trim().split(/[\s,]+/).map(Number);
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  }
  const hex = color.replace("#", "");
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}
