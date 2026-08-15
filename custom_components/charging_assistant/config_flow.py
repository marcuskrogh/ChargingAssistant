"""Config flow for the Charging Assistant integration.

This flow handles initial setup (and reconfigure) so the integration always
creates a valid entry. It is no longer the primary editing surface: ongoing
configuration — vehicle/sensor entities, economics, SoC targets, plot ranges
and controller tuning — is managed from the Charging Assistant panel
(Configuration and Tuning pages), which persists changes back to this entry's
data via the ``charging_assistant/update_config`` websocket command.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, Optional

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    EntitySelector, EntitySelectorConfig,
    NumberSelector, NumberSelectorConfig, NumberSelectorMode,
    SelectSelector, SelectSelectorConfig, SelectSelectorMode,
    TextSelector,
)

from .const import (
    CHARGER_TYPE_SELECT_OPTIONS,
    CONF_BATTERY_CAPACITY,
    CONF_CAR_CONNECTED_SENSOR,
    CONF_CHARGE_EFFICIENCY,
    CONF_CHARGER_ENTITY,
    CONF_CHARGER_TYPE,
    CONF_EV_NAME,
    CONF_MAX_CHARGE_POWER,
    CONF_MIN_CHARGE_POWER,
    CONF_PRICE_ENTITY,
    CONF_SOC_SENSOR,
    DEFAULT_BATTERY_CAPACITY,
    DEFAULT_CHARGE_EFFICIENCY,
    DEFAULT_CHARGER_TYPE,
    DEFAULT_MAX_CHARGE_POWER,
    normalize_charger_type,
    DEFAULT_MIN_CHARGE_POWER,
    DEFAULT_UPDATE_INTERVAL,
    CONF_UPDATE_INTERVAL,
    DOMAIN,
    NAME,
)

_LOGGER = logging.getLogger(__name__)


def _number_box(*, min_value: float, max_value: float | None = None, step: float | str = 1.0, unit: Optional[str] = None) -> NumberSelector:
    kwargs: Dict[str, Any] = {"min": min_value, "step": step, "mode": NumberSelectorMode.BOX}
    if max_value is not None:
        kwargs["max"] = max_value
    if unit is not None:
        kwargs["unit_of_measurement"] = unit
    return NumberSelector(NumberSelectorConfig(**kwargs))


def _optional_entity_key(key: str, current_value: str) -> vol.Optional:
    """Return vol.Optional with default only when there is an actual entity ID.

    Passing default="" to an EntitySelector causes the HA frontend to reject
    the config flow schema with 'Invalid handler specified'.
    """
    if current_value:
        return vol.Optional(key, default=current_value)
    return vol.Optional(key)


def _ev_schema(defaults: Dict[str, Any]) -> vol.Schema:
    charger_val = defaults.get(CONF_CHARGER_ENTITY, "") or ""
    soc_val = defaults.get(CONF_SOC_SENSOR, "") or ""
    connected_val = defaults.get(CONF_CAR_CONNECTED_SENSOR, "") or ""
    price_val = defaults.get(CONF_PRICE_ENTITY, "") or ""

    return vol.Schema({
        vol.Required(CONF_EV_NAME, default=defaults.get(CONF_EV_NAME, "My EV")): TextSelector(),
        _optional_entity_key(CONF_CHARGER_ENTITY, charger_val): EntitySelector(
            EntitySelectorConfig(domain=["switch", "number", "input_number"])
        ),
        _optional_entity_key(CONF_SOC_SENSOR, soc_val): EntitySelector(
            EntitySelectorConfig(domain=["sensor"])
        ),
        _optional_entity_key(CONF_CAR_CONNECTED_SENSOR, connected_val): EntitySelector(
            EntitySelectorConfig(domain=["binary_sensor"])
        ),
        _optional_entity_key(CONF_PRICE_ENTITY, price_val): EntitySelector(
            EntitySelectorConfig(domain=["sensor"])
        ),
        vol.Required(CONF_BATTERY_CAPACITY, default=float(defaults.get(CONF_BATTERY_CAPACITY, DEFAULT_BATTERY_CAPACITY))): _number_box(
            min_value=0.1, step=0.5, unit="kWh"
        ),
        vol.Required(CONF_MAX_CHARGE_POWER, default=float(defaults.get(CONF_MAX_CHARGE_POWER, DEFAULT_MAX_CHARGE_POWER))): _number_box(
            min_value=0.0, step=0.1, unit="kW"
        ),
        vol.Required(CONF_CHARGER_TYPE, default=defaults.get(CONF_CHARGER_TYPE, DEFAULT_CHARGER_TYPE)): SelectSelector(
            SelectSelectorConfig(options=list(CHARGER_TYPE_SELECT_OPTIONS), mode=SelectSelectorMode.DROPDOWN)
        ),
    })


class ChargingAssistantConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle initial configuration."""
    VERSION = 1

    def __init__(self) -> None:
        self._data: Dict[str, Any] = {}

    async def async_step_user(self, user_input: Optional[Dict[str, Any]] = None):
        errors: Dict[str, str] = {}
        if user_input is not None:
            data = {
                CONF_EV_NAME: user_input[CONF_EV_NAME],
                CONF_CHARGER_ENTITY: user_input.get(CONF_CHARGER_ENTITY) or "",
                CONF_SOC_SENSOR: user_input.get(CONF_SOC_SENSOR) or "",
                CONF_CAR_CONNECTED_SENSOR: user_input.get(CONF_CAR_CONNECTED_SENSOR) or "",
                CONF_PRICE_ENTITY: user_input.get(CONF_PRICE_ENTITY) or "",
                CONF_BATTERY_CAPACITY: float(user_input[CONF_BATTERY_CAPACITY]),
                CONF_MAX_CHARGE_POWER: float(user_input[CONF_MAX_CHARGE_POWER]),
                CONF_MIN_CHARGE_POWER: float(DEFAULT_MIN_CHARGE_POWER),
                CONF_CHARGE_EFFICIENCY: float(DEFAULT_CHARGE_EFFICIENCY),
                CONF_CHARGER_TYPE: normalize_charger_type(
                    user_input[CONF_CHARGER_TYPE], user_input.get(CONF_MAX_CHARGE_POWER)
                ),
                CONF_UPDATE_INTERVAL: int(DEFAULT_UPDATE_INTERVAL),
            }
            title = user_input[CONF_EV_NAME] or NAME
            return self.async_create_entry(title=title, data=data)

        schema = _ev_schema(user_input or {})
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_reconfigure(self, user_input: Optional[Dict[str, Any]] = None):
        entry = self._get_reconfigure_entry()
        existing = dict(entry.data) if entry else {}
        if user_input is not None:
            new_data = {**existing, **{k: user_input[k] for k in user_input}}
            new_data[CONF_CHARGER_ENTITY] = user_input.get(CONF_CHARGER_ENTITY) or ""
            new_data[CONF_SOC_SENSOR] = user_input.get(CONF_SOC_SENSOR) or ""
            new_data[CONF_CAR_CONNECTED_SENSOR] = user_input.get(CONF_CAR_CONNECTED_SENSOR) or ""
            new_data[CONF_PRICE_ENTITY] = user_input.get(CONF_PRICE_ENTITY) or ""
            new_data[CONF_BATTERY_CAPACITY] = float(user_input[CONF_BATTERY_CAPACITY])
            new_data[CONF_MAX_CHARGE_POWER] = float(user_input[CONF_MAX_CHARGE_POWER])
            if CONF_CHARGER_TYPE in user_input:
                new_data[CONF_CHARGER_TYPE] = normalize_charger_type(
                    user_input[CONF_CHARGER_TYPE], new_data[CONF_MAX_CHARGE_POWER]
                )
            return self.async_update_reload_and_abort(entry, data=new_data, reason="reconfigure_successful")
        schema = _ev_schema(existing)
        return self.async_show_form(step_id="reconfigure", data_schema=schema)

    def _get_reconfigure_entry(self):
        getter = getattr(self, "_get_entry", None)
        if callable(getter):
            try:
                return getter()
            except Exception:
                pass
        entry_id = (self.context or {}).get("entry_id") if hasattr(self, "context") else None
        if entry_id and self.hass is not None:
            return self.hass.config_entries.async_get_entry(entry_id)
        return None
