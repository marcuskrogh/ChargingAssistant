"""Home Assistant entity read/write helpers for Charging Assistant."""
from __future__ import annotations

import logging
from typing import Any, List, Optional

import numpy as np

from homeassistant.core import HomeAssistant

from .electricity_price import extract_currency

_LOGGER = logging.getLogger(__name__)


class EntityIO:
    """Reads sensors and writes charger commands for the coordinator."""

    def __init__(
        self,
        hass: HomeAssistant,
        *,
        soc_sensor: str = "",
        car_connected_sensor: str = "",
        charger_entity: str = "",
        price_entity: str = "",
        price_net_tariff: float = 0.0,
        price_spot_surcharge: float = 0.0,
        max_charge_power: float = 11.0,
        currency: str = "",
    ) -> None:
        self.hass = hass
        self.soc_sensor = soc_sensor
        self.car_connected_sensor = car_connected_sensor
        self.charger_entity = charger_entity
        self.price_entity = price_entity
        self.price_net_tariff = price_net_tariff
        self.price_spot_surcharge = price_spot_surcharge
        self.max_charge_power = max_charge_power
        self.currency = currency

    def read_soc(
        self,
        *,
        current_soc_pct: float,
        manual_soc_pct: Optional[float],
    ) -> float:
        """Read SoC sensor, return percent (0-100). Falls back to manual override then last known."""
        if self.soc_sensor:
            state = self.hass.states.get(self.soc_sensor)
            if state is not None and state.state not in ("unknown", "unavailable"):
                try:
                    return float(np.clip(float(state.state), 0.0, 100.0))
                except (ValueError, TypeError):
                    pass
        if manual_soc_pct is not None:
            return manual_soc_pct
        return current_soc_pct

    def is_car_reachable(self, *, manual_soc_pct: Optional[float]) -> bool:
        """True when SoC is available from a sensor or manual override."""
        if manual_soc_pct is not None:
            return True
        if self.soc_sensor:
            state = self.hass.states.get(self.soc_sensor)
            if state is not None and state.state not in ("unknown", "unavailable"):
                try:
                    float(state.state)
                    return True
                except (ValueError, TypeError):
                    pass
        return False

    def read_car_connected(self, *, last_known: bool) -> bool:
        """Read car-connected binary sensor. Assumes connected when no sensor is configured."""
        if not self.car_connected_sensor:
            return True
        state = self.hass.states.get(self.car_connected_sensor)
        if state is None or state.state in ("unknown", "unavailable"):
            return last_known
        return state.state == "on"

    def read_presence_sample(self) -> Optional[bool]:
        """Current plugged-in state for the learner, or None when unknown."""
        if not self.car_connected_sensor:
            return None
        state = self.hass.states.get(self.car_connected_sensor)
        if state is None or state.state in ("unknown", "unavailable"):
            return None
        return state.state == "on"

    async def apply_charging_power(self, power_kw: float) -> None:
        """Send charging command to the charger entity. Silent no-op when unconfigured."""
        if not self.charger_entity:
            return
        domain = self.charger_entity.split(".")[0]
        try:
            if domain == "switch":
                if power_kw > 0.01:
                    await self.hass.services.async_call(
                        "switch", "turn_on", {"entity_id": self.charger_entity}
                    )
                else:
                    await self.hass.services.async_call(
                        "switch", "turn_off", {"entity_id": self.charger_entity}
                    )
            elif domain in ("number", "input_number"):
                val = float(np.clip(power_kw, 0.0, self.max_charge_power))
                await self.hass.services.async_call(
                    domain,
                    "set_value",
                    {"entity_id": self.charger_entity, "value": round(val, 2)},
                )
        except Exception as exc:
            _LOGGER.warning("Charging Assistant: failed to apply charging command: %s", exc)

    def read_current_price(
        self,
        *,
        price_forecast: List[float],
        current_price: Optional[float],
    ) -> Optional[float]:
        """Read the current electricity price from forecast or configured entity."""
        if price_forecast:
            return price_forecast[0]
        if not self.price_entity:
            return current_price
        state = self.hass.states.get(self.price_entity)
        if state is None or state.state in ("unknown", "unavailable"):
            return current_price
        adder = self.price_net_tariff + self.price_spot_surcharge
        try:
            return max(0.0, float(state.state) + adder)
        except (ValueError, TypeError):
            attrs = getattr(state, "attributes", None) or {}
            spot = attrs.get("current_price")
            if spot is not None:
                try:
                    return max(0.0, float(spot) + adder)
                except (ValueError, TypeError):
                    pass
            return current_price

    def get_currency(self) -> str:
        """Return the display currency symbol (config override or auto-detect)."""
        if self.currency:
            return self.currency
        if self.price_entity:
            state = self.hass.states.get(self.price_entity)
            return extract_currency(state)
        return "€"

    def update_config(
        self,
        *,
        soc_sensor: Optional[str] = None,
        car_connected_sensor: Optional[str] = None,
        charger_entity: Optional[str] = None,
        price_entity: Optional[str] = None,
        price_net_tariff: Optional[float] = None,
        price_spot_surcharge: Optional[float] = None,
        max_charge_power: Optional[float] = None,
        currency: Optional[str] = None,
    ) -> None:
        """Refresh entity bindings after a config update."""
        if soc_sensor is not None:
            self.soc_sensor = soc_sensor
        if car_connected_sensor is not None:
            self.car_connected_sensor = car_connected_sensor
        if charger_entity is not None:
            self.charger_entity = charger_entity
        if price_entity is not None:
            self.price_entity = price_entity
        if price_net_tariff is not None:
            self.price_net_tariff = price_net_tariff
        if price_spot_surcharge is not None:
            self.price_spot_surcharge = price_spot_surcharge
        if max_charge_power is not None:
            self.max_charge_power = max_charge_power
        if currency is not None:
            self.currency = currency
