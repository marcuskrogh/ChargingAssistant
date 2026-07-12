"""Unit tests for pure electricity_price parsing and alignment helpers."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.electricity_price import (
    _lookup_price,
    infer_list_interval_seconds,
    align_prices_to_horizon,
    collect_price_series,
    parse_price_list,
    parse_timestamped_entries,
)

NOW = datetime(2024, 6, 15, 8, 0, 0, tzinfo=timezone.utc)
DAY_START = NOW.replace(hour=0, minute=0, second=0, microsecond=0)


def test_parse_timestamped_entries_skips_invalid_rows():
    entries = [
        {"start": DAY_START.isoformat(), "value": 0.12},
        {"start": "bad", "value": 0.20},
        "not-a-dict",
        {"start": (DAY_START + timedelta(hours=1)).isoformat(), "price": 0.15},
    ]
    parsed = parse_timestamped_entries(entries, 2, "today", DAY_START)
    assert len(parsed) == 2
    assert parsed[0][1] == pytest.approx(0.12)
    assert parsed[1][1] == pytest.approx(0.15)


def test_parse_timestamped_entries_hour_key():
    entries = [{"hour": 14, "price": 0.18}]
    parsed = parse_timestamped_entries(entries, 2, "today", DAY_START)
    assert len(parsed) == 1
    assert parsed[0][0] == DAY_START + timedelta(hours=14)
    assert parsed[0][1] == pytest.approx(0.18)


def test_parse_price_list_assigns_hourly_timestamps():
    series = parse_price_list([0.10, 0.12, 0.14], DAY_START, 2, "today")
    assert len(series) == 3
    assert series[0][0] == DAY_START
    assert series[1][0] == DAY_START + timedelta(hours=1)
    assert series[2][1] == pytest.approx(0.14)


def test_parse_price_list_empty_when_no_numeric_prices():
    assert parse_price_list(["bad", None], DAY_START, 2, "today") == []


def test_collect_price_series_merges_today_and_tomorrow():
    tomorrow_start = DAY_START + timedelta(days=1)
    attrs = {
        "today": [0.10, 0.11],
        "tomorrow": [0.05, 0.06],
    }
    series = collect_price_series(attrs, NOW)
    assert len(series) == 4
    assert series[0][3] == "today"
    assert any(tp[3] == "tomorrow" for tp in series)
    assert series[-1][0] >= tomorrow_start


def test_align_prices_to_horizon_zero_order_hold():
    series = [
        (DAY_START, 0.10, 2, "today"),
        (DAY_START + timedelta(hours=10), 0.20, 2, "today"),
    ]
    aligned = align_prices_to_horizon(series, NOW, horizon=4, dt_s=3600.0, adder=0.0)
    assert len(aligned) == 4
    assert aligned[0] == pytest.approx(0.10)
    assert aligned[1] == pytest.approx(0.10)
    assert aligned[2] == pytest.approx(0.20)
    assert aligned[3] == pytest.approx(0.20)


def test_align_prices_to_horizon_applies_adder_and_clamps_negative():
    series = [(DAY_START, 0.05, 2, "today")]
    aligned = align_prices_to_horizon(series, NOW, horizon=2, dt_s=3600.0, adder=-0.10)
    assert all(price == 0.0 for price in aligned)


def test_lookup_price_prefers_higher_priority_source():
    step_time = NOW + timedelta(hours=2)
    series = [
        (DAY_START, 0.30, 1, "forecast"),
        (DAY_START, 0.10, 2, "today"),
    ]
    price = _lookup_price(series, step_time, NOW, has_known_tomorrow=False)
    assert price == pytest.approx(0.10)


def test_lookup_price_uses_tomorrow_when_step_is_next_day():
    tomorrow_start = DAY_START + timedelta(days=1)
    step_time = tomorrow_start + timedelta(hours=1)
    series = [
        (DAY_START, 0.20, 2, "today"),
        (tomorrow_start, 0.08, 2, "tomorrow"),
        (tomorrow_start, 0.12, 1, "forecast"),
    ]
    price = _lookup_price(series, step_time, NOW, has_known_tomorrow=True)
    assert price == pytest.approx(0.08)


@pytest.mark.parametrize(
    ("n_entries", "expected_interval"),
    [
        (24, 3600.0),   # normal day, hourly
        (23, 3600.0),   # DST spring-forward day, hourly
        (25, 3600.0),   # DST fall-back day, hourly
        (48, 1800.0),   # normal day, half-hourly
        (96, 900.0),    # normal day, quarter-hourly
        (100, 900.0),   # DST fall-back day, quarter-hourly
        (92, 900.0),    # DST spring-forward day, quarter-hourly
        (12, 3600.0),   # partial day defaults to hourly
        (40, 1800.0),   # unlisted length in the 26-50 band
        (60, 900.0),    # unlisted length above 50
    ],
)
def test_infer_list_interval_seconds(n_entries, expected_interval):
    assert infer_list_interval_seconds(n_entries) == expected_interval


def test_lookup_price_falls_back_to_earliest_allowed_entry():
    """A step before every series entry uses the reversed-scan fallback."""
    series = [
        (DAY_START + timedelta(hours=6), 0.30, 2, "today"),
    ]
    step_time = DAY_START + timedelta(hours=2)  # before the only entry
    price = _lookup_price(series, step_time, NOW, has_known_tomorrow=False)
    assert price == pytest.approx(0.30)


def test_lookup_price_last_resort_ignores_source_scoping():
    """When no allowed source matches at all, any entry may serve the price."""
    tomorrow_start = DAY_START + timedelta(days=1)
    series = [
        (tomorrow_start, 0.40, 2, "tomorrow"),
    ]
    # Step today, but the only data is a scoped tomorrow entry: the final
    # series[-1] fallback must still return a price rather than crash.
    step_time = NOW
    price = _lookup_price(series, step_time, NOW, has_known_tomorrow=True)
    assert price == pytest.approx(0.40)
