import { useMemo, useRef, useState } from "react";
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
}

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function SvgKeyboardSurface({
  keys,
  selectedKeys,
  displayColors,
  onSelectKey,
  pulse = 0,
}: SvgKeyboardSurfaceProps) {
  const [hoveredKey, setHoveredKey] = useState<KeyLedInfo | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sweepRef = useRef<HTMLDivElement>(null);

  const keyBySvgId = useMemo(() => {
    const m = new Map<string, KeyLedInfo>();
    for (const k of keys) m.set(k.svg_id, k);
    return m;
  }, [keys]);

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
        .from(
          ".kb-key",
          { opacity: 0, duration: 0.5, ease: "power2.out", stagger: xStagger(0.9) },
          "-=0.9"
        )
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
        ".kb-key",
        { opacity: 0.25 },
        { opacity: 1, duration: 0.45, ease: "power2.out", stagger: xStagger(0.75), overwrite: "auto" },
        0
      );
    },
    { scope: stageRef, dependencies: [pulse] }
  );

  const hoveredColor = hoveredKey
    ? displayColors[hoveredKey.ui_key.toLowerCase()] || hoveredKey.color
    : null;

  return (
    <div ref={stageRef} className="relative w-full select-none">
      <div
        className="relative mx-auto aspect-[1860/820] w-full max-w-[1100px]"
      >
        {/* The source art is 3000×2000 with the board in the middle ~62%×41%.
            Crop to the board while leaving overflow visible so glows aren't clipped. */}
        <div
          className="kb-chassis absolute"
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
            className="pointer-events-none absolute inset-0 z-10 h-full w-full"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <filter id="glow-key" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="10" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
              <filter id="glow-selected" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="16" result="blur1" />
                <feGaussianBlur stdDeviation="6" result="blur2" />
                <feMerge>
                  <feMergeNode in="blur1" />
                  <feMergeNode in="blur2" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {Object.entries(SWARM75_SVG_PATHS).map(([svgId, pathD]) => {
              const keyInfo = keyBySvgId.get(svgId);
              const uiKey = keyInfo?.ui_key?.toLowerCase() || svgId.replace("key_", "").toLowerCase();
              const isSelected = selectedKeys.has(uiKey);
              const isHovered = hoveredKey?.svg_id === svgId;
              const color = displayColors[uiKey] || keyInfo?.color || "#1f1f26";

              return (
                <path
                  key={svgId}
                  id={svgId}
                  d={pathD}
                  fill={color}
                  fillOpacity={isSelected ? 0.9 : isHovered ? 0.78 : 0.55}
                  stroke={isSelected ? "#FFFFFF" : isHovered ? "var(--accent)" : color}
                  strokeWidth={isSelected ? 10 : isHovered ? 7 : 2}
                  filter={isSelected ? "url(#glow-selected)" : "url(#glow-key)"}
                  className="kb-key pointer-events-auto transition-[fill,fill-opacity,stroke,stroke-width] duration-300"
                  onClick={(e) => onSelectKey(uiKey, e.shiftKey || e.ctrlKey || e.metaKey)}
                  onMouseEnter={() => keyInfo && setHoveredKey(keyInfo)}
                  onMouseLeave={() => setHoveredKey(null)}
                />
              );
            })}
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
        {hoveredKey ? (
          <span className="flex items-center gap-3">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: hoveredColor!, boxShadow: `0 0 12px ${hoveredColor}` }}
            />
            <span className="text-bone">{hoveredKey.label}</span>
            <span>ID {hoveredKey.logical_id}</span>
            <span>
              R{hoveredKey.row}·C{hoveredKey.col}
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
