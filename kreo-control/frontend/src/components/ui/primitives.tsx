/**
 * Motion / surface primitives in the style of popular 21st.dev components
 * (Spotlight Card, Magnetic Button, Shimmer Button, Aurora Background,
 * Number Ticker, Marquee, Noise Grain, Split-Text reveal, Blend Cursor),
 * re-implemented locally on GSAP so the app stays dependency-light and offline.
 */
import {
  ButtonHTMLAttributes,
  CSSProperties,
  ReactNode,
  forwardRef,
  useEffect,
  useRef,
  useState,
} from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ------------------------------------------------------------------ */
/* Spotlight Card — radial light follows the pointer, border lights up */
/* ------------------------------------------------------------------ */
export function SpotlightCard({
  children,
  className,
  style,
  glow = "var(--accent)",
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  glow?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onMove = (e: React.MouseEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      className={cx(
        "group/spot relative overflow-hidden rounded-[22px] border border-white/[0.07] bg-ink-900/80",
        className
      )}
      style={{ ...style, ["--glow" as any]: glow }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover/spot:opacity-100"
        style={{
          background:
            "radial-gradient(420px circle at var(--mx,50%) var(--my,50%), color-mix(in srgb, var(--glow) 13%, transparent), transparent 65%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-500 group-hover/spot:opacity-100"
        style={{
          padding: 1,
          background:
            "radial-gradient(260px circle at var(--mx,50%) var(--my,50%), color-mix(in srgb, var(--glow) 70%, transparent), transparent 70%)",
          WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
          WebkitMaskComposite: "xor",
          maskComposite: "exclude",
        }}
      />
      <div className="relative">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Magnetic — child is pulled toward the pointer, springs back on leave */
/* ------------------------------------------------------------------ */
export function Magnetic({ children, strength = 0.35 }: { children: ReactNode; strength?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useGSAP(
    () => {
      const el = ref.current;
      if (!el || prefersReducedMotion()) return;
      const xTo = gsap.quickTo(el, "x", { duration: 0.6, ease: "elastic.out(1, 0.4)" });
      const yTo = gsap.quickTo(el, "y", { duration: 0.6, ease: "elastic.out(1, 0.4)" });
      const move = (e: MouseEvent) => {
        const r = el.getBoundingClientRect();
        xTo((e.clientX - (r.left + r.width / 2)) * strength);
        yTo((e.clientY - (r.top + r.height / 2)) * strength);
      };
      const leave = () => {
        xTo(0);
        yTo(0);
      };
      el.addEventListener("mousemove", move);
      el.addEventListener("mouseleave", leave);
      return () => {
        el.removeEventListener("mousemove", move);
        el.removeEventListener("mouseleave", leave);
      };
    },
    { scope: ref }
  );
  return (
    <span ref={ref} className="inline-block will-change-transform">
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Shimmer Button — primary CTA with a sweeping light band              */
/* ------------------------------------------------------------------ */
export const ShimmerButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }
>(function ShimmerButton({ className, children, active = true, ...rest }, ref) {
  return (
    <button
      ref={ref}
      {...rest}
      className={cx(
        "relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-full px-5 py-2.5",
        "font-mono text-[11px] font-semibold uppercase tracking-[0.16em] transition-all duration-300",
        "disabled:cursor-not-allowed disabled:opacity-40",
        active
          ? "bg-[color:var(--accent)] text-ink-950 shadow-[0_0_40px_-8px_var(--accent)] hover:shadow-[0_0_60px_-6px_var(--accent)]"
          : "border border-white/10 bg-white/[0.03] text-ink-300 hover:text-bone",
        className
      )}
    >
      {active && (
        <span className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-shimmer bg-gradient-to-r from-transparent via-white/60 to-transparent" />
      )}
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </button>
  );
});

/* ------------------------------------------------------------------ */
/* Aurora — slow drifting colour fields, tinted by the active accent   */
/* ------------------------------------------------------------------ */
export function Aurora({ className }: { className?: string }) {
  return (
    <div className={cx("pointer-events-none absolute inset-0 overflow-hidden", className)} aria-hidden>
      <div
        className="absolute -left-[10%] top-[-20%] h-[70%] w-[55%] animate-aurora rounded-full opacity-[0.22] blur-[110px] transition-[background] duration-1000"
        style={{ background: "var(--accent)" }}
      />
      <div
        className="absolute right-[-10%] top-[10%] h-[60%] w-[45%] animate-aurora rounded-full bg-[#5b3cff] opacity-[0.16] blur-[120px]"
        style={{ animationDelay: "-6s" }}
      />
      <div
        className="absolute bottom-[-25%] left-[30%] h-[60%] w-[50%] animate-aurora rounded-full bg-[#00d4ff] opacity-[0.08] blur-[130px]"
        style={{ animationDelay: "-12s" }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Grain — fixed film-noise overlay                                    */
/* ------------------------------------------------------------------ */
export function Grain() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[60] opacity-[0.06] mix-blend-overlay"
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")",
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Number Ticker — tweens between numeric values                        */
/* ------------------------------------------------------------------ */
export function NumberTicker({
  value,
  pad = 0,
  className,
}: {
  value: number;
  pad?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const obj = useRef({ v: 0 });
  useGSAP(
    () => {
      gsap.to(obj.current, {
        v: value,
        duration: prefersReducedMotion() ? 0 : 1.2,
        ease: "power3.out",
        onUpdate: () => {
          if (ref.current) ref.current.textContent = String(Math.round(obj.current.v)).padStart(pad, "0");
        },
      });
    },
    { dependencies: [value] }
  );
  return (
    <span ref={ref} className={cx("tabular-nums", className)}>
      {String(0).padStart(pad, "0")}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Marquee — infinite ticker                                           */
/* ------------------------------------------------------------------ */
export function Marquee({ items, className }: { items: ReactNode[]; className?: string }) {
  const row = (
    <div className="flex shrink-0 items-center">
      {items.map((it, i) => (
        <span key={i} className="flex items-center">
          <span className="px-6">{it}</span>
          <span className="text-[color:var(--accent)]">✦</span>
        </span>
      ))}
    </div>
  );
  return (
    <div className={cx("relative flex overflow-hidden", className)}>
      <div className="flex w-max animate-marquee">
        {row}
        {row}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-ink-950 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-ink-950 to-transparent" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* SplitReveal — characters rise out of a mask                         */
/* ------------------------------------------------------------------ */
export function SplitReveal({
  text,
  className,
  delay = 0,
  charClassName,
}: {
  text: string;
  className?: string;
  delay?: number;
  charClassName?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from(".split-char", {
        yPercent: 110,
        rotate: 6,
        duration: 1.1,
        ease: "expo.out",
        stagger: 0.035,
        delay,
      });
    },
    { scope: ref }
  );
  return (
    <span ref={ref} className={cx("inline-flex overflow-hidden pb-[0.08em]", className)} aria-label={text}>
      {text.split("").map((c, i) => (
        <span key={i} aria-hidden className={cx("split-char inline-block", charClassName)}>
          {c === " " ? " " : c}
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* BlendCursor — dot + lagging ring, grows over interactive elements   */
/* ------------------------------------------------------------------ */
export function BlendCursor() {
  const dot = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const [enabled] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches && !prefersReducedMotion()
  );

  useEffect(() => {
    if (!enabled || !dot.current || !ring.current) return;
    document.documentElement.classList.add("has-custom-cursor");
    const dx = gsap.quickTo(dot.current, "x", { duration: 0.08, ease: "power3" });
    const dy = gsap.quickTo(dot.current, "y", { duration: 0.08, ease: "power3" });
    const rx = gsap.quickTo(ring.current, "x", { duration: 0.45, ease: "power3" });
    const ry = gsap.quickTo(ring.current, "y", { duration: 0.45, ease: "power3" });
    let hovering = false;
    let shown = false;

    const move = (e: MouseEvent) => {
      if (!shown) {
        shown = true;
        gsap.set([dot.current, ring.current], { x: e.clientX, y: e.clientY });
        gsap.to([dot.current, ring.current], { opacity: 1, duration: 0.3 });
      }
      dx(e.clientX);
      dy(e.clientY);
      rx(e.clientX);
      ry(e.clientY);
      const t = e.target as HTMLElement | null;
      const interactive = !!t?.closest("button, a, input, label, select, path[id^='key_'], [data-cursor]");
      if (interactive !== hovering) {
        hovering = interactive;
        gsap.to(ring.current, { scale: interactive ? 1.9 : 1, duration: 0.35, ease: "power3.out" });
        gsap.to(dot.current, { scale: interactive ? 0 : 1, duration: 0.25 });
      }
    };
    const down = () => gsap.to(ring.current, { scale: 0.75, duration: 0.15 });
    const up = () => gsap.to(ring.current, { scale: hovering ? 1.9 : 1, duration: 0.3 });

    window.addEventListener("mousemove", move);
    window.addEventListener("mousedown", down);
    window.addEventListener("mouseup", up);
    return () => {
      document.documentElement.classList.remove("has-custom-cursor");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mousedown", down);
      window.removeEventListener("mouseup", up);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <div
        ref={ring}
        className="pointer-events-none fixed left-0 top-0 z-[100] -ml-4 -mt-4 h-8 w-8 rounded-full opacity-0 border border-white mix-blend-difference"
      />
      <div
        ref={dot}
        className="pointer-events-none fixed left-0 top-0 z-[100] -ml-[3px] -mt-[3px] h-1.5 w-1.5 rounded-full opacity-0 bg-white mix-blend-difference"
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* SectionLabel — editorial "01 — Title" heading                       */
/* ------------------------------------------------------------------ */
export function SectionLabel({
  index,
  title,
  meta,
  right,
}: {
  index: string;
  title: string;
  meta?: string;
  right?: ReactNode;
}) {
  return (
    <div className="reveal flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.07] pb-4">
      <div className="flex items-baseline gap-4">
        <span className="font-mono text-[11px] text-[color:var(--accent)]">({index})</span>
        <h2 className="font-display text-3xl font-medium tracking-tightest text-bone md:text-4xl">{title}</h2>
        {meta && <span className="eyebrow hidden md:inline">{meta}</span>}
      </div>
      {right}
    </div>
  );
}

export { cx };
