"""Schedule persistence and CRUD for Charging Assistant."""
from __future__ import annotations

from typing import Any, Callable, Dict, List, Optional

from .const import (
    CONF_PERSISTED_SCHEDULES,
    CONF_PERSISTED_SCHEDULE_OVERRIDES,
    CONF_PERSISTED_SCHEDULE_SKIPS,
    CONF_PERSISTED_SKIP_DATES,
    CONF_SCHEDULE_ID,
)
from .schedule_model import (
    get_schedule_override,
    is_schedule_skipped,
    migrate_schedules,
    migrate_skip_dates,
    needs_migration,
    validate_schedule,
    validate_schedule_override,
)

__all__ = ("ScheduleStore",)


class ScheduleStore:
    """Loads, migrates, and mutates recurring departure/away schedules."""

    def __init__(
        self,
        schedules: List[Dict],
        schedule_skips: List[Dict],
        schedule_skip_dates: List[str],
        schedule_overrides: Optional[List[Dict]] = None,
        *,
        needs_persist_migration: bool = False,
        on_changed: Optional[Callable[[], None]] = None,
    ) -> None:
        self._schedules = schedules
        self._schedule_skips = schedule_skips
        self._schedule_skip_dates = schedule_skip_dates
        self._schedule_overrides = list(schedule_overrides or [])
        self._needs_persist_migration = needs_persist_migration
        self._on_changed = on_changed

    @classmethod
    def from_entry_data(
        cls,
        get_value: Callable[[str, Any], Any],
        *,
        on_changed: Optional[Callable[[], None]] = None,
    ) -> "ScheduleStore":
        """Hydrate schedules from config-entry data/options."""
        raw_schedules = list(get_value(CONF_PERSISTED_SCHEDULES, []) or [])
        migrated = False
        if needs_migration(raw_schedules):
            schedules = migrate_schedules(raw_schedules)
            migrated = True
        else:
            schedules = [validate_schedule(s) for s in raw_schedules]

        raw_skips = get_value(CONF_PERSISTED_SCHEDULE_SKIPS, None)
        schedule_skip_dates = list(get_value(CONF_PERSISTED_SKIP_DATES, []) or [])
        if raw_skips is not None:
            schedule_skips = list(raw_skips)
        elif schedule_skip_dates:
            schedule_ids = [
                s[CONF_SCHEDULE_ID] for s in schedules if CONF_SCHEDULE_ID in s
            ]
            schedule_skips = migrate_skip_dates(schedule_skip_dates, schedule_ids)
            migrated = True
        else:
            schedule_skips = []

        schedule_overrides = list(
            get_value(CONF_PERSISTED_SCHEDULE_OVERRIDES, []) or [],
        )

        return cls(
            schedules,
            schedule_skips,
            schedule_skip_dates,
            schedule_overrides,
            needs_persist_migration=migrated,
            on_changed=on_changed,
        )

    @property
    def needs_persist_migration(self) -> bool:
        return self._needs_persist_migration

    @property
    def schedules(self) -> List[Dict]:
        return self._schedules

    @schedules.setter
    def schedules(self, value: List[Dict]) -> None:
        self._schedules = value

    @property
    def schedule_skips(self) -> List[Dict]:
        return self._schedule_skips

    @schedule_skips.setter
    def schedule_skips(self, value: List[Dict]) -> None:
        self._schedule_skips = value

    @property
    def schedule_skip_dates(self) -> List[str]:
        return self._schedule_skip_dates

    @schedule_skip_dates.setter
    def schedule_skip_dates(self, value: List[str]) -> None:
        self._schedule_skip_dates = value

    @property
    def schedule_overrides(self) -> List[Dict]:
        return self._schedule_overrides

    @schedule_overrides.setter
    def schedule_overrides(self, value: List[Dict]) -> None:
        self._schedule_overrides = value

    def persist_fields(self) -> Dict[str, Any]:
        """Config-entry fields owned by this store."""
        return {
            CONF_PERSISTED_SCHEDULES: list(self._schedules),
            CONF_PERSISTED_SCHEDULE_SKIPS: list(self._schedule_skips),
            CONF_PERSISTED_SKIP_DATES: list(self._schedule_skip_dates),
            CONF_PERSISTED_SCHEDULE_OVERRIDES: list(self._schedule_overrides),
        }

    def get_schedules(self) -> List[Dict]:
        return [validate_schedule(s) for s in self._schedules]

    def get_schedule_skips(self) -> List[Dict]:
        return list(self._schedule_skips)

    def get_schedule_skip_dates(self) -> List[str]:
        return list(self._schedule_skip_dates)

    def get_schedule_overrides(self) -> List[Dict]:
        return list(self._schedule_overrides)

    def save_schedules(self, schedules: List[Dict]) -> None:
        self._schedules = [validate_schedule(s) for s in schedules]
        self._notify_changed()

    def skip_schedule_for_date(self, date_str: str) -> None:
        """Skip all schedules for a calendar day (legacy global API)."""
        for sched in self._schedules:
            sid = sched.get(CONF_SCHEDULE_ID)
            if sid and not is_schedule_skipped(sid, date_str, self._schedule_skips):
                self._schedule_skips.append({"schedule_id": sid, "date": date_str})
        if date_str not in self._schedule_skip_dates:
            self._schedule_skip_dates.append(date_str)
            self._schedule_skip_dates.sort()
        self._schedule_skips.sort(key=lambda x: (x["date"], x["schedule_id"]))
        self._notify_changed()

    def resume_schedule_for_date(self, date_str: str) -> None:
        """Re-enable all schedules for a previously skipped day (legacy global API)."""
        self._schedule_skips = [
            s for s in self._schedule_skips if s.get("date") != date_str
        ]
        if date_str in self._schedule_skip_dates:
            self._schedule_skip_dates.remove(date_str)
        self._notify_changed()

    def skip_schedule_occurrence(self, schedule_id: str, date_str: str) -> bool:
        """Skip a single schedule occurrence on a calendar day."""
        if not is_schedule_skipped(schedule_id, date_str, self._schedule_skips):
            self._schedule_skips.append({"schedule_id": schedule_id, "date": date_str})
            self._schedule_skips.sort(key=lambda x: (x["date"], x["schedule_id"]))
            self._notify_changed()
            return True
        return False

    def resume_schedule_occurrence(self, schedule_id: str, date_str: str) -> bool:
        """Re-enable a single schedule occurrence on a calendar day."""
        before = len(self._schedule_skips)
        self._schedule_skips = [
            s for s in self._schedule_skips
            if not (s.get("schedule_id") == schedule_id and s.get("date") == date_str)
        ]
        if len(self._schedule_skips) != before:
            self._notify_changed()
            return True
        return False

    def set_schedule_occurrence_override(self, override: Dict[str, Any]) -> None:
        """Set or replace field overrides for a single schedule occurrence."""
        validated = validate_schedule_override(override)
        schedule_id = validated["schedule_id"]
        date_str = validated["date"]
        existing = get_schedule_override(schedule_id, date_str, self._schedule_overrides)
        if existing:
            merged = dict(existing)
            merged.update(validated)
            validated = validate_schedule_override(merged)
            self._schedule_overrides = [
                o for o in self._schedule_overrides
                if not (o.get("schedule_id") == schedule_id and o.get("date") == date_str)
            ]
        self._schedule_overrides.append(validated)
        self._schedule_overrides.sort(key=lambda x: (x["date"], x["schedule_id"]))
        self._notify_changed()

    def clear_schedule_occurrence_override(self, schedule_id: str, date_str: str) -> bool:
        """Remove per-occurrence overrides for a single schedule on a calendar day."""
        before = len(self._schedule_overrides)
        self._schedule_overrides = [
            o for o in self._schedule_overrides
            if not (o.get("schedule_id") == schedule_id and o.get("date") == date_str)
        ]
        if len(self._schedule_overrides) != before:
            self._notify_changed()
            return True
        return False

    def _notify_changed(self) -> None:
        if self._on_changed:
            self._on_changed()
