"""Integration tests for all Charging Assistant WebSocket commands."""

from __future__ import annotations

from datetime import datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from custom_components.charging_assistant.const import DOMAIN
from custom_components.charging_assistant.websocket_api import register_websocket_api
from tests.support.ws_helpers import capture_websocket_handlers, ws_connection


@pytest.fixture
def ws_handlers(hass):
    return capture_websocket_handlers(register_websocket_api, hass)


@pytest.fixture
def live_coordinator(hass, entry, coordinator):
    hass.data[DOMAIN] = {entry.entry_id: {"coordinator": coordinator}}
    coordinator.get_panel_state = MagicMock(return_value={"soc": 55.0, "system_enabled": True})
    coordinator.get_statistics = MagicMock(return_value={"periods": {}})
    coordinator.get_month_comparison = MagicMock(return_value={"months": []})
    coordinator.get_config = MagicMock(return_value={"ev_name": "Test EV"})
    coordinator.get_schedules = MagicMock(return_value=[])
    coordinator.get_schedule_skips = MagicMock(return_value=[])
    coordinator.get_learned_schedule = MagicMock(return_value={"status": "collecting"})
    coordinator.set_departure = MagicMock(return_value=None)
    coordinator.set_smart_charging = MagicMock(return_value=None)
    coordinator.update_config = MagicMock(return_value=None)
    coordinator.save_schedules = MagicMock(return_value=None)
    coordinator.set_manual_soc = MagicMock(return_value=None)
    coordinator.force_charge = MagicMock(return_value=None)
    coordinator.cancel_force_charge = MagicMock(return_value=None)
    coordinator.reset_session = MagicMock(return_value=None)
    coordinator.skip_schedule_for_date = MagicMock(return_value=None)
    coordinator.resume_schedule_for_date = MagicMock(return_value=None)
    coordinator.skip_schedule_occurrence = MagicMock(return_value=None)
    coordinator.resume_schedule_occurrence = MagicMock(return_value=None)
    coordinator.set_schedule_occurrence_override = MagicMock(return_value=None)
    coordinator.clear_schedule_occurrence_override = MagicMock(return_value=None)
    coordinator.async_refresh = AsyncMock()
    coordinator.async_train_presence_model = AsyncMock()
    coordinator._entry = entry
    return coordinator


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_get_config(hass, ws_handlers, live_coordinator):
    conn = ws_connection()
    config = {"ev_name": "Test EV", "target_soc": 80}
    live_coordinator.get_config.return_value = config

    await ws_handlers["ws_get_config"](hass, conn, {"id": 22})

    live_coordinator.get_config.assert_called_once()
    conn.send_result.assert_called_once_with(22, config)


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_skip_schedule_date(hass, ws_handlers, live_coordinator):
    conn = ws_connection()

    await ws_handlers["ws_skip_schedule_date"](
        hass, conn, {"id": 23, "date": "2026-07-01"},
    )
    live_coordinator.skip_schedule_for_date.assert_called_once_with("2026-07-01")
    live_coordinator.async_refresh.assert_awaited()
    conn.send_result.assert_called_with(23, {"ok": True, "date": "2026-07-01"})

    live_coordinator.skip_schedule_for_date.reset_mock()
    live_coordinator.async_refresh.reset_mock()

    fixed_now = datetime(2026, 7, 9, 12, 0, 0)
    with patch(
        "custom_components.charging_assistant.websocket_api.ha_dt.now",
        return_value=fixed_now,
    ):
        await ws_handlers["ws_skip_schedule_date"](hass, conn, {"id": 24})

    live_coordinator.skip_schedule_for_date.assert_called_once_with("2026-07-09")
    conn.send_result.assert_called_with(24, {"ok": True, "date": "2026-07-09"})


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_resume_schedule_date(hass, ws_handlers, live_coordinator):
    conn = ws_connection()

    await ws_handlers["ws_resume_schedule_date"](
        hass, conn, {"id": 25, "date": "2026-07-02"},
    )
    live_coordinator.resume_schedule_for_date.assert_called_once_with("2026-07-02")
    live_coordinator.async_refresh.assert_awaited()
    conn.send_result.assert_called_with(25, {"ok": True, "date": "2026-07-02"})

    live_coordinator.resume_schedule_for_date.reset_mock()
    live_coordinator.async_refresh.reset_mock()

    fixed_now = datetime(2026, 7, 9, 15, 30, 0)
    with patch(
        "custom_components.charging_assistant.websocket_api.ha_dt.now",
        return_value=fixed_now,
    ):
        await ws_handlers["ws_resume_schedule_date"](hass, conn, {"id": 26})

    live_coordinator.resume_schedule_for_date.assert_called_once_with("2026-07-09")
    conn.send_result.assert_called_with(26, {"ok": True, "date": "2026-07-09"})


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_get_panel_state(hass, ws_handlers, live_coordinator):
    conn = ws_connection()
    msg = {"id": 1}

    await ws_handlers["ws_get_state"](hass, conn, msg)

    live_coordinator.get_panel_state.assert_called_once()
    conn.send_result.assert_called_once_with(1, {"soc": 55.0, "system_enabled": True})


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_get_statistics_and_month_comparison(hass, ws_handlers, live_coordinator):
    conn = ws_connection()

    await ws_handlers["ws_get_statistics"](hass, conn, {"id": 2})
    conn.send_result.assert_called_with(2, {"periods": {}})

    await ws_handlers["ws_get_month_comparison"](
        hass, conn, {"id": 3, "months": ["2026-06", "2026-07"]},
    )
    live_coordinator.get_month_comparison.assert_called_once_with(["2026-06", "2026-07"])
    conn.send_result.assert_called_with(3, {"months": []})


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_set_departure_and_smart_charging_refresh(hass, ws_handlers, live_coordinator):
    conn = ws_connection()

    scheduled = []

    def _schedule(coro, *args, **kwargs):
        scheduled.append(coro)
        return MagicMock()

    hass.async_create_task = MagicMock(side_effect=_schedule)

    await ws_handlers["ws_set_departure"](
        hass,
        conn,
        {"id": 4, "departure_time": "2024-06-15T14:00:00+00:00", "target_soc": 85},
    )
    live_coordinator.set_departure.assert_called_once_with(
        "2024-06-15T14:00:00+00:00", 85.0,
    )
    conn.send_result.assert_called_with(4, {"ok": True})
    assert live_coordinator.async_refresh.await_count == 0
    assert len(scheduled) == 1
    await scheduled[0]
    live_coordinator.async_refresh.assert_awaited()

    live_coordinator.async_refresh.reset_mock()
    await ws_handlers["ws_set_smart_charging"](hass, conn, {"id": 5, "enabled": False})
    live_coordinator.set_smart_charging.assert_called_once_with(False)
    live_coordinator.async_refresh.assert_awaited()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_update_config_persists_and_refreshes(hass, ws_handlers, live_coordinator, entry):
    conn = ws_connection()
    hass.config_entries.async_update_entry = MagicMock()

    await ws_handlers["ws_update_config"](
        hass,
        conn,
        {"id": 6, "target_soc": 90, "price_entity": "sensor.spot"},
    )

    live_coordinator.update_config.assert_called_once()
    updates = live_coordinator.update_config.call_args.args[0]
    assert updates["target_soc"] == 90
    assert updates["price_entity"] == "sensor.spot"
    hass.config_entries.async_update_entry.assert_called_once()
    live_coordinator.async_refresh.assert_awaited()
    conn.send_result.assert_called_with(6, {"ok": True})


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_update_config_maps_legacy_car_link_fields(hass, ws_handlers, live_coordinator, entry):
    conn = ws_connection()
    hass.config_entries.async_update_entry = MagicMock()

    await ws_handlers["ws_update_config"](
        hass,
        conn,
        {"id": 7, "car_link_source": "binary_sensor.tesla_link"},
    )

    updates = live_coordinator.update_config.call_args.args[0]
    assert updates["car_telemetry_link_sensor"] == "binary_sensor.tesla_link"


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_schedule_commands(hass, ws_handlers, live_coordinator):
    conn = ws_connection()
    schedules = [{"id": "sched-1"}]

    await ws_handlers["ws_get_schedules"](hass, conn, {"id": 8})
    conn.send_result.assert_called_with(8, {"schedules": []})

    await ws_handlers["ws_save_schedules"](hass, conn, {"id": 9, "schedules": schedules})
    live_coordinator.save_schedules.assert_called_once_with(schedules)
    conn.send_result.assert_called_with(9, {"ok": True})

    await ws_handlers["ws_skip_schedule_occurrence"](
        hass, conn, {"id": 10, "schedule_id": "sched-1", "date": "2026-06-29"},
    )
    live_coordinator.skip_schedule_occurrence.assert_called_once_with("sched-1", "2026-06-29")

    await ws_handlers["ws_resume_schedule_occurrence"](
        hass, conn, {"id": 11, "schedule_id": "sched-1", "date": "2026-06-29"},
    )
    live_coordinator.resume_schedule_occurrence.assert_called_once_with("sched-1", "2026-06-29")

    await ws_handlers["ws_set_schedule_occurrence_override"](
        hass,
        conn,
        {
            "id": 20,
            "schedule_id": "sched-1",
            "date": "2026-06-29",
            "time": "08:30",
        },
    )
    live_coordinator.set_schedule_occurrence_override.assert_called_once_with({
        "schedule_id": "sched-1",
        "date": "2026-06-29",
        "time": "08:30",
    })

    await ws_handlers["ws_clear_schedule_occurrence_override"](
        hass, conn, {"id": 21, "schedule_id": "sched-1", "date": "2026-06-29"},
    )
    live_coordinator.clear_schedule_occurrence_override.assert_called_once_with(
        "sched-1", "2026-06-29",
    )

    await ws_handlers["ws_get_schedule_skips"](hass, conn, {"id": 12})
    conn.send_result.assert_called_with(12, {"skips": []})


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_charging_control_commands(hass, ws_handlers, live_coordinator):
    conn = ws_connection()

    await ws_handlers["ws_set_soc"](hass, conn, {"id": 13, "soc_pct": 72})
    live_coordinator.set_manual_soc.assert_called_once_with(72.0)

    await ws_handlers["ws_force_charge"](hass, conn, {"id": 14, "duration_minutes": 45})
    live_coordinator.force_charge.assert_called_once_with(45)

    await ws_handlers["ws_cancel_force_charge"](hass, conn, {"id": 15})
    live_coordinator.cancel_force_charge.assert_called_once()

    await ws_handlers["ws_reset_session"](hass, conn, {"id": 16})
    live_coordinator.reset_session.assert_called_once()

    await ws_handlers["ws_recalculate"](hass, conn, {"id": 17})
    live_coordinator.async_refresh.assert_awaited()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_learned_schedule_training(hass, ws_handlers, live_coordinator):
    conn = ws_connection()

    await ws_handlers["ws_get_learned_schedule"](hass, conn, {"id": 18})
    conn.send_result.assert_called_with(18, {"status": "collecting"})

    await ws_handlers["ws_train_schedule_model"](hass, conn, {"id": 19})
    live_coordinator.async_train_presence_model.assert_awaited_once()
    conn.send_result.assert_called_with(19, {"status": "collecting"})


@pytest.mark.integration
@pytest.mark.asyncio
async def test_ws_command_surfaces_coordinator_errors(hass, ws_handlers, live_coordinator):
    conn = ws_connection()
    live_coordinator.get_panel_state.side_effect = RuntimeError("coordinator unavailable")

    await ws_handlers["ws_get_state"](hass, conn, {"id": 99})

    conn.send_error.assert_called_once_with(99, "state_fetch_failed", "coordinator unavailable")
    conn.send_result.assert_not_called()


@pytest.mark.integration
def test_register_websocket_api_registers_all_commands(hass):
    with patch(
        "custom_components.charging_assistant.websocket_api.websocket_api.async_register_command",
    ) as register:
        register_websocket_api(hass)

    assert register.call_count == 23
