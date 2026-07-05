"""Binary sensor platform for Charging Assistant."""
from __future__ import annotations

import logging
from typing import Any, Dict

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import ChargingAssistantCoordinator
from .entity_helpers import get_coordinator, get_ev_name

_LOGGER = logging.getLogger(__name__)

ENTITY_KEY = "car_telemetry_link"


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coordinator = get_coordinator(hass, entry)
    ev_name = get_ev_name(entry)
    async_add_entities([CarTelemetryLinkBinarySensor(coordinator, entry, ev_name)])


class CarTelemetryLinkBinarySensor(CoordinatorEntity, BinarySensorEntity):
    """Generic ON/OFF car telemetry link derived from the configured link source."""

    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_icon = "mdi:car-connected"

    def __init__(
        self,
        coordinator: ChargingAssistantCoordinator,
        entry: ConfigEntry,
        ev_name: str,
    ) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._attr_name = f"{ev_name} Car Telemetry Link"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_{ENTITY_KEY}"
        self._attr_has_entity_name = False

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.coordinator.set_car_link_entity_id(self.entity_id)

    @property
    def available(self) -> bool:
        return self.coordinator.has_car_link_evaluation()

    @property
    def is_on(self) -> bool:
        return self.coordinator.is_car_telemetry_online()

    @property
    def extra_state_attributes(self) -> Dict[str, Any]:
        snapshot = self.coordinator.read_car_link_snapshot()
        attrs: Dict[str, Any] = {
            "source_entity": self.coordinator.car_link_source_entity or None,
            "evaluation": snapshot.detail if snapshot else None,
        }
        if snapshot and snapshot.signal_dbm is not None:
            attrs["signal_dbm"] = snapshot.signal_dbm
        if snapshot and snapshot.stale_age_s is not None:
            attrs["stale_age_s"] = round(snapshot.stale_age_s, 1)
        source = self.coordinator.car_link_evaluation_source()
        if source:
            attrs["source"] = source
        return attrs
