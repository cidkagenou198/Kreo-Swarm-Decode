"""Host-side lighting effect renderers for Kreo Swarm 75.

Based on static analysis of OemDrv.exe preview dispatcher (FUN_004305a0) and
per-effect renderers (FUN_00478860, FUN_00478940, FUN_00478a40, etc.).

The device uses:
- 126 LED positions (3 × 126 = 378 byte planar frame for SetGame)
- 23 groups × 7 colours = 483 byte palette table (SetLedRgbTab)
- 5 colour groups (GaoshouGroupNum) with 100ms delay between group frames

This module provides pure-Python implementations that generate:
- Planar frames (378 bytes) for per-key custom lighting
- Palette tables (483 bytes) for hardware effect colour configuration
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from typing import Any

from kreo_control.lighting.constants import (
    CUSTOM_FRAME_SIZE,
    RGB_TABLE_TABLE_BYTES,
    RGB_TABLE_ENTRY_SIZE,
    RGB_TABLE_ENTRY_COUNT,
    TOTAL_MATRIX_KEYS,
)
from kreo_control.lighting.models import RGBColor
from kreo_control.lighting.zones import KeyGeometry, load_swarm75_zones


@dataclass(frozen=True)
class EffectParams:
    """Common effect parameters."""
    speed: int          # 0..4
    brightness: int     # 0..4
    direction: int      # 0 or 1
    color: RGBColor     # base color (r,g,b) 0..255
    color_mode: int     # 0=single, 1=cycle, etc.


def hsv_to_rgb(h: float, s: float, v: float) -> tuple[int, int, int]:
    """Convert HSV (0..1) to RGB (0..255)."""
    i = int(h * 6)
    f = h * 6 - i
    p = v * (1 - s)
    q = v * (1 - f * s)
    t = v * (1 - (1 - f) * s)
    i %= 6
    if i == 0:
        r, g, b = v, t, p
    elif i == 1:
        r, g, b = q, v, p
    elif i == 2:
        r, g, b = p, v, t
    elif i == 3:
        r, g, b = p, q, v
    elif i == 4:
        r, g, b = t, p, v
    else:
        r, g, b = v, p, q
    return int(r * 255), int(g * 255), int(b * 255)


def apply_brightness(rgb: tuple[int, int, int], brightness: int) -> tuple[int, int, int]:
    """Apply 0..4 brightness level (0=off, 4=max)."""
    if brightness <= 0:
        return (0, 0, 0)
    factor = brightness / 4.0
    return (
        int(rgb[0] * factor),
        int(rgb[1] * factor),
        int(rgb[2] * factor),
    )


def build_planar_frame(
    colors: list[tuple[int, int, int]],
    *,
    plane_order: tuple[int, int, int] = (0, 1, 2),  # RGBIndex from cfg
) -> bytes:
    """Build 378-byte planar frame from 126 RGB colors.

    Args:
        colors: List of 126 (r,g,b) tuples
        plane_order: Byte order for R,G,B planes (from RGBIndex cfg).
                     Default (0,1,2) = RGB. Vendor fallback (2,1,0) = BGR.

    Returns:
        378 bytes: plane[0][0..125], plane[1][0..125], plane[2][0..125]
    """
    if len(colors) != TOTAL_MATRIX_KEYS:
        raise ValueError(f"Expected {TOTAL_MATRIX_KEYS} colors, got {len(colors)}")

    planes = [[0] * TOTAL_MATRIX_KEYS for _ in range(3)]
    for i, (r, g, b) in enumerate(colors):
        planes[0][i] = r
        planes[1][i] = g
        planes[2][i] = b

    # Reorder planes per RGBIndex
    out = bytearray()
    for plane_idx in plane_order:
        out.extend(planes[plane_idx])
    return bytes(out)


def build_rgb_table(
    group_colors: list[list[tuple[int, int, int]]],
    *,
    channel_order: tuple[int, int, int] = (0, 1, 2),  # RGBIndex from cfg
) -> bytes:
    """Build 483-byte RGB palette table (23 groups × 7 colours × 3 bytes).

    Args:
        group_colors: List of 23 groups, each with 7 RGB colors
        channel_order: Byte order inside each RGB triple (from RGBIndex cfg)

    Returns:
        483 bytes (23 × 21)
    """
    if len(group_colors) != RGB_TABLE_ENTRY_COUNT:
        raise ValueError(f"Expected {RGB_TABLE_ENTRY_COUNT} groups, got {len(group_colors)}")

    out = bytearray()
    for group in group_colors:
        if len(group) != 7:
            raise ValueError(f"Each group needs 7 colours, got {len(group)}")
        for r, g, b in group:
            # Apply channel permutation
            pixel = [r, g, b]
            out.append(pixel[channel_order[0]])
            out.append(pixel[channel_order[1]])
            out.append(pixel[channel_order[2]])
    return bytes(out)


# ----------------------------------------------------------------------
# Effect implementations (based on vendor preview renderers)
# ----------------------------------------------------------------------


def effect_static(params: EffectParams, keys: list[KeyGeometry]) -> list[tuple[int, int, int]]:
    """Effect 1: Static (Fixed_on) - all keys same color."""
    color = apply_brightness((params.color.r, params.color.g, params.color.b), params.brightness)
    return [color] * TOTAL_MATRIX_KEYS


def effect_breathing(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 2: Breathing (Respire) - fade in/out."""
    # Speed 0..4 maps to period ~4s..1s
    period = 4.0 - params.speed * 0.75
    phase = (t % period) / period
    # Triangle wave: 0->1->0
    intensity = 1.0 - abs(2.0 * phase - 1.0)
    intensity = intensity ** 0.5  # gamma-ish
    base = (params.color.r, params.color.g, params.color.b)
    bright = apply_brightness(base, params.brightness)
    color = tuple(int(c * intensity) for c in bright)
    return [color] * TOTAL_MATRIX_KEYS


def effect_rainbow(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 3: Rainbow - horizontal hue sweep."""
    # Speed maps to cycles per second
    speed_hz = 0.1 + params.speed * 0.15
    hue_offset = (t * speed_hz) % 1.0
    colors = []
    for i, k in enumerate(keys):
        # Spread hue across keyboard width
        hue = (hue_offset + k.center_x / 600.0) % 1.0  # ~600px wide
        rgb = hsv_to_rgb(hue, 1.0, 1.0)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_flash_away(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 4: Flash Away - random keys flash."""
    import random
    speed_hz = 1.0 + params.speed * 2.0
    # Deterministic pseudo-random based on time and key position
    colors = []
    for i, k in enumerate(keys):
        # Use key position as seed for consistent "random" pattern
        seed = int((t * speed_hz + k.matrix_index * 0.1) * 1000) % 1000
        random.seed(seed)
        if random.random() < 0.05:  # 5% chance per frame
            rgb = apply_brightness((params.color.r, params.color.g, params.color.b), params.brightness)
        else:
            rgb = (0, 0, 0)
        colors.append(rgb)
    return colors


def effect_raindrops(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 5: Raindrops - vertical falling droplets."""
    speed_px = 50.0 + params.speed * 100.0
    colors = []
    for k in keys:
        # Wave traveling down
        phase = (k.center_y - t * speed_px) % 600.0
        intensity = max(0.0, 1.0 - phase / 100.0)
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_rainbow_wheel(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 6: Rainbow Wheel - rotating hue wheel from center."""
    cx, cy = 300.0, 200.0  # approximate center
    speed_rps = 0.1 + params.speed * 0.15
    angle_offset = t * speed_rps * 2 * math.pi
    colors = []
    for k in keys:
        dx = k.center_x - cx
        dy = k.center_y - cy
        angle = math.atan2(dy, dx) + angle_offset
        hue = (angle / (2 * math.pi)) % 1.0
        rgb = hsv_to_rgb(hue, 1.0, 1.0)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_ripples(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 7: Ripples Shining - expanding circles from center."""
    cx, cy = 300.0, 200.0
    speed = 100.0 + params.speed * 200.0
    colors = []
    for k in keys:
        dx = k.center_x - cx
        dy = k.center_y - cy
        dist = math.hypot(dx, dy)
        phase = (dist - t * speed) % 300.0
        intensity = max(0.0, 1.0 - phase / 50.0)
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_stars(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 8: Stars Twinkle - random twinkling."""
    import random
    colors = []
    for i, k in enumerate(keys):
        seed = int((t * 2.0 + k.matrix_index * 0.3) * 1000) % 1000
        random.seed(seed)
        intensity = random.random() ** 2  # mostly dark, occasional bright
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_shadow_disappear(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 9: Shadow Disappear - fade out from edges."""
    speed = 50.0 + params.speed * 100.0
    colors = []
    for k in keys:
        # Distance from nearest edge
        dist_x = min(k.center_x, 600.0 - k.center_x)
        dist_y = min(k.center_y, 400.0 - k.center_y)
        dist = min(dist_x, dist_y)
        phase = (t * speed - dist) / 200.0
        intensity = max(0.0, 1.0 - phase)
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_retro_snake(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 10: Retro Snake - snake trail."""
    speed = 5.0 + params.speed * 10.0  # keys per second
    trail_len = 10
    head = int(t * speed) % TOTAL_MATRIX_KEYS
    colors = []
    for i, k in enumerate(keys):
        dist = (head - k.matrix_index) % TOTAL_MATRIX_KEYS
        if dist < trail_len:
            intensity = 1.0 - dist / trail_len
            base = (params.color.r, params.color.g, params.color.b)
            rgb = tuple(int(c * intensity) for c in base)
            rgb = apply_brightness(rgb, params.brightness)
        else:
            rgb = (0, 0, 0)
        colors.append(rgb)
    return colors


def effect_neon_stream(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 11: Neon Stream - horizontal color wave."""
    speed = 200.0 + params.speed * 400.0
    colors = []
    for k in keys:
        phase = (k.center_x - t * speed) % 600.0
        hue = (phase / 600.0) % 1.0
        rgb = hsv_to_rgb(hue, 1.0, 1.0)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_reaction(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 12: Reaction - key press ripple (simulated with time)."""
    # This would need actual key press events; simulate with decaying ripples
    speed = 150.0 + params.speed * 200.0
    colors = []
    for k in keys:
        # Simulate a ripple from center every few seconds
        cycle = (t * 0.5) % 1.0
        dx = k.center_x - 300.0
        dist = abs(dx)
        phase = (dist - cycle * 600.0) % 600.0
        intensity = max(0.0, 1.0 - phase / 100.0)
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_sine_wave(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 13: Sine Wave - vertical sine wave."""
    freq = 0.01 + params.speed * 0.01
    speed = 1.0 + params.speed * 2.0
    colors = []
    for k in keys:
        phase = k.center_y * freq - t * speed
        intensity = (math.sin(phase) + 1.0) / 2.0
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_retinue(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 14: Retinue Scanning - scanning line."""
    speed = 200.0 + params.speed * 400.0
    colors = []
    for k in keys:
        phase = (k.center_x - t * speed) % 600.0
        intensity = 1.0 if phase < 50.0 else 0.0
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_windmill(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 15: Rotating Windmill - rotating spokes."""
    cx, cy = 300.0, 200.0
    speed_rps = 0.2 + params.speed * 0.3
    angle_offset = t * speed_rps * 2 * math.pi
    spoke_count = 4
    colors = []
    for k in keys:
        dx = k.center_x - cx
        dy = k.center_y - cy
        angle = math.atan2(dy, dx) + angle_offset
        spoke_angle = 2 * math.pi / spoke_count
        spoke_phase = (angle % spoke_angle) / spoke_angle
        intensity = 1.0 if spoke_phase < 0.3 else 0.0
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_waterfall(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 16: Colorful Waterfall - vertical color cascade."""
    speed = 100.0 + params.speed * 200.0
    colors = []
    for k in keys:
        phase = (k.center_y - t * speed) % 400.0
        hue = (phase / 400.0) % 1.0
        rgb = hsv_to_rgb(hue, 1.0, 1.0)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_blossoming(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 17: Blossoming - expanding bloom from center."""
    cx, cy = 300.0, 200.0
    speed = 80.0 + params.speed * 120.0
    colors = []
    for k in keys:
        dx = k.center_x - cx
        dy = k.center_y - cy
        dist = math.hypot(dx, dy)
        phase = (t * speed - dist) % 400.0
        intensity = max(0.0, 1.0 - phase / 80.0)
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_storm(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 18: Rotating Storm - chaotic rotation."""
    cx, cy = 300.0, 200.0
    speed_rps = 0.3 + params.speed * 0.4
    angle_offset = t * speed_rps * 2 * math.pi
    import random
    colors = []
    for k in keys:
        dx = k.center_x - cx
        dy = k.center_y - cy
        angle = math.atan2(dy, dx) + angle_offset
        dist = math.hypot(dx, dy)
        # Add noise
        seed = int((t * 10 + k.matrix_index) * 1000) % 1000
        random.seed(seed)
        noise = random.random() * 0.3
        intensity = max(0.0, math.cos(angle * 3) * 0.5 + 0.5 - dist / 400.0 + noise)
        base = (params.color.r, params.color.g, params.color.b)
        rgb = tuple(int(c * intensity) for c in base)
        rgb = apply_brightness(rgb, params.brightness)
        colors.append(rgb)
    return colors


def effect_snow(params: EffectParams, keys: list[KeyGeometry], t: float) -> list[tuple[int, int, int]]:
    """Effect 19: Snow - random white sparkles."""
    import random
    colors = []
    for k in keys:
        seed = int((t * 5.0 + k.matrix_index * 0.7) * 1000) % 1000
        random.seed(seed)
        if random.random() < 0.02:
            rgb = apply_brightness((255, 255, 255), params.brightness)
        else:
            rgb = (0, 0, 0)
        colors.append(rgb)
    return colors


# Effect dispatcher matching vendor logical IDs (1..19, 21, 0)
EFFECT_RENDERERS = {
    0: lambda p, k, t: [(0, 0, 0)] * TOTAL_MATRIX_KEYS,  # OFF
    1: effect_static,
    2: effect_breathing,
    3: effect_rainbow,
    4: effect_flash_away,
    5: effect_raindrops,
    6: effect_rainbow_wheel,
    7: effect_ripples,
    8: effect_stars,
    9: effect_shadow_disappear,
    10: effect_retro_snake,
    11: effect_neon_stream,
    12: effect_reaction,
    13: effect_sine_wave,
    14: effect_retinue,
    15: effect_windmill,
    16: effect_waterfall,
    17: effect_blossoming,
    18: effect_storm,
    19: effect_snow,
    21: effect_static,  # Custom (Self-Define) - static fallback
}


def render_effect(
    logical_mode_id: int,
    params: EffectParams,
    keys: list[KeyGeometry] | None = None,
    t: float | None = None,
) -> list[tuple[int, int, int]]:
    """Render a lighting effect by logical mode ID.

    Args:
        logical_mode_id: Vendor logical mode (1..19, 21, 0)
        params: Effect parameters (speed, brightness, direction, color, color_mode)
        keys: Key geometries (loaded from KB.ini if not provided)
        t: Time in seconds (current time if not provided)

    Returns:
        List of 126 (r,g,b) tuples for the planar frame.
    """
    if keys is None:
        keys, _, _ = load_swarm75_zones()
    if t is None:
        t = time.time()

    renderer = EFFECT_RENDERERS.get(logical_mode_id, effect_static)
    # Effects with time parameter
    if logical_mode_id in {2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19}:
        return renderer(params, keys, t)
    return renderer(params, keys)


def render_effect_planar(
    logical_mode_id: int,
    params: EffectParams,
    keys: list[KeyGeometry] | None = None,
    t: float | None = None,
    plane_order: tuple[int, int, int] = (0, 1, 2),
) -> bytes:
    """Render effect directly to 378-byte planar frame."""
    colors = render_effect(logical_mode_id, params, keys, t)
    return build_planar_frame(colors, plane_order=plane_order)


def render_effect_rgb_table(
    logical_mode_id: int,
    params: EffectParams,
    keys: list[KeyGeometry] | None = None,
    t: float | None = None,
    channel_order: tuple[int, int, int] = (0, 1, 2),
) -> bytes:
    """Render effect to 483-byte RGB palette table (23 groups × 7 colors).

    For hardware effects, the palette is typically a gradient or pattern
    that the firmware animates. We generate a representative palette.
    """
    if keys is None:
        keys, _, _ = load_swarm75_zones()
    if t is None:
        t = time.time()

    # Generate one frame to extract palette colors
    colors = render_effect(logical_mode_id, params, keys, t)

    # Build 23 groups × 7 colors from the rendered frame
    # Group keys by zone (approximate: 126 keys / 23 groups ≈ 5-6 keys per group)
    group_colors = []
    keys_per_group = max(1, TOTAL_MATRIX_KEYS // RGB_TABLE_ENTRY_COUNT)

    for g in range(RGB_TABLE_ENTRY_COUNT):
        start = g * keys_per_group
        end = min(start + keys_per_group, TOTAL_MATRIX_KEYS)
        group_keys = colors[start:end]

        # Create 7-color palette from this group's keys
        if group_keys:
            # Sample 7 colors evenly from the group
            palette = []
            for i in range(7):
                idx = int(i * (len(group_keys) - 1) / 6) if len(group_keys) > 1 else 0
                palette.append(group_keys[idx])
        else:
            palette = [(0, 0, 0)] * 7

        group_colors.append(palette)

    return build_rgb_table(group_colors, channel_order=channel_order)


if __name__ == "__main__":
    # Quick test
    keys, zones, effects = load_swarm75_zones()
    print(f"Loaded {len(keys)} keys, {len(zones)} zones, {len(effects)} effects")

    params = EffectParams(
        speed=2,
        brightness=3,
        direction=0,
        color=RGBColor(0, 229, 255),  # #00E5FF
        color_mode=1,
    )

    for mode_id in [1, 2, 3, 4, 6, 10, 18]:
        planar = render_effect_planar(mode_id, params, keys)
        print(f"Mode {mode_id}: planar frame {len(planar)} bytes")

    table = render_effect_rgb_table(3, params, keys)
    print(f"RGB table: {len(table)} bytes")