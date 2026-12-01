import { Undo2, Redo2, Save, RotateCcw, Check, Zap, Paintbrush, MousePointer2 } from "lucide-react";
import { Magnetic, ShimmerButton, SpotlightCard, cx } from "./ui/primitives";

/* ================================================================== */
/* Studio toolbar — tool mode, live sync, history, commit             */
/* ================================================================== */
interface StudioToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  stagedCount: number;
  onSaveToKeyboard: () => void;
  onDiscardChanges: () => void;
  isSyncing: boolean;
  autoApply: boolean;
  onToggleAutoApply: () => void;
  paintMode: boolean;
  onTogglePaintMode: () => void;
}

export function StudioToolbar({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  stagedCount,
  onSaveToKeyboard,
  onDiscardChanges,
  isSyncing,
  autoApply,
  onToggleAutoApply,
  paintMode,
  onTogglePaintMode,
}: StudioToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Segmented tool switch */}
      <div className="relative flex rounded-full border border-white/[0.08] bg-white/[0.02] p-1">
        <span
          className="absolute inset-y-1 w-[calc(50%-4px)] rounded-full bg-white/[0.08] transition-transform duration-500 ease-[cubic-bezier(.7,0,.2,1)]"
          style={{ transform: `translateX(${paintMode ? "100%" : "0%"})` }}
        />
        <button
          onClick={() => paintMode && onTogglePaintMode()}
          className={cx(
            "relative z-10 flex w-24 items-center justify-center gap-1.5 rounded-full py-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] transition-colors",
            !paintMode ? "text-bone" : "text-ink-400 hover:text-ink-300"
          )}
          title="Select mode: click keys to select"
        >
          <MousePointer2 className="h-3 w-3" /> Select
        </button>
        <button
          onClick={() => !paintMode && onTogglePaintMode()}
          className={cx(
            "relative z-10 flex w-24 items-center justify-center gap-1.5 rounded-full py-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] transition-colors",
            paintMode ? "text-bone" : "text-ink-400 hover:text-ink-300"
          )}
          title="Paint mode: clicking a key paints it immediately"
        >
          <Paintbrush className="h-3 w-3" /> Paint
        </button>
      </div>

      {/* Live sync switch */}
      <button
        onClick={onToggleAutoApply}
        className={cx("chip", autoApply && "chip-active")}
        title={
          autoApply
            ? "Live sync ON: changes are written to the keyboard immediately"
            : "Live sync OFF: changes are staged until you save"
        }
      >
        <span className="relative flex h-2 w-2">
          {autoApply && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[color:var(--accent)] opacity-60" />
          )}
          <span
            className={cx(
              "relative inline-flex h-2 w-2 rounded-full",
              autoApply ? "bg-[color:var(--accent)]" : "bg-ink-500"
            )}
          />
        </span>
        Live sync {autoApply ? "on" : "off"}
      </button>

      {/* History */}
      <div className="flex items-center rounded-full border border-white/[0.08] bg-white/[0.02] p-0.5">
        <button
          onClick={onUndo}
          disabled={!canUndo}
          className="rounded-full p-2 text-ink-300 transition hover:bg-white/[0.06] hover:text-bone disabled:opacity-25 disabled:hover:bg-transparent"
          title="Undo (Ctrl+Z)"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={onRedo}
          disabled={!canRedo}
          className="rounded-full p-2 text-ink-300 transition hover:bg-white/[0.06] hover:text-bone disabled:opacity-25 disabled:hover:bg-transparent"
          title="Redo (Ctrl+Y)"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {stagedCount > 0 && (
        <button onClick={onDiscardChanges} disabled={isSyncing} className="btn-ghost" title="Discard staged edits">
          <RotateCcw className="h-3 w-3" /> Discard {stagedCount}
        </button>
      )}

      <Magnetic strength={0.25}>
        <ShimmerButton
          onClick={onSaveToKeyboard}
          disabled={isSyncing || stagedCount === 0}
          active={stagedCount > 0}
          title="Write staged per-key lighting to keyboard (Ctrl+S)"
        >
          {isSyncing ? (
            <>Writing…</>
          ) : stagedCount > 0 ? (
            <>
              <Save className="h-3.5 w-3.5" /> Save {stagedCount} to board
            </>
          ) : (
            <>
              <Check className="h-3.5 w-3.5" /> In sync
            </>
          )}
        </ShimmerButton>
      </Magnetic>
    </div>
  );
}

/* ================================================================== */
/* Preset grid — lighting pattern generators as spotlight cards       */
/* ================================================================== */
export interface PresetDef {
  id: string;
  name: string;
  blurb: string;
  preview: (accent: string) => string;
  onApply: () => void;
}

export function PresetGrid({
  presets,
  activePattern,
  accent,
}: {
  presets: PresetDef[];
  activePattern: string | null;
  accent: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {presets.map((p, i) => {
        const active = activePattern === p.id;
        return (
          <button key={p.id} onClick={p.onApply} className="preset-card group text-left">
            <SpotlightCard
              className={cx(
                "h-full p-5 transition-[border-color,transform] duration-500 group-hover:-translate-y-1",
                active && "!border-[color:var(--accent)]"
              )}
            >
              <div className="flex items-start justify-between">
                <span className="font-mono text-[10px] text-ink-400">{String(i + 1).padStart(2, "0")}</span>
                {active ? (
                  <span className="flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.18em] text-[color:var(--accent)]">
                    <Zap className="h-3 w-3" /> Active
                  </span>
                ) : (
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-ink-500 opacity-0 transition-opacity group-hover:opacity-100">
                    Apply →
                  </span>
                )}
              </div>
              <div
                className="mt-6 h-14 w-full rounded-xl transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                style={{ background: p.preview(accent), boxShadow: active ? `0 0 40px -10px ${accent}` : undefined }}
              />
              <div className="mt-5 font-display text-lg font-medium tracking-tight text-bone">{p.name}</div>
              <div className="mt-1 text-[12.5px] leading-snug text-ink-400">{p.blurb}</div>
            </SpotlightCard>
          </button>
        );
      })}
    </div>
  );
}
