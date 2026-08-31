"""Tests for charging statistics aggregation."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from custom_components.charging_assistant import statistics
from custom_components.charging_assistant.statistics_store import empty_daily_bucket
from tests.support.statistics_fixtures import make_daily_bucket

accumulate_interval = statistics.accumulate_interval
compute_all_period_stats = statistics.compute_all_period_stats
interval_hours = statistics.interval_hours
list_available_months = statistics.list_available_months
local_date_str = statistics.local_date_str
period_bounds = statistics.period_bounds
rollup_history_for_period = statistics.rollup_history_for_period
compute_period_stats = statistics.compute_period_stats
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
    """Days outside the history buffer come from rollups, scoped per period."""
    today = NOW.astimezone().date()
    older = (today - timedelta(days=10)).isoformat()
    daily_rollups = {
        older: make_daily_bucket(older, energy=12.5, cost=2.5),
    }
    last_30d = compute_period_stats(
        "last_30d",
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert last_30d["total_charging_energy_kwh"] == 12.5
    assert last_30d["total_charging_cost"] == 2.5
    assert last_30d["charging_sessions"] == 1

    # A 10-day-old rollup must not leak into the 7-day window.
    last_7d = compute_period_stats(
        "last_7d",
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert last_7d["total_charging_energy_kwh"] == 0.0


def test_merge_daily_rollups_replaces_same_date():
    base = {"2024-06-01": {**empty_daily_bucket("2024-06-01"), "charging_energy_kwh": 1.0}}
    updates = {"2024-06-01": {**empty_daily_bucket("2024-06-01"), "charging_energy_kwh": 9.0}}
    merged = merge_daily_rollups(base, updates)
    assert merged["2024-06-01"]["charging_energy_kwh"] == 9.0


def test_interval_hours_defaults_without_previous():
    assert interval_hours(None, NOW, default_dt_s=1800) == 0.5


def test_interval_hours_caps_long_gaps():
    prev = NOW - timedelta(hours=5)
    assert interval_hours(prev, NOW, default_dt_s=1800) == 0.5


def test_local_date_str_uses_local_timezone():
    assert local_date_str(NOW) == "2024-06-15"


def test_is_nightly_hour_boundaries():
    tz = timezone.utc
    assert statistics.is_nightly_hour(datetime(2024, 6, 15, 0, 0, tzinfo=tz)) is True
    assert statistics.is_nightly_hour(datetime(2024, 6, 15, 4, 59, tzinfo=tz)) is True
    assert statistics.is_nightly_hour(datetime(2024, 6, 15, 5, 0, tzinfo=tz)) is False
    assert statistics.is_nightly_hour(datetime(2024, 6, 15, 12, 0, tzinfo=tz)) is False


def test_accumulate_interval_tracks_nightly_prices():
    bucket = empty_daily_bucket("2024-06-15")
    night_ts = datetime(2024, 6, 15, 2, 0, tzinfo=timezone.utc)
    day_ts = datetime(2024, 6, 15, 12, 0, tzinfo=timezone.utc)
    accumulate_interval(
        bucket,
        power_kw=0.0,
        price=0.10,
        connected=True,
        dt_h=0.5,
        charge_efficiency=1.0,
        ts=night_ts,
    )
    accumulate_interval(
        bucket,
        power_kw=0.0,
        price=0.30,
        connected=True,
        dt_h=0.5,
        charge_efficiency=1.0,
        ts=day_ts,
    )
    assert bucket["price_samples"] == 2
    assert bucket["nightly_price_samples"] == 1
    assert bucket["nightly_price_sum"] == pytest.approx(0.10)


def test_estimated_nightly_savings_from_history():
    """Savings vs nightly average when charging is cheaper than the night window."""
    now = NOW.replace(hour=12, minute=0, second=0, microsecond=0)
    night = now.replace(hour=2, minute=0, second=0, microsecond=0)
    charge_time = now.replace(hour=11, minute=0, second=0, microsecond=0)
    history = [
        {"t": night.isoformat(), "power": 0.0, "price": 0.40, "car_connected": True},
        {"t": (charge_time - timedelta(minutes=30)).isoformat(), "power": 0.0, "price": 0.10, "car_connected": True},
        {"t": charge_time.isoformat(), "power": 5.0, "price": 0.10, "car_connected": True},
    ]
    stats = compute_period_stats(
        "last_24h",
        now=now,
        history=history,
        daily_rollups={},
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert stats["avg_nightly_price"] == pytest.approx(0.40)
    assert stats["total_charging_energy_kwh"] > 0
    assert stats["estimated_nightly_savings"] is not None
    assert stats["estimated_nightly_savings"] > 0
    assert stats["estimated_savings"] is not None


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


def test_period_bounds_all_windows():
    start_24h, end_24h = period_bounds("last_24h", NOW)
    assert end_24h == NOW.astimezone()
    assert (end_24h - start_24h) == timedelta(hours=24)

    start_7d, end_7d = period_bounds("last_7d", NOW)
    assert end_7d == NOW.astimezone()
    assert (end_7d - start_7d) == timedelta(days=7)

    start_30d, end_30d = period_bounds("last_30d", NOW)
    assert (end_30d - start_30d) == timedelta(days=30)

    start_mtd, end_mtd = period_bounds("month_to_date", NOW)
    assert start_mtd.day == 1
    assert end_mtd == NOW.astimezone()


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


def test_list_available_months_and_calendar_payload():
    today = NOW.astimezone().date()
    older = (today - timedelta(days=10)).isoformat()
    daily_rollups = {older: make_daily_bucket(older, energy=8.0, cost=1.6)}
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
