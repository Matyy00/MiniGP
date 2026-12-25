import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ChevronLeft, ChevronsRight } from "lucide-react";
import "./selection.css";
import { cn } from "../utils/cn";
import { useDevice } from "./useMenuNav";
import { input } from "../game/core/input";
import { audio } from "../game/core/audio";

type NavButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { autoFocusNav?: boolean };

/** Przycisk obsługiwany przez mysz, klawiaturę i pada. */
export function NavButton({ autoFocusNav, className, onClick, onMouseEnter, children, ...rest }: NavButtonProps) {
  return (
    <button
      type="button"
      data-nav
      data-autofocus={autoFocusNav ? "" : undefined}
      className={className}
      onMouseEnter={(e) => {
        e.currentTarget.focus({ preventScroll: true });
        onMouseEnter?.(e);
      }}
      onClick={(e) => {
        audio.unlock();
        audio.sfx("select");
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </button>
  );
}

export function BigButton({ children, variant = "light", className, ...rest }: NavButtonProps & { variant?: "light" | "red" | "dark" }) {
  return (
    <NavButton
      className={cn(
        "gp-button group relative -skew-x-6 px-5 py-2 text-left text-xl font-black italic uppercase transition-all duration-150",
        "focus:translate-x-1 focus:ring-2 focus:ring-white",
        variant === "light" && "gp-light bg-white text-slate-900",
        variant === "red" && "gp-red text-white",
        variant === "dark" && "gp-dark text-white",
        className,
      )}
      {...rest}
    >
      <span className="block skew-x-6">{children}</span>
    </NavButton>
  );
}

export function Glyph({ k, pad }: { k: string; pad: string }) {
  const device = useDevice();
  const isPad = device === "gamepad";
  const sony = /054c|sony|dualsense|dualshock|playstation/i.test(input.padName);
  const labels: Record<string, string> = { RB: "R1", LB: "L1", RT: "R2", LT: "L2", X: "Kwadrat", A: "Krzyżyk", B: "Koło" };
  return (
    <span
      className={cn(
        "inline-flex min-w-6 items-center justify-center px-1.5 text-sm font-semibold leading-6 text-slate-900",
        isPad ? "h-6 rounded-full bg-emerald-300" : "h-6 rounded-[5px] bg-white shadow-[0_2px_0_#8b93a7]",
      )}
    >
      {isPad ? (sony ? labels[pad] ?? pad : pad) : k}
    </span>
  );
}

export function Hints({ back = true, confirm = "Wybierz" }: { back?: boolean; confirm?: string }) {
  return (
    <div className="gp-hints">
      <span className="flex items-center gap-1.5">
        <Glyph k="↑↓←→" pad="LS" /> Nawigacja
      </span>
      <span className="flex items-center gap-1.5">
        <Glyph k="Enter" pad="A" /> {confirm}
      </span>
      {back && (
        <span className="flex items-center gap-1.5">
          <Glyph k="Esc" pad="B" /> Wstecz
        </span>
      )}
    </div>
  );
}

export function Header({ step, title }: { step: number; title: string }) {
  return (
    <header className="setup-heading anim-slide">
      <ol>
        {["Bolid", "Kierowca", "Tor"].map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={i < step ? "passed" : ""}>0{i + 1} {s}</li>
        ))}
      </ol>
      <h1>{title}</h1>
    </header>
  );
}

export function SelectionActions({ back, next }: { back: () => void; next: () => void }) {
  return (
    <>
      <div className="selection-actions">
        <BigButton variant="dark" onClick={back}><ChevronLeft /> Wstecz</BigButton>
        <BigButton variant="red" onClick={next}>Dalej <ChevronsRight /></BigButton>
      </div>
      <Hints />
    </>
  );
}

export function SidePanel({ children }: { children: ReactNode }) {
  return <div className="garage-ui"><div className="garage-stack">{children}</div></div>;
}
