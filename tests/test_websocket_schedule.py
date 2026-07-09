"""Tests for per-schedule skip/resume coordinator API (WP3 WebSocket backing)."""

from __future__ import annotations

import importlib
from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.integration

try:
    from custom_components.charging_assistant.const import (
        CONF_SCHEDULE_DAYS,
        CONF_SCHEDULE_ENABLED,
        CONF_SCHEDULE_ID,
        CONF_SCHEDULE_TARGET_SOC,
        CONF_SCHEDULE_TIME,
        CONF_SCHEDULE_TYPE,
        SCHEDULE_TYPE_DEPARTURE,
    )
    from custom_components.charging_assistant.coordinator import ChargingAssistantCoordinator
except ImportError:
    pytest.skip(
        "Charging Assistant package not bootstrapped (run full test suite)",
        allow_module_level=True,
    )


def _make_coordinator_with_schedules() -> ChargingAssistantCoordinator:
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {}
    entry.options = {}
    coordinator = ChargingAssistantCoordinator(hass, entry)
    coordinator._schedules = [
        {
            CONF_SCHEDULE_ID: "sched-a",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_ENABLED: True,
            CONF_SCHEDULE_DAYS: [0, 1, 2, 3, 4],
            CONF_SCHEDULE_TIME: "07:30",
            CONF_SCHEDULE_TARGET_SOC: 80,
        },
        {
            CONF_SCHEDULE_ID: "sched-b",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_ENABLED: True,
            CONF_SCHEDULE_DAYS: [5, 6],
            CONF_SCHEDULE_TIME: "09:00",
            CONF_SCHEDULE_TARGET_SOC: 90,
        },
    ]
    coordinator._schedule_skips = []
    coordinator._schedule_skip_dates = []
    return coordinator


def test_skip_schedule_occurrence_adds_single_skip():
    coordinator = _make_coordinator_with_schedules()
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")

    skips = coordinator.get_schedule_skips()
    assert skips == [{"schedule_id": "sched-a", "date": "2026-06-29"}]
    assert coordinator.get_schedule_skip_dates() == []


def test_skip_schedule_occurrence_idempotent():
    coordinator = _make_coordinator_with_schedules()
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")

    assert coordinator.get_schedule_skips() == [
        {"schedule_id": "sched-a", "date": "2026-06-29"}
    ]


def test_resume_schedule_occurrence_removes_single_skip():
    coordinator = _make_coordinator_with_schedules()
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")
    coordinator.skip_schedule_occurrence("sched-b", "2026-06-29")
    coordinator.resume_schedule_occurrence("sched-a", "2026-06-29")

    assert coordinator.get_schedule_skips() == [
        {"schedule_id": "sched-b", "date": "2026-06-29"}
    ]


def test_legacy_skip_schedule_for_date_skips_all_schedules():
    coordinator = _make_coordinator_with_schedules()
    coordinator.skip_schedule_for_date("2026-06-29")

    skips = coordinator.get_schedule_skips()
    assert {"schedule_id": "sched-a", "date": "2026-06-29"} in skips
    assert {"schedule_id": "sched-b", "date": "2026-06-29"} in skips
    assert "2026-06-29" in coordinator.get_schedule_skip_dates()


def test_get_panel_state_includes_schedule_fields():
    coordinator = _make_coordinator_with_schedules()
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")
    coordinator.data = {
        "upcoming_departures": [{"schedule_id": "sched-a", "time": "07:30"}],
        "today_schedule_occurrences": [{"schedule_id": "sched-a", "skipped": True}],
    }

    panel = coordinator.get_panel_state()

    assert len(panel["schedules"]) == 2
    assert panel["schedule_skips"] == [
        {"schedule_id": "sched-a", "date": "2026-06-29"}
    ]
    assert panel["upcoming_departures"] == [
        {"schedule_id": "sched-a", "time": "07:30"}
    ]
    assert panel["today_schedule_occurrences"] == [
        {"schedule_id": "sched-a", "skipped": True}
    ]
