"""WebSocket API for the Charging Assistant custom panel."""
from __future__ import annotations

import inspect
import logging
from typing import Any, Awaitable, Callable, Dict, Optional, Union

from homeassistant.core import HomeAssistant
from homeassistant.components import websocket_api
from homeassistant.util import dt as ha_dt
import voluptuous as vol

from .config_runtime import CONFIG_UPDATE_KEYS
from .config_persistence import persist_config_updates
from .const import CHARGER_TYPE_ACCEPTED, DEFAULT_TARGET_SOC, DOMAIN

_LOGGER = logging.getLogger(__name__)

CoordinatorHandler = Callable[..., Union[Any, Awaitable[Any]]]


def _get_coordinator(hass: HomeAssistant):
    """Return the active coordinator or raise RuntimeError."""
    entries = hass.data.get(DOMAIN, {})
    for entry_data in entries.values():
        coord = entry_data.get("coordinator")
        if coord is not None:
            return coord
    raise RuntimeError("Charging Assistant coordinator not found")


async def _run_coordinator_command(
    hass: HomeAssistant,
    connection,
    msg: Dict[str, Any],
    error_code: str,
    handler: CoordinatorHandler,
    *,
    refresh: bool = False,
    background_refresh: bool = False,
    default_result: Optional[Any] = None,
) -> None:
    """Run a coordinator-backed WebSocket command with uniform error handling.

    ``background_refresh`` acknowledges the command as soon as the write has
    been applied, then recalculates the plan without holding the panel on
    Saving. The departure is already stored before that recalculation.
    """
    try:
        coordinator = _get_coordinator(hass)
        result = handler(coordinator, msg)
        if inspect.isawaitable(result):
            result = await result
        payload = default_result if result is None else result
        if background_refresh:
            connection.send_result(msg["id"], payload)

            async def _refresh_after_save() -> None:
                try:
                    await coordinator.async_refresh()
                except Exception:
                    _LOGGER.exception(
                        "Charging Assistant: plan refresh after %s failed", error_code,
                    )

            hass.async_create_task(_refresh_after_save())
            return
        if refresh:
            await coordinator.async_refresh()
        connection.send_result(msg["id"], payload)
    except Exception as err:
        connection.send_error(msg["id"], error_code, str(err))


def register_websocket_api(hass: HomeAssistant) -> None:
    """Register WebSocket commands used by the custom panel."""

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_panel_state"})
    @websocket_api.async_response
    async def ws_get_state(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "state_fetch_failed",
            lambda c, _m: c.get_panel_state(),
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_statistics"})
    @websocket_api.async_response
    async def ws_get_statistics(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "statistics_fetch_failed",
            lambda c, _m: c.get_statistics(),
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/get_month_comparison",
        vol.Required("months"): [str],
    })
    @websocket_api.async_response
    async def ws_get_month_comparison(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "month_comparison_failed",
            lambda c, m: c.get_month_comparison(m["months"]),
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/set_departure",
        vol.Required("departure_time"): str,
        vol.Optional("target_soc", default=DEFAULT_TARGET_SOC): vol.Coerce(float),
    })
    @websocket_api.async_response
    async def ws_set_departure(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "set_departure_failed",
            lambda c, m: c.set_departure(m["departure_time"], float(m.get("target_soc", DEFAULT_TARGET_SOC))),
            background_refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/set_smart_charging",
        vol.Required("enabled"): bool,
    })
    @websocket_api.async_response
    async def ws_set_smart_charging(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "set_smart_charging_failed",
            lambda c, m: c.set_smart_charging(bool(m["enabled"])),
            refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_config"})
    @websocket_api.async_response
    async def ws_get_config(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "get_config_failed",
            lambda c, _m: c.get_config(),
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/update_config",
        vol.Optional("price_entity"): str,
        vol.Optional("price_net_tariff"): vol.Coerce(float),
        vol.Optional("price_spot_surcharge"): vol.Coerce(float),
        vol.Optional("target_soc"): vol.Coerce(float),
        vol.Optional("min_soc"): vol.Coerce(float),
        vol.Optional("car_max_soc"): vol.Coerce(float),
        vol.Optional("charge_limit_entity"): str,
        vol.Optional("grid_limit"): vol.Coerce(float),
        vol.Optional("departure_penalty"): vol.Coerce(float),
        vol.Optional("time_penalty"): vol.Coerce(float),
        vol.Optional("update_interval"): vol.Coerce(int),
        vol.Optional("horizon"): vol.Coerce(int),
        vol.Optional("plot_history_hours"): vol.Coerce(float),
        vol.Optional("plot_forecast_hours"): vol.Coerce(float),
        vol.Optional("currency"): str,
        vol.Optional("ev_name"): str,
        vol.Optional("charger_entity"): str,
        vol.Optional("soc_sensor"): str,
        vol.Optional("car_connected_sensor"): str,
        vol.Optional("at_home_sensor"): str,
        vol.Optional("car_telemetry_link_sensor"): str,
        vol.Optional("car_link_source"): str,
        vol.Optional("car_online_sensor"): str,
        vol.Optional("car_telemetry_stale_seconds"): vol.Coerce(int),
        vol.Optional("battery_capacity"): vol.Coerce(float),
        vol.Optional("max_charge_power"): vol.Coerce(float),
        vol.Optional("min_charge_power"): vol.Coerce(float),
        vol.Optional("charge_efficiency"): vol.Coerce(float),
        vol.Optional("charger_type"): vol.In(CHARGER_TYPE_ACCEPTED),
    })
    @websocket_api.async_response
    async def ws_update_config(hass, connection, msg):
        async def _update(c, m):
            updates = {k: m[k] for k in CONFIG_UPDATE_KEYS if k in m}
            if "car_telemetry_link_sensor" not in updates:
                if "car_link_source" in m:
                    updates["car_telemetry_link_sensor"] = m["car_link_source"]
                elif "car_online_sensor" in m:
                    updates["car_telemetry_link_sensor"] = m["car_online_sensor"]
            c.update_config(updates)
            persist_config_updates(hass, c._entry, updates)

        await _run_coordinator_command(
            hass, connection, msg, "update_config_failed",
            _update,
            refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_schedules"})
    @websocket_api.async_response
    async def ws_get_schedules(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "get_schedules_failed",
            lambda c, _m: {"schedules": c.get_schedules()},
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/save_schedules",
        vol.Required("schedules"): list,
    })
    @websocket_api.async_response
    async def ws_save_schedules(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "save_schedules_failed",
            lambda c, m: c.save_schedules(m["schedules"]),
            refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/set_soc",
        vol.Required("soc_pct"): vol.Coerce(float),
    })
    @websocket_api.async_response
    async def ws_set_soc(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "set_soc_failed",
            lambda c, m: c.set_manual_soc(float(m["soc_pct"])),
            refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/force_charge",
        vol.Optional("duration_minutes", default=60): vol.Coerce(int),
    })
    @websocket_api.async_response
    async def ws_force_charge(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "force_charge_failed",
            lambda c, m: c.force_charge(int(m.get("duration_minutes", 60))),
            refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/cancel_force_charge"})
    @websocket_api.async_response
    async def ws_cancel_force_charge(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "cancel_force_charge_failed",
            lambda c, _m: c.cancel_force_charge(),
            refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/reset_session"})
    @websocket_api.async_response
    async def ws_reset_session(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "reset_session_failed",
            lambda c, _m: c.reset_session(),
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/recalculate"})
    @websocket_api.async_response
    async def ws_recalculate(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "recalculate_failed",
            lambda c, _m: None,
            refresh=True,
            default_result={"ok": True},
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/skip_schedule_date",
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_skip_schedule_date(hass, connection, msg):
        def _skip(c, m):
            date_str = m.get("date") or ha_dt.now().strftime("%Y-%m-%d")
            c.skip_schedule_for_date(date_str)
            return {"ok": True, "date": date_str}

        await _run_coordinator_command(
            hass, connection, msg, "skip_schedule_date_failed",
            _skip,
            refresh=True,
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/resume_schedule_date",
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_resume_schedule_date(hass, connection, msg):
        def _resume(c, m):
            date_str = m.get("date") or ha_dt.now().strftime("%Y-%m-%d")
            c.resume_schedule_for_date(date_str)
            return {"ok": True, "date": date_str}

        await _run_coordinator_command(
            hass, connection, msg, "resume_schedule_date_failed",
            _resume,
            refresh=True,
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/skip_schedule_occurrence",
        vol.Required("schedule_id"): str,
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_skip_schedule_occurrence(hass, connection, msg):
        def _skip(c, m):
            date_str = m.get("date") or ha_dt.now().strftime("%Y-%m-%d")
            c.skip_schedule_occurrence(m["schedule_id"], date_str)
            return {"ok": True, "schedule_id": m["schedule_id"], "date": date_str}

        await _run_coordinator_command(
            hass, connection, msg, "skip_schedule_occurrence_failed",
            _skip,
            refresh=True,
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/resume_schedule_occurrence",
        vol.Required("schedule_id"): str,
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_resume_schedule_occurrence(hass, connection, msg):
        def _resume(c, m):
            date_str = m.get("date") or ha_dt.now().strftime("%Y-%m-%d")
            c.resume_schedule_occurrence(m["schedule_id"], date_str)
            return {"ok": True, "schedule_id": m["schedule_id"], "date": date_str}

        await _run_coordinator_command(
            hass, connection, msg, "resume_schedule_occurrence_failed",
            _resume,
            refresh=True,
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/set_schedule_occurrence_override",
        vol.Required("schedule_id"): str,
        vol.Required("date"): str,
        vol.Optional("time"): str,
        vol.Optional("target_soc"): vol.Coerce(float),
        vol.Optional("away_start"): str,
        vol.Optional("away_end"): str,
        vol.Optional("departure_at_start"): bool,
    })
    @websocket_api.async_response
    async def ws_set_schedule_occurrence_override(hass, connection, msg):
        def _set(c, m):
            override = {
                "schedule_id": m["schedule_id"],
                "date": m["date"],
            }
            for key in ("time", "target_soc", "away_start", "away_end", "departure_at_start"):
                if key in m:
                    override[key] = m[key]
            c.set_schedule_occurrence_override(override)
            return {"ok": True, "override": override}

        await _run_coordinator_command(
            hass, connection, msg, "set_schedule_occurrence_override_failed",
            _set,
            refresh=True,
        )

    @websocket_api.websocket_command({
        vol.Required("type"): "charging_assistant/clear_schedule_occurrence_override",
        vol.Required("schedule_id"): str,
        vol.Optional("date"): str,
    })
    @websocket_api.async_response
    async def ws_clear_schedule_occurrence_override(hass, connection, msg):
        def _clear(c, m):
            date_str = m.get("date") or ha_dt.now().strftime("%Y-%m-%d")
            c.clear_schedule_occurrence_override(m["schedule_id"], date_str)
            return {"ok": True, "schedule_id": m["schedule_id"], "date": date_str}

        await _run_coordinator_command(
            hass, connection, msg, "clear_schedule_occurrence_override_failed",
            _clear,
            refresh=True,
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_schedule_skips"})
    @websocket_api.async_response
    async def ws_get_schedule_skips(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "get_schedule_skips_failed",
            lambda c, _m: {"skips": c.get_schedule_skips()},
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/get_learned_schedule"})
    @websocket_api.async_response
    async def ws_get_learned_schedule(hass, connection, msg):
        await _run_coordinator_command(
            hass, connection, msg, "get_learned_schedule_failed",
            lambda c, _m: c.get_learned_schedule(),
        )

    @websocket_api.websocket_command({vol.Required("type"): "charging_assistant/train_schedule_model"})
    @websocket_api.async_response
    async def ws_train_schedule_model(hass, connection, msg):
        async def _train(c, _m):
            await c.async_train_presence_model()
            return c.get_learned_schedule()

        await _run_coordinator_command(
            hass, connection, msg, "train_schedule_model_failed",
            _train,
        )

    websocket_api.async_register_command(hass, ws_get_state)
    websocket_api.async_register_command(hass, ws_get_statistics)
    websocket_api.async_register_command(hass, ws_get_month_comparison)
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
    websocket_api.async_register_command(hass, ws_set_schedule_occurrence_override)
    websocket_api.async_register_command(hass, ws_clear_schedule_occurrence_override)
    websocket_api.async_register_command(hass, ws_get_schedule_skips)
    websocket_api.async_register_command(hass, ws_get_learned_schedule)
    websocket_api.async_register_command(hass, ws_train_schedule_model)
    websocket_api.async_register_command(hass, ws_set_soc)
    websocket_api.async_register_command(hass, ws_force_charge)
    websocket_api.async_register_command(hass, ws_cancel_force_charge)
    websocket_api.async_register_command(hass, ws_reset_session)
    websocket_api.async_register_command(hass, ws_recalculate)
