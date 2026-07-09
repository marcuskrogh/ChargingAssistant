"""Extended unit tests for statistics helpers."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.statistics import (
    accumulate_interval,
    compute_all_period_stats,
    compute_period_stats,
    interval_hours,
    list_available_months,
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


def test_period_bounds_last_7d_and_last_30d():
    start_7d, end_7d = period_bounds("last_7d", NOW)
    assert end_7d == NOW.astimezone()
    assert (end_7d - start_7d) == timedelta(days=7)

    start_30d, end_30d = period_bounds("last_30d", NOW)
    assert (end_30d - start_30d) == timedelta(days=30)

    start_mtd, end_mtd = period_bounds("month_to_date", NOW)
    assert start_mtd.day == 1
    assert end_mtd == NOW.astimezone()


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
        monthly_rollups={},
        charge_efficiency=0.9,
        default_dt_s=1800,
        currency="EUR",
        has_price_entity=True,
    )
    assert set(stats["periods"].keys()) == {
        "last_24h",
        "last_7d",
        "last_30d",
        "month_to_date",
    }
    assert stats["currency"] == "EUR"
    assert stats["has_price_entity"] is True
    assert stats["available_months"] == []
    assert stats["calendar_months"] == {}
    assert stats["years"] == []
    assert stats["current_month"] == "2024-06"
    assert stats["months_by_year"] == {}


def test_rolling_periods_differ_with_multi_day_rollups():
    today = NOW.astimezone().date()
    older = (today - timedelta(days=10)).isoformat()
    daily_rollups = {
        older: {
            **empty_daily_bucket(older),
            "charging_energy_kwh": 20.0,
            "charging_cost": 4.0,
            "price_sum": 0.20,
            "price_samples": 1,
            "charging_price_sum": 0.20,
            "charging_price_samples": 1,
            "charging_hours": 3.0,
            "connected_hours": 4.0,
            "max_power_kw": 7.4,
            "charging_sessions": 2,
            "price_min": 0.20,
            "price_max": 0.20,
        }
    }
    last_7d = compute_period_stats(
        "last_7d",
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    last_30d = compute_period_stats(
        "last_30d",
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert last_7d["total_charging_energy_kwh"] == 0.0
    assert last_30d["total_charging_energy_kwh"] == 20.0


def test_list_available_months_and_calendar_payload():
    today = NOW.astimezone().date()
    older = (today - timedelta(days=10)).isoformat()
    daily_rollups = {
        older: {
            **empty_daily_bucket(older),
            "charging_energy_kwh": 8.0,
            "charging_cost": 1.6,
            "price_sum": 0.20,
            "price_samples": 1,
            "charging_price_sum": 0.20,
            "charging_price_samples": 1,
            "charging_hours": 1.0,
            "connected_hours": 2.0,
            "max_power_kw": 7.4,
            "charging_sessions": 1,
            "price_min": 0.20,
            "price_max": 0.20,
        }
    }
    months = list_available_months(daily_rollups, now=NOW)
    assert months == [older[:7]]

    stats = compute_all_period_stats(
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        monthly_rollups={},
        charge_efficiency=1.0,
        default_dt_s=1800.0,
        currency="EUR",
        has_price_entity=True,
    )
    assert stats["available_months"] == months
    assert set(stats["calendar_months"].keys()) == set(months)
    assert stats["calendar_months"][months[0]]["total_charging_energy_kwh"] == 8.0


import pytest  # noqa: E402  — used by accumulate_interval test
