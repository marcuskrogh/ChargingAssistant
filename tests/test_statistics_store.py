"""Tests for daily statistics persistence."""

from __future__ import annotations

import importlib.util
import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

pytestmark = pytest.mark.unit

ROOT = Path(__file__).resolve().parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"


def _load_statistics_store():
    const_spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.const",
        COMP / "const.py",
    )
    const_mod = importlib.util.module_from_spec(const_spec)
    sys.modules["custom_components.charging_assistant.const"] = const_mod
    const_spec.loader.exec_module(const_mod)

    spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.statistics_store",
        COMP / "statistics_store.py",
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules["custom_components.charging_assistant.statistics_store"] = mod
    spec.loader.exec_module(mod)
    return mod


statistics_store = _load_statistics_store()
normalize_daily_rollups = statistics_store.normalize_daily_rollups
DailyStatisticsStore = statistics_store.DailyStatisticsStore


def test_normalize_daily_rollups_indexes_by_date():
    now = datetime(2024, 7, 1, tzinfo=timezone.utc)
    raw = [
        {"date": "2024-06-01", "charging_energy_kwh": 5.0, "charging_cost": 1.0},
        {"date": "bad", "charging_energy_kwh": 9.0},
        {"date": "2024-06-02", "charging_energy_kwh": 3.0, "charging_cost": 0.5, "price_samples": 4},
    ]
    result = normalize_daily_rollups(raw, now=now)
    assert set(result) == {"2024-06-01", "2024-06-02"}
    assert result["2024-06-01"]["charging_energy_kwh"] == 5.0
    assert result["2024-06-02"]["price_samples"] == 4


@pytest.mark.asyncio
async def test_daily_statistics_store_load_and_save():
    hass = MagicMock()
    recent_date = datetime.now(timezone.utc).date().isoformat()
    store = MagicMock()
    store.async_load = AsyncMock(return_value={
        "daily": [
            {"date": recent_date, "charging_energy_kwh": 4.2, "charging_cost": 0.8},
        ]
    })
    store.async_save_now = AsyncMock()
    store.async_schedule_save = MagicMock()

    stats_store = DailyStatisticsStore(hass, "entry-1")
    stats_store._store = store

    daily, monthly = await stats_store.async_load()
    assert daily[recent_date]["charging_energy_kwh"] == 4.2
    assert isinstance(monthly, dict)

    stats_store.async_schedule_save(daily, monthly)
    store.async_schedule_save.assert_called_once()

    await stats_store.async_save_now(daily, monthly)
    store.async_save_now.assert_awaited_once()
    saved = store.async_save_now.await_args.args[0]
    assert "daily" in saved
    assert "monthly" in saved
