"""Tests for charging statistics aggregation."""

from __future__ import annotations

import importlib.util
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"


def _load_statistics():
    pkg = types.ModuleType("custom_components")
    pkg.__path__ = [str(COMP.parent)]
    sys.modules.setdefault("custom_components", pkg)
    subpkg = types.ModuleType("custom_components.charging_assistant")
    subpkg.__path__ = [str(COMP)]
    sys.modules.setdefault("custom_components.charging_assistant", subpkg)

    const_spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.const",
        COMP / "const.py",
    )
    const_mod = importlib.util.module_from_spec(const_spec)
    sys.modules["custom_components.charging_assistant.const"] = const_mod
    const_spec.loader.exec_module(const_mod)

    store_spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.statistics_store",
        COMP / "statistics_store.py",
    )
    store_mod = importlib.util.module_from_spec(store_spec)
    sys.modules["custom_components.charging_assistant.statistics_store"] = store_mod
    store_spec.loader.exec_module(store_mod)

    spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.statistics",
        COMP / "statistics.py",
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules["custom_components.charging_assistant.statistics"] = mod
    spec.loader.exec_module(mod)
    return mod


import types  # noqa: E402

statistics = _load_statistics()
accumulate_interval = statistics.accumulate_interval
compute_period_stats = statistics.compute_period_stats
empty_daily_bucket = statistics.empty_daily_bucket
merge_daily_rollups = statistics.merge_daily_rollups
rollup_history_to_daily = statistics.rollup_history_to_daily
NOW = datetime(2024, 6, 15, 12, 0, 0, tzinfo=timezone.utc)

pytestmark = pytest.mark.unit


def _history_point(offset_min: int, *, power: float, price: float, connected: bool = True):
    ts = NOW - timedelta(minutes=offset_min)
    return {
        "t": ts.isoformat(),
        "soc": 50.0,
        "power": power,
        "car_connected": connected,
        "price": price,
    }


def test_rollup_history_to_daily_accumulates_energy_and_cost():
    history = [
        _history_point(60, power=0.0, price=0.20, connected=True),
        _history_point(30, power=7.4, price=0.15, connected=True),
        _history_point(0, power=7.4, price=0.18, connected=True),
    ]
    daily = rollup_history_to_daily(
        history,
        charge_efficiency=0.9,
        default_dt_s=1800.0,
    )
    date_key = NOW.astimezone().date().isoformat()
    bucket = daily[date_key]
    assert bucket["charging_energy_kwh"] > 0
    assert bucket["charging_cost"] > 0
    assert bucket["charging_sessions"] == 0
    assert bucket["price_min"] == 0.15
    assert bucket["price_max"] == 0.20


def test_rollup_counts_charging_session_on_connect_transition():
    history = [
        _history_point(60, power=0.0, price=0.20, connected=False),
        _history_point(30, power=7.4, price=0.15, connected=True),
        _history_point(0, power=7.4, price=0.18, connected=True),
    ]
    daily = rollup_history_to_daily(
        history,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    date_key = NOW.astimezone().date().isoformat()
    assert daily[date_key]["charging_sessions"] == 1


def test_compute_period_stats_last_24h_from_history():
    history = [
        _history_point(120, power=0.0, price=0.30, connected=False),
        _history_point(60, power=5.0, price=0.20, connected=True),
        _history_point(0, power=5.0, price=0.25, connected=True),
    ]
    stats = compute_period_stats(
        "last_24h",
        now=NOW,
        history=history,
        daily_rollups={},
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert stats["total_charging_energy_kwh"] > 0
    assert stats["total_charging_cost"] > 0
    assert stats["avg_energy_price"] is not None
    assert stats["avg_charging_price"] is not None
    assert stats["estimated_savings"] is not None


def test_compute_period_stats_uses_daily_rollups_for_older_days():
    today = NOW.astimezone().date()
    older = (today - timedelta(days=10)).isoformat()
    daily_rollups = {
        older: {
            **empty_daily_bucket(older),
            "charging_energy_kwh": 12.5,
            "charging_cost": 2.5,
            "price_sum": 0.20,
            "price_samples": 1,
            "charging_price_sum": 0.20,
            "charging_price_samples": 1,
            "charging_hours": 2.0,
            "connected_hours": 3.0,
            "max_power_kw": 7.4,
            "charging_sessions": 1,
            "price_min": 0.20,
            "price_max": 0.20,
        }
    }
    stats = compute_period_stats(
        "last_30d",
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert stats["total_charging_energy_kwh"] == 12.5
    assert stats["total_charging_cost"] == 2.5
    assert stats["charging_sessions"] == 1


def test_merge_daily_rollups_replaces_same_date():
    base = {"2024-06-01": {**empty_daily_bucket("2024-06-01"), "charging_energy_kwh": 1.0}}
    updates = {"2024-06-01": {**empty_daily_bucket("2024-06-01"), "charging_energy_kwh": 9.0}}
    merged = merge_daily_rollups(base, updates)
    assert merged["2024-06-01"]["charging_energy_kwh"] == 9.0
