from __future__ import annotations

import pytest
from kreo_control.device import protocol
from kreo_control.device.protocol import (
    calculate_wireless_checksum,
    find_second_255_index,
    parse_effect_indices,
    parse_mode_id,
    parse_profile,
    build_profile_write,
    build_wireless_frame,
    build_wireless_packets,
    build_feature_frame,
    parse_feature_frame,
    g5kb_report_id,
    build_keymap_layer,
    build_macro_block,
    build_rgb_table,
    decode_keymap_layer,
    decode_keymap_record,
    pack_base_key,
    pack_keyboard_action,
    split_rgb_table,
    G5KB_FEATURE_REPORT_SIZE,
    G5KB_REPORT_ID_FW_18,
    G5KB_REPORT_ID_OTHER,
    WIRELESS_CHUNK_SIZE,
    WIRELESS_REPORT_ID,
)
from kreo_control.lighting.constants import (
    HW_EFFECT_TO_LOGICAL,
    LOGICAL_TO_HW_EFFECT,
    VENDOR_EFFECT_CAPABILITIES,
)


def test_calculate_wireless_checksum():
    body = bytes([0x44, 0x0A, 0x00, 0x0E, 0x00, 0x03, 0x03, 0x02, 0x00, 0x00, 0x04, 0x04, 0x07, 0x00, 0x0B, 0x20, 0x01, 0x00])
    chk = calculate_wireless_checksum(body)
    assert chk == 0xB2


def test_parse_profile():
    raw = bytearray([0] * 128)
    raw[0] = 0x00
    raw[1] = 0x02  # Rainbow hardware effect ID (KB.ini LedOpt3)
    raw[2] = 0x03  # Brightness 3
    raw[3] = 0x02  # Speed 2
    raw[4] = 0x00  # Dir 0
    raw[5] = 0x00  # Custom RGB flag
    # Bytes 6..8 are NOT a colour: live 2026-12-03, byte 6 is per-key brightness
    # (Fn+Down changed only it) and the keyboard reports 04 04 07 there.
    raw[6] = 4
    raw[7] = 4
    raw[8] = 7

    state = parse_profile(bytes(raw))
    assert state.mode_id == 3
    assert state.mode_name == "Rainbow"
    assert state.brightness == 3
    assert state.speed == 2
    assert state.direction == 0
    assert state.color.upper() != "#040407"  # colour comes from the RGB table, not bytes 6..8


def test_build_profile_write_and_indices():
    raw = bytearray([0] * 128)
    raw[30] = 0xFF
    raw[31] = 0xFF  # Second 255 marker at 30, marker_index = 32

    marker = find_second_255_index(raw)
    assert marker == 32

    # Mode 1 (Static): brightness_index = 32, speed_index = 33
    b_idx, s_idx = parse_effect_indices(raw, 1)
    assert b_idx == 32
    assert s_idx == 33

    updated = build_profile_write(
        bytes(raw),
        mode_id=1,
        brightness_level=4,
        speed=3,
        effect_type=1,
    )
    assert updated[9] == 0
    assert updated[10] == 1
    assert updated[32] == 4
    assert (updated[33] >> 4) == 3


def test_vendor_effect_id_table_from_kb_ini():
    """Regression vectors from the official `Dev/kb/KB.ini` LedOpt rows."""
    assert LOGICAL_TO_HW_EFFECT == {
        0: 0, 1: 1, 2: 3, 3: 2, 4: 19, 5: 15, 6: 13, 7: 20,
        8: 16, 9: 18, 10: 5, 11: 7, 12: 17, 13: 12, 14: 8,
        15: 28, 16: 30, 17: 14, 18: 29, 19: 21, 277: 21,
    }
    assert HW_EFFECT_TO_LOGICAL[3] == 2
    assert HW_EFFECT_TO_LOGICAL[30] == 16
    assert VENDOR_EFFECT_CAPABILITIES[1] == (0, 1, 0, 1, 1)
    assert VENDOR_EFFECT_CAPABILITIES[15] == (1, 1, 0, 0, 0)


# ---------------------------------------------------------
# Frame builders (decoded from OemDrv.exe)
# ---------------------------------------------------------


def test_build_wireless_frame_layout_and_checksum():
    payload = bytes(range(1, 1 + WIRELESS_CHUNK_SIZE))
    frame = build_wireless_frame(0x01, index=0, total=1, payload=payload, flag=2)

    assert len(frame) == 20
    assert frame[0] == WIRELESS_REPORT_ID
    assert frame[1] == 0x01
    assert frame[2] == 0x01  # total
    assert frame[3] == 0x00  # index
    # high nibble = flag (layer 2), low nibble = payload length (14)
    assert frame[4] == (2 << 4) | WIRELESS_CHUNK_SIZE
    assert frame[5:19] == payload
    assert frame[19] == calculate_wireless_checksum(frame[1:19])


def test_build_wireless_frame_short_chunk_is_zero_padded():
    frame = build_wireless_frame(0x41, index=0, total=1, payload=b"\xaa\xbb")
    assert frame[4] == 2
    assert frame[5:7] == b"\xaa\xbb"
    assert frame[7:19] == b"\x00" * 12


def test_build_wireless_packets_chunks_and_pads():
    payload = bytes([0xC3] * 128)
    frames = build_wireless_packets(0x04, payload)
    assert len(frames) == 10  # ceil(128 / 14)
    assert all(len(f) == 20 for f in frames)
    assert [f[3] for f in frames] == list(range(10))
    assert all(f[2] == 10 for f in frames)
    assert frames[0][4] == WIRELESS_CHUNK_SIZE
    # last chunk holds 128 - 9*14 = 2 bytes
    assert frames[-1][4] == 2


def test_build_wireless_packets_pad_to_512():
    frames = build_wireless_packets(0x09, b"\x00\x01", pad_to=512)
    assert len(frames) == 37  # ceil(512 / 14)
    assert frames[0][4] == WIRELESS_CHUNK_SIZE


def test_g5kb_report_id_follows_firmware_version():
    assert g5kb_report_id(0x18) == G5KB_REPORT_ID_FW_18 == 0x06
    assert g5kb_report_id(0x1A) == G5KB_REPORT_ID_OTHER == 0x09
    assert g5kb_report_id(0x00) == 0x09


def test_build_feature_frame_layout():
    payload = bytes([0x11] * 128)
    frame = build_feature_frame(0x04, payload, param=0, index=0, total=1, report_id=0x06)

    assert len(frame) == G5KB_FEATURE_REPORT_SIZE
    assert frame[0] == 0x06
    assert frame[1] == 0x04
    assert frame[2] == 0x00
    assert frame[3] == 0x00
    assert frame[4] == 0x01
    assert frame[5] == 0x00
    assert frame[6:8] == b"\x80\x00"  # 128 LE16
    assert frame[8:136] == payload
    assert frame[136:] == b"\x00" * (G5KB_FEATURE_REPORT_SIZE - 136)


def test_build_feature_frame_chunk_header():
    frame = build_feature_frame(0x03, b"\x00" * 512, param=1, index=2, total=3)
    assert frame[2] == 1
    assert frame[4] == 3
    assert frame[5] == 2
    assert frame[6:8] == b"\x00\x02"  # 512 LE16


def test_build_feature_frame_read_advertises_requested_length():
    # Live wired GetLED request: header 06 84 00 00 01 00 80 00.
    frame = build_feature_frame(0x84, b"", length=128, report_id=0x06)
    assert frame[:8] == b"\x06\x84\x00\x00\x01\x00\x80\x00"
    assert frame[8:] == b"\x00" * (G5KB_FEATURE_REPORT_SIZE - 8)


def test_parse_feature_frame_roundtrip():
    payload = bytes(range(1, 65))
    frame = build_feature_frame(0x84, payload, index=0, total=1)
    assert parse_feature_frame(0x06, frame) == payload


def test_pack_base_key_matches_live_layer0_records():
    # Live GetMatrix layer 0 vectors (2026-11-18).
    assert pack_base_key(0x29) == 0x00000029  # Esc
    assert pack_base_key(0x14) == 0x00000014  # Q
    assert pack_base_key(0x3A) == 0x0000003A  # F1
    assert pack_base_key(0x00, 0x02) == 0x00020000  # LShift
    assert pack_base_key(0x00, 0x01) == 0x00010000  # LCtrl
    assert pack_base_key(0x00, 0x08) == 0x00080000  # LWin


def test_pack_keyboard_action_matches_live_fn1_records():
    # Live GetMatrix layer 1 vectors; identical to KB.ini [FN1] values.
    assert pack_keyboard_action(0x07, 0x000004) == 0x07000004
    assert pack_keyboard_action(0x08, 0x070000) == 0x08070000
    assert pack_keyboard_action(0x02, 0x000194) == 0x02000194
    assert pack_keyboard_action(0x02, 0x000223) == 0x02000223


def test_build_keymap_layer_is_big_endian_with_126_records():
    layer = build_keymap_layer(
        {
            0: pack_base_key(0x29),
            4: pack_base_key(0x00, 0x02),
            12: pack_keyboard_action(0x02, 0x000194),
        }
    )
    assert len(layer) == 126 * 4 == 504
    assert layer[0:4] == b"\x00\x00\x00\x29"
    assert layer[16:20] == b"\x00\x02\x00\x00"
    assert layer[48:52] == b"\x02\x00\x01\x94"
    assert layer[4:8] == b"\x00\x00\x00\x00"


def test_build_keymap_layer_sequence_and_bounds():
    layer = build_keymap_layer([0x00000029, 0x00000035], matrix_len=4, fill=0)
    assert layer == b"\x00\x00\x00\x29" b"\x00\x00\x00\x35" b"\x00\x00\x00\x00" b"\x00\x00\x00\x00"
    with pytest.raises(Exception):
        build_keymap_layer({4: 1}, matrix_len=4)


def test_decode_keymap_record_matches_live_vectors():
    assert decode_keymap_record(0x00000029) == (0, 0x00, 0x29, "keyboard")
    assert decode_keymap_record(0x00020000) == (0, 0x00, 0x020000, "modifier")
    assert decode_keymap_record(0x00090005) == (0, 0x00, 0x090005, "keyboard+modifier")
    assert decode_keymap_record(0x020000E2) == (0, 0x02, 0x00E2, "consumer")
    assert decode_keymap_record(0x07000004) == (0, 0x07, 0x000004, "vendor")
    assert decode_keymap_record(0x08070000) == (0, 0x08, 0x070000, "vendor")
    assert decode_keymap_record(0x00000000) == (0, 0x00, 0x00, "empty")


def test_decode_keymap_record_properties():
    action = decode_keymap_record(0x0002001D, position=4)
    assert action.position == 4
    assert action.hid_usage == 0x1D  # Z
    assert action.modifier_mask == 0x02
    consumer = decode_keymap_record(0x020000E2)
    assert consumer.hid_usage is None
    assert consumer.modifier_mask is None


def test_decode_keymap_layer_round_trips_build_keymap_layer():
    assignments = {
        0: pack_base_key(0x29),
        4: pack_base_key(0x00, 0x02),
        12: pack_keyboard_action(0x02, 0x000194),
        90: pack_keyboard_action(0x02, 0x00E2),
    }
    actions = decode_keymap_layer(build_keymap_layer(assignments))
    assert len(actions) == 126
    assert actions[0].kind == "keyboard" and actions[0].hid_usage == 0x29
    assert actions[4].kind == "modifier" and actions[4].modifier_mask == 0x02
    assert actions[12].kind == "consumer" and actions[12].value == 0x000194
    assert actions[90].kind == "consumer" and actions[90].value == 0x00E2
    assert sum(1 for a in actions if a.kind != "empty") == 4
    with pytest.raises(Exception):
        decode_keymap_layer(b"\x00" * 500)


def test_read_keymap_wireless_requests_layer_and_assembles_chunks():
    import kreo_control.device.protocol as protocol

    payload = build_keymap_layer(
        {0: pack_base_key(0x29), 90: pack_keyboard_action(0x02, 0x00E2)}
    )
    frames = protocol.build_wireless_packets(0x41, payload, flag=1)

    class FakeWireless:
        """Drains silently, then replays the canned reply frames."""

        def __init__(self, replies):
            self.replies = list(replies)
            self.written: list[bytes] = []
            self._sent = False

        def write(self, data):
            self.written.append(bytes(data))
            self._sent = True
            return len(data)

        def read(self, length=64, timeout_ms=200):
            if not self._sent:
                return b""
            return self.replies.pop(0) if self.replies else b""

    fake = FakeWireless(frames)
    assert protocol.read_keymap_wireless(fake, 1) == payload

    request = fake.written[0]
    assert request[0] == 0x13
    assert request[1:5] == bytes([0x41, 1, 0, 0x10])  # cmd, total, idx, flag=1
    assert request[19] == protocol.calculate_wireless_checksum(request[1:19])


def test_build_macro_block_offsets_include_header():
    macros = [b"\xaa\xbb", b"\xcc\xdd\xee"]
    block = build_macro_block(macros)
    # 2 entries -> 8-byte header
    assert block[0:8] == b"\x08\x00\x02\x00\x0a\x00\x03\x00"
    assert block[8:] == b"\xaa\xbb\xcc\xdd\xee"


def test_build_rgb_table_crc_pad_and_tail():
    entry = [(i, i, i) for i in range(7)]
    table = build_rgb_table([entry], crc=True)
    assert len(table) == 0x200
    assert table[0:21] == bytes([v for rgb in entry for v in rgb])
    assert table[0x1FE:0x200] == b"\x5A\xA5"


def test_build_rgb_table_without_crc_targets_512_payload():
    entries = [[(0, 0, 0)] * 7 for _ in range(23)]
    table = build_rgb_table(entries, crc=False)
    assert len(table) == 23 * 21 == 483  # fits the 512-byte feature payload


def test_split_rgb_table_matches_live_wireless_reply():
    # Live GetLedRgbTab (0x49): 483-byte table + 7-byte Psd trailer.
    first_entry = bytes.fromhex(
        "ff0000" "00ff00" "0000ff" "ffff00" "ff00ff" "00ffff" "ffffff"
    )
    raw = first_entry + bytes(483 - 21) + bytes.fromhex("0300000001be01")
    entries, trailer = split_rgb_table(raw)
    assert len(entries) == 23
    assert entries[0] == first_entry
    assert trailer == bytes.fromhex("0300000001be01")


def test_split_rgb_table_ignores_wired_padding():
    # Live wired GetLedRgbTab (0x8A): table + trailer, zeros, 5A A5, 00 10 00 00.
    raw = bytes(483) + bytes.fromhex("0300000001be01") + bytes(16) + b"\x5A\xA5\x00\x10\x00\x00"
    assert len(raw) == 512
    entries, trailer = split_rgb_table(raw)
    assert len(entries) == 23
    assert trailer == bytes.fromhex("0300000001be01")


def test_read_write_light_table_wired_supports_490_bytes():
    class FakeWiredTransport:
        def __init__(self):
            self.written: list[bytes] = []

        def send_feature_report(self, payload: bytes) -> int:
            self.written.append(bytes(payload))
            return len(payload)

        def get_feature_report(self, report_id: int, size: int) -> bytes:
            # 8-byte header + 490-byte RGB table and trailer
            header = bytes([report_id, 0x8A, 0, 0, 1, 0, 0xE3, 1])
            data = bytes([0x77] * 483) + bytes.fromhex("0300000001be01")
            return header + data + bytes([0] * (size - len(header) - len(data)))

    fake = FakeWiredTransport()
    # Read returns the full 512-byte payload: 483 table + 7 Psd trailer + padding.
    table = protocol.read_light_table_wired(fake)
    assert len(table) == 512
    assert table[0:483] == bytes([0x77] * 483)
    assert table[483:490] == bytes.fromhex("0300000001be01")

    # Writing the 490-byte table + trailer succeeds and is padded to 512
    # with the 5A A5 tail at payload offsets 506/507.
    protocol.write_light_table_wired(fake, table[:490])
    assert len(fake.written) == 2
    write_frame = fake.written[1]
    assert write_frame[0] == protocol.WIRED_WRITE_REPORT_ID
    assert write_frame[1:8] == protocol.LIGHT_TABLE_WRITE_CMD
    assert write_frame[8:498] == table[:490]
    assert write_frame[8 + 506 : 8 + 508] == b"\x5a\xa5"


def test_build_keymap_layer_preserves_base_layer_records():
    # Simulate a 126-slot base layer with existing actions (e.g. Esc=0x29 at pos 0, Mute at pos 90)
    base = bytearray(504)
    base[0:4] = (0x00000029).to_bytes(4, "big")  # Esc
    base[360:364] = (0x020000E2).to_bytes(4, "big")  # Mute at pos 90

    # Only remap position 14 (W) to usage 0x14 (Q)
    q_action = protocol.encode_keyboard_action(0x14)
    layer = protocol.build_keymap_layer({14: q_action}, base_layer=bytes(base))

    assert len(layer) == 504
    actions = protocol.decode_keymap_layer(layer)
    assert actions[0].hid_usage == 0x29  # Esc preserved
    assert actions[90].value == 0x00E2   # Mute preserved
    assert actions[14].hid_usage == 0x14 # W changed to Q


def test_encode_keyboard_and_consumer_actions():
    # Keyboard with Shift modifier
    shift_a = protocol.encode_keyboard_action(0x04, modifier_mask=0x02)
    decoded = protocol.decode_keymap_record(shift_a)
    assert decoded.kind == "keyboard+modifier"
    assert decoded.hid_usage == 0x04
    assert decoded.modifier_mask == 0x02

    # Consumer Play/Pause
    play_pause = protocol.encode_consumer_action(0x00CD)
    decoded_consumer = protocol.decode_keymap_record(play_pause)
    assert decoded_consumer.kind == "consumer"
    assert decoded_consumer.value == 0x00CD




def test_write_custom_light_wireless_sends_group_in_flag_nibble(monkeypatch):
    import kreo_control.device.protocol as protocol

    monkeypatch.setattr(protocol.time, "sleep", lambda _s: None)

    class Sink:
        def __init__(self):
            self.written: list[bytes] = []

        def write(self, data):
            self.written.append(bytes(data))
            return len(data)

        def read(self, length=64, timeout_ms=200):
            return b""  # never echoes -> timed fallback

    frame = bytes(range(256)) + bytes(protocol.CUSTOM_FRAME_SIZE - 256)
    sink = Sink()
    protocol.write_custom_light_wireless(sink, frame, group=3)

    by_index = {p[3]: p for p in sink.written}  # first chunk is retried (no echo)
    assert sorted(by_index) == list(range(27))  # 27 chunks, unpadded
    assert all(p[0] == 0x13 and p[1] == protocol.WIRELESS_CMD_CUSTOM_LIGHT_WRITE for p in sink.written)
    assert all(p[2] == 27 and p[4] >> 4 == 3 for p in sink.written)
    assert b"".join(by_index[i][5 : 5 + (by_index[i][4] & 0x0F)] for i in range(27)) == frame


def test_write_custom_light_wireless_rejects_bad_frame_size():
    import kreo_control.device.protocol as protocol

    with pytest.raises(protocol.KreoProtocolError):
        protocol.write_custom_light_wireless(object(), b"\x00" * 10)


def test_custom_mode_profile_uses_flag_and_hardware_effect_zero():
    """Live-verified: custom flag 1 + effect 0 shows the per-key frame; effect 21 is dark."""
    from kreo_control.device.protocol import CUSTOM_MODE_ID, build_profile_write, parse_mode_id

    live = bytes.fromhex("0001040200010404070001200100010000000100040200ff0600000001000402") + bytes(24)
    live = live + b"\xff\xff" + bytes(66) + b"\x5a\xa5"
    out = build_profile_write(live, mode_id=CUSTOM_MODE_ID, brightness_level=4, speed=0)

    assert out[9] == 1 and out[10] == 0
    assert out[1] == live[1]  # device-owned, preserved
    assert parse_mode_id(out) == CUSTOM_MODE_ID


class _LossyWireless:
    """Replays a reply per query, dropping the chunk indices listed for that query."""

    def __init__(self, frames, drops_per_query):
        self.frames = frames
        self.drops = list(drops_per_query)
        self.queue: list[bytes] = []
        self.queries = 0

    def write(self, data):
        drop = self.drops[self.queries] if self.queries < len(self.drops) else set()
        self.queries += 1
        self.queue = [f for i, f in enumerate(self.frames) if i not in drop]
        return len(data)

    def read(self, length=64, timeout_ms=200):
        return self.queue.pop(0) if self.queue else b""


def test_wireless_read_requeries_and_merges_dropped_chunks():
    import kreo_control.device.protocol as protocol

    frame = bytes((i * 7) & 0xFF for i in range(protocol.CUSTOM_FRAME_SIZE))
    frames = protocol.build_wireless_packets(protocol.WIRELESS_CMD_CUSTOM_LIGHT_READ, frame)
    fake = _LossyWireless(frames, [{3, 19}, {19}, set()])
    assert protocol.read_custom_light_wireless(fake, 0) == frame
    assert fake.queries == 3  # chunk 3 arrives on query 2, chunk 19 on query 3


def test_wireless_read_raises_instead_of_zero_filling():
    import kreo_control.device.protocol as protocol

    frame = bytes(range(256)) + bytes(protocol.CUSTOM_FRAME_SIZE - 256)
    frames = protocol.build_wireless_packets(protocol.WIRELESS_CMD_CUSTOM_LIGHT_READ, frame)
    fake = _LossyWireless(frames, [{5}] * 10)
    with pytest.raises(protocol.KreoTimeoutError, match=r"chunks \[5\]"):
        protocol.read_custom_light_wireless(fake, 0)


class _KeyboardSim:
    """Stores SetGame chunks like the keyboard, can drop chosen write packets, answers GetGame."""

    def __init__(self, size, drop_writes):
        import kreo_control.device.protocol as protocol

        self.p = protocol
        self.mem = bytearray(size)
        self.drop = set(drop_writes)  # ordinal numbers of write packets to lose
        self.n = 0
        self.out: list[bytes] = []

    def write(self, data):
        data = bytes(data)
        if data[1] == self.p.WIRELESS_CMD_CUSTOM_LIGHT_WRITE:
            self.n += 1
            if self.n not in self.drop:
                idx, ln = data[3], data[4] & 0x0F
                self.mem[idx * 14 : idx * 14 + ln] = data[5 : 5 + ln]
                self.out.append(data)  # the real keyboard echoes each landed chunk
        elif data[1] == self.p.WIRELESS_CMD_CUSTOM_LIGHT_READ:
            self.out = list(self.p.build_wireless_packets(self.p.WIRELESS_CMD_CUSTOM_LIGHT_READ, bytes(self.mem)))
        return len(data)

    def read(self, length=64, timeout_ms=200):
        return self.out.pop(0) if self.out else b""


def test_verified_write_repairs_a_dropped_chunk(monkeypatch):
    import kreo_control.device.protocol as protocol

    monkeypatch.setattr(protocol.time, "sleep", lambda _s: None)
    frame = bytes((i * 13 + 5) & 0xFF for i in range(protocol.CUSTOM_FRAME_SIZE))
    sim = _KeyboardSim(protocol.CUSTOM_FRAME_SIZE, drop_writes={8})  # lose chunk index 7
    assert protocol.write_custom_light_wireless_verified(sim, frame) is True
    assert bytes(sim.mem) == frame
    assert sim.n == 27 + 1  # full frame + one repaired chunk


def test_verified_write_reports_failure_when_chunks_never_land(monkeypatch):
    import kreo_control.device.protocol as protocol

    monkeypatch.setattr(protocol.time, "sleep", lambda _s: None)
    class DeadChunk(_KeyboardSim):
        def write(self, data):
            if bytes(data)[1] == protocol.WIRELESS_CMD_CUSTOM_LIGHT_WRITE and bytes(data)[3] == 4:
                return len(data)  # chunk 4 never lands, never echoes
            return super().write(data)

    frame = bytes([0x55]) * protocol.CUSTOM_FRAME_SIZE
    sim = DeadChunk(protocol.CUSTOM_FRAME_SIZE, drop_writes=set())
    assert protocol.write_custom_light_wireless_verified(sim, frame, rounds=2) is False



def test_acked_write_resends_dropped_chunk_immediately(monkeypatch):
    import kreo_control.device.protocol as protocol

    monkeypatch.setattr(protocol.time, "sleep", lambda _s: None)
    frame = bytes((i * 3 + 1) & 0xFF for i in range(protocol.CUSTOM_FRAME_SIZE))
    sim = _KeyboardSim(protocol.CUSTOM_FRAME_SIZE, drop_writes={5, 6, 20})
    protocol.write_custom_light_wireless(sim, frame)
    assert bytes(sim.mem) == frame  # exact without any read-back repair
    assert sim.n == 27 + 3


def test_write_without_echo_falls_back_to_timed_pacing():
    import kreo_control.device.protocol as protocol

    class Silent:
        def __init__(self):
            self.written = []

        def write(self, data):
            self.written.append(bytes(data))
            return len(data)

        def read(self, length=64, timeout_ms=200):
            return b""

    t = Silent()
    protocol._write_wireless_chunked(t, 0x04, bytes(128), chunk_delay=0)
    # first chunk retried, then the rest sent once each
    assert len(t.written) == protocol.WIRELESS_ACK_RETRIES + 1 + 9


def test_custom_mode_brightness_is_byte_6_and_allows_off():
    from kreo_control.device.protocol import (
        CUSTOM_BRIGHTNESS_OFFSET,
        CUSTOM_MODE_ID,
        build_profile_write,
        parse_profile_to_state,
    )

    live = bytes.fromhex("00020402000104040701002001000100") + bytes(40) + b"\xff\xff" + bytes(68) + b"\x5a\xa5"
    for level in (0, 2, 4):
        out = build_profile_write(live, mode_id=CUSTOM_MODE_ID, brightness_level=level, speed=0)
        assert out[CUSTOM_BRIGHTNESS_OFFSET] == level
        assert out[2] == live[2]  # byte 2 does nothing in per-key mode; leave it
        assert parse_profile_to_state(out).brightness == level
