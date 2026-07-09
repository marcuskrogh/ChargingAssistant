"""Integration tests for HA entity platform setup."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.integration

from custom_components.charging_assistant.const import (
    ATTR_CAR_CONNECTED,
    ATTR_OCP_STATUS,
    ATTR_OPTIMAL_POWER,
    ATTR_SESSION_COST,
    ATTR_SESSION_ENERGY,
    ATTR_SOC,
    ATTR_SOLVE_TIME_MS,
    ATTR_SYSTEM_ENABLED,
    DOMAIN,
)
from custom_components.charging_assistant import button, number, sensor, switch
from custom_components.charging_assistant import datetime as datetime_entity
from tests.support.bootstrap import make_entry, make_hass


def _register_coordinator(hass, entry, coordinator):
    hass.data.setdefault(DOMAIN, {})
    hass.data[DOMAIN][entry.entry_id] = {"coordinator": coordinator}


@pytest.mark.asyncio
async def test_sensor_platform_creates_five_entities(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    added = []
    await sensor.async_setup_entry(hass, entry, added.extend)
    assert len(added) == 5
    names = {entity._attr_name for entity in added}
    assert f"{entry.data.get('ev_name', 'EV')} State of Charge" in names or any(
        "State of Charge" in n for n in names
    )


@pytest.mark.asyncio
async def test_switch_platform_creates_smart_charging_switch(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    added = []
    await switch.async_setup_entry(hass, entry, added.extend)
    assert len(added) == 1
    assert added[0]._attr_unique_id.endswith("_smart_charging")


@pytest.mark.asyncio
async def test_number_platform_creates_three_numbers(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    added = []
    await number.async_setup_entry(hass, entry, added.extend)
    assert len(added) == 3


@pytest.mark.asyncio
async def test_button_platform_creates_force_and_recalculate(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    added = []
    await button.async_setup_entry(hass, entry, added.extend)
    assert len(added) == 2
    unique_ids = {entity._attr_unique_id for entity in added}
    assert f"{DOMAIN}_{entry.entry_id}_force_charge" in unique_ids
    assert f"{DOMAIN}_{entry.entry_id}_recalculate" in unique_ids


@pytest.mark.asyncio
async def test_datetime_platform_creates_departure_entity(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    added = []
    await datetime_entity.async_setup_entry(hass, entry, added.extend)
    assert len(added) == 1
    assert added[0]._attr_unique_id.endswith("_departure_time")


@pytest.mark.asyncio
async def test_smart_charging_switch_turn_on_refreshes(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    coordinator.set_smart_charging = MagicMock()
    coordinator.async_refresh = AsyncMock()
    added = []
    await switch.async_setup_entry(hass, entry, added.extend)

    await added[0].async_turn_on()
    coordinator.set_smart_charging.assert_called_once_with(True)
    coordinator.async_refresh.assert_awaited_once()


@pytest.mark.asyncio
async def test_force_charge_button_triggers_override(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    coordinator.force_charge = MagicMock()
    coordinator.async_refresh = AsyncMock()
    added = []
    await button.async_setup_entry(hass, entry, added.extend)

    force_btn = next(e for e in added if e._attr_unique_id.endswith("_force_charge"))
    await force_btn.async_press()
    coordinator.force_charge.assert_called_once_with(60)
    coordinator.async_refresh.assert_awaited_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_sensor_native_values_read_coordinator_data(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    coordinator.data = {
        ATTR_SOC: 72.5,
        ATTR_OPTIMAL_POWER: 7.4,
        ATTR_SESSION_ENERGY: 12.3,
        ATTR_SESSION_COST: 2.50,
        ATTR_SYSTEM_ENABLED: True,
        ATTR_SOLVE_TIME_MS: 15.0,
        ATTR_OCP_STATUS: "optimal",
        ATTR_CAR_CONNECTED: True,
        "target_soc_pct": 80.0,
        "min_soc_pct": 20.0,
        "departure_time": "2026-07-10T08:00:00+00:00",
        "force_charging": False,
        "soc_forecast": [0.5, 0.6],
        "power_forecast": [7.4, 0.0],
        "price_forecast": [0.12, 0.13],
        "plan_start": "2026-07-10T07:00:00+00:00",
    }
    added = []
    await sensor.async_setup_entry(hass, entry, added.extend)

    by_key = {entity._key: entity for entity in added}

    assert by_key[ATTR_SOC].native_value == 72.5
    assert by_key[ATTR_OPTIMAL_POWER].native_value == 7.4
    assert by_key[ATTR_SESSION_ENERGY].native_value == 12.3
    assert by_key[ATTR_SESSION_COST].native_value == 2.50

    summary = next(e for e in added if e._attr_unique_id.endswith("_system_summary"))
    assert summary.native_value == "running"

    coordinator.data[ATTR_SYSTEM_ENABLED] = False
    assert summary.native_value == "stopped"


@pytest.mark.integration
@pytest.mark.asyncio
async def test_target_soc_number_set_value_updates_config(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    coordinator._target_soc_pct = 80.0
    coordinator.update_config = MagicMock()
    coordinator.async_refresh = AsyncMock()
    added = []

    with patch("custom_components.charging_assistant.number.persist_config_updates") as persist:
        await number.async_setup_entry(hass, entry, added.extend)
        target = next(e for e in added if e._key == "target_soc")
        target.hass = hass
        await target.async_set_native_value(90.0)

    coordinator.update_config.assert_called_once_with({"target_soc": 90.0})
    persist.assert_called_once_with(hass, entry, {"target_soc": 90.0})
    coordinator.async_refresh.assert_awaited_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_departure_time_entity_set_value_calls_set_departure(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    coordinator._target_soc_pct = 85.0
    coordinator.set_departure = MagicMock()
    coordinator.async_refresh = AsyncMock()
    added = []
    await datetime_entity.async_setup_entry(hass, entry, added.extend)

    departure = added[0]
    dep_time = datetime(2026, 7, 10, 8, 30, tzinfo=timezone.utc)
    await departure.async_set_value(dep_time)

    coordinator.set_departure.assert_called_once_with(dep_time.isoformat(), 85.0)
    coordinator.async_refresh.assert_awaited_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_smart_charging_switch_turn_off_refreshes(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    coordinator.set_smart_charging = MagicMock()
    coordinator.async_refresh = AsyncMock()
    added = []
    await switch.async_setup_entry(hass, entry, added.extend)

    await added[0].async_turn_off()
    coordinator.set_smart_charging.assert_called_once_with(False)
    coordinator.async_refresh.assert_awaited_once()


@pytest.mark.integration
@pytest.mark.asyncio
async def test_recalculate_button_triggers_refresh(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    coordinator.async_refresh = AsyncMock()
    added = []
    await button.async_setup_entry(hass, entry, added.extend)

    recalc_btn = next(e for e in added if e._attr_unique_id.endswith("_recalculate"))
    await recalc_btn.async_press()
    coordinator.async_refresh.assert_awaited_once()
