"""Number platform for Charging Assistant -- target SoC, min SoC, grid limit."""
from __future__ import annotations

import logging
from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, UnitOfPower
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .config_persistence import persist_config_updates
from .const import DOMAIN
from .coordinator import ChargingAssistantCoordinator
from .entity_helpers import get_coordinator, get_ev_name

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator = get_coordinator(hass, entry)
    ev_name = get_ev_name(entry)
    async_add_entities([
        TargetSocNumber(coordinator, entry, ev_name),
        MinSocNumber(coordinator, entry, ev_name),
        GridLimitNumber(coordinator, entry, ev_name),
    ])


class _BaseNumber(CoordinatorEntity, NumberEntity):
    def __init__(self, coordinator, entry, ev_name, key, name, unit, min_val, max_val=None, step=1.0):
        super().__init__(coordinator)
        self._entry = entry
        self._key = key
        self._attr_name = f"{ev_name} {name}"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_{key}"
        self._attr_native_unit_of_measurement = unit
        self._attr_native_min_value = min_val
        if max_val is not None:
            self._attr_native_max_value = max_val
        self._attr_native_step = step
        self._attr_mode = NumberMode.BOX


class TargetSocNumber(_BaseNumber):
    """Target state of charge at departure."""
    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, "target_soc", "Target SoC", PERCENTAGE, 0, 100, 1)
        self._attr_icon = "mdi:battery-arrow-up"

    @property
    def native_value(self):
        return self.coordinator._target_soc_pct

    async def async_set_native_value(self, value: float) -> None:
        updates = {"target_soc": float(value)}
        self.coordinator.update_config(updates)
        persist_config_updates(self.hass, self._entry, updates)
        await self.coordinator.async_refresh()


class MinSocNumber(_BaseNumber):
    """Minimum state of charge to maintain."""
    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, "min_soc", "Minimum SoC", PERCENTAGE, 0, 100, 1)
        self._attr_icon = "mdi:battery-arrow-down"

    @property
    def native_value(self):
        return self.coordinator._min_soc_pct

    async def async_set_native_value(self, value: float) -> None:
        updates = {"min_soc": float(value)}
        self.coordinator.update_config(updates)
        persist_config_updates(self.hass, self._entry, updates)
        await self.coordinator.async_refresh()


class GridLimitNumber(_BaseNumber):
    """Maximum grid import limit."""
    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, "grid_limit", "Grid Limit", UnitOfPower.KILO_WATT, 0, step=0.1)
        self._attr_icon = "mdi:transmission-tower"

    @property
    def native_value(self):
        return self.coordinator._grid_limit

    async def async_set_native_value(self, value: float) -> None:
        updates = {"grid_limit": float(value)}
        self.coordinator.update_config(updates)
        persist_config_updates(self.hass, self._entry, updates)
        await self.coordinator.async_refresh()
