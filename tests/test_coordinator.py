"""Unit tests for ChargingAssistantCoordinator unplugged planning behaviour."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from custom_components.charging_assistant import schedule_engine
from custom_components.charging_assistant.time_utils import floor_to_grid
from tests.support.coordinator_fixtures import (
    HORIZON,
    MOCK_POWER,
    MOCK_PRICES,
    MOCK_SOC,
    NOW,
    ChargingAssistantCoordinator,
    _make_entry,
    _make_hass,
    _make_solution,
    _make_state,
    const,
    coordinator_mod,
)

ATTR_CAR_CONNECTED = const.ATTR_CAR_CONNECTED
ATTR_OPTIMAL_POWER = const.ATTR_OPTIMAL_POWER
ATTR_SESSION_COST = const.ATTR_SESSION_COST
ATTR_SESSION_ENERGY = const.ATTR_SESSION_ENERGY
CONF_CAR_CONNECTED_SENSOR = const.CONF_CAR_CONNECTED_SENSOR
CONF_HORIZON = const.CONF_HORIZON
CONF_PRICE_ENTITY = const.CONF_PRICE_ENTITY
CONF_SCHEDULE_AWAY_END = const.CONF_SCHEDULE_AWAY_END
CONF_SCHEDULE_AWAY_START = const.CONF_SCHEDULE_AWAY_START
CONF_SCHEDULE_DAYS = const.CONF_SCHEDULE_DAYS
CONF_SCHEDULE_ENABLED = const.CONF_SCHEDULE_ENABLED
CONF_SCHEDULE_ID = const.CONF_SCHEDULE_ID
CONF_SCHEDULE_RECURRING = const.CONF_SCHEDULE_RECURRING
CONF_SCHEDULE_TARGET_SOC = const.CONF_SCHEDULE_TARGET_SOC
CONF_SCHEDULE_TIME = const.CONF_SCHEDULE_TIME
CONF_SCHEDULE_TYPE = const.CONF_SCHEDULE_TYPE
CONF_SMART_CHARGING_ENABLED = const.CONF_SMART_CHARGING_ENABLED
CONF_SOC_SENSOR = const.CONF_SOC_SENSOR
CONF_UPDATE_INTERVAL = const.CONF_UPDATE_INTERVAL
DEFAULT_UPDATE_INTERVAL = const.DEFAULT_UPDATE_INTERVAL
SCHEDULE_TYPE_AWAY = const.SCHEDULE_TYPE_AWAY
SCHEDULE_TYPE_DEPARTURE = const.SCHEDULE_TYPE_DEPARTURE

pytestmark = pytest.mark.integration


@pytest.fixture
def mock_build_price_forecast():
    with patch(
        "custom_components.charging_assistant.coordinator.build_price_forecast",
        return_value=list(MOCK_PRICES),
    ) as mocked:
        yield mocked


@pytest.fixture
def mock_controller_solve():
    with patch(
        "custom_components.charging_assistant.coordinator.EVChargingController"
    ) as controller_cls:
        controller = MagicMock()
        controller.solve.return_value = _make_solution()
        controller_cls.return_value = controller
        yield controller


def _make_coordinator(
    hass: MagicMock,
    entry: MagicMock,
    controller: MagicMock,
) -> ChargingAssistantCoordinator:
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator.hass = hass
    coordinator.data = None
    coordinator._controller = controller
    coordinator._session_energy_kwh = 5.5
    coordinator._session_cost = 1.25
    return coordinator


@pytest.mark.asyncio
async def test_mpc_runs_when_unplugged_with_smart_charging(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """MPC populates forecasts while unplugged; applied power stays at zero."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()
    coordinator.data = data

    mock_build_price_forecast.assert_called_once()
    mock_controller_solve.solve.assert_called_once()
    solve_kwargs = mock_controller_solve.solve.call_args.kwargs
    assert solve_kwargs["availability"] == [True] * HORIZON
    assert solve_kwargs["prices"] == MOCK_PRICES

    assert data["power_forecast"] == MOCK_POWER
    assert data["price_forecast"] == MOCK_PRICES
    assert data["soc_forecast"] == MOCK_SOC
    assert data[ATTR_OPTIMAL_POWER] == 0.0
    assert data[ATTR_CAR_CONNECTED] is False

    panel = coordinator.get_panel_state()
    assert panel["plugged_in"] is False
    assert panel["car_reachable"] is True
    assert panel["price_now"] == MOCK_PRICES[0]
    assert panel["power_forecast"] == MOCK_POWER
    assert panel["price_forecast"] == MOCK_PRICES
    assert "today_savings" in panel
    assert panel["today_savings"] is None or panel["today_savings"] >= 0


@pytest.mark.asyncio
async def test_applied_power_from_solution_when_plugged_in(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Applied optimal power follows MPC when the car is plugged in."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()

    assert data[ATTR_OPTIMAL_POWER] == MOCK_POWER[0]
    assert data[ATTR_CAR_CONNECTED] is True
    assert coordinator.get_panel_state()["plugged_in"] is True


@pytest.mark.asyncio
async def test_session_counters_not_reset_on_unplug(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Session energy and cost are preserved when the car disconnects."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()

    assert data[ATTR_SESSION_ENERGY] == 5.5
    assert data[ATTR_SESSION_COST] == 1.25


@pytest.mark.asyncio
async def test_price_forecast_without_smart_charging(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Price forecast is built even when smart charging is disabled."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry(smart_charging=False)
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()

    mock_build_price_forecast.assert_called_once()
    mock_controller_solve.solve.assert_not_called()
    assert data["price_forecast"] == MOCK_PRICES
    assert data[ATTR_OPTIMAL_POWER] == 0.0


@pytest.mark.asyncio
async def test_panel_state_reads_live_soc_when_data_stale(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """get_panel_state returns fresh SoC even when coordinator.data is outdated."""
    hass = _make_hass(car_connected=False, soc="55")
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()
    coordinator.data = data

    # Sensor updates but coordinator has not refreshed yet
    hass.states.get.side_effect = lambda entity_id: {
        "binary_sensor.car_plugged_in": _make_state("binary_sensor.car_plugged_in", "off"),
        "sensor.ev_soc": _make_state("sensor.ev_soc", "72"),
        "sensor.electricity_price": _make_state("sensor.electricity_price", "0.12"),
    }.get(entity_id)

    panel = coordinator.get_panel_state()
    assert panel["soc"] == 72.0
    assert panel["plugged_in"] is False


@pytest.mark.asyncio
async def test_panel_state_smart_charging_reflects_live_flag(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """get_panel_state uses live smart-charging flag, not stale coordinator.data."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()
    coordinator.data = data
    assert coordinator.get_panel_state()["system_enabled"] is True

    coordinator.set_smart_charging(False)
    assert coordinator.get_panel_state()["system_enabled"] is False


@pytest.mark.asyncio
async def test_soc_forecast_converted_to_percent_in_panel(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """MPC soc_trajectory fractions are exposed as percent and anchored at live SoC."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()
    coordinator.data = data

    panel = coordinator.get_panel_state()
    assert panel["soc_forecast"][0] == pytest.approx(55.0)
    assert panel["soc_forecast"][-1] == pytest.approx(79.0)


@pytest.mark.asyncio
async def test_panel_state_anchors_stale_soc_forecast_to_live_sensor(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Stale MPC trajectory is shifted to match live SoC between coordinator cycles."""
    hass = _make_hass(car_connected=True, soc="72")
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()
    coordinator.data = data

    # Sensor moved but coordinator has not re-solved yet.
    hass.states.get.side_effect = lambda entity_id: {
        "binary_sensor.car_plugged_in": _make_state("binary_sensor.car_plugged_in", "on"),
        "sensor.ev_soc": _make_state("sensor.ev_soc", "72"),
        "sensor.electricity_price": _make_state("sensor.electricity_price", "0.12"),
    }.get(entity_id)

    panel = coordinator.get_panel_state()
    assert panel["soc"] == 72.0
    assert panel["soc_forecast"][0] == pytest.approx(72.0)
    assert len(panel["history"]) >= 1
    assert panel["history"][-1]["soc"] == pytest.approx(72.0)


@pytest.mark.asyncio
async def test_coordinator_seeds_soc_from_sensor_on_init(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Coordinator should not keep the 50 % placeholder when a SoC sensor is available."""
    hass = _make_hass(car_connected=True, soc="68")
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    assert coordinator._current_soc_pct == pytest.approx(68.0)


@pytest.mark.asyncio
async def test_load_persisted_state_continues_from_last_reading_when_sensor_unavailable(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """On HA restart the SoC sensor may not be ready yet at coordinator construction.

    In that case, restoring persisted history should also restore the last known
    SoC so the first post-restart history point continues the trend instead of
    logging the 50 % placeholder.
    """
    hass = _make_hass(car_connected=False, soc="unavailable")
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    assert coordinator._current_soc_pct == 50.0

    coordinator._history_store._store.async_load = AsyncMock(
        return_value={
            "history": [
                {"t": "2024-06-15T07:00:00+00:00", "soc": 61.0, "power": 0.0, "car_connected": False},
            ]
        }
    )
    await coordinator.async_load_persisted_state()

    assert coordinator._current_soc_pct == pytest.approx(61.0)


@pytest.mark.asyncio
async def test_load_persisted_state_keeps_sensor_reading_when_sensor_available(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """When the SoC sensor is already available at startup, persisted history
    should not override the live sensor reading."""
    hass = _make_hass(car_connected=False, soc="68")
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    coordinator._history_store._store.async_load = AsyncMock(
        return_value={
            "history": [
                {"t": "2024-06-15T07:00:00+00:00", "soc": 61.0, "power": 0.0, "car_connected": False},
            ]
        }
    )
    await coordinator.async_load_persisted_state()

    assert coordinator._current_soc_pct == pytest.approx(68.0)


@pytest.mark.asyncio
async def test_price_entity_listener_registered_on_setup(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Price entity state changes should register a listener at setup."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    with patch(
        "custom_components.charging_assistant.coordinator.async_track_state_change_event",
    ) as track_price, patch(
        "custom_components.charging_assistant.presence_orchestrator.async_track_state_change_event",
    ) as track_presence:
        await coordinator.async_setup_listeners()
        # Price entity, car-link input, and plug-sensor listeners in coordinator.
        assert track_price.call_count == 3
        assert track_presence.call_count == 1
        price_tracked = [call[0][1] for call in track_price.call_args_list]
        presence_tracked = [call[0][1] for call in track_presence.call_args_list]
        assert ["sensor.electricity_price"] in price_tracked
        assert ["sensor.ev_soc"] in price_tracked
        assert ["binary_sensor.car_plugged_in"] in price_tracked
        assert ["binary_sensor.car_plugged_in"] in presence_tracked


@pytest.mark.asyncio
async def test_price_listener_triggers_refresh_when_entity_becomes_available(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Listener should refresh when the price entity leaves unavailable."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator.async_refresh = AsyncMock()

    callback_holder = {}

    def _capture_callback(_hass, entities, callback):
        if entities == ["sensor.electricity_price"]:
            callback_holder["fn"] = callback
        return MagicMock()

    with patch(
        "custom_components.charging_assistant.coordinator.async_track_state_change_event",
        side_effect=_capture_callback,
    ):
        await coordinator.async_setup_listeners()

    new_state = SimpleNamespace(state="0.15", attributes={})
    event = SimpleNamespace(data={"new_state": new_state})
    callback_holder["fn"](event)
    hass.async_create_task.assert_called_once()


@pytest.mark.asyncio
async def test_car_connected_listener_triggers_refresh_on_plug_in(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Plug-in should trigger an immediate coordinator refresh."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator.async_refresh = AsyncMock()

    callback_holder = {}

    def _capture_callback(_hass, entities, callback):
        if entities == ["binary_sensor.car_plugged_in"]:
            callback_holder["fn"] = callback
        return MagicMock()

    with patch(
        "custom_components.charging_assistant.coordinator.async_track_state_change_event",
        side_effect=_capture_callback,
    ):
        await coordinator.async_setup_listeners()

    new_state = SimpleNamespace(state="on", attributes={})
    event = SimpleNamespace(data={"new_state": new_state})
    callback_holder["fn"](event)
    hass.async_create_task.assert_called_once()


@pytest.mark.asyncio
async def test_car_connected_listener_stops_charger_on_unplug(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Unplug should stop the charger immediately without waiting for the next grid tick."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._charger_entity = "switch.ev_charger"
    coordinator._entities.charger_entity = "switch.ev_charger"
    coordinator._car_connected = True

    callback_holder = {}

    def _capture_callback(_hass, entities, callback):
        if entities == ["binary_sensor.car_plugged_in"]:
            callback_holder["fn"] = callback
        return MagicMock()

    with patch(
        "custom_components.charging_assistant.coordinator.async_track_state_change_event",
        side_effect=_capture_callback,
    ):
        await coordinator.async_setup_listeners()

    new_state = SimpleNamespace(state="off", attributes={})
    event = SimpleNamespace(data={"new_state": new_state})
    # Capture the scheduled coroutine instead of closing it (make_hass default)
    # so the unplug handler can be driven to completion.
    hass.async_create_task = MagicMock()
    callback_holder["fn"](event)
    hass.async_create_task.assert_called_once()
    await hass.async_create_task.call_args[0][0]

    assert coordinator._car_connected is False
    hass.services.async_call.assert_awaited_with(
        "switch", "turn_off", {"entity_id": "switch.ev_charger"}
    )


@pytest.mark.asyncio
async def test_unplugged_update_stops_charger(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Coordinator tick while unplugged must explicitly turn the charger off."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._charger_entity = "switch.ev_charger"
    coordinator._entities.charger_entity = "switch.ev_charger"

    await coordinator._async_update_data()

    hass.services.async_call.assert_awaited_with(
        "switch", "turn_off", {"entity_id": "switch.ev_charger"}
    )


@pytest.mark.asyncio
async def test_switch_charger_snaps_fractional_mpc_to_max_power(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Switch chargers cannot regulate kW — any positive MPC step becomes max power."""
    fractional = [0.03 if i == 0 else 0.0 for i in range(HORIZON)]
    mock_controller_solve.solve.return_value = _make_solution(power=fractional)

    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._charger_entity = "switch.ev_charger"
    coordinator._entities.charger_entity = "switch.ev_charger"
    coordinator._max_charge_power = 11.0
    coordinator._entities.max_charge_power = 11.0

    data = await coordinator._async_update_data()

    assert data[ATTR_OPTIMAL_POWER] == 11.0
    hass.services.async_call.assert_awaited_with(
        "switch", "turn_on", {"entity_id": "switch.ev_charger"}
    )
    assert data["power_forecast"][0] == 11.0


@pytest.mark.asyncio
async def test_update_interval_change_rebuilds_battery_and_reschedules(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Changing update_interval must rebuild the battery model and reschedule polling."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    old_dt = coordinator._battery.dt
    old_interval = coordinator.update_interval

    coordinator.update_config({"update_interval": 900})

    assert coordinator._update_interval_s == 900
    assert coordinator._battery.dt == 900.0
    assert coordinator._battery.dt != old_dt
    assert coordinator.update_interval != old_interval
    assert coordinator.update_interval.total_seconds() == 900


@pytest.mark.asyncio
async def test_price_retry_refreshes_when_entity_available(
    mock_controller_solve,
):
    """Startup retry should refresh when the price entity is available but forecast is empty."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._price_forecast = []
    async def fake_refresh():
        coordinator._price_forecast = list(MOCK_PRICES)

    coordinator.async_refresh = AsyncMock(side_effect=fake_refresh)

    with patch("custom_components.charging_assistant.coordinator.asyncio.sleep", new=AsyncMock()):
        await coordinator.async_schedule_price_retry()

    assert coordinator.async_refresh.call_count >= 1


@pytest.mark.asyncio
async def test_skip_date_disables_away_window(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Skipping a calendar day removes away-window constraints for that day."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._schedules = [{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [0],
        CONF_SCHEDULE_AWAY_START: "08:00",
        CONF_SCHEDULE_AWAY_END: "16:00",
    }]
    coordinator._schedule_skip_dates = ["2026-06-29"]
    coordinator._update_interval_s = 3600

    now = datetime(2026, 6, 29, 10, 0, 0)  # Monday, skipped
    config = coordinator._schedule_engine_config()
    assert schedule_engine.is_charging_allowed_at(config, now, now) is True


def test_resolve_next_departure_skips_disabled_date():
    """Recurring departure resolution must skip dates in schedule_skip_dates."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._schedules = [{
        CONF_SCHEDULE_ID: "dep-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_RECURRING: True,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [0, 1, 2, 3, 4],
        CONF_SCHEDULE_TIME: "07:00",
        CONF_SCHEDULE_TARGET_SOC: 80,
    }]
    coordinator._schedule_skip_dates = ["2026-06-29"]

    now = datetime(2026, 6, 29, 6, 0, 0)  # Monday skipped → next Tue
    config = coordinator._schedule_engine_config()
    dep, _ = schedule_engine.resolve_next_departure(config, now, coordinator._departure_time)
    assert dep is not None
    assert dep.weekday() == 1
    assert dep.day == 30


def test_departure_constraint_wrapper_delegates_to_schedule_engine():
    """_compute_departure_constraints forwards engine results from live coordinator state.

    The behavioural semantics (multi-schedule resolution, constraint mapping)
    are covered in test_schedule_engine.py; this only pins the delegation.
    """
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {CONF_HORIZON: 48, CONF_UPDATE_INTERVAL: 3600}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._update_interval_s = 3600
    coordinator._horizon = 48
    coordinator._schedules = [
        {
            CONF_SCHEDULE_ID: "dep-a",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_ENABLED: True,
            CONF_SCHEDULE_DAYS: list(range(7)),
            CONF_SCHEDULE_TIME: "07:00",
            CONF_SCHEDULE_TARGET_SOC: 80,
        },
    ]
    now = datetime(2026, 6, 29, 6, 0, 0)

    config = coordinator._schedule_engine_config()
    assert coordinator._compute_departure_constraints(now) == (
        schedule_engine.compute_departure_constraints(config, now, None, None)[0]
    )


def test_stale_manual_departure_cleared_via_constraint_resolution():
    """A manual departure already in the past is cleared and persisted."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._departure_time = datetime(2026, 6, 28, 7, 0, 0)

    now = datetime(2026, 6, 29, 6, 0, 0)
    coordinator._compute_departure_constraints(now)
    assert coordinator._departure_time is None


def test_car_connected_state_flows_into_away_availability():
    """Live car-connected state reaches the engine: a connected car may finish
    charging during an away window, an unplugged one stays blocked."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._schedules = [{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: list(range(7)),
        CONF_SCHEDULE_AWAY_START: "08:00",
        CONF_SCHEDULE_AWAY_END: "16:00",
    }]
    now = datetime(2026, 6, 29, 10, 0, 0)
    dt_later = datetime(2026, 6, 29, 12, 0, 0)

    coordinator._car_connected = True
    config = coordinator._schedule_engine_config()
    assert schedule_engine.is_charging_allowed_at(config, dt_later, now) is True
    coordinator._car_connected = False
    config = coordinator._schedule_engine_config()
    assert schedule_engine.is_charging_allowed_at(config, dt_later, now) is False


@pytest.mark.asyncio
async def test_home_during_away_current_slot_available_mid_interval(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Plugged in during a scheduled away window: the current (partial) grid
    slot must be available so the charger can actually start (SWD-433)."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._schedules = [{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: list(range(7)),
        CONF_SCHEDULE_AWAY_START: "08:00",
        CONF_SCHEDULE_AWAY_END: "16:00",
    }]
    coordinator._update_interval_s = 1800
    now = datetime(2026, 6, 29, 13, 7, 0, tzinfo=timezone.utc)
    grid_start = datetime(2026, 6, 29, 13, 0, 0, tzinfo=timezone.utc)

    with patch(
        "custom_components.charging_assistant.coordinator.ha_dt.now",
        return_value=now,
    ):
        await coordinator._async_update_data()

    avail = mock_controller_solve.solve.call_args.kwargs["availability"]
    assert avail[0] is True
    assert coordinator._compute_availability(now, grid_start)[0] is True


def test_per_schedule_skip_on_away():
    """Per-schedule skip removes away blocking for that schedule only."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._schedules = [{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [0],
        CONF_SCHEDULE_AWAY_START: "08:00",
        CONF_SCHEDULE_AWAY_END: "16:00",
    }]
    coordinator._schedule_skips = [{"schedule_id": "away-1", "date": "2026-06-29"}]
    now = datetime(2026, 6, 29, 10, 0, 0)
    config = coordinator._schedule_engine_config()
    assert schedule_engine.is_charging_allowed_at(config, now, now) is True


def test_save_typed_schedules_round_trip_through_validate():
    """save_schedules normalizes typed departure/away rows via validate_schedule."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._persist_entry_state = MagicMock()

    raw_dep = {
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_RECURRING: True,
        CONF_SCHEDULE_DAYS: [0, 1, 2, 3, 4],
        CONF_SCHEDULE_TIME: "07:30",
        CONF_SCHEDULE_TARGET_SOC: 85,
    }
    raw_away = {
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_DAYS: [0, 1, 2, 3, 4],
        CONF_SCHEDULE_AWAY_START: "09:00",
        CONF_SCHEDULE_AWAY_END: "17:00",
    }
    coordinator.save_schedules([raw_dep, raw_away])

    saved = coordinator.get_schedules()
    assert len(saved) == 2
    dep = next(s for s in saved if s[CONF_SCHEDULE_TYPE] == SCHEDULE_TYPE_DEPARTURE)
    away = next(s for s in saved if s[CONF_SCHEDULE_TYPE] == SCHEDULE_TYPE_AWAY)
    assert CONF_SCHEDULE_ID in dep
    assert dep[CONF_SCHEDULE_TIME] == "07:30"
    assert CONF_SCHEDULE_TARGET_SOC not in dep
    assert away[CONF_SCHEDULE_AWAY_START] == "09:00"
    assert away[CONF_SCHEDULE_AWAY_END] == "17:00"
    coordinator._persist_entry_state.assert_called_once()


# ---------------------------------------------------------------------------
# Fixed-grid alignment (steps snap to 00:00/00:15/00:30/... regardless of
# when the update actually runs, e.g. right after an off-grid restart).
# ---------------------------------------------------------------------------

def test_floor_to_grid_snaps_down_to_interval_boundary():
    off_grid = datetime(2024, 6, 15, 8, 7, 0, tzinfo=timezone.utc)
    assert floor_to_grid(off_grid, 1800) == datetime(
        2024, 6, 15, 8, 0, 0, tzinfo=timezone.utc
    )

    quarter_hour = datetime(2024, 6, 15, 8, 22, 0, tzinfo=timezone.utc)
    assert floor_to_grid(quarter_hour, 900) == datetime(
        2024, 6, 15, 8, 15, 0, tzinfo=timezone.utc
    )

    # Already on-grid timestamps are returned unchanged.
    assert floor_to_grid(NOW, 1800) == NOW


def test_compute_departure_constraints_uses_grid_start_not_raw_now():
    """Step index must be measured from the fixed grid boundary, not `now`,
    so a departure lands in the same slot regardless of exactly when within
    the current interval the solve happens to run."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {CONF_HORIZON: 24, CONF_UPDATE_INTERVAL: 900}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._update_interval_s = 900
    coordinator._horizon = 24
    coordinator._departure_time = datetime(2026, 6, 29, 8, 0, 0)
    coordinator._target_soc_pct = 80.0

    grid_start = datetime(2026, 6, 29, 7, 0, 0)
    off_grid_now = datetime(2026, 6, 29, 7, 7, 0)  # 7 min into the 07:00 slot

    constraints = coordinator._compute_departure_constraints(off_grid_now, grid_start)
    # Departure is exactly one hour after the grid boundary -> step 4 (4*15min).
    assert constraints == [
        (4, pytest.approx(0.80)),
        (24, pytest.approx(0.80)),
    ]

    # Without the grid anchor, the raw `now` offset shifts the departure
    # into the wrong slot — this is the bug the grid anchor fixes.
    raw_constraints = coordinator._compute_departure_constraints(off_grid_now)
    assert raw_constraints != constraints


def test_compute_availability_uses_grid_start_for_step_timestamps():
    """Availability step timestamps must be grid-anchored, not `now`-anchored."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {CONF_HORIZON: 8, CONF_UPDATE_INTERVAL: 900}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._update_interval_s = 900
    coordinator._horizon = 8
    coordinator._schedules = [{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: list(range(7)),
        CONF_SCHEDULE_AWAY_START: "07:30",
        CONF_SCHEDULE_AWAY_END: "07:45",
    }]

    grid_start = datetime(2026, 6, 29, 7, 0, 0)  # Monday
    off_grid_now = datetime(2026, 6, 29, 7, 7, 0)

    avail = coordinator._compute_availability(off_grid_now, grid_start)
    # Step 2 == grid_start + 30min == 07:30, the start of the away window.
    assert avail[2] is False
    assert avail[1] is True
    assert avail[3] is True


@pytest.mark.asyncio
async def test_off_grid_restart_anchors_schedule_to_grid_and_reschedules(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """A restart mid-interval must still anchor the price forecast and MPC
    horizon to the fixed grid, solve a partial first step for the remaining
    time in the current slot, and re-align the next update to the boundary.
    """
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    off_grid_now = datetime(2024, 6, 15, 8, 7, 0, tzinfo=timezone.utc)
    expected_grid_start = datetime(2024, 6, 15, 8, 0, 0, tzinfo=timezone.utc)
    expected_first_step = 1800.0 - 7 * 60.0  # 420s elapsed -> 1380s remain

    with patch.object(coordinator_mod.ha_dt, "now", return_value=off_grid_now):
        data = await coordinator._async_update_data()

    price_kwargs = mock_build_price_forecast.call_args.kwargs
    assert price_kwargs["now"] == expected_grid_start

    solve_kwargs = mock_controller_solve.solve.call_args.kwargs
    assert solve_kwargs["first_step_seconds"] == pytest.approx(expected_first_step)

    assert data["plan_start"] == expected_grid_start.isoformat()
    assert coordinator.update_interval == timedelta(seconds=expected_first_step)


@pytest.mark.asyncio
async def test_on_grid_update_uses_full_interval(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """When the update already lands exactly on a grid boundary, behaviour
    is unchanged: a full-length first step and a plan_start equal to now."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()

    solve_kwargs = mock_controller_solve.solve.call_args.kwargs
    assert solve_kwargs["first_step_seconds"] == pytest.approx(1800.0)
    assert data["plan_start"] == NOW.isoformat()
    assert coordinator.update_interval == timedelta(seconds=1800)


# ---------------------------------------------------------------------------
# Configuration wiring (panel Configuration page)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_charger_type_caps_effective_max_charge_power(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """The battery model must never exceed the wallbox circuit rating."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    # 16 A three-phase caps at 11 kW even when a higher max power is configured.
    coordinator.update_config({"max_charge_power": 22.0, "charger_type": "ac_16a"})
    assert coordinator._charger_type == "ac_16a"
    assert coordinator._battery.max_charge_power_kw == pytest.approx(11.0)
    assert coordinator.get_panel_state()["max_charge_power_kw"] == pytest.approx(11.0)
    # The configured (uncapped) value is still what the config page edits.
    assert coordinator.get_config()["max_charge_power"] == pytest.approx(22.0)

    # Switching to 32 A lifts the cap without touching max_charge_power.
    coordinator.update_config({"charger_type": "ac_32a"})
    assert coordinator._charger_type == "ac_32a"
    assert coordinator._battery.max_charge_power_kw == pytest.approx(22.0)
    assert coordinator.get_panel_state()["max_charge_power_kw"] == pytest.approx(22.0)


@pytest.mark.asyncio
async def test_legacy_charger_type_maps_onto_16a_32a(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Stored 1-phase / 3-phase / DC values must still load as 16 A or 32 A."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    coordinator.update_config({"max_charge_power": 7.4, "charger_type": "ac_1ph"})
    assert coordinator._charger_type == "ac_16a"
    assert coordinator._battery.max_charge_power_kw == pytest.approx(7.4)

    coordinator.update_config({"max_charge_power": 11.0, "charger_type": "ac_3ph"})
    assert coordinator._charger_type == "ac_16a"
    assert coordinator._battery.max_charge_power_kw == pytest.approx(11.0)

    coordinator.update_config({"max_charge_power": 22.0, "charger_type": "ac_3ph"})
    assert coordinator._charger_type == "ac_32a"
    assert coordinator._battery.max_charge_power_kw == pytest.approx(22.0)

    coordinator.update_config({"max_charge_power": 50.0, "charger_type": "dc"})
    assert coordinator._charger_type == "ac_32a"
    assert coordinator._battery.max_charge_power_kw == pytest.approx(22.0)


@pytest.mark.asyncio
async def test_panel_state_exposes_plot_windows(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Plot window settings must reach the panel so charts can apply them."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    coordinator.update_config({"plot_history_hours": 8, "plot_forecast_hours": 36})

    state = coordinator.get_panel_state()
    assert state["plot_history_hours"] == pytest.approx(8.0)
    assert state["plot_forecast_hours"] == pytest.approx(36.0)


@pytest.mark.asyncio
async def test_update_config_clears_entities_with_empty_string(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Removing an entity chip on the config page sends '' — that must unset it."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._charger_entity = "switch.charger"
    assert coordinator.advisory_mode is False

    coordinator.update_config({"charger_entity": "", "price_entity": ""})

    assert coordinator._charger_entity == ""
    assert coordinator.advisory_mode is True
    assert coordinator._price_entity == ""
    state = coordinator.get_panel_state()
    assert state["has_charger_entity"] is False
    assert state["has_price_entity"] is False


@pytest.mark.asyncio
async def test_mpc_solve_exception_zeroes_applied_power(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """A solver crash must degrade to zero power, not break the refresh."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    mock_controller_solve.solve.side_effect = RuntimeError("solver exploded")

    data = await coordinator._async_update_data()

    assert data[ATTR_OPTIMAL_POWER] == 0.0
    assert data[ATTR_CAR_CONNECTED] is True


@pytest.mark.asyncio
async def test_force_charge_window_applies_max_power(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """An active force-charge window bypasses the MPC and applies max power."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._force_charge_until = NOW + timedelta(hours=1)

    data = await coordinator._async_update_data()

    assert data[ATTR_OPTIMAL_POWER] == coordinator._max_charge_power
    mock_controller_solve.solve.assert_not_called()


@pytest.mark.asyncio
async def test_expired_force_charge_window_falls_back_to_mpc(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """A force-charge window in the past has no effect on planning."""
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._force_charge_until = NOW - timedelta(minutes=1)

    data = await coordinator._async_update_data()

    assert data[ATTR_OPTIMAL_POWER] == MOCK_POWER[0]
    mock_controller_solve.solve.assert_called_once()


@pytest.mark.asyncio
async def test_dumb_mode_charges_at_max_below_target(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Smart charging off + connected + SoC below target => max power."""
    hass = _make_hass(car_connected=True, soc="55")
    entry = _make_entry(smart_charging=False)
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()

    assert data[ATTR_OPTIMAL_POWER] == coordinator._max_charge_power
    mock_controller_solve.solve.assert_not_called()


@pytest.mark.asyncio
async def test_dumb_mode_stops_at_target(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Smart charging off + connected + SoC at target => no charging."""
    hass = _make_hass(car_connected=True, soc="80")
    entry = _make_entry(smart_charging=False)
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator._target_soc_pct = 80.0

    data = await coordinator._async_update_data()

    assert data[ATTR_OPTIMAL_POWER] == 0.0
    mock_controller_solve.solve.assert_not_called()


@pytest.mark.asyncio
async def test_no_price_entity_surfaces_no_price_data_status(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """Smart charging without a price source must surface no_price_data."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry(price_entity="")
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    data = await coordinator._async_update_data()

    assert data[const.ATTR_OCP_STATUS] == "no_price_data"
