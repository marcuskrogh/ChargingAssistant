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
from .entity_helpers import get_coordinator, get_ev_name

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator = get_coordinator(hass, entry)
    ev_name = get_ev_name(entry)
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
        return bool(self.coordinator._smart_charging_enabled)

    async def async_turn_on(self, **kwargs) -> None:
        self.coordinator.set_smart_charging(True)
        await self.coordinator.async_refresh()

    async def async_turn_off(self, **kwargs) -> None:
        self.coordinator.set_smart_charging(False)
        await self.coordinator.async_refresh()
