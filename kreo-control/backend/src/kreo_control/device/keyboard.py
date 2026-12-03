from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any

from kreo_control.device.discovery import get_active_device
from kreo_control.device.models import ConnectionType, DeviceDescriptor
from kreo_control.device.protocol import (
    CUSTOM_BRIGHTNESS_OFFSET,
    CUSTOM_MODE_ID,
    STATIC_MODE_ID,
    build_profile_write,
    parse_mode_id,
    parse_profile_to_state,
    read_custom_light_wired,
    read_custom_light_wireless,
    read_light_table_wired,
    read_light_table_wireless,
    read_profile_wired,
    read_profile_wireless,
    update_light_table_color,
    write_custom_light_wired,
    write_custom_light_wireless,
    write_custom_light_wireless_verified,
    write_light_table_wired,
    write_light_table_wireless,
    write_profile_wired,
    write_profile_wireless,
)
from kreo_control.device.transport import (
    HidTransport,
    KreoDeviceNotFoundError,
    KreoProtocolError,
    KreoTimeoutError,
)
from kreo_control.lighting.constants import CUSTOM_FRAME_SIZE, LIGHTING_MODES, MODE_NAME_TO_ID
from kreo_control.lighting.matrix import (
    build_planar_custom_frame,
    load_swarm75_led_map,
    parse_planar_custom_light_color,
    rgb_to_hex,
)
from kreo_control.lighting.models import KeyLedInfo, LightingState


logger = logging.getLogger(__name__)

MARKER_FF = bytes([0xFF, 0xFF])  # profile table marker at 0x38
MARKER_TAIL = bytes([0x5A, 0xA5])  # profile tail at 126

FRAME_CACHE_PATH = Path(__file__).resolve().parents[3] / "data" / "custom_frame.bin"


class KreoKeyboard:
    """Unified hardware controller interface for the Kreo Swarm 75 keyboard."""

    _instance: KreoKeyboard | None = None
    _lock = threading.RLock()

    def __init__(self, descriptor: DeviceDescriptor | None = None) -> None:
        self.descriptor: DeviceDescriptor | None = descriptor
        self._transport: HidTransport | None = None
        self._cached_profile: bytes | None = None
        self._cached_table: bytes | None = None
        self._cached_custom_frame: bytes | None = self._load_persisted_frame()
        self._current_mode_id: int | None = None
        self._frame_synced = False
        self._last_device_check = 0.0
        self._last_stream_write = 0.0

    @staticmethod
    def _load_persisted_frame() -> bytes:
        if FRAME_CACHE_PATH.exists() and FRAME_CACHE_PATH.stat().st_size == CUSTOM_FRAME_SIZE:
            try:
                return FRAME_CACHE_PATH.read_bytes()
            except Exception:
                pass
        led_map = load_swarm75_led_map()
        baseline = {k.ui_key: "#00E5FF" for k in led_map}
        frame = build_planar_custom_frame(baseline)
        try:
            FRAME_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
            FRAME_CACHE_PATH.write_bytes(frame)
        except Exception:
            pass
        return frame

    @staticmethod
    def _save_persisted_frame(frame: bytes) -> None:
        try:
            FRAME_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
            FRAME_CACHE_PATH.write_bytes(frame)
        except Exception:
            pass

    @classmethod
    def get_shared_instance(cls) -> KreoKeyboard:
        """Get or initialize singleton instance."""
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    @classmethod
    def auto_connect(cls) -> KreoKeyboard:
        """Find the active keyboard and initialize connection."""
        inst = cls.get_shared_instance()
        inst.connect()
        return inst

    # How often connect() re-enumerates to notice a better link (e.g. the cable
    # switched to wired while the 2.4G dongle is still plugged in).
    DEVICE_RECHECK_S = 1.5
    # Minimum time between streamed frames on the wired link. Back-to-back
    # wired frames are unproven on hardware; a short gap keeps the firmware's
    # frame handling from being flooded (a wired frame write takes ~13 ms).
    WIRED_STREAM_MIN_GAP_S = 0.04

    def connect(self) -> None:
        """Open the HID transport to the preferred device (wired over 2.4G).

        The dongle stays enumerated when the keyboard is switched to wired, so an
        already-open dongle handle is not proof it is still the right device:
        re-check periodically and move to the wired interface when it appears.
        """
        with self._lock:
            now = time.monotonic()
            is_open = self._transport is not None and self._transport.is_open
            if is_open and self.descriptor is not None and now - self._last_device_check < self.DEVICE_RECHECK_S:
                return
            self._last_device_check = now

            best = get_active_device()
            if best is None:
                if is_open:
                    return  # enumeration can blip; let the next I/O decide
                raise KreoDeviceNotFoundError("No supported Kreo Swarm 75 device found.")

            if self.descriptor is None or best.path != self.descriptor.path:
                if self.descriptor is not None:
                    logger.info(
                        "Switching keyboard link: %s -> %s",
                        self.descriptor.connection_type.value,
                        best.connection_type.value,
                    )
                if self._transport is not None:
                    self._transport.close()
                    self._transport = None
                self.descriptor = best
                # Per-link state must be re-read over the new transport.
                self._cached_profile = None
                self._cached_table = None
                self._current_mode_id = None
                self._frame_synced = False

            if self._transport is None or not self._transport.is_open:
                self._transport = HidTransport(self.descriptor.path)
                self._transport.open()

    def disconnect(self) -> None:
        """Close HID transport."""
        with self._lock:
            self._frame_synced = False
            if self._transport is not None:
                self._transport.close()
                self._transport = None

    @property
    def is_connected(self) -> bool:
        return self._transport is not None and self._transport.is_open

    def _ensure_connected(self) -> tuple[HidTransport, DeviceDescriptor]:
        if not self.is_connected or self._transport is None or self.descriptor is None:
            self.connect()
        assert self._transport is not None
        assert self.descriptor is not None
        return self._transport, self.descriptor

    def get_lighting_state(self) -> LightingState:
        """Read active hardware profile and light table with fallback to cached state."""
        with self._lock:
            try:
                transport, dev = self._ensure_connected()
                if dev.connection_type == ConnectionType.WIRED:
                    profile = read_profile_wired(transport)
                    try:
                        table = read_light_table_wired(transport)
                    except Exception:
                        table = self._cached_table
                else:
                    profile = read_profile_wireless(transport)
                    try:
                        table = read_light_table_wireless(transport)
                    except Exception:
                        table = self._cached_table

                self._cached_profile = profile
                self._cached_table = table
                state = parse_profile_to_state(profile, table)
                self._current_mode_id = state.mode_id
                return state
            except Exception:
                # If wireless keyboard is sleeping or query timed out, use last known cache
                if self._cached_profile is not None:
                    return parse_profile_to_state(self._cached_profile, self._cached_table)
                # Default baseline
                return LightingState(
                    mode_id=3,
                    mode_name="Rainbow",
                    brightness=3,
                    speed=2,
                    direction=0,
                    color_mode=1,
                    color="#00E5FF",
                    is_custom_per_key=False,
                )

    def set_global_lighting(
        self,
        *,
        mode: str | int,
        brightness: int = 3,
        speed: int = 2,
        direction: int = 0,
        color: str | None = None,
    ) -> LightingState:
        """Apply a hardware lighting mode, brightness, speed, direction, and optional color."""
        # Resolve mode ID
        if isinstance(mode, int):
            mode_id = mode
        else:
            clean_mode = mode.lower().strip().replace("-", "_").replace(" ", "_")
            mode_id = MODE_NAME_TO_ID.get(clean_mode, 1)

        with self._lock:
            transport, dev = self._ensure_connected()

            # Read current profile if not cached (never invent one: see _read_profile)
            if self._cached_profile is None:
                self._cached_profile = self._read_profile(transport, dev)

            current_profile = self._cached_profile

            # Build updated profile
            updated_profile = build_profile_write(
                current_profile,
                mode_id=mode_id,
                brightness_level=min(4, max(0, brightness)),
                speed=min(4, max(0, speed)),
                direction=min(1, max(0, direction)),
                effect_type=0 if color is not None else 1,
            )

            # Write profile
            if dev.connection_type == ConnectionType.WIRED:
                write_profile_wired(transport, updated_profile)
                if color:
                    try:
                        table = read_light_table_wired(transport)
                        updated_table = update_light_table_color(table, mode_id, hex_to_rgb(color))
                        write_light_table_wired(transport, updated_table)
                        self._cached_table = updated_table
                    except Exception:
                        pass
            else:
                write_profile_wireless(transport, updated_profile)
                if color:
                    try:
                        table = read_light_table_wireless(transport)
                        updated_table = update_light_table_color(table, mode_id, hex_to_rgb(color))
                        write_light_table_wireless(transport, updated_table)
                        self._cached_table = updated_table
                    except Exception:
                        pass

            time.sleep(0.02)
            self._cached_profile = updated_profile
            self._current_mode_id = mode_id
            return parse_profile_to_state(updated_profile, self._cached_table)

    def get_per_key_lighting(self) -> list[KeyLedInfo]:
        """Get RGB colors for all 82 keys (the keyboard's real frame once synced)."""
        led_map = load_swarm75_led_map()
        with self._lock:
            try:
                transport, dev = self._ensure_connected()
                self._sync_frame_from_device(transport, dev)
            except Exception:
                pass  # offline: fall back to the last known frame

        frame = self._cached_custom_frame or self._load_persisted_frame()
        self._cached_custom_frame = frame

        keys: list[KeyLedInfo] = []
        for entry in led_map:
            color = "#273240"
            if frame is not None and len(frame) == CUSTOM_FRAME_SIZE:
                color = parse_planar_custom_light_color(frame, entry.led_index)

            keys.append(
                KeyLedInfo(
                    logical_id=entry.logical_id,
                    ui_key=entry.ui_key,
                    label=entry.label,
                    svg_id=entry.svg_id,
                    led_index=entry.led_index,
                    row=entry.row,
                    col=entry.col,
                    color=color,
                )
            )

        return keys

    def _sync_frame_from_device(self, transport: HidTransport, dev: DeviceDescriptor) -> None:
        """Adopt the keyboard's displayed frame as the edit base, once per connection.

        Edits are merged onto the cached frame, so a stale cache (backend restart,
        another tool wrote the keyboard) would repaint every other key. Reading the
        real frame first means changing one key leaves the other 81 untouched.
        """
        if self._frame_synced:
            return
        try:
            if dev.connection_type == ConnectionType.WIRED:
                frame = read_custom_light_wired(transport, group=0)
            else:
                frame = read_custom_light_wireless(transport, group=0)
        except Exception:
            return  # keep the cache; try again on the next write
        if len(frame) == CUSTOM_FRAME_SIZE:
            self._cached_custom_frame = frame
            self._save_persisted_frame(frame)
            self._frame_synced = True

    @staticmethod
    def _read_profile(transport: HidTransport, dev: DeviceDescriptor) -> bytes:
        """Read the 128-byte settings block and refuse anything that is not one.

        Every profile write is a read-modify-write of this block. The old code fell
        back to 128 zero bytes when a read failed (e.g. while the keyboard switches
        between cable and dongle) and then WROTE that back, wiping the per-effect
        brightness/speed table on the keyboard (seen live 2026-12-03). Raising here
        means a failed read can never be written to the device.
        """
        if dev.connection_type == ConnectionType.WIRED:
            profile = read_profile_wired(transport)
        else:
            profile = read_profile_wireless(transport)
        if len(profile) < 128 or profile[0x38:0x3A] != MARKER_FF or profile[126:128] != MARKER_TAIL:
            raise KreoProtocolError(
                f"Settings block read back invalid ({len(profile)} bytes); refusing to write it"
            )
        return bytes(profile)

    def _ensure_custom_mode(self, transport: HidTransport, dev: DeviceDescriptor) -> None:
        """Switch the keyboard to Custom Per-Key mode (277) unless it is already active."""
        if self._cached_profile is None:
            self._cached_profile = self._read_profile(transport, dev)

        current_mode = parse_mode_id(self._cached_profile) if self._cached_profile else None
        if current_mode != CUSTOM_MODE_ID or self._current_mode_id != CUSTOM_MODE_ID:
            # Keep the user's per-key brightness (byte 6); only an unset 0 becomes full.
            keep = self._cached_profile[CUSTOM_BRIGHTNESS_OFFSET] or 4
            updated_profile = build_profile_write(
                self._cached_profile,
                mode_id=CUSTOM_MODE_ID,
                brightness_level=keep,
                speed=0,
                effect_type=1,
            )
            if dev.connection_type == ConnectionType.WIRED:
                write_profile_wired(transport, updated_profile)
            else:
                write_profile_wireless(transport, updated_profile)
            self._cached_profile = updated_profile
            time.sleep(0.04)

        self._current_mode_id = CUSTOM_MODE_ID

    def set_per_key_lighting(self, edits: dict[str, str]) -> list[KeyLedInfo]:
        """Apply custom colors to keys and activate Custom Per-Key mode (277)."""
        with self._lock:
            transport, dev = self._ensure_connected()

            # 1. Switch to custom mode 277 if not already active
            self._ensure_custom_mode(transport, dev)
            self._sync_frame_from_device(transport, dev)

            # 2. Build and write custom light frame (planar format for both wired and wireless)
            # Static analysis: one frame per colour group (GaoshouGroupNum, default 1)
            base_frame = self._cached_custom_frame or self._load_persisted_frame()
            new_frame = build_planar_custom_frame(edits, base_frame)

            # One write per link. Verified live 2026-12-03 (wired): the group byte
            # is ignored, all five "groups" are one buffer (last write wins), and
            # every SetGame write makes the keyboard blank and reload, so the old
            # five writes meant five blinks per edit. Wireless: group 0 only
            # (verified 2026-12-02: writing groups 1-4 over the dongle blanks it).
            if dev.connection_type == ConnectionType.WIRED:
                write_custom_light_wired(transport, new_frame, group=0)
            else:
                # Read back and repair dropped packets so every key lands exactly.
                if not write_custom_light_wireless_verified(transport, new_frame, group=0):
                    logger.warning("Per-key frame could not be verified on the keyboard")

            self._cached_custom_frame = new_frame
            self._save_persisted_frame(new_frame)

            # 3. Construct updated key list directly from frame in memory
            led_map = load_swarm75_led_map()
            keys: list[KeyLedInfo] = []
            for entry in led_map:
                color = parse_planar_custom_light_color(new_frame, entry.led_index)

                keys.append(
                    KeyLedInfo(
                        logical_id=entry.logical_id,
                        ui_key=entry.ui_key,
                        label=entry.label,
                        svg_id=entry.svg_id,
                        led_index=entry.led_index,
                        row=entry.row,
                        col=entry.col,
                        color=color,
                    )
                )

            return keys

    # ------------------------------------------------------------------
    # Live effect streaming
    # ------------------------------------------------------------------

    def stream_frame(self, colors: dict[str, str]) -> bytes:
        """Push one animation frame as fast as the transport allows.

        Unlike :meth:`set_per_key_lighting` this writes colour group 0 only, with
        no inter-group delay, and does not persist the frame: the saved per-key
        design stays in ``_cached_custom_frame`` so :meth:`end_stream` can restore
        it. Keys missing from ``colors`` keep their saved colour.
        """
        with self._lock:
            transport, dev = self._ensure_connected()
            self._ensure_custom_mode(transport, dev)
            self._sync_frame_from_device(transport, dev)
            base_frame = self._cached_custom_frame or self._load_persisted_frame()
            frame = build_planar_custom_frame(colors, base_frame)
            if dev.connection_type == ConnectionType.WIRED:
                wait = self.WIRED_STREAM_MIN_GAP_S - (time.monotonic() - self._last_stream_write)
                if wait > 0:
                    time.sleep(wait)
                write_custom_light_wired(transport, frame, group=0)
                self._last_stream_write = time.monotonic()
            else:
                write_custom_light_wireless(transport, frame, group=0)
            return frame

    def end_stream(self) -> None:
        """Put the saved per-key design back after an effect stream."""
        with self._lock:
            transport, dev = self._ensure_connected()
            frame = self._cached_custom_frame or self._load_persisted_frame()
            if dev.connection_type == ConnectionType.WIRED:
                write_custom_light_wired(transport, frame, group=0)
            elif not write_custom_light_wireless_verified(transport, frame, group=0):
                logger.warning("Saved design could not be verified after streaming")

    # ------------------------------------------------------------------
    # Hardware read-back
    # ------------------------------------------------------------------

    def read_back(self) -> dict[str, Any]:
        """Read what the keyboard actually holds: profile mode bytes and the
        displayed per-key frame (colour group 0). Nothing comes from cache."""
        with self._lock:
            transport, dev = self._ensure_connected()
            for attempt in range(2):
                try:
                    if dev.connection_type == ConnectionType.WIRED:
                        profile = read_profile_wired(transport)
                        frame = read_custom_light_wired(transport, group=0)
                    else:
                        profile = read_profile_wireless(transport)
                        frame = read_custom_light_wireless(transport, group=0)
                    break
                except KreoTimeoutError:
                    if attempt:
                        raise
                    time.sleep(0.2)
        colors = {
            e.ui_key: parse_planar_custom_light_color(frame, e.led_index) for e in load_swarm75_led_map()
        }
        return {
            "connection": dev.connection_type.value,
            "mode_id": parse_mode_id(profile),
            "custom_flag": profile[9],
            "hardware_effect": profile[10],
            "brightness": profile[CUSTOM_BRIGHTNESS_OFFSET] if profile[9] == 1 else profile[2],
            "per_key_active": profile[9] == 1 and profile[10] == 0,
            "colors": colors,
        }

    def link(self) -> ConnectionType:
        """Connect if needed and report the active link (wired / wireless)."""
        with self._lock:
            _, dev = self._ensure_connected()
            return dev.connection_type
