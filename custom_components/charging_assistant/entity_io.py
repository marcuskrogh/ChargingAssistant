"""Home Assistant entity read/write helpers for Charging Assistant."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from dataclasses import dataclass
from typing import Any, List, Optional, Tuple

import numpy as np

from homeassistant.core import HomeAssistant

from .const import CHARGER_SWITCH_ON_THRESHOLD_KW, DEFAULT_CAR_TELEMETRY_STALE_SECONDS

from .electricity_price import extract_currency

_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class CarLinkSnapshot:
    """Result of reading the optional car telemetry link binary_sensor."""

    online: bool
    detail: str
    stale_age_s: Optional[float] = None


class EntityIO:
    """Reads sensors and writes charger commands for the coordinator."""

    def __init__(
        self,
        hass: HomeAssistant,
        *,
        soc_sensor: str = "",
        car_connected_sensor: str = "",
        at_home_sensor: str = "",
        car_telemetry_link_sensor: str = "",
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
        self.at_home_sensor = at_home_sensor
        self.car_telemetry_link_sensor = car_telemetry_link_sensor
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

    def is_car_reachable(
        self,
        *,
        manual_soc_pct: Optional[float],
        stale_seconds: Optional[float] = None,
    ) -> bool:
        """True when live car telemetry is available."""
        if manual_soc_pct is not None:
            return True
        threshold = (
            float(stale_seconds)
            if stale_seconds is not None
            else float(DEFAULT_CAR_TELEMETRY_STALE_SECONDS)
        )
        link = self.read_car_link(
            stale_seconds=threshold,
            now=datetime.now(timezone.utc),
        )
        if link is not None:
            return link.online
        soc = self.read_soc_telemetry(stale_seconds=threshold, now=datetime.now(timezone.utc))
        return soc is not None and soc[2]

    def read_car_online(self) -> Optional[bool]:
        """Return link state when configured, else None. Prefer read_car_link()."""
        link = self.read_car_link(
            stale_seconds=float(DEFAULT_CAR_TELEMETRY_STALE_SECONDS),
            now=datetime.now(timezone.utc),
        )
        if link is None:
            return None
        return link.online

    def read_car_link(
        self,
        *,
        stale_seconds: float,
        now: datetime,
    ) -> Optional[CarLinkSnapshot]:
        """Read configured car telemetry link binary_sensor.

        Returns None when unconfigured. Users typically create this entity in
        YAML (template binary_sensor) from their car integration's raw signals.
        """
        if not self.car_telemetry_link_sensor:
            return None

        entity_id = self.car_telemetry_link_sensor
        state = self.hass.states.get(entity_id)
        if state is None or state.state in ("unknown", "unavailable"):
            return CarLinkSnapshot(online=False, detail="Not connected")

        # Trust the configured link sensor's on/off state. Template binary_sensors
        # only bump last_updated when the computed state changes, so a car that
        # stays in range can read "on" for hours while last_updated looks stale.
        # Encode freshness in the template itself when needed (see README).
        online = state.state == "on"
        stale_age_s = self._entity_age_seconds(state, now)
        return CarLinkSnapshot(
            online=online,
            detail="Connected" if online else "Not connected",
            stale_age_s=stale_age_s,
        )

    def _entity_age_seconds(self, state: Any, now: datetime) -> Optional[float]:
        last_seen = getattr(state, "last_updated", None) or getattr(state, "last_changed", None)
        if last_seen is None:
            return None
        if last_seen.tzinfo is None:
            last_seen = last_seen.replace(tzinfo=timezone.utc)
        now_cmp = now if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)
        return max(0.0, (now_cmp - last_seen.astimezone(now_cmp.tzinfo)).total_seconds())

    def read_at_home(self) -> Optional[bool]:
        """Read at-home from a binary_sensor (on=home) or device_tracker (home=home)."""
        if not self.at_home_sensor:
            return None
        state = self.hass.states.get(self.at_home_sensor)
        if state is None or state.state in ("unknown", "unavailable"):
            return None
        domain = self.at_home_sensor.split(".")[0]
        if domain == "binary_sensor":
            return state.state == "on"
        if domain == "device_tracker":
            return state.state == "home"
        return state.state == "on"

    def read_soc_telemetry(
        self,
        *,
        stale_seconds: float,
        now: datetime,
    ) -> Optional[Tuple[float, datetime, bool]]:
        """Return (soc_pct, last_seen, fresh) when a SoC sensor exists."""
        if not self.soc_sensor:
            return None
        state = self.hass.states.get(self.soc_sensor)
        if state is None or state.state in ("unknown", "unavailable"):
            return None
        try:
            soc = float(np.clip(float(state.state), 0.0, 100.0))
        except (ValueError, TypeError):
            return None
        last_seen = getattr(state, "last_updated", None) or getattr(state, "last_changed", None)
        if last_seen is None:
            return soc, None, True
        if last_seen.tzinfo is None:
            last_seen = last_seen.replace(tzinfo=timezone.utc)
        now_cmp = now if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)
        age = (now_cmp - last_seen.astimezone(now_cmp.tzinfo)).total_seconds()
        return soc, last_seen, age <= stale_seconds

    def read_charger_active(self) -> Optional[bool]:
        """Return whether the charger entity reports active output, when readable."""
        if not self.charger_entity:
            return None
        state = self.hass.states.get(self.charger_entity)
        if state is None or state.state in ("unknown", "unavailable"):
            return None
        domain = self.charger_entity.split(".")[0]
        if domain == "switch":
            return state.state == "on"
        if domain in ("number", "input_number"):
            try:
                return float(state.state) > 0.05
            except (ValueError, TypeError):
                return None
        return None

    def _read_binary_state(self, entity_id: str) -> Optional[bool]:
        state = self.hass.states.get(entity_id)
        if state is None or state.state in ("unknown", "unavailable"):
            return None
        return state.state == "on"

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

    def charger_is_switch(self) -> bool:
        """True when the configured charger entity is a switch (on/off only)."""
        return bool(self.charger_entity) and self.charger_entity.split(".")[0] == "switch"

    def effective_charging_power(self, planned_kw: float) -> float:
        """Map MPC-planned power to what the hardware can actually deliver.

        Switch chargers cannot regulate kW — any positive plan becomes max power.
        Number/input_number entities pass the planned value through (clipped).
        """
        if self.charger_is_switch():
            if planned_kw > CHARGER_SWITCH_ON_THRESHOLD_KW:
                return self.max_charge_power
            return 0.0
        return float(np.clip(planned_kw, 0.0, self.max_charge_power))

    def binarize_power_schedule(self, schedule: List[float]) -> List[float]:
        """Convert an MPC power schedule to hardware-realistic values for display."""
        if not self.charger_is_switch():
            return list(schedule)
        threshold = CHARGER_SWITCH_ON_THRESHOLD_KW
        max_kw = self.max_charge_power
        return [max_kw if p > threshold else 0.0 for p in schedule]

    async def apply_charging_power(self, power_kw: float) -> None:
        """Send charging command to the charger entity. Silent no-op when unconfigured."""
        if not self.charger_entity:
            return
        domain = self.charger_entity.split(".")[0]
        try:
            if domain == "switch":
                if power_kw > CHARGER_SWITCH_ON_THRESHOLD_KW:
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
        at_home_sensor: Optional[str] = None,
        car_telemetry_link_sensor: Optional[str] = None,
        car_link_source: Optional[str] = None,
        car_online_sensor: Optional[str] = None,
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
        if at_home_sensor is not None:
            self.at_home_sensor = at_home_sensor
        link_sensor = (
            car_telemetry_link_sensor
            if car_telemetry_link_sensor is not None
            else car_link_source
            if car_link_source is not None
            else car_online_sensor
        )
        if link_sensor is not None:
            self.car_telemetry_link_sensor = link_sensor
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
