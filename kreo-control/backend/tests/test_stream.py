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
    k._last_stream_write = 0.0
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


def test_ambience_streams_without_touching_saved_design_and_stop_restores_it(monkeypatch, kb):
    """Screen sync must use the stream path, and stopping must put the saved design back."""
    import threading

    from kreo_control.ambience.controller import AmbienceController
    from kreo_control.ambience.models import AmbienceConfig
    from kreo_control.api.routes import ambience as amb_routes

    saved = kb._cached_custom_frame
    persisted: list[bytes] = []
    monkeypatch.setattr(kbmod.KreoKeyboard, "_save_persisted_frame", staticmethod(persisted.append))

    ctrl = AmbienceController(keyboard=kb)
    frame_sent = threading.Event()
    screen = {"q": "#ff0000", "w": "#00ff00"}

    def sample(_cfg):
        frame_sent.set()
        return screen

    monkeypatch.setattr(ctrl.sampler, "sample_keys", sample)
    monkeypatch.setattr(amb_routes, "controller", ctrl)

    ctrl.start(AmbienceConfig(fps=30))
    assert frame_sent.wait(2)
    res = TestClient(app).post("/api/ambience/stop")

    assert res.status_code == 200 and res.json()["running"] is False
    assert ctrl._last_error is None
    assert len(kb.writes) >= 2
    assert parse_planar_custom_light_color(kb.writes[0][1], _led("q")) == "#ff0000"
    # Nothing was persisted, the cache still holds the saved design, and stop wrote it back.
    assert persisted == []
    assert kb._cached_custom_frame == saved
    assert kb.writes[-1][1] == saved


class _WiredDev:
    connection_type = ConnectionType.WIRED


def test_screen_sync_is_refused_over_the_dongle(monkeypatch, kb):
    from kreo_control.ambience.controller import AmbienceController
    from kreo_control.api.routes import ambience as amb_routes

    ctrl = AmbienceController(keyboard=kb)  # kb fixture is on the 2.4G dongle
    monkeypatch.setattr(amb_routes, "controller", ctrl)
    client = TestClient(app)

    start = client.post("/api/ambience/start")
    assert start.status_code == 409 and "wired" in start.json()["detail"]
    assert ctrl.is_running is False
    frame = client.post("/api/ambience/stream-frame", json={"colors": {"q": "#ff0000"}})
    assert frame.status_code == 409
    assert kb.writes == []


def test_screen_sync_frame_allowed_when_wired(monkeypatch, kb):
    from kreo_control.ambience.controller import AmbienceController
    from kreo_control.api.routes import ambience as amb_routes

    kb.descriptor = _WiredDev()
    monkeypatch.setattr(amb_routes, "controller", AmbienceController(keyboard=kb))
    res = TestClient(app).post("/api/ambience/stream-frame", json={"colors": {"q": "#ff0000"}})
    assert res.status_code == 200
    assert [(w[0], w[2]) for w in kb.writes] == [("usb", 0)]


def test_wired_stream_frames_keep_a_minimum_gap(monkeypatch, kb):
    kb.descriptor = _WiredDev()
    clock = {"t": 100.0}
    sleeps: list[float] = []
    monkeypatch.setattr(kbmod.time, "monotonic", lambda: clock["t"])

    def fake_sleep(s):
        sleeps.append(s)
        clock["t"] += s

    monkeypatch.setattr(kbmod.time, "sleep", fake_sleep)
    kb.stream_frame({"q": "#ff0000"})
    clock["t"] += 0.01  # next frame requested 10 ms later
    kb.stream_frame({"q": "#00ff00"})

    assert len(kb.writes) == 2
    assert sleeps and abs(sleeps[-1] - (KreoKeyboard.WIRED_STREAM_MIN_GAP_S - 0.01)) < 1e-9


def test_stream_endpoint_reports_the_link(monkeypatch, kb):
    monkeypatch.setattr(KreoKeyboard, "auto_connect", classmethod(lambda cls: kb))
    res = TestClient(app).post("/api/lighting/stream", json={"colors": {"a": "#00ff00"}})
    assert res.json()["link"] == "wireless"


def test_wired_per_key_edit_is_a_single_write(kb):
    """Each wired SetGame write blanks the board; one edit must be exactly one write."""
    kb.descriptor = _WiredDev()
    kb.set_per_key_lighting({"q": "#ff0000"})
    assert [(w[0], w[2]) for w in kb.writes] == [("usb", 0)]


def test_failed_settings_read_is_never_written_back(monkeypatch, kb):
    """A failed profile read used to become 128 zero bytes that got WRITTEN to the
    keyboard, wiping its per-effect brightness/speed table."""
    from kreo_control.device.transport import KreoTimeoutError

    profile_writes: list[bytes] = []
    monkeypatch.setattr(kbmod, "write_profile_wireless", lambda t, p: profile_writes.append(p))
    monkeypatch.setattr(kbmod, "write_profile_wired", lambda t, p: profile_writes.append(p))

    def no_reply(_t):
        raise KreoTimeoutError("Keyboard did not respond to command 68")

    monkeypatch.setattr(kbmod, "read_profile_wireless", no_reply)
    kb._cached_profile = None
    with pytest.raises(KreoTimeoutError):
        kb.set_global_lighting(mode=4, brightness=4)
    assert profile_writes == []

    # A read that returns garbage (no FF FF / 5A A5 markers) is refused too.
    monkeypatch.setattr(kbmod, "read_profile_wireless", lambda _t: bytes(128))
    with pytest.raises(Exception, match="refusing to write"):
        kb.set_global_lighting(mode=4, brightness=4)
    assert profile_writes == []
