"""Integration tests for async_setup_entry and service registration."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.integration

from custom_components.charging_assistant.const import (
    DOMAIN,
    SERVICE_FORCE_CHARGE,
    SERVICE_RECALCULATE,
    SERVICE_SET_DEPARTURE,
    SERVICE_SET_SMART_CHARGING,
)
from homeassistant.exceptions import ConfigEntryNotReady

from custom_components.charging_assistant.__init__ import async_setup_entry, async_unload_entry
from tests.support.bootstrap import make_entry, make_hass


@pytest.fixture
def mock_coordinator():
    coord = MagicMock()
    coord.async_load_persisted_state = AsyncMock()
    coord.async_setup_listeners = AsyncMock()
    coord.async_config_entry_first_refresh = AsyncMock()
    coord.async_refresh = AsyncMock()
    coord.async_train_presence_model_if_stale = AsyncMock()
    coord.async_schedule_price_retry = AsyncMock()
    coord.async_save_persisted_state = AsyncMock()
    coord.async_shutdown_listeners = MagicMock()
    coord._price_entity = None
    coord._price_forecast = []
    return coord


@pytest.mark.asyncio
async def test_async_setup_entry_registers_coordinator(hass, entry, mock_coordinator):
    with patch(
        "custom_components.charging_assistant.coordinator.ChargingAssistantCoordinator",
        return_value=mock_coordinator,
    ), patch(
        "custom_components.charging_assistant.__init__.register_websocket_api",
    ) as register_ws, patch(
        "custom_components.charging_assistant.__init__._register_panel",
        new_callable=AsyncMock,
    ):
        result = await async_setup_entry(hass, entry)

    assert result is True
    assert hass.data[DOMAIN][entry.entry_id]["coordinator"] is mock_coordinator
    mock_coordinator.async_load_persisted_state.assert_awaited_once()
    mock_coordinator.async_config_entry_first_refresh.assert_awaited_once()
    hass.config_entries.async_forward_entry_setups.assert_awaited_once()
    register_ws.assert_called_once_with(hass)
    assert hass.services.async_register.call_count == 4


@pytest.mark.asyncio
async def test_async_setup_entry_schedules_price_retry_when_forecast_missing(
    hass, entry, mock_coordinator,
):
    mock_coordinator._price_entity = "sensor.price"
    mock_coordinator._price_forecast = []

    with patch(
        "custom_components.charging_assistant.coordinator.ChargingAssistantCoordinator",
        return_value=mock_coordinator,
    ), patch(
        "custom_components.charging_assistant.__init__.register_websocket_api",
    ), patch(
        "custom_components.charging_assistant.__init__._register_panel",
        new_callable=AsyncMock,
    ):
        await async_setup_entry(hass, entry)

    hass.async_create_task.assert_called()
    mock_coordinator.async_schedule_price_retry.assert_called_once()


@pytest.mark.asyncio
async def test_async_unload_entry_saves_and_removes_coordinator(hass, entry, mock_coordinator):
    hass.data[DOMAIN] = {entry.entry_id: {"coordinator": mock_coordinator}}

    unloaded = await async_unload_entry(hass, entry)

    assert unloaded is True
    mock_coordinator.async_save_persisted_state.assert_awaited_once()
    mock_coordinator.async_shutdown_listeners.assert_called_once()
    assert entry.entry_id not in hass.data[DOMAIN]


@pytest.mark.asyncio
async def test_service_handlers_delegate_to_coordinator(hass, entry, mock_coordinator):
    """Registered service callbacks must call coordinator methods."""
    captured = {}

    def _capture_register(domain, service, handler, schema=None):
        captured[service] = handler

    hass.services.async_register = MagicMock(side_effect=_capture_register)

    with patch(
        "custom_components.charging_assistant.coordinator.ChargingAssistantCoordinator",
        return_value=mock_coordinator,
    ), patch(
        "custom_components.charging_assistant.__init__.register_websocket_api",
    ), patch(
        "custom_components.charging_assistant.__init__._register_panel",
        new_callable=AsyncMock,
    ):
        await async_setup_entry(hass, entry)

    call = MagicMock()
    call.data = {"enabled": False}
    await captured[SERVICE_SET_SMART_CHARGING](call)
    mock_coordinator.set_smart_charging.assert_called_once_with(False)
    mock_coordinator.async_refresh.assert_awaited()

    call.data = {"departure_time": "2024-06-15T14:00:00+00:00", "target_soc": 85}
    await captured[SERVICE_SET_DEPARTURE](call)
    mock_coordinator.set_departure.assert_called_once_with("2024-06-15T14:00:00+00:00", 85.0)

    call.data = {"duration_minutes": 30}
    await captured[SERVICE_FORCE_CHARGE](call)
    mock_coordinator.force_charge.assert_called_once_with(30)

    await captured[SERVICE_RECALCULATE](call)
    assert mock_coordinator.async_refresh.await_count >= 2


@pytest.mark.integration
@pytest.mark.asyncio
async def test_async_setup_entry_raises_not_ready_when_first_refresh_fails(
    hass, entry, mock_coordinator,
):
    mock_coordinator.async_config_entry_first_refresh = AsyncMock(
        side_effect=RuntimeError("refresh failed"),
    )

    with patch(
        "custom_components.charging_assistant.coordinator.ChargingAssistantCoordinator",
        return_value=mock_coordinator,
    ), patch(
        "custom_components.charging_assistant.__init__.register_websocket_api",
    ), patch(
        "custom_components.charging_assistant.__init__._register_panel",
        new_callable=AsyncMock,
    ):
        with pytest.raises(ConfigEntryNotReady, match="first refresh failed"):
            await async_setup_entry(hass, entry)

    mock_coordinator.async_load_persisted_state.assert_awaited_once()
    mock_coordinator.async_setup_listeners.assert_awaited_once()
    mock_coordinator.async_config_entry_first_refresh.assert_awaited_once()
