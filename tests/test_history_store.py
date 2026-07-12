"""Tests for plot history persistence."""

from __future__ import annotations

import importlib.util
import sys
import types
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

pytestmark = pytest.mark.integration

ROOT = Path(__file__).resolve().parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"


def _load_history_store():
    const_spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.const",
        COMP / "const.py",
    )
    const_mod = importlib.util.module_from_spec(const_spec)
    sys.modules["custom_components.charging_assistant.const"] = const_mod
    const_spec.loader.exec_module(const_mod)

    spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.history_store",
        COMP / "history_store.py",
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules["custom_components.charging_assistant.history_store"] = mod
    spec.loader.exec_module(mod)
    return mod


history_store = _load_history_store()
normalize_history = history_store.normalize_history
PlotHistoryStore = history_store.PlotHistoryStore
HISTORY_BUFFER_SIZE = history_store.HISTORY_BUFFER_SIZE


def test_normalize_history_filters_invalid_points():
    raw = [
        {"t": "2024-06-15T08:00:00+00:00", "soc": 55.0, "power": 3.6, "car_connected": True},
        {"t": "", "soc": 10},
        "not-a-dict",
        {"t": "2024-06-15T08:30:00+00:00", "soc": "bad", "power": 0, "car_connected": False},
        {"t": "2024-06-15T09:00:00+00:00", "soc": 60, "power": 7.4, "car_connected": True},
    ]
    result = normalize_history(raw)
    assert len(result) == 2
    assert result[0]["soc"] == 55.0
    assert result[1]["power"] == 7.4


def test_normalize_history_preserves_price_when_present():
    raw = [
        {"t": "2024-06-15T08:00:00+00:00", "soc": 55.0, "power": 3.6,
         "car_connected": True, "price": 0.42},
        {"t": "2024-06-15T08:30:00+00:00", "soc": 60.0, "power": 0.0,
         "car_connected": False, "price": "0.18"},
        {"t": "2024-06-15T09:00:00+00:00", "soc": 62.0, "power": 0.0,
         "car_connected": False},
        {"t": "2024-06-15T09:30:00+00:00", "soc": 63.0, "power": 0.0,
         "car_connected": False, "price": None},
        {"t": "2024-06-15T10:00:00+00:00", "soc": 64.0, "power": 0.0,
         "car_connected": False, "price": "bad"},
    ]
    result = normalize_history(raw)
    assert len(result) == 5
    assert result[0]["price"] == 0.42
    assert result[1]["price"] == 0.18
    # Missing / None / unparseable prices are dropped, not stored.
    assert "price" not in result[2]
    assert "price" not in result[3]
    assert "price" not in result[4]


def test_normalize_history_trims_to_buffer_size():
    raw = [
        {
            "t": f"2024-06-15T{hour:02d}:00:00+00:00",
            "soc": float(hour),
            "power": 0.0,
            "car_connected": False,
        }
        for hour in range(HISTORY_BUFFER_SIZE + 25)
    ]
    result = normalize_history(raw)
    assert len(result) == HISTORY_BUFFER_SIZE
    assert result[0]["soc"] == 25.0
    assert result[-1]["soc"] == float(HISTORY_BUFFER_SIZE + 24)


@pytest.mark.asyncio
async def test_plot_history_store_load_and_save():
    hass = MagicMock()
    store = MagicMock()
    store.async_load = AsyncMock(return_value={
        "history": [
            {"t": "2024-06-15T08:00:00+00:00", "soc": 50, "power": 0, "car_connected": False},
        ],
    })
    store.async_save_now = AsyncMock()
    store.async_schedule_save = MagicMock()

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(history_store, "DebouncedJsonStore", lambda _hass, _key: store)
        history = PlotHistoryStore(hass, "entry-1")

    loaded = await history.async_load()
    assert len(loaded) == 1
    assert loaded[0]["soc"] == 50.0

    await history.async_save_now([loaded[0], {
        "t": "2024-06-15T08:30:00+00:00",
        "soc": 55.0,
        "power": 3.6,
        "car_connected": True,
    }])
    store.async_save_now.assert_awaited_once()
    saved = store.async_save_now.await_args.args[0]["history"]
    assert len(saved) == 2

    history.async_schedule_save(saved)
    store.async_schedule_save.assert_called_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_coordinator_schedules_history_save_after_update():
    from tests.support.coordinator_fixtures import (
        ChargingAssistantCoordinator,
        _make_entry,
        _make_hass,
        _make_solution,
    )

    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord._history_store.async_schedule_save = MagicMock()
    coord._controller.solve = MagicMock(return_value=_make_solution())
    coord._price_forecast = [0.12] * 12

    await coord._async_update_data()

    assert len(coord._history) == 1
    coord._history_store.async_schedule_save.assert_called_once()
    saved = coord._history_store.async_schedule_save.call_args.args[0]
    assert saved[0]["soc"] == 55.0
    assert saved[0]["power"] == 7.4
    # The current electricity price is recorded so the price plot can render
    # historical values, not just the forward forecast.
    assert saved[0]["price"] == coord._current_price


@pytest.mark.integration
@pytest.mark.asyncio
async def test_coordinator_loads_persisted_history():
    from tests.support.coordinator_fixtures import (
        ChargingAssistantCoordinator,
        _make_entry,
        _make_hass,
    )

    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    persisted = [
        {"t": "2024-06-15T07:00:00+00:00", "soc": 40.0, "power": 0.0, "car_connected": False},
        {"t": "2024-06-15T07:30:00+00:00", "soc": 42.0, "power": 3.6, "car_connected": True},
    ]
    coord._history_store.async_load = AsyncMock(return_value=persisted)

    await coord.async_load_persisted_state()

    assert list(coord._history) == persisted
