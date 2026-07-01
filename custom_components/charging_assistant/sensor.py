"""Sensor platform for Charging Assistant."""
from __future__ import annotations

import json
import logging
from typing import Any, Dict, Optional

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, UnitOfPower, UnitOfEnergy
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import (
    ATTR_CAR_CONNECTED,
    ATTR_CHARGING_POWER,
    ATTR_OCP_STATUS,
    ATTR_OPTIMAL_POWER,
    ATTR_SESSION_COST,
    ATTR_SESSION_ENERGY,
    ATTR_SOC,
    ATTR_SOLVE_TIME_MS,
    ATTR_SYSTEM_ENABLED,
    DOMAIN,
)
from .coordinator import ChargingAssistantCoordinator

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback) -> None:
    coordinator: ChargingAssistantCoordinator = hass.data[DOMAIN][entry.entry_id]["coordinator"]
    ev_name = entry.data.get("ev_name", "EV")
    async_add_entities([
        SocSensor(coordinator, entry, ev_name),
        OptimalPowerSensor(coordinator, entry, ev_name),
        SessionEnergySensor(coordinator, entry, ev_name),
        SessionCostSensor(coordinator, entry, ev_name),
        SystemSummarySensor(coordinator, entry, ev_name),
    ])


class _BaseSensor(CoordinatorEntity, SensorEntity):
    def __init__(self, coordinator: ChargingAssistantCoordinator, entry: ConfigEntry, ev_name: str, key: str, name: str) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._ev_name = ev_name
        self._key = key
        self._attr_name = f"{ev_name} {name}"
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_{key}"
        self._attr_has_entity_name = False

    def _value(self, default=None):
        if self.coordinator.data is None:
            return default
        return self.coordinator.data.get(self._key, default)


class SocSensor(_BaseSensor):
    """State of Charge sensor (mirrors configured SoC sensor via coordinator)."""
    _attr_device_class = SensorDeviceClass.BATTERY
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_icon = "mdi:battery-charging"

    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, ATTR_SOC, "State of Charge")

    @property
    def native_value(self):
        return self._value(None)

    @property
    def extra_state_attributes(self):
        data = self.coordinator.data or {}
        return {
            "car_connected": data.get(ATTR_CAR_CONNECTED),
            "target_soc": data.get("target_soc_pct"),
            "min_soc": data.get("min_soc_pct"),
        }


class OptimalPowerSensor(_BaseSensor):
    """MPC-optimal charging power sensor."""
    _attr_device_class = SensorDeviceClass.POWER
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = UnitOfPower.KILO_WATT
    _attr_icon = "mdi:lightning-bolt"

    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, ATTR_OPTIMAL_POWER, "Optimal Charge Power")

    @property
    def native_value(self):
        return self._value(0.0)

    @property
    def extra_state_attributes(self):
        data = self.coordinator.data or {}
        return {
            "solve_time_ms": data.get(ATTR_SOLVE_TIME_MS),
            "ocp_status": data.get(ATTR_OCP_STATUS),
        }


class SessionEnergySensor(_BaseSensor):
    """Charging session energy sensor."""
    _attr_device_class = SensorDeviceClass.ENERGY
    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_native_unit_of_measurement = UnitOfEnergy.KILO_WATT_HOUR
    _attr_icon = "mdi:ev-plug-type2"

    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, ATTR_SESSION_ENERGY, "Session Energy")

    @property
    def native_value(self):
        return self._value(0.0)


class SessionCostSensor(_BaseSensor):
    """Charging session cost sensor."""
    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_icon = "mdi:currency-usd"

    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, ATTR_SESSION_COST, "Session Cost")

    @property
    def native_value(self):
        return self._value(0.0)


class SystemSummarySensor(_BaseSensor):
    """Main summary sensor -- carries all coordinator data as attributes for the panel."""
    _attr_icon = "mdi:car-electric"

    def __init__(self, coordinator, entry, ev_name):
        super().__init__(coordinator, entry, ev_name, ATTR_SYSTEM_ENABLED, "System Summary")
        self._attr_unique_id = f"{DOMAIN}_{entry.entry_id}_system_summary"
        self._attr_name = "charging_assistant_system_summary"

    @property
    def native_value(self):
        data = self.coordinator.data or {}
        return "running" if data.get(ATTR_SYSTEM_ENABLED) else "stopped"

    @property
    def extra_state_attributes(self) -> Dict[str, Any]:
        data = self.coordinator.data or {}
        return {
            ATTR_SYSTEM_ENABLED: data.get(ATTR_SYSTEM_ENABLED, False),
            ATTR_SOC: data.get(ATTR_SOC),
            ATTR_CAR_CONNECTED: data.get(ATTR_CAR_CONNECTED),
            ATTR_OPTIMAL_POWER: data.get(ATTR_OPTIMAL_POWER),
            ATTR_SESSION_ENERGY: data.get(ATTR_SESSION_ENERGY),
            ATTR_SESSION_COST: data.get(ATTR_SESSION_COST),
            ATTR_SOLVE_TIME_MS: data.get(ATTR_SOLVE_TIME_MS),
            ATTR_OCP_STATUS: data.get(ATTR_OCP_STATUS),
            "departure_time": data.get("departure_time"),
            "target_soc_pct": data.get("target_soc_pct"),
            "min_soc_pct": data.get("min_soc_pct"),
            "force_charging": data.get("force_charging"),
            "soc_forecast": json.dumps(data.get("soc_forecast", [])),
            "power_forecast": json.dumps(data.get("power_forecast", [])),
            "price_forecast": json.dumps(data.get("price_forecast", [])),
            "plan_start": data.get("plan_start"),
        }
