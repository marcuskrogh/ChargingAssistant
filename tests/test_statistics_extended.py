"""Extended unit tests for statistics helpers."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from custom_components.charging_assistant.statistics import (
    accumulate_interval,
    compute_all_period_stats,
    interval_hours,
    local_date_str,
    period_bounds,
    rollup_history_for_period,
)
from custom_components.charging_assistant.statistics_store import empty_daily_bucket

NOW = datetime(2024, 6, 15, 12, 0, 0, tzinfo=timezone.utc)


def test_interval_hours_defaults_without_previous():
    assert interval_hours(None, NOW, default_dt_s=1800) == 0.5


def test_interval_hours_caps_long_gaps():
    prev = NOW - timedelta(hours=5)
    assert interval_hours(prev, NOW, default_dt_s=1800) == 0.5


def test_local_date_str_uses_local_timezone():
    assert local_date_str(NOW) == "2024-06-15"


def test_accumulate_interval_tracks_energy_sessions_and_prices():
    bucket = empty_daily_bucket("2024-06-15")
    accumulate_interval(
        bucket,
        power_kw=7.4,
        price=0.15,
        connected=True,
        dt_h=0.5,
        charge_efficiency=0.9,
        session_start=True,
    )
    assert bucket["charging_sessions"] == 1
    assert bucket["connected_hours"] == 0.5
    assert bucket["charging_energy_kwh"] == pytest.approx(3.33, rel=0.01)
    assert bucket["charging_cost"] == pytest.approx(0.555, rel=0.01)
    assert bucket["price_samples"] == 1


def test_period_bounds_last_24h():
    start, end = period_bounds("last_24h", NOW)
    assert end == NOW.astimezone()
    assert (end - start) == timedelta(hours=24)


def test_rollup_history_for_period_filters_window():
    history = [
        {"t": (NOW - timedelta(hours=2)).isoformat(), "power": 7.4, "price": 0.1, "car_connected": True},
        {"t": (NOW - timedelta(minutes=30)).isoformat(), "power": 7.4, "price": 0.2, "car_connected": True},
    ]
    start = NOW - timedelta(hours=1)
    totals = rollup_history_for_period(
        history,
        start=start,
        end=NOW,
        charge_efficiency=1.0,
        default_dt_s=1800,
    )
    assert totals["charging_energy_kwh"] > 0


def test_compute_all_period_stats_returns_all_keys():
    stats = compute_all_period_stats(
        now=NOW,
        history=[],
        daily_rollups={},
        charge_efficiency=0.9,
        default_dt_s=1800,
        currency="EUR",
        has_price_entity=True,
    )
    assert set(stats["periods"].keys()) == {
        "last_24h",
        "last_7d",
        "last_30d",
        "calendar_month",
        "month_to_date",
    }
    assert stats["currency"] == "EUR"
    assert stats["has_price_entity"] is True
import pytest  # noqa: E402  — used by accumulate_interval test
