"""Extended unit tests for schedule_engine pure functions."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from custom_components.charging_assistant.const import (
    CONF_SCHEDULE_AWAY_END,
    CONF_SCHEDULE_AWAY_START,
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
    compute_departure_constraints,
    horizon_end,
    is_charging_allowed_at,
    is_occurrence_skipped,
    is_schedule_skipped_on_date,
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


def test_is_charging_allowed_at_blocks_during_away_window():
    config = _config(schedules=[{
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [NOW.weekday()],
        CONF_SCHEDULE_AWAY_START: "09:00",
        CONF_SCHEDULE_AWAY_END: "17:00",
    }], car_connected=False)
    during = NOW.replace(hour=12)
    assert is_charging_allowed_at(config, during, NOW) is False


def test_is_charging_allowed_at_allows_outside_away_window():
    config = _config(car_connected=True)
    assert is_charging_allowed_at(config, NOW, NOW) is True
