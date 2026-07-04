"""Shared datetime parsing helpers for the Charging Assistant integration."""
from __future__ import annotations

from datetime import datetime, timezone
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
