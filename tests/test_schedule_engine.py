"""Unit tests for schedule_engine pure functions."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from custom_components.charging_assistant.const import (
    CONF_SCHEDULE_AWAY_END,
    CONF_SCHEDULE_AWAY_START,
    CONF_SCHEDULE_DAYS,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_TYPE,
    SCHEDULE_TYPE_AWAY,
)
from custom_components.charging_assistant.schedule_engine import (
    ScheduleEngineConfig,
    away_window_bounds,
    compute_availability,
    parse_hhmm,
    resolve_departures_in_horizon,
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


def test_resolve_manual_departure_in_horizon():
    manual = NOW.replace(hour=14)
    config = _config()
    departures, cleared = resolve_departures_in_horizon(config, NOW, NOW, manual)
    assert not cleared
    assert len(departures) == 1
    assert departures[0][2] == "manual"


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
