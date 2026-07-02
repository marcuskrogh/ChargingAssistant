"""Schedule data model: validation, migration, and occurrence helpers."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Union

from .const import (
    CONF_SCHEDULE_AWAY_END,
    CONF_SCHEDULE_AWAY_START,
    CONF_SCHEDULE_DATETIME,
    CONF_SCHEDULE_DAYS,
    CONF_SCHEDULE_DEPARTURE_AT_START,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_RECURRING,
    CONF_SCHEDULE_TARGET_SOC,
    CONF_SCHEDULE_TIME,
    CONF_SCHEDULE_TYPE,
    SCHEDULE_TYPE_AWAY,
    SCHEDULE_TYPE_DEPARTURE,
)

SKIP_SCHEDULE_ID = "schedule_id"
SKIP_DATE = "date"


def _new_id() -> str:
    return str(uuid.uuid4())


def _is_legacy_schedule(sched: dict) -> bool:
    return CONF_SCHEDULE_TYPE not in sched


def needs_migration(raw: list) -> bool:
    return any(_is_legacy_schedule(s) for s in (raw or []))


def migrate_schedules(raw: list) -> list:
    """Convert legacy combined rows into typed departure/away schedules."""
    if not raw:
        return []
    if not needs_migration(raw):
        return [validate_schedule(s) for s in raw]

    result: List[Dict[str, Any]] = []
    for sched in raw:
        if not _is_legacy_schedule(sched):
            result.append(validate_schedule(sched))
            continue

        enabled = sched.get(CONF_SCHEDULE_ENABLED, True)
        days = sched.get(CONF_SCHEDULE_DAYS, list(range(7)))
        time_str = sched.get(CONF_SCHEDULE_TIME, "07:00")
        target_soc = sched.get(CONF_SCHEDULE_TARGET_SOC, 80)

        departure = {
            CONF_SCHEDULE_ID: _new_id(),
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_ENABLED: enabled,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_DAYS: days,
            CONF_SCHEDULE_TIME: time_str,
            CONF_SCHEDULE_TARGET_SOC: target_soc,
        }
        result.append(validate_schedule(departure))

        away_start = sched.get(CONF_SCHEDULE_AWAY_START)
        away_end = sched.get(CONF_SCHEDULE_AWAY_END)
        if away_start and away_end:
            away = {
                CONF_SCHEDULE_ID: _new_id(),
                CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
                CONF_SCHEDULE_ENABLED: enabled,
                CONF_SCHEDULE_DAYS: days,
                CONF_SCHEDULE_AWAY_START: away_start,
                CONF_SCHEDULE_AWAY_END: away_end,
            }
            result.append(validate_schedule(away))

    return result


def migrate_skip_dates(old_skip_dates: list, schedule_ids: list) -> list:
    """Convert global skip dates to per-schedule skip exceptions."""
    skips: List[Dict[str, str]] = []
    for date_str in sorted(old_skip_dates or []):
        for sid in schedule_ids:
            skips.append({SKIP_SCHEDULE_ID: sid, SKIP_DATE: date_str})
    return skips


def validate_schedule(sched: dict) -> dict:
    """Normalize and validate a single schedule dict."""
    out = dict(sched)

    if CONF_SCHEDULE_ID not in out:
        out[CONF_SCHEDULE_ID] = _new_id()

    sched_type = out.get(CONF_SCHEDULE_TYPE, SCHEDULE_TYPE_DEPARTURE)
    out[CONF_SCHEDULE_TYPE] = sched_type
    out[CONF_SCHEDULE_ENABLED] = bool(out.get(CONF_SCHEDULE_ENABLED, True))

    if sched_type == SCHEDULE_TYPE_DEPARTURE:
        recurring = bool(out.get(CONF_SCHEDULE_RECURRING, True))
        out[CONF_SCHEDULE_RECURRING] = recurring
        out[CONF_SCHEDULE_TARGET_SOC] = float(out.get(CONF_SCHEDULE_TARGET_SOC, 80))
        if recurring:
            days = out.get(CONF_SCHEDULE_DAYS, list(range(7)))
            out[CONF_SCHEDULE_DAYS] = [int(d) for d in days]
            out[CONF_SCHEDULE_TIME] = str(out.get(CONF_SCHEDULE_TIME, "07:00"))
        else:
            out[CONF_SCHEDULE_DATETIME] = str(out[CONF_SCHEDULE_DATETIME])
    elif sched_type == SCHEDULE_TYPE_AWAY:
        days = out.get(CONF_SCHEDULE_DAYS, list(range(7)))
        out[CONF_SCHEDULE_DAYS] = [int(d) for d in days]
        out[CONF_SCHEDULE_AWAY_START] = str(out.get(CONF_SCHEDULE_AWAY_START, "08:00"))
        out[CONF_SCHEDULE_AWAY_END] = str(out.get(CONF_SCHEDULE_AWAY_END, "16:00"))
        # Optional: require the car charged for the away period. When set, the
        # MPC gets a departure constraint (target_soc) at away_start; when not,
        # only the standing minimum-SoC bound applies.
        departure_at_start = bool(out.get(CONF_SCHEDULE_DEPARTURE_AT_START, False))
        out[CONF_SCHEDULE_DEPARTURE_AT_START] = departure_at_start
        if departure_at_start:
            out[CONF_SCHEDULE_TARGET_SOC] = float(out.get(CONF_SCHEDULE_TARGET_SOC, 80))
        else:
            out.pop(CONF_SCHEDULE_TARGET_SOC, None)

    return out


def is_schedule_skipped(schedule_id: str, date_str: str, skips: list) -> bool:
    for skip in skips or []:
        if skip.get(SKIP_SCHEDULE_ID) == schedule_id and skip.get(SKIP_DATE) == date_str:
            return True
    return False


def schedule_occurrences(
    sched: dict,
    start_date: Union[date, datetime],
    num_days: int,
) -> List[Dict[str, Any]]:
    """Expand a schedule to concrete occurrences in [start_date, start_date + num_days)."""
    if isinstance(start_date, datetime):
        start_date = start_date.date()

    if _is_legacy_schedule(sched):
        sched = migrate_schedules([sched])[0]
    else:
        sched = validate_schedule(sched)

    if not sched.get(CONF_SCHEDULE_ENABLED, True):
        return []

    sched_type = sched[CONF_SCHEDULE_TYPE]
    schedule_id = sched[CONF_SCHEDULE_ID]
    occurrences: List[Dict[str, Any]] = []

    for offset in range(num_days):
        d = start_date + timedelta(days=offset)
        date_str = d.strftime("%Y-%m-%d")

        if sched_type == SCHEDULE_TYPE_DEPARTURE:
            recurring = sched.get(CONF_SCHEDULE_RECURRING, True)
            if recurring:
                if d.weekday() not in sched.get(CONF_SCHEDULE_DAYS, []):
                    continue
                occurrences.append({
                    SKIP_SCHEDULE_ID: schedule_id,
                    SKIP_DATE: date_str,
                    CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
                    CONF_SCHEDULE_TIME: sched.get(CONF_SCHEDULE_TIME, "07:00"),
                    CONF_SCHEDULE_TARGET_SOC: sched.get(CONF_SCHEDULE_TARGET_SOC),
                })
            else:
                dt_str = sched.get(CONF_SCHEDULE_DATETIME, "")
                try:
                    dep_dt = datetime.fromisoformat(dt_str)
                except (ValueError, TypeError):
                    continue
                if dep_dt.date() != d:
                    continue
                occurrences.append({
                    SKIP_SCHEDULE_ID: schedule_id,
                    SKIP_DATE: date_str,
                    CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
                    CONF_SCHEDULE_TIME: dep_dt.strftime("%H:%M"),
                    CONF_SCHEDULE_TARGET_SOC: sched.get(CONF_SCHEDULE_TARGET_SOC),
                    CONF_SCHEDULE_DATETIME: dt_str,
                })
        elif sched_type == SCHEDULE_TYPE_AWAY:
            if d.weekday() not in sched.get(CONF_SCHEDULE_DAYS, []):
                continue
            occurrence = {
                SKIP_SCHEDULE_ID: schedule_id,
                SKIP_DATE: date_str,
                CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
                CONF_SCHEDULE_AWAY_START: sched.get(CONF_SCHEDULE_AWAY_START),
                CONF_SCHEDULE_AWAY_END: sched.get(CONF_SCHEDULE_AWAY_END),
                CONF_SCHEDULE_DEPARTURE_AT_START: bool(
                    sched.get(CONF_SCHEDULE_DEPARTURE_AT_START, False)
                ),
            }
            if occurrence[CONF_SCHEDULE_DEPARTURE_AT_START]:
                occurrence[CONF_SCHEDULE_TARGET_SOC] = sched.get(CONF_SCHEDULE_TARGET_SOC)
            occurrences.append(occurrence)

    return occurrences
