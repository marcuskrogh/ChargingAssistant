"""Tests for calendar-month statistics helpers in statistics.py."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.statistics import (
    compute_calendar_month_stats,
    format_month_label,
    list_years_from_monthly,
    month_bounds,
    monthly_bucket_to_period_stats,
    parse_month_key,
)
from custom_components.charging_assistant.statistics_store import empty_daily_bucket, empty_monthly_bucket

NOW = datetime(2024, 6, 15, 12, 0, 0, tzinfo=timezone.utc)


def _daily(date_str: str, *, energy: float = 10.0, cost: float = 2.0) -> dict:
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
        "charging_sessions": 1,
        "price_min": 0.20,
        "price_max": 0.20,
    }


def test_format_month_label():
    assert format_month_label(2024, 6) == "June 2024"
    assert format_month_label(2025, 1) == "January 2025"


def test_parse_month_key():
    assert parse_month_key("2024-06") == (2024, 6)
    assert parse_month_key("2025-12") == (2025, 12)


def test_month_bounds_full_month():
    start, end = month_bounds(2024, 6, now=NOW)
    assert start.year == 2024 and start.month == 6 and start.day == 1
    assert start.hour == 0 and start.minute == 0
    assert end.year == 2024 and end.month == 7 and end.day == 1


def test_month_bounds_december_rolls_year():
    start, end = month_bounds(2024, 12, now=NOW)
    assert start.month == 12
    assert end.year == 2025 and end.month == 1


def test_compute_calendar_month_stats_aggregates_daily_rollups():
    daily_rollups = {
        "2024-06-01": _daily("2024-06-01", energy=5.0, cost=1.0),
        "2024-06-10": _daily("2024-06-10", energy=3.0, cost=0.6),
        "2024-05-31": _daily("2024-05-31", energy=99.0, cost=9.9),
    }
    stats = compute_calendar_month_stats(
        "2024-06",
        now=NOW,
        history=[],
        daily_rollups=daily_rollups,
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert stats["period"] == "2024-06"
    assert stats["label"] == "June 2024"
    assert stats["total_charging_energy_kwh"] == pytest.approx(8.0)
    assert stats["total_charging_cost"] == pytest.approx(1.6)


def test_compute_calendar_month_stats_current_month_ends_at_now():
    stats = compute_calendar_month_stats(
        "2024-06",
        now=NOW,
        history=[],
        daily_rollups={},
        charge_efficiency=1.0,
        default_dt_s=1800.0,
    )
    assert stats["end"] == NOW.astimezone().isoformat()


def test_monthly_bucket_to_period_stats_shape():
    bucket = {
        **empty_monthly_bucket("2024-05"),
        "charging_energy_kwh": 12.0,
        "charging_cost": 2.4,
        "charging_hours": 2.0,
        "connected_hours": 3.0,
        "max_power_kw": 7.4,
        "charging_sessions": 2,
        "price_sum": 0.40,
        "price_samples": 2,
        "charging_price_sum": 0.40,
        "charging_price_samples": 2,
        "price_min": 0.18,
        "price_max": 0.22,
    }
    stats = monthly_bucket_to_period_stats("2024-05", bucket, now=NOW)
    assert stats["period"] == "2024-05"
    assert stats["label"] == "May 2024"
    assert stats["total_charging_energy_kwh"] == 12.0
    assert stats["avg_charging_price"] == pytest.approx(0.2)
    assert stats["estimated_savings"] == pytest.approx(0.0)


def test_list_years_from_monthly_newest_first():
    monthly = {
        "2023-11": {
            **empty_monthly_bucket("2023-11"),
            "charging_energy_kwh": 1.0,
            "connected_hours": 0.5,
        },
        "2024-06": {
            **empty_monthly_bucket("2024-06"),
            "charging_energy_kwh": 6.0,
            "connected_hours": 1.0,
        },
        "2024-01": empty_monthly_bucket("2024-01"),
    }
    assert list_years_from_monthly(monthly) == [2024, 2023]


def test_list_years_from_monthly_ignores_inactive_buckets():
    monthly = {
        "2022-03": empty_monthly_bucket("2022-03"),
        "2024-02": {
            **empty_monthly_bucket("2024-02"),
            "charging_sessions": 1,
        },
    }
    assert list_years_from_monthly(monthly) == [2024]
