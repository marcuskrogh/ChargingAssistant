"""Integration tests for ChargingAssistantCoordinator public command API."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest

from custom_components.charging_assistant.const import (
    CONF_CAR_MAX_SOC,
    CONF_SCHEDULE_DAYS,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_RECURRING,
    CONF_SCHEDULE_TARGET_SOC,
    CONF_SCHEDULE_TIME,
    CONF_SCHEDULE_TYPE,
    SCHEDULE_TYPE_DEPARTURE,
)
from tests.support.bootstrap import NOW


@pytest.fixture
def persist_patch():
    with patch(
        "custom_components.charging_assistant.coordinator.persist_entry_fields",
    ) as mocked:
        yield mocked


@pytest.mark.integration
def test_set_departure_valid_iso_sets_departure_and_target_soc(
    coordinator, persist_patch,
):
    departure = "2024-06-15T14:00:00+00:00"
    coordinator.set_departure(departure, 85.0)

    assert coordinator._departure_time == datetime(2024, 6, 15, 14, 0, 0, tzinfo=timezone.utc)
    assert coordinator._target_soc_pct == pytest.approx(85.0)
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_set_departure_clips_target_soc_to_car_max(coordinator, entry, persist_patch):
    entry.data[CONF_CAR_MAX_SOC] = 80.0
    coordinator._car_max_soc_pct = 80.0

    coordinator.set_departure("2024-06-15T14:00:00+00:00", 95.0)

    assert coordinator._target_soc_pct == pytest.approx(80.0)
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_set_departure_invalid_datetime_still_sets_target_soc(
    coordinator, persist_patch, caplog,
):
    coordinator._departure_time = datetime(2024, 6, 15, 10, 0, 0, tzinfo=timezone.utc)
    prior_departure = coordinator._departure_time

    with caplog.at_level("WARNING"):
        coordinator.set_departure("not-a-datetime", 72.0)

    assert coordinator._departure_time == prior_departure
    assert coordinator._target_soc_pct == pytest.approx(72.0)
    assert any("invalid departure time" in record.message for record in caplog.records)
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_force_charge_positive_duration_sets_future_window(coordinator, persist_patch):
    coordinator.force_charge(30)

    assert coordinator._force_charge_until == NOW + timedelta(minutes=30)
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_force_charge_non_positive_duration_sets_24h_window(coordinator, persist_patch):
    coordinator.force_charge(0)

    assert coordinator._force_charge_until == NOW + timedelta(hours=24)
    persist_patch.assert_called_once()

    persist_patch.reset_mock()
    coordinator.force_charge(-5)

    assert coordinator._force_charge_until == NOW + timedelta(hours=24)
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_cancel_force_charge_clears_window(coordinator, persist_patch):
    coordinator._force_charge_until = NOW + timedelta(hours=1)

    coordinator.cancel_force_charge()

    assert coordinator._force_charge_until is None
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_reset_session_zeros_counters(coordinator, persist_patch):
    coordinator._session_energy_kwh = 5.5
    coordinator._session_cost = 1.25

    coordinator.reset_session()

    assert coordinator._session_energy_kwh == 0.0
    assert coordinator._session_cost == 0.0
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_set_manual_soc_updates_internal_state(coordinator, persist_patch):
    coordinator.set_manual_soc(68.0)

    assert coordinator._manual_soc_pct == pytest.approx(68.0)
    assert coordinator._current_soc_pct == pytest.approx(68.0)
    assert coordinator._battery.soc == pytest.approx(0.68)
    persist_patch.assert_called_once()


@pytest.mark.integration
def test_skip_and_resume_schedule_for_date_delegate_to_store(coordinator, persist_patch):
    """The legacy date-wide skip covers every schedule, and resume undoes it."""
    coordinator._schedule_store._schedules = [
        {
            CONF_SCHEDULE_ID: "dep-1",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_ENABLED: True,
            CONF_SCHEDULE_DAYS: [0, 1, 2, 3, 4],
            CONF_SCHEDULE_TIME: "07:00",
            CONF_SCHEDULE_TARGET_SOC: 80,
        },
        {
            CONF_SCHEDULE_ID: "dep-2",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_ENABLED: True,
            CONF_SCHEDULE_DAYS: [5, 6],
            CONF_SCHEDULE_TIME: "09:00",
            CONF_SCHEDULE_TARGET_SOC: 90,
        },
    ]
    date_str = "2026-06-29"

    coordinator.skip_schedule_for_date(date_str)

    assert date_str in coordinator.get_schedule_skip_dates()
    skips = coordinator.get_schedule_skips()
    assert {"schedule_id": "dep-1", "date": date_str} in skips
    assert {"schedule_id": "dep-2", "date": date_str} in skips
    persist_patch.assert_called_once()

    persist_patch.reset_mock()
    coordinator.resume_schedule_for_date(date_str)

    assert coordinator.get_schedule_skip_dates() == []
    assert coordinator.get_schedule_skips() == []
    persist_patch.assert_called_once()


def _set_two_schedules(coordinator) -> None:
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


@pytest.mark.integration
def test_skip_schedule_occurrence_adds_single_skip(coordinator):
    _set_two_schedules(coordinator)
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")

    assert coordinator.get_schedule_skips() == [
        {"schedule_id": "sched-a", "date": "2026-06-29"}
    ]
    assert coordinator.get_schedule_skip_dates() == []


@pytest.mark.integration
def test_skip_schedule_occurrence_idempotent(coordinator):
    _set_two_schedules(coordinator)
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")

    assert coordinator.get_schedule_skips() == [
        {"schedule_id": "sched-a", "date": "2026-06-29"}
    ]


@pytest.mark.integration
def test_resume_schedule_occurrence_removes_single_skip(coordinator):
    _set_two_schedules(coordinator)
    coordinator.skip_schedule_occurrence("sched-a", "2026-06-29")
    coordinator.skip_schedule_occurrence("sched-b", "2026-06-29")
    coordinator.resume_schedule_occurrence("sched-a", "2026-06-29")

    assert coordinator.get_schedule_skips() == [
        {"schedule_id": "sched-b", "date": "2026-06-29"}
    ]


@pytest.mark.integration
def test_get_panel_state_includes_schedule_fields(coordinator):
    _set_two_schedules(coordinator)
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
