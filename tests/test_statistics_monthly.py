"""Tests for monthly statistics, proration, and month comparison."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.const import (
    DEFAULT_UPDATE_INTERVAL,
    HISTORY_BUFFER_SIZE,
    history_buffer_size,
)
from custom_components.charging_assistant.statistics import (
    _day_overlap_fraction,
    _prorate_daily_bucket,
    build_daily_series_for_month,
    build_months_by_year,
    compute_all_period_stats,
    compute_month_comparison,
    compute_period_stats,
    period_bounds,
    validate_month_keys,
)
from custom_components.charging_assistant.statistics_store import (
    backfill_monthly_rollups,
    empty_daily_bucket,
    empty_monthly_bucket,
    normalize_monthly_rollups,
    rollup_dailies_to_month,
    update_current_month_rollup,
)

NOW = datetime(2024, 6, 15, 12, 0, 0, tzinfo=timezone.utc)


def _daily(date_str: str, *, energy: float = 10.0, cost: float = 2.0, sessions: int = 1) -> dict:
    return {
        **empty_daily_bucket(date_str),
        "charging_energy_kwh": energy,
        "charging_cost": cost,
        "price_sum": 0.20,
        "price_samples": 1,
        "charging_price_sum": 0.20,
        "charging_price_samples": 1,
        "charging_hours": 1.0,
        "connected_hours": 2.0,
        "max_power_kw": 7.4,
        "charging_sessions": sessions,
        "price_min": 0.20,
        "price_max": 0.20,
    }


def test_history_buffer_size_uses_duration_floor():
    assert history_buffer_size(DEFAULT_UPDATE_INTERVAL) == HISTORY_BUFFER_SIZE
    # 15-minute ticks need more than the 336-point floor to cover 7 days.
    assert history_buffer_size(900) == 672


def test_partial_day_proration_from_daily_rollup_without_history():
    """Boundary day contributes prorated rollup when history buffer does not overlap."""
    from custom_components.charging_assistant.statistics import period_bounds

    today = NOW.astimezone().date()
    boundary = (today - timedelta(days=7)).isoformat()
    daily_rollups = {boundary: _daily(boundary, energy=24.0, cost=4.8, sessions=4)}
    start, end = period_bounds("last_7d", NOW)
    tz = NOW.astimezone().tzinfo
    day_start = datetime.fromisoformat(f"{boundary}T00:00:00").replace(tzinfo=tz)
    day_end = day_start + timedelta(days=1)
    window_start = max(start, day_start)
    window_end = min(end, day_end)
    fraction = _day_overlap_fraction(window_start, window_end, day_start, day_end)

    stats = compute_period_stats(
        "last_7d",
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert stats["total_charging_energy_kwh"] == pytest.approx(24.0 * fraction, rel=0.01)
    assert stats["charging_sessions"] == round(4 * fraction)


def test_prorate_daily_bucket_sessions_rounded_by_fraction():
    bucket = _daily("2024-06-01", energy=10.0, sessions=3)
    prorated = _prorate_daily_bucket(bucket, 0.5)
    assert prorated["charging_energy_kwh"] == pytest.approx(5.0)
    assert prorated["charging_sessions"] == 2
    assert prorated["max_power_kw"] == 7.4


def test_day_overlap_fraction_half_day():
    tz = NOW.astimezone().tzinfo
    day_start = datetime(2024, 6, 15, 0, 0, 0, tzinfo=tz)
    day_end = day_start + timedelta(days=1)
    window_start = day_start + timedelta(hours=12)
    fraction = _day_overlap_fraction(window_start, day_end, day_start, day_end)
    assert fraction == pytest.approx(0.5)


def test_period_bounds_rolling_windows():
    start_7d, end_7d = period_bounds("last_7d", NOW)
    assert end_7d == NOW.astimezone()
    assert (end_7d - start_7d) == timedelta(days=7)

    start_30d, end_30d = period_bounds("last_30d", NOW)
    assert (end_30d - start_30d) == timedelta(days=30)

    start_mtd, end_mtd = period_bounds("month_to_date", NOW)
    assert start_mtd.day == 1
    assert end_mtd == NOW.astimezone()


def test_rollup_dailies_to_month_and_backfill():
    daily = {
        "2024-05-01": _daily("2024-05-01", energy=5.0),
        "2024-05-10": _daily("2024-05-10", energy=3.0),
        "2024-06-01": _daily("2024-06-01", energy=2.0),
    }
    may = rollup_dailies_to_month("2024-05", daily)
    assert may["month"] == "2024-05"
    assert may["charging_energy_kwh"] == 8.0

    monthly = backfill_monthly_rollups(daily, {}, now=NOW)
    assert monthly["2024-05"]["charging_energy_kwh"] == 8.0
    assert monthly["2024-06"]["charging_energy_kwh"] == 2.0


def test_update_current_month_rollup_only_touches_current_month():
    daily = {
        "2024-05-01": _daily("2024-05-01", energy=5.0),
        "2024-06-01": _daily("2024-06-01", energy=9.0),
    }
    monthly = {
        "2024-05": empty_monthly_bucket("2024-05"),
    }
    monthly["2024-05"]["charging_energy_kwh"] = 99.0
    updated = update_current_month_rollup(daily, monthly, now=NOW)
    assert updated["2024-05"]["charging_energy_kwh"] == 99.0
    assert updated["2024-06"]["charging_energy_kwh"] == 9.0


def test_normalize_monthly_rollups_loads_old_store_without_monthly_key():
    raw = [{"month": "2024-05", "charging_energy_kwh": 4.0, "charging_cost": 0.8}]
    result = normalize_monthly_rollups(raw)
    assert result["2024-05"]["charging_energy_kwh"] == 4.0


def test_compute_all_period_stats_year_view_shape():
    monthly = {
        "2024-05": {
            **empty_monthly_bucket("2024-05"),
            "charging_energy_kwh": 12.0,
            "connected_hours": 1.0,
        },
        "2024-06": {
            **empty_monthly_bucket("2024-06"),
            "charging_energy_kwh": 6.0,
            "connected_hours": 1.0,
        },
    }
    stats = compute_all_period_stats(
        now=NOW,
        history=[],
        daily_rollups={},
        monthly_rollups=monthly,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
        currency="EUR",
        has_price_entity=True,
    )
    assert stats["current_month"] == "2024-06"
    assert stats["years"] == [2024]
    grid = stats["months_by_year"]["2024"]
    assert len(grid) == 12
    assert grid["2024-05"]["total_charging_energy_kwh"] == 12.0
    assert grid["2024-01"] is None
    assert grid["2024-12"] is None


def test_month_comparison_deltas_and_daily_series():
    monthly = {
        "2024-04": {
            **empty_monthly_bucket("2024-04"),
            "charging_energy_kwh": 10.0,
            "charging_cost": 2.0,
            "charging_hours": 2.0,
            "connected_hours": 3.0,
            "max_power_kw": 7.0,
            "charging_sessions": 2,
            "price_sum": 0.20,
            "price_samples": 1,
        },
        "2024-05": {
            **empty_monthly_bucket("2024-05"),
            "charging_energy_kwh": 5.0,
            "charging_cost": 1.0,
            "charging_hours": 1.0,
            "connected_hours": 1.0,
            "max_power_kw": 6.0,
            "charging_sessions": 0,
            "price_sum": 0.20,
            "price_samples": 1,
        },
    }
    daily = {
        "2024-04-01": _daily("2024-04-01", energy=10.0, cost=2.0),
        "2024-04-02": _daily("2024-04-02", energy=5.0, cost=1.0),
    }
    result = compute_month_comparison(
        ["2024-05", "2024-04"],
        now=NOW,
        daily_rollups=daily,
        monthly_rollups=monthly,
    )
    assert result["months"] == ["2024-04", "2024-05"]
    assert len(result["stats"]["2024-04"]["daily_series"]) == 2
    assert result["stats"]["2024-04"]["daily_series"][0]["avg_price"] == 0.20
    delta = result["deltas"]["2024-05_vs_2024-04"]
    assert delta["total_charging_energy_kwh"]["abs"] == -5.0
    assert delta["total_charging_energy_kwh"]["pct"] == -50.0

    zero_base = compute_month_comparison(
        ["2024-04", "2024-05"],
        now=NOW,
        daily_rollups={},
        monthly_rollups={
            "2024-04": empty_monthly_bucket("2024-04"),
            "2024-05": {
                **empty_monthly_bucket("2024-05"),
                "charging_energy_kwh": 8.0,
                "connected_hours": 1.0,
            },
        },
    )
    zero_delta = zero_base["deltas"]["2024-05_vs_2024-04"]
    assert zero_delta["total_charging_energy_kwh"]["abs"] == 8.0
    assert zero_delta["total_charging_energy_kwh"]["pct"] is None


def test_validate_month_keys_requires_two_distinct_months():
    with pytest.raises(ValueError):
        validate_month_keys(["2024-06"])
    with pytest.raises(ValueError):
        validate_month_keys(["bad", "2024-06"])
    assert validate_month_keys(["2024-06", "2024-05", "2024-06"]) == ["2024-06", "2024-05"]


def test_build_daily_series_for_month_empty_when_no_buckets():
    assert build_daily_series_for_month("2024-01", {}) == []


def test_build_months_by_year_includes_all_twelve_slots():
    monthly = {
        "2024-03": {
            **empty_monthly_bucket("2024-03"),
            "charging_energy_kwh": 1.0,
            "connected_hours": 0.5,
        },
    }
    grid = build_months_by_year(monthly, now=NOW)
    assert set(grid["2024"].keys()) == {f"2024-{m:02d}" for m in range(1, 13)}
    assert grid["2024"]["2024-07"] is None
