"""Unit tests for EntityIO."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant import entity_io as entity_io_mod
from tests.support.bootstrap import NOW

EntityIO = entity_io_mod.EntityIO


def _state(entity_id: str, state: str, **attrs):
    return MagicMock(entity_id=entity_id, state=state, attributes=attrs)


@pytest.fixture
def hass():
    mock = MagicMock()
    mock.states.get = MagicMock(return_value=None)
    mock.services.async_call = AsyncMock()
    return mock


def test_read_soc_prefers_sensor(hass):
    hass.states.get.return_value = _state("sensor.ev_soc", "72")
    io = EntityIO(hass, soc_sensor="sensor.ev_soc")
    assert io.read_soc(current_soc_pct=50.0, manual_soc_pct=None) == 72.0


def test_read_soc_falls_back_to_manual_then_last_known(hass):
    io = EntityIO(hass, soc_sensor="sensor.ev_soc")
    assert io.read_soc(current_soc_pct=50.0, manual_soc_pct=65.0) == 65.0
    assert io.read_soc(current_soc_pct=50.0, manual_soc_pct=None) == 50.0


def test_read_car_connected_defaults_true_without_sensor(hass):
    io = EntityIO(hass)
    assert io.read_car_connected(last_known=False) is True


def test_read_car_connected_uses_last_known_when_unavailable(hass):
    hass.states.get.return_value = _state("binary_sensor.plug", "unavailable")
    io = EntityIO(hass, car_connected_sensor="binary_sensor.plug")
    assert io.read_car_connected(last_known=True) is True


def test_read_at_home_device_tracker(hass):
    hass.states.get.return_value = _state("device_tracker.ev", "home")
    io = EntityIO(hass, at_home_sensor="device_tracker.ev")
    assert io.read_at_home() is True


def test_read_soc_telemetry_freshness(hass):
    now = NOW
    hass.states.get.return_value = MagicMock(
        entity_id="sensor.ev_soc",
        state="72",
        attributes={},
        last_updated=now - timedelta(minutes=5),
        last_changed=now - timedelta(minutes=5),
    )
    io = EntityIO(hass, soc_sensor="sensor.ev_soc")
    result = io.read_soc_telemetry(stale_seconds=1800, now=now)
    assert result is not None
    assert result[0] == 72.0
    assert result[2] is True


def test_is_car_reachable_false_when_soc_stale(hass):
    now = NOW
    hass.states.get.return_value = MagicMock(
        entity_id="sensor.ev_soc",
        state="72",
        attributes={},
        last_updated=now - timedelta(hours=3),
        last_changed=now - timedelta(hours=3),
    )
    io = EntityIO(hass, soc_sensor="sensor.ev_soc")
    assert io.is_car_reachable(manual_soc_pct=None, stale_seconds=1800) is False


def test_read_charger_active_switch(hass):
    hass.states.get.return_value = _state("switch.ev_charger", "on")
    io = EntityIO(hass, charger_entity="switch.ev_charger")
    assert io.read_charger_active() is True


def test_read_car_link_binary_sensor(hass):
    now = NOW
    hass.states.get.return_value = MagicMock(
        entity_id="binary_sensor.model_y_telemetry_link",
        state="on",
        attributes={},
        last_updated=now - timedelta(seconds=10),
        last_changed=now - timedelta(seconds=10),
    )
    io = EntityIO(hass, car_telemetry_link_sensor="binary_sensor.model_y_telemetry_link")
    link = io.read_car_link(stale_seconds=1800, now=now)
    assert link is not None
    assert link.online is True
    assert link.detail == "Connected"


def test_read_car_link_unavailable_is_offline(hass):
    now = NOW
    hass.states.get.return_value = _state("binary_sensor.model_y_telemetry_link", "unavailable")
    io = EntityIO(hass, car_telemetry_link_sensor="binary_sensor.model_y_telemetry_link")
    link = io.read_car_link(stale_seconds=1800, now=now)
    assert link is not None
    assert link.online is False
    assert link.detail == "Not connected"


def test_read_car_link_on_stays_online_when_timestamp_old(hass):
    """Template link sensors stay on without bumping last_updated while in range."""
    now = NOW
    hass.states.get.return_value = MagicMock(
        entity_id="binary_sensor.model_y_telemetry_link",
        state="on",
        attributes={},
        last_updated=now - timedelta(hours=2),
        last_changed=now - timedelta(hours=2),
    )
    io = EntityIO(hass, car_telemetry_link_sensor="binary_sensor.model_y_telemetry_link")
    link = io.read_car_link(stale_seconds=1800, now=now)
    assert link is not None
    assert link.online is True
    assert link.detail == "Connected"


def test_read_presence_sample_returns_none_without_sensor(hass):
    io = EntityIO(hass)
    assert io.read_presence_sample() is None


@pytest.mark.asyncio
async def test_apply_charging_power_switch(hass):
    io = EntityIO(hass, charger_entity="switch.ev_charger")
    await io.apply_charging_power(3.6)
    hass.services.async_call.assert_awaited_once_with(
        "switch", "turn_on", {"entity_id": "switch.ev_charger"}
    )


@pytest.mark.asyncio
async def test_apply_charging_power_switch_off_at_zero(hass):
    io = EntityIO(hass, charger_entity="switch.ev_charger")
    await io.apply_charging_power(0.0)
    hass.services.async_call.assert_awaited_once_with(
        "switch", "turn_off", {"entity_id": "switch.ev_charger"}
    )


def test_effective_charging_power_switch_snaps_to_max(hass):
    io = EntityIO(hass, charger_entity="switch.ev_charger", max_charge_power=11.0)
    assert io.effective_charging_power(0.0) == 0.0
    assert io.effective_charging_power(0.02) == 11.0
    assert io.effective_charging_power(7.4) == 11.0


def test_effective_charging_power_number_passes_through(hass):
    io = EntityIO(hass, charger_entity="number.ev_power", max_charge_power=11.0)
    assert io.effective_charging_power(7.4) == 7.4
    assert io.effective_charging_power(15.0) == 11.0


def test_binarize_power_schedule_switch(hass):
    io = EntityIO(hass, charger_entity="switch.ev_charger", max_charge_power=11.0)
    assert io.binarize_power_schedule([0.0, 0.03, 7.4, 0.0]) == [0.0, 11.0, 11.0, 0.0]


def test_binarize_power_schedule_number_unchanged(hass):
    io = EntityIO(hass, charger_entity="number.ev_power", max_charge_power=11.0)
    schedule = [0.0, 3.6, 7.4]
    assert io.binarize_power_schedule(schedule) == schedule


@pytest.mark.asyncio
async def test_apply_charging_power_number(hass):
    io = EntityIO(hass, charger_entity="number.ev_power", max_charge_power=11.0)
    await io.apply_charging_power(7.4)
    hass.services.async_call.assert_awaited_once_with(
        "number",
        "set_value",
        {"entity_id": "number.ev_power", "value": 7.4},
    )


def test_read_current_price_from_forecast(hass):
    io = EntityIO(hass, price_entity="sensor.price")
    assert io.read_current_price(price_forecast=[0.11, 0.12], current_price=None) == 0.11


def test_read_current_price_from_entity_with_adders(hass):
    hass.states.get.return_value = _state("sensor.price", "0.10")
    io = EntityIO(
        hass,
        price_entity="sensor.price",
        price_net_tariff=0.02,
        price_spot_surcharge=0.01,
    )
    assert io.read_current_price(price_forecast=[], current_price=None) == pytest.approx(0.13)


def test_get_currency_override(hass):
    io = EntityIO(hass, currency="kr")
    assert io.get_currency() == "kr"


def test_read_charger_active_number_domain(hass):
    hass.states.get.return_value = _state("number.ev_power", "7.4")
    io = EntityIO(hass, charger_entity="number.ev_power")
    assert io.read_charger_active() is True

    hass.states.get.return_value = _state("number.ev_power", "0.0")
    assert io.read_charger_active() is False

    hass.states.get.return_value = _state("number.ev_power", "not-a-number")
    assert io.read_charger_active() is None


def test_read_charger_active_unsupported_domain(hass):
    hass.states.get.return_value = _state("light.charger", "on")
    io = EntityIO(hass, charger_entity="light.charger")
    assert io.read_charger_active() is None


@pytest.mark.asyncio
async def test_apply_charging_power_survives_service_failure(hass):
    """A failing service call is logged, never raised into the update loop."""
    hass.services.async_call = AsyncMock(side_effect=RuntimeError("service down"))
    io = EntityIO(hass, charger_entity="switch.ev_charger")
    await io.apply_charging_power(7.4)  # must not raise
    hass.services.async_call.assert_awaited_once()


def test_read_current_price_attribute_fallback(hass):
    """A non-numeric entity state falls back to the current_price attribute."""
    hass.states.get.return_value = _state("sensor.price", "unknown-format", current_price="0.25")
    io = EntityIO(hass, price_entity="sensor.price", price_net_tariff=0.05)
    assert io.read_current_price(price_forecast=[], current_price=None) == pytest.approx(0.30)


def test_read_current_price_returns_last_known_when_unparseable(hass):
    hass.states.get.return_value = _state("sensor.price", "text", current_price="also-text")
    io = EntityIO(hass, price_entity="sensor.price")
    assert io.read_current_price(price_forecast=[], current_price=0.42) == pytest.approx(0.42)


def test_get_currency_auto_detects_from_price_entity(hass):
    hass.states.get.return_value = _state("sensor.price", "0.10", unit_of_measurement="DKK/kWh")
    io = EntityIO(hass, price_entity="sensor.price")
    assert io.get_currency() == "kr"


def test_get_currency_defaults_to_euro_without_sources(hass):
    io = EntityIO(hass)
    assert io.get_currency() == "€"


def test_update_config_link_sensor_precedence(hass):
    """telemetry_link > link_source > online_sensor when rebinding the link."""
    io = EntityIO(hass)

    io.update_config(car_online_sensor="binary_sensor.online")
    assert io.car_telemetry_link_sensor == "binary_sensor.online"

    io.update_config(
        car_link_source="binary_sensor.link_source",
        car_online_sensor="binary_sensor.online",
    )
    assert io.car_telemetry_link_sensor == "binary_sensor.link_source"

    io.update_config(
        car_telemetry_link_sensor="binary_sensor.telemetry",
        car_link_source="binary_sensor.link_source",
        car_online_sensor="binary_sensor.online",
    )
    assert io.car_telemetry_link_sensor == "binary_sensor.telemetry"

    # None leaves the binding untouched.
    io.update_config(price_entity="sensor.price")
    assert io.car_telemetry_link_sensor == "binary_sensor.telemetry"
