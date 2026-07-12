"""Shared builders for statistics tests."""
from __future__ import annotations

from custom_components.charging_assistant.statistics_store import empty_daily_bucket


def make_daily_bucket(
    date_str: str,
    *,
    energy: float = 10.0,
    cost: float = 2.0,
    sessions: int = 1,
) -> dict:
    """A daily rollup bucket with one charging session and flat 0.20 pricing."""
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
