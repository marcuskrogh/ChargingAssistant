"""Tests for the long-horizon plugged-in presence log."""

from __future__ import annotations

import importlib.util
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

pytestmark = pytest.mark.unit

ROOT = Path(__file__).resolve().parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"


def _load_presence_log():
    const_spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.const",
        COMP / "const.py",
    )
    const_mod = importlib.util.module_from_spec(const_spec)
    sys.modules["custom_components.charging_assistant.const"] = const_mod
    const_spec.loader.exec_module(const_mod)

    spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.presence_log",
        COMP / "presence_log.py",
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules["custom_components.charging_assistant.presence_log"] = mod
    spec.loader.exec_module(mod)
    return mod


presence_log = _load_presence_log()
PresenceLog = presence_log.PresenceLog
PresenceModelStore = presence_log.PresenceModelStore
normalize_events = presence_log.normalize_events
MIN_SAME_STATE_SPACING_S = presence_log.MIN_SAME_STATE_SPACING_S
PRESENCE_RETENTION_DAYS = presence_log.PRESENCE_RETENTION_DAYS
PRESENCE_MAX_EVENTS = presence_log.PRESENCE_MAX_EVENTS

NOW = datetime(2026, 7, 1, 12, 0, tzinfo=timezone.utc)


def _make_log() -> PresenceLog:
    hass = MagicMock()
    store = MagicMock()
    store.async_load = AsyncMock(return_value=None)
    store.async_save_now = AsyncMock()
    store.async_schedule_save = MagicMock()
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(presence_log, "DebouncedJsonStore", lambda _hass, _key: store)
        log = PresenceLog(hass, "entry-1")
    log._test_store = store
    return log


def test_normalize_events_sorts_and_drops_invalid():
    raw = [
        {"t": "2026-07-01T10:00:00+00:00", "connected": True},
        {"t": "not-a-timestamp", "connected": True},
        "not-a-dict",
        {"connected": False},
        {"t": "2026-07-01T08:00:00+00:00", "connected": False},
    ]
    result = normalize_events(raw)
    assert [e["connected"] for e in result] == [False, True]
    assert result[0]["t"] < result[1]["t"]


def test_normalize_events_prunes_retention_window():
    raw = [
        {"t": (NOW - timedelta(days=PRESENCE_RETENTION_DAYS + 5)).isoformat(), "connected": True},
        {"t": (NOW - timedelta(days=1)).isoformat(), "connected": False},
    ]
    result = normalize_events(raw, now=NOW)
    assert len(result) == 1
    assert result[0]["connected"] is False


def test_record_stores_transitions_and_thins_heartbeats():
    log = _make_log()
    assert log.record(True, NOW) is True
    # Same-state sample right after is thinned out.
    assert log.record(True, NOW + timedelta(minutes=5)) is False
    # Transition is always stored.
    assert log.record(False, NOW + timedelta(minutes=6)) is True
    # Same-state heartbeat past the spacing threshold is stored.
    assert log.record(
        False, NOW + timedelta(minutes=6, seconds=MIN_SAME_STATE_SPACING_S + 1)
    ) is True
    assert len(log.events()) == 3
    log._test_store.async_schedule_save.assert_called()


def test_record_ignores_out_of_order_samples():
    log = _make_log()
    assert log.record(True, NOW) is True
    assert log.record(False, NOW - timedelta(minutes=10)) is False
    assert len(log.events()) == 1


def test_record_prunes_old_events():
    log = _make_log()
    old = NOW - timedelta(days=PRESENCE_RETENTION_DAYS + 3)
    log.record(True, old)
    log.record(False, NOW)
    assert len(log.events()) == 1
    assert log.events()[0]["connected"] is False


def test_stats_reports_span():
    log = _make_log()
    log.record(True, NOW - timedelta(days=10))
    log.record(False, NOW - timedelta(days=2))
    stats = log.stats(NOW)
    assert stats["events"] == 2
    assert stats["span_days"] == pytest.approx(10.0, abs=0.1)


@pytest.mark.asyncio
async def test_load_restores_last_state_for_thinning():
    log = _make_log()
    log._test_store.async_load = AsyncMock(return_value={
        "events": [
            {"t": (NOW - timedelta(minutes=10)).isoformat(), "connected": True},
        ],
    })
    loaded = await log.async_load()
    assert len(loaded) == 1
    # Same state shortly after the persisted event is thinned out.
    assert log.record(True, NOW) is False
    assert log.record(False, NOW) is True


@pytest.mark.asyncio
async def test_save_now_flushes_events():
    log = _make_log()
    log.record(True, NOW)
    await log.async_save_now()
    log._test_store.async_save_now.assert_awaited_once()
    saved = log._test_store.async_save_now.await_args.args[0]["events"]
    assert len(saved) == 1


@pytest.mark.asyncio
async def test_model_store_roundtrip():
    hass = MagicMock()
    store = MagicMock()
    store.async_load = AsyncMock(return_value={"model": {"ready": True}})
    store.async_save = AsyncMock()
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(presence_log, "Store", lambda _hass, _ver, _key: store)
        model_store = PresenceModelStore(hass, "entry-1")

    model = await model_store.async_load()
    assert model == {"ready": True}

    await model_store.async_save({"ready": False})
    store.async_save.assert_awaited_once_with({"model": {"ready": False}})


@pytest.mark.asyncio
async def test_model_store_load_handles_missing_data():
    hass = MagicMock()
    store = MagicMock()
    store.async_load = AsyncMock(return_value=None)
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(presence_log, "Store", lambda _hass, _ver, _key: store)
        model_store = PresenceModelStore(hass, "entry-1")
    assert await model_store.async_load() is None
