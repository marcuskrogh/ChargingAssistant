"""Normalize configuration values to physically meaningful bounds."""
from __future__ import annotations

from typing import Any

import numpy as np


def normalize_config_value(key: str, value: Any) -> Any:
    """Clamp or coerce a single config field to valid physical limits."""
    if key in ("target_soc", "min_soc", "car_max_soc"):
        return float(np.clip(float(value), 0.0, 100.0))
    if key == "charge_limit_entity":
        return str(value or "").strip()
    if key == "charge_efficiency":
        return float(np.clip(float(value), 0.0, 1.0))
    if key == "horizon":
        return max(1, int(value))
    if key == "update_interval":
        return max(1, int(value))
    if key == "car_telemetry_stale_seconds":
        return max(60, int(value))
    if key == "battery_capacity":
        return max(1e-6, float(value))
    if key in ("max_charge_power", "min_charge_power", "grid_limit", "departure_penalty", "time_penalty"):
        return max(0.0, float(value))
    if key in ("plot_history_hours", "plot_forecast_hours"):
        return max(1e-6, float(value))
    if key in ("price_net_tariff", "price_spot_surcharge"):
        return float(value)
    if key == "charger_type":
        return str(value).strip()
    return value
