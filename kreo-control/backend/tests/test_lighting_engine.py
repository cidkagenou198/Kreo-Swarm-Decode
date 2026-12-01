"""Tests for the lighting engine (zones, effects, frame builders)."""

from __future__ import annotations

import struct
from pathlib import Path

import pytest

KB_INI_PATH = str(Path(__file__).resolve().parents[3] / "reverse-engineering" / "target" / "KB.ini")

from kreo_control.lighting.constants import (
    CUSTOM_FRAME_SIZE,
    RGB_TABLE_TABLE_BYTES,
    RGB_TABLE_ENTRY_SIZE,
    RGB_TABLE_ENTRY_COUNT,
    RGB_TABLE_TOTAL_BYTES,
    RGB_TABLE_PSD_TRAILER_SIZE,
    TOTAL_MATRIX_KEYS,
)
from kreo_control.lighting.effects import (
    EffectParams,
    build_planar_frame,
    build_rgb_table,
    render_effect,
    render_effect_planar,
    render_effect_rgb_table,
)
from kreo_control.lighting.models import RGBColor
from kreo_control.lighting.zones import (
    KeyGeometry,
    load_swarm75_zones,
    parse_kb_ini,
)


class TestConstants:
    """Test lighting constants match hardware specifications."""

    def test_custom_frame_size(self):
        assert CUSTOM_FRAME_SIZE == 378  # 3 × 126

    def test_rgb_table_bytes(self):
        assert RGB_TABLE_TABLE_BYTES == 483  # 23 × 21
        assert RGB_TABLE_ENTRY_SIZE == 21    # 7 × 3
        assert RGB_TABLE_ENTRY_COUNT == 23
        assert RGB_TABLE_TOTAL_BYTES == 490  # 483 + 7
        assert RGB_TABLE_PSD_TRAILER_SIZE == 7

    def test_matrix_keys(self):
        assert TOTAL_MATRIX_KEYS == 126


class TestZoneParsing:
    """Test KB.ini [KEY] section parsing."""

    def test_parse_kb_ini(self):
        # KB.ini comes from the vendor install; copy it to reverse-engineering/target/
        ini_path = KB_INI_PATH
        import shutil
        src = r"C:\Program Files (x86)\KreoSWARM75\Dev\kb\KB.ini"
        try:
            shutil.copy2(src, ini_path)
        except FileNotFoundError:
            pytest.skip("KB.ini not found at expected location")

        keys, effects = parse_kb_ini(ini_path)

        # Should have 83 keys (K1..K83)
        assert len(keys) == 83

        # Keys should be sorted by matrix_index
        indices = [k.matrix_index for k in keys]
        assert indices == sorted(indices)

        # Check a few known keys
        esc = next(k for k in keys if k.key_num == 1)
        assert esc.hid_usage == 0x1B
        assert esc.matrix_index == 0

        tab = next(k for k in keys if k.key_num == 30)  # Tab is K30
        assert tab.hid_usage == 0x09
        assert tab.matrix_index == 2

        # Effects should have 24 entries (LedOpt1..24, some empty)
        assert len(effects) >= 20
        assert 1 in effects  # LedOpt1
        assert effects[1]["hw_id"] == 1

    def test_load_swarm75_zones(self):
        ini_path = KB_INI_PATH
        import shutil
        src = r"C:\Program Files (x86)\KreoSWARM75\Dev\kb\KB.ini"
        try:
            shutil.copy2(src, ini_path)
        except FileNotFoundError:
            pytest.skip("KB.ini not found at expected location")

        keys, zones, effects = load_swarm75_zones(ini_path)
        assert len(keys) == 83
        assert len(zones) == 7
        assert len(effects) >= 20

        # Each zone should have all key indices
        for z in zones:
            assert len(z.key_indices) == 83


class TestPlanarFrameBuilder:
    """Test 378-byte planar frame construction."""

    def test_build_planar_frame_basic(self):
        # 126 keys, all red
        colors = [(255, 0, 0)] * TOTAL_MATRIX_KEYS
        frame = build_planar_frame(colors)

        assert len(frame) == CUSTOM_FRAME_SIZE

        # Plane 0 (R): all 255
        assert all(b == 255 for b in frame[0:126])
        # Plane 1 (G): all 0
        assert all(b == 0 for b in frame[126:252])
        # Plane 2 (B): all 0
        assert all(b == 0 for b in frame[252:378])

    def test_build_planar_frame_bgr_order(self):
        colors = [(10, 20, 30)] * TOTAL_MATRIX_KEYS
        # BGR order (vendor fallback when RGBIndex absent)
        frame = build_planar_frame(colors, plane_order=(2, 1, 0))

        # Plane 0 (B): 30
        assert all(b == 30 for b in frame[0:126])
        # Plane 1 (G): 20
        assert all(b == 20 for b in frame[126:252])
        # Plane 2 (R): 10
        assert all(b == 10 for b in frame[252:378])

    def test_build_planar_frame_wrong_length(self):
        colors = [(255, 0, 0)] * 100
        with pytest.raises(ValueError, match="Expected 126 colors"):
            build_planar_frame(colors)


class TestRGBTableBuilder:
    """Test 483-byte RGB palette table construction."""

    def test_build_rgb_table_basic(self):
        # 23 groups, 7 colors each
        group_colors = [[(255, 0, 0)] * 7 for _ in range(RGB_TABLE_ENTRY_COUNT)]
        table = build_rgb_table(group_colors)

        assert len(table) == RGB_TABLE_TABLE_BYTES

        # Each entry is 21 bytes (7 RGB)
        for g in range(RGB_TABLE_ENTRY_COUNT):
            start = g * RGB_TABLE_ENTRY_SIZE
            entry = table[start:start + RGB_TABLE_ENTRY_SIZE]
            # 7 × (255,0,0) = 7 × 3 bytes
            assert len(entry) == 21
            for i in range(7):
                assert entry[i*3] == 255
                assert entry[i*3+1] == 0
                assert entry[i*3+2] == 0

    def test_build_rgb_table_channel_order(self):
        group_colors = [[(10, 20, 30)] * 7 for _ in range(RGB_TABLE_ENTRY_COUNT)]
        # BGR channel order
        table = build_rgb_table(group_colors, channel_order=(2, 1, 0))

        entry = table[0:21]
        for i in range(7):
            assert entry[i*3] == 30   # B
            assert entry[i*3+1] == 20 # G
            assert entry[i*3+2] == 10 # R

    def test_build_rgb_table_wrong_group_count(self):
        group_colors = [[(255, 0, 0)] * 7 for _ in range(10)]
        with pytest.raises(ValueError, match="Expected 23 groups"):
            build_rgb_table(group_colors)

    def test_build_rgb_table_wrong_colors_per_group(self):
        group_colors = [[(255, 0, 0)] * 5 for _ in range(RGB_TABLE_ENTRY_COUNT)]
        with pytest.raises(ValueError, match="Each group needs 7 colours"):
            build_rgb_table(group_colors)


class TestEffectRendering:
    """Test effect renderers produce valid output."""

    @pytest.fixture
    def params(self):
        return EffectParams(
            speed=2,
            brightness=3,
            direction=0,
            color=RGBColor(r=0, g=229, b=255),  # #00E5FF
            color_mode=1,
        )

    @pytest.fixture
    def keys(self):
        ini_path = KB_INI_PATH
        import shutil
        src = r"C:\Program Files (x86)\KreoSWARM75\Dev\kb\KB.ini"
        try:
            shutil.copy2(src, ini_path)
        except FileNotFoundError:
            pytest.skip("KB.ini not found")
        keys, _, _ = load_swarm75_zones(ini_path)
        return keys

    def test_render_static(self, params, keys):
        colors = render_effect(1, params, keys)
        assert len(colors) == TOTAL_MATRIX_KEYS
        # All keys should have same color (with brightness applied)
        expected = (0, 171, 191)  # brightness 3/4 of (0,229,255)
        for c in colors:
            assert c == expected

    def test_render_breathing(self, params, keys):
        colors = render_effect(2, params, keys, t=0.0)
        assert len(colors) == TOTAL_MATRIX_KEYS
        # At t=0, breathing should be at minimum (intensity 0)
        assert all(c == (0, 0, 0) for c in colors)

        colors = render_effect(2, params, keys, t=1.0)
        # Should have some non-zero values
        assert any(c != (0, 0, 0) for c in colors)

    def test_render_rainbow(self, params, keys):
        colors = render_effect(3, params, keys, t=0.0)
        assert len(colors) == TOTAL_MATRIX_KEYS
        # Should have variation across keys
        unique = set(colors)
        assert len(unique) > 1

    def test_render_all_effects(self, params, keys):
        """Test all effect IDs render without error."""
        for mode_id in range(0, 20):
            if mode_id == 0:
                continue  # OFF
            colors = render_effect(mode_id, params, keys, t=0.5)
            assert len(colors) == TOTAL_MATRIX_KEYS, f"Effect {mode_id}"

    def test_render_effect_planar(self, params, keys):
        planar = render_effect_planar(3, params, keys, t=0.0)
        assert len(planar) == CUSTOM_FRAME_SIZE

    def test_render_effect_rgb_table(self, params, keys):
        table = render_effect_rgb_table(3, params, keys, t=0.0)
        assert len(table) == RGB_TABLE_TABLE_BYTES


class TestEffectParams:
    """Test EffectParams validation."""

    def test_brightness_apply(self):
        from kreo_control.lighting.effects import apply_brightness
        # apply_brightness applies brightness as factor (0=off, 4=max)
        # No clamping - caller should ensure 0..4 range
        result = apply_brightness((255, 0, 0), 4)
        assert result == (255, 0, 0)  # max brightness

        result = apply_brightness((255, 0, 0), 2)
        assert result == (127, 0, 0)  # half brightness

        result = apply_brightness((255, 0, 0), 0)
        assert result == (0, 0, 0)  # off

        result = apply_brightness((255, 0, 0), -1)
        assert result == (0, 0, 0)  # negative = off

    def test_speed_range(self):
        params = EffectParams(speed=0, brightness=4, direction=0,
                              color=RGBColor(r=255, g=0, b=0), color_mode=1)
        assert params.speed == 0

        params = EffectParams(speed=4, brightness=4, direction=0,
                              color=RGBColor(r=255, g=0, b=0), color_mode=1)
        assert params.speed == 4


class TestKeyGeometry:
    """Test KeyGeometry properties."""

    def test_center_calculation(self):
        key = KeyGeometry(
            key_num=1, x1=21, y1=28, x2=44, y2=55,
            hid_type=0x02, hid_usage=0x1B, reserved=0x00, matrix_index=0
        )
        assert key.center_x == 32.5
        assert key.center_y == 41.5
        assert key.width == 23
        assert key.height == 27


if __name__ == "__main__":
    pytest.main([__file__, "-v"])