import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, Plus, Radio, Save, Square, Trash2, Copy, Eraser, Paintbrush } from "lucide-react";
import { KeyLedInfo } from "../types";
import { SvgKeyboardSurface } from "./SvgKeyboardSurface";
import { ShimmerButton, SpotlightCard, cx } from "./ui/primitives";
import {
  CustomEffect,
  EFFECT_KINDS,
  EffectDirection,
  EffectKind,
  isAnimated,
  loadEffectLibrary,
  newEffect,
  renderEffect,
  saveEffectLibrary,
} from "../lib/effectEngine";

interface EffectStudioProps {
  keys: KeyLedInfo[];
  /** Current saved + staged per-key design; shown on keys outside the effect scope. */
  baseColors: Record<string, string>;
  selectedKeys: Set<string>;
  onSelectKey: (uiKey: string, multi: boolean) => void;
  connected: boolean;
  /** Persist a static frame as the keyboard's per-key design. */
  onCommitStatic: (colors: Record<string, string>, toastMsg: string) => Promise<void>;
  onToast: (msg: string, type?: "success" | "error") => void;
}

const DIRECTIONS: { id: EffectDirection; label: string }[] = [
  { id: "right", label: "→" },
  { id: "left", label: "←" },
  { id: "down", label: "↓" },
  { id: "up", label: "↑" },
  { id: "out", label: "◎ out" },
  { id: "in", label: "◉ in" },
];

const ALL_DIRECTIONS = DIRECTIONS.map((d) => d.id);
/** Directions each effect understands; effects not listed ignore direction. */
const DIRECTION_OPTIONS: Partial<Record<EffectKind, EffectDirection[]>> = {
  wave: ALL_DIRECTIONS,
  gradient: ALL_DIRECTIONS,
  rainbow: ALL_DIRECTIONS,
  scanner: ALL_DIRECTIONS,
  rain: ["down", "up", "right", "left"],
  vortex: ["right", "left"],
};
const DIRECTION_LABELS: Partial<Record<EffectKind, Partial<Record<EffectDirection, string>>>> = {
  vortex: { right: "↻ clockwise", left: "↺ counter" },
};
const USES_BACKGROUND: EffectKind[] = ["breathe", "ripple", "scanner", "twinkle", "fire", "rain", "heartbeat", "storm"];
const USES_STOPS: EffectKind[] = [
  "wave",
  "gradient",
  "breathe",
  "ripple",
  "scanner",
  "twinkle",
  "fire",
  "plasma",
  "rain",
  "vortex",
  "heartbeat",
  "storm",
];
const SCALE_LABELS: Partial<Record<EffectKind, string>> = {
  twinkle: "Density",
  rain: "Density",
  fire: "Flame height",
  storm: "Strike rate",
  heartbeat: "Spread",
};
const PREVIEW_FPS = 30;
const STREAM_MAX_FPS = 30;

const STARTERS: Partial<CustomEffect>[] = [
  { name: "Aurora drift", kind: "wave", colors: ["#00ffa3", "#00b3ff", "#7a5cff", "#00ffa3"], speed: 0.5, scale: 1.4 },
  { name: "Ember pulse", kind: "breathe", colors: ["#ff4d00", "#ff0040"], background: "#0a0200", speed: 0.8 },
  { name: "Sonar", kind: "ripple", colors: ["#00e5ff", "#c8ff3d"], background: "#020812", speed: 0.9 },
  { name: "Night sky", kind: "twinkle", colors: ["#ffffff", "#9ad8ff", "#ffd27a"], background: "#02030a", speed: 0.7 },
  { name: "Inferno", kind: "fire", colors: ["#a00000", "#ff3c00", "#ff9a00", "#ffe680"], background: "#000000", speed: 0.6 },
  { name: "Lava lamp", kind: "plasma", colors: ["#ff0055", "#7a00ff", "#00c8ff", "#ff8a00"], speed: 0.25, scale: 1.3 },
  { name: "Digital rain", kind: "rain", colors: ["#d8ffd8", "#00ff41", "#004d14"], background: "#000400", speed: 0.6, direction: "down" },
  { name: "Hypnotic", kind: "vortex", colors: ["#00e5ff", "#7a5cff", "#ff2bd6"], speed: 0.35, direction: "right" },
  { name: "Heartbeat", kind: "heartbeat", colors: ["#ff0030"], background: "#0a0002", speed: 0.3 },
  { name: "Thunderstorm", kind: "storm", colors: ["#ffffff", "#a8c8ff", "#c79bff"], background: "#01030c", speed: 0.5 },
];

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <div className="flex items-baseline justify-between">
        <span className="eyebrow">{label}</span>
        <span className="font-mono text-[11px] text-bone">{format(value)}</span>
      </div>
      <input
        type="range"
        className="range-line w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  );
}

function ColorDot({ value, onChange, onRemove }: { value: string; onChange: (c: string) => void; onRemove?: () => void }) {
  return (
    <span className="group relative">
      <label
        className="block h-9 w-9 cursor-pointer rounded-full border border-white/15 transition-transform hover:scale-110"
        style={{ background: value, boxShadow: `0 0 18px -4px ${value}` }}
        title={value}
      >
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      {onRemove && (
        <button
          onClick={onRemove}
          className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full bg-ink-950 text-[10px] text-ink-300 ring-1 ring-white/20 hover:text-bone group-hover:flex"
          aria-label="Remove colour"
        >
          ×
        </button>
      )}
    </span>
  );
}

export function EffectStudio({
  keys,
  baseColors,
  selectedKeys,
  onSelectKey,
  connected,
  onCommitStatic,
  onToast,
}: EffectStudioProps) {
  const [fx, setFx] = useState<CustomEffect>(() => newEffect(STARTERS[0]));
  const [library, setLibrary] = useState<CustomEffect[]>(() => loadEffectLibrary());
  const [playing, setPlaying] = useState(true);
  const [frameColors, setFrameColors] = useState<Record<string, string>>({});
  const [activeFrame, setActiveFrame] = useState(0);
  const [brush, setBrush] = useState("#c8ff3d");
  const [streaming, setStreaming] = useState(false);
  const [streamStats, setStreamStats] = useState<{ fps: number; ms: number } | null>(null);

  const t0 = useRef(performance.now());
  const pausedAt = useRef<number | null>(null);
  const fxRef = useRef(fx);
  const baseRef = useRef(baseColors);
  const streamingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const visibleRef = useRef(false);
  const loopRef = useRef<Promise<void> | null>(null);
  fxRef.current = fx;
  baseRef.current = baseColors;

  const update = (patch: Partial<CustomEffect>) => setFx((f) => ({ ...f, ...patch }));
  const now = () => (pausedAt.current ?? performance.now()) - t0.current;
  const editingFrames = fx.kind === "frames";

  // ---- on-screen preview loop -------------------------------------------
  // Only renders while the studio is on screen, so it never slows the rest of the page.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => (visibleRef.current = entry.isIntersecting), {
      rootMargin: "100px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      if (!visibleRef.current || document.hidden) return;
      if (ts - last < 1000 / PREVIEW_FPS) return;
      last = ts;
      setFrameColors(renderEffect(fxRef.current, keys, now(), baseRef.current));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  const togglePlay = () => {
    if (pausedAt.current !== null) {
      t0.current += performance.now() - pausedAt.current;
      pausedAt.current = null;
      setPlaying(true);
    } else {
      pausedAt.current = performance.now();
      setPlaying(false);
    }
  };

  // While painting frames, freeze on the frame being edited so clicks are visible.
  useEffect(() => {
    if (!editingFrames || streaming) return;
    pausedAt.current = performance.now();
    t0.current = pausedAt.current - activeFrame * fx.frameMs;
    setPlaying(false);
  }, [editingFrames, activeFrame, fx.frameMs, streaming]);

  // ---- hardware stream loop ---------------------------------------------
  const stopStream = useCallback(async () => {
    if (!streamingRef.current) return;
    streamingRef.current = false;
    setStreaming(false);
    setStreamStats(null);
    // Let the frame in flight land first, or it would overwrite the restore.
    await loopRef.current?.catch(() => {});
    try {
      await fetch("/api/lighting/stream/stop", { method: "POST" });
    } catch {
      /* backend gone; nothing to restore */
    }
  }, []);

  const startStream = async () => {
    if (streamingRef.current) return;
    if (pausedAt.current !== null) togglePlay();
    streamingRef.current = true;
    setStreaming(true);
    loopRef.current = runStreamLoop();
  };

  const runStreamLoop = async () => {
    let frames = 0;
    let windowStart = performance.now();
    while (streamingRef.current) {
      const started = performance.now();
      const colors = renderEffect(fxRef.current, keys, now(), baseRef.current);
      try {
        const res = await fetch("/api/lighting/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ colors }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.detail || `Stream failed (${res.status})`);
        }
        const { write_ms } = await res.json();
        frames++;
        const elapsed = performance.now() - windowStart;
        if (elapsed > 1000) {
          setStreamStats({ fps: (frames * 1000) / elapsed, ms: write_ms });
          frames = 0;
          windowStart = performance.now();
        }
      } catch (err: any) {
        streamingRef.current = false;
        setStreaming(false);
        setStreamStats(null);
        onToast(err.message || "Lost the keyboard while streaming", "error");
        return;
      }
      const wait = 1000 / STREAM_MAX_FPS - (performance.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
  };

  useEffect(() => () => void stopStream(), [stopStream]);

  // ---- frames editing -----------------------------------------------------
  const frame = fx.frames[Math.min(activeFrame, fx.frames.length - 1)] ?? { colors: {} };

  const setFrame = (i: number, colors: Record<string, string>) =>
    update({ frames: fx.frames.map((f, j) => (j === i ? { colors } : f)) });

  const paintKey = (uiKey: string, erase: boolean) => {
    const next = { ...frame.colors };
    if (erase) delete next[uiKey];
    else next[uiKey] = brush;
    setFrame(activeFrame, next);
  };

  const addFrame = (colors: Record<string, string>) => {
    const frames = [...fx.frames];
    frames.splice(activeFrame + 1, 0, { colors: { ...colors } });
    update({ frames });
    setActiveFrame(activeFrame + 1);
  };

  const removeFrame = () => {
    if (fx.frames.length <= 1) return setFrame(0, {});
    update({ frames: fx.frames.filter((_, j) => j !== activeFrame) });
    setActiveFrame(Math.max(0, activeFrame - 1));
  };

  const handleKey = (uiKey: string, multi: boolean) =>
    editingFrames ? paintKey(uiKey, multi) : onSelectKey(uiKey, multi);

  // ---- library --------------------------------------------------------------
  const saveToLibrary = () => {
    const next = [fx, ...library.filter((e) => e.id !== fx.id)];
    setLibrary(next);
    saveEffectLibrary(next);
    onToast(`Saved '${fx.name}' to your effects`);
  };

  const deleteFromLibrary = (id: string) => {
    const next = library.filter((e) => e.id !== id);
    setLibrary(next);
    saveEffectLibrary(next);
  };

  const loadEffect = (e: CustomEffect) => {
    setFx({ ...e });
    setActiveFrame(0);
  };

  const scopeCount = fx.scope?.length ?? 0;
  const animated = isAnimated(fx);

  const frameSwatches = useMemo(
    () =>
      fx.frames.map((f) => {
        const vals = Object.values(f.colors);
        return vals.length ? vals.slice(0, 6) : [];
      }),
    [fx.frames]
  );

  return (
    <div ref={rootRef} className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_400px]">
      {/* ------------------------------ Stage ------------------------------ */}
      <SpotlightCard className="flex flex-col p-4 md:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <input
            value={fx.name}
            onChange={(e) => update({ name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent font-display text-2xl tracking-tightest text-bone outline-none placeholder:text-ink-500"
            placeholder="Name your effect"
            aria-label="Effect name"
          />
          <span className="eyebrow">
            {editingFrames
              ? `Painting frame ${activeFrame + 1}/${fx.frames.length} · Shift-click erases`
              : fx.scope
                ? `Runs on ${scopeCount} keys`
                : "Runs on whole board"}
          </span>
        </div>

        <SvgKeyboardSurface
          keys={keys}
          selectedKeys={editingFrames ? new Set() : selectedKeys}
          displayColors={frameColors}
          onSelectKey={handleKey}
          lite
        />

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-4">
          <button className="btn-ghost" onClick={togglePlay} disabled={streaming}>
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? "Pause" : "Play"}
          </button>

          {streaming ? (
            <ShimmerButton onClick={stopStream}>
              <Square className="h-3.5 w-3.5" /> Stop on keyboard
            </ShimmerButton>
          ) : (
            <ShimmerButton
              onClick={animated ? startStream : () => onCommitStatic(renderEffect(fx, keys, 0, baseColors), `Saved '${fx.name}' to the keyboard`)}
              disabled={!connected}
              title={connected ? undefined : "Connect the keyboard to run effects on it"}
            >
              <Radio className="h-3.5 w-3.5" /> {animated ? "Run on keyboard" : "Save to keyboard"}
            </ShimmerButton>
          )}

          {streamStats && (
            <span className="font-mono text-[11px] text-ink-300">
              <span className="text-[color:var(--accent)]">● live</span> {streamStats.fps.toFixed(1)} fps ·{" "}
              {streamStats.ms.toFixed(0)} ms/frame
            </span>
          )}

          <div className="ml-auto flex items-center gap-2">
            <button className="btn-ghost" onClick={saveToLibrary}>
              <Save className="h-3.5 w-3.5" /> Save effect
            </button>
          </div>
        </div>

        {!connected && (
          <p className="mt-3 font-mono text-[11px] text-ink-400">
            Keyboard offline: the preview above is exactly what will stream once it's connected.
          </p>
        )}

        {/* Library */}
        <div className="mt-6">
          <div className="eyebrow mb-3">Starters &amp; your effects</div>
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((s) => (
              <button key={s.name} className="chip" onClick={() => loadEffect(newEffect(s))}>
                {s.name}
              </button>
            ))}
            {library.map((e) => (
              <span key={e.id} className={cx("chip pr-1.5", e.id === fx.id && "chip-active")}>
                <button onClick={() => loadEffect(e)}>{e.name}</button>
                <button
                  onClick={() => deleteFromLibrary(e.id)}
                  className="ml-1 text-ink-500 hover:text-bone"
                  aria-label={`Delete ${e.name}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button className="chip" onClick={() => loadEffect(newEffect({ name: "Untitled effect" }))}>
              <Plus className="h-3 w-3" /> New
            </button>
          </div>
        </div>
      </SpotlightCard>

      {/* ------------------------------ Controls ------------------------------ */}
      <SpotlightCard className="space-y-6 p-6">
        <div>
          <div className="eyebrow mb-3">Effect</div>
          <div className="grid grid-cols-2 gap-2">
            {EFFECT_KINDS.map((k) => (
              <button
                key={k.kind}
                onClick={() => {
                  const dirs = DIRECTION_OPTIONS[k.kind];
                  update(dirs && !dirs.includes(fx.direction) ? { kind: k.kind, direction: dirs[0] } : { kind: k.kind });
                }}
                className={cx(
                  "rounded-xl border px-3 py-2.5 text-left transition-colors",
                  fx.kind === k.kind
                    ? "border-[color:var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
                    : "border-white/[0.08] hover:border-white/25"
                )}
              >
                <div className="text-sm text-bone">{k.name}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-ink-400">{k.blurb}</div>
              </button>
            ))}
          </div>
        </div>

        {USES_STOPS.includes(fx.kind) && (
          <div>
            <div className="eyebrow mb-3">Colours</div>
            <div className="flex flex-wrap items-center gap-3">
              {fx.colors.map((c, i) => (
                <ColorDot
                  key={i}
                  value={c}
                  onChange={(v) => update({ colors: fx.colors.map((x, j) => (j === i ? v : x)) })}
                  onRemove={fx.colors.length > 1 ? () => update({ colors: fx.colors.filter((_, j) => j !== i) }) : undefined}
                />
              ))}
              {fx.colors.length < 6 && (
                <button
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-white/20 text-ink-400 hover:border-white/50 hover:text-bone"
                  onClick={() => update({ colors: [...fx.colors, fx.colors[fx.colors.length - 1] ?? "#ffffff"] })}
                  aria-label="Add colour"
                >
                  <Plus className="h-4 w-4" />
                </button>
              )}
              {USES_BACKGROUND.includes(fx.kind) && (
                <span className="ml-auto flex items-center gap-2">
                  <span className="eyebrow">Base</span>
                  <ColorDot value={fx.background} onChange={(v) => update({ background: v })} />
                </span>
              )}
            </div>
          </div>
        )}

        {DIRECTION_OPTIONS[fx.kind] && (
          <div>
            <div className="eyebrow mb-3">Direction</div>
            <div className="flex flex-wrap gap-1.5">
              {DIRECTIONS.filter((d) => DIRECTION_OPTIONS[fx.kind]!.includes(d.id)).map((d) => (
                <button
                  key={d.id}
                  className={cx("chip", fx.direction === d.id && "chip-active")}
                  onClick={() => update({ direction: d.id })}
                >
                  {DIRECTION_LABELS[fx.kind]?.[d.id] ?? d.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {editingFrames && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="eyebrow">Frames</span>
              <span className="flex items-center gap-2">
                <Paintbrush className="h-3.5 w-3.5 text-ink-400" />
                <ColorDot value={brush} onChange={setBrush} />
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {fx.frames.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setActiveFrame(i)}
                  className={cx(
                    "flex h-12 w-12 flex-col items-center justify-center gap-1 rounded-lg border font-mono text-[10px]",
                    i === activeFrame ? "border-[color:var(--accent)] text-bone" : "border-white/[0.1] text-ink-400"
                  )}
                >
                  {i + 1}
                  <span className="flex gap-0.5">
                    {frameSwatches[i].map((c, j) => (
                      <span key={j} className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />
                    ))}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button className="chip" onClick={() => addFrame({})}>
                <Plus className="h-3 w-3" /> Blank
              </button>
              <button className="chip" onClick={() => addFrame(frame.colors)}>
                <Copy className="h-3 w-3" /> Duplicate
              </button>
              <button className="chip" onClick={() => setFrame(activeFrame, { ...baseColors })}>
                Use current design
              </button>
              <button
                className="chip"
                onClick={() => setFrame(activeFrame, Object.fromEntries(keys.map((k) => [k.ui_key.toLowerCase(), brush])))}
              >
                Fill
              </button>
              <button className="chip" onClick={() => setFrame(activeFrame, {})}>
                <Eraser className="h-3 w-3" /> Clear
              </button>
              <button className="chip" onClick={removeFrame}>
                <Trash2 className="h-3 w-3" /> Delete
              </button>
            </div>
            <div className="flex items-center gap-3">
              <Slider
                label="Frame time"
                value={fx.frameMs}
                min={80}
                max={2000}
                step={20}
                format={(v) => `${v} ms`}
                onChange={(v) => update({ frameMs: v })}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-ink-300">
              <input type="checkbox" checked={fx.fade} onChange={(e) => update({ fade: e.target.checked })} />
              Crossfade between frames
            </label>
            <button className="btn-ghost w-full justify-center" onClick={togglePlay}>
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? "Back to editing" : "Play animation"}
            </button>
          </div>
        )}

        {!editingFrames && (
          <div className="space-y-4">
            {fx.kind !== "gradient" && (
              <Slider
                label="Speed"
                value={fx.speed}
                min={0.1}
                max={4}
                step={0.05}
                format={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => update({ speed: v })}
              />
            )}
            {fx.kind !== "breathe" && (
              <Slider
                label={SCALE_LABELS[fx.kind] ?? "Size"}
                value={fx.scale}
                min={0.25}
                max={3}
                step={0.05}
                format={(v) => `${v.toFixed(2)}×`}
                onChange={(v) => update({ scale: v })}
              />
            )}
          </div>
        )}

        <Slider
          label="Brightness"
          value={fx.brightness}
          min={0.05}
          max={1}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => update({ brightness: v })}
        />

        <div>
          <div className="eyebrow mb-3">Keys</div>
          <div className="flex flex-wrap gap-1.5">
            <button className={cx("chip", !fx.scope && "chip-active")} onClick={() => update({ scope: null })}>
              Whole board
            </button>
            <button
              className={cx("chip", fx.scope && "chip-active")}
              onClick={() => update({ scope: [...selectedKeys] })}
              disabled={selectedKeys.size === 0}
              title="Select keys on the board, then click to limit the effect to them"
            >
              Selected keys ({fx.scope ? scopeCount : selectedKeys.size})
            </button>
          </div>
          {fx.scope && !editingFrames && (
            <p className="mt-2 text-[11px] text-ink-400">
              Other keys keep your saved design. Click keys above, then press again to update.
            </p>
          )}
        </div>
      </SpotlightCard>
    </div>
  );
}
