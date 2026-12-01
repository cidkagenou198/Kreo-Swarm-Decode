# Kreo Swarm 75 — Decode

Reverse-engineered protocol and an independent desktop controller for the
**Kreo Swarm 75** mechanical keyboard (SinoWealth SH68F90, BY-Tech `OemDrv.exe` family).

- **Per-key RGB** over wired USB (`258A:010C`, HID feature reports) and the
  2.4 GHz dongle (`3554:FA09`, HID interrupt reports)
- **Lighting modes, brightness, profiles**, and a decoded 23 × 21-byte RGB palette table
- **Keymap layers**: read is decoded and verified on the device; write is encoded but not yet tested on hardware
- Bluetooth LE exposes no vendor control collection, so it is out of scope

## Repository layout

```
.
├── kreo-control/            Desktop app
│   ├── backend/             Python · FastAPI · hidapi — device protocol + REST API
│   ├── frontend/            React · TypeScript · Tailwind · GSAP — per-key RGB studio
│   ├── docs/PROTOCOL.md     Protocol reference used by the app
│   └── start-app.ps1/.bat   One-click launcher (backend :8000 + frontend :5173)
│
├── reverse-engineering/     How the protocol was decoded
│   ├── docs/                FINDINGS, protocol_spec, NEXT_FEATURES, PDF report
│   ├── tools/               HID probes, PE/binary helpers, Ghidra scripts
│   └── evidence/            Raw decompilation / disassembly / xref dumps cited by FINDINGS
│
└── third_party/kreo-macos/  Reference macOS implementation (git submodule)
```

## Quick start

```powershell
git clone --recurse-submodules https://github.com/cidkagenou198/Kreo-Swarm-Decode.git
cd Kreo-Swarm-Decode/kreo-control
./start-app.ps1
```

Requirements: Python 3.11+ with [uv](https://docs.astral.sh/uv/), Node 18+.
The UI opens at <http://localhost:5173>. Without a keyboard attached it runs in
offline mode.

Tests:

```powershell
cd kreo-control/backend; uv run pytest -q
cd ../frontend;          npm run build
```

## Status

| Area | Read | Write |
|---|---|---|
| Per-key custom frame (378 B planar) | ✅ | ✅ |
| Lighting mode / brightness / speed | ✅ | ✅ |
| RGB palette table (483 B + 7 B Psd, padded to 512) | ✅ | ✅ encoded, needs hardware verification |
| Keymap layers (126 × 4 B) | ✅ live-verified | ⏳ encoded, not exercised on hardware |
| Macros | ⏳ block located | ❌ |

See [`reverse-engineering/docs/NEXT_FEATURES.md`](reverse-engineering/docs/NEXT_FEATURES.md) for the roadmap.

## Disclaimer

Independent interoperability project, not affiliated with Kreo. Writing to
device memory is at your own risk.
