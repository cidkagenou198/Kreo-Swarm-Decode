"""Read-only: dump keymap layers 0/1 over the 2.4G dongle and cross-check led-map.json.

Usage (from kreo-control/backend):  uv run python ../../reverse-engineering/tools/hid-probes/verify_keymap.py out.json
Each led-map key's expected HID code is compared at both `protocolPos` and `ledIndex`.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "kreo-control" / "backend" / "src"))
from kreo_control.device.discovery import enumerate_kreo_devices
from kreo_control.device.transport import HidTransport
from kreo_control.device import protocol as P
from kreo_control.lighting.matrix import load_swarm75_led_map

# Minimal HID usage names for the expected logical ids
HID = {**{chr(65+i): 0x04+i for i in range(26)},
       **{str(i): 0x1E+i-1 for i in range(1,10)}, "0": 0x27,
       "ESC":0x29,"BACKSPACE":0x2A,"TAB":0x2B,"SPACE":0x2C,"MINUS":0x2D,"EQUAL":0x2E,
       "LBRACKET":0x2F,"RBRACKET":0x30,"BACKSLASH":0x31,"SEMICOLON":0x33,"QUOTE":0x34,
       "GRAVE":0x35,"COMMA":0x36,"DOT":0x37,"SLASH":0x38,"CAPSLOCK":0x39,
       **{f"F{i}":0x3A+i-1 for i in range(1,13)},
       "PRINTSCREEN":0x46,"SCROLLLOCK":0x47,"PAUSE":0x48,"INSERT":0x49,"HOME":0x4A,"PAGEUP":0x4B,
       "DELETE":0x4C,"END":0x4D,"PAGEDOWN":0x4E,"RIGHT":0x4F,"LEFT":0x50,"DOWN":0x51,"UP":0x52,
       "ENTER":0x28}
MODS = {"LCTRL":0x01,"LSHIFT":0x02,"LALT":0x04,"LGUI":0x08,"RCTRL":0x10,"RSHIFT":0x20,"RALT":0x40,"RGUI":0x80}

devs = [d for d in enumerate_kreo_devices() if d.connection_type.name == "WIRELESS"]
if not devs: sys.exit("no wireless dongle found")
layers = {}
with HidTransport(devs[0].path) as t:
    for layer in (0, 1):
        try:
            layers[layer] = P.read_keymap_wireless(t, layer)
        except Exception as e:
            print(f"layer {layer}: {e}")
json.dump({k: v.hex() for k, v in layers.items()}, open(sys.argv[1], "w"), indent=1)
if 0 not in layers: sys.exit("layer 0 unreadable - press a key to wake the keyboard and retry")

acts = P.decode_keymap_layer(layers[0])
leds = load_swarm75_led_map()
print(f"layer0 bytes={len(layers[0])} non-empty positions={sum(a.kind!='empty' for a in acts)} map keys={len(leds)}")
for field in ("protocol_pos", "led_index"):
    ok, bad, unk = 0, [], []
    for k in leds:
        idx = getattr(k, field)
        a = acts[idx] if idx < len(acts) else None
        want_u, want_m = HID.get(k.logical_id.upper()), MODS.get(k.logical_id.upper())
        if a is None: bad.append((k.logical_id, idx, "out of range")); continue
        got = f"{a.page:02x}:{a.value:06x}"
        if want_u is not None:
            (ok := ok + 1) if (a.page == 0 and a.hid_usage == want_u and not a.modifier_mask) else bad.append((k.logical_id, idx, got))
        elif want_m is not None:
            (ok := ok + 1) if (a.page == 0 and a.modifier_mask == want_m and a.hid_usage == 0) else bad.append((k.logical_id, idx, got))
        else:
            unk.append((k.logical_id, idx, got))
    print(f"\n== index by {field}: match {ok}, mismatch {len(bad)}, no-expectation {len(unk)}")
    for b in bad[:40]: print("  MISMATCH", b)
    for u in unk: print("  other   ", u)
