"""Switch platform for Charging Assistant -- smart charging enable/disable."""
from __future__ import annotations

import logging
from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import ATTR_SYSTEM_ENABLED, DOMAIN
from .coordinator import ChargingAssistantCoordinator

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator: ChargingAssistantCoordinator = hass.data[DOMAIN][entry.entry_id]["coordinator"]
    ev_name = entry.data.get("ev_name", "EV")
    async_add_entities([SmartChargingSwitch(coordinator, entry, ev_name)])


class SmartChargingSwitch(CoordinatorEntity, SwitchEntity):
    """Toggle for MPC smart charging."""

    def __init__(self, coordinator: ChargingAssistantCoordinator, entry: ConfigEntry, ev_name: str) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._attr_name = f"{ev_name} Smart Charging"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_smart_charging"
        self._attr_icon = "mdi:car-electric-outline"

    @property
    def is_on(self) -> bool:
        if self.coordinator.data is None:
            return False
        return bool(self.coordinator.data.get(ATTR_SYSTEM_ENABLED, False))

    async def async_turn_on(self, **kwargs) -> None:
        self.coordinator.set_smart_charging(True)
        await self.coordinator.async_refresh()

    async def async_turn_off(self, **kwargs) -> None:
        self.coordinator.set_smart_charging(False)
        await self.coordinator.async_refresh()
