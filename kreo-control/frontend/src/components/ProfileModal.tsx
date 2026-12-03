import { useEffect, useState, useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { X, Plus, Copy, Trash2, Download, Upload, Edit2, ArrowUpRight } from "lucide-react";
import { KeyboardProfile } from "../types";
import { ShimmerButton, cx } from "./ui/primitives";

interface ProfileModalProps {
  isOpen: boolean;
  /** Open straight into the "new profile" form (from "Save as profile"). */
  startCreating?: boolean;
  onClose: () => void;
  profiles: KeyboardProfile[];
  activeProfileId: string | null;
  onActivateProfile: (profileId: string) => Promise<void>;
  onCreateProfile: (name: string, description: string) => Promise<void>;
  onDuplicateProfile: (profileId: string) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onUpdateProfile: (profileId: string, name: string, description: string) => Promise<void>;
  onImportProfile: (data: any) => Promise<void>;
  isSyncing: boolean;
}

const inputCls =
  "w-full border-b border-white/10 bg-transparent py-2 text-sm text-bone placeholder:text-ink-500 focus:border-[color:var(--accent)] focus:outline-none";

/** Up to 12 colours sampled from a profile's per-key map, for a mini preview strip. */
function profileSwatch(p: KeyboardProfile): string[] {
  const vals = Object.values(p.lighting.keys || {}).filter((c) => c && c.toLowerCase() !== "#000000");
  if (vals.length === 0) return [p.lighting.color || "#2b2b34"];
  const step = Math.max(1, Math.floor(vals.length / 12));
  return vals.filter((_, i) => i % step === 0).slice(0, 12);
}

export function ProfileModal({
  isOpen,
  startCreating = false,
  onClose,
  profiles,
  activeProfileId,
  onActivateProfile,
  onCreateProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onUpdateProfile,
  onImportProfile,
  isSyncing,
}: ProfileModalProps) {
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editName, setEditName] = useState<string>("");
  const [editDesc, setEditDesc] = useState<string>("");

  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [newName, setNewName] = useState<string>("");
  const [newDesc, setNewDesc] = useState<string>("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) setIsCreating(startCreating);
  }, [isOpen, startCreating]);

  useGSAP(
    () => {
      if (!isOpen || !rootRef.current) return;
      const tl = gsap.timeline();
      tl.from(".pm-backdrop", { opacity: 0, duration: 0.4 })
        .from(".pm-panel", { xPercent: 100, duration: 0.8, ease: "expo.out" }, 0)
        .from(".pm-row", { y: 30, opacity: 0, stagger: 0.05, duration: 0.6, ease: "power3.out" }, 0.25);
    },
    { scope: rootRef, dependencies: [isOpen] }
  );

  if (!isOpen) return null;

  const handleClose = () => {
    if (!rootRef.current) return onClose();
    gsap
      .timeline({ onComplete: onClose })
      .to(rootRef.current.querySelector(".pm-panel"), { xPercent: 100, duration: 0.45, ease: "expo.in" })
      .to(rootRef.current.querySelector(".pm-backdrop"), { opacity: 0, duration: 0.3 }, "-=0.2");
  };

  const handleStartEdit = (p: KeyboardProfile) => {
    setEditingProfileId(p.id);
    setEditName(p.name);
    setEditDesc(p.description);
  };

  const handleSaveEdit = async () => {
    if (!editingProfileId) return;
    await onUpdateProfile(editingProfileId, editName, editDesc);
    setEditingProfileId(null);
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    await onCreateProfile(newName.trim(), newDesc.trim());
    setNewName("");
    setNewDesc("");
    setIsCreating(false);
  };

  const handleExport = (p: KeyboardProfile) => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(p, null, 2));
    const dlAnchor = document.createElement("a");
    dlAnchor.setAttribute("href", dataStr);
    dlAnchor.setAttribute("download", `${p.name.toLowerCase().replace(/\s+/g, "_")}.kreo.json`);
    dlAnchor.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const json = JSON.parse(evt.target?.result as string);
        await onImportProfile(json);
      } catch {
        alert("Invalid JSON profile file format.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 flex justify-end">
      <div className="pm-backdrop absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={handleClose} />

      <aside className="pm-panel relative flex h-full w-full max-w-xl flex-col border-l border-white/[0.07] bg-ink-900">
        {/* Header */}
        <div className="flex items-start justify-between px-8 pb-6 pt-8">
          <div>
            <div className="eyebrow">Library · {profiles.length} saved</div>
            <h3 className="mt-2 font-display text-5xl font-medium tracking-tightest text-bone">Profiles</h3>
          </div>
          <button
            onClick={handleClose}
            className="rounded-full border border-white/10 p-2.5 text-ink-300 transition hover:rotate-90 hover:border-white/30 hover:text-bone"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2 px-8 pb-6">
          <ShimmerButton onClick={() => setIsCreating(true)}>
            <Plus className="h-3.5 w-3.5" /> New profile
          </ShimmerButton>
          <button onClick={() => fileInputRef.current?.click()} className="btn-ghost" title="Import .kreo.json">
            <Upload className="h-3.5 w-3.5" /> Import
          </button>
          <input type="file" ref={fileInputRef} onChange={handleFileChange} accept=".json,.kreo.json" className="hidden" />
        </div>

        {isCreating && (
          <div className="mx-8 mb-6 space-y-4 rounded-2xl border p-5"
            style={{ borderColor: "color-mix(in srgb, var(--accent) 40%, transparent)" }}
          >
            <div className="eyebrow text-[color:var(--accent)]">Snapshot current board</div>
            <input
              autoFocus
              type="text"
              placeholder="Profile name — e.g. Valorant Pro"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
              className={inputCls}
            />
            <input
              type="text"
              placeholder="Description (optional)"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className={inputCls}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setIsCreating(false)} className="btn-ghost border-transparent">
                Cancel
              </button>
              <ShimmerButton onClick={handleCreate} disabled={!newName.trim()}>
                Create
              </ShimmerButton>
            </div>
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto border-t border-white/[0.07]">
          {profiles.map((p, idx) => {
            const isActive = p.id === activeProfileId;
            const isEditing = editingProfileId === p.id;
            const keyCount = Object.keys(p.lighting.keys || {}).length;
            const strip = profileSwatch(p);

            return (
              <div
                key={p.id}
                className={cx(
                  "pm-row group relative border-b border-white/[0.07] px-8 py-6 transition-colors",
                  isActive ? "bg-white/[0.03]" : "hover:bg-white/[0.02]"
                )}
              >
                {isActive && <span className="absolute inset-y-0 left-0 w-[2px] bg-[color:var(--accent)]" />}
                {isEditing ? (
                  <div className="space-y-3">
                    <input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} className={inputCls} />
                    <input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className={inputCls} />
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setEditingProfileId(null)} className="btn-ghost border-transparent">
                        Cancel
                      </button>
                      <ShimmerButton onClick={handleSaveEdit}>Save</ShimmerButton>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-[10px] text-ink-500">{String(idx + 1).padStart(2, "0")}</span>
                          <span className="truncate font-display text-xl font-medium tracking-tight text-bone">{p.name}</span>
                          {isActive && (
                            <span className="rounded-full bg-[color:var(--accent)] px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-950">
                              On board
                            </span>
                          )}
                        </div>
                        {p.description && <p className="mt-1 line-clamp-1 pl-7 text-[13px] text-ink-400">{p.description}</p>}
                        <div className="mt-2 flex gap-4 pl-7 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-500">
                          <span>{p.lighting.mode_name}</span>
                          <span>Bri {Math.round((p.lighting.brightness / 4) * 100)}%</span>
                          <span>{p.lighting.is_custom_per_key ? `${keyCount} keys` : `Spd ${p.lighting.speed}/4`}</span>
                        </div>
                      </div>

                      {!isActive && (
                        <button
                          onClick={() => onActivateProfile(p.id)}
                          disabled={isSyncing}
                          className="btn-ghost shrink-0 group-hover:border-[color:var(--accent)] group-hover:text-bone"
                        >
                          Load <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between pl-7">
                      <div className="flex h-1.5 w-40 overflow-hidden rounded-full">
                        {strip.map((c, i) => (
                          <span key={i} className="flex-1" style={{ background: c }} />
                        ))}
                      </div>
                      <div className="flex items-center gap-1 opacity-60 transition-opacity group-hover:opacity-100">
                        {[
                          { icon: Edit2, title: "Rename", fn: () => handleStartEdit(p) },
                          { icon: Copy, title: "Duplicate", fn: () => onDuplicateProfile(p.id) },
                          { icon: Download, title: "Export JSON", fn: () => handleExport(p) },
                        ].map(({ icon: Icon, title, fn }) => (
                          <button
                            key={title}
                            onClick={fn}
                            title={title}
                            className="rounded-full p-2 text-ink-400 transition hover:bg-white/[0.06] hover:text-bone"
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        ))}
                        {profiles.length > 1 && (
                          <button
                            onClick={() => onDeleteProfile(p.id)}
                            title="Delete profile"
                            className="rounded-full p-2 text-ink-400 transition hover:bg-red-500/10 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
