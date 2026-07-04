"""Shared config-entry persistence for Charging Assistant."""
from __future__ import annotations

from typing import Any, Dict

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import (
    CONF_BATTERY_CAPACITY,
    CONF_CAR_CONNECTED_SENSOR,
    CONF_CAR_MAX_SOC,
    CONF_CHARGE_EFFICIENCY,
    CONF_CHARGER_ENTITY,
    CONF_CHARGER_TYPE,
    CONF_CURRENCY,
    CONF_DEPARTURE_PENALTY,
    CONF_DEPARTURE_TIME,
    CONF_EV_NAME,
    CONF_FORCE_CHARGE_UNTIL,
    CONF_GRID_LIMIT,
    CONF_HORIZON,
    CONF_MANUAL_SOC,
    CONF_MAX_CHARGE_POWER,
    CONF_MIN_CHARGE_POWER,
    CONF_MIN_SOC,
    CONF_PLOT_FORECAST_HOURS,
    CONF_PLOT_HISTORY_HOURS,
    CONF_PRICE_ENTITY,
    CONF_PRICE_NET_TARIFF,
    CONF_PRICE_SPOT_SURCHARGE,
    CONF_SESSION_COST,
    CONF_SESSION_ENERGY,
    CONF_SMART_CHARGING_ENABLED,
    CONF_SOC_SENSOR,
    CONF_TARGET_SOC,
    CONF_TIME_PENALTY,
    CONF_UPDATE_INTERVAL,
)

# Maps panel/entity update keys to their CONF_* constants for persistence.
UPDATE_CONFIG_CONF_MAP: Dict[str, str] = {
    "price_entity": CONF_PRICE_ENTITY,
    "price_net_tariff": CONF_PRICE_NET_TARIFF,
    "price_spot_surcharge": CONF_PRICE_SPOT_SURCHARGE,
    "target_soc": CONF_TARGET_SOC,
    "min_soc": CONF_MIN_SOC,
    "car_max_soc": CONF_CAR_MAX_SOC,
    "grid_limit": CONF_GRID_LIMIT,
    "departure_penalty": CONF_DEPARTURE_PENALTY,
    "time_penalty": CONF_TIME_PENALTY,
    "update_interval": CONF_UPDATE_INTERVAL,
    "horizon": CONF_HORIZON,
    "plot_history_hours": CONF_PLOT_HISTORY_HOURS,
    "plot_forecast_hours": CONF_PLOT_FORECAST_HOURS,
    "currency": CONF_CURRENCY,
    "ev_name": CONF_EV_NAME,
    "charger_entity": CONF_CHARGER_ENTITY,
    "soc_sensor": CONF_SOC_SENSOR,
    "car_connected_sensor": CONF_CAR_CONNECTED_SENSOR,
    "battery_capacity": CONF_BATTERY_CAPACITY,
    "max_charge_power": CONF_MAX_CHARGE_POWER,
    "min_charge_power": CONF_MIN_CHARGE_POWER,
    "charge_efficiency": CONF_CHARGE_EFFICIENCY,
    "charger_type": CONF_CHARGER_TYPE,
}

CONFIG_UPDATE_KEYS = list(UPDATE_CONFIG_CONF_MAP.keys())


def persist_config_updates(
    hass: HomeAssistant,
    entry: ConfigEntry,
    updates: Dict[str, Any],
) -> None:
    """Persist tuning/config updates from panel or entity platforms."""
    if not updates:
        return
    new_data = {**entry.data}
    for key, value in updates.items():
        conf_key = UPDATE_CONFIG_CONF_MAP.get(key)
        if conf_key is not None:
            new_data[conf_key] = value
    hass.config_entries.async_update_entry(entry, data=new_data)


def persist_entry_fields(
    hass: HomeAssistant,
    entry: ConfigEntry,
    fields: Dict[str, Any],
) -> None:
    """Merge runtime fields into the config entry."""
    if not fields:
        return
    hass.config_entries.async_update_entry(entry, data={**entry.data, **fields})
