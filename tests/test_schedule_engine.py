"""Unit tests for schedule_engine pure functions."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from custom_components.charging_assistant.const import (
    CONF_SCHEDULE_AWAY_END,
    CONF_SCHEDULE_AWAY_START,
    CONF_SCHEDULE_DATETIME,
    CONF_SCHEDULE_DAYS,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_RECURRING,
    CONF_SCHEDULE_TARGET_SOC,
    CONF_SCHEDULE_TIME,
    CONF_SCHEDULE_TYPE,
    SCHEDULE_TYPE_AWAY,
    SCHEDULE_TYPE_DEPARTURE,
)
from custom_components.charging_assistant.schedule_engine import (
    ScheduleEngineConfig,
    away_window_bounds,
    compute_availability,
    compute_departure_constraints,
    horizon_end,
    is_charging_allowed_at,
    is_occurrence_skipped,
    is_schedule_skipped_on_date,
    parse_hhmm,
    resolve_departures_in_horizon,
    resolve_next_departure,
    resolve_upcoming_departures,
    schedule_departure_target_pct,
)

pytestmark = pytest.mark.unit

NOW = datetime(2026, 7, 4, 10, 0, tzinfo=timezone.utc)


def _config(**overrides):
    base = {
        "schedules": [],
        "schedule_skips": [],
        "schedule_skip_dates": [],
        "target_soc_pct": 80.0,
        "min_soc_pct": 20.0,
        "horizon": 24,
        "update_interval_s": 1800,
        "car_connected": True,
    }
    base.update(overrides)
    return ScheduleEngineConfig(**base)


def test_parse_hhmm_valid_and_invalid():
    assert parse_hhmm("07:30") == (7, 30)
    assert parse_hhmm("bad") is None


def test_away_window_bounds_same_day():
    sched = {
        CONF_SCHEDULE_AWAY_START: "08:00",
        CONF_SCHEDULE_AWAY_END: "16:00",
    }
    dt = NOW.replace(hour=10)
    bounds = away_window_bounds(sched, dt)
    assert bounds is not None
    start, end = bounds
    assert start.hour == 8
    assert end.hour == 16


def test_away_window_bounds_overnight():
    """A window crossing midnight resolves to the occurrence containing dt."""
    sched = {
        CONF_SCHEDULE_AWAY_START: "22:00",
        CONF_SCHEDULE_AWAY_END: "06:00",
    }
    # Before the end of last night's window: starts yesterday 22:00.
    early = NOW.replace(hour=3)
    bounds = away_window_bounds(sched, early)
    assert bounds is not None
    start, end = bounds
    assert (start.day, start.hour) == ((early - timedelta(days=1)).day, 22)
    assert (end.day, end.hour) == (early.day, 6)

    # After tonight's start: ends tomorrow 06:00.
    late = NOW.replace(hour=23)
    bounds = away_window_bounds(sched, late)
    assert bounds is not None
    start, end = bounds
    assert (start.day, start.hour) == (late.day, 22)
    assert (end.day, end.hour) == ((late + timedelta(days=1)).day, 6)

    # Mid-day, outside both occurrences.
    assert away_window_bounds(sched, NOW.replace(hour=12)) is None


def test_resolve_manual_departure_in_horizon():
    manual = NOW.replace(hour=14)
    config = _config()
    departures, cleared = resolve_departures_in_horizon(config, NOW, NOW, manual)
    assert not cleared
    assert len(departures) == 1
    assert departures[0][2] == "manual"


def _away_sched(*, start="08:00", end="16:00", days=None):
    return {
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: days if days is not None else [NOW.weekday()],
        CONF_SCHEDULE_AWAY_START: start,
        CONF_SCHEDULE_AWAY_END: end,
    }


def test_compute_availability_blocks_away_window():
    config = _config(schedules=[{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [NOW.weekday()],
        CONF_SCHEDULE_AWAY_START: "11:00",
        CONF_SCHEDULE_AWAY_END: "13:00",
    }], car_connected=False)
    during = NOW.replace(hour=12)
    avail = compute_availability(config, during, NOW)
    # Step index 4 is 12:00 when grid starts at 10:00 with 30-minute intervals.
    assert avail[4] is False


def test_connected_car_can_charge_current_slot_mid_away_window():
    """Home during away must allow the current grid slot even when now is
    past the slot start. The old `now <= dt` check kept availability[0]
    false for the whole slot, so charging never started (SWD-433)."""
    config = _config(schedules=[_away_sched()], car_connected=True)
    grid_start = NOW.replace(hour=13, minute=0)
    now = grid_start + timedelta(minutes=7)
    avail = compute_availability(config, now, grid_start)

    assert is_charging_allowed_at(config, grid_start, now) is True
    assert avail[0] is True
    # Later slots in the same occurrence stay available.
    assert is_charging_allowed_at(config, grid_start + timedelta(minutes=30), now) is True


def test_unplugged_car_still_blocked_mid_away_window():
    config = _config(schedules=[_away_sched()], car_connected=False)
    grid_start = NOW.replace(hour=13, minute=0)
    now = grid_start + timedelta(minutes=7)
    avail = compute_availability(config, now, grid_start)

    assert avail[0] is False
    assert is_charging_allowed_at(config, grid_start, now) is False


def test_future_away_window_stays_blocked_while_still_home():
    """Before an away window starts, remaining-home-now must not open the
    future away slots — the car is still expected to leave."""
    config = _config(schedules=[_away_sched(start="14:00", end="18:00")], car_connected=True)
    now = NOW.replace(hour=10, minute=7)
    away_slot = NOW.replace(hour=14, minute=0)
    assert is_charging_allowed_at(config, away_slot, now) is False
    assert is_charging_allowed_at(config, now.replace(minute=0), now) is True


def test_is_charging_allowed_at_agrees_with_compute_availability():
    """is_charging_allowed_at is the per-instant view of compute_availability."""
    config = _config(schedules=[{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [NOW.weekday()],
        CONF_SCHEDULE_AWAY_START: "11:00",
        CONF_SCHEDULE_AWAY_END: "13:00",
    }], car_connected=False)
    avail = compute_availability(config, NOW, NOW)
    # Steps 2..5 span 11:00-13:00 on the 30-minute grid anchored at 10:00.
    assert is_charging_allowed_at(config, NOW.replace(hour=12), NOW) is avail[4]
    assert is_charging_allowed_at(config, NOW.replace(hour=10), NOW) is avail[0]
    assert avail[4] is False
    assert avail[0] is True


def test_horizon_end_uses_grid_start():
    grid = NOW.replace(hour=9)
    end = horizon_end(NOW, grid, horizon=4, update_interval_s=1800)
    assert end == grid.replace(hour=11)


def test_schedule_departure_target_pct_one_off():
    sched = {
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_RECURRING: False,
        CONF_SCHEDULE_TARGET_SOC: 92,
    }
    assert schedule_departure_target_pct(sched, 80.0) == 92.0


def test_schedule_departure_target_pct_away_uses_default():
    sched = {CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY}
    assert schedule_departure_target_pct(sched, 80.0) == 80.0


def test_is_schedule_skipped_on_date():
    dt = NOW.replace(hour=12)
    assert is_schedule_skipped_on_date(dt, ["2026-07-04"]) is True
    assert is_schedule_skipped_on_date(dt, ["2026-07-05"]) is False


def test_is_occurrence_skipped_by_date_or_global_skip():
    dt = NOW.replace(hour=12)
    assert is_occurrence_skipped("sched-a", dt, [], ["2026-07-04"]) is True
    assert is_occurrence_skipped(
        "sched-a", dt, [{"schedule_id": "sched-a", "date": "2026-07-04"}], [],
    ) is True
    assert is_occurrence_skipped("sched-a", dt, [], []) is False


def test_compute_departure_constraints_maps_manual_departure_to_step():
    manual = NOW.replace(hour=14)
    config = _config()
    constraints, cleared = compute_departure_constraints(config, NOW, NOW, manual)
    assert cleared is False
    assert any(step == 8 and abs(target - 0.8) < 0.01 for step, target in constraints)


def test_resolve_upcoming_departures_includes_recurring():
    weekday = NOW.weekday()
    config = _config(schedules=[{
        CONF_SCHEDULE_ID: "dep-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_RECURRING: True,
        CONF_SCHEDULE_DAYS: [weekday],
        CONF_SCHEDULE_TIME: "14:00",
        CONF_SCHEDULE_TARGET_SOC: 85,
    }])
    upcoming = resolve_upcoming_departures(config, NOW, None)
    assert any(item["schedule_id"] == "dep-1" for item in upcoming)


def test_resolve_next_departure_prefers_manual():
    manual = NOW.replace(hour=16)
    config = _config()
    nxt, cleared = resolve_next_departure(config, NOW, manual)
    assert nxt == manual
    assert cleared is False


def test_resolve_departures_in_horizon_multiple_recurring_schedules():
    """Multiple departure schedules within the horizon are all resolved."""
    config = _config(
        horizon=48,
        update_interval_s=3600,
        schedules=[
            {
                CONF_SCHEDULE_ID: "dep-a",
                CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
                CONF_SCHEDULE_RECURRING: True,
                CONF_SCHEDULE_ENABLED: True,
                CONF_SCHEDULE_DAYS: list(range(7)),
                CONF_SCHEDULE_TIME: "07:00",
                CONF_SCHEDULE_TARGET_SOC: 80,
            },
            {
                CONF_SCHEDULE_ID: "dep-b",
                CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
                CONF_SCHEDULE_RECURRING: True,
                CONF_SCHEDULE_ENABLED: True,
                CONF_SCHEDULE_DAYS: list(range(7)),
                CONF_SCHEDULE_TIME: "18:00",
                CONF_SCHEDULE_TARGET_SOC: 90,
            },
        ],
    )
    now = datetime(2026, 6, 29, 6, 0, 0)  # Monday 06:00
    departures, cleared = resolve_departures_in_horizon(config, now, now, None)
    assert cleared is False
    assert len(departures) >= 2
    assert departures[0][0].hour == 7
    assert departures[0][1] == pytest.approx(0.80)
    assert departures[1][0].hour == 18
    assert departures[1][1] == pytest.approx(0.80)

    constraints, _ = compute_departure_constraints(config, now, now, None)
    assert len(constraints) >= 2
    assert constraints[0] == (1, pytest.approx(0.80))
    assert constraints[1] == (12, pytest.approx(0.80))
    assert (48, pytest.approx(0.80)) in constraints


def _one_off(dt_str, *, schedule_id="oneoff-1", target=90, enabled=True):
    return {
        CONF_SCHEDULE_ID: schedule_id,
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_ENABLED: enabled,
        CONF_SCHEDULE_RECURRING: False,
        CONF_SCHEDULE_DATETIME: dt_str,
        CONF_SCHEDULE_TARGET_SOC: target,
    }


def test_one_off_departure_resolved_in_horizon():
    departure = NOW + timedelta(hours=4)
    config = _config(schedules=[_one_off(departure.isoformat())])

    departures, cleared = resolve_departures_in_horizon(config, NOW, NOW, None)

    assert not cleared
    assert len(departures) == 1
    when, target, schedule_id = departures[0]
    assert when == departure
    assert target == pytest.approx(0.90)
    assert schedule_id == "oneoff-1"


def test_one_off_departure_outside_window_or_invalid_ignored():
    config = _config(schedules=[
        _one_off((NOW - timedelta(hours=1)).isoformat(), schedule_id="past"),
        _one_off((NOW + timedelta(days=30)).isoformat(), schedule_id="far"),
        _one_off("not-a-datetime", schedule_id="bad"),
        _one_off("", schedule_id="empty"),
    ])

    departures, _ = resolve_departures_in_horizon(config, NOW, NOW, None)

    assert departures == []


def test_one_off_departure_respects_occurrence_skip():
    departure = NOW + timedelta(hours=4)
    config = _config(
        schedules=[_one_off(departure.isoformat())],
        schedule_skips=[{
            "schedule_id": "oneoff-1",
            "date": departure.strftime("%Y-%m-%d"),
        }],
    )

    departures, _ = resolve_departures_in_horizon(config, NOW, NOW, None)

    assert departures == []


def test_one_off_departure_listed_in_upcoming():
    departure = NOW + timedelta(hours=6)
    config = _config(schedules=[_one_off(departure.isoformat(), target=85)])

    upcoming = resolve_upcoming_departures(config, NOW, None)

    assert len(upcoming) == 1
    assert upcoming[0]["schedule_id"] == "oneoff-1"
    assert upcoming[0]["recurring"] is False
    assert upcoming[0]["target_soc"] == 85
    assert upcoming[0]["datetime"] == departure.isoformat()


def test_one_off_departure_feeds_next_departure():
    one_off_at = NOW + timedelta(hours=3)
    recurring_later = {
        CONF_SCHEDULE_ID: "rec-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_RECURRING: True,
        CONF_SCHEDULE_DAYS: list(range(7)),
        CONF_SCHEDULE_TIME: "23:00",
        CONF_SCHEDULE_TARGET_SOC: 80,
    }
    config = _config(schedules=[recurring_later, _one_off(one_off_at.isoformat())])

    nxt, cleared = resolve_next_departure(config, NOW, None)

    assert cleared is False
    assert nxt == one_off_at
