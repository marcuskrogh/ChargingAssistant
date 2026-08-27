"""Schedule resolution, departure constraints, and availability for MPC."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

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
from .schedule_model import get_schedule_override, is_schedule_skipped, merge_schedule_override


@dataclass(frozen=True)
class ScheduleEngineConfig:
    """Inputs for schedule resolution independent of Home Assistant."""

    schedules: List[Dict[str, Any]]
    schedule_skips: List[Dict[str, Any]]
    schedule_skip_dates: List[str]
    target_soc_pct: float
    min_soc_pct: float
    horizon: int
    update_interval_s: int
    car_connected: bool
    schedule_overrides: List[Dict[str, Any]] = field(default_factory=list)


def parse_hhmm(time_str: str) -> Optional[Tuple[int, int]]:
    """Parse 'HH:MM' into (hour, minute) or None."""
    try:
        parts = str(time_str).split(":")
        return int(parts[0]), int(parts[1])
    except (ValueError, AttributeError, IndexError):
        return None


def horizon_end(
    now: datetime,
    grid_start: Optional[datetime],
    horizon: int,
    update_interval_s: int,
) -> datetime:
    anchor = grid_start if grid_start is not None else now
    return anchor + timedelta(seconds=update_interval_s * horizon)


def schedule_departure_target_pct(sched: Dict[str, Any], target_soc_pct: float) -> float:
    """Resolve the target SoC for a schedule entry."""
    if sched.get(CONF_SCHEDULE_TYPE) == SCHEDULE_TYPE_AWAY:
        return target_soc_pct
    if not sched.get(CONF_SCHEDULE_RECURRING, True):
        raw = sched.get(CONF_SCHEDULE_TARGET_SOC)
        if raw is not None:
            return float(raw)
    return target_soc_pct


def away_start_specs(
    schedules: List[Dict[str, Any]],
    target_soc_pct: float,
    min_soc_pct: float,
) -> List[Tuple[str, List[int], str, float]]:
    """Away window starts that need an MPC SoC constraint at away_start."""
    specs: List[Tuple[str, List[int], str, float]] = []
    for sched in schedules:
        if not sched.get(CONF_SCHEDULE_ENABLED, True):
            continue
        if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_AWAY:
            continue
        time_str = sched.get(CONF_SCHEDULE_AWAY_START)
        if not time_str:
            continue
        if sched.get(CONF_SCHEDULE_DEPARTURE_AT_START, False):
            target_pct = target_soc_pct
        else:
            target_pct = min_soc_pct
        specs.append((
            sched.get(CONF_SCHEDULE_ID, ""),
            sched.get(CONF_SCHEDULE_DAYS, list(range(7))),
            str(time_str),
            float(target_pct),
        ))
    return specs


def is_schedule_skipped_on_date(dt: datetime, schedule_skip_dates: List[str]) -> bool:
    """Legacy global skip check (backward compat when only old skip dates exist)."""
    return dt.strftime("%Y-%m-%d") in schedule_skip_dates


def is_occurrence_skipped(
    schedule_id: str,
    dt: datetime,
    schedule_skips: List[Dict[str, Any]],
    schedule_skip_dates: List[str],
) -> bool:
    date_str = dt.strftime("%Y-%m-%d")
    if schedule_id and is_schedule_skipped(schedule_id, date_str, schedule_skips):
        return True
    return is_schedule_skipped_on_date(dt, schedule_skip_dates)


def _override_time_str(
    schedule_id: str,
    date_str: str,
    config: ScheduleEngineConfig,
    default_time: str,
) -> str:
    override = get_schedule_override(schedule_id, date_str, config.schedule_overrides)
    if override and CONF_SCHEDULE_TIME in override:
        return str(override[CONF_SCHEDULE_TIME])
    return default_time


def _override_away_start_str(
    schedule_id: str,
    date_str: str,
    config: ScheduleEngineConfig,
    default_time: str,
) -> str:
    override = get_schedule_override(schedule_id, date_str, config.schedule_overrides)
    if override and CONF_SCHEDULE_AWAY_START in override:
        return str(override[CONF_SCHEDULE_AWAY_START])
    return default_time


def _override_target_pct(
    schedule_id: str,
    date_str: str,
    config: ScheduleEngineConfig,
    default_target_pct: float,
) -> float:
    override = get_schedule_override(schedule_id, date_str, config.schedule_overrides)
    if override and CONF_SCHEDULE_TARGET_SOC in override:
        return float(override[CONF_SCHEDULE_TARGET_SOC])
    return default_target_pct


def _away_start_target_pct(
    sched: Dict[str, Any],
    override: Optional[Dict[str, Any]],
    config: ScheduleEngineConfig,
) -> float:
    effective = merge_schedule_override(sched, override)
    if effective.get(CONF_SCHEDULE_DEPARTURE_AT_START, False):
        return config.target_soc_pct
    return config.min_soc_pct


def away_window_bounds(
    sched: Dict[str, Any],
    dt: datetime,
) -> Optional[Tuple[datetime, datetime]]:
    """Return (start, end) datetimes for the away occurrence containing dt."""
    away_start = sched.get(CONF_SCHEDULE_AWAY_START) or sched.get("away_start")
    away_end = sched.get(CONF_SCHEDULE_AWAY_END) or sched.get("away_end")
    if not away_start or not away_end:
        return None
    start_parsed = parse_hhmm(away_start)
    end_parsed = parse_hhmm(away_end)
    if start_parsed is None or end_parsed is None:
        return None

    sh, sm = start_parsed
    eh, em = end_parsed
    day = dt.replace(hour=0, minute=0, second=0, microsecond=0)

    if sh * 60 + sm <= eh * 60 + em:
        win_start = day.replace(hour=sh, minute=sm)
        win_end = day.replace(hour=eh, minute=em)
        if win_start <= dt < win_end:
            return win_start, win_end
    else:
        win_end_today = day.replace(hour=eh, minute=em)
        win_start_today = day.replace(hour=sh, minute=sm)
        if dt < win_end_today:
            win_start = (day - timedelta(days=1)).replace(hour=sh, minute=sm)
            return win_start, win_end_today
        if dt >= win_start_today:
            win_end = (day + timedelta(days=1)).replace(hour=eh, minute=em)
            return win_start_today, win_end
    return None


def resolve_departures_in_horizon(
    config: ScheduleEngineConfig,
    now: datetime,
    grid_start: Optional[datetime],
    manual_departure_time: Optional[datetime],
) -> Tuple[List[Tuple[datetime, float, str]], bool]:
    """All departure occurrences within the MPC horizon, sorted by time.

    Returns (departures, manual_departure_cleared) where the bool is True when
    an expired manual departure was dropped.
    """
    horizon_end_dt = horizon_end(
        now, grid_start, config.horizon, config.update_interval_s,
    )
    results: List[Tuple[datetime, float, str]] = []
    manual_cleared = False

    if manual_departure_time is not None:
        if manual_departure_time > now:
            if manual_departure_time <= horizon_end_dt:
                results.append((
                    manual_departure_time,
                    config.target_soc_pct / 100.0,
                    "manual",
                ))
        else:
            manual_cleared = True

    if not config.schedules:
        results.sort(key=lambda x: x[0])
        return results, manual_cleared

    max_days = int(config.horizon * config.update_interval_s / 86400) + 2
    away_specs = away_start_specs(
        config.schedules, config.target_soc_pct, config.min_soc_pct,
    )

    for sched in config.schedules:
        if not sched.get(CONF_SCHEDULE_ENABLED, True):
            continue
        if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_DEPARTURE:
            continue
        schedule_id = sched.get(CONF_SCHEDULE_ID, "")
        target = schedule_departure_target_pct(sched, config.target_soc_pct) / 100.0

        if not sched.get(CONF_SCHEDULE_RECURRING, True):
            dt_str = sched.get(CONF_SCHEDULE_DATETIME)
            if not dt_str:
                continue
            try:
                candidate = datetime.fromisoformat(dt_str)
            except (ValueError, TypeError):
                continue
            if candidate.tzinfo is None and now.tzinfo is not None:
                candidate = candidate.replace(tzinfo=now.tzinfo)
            if candidate <= now or candidate > horizon_end_dt:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            date_str = candidate.strftime("%Y-%m-%d")
            occ_target = _override_target_pct(
                schedule_id, date_str, config, target * 100.0,
            ) / 100.0
            occ_time = _override_time_str(
                schedule_id, date_str, config, candidate.strftime("%H:%M"),
            )
            occ_parsed = parse_hhmm(occ_time)
            if occ_parsed is not None:
                oh, om = occ_parsed
                candidate = candidate.replace(hour=oh, minute=om, second=0, microsecond=0)
            results.append((candidate, occ_target, schedule_id))
            continue

        days = sched.get(CONF_SCHEDULE_DAYS, sched.get("days", list(range(7))))
        time_str = sched.get(CONF_SCHEDULE_TIME, sched.get("time", "07:00"))
        for offset in range(max_days):
            day = now + timedelta(days=offset)
            date_str = day.strftime("%Y-%m-%d")
            occ_time = _override_time_str(schedule_id, date_str, config, time_str)
            parsed = parse_hhmm(occ_time)
            if parsed is None:
                continue
            h, m = parsed
            candidate = day.replace(hour=h, minute=m, second=0, microsecond=0)
            if candidate <= now:
                continue
            if candidate > horizon_end_dt:
                break
            if candidate.weekday() not in days:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            occ_target = _override_target_pct(
                schedule_id, date_str, config, target * 100.0,
            ) / 100.0
            results.append((candidate, occ_target, schedule_id))

    away_by_id = {
        s.get(CONF_SCHEDULE_ID, ""): s
        for s in config.schedules
        if s.get(CONF_SCHEDULE_ENABLED, True)
        and s.get(CONF_SCHEDULE_TYPE) == SCHEDULE_TYPE_AWAY
    }
    for schedule_id, days, time_str, target_pct in away_specs:
        for offset in range(max_days):
            day = now + timedelta(days=offset)
            date_str = day.strftime("%Y-%m-%d")
            away_sched = away_by_id.get(schedule_id, {})
            override = get_schedule_override(
                schedule_id, date_str, config.schedule_overrides,
            )
            occ_time = _override_away_start_str(
                schedule_id, date_str, config, time_str,
            )
            parsed = parse_hhmm(occ_time)
            if parsed is None:
                continue
            h, m = parsed
            candidate = day.replace(hour=h, minute=m, second=0, microsecond=0)
            if candidate <= now:
                continue
            if candidate > horizon_end_dt:
                break
            if candidate.weekday() not in days:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            occ_target_pct = _away_start_target_pct(away_sched, override, config)
            results.append((candidate, occ_target_pct / 100.0, schedule_id))

    results.sort(key=lambda x: x[0])
    return results, manual_cleared


def compute_departure_constraints(
    config: ScheduleEngineConfig,
    now: datetime,
    grid_start: Optional[datetime],
    manual_departure_time: Optional[datetime],
) -> Tuple[List[Tuple[int, float]], bool]:
    """Map resolved departures to MPC step indices and target SoC fractions."""
    anchor = grid_start if grid_start is not None else now
    departures, manual_cleared = resolve_departures_in_horizon(
        config, now, grid_start, manual_departure_time,
    )
    dt_s = float(config.update_interval_s)
    by_step: Dict[int, float] = {}
    for dep_dt, target, _ in departures:
        delta_s = (dep_dt - anchor).total_seconds()
        if delta_s <= 0:
            continue
        step = min(int(delta_s / dt_s), config.horizon)
        if step >= 1:
            by_step[step] = max(by_step.get(step, 0.0), target)

    terminal_target = config.target_soc_pct / 100.0
    by_step[config.horizon] = max(by_step.get(config.horizon, 0.0), terminal_target)

    return sorted(by_step.items()), manual_cleared


def resolve_upcoming_departures(
    config: ScheduleEngineConfig,
    now: datetime,
    manual_departure_time: Optional[datetime],
) -> List[Dict[str, Any]]:
    """Departures within the next 7 days for panel display."""
    window_end = now + timedelta(days=7)
    upcoming: List[Dict[str, Any]] = []

    if manual_departure_time is not None and now < manual_departure_time <= window_end:
        upcoming.append({
            "schedule_id": "manual",
            "datetime": manual_departure_time.isoformat(),
            "target_soc": config.target_soc_pct,
            "recurring": False,
        })

    max_days = 8
    away_specs = away_start_specs(
        config.schedules, config.target_soc_pct, config.min_soc_pct,
    )
    away_schedules = {
        s.get(CONF_SCHEDULE_ID, ""): s
        for s in config.schedules
        if s.get(CONF_SCHEDULE_ENABLED, True)
        and s.get(CONF_SCHEDULE_TYPE) == SCHEDULE_TYPE_AWAY
    }

    for sched in config.schedules:
        if not sched.get(CONF_SCHEDULE_ENABLED, True):
            continue
        if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_DEPARTURE:
            continue
        schedule_id = sched.get(CONF_SCHEDULE_ID, "")
        target = schedule_departure_target_pct(sched, config.target_soc_pct)
        recurring = bool(sched.get(CONF_SCHEDULE_RECURRING, True))

        if not recurring:
            dt_str = sched.get(CONF_SCHEDULE_DATETIME)
            if not dt_str:
                continue
            try:
                candidate = datetime.fromisoformat(dt_str)
            except (ValueError, TypeError):
                continue
            if candidate.tzinfo is None and now.tzinfo is not None:
                candidate = candidate.replace(tzinfo=now.tzinfo)
            if candidate <= now or candidate > window_end:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            date_str = candidate.strftime("%Y-%m-%d")
            occ_target = _override_target_pct(schedule_id, date_str, config, target)
            occ_time = _override_time_str(
                schedule_id, date_str, config, candidate.strftime("%H:%M"),
            )
            occ_parsed = parse_hhmm(occ_time)
            if occ_parsed is not None:
                oh, om = occ_parsed
                candidate = candidate.replace(hour=oh, minute=om, second=0, microsecond=0)
            upcoming.append({
                "schedule_id": schedule_id,
                "datetime": candidate.isoformat(),
                "target_soc": occ_target,
                "recurring": False,
            })
            continue

        days = sched.get(CONF_SCHEDULE_DAYS, list(range(7)))
        time_str = sched.get(CONF_SCHEDULE_TIME, "07:00")
        for offset in range(max_days):
            day = now + timedelta(days=offset)
            date_str = day.strftime("%Y-%m-%d")
            occ_time = _override_time_str(schedule_id, date_str, config, time_str)
            parsed = parse_hhmm(occ_time)
            if parsed is None:
                continue
            h, m = parsed
            candidate = day.replace(hour=h, minute=m, second=0, microsecond=0)
            if candidate <= now:
                continue
            if candidate > window_end:
                break
            if candidate.weekday() not in days:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            occ_target = _override_target_pct(schedule_id, date_str, config, target)
            upcoming.append({
                "schedule_id": schedule_id,
                "datetime": candidate.isoformat(),
                "target_soc": occ_target,
                "recurring": True,
            })

    for schedule_id, days, time_str, target_pct in away_specs:
        sched = away_schedules.get(schedule_id, {})
        for offset in range(max_days):
            day = now + timedelta(days=offset)
            date_str = day.strftime("%Y-%m-%d")
            override = get_schedule_override(
                schedule_id, date_str, config.schedule_overrides,
            )
            departure_at_start = merge_schedule_override(sched, override).get(
                CONF_SCHEDULE_DEPARTURE_AT_START, False,
            )
            occ_time = _override_away_start_str(
                schedule_id, date_str, config, time_str,
            )
            parsed = parse_hhmm(occ_time)
            if parsed is None:
                continue
            h, m = parsed
            candidate = day.replace(hour=h, minute=m, second=0, microsecond=0)
            if candidate <= now:
                continue
            if candidate > window_end:
                break
            if candidate.weekday() not in days:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            occ_target = _away_start_target_pct(sched, override, config)
            entry: Dict[str, Any] = {
                "schedule_id": schedule_id,
                "datetime": candidate.isoformat(),
                "target_soc": occ_target,
                "recurring": True,
                "away_start": True,
            }
            if departure_at_start:
                entry["away_departure"] = True
            else:
                entry["away_minimum"] = True
            upcoming.append(entry)

    upcoming.sort(key=lambda x: x["datetime"])
    return upcoming


def resolve_next_departure(
    config: ScheduleEngineConfig,
    now: datetime,
    manual_departure_time: Optional[datetime],
) -> Tuple[Optional[datetime], bool]:
    """Return the next departure and whether manual departure was cleared."""
    manual_cleared = False
    if manual_departure_time is not None:
        if manual_departure_time > now:
            return manual_departure_time, manual_cleared
        manual_cleared = True
        manual_departure_time = None

    if not config.schedules:
        return None, manual_cleared

    best: Optional[datetime] = None
    away_specs = away_start_specs(
        config.schedules, config.target_soc_pct, config.min_soc_pct,
    )

    for sched in config.schedules:
        if not sched.get(CONF_SCHEDULE_ENABLED, True):
            continue
        if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_DEPARTURE:
            continue
        schedule_id = sched.get(CONF_SCHEDULE_ID, "")

        if not sched.get(CONF_SCHEDULE_RECURRING, True):
            dt_str = sched.get(CONF_SCHEDULE_DATETIME)
            if not dt_str:
                continue
            try:
                candidate = datetime.fromisoformat(dt_str)
            except (ValueError, TypeError):
                continue
            if candidate.tzinfo is None and now.tzinfo is not None:
                candidate = candidate.replace(tzinfo=now.tzinfo)
            if candidate <= now:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            date_str = candidate.strftime("%Y-%m-%d")
            occ_time = _override_time_str(
                schedule_id, date_str, config, candidate.strftime("%H:%M"),
            )
            occ_parsed = parse_hhmm(occ_time)
            if occ_parsed is not None:
                oh, om = occ_parsed
                candidate = candidate.replace(hour=oh, minute=om, second=0, microsecond=0)
            if best is None or candidate < best:
                best = candidate
            continue

        days = sched.get(CONF_SCHEDULE_DAYS, sched.get("days", list(range(7))))
        time_str = sched.get(CONF_SCHEDULE_TIME, sched.get("time", "07:00"))
        for offset in range(8):
            day = now + timedelta(days=offset)
            date_str = day.strftime("%Y-%m-%d")
            occ_time = _override_time_str(schedule_id, date_str, config, time_str)
            parsed = parse_hhmm(occ_time)
            if parsed is None:
                continue
            h, m = parsed
            candidate = day.replace(hour=h, minute=m, second=0, microsecond=0)
            if candidate <= now:
                continue
            if candidate.weekday() not in days:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            if best is None or candidate < best:
                best = candidate
            break

    for schedule_id, days, time_str, _target in away_specs:
        for offset in range(8):
            day = now + timedelta(days=offset)
            date_str = day.strftime("%Y-%m-%d")
            occ_time = _override_away_start_str(
                schedule_id, date_str, config, time_str,
            )
            parsed = parse_hhmm(occ_time)
            if parsed is None:
                continue
            h, m = parsed
            candidate = day.replace(hour=h, minute=m, second=0, microsecond=0)
            if candidate <= now:
                continue
            if candidate.weekday() not in days:
                continue
            if is_occurrence_skipped(
                schedule_id, candidate, config.schedule_skips, config.schedule_skip_dates,
            ):
                continue
            if best is None or candidate < best:
                best = candidate
            break

    return best, manual_cleared


def is_charging_allowed_at(
    config: ScheduleEngineConfig,
    dt: datetime,
    now: datetime,
) -> bool:
    """False when dt falls inside an active away window."""
    for sched in config.schedules:
        if not sched.get(CONF_SCHEDULE_ENABLED, True):
            continue
        if sched.get(CONF_SCHEDULE_TYPE) != SCHEDULE_TYPE_AWAY:
            continue
        schedule_id = sched.get(CONF_SCHEDULE_ID, "")
        weekday = dt.weekday()
        days = sched.get(CONF_SCHEDULE_DAYS, sched.get("days", list(range(7))))
        if weekday not in days:
            continue
        if schedule_id and is_occurrence_skipped(
            schedule_id, dt, config.schedule_skips, config.schedule_skip_dates,
        ):
            continue
        if not schedule_id and is_schedule_skipped_on_date(dt, config.schedule_skip_dates):
            continue

        date_str = dt.strftime("%Y-%m-%d")
        override = get_schedule_override(
            schedule_id, date_str, config.schedule_overrides,
        )
        effective_sched = merge_schedule_override(sched, override)
        bounds = away_window_bounds(effective_sched, dt)
        if bounds is None:
            continue
        away_start, away_end = bounds

        if now < away_start:
            return False
        if now >= away_end:
            continue
        # Plugged in during this occurrence: treat remaining slots as home,
        # including the current grid slot. Horizon steps are anchored at
        # floor_to_grid(now), so dt for step 0 is often strictly before now;
        # requiring now <= dt would keep availability[0] false all slot and
        # the charger would never start.
        if config.car_connected:
            continue
        return False
    return True


def compute_availability(
    config: ScheduleEngineConfig,
    now: datetime,
    grid_start: Optional[datetime],
) -> List[bool]:
    """Per-horizon-step mask: False when charging is blocked by an away window."""
    anchor = grid_start if grid_start is not None else now
    dt_s = config.update_interval_s
    return [
        is_charging_allowed_at(
            config, anchor + timedelta(seconds=i * dt_s), now,
        )
        for i in range(config.horizon)
    ]
