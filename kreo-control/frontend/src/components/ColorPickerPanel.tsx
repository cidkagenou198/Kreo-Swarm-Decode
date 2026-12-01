import { useState } from "react";
import { Pipette, ArrowUpRight } from "lucide-react";
import { Magnetic, ShimmerButton, SpotlightCard, cx } from "./ui/primitives";

interface ColorPickerPanelProps {
  currentColor: string;
  onChangeColor: (color: string) => void;
  onApplyToSelection: () => void;
  onApplyToAll: () => void;
  selectedCount: number;
  autoApply?: boolean;
}

const DEFAULT_SWATCHES = [
  "#FF0033",
  "#FF5500",
  "#FFCC00",
  "#00FF66",
  "#00E5FF",
  "#0066FF",
  "#7B2CBF",
  "#FF00AA",
  "#FFFFFF",
  "#000000",
];

const THEME_PALETTES: { name: string; colors: string[] }[] = [
  { name: "Cyberpunk", colors: ["#00E5FF", "#FF007F", "#FFE600", "#7B2CBF"] },
  { name: "Synthwave", colors: ["#FF00AA", "#9D4EDD", "#3A0CA3", "#4CC9F0"] },
  { name: "Oceanic", colors: ["#0077B6", "#00B4D8", "#90E0EF", "#03045E"] },
  { name: "Toxic Matrix", colors: ["#00FF66", "#39FF14", "#0D5C22", "#003B14"] },
];

const isValidHex = (c: string) => /^#[0-9A-Fa-f]{6}$/.test(c);

export function ColorPickerPanel({
  currentColor,
  onChangeColor,
  onApplyToSelection,
  onApplyToAll,
  selectedCount,
  autoApply = true,
}: ColorPickerPanelProps) {
  const [recentColors, setRecentColors] = useState<string[]>(["#00E5FF", "#FF00AA", "#00FF66", "#FFCC00"]);
  const [hexDraft, setHexDraft] = useState<string | null>(null);

  const handleSelectColor = (color: string) => {
    onChangeColor(color);
    if (!recentColors.includes(color) && color !== "#000000") {
      setRecentColors((prev) => [color, ...prev.slice(0, 7)]);
    }
  };

  const safeColor = isValidHex(currentColor) ? currentColor : "#FF0000";

  return (
    <SpotlightCard className="h-full p-6 md:p-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,240px)_1fr]">
        {/* Big live swatch */}
        <div className="space-y-4">
          <label
            className="group relative block aspect-square w-full overflow-hidden rounded-[18px] border border-white/10"
            style={{ background: safeColor, boxShadow: `0 30px 80px -30px ${safeColor}` }}
            data-cursor
          >
            <input
              type="color"
              value={safeColor}
              onChange={(e) => handleSelectColor(e.target.value.toUpperCase())}
              className="absolute inset-0 h-full w-full opacity-0"
              title="Open colour picker"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-white/10" />
            <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.18em] text-white/80">
              <span>Pick</span>
              <Pipette className="h-3.5 w-3.5 transition-transform duration-500 group-hover:rotate-[-25deg]" />
            </div>
          </label>

          <div className="flex items-baseline gap-1 border-b border-white/10 pb-2 focus-within:border-[color:var(--accent)]">
            <span className="font-mono text-2xl text-ink-500">#</span>
            <input
              type="text"
              value={hexDraft ?? currentColor.replace("#", "")}
              onChange={(e) => {
                const val = e.target.value.trim().replace("#", "");
                if (!/^[0-9A-Fa-f]{0,6}$/.test(val)) return;
                setHexDraft(val);
                if (val.length === 6) handleSelectColor(`#${val.toUpperCase()}`);
              }}
              onBlur={() => setHexDraft(null)}
              className="w-full bg-transparent font-mono text-2xl uppercase tracking-wider text-bone focus:outline-none"
              maxLength={6}
              spellCheck={false}
            />
          </div>
        </div>

        <div className="flex flex-col gap-7">
          <div>
            <div className="eyebrow mb-3">Swatches</div>
            <div className="flex flex-wrap gap-2.5">
              {DEFAULT_SWATCHES.map((color) => {
                const isCurrent = currentColor.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    onClick={() => handleSelectColor(color)}
                    title={color === "#000000" ? "LED off" : color}
                    className={cx(
                      "h-9 w-9 rounded-full border transition-transform duration-300 hover:scale-110",
                      isCurrent ? "scale-110 border-white ring-2 ring-white/30 ring-offset-2 ring-offset-ink-900" : "border-white/10"
                    )}
                    style={{
                      background: color,
                      boxShadow: isCurrent && color !== "#000000" ? `0 0 22px ${color}` : undefined,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div>
            <div className="eyebrow mb-3">Palettes</div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {THEME_PALETTES.map((theme) => (
                <div key={theme.name} className="rounded-xl border border-white/[0.06] p-2.5">
                  <div className="flex h-7 overflow-hidden rounded-md">
                    {theme.colors.map((c) => (
                      <button
                        key={c}
                        onClick={() => handleSelectColor(c)}
                        style={{ background: c }}
                        className="flex-1 transition-[flex] duration-500 hover:flex-[2.2]"
                        title={`${theme.name}: ${c}`}
                      />
                    ))}
                  </div>
                  <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-400">{theme.name}</div>
                </div>
              ))}
            </div>
          </div>

          {recentColors.length > 0 && (
            <div>
              <div className="eyebrow mb-3">Recent</div>
              <div className="flex flex-wrap gap-2">
                {recentColors.map((color, idx) => (
                  <button
                    key={`${color}-${idx}`}
                    onClick={() => handleSelectColor(color)}
                    style={{ background: color }}
                    className="h-6 w-6 rounded-md border border-white/10 transition-transform hover:scale-110"
                    title={color}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="mt-auto flex flex-wrap gap-3 pt-2">
            <Magnetic strength={0.2}>
              <ShimmerButton onClick={onApplyToSelection} disabled={selectedCount === 0}>
                {autoApply ? "Apply" : "Stage"} to {selectedCount} key{selectedCount === 1 ? "" : "s"}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </ShimmerButton>
            </Magnetic>
            <button onClick={onApplyToAll} className="btn-ghost">
              Fill entire board
            </button>
          </div>
        </div>
      </div>
    </SpotlightCard>
  );
}
