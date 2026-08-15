"""Tests for the Charging Assistant config flow."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.integration
import voluptuous as vol

from custom_components.charging_assistant.config_flow import (
    ChargingAssistantConfigFlow,
    _ev_schema,
    _optional_entity_key,
)
from custom_components.charging_assistant.const import (
    CONF_BATTERY_CAPACITY,
    CONF_CAR_CONNECTED_SENSOR,
    CONF_CHARGER_ENTITY,
    CONF_CHARGER_TYPE,
    CONF_CHARGE_EFFICIENCY,
    CONF_EV_NAME,
    CONF_MAX_CHARGE_POWER,
    CONF_MIN_CHARGE_POWER,
    CONF_PRICE_ENTITY,
    CONF_SOC_SENSOR,
    CONF_UPDATE_INTERVAL,
    DEFAULT_BATTERY_CAPACITY,
    DEFAULT_CHARGE_EFFICIENCY,
    DEFAULT_CHARGER_TYPE,
    DEFAULT_MAX_CHARGE_POWER,
    DEFAULT_MIN_CHARGE_POWER,
    DEFAULT_UPDATE_INTERVAL,
)


def test_optional_entity_key_omits_default_for_empty_value():
    """Empty entity IDs must not pass default='' (breaks HA EntitySelector)."""
    schema_key = _optional_entity_key(CONF_CHARGER_ENTITY, "")
    assert isinstance(schema_key, vol.Optional)
    assert schema_key.default is vol.UNDEFINED


def test_optional_entity_key_preserves_existing_entity_default():
    schema_key = _optional_entity_key(CONF_SOC_SENSOR, "sensor.ev_soc")
    default = schema_key.default
    if callable(default):
        assert default() == "sensor.ev_soc"
    else:
        assert default == "sensor.ev_soc"


def test_ev_schema_includes_required_vehicle_fields():
    with patch(
        "custom_components.charging_assistant.config_flow.EntitySelector",
        side_effect=lambda *a, **k: "entity",
    ), patch(
        "custom_components.charging_assistant.config_flow.NumberSelector",
        side_effect=lambda *a, **k: "number",
    ), patch(
        "custom_components.charging_assistant.config_flow.SelectSelector",
        side_effect=lambda *a, **k: "select",
    ), patch(
        "custom_components.charging_assistant.config_flow.TextSelector",
        return_value="text",
    ):
        schema = _ev_schema({})
    assert CONF_EV_NAME in schema.schema
    assert CONF_BATTERY_CAPACITY in schema.schema
    assert CONF_MAX_CHARGE_POWER in schema.schema
    assert CONF_CHARGER_TYPE in schema.schema


@pytest.fixture
def flow(hass):
    instance = ChargingAssistantConfigFlow()
    instance.hass = hass
    instance.context = {}
    instance.async_create_entry = MagicMock(return_value={"type": "create_entry"})
    instance.async_show_form = MagicMock(return_value={"type": "form"})
    instance.async_update_reload_and_abort = MagicMock(return_value={"type": "abort"})
    return instance


@pytest.mark.asyncio
async def test_async_step_user_shows_form_when_no_input(flow):
    with patch(
        "custom_components.charging_assistant.config_flow._ev_schema",
        return_value=vol.Schema({}),
    ):
        result = await flow.async_step_user()

    flow.async_show_form.assert_called_once()
    assert flow.async_show_form.call_args.kwargs["step_id"] == "user"
    assert result["type"] == "form"


@pytest.mark.asyncio
async def test_async_step_user_creates_entry_with_normalized_defaults(flow):
    user_input = {
        CONF_EV_NAME: "Model Y",
        CONF_BATTERY_CAPACITY: DEFAULT_BATTERY_CAPACITY,
        CONF_MAX_CHARGE_POWER: DEFAULT_MAX_CHARGE_POWER,
        CONF_CHARGER_TYPE: DEFAULT_CHARGER_TYPE,
    }

    result = await flow.async_step_user(user_input)

    flow.async_create_entry.assert_called_once()
    title, data = (
        flow.async_create_entry.call_args.kwargs["title"],
        flow.async_create_entry.call_args.kwargs["data"],
    )
    assert title == "Model Y"
    assert data[CONF_EV_NAME] == "Model Y"
    assert data[CONF_CHARGER_ENTITY] == ""
    assert data[CONF_SOC_SENSOR] == ""
    assert data[CONF_CAR_CONNECTED_SENSOR] == ""
    assert data[CONF_PRICE_ENTITY] == ""
    assert data[CONF_MIN_CHARGE_POWER] == DEFAULT_MIN_CHARGE_POWER
    assert data[CONF_CHARGE_EFFICIENCY] == DEFAULT_CHARGE_EFFICIENCY
    assert data[CONF_UPDATE_INTERVAL] == DEFAULT_UPDATE_INTERVAL
    assert data[CONF_CHARGER_TYPE] == DEFAULT_CHARGER_TYPE
    assert result["type"] == "create_entry"


@pytest.mark.asyncio
async def test_async_step_user_maps_legacy_charger_type(flow):
    user_input = {
        CONF_EV_NAME: "Model Y",
        CONF_BATTERY_CAPACITY: DEFAULT_BATTERY_CAPACITY,
        CONF_MAX_CHARGE_POWER: 11.0,
        CONF_CHARGER_TYPE: "ac_1ph",
    }

    await flow.async_step_user(user_input)

    data = flow.async_create_entry.call_args.kwargs["data"]
    assert data[CONF_CHARGER_TYPE] == DEFAULT_CHARGER_TYPE


@pytest.mark.asyncio
async def test_async_step_reconfigure_updates_existing_entry(flow, entry):
    entry.data = {
        CONF_EV_NAME: "Old EV",
        CONF_BATTERY_CAPACITY: 50.0,
        CONF_MAX_CHARGE_POWER: 7.4,
        CONF_CHARGER_TYPE: DEFAULT_CHARGER_TYPE,
        CONF_CHARGER_ENTITY: "switch.charger",
    }
    flow._get_reconfigure_entry = MagicMock(return_value=entry)

    user_input = {
        CONF_EV_NAME: "Renamed EV",
        CONF_BATTERY_CAPACITY: 75.0,
        CONF_MAX_CHARGE_POWER: 11.0,
        CONF_CHARGER_TYPE: DEFAULT_CHARGER_TYPE,
        CONF_CHARGER_ENTITY: "",
        CONF_SOC_SENSOR: "sensor.soc",
        CONF_CAR_CONNECTED_SENSOR: "",
        CONF_PRICE_ENTITY: "sensor.price",
    }

    result = await flow.async_step_reconfigure(user_input)

    flow.async_update_reload_and_abort.assert_called_once()
    updated = flow.async_update_reload_and_abort.call_args.kwargs["data"]
    assert updated[CONF_EV_NAME] == "Renamed EV"
    assert updated[CONF_BATTERY_CAPACITY] == 75.0
    assert updated[CONF_CHARGER_ENTITY] == ""
    assert updated[CONF_SOC_SENSOR] == "sensor.soc"
    assert updated[CONF_PRICE_ENTITY] == "sensor.price"
    assert result["type"] == "abort"


@pytest.mark.asyncio
async def test_async_step_reconfigure_shows_form_with_existing_values(flow, entry):
    entry.data = {CONF_EV_NAME: "Existing EV", CONF_BATTERY_CAPACITY: 60.0}
    flow._get_reconfigure_entry = MagicMock(return_value=entry)

    with patch(
        "custom_components.charging_assistant.config_flow._ev_schema",
        return_value=vol.Schema({}),
    ):
        result = await flow.async_step_reconfigure()

    flow.async_show_form.assert_called_once()
    assert flow.async_show_form.call_args.kwargs["step_id"] == "reconfigure"
    assert result["type"] == "form"


def test_get_reconfigure_entry_prefers_ha_native_getter(flow, entry):
    """Modern HA exposes _get_entry; the helper must use it first."""
    flow._get_entry = MagicMock(return_value=entry)
    assert flow._get_reconfigure_entry() is entry


def test_get_reconfigure_entry_falls_back_to_context_lookup(flow, entry):
    """A raising _get_entry falls through to the context entry_id lookup."""
    flow._get_entry = MagicMock(side_effect=ValueError("too old"))
    flow.context = {"entry_id": "abc123"}
    flow.hass.config_entries.async_get_entry = MagicMock(return_value=entry)

    assert flow._get_reconfigure_entry() is entry
    flow.hass.config_entries.async_get_entry.assert_called_once_with("abc123")


def test_get_reconfigure_entry_returns_none_without_context(flow):
    flow.context = {}
    assert flow._get_reconfigure_entry() is None


@pytest.mark.asyncio
async def test_async_step_reconfigure_without_entry_starts_empty(flow):
    """A missing entry yields an empty form rather than a crash."""
    flow._get_reconfigure_entry = MagicMock(return_value=None)

    with patch(
        "custom_components.charging_assistant.config_flow._ev_schema",
        return_value=vol.Schema({}),
    ) as schema_mock:
        result = await flow.async_step_reconfigure()

    schema_mock.assert_called_once_with({})
    assert result["type"] == "form"
