"""Shared datetime parsing helpers for the Charging Assistant integration."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional


def parse_iso_timestamp(value: Any) -> Optional[datetime]:
    """Parse an ISO timestamp, coercing naive values to UTC."""
    if value is None:
        return None
    try:
        dt = datetime.fromisoformat(str(value))
    except (ValueError, TypeError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def floor_to_grid(now: datetime, dt_s: float) -> datetime:
    """Snap ``now`` down to the most recent fixed wall-clock grid boundary.

    Anchored to local midnight so MPC horizon steps always land on 00:00,
    00:15, 00:30, ... (or whole hours, depending on ``dt_s``) regardless of
    when the update actually runs — e.g. right after a Home Assistant
    restart that lands mid-interval. Electricity prices, departure windows
    and availability windows all live on this same fixed grid.
    """
    if dt_s <= 0:
        return now
    local = now.astimezone()
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
    elapsed = (local - midnight).total_seconds()
    floored = elapsed - (elapsed % dt_s)
    grid_local = midnight + timedelta(seconds=floored)
    return grid_local.astimezone(now.tzinfo) if now.tzinfo else grid_local
