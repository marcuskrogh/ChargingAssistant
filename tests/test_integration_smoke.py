"""Integration smoke tests for Charging Assistant.

These tests exercise the main runtime pipeline — coordinator update cycle, MPC
planning, panel/config/statistics surfaces, and panel registration — using the
hand-rolled HA stubs in ``tests.support.bootstrap``. They are not live
Home Assistant system tests (see ``test_system_smoke.py`` for that optional
layer).
"""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from custom_components.charging_assistant.const import (
    ATTR_CAR_CONNECTED,
    ATTR_OPTIMAL_POWER,
    ATTR_SESSION_COST,
    ATTR_SESSION_ENERGY,
    DOMAIN,
    PANEL_JS_FILE,
    PANEL_STATIC_PATH,
)
from custom_components.charging_assistant.__init__ import _register_panel, async_setup_entry
from tests.support.bootstrap import MOCK_POWER, MOCK_PRICES, MOCK_SOC, make_entry, make_hass

# Required panel-state keys the frontend depends on for a usable Overview page.
PANEL_STATE_REQUIRED_KEYS = {
    "soc",
    "plugged_in",
    "car_reachable",
    "system_enabled",
    "price_now",
    "optimal_power",
    "session_energy",
    "session_cost",
    "soc_forecast",
    "power_forecast",
    "price_forecast",
    "history",
    "plug_status",
    "activity_status",
    "telemetry_status",
    "departure_time",
    "target_soc_pct",
    "schedules",
    "currency",
}


@pytest.fixture
def plugged_in_hass():
    return make_hass(car_connected=True, soc="62")


@pytest.fixture
def real_coordinator(plugged_in_hass, entry, mock_controller_solve):
    from custom_components.charging_assistant.coordinator import ChargingAssistantCoordinator

    coord = ChargingAssistantCoordinator(plugged_in_hass, entry)
    coord._controller = mock_controller_solve
    coord._session_energy_kwh = 2.0
    coord._session_cost = 0.45
    return coord


@pytest.mark.integration
@pytest.mark.asyncio
async def test_coordinator_update_cycle_produces_complete_panel_state(
    real_coordinator,
    mock_build_price_forecast,
    mock_controller_solve,
):
    """A full coordinator tick must yield all data the panel needs."""
    data = await real_coordinator._async_update_data()
    real_coordinator.data = data

    panel = real_coordinator.get_panel_state()
    missing = PANEL_STATE_REQUIRED_KEYS - set(panel.keys())
    assert not missing, f"panel_state missing keys: {sorted(missing)}"

    assert panel["plugged_in"] is True
    assert panel["system_enabled"] is True
    assert panel["soc"] == 62.0
    assert panel["power_forecast"] == MOCK_POWER
    assert panel["price_forecast"] == MOCK_PRICES
    assert isinstance(panel["plug_status"], dict)
    assert "label" in panel["plug_status"]

    mock_controller_solve.solve.assert_called_once()
    mock_build_price_forecast.assert_called_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_config_and_statistics_surfaces_after_update(real_coordinator, mock_build_price_forecast):
    """Config and statistics APIs must be callable after a coordinator refresh."""
    real_coordinator.data = await real_coordinator._async_update_data()

    config = real_coordinator.get_config()
    assert "ev_name" in config
    assert "battery_capacity" in config
    assert "horizon" in config

    stats = real_coordinator.get_statistics()
    assert "periods" in stats
    assert "last_24h" in stats["periods"]

    comparison = real_coordinator.get_month_comparison(["2026-06", "2026-07"])
    assert "months" in comparison


@pytest.mark.integration
@pytest.mark.asyncio
async def test_config_update_roundtrip_changes_runtime_behavior(real_coordinator, mock_build_price_forecast):
    """Panel config updates must rebind coordinator tuning without crashing."""
    real_coordinator.data = await real_coordinator._async_update_data()
    before_horizon = real_coordinator._horizon

    real_coordinator.update_config({"target_soc": 95, "horizon": before_horizon + 4})

    assert real_coordinator._target_soc_pct == 95
    assert real_coordinator._horizon == before_horizon + 4
    assert real_coordinator.get_config()["target_soc"] == 95


@pytest.mark.integration
@pytest.mark.asyncio
async def test_unplugged_planning_still_runs_mpc_but_applies_zero_power(
    entry,
    mock_controller_solve,
    mock_build_price_forecast,
):
    """Unplugged cars still get forecasts for planning; hardware power stays off."""
    hass = make_hass(car_connected=False, soc="48")
    from custom_components.charging_assistant.coordinator import ChargingAssistantCoordinator

    coord = ChargingAssistantCoordinator(hass, entry)
    coord._controller = mock_controller_solve

    data = await coord._async_update_data()

    assert data[ATTR_CAR_CONNECTED] is False
    assert data[ATTR_OPTIMAL_POWER] == 0.0
    assert data["power_forecast"] == MOCK_POWER
    assert data[ATTR_SESSION_ENERGY] == 0.0
    assert data[ATTR_SESSION_COST] == 0.0
    mock_controller_solve.solve.assert_called_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_setup_entry_wires_coordinator_services_and_panel(hass, entry):
    """Integration bootstrap must register the full HA surface area."""
    mock_coordinator = MagicMock()
    mock_coordinator.async_load_persisted_state = AsyncMock()
    mock_coordinator.async_setup_listeners = AsyncMock()
    mock_coordinator.async_config_entry_first_refresh = AsyncMock()
    mock_coordinator.async_train_presence_model_if_stale = AsyncMock()
    mock_coordinator.async_schedule_price_retry = AsyncMock()
    mock_coordinator._price_entity = None
    mock_coordinator._price_forecast = []

    with patch(
        "custom_components.charging_assistant.coordinator.ChargingAssistantCoordinator",
        return_value=mock_coordinator,
    ), patch(
        "custom_components.charging_assistant.__init__.register_websocket_api",
    ) as register_ws, patch(
        "custom_components.charging_assistant.__init__.async_setup_entry",
        wraps=async_setup_entry,
    ):
        result = await async_setup_entry(hass, entry)

    assert result is True
    register_ws.assert_called_once_with(hass)
    assert hass.services.async_register.call_count == 4


@pytest.mark.integration
@pytest.mark.asyncio
async def test_register_panel_serves_static_assets_and_built_in_panel(hass):
    """Panel registration must expose static www files and a Lovelace panel."""
    hass.http.async_register_static_paths = AsyncMock()
    www_path = (
        Path(__file__).resolve().parent.parent
        / "custom_components"
        / "charging_assistant"
        / "www"
    )
    assert (www_path / "charging-assistant-panel.js").is_file()

    with patch(
        "homeassistant.components.http.StaticPathConfig",
        side_effect=lambda path, url_path, cache_headers=False: SimpleNamespace(
            path=path, url_path=url_path, cache_headers=cache_headers,
        ),
    ), patch(
        "homeassistant.components.frontend.async_register_built_in_panel",
    ) as register_panel, patch(
        "homeassistant.components.frontend.async_register_extra_urls",
    ):
        await _register_panel(hass)

    hass.http.async_register_static_paths.assert_awaited_once()
    static_args = hass.http.async_register_static_paths.await_args.args[0]
    assert static_args[0].path == PANEL_STATIC_PATH
    assert static_args[0].url_path == str(www_path)
    register_panel.assert_called_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_entity_platforms_expose_full_ha_surface(hass, entry, real_coordinator):
    """All entity platforms together must expose the documented HA entity set."""
    from custom_components.charging_assistant import button, datetime, number, sensor, switch

    hass.data[DOMAIN] = {entry.entry_id: {"coordinator": real_coordinator}}
    entities = []
    await sensor.async_setup_entry(hass, entry, entities.extend)
    await switch.async_setup_entry(hass, entry, entities.extend)
    await number.async_setup_entry(hass, entry, entities.extend)
    await button.async_setup_entry(hass, entry, entities.extend)
    await datetime.async_setup_entry(hass, entry, entities.extend)

    assert len(entities) == 12
