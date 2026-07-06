"""Persistent daily statistics rollups for the Charging Assistant panel."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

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


def empty_monthly_bucket(month_str: str) -> Dict[str, Any]:
    """Return a zeroed monthly rollup bucket (internal storage shape)."""
    return {
        "month": month_str,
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


def _normalize_rollup_bucket(
    item: Dict[str, Any],
    *,
    key_field: str,
    key_len: int,
    empty_factory,
) -> Optional[Dict[str, Any]]:
    key = item.get(key_field)
    if not isinstance(key, str) or len(key) != key_len:
        return None
    try:
        bucket = empty_factory(key)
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
        return None
    return bucket


def normalize_daily_rollups(
    raw: List[Dict[str, Any]],
    now: Optional[datetime] = None,
) -> Dict[str, Dict[str, Any]]:
    """Validate, index by date, and prune old daily rollups."""
    result: Dict[str, Dict[str, Any]] = {}
    for item in raw or []:
        if not isinstance(item, dict):
            continue
        bucket = _normalize_rollup_bucket(
            item,
            key_field="date",
            key_len=10,
            empty_factory=empty_daily_bucket,
        )
        if bucket is not None:
            result[bucket["date"]] = bucket

    if now is not None:
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)
        cutoff = (now - timedelta(days=STATISTICS_RETENTION_DAYS)).date().isoformat()
        result = {date: bucket for date, bucket in result.items() if date >= cutoff}
    return result


def normalize_monthly_rollups(
    raw: List[Dict[str, Any]],
) -> Dict[str, Dict[str, Any]]:
    """Validate and index monthly rollup buckets by YYYY-MM."""
    result: Dict[str, Dict[str, Any]] = {}
    for item in raw or []:
        if not isinstance(item, dict):
            continue
        bucket = _normalize_rollup_bucket(
            item,
            key_field="month",
            key_len=7,
            empty_factory=empty_monthly_bucket,
        )
        if bucket is not None:
            result[bucket["month"]] = bucket
    return result


def _combine_rollup_buckets(buckets: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Sum rollup buckets (daily or monthly internal shape)."""
    totals = {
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
    for bucket in buckets:
        totals["charging_energy_kwh"] += float(bucket.get("charging_energy_kwh", 0.0))
        totals["charging_cost"] += float(bucket.get("charging_cost", 0.0))
        totals["price_sum"] += float(bucket.get("price_sum", 0.0))
        totals["price_samples"] += int(bucket.get("price_samples", 0))
        totals["charging_price_sum"] += float(bucket.get("charging_price_sum", 0.0))
        totals["charging_price_samples"] += int(bucket.get("charging_price_samples", 0))
        totals["charging_hours"] += float(bucket.get("charging_hours", 0.0))
        totals["connected_hours"] += float(bucket.get("connected_hours", 0.0))
        totals["max_power_kw"] = max(totals["max_power_kw"], float(bucket.get("max_power_kw", 0.0)))
        totals["charging_sessions"] += int(bucket.get("charging_sessions", 0))
        bmin = bucket.get("price_min")
        bmax = bucket.get("price_max")
        if bmin is not None:
            totals["price_min"] = (
                bmin if totals["price_min"] is None else min(float(totals["price_min"]), float(bmin))
            )
        if bmax is not None:
            totals["price_max"] = (
                bmax if totals["price_max"] is None else max(float(totals["price_max"]), float(bmax))
            )
    return totals


def rollup_dailies_to_month(
    month_key: str,
    daily_rollups: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    """Sum daily buckets belonging to one calendar month."""
    buckets = [
        bucket
        for date_str, bucket in daily_rollups.items()
        if date_str.startswith(f"{month_key}-")
    ]
    totals = _combine_rollup_buckets(buckets)
    month_bucket = empty_monthly_bucket(month_key)
    month_bucket.update(totals)
    return month_bucket


def _current_month_key(now: datetime) -> str:
    local = now.astimezone()
    return f"{local.year:04d}-{local.month:02d}"


def _months_with_daily_activity(
    daily_rollups: Dict[str, Dict[str, Any]],
) -> List[str]:
    months: set[str] = set()
    for date_str, bucket in daily_rollups.items():
        energy = float(bucket.get("charging_energy_kwh", 0.0))
        connected = float(bucket.get("connected_hours", 0.0))
        sessions = int(bucket.get("charging_sessions", 0))
        if energy > 0.0001 or connected > 0.0001 or sessions > 0:
            months.add(date_str[:7])
    return sorted(months)


def backfill_monthly_rollups(
    daily_rollups: Dict[str, Dict[str, Any]],
    monthly_rollups: Dict[str, Dict[str, Any]],
    *,
    now: datetime,
) -> Dict[str, Dict[str, Any]]:
    """Backfill missing complete months and refresh the current month from dailies."""
    result = dict(monthly_rollups)
    current = _current_month_key(now)

    for month_key in _months_with_daily_activity(daily_rollups):
        if month_key == current or month_key not in result:
            result[month_key] = rollup_dailies_to_month(month_key, daily_rollups)

    result[current] = rollup_dailies_to_month(current, daily_rollups)
    return result


def update_current_month_rollup(
    daily_rollups: Dict[str, Dict[str, Any]],
    monthly_rollups: Dict[str, Dict[str, Any]],
    *,
    now: datetime,
) -> Dict[str, Dict[str, Any]]:
    """Recompute only the in-progress calendar month from daily buckets."""
    result = dict(monthly_rollups)
    current = _current_month_key(now)
    result[current] = rollup_dailies_to_month(current, daily_rollups)
    return result


def _serialize_store_payload(
    daily_rollups: Dict[str, Dict[str, Any]],
    monthly_rollups: Dict[str, Dict[str, Any]],
) -> Dict[str, List[Dict[str, Any]]]:
    return {
        "daily": [daily_rollups[key] for key in sorted(daily_rollups)],
        "monthly": [monthly_rollups[key] for key in sorted(monthly_rollups)],
    }


class DailyStatisticsStore:
    """Persist daily charging statistics rollups across restarts."""

    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self._store = DebouncedJsonStore(hass, storage_key(entry_id))

    async def async_load(self) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, Dict[str, Any]]]:
        """Load stored daily and monthly rollups keyed by date / YYYY-MM."""
        now = datetime.now(timezone.utc)
        data = await self._store.async_load()
        if not data:
            return {}, {}
        daily_raw = data.get("daily", [])
        if not isinstance(daily_raw, list):
            daily_raw = []
        daily = normalize_daily_rollups(daily_raw, now=now)
        monthly = normalize_monthly_rollups(data.get("monthly", []))
        monthly = backfill_monthly_rollups(daily, monthly, now=now)
        return daily, monthly

    @callback
    def async_schedule_save(
        self,
        daily_rollups: Dict[str, Dict[str, Any]],
        monthly_rollups: Dict[str, Dict[str, Any]],
    ) -> None:
        """Debounced save so frequent coordinator updates do not thrash disk."""
        payload = _serialize_store_payload(daily_rollups, monthly_rollups)
        self._store.async_schedule_save(
            lambda: payload,
            STATISTICS_SAVE_DELAY_S,
        )

    async def async_save_now(
        self,
        daily_rollups: Dict[str, Dict[str, Any]],
        monthly_rollups: Dict[str, Dict[str, Any]],
    ) -> None:
        """Flush rollups immediately (e.g. on integration unload)."""
        await self._store.async_save_now(
            _serialize_store_payload(daily_rollups, monthly_rollups),
        )
