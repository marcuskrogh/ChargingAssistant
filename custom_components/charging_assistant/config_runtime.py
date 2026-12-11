"""Unified runtime configuration spec for Charging Assistant.

Single source of truth for panel keys, config-entry CONF_* keys, and coordinator
attribute bindings. Drives get_config(), update_config(), and persist_config_updates().
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Tuple, Type

from .config_validation import normalize_config_value
from .const import (
    normalize_charger_type,
    CONF_BATTERY_CAPACITY,
    CONF_CAR_CONNECTED_SENSOR,
    CONF_AT_HOME_SENSOR,
    CONF_CAR_TELEMETRY_LINK_SENSOR,
    CONF_CAR_TELEMETRY_STALE_SECONDS,
    CONF_CAR_MAX_SOC,
    CONF_CHARGE_LIMIT_ENTITY,
    CONF_CHARGE_EFFICIENCY,
    CONF_CHARGER_ENTITY,
    CONF_CHARGER_TYPE,
    CONF_CURRENCY,
    CONF_DEPARTURE_PENALTY,
    CONF_EV_NAME,
    CONF_GRID_LIMIT,
    CONF_HORIZON,
    CONF_MAX_CHARGE_POWER,
    CONF_MIN_CHARGE_POWER,
    CONF_MIN_SOC,
    CONF_PLOT_FORECAST_HOURS,
    CONF_PLOT_HISTORY_HOURS,
    CONF_PRICE_ENTITY,
    CONF_PRICE_NET_TARIFF,
    CONF_PRICE_SPOT_SURCHARGE,
    CONF_SOC_SENSOR,
    CONF_TARGET_SOC,
    CONF_TIME_PENALTY,
    CONF_UPDATE_INTERVAL,
)

CastFn = Callable[[Any], Any]


@dataclass(frozen=True)
class RuntimeConfigField:
    """One tunable field exposed via panel / number entities / WebSocket."""

    panel_key: str
    conf_key: str
    attr: str
    cast: CastFn
    rebuild_battery: bool = False
    reschedule_interval: bool = False
    rebind_price_listener: bool = False
    rebind_presence_listener: bool = False
    rebind_car_link_listener: bool = False
    rebind_charge_limit_listener: bool = False
    sync_entity_io: bool = False


def _float(value: Any) -> float:
    return float(value)


def _int(value: Any) -> int:
    return int(value)


def _str(value: Any) -> str:
    return str(value)


RUNTIME_CONFIG_FIELDS: Tuple[RuntimeConfigField, ...] = (
    RuntimeConfigField("price_entity", CONF_PRICE_ENTITY, "_price_entity", _str,
                       rebind_price_listener=True, sync_entity_io=True),
    RuntimeConfigField("price_net_tariff", CONF_PRICE_NET_TARIFF, "_price_net_tariff", _float,
                       sync_entity_io=True),
    RuntimeConfigField("price_spot_surcharge", CONF_PRICE_SPOT_SURCHARGE, "_price_spot_surcharge", _float,
                       sync_entity_io=True),
    RuntimeConfigField("currency", CONF_CURRENCY, "_currency", _str, sync_entity_io=True),
    RuntimeConfigField("target_soc", CONF_TARGET_SOC, "_target_soc_pct", _float, rebuild_battery=True),
    RuntimeConfigField("min_soc", CONF_MIN_SOC, "_min_soc_pct", _float, rebuild_battery=True),
    RuntimeConfigField("car_max_soc", CONF_CAR_MAX_SOC, "_car_max_soc_pct", _float, rebuild_battery=True),
    RuntimeConfigField(
        "charge_limit_entity",
        CONF_CHARGE_LIMIT_ENTITY,
        "_charge_limit_entity",
        _str,
        sync_entity_io=True,
        rebind_charge_limit_listener=True,
    ),
    RuntimeConfigField("grid_limit", CONF_GRID_LIMIT, "_grid_limit", _float),
    RuntimeConfigField("departure_penalty", CONF_DEPARTURE_PENALTY, "_departure_penalty", _float),
    RuntimeConfigField("time_penalty", CONF_TIME_PENALTY, "_time_penalty", _float),
    RuntimeConfigField("update_interval", CONF_UPDATE_INTERVAL, "_update_interval_s", _int,
                       rebuild_battery=True, reschedule_interval=True),
    RuntimeConfigField("horizon", CONF_HORIZON, "_horizon", _int),
    RuntimeConfigField("plot_history_hours", CONF_PLOT_HISTORY_HOURS, "_plot_history_hours", _float),
    RuntimeConfigField("plot_forecast_hours", CONF_PLOT_FORECAST_HOURS, "_plot_forecast_hours", _float),
    RuntimeConfigField("ev_name", CONF_EV_NAME, "_ev_name", _str),
    RuntimeConfigField("charger_entity", CONF_CHARGER_ENTITY, "_charger_entity", _str, sync_entity_io=True),
    RuntimeConfigField("soc_sensor", CONF_SOC_SENSOR, "_soc_sensor", _str, sync_entity_io=True),
    RuntimeConfigField("car_connected_sensor", CONF_CAR_CONNECTED_SENSOR, "_car_connected_sensor", _str,
                       rebind_presence_listener=True, sync_entity_io=True),
    RuntimeConfigField("at_home_sensor", CONF_AT_HOME_SENSOR, "_at_home_sensor", _str, sync_entity_io=True),
    RuntimeConfigField("car_telemetry_link_sensor", CONF_CAR_TELEMETRY_LINK_SENSOR, "_car_telemetry_link_sensor", _str,
                       sync_entity_io=True, rebind_car_link_listener=True),
    RuntimeConfigField(
        "car_telemetry_stale_seconds",
        CONF_CAR_TELEMETRY_STALE_SECONDS,
        "_car_telemetry_stale_seconds",
        _int,
    ),
    RuntimeConfigField("battery_capacity", CONF_BATTERY_CAPACITY, "_battery_capacity", _float, rebuild_battery=True),
    RuntimeConfigField("max_charge_power", CONF_MAX_CHARGE_POWER, "_max_charge_power", _float,
                       rebuild_battery=True, sync_entity_io=True),
    RuntimeConfigField("min_charge_power", CONF_MIN_CHARGE_POWER, "_min_charge_power", _float, rebuild_battery=True),
    RuntimeConfigField("charge_efficiency", CONF_CHARGE_EFFICIENCY, "_charge_efficiency", _float, rebuild_battery=True),
    RuntimeConfigField("charger_type", CONF_CHARGER_TYPE, "_charger_type", _str, rebuild_battery=True),
)

RUNTIME_CONFIG_FIELD_BY_KEY: Dict[str, RuntimeConfigField] = {
    field.panel_key: field for field in RUNTIME_CONFIG_FIELDS
}

UPDATE_CONFIG_CONF_MAP: Dict[str, str] = {
    field.panel_key: field.conf_key for field in RUNTIME_CONFIG_FIELDS
}

CONFIG_UPDATE_KEYS: List[str] = list(UPDATE_CONFIG_CONF_MAP.keys())

ENTITY_IO_PANEL_KEYS: Tuple[str, ...] = tuple(
    field.panel_key for field in RUNTIME_CONFIG_FIELDS if field.sync_entity_io
)


@dataclass
class ConfigUpdateEffects:
    """Side effects requested by a batch of config updates."""

    rebuild_battery: bool = False
    reschedule_interval: bool = False
    rebind_price_listener: bool = False
    rebind_presence_listener: bool = False
    rebind_car_link_listener: bool = False
    rebind_charge_limit_listener: bool = False


def build_config_snapshot(coordinator: Any) -> Dict[str, Any]:
    """Return the panel/entity configuration dict from coordinator state."""
    return {
        field.panel_key: getattr(coordinator, field.attr)
        for field in RUNTIME_CONFIG_FIELDS
    }


def apply_config_updates(coordinator: Any, updates: Dict[str, Any]) -> ConfigUpdateEffects:
    """Apply panel/entity config updates to a coordinator instance."""
    effects = ConfigUpdateEffects()
    for key, value in updates.items():
        field = RUNTIME_CONFIG_FIELD_BY_KEY.get(key)
        if field is None:
            continue
        normalized = normalize_config_value(key, value)
        if key == "charge_limit_entity":
            # Persist the stripped entity id, not the raw panel string.
            updates[key] = normalized
        setattr(coordinator, field.attr, field.cast(normalized))
        if field.rebuild_battery:
            effects.rebuild_battery = True
        if field.reschedule_interval:
            effects.reschedule_interval = True
        if field.rebind_price_listener:
            effects.rebind_price_listener = True
        if field.rebind_presence_listener:
            effects.rebind_presence_listener = True
        if field.rebind_car_link_listener:
            effects.rebind_car_link_listener = True
        if field.rebind_charge_limit_listener:
            effects.rebind_charge_limit_listener = True
    if "charger_type" in updates:
        coordinator._charger_type = normalize_charger_type(
            coordinator._charger_type,
            getattr(coordinator, "_max_charge_power", None),
        )
        updates["charger_type"] = coordinator._charger_type
    return effects


def build_entity_io_kwargs(coordinator: Any) -> Dict[str, Any]:
    """Keyword args for EntityIO.update_config() from current coordinator state."""
    return {
        key: getattr(coordinator, RUNTIME_CONFIG_FIELD_BY_KEY[key].attr)
        for key in ENTITY_IO_PANEL_KEYS
    }
