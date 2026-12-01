"""Live effect streaming: fast single-group writes that leave the saved design intact."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import kreo_control.device.keyboard as kbmod
from kreo_control.api.app import app
from kreo_control.device.keyboard import KreoKeyboard
from kreo_control.device.models import ConnectionType
from kreo_control.device.protocol import CUSTOM_MODE_ID
from kreo_control.lighting.matrix import build_planar_custom_frame, parse_planar_custom_light_color, load_swarm75_led_map


class _Dev:
    connection_type = ConnectionType.WIRELESS


@pytest.fixture
def kb(monkeypatch):
    """A keyboard already in custom mode, with writes captured instead of sent."""
    writes: list[tuple[str, bytes, int]] = []
    monkeypatch.setattr(
        kbmod, "write_custom_light_wireless", lambda t, frame, group=0: writes.append(("rf", frame, group))
    )
    monkeypatch.setattr(
        kbmod, "write_custom_light_wired", lambda t, frame, group=0: writes.append(("usb", frame, group))
    )
    monkeypatch.setattr(
        kbmod,
        "write_custom_light_wireless_verified",
        lambda t, frame, group=0: writes.append(("rf", frame, group)) or True,
    )
    monkeypatch.setattr(kbmod.KreoKeyboard, "_save_persisted_frame", staticmethod(lambda frame: None))

    k = KreoKeyboard.__new__(KreoKeyboard)
    k.descriptor = _Dev()
    k._transport = object()
    k._cached_profile = None
    k._cached_table = None
    k._current_mode_id = CUSTOM_MODE_ID
    k._frame_synced = True
    saved = {e.ui_key: "#102030" for e in load_swarm75_led_map()}
    k._cached_custom_frame = build_planar_custom_frame(saved)
    monkeypatch.setattr(k, "_ensure_connected", lambda: (k._transport, k.descriptor))
    monkeypatch.setattr(k, "_ensure_custom_mode", lambda t, d: None)
    k.writes = writes
    return k


def _led(ui_key: str) -> int:
    return next(e.led_index for e in load_swarm75_led_map() if e.ui_key == ui_key)


def test_stream_frame_writes_group_zero_only_and_keeps_saved_design(kb):
    saved = kb._cached_custom_frame
    frame = kb.stream_frame({"q": "#ff0000"})

    assert [(w[0], w[2]) for w in kb.writes] == [("rf", 0)]
    assert parse_planar_custom_light_color(frame, _led("q")) == "#ff0000"
    # Unlisted keys fall back to the saved colour, and the saved frame is untouched.
    assert parse_planar_custom_light_color(frame, _led("w")) == "#102030"
    assert kb._cached_custom_frame == saved


def test_end_stream_rewrites_saved_design(kb):
    kb.stream_frame({"q": "#ff0000"})
    kb.end_stream()
    assert kb.writes[-1][1] == kb._cached_custom_frame


def test_stream_endpoint(monkeypatch, kb):
    monkeypatch.setattr(KreoKeyboard, "auto_connect", classmethod(lambda cls: kb))
    client = TestClient(app)

    ok = client.post("/api/lighting/stream", json={"colors": {"a": "#00ff00"}})
    assert ok.status_code == 200 and ok.json()["status"] == "ok"

    bad = client.post("/api/lighting/stream", json={"colors": {"a": "green"}})
    assert bad.status_code == 400

    assert client.post("/api/lighting/stream/stop").status_code == 200


def test_single_key_edit_keeps_device_frame_for_other_keys(monkeypatch, kb):
    """Stale cache must not repaint the other keys: the device frame is the base."""
    device = build_planar_custom_frame({e.ui_key: "#abcdef" for e in load_swarm75_led_map()})
    monkeypatch.setattr(kbmod, "read_custom_light_wireless", lambda t, group=0: device)
    monkeypatch.setattr(kb, "_sync_frame_from_device", KreoKeyboard._sync_frame_from_device.__get__(kb))
    kb._frame_synced = False  # cache holds #102030 everywhere, device holds #abcdef

    kb.set_per_key_lighting({"q": "#ff0000"})
    written = kb.writes[-1][1]
    assert parse_planar_custom_light_color(written, _led("q")) == "#ff0000"
    assert all(
        parse_planar_custom_light_color(written, e.led_index) == "#abcdef"
        for e in load_swarm75_led_map()
        if e.ui_key != "q"
    )
