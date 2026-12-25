import { useId, useMemo } from "react";
import { TRACK_POINTS } from "../game/data/trackPoints";
import type { Driver } from "../game/data/drivers";
import type { ItemType } from "../game/engine/physics";

export function FuelIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 44 52" className={className}>
      <path d="M8 21V6h18v13M33 16l5-10" fill="none" stroke="#e52a30" strokeWidth="5" strokeLinejoin="round" />
      <path d="m33 4 9 4" stroke="#ffd347" strokeWidth="5" strokeLinecap="round" />
      <rect x="2" y="12" width="40" height="38" rx="6" fill="#b80a29" />
      <rect x="2" y="12" width="40" height="34" rx="6" fill="#ff3833" />
      <path d="M7 18h27" stroke="#ff8873" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M22 19 12 34h8l-3 10 15-17h-8l5-8Z" fill="#fff2a5" />
    </svg>
  );
}

export function TrackMap({ id, className, stroke = "#fff" }: { id: string; className?: string; stroke?: string }) {
  const { d, sx, sy } = useMemo(() => {
    const p = TRACK_POINTS[id];
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (let i = 0; i < p.length; i += 2) {
      minX = Math.min(minX, p[i]);
      maxX = Math.max(maxX, p[i]);
      minY = Math.min(minY, p[i + 1]);
      maxY = Math.max(maxY, p[i + 1]);
    }
    const s = 92 / Math.max(maxX - minX, maxY - minY);
    const ox = 50 - ((minX + maxX) / 2) * s;
    const oy = 50 - ((minY + maxY) / 2) * s;
    let path = "";
    for (let i = 0; i < p.length; i += 2) path += `${i ? "L" : "M"}${(p[i] * s + ox).toFixed(1)} ${(p[i + 1] * s + oy).toFixed(1)}`;
    return { d: path + "Z", sx: p[0] * s + ox, sy: p[1] * s + oy };
  }, [id]);
  return (
    <svg viewBox="0 0 100 100" className={className}>
      <path d={d} fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="7" strokeLinejoin="round" />
      <path d={d} fill="none" stroke={stroke} strokeWidth="3.2" strokeLinejoin="round" />
      <circle cx={sx} cy={sy} r="3.6" fill="#e10600" stroke="#fff" strokeWidth="1.2" />
    </svg>
  );
}

export function HelmetIcon({ driver, className }: { driver: Driver; className?: string }) {
  const { base, stripe, accent } = driver.helmet;
  const id = useId();
  const shell = "M6 34C4 17 16 5 33 5s27 11 27 27v9c0 6-4 9-10 9H22C12 50 7 44 6 34Z";
  return (
    <svg viewBox="0 0 64 56" className={className}>
      <defs>
        <linearGradient id={`${id}-glass`} x1="0" y1="0.2" x2="0.95" y2="0.55">
          <stop stopColor="#05091e" /><stop offset=".56" stopColor="#1f3860" /><stop offset=".69" stopColor="#187ec2" /><stop offset=".8" stopColor="#081631" />
        </linearGradient>
        <radialGradient id={`${id}-shine`} cx=".58" cy=".22" r=".85">
          <stop stopColor="white" stopOpacity=".62" /><stop offset=".35" stopColor="white" stopOpacity="0" />
          <stop offset=".68" stopColor="#101428" stopOpacity=".04" /><stop offset="1" stopColor="#0a172e" stopOpacity=".67" />
        </radialGradient>
      </defs>
      <clipPath id={id}>
        <path d={shell} />
      </clipPath>
      <path d={shell} fill={base} />
      <g clipPath={`url(#${id})`}>
        <path d={driver.helmet.pattern === "waves" ? "M0 6Q23 35 27 0H39Q30 47 0 19" : "M14 0h14L22 20H4Z"} fill={stripe} />
        <path d="M30 0h5l-6 20h-5Z" fill={accent} />
        <path d="M0 33l26 9-15-11 16 4-21-9Z" fill={accent} />
        <rect x="0" y="40" width="64" height="7" fill={stripe} />
        <rect x="0" y="47" width="64" height="10" fill="rgba(0,0,0,0.3)" />
      </g>
      <path d={shell} fill={`url(#${id}-shine)`} />
      <path d="M24 21c10-3 25-2 34 3l1 10c-9 3-23 3-31 0-4-2-6-10-4-13Z" fill={`url(#${id}-glass)`} stroke="#0a0d1e" strokeWidth="1.6" />
      <circle cx="23" cy="29" r="3" fill="#bbc0ce" stroke="#101424" strokeWidth="1.8" />
      <path d="M29 23c8-2 18-1 25 2" stroke="#9fd8ff" strokeWidth="2.2" fill="none" strokeLinecap="round" opacity="0.8" />
      <path d={shell} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth="2" />
    </svg>
  );
}

export const ITEM_LABEL: Record<ItemType, string> = {
  turbo: "TURBO", triple: "3× TURBO", oil: "OLEJ", tyre: "OPONA", homing: "NAPROWADZANA",
  halo: "HALO", sc: "SAFETY CAR", champagne: "SZAMPAN",
};

export function ItemIcon({ type, className }: { type: ItemType; className?: string }) {
  const flame = (x: number, y: number, s: number) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M32 4C46 18 52 28 52 40a20 20 0 0 1-40 0c0-8 4-14 9-18 0 7 3 10 7 11C25 22 27 12 32 4Z" fill="#ff7a00" stroke="#4a1500" strokeWidth="3" />
      <path d="M32 30c7 7 10 11 10 17a10 10 0 0 1-20 0c0-6 5-10 10-17Z" fill="#ffe14a" />
    </g>
  );
  const tyre = (color: string) => (
    <>
      <circle cx="32" cy="32" r="27" fill="#1b1c22" stroke="#000" strokeWidth="2" />
      <circle cx="32" cy="32" r="20" fill="none" stroke={color} strokeWidth="4" />
      <circle cx="32" cy="32" r="11" fill="#c9ced8" />
      <circle cx="32" cy="32" r="4" fill="#444a57" />
      {[0, 72, 144, 216, 288].map((a) => <rect key={a} x="30.5" y="22" width="3" height="9" fill="#6d7484" transform={`rotate(${a} 32 32)`} />)}
    </>
  );
  return (
    <svg viewBox="0 0 64 64" className={className}>
      {type === "turbo" && flame(0, 2, 1)}
      {type === "triple" && (<>{flame(-4, 4, 0.6)}{flame(30, 4, 0.6)}{flame(10, 20, 0.66)}</>)}
      {type === "oil" && (
        <>
          <path d="M32 4C44 22 52 32 52 42a20 20 0 0 1-40 0C12 32 20 22 32 4Z" fill="#14141f" stroke="#8f7bff" strokeWidth="3" />
          <ellipse cx="24" cy="42" rx="4" ry="8" fill="#7a6cff" opacity="0.8" />
        </>
      )}
      {type === "tyre" && tyre("#ffd400")}
      {type === "homing" && (
        <>
          {tyre("#ff2b2b")}
          <path d="M32 0v12M32 52v12M0 32h12M52 32h12" stroke="#ff2b2b" strokeWidth="4" />
        </>
      )}
      {type === "halo" && (
        <>
          <path d="M8 46C8 22 18 12 32 12s24 10 24 34" fill="none" stroke="#ffd83d" strokeWidth="8" strokeLinecap="round" />
          <path d="M32 14v34" stroke="#ffd83d" strokeWidth="7" strokeLinecap="round" />
          <path d="M32 2l3 6-3 3-3-3ZM6 16l8 4M58 16l-8 4" stroke="#fff6b0" strokeWidth="3" fill="#fff6b0" />
        </>
      )}
      {type === "sc" && (
        <>
          <rect x="22" y="10" width="20" height="8" rx="3" fill="#ffb300" />
          <path d="M6 44v-8l9-3 8-11h19l9 11 7 3v8Z" fill="#e9edf5" stroke="#10131c" strokeWidth="3" />
          <circle cx="18" cy="46" r="7" fill="#15161c" />
          <circle cx="46" cy="46" r="7" fill="#15161c" />
          <text x="32" y="40" textAnchor="middle" fontSize="13" fontWeight="900" fill="#e10600">SC</text>
          <path d="M16 8l-6-5M48 8l6-5M32 7V1" stroke="#ffb300" strokeWidth="3" />
        </>
      )}
      {type === "champagne" && (
        <g transform="rotate(32 32 32)">
          <path d="M26 24h12l4 10v24a4 4 0 0 1-4 4H26a4 4 0 0 1-4-4V34Z" fill="#1f7a4a" stroke="#0b2a19" strokeWidth="2" />
          <rect x="28" y="12" width="8" height="12" fill="#f2c94c" />
          <rect x="22" y="40" width="20" height="10" fill="#f4e7c1" />
          {[[32, 2], [22, 6], [42, 6], [15, 1], [49, 1]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3" fill="#ffe9a3" />)}
        </g>
      )}
    </svg>
  );
}
