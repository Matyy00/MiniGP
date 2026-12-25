import { clamp, mulberry32, smoothstep } from "../game/core/math";

// Build the outlines once. Only the transforms depend on the simulation clock.
const rnd = mulberry32(84);
const patches = [
  [165, 207, 247], [448, 372, 215], [704, 240, 203], [973, 322, 237], [1387, 287, 290],
  [150, 705, 200], [733, 571, 207], [1130, 595, 146], [1450, 758, 141], [375, 692, 100],
].map(([x, y, size], id) => {
  const pts = Array.from({ length: 46 }, (_, i) => {
    const a = (i / 46) * Math.PI * 2;
    const r = size * (0.72 + rnd() * 0.34 + (i % 4 === 0 ? rnd() * 0.55 : 0));
    return [x + Math.cos(a) * r, y + Math.sin(a) * r * 0.89];
  });
  const mid = (i: number) => [(pts[i][0] + pts[(i + 1) % pts.length][0]) / 2, (pts[i][1] + pts[(i + 1) % pts.length][1]) / 2];
  let path = `M${mid(pts.length - 1).join(" ")}`;
  pts.forEach((p, i) => path += `Q${p.join(" ")} ${mid(i).join(" ")}`);
  const drops = Array.from({ length: 19 }, () => {
    const angle = rnd() * 2 * Math.PI;
    const radius = size * (0.79 + rnd() * 0.68);
    return <circle key={angle} cx={x + Math.cos(angle) * radius} cy={y + Math.sin(angle) * radius} r={2 + rnd() * size * 0.095} fill="url(#foam)" />;
  });
  const bubbles = Array.from({ length: 42 }, () => {
    const a = rnd() * 2 * Math.PI;
    const r = size * Math.sqrt(rnd()) * 0.89;
    return <circle key={a} cx={x + Math.cos(a) * r} cy={y + Math.sin(a) * r * 0.86} r={1.4 + rnd() ** 2 * 16} fill="url(#bubble)" stroke="#fffce3" strokeWidth="1.5" />;
  });
  const drips = Array.from({ length: 4 }, () => {
    const length = size * (0.78 + rnd() * 0.97);
    const w = 6 + rnd() * 9;
    const cx = x + (rnd() - 0.5) * size * 1.45;
    return <path key={cx} d={`M${cx - w * 2},${y} q${w * 2},${length * 0.7} ${w},${length} a${w},${w * 1.5} 0 1 0 ${2 * w},0 q${-w},${-length * 0.4} ${w},${-length}Z`} fill="#ffdf85" fillOpacity="0.82" />;
  });
  const art = <>{drips}<path d={path + "Z"} fill="url(#foam)" stroke="#fff4b8" strokeWidth="3" />{drops}{bubbles}</>;
  return { id, x, y, art, delay: rnd() * 0.13, rate: rnd() + 0.5 };
});

export function Spray({ remaining }: { remaining: number }) {
  const age = 4.5 - remaining;
  return (
    <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 1600 900" aria-hidden="true">
      <defs>
        <radialGradient id="foam" cx="38%" cy="36%" r="70%">
          <stop stopColor="#fffef0" />
          <stop offset=".6" stopColor="#ffe491" stopOpacity=".97" />
          <stop offset=".91" stopColor="#f5ae34" stopOpacity=".88" />
          <stop offset="1" stopColor="#fff3c4" stopOpacity=".94" />
        </radialGradient>
        <radialGradient id="bubble" cx="30%" cy="28%" r="75%">
          <stop stopColor="#fff" /><stop offset=".35" stopColor="#fffbe7" stopOpacity=".36" />
          <stop offset="1" stopColor="#e79f29" stopOpacity=".49" />
        </radialGradient>
      </defs>
      {patches.map(({ id, x, y, art, delay, rate }) => {
        const size = smoothstep(0, 0.17, age - delay);
        const fall = rate * 6 * age ** 2 + 350 * smoothstep(3.1, 4.5, age);
        return <g key={id} opacity={clamp(remaining / (0.7 + delay * 4), 0, 1)} transform={`translate(${x} ${y + fall}) scale(${size}) translate(${-x} ${-y})`}>{art}</g>;
      })}
    </svg>
  );
}