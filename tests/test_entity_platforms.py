"""Integration tests for HA entity platform setup."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from custom_components.charging_assistant.const import DOMAIN
from custom_components.charging_assistant import binary_sensor, button, number, sensor, switch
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
async def test_binary_sensor_platform_creates_car_telemetry_link(hass, entry, coordinator):
    _register_coordinator(hass, entry, coordinator)
    added = []
    await binary_sensor.async_setup_entry(hass, entry, added.extend)
    assert len(added) == 1
    entity = added[0]
    assert entity._attr_unique_id.endswith("_car_telemetry_link")
    assert entity._attr_name.endswith("Car Telemetry Link")


@pytest.mark.asyncio
async def test_car_telemetry_link_reflects_ble_source(hass, entry, coordinator):
    now = datetime.now(timezone.utc)
    coordinator._car_online_sensor = "sensor.tesla_ble_signal"
    coordinator._soc_sensor = ""
    coordinator._manual_soc_pct = None
    coordinator._entities.soc_sensor = ""
    coordinator._entities.car_online_sensor = "sensor.tesla_ble_signal"
    hass.states.get.side_effect = lambda eid: {
        "sensor.tesla_ble_signal": MagicMock(
            entity_id="sensor.tesla_ble_signal",
            state="-55",
            attributes={"unit_of_measurement": "dBm"},
            last_updated=now - timedelta(seconds=20),
            last_changed=now - timedelta(seconds=20),
        ),
    }.get(eid)

    _register_coordinator(hass, entry, coordinator)
    added = []
    await binary_sensor.async_setup_entry(hass, entry, added.extend)
    assert added[0].is_on is True
    assert added[0].extra_state_attributes["signal_dbm"] == pytest.approx(-55.0)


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
