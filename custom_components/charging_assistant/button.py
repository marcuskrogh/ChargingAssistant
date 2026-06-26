"""Button platform for Charging Assistant."""
from __future__ import annotations

import logging
from homeassistant.components.button import ButtonEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import ChargingAssistantCoordinator

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator: ChargingAssistantCoordinator = hass.data[DOMAIN][entry.entry_id]["coordinator"]
    ev_name = entry.data.get("ev_name", "EV")
    async_add_entities([
        ForceChargeButton(coordinator, entry, ev_name),
        RecalculateButton(coordinator, entry, ev_name),
    ])


class ForceChargeButton(CoordinatorEntity, ButtonEntity):
    """Immediately start charging at maximum power for 60 minutes."""
    def __init__(self, coordinator: ChargingAssistantCoordinator, entry: ConfigEntry, ev_name: str) -> None:
        super().__init__(coordinator)
        self._attr_name = f"{ev_name} Force Charge"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_force_charge"
        self._attr_icon = "mdi:flash"

    async def async_press(self) -> None:
        self.coordinator.force_charge(60)
        await self.coordinator.async_refresh()


class RecalculateButton(CoordinatorEntity, ButtonEntity):
    """Trigger an immediate MPC solve."""
    def __init__(self, coordinator: ChargingAssistantCoordinator, entry: ConfigEntry, ev_name: str) -> None:
        super().__init__(coordinator)
        self._attr_name = f"{ev_name} Recalculate Schedule"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_recalculate"
        self._attr_icon = "mdi:refresh"

    async def async_press(self) -> None:
        await self.coordinator.async_refresh()
