"""Tests for estimate_daily_savings()."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.statistics import estimate_daily_savings

NOW = datetime(2024, 6, 15, 14, 0, 0, tzinfo=timezone.utc)


def test_estimate_daily_savings_matches_planned_and_session_energy():
    plan_start = NOW.replace(hour=14, minute=0, second=0, microsecond=0)
    savings = estimate_daily_savings(
        now=NOW,
        has_price_entity=True,
        power_forecast=[3.6, 3.6, 0.0, 0.0],
        price_forecast=[0.10, 0.10, 0.20, 0.20],
        session_energy_kwh=2.0,
        session_cost=0.30,
        update_interval_s=1800.0,
        plan_start=plan_start.isoformat(),
    )
    assert savings is not None
    assert savings >= 0


def test_estimate_daily_savings_zero_when_no_energy_today():
    savings = estimate_daily_savings(
        now=NOW,
        has_price_entity=True,
        power_forecast=[0.0, 0.0],
        price_forecast=[0.10, 0.20],
        session_energy_kwh=0.0,
        session_cost=0.0,
        update_interval_s=1800.0,
        plan_start=NOW.isoformat(),
    )
    assert savings == 0.0


def test_estimate_daily_savings_none_without_price_entity():
    savings = estimate_daily_savings(
        now=NOW,
        has_price_entity=False,
        power_forecast=[3.6],
        price_forecast=[0.10],
        session_energy_kwh=1.0,
        session_cost=0.1,
        update_interval_s=1800.0,
    )
    assert savings is None


def test_estimate_daily_savings_none_without_forecasts():
    savings = estimate_daily_savings(
        now=NOW,
        has_price_entity=True,
        power_forecast=[],
        price_forecast=[],
        session_energy_kwh=1.0,
        session_cost=0.1,
        update_interval_s=1800.0,
    )
    assert savings is None
