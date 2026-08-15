"""Tests for unified runtime configuration spec."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.config_persistence import UPDATE_CONFIG_CONF_MAP
from custom_components.charging_assistant.config_runtime import (
    CONFIG_UPDATE_KEYS,
    RUNTIME_CONFIG_FIELDS,
    apply_config_updates,
    build_config_snapshot,
    build_entity_io_kwargs,
)


def test_runtime_fields_drive_update_config_conf_map():
    assert len(RUNTIME_CONFIG_FIELDS) == len(UPDATE_CONFIG_CONF_MAP)
    for field in RUNTIME_CONFIG_FIELDS:
        assert UPDATE_CONFIG_CONF_MAP[field.panel_key] == field.conf_key


def test_config_update_keys_match_runtime_fields():
    assert set(CONFIG_UPDATE_KEYS) == {field.panel_key for field in RUNTIME_CONFIG_FIELDS}


def test_build_config_snapshot_reads_coordinator_attrs():
    coordinator = MagicMock()
    coordinator._target_soc_pct = 82.0
    coordinator._grid_limit = 11.0
    coordinator._ev_name = "Tesla"
    snapshot = build_config_snapshot(coordinator)
    assert snapshot["target_soc"] == 82.0
    assert snapshot["grid_limit"] == 11.0
    assert snapshot["ev_name"] == "Tesla"
    assert len(snapshot) == len(RUNTIME_CONFIG_FIELDS)


def test_apply_config_updates_sets_attrs_and_effects():
    coordinator = MagicMock()
    coordinator._target_soc_pct = 80.0
    coordinator._update_interval_s = 1800
    coordinator._price_entity = "sensor.old"

    effects = apply_config_updates(coordinator, {
        "target_soc": 95.0,
        "update_interval": 900,
        "price_entity": "sensor.new_price",
        "unknown_key": 1,
    })

    assert coordinator._target_soc_pct == 95.0
    assert coordinator._update_interval_s == 900
    assert coordinator._price_entity == "sensor.new_price"
    assert effects.rebuild_battery is True
    assert effects.reschedule_interval is True
    assert effects.rebind_price_listener is True
    assert effects.rebind_presence_listener is False


def test_apply_config_updates_clamps_target_soc():
    coordinator = MagicMock()
    apply_config_updates(coordinator, {"target_soc": 150.0})
    assert coordinator._target_soc_pct == 100.0


def test_build_entity_io_kwargs_includes_entity_bindings():
    coordinator = MagicMock()
    coordinator._soc_sensor = "sensor.soc"
    coordinator._price_entity = "sensor.price"
    coordinator._currency = "kr"
    kwargs = build_entity_io_kwargs(coordinator)
    assert kwargs["soc_sensor"] == "sensor.soc"
    assert kwargs["price_entity"] == "sensor.price"
    assert kwargs["currency"] == "kr"
    assert "ev_name" not in kwargs


def test_coordinator_get_config_uses_runtime_spec():
    from tests.support.coordinator_fixtures import ChargingAssistantCoordinator, _make_entry, _make_hass

    coord = ChargingAssistantCoordinator(_make_hass(), _make_entry())
    coord._target_soc_pct = 77.0
    config = coord.get_config()
    assert config["target_soc"] == 77.0
    assert config["price_entity"] == _make_entry().data["price_entity"]


def test_coordinator_update_config_applies_runtime_spec():
    from tests.support.coordinator_fixtures import ChargingAssistantCoordinator, _make_entry, _make_hass

    coord = ChargingAssistantCoordinator(_make_hass(), _make_entry())
    coord.update_config({"target_soc": 88.0, "grid_limit": 15.0})
    assert coord._target_soc_pct == 88.0
    assert coord._grid_limit == 15.0
    assert coord.get_config()["target_soc"] == 88.0


def test_apply_config_updates_maps_legacy_charger_type():
    coordinator = MagicMock()
    coordinator._max_charge_power = 11.0
    updates = {"charger_type": "ac_3ph"}
    apply_config_updates(coordinator, updates)
    assert coordinator._charger_type == "ac_16a"
    assert updates["charger_type"] == "ac_16a"


def test_coordinator_defaults_to_16a_11kw():
    from custom_components.charging_assistant.const import (
        CHARGER_TYPE_AC_16A,
        DEFAULT_MAX_CHARGE_POWER,
    )
    from tests.support.coordinator_fixtures import ChargingAssistantCoordinator, _make_entry, _make_hass

    coord = ChargingAssistantCoordinator(_make_hass(), _make_entry())
    assert coord._charger_type == CHARGER_TYPE_AC_16A
    assert coord._max_charge_power == pytest.approx(DEFAULT_MAX_CHARGE_POWER)
    assert coord._effective_max_charge_power() == pytest.approx(11.0)


def test_coordinator_loads_legacy_three_phase_22kw_as_32a():
    from custom_components.charging_assistant.const import (
        CHARGER_TYPE_AC_32A,
        CONF_CHARGER_TYPE,
        CONF_MAX_CHARGE_POWER,
    )
    from tests.support.coordinator_fixtures import ChargingAssistantCoordinator, _make_entry, _make_hass

    entry = _make_entry()
    entry.data[CONF_CHARGER_TYPE] = "ac_3ph"
    entry.data[CONF_MAX_CHARGE_POWER] = 22.0
    coord = ChargingAssistantCoordinator(_make_hass(), entry)
    assert coord._charger_type == CHARGER_TYPE_AC_32A
    assert coord._effective_max_charge_power() == pytest.approx(22.0)
