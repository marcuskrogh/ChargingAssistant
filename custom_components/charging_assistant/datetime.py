"""Datetime platform for Charging Assistant -- next departure time."""
from __future__ import annotations

import logging
from datetime import datetime
from typing import Optional

from homeassistant.components.datetime import DateTimeEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as ha_dt

from .const import DEFAULT_TARGET_SOC, DOMAIN
from .coordinator import ChargingAssistantCoordinator

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator: ChargingAssistantCoordinator = hass.data[DOMAIN][entry.entry_id]["coordinator"]
    ev_name = entry.data.get("ev_name", "EV")
    async_add_entities([DepartureTimeEntity(coordinator, entry, ev_name)])


class DepartureTimeEntity(CoordinatorEntity, DateTimeEntity):
    """Datetime entity for the next departure time."""

    def __init__(self, coordinator: ChargingAssistantCoordinator, entry: ConfigEntry, ev_name: str) -> None:
        super().__init__(coordinator)
        self._attr_name = f"{ev_name} Next Departure"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_departure_time"
        self._attr_icon = "mdi:car-clock"

    @property
    def native_value(self) -> Optional[datetime]:
        dep = self.coordinator._departure_time
        if dep is None:
            return None
        if dep.tzinfo is None:
            return dep.replace(tzinfo=ha_dt.now().tzinfo)
        return dep

    async def async_set_value(self, value: datetime) -> None:
        target_soc = self.coordinator._target_soc_pct
        self.coordinator.set_departure(value.isoformat(), target_soc)
        await self.coordinator.async_refresh()
