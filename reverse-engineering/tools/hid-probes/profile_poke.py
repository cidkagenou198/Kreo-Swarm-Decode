"""Read-modify-write selected bytes of the 128-byte profile over the 2.4G dongle.

WRITES TO THE KEYBOARD. Usage (from kreo-control/backend):
  uv run python ../../reverse-engineering/tools/hid-probes/profile_poke.py 9=1 10=0
Offsets/values are decimal or 0x-hex. Prints the profile before and after.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "kreo-control" / "backend" / "src"))
from kreo_control.device import protocol as P  # noqa: E402
from kreo_control.device.discovery import enumerate_kreo_devices  # noqa: E402
from kreo_control.device.transport import HidTransport  # noqa: E402

edits = {int(k, 0): int(v, 0) for k, v in (a.split("=") for a in sys.argv[1:])}
dev = next(d for d in enumerate_kreo_devices() if d.connection_type.name == "WIRELESS")
with HidTransport(dev.path) as t:
    before = P.read_profile_wireless(t)
    after = bytearray(before)
    for off, val in edits.items():
        after[off] = val
    P.write_profile_wireless(t, bytes(after))
    check = P.read_profile_wireless(t)
print("before:", before[:16].hex(" "))
print("wrote: ", bytes(after[:16]).hex(" "))
print("read:  ", check[:16].hex(" "), "| stuck" if check == bytes(after) else "| DEVICE CHANGED IT")
