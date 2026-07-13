"""Tests for the departure-at-start option on away schedules."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.integration

from tests.support.coordinator_fixtures import (
    NOW,
    ChargingAssistantCoordinator,
    _make_entry,
    _make_hass,
)

from custom_components.charging_assistant import schedule_engine
from custom_components.charging_assistant.const import (
    CONF_SCHEDULE_AWAY_END,
    CONF_SCHEDULE_AWAY_START,
    CONF_SCHEDULE_DAYS,
    CONF_SCHEDULE_DEPARTURE_AT_START,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_TARGET_SOC,
    CONF_SCHEDULE_TYPE,
    SCHEDULE_TYPE_AWAY,
)
from custom_components.charging_assistant.schedule_model import (
    schedule_occurrences,
    validate_schedule,
)

# NOW (from the coordinator test bootstrap) is Saturday 2024-06-15 08:00 UTC;
# the mocked horizon is 12 steps x 30 min = 6 h (ends 14:00).
SATURDAY = 5


def _away_schedule(*, departure_at_start: bool, target: float = 90.0) -> dict:
    sched = {
        CONF_SCHEDULE_ID: "away-1",
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [SATURDAY],
        CONF_SCHEDULE_AWAY_START: "12:00",
        CONF_SCHEDULE_AWAY_END: "18:00",
        CONF_SCHEDULE_DEPARTURE_AT_START: departure_at_start,
    }
    if departure_at_start:
        sched[CONF_SCHEDULE_TARGET_SOC] = target
    return sched


def _make_coordinator(schedules) -> ChargingAssistantCoordinator:
    coordinator = ChargingAssistantCoordinator(_make_hass(), _make_entry())
    coordinator._schedules = [validate_schedule(s) for s in schedules]
    coordinator._schedule_skips = []
    coordinator._schedule_skip_dates = []
    return coordinator


# ---------------------------------------------------------------------------
# Schedule model
# ---------------------------------------------------------------------------

def test_validate_away_defaults_to_no_departure():
    sched = validate_schedule({
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
        CONF_SCHEDULE_DAYS: [0],
        CONF_SCHEDULE_AWAY_START: "08:00",
        CONF_SCHEDULE_AWAY_END: "16:00",
    })
    assert sched[CONF_SCHEDULE_DEPARTURE_AT_START] is False
    assert CONF_SCHEDULE_TARGET_SOC not in sched


def test_validate_away_with_departure_strips_per_schedule_target():
    sched = validate_schedule(_away_schedule(departure_at_start=True, target=85))
    assert sched[CONF_SCHEDULE_DEPARTURE_AT_START] is True
    assert CONF_SCHEDULE_TARGET_SOC not in sched


def test_validate_away_strips_stale_target_when_unchecked():
    raw = _away_schedule(departure_at_start=False)
    raw[CONF_SCHEDULE_TARGET_SOC] = 90.0
    sched = validate_schedule(raw)
    assert sched[CONF_SCHEDULE_DEPARTURE_AT_START] is False
    assert CONF_SCHEDULE_TARGET_SOC not in sched


def test_away_occurrences_carry_departure_flag_only():
    occs = schedule_occurrences(_away_schedule(departure_at_start=True), NOW, 7)
    assert occs
    for occ in occs:
        assert occ[CONF_SCHEDULE_DEPARTURE_AT_START] is True
        assert CONF_SCHEDULE_TARGET_SOC not in occ

    occs = schedule_occurrences(_away_schedule(departure_at_start=False), NOW, 7)
    assert occs
    for occ in occs:
        assert occ[CONF_SCHEDULE_DEPARTURE_AT_START] is False
        assert CONF_SCHEDULE_TARGET_SOC not in occ


# ---------------------------------------------------------------------------
# MPC departure constraints
# ---------------------------------------------------------------------------

def test_away_departure_creates_mpc_constraint_at_window_start():
    coordinator = _make_coordinator([_away_schedule(departure_at_start=True)])
    coordinator._target_soc_pct = 90.0

    constraints = coordinator._compute_departure_constraints(NOW)

    # 12:00 is 4 h after the 08:00 grid anchor -> step 8 of 30-min steps.
    assert (8, 0.9) in constraints


def test_away_without_departure_plans_minimum_at_window_start():
    """Unchecked: MPC plans for at least min SoC at away start."""
    coordinator = _make_coordinator([_away_schedule(departure_at_start=False)])
    coordinator._min_soc_pct = 25.0
    coordinator._battery.soc_min = 0.25

    constraints = coordinator._compute_departure_constraints(NOW)

    assert (8, 0.25) in constraints


def test_away_departure_respects_skips():
    coordinator = _make_coordinator([_away_schedule(departure_at_start=True)])
    coordinator._target_soc_pct = 90.0
    coordinator.skip_schedule_occurrence("away-1", NOW.strftime("%Y-%m-%d"))

    constraints = coordinator._compute_departure_constraints(NOW)
    assert (8, 0.9) not in constraints


def test_away_minimum_respects_skips():
    coordinator = _make_coordinator([_away_schedule(departure_at_start=False)])
    coordinator._min_soc_pct = 25.0
    coordinator.skip_schedule_occurrence("away-1", NOW.strftime("%Y-%m-%d"))

    constraints = coordinator._compute_departure_constraints(NOW)
    assert (8, 0.25) not in constraints


def test_away_departure_listed_in_upcoming_departures():
    coordinator = _make_coordinator([_away_schedule(departure_at_start=True)])
    coordinator._target_soc_pct = 90.0

    upcoming = coordinator._resolve_upcoming_departures(NOW)

    away_deps = [u for u in upcoming if u.get("away_departure")]
    assert away_deps
    assert away_deps[0]["schedule_id"] == "away-1"
    assert away_deps[0]["target_soc"] == 90.0
    assert away_deps[0]["datetime"].startswith("2024-06-15T12:00")

    coordinator = _make_coordinator([_away_schedule(departure_at_start=False)])
    coordinator._min_soc_pct = 25.0
    upcoming = coordinator._resolve_upcoming_departures(NOW)
    away_mins = [u for u in upcoming if u.get("away_minimum")]
    assert away_mins
    assert away_mins[0]["schedule_id"] == "away-1"
    assert away_mins[0]["target_soc"] == 25.0
    assert not [u for u in upcoming if u.get("away_departure")]


def test_away_start_feeds_next_departure():
    coordinator = _make_coordinator([_away_schedule(departure_at_start=True)])
    config = coordinator._schedule_engine_config()

    nxt, _ = schedule_engine.resolve_next_departure(config, NOW, coordinator._departure_time)
    assert nxt is not None
    assert nxt.isoformat().startswith("2024-06-15T12:00")

    coordinator = _make_coordinator([_away_schedule(departure_at_start=False)])
    config = coordinator._schedule_engine_config()
    nxt, _ = schedule_engine.resolve_next_departure(config, NOW, coordinator._departure_time)
    assert nxt is not None
    assert nxt.isoformat().startswith("2024-06-15T12:00")


def test_terminal_target_always_in_constraints():
    """Horizon-end target SoC is always planned, even with schedule constraints."""
    coordinator = _make_coordinator([_away_schedule(departure_at_start=False)])
    coordinator._min_soc_pct = 25.0
    coordinator._target_soc_pct = 80.0

    constraints = coordinator._compute_departure_constraints(NOW)

    assert (coordinator._horizon, 0.80) in constraints
    assert (8, 0.25) in constraints

    coordinator = _make_coordinator([_away_schedule(departure_at_start=True)])
    coordinator._target_soc_pct = 90.0
    constraints = coordinator._compute_departure_constraints(NOW)
    assert (coordinator._horizon, 0.9) in constraints
    assert (8, 0.9) in constraints
