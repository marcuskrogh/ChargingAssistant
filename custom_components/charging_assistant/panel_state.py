"""Panel state serialization for the Charging Assistant custom panel."""
from __future__ import annotations

from datetime import timedelta, timezone
from typing import Any, Dict, List, Optional, TYPE_CHECKING

import numpy as np

from homeassistant.util import dt as ha_dt

from .const import (
    ATTR_OPTIMAL_POWER,
    ATTR_OCP_STATUS,
    ATTR_SESSION_COST,
    ATTR_SESSION_ENERGY,
    ATTR_SOLVE_TIME_MS,
    DEFAULT_CAR_TELEMETRY_STALE_SECONDS,
)
from .statistics import estimate_daily_savings
from .status_evaluator import build_status_snapshot
from .time_utils import parse_iso_timestamp

if TYPE_CHECKING:
    from .coordinator import ChargingAssistantCoordinator


def anchor_soc_forecast_at_live(
    forecast: List[float],
    live_soc: Optional[float],
) -> List[float]:
    """Shift MPC SoC trajectory so its start matches live sensor SoC."""
    if not forecast or live_soc is None:
        return forecast
    delta = live_soc - forecast[0]
    if abs(delta) <= 0.5:
        return forecast
    return [float(np.clip(v + delta, 0.0, 100.0)) for v in forecast]


def soc_forecast_for_panel(
    coordinator: "ChargingAssistantCoordinator",
    live_soc: Optional[float] = None,
) -> List[float]:
    """Convert MPC SoC trajectory (0–1 fractions) to panel percent values."""
    data = coordinator.data or {}
    raw = data.get("soc_forecast", [])
    if not raw:
        return [live_soc] if live_soc is not None else []
    values = [float(v) for v in raw]
    if max(values) <= 1.0:
        values = [v * 100.0 for v in values]
    return anchor_soc_forecast_at_live(values, live_soc)


def history_for_panel(
    coordinator: "ChargingAssistantCoordinator",
    history: List[Dict[str, Any]],
    live_soc: Optional[float],
) -> List[Dict[str, Any]]:
    """Append a NOW point at live SoC so plots bridge correctly on restart/reload."""
    if live_soc is None:
        return list(history)
    data = coordinator.data or {}
    result = list(history)
    result.append({
        "t": ha_dt.now().isoformat(),
        "soc": live_soc,
        "power": float(data.get(ATTR_OPTIMAL_POWER, 0.0)),
        "car_connected": coordinator._read_car_connected(),
        "price": coordinator._read_current_price(),
    })
    return result


def today_savings(
    coordinator: "ChargingAssistantCoordinator",
    data: Dict[str, Any],
) -> Optional[float]:
    """Estimate daily savings for the Overview KPI."""
    return estimate_daily_savings(
        now=ha_dt.now(),
        has_price_entity=bool(coordinator._price_entity),
        power_forecast=list(data.get("power_forecast", [])),
        price_forecast=list(data.get("price_forecast", coordinator._price_forecast)),
        session_energy_kwh=float(data.get(ATTR_SESSION_ENERGY, coordinator._session_energy_kwh)),
        session_cost=float(data.get(ATTR_SESSION_COST, coordinator._session_cost)),
        update_interval_s=float(coordinator._update_interval_s),
        plan_start=data.get("plan_start"),
    )


def _next_charge_time_label(
    power_forecast: List[float],
    *,
    plan_start: Optional[str],
    update_interval_s: float,
    now,
) -> Optional[str]:
    """Return HH:MM for the next planned charging step, when available."""
    if not power_forecast:
        return None
    try:
        anchor = parse_iso_timestamp(plan_start) if plan_start else now
    except (TypeError, ValueError):
        anchor = now
    if anchor is None:
        anchor = now
    dt_s = max(1.0, float(update_interval_s))
    for idx, power in enumerate(power_forecast):
        try:
            if float(power) <= 0.01:
                continue
        except (TypeError, ValueError):
            continue
        when = anchor + timedelta(seconds=idx * dt_s)
        return when.strftime("%H:%M")
    return None


def build_panel_state(coordinator: "ChargingAssistantCoordinator") -> Dict[str, Any]:
    """Serialize coordinator state for the custom panel."""
    data = coordinator.data or {}
    live_soc = coordinator._read_soc()
    live_plugged = coordinator._read_car_connected()
    live_price = coordinator._read_current_price()
    currency = coordinator._get_currency()
    now = ha_dt.now()
    force_charging = (
        coordinator._force_charge_until is not None and now < coordinator._force_charge_until
    )
    force_charging_active = force_charging and live_plugged
    optimal_power = float(data.get(ATTR_OPTIMAL_POWER, 0.0))
    next_charge_time = _next_charge_time_label(
        list(data.get("power_forecast", [])),
        plan_start=data.get("plan_start"),
        update_interval_s=float(coordinator._update_interval_s),
        now=now,
    )
    status = build_status_snapshot(
        coordinator._entities,
        last_known_plugged=live_plugged,
        manual_soc_pct=coordinator._manual_soc_pct,
        force_charging=force_charging,
        force_charging_active=force_charging_active,
        advisory_mode=coordinator.advisory_mode,
        system_enabled=coordinator._smart_charging_enabled,
        commanded_power_kw=optimal_power,
        now=now,
        telemetry_stale_seconds=float(
            getattr(
                coordinator,
                "_car_telemetry_stale_seconds",
                DEFAULT_CAR_TELEMETRY_STALE_SECONDS,
            )
        ),
        next_charge_time=next_charge_time,
    )
    departure_time = (
        coordinator._departure_time.isoformat()
        if coordinator._departure_time
        else data.get("departure_time")
    )
    return {
        "soc": live_soc,
        "car_connected": status["plugged_in"],
        "plugged_in": status["plugged_in"],
        "plugged_in_known": status["plugged_in_known"],
        "plugged_in_source": status["plugged_in_source"],
        "plug_status": status["plug_status"],
        "at_charger": status["at_charger"],
        "at_home": status["at_home"],
        "location_known": status["location_known"],
        "location_source": status["location_source"],
        "location_status": status["location_status"],
        "car_online": status["car_online"],
        "car_reachable": status["car_reachable"],
        "car_telemetry_source": status["car_telemetry_source"],
        "car_telemetry_stale_age_s": status["car_telemetry_stale_age_s"],
        "telemetry_status": status["telemetry_status"],
        "charging_activity": status["charging_activity"],
        "is_charging": status["is_charging"],
        "activity_status": status["activity_status"],
        "charger_active": status["charger_active"],
        "price_now": (
            live_price
            if live_price is not None
            else data.get("price_forecast", [None])[0]
            if data.get("price_forecast")
            else None
        ),
        "currency": currency,
        "optimal_power": data.get(ATTR_OPTIMAL_POWER, 0.0),
        "session_energy": data.get(ATTR_SESSION_ENERGY, coordinator._session_energy_kwh),
        "session_cost": data.get(ATTR_SESSION_COST, coordinator._session_cost),
        "system_enabled": coordinator._smart_charging_enabled,
        "solve_time_ms": data.get(ATTR_SOLVE_TIME_MS, 0.0),
        "ocp_status": data.get(ATTR_OCP_STATUS, "idle"),
        "departure_time": departure_time,
        "target_soc_pct": coordinator._target_soc_pct,
        "min_soc_pct": coordinator._min_soc_pct,
        "car_max_soc_pct": coordinator._car_max_soc_pct,
        "force_charging": force_charging,
        "soc_forecast": soc_forecast_for_panel(coordinator, live_soc),
        "power_forecast": data.get("power_forecast", []),
        "price_forecast": data.get("price_forecast", []),
        "history": history_for_panel(
            coordinator,
            data.get("history", list(coordinator._history)),
            live_soc,
        ),
        "plan_start": data.get("plan_start"),
        "update_interval_s": coordinator._update_interval_s,
        "horizon": coordinator._horizon,
        "plot_history_hours": coordinator._plot_history_hours,
        "plot_forecast_hours": coordinator._plot_forecast_hours,
        "battery_capacity_kwh": coordinator._battery_capacity,
        "max_charge_power_kw": coordinator._effective_max_charge_power(),
        "ev_name": coordinator._ev_name,
        "advisory_mode": coordinator.advisory_mode,
        "has_soc_sensor": bool(coordinator._soc_sensor),
        "has_charger_entity": bool(coordinator._charger_entity),
        "has_car_connected_sensor": bool(coordinator._car_connected_sensor),
        "has_at_home_sensor": bool(getattr(coordinator, "_at_home_sensor", "")),
        "has_car_telemetry_link_sensor": bool(getattr(coordinator, "_car_telemetry_link_sensor", "")),
        "has_price_entity": bool(coordinator._price_entity),
        "manual_soc_set": coordinator._manual_soc_pct is not None,
        "schedules": coordinator.get_schedules(),
        "schedule_skips": coordinator.get_schedule_skips(),
        "schedule_skip_dates": coordinator.get_schedule_skip_dates(),
        "schedule_overrides": coordinator.get_schedule_overrides(),
        "upcoming_departures": data.get(
            "upcoming_departures",
            coordinator._resolve_upcoming_departures(now),
        ),
        "today_schedule_occurrences": data.get(
            "today_schedule_occurrences",
            coordinator._schedule_occurrences_for_panel(now),
        ),
        "today_savings": today_savings(coordinator, data),
    }
