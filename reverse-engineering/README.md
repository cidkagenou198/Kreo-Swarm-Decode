# Reverse-engineering workspace

Everything used to decode the Swarm 75 protocol. The app in `../kreo-control`
does not depend on anything here.

```
reverse-engineering/
├── docs/
│   ├── FINDINGS.md                 Main write-up: transports, commands, structures, evidence
│   ├── protocol_spec.md            Byte-level spec of every confirmed command
│   ├── NEXT_FEATURES.md            Ranked roadmap with open items
│   └── KreoSWARM75_Findings_and_Protocol_Spec.pdf
│
├── tools/
│   ├── hid-probes/                 Talk to the real keyboard (needs `hidapi`; Windows)
│   │   ├── probe_wired*.py         Wired feature-report probes
│   │   ├── probe_dongle.py         2.4 GHz dongle probes
│   │   ├── probe_keymap*.py        Keymap layer reads
│   │   ├── probe_sizes.py          Payload size discovery
│   │   ├── probe_game_rgbtab.py    Custom frame / RGB table reads
│   │   ├── probe_driver_paths.py   Drives the real kreo_control code paths
│   │   └── dump_caps*.py, hid_descriptor.py   HID capability / descriptor dumps
│   ├── binary-analysis/            Static helpers for OemDrv.exe
│   │   ├── peutil.py               Minimal PE parser (shared by the scripts below)
│   │   └── dumpvt.py, find*.py     Vtable / pointer / string / device-class search
│   └── ghidra_scripts/             Headless Ghidra scripts (ReaDump / ReaFind / ReaGrep)
│
├── evidence/                       Raw outputs cited by docs/FINDINGS.md
│   ├── decompilation/              out_decomp_*.txt, vendor_decomp_3632.c
│   ├── disassembly/                out_disasm_*.txt, code_windows_hex.txt
│   ├── xrefs/                      out_xrefs_*.txt, out_grep_*.txt, out_find_scalars.txt
│   ├── symbols/                    functions, imports, strings, symbols, Ghidra import log
│   └── device-logs/                Live device probe captures
│
├── target/       (git-ignored)     Put OemDrv.exe and KB.ini from the vendor install here
└── ghidra_proj/  (git-ignored)     Local Ghidra project database
```

`FINDINGS.md` cites evidence files by bare filename. Look them up under `evidence/`.

## Running the tools

Scripts locate their inputs relative to their own location, so they run from
any working directory:

```powershell
python reverse-engineering/tools/hid-probes/probe_wired.py
python reverse-engineering/tools/binary-analysis/findstr.py   # needs target/OemDrv.exe
```

The backend tests in `test_lighting_engine.py` that need `KB.ini` are skipped
unless `target/KB.ini` exists.
