"""Shared coordinator test fixtures and bootstrap for isolated HA mocks."""

from __future__ import annotations

import importlib.util
import sys
import types
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

ROOT = Path(__file__).resolve().parent.parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"
NOW = datetime(2024, 6, 15, 8, 0, 0, tzinfo=timezone.utc)

HORIZON = 12
MOCK_PRICES = [0.12 + 0.01 * i for i in range(HORIZON)]
MOCK_POWER = [7.4 if i < 3 else 0.0 for i in range(HORIZON)]
MOCK_SOC = [0.5 + 0.02 * i for i in range(HORIZON + 1)]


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
    if "homeassistant.exceptions" not in sys.modules:
        _install_ha_mocks()
    if "custom_components.charging_assistant.coordinator" in sys.modules:
        const = sys.modules["custom_components.charging_assistant.const"]
        coordinator = sys.modules["custom_components.charging_assistant.coordinator"]
        return const, coordinator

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
ChargingAssistantCoordinator = coordinator_mod.ChargingAssistantCoordinator


def _make_state(entity_id: str, state: str) -> SimpleNamespace:
    return SimpleNamespace(entity_id=entity_id, state=state, attributes={})


def _make_entry(
    *,
    smart_charging: bool = True,
    price_entity: str = "sensor.electricity_price",
    car_connected_sensor: str = "binary_sensor.car_plugged_in",
    soc_sensor: str = "sensor.ev_soc",
) -> MagicMock:
    from custom_components.charging_assistant.const import (
        CONF_CAR_CONNECTED_SENSOR,
        CONF_HORIZON,
        CONF_PRICE_ENTITY,
        CONF_SMART_CHARGING_ENABLED,
        CONF_SOC_SENSOR,
        CONF_UPDATE_INTERVAL,
        DEFAULT_UPDATE_INTERVAL,
    )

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


def _make_solution(*, power=None, soc=None):
    from custom_components.charging_assistant.controller import MPCSolution

    return MPCSolution(
        optimal_power_kw=list(power if power is not None else MOCK_POWER),
        soc_trajectory=list(soc if soc is not None else MOCK_SOC),
        total_cost=1.23,
        departure_slack=0.0,
        status="optimal",
        solve_time_ms=4.2,
        prices=list(MOCK_PRICES),
    )
