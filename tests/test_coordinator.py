"""Unit tests for ChargingAssistantCoordinator unplugged planning behaviour."""

from __future__ import annotations

import importlib.util
import os
import sys
import types
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

ROOT = Path(__file__).resolve().parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"
NOW = datetime(2024, 6, 15, 8, 0, 0, tzinfo=timezone.utc)


class _DataUpdateCoordinator:
    def __init__(self, hass, logger, name, update_interval):
        self.hass = hass
        self.data = None
        self.update_interval = update_interval


class _MockStore:
  """Minimal Store stand-in for isolated coordinator tests."""

  def __init__(self, hass, version, key):
      self.hass = hass
      self.version = version
      self.key = key
      self.async_load = AsyncMock(return_value=None)
      self.async_save = AsyncMock()
      self.async_delay_save = MagicMock()


def _install_ha_mocks() -> None:
    """Install minimal Home Assistant module stubs for isolated imports."""
    ha = types.ModuleType("homeassistant")
    ha.__path__ = []

    modules = {
        "homeassistant.config_entries": {"ConfigEntry": MagicMock},
        "homeassistant.core": {
            "HomeAssistant": MagicMock,
            "ServiceCall": MagicMock,
            "callback": lambda fn: fn,
        },
        "homeassistant.exceptions": {
            "ConfigEntryNotReady": type("ConfigEntryNotReady", (Exception,), {}),
        },
        "homeassistant.helpers": {},
        "homeassistant.helpers.update_coordinator": {
            "DataUpdateCoordinator": _DataUpdateCoordinator,
            "UpdateFailed": type("UpdateFailed", (Exception,), {}),
        },
        "homeassistant.helpers.event": {
            "async_track_state_change_event": MagicMock(return_value=MagicMock()),
            "async_track_time_change": MagicMock(return_value=MagicMock()),
        },
        "homeassistant.helpers.storage": {"Store": _MockStore},
        "homeassistant.helpers.entity_platform": {"AddEntitiesCallback": MagicMock},
        "homeassistant.helpers.selector": {},
        "homeassistant.components": types.ModuleType("homeassistant.components"),
        "homeassistant.components.http": {"StaticPathConfig": MagicMock},
        "homeassistant.components.frontend": {
            "async_register_extra_urls": MagicMock(),
            "async_register_built_in_panel": MagicMock(),
        },
        "homeassistant.components.sensor": {
            "SensorEntity": object,
            "SensorDeviceClass": MagicMock(),
            "SensorStateClass": MagicMock(),
        },
        "homeassistant.components.number": {
            "NumberEntity": object,
            "NumberMode": MagicMock(),
        },
        "homeassistant.components.switch": {"SwitchEntity": object},
        "homeassistant.components.button": {"ButtonEntity": object},
        "homeassistant.components.datetime": {"DateTimeEntity": object},
        "homeassistant.components.websocket_api": {
            "async_register_command": MagicMock(),
            "websocket_command": lambda schema: (lambda fn: fn),
            "async_response": lambda fn: fn,
        },
        "homeassistant.const": {
            "PERCENTAGE": "%",
            "UnitOfPower": MagicMock(),
            "UnitOfEnergy": MagicMock(),
        },
        "homeassistant.util": {},
        "homeassistant.util.dt": {},
    }

    for module_name, attrs in modules.items():
        mod = modules[module_name] if isinstance(attrs, types.ModuleType) else types.ModuleType(module_name)
        if not isinstance(attrs, types.ModuleType):
            for attr, value in attrs.items():
                setattr(mod, attr, value)
        sys.modules[module_name] = mod

    sys.modules["homeassistant"] = ha
    sys.modules["homeassistant.util.dt"].now = MagicMock(return_value=NOW)


def _load_package_module(module_name: str, filename: str):
    fq_name = f"custom_components.charging_assistant.{module_name}"
    spec = importlib.util.spec_from_file_location(fq_name, COMP / filename)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[fq_name] = mod
    spec.loader.exec_module(mod)
    return mod


def _bootstrap_charging_assistant():
    _install_ha_mocks()
    sys.path.insert(0, str(ROOT))

    cc_pkg = types.ModuleType("custom_components")
    cc_pkg.__path__ = [str(ROOT / "custom_components")]
    ca_pkg = types.ModuleType("custom_components.charging_assistant")
    ca_pkg.__path__ = [str(COMP)]
    sys.modules["custom_components"] = cc_pkg
    sys.modules["custom_components.charging_assistant"] = ca_pkg

    const = _load_package_module("const", "const.py")
    _load_package_module("battery_model", "battery_model.py")
    _load_package_module("controller", "controller.py")
    _load_package_module("electricity_price", "electricity_price.py")
    _load_package_module("history_store", "history_store.py")
    _load_package_module("presence_log", "presence_log.py")
    _load_package_module("schedule_learner", "schedule_learner.py")
    coordinator = _load_package_module("coordinator", "coordinator.py")
    return const, coordinator


const, coordinator_mod = _bootstrap_charging_assistant()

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

from custom_components.charging_assistant.controller import MPCSolution

ChargingAssistantCoordinator = coordinator_mod.ChargingAssistantCoordinator


HORIZON = 12
MOCK_PRICES = [0.12 + 0.01 * i for i in range(HORIZON)]
MOCK_POWER = [7.4 if i < 3 else 0.0 for i in range(HORIZON)]
MOCK_SOC = [0.5 + 0.02 * i for i in range(HORIZON + 1)]


def _make_state(entity_id: str, state: str) -> SimpleNamespace:
    return SimpleNamespace(entity_id=entity_id, state=state, attributes={})


def _make_entry(
    *,
    smart_charging: bool = True,
    price_entity: str = "sensor.electricity_price",
    car_connected_sensor: str = "binary_sensor.car_plugged_in",
    soc_sensor: str = "sensor.ev_soc",
) -> MagicMock:
    entry = MagicMock()
    entry.entry_id = "test_entry"
    entry.data = {
        CONF_SMART_CHARGING_ENABLED: smart_charging,
        CONF_PRICE_ENTITY: price_entity,
        CONF_CAR_CONNECTED_SENSOR: car_connected_sensor,
        CONF_SOC_SENSOR: soc_sensor,
        CONF_HORIZON: HORIZON,
        CONF_UPDATE_INTERVAL: DEFAULT_UPDATE_INTERVAL,
    }
    entry.options = {}
    return entry


def _make_hass(
  *,
  car_connected: bool = False,
  soc: str = "55",
) -> MagicMock:
    hass = MagicMock()
    states = {
        "binary_sensor.car_plugged_in": _make_state(
            "binary_sensor.car_plugged_in", "on" if car_connected else "off"
        ),
        "sensor.ev_soc": _make_state("sensor.ev_soc", soc),
        "sensor.electricity_price": _make_state("sensor.electricity_price", "0.12"),
    }
    hass.states.get.side_effect = lambda entity_id: states.get(entity_id)
    hass.services.async_call = AsyncMock()
    hass.async_create_task = MagicMock()
    return hass


def _make_solution() -> MPCSolution:
    return MPCSolution(
        optimal_power_kw=list(MOCK_POWER),
        soc_trajectory=list(MOCK_SOC),
        total_cost=1.23,
        departure_slack=0.0,
        status="optimal",
        solve_time_ms=4.2,
        prices=list(MOCK_PRICES),
    )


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
        # Price entity listener plus car-link input listener (SoC when no link source).
        assert track_price.call_count == 2
        assert track_presence.call_count == 1
        price_tracked = [call[0][1] for call in track_price.call_args_list]
        presence_tracked = [call[0][1] for call in track_presence.call_args_list]
        assert ["sensor.electricity_price"] in price_tracked
        assert ["sensor.ev_soc"] in price_tracked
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
async def test_availability_blocks_away_window(
    mock_build_price_forecast,
    mock_controller_solve,
):
    """MPC availability must be False during configured away windows."""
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
    coordinator._update_interval_s = 3600
    coordinator._horizon = 24

    now = datetime(2026, 6, 29, 6, 0, 0)  # Monday 06:00
    avail = coordinator._compute_availability(now)

    assert avail[1] is True    # 07:00 still before away window
    assert avail[2] is False   # 08:00 blocked
    assert avail[9] is False   # 15:00 blocked
    assert avail[10] is True   # 16:00 allowed again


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
    assert coordinator._is_charging_allowed_at(now, now) is True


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
    dep = coordinator._resolve_next_departure(now)
    assert dep is not None
    assert dep.weekday() == 1
    assert dep.day == 30


def test_resolve_departures_in_horizon_multi():
    """Multiple departure schedules within horizon are all resolved."""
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
        {
            CONF_SCHEDULE_ID: "dep-b",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_ENABLED: True,
            CONF_SCHEDULE_DAYS: list(range(7)),
            CONF_SCHEDULE_TIME: "18:00",
            CONF_SCHEDULE_TARGET_SOC: 90,
        },
    ]
    now = datetime(2026, 6, 29, 6, 0, 0)
    departures = coordinator._resolve_departures_in_horizon(now)
    assert len(departures) >= 2
    assert departures[0][0].hour == 7
    assert departures[0][1] == pytest.approx(0.80)
    assert departures[1][0].hour == 18
    assert departures[1][1] == pytest.approx(0.80)

    constraints = coordinator._compute_departure_constraints(now)
    assert len(constraints) >= 2
    assert constraints[0] == (1, pytest.approx(0.80))
    assert constraints[1] == (12, pytest.approx(0.80))
    assert (48, pytest.approx(0.80)) in constraints


def test_early_return_allows_charging_during_away_when_connected():
    """Connected car during away window may charge until the window ends."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._car_connected = True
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
    assert coordinator._is_charging_allowed_at(dt_later, now) is True


def test_away_blocks_when_not_connected_during_window():
    """Unplugged car during away window keeps all steps blocked."""
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._car_connected = False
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
    assert coordinator._is_charging_allowed_at(dt_later, now) is False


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
    assert coordinator._is_charging_allowed_at(now, now) is True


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
    assert coordinator_mod._floor_to_grid(off_grid, 1800) == datetime(
        2024, 6, 15, 8, 0, 0, tzinfo=timezone.utc
    )

    quarter_hour = datetime(2024, 6, 15, 8, 22, 0, tzinfo=timezone.utc)
    assert coordinator_mod._floor_to_grid(quarter_hour, 900) == datetime(
        2024, 6, 15, 8, 15, 0, tzinfo=timezone.utc
    )

    # Already on-grid timestamps are returned unchanged.
    assert coordinator_mod._floor_to_grid(NOW, 1800) == NOW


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
    """The battery model must never exceed the charger connection's physical limit."""
    hass = _make_hass(car_connected=False)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    # AC single-phase caps at 7.4 kW even when a higher max power is configured.
    coordinator.update_config({"max_charge_power": 11.0, "charger_type": "ac_1ph"})
    assert coordinator._battery.max_charge_power_kw == pytest.approx(7.4)
    assert coordinator.get_panel_state()["max_charge_power_kw"] == pytest.approx(7.4)
    # The configured (uncapped) value is still what the config page edits.
    assert coordinator.get_config()["max_charge_power"] == pytest.approx(11.0)

    # Switching to three-phase lifts the cap without touching max_charge_power.
    coordinator.update_config({"charger_type": "ac_3ph"})
    assert coordinator._battery.max_charge_power_kw == pytest.approx(11.0)
    assert coordinator.get_panel_state()["max_charge_power_kw"] == pytest.approx(11.0)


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
