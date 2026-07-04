"""Shared Home Assistant Store wrapper with debounced saves."""
from __future__ import annotations

from typing import Any, Callable

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store

STORAGE_VERSION = 1


class DebouncedJsonStore:
    """Thin wrapper around HA Store with debounced async_save."""

    def __init__(self, hass: HomeAssistant, key: str, version: int = STORAGE_VERSION) -> None:
        self._store = Store(hass, version, key)

    async def async_load(self) -> Any:
        """Load persisted JSON payload, or None when empty."""
        return await self._store.async_load()

    @callback
    def async_schedule_save(
        self,
        payload_builder: Callable[[], Any],
        delay_s: float,
    ) -> None:
        """Debounced save so frequent updates do not thrash disk."""
        self._store.async_delay_save(payload_builder, delay_s)

    async def async_save_now(self, payload: Any) -> None:
        """Flush payload immediately (e.g. on integration unload)."""
        await self._store.async_save(payload)
