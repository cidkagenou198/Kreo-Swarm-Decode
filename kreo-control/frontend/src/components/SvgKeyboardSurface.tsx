import { memo, useCallback, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { KeyLedInfo } from "../types";
import { SWARM75_SVG_PATHS } from "../lib/svgPaths";

interface SvgKeyboardSurfaceProps {
  keys: KeyLedInfo[];
  selectedKeys: Set<string>;
  displayColors: Record<string, string>;
  onSelectKey: (uiKey: string, multiSelect: boolean) => void;
  /** Increment to play a left→right light sweep across the board. */
  pulse?: number;
  /** Skip the glow layer (for surfaces that repaint every frame). */
  lite?: boolean;
}

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const PATH_ENTRIES = Object.entries(SWARM75_SVG_PATHS);

/**
 * Key paths. Hover is pure CSS (`.kb-key:hover`), so moving the mouse never
 * re-renders these; they only re-render when colours or selection change.
 */
const KeyPaths = memo(function KeyPaths({
  keyBySvgId,
  colors,
  selectedKeys,
  decor = false,
}: {
  keyBySvgId: Map<string, KeyLedInfo>;
  colors: Record<string, string>;
  selectedKeys: Set<string>;
  /** Glow copy: no ids, no interaction. */
  decor?: boolean;
}) {
  return (
    <>
      {PATH_ENTRIES.map(([svgId, pathD]) => {
        const keyInfo = keyBySvgId.get(svgId);
        const uiKey = keyInfo?.ui_key?.toLowerCase() || svgId.replace("key_", "").toLowerCase();
        const isSelected = selectedKeys.has(uiKey);
        const color = colors[uiKey] || keyInfo?.color || "#1f1f26";
        if (decor) return <path key={svgId} d={pathD} fill={color} className="kb-glow-key" />;
        return (
          <path
            key={svgId}
            id={svgId}
            d={pathD}
            data-key={uiKey}
            fill={color}
            stroke={isSelected ? "#FFFFFF" : color}
            className={isSelected ? "kb-key kb-key-selected" : "kb-key"}
          />
        );
      })}
    </>
  );
});

/** Hover readout. Owns its own state so hovering re-renders only this line. */
function useHoverReadout(keyBySvgId: Map<string, KeyLedInfo>, colors: Record<string, string>) {
  const [hovered, setHovered] = useState<KeyLedInfo | null>(null);
  const onOver = useCallback(
    (e: React.PointerEvent) => {
      const id = (e.target as Element).id;
      const next = id ? keyBySvgId.get(id) ?? null : null;
      setHovered((prev) => (prev === next ? prev : next));
    },
    [keyBySvgId]
  );
  const onLeave = useCallback(() => setHovered(null), []);
  const color = hovered ? colors[hovered.ui_key.toLowerCase()] || hovered.color : null;
  return { hovered, color, onOver, onLeave };
}

export function SvgKeyboardSurface({
  keys,
  selectedKeys,
  displayColors,
  onSelectKey,
  pulse = 0,
  lite = false,
}: SvgKeyboardSurfaceProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const sweepRef = useRef<HTMLDivElement>(null);

  const keyBySvgId = useMemo(() => {
    const m = new Map<string, KeyLedInfo>();
    for (const k of keys) m.set(k.svg_id, k);
    return m;
  }, [keys]);

  const { hovered, color: hoveredColor, onOver, onLeave } = useHoverReadout(keyBySvgId, displayColors);

  // One delegated click handler instead of 82.
  const onClick = useCallback(
    (e: React.MouseEvent) => {
      const uiKey = (e.target as Element).getAttribute("data-key");
      if (uiKey) onSelectKey(uiKey, e.shiftKey || e.ctrlKey || e.metaKey);
    },
    [onSelectKey]
  );

  // Delay function: keys light up by horizontal position.
  const xStagger = (span: number) => (_i: number, target: Element) => {
    const box = (target as SVGGraphicsElement).getBBox();
    return (box.x / 3000) * span;
  };

  // Intro: chassis rises in, LEDs ignite left → right.
  useGSAP(
    () => {
      if (reduced()) return;
      const tl = gsap.timeline({ delay: 0.35 });
      tl.from(".kb-chassis", { opacity: 0, y: 60, scale: 0.94, duration: 1.4, ease: "expo.out" })
        .from(".kb-key, .kb-glow-key", { opacity: 0, duration: 0.5, ease: "power2.out", stagger: xStagger(0.9) }, "-=0.9")
        .from(".kb-legend", { opacity: 0, duration: 0.8 }, "-=0.4");
    },
    { scope: stageRef }
  );

  // Pulse: a light bar sweeps across while keys flash in its wake.
  useGSAP(
    () => {
      if (!pulse || reduced()) return;
      const tl = gsap.timeline();
      tl.fromTo(
        sweepRef.current,
        { xPercent: -100, opacity: 1 },
        { xPercent: 1000, duration: 0.9, ease: "power2.inOut" }
      ).fromTo(
        ".kb-key, .kb-glow-key",
        { opacity: 0.25 },
        { opacity: 1, duration: 0.45, ease: "power2.out", stagger: xStagger(0.75), overwrite: "auto" },
        0
      );
    },
    { scope: stageRef, dependencies: [pulse] }
  );

  return (
    <div ref={stageRef} className="relative w-full select-none">
      <div className="relative mx-auto aspect-[1860/820] w-full max-w-[1100px]">
        {/* The source art is 3000×2000 with the board in the middle ~62%×41%.
            Crop to the board while leaving overflow visible so glows aren't clipped. */}
        <div
          className="kb-chassis pointer-events-none absolute"
          style={{ left: "-30.645%", width: "161.29%", top: "-73.17%", height: "243.9%" }}
        >
          {/* Light sweep bar */}
          <div
            ref={sweepRef}
            className="pointer-events-none absolute inset-y-0 left-0 z-30 w-[10%] opacity-0 mix-blend-screen"
            style={{
              background:
                "linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent) 45%, transparent), transparent)",
              filter: "blur(18px)",
            }}
          />

          <img
            src="/keyboard/swarm75/base/default.webp"
            alt="Kreo Swarm 75 chassis"
            className="pointer-events-none absolute inset-0 h-full w-full object-contain drop-shadow-[0_40px_60px_rgba(0,0,0,0.65)]"
          />

          <svg
            viewBox="0 0 2999.67 2999.67"
            className={`kb-svg ${lite ? "kb-svg-lite" : ""} pointer-events-none absolute inset-0 z-10 h-full w-full`}
            xmlns="http://www.w3.org/2000/svg"
          >
            {!lite && (
              <defs>
                {/* One blur pass for the whole board instead of a filter per key. */}
                <filter id="kb-glow" x="-5%" y="-5%" width="110%" height="110%">
                  <feGaussianBlur stdDeviation="14" />
                </filter>
              </defs>
            )}
            {!lite && (
              <g filter="url(#kb-glow)" opacity="0.7" aria-hidden>
                <KeyPaths keyBySvgId={keyBySvgId} colors={displayColors} selectedKeys={selectedKeys} decor />
              </g>
            )}
            <g onClick={onClick} onPointerOver={onOver} onPointerLeave={onLeave}>
              <KeyPaths keyBySvgId={keyBySvgId} colors={displayColors} selectedKeys={selectedKeys} />
            </g>
          </svg>

          <img
            src="/keyboard/swarm75/letters/default.webp"
            alt=""
            className="kb-legend pointer-events-none absolute inset-0 z-20 h-full w-full object-contain opacity-90 mix-blend-screen"
          />
        </div>
      </div>

      {/* Hover readout */}
      <div className="pointer-events-none mt-2 flex h-6 items-center justify-center font-mono text-[11px] uppercase tracking-[0.16em] text-ink-400">
        {hovered ? (
          <span className="flex items-center gap-3">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: hoveredColor!, boxShadow: `0 0 12px ${hoveredColor}` }}
            />
            <span className="text-bone" data-hover-label>{hovered.label}</span>
            <span>ID {hovered.logical_id}</span>
            <span>
              R{hovered.row}·C{hovered.col}
            </span>
            <span className="text-[color:var(--accent)]">{hoveredColor}</span>
          </span>
        ) : (
          <span>Click to select · Shift/Ctrl-click to multi-select</span>
        )}
      </div>
    </div>
  );
}
