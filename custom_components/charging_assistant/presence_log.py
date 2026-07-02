"""Long-horizon plugged-in presence log for self-learning schedules.

Keeps an extended (months-long) event log of the car-connected sensor,
independent of the 7-day plot history buffer. Two kinds of events land here:

- transition events, recorded the moment the sensor flips, and
- heartbeat events, recorded on the locked quarter-hour wall-clock grid
  (00:00, 00:15, 00:30, ...).

Heartbeats let the learner tell "state held for hours" apart from "Home
Assistant was off for hours": reconstruction treats any gap longer than
``PRESENCE_MAX_GAP_S`` as unknown instead of extrapolating the last state.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store

from .const import DOMAIN, PRESENCE_MAX_EVENTS, PRESENCE_RETENTION_DAYS

STORAGE_VERSION = 1
PRESENCE_SAVE_DELAY_S = 30.0
# Same-state events closer together than this are thinned out so heartbeats
# do not bloat the log (transitions always change state, so they always land).
# Slightly under the locked 15-min heartbeat grid so every quarter-hour
# sample is kept.
MIN_SAME_STATE_SPACING_S = 12 * 60


def storage_key(entry_id: str) -> str:
    """Return the HA storage key for the presence event log."""
    return f"{DOMAIN}.presence.{entry_id}"


def model_storage_key(entry_id: str) -> str:
    """Return the HA storage key for the trained presence model."""
    return f"{DOMAIN}.presence_model.{entry_id}"


def parse_event_ts(value: Any) -> Optional[datetime]:
    """Parse an event timestamp, coercing naive values to UTC."""
    try:
        dt = datetime.fromisoformat(str(value))
    except (ValueError, TypeError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def normalize_events(
    raw: List[Dict[str, Any]],
    now: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """Validate, sort, and prune persisted presence events."""
    parsed: List[tuple] = []
    for event in raw or []:
        if not isinstance(event, dict):
            continue
        ts = parse_event_ts(event.get("t"))
        if ts is None:
            continue
        parsed.append((ts, bool(event.get("connected", False))))
    parsed.sort(key=lambda item: item[0])

    if now is not None and now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    if now is not None:
        cutoff = now - timedelta(days=PRESENCE_RETENTION_DAYS)
        parsed = [item for item in parsed if item[0] >= cutoff]

    if len(parsed) > PRESENCE_MAX_EVENTS:
        parsed = parsed[-PRESENCE_MAX_EVENTS:]

    return [{"t": ts.isoformat(), "connected": connected} for ts, connected in parsed]


class PresenceLog:
    """Store-backed plugged-in event log with debounced persistence."""

    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self._store = Store(hass, STORAGE_VERSION, storage_key(entry_id))
        self._events: List[Dict[str, Any]] = []
        self._last_dt: Optional[datetime] = None
        self._last_state: Optional[bool] = None

    async def async_load(self) -> List[Dict[str, Any]]:
        """Load persisted events into memory."""
        data = await self._store.async_load()
        raw = data.get("events", []) if isinstance(data, dict) else []
        self._events = normalize_events(raw if isinstance(raw, list) else [])
        if self._events:
            self._last_dt = parse_event_ts(self._events[-1]["t"])
            self._last_state = bool(self._events[-1]["connected"])
        return list(self._events)

    def record(self, connected: bool, now: datetime) -> bool:
        """Append a presence sample; returns True when an event was stored.

        Transitions are always stored; repeated same-state samples are thinned
        to at most one per ``MIN_SAME_STATE_SPACING_S`` (heartbeats).
        """
        connected = bool(connected)
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)

        if self._last_dt is not None:
            delta_s = (now - self._last_dt).total_seconds()
            if delta_s < 0:
                return False
            if self._last_state == connected and delta_s < MIN_SAME_STATE_SPACING_S:
                return False

        self._events.append({"t": now.isoformat(), "connected": connected})
        self._last_dt = now
        self._last_state = connected
        self._prune(now)
        self.async_schedule_save()
        return True

    def _prune(self, now: datetime) -> None:
        cutoff = (now - timedelta(days=PRESENCE_RETENTION_DAYS)).isoformat()
        drop = 0
        for event in self._events:
            if event["t"] >= cutoff:
                break
            drop += 1
        if len(self._events) - drop > PRESENCE_MAX_EVENTS:
            drop = len(self._events) - PRESENCE_MAX_EVENTS
        if drop:
            del self._events[:drop]

    def events(self) -> List[Dict[str, Any]]:
        """Return a copy of the in-memory event list (oldest first)."""
        return list(self._events)

    def stats(self, now: datetime) -> Dict[str, Any]:
        """Summary of the log for UI status display."""
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)
        span_days = 0.0
        if self._events:
            first = parse_event_ts(self._events[0]["t"])
            if first is not None:
                span_days = max(0.0, (now - first).total_seconds() / 86400.0)
        return {
            "events": len(self._events),
            "span_days": round(span_days, 2),
        }

    @callback
    def async_schedule_save(self) -> None:
        """Debounced save so frequent samples do not thrash disk."""
        self._store.async_delay_save(
            lambda: {"events": list(self._events)},
            PRESENCE_SAVE_DELAY_S,
        )

    async def async_save_now(self) -> None:
        """Flush events immediately (e.g. on integration unload)."""
        await self._store.async_save({"events": list(self._events)})


class PresenceModelStore:
    """Persist the trained weekly presence model across restarts."""

    def __init__(self, hass: HomeAssistant, entry_id: str) -> None:
        self._store = Store(hass, STORAGE_VERSION, model_storage_key(entry_id))

    async def async_load(self) -> Optional[Dict[str, Any]]:
        data = await self._store.async_load()
        if not isinstance(data, dict):
            return None
        model = data.get("model")
        return model if isinstance(model, dict) else None

    async def async_save(self, model: Dict[str, Any]) -> None:
        await self._store.async_save({"model": dict(model)})
