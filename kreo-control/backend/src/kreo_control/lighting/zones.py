"""Zone geometry and KB.ini parsing for Kreo Swarm 75.

Parses the vendor's KB.ini [KEY] section to extract per-key geometry (x1,y1,x2,y2),
HID usage, and matrix index. Provides zone grouping utilities for lighting effects.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class KeyGeometry:
    """Physical key geometry from KB.ini [KEY] section."""
    key_num: int           # K1, K2, ... K83
    x1: int
    y1: int
    x2: int
    y2: int
    hid_type: int          # 0x02 for standard keys
    hid_usage: int         # Windows virtual-key code
    reserved: int          # always 0x00
    matrix_index: int      # 0..95 (firmware key position)

    @property
    def center_x(self) -> float:
        return (self.x1 + self.x2) / 2.0

    @property
    def center_y(self) -> float:
        return (self.y1 + self.y2) / 2.0

    @property
    def width(self) -> int:
        return self.x2 - self.x1

    @property
    def height(self) -> int:
        return self.y2 - self.y1


@dataclass(frozen=True)
class ZoneInfo:
    """Lighting zone definition (7 zones per key from RGB table)."""
    zone_id: int           # 0..6
    name: str
    key_indices: list[int] # matrix indices belonging to this zone


# KB.ini [KEY] regex: K<number>=x1,y1,x2,y2, type,code,0x00,matrix_index
KEY_PATTERN = re.compile(
    r"^K(?P<num>\d+)\s*=\s*(?P<x1>\d+),(?P<y1>\d+),(?P<x2>\d+),(?P<y2>\d+)"
    r"\s*,\s*0x(?P<type>[0-9A-Fa-f]{2})"
    r"\s*,\s*0x(?P<code>[0-9A-Fa-f]{2,4})"
    r"\s*,\s*0x(?P<reserved>[0-9A-Fa-f]{2})"
    r"\s*,\s*(?P<matrix>\d+)\s*$"
)

# Effect table regex: LedOpt<number>=enabled,hw_id,speed,light,direct,random,color
EFFECT_PATTERN = re.compile(
    r"^LedOpt(?P<num>\d+)\s*=\s*(?P<vals>[\d,]+)\s*$"
)


def parse_kb_ini(ini_path: str | Path) -> tuple[list[KeyGeometry], dict[int, dict[str, int]]]:
    """Parse KB.ini and return (key_geometries, effect_table).

    Returns:
        - List of KeyGeometry sorted by matrix_index (firmware order)
        - Dict mapping logical effect ID -> {enabled, hw_id, speed, light, direct, random, color}
    """
    path = Path(ini_path)
    content = path.read_text(encoding="utf-8")

    keys: list[KeyGeometry] = []
    effects: dict[int, dict[str, int]] = {}

    in_key_section = False
    for line in content.splitlines():
        line = line.strip()
        if line == "[KEY]":
            in_key_section = True
            continue
        if line.startswith("[") and line.endswith("]"):
            in_key_section = False
            continue

        if in_key_section and line and not line.startswith(";"):
            m = KEY_PATTERN.match(line)
            if m:
                keys.append(KeyGeometry(
                    key_num=int(m.group("num")),
                    x1=int(m.group("x1")),
                    y1=int(m.group("y1")),
                    x2=int(m.group("x2")),
                    y2=int(m.group("y2")),
                    hid_type=int(m.group("type"), 16),
                    hid_usage=int(m.group("code"), 16),
                    reserved=int(m.group("reserved"), 16),
                    matrix_index=int(m.group("matrix")),
                ))

        # Parse effect table (LedOpt1..24)
        m = EFFECT_PATTERN.match(line)
        if m:
            vals = list(map(int, m.group("vals").split(",")))
            if len(vals) >= 7:
                logical_id = int(m.group("num"))
                effects[logical_id] = {
                    "enabled": vals[0],
                    "hw_id": vals[1],
                    "speed": vals[2],
                    "light": vals[3],
                    "direct": vals[4],
                    "random": vals[5],
                    "color": vals[6],
                }

    # Sort by matrix_index (firmware key position)
    keys.sort(key=lambda k: k.matrix_index)
    return keys, effects


def build_zone_map(keys: list[KeyGeometry], num_zones: int = 7) -> list[ZoneInfo]:
    """Build zone mapping from key geometries.

    The vendor RGB table has 7 zones per key (21 bytes = 7 RGB triples).
    This groups keys into 7 zones based on their physical layout.
    """
    # For now, assign each key to all 7 zones (per-key RGB)
    # The zone structure comes from the 7-colour palette per group
    zones = []
    for z in range(num_zones):
        zones.append(ZoneInfo(
            zone_id=z,
            name=f"zone_{z}",
            key_indices=[k.matrix_index for k in keys],
        ))
    return zones


def get_key_by_matrix_index(keys: list[KeyGeometry], matrix_index: int) -> KeyGeometry | None:
    """Look up key geometry by firmware matrix index."""
    for k in keys:
        if k.matrix_index == matrix_index:
            return k
    return None


def get_keys_in_region(
    keys: list[KeyGeometry],
    x_min: float,
    y_min: float,
    x_max: float,
    y_max: float,
) -> list[KeyGeometry]:
    """Return keys whose centers fall within the given rectangle."""
    return [
        k for k in keys
        if x_min <= k.center_x <= x_max and y_min <= k.center_y <= y_max
    ]


# Default KB.ini path for the installed software
DEFAULT_KB_INI = Path(r"C:\Program Files (x86)\KreoSWARM75\Dev\kb\KB.ini")


def load_swarm75_zones(ini_path: str | Path | None = None) -> tuple[list[KeyGeometry], list[ZoneInfo], dict[int, dict[str, int]]]:
    """Load Swarm 75 zone geometry from KB.ini.

    Returns:
        - keys: list of KeyGeometry sorted by matrix_index
        - zones: list of ZoneInfo (7 zones)
        - effects: effect table mapping
    """
    if ini_path is None:
        ini_path = DEFAULT_KB_INI
    keys, effects = parse_kb_ini(ini_path)
    zones = build_zone_map(keys)
    return keys, zones, effects


if __name__ == "__main__":
    # Quick test
    keys, zones, effects = load_swarm75_zones()
    print(f"Loaded {len(keys)} keys, {len(zones)} zones, {len(effects)} effects")
    for k in keys[:5]:
        print(f"  K{k.key_num}: matrix={k.matrix_index}, pos=({k.center_x:.0f},{k.center_y:.0f}), usage=0x{k.hid_usage:02X}")
    for eid, edata in sorted(effects.items()):
        print(f"  LedOpt{eid}: hw={edata['hw_id']}, caps={edata}")