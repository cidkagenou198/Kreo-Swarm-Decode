import { useEffect, useState, useRef, CSSProperties } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import {
  RefreshCw,
  Wifi,
  Usb,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  Check,
  Cpu,
  X,
  ArrowUpRight,
  ArrowDown,
} from "lucide-react";
import {
  DeviceStatusResponse,
  DeviceDiagnostics,
  KeyLedInfo,
  LightingState,
  KeyboardProfile,
  ProfilesListResponse,
} from "./types";
import { SvgKeyboardSurface } from "./components/SvgKeyboardSurface";
import { StudioToolbar, PresetGrid, PresetDef } from "./components/BoardActionsBar";
import { ColorPickerPanel } from "./components/ColorPickerPanel";
import { ProfileModal } from "./components/ProfileModal";
import { EffectStudio } from "./components/EffectStudio";
import {
  Aurora,
  Grain,
  Magnetic,
  Marquee,
  NumberTicker,
  SectionLabel,
  SplitReveal,
  SpotlightCard,
  cx,
} from "./components/ui/primitives";
import {
  generateGamerHighlight,
  generateRainbowWave,
  generateTwoColorSplit,
  generateGravaStarFluidWave,
  generateCyberpunkGlitch,
} from "./lib/lightingEffects";

/** UI accent follows the picked LED colour, with a fallback when it is too dark to read. */
function accentFor(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#c8ff3d";
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum < 0.12 ? "#c8ff3d" : hex;
}

const QUICK_GROUPS: { id: string; label: string }[] = [
  { id: "all", label: "All" },
  { id: "wasd", label: "WASD" },
  { id: "arrows", label: "Arrows" },
  { id: "numbers", label: "1 – 0" },
  { id: "functions", label: "F1 – F12" },
  { id: "modifiers", label: "Mods" },
];

async function parseResponse<T>(res: Response, fallbackError: string): Promise<T> {
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text && text.trim() ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const detail =
      parsed?.detail ||
      (res.status === 502 || res.status === 504
        ? "Backend server offline (port 8000). Please start backend service."
        : `${fallbackError} (${res.status})`);
    throw new Error(detail);
  }

  if (parsed === null) {
    throw new Error("Empty response from backend service");
  }

  return parsed as T;
}

async function safeFetchJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || !text.trim()) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export default function App() {
  const [backendOnline, setBackendOnline] = useState<boolean>(true);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatusResponse | null>(null);
  const [lightingState, setLightingState] = useState<LightingState | null>(null);
  const [keys, setKeys] = useState<KeyLedInfo[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set(["w", "a", "s", "d"]));

  // Profile Management State
  const [profiles, setProfiles] = useState<KeyboardProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(false);
  const [profileModalCreate, setProfileModalCreate] = useState<boolean>(false);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState<boolean>(false);
  const [isDiagOpen, setIsDiagOpen] = useState<boolean>(false);
  const [diagnostics, setDiagnostics] = useState<DeviceDiagnostics | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Staged Editing & History Stack
  const [hardwareColors, setHardwareColors] = useState<Record<string, string>>({});
  const [stagedEdits, setStagedEdits] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<Record<string, string>[]>([{}]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);

  // Active lighting control state
  const [currentColor, setCurrentColor] = useState<string>("#00FF66");
  const [targetBrightness, setTargetBrightness] = useState<number>(4);
  const [autoApply, setAutoApply] = useState<boolean>(true);
  const [paintMode, setPaintMode] = useState<boolean>(false);
  const [activePattern, setActivePattern] = useState<string | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [pulse, setPulse] = useState<number>(0);
  const [feedback, setFeedback] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setFeedback({ message, type });
    setTimeout(() => setFeedback(null), 3500);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsProfileDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const pushToHistory = (newEdits: Record<string, string>) => {
    setStagedEdits(newEdits);
    const updatedHistory = history.slice(0, historyIndex + 1);
    updatedHistory.push(newEdits);
    setHistory(updatedHistory);
    setHistoryIndex(updatedHistory.length - 1);
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      const prevIdx = historyIndex - 1;
      setHistoryIndex(prevIdx);
      setStagedEdits(history[prevIdx]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const nextIdx = historyIndex + 1;
      setHistoryIndex(nextIdx);
      setStagedEdits(history[nextIdx]);
    }
  };

  const fetchAll = async () => {
    try {
      setLoading(true);
      const [devData, state, keyList, pData, diagData] = await Promise.all([
        safeFetchJson<DeviceStatusResponse>("/api/device/status"),
        safeFetchJson<LightingState>("/api/lighting/state"),
        safeFetchJson<KeyLedInfo[]>("/api/lighting/per-key"),
        safeFetchJson<ProfilesListResponse>("/api/profiles"),
        safeFetchJson<DeviceDiagnostics>("/api/device/diagnostics"),
      ]);

      if (!devData) {
        setBackendOnline(false);
        setFeedback({
          message: "Backend server offline (port 8000). Please run start-app.bat to connect.",
          type: "error",
        });
        return;
      }

      setBackendOnline(true);
      setDeviceStatus(devData);
      if (diagData) {
        setDiagnostics(diagData);
      }

      if (state) {
        setLightingState(state);
        setTargetBrightness(state.brightness);
        if (state.color) {
          setCurrentColor(state.color);
        }
      }

      if (keyList && keyList.length > 0) {
        setKeys(keyList);
        const hwMap: Record<string, string> = {};
        for (const k of keyList) {
          hwMap[k.ui_key.toLowerCase()] = k.color;
        }
        setHardwareColors(hwMap);
      }

      if (pData) {
        setProfiles(pData.profiles);
        setActiveProfileId(pData.active_profile_id);
      }
    } catch (err: any) {
      setBackendOnline(false);
      showToast(err.message || "Failed to sync with keyboard", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  useEffect(() => {
    if (!backendOnline) {
      const interval = setInterval(() => {
        fetch("/api/health")
          .then((r) => {
            if (r.ok) {
              setBackendOnline(true);
              fetchAll();
            }
          })
          .catch(() => {});
      }, 3000);
      return () => clearInterval(interval);
    }
  }, [backendOnline]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        e.preventDefault();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        handleRedo();
        e.preventDefault();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        handleSaveToKeyboard();
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  const commitPerKeyEdits = async (edits: Record<string, string>, toastMsg?: string) => {
    try {
      setSyncing(true);
      const res = await fetch("/api/lighting/per-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edits }),
      });
      const updatedKeys = await parseResponse<KeyLedInfo[]>(res, "Hardware per-key write failed");
      setKeys(updatedKeys);
      const hwMap: Record<string, string> = {};
      for (const k of updatedKeys) {
        hwMap[k.ui_key.toLowerCase()] = k.color;
      }
      setHardwareColors(hwMap);
      setStagedEdits({});
      setHistory([{}]);
      setHistoryIndex(0);
      if (toastMsg) showToast(toastMsg);

      const newState = await safeFetchJson<LightingState>("/api/lighting/state");
      if (newState) setLightingState(newState);
    } catch (err: any) {
      showToast(err.message || "Failed to commit per-key edits", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleSelectKey = (uiKey: string, multiSelect: boolean) => {
    // Picking keys ends "recolour the whole preset" mode: from now on a colour
    // change paints only the selected keys and leaves every other key alone.
    setActivePattern(null);
    if (multiSelect) {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(uiKey)) {
          next.delete(uiKey);
        } else {
          next.add(uiKey);
        }
        return next;
      });
      return;
    }

    setSelectedKeys(new Set([uiKey]));

    if (paintMode) {
      setActivePattern(null);
      if (autoApply) {
        commitPerKeyEdits({ [uiKey]: currentColor });
      } else {
        const updated = { ...stagedEdits, [uiKey]: currentColor };
        pushToHistory(updated);
      }
    }
  };

  const handleQuickSelect = (group: string) => {
    setActivePattern(null);
    if (group === "all") {
      setSelectedKeys(new Set(keys.map((k) => k.ui_key.toLowerCase())));
      return;
    }
    const groups: Record<string, string[]> = {
      wasd: ["w", "a", "s", "d"],
      qwer: ["q", "w", "e", "r"],
      arrows: ["up", "down", "left", "right"],
      numbers: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="],
      functions: Array.from({ length: 12 }, (_, i) => `f${i + 1}`),
      modifiers: [
        "esc",
        "tab",
        "caps",
        "left_shift",
        "right_shift",
        "left_ctrl",
        "left_win",
        "left_alt",
        "space",
        "right_alt",
        "fn",
        "right_ctrl",
        "enter",
        "backspace",
      ],
    };
    if (groups[group]) {
      setSelectedKeys(new Set(groups[group]));
    }
  };

  const handleClearSelection = () => setSelectedKeys(new Set());

  const handleInvertSelection = () => {
    setSelectedKeys((prev) => {
      const next = new Set<string>();
      for (const k of keys) {
        const u = k.ui_key.toLowerCase();
        if (!prev.has(u)) next.add(u);
      }
      return next;
    });
  };

  const handleChangeColor = (newColor: string) => {
    setCurrentColor(newColor);
    // Paint mode: the picker only changes the brush. Already-painted keys keep
    // their colour, so every key can have its own.
    if (paintMode) return;

    if (activePattern === "glitch") {
      const glitch = generateCyberpunkGlitch(keys, newColor);
      if (autoApply) commitPerKeyEdits(glitch, `Cyber Glitch recolored to ${newColor}`);
      else pushToHistory(glitch);
      return;
    }
    if (activePattern === "gamer") {
      const gamer = generateGamerHighlight(keys, newColor, "#111827");
      if (autoApply) commitPerKeyEdits(gamer, `FPS Gamer recolored to ${newColor}`);
      else pushToHistory(gamer);
      return;
    }
    if (activePattern === "solid") {
      const solid: Record<string, string> = {};
      for (const k of keys) solid[k.ui_key.toLowerCase()] = newColor;
      if (autoApply) commitPerKeyEdits(solid, `Solid fill recolored to ${newColor}`);
      else pushToHistory(solid);
      return;
    }

    if (selectedKeys.size > 0) {
      const edits: Record<string, string> = {};
      selectedKeys.forEach((key) => {
        edits[key] = newColor;
      });
      if (autoApply) {
        commitPerKeyEdits(edits, `Applied ${newColor} to ${selectedKeys.size} key(s) on keyboard`);
      } else {
        const updated = { ...stagedEdits, ...edits };
        pushToHistory(updated);
      }
    }
  };

  const handleStageSelectionColor = () => {
    if (selectedKeys.size === 0) return;
    const edits: Record<string, string> = {};
    selectedKeys.forEach((key) => {
      edits[key] = currentColor;
    });
    setActivePattern(null);

    if (autoApply) {
      commitPerKeyEdits(edits, `Applied ${currentColor} to ${selectedKeys.size} key(s) on keyboard`);
    } else {
      const updated = { ...stagedEdits, ...edits };
      pushToHistory(updated);
      showToast(`Staged ${currentColor} on ${selectedKeys.size} key(s)`);
    }
  };

  const handleSolidFill = () => {
    setActivePattern("solid");
    const updated: Record<string, string> = {};
    for (const k of keys) {
      updated[k.ui_key.toLowerCase()] = currentColor;
    }
    if (autoApply) {
      commitPerKeyEdits(updated, `Applied solid fill (${currentColor}) across keyboard`);
    } else {
      pushToHistory(updated);
      showToast(`Staged solid fill (${currentColor}) across all keys`);
    }
  };

  const handleTwoColorSplit = () => {
    setActivePattern("split");
    const split = generateTwoColorSplit(keys, currentColor, "#7B2CBF");
    if (autoApply) {
      commitPerKeyEdits(split, "Applied Alphas & Modifiers two-color split to keyboard");
    } else {
      pushToHistory({ ...stagedEdits, ...split });
      showToast("Staged Alphas & Modifiers two-color split");
    }
  };

  const handleRainbowWave = () => {
    setActivePattern("rainbow");
    const wave = generateRainbowWave(keys, 0);
    if (autoApply) {
      commitPerKeyEdits(wave, "Applied Rainbow Wave gradient across keyboard");
    } else {
      pushToHistory({ ...stagedEdits, ...wave });
      showToast("Staged Rainbow Wave gradient across keyboard");
    }
  };

  const handleGravaStarFluid = () => {
    setActivePattern("fluid");
    const fluid = generateGravaStarFluidWave(keys, 0);
    if (autoApply) {
      commitPerKeyEdits(fluid, "Applied GravaStar Mercury fluid plasma wave across keyboard");
    } else {
      pushToHistory({ ...stagedEdits, ...fluid });
      showToast("Staged GravaStar Mercury fluid plasma wave across keyboard");
    }
  };

  const handleGamerHighlight = () => {
    setActivePattern("gamer");
    const gamer = generateGamerHighlight(keys, currentColor, "#111827");
    if (autoApply) {
      commitPerKeyEdits(gamer, `Applied FPS Gamer highlight (${currentColor}) to keyboard`);
    } else {
      pushToHistory({ ...stagedEdits, ...gamer });
      showToast("Staged FPS Gamer highlight (WASD & Arrows)");
    }
  };

  const handleCyberGlitch = () => {
    setActivePattern("glitch");
    const glitch = generateCyberpunkGlitch(keys, currentColor);
    if (autoApply) {
      commitPerKeyEdits(glitch, `Applied Cyber Glitch (${currentColor}) across keyboard`);
    } else {
      pushToHistory({ ...stagedEdits, ...glitch });
      showToast(`Staged Cyber Glitch in ${currentColor} across keyboard`);
    }
  };

  const handleClearBoard = () => {
    setActivePattern(null);
    const blackout: Record<string, string> = {};
    for (const k of keys) {
      blackout[k.ui_key.toLowerCase()] = "#000000";
    }
    if (autoApply) {
      commitPerKeyEdits(blackout, "Blackout: all keyboard LEDs turned off");
    } else {
      pushToHistory(blackout);
      showToast("Staged blackout (all LEDs off)");
    }
  };

  const handleDiscardChanges = () => {
    setStagedEdits({});
    setHistory([{}]);
    setHistoryIndex(0);
    showToast("Discarded unsaved changes");
  };

  const handleSaveToKeyboard = async () => {
    if (Object.keys(stagedEdits).length === 0) return;
    try {
      setSyncing(true);
      const res = await fetch("/api/lighting/per-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edits: stagedEdits }),
      });

      const updatedKeys = await parseResponse<KeyLedInfo[]>(res, "Hardware per-key write failed");

      setKeys(updatedKeys);
      const hwMap: Record<string, string> = {};
      for (const k of updatedKeys) {
        hwMap[k.ui_key.toLowerCase()] = k.color;
      }
      setHardwareColors(hwMap);
      setStagedEdits({});
      setHistory([{}]);
      setHistoryIndex(0);

      setPulse((p) => p + 1);
      showToast("Saved custom lighting to keyboard hardware!");

      const newState = await safeFetchJson<LightingState>("/api/lighting/state");
      if (newState) {
        setLightingState(newState);
      }
    } catch (err: any) {
      showToast(err.message || "Failed to commit changes", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleUpdateBrightness = async (newBrightness: number) => {
    setTargetBrightness(newBrightness);
    try {
      const res = await fetch("/api/lighting/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: 277,
          brightness: newBrightness,
          speed: 0,
        }),
      });
      const updatedState = await parseResponse<LightingState>(res, "Failed to update brightness");
      setLightingState(updatedState);
      showToast(`Brightness set to level ${newBrightness}`);
    } catch {
      // background silent fail
    }
  };

  const handleActivateProfile = async (id: string) => {
    try {
      setSyncing(true);
      const res = await fetch(`/api/profiles/${id}/activate`, { method: "POST" });
      const activated = await parseResponse<KeyboardProfile>(res, "Failed to activate profile");

      setActiveProfileId(activated.id);
      setProfiles((prev) => prev.map((p) => ({ ...p, is_active: p.id === activated.id })));

      const [s, keyList] = await Promise.all([
        safeFetchJson<LightingState>("/api/lighting/state"),
        safeFetchJson<KeyLedInfo[]>("/api/lighting/per-key"),
      ]);
      if (s) {
        setLightingState(s);
        setTargetBrightness(s.brightness);
        if (s.color) setCurrentColor(s.color);
      }
      if (keyList && keyList.length > 0) {
        setKeys(keyList);
        const hwMap: Record<string, string> = {};
        for (const k of keyList) hwMap[k.ui_key.toLowerCase()] = k.color;
        setHardwareColors(hwMap);
        setStagedEdits({});
        setHistory([{}]);
        setHistoryIndex(0);
      }

      setPulse((p) => p + 1);
      showToast(`Activated profile '${activated.name}' on keyboard!`);
      setIsProfileDropdownOpen(false);
    } catch (err: any) {
      showToast(err.message || "Failed to activate profile", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateProfile = async (name: string, description: string) => {
    try {
      setSyncing(true);
      const mergedKeys = { ...hardwareColors, ...stagedEdits };
      const payload = {
        name,
        description,
        lighting: {
          mode_id: 277,
          mode_name: "Custom (Per-Key)",
          brightness: targetBrightness,
          speed: 0,
          direction: 0,
          color: currentColor,
          is_custom_per_key: true,
          keys: mergedKeys,
        },
      };

      const res = await fetch("/api/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const created = await parseResponse<KeyboardProfile>(res, "Failed to create profile");
      setProfiles((prev) => [...prev, created]);
      showToast(`Profile '${created.name}' created!`);
    } catch (err: any) {
      showToast(err.message || "Failed to create profile", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleDuplicateProfile = async (id: string) => {
    try {
      setSyncing(true);
      const res = await fetch(`/api/profiles/${id}/duplicate`, { method: "POST" });
      const cloned = await parseResponse<KeyboardProfile>(res, "Failed to duplicate profile");
      setProfiles((prev) => [...prev, cloned]);
      showToast(`Duplicated as '${cloned.name}'!`);
    } catch (err: any) {
      showToast(err.message || "Failed to duplicate profile", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      setSyncing(true);
      const res = await fetch(`/api/profiles/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete profile");
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      showToast("Profile removed");
    } catch (err: any) {
      showToast(err.message || "Failed to delete profile", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleUpdateProfile = async (id: string, name: string, description: string) => {
    try {
      setSyncing(true);
      const res = await fetch(`/api/profiles/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description }),
      });
      const updated = await parseResponse<KeyboardProfile>(res, "Failed to update profile");
      setProfiles((prev) => prev.map((p) => (p.id === id ? updated : p)));
      showToast("Profile updated");
    } catch (err: any) {
      showToast(err.message || "Failed to update profile", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleImportProfile = async (data: any) => {
    try {
      setSyncing(true);
      const res = await fetch("/api/profiles/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const imported = await parseResponse<KeyboardProfile>(res, "Failed to import profile");
      setProfiles((prev) => [...prev, imported]);
      showToast(`Imported profile '${imported.name}'!`);
    } catch (err: any) {
      showToast(err.message || "Failed to import profile", "error");
    } finally {
      setSyncing(false);
    }
  };

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0];

  const displayColors: Record<string, string> = {
    ...hardwareColors,
    ...stagedEdits,
  };

  const stagedCount = Object.keys(stagedEdits).length;
  const accent = accentFor(currentColor);
  const isWireless = backendOnline && deviceStatus?.device?.connection_type === "wireless";
  const isWired = backendOnline && !!deviceStatus?.connected && !isWireless;
  const linkLabel = isWireless ? "2.4 GHz" : isWired ? "USB" : "Offline";

  const scrollTo = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const withPulse = (fn: () => void) => () => {
    setPulse((p) => p + 1);
    fn();
  };

  const presets: PresetDef[] = [
    {
      id: "solid",
      name: "Solid Fill",
      blurb: "Every key, one colour.",
      preview: (a) => a,
      onApply: withPulse(handleSolidFill),
    },
    {
      id: "split",
      name: "Alpha / Mod Split",
      blurb: "Alphas in your colour, modifiers in violet.",
      preview: (a) => `linear-gradient(90deg, #7B2CBF 0 18%, ${a} 18% 82%, #7B2CBF 82%)`,
      onApply: withPulse(handleTwoColorSplit),
    },
    {
      id: "rainbow",
      name: "Rainbow Wave",
      blurb: "Full spectrum, column by column.",
      preview: () => "linear-gradient(90deg,#ff0040,#ff8a00,#ffe600,#00ff66,#00e5ff,#3a5bff,#b100ff)",
      onApply: withPulse(handleRainbowWave),
    },
    {
      id: "fluid",
      name: "Mercury Fluid",
      blurb: "Multi-harmonic liquid plasma.",
      preview: () =>
        "radial-gradient(circle at 20% 40%,#00e5ff,transparent 45%),radial-gradient(circle at 70% 60%,#b100ff,transparent 50%),radial-gradient(circle at 45% 20%,#ff00aa,transparent 40%),#0a0a1a",
      onApply: withPulse(handleGravaStarFluid),
    },
    {
      id: "gamer",
      name: "FPS Gamer",
      blurb: "WASD, arrows & space lit. Rest dimmed.",
      preview: (a) =>
        `linear-gradient(90deg,#111827 0 12%, ${a} 12% 30%, #111827 30% 78%, ${a} 78% 92%, #111827 92%)`,
      onApply: withPulse(handleGamerHighlight),
    },
    {
      id: "glitch",
      name: "Cyber Glitch",
      blurb: "Random clusters in your colour.",
      preview: (a) =>
        `repeating-linear-gradient(90deg, ${a} 0 6px, transparent 6px 14px, ${a} 14px 16px, transparent 16px 30px), #0b0b10`,
      onApply: withPulse(handleCyberGlitch),
    },
    {
      id: "blackout",
      name: "Blackout",
      blurb: "All LEDs off.",
      preview: () => "repeating-linear-gradient(135deg,#0e0e12 0 8px,#16161c 8px 16px)",
      onApply: withPulse(handleClearBoard),
    },
  ];

  /* ---------------- Motion ---------------- */
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLElement>(null);

  // Intro choreography
  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap
        .timeline()
        .from(".intro-bar", { yPercent: -100, duration: 1, ease: "expo.out" })
        .from(".intro-fade", { opacity: 0, y: 16, stagger: 0.06, duration: 0.8, ease: "power3.out" }, 0.3);
    },
    { scope: rootRef }
  );

  // Scroll reveals inside the app's own scroll container
  useGSAP(
    () => {
      const root = scrollRef.current;
      if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const targets = gsap.utils.toArray<HTMLElement>(".reveal, .reveal-stagger > *", root);
      gsap.set(targets, { opacity: 0, y: 48 });
      const io = new IntersectionObserver(
        (entries) => {
          const visible = entries.filter((e) => e.isIntersecting).map((e) => e.target);
          if (!visible.length) return;
          gsap.to(visible, { opacity: 1, y: 0, duration: 1, ease: "expo.out", stagger: 0.07 });
          visible.forEach((v) => io.unobserve(v));
        },
        { root, threshold: 0.12 }
      );
      targets.forEach((t) => io.observe(t));
      return () => io.disconnect();
    },
    { scope: rootRef }
  );

  // Toast entrance + lifetime bar
  useGSAP(
    () => {
      if (!feedback) return;
      gsap.from(".toast", { y: 40, opacity: 0, duration: 0.6, ease: "expo.out" });
      gsap.fromTo(".toast-life", { scaleX: 1 }, { scaleX: 0, duration: 3.5, ease: "none" });
    },
    { scope: rootRef, dependencies: [feedback] }
  );

  return (
    <div
      ref={rootRef}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-ink-950 font-sans text-bone"
      style={{ ["--accent" as any]: accent } as CSSProperties}
    >
      <Grain />

      {!backendOnline && (
        <div className="z-50 flex items-center justify-between gap-4 border-b border-red-500/30 bg-red-950/60 px-8 py-2.5 font-mono text-[11px] uppercase tracking-[0.12em] text-red-200 backdrop-blur">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 text-red-400" />
            Backend unreachable at 127.0.0.1:8000 — run start-app.ps1
          </span>
          <button onClick={fetchAll} className="rounded-full border border-red-400/40 px-3 py-1 hover:bg-red-500/20">
            Retry
          </button>
        </div>
      )}

      <main ref={scrollRef} className="relative flex-1 overflow-y-auto overflow-x-hidden scroll-smooth">
        {/* ============================ NAV ============================ */}
        <header className="intro-bar sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950/70 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1480px] items-center justify-between gap-6 px-6 md:px-10">
            <div className="flex items-center gap-8">
              <button onClick={() => scrollTo("canvas")} className="flex items-center gap-2.5">
                <span className="relative flex h-7 w-7 items-center justify-center">
                  <span className="absolute inset-0 animate-spin-slow rounded-full border border-dashed border-[color:var(--accent)]" />
                  <span className="h-2 w-2 rounded-full bg-[color:var(--accent)] shadow-[0_0_12px_var(--accent)]" />
                </span>
                <span className="font-display text-[15px] font-semibold tracking-tight">
                  KREO<span className="text-ink-500">/</span>CTRL
                </span>
              </button>
              <nav className="hidden items-center gap-6 font-mono text-[10.5px] uppercase tracking-[0.18em] text-ink-400 lg:flex">
                {[
                  ["canvas", "01 Canvas"],
                  ["presets", "02 Presets"],
                  ["effects", "03 Effects"],
                  ["colour", "04 Colour"],
                ].map(([id, label]) => (
                  <button key={id} onClick={() => scrollTo(id)} className="group relative py-1 transition-colors hover:text-bone">
                    {label}
                    <span className="absolute -bottom-0.5 left-0 h-px w-full origin-right scale-x-0 bg-bone transition-transform duration-500 group-hover:origin-left group-hover:scale-x-100" />
                  </button>
                ))}
              </nav>
            </div>

            <div className="flex items-center gap-2">
              <button onClick={() => setIsDiagOpen(true)} className="chip" title="Hardware diagnostics">
                <span
                  className={cx(
                    "h-1.5 w-1.5 rounded-full",
                    isWireless || isWired ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-red-500"
                  )}
                />
                {isWireless ? <Wifi className="h-3 w-3" /> : isWired ? <Usb className="h-3 w-3" /> : null}
                Swarm 75 · {linkLabel}
              </button>

              {/* Profile switcher */}
              <div className="relative" ref={dropdownRef}>
                <button onClick={() => setIsProfileDropdownOpen(!isProfileDropdownOpen)} className="chip">
                  <span className="max-w-[140px] truncate normal-case tracking-normal text-bone">
                    {activeProfile?.name || "Default"}
                  </span>
                  <ChevronDown
                    className={cx("h-3 w-3 transition-transform duration-300", isProfileDropdownOpen && "rotate-180")}
                  />
                </button>
                {isProfileDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-white/[0.08] bg-ink-900/95 shadow-2xl backdrop-blur-xl">
                    <div className="eyebrow px-4 pb-2 pt-4">Switch profile</div>
                    <div className="max-h-64 overflow-y-auto pb-2">
                      {profiles.map((p) => {
                        const isActive = p.id === activeProfileId;
                        return (
                          <button
                            key={p.id}
                            onClick={() => handleActivateProfile(p.id)}
                            className={cx(
                              "flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors",
                              isActive ? "text-bone" : "text-ink-300 hover:bg-white/[0.04] hover:text-bone"
                            )}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm">{p.name}</span>
                              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-500">
                                {p.lighting.mode_name}
                              </span>
                            </span>
                            {isActive && <Check className="h-3.5 w-3.5 text-[color:var(--accent)]" />}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      onClick={() => {
                        setIsProfileDropdownOpen(false);
                        setProfileModalCreate(false);
                        setIsProfileModalOpen(true);
                      }}
                      className="flex w-full items-center justify-between border-t border-white/[0.06] px-4 py-3 font-mono text-[10.5px] uppercase tracking-[0.16em] text-ink-300 hover:text-bone"
                    >
                      Manage library <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <button
                onClick={fetchAll}
                disabled={loading || syncing}
                className="rounded-full border border-white/[0.08] p-2 text-ink-300 transition hover:border-white/30 hover:text-bone disabled:opacity-40"
                title="Re-read keyboard state"
              >
                <RefreshCw className={cx("h-3.5 w-3.5", (loading || syncing) && "animate-spin")} />
              </button>
            </div>
          </div>
        </header>

        {/* ============================ HERO / CANVAS ============================ */}
        <section id="canvas" className="relative scroll-mt-16">
          <Aurora />
          <div className="relative mx-auto max-w-[1480px] px-6 pb-10 pt-10 md:px-10">
            <div className="flex flex-wrap items-end justify-between gap-8">
              <div>
                <div className="intro-fade eyebrow mb-4 flex items-center gap-3">
                  <span className="text-[color:var(--accent)]">(01)</span> Per-key lighting studio
                  <span className="h-px w-10 bg-white/20" />
                  {lightingState?.mode_name ?? "—"}
                </div>
                <h1 className="font-display text-[clamp(64px,11vw,168px)] font-medium leading-[0.82] tracking-tightest">
                  <SplitReveal text="SWARM" delay={0.2} />
                  <SplitReveal text="75" delay={0.45} className="ml-[0.12em] text-outline" />
                </h1>
              </div>

              <div className="intro-fade grid grid-cols-2 gap-x-10 gap-y-5 pb-3 sm:grid-cols-4">
                {[
                  { label: "Keys", value: keys.length || 82, pad: 2 },
                  { label: "Selected", value: selectedKeys.size, pad: 2 },
                  { label: "Staged", value: stagedCount, pad: 2 },
                  { label: "Brightness", value: Math.round((targetBrightness / 4) * 100), suffix: "%" },
                ].map((s) => (
                  <div key={s.label}>
                    <div className="eyebrow">{s.label}</div>
                    <div className="mt-1 font-display text-4xl font-light tracking-tight">
                      <NumberTicker value={s.value} pad={s.pad} />
                      {s.suffix && <span className="text-xl text-ink-500">{s.suffix}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Keyboard stage */}
            <div className="relative mt-6">
              <SvgKeyboardSurface
                keys={keys}
                selectedKeys={selectedKeys}
                displayColors={displayColors}
                onSelectKey={handleSelectKey}
                pulse={pulse}
              />
            </div>

            {/* Controls under the board */}
            <div className="intro-fade mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.07] pt-6">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="eyebrow mr-2">Select</span>
                {QUICK_GROUPS.map((g) => (
                  <button key={g.id} onClick={() => handleQuickSelect(g.id)} className="chip">
                    {g.label}
                  </button>
                ))}
                <span className="mx-1 h-4 w-px bg-white/10" />
                <button onClick={handleInvertSelection} className="chip">
                  Invert
                </button>
                <button onClick={handleClearSelection} className="chip">
                  Clear · {selectedKeys.size}
                </button>
              </div>

              <StudioToolbar
                canUndo={historyIndex > 0}
                canRedo={historyIndex < history.length - 1}
                onUndo={handleUndo}
                onRedo={handleRedo}
                stagedCount={stagedCount}
                onSaveToKeyboard={handleSaveToKeyboard}
                onDiscardChanges={handleDiscardChanges}
                isSyncing={syncing}
                autoApply={autoApply}
                onToggleAutoApply={() => setAutoApply((prev) => !prev)}
                paintMode={paintMode}
                onTogglePaintMode={() => setPaintMode((prev) => !prev)}
              />
            </div>

            <button
              onClick={() => scrollTo("presets")}
              className="intro-fade mx-auto mt-10 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-500 transition-colors hover:text-bone"
            >
              <ArrowDown className="h-3 w-3 animate-bounce" /> Scroll for presets & colour
            </button>
          </div>
        </section>

        {/* ============================ MARQUEE ============================ */}
        <div className="border-y border-white/[0.06] py-4 font-display text-2xl font-light tracking-tight text-ink-400 md:text-3xl">
          <Marquee
            items={[
              "82 addressable keys",
              autoApply ? "Live hardware sync" : "Staged editing",
              "SinoWealth SH68F90",
              `Report 0x${(diagnostics?.report_id ?? 6).toString(16).padStart(2, "0").toUpperCase()}`,
              "490-byte palette table",
              "Undo · Redo · Ctrl+S",
              activeProfile?.name ?? "Default profile",
            ]}
          />
        </div>

        {/* ============================ PRESETS ============================ */}
        <section id="presets" className="mx-auto max-w-[1480px] scroll-mt-16 px-6 py-24 md:px-10">
          <SectionLabel
            index="02"
            title="Presets"
            meta="Generated per-key patterns"
            right={<span className="eyebrow">Tinted by current colour</span>}
          />
          <div className="reveal-stagger mt-10">
            <PresetGrid presets={presets} activePattern={activePattern} accent={accent} />
          </div>
        </section>

        {/* ============================ EFFECT STUDIO ============================ */}
        <section id="effects" className="mx-auto max-w-[1480px] scroll-mt-16 px-6 pb-24 md:px-10">
          <SectionLabel
            index="03"
            title="Effect studio"
            meta="Design animated per-key effects"
            right={<span className="eyebrow">{isWireless || isWired ? "Streams live to the keyboard" : "Preview only"}</span>}
          />
          <div className="reveal mt-10">
            <EffectStudio
              keys={keys}
              baseColors={displayColors}
              selectedKeys={selectedKeys}
              onSelectKey={(uiKey) => handleSelectKey(uiKey, true)}
              connected={isWireless || isWired}
              onCommitStatic={commitPerKeyEdits}
              onToast={showToast}
            />
          </div>
        </section>

        {/* ============================ COLOUR + HARDWARE ============================ */}
        <section id="colour" className="mx-auto max-w-[1480px] scroll-mt-16 px-6 pb-24 md:px-10">
          <SectionLabel index="04" title="Colour & hardware" meta="Applies to current selection" />
          <div className="mt-10 grid grid-cols-1 gap-4 xl:grid-cols-[1fr_380px]">
            <div className="reveal">
              <ColorPickerPanel
                currentColor={currentColor}
                onChangeColor={handleChangeColor}
                onApplyToSelection={handleStageSelectionColor}
                onApplyToAll={handleSolidFill}
                selectedCount={selectedKeys.size}
                autoApply={autoApply}
              />
            </div>

            <div className="reveal">
              <SpotlightCard className="flex h-full flex-col p-6 md:p-8">
                <div className="eyebrow">LED brightness</div>
                <div className="mt-3 font-display text-7xl font-light tracking-tightest">
                  <NumberTicker value={Math.round((targetBrightness / 4) * 100)} />
                  <span className="text-3xl text-ink-500">%</span>
                </div>

                <div className="mt-8 flex h-24 items-end gap-2">
                  {[0, 1, 2, 3, 4].map((lvl) => {
                    const on = lvl <= targetBrightness && targetBrightness > 0;
                    return (
                      <button
                        key={lvl}
                        onClick={() => handleUpdateBrightness(lvl)}
                        title={lvl === 0 ? "Off" : `Level ${lvl}`}
                        className="group flex flex-1 flex-col items-center gap-2"
                      >
                        <span
                          className={cx(
                            "w-full rounded-md transition-all duration-500 group-hover:opacity-100",
                            on ? "bg-[color:var(--accent)]" : "bg-white/[0.07] group-hover:bg-white/20"
                          )}
                          style={{
                            height: `${18 + lvl * 16}px`,
                            boxShadow: on ? "0 0 24px -6px var(--accent)" : undefined,
                          }}
                        />
                        <span
                          className={cx(
                            "font-mono text-[10px]",
                            lvl === targetBrightness ? "text-bone" : "text-ink-500"
                          )}
                        >
                          {lvl === 0 ? "OFF" : lvl}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-auto space-y-3 border-t border-white/[0.07] pt-6">
                  <Magnetic strength={0.15}>
                    <button
                      onClick={() => {
                        setProfileModalCreate(true);
                        setIsProfileModalOpen(true);
                      }}
                      className="group flex w-full items-center justify-between rounded-2xl border border-white/10 px-5 py-4 text-left transition-colors hover:border-[color:var(--accent)]"
                    >
                      <span>
                        <span className="block font-display text-lg tracking-tight">Save as profile</span>
                        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-500">
                          Snapshot current per-key map
                        </span>
                      </span>
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[color:var(--accent)] text-ink-950 transition-transform duration-500 group-hover:rotate-45">
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    </button>
                  </Magnetic>
                </div>
              </SpotlightCard>
            </div>
          </div>
        </section>

        {/* ============================ FOOTER ============================ */}
        <footer className="relative overflow-hidden border-t border-white/[0.06] px-6 pb-8 pt-16 md:px-10">
          <div className="mx-auto max-w-[1480px]">
            <div className="reveal select-none font-display text-[clamp(72px,17vw,280px)] font-semibold leading-[0.8] tracking-tightest text-outline">
              KREO/CTRL
            </div>
            <div className="relative mt-14 flex flex-wrap justify-between gap-4 font-mono text-[10px] uppercase tracking-[0.18em] text-ink-500">
              <span>Open-source controller for Kreo Swarm 75</span>
              <span>Ctrl+Z undo · Ctrl+Y redo · Ctrl+S save</span>
              <span>Built from reverse-engineered protocol</span>
            </div>
          </div>
        </footer>
      </main>

      {/* ============================ TOAST ============================ */}
      {feedback && (
        <div className="pointer-events-none fixed bottom-6 right-6 z-[70]">
          <div
            key={feedback.message}
            className="toast relative flex max-w-sm items-start gap-3 overflow-hidden rounded-2xl border border-white/[0.08] bg-ink-900/95 px-4 py-3.5 shadow-2xl backdrop-blur-xl"
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--accent)]" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            )}
            <span className="text-[13px] leading-snug text-bone">{feedback.message}</span>
            <span
              className={cx(
                "toast-life absolute bottom-0 left-0 h-px w-full origin-left",
                feedback.type === "success" ? "bg-[color:var(--accent)]" : "bg-red-400"
              )}
            />
          </div>
        </div>
      )}

      <ProfileModal
        isOpen={isProfileModalOpen}
        startCreating={profileModalCreate}
        onClose={() => setIsProfileModalOpen(false)}
        profiles={profiles}
        activeProfileId={activeProfileId}
        onActivateProfile={handleActivateProfile}
        onCreateProfile={handleCreateProfile}
        onDuplicateProfile={handleDuplicateProfile}
        onDeleteProfile={handleDeleteProfile}
        onUpdateProfile={handleUpdateProfile}
        onImportProfile={handleImportProfile}
        isSyncing={syncing}
      />

      {/* ============================ DIAGNOSTICS ============================ */}
      {isDiagOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setIsDiagOpen(false)} />
          <div className="relative w-full max-w-lg overflow-hidden rounded-[22px] border border-white/[0.08] bg-ink-900">
            <div className="flex items-start justify-between px-7 pb-5 pt-7">
              <div>
                <div className="eyebrow flex items-center gap-2">
                  <Cpu className="h-3 w-3 text-[color:var(--accent)]" /> Hardware
                </div>
                <h3 className="mt-2 font-display text-4xl font-medium tracking-tightest">Diagnostics</h3>
              </div>
              <button
                onClick={() => setIsDiagOpen(false)}
                className="rounded-full border border-white/10 p-2.5 text-ink-300 transition hover:rotate-90 hover:text-bone"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="border-t border-white/[0.07]">
              {[
                ["Target MCU", "SinoWealth SH68F90 (G5KB)"],
                [
                  "Connection",
                  diagnostics?.connection_type === "wireless"
                    ? "2.4 GHz RF dongle · 3554:FA09"
                    : diagnostics?.connected
                    ? "Wired USB · 258A:010C"
                    : "Not connected",
                ],
                [
                  "Report ID",
                  `0x${(diagnostics?.report_id ?? 6).toString(16).padStart(2, "0").toUpperCase()}`,
                ],
                ["Firmware def (nFw)", "24 (0x18)"],
                ["Keys / matrix", `${diagnostics?.physical_keys ?? 82} / ${diagnostics?.matrix_slots ?? 126} slots`],
                ["Planar frame", `${diagnostics?.planar_frame_bytes ?? 378} B (3 × 126)`],
                ["Palette table", `${diagnostics?.light_table_bytes ?? 490} B (483 + 7 PSD)`],
                ["Keymap layer", `${diagnostics?.keymap_layer_bytes ?? 504} B (126 × 4)`],
              ].map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between border-b border-white/[0.05] px-7 py-3 transition-colors hover:bg-white/[0.02]"
                >
                  <dt className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-400">{k}</dt>
                  <dd className="font-mono text-[12px] text-bone">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
