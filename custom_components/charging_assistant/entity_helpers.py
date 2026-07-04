"""Shared helpers for Charging Assistant entity platforms."""
from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import CONF_EV_NAME, DOMAIN
from .coordinator import ChargingAssistantCoordinator


def get_coordinator(hass: HomeAssistant, entry: ConfigEntry) -> ChargingAssistantCoordinator:
    """Return the coordinator for a config entry."""
    return hass.data[DOMAIN][entry.entry_id]["coordinator"]


def get_ev_name(entry: ConfigEntry) -> str:
    """Return the configured EV display name."""
    return entry.data.get(CONF_EV_NAME, "EV")
