"""Persistent plot history storage for the Charging Assistant panel."""
from __future__ import annotations

from typing import Any, Dict, List

from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN, HISTORY_BUFFER_SIZE
from .storage_base import DebouncedJsonStore

HISTORY_SAVE_DELAY_S = 10.0


def storage_key(entry_id: str) -> str:
    """Return the HA storage key for an integration config entry."""
    return f"{DOMAIN}.history.{entry_id}"


def normalize_history(
    raw: List[Dict[str, Any]],
    *,
    maxlen: int = HISTORY_BUFFER_SIZE,
) -> List[Dict[str, Any]]:
    """Validate history points and trim to the in-memory buffer size."""
    result: List[Dict[str, Any]] = []
    for point in raw:
        if not isinstance(point, dict):
            continue
        timestamp = point.get("t")
        if not timestamp:
            continue
        try:
            entry = {
                "t": str(timestamp),
                "soc": float(point.get("soc", 0)),
                "power": float(point.get("power", 0)),
                "car_connected": bool(point.get("car_connected", False)),
            }
        except (TypeError, ValueError):
            continue
        # Price is optional: older persisted points predate price storage, and
        # the value may legitimately be missing (no price entity configured).
        raw_price = point.get("price")
        if raw_price is not None:
            try:
                entry["price"] = float(raw_price)
            except (TypeError, ValueError):
                pass
        result.append(entry)
    if len(result) > maxlen:
        result = result[-maxlen:]
    return result


class PlotHistoryStore:
    """Persist timeline history across restarts and integration reloads."""

    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self._store = DebouncedJsonStore(hass, storage_key(entry_id))

    async def async_load(self, *, maxlen: int = HISTORY_BUFFER_SIZE) -> List[Dict[str, Any]]:
        """Load stored history points, or return an empty list."""
        data = await self._store.async_load()
        if not data:
            return []
        history = data.get("history", [])
        if not isinstance(history, list):
            return []
        return normalize_history(history, maxlen=maxlen)

    @callback
    def async_schedule_save(self, history: List[Dict[str, Any]]) -> None:
        """Debounced save so frequent coordinator updates do not thrash disk."""
        self._store.async_schedule_save(
            lambda: {"history": list(history)},
            HISTORY_SAVE_DELAY_S,
        )

    async def async_save_now(self, history: List[Dict[str, Any]]) -> None:
        """Flush history immediately (e.g. on integration unload)."""
        await self._store.async_save_now({"history": list(history)})
