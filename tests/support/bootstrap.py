"""Shared Home Assistant bootstrap for isolated Charging Assistant tests."""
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

_BOOTSTRAPPED = False


class _DataUpdateCoordinator:
    def __init__(self, hass, logger, name, update_interval):
        self.hass = hass
        self.data = None
        self.update_interval = update_interval


class MockStore:
    """Minimal Store stand-in for isolated coordinator tests."""

    def __init__(self, hass, version, key):
        self.hass = hass
        self.version = version
        self.key = key
        self.async_load = AsyncMock(return_value=None)
        self.async_save = AsyncMock()
        self.async_delay_save = MagicMock()


class _ConfigFlowBase:
    """Config flow base accepting HA's domain= keyword in subclass definitions."""

    VERSION = 1

    def __init_subclass__(cls, domain=None, **kwargs):
        super().__init_subclass__()
        if domain is not None:
            cls.domain = domain


class _CoordinatorEntity:
    def __init__(self, coordinator, *args, **kwargs):
        self.coordinator = coordinator


def install_ha_mocks(*, now: datetime | None = None) -> None:
    """Install minimal Home Assistant module stubs for isolated imports."""
    fixed_now = now or NOW
    ha = types.ModuleType("homeassistant")
    ha.__path__ = []

    modules = {
        "homeassistant.config_entries": {
            "ConfigEntry": MagicMock,
            "ConfigFlow": _ConfigFlowBase,
        },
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
            "CoordinatorEntity": _CoordinatorEntity,
            "UpdateFailed": type("UpdateFailed", (Exception,), {}),
        },
        "homeassistant.helpers.event": {
            "async_track_state_change_event": MagicMock(return_value=MagicMock()),
            "async_track_time_change": MagicMock(return_value=MagicMock()),
        },
        "homeassistant.helpers.storage": {"Store": MockStore},
        "homeassistant.helpers.entity_platform": {"AddEntitiesCallback": MagicMock},
        "homeassistant.helpers.selector": {
            "EntitySelector": type("EntitySelector", (), {"__init__": lambda self, *a, **k: None}),
            "EntitySelectorConfig": type(
                "EntitySelectorConfig", (), {"__init__": lambda self, *a, **k: None},
            ),
            "NumberSelector": type("NumberSelector", (), {"__init__": lambda self, *a, **k: None}),
            "NumberSelectorConfig": type(
                "NumberSelectorConfig", (), {"__init__": lambda self, *a, **k: None},
            ),
            "NumberSelectorMode": SimpleNamespace(BOX="box"),
            "SelectSelector": type("SelectSelector", (), {"__init__": lambda self, *a, **k: None}),
            "SelectSelectorConfig": type(
                "SelectSelectorConfig", (), {"__init__": lambda self, *a, **k: None},
            ),
            "SelectSelectorMode": SimpleNamespace(DROPDOWN="dropdown"),
            "TextSelector": type("TextSelector", (), {}),
        },
        "homeassistant.helpers.config_validation": {
            "config_entry_only_config_schema": lambda domain: MagicMock(),
        },
        "homeassistant.helpers.entity": {
            "DeviceInfo": MagicMock,
            "EntityCategory": MagicMock(),
        },
        "homeassistant.components": types.ModuleType("homeassistant.components"),
        "homeassistant.components.http": {"StaticPathConfig": MagicMock},
        "homeassistant.components.frontend": {
            "async_register_extra_urls": MagicMock(),
            "async_register_built_in_panel": MagicMock(),
        },
        "homeassistant.components.sensor": {
            "SensorEntity": type("SensorEntity", (), {}),
            "SensorDeviceClass": MagicMock(),
            "SensorStateClass": MagicMock(),
        },
        "homeassistant.components.number": {
            "NumberEntity": type("NumberEntity", (), {}),
            "NumberMode": MagicMock(),
        },
        "homeassistant.components.switch": {
            "SwitchEntity": type("SwitchEntity", (), {}),
        },
        "homeassistant.components.binary_sensor": {
            "BinarySensorEntity": type("BinarySensorEntity", (), {}),
            "BinarySensorDeviceClass": MagicMock(),
        },
        "homeassistant.components.button": {
            "ButtonEntity": type("ButtonEntity", (), {}),
        },
        "homeassistant.components.datetime": {
            "DateTimeEntity": type("DateTimeEntity", (), {}),
        },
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
    sys.modules["homeassistant.util.dt"].now = MagicMock(return_value=fixed_now)


def _load_package_module(module_name: str, filename: str):
    fq_name = f"custom_components.charging_assistant.{module_name}"
    if fq_name in sys.modules:
        return sys.modules[fq_name]
    spec = importlib.util.spec_from_file_location(fq_name, COMP / filename)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[fq_name] = mod
    spec.loader.exec_module(mod)
    return mod


def bootstrap_charging_assistant(*, now: datetime | None = None) -> None:
    """Bootstrap package stubs and core modules once per process."""
    global _BOOTSTRAPPED
    if _BOOTSTRAPPED:
        return

    install_ha_mocks(now=now)
    sys.path.insert(0, str(ROOT))

    cc_pkg = types.ModuleType("custom_components")
    cc_pkg.__path__ = [str(ROOT / "custom_components")]
    ca_pkg = types.ModuleType("custom_components.charging_assistant")
    ca_pkg.__path__ = [str(COMP)]
    sys.modules["custom_components"] = cc_pkg
    sys.modules["custom_components.charging_assistant"] = ca_pkg

    load_order = [
        ("const", "const.py"),
        ("time_utils", "time_utils.py"),
        ("battery_model", "battery_model.py"),
        ("controller", "controller.py"),
        ("electricity_price", "electricity_price.py"),
        ("storage_base", "storage_base.py"),
        ("schedule_model", "schedule_model.py"),
        ("schedule_engine", "schedule_engine.py"),
        ("schedule_store", "schedule_store.py"),
        ("history_store", "history_store.py"),
        ("presence_log", "presence_log.py"),
        ("schedule_learner", "schedule_learner.py"),
        ("statistics_store", "statistics_store.py"),
        ("statistics", "statistics.py"),
        ("config_validation", "config_validation.py"),
        ("config_flow", "config_flow.py"),
        ("config_runtime", "config_runtime.py"),
        ("config_persistence", "config_persistence.py"),
        ("entity_io", "entity_io.py"),
        ("entity_helpers", "entity_helpers.py"),
        ("panel_state", "panel_state.py"),
        ("presence_orchestrator", "presence_orchestrator.py"),
        ("coordinator", "coordinator.py"),
        ("websocket_api", "websocket_api.py"),
        ("sensor", "sensor.py"),
        ("switch", "switch.py"),
        ("number", "number.py"),
        ("button", "button.py"),
        ("datetime", "datetime.py"),
        ("__init__", "__init__.py"),
    ]
    reload_modules = {
        "sensor", "switch", "number", "button", "datetime", "__init__",
    }
    for module_name, filename in load_order:
        fq_name = f"custom_components.charging_assistant.{module_name}"
        if module_name in reload_modules and fq_name in sys.modules:
            del sys.modules[fq_name]
        mod = _load_package_module(module_name, filename)
        if module_name == "__init__":
            for attr in (
                "async_setup",
                "async_setup_entry",
                "async_unload_entry",
                "PLATFORMS",
            ):
                if hasattr(mod, attr):
                    setattr(ca_pkg, attr, getattr(mod, attr))

    _BOOTSTRAPPED = True


def make_state(entity_id: str, state: str, **attrs) -> SimpleNamespace:
    return SimpleNamespace(entity_id=entity_id, state=state, attributes=attrs)


def make_entry(**overrides) -> MagicMock:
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
        CONF_SMART_CHARGING_ENABLED: True,
        CONF_PRICE_ENTITY: "sensor.electricity_price",
        CONF_CAR_CONNECTED_SENSOR: "binary_sensor.car_plugged_in",
        CONF_SOC_SENSOR: "sensor.ev_soc",
        CONF_HORIZON: HORIZON,
        CONF_UPDATE_INTERVAL: DEFAULT_UPDATE_INTERVAL,
    }
    entry.data.update(overrides)
    entry.options = {}
    return entry


def make_hass(*, car_connected: bool = False, soc: str = "55") -> MagicMock:
    hass = MagicMock()
    states = {
        "binary_sensor.car_plugged_in": make_state(
            "binary_sensor.car_plugged_in", "on" if car_connected else "off"
        ),
        "sensor.ev_soc": make_state("sensor.ev_soc", soc),
        "sensor.electricity_price": make_state("sensor.electricity_price", "0.12"),
    }
    hass.states.get.side_effect = lambda entity_id: states.get(entity_id)
    hass.services.async_call = AsyncMock()
    hass.services.async_register = MagicMock()
    # Close received coroutines so un-awaited AsyncMock calls don't warn at GC.
    # Tests that need to await the scheduled coroutine should replace this with
    # a plain MagicMock() and pull the coroutine from call_args.
    hass.async_create_task = MagicMock(
        side_effect=lambda coro, *args, **kwargs: coro.close(),
    )
    hass.data = {}
    hass.config_entries = MagicMock()
    hass.config_entries.async_forward_entry_setups = AsyncMock(return_value=True)
    hass.config_entries.async_unload_platforms = AsyncMock(return_value=True)
    hass.http = MagicMock()
    hass.http.async_register_static_paths = AsyncMock()
    hass.async_add_executor_job = AsyncMock(side_effect=lambda fn, *args: fn(*args))
    return hass


def make_solution(*, power=None, soc=None):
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
