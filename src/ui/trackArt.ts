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
  const rnd = seeded(hash(track.id + track.name));

  /**
   * Kafel toru (5 kolumn, ~207×121 px) pokazuje obraz przycięty przez `object-fit: cover`
   * do środkowego pasa plakatu ≈ y 319..581, a nakładka CSS zakrywa wszystko poniżej ~470.
   * Dlatego horyzont i wszystkie obiekty muszą mieścić się w pasie y ≈ 320..480.
   */
  const horizon = Math.round(H * 0.5);
  const mix = (a: string, b: string, t: number) => mixColor(a, b, t);
  const alpha = (color: string, a: number) => {
    const d = color.startsWith("#") ? parse(color) : color.replace(/[^\d.,]/g, " ").trim().split(/[\s,]+/).map(Number);
    return `rgba(${d[0] | 0},${d[1] | 0},${d[2] | 0},${Math.max(0, Math.min(1, a))})`;
  };
  const haze = (t: number) => mix(bd.color, fog, 0.35 + t * 0.55);
  const softBlob = (x: number, y: number, r: number, color: string, a: number, squash: number) => {
    for (let i = 4; i >= 0; i--) {
      const rr = r * (1 + i * 0.34);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rr);
      g.addColorStop(0, alpha(color, a * (i === 0 ? 1 : 0.22)));
      g.addColorStop(1, alpha(color, 0));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, squash);
      ctx.translate(-x, -y);
      ctx.fillStyle = g;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      ctx.restore();
    }
  };

  // ---------------- niebo
  const sky = ctx.createLinearGradient(0, 0, 0, horizon + 150);
  sky.addColorStop(0, th.sky[0]);
  sky.addColorStop(0.46, th.sky[1]);
  sky.addColorStop(0.84, th.sky[2]);
  sky.addColorStop(1, mix(th.sky[2], th.sunColor, th.night ? 0.1 : 0.4));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // gwiazdy
  if (th.night) {
    for (let i = 0; i < 300; i++) {
      const r = rnd();
      const x = rnd() * W;
      const y = rnd() * (horizon - 20);
      ctx.fillStyle = `rgba(255,255,255,${0.12 + r * 0.75})`;
      const size = r > 0.95 ? 2.4 : r > 0.8 ? 1.6 : 1;
      ctx.fillRect(x, y, size, size);
      if (r > 0.97) softBlob(x + 1, y + 1, 7, "#dfe8ff", 0.5, 1);
    }
  }

  // słońce / księżyc + promienie
  const [sx, sy, sz] = th.sunDir;
  const sunX = Math.min(W * 0.84, Math.max(W * 0.16, W * (0.5 + Math.atan2(sx, Math.max(0.001, sz)) * 0.3)));
  const sunY = horizon - 26 - Math.max(0, sy) * 110;
  if (!th.night) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + rnd() * 0.26;
      const len = 240 + rnd() * 460;
      const g = ctx.createLinearGradient(sunX, sunY, sunX + Math.cos(a) * len, sunY + Math.sin(a) * len);
      g.addColorStop(0, alpha(th.sunColor, 0.07));
      g.addColorStop(1, alpha(th.sunColor, 0));
      ctx.strokeStyle = g;
      ctx.lineWidth = 2.5 + rnd() * 12;
      ctx.beginPath();
      ctx.moveTo(sunX, sunY);
      ctx.lineTo(sunX + Math.cos(a) * len, sunY + Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.restore();
  }
  const haloR = th.night ? 180 : 330;
  const halo = ctx.createRadialGradient(sunX, sunY, 5, sunX, sunY, haloR);
  halo.addColorStop(0, alpha(th.sunColor, th.night ? 0.85 : 0.95));
  halo.addColorStop(0.1, alpha(th.sunColor, 0.55));
  halo.addColorStop(0.38, alpha(th.sunColor, 0.16));
  halo.addColorStop(1, alpha(th.sunColor, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - haloR, sunY - haloR, haloR * 2, haloR * 2);
  ctx.beginPath();
  ctx.arc(sunX, sunY, th.night ? 19 : 27, 0, Math.PI * 2);
  ctx.fillStyle = th.night ? "#f3f6ff" : mix(th.sunColor, "#ffffff", 0.4);
  ctx.fill();

  // chmury
  if (!th.night && th.clouds > 0.15) {
    const clouds = Math.round(2 + th.clouds * 4);
    const cloudCol = mix(mix(th.sky[1], "#ffffff", 0.78), th.sunColor, 0.16);
    const shadeCol = mix(th.sky[1], "#5f7a99", 0.5);
    for (let c = 0; c < clouds; c++) {
      const by = horizon * (0.26 + rnd() * 0.34);
      const bx = rnd() * W;
      const w = 48 + rnd() * 78;
      // cień pod chmurą
      for (let k = 0; k < 4; k++) softBlob(bx + (k - 1.5) * w * 0.5, by + w * 0.16, w * 0.34, shadeCol, 0.16, 0.34);
      const puffs = 7;
      for (let k = 0; k < puffs; k++) {
        const t = k / (puffs - 1);
        const cx2 = bx + (t - 0.5) * w * 1.9;
        const cy2 = by + Math.sin(t * 3.1 + c) * 6 + (rnd() - 0.5) * 6;
        softBlob(cx2, cy2, w * (0.16 + Math.sin(t * Math.PI) * 0.26), cloudCol, 0.62, 0.46);
      }
      softBlob(bx + (sunX > bx ? w * 0.62 : -w * 0.62), by - 7, w * 0.26, mix(cloudCol, "#ffffff", 0.6), 0.4, 0.4);
    }
  }

  // poświata przy horyzoncie
  const glowTint = th.night ? "#ff9a3c" : mix(th.sunColor, "#ffcf8a", 0.5);
  const hg = ctx.createLinearGradient(0, horizon - 140, 0, horizon + 40);
  hg.addColorStop(0, alpha(glowTint, 0));
  hg.addColorStop(1, alpha(glowTint, th.night ? 0.34 : 0.22));
  ctx.fillStyle = hg;
  ctx.fillRect(0, horizon - 140, W, 180);

  // ---------------- miasto
  if (bd.kind === "city") {
    for (let k = 0; k < 30; k++) {
      const w = 16 + rnd() * 32;
      const h = 40 + rnd() * rnd() * 200;
      const x = rnd() * (W + 40) - 20;
      const base = horizon + 22;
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

  // ---------------- krajobraz zależny od toru
  // dzielimy na część "za horyzontem" (rysowaną pod ziemią) i "na ziemi" (po niej),
  // żeby jezioro, palmy czy kaktusy nie były przykryte wypełnieniem gruntu
  const far: (() => void)[] = [];
  const near: (() => void)[] = [];

  const ridge = (layers: number, amp0: number, colorAt: (t: number) => string, edge?: string) => {
    for (let l = 0; l < layers; l++) {
      const t = l / Math.max(1, layers - 1);
      const base = horizon + 6 + t * 44;
      const amp = amp0 * (1 + t * 0.5);
      ctx.beginPath();
      ctx.moveTo(-10, H);
      ctx.lineTo(-10, base);
      for (let x = -10; x <= W + 120; x += 104) {
        const n = 0.55 + Math.sin(x * 0.0072 + l * 2.1) * 0.27 + Math.sin(x * 0.019 + l * 1.4) * 0.18;
        ctx.quadraticCurveTo(x + 52, base - n * amp, x + 104, base - n * amp * 0.45);
      }
      ctx.lineTo(W + 130, H);
      ctx.closePath();
      ctx.fillStyle = colorAt(t);
      ctx.fill();
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  };

  const duneRidge = () => {
    for (let l = 0; l < 3; l++) {
      const t = l / 2;
      const base = horizon + 6 + t * 44;
      const amp = bd.height * (1.15 + t * 1.4);
      ctx.beginPath();
      ctx.moveTo(-10, H);
      ctx.lineTo(-10, base);
      for (let x = -10; x <= W + 10; x += 10) {
        const wave = Math.sin(x * 0.0052 + l * 2.3) * 0.62 + Math.sin(x * 0.014 + l * 1.4) * 0.3;
        ctx.lineTo(x, base - wave * amp * 0.45);
      }
      ctx.lineTo(W + 10, H);
      ctx.closePath();
      ctx.fillStyle = mix(mix(fog, bd.color, 0.3 + t * 0.4), mix(th.grass[0], "#7a5a34", 0.55), 0.35 + t * 0.4);
      ctx.fill();
      ctx.strokeStyle = alpha(mix(th.night ? "#ffe6b8" : th.sunColor, "#ffffff", 0.4), th.night ? 0.22 : 0.45);
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  };

  /** Rozmyty, ciemny pierwszy plan w kadrze — daje wrażenie głębi jak na zdjęciu. */
  const bokehLeaves = (cx: number, cy: number, spread: number, size: number, color: string, n: number, dir: number) => {
    for (let i = 0; i < n; i++) {
      const t = rnd();
      const x = cx + dir * t * spread * (0.5 + rnd() * 0.9);
      const y = cy + t * spread * (0.4 + rnd() * 0.9);
      softBlob(x, y, size * (0.4 + rnd() * 0.8), color, 0.16 + rnd() * 0.16, 0.62);
      if (i % 3 === 0) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(dir * (0.2 + rnd() * 0.7));
        ctx.fillStyle = alpha(color, 0.28);
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 1.5, size * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  };

  const karstRidge = (layers: number, amp: number, colorAt: (t: number) => string) => {
    for (let l = 0; l < layers; l++) {
      const t = l / Math.max(1, layers - 1);
      const base = horizon + 4 + t * 38;
      const h0 = amp * (1 - t * 0.3);
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(-16, base + 260);
        ctx.lineTo(-16, base);
        let x = -26;
        while (x < W + 90) {
          const wd = 30 + rnd() * 54;
          const h = h0 * (0.4 + rnd() * 0.9);
          const top = base - h;
          const lean = (rnd() - 0.5) * 0.5;
          ctx.lineTo(x + wd * 0.14, top + h * 0.52);
          ctx.quadraticCurveTo(x + wd * (0.42 + lean * 0.2), top - h * 0.04, x + wd * 0.8, top + h * 0.58);
          ctx.lineTo(x + wd, base + 8);
          x += wd * (0.62 + rnd() * 0.42);
        }
        ctx.lineTo(W + 100, base + 260);
        ctx.closePath();
      };
      path();
      ctx.fillStyle = colorAt(t);
      ctx.fill();
      ctx.save();
      path();
      ctx.clip();
      // rozświetlona grań i żleby
      path();
      ctx.strokeStyle = alpha(mix(fog, "#ffffff", 0.55), 0.3 - t * 0.1);
      ctx.lineWidth = 2.4;
      ctx.stroke();
      for (let k = 0; k < 34; k++) {
        const gx = rnd() * W;
        const gy = base - h0 * (0.1 + rnd() * 0.95);
        ctx.strokeStyle = alpha(k % 2 ? mix(fog, "#ffffff", 0.6) : "#12281e", 0.08 + rnd() * 0.12);
        ctx.lineWidth = 1.2 + rnd() * 2.4;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + 3 + rnd() * 7, gy + 22 + rnd() * 46);
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  const palm = (x: number, base: number, s: number, ink: string) => {
    ctx.save();
    ctx.translate(x, base);
    ctx.scale(s, s);
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.quadraticCurveTo(9, -96, 4, -176);
    ctx.lineTo(13, -176);
    ctx.quadraticCurveTo(18, -92, 5, 0);
    ctx.closePath();
    ctx.fill();
    for (let f = 0; f < 7; f++) {
      const a = -Math.PI / 2 + (f - 3) * 0.42;
      ctx.save();
      ctx.translate(8, -176);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.quadraticCurveTo(96, -30, 168, 34);
      ctx.quadraticCurveTo(98, 0, 0, 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  };

  const lightPools: number[] = [];
  const floodlights = () => {
    const towers = th.night ? 3 : 2;
    for (let k = 0; k < towers; k++) {
      const x = 58 + k * 236 + rnd() * 36;
      lightPools.push(x);
      const top = horizon - 106 - rnd() * 16;
      ctx.fillStyle = alpha("#081019", 0.92);
      ctx.fillRect(x - 3, top, 6, horizon + 26 - top);
      ctx.fillRect(x - 23, top - 11, 46, 13);
      const lamp = ctx.createLinearGradient(x - 22, top - 10, x + 22, top - 10);
      lamp.addColorStop(0, "#fff2c8");
      lamp.addColorStop(0.5, "#ffffff");
      lamp.addColorStop(1, "#ffe9b0");
      ctx.fillStyle = lamp;
      ctx.fillRect(x - 22, top - 9, 44, 7);
      softBlob(x, top - 4, 52, "#ffeec4", 0.9, 0.7);
      if (th.night) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const cone = ctx.createLinearGradient(x, top, x, horizon + 40);
        cone.addColorStop(0, "rgba(205,228,255,0.22)");
        cone.addColorStop(1, "rgba(205,228,255,0)");
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.moveTo(x - 21, top);
        ctx.lineTo(x + 21, top);
        ctx.lineTo(x + 126, horizon + 46);
        ctx.lineTo(x - 126, horizon + 46);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  };

  if (bd.feature === "palms") {
    far.push(duneRidge, () => {
      // trybuna na horyzoncie
      ctx.fillStyle = alpha("#070c15", 0.94);
      ctx.beginPath();
      ctx.moveTo(-10, horizon + 22);
      ctx.lineTo(-10, horizon - 44);
      ctx.lineTo(198, horizon - 66);
      ctx.lineTo(198, horizon + 22);
      ctx.closePath();
      ctx.fill();
      for (let k = 0; k < 54; k++) {
        ctx.fillStyle = alpha(k % 3 ? "#8fd3ff" : "#ffd98a", 0.22 + rnd() * 0.5);
        ctx.fillRect(-4 + rnd() * 192, horizon - 58 + rnd() * 74, 3.4, 2.6);
      }
    }, floodlights);
    near.push(() => {
      const farInk = mix(mix(th.grass[1], "#08150f", 0.7), fog, 0.45);
      for (let k = 0; k < 12; k++) {
        const x = (k + 0.5 + rnd() * 0.5) * (W / 12.4) - 14;
        palm(x, horizon + 2 + rnd() * 10, 0.24 * (0.85 + rnd() * 0.4), farInk);
      }
      const ink = mix(th.grass[1], "#08150f", 0.72);
      for (let k = 0; k < 7; k++) {
        const x = (k + 0.35 + rnd() * 0.7) * (W / 7.4) - 16;
        const base = horizon + 16 + rnd() * 44;
        const sc = 0.42 * (0.62 + rnd() * 0.85);
        ctx.fillStyle = alpha("#1c1206", 0.22);
        ctx.beginPath();
        ctx.ellipse(x + 16 * sc, base + 4, 78 * sc, 13 * sc, 0, 0, Math.PI * 2);
        ctx.fill();
        palm(x, base, sc, ink);
      }
      // krzaki i sucha trawa między palmami
      for (let k = 0; k < 16; k++) {
        const bx = rnd() * W;
        const byy = horizon + 20 + rnd() * 60;
        const bs = 5 + rnd() * 11;
        ctx.fillStyle = alpha(mix(th.foliage[2], "#0a1508", 0.55), 0.55);
        for (let q = 0; q < 4; q++) {
          ctx.beginPath();
          ctx.ellipse(bx + (rnd() - 0.5) * bs * 2, byy + (rnd() - 0.5) * bs, bs * 0.8, bs * 0.5, rnd(), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // rozmyta korona palmy w kadrze (pierwszy plan)
      bokehLeaves(-6, horizon - 122, 150, 20, mix(ink, "#000000", 0.55), 26, 1);
    });
  }

  if (bd.feature === "karst") {
    far.push(
      () => karstRidge(3, 150, (t) => mix(mix(fog, bd.color, 0.36 + t * 0.44), "#163a2a", 0.18 + 0.26 * t)),
      () => {
        // mgła między wzgórzami
        for (let k = 0; k < 3; k++) {
          const y = horizon - 26 + k * 26;
          const mist = ctx.createLinearGradient(0, y - 24, 0, y + 34);
          mist.addColorStop(0, alpha(fog, 0));
          mist.addColorStop(0.5, alpha(fog, 0.5));
          mist.addColorStop(1, alpha(fog, 0));
          ctx.fillStyle = mist;
          ctx.fillRect(0, y - 24, W, 58);
        }
      },
      () => {
        // pagoda stojąca na wzgórzach
        const px = W * 0.3;
        const base = horizon + 12;
        const ink = mix(mix(fog, "#2b4a3a", 0.42), "#08150f", 0.62);
        const red = mix("#8c2f2a", fog, 0.22);
        ctx.fillStyle = alpha(ink, 0.97);
        ctx.fillRect(px - 27, base - 10, 54, 12);
        for (let k = 0; k < 5; k++) {
          const w = 52 - k * 8;
          const y = base - 16 - k * 25;
          // ściana piętra
          ctx.fillStyle = alpha(mix(red, ink, 0.35), 0.92);
          ctx.fillRect(px - w * 0.5, y + 6, w, 15);
          // okno
          ctx.fillStyle = alpha("#f7e6c4", 0.5);
          ctx.fillRect(px - w * 0.18, y + 10, w * 0.36, 7);
          // dach
          ctx.fillStyle = alpha(ink, 0.98);
          ctx.beginPath();
          ctx.moveTo(px - w, y);
          ctx.quadraticCurveTo(px - w * 0.3, y - 17, px, y - 12);
          ctx.quadraticCurveTo(px + w * 0.3, y - 17, px + w, y);
          ctx.lineTo(px + w * 0.55, y + 7);
          ctx.lineTo(px - w * 0.55, y + 7);
          ctx.closePath();
          ctx.fill();
          // lampiony pod okapem
          for (const dx of [-w * 0.78, w * 0.78]) {
            softBlob(px + dx, y + 5, 4.5, "#ff6a44", 0.95, 1);
            softBlob(px + dx, y + 5, 15, "#ff8a5c", 0.34, 1);
          }
        }
        ctx.fillStyle = alpha(ink, 0.98);
        ctx.fillRect(px - 1.6, base - 172, 3.2, 34);
        softBlob(px, base - 174, 9, "#ff6440", 0.95, 1);
        softBlob(px, base - 174, 26, "#ff8652", 0.4, 1);
      },
      () => {
        // ptaki nad doliną
        ctx.strokeStyle = alpha("#26343a", 0.45);
        ctx.lineWidth = 1.5;
        for (let k = 0; k < 6; k++) {
          const x = 120 + rnd() * 340;
          const y = horizon - 120 + rnd() * 96;
          const sz = 4 + rnd() * 5;
          ctx.beginPath();
          ctx.moveTo(x - sz, y);
          ctx.quadraticCurveTo(x - sz * 0.4, y - sz * 0.75, x, y);
          ctx.quadraticCurveTo(x + sz * 0.4, y - sz * 0.75, x + sz, y);
          ctx.stroke();
        }
      },
    );
    near.push(() => {
      bokehLeaves(W + 12, horizon - 116, 150, 15, mix("#25452f", fog, 0.3), 30, -1);
    });
    near.push(() => {
      // czerwona brama rybacka na brzegu
      const gx = W * 0.62;
      const gb = horizon + 46;
      const gs = 0.72;
      ctx.save();
      ctx.translate(gx, gb);
      ctx.scale(gs, gs);
      const red = mix("#a8332c", fog, 0.18);
      const dark = mix("#5d1b18", fog, 0.2);
      ctx.fillStyle = red;
      ctx.fillRect(-42, -96, 9, 96);
      ctx.fillRect(33, -96, 9, 96);
      ctx.fillRect(-58, -104, 116, 11);
      ctx.fillRect(-70, -122, 140, 9);
      ctx.fillStyle = dark;
      ctx.fillRect(-48, -92, 96, 6);
      ctx.fillRect(-56, -128, 112, 5);
      ctx.restore();
    });
    near.push(() => {
      // jezioro z odbiciami i bambus
      const lakeTop = horizon + 6;
      const lakeBot = lakeTop + 96;
      const lake = ctx.createLinearGradient(0, lakeTop, 0, lakeBot);
      lake.addColorStop(0, mix("#8fb9bd", fog, 0.5));
      lake.addColorStop(0.35, mix("#5d8f95", fog, 0.36));
      lake.addColorStop(0.75, mix("#37676e", fog, 0.28));
      lake.addColorStop(1, mix("#23454b", fog, 0.2));
      ctx.fillStyle = lake;
      ctx.fillRect(0, lakeTop, W, lakeBot - lakeTop);
      // odbicia: pagoda, brama i ciemne wzgórza
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, lakeTop, W, lakeBot - lakeTop);
      ctx.clip();
      // rozbite smugi odbić (nie tafle)
      for (let k = 0; k < 70; k++) {
        const t = rnd();
        const srcs: [number, number, number, string][] = [
          [W * 0.3, 74, 0.22, "#1f3f36"],
          [W * 0.62, 96, 0.2, "#7d2b25"],
        ];
        const [cx0, cw, a0, col] = srcs[k % 2];
        ctx.fillStyle = alpha(col, a0 * (1 - t * 0.7));
        ctx.fillRect(cx0 - cw / 2 + (rnd() - 0.5) * cw * 0.5, lakeTop + t * 46, cw * (0.15 + rnd() * 0.4), 2.2);
      }
      ctx.fillStyle = alpha("#1d3a37", 0.3);
      ctx.fillRect(0, lakeTop, W, 9);
      // blask słońca na wodzie
      for (let k = 0; k < 130; k++) {
        const t = rnd();
        const wd = 6 + rnd() * 40 * (1 - t * 0.5);
        ctx.fillStyle = alpha(k % 3 ? "#f6f0d2" : "#ffffff", 0.06 + rnd() * 0.3 * (1 - t));
        ctx.fillRect(sunX - wd / 2 + (rnd() - 0.5) * 110 * (1 + t * 2), lakeTop + 3 + t * (lakeBot - lakeTop - 8), wd, 1.4);
      }
      // drobne fale
      for (let k = 0; k < 120; k++) {
        const t = rnd();
        ctx.fillStyle = alpha(k % 2 ? "#eaf6f6" : "#10282c", 0.05 + rnd() * 0.14);
        ctx.fillRect(rnd() * W, lakeTop + t * (lakeBot - lakeTop), 12 + rnd() * 64, 1.3);
      }
      ctx.restore();
      // miękki brzeg na styku z trawą + trzciny
      const bank = ctx.createLinearGradient(0, lakeBot - 26, 0, lakeBot + 14);
      bank.addColorStop(0, alpha("#13291c", 0));
      bank.addColorStop(0.7, alpha("#13291c", 0.5));
      bank.addColorStop(1, alpha("#0f2418", 0.9));
      ctx.fillStyle = bank;
      ctx.fillRect(0, lakeBot - 26, W, 40);
      for (let k = 0; k < 90; k++) {
        const rx = rnd() * W;
        const rh = 12 + rnd() * 34;
        ctx.strokeStyle = alpha(mix("#2e5a37", fog, 0.25), 0.35 + rnd() * 0.4);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rx, lakeBot + 8);
        ctx.quadraticCurveTo(rx + (rnd() - 0.5) * 8, lakeBot + 8 - rh * 0.6, rx + (rnd() - 0.5) * 18, lakeBot + 8 - rh);
        ctx.stroke();
      }
      ctx.strokeStyle = alpha(mix(fog, "#2c5540", 0.72), 0.85);
      for (let k = 0; k < 10; k++) {
        const x = W * 0.7 + rnd() * 170;
        const h = 96 + rnd() * 90;
        const y0 = horizon + 40;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.quadraticCurveTo(x + 6, y0 - h * 0.6, x + 18, y0 - h);
        ctx.stroke();
        for (let f = 0; f < 6; f++) {
          const fy = y0 - h * (0.34 + f * 0.11);
          ctx.beginPath();
          ctx.moveTo(x + 5, fy);
          ctx.quadraticCurveTo(x + 30, fy - 10, x + 52, fy + 1);
          ctx.stroke();
          ctx.fillStyle = alpha(mix("#3c6b42", fog, 0.35), 0.55);
          for (let q = 0; q < 3; q++) {
            const t2 = 0.35 + q * 0.26;
            const lx = x + 5 + t2 * 47;
            const ly = fy - Math.sin(t2 * 2.2) * 6;
            ctx.beginPath();
            ctx.ellipse(lx, ly, 7, 2.2, -0.5 + q * 0.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    });
  }

  if (bd.feature === "mesa") {
    const drawButte = (x: number, base: number, w: number, h: number, depth: number) => {
      const top = base - h;
      const tl = x + w * 0.15;
      const tr = x + w * 0.85;
      const hz = 0.42 * (1 - depth) + 0.03;
      const body = mix("#a86f45", fog, hz);
      const lit = mix("#eebb8a", fog, hz);
      const dark = mix("#46280f", fog, hz * 0.4);
      // piargi u podnóża
      ctx.beginPath();
      ctx.moveTo(x - w * 0.3, base + 4);
      ctx.quadraticCurveTo(x + w * 0.5, base - h * 0.24, x + w * 1.3, base + 4);
      ctx.closePath();
      ctx.fillStyle = alpha(mix(lit, mix(th.grass[0], "#7d6b3f", 0.5), 0.55), 0.7);
      ctx.fill();
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(x + w * 0.02, base);
        ctx.quadraticCurveTo(x + w * 0.05, base - h * 0.72, tl, top);
        const n = 4;
        for (let k = 1; k <= n * 2; k++) {
          const t = k / (n * 2);
          const dip = k % 2 ? h * (0.02 + rnd() * 0.055) : -h * 0.012 * rnd();
          ctx.lineTo(tl + (tr - tl) * t, top + dip);
        }
        ctx.quadraticCurveTo(x + w * 0.95, base - h * 0.72, x + w * 0.98, base);
        ctx.closePath();
      };
      path();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.save();
      path();
      ctx.clip();
      const lg = ctx.createLinearGradient(x, 0, x + w * 0.66, 0);
      lg.addColorStop(0, alpha(lit, 0.6));
      lg.addColorStop(0.55, alpha(lit, 0.12));
      lg.addColorStop(1, alpha(lit, 0));
      ctx.fillStyle = lg;
      ctx.fillRect(x - w, top - 12, w * 2.4, h + 26);
      const sg = ctx.createLinearGradient(x + w * 0.4, 0, x + w, 0);
      sg.addColorStop(0, alpha(dark, 0));
      sg.addColorStop(1, alpha(dark, 0.72));
      ctx.fillStyle = sg;
      ctx.fillRect(x - w, top - 12, w * 2.4, h + 26);
      // czapa skalna + warstwowanie
      ctx.fillStyle = alpha(dark, 0.42);
      ctx.fillRect(x - w, top - h * 0.02, w * 2.4, h * 0.12);
      for (let k = 0; k < 7; k++) {
        const y = top + h * (0.16 + k * 0.12);
        ctx.strokeStyle = alpha(k % 2 ? dark : lit, 0.13 + rnd() * 0.06);
        ctx.lineWidth = 1.4 + (k % 3) * 2.2;
        ctx.beginPath();
        ctx.moveTo(x - w, y + 5);
        ctx.lineTo(x + w * 1.4, y - 4);
        ctx.stroke();
      }
      // żleby
      for (let k = 0; k < 12; k++) {
        const vx = x + w * (0.18 + rnd() * 0.66);
        const vh = h * (0.26 + rnd() * 0.62);
        ctx.strokeStyle = alpha(k % 3 ? dark : "#241306", 0.09 + rnd() * 0.13);
        ctx.lineWidth = 1.2 + rnd() * 2.8;
        ctx.beginPath();
        ctx.moveTo(vx, top + h * 0.06);
        ctx.quadraticCurveTo(vx + 5, top + vh * 0.62, vx + 11, top + vh);
        ctx.stroke();
      }
      // podświetlona krawędź płaskowyżu
      ctx.fillStyle = alpha(mix(lit, "#ffffff", 0.4), 0.55);
      ctx.fillRect(x - w, top - 2.5, w * 2.4, 3);
      ctx.restore();
    };
    const derrick = (x: number, base: number, s: number) => {
      ctx.save();
      ctx.translate(x, base);
      ctx.scale(s, s);
      const ink = alpha("#241a10", 0.72);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.2;
      const legTop = -172;
      ctx.beginPath();
      ctx.moveTo(-30, 0);
      ctx.lineTo(-7, legTop);
      ctx.moveTo(30, 0);
      ctx.lineTo(7, legTop);
      for (let k = 1; k <= 5; k++) {
        const t = k / 5.4;
        const y = -t * -legTop;
        const half = 30 - 23 * t;
        ctx.moveTo(-half, y);
        ctx.lineTo(half, y);
        ctx.moveTo(-half, y);
        ctx.lineTo(half * 0.92, y + 32);
        ctx.moveTo(half, y);
        ctx.lineTo(-half * 0.92, y + 32);
      }
      ctx.stroke();
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(-14, legTop);
      ctx.lineTo(14, legTop);
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.fillRect(-2.4, legTop - 26, 4.8, 28);
      ctx.restore();
    };
    const pumpjack = (x: number, base: number, s: number) => {
      ctx.save();
      ctx.translate(x, base);
      ctx.scale(s, s);
      const ink = alpha("#1e1509", 0.82);
      ctx.strokeStyle = ink;
      ctx.fillStyle = ink;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-24, 0);
      ctx.lineTo(-3, -38);
      ctx.lineTo(18, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(-28, -50);
      ctx.lineTo(26, -41);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-27, -51);
      ctx.quadraticCurveTo(-41, -44, -33, -32);
      ctx.lineTo(-25, -37);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(24, -39, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(12, -44);
      ctx.lineTo(10, -14);
      ctx.stroke();
      ctx.restore();
    };
    far.push(
      () => {
        // dalekie, rozmyte turnie — tylko jako pasmo na horyzoncie
        const far = [[-50, 170, 34], [186, 148, 54], [372, 178, 30], [548, 160, 44], [700, 140, 36]];
        for (const [x, w, h] of far) drawButte(x, horizon + 3, w, h, 0.03);
      },
      () => {
        drawButte(-46, horizon + 14, 214, 96, 0.3);
        drawButte(250, horizon + 16, 236, 74, 0.34);
        derrick(W * 0.83, horizon + 18, 0.8);
        pumpjack(W * 0.14, horizon + 24, 0.44);
      },
      () => {
        // dominujaca turnia po prawej + mniejsza po lewej
        drawButte(W * 0.5, horizon + 66, 296, 176, 0.72);
        pumpjack(W * 0.3, horizon + 96, 0.84);
        drawButte(-124, horizon + 54, 208, 132, 0.62);
        pumpjack(W * 0.86, horizon + 64, 0.56);
      },
    );
    near.push(() => {
      bokehLeaves(-10, horizon - 120, 140, 17, mix("#4a3c22", fog, 0.28), 24, 1);
      ctx.strokeStyle = alpha("#3e3524", 0.4);
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 4; k++) {
        const bx = 200 + rnd() * 330;
        const by = horizon - 96 - rnd() * 40;
        const sz = 5 + rnd() * 5;
        ctx.beginPath();
        ctx.moveTo(bx - sz, by);
        ctx.quadraticCurveTo(bx - sz * 0.35, by - sz * 0.8, bx, by - sz * 0.1);
        ctx.quadraticCurveTo(bx + sz * 0.35, by - sz * 0.8, bx + sz, by);
        ctx.stroke();
      }
    });
    near.push(() => {
      for (let k = 0; k < 26; k++) {
        const x = rnd() * W;
        const y = horizon + 40 + rnd() * 150;
        const s = 7 + rnd() * 15;
        const ink = alpha(mix(mix("#5e6b32", th.grass[1], 0.4), "#1b2210", 0.45), 0.62);
        ctx.fillStyle = ink;
        if (k % 5 === 0) {
          // kaktus
          ctx.fillRect(x - s * 0.16, y - s * 2.2, s * 0.34, s * 2.2);
          ctx.fillRect(x - s * 0.85, y - s * 1.7, s * 0.3, s * 0.5);
          ctx.fillRect(x - s * 0.85, y - s * 1.9, s * 0.3, s * 1.2);
          ctx.fillRect(x + s * 0.55, y - s * 1.3, s * 0.3, s * 0.5);
          ctx.fillRect(x + s * 0.55, y - s * 1.5, s * 0.3, s * 1);
        } else if (k % 2) {
          for (let b = 0; b < 5; b++) {
            const a = -1.9 + b * 0.32;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.cos(a) * s * 1.5, y + Math.sin(a) * s * 1.3);
            ctx.lineTo(x + Math.cos(a) * s * 0.5 + 2, y + 1);
            ctx.closePath();
            ctx.fill();
          }
        } else {
          ctx.beginPath();
          ctx.ellipse(x, y, s, s * 0.52, rnd() * 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(x - s * 0.4, y - s * 0.3, s * 0.55, s * 0.4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  if (!bd.feature) {
    far.push(() => ridge(bd.kind === "city" ? 2 : 4, bd.height * 1.35, (t) => haze(0.15 + t * 0.6)));
  }

  // ---------------- ziemia (między tłem a pierwszym planem)
  const drawGround = () => {
    const drySand = bd.feature === "palms";
    const dryGrass = bd.feature === "mesa";
    const base0 = drySand
      ? mix(mix(th.grass[0], bd.color, 0.4), "#b99a6e", 0.24)
      : dryGrass
        ? mix(mix(th.grass[0], "#c0a765", 0.62), "#7b7a40", 0.14)
        : mix(th.grass[0], mix(fog, "#5b7a44", 0.5), 0.18);
    const base1 = drySand
      ? mix(th.grass[1], "#4a3418", 0.35)
      : dryGrass
        ? mix(mix(th.grass[1], "#8a8b4e", 0.5), "#2f3a1e", 0.4)
        : mix(th.grass[1], "#12220f", 0.42);
    const ground = ctx.createLinearGradient(0, horizon + 20, 0, H);
    ground.addColorStop(0, drySand && th.night ? mix(mix(base0, "#c9a274", 0.4), "#ffd79a", 0.22) : mix(fog, base0, drySand ? 0.35 : 0.5));
    ground.addColorStop(0.4, base1 ? mix(base0, base1, 0.55) : base0);
    ground.addColorStop(1, mix(base1, "#050a07", 0.34));
    ctx.fillStyle = ground;
    ctx.beginPath();
    const gTop = bd.feature === "mesa" ? horizon + 10 : bd.feature === "karst" ? horizon + 98 : horizon + 26;
    ctx.moveTo(-10, gTop);
    ctx.lineTo(W + 10, gTop - 5);
    ctx.lineTo(W + 10, H);
    ctx.lineTo(-10, H);
    ctx.closePath();
    ctx.fill();
    if (lightPools.length) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const lx of lightPools) {
        const pool = ctx.createRadialGradient(lx, horizon + 96, 10, lx, horizon + 96, 300);
        pool.addColorStop(0, alpha("#ffd79a", 0.15));
        pool.addColorStop(0.45, alpha("#ffbb6a", 0.06));
        pool.addColorStop(1, alpha("#ff9e4a", 0));
        ctx.fillStyle = pool;
        ctx.fillRect(lx - 300, horizon - 200, 600, 640);
      }
      ctx.restore();
    }
    // faktura podłoża
    for (let k = 0; k < 340; k++) {
      const y = gTop + 6 + rnd() * (H - gTop);
      const x = rnd() * W;
      ctx.strokeStyle = alpha(rnd() > 0.5 ? mix(base1, "#000000", 0.25) : mix(base0, "#ffffff", 0.3), 0.07 + rnd() * 0.12);
      ctx.lineWidth = 1 + rnd();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 10 + rnd() * 46, y - 1 - rnd() * 4);
      ctx.stroke();
    }
  };

  for (const f of far) f();
  drawGround();
  for (const f of near) f();

  // ---------------- gradacja: głębia planów i ciepłe światło
  // (linii toru nie rysujemy — kafel i panel toru mają własny, wektorowy obrys)
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  const depth = ctx.createLinearGradient(0, horizon + 6, 0, H);
  depth.addColorStop(0, "#ffffff");
  depth.addColorStop(0.35, "#e2e2e2");
  depth.addColorStop(0.7, "#9d9d9d");
  depth.addColorStop(1, th.night ? "#2c2c38" : "#4f4f4c");
  ctx.fillStyle = depth;
  ctx.fillRect(0, horizon + 6, W, H - horizon);
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  const warm = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, Math.max(W, 520));
  warm.addColorStop(0, alpha(mix(th.sunColor, "#fff0c0", 0.4), th.night ? 0.18 : 0.34));
  warm.addColorStop(1, alpha(th.sunColor, 0));
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // ---------------- korekcja barwna (kontrast, nasycenie, ziarno)
  // Malowane plakaty gp*.webp są ciemniejsze i bardziej nasycone; bez tego
  // rysowane tła wyglądają jak wyblakłe, płaskie gradienty. Siłę przyciemnienia
  // dobieramy do jasności kadru, żeby każdy tor wychodził w podobnym tonie.
  {
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    const C = 1.15;   // kontrast
    const K = 0.96;   // wzmocnienie
    const S = 1.4;    // nasycenie
    const TARGET = 120;
    const y0 = Math.round(H * 0.35);
    const y1 = Math.round(H * 0.65);
    const hist = new Float64Array(256);
    let count = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        hist[(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0] += 1;
        count += 1;
      }
    }
    const lutFor = (G: number) => {
      const lut = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        let v = Math.pow(i / 255, G);
        v = (v - 0.5) * C + 0.5;
        lut[i] = Math.max(0, Math.min(255, v * 255 * K));
      }
      return lut;
    };
    const meanOf = (lut: Float32Array) => {
      let sum = 0;
      for (let i = 0; i < 256; i++) sum += hist[i] * lut[i];
      return sum / count;
    };
    let lo = 1.0;
    let hi = 2.4;
    for (let it = 0; it < 16; it++) {
      const mid = (lo + hi) / 2;
      if (meanOf(lutFor(mid)) > TARGET) lo = mid;
      else hi = mid;
    }
    const lut = lutFor((lo + hi) / 2);
    const u8 = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) u8[i] = lut[i];
    for (let i = 0; i < d.length; i += 4) {
      const r = u8[d[i]];
      const g = u8[d[i + 1]];
      const b = u8[d[i + 2]];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const n = (rnd() - 0.5) * 6;
      d[i] = l + (r - l) * S + n;
      d[i + 1] = l + (g - l) * S + n;
      d[i + 2] = l + (b - l) * S + n;
    }
    ctx.putImageData(img, 0, 0);
  }

  // ---------------- bloom + ziarno + winieta
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const bloom = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 340);
  bloom.addColorStop(0, alpha(th.sunColor, th.night ? 0.16 : 0.24));
  bloom.addColorStop(1, alpha(th.sunColor, 0));
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  for (let k = 0; k < 2600; k++) {
    ctx.fillStyle = `rgba(${rnd() > 0.5 ? 255 : 0},${rnd() > 0.5 ? 255 : 0},255,${0.012 + rnd() * 0.03})`;
    ctx.fillRect(rnd() * W, rnd() * H, 1.4, 1.4);
  }

  const vignette = ctx.createRadialGradient(W / 2, H * 0.5, H * 0.22, W / 2, H * 0.5, H * 0.82);
  vignette.addColorStop(0, "transparent");
  vignette.addColorStop(1, "rgba(3,6,14,0.72)");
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
