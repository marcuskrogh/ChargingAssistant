"""Charging Assistant integration - entry-point."""
from __future__ import annotations

import asyncio
import logging
import pathlib
from typing import Any, Dict, Optional

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import ConfigEntryNotReady
from homeassistant.components import websocket_api
from homeassistant.util import dt as ha_dt
import voluptuous as vol

from .const import (
    DOMAIN,
    NAME,
    CONF_SMART_CHARGING_ENABLED,
    CONF_DEPARTURE_TIME,
    CONF_TARGET_SOC,
    CONF_MIN_SOC,
    CONF_CAR_MAX_SOC,
    CONF_PRICE_ENTITY,
    CONF_PRICE_NET_TARIFF,
    CONF_PRICE_SPOT_SURCHARGE,
    CONF_GRID_LIMIT,
    CONF_UPDATE_INTERVAL,
    CONF_HORIZON,
    CONF_DEPARTURE_PENALTY,
    CONF_TIME_PENALTY,
    CONF_PLOT_HISTORY_HOURS,
    CONF_CURRENCY,
    CONF_PLOT_FORECAST_HOURS,
    CONF_PERSISTED_SCHEDULES,
    CONF_EV_NAME,
    CONF_CHARGER_ENTITY,
    CONF_SOC_SENSOR,
    CONF_CAR_CONNECTED_SENSOR,
    CONF_BATTERY_CAPACITY,
    CONF_MAX_CHARGE_POWER,
    CONF_MIN_CHARGE_POWER,
    CONF_CHARGE_EFFICIENCY,
    CONF_CHARGER_TYPE,
    CHARGER_TYPES,
    DEFAULT_SMART_CHARGING_ENABLED,
    DEFAULT_TARGET_SOC,
    DEFAULT_MIN_SOC,
    DEFAULT_DEPARTURE_PENALTY,
    DEFAULT_GRID_LIMIT,
    DEFAULT_UPDATE_INTERVAL,
    DEFAULT_HORIZON,
    DEFAULT_PRICE_NET_TARIFF,
    DEFAULT_PRICE_SPOT_SURCHARGE,
    DEFAULT_PLOT_HISTORY_HOURS,
    DEFAULT_CURRENCY,
    DEFAULT_PLOT_FORECAST_HOURS,
    PANEL_URL_PATH,
    PANEL_STATIC_PATH,
    PANEL_COMPONENT_NAME,
    PANEL_JS_FILE,
    PANEL_ICON_JS,
    PANEL_VERSION,
    SERVICE_SET_SMART_CHARGING,
    SERVICE_SET_DEPARTURE,
    SERVICE_FORCE_CHARGE,
    SERVICE_RECALCULATE,
    ATTR_SYSTEM_ENABLED,
)

_LOGGER = logging.getLogger(__name__)

PLATFORMS = ["sensor", "switch", "number", "button", "datetime"]

# Maps tuning-page update keys to their CONF_* constants for persistence
_UPDATE_CONFIG_CONF_MAP = {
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
    # Vehicle / sensor configuration (managed from the panel Configuration page)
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


def _get_coordinator(hass: HomeAssistant):
    """Return the active coordinator or raise RuntimeError."""
    entries = hass.data.get(DOMAIN, {})
    for entry_id, entry_data in entries.items():
        coord = entry_data.get("coordinator")
        if coord is not None:
            return coord
    raise RuntimeError("Charging Assistant coordinator not found")


async def async_setup(hass: HomeAssistant, config: Dict[str, Any]) -> bool:
    hass.data.setdefault(DOMAIN, {})
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Charging Assistant from a config entry."""
    hass.data.setdefault(DOMAIN, {})

    from .coordinator import ChargingAssistantCoordinator

    coordinator = ChargingAssistantCoordinator(hass, entry)
    await coordinator.async_load_persisted_state()
    await coordinator.async_setup_listeners()

    try:
        await coordinator.async_config_entry_first_refresh()
    except Exception as err:
        raise ConfigEntryNotReady(f"Charging Assistant: first refresh failed: {err}") from err

    if coordinator._price_entity and not coordinator._price_forecast:
        hass.async_create_task(coordinator.async_schedule_price_retry())

    hass.data[DOMAIN][entry.entry_id] = {"coordinator": coordinator}

    # Refresh the learned-schedule model in the background when it is stale
    # (nightly training keeps it fresh while HA stays up).
    hass.async_create_task(coordinator.async_train_presence_model_if_stale())

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    _register_services(hass, entry, coordinator)
    _register_websocket_api(hass)
    await _register_panel(hass)

    return True


async def _register_panel(hass: HomeAssistant) -> None:
    try:
        from homeassistant.components.http import StaticPathConfig

        www_path = pathlib.Path(__file__).parent / "www"
        await hass.http.async_register_static_paths(
            [StaticPathConfig(PANEL_STATIC_PATH, str(www_path), cache_headers=False)]
        )

        _sidebar_icon = "mdi:ev-station"
        try:
            from homeassistant.components.frontend import async_register_extra_urls
            async_register_extra_urls(hass, [PANEL_ICON_JS])
            _sidebar_icon = "charging-assistant:logo"
        except (ImportError, AttributeError):
            _LOGGER.debug("Charging Assistant: async_register_extra_urls unavailable")

        from homeassistant.components.frontend import async_register_built_in_panel
        async_register_built_in_panel(
            hass,
            component_name="custom",
            sidebar_title=NAME,
            sidebar_icon=_sidebar_icon,
            frontend_url_path=PANEL_URL_PATH,
            config={
                "_panel_custom": {
                    "name": PANEL_COMPONENT_NAME,
                    "js_url": f"{PANEL_JS_FILE}?v={PANEL_VERSION}",
                    "embed_iframe": False,
                }
            },
            require_admin=False,
        )
        _LOGGER.info("Charging Assistant: panel registered at /%s", PANEL_URL_PATH)
    except Exception as err:
        _LOGGER.warning("Charging Assistant: panel registration failed: %s", err)


def _register_services(hass: HomeAssistant, entry: ConfigEntry, coordinator) -> None:
    async def _handle_set_smart_charging(call: ServiceCall) -> None:
        enabled = call.data.get("enabled", True)
        coordinator.set_smart_charging(enabled)
        hass.config_entries.async_update_entry(
            entry, data={**entry.data, CONF_SMART_CHARGING_ENABLED: enabled}
        )

    async def _handle_set_departure(call: ServiceCall) -> None:
        departure_time = call.data.get("departure_time")
        target_soc = call.data.get("target_soc", DEFAULT_TARGET_SOC)
        coordinator.set_departure(departure_time, float(target_soc))

    async def _handle_force_charge(call: ServiceCall) -> None:
        duration_minutes = int(call.data.get("duration_minutes", 0))
        coordinator.force_charge(duration_minutes)

    async def _handle_recalculate(call: ServiceCall) -> None:
        await coordinator.async_refresh()

    hass.services.async_register(DOMAIN, SERVICE_SET_SMART_CHARGING, _handle_set_smart_charging,
                                  schema=vol.Schema({vol.Optional("enabled", default=True): bool}))
    hass.services.async_register(DOMAIN, SERVICE_SET_DEPARTURE, _handle_set_departure,
                                  schema=vol.Schema({
                                      vol.Required("departure_time"): str,
                                      vol.Optional("target_soc", default=DEFAULT_TARGET_SOC): vol.Coerce(float),
                                  }))
    hass.services.async_register(DOMAIN, SERVICE_FORCE_CHARGE, _handle_force_charge,
                                  schema=vol.Schema({vol.Optional("duration_minutes", default=0): vol.Coerce(int)}))
    hass.services.async_register(DOMAIN, SERVICE_RECALCULATE, _handle_recalculate)


def _register_websocket_api(hass: HomeAssistant) -> None:
    """Register WebSocket commands used by the custom panel."""

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_panel_state"})
    @websocket_api.async_response
    async def ws_get_state(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            connection.send_result(msg["id"], c.get_panel_state())
        except Exception as err:
            connection.send_error(msg["id"], "state_fetch_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_statistics"})
    @websocket_api.async_response
    async def ws_get_statistics(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            connection.send_result(msg["id"], c.get_statistics())
        except Exception as err:
            connection.send_error(msg["id"], "statistics_fetch_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/set_departure",
        vol.Required("departure_time"): str,
        vol.Optional("target_soc", default=DEFAULT_TARGET_SOC): vol.Coerce(float),
    })
    @websocket_api.async_response
    async def ws_set_departure(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            c.set_departure(msg["departure_time"], float(msg.get("target_soc", DEFAULT_TARGET_SOC)))
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "set_departure_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/set_smart_charging",
        vol.Required("enabled"): bool,
    })
    @websocket_api.async_response
    async def ws_set_smart_charging(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            enabled = bool(msg["enabled"])
            c.set_smart_charging(enabled)
            entry = c._entry
            hass.config_entries.async_update_entry(
                entry, data={**entry.data, CONF_SMART_CHARGING_ENABLED: enabled}
            )
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "set_smart_charging_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_config"})
    @websocket_api.async_response
    async def ws_get_config(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            connection.send_result(msg["id"], c.get_config())
        except Exception as err:
            connection.send_error(msg["id"], "get_config_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/update_config",
        vol.Optional("price_entity"): str,
        vol.Optional("price_net_tariff"): vol.Coerce(float),
        vol.Optional("price_spot_surcharge"): vol.Coerce(float),
        vol.Optional("target_soc"): vol.Coerce(float),
        vol.Optional("min_soc"): vol.Coerce(float),
        vol.Optional("car_max_soc"): vol.Coerce(float),
        vol.Optional("grid_limit"): vol.Coerce(float),
        vol.Optional("departure_penalty"): vol.Coerce(float),
        vol.Optional("time_penalty"): vol.Coerce(float),
        vol.Optional("update_interval"): vol.Coerce(int),
        vol.Optional("horizon"): vol.Coerce(int),
        vol.Optional("plot_history_hours"): vol.Coerce(float),
        vol.Optional("plot_forecast_hours"): vol.Coerce(float),
        vol.Optional("currency"): str,
        # Vehicle / sensor configuration (managed from the panel Configuration page)
        vol.Optional("ev_name"): str,
        vol.Optional("charger_entity"): str,
        vol.Optional("soc_sensor"): str,
        vol.Optional("car_connected_sensor"): str,
        vol.Optional("battery_capacity"): vol.Coerce(float),
        vol.Optional("max_charge_power"): vol.Coerce(float),
        vol.Optional("min_charge_power"): vol.Coerce(float),
        vol.Optional("charge_efficiency"): vol.Coerce(float),
        vol.Optional("charger_type"): vol.In(CHARGER_TYPES),
    })
    @websocket_api.async_response
    async def ws_update_config(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            update_keys = [
                "price_entity", "price_net_tariff", "price_spot_surcharge",
                "target_soc", "min_soc", "car_max_soc", "grid_limit", "departure_penalty",
                "time_penalty",
                "update_interval", "horizon", "plot_history_hours", "plot_forecast_hours",
                "currency",
                "ev_name", "charger_entity", "soc_sensor", "car_connected_sensor",
                "battery_capacity", "max_charge_power", "min_charge_power",
                "charge_efficiency", "charger_type",
            ]
            updates = {k: msg[k] for k in update_keys if k in msg}
            c.update_config(updates)
            # Persist to config entry so settings survive restarts
            entry = c._entry
            new_data = {**entry.data}
            for k, v in updates.items():
                if k in _UPDATE_CONFIG_CONF_MAP:
                    new_data[_UPDATE_CONFIG_CONF_MAP[k]] = v
            hass.config_entries.async_update_entry(entry, data=new_data)
            # Re-read sensors and recompute so entity/vehicle changes apply live
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "update_config_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_schedules"})
    @websocket_api.async_response
    async def ws_get_schedules(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            connection.send_result(msg["id"], {"schedules": c.get_schedules()})
        except Exception as err:
            connection.send_error(msg["id"], "get_schedules_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/save_schedules",
        vol.Required("schedules"): list,
    })
    @websocket_api.async_response
    async def ws_save_schedules(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            c.save_schedules(msg["schedules"])
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "save_schedules_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/set_soc",
        vol.Required("soc_pct"): vol.Coerce(float),
    })
    @websocket_api.async_response
    async def ws_set_soc(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            c.set_manual_soc(float(msg["soc_pct"]))
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "set_soc_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/force_charge",
        vol.Optional("duration_minutes", default=60): vol.Coerce(int),
    })
    @websocket_api.async_response
    async def ws_force_charge(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            c.force_charge(int(msg.get("duration_minutes", 60)))
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "force_charge_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/cancel_force_charge"})
    @websocket_api.async_response
    async def ws_cancel_force_charge(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            c.cancel_force_charge()
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "cancel_force_charge_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/reset_session"})
    @websocket_api.async_response
    async def ws_reset_session(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            c.reset_session()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "reset_session_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/recalculate"})
    @websocket_api.async_response
    async def ws_recalculate(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True})
        except Exception as err:
            connection.send_error(msg["id"], "recalculate_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/skip_schedule_date",
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_skip_schedule_date(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            date_str = msg.get("date")
            if not date_str:
                date_str = ha_dt.now().strftime("%Y-%m-%d")
            c.skip_schedule_for_date(date_str)
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True, "date": date_str})
        except Exception as err:
            connection.send_error(msg["id"], "skip_schedule_date_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/resume_schedule_date",
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_resume_schedule_date(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            date_str = msg.get("date")
            if not date_str:
                date_str = ha_dt.now().strftime("%Y-%m-%d")
            c.resume_schedule_for_date(date_str)
            await c.async_refresh()
            connection.send_result(msg["id"], {"ok": True, "date": date_str})
        except Exception as err:
            connection.send_error(msg["id"], "resume_schedule_date_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/skip_schedule_occurrence",
        vol.Required("schedule_id"): str,
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_skip_schedule_occurrence(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            date_str = msg.get("date")
            if not date_str:
                date_str = ha_dt.now().strftime("%Y-%m-%d")
            c.skip_schedule_occurrence(msg["schedule_id"], date_str)
            await c.async_refresh()
            connection.send_result(msg["id"], {
                "ok": True,
                "schedule_id": msg["schedule_id"],
                "date": date_str,
            })
        except Exception as err:
            connection.send_error(msg["id"], "skip_schedule_occurrence_failed", str(err))

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/resume_schedule_occurrence",
        vol.Required("schedule_id"): str,
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_resume_schedule_occurrence(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            date_str = msg.get("date")
            if not date_str:
                date_str = ha_dt.now().strftime("%Y-%m-%d")
            c.resume_schedule_occurrence(msg["schedule_id"], date_str)
            await c.async_refresh()
            connection.send_result(msg["id"], {
                "ok": True,
                "schedule_id": msg["schedule_id"],
                "date": date_str,
            })
        except Exception as err:
            connection.send_error(msg["id"], "resume_schedule_occurrence_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_schedule_skips"})
    @websocket_api.async_response
    async def ws_get_schedule_skips(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            connection.send_result(msg["id"], {"skips": c.get_schedule_skips()})
        except Exception as err:
            connection.send_error(msg["id"], "get_schedule_skips_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_learned_schedule"})
    @websocket_api.async_response
    async def ws_get_learned_schedule(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            connection.send_result(msg["id"], c.get_learned_schedule())
        except Exception as err:
            connection.send_error(msg["id"], "get_learned_schedule_failed", str(err))

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/train_schedule_model"})
    @websocket_api.async_response
    async def ws_train_schedule_model(hass, connection, msg):
        try:
            c = _get_coordinator(hass)
            await c.async_train_presence_model()
            connection.send_result(msg["id"], c.get_learned_schedule())
        except Exception as err:
            connection.send_error(msg["id"], "train_schedule_model_failed", str(err))

    websocket_api.async_register_command(hass, ws_get_state)
    websocket_api.async_register_command(hass, ws_get_statistics)
    websocket_api.async_register_command(hass, ws_set_departure)
    websocket_api.async_register_command(hass, ws_set_smart_charging)
    websocket_api.async_register_command(hass, ws_get_config)
    websocket_api.async_register_command(hass, ws_update_config)
    websocket_api.async_register_command(hass, ws_get_schedules)
    websocket_api.async_register_command(hass, ws_save_schedules)
    websocket_api.async_register_command(hass, ws_skip_schedule_date)
    websocket_api.async_register_command(hass, ws_resume_schedule_date)
    websocket_api.async_register_command(hass, ws_skip_schedule_occurrence)
    websocket_api.async_register_command(hass, ws_resume_schedule_occurrence)
    websocket_api.async_register_command(hass, ws_get_schedule_skips)
    websocket_api.async_register_command(hass, ws_get_learned_schedule)
    websocket_api.async_register_command(hass, ws_train_schedule_model)
    websocket_api.async_register_command(hass, ws_set_soc)
    websocket_api.async_register_command(hass, ws_force_charge)
    websocket_api.async_register_command(hass, ws_cancel_force_charge)
    websocket_api.async_register_command(hass, ws_reset_session)
    websocket_api.async_register_command(hass, ws_recalculate)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    entry_data = hass.data.get(DOMAIN, {}).get(entry.entry_id, {})
    coordinator = entry_data.get("coordinator")
    if coordinator is not None:
        await coordinator.async_save_persisted_state()
        coordinator.async_shutdown_listeners()

    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unloaded:
        hass.data[DOMAIN].pop(entry.entry_id, None)
    return unloaded
