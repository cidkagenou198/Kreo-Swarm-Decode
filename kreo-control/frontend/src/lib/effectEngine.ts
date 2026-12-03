/**
 * Custom effect engine: renders a user-designed effect to a per-key colour map.
 *
 * Pure functions only. The same `renderEffect` drives the on-screen preview and
 * the frames streamed to the keyboard, so what you see is what the LEDs get.
 */
import { KeyLedInfo } from "../types";
import { SWARM75_SVG_PATHS } from "./svgPaths";
import { hexToRgb, rgbToHex, hsvToRgb } from "./lightingEffects";

export type EffectKind =
  | "wave"
  | "gradient"
  | "breathe"
  | "rainbow"
  | "ripple"
  | "scanner"
  | "twinkle"
  | "fire"
  | "plasma"
  | "rain"
  | "vortex"
  | "heartbeat"
  | "storm"
  | "frames";

export type EffectDirection = "right" | "left" | "down" | "up" | "out" | "in";

export interface EffectFrame {
  /** ui_key -> #rrggbb. Keys missing from a frame are dark. */
  colors: Record<string, string>;
}

export interface CustomEffect {
  id: string;
  name: string;
  kind: EffectKind;
  /** Colour stops (2–6). */
  colors: string[];
  /** Colour behind sparse effects (ripple, scanner, twinkle). */
  background: string;
  /** Cycles per ~4 s at 1.0. */
  speed: number;
  direction: EffectDirection;
  /** Wavelength / spread multiplier. */
  scale: number;
  /** 0..1 */
  brightness: number;
  /** ui_keys the effect runs on; null = whole board. */
  scope: string[] | null;
  frames: EffectFrame[];
  frameMs: number;
  /** Crossfade between frames. */
  fade: boolean;
}

export const EFFECT_KINDS: { kind: EffectKind; name: string; blurb: string }[] = [
  { kind: "wave", name: "Wave", blurb: "Gradient flowing across the board" },
  { kind: "gradient", name: "Gradient", blurb: "Static blend between your colours" },
  { kind: "breathe", name: "Breathe", blurb: "Fades in and out, stepping through colours" },
  { kind: "rainbow", name: "Spectrum", blurb: "Full hue cycle along a direction" },
  { kind: "ripple", name: "Ripple", blurb: "Rings expanding from the centre" },
  { kind: "scanner", name: "Scanner", blurb: "A bar sweeping back and forth" },
  { kind: "twinkle", name: "Twinkle", blurb: "Random keys sparkle and fade" },
  { kind: "fire", name: "Fire", blurb: "Flames licking up from the spacebar" },
  { kind: "plasma", name: "Plasma", blurb: "Liquid colour fields drifting into each other" },
  { kind: "rain", name: "Rain", blurb: "Drops streaking down with glowing trails" },
  { kind: "vortex", name: "Vortex", blurb: "Spiral arms spinning around the centre" },
  { kind: "heartbeat", name: "Heartbeat", blurb: "A lub-dub pulse radiating outward" },
  { kind: "storm", name: "Storm", blurb: "Lightning strikes with a lingering afterglow" },
  { kind: "frames", name: "Frames", blurb: "Paint your own per-key animation" },
];

export function newEffect(partial: Partial<CustomEffect> = {}): CustomEffect {
  return {
    id: `fx_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: "Untitled effect",
    kind: "wave",
    colors: ["#c8ff3d", "#00e5ff", "#7a5cff"],
    background: "#05060a",
    speed: 1,
    direction: "right",
    scale: 1,
    brightness: 1,
    scope: null,
    frames: [{ colors: {} }],
    frameMs: 400,
    fade: true,
    ...partial,
  };
}

// --------------------------------------------------------------------------
// Geometry: normalised key centres from the SVG art (x,y in 0..1)
// --------------------------------------------------------------------------

export interface KeyPoint {
  x: number;
  y: number;
}

function pathBounds(d: string): [number, number, number, number] {
  const tokens = d.match(/[MHVhvZz]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  let x = 0;
  let y = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let cmd = "";
  const mark = () => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/[A-Za-z]/.test(t)) {
      cmd = t;
      if (cmd === "M") {
        x = parseFloat(tokens[++i]);
        y = parseFloat(tokens[++i]);
        mark();
      }
      continue;
    }
    const n = parseFloat(t);
    if (cmd === "h") x += n;
    else if (cmd === "v") y += n;
    else if (cmd === "H") x = n;
    else if (cmd === "V") y = n;
    mark();
  }
  return [minX, minY, maxX, maxY];
}

let _points: Record<string, KeyPoint> | null = null;

/** svg_id -> normalised centre. */
export function keyPoints(): Record<string, KeyPoint> {
  if (_points) return _points;
  const raw: Record<string, [number, number]> = {};
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [id, d] of Object.entries(SWARM75_SVG_PATHS)) {
    const [x0, y0, x1, y1] = pathBounds(d);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    raw[id] = [cx, cy];
    minX = Math.min(minX, cx);
    maxX = Math.max(maxX, cx);
    minY = Math.min(minY, cy);
    maxY = Math.max(maxY, cy);
  }
  const w = maxX - minX || 1;
  const h = maxY - minY || 1;
  _points = {};
  for (const [id, [cx, cy]] of Object.entries(raw)) {
    _points[id] = { x: (cx - minX) / w, y: (cy - minY) / h };
  }
  return _points;
}

// --------------------------------------------------------------------------
// Colour helpers
// --------------------------------------------------------------------------

type RGB = [number, number, number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const frac = (v: number) => v - Math.floor(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Sample colour stops at p. `cyclic` wraps the last stop back to the first. */
function sampleStops(stops: RGB[], p: number, cyclic: boolean): RGB {
  if (stops.length === 0) return [0, 0, 0];
  if (stops.length === 1) return stops[0];
  if (cyclic) {
    const s = frac(p) * stops.length;
    const i = Math.floor(s) % stops.length;
    return mix(stops[i], stops[(i + 1) % stops.length], s - Math.floor(s));
  }
  const s = clamp01(p) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(s));
  return mix(stops[i], stops[i + 1], s - i);
}

/** Position of a key along the effect direction, 0..1. */
function axis(pt: KeyPoint, dir: EffectDirection): number {
  // Board aspect is ~2.6:1, so radial distance is aspect-corrected.
  const dx = (pt.x - 0.5) * 2.6;
  const dy = pt.y - 0.5;
  const r = Math.min(1, Math.hypot(dx, dy) / 1.4);
  switch (dir) {
    case "right":
      return pt.x;
    case "left":
      return 1 - pt.x;
    case "down":
      return pt.y;
    case "up":
      return 1 - pt.y;
    case "out":
      return r;
    case "in":
      return 1 - r;
  }
}

/** Deterministic 0..1 hash for (key, n). */
function hash(key: string, n: number): number {
  let h = 2166136261 ^ n;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967295;
}

/** Deterministic 0..1 hash for an integer lattice point. */
function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smooth 2-D value noise, 0..1. */
function noise2(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const top = lerp(hash2(ix, iy, seed), hash2(ix + 1, iy, seed), fx);
  const bot = lerp(hash2(ix, iy + 1, seed), hash2(ix + 1, iy + 1, seed), fx);
  return lerp(top, bot, fy);
}

/** Board aspect (~2.6:1): multiply x by this to get square-ish units. */
const ASPECT = 2.6;

// --------------------------------------------------------------------------
// Renderer
// --------------------------------------------------------------------------

function renderKey(fx: CustomEffect, uiKey: string, pt: KeyPoint, tMs: number, stops: RGB[], bg: RGB): RGB {
  const cycles = (tMs / 4000) * fx.speed; // animation phase, in cycles
  const scale = Math.max(0.1, fx.scale);
  const a = axis(pt, fx.direction);

  switch (fx.kind) {
    case "gradient":
      return sampleStops(stops, a, false);

    case "wave":
      return sampleStops(stops, a / scale - cycles, true);

    case "rainbow": {
      const [r, g, b] = hsvToRgb(frac(a / scale - cycles) * 360, 1, 1);
      return [r, g, b];
    }

    case "breathe": {
      const i = Math.floor(cycles) % Math.max(1, stops.length);
      const level = Math.sin(frac(cycles) * Math.PI) ** 2;
      return mix(bg, stops[i] ?? bg, level);
    }

    case "ripple": {
      // A new ring every cycle; each ring travels outward over 1.5 cycles.
      let level = 0;
      let color = stops[0] ?? bg;
      const width = 0.12 * scale;
      for (let k = 0; k < 2; k++) {
        const n = Math.floor(cycles) - k;
        const ringPos = (cycles - n) / 1.5;
        const d = Math.abs(axis(pt, "out") - ringPos);
        const l = clamp01(1 - d / width) * clamp01(1 - ringPos);
        if (l > level) {
          level = l;
          color = stops[((n % stops.length) + stops.length) % stops.length] ?? bg;
        }
      }
      return mix(bg, color, level);
    }

    case "scanner": {
      // Ping-pong head position with a fading trail behind it.
      const phase = frac(cycles / 2) * 2;
      const head = phase < 1 ? phase : 2 - phase;
      const goingFwd = phase < 1;
      const behind = goingFwd ? head - a : a - head;
      const width = 0.06 * scale;
      const trail = 0.35 * scale;
      let level = 0;
      if (Math.abs(a - head) < width) level = 1;
      else if (behind > 0 && behind < trail) level = (1 - behind / trail) ** 2;
      return mix(bg, sampleStops(stops, a, false), level);
    }

    case "twinkle": {
      // Each key gets a random phase; it flashes briefly once per cycle.
      const slot = cycles * 1.5 + hash(uiKey, 7) * 1.5;
      const n = Math.floor(slot);
      const active = hash(uiKey, n) < 0.35 * scale;
      if (!active) return bg;
      const life = frac(slot);
      const level = life < 0.15 ? life / 0.15 : (1 - (life - 0.15) / 0.85) ** 2;
      return mix(bg, stops[Math.floor(hash(uiKey, n + 99) * stops.length)] ?? bg, level);
    }

    case "fire": {
      // Heat rises from the bottom row; scrolling noise makes the flame tips flicker.
      // Stops run from the flame's cool edge to its white-hot core.
      const rise = cycles * 2.5;
      const n = noise2(pt.x * ASPECT * 2.2, pt.y * 2.5 + rise, 1) * 0.65 + noise2(pt.x * ASPECT * 5, pt.y * 5 + rise * 1.8, 2) * 0.35;
      const heat = clamp01(pt.y * 1.15 * scale - 0.35 + (n - 0.5) * 1.1);
      return mix(bg, sampleStops(stops, heat, false), clamp01(heat * 2.2));
    }

    case "plasma": {
      // Classic demoscene plasma: overlapping sine fields, read through the stops.
      const X = (pt.x * ASPECT * 3) / scale;
      const Y = (pt.y * 3) / scale;
      const t = cycles * Math.PI * 2;
      const v =
        Math.sin(X + t) +
        Math.sin(Y * 1.3 - t * 0.8) +
        Math.sin((X + Y) * 0.7 + t * 0.6) +
        Math.sin(Math.hypot(X - 3.9, Y - 1.5) * 1.4 - t * 1.1);
      return sampleStops(stops, v / 8 + 0.5 + cycles * 0.15, true);
    }

    case "rain": {
      // Lanes perpendicular to the fall direction; each lane drops at its own pace.
      // First stop colours the drop head, later stops the fading trail.
      const dir: EffectDirection = fx.direction === "out" || fx.direction === "in" ? "down" : fx.direction;
      const vertical = dir === "down" || dir === "up";
      const a = axis(pt, dir);
      const lane = Math.round((vertical ? pt.x : pt.y) * (vertical ? 15 : 5));
      const trail = 0.7;
      let level = 0;
      let tint = stops[0] ?? bg;
      for (let drop = 0; drop < 2; drop++) {
        if (drop === 1 && hash2(lane, 7, 3) > 0.5 * scale) continue;
        const pace = 0.7 + hash2(lane, drop, 4) * 0.8;
        const head = frac(cycles * pace + hash2(lane, drop, 5)) * (1 + trail + 0.2) - 0.1;
        const d = head - a; // distance behind the head
        if (d < -0.08 || d > trail) continue;
        const l = d < 0 ? 1 + d / 0.08 : (1 - d / trail) ** 1.6;
        if (l > level) {
          level = l;
          tint = sampleStops(stops, clamp01(d / trail), false);
        }
      }
      return mix(bg, tint, level);
    }

    case "vortex": {
      // Spiral arms: angle around the centre plus a radial twist, spinning over time.
      const dx = (pt.x - 0.5) * ASPECT;
      const dy = pt.y - 0.5;
      const spin = fx.direction === "left" ? -1 : 1;
      const angle = Math.atan2(dy, dx) / (Math.PI * 2);
      const r = Math.hypot(dx, dy);
      return sampleStops(stops, angle * spin + r / (1.8 * scale) - cycles * spin, true);
    }

    case "heartbeat": {
      // Two beats per cycle (lub-dub), each a ring that fades as it travels out.
      const r = axis(pt, "out");
      const delay = r * 0.35 * scale;
      const phase = cycles - delay;
      const beat = Math.floor(phase);
      const p = phase - beat;
      const pulse = (c: number, w: number) => Math.exp(-(((p - c) / w) ** 2));
      const level = Math.max(pulse(0.05, 0.05), 0.65 * pulse(0.24, 0.05)) * (1 - r * 0.55);
      const color = stops[((beat % stops.length) + stops.length) % stops.length] ?? bg;
      return mix(bg, color, clamp01(level));
    }

    case "storm": {
      // Each slot may hold one strike at a random column: a bright double flash
      // that decays, plus a faint sheet glow across the whole board.
      let level = 0;
      let color = stops[0] ?? bg;
      const slots = cycles * 1.6;
      for (let k = 0; k < 2; k++) {
        const n = Math.floor(slots) - k;
        if (hash2(n, 0, 6) > 0.55 * scale + 0.15) continue;
        const life = slots - n; // 0..2: lets a strike's glow carry into the next slot
        const flash = life < 0.04 ? 1 : life < 0.09 ? 0.25 : life < 0.14 ? 0.85 : Math.exp(-(life - 0.14) * 4);
        const cx = 0.1 + hash2(n, 1, 6) * 0.8;
        const bolt = Math.exp(-((((pt.x - cx) * ASPECT) / 0.45) ** 2)) * (0.75 + 0.25 * noise2(pt.y * 6, n, 7));
        const l = flash * Math.max(bolt, 0.18);
        if (l > level) {
          level = l;
          color = sampleStops(stops, hash2(n, 2, 6), false);
        }
      }
      return mix(bg, color, clamp01(level));
    }

    case "frames": {
      const frames = fx.frames.length ? fx.frames : [{ colors: {} }];
      const pos = tMs / Math.max(50, fx.frameMs);
      const i = Math.floor(pos) % frames.length;
      const cur = rgbOf(frames[i].colors[uiKey]);
      if (!fx.fade) return cur;
      const next = rgbOf(frames[(i + 1) % frames.length].colors[uiKey]);
      return mix(cur, next, frac(pos));
    }
  }
}

const rgbOf = (hex: string | undefined): RGB => (hex ? (hexToRgb(hex) as RGB) : [0, 0, 0]);

/**
 * Render one frame of `fx` at time `tMs`.
 * Keys outside `fx.scope` keep their colour from `base`.
 */
export function renderEffect(
  fx: CustomEffect,
  keys: KeyLedInfo[],
  tMs: number,
  base: Record<string, string> = {}
): Record<string, string> {
  const pts = keyPoints();
  const stops = (fx.colors.length ? fx.colors : ["#ffffff"]).map((c) => hexToRgb(c) as RGB);
  const bg = hexToRgb(fx.background) as RGB;
  const scope = fx.scope ? new Set(fx.scope) : null;
  const k = clamp01(fx.brightness);
  const out: Record<string, string> = {};

  for (const key of keys) {
    const id = key.ui_key.toLowerCase();
    if (scope && !scope.has(id)) {
      if (base[id]) out[id] = base[id];
      continue;
    }
    const pt = pts[key.svg_id] ?? { x: 0.5, y: 0.5 };
    const [r, g, b] = renderKey(fx, id, pt, tMs, stops, bg);
    out[id] = rgbToHex(Math.round(r * k), Math.round(g * k), Math.round(b * k));
  }
  return out;
}

/** True when the effect is time-dependent (needs streaming, not a single write). */
export const isAnimated = (fx: CustomEffect) =>
  fx.kind !== "gradient" && !(fx.kind === "frames" && fx.frames.length < 2);

// --------------------------------------------------------------------------
// Persistence (local library)
// --------------------------------------------------------------------------

const LIBRARY_KEY = "kreo.effects.v1";

export function loadEffectLibrary(): CustomEffect[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LIBRARY_KEY) || "[]");
    return Array.isArray(raw) ? raw.map((e) => newEffect(e)) : [];
  } catch {
    return [];
  }
}

export function saveEffectLibrary(list: CustomEffect[]): void {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
}
