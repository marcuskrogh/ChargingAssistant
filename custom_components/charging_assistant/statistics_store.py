"""Persistent daily statistics rollups for the Charging Assistant panel."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN, STATISTICS_RETENTION_DAYS
from .storage_base import DebouncedJsonStore

STATISTICS_SAVE_DELAY_S = 30.0


def storage_key(entry_id: str) -> str:
    """Return the HA storage key for daily statistics rollups."""
    return f"{DOMAIN}.statistics.{entry_id}"


def empty_daily_bucket(date_str: str) -> Dict[str, Any]:
    """Return a zeroed daily rollup bucket."""
    return {
        "date": date_str,
        "charging_energy_kwh": 0.0,
        "charging_cost": 0.0,
        "price_sum": 0.0,
        "price_samples": 0,
        "charging_price_sum": 0.0,
        "charging_price_samples": 0,
        "charging_hours": 0.0,
        "connected_hours": 0.0,
        "max_power_kw": 0.0,
        "charging_sessions": 0,
        "price_min": None,
        "price_max": None,
    }


def normalize_daily_rollups(
    raw: List[Dict[str, Any]],
    now: Optional[datetime] = None,
) -> Dict[str, Dict[str, Any]]:
    """Validate, index by date, and prune old daily rollups."""
    result: Dict[str, Dict[str, Any]] = {}
    for item in raw or []:
        if not isinstance(item, dict):
            continue
        date_str = item.get("date")
        if not isinstance(date_str, str) or len(date_str) != 10:
            continue
        try:
            bucket = empty_daily_bucket(date_str)
            bucket["charging_energy_kwh"] = float(item.get("charging_energy_kwh", 0.0))
            bucket["charging_cost"] = float(item.get("charging_cost", 0.0))
            bucket["price_sum"] = float(item.get("price_sum", 0.0))
            bucket["price_samples"] = int(item.get("price_samples", 0))
            bucket["charging_price_sum"] = float(item.get("charging_price_sum", 0.0))
            bucket["charging_price_samples"] = int(item.get("charging_price_samples", 0))
            bucket["charging_hours"] = float(item.get("charging_hours", 0.0))
            bucket["connected_hours"] = float(item.get("connected_hours", 0.0))
            bucket["max_power_kw"] = float(item.get("max_power_kw", 0.0))
            bucket["charging_sessions"] = int(item.get("charging_sessions", 0))
            raw_min = item.get("price_min")
            raw_max = item.get("price_max")
            if raw_min is not None:
                bucket["price_min"] = float(raw_min)
            if raw_max is not None:
                bucket["price_max"] = float(raw_max)
        except (TypeError, ValueError):
            continue
        result[date_str] = bucket

    if now is not None:
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)
        cutoff = (now - timedelta(days=STATISTICS_RETENTION_DAYS)).date().isoformat()
        result = {date: bucket for date, bucket in result.items() if date >= cutoff}
    return result


class DailyStatisticsStore:
    """Persist daily charging statistics rollups across restarts."""

    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self._store = DebouncedJsonStore(hass, storage_key(entry_id))

    async def async_load(self) -> Dict[str, Dict[str, Any]]:
        """Load stored daily rollups keyed by YYYY-MM-DD."""
        data = await self._store.async_load()
        if not data:
            return {}
        daily = data.get("daily", [])
        if not isinstance(daily, list):
            return {}
        return normalize_daily_rollups(daily, now=datetime.now(timezone.utc))

    @callback
    def async_schedule_save(self, daily_rollups: Dict[str, Dict[str, Any]]) -> None:
        """Debounced save so frequent coordinator updates do not thrash disk."""
        daily = [daily_rollups[key] for key in sorted(daily_rollups)]
        self._store.async_schedule_save(
            lambda: {"daily": daily},
            STATISTICS_SAVE_DELAY_S,
        )

    async def async_save_now(self, daily_rollups: Dict[str, Dict[str, Any]]) -> None:
        """Flush rollups immediately (e.g. on integration unload)."""
        daily = [daily_rollups[key] for key in sorted(daily_rollups)]
        await self._store.async_save_now({"daily": daily})
