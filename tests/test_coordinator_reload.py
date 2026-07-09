"""Coordinator reload round-trip persistence tests."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

pytestmark = pytest.mark.integration

from tests.support.coordinator_fixtures import (
    ChargingAssistantCoordinator,
    MOCK_PRICES,
    _make_entry,
    _make_hass,
    _make_solution,
    const,
)

CONF_FORCE_CHARGE_UNTIL = const.CONF_FORCE_CHARGE_UNTIL
CONF_MANUAL_SOC = const.CONF_MANUAL_SOC
CONF_SCHEDULE_ID = const.CONF_SCHEDULE_ID
CONF_SCHEDULE_TYPE = const.CONF_SCHEDULE_TYPE
CONF_SCHEDULE_TIME = const.CONF_SCHEDULE_TIME
CONF_SCHEDULE_DAYS = const.CONF_SCHEDULE_DAYS
CONF_SCHEDULE_ENABLED = const.CONF_SCHEDULE_ENABLED
CONF_SCHEDULE_RECURRING = const.CONF_SCHEDULE_RECURRING
CONF_SESSION_COST = const.CONF_SESSION_COST
CONF_SESSION_ENERGY = const.CONF_SESSION_ENERGY
CONF_SMART_CHARGING_ENABLED = const.CONF_SMART_CHARGING_ENABLED
CONF_SOC_SENSOR = const.CONF_SOC_SENSOR
SCHEDULE_TYPE_DEPARTURE = const.SCHEDULE_TYPE_DEPARTURE


def _make_persisting_hass(**kwargs):
    hass = _make_hass(**kwargs)

    def _update_entry(entry, data=None, **kw):
        if data is not None:
            entry.data = data

    hass.config_entries.async_update_entry = _update_entry
    return hass


def _make_coordinator(hass, entry, mock_controller_solve):
    with patch(
        "custom_components.charging_assistant.coordinator.build_price_forecast",
        return_value=list(MOCK_PRICES),
    ):
        coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._controller.solve = mock_controller_solve
    return coordinator


@pytest.fixture
def mock_controller_solve():
    return MagicMock(return_value=_make_solution())


def test_runtime_state_survives_reload(mock_controller_solve):
    """Mutated runtime state persisted to entry.data must hydrate a new coordinator."""
    hass = _make_persisting_hass(car_connected=True)
    entry = _make_entry(smart_charging=True, soc_sensor="")
    entry.data.pop(CONF_SOC_SENSOR, None)
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)

    coordinator.set_smart_charging(False)
    coordinator.set_manual_soc(68.0)
    coordinator.force_charge(30)
    coordinator._session_energy_kwh = 1.5
    coordinator._session_cost = 0.20
    coordinator.save_schedules([{
        CONF_SCHEDULE_ID: "dep-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_TIME: "07:30",
        CONF_SCHEDULE_DAYS: [0, 1, 2, 3, 4],
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_RECURRING: True,
        "name": "Work",
        "target_soc": 85,
    }])
    coordinator._persist_entry_state()

    reloaded = _make_coordinator(hass, entry, mock_controller_solve)
    assert reloaded._smart_charging_enabled is False
    assert reloaded._manual_soc_pct == pytest.approx(68.0)
    assert reloaded._current_soc_pct == pytest.approx(68.0)
    assert reloaded._session_energy_kwh == pytest.approx(1.5)
    assert reloaded._session_cost == pytest.approx(0.20)
    assert reloaded._force_charge_until is not None
    assert len(reloaded._schedules) == 1
    assert reloaded._schedules[0][CONF_SCHEDULE_ID] == "dep-1"

    panel = reloaded.get_panel_state()
    assert panel["system_enabled"] is False
    assert panel["soc"] == pytest.approx(68.0)


def test_panel_state_uses_live_target_soc(mock_controller_solve):
    """target_soc_pct in panel state must reflect coordinator config, not stale data."""
    hass = _make_persisting_hass(car_connected=True)
    entry = _make_entry()
    coordinator = _make_coordinator(hass, entry, mock_controller_solve)
    coordinator.data = {
        "target_soc_pct": 60.0,
        "min_soc_pct": 15.0,
    }
    coordinator._target_soc_pct = 90.0
    coordinator._min_soc_pct = 25.0

    panel = coordinator.get_panel_state()
    assert panel["target_soc_pct"] == 90.0
    assert panel["min_soc_pct"] == 25.0
