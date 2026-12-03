"""HidTransport.read survives the one-shot 'read error' hidapi raises on Windows
after the thread that issued a pending read exits."""

from __future__ import annotations

import pytest

from kreo_control.device.transport import HidTransport


class _FlakyDevice:
    def __init__(self, failures: int) -> None:
        self.failures = failures
        self.calls = 0

    def read(self, length, timeout_ms):
        self.calls += 1
        if self.failures:
            self.failures -= 1
            raise OSError("read error")
        return [0x13, 0x01]


def _transport(dev) -> HidTransport:
    t = HidTransport.__new__(HidTransport)
    t._device = dev
    return t


def test_read_retries_once_after_aborted_pending_read():
    dev = _FlakyDevice(failures=1)
    assert _transport(dev).read(64, 10) == bytes([0x13, 0x01])
    assert dev.calls == 2


def test_read_still_raises_when_device_keeps_failing():
    with pytest.raises(OSError):
        _transport(_FlakyDevice(failures=2)).read(64, 10)
