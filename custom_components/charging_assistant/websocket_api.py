"""WebSocket API for the Charging Assistant custom panel."""
from __future__ import annotations

from homeassistant.core import HomeAssistant
from homeassistant.components import websocket_api
from homeassistant.util import dt as ha_dt
import voluptuous as vol

from .config_persistence import CONFIG_UPDATE_KEYS, persist_config_updates
from .const import CHARGER_TYPES, DEFAULT_TARGET_SOC, DOMAIN

def _get_coordinator(hass: HomeAssistant):
    """Return the active coordinator or raise RuntimeError."""
    entries = hass.data.get(DOMAIN, {})
    for entry_data in entries.values():
        coord = entry_data.get("coordinator")
        if coord is not None:
            return coord
    raise RuntimeError("Charging Assistant coordinator not found")


def register_websocket_api(hass: HomeAssistant) -> None:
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
            updates = {k: msg[k] for k in CONFIG_UPDATE_KEYS if k in msg}
            c.update_config(updates)
            persist_config_updates(hass, c._entry, updates)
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
