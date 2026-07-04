"""Shared config-entry persistence for Charging Assistant."""
from __future__ import annotations

from typing import Any, Dict

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .config_runtime import CONFIG_UPDATE_KEYS, UPDATE_CONFIG_CONF_MAP

__all__ = (
    "CONFIG_UPDATE_KEYS",
    "UPDATE_CONFIG_CONF_MAP",
    "persist_config_updates",
    "persist_entry_fields",
)


def persist_config_updates(
    hass: HomeAssistant,
    entry: ConfigEntry,
    updates: Dict[str, Any],
) -> None:
    """Persist tuning/config updates from panel or entity platforms."""
    if not updates:
        return
    new_data = {**entry.data}
    for key, value in updates.items():
        conf_key = UPDATE_CONFIG_CONF_MAP.get(key)
        if conf_key is not None:
            new_data[conf_key] = value
    hass.config_entries.async_update_entry(entry, data=new_data)


def persist_entry_fields(
    hass: HomeAssistant,
    entry: ConfigEntry,
    fields: Dict[str, Any],
) -> None:
    """Merge runtime fields into the config entry."""
    if not fields:
        return
    hass.config_entries.async_update_entry(entry, data={**entry.data, **fields})
