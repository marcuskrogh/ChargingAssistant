"""Unit tests for schedule_model migration, validation, and occurrence helpers."""

import importlib.util
import os
import sys
import types
from datetime import date
from pathlib import Path

import pytest

pytestmark = pytest.mark.unit

ROOT = Path(__file__).resolve().parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"


def _load_module(name: str, filename: str):
    fq = f"custom_components.charging_assistant.{name}"
    spec = importlib.util.spec_from_file_location(fq, COMP / filename)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[fq] = mod
    spec.loader.exec_module(mod)
    return mod


sys.path.insert(0, str(ROOT))
cc_pkg = types.ModuleType("custom_components")
cc_pkg.__path__ = [str(ROOT / "custom_components")]
ca_pkg = types.ModuleType("custom_components.charging_assistant")
ca_pkg.__path__ = [str(COMP)]
sys.modules["custom_components"] = cc_pkg
sys.modules["custom_components.charging_assistant"] = ca_pkg

const = _load_module("const", "const.py")
schedule_model = _load_module("schedule_model", "schedule_model.py")

CONF_SCHEDULE_AWAY_END = const.CONF_SCHEDULE_AWAY_END
CONF_SCHEDULE_AWAY_START = const.CONF_SCHEDULE_AWAY_START
CONF_SCHEDULE_DATETIME = const.CONF_SCHEDULE_DATETIME
CONF_SCHEDULE_DAYS = const.CONF_SCHEDULE_DAYS
CONF_SCHEDULE_DEPARTURE_AT_START = const.CONF_SCHEDULE_DEPARTURE_AT_START
CONF_SCHEDULE_ENABLED = const.CONF_SCHEDULE_ENABLED
CONF_SCHEDULE_ID = const.CONF_SCHEDULE_ID
CONF_SCHEDULE_RECURRING = const.CONF_SCHEDULE_RECURRING
CONF_SCHEDULE_TARGET_SOC = const.CONF_SCHEDULE_TARGET_SOC
CONF_SCHEDULE_TIME = const.CONF_SCHEDULE_TIME
CONF_SCHEDULE_TYPE = const.CONF_SCHEDULE_TYPE
SCHEDULE_TYPE_AWAY = const.SCHEDULE_TYPE_AWAY
SCHEDULE_TYPE_DEPARTURE = const.SCHEDULE_TYPE_DEPARTURE

apply_occurrence_override = schedule_model.apply_occurrence_override
get_schedule_override = schedule_model.get_schedule_override
is_schedule_skipped = schedule_model.is_schedule_skipped
merge_schedule_override = schedule_model.merge_schedule_override
migrate_schedules = schedule_model.migrate_schedules
migrate_skip_dates = schedule_model.migrate_skip_dates
needs_migration = schedule_model.needs_migration
schedule_occurrences = schedule_model.schedule_occurrences
validate_schedule = schedule_model.validate_schedule
validate_schedule_override = schedule_model.validate_schedule_override


class TestNeedsMigration:
    def test_legacy_row_needs_migration(self):
        assert needs_migration([{"enabled": True, "days": [0], "time": "07:00"}])

    def test_typed_row_does_not(self):
        assert not needs_migration([{
            CONF_SCHEDULE_ID: "abc",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_DAYS: [0],
            CONF_SCHEDULE_TIME: "07:00",
            CONF_SCHEDULE_TARGET_SOC: 80,
        }])


class TestMigrateSchedules:
    def test_splits_departure_and_away(self):
        legacy = [{
            "enabled": True,
            "days": [0, 1, 2, 3, 4],
            "time": "07:30",
            "target_soc": 85,
            "away_start": "08:00",
            "away_end": "17:00",
        }]
        result = migrate_schedules(legacy)
        assert len(result) == 2
        dep = next(s for s in result if s[CONF_SCHEDULE_TYPE] == SCHEDULE_TYPE_DEPARTURE)
        away = next(s for s in result if s[CONF_SCHEDULE_TYPE] == SCHEDULE_TYPE_AWAY)
        assert dep[CONF_SCHEDULE_RECURRING] is True
        assert dep[CONF_SCHEDULE_DAYS] == [0, 1, 2, 3, 4]
        assert dep[CONF_SCHEDULE_TIME] == "07:30"
        assert CONF_SCHEDULE_TARGET_SOC not in dep
        assert away[CONF_SCHEDULE_DAYS] == [0, 1, 2, 3, 4]
        assert away[CONF_SCHEDULE_AWAY_START] == "08:00"
        assert away[CONF_SCHEDULE_AWAY_END] == "17:00"
        assert dep[CONF_SCHEDULE_ID] != away[CONF_SCHEDULE_ID]

    def test_departure_only_without_away(self):
        legacy = [{"enabled": False, "days": [6], "time": "09:00", "target_soc": 70}]
        result = migrate_schedules(legacy)
        assert len(result) == 1
        assert result[0][CONF_SCHEDULE_TYPE] == SCHEDULE_TYPE_DEPARTURE
        assert result[0][CONF_SCHEDULE_ENABLED] is False

    def test_already_migrated_passes_through(self):
        typed = [{
            CONF_SCHEDULE_ID: "fixed-id",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_DAYS: [0],
            CONF_SCHEDULE_TIME: "06:00",
            CONF_SCHEDULE_TARGET_SOC: 90,
            CONF_SCHEDULE_ENABLED: True,
        }]
        result = migrate_schedules(typed)
        assert len(result) == 1
        assert result[0][CONF_SCHEDULE_ID] == "fixed-id"
        assert CONF_SCHEDULE_TARGET_SOC not in result[0]


class TestMigrateSkipDates:
    def test_expands_global_dates_to_per_schedule(self):
        skips = migrate_skip_dates(["2026-06-29", "2026-06-30"], ["id-a", "id-b"])
        assert len(skips) == 4
        assert {"schedule_id": "id-a", "date": "2026-06-29"} in skips
        assert {"schedule_id": "id-b", "date": "2026-06-30"} in skips


class TestValidateSchedule:
    def test_one_off_departure(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: False,
            CONF_SCHEDULE_DATETIME: "2026-07-01T08:15:00",
            CONF_SCHEDULE_TARGET_SOC: 75,
        })
        assert sched[CONF_SCHEDULE_RECURRING] is False
        assert sched[CONF_SCHEDULE_DATETIME] == "2026-07-01T08:15:00"
        assert sched[CONF_SCHEDULE_TARGET_SOC] == 75.0
        assert CONF_SCHEDULE_ID in sched

    def test_away_defaults(self):
        sched = validate_schedule({CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY, CONF_SCHEDULE_DAYS: [5]})
        assert sched[CONF_SCHEDULE_AWAY_START] == "08:00"
        assert sched[CONF_SCHEDULE_AWAY_END] == "16:00"


class TestIsScheduleSkipped:
    def test_matches_schedule_and_date(self):
        skips = [{"schedule_id": "s1", "date": "2026-06-29"}]
        assert is_schedule_skipped("s1", "2026-06-29", skips)
        assert not is_schedule_skipped("s2", "2026-06-29", skips)
        assert not is_schedule_skipped("s1", "2026-06-30", skips)


class TestScheduleOccurrences:
    def test_recurring_departure_on_matching_weekdays(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_DAYS: [0],
            CONF_SCHEDULE_TIME: "07:00",
            CONF_SCHEDULE_TARGET_SOC: 80,
        })
        assert CONF_SCHEDULE_TARGET_SOC not in sched
        occ = schedule_occurrences(sched, date(2026, 6, 29), 7)
        assert len(occ) == 1
        assert occ[0]["date"] == "2026-06-29"
        assert occ[0]["type"] == SCHEDULE_TYPE_DEPARTURE
        assert occ[0]["time"] == "07:00"
        assert "target_soc" not in occ[0]

    def test_one_off_departure_on_exact_date(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: False,
            CONF_SCHEDULE_DATETIME: "2026-07-04T10:30:00",
            CONF_SCHEDULE_TARGET_SOC: 90,
        })
        occ = schedule_occurrences(sched, date(2026, 7, 1), 7)
        assert len(occ) == 1
        assert occ[0]["date"] == "2026-07-04"
        assert occ[0]["time"] == "10:30"

    def test_away_occurrences(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
            CONF_SCHEDULE_DAYS: [0, 1],
            CONF_SCHEDULE_AWAY_START: "09:00",
            CONF_SCHEDULE_AWAY_END: "18:00",
        })
        occ = schedule_occurrences(sched, date(2026, 6, 29), 3)
        assert len(occ) == 2
        assert all(o["type"] == SCHEDULE_TYPE_AWAY for o in occ)
        assert occ[0]["away_start"] == "09:00"

    def test_legacy_row_via_occurrences(self):
        legacy = {
            "enabled": True,
            "days": [0],
            "time": "07:00",
            "target_soc": 80,
        }
        occ = schedule_occurrences(legacy, date(2026, 6, 29), 1)
        assert len(occ) == 1
        assert occ[0]["type"] == SCHEDULE_TYPE_DEPARTURE

    def test_disabled_schedule_empty(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_ENABLED: False,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_DAYS: [0],
            CONF_SCHEDULE_TIME: "07:00",
        })
        assert schedule_occurrences(sched, date(2026, 6, 29), 7) == []

    def test_occurrence_override_changes_time(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_DAYS: [0],
            CONF_SCHEDULE_TIME: "07:30",
        })
        schedule_id = sched[CONF_SCHEDULE_ID]
        overrides = [{
            "schedule_id": schedule_id,
            "date": "2026-06-29",
            CONF_SCHEDULE_TIME: "08:45",
        }]
        occ = schedule_occurrences(sched, date(2026, 6, 29), 1, overrides)
        assert len(occ) == 1
        assert occ[0]["time"] == "08:45"

    def test_occurrence_override_changes_away_window(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_AWAY,
            CONF_SCHEDULE_DAYS: [0],
            CONF_SCHEDULE_AWAY_START: "09:00",
            CONF_SCHEDULE_AWAY_END: "17:00",
        })
        schedule_id = sched[CONF_SCHEDULE_ID]
        overrides = [{
            "schedule_id": schedule_id,
            "date": "2026-06-29",
            CONF_SCHEDULE_AWAY_START: "10:00",
            CONF_SCHEDULE_AWAY_END: "15:00",
        }]
        occ = schedule_occurrences(sched, date(2026, 6, 29), 1, overrides)
        assert occ[0]["away_start"] == "10:00"
        assert occ[0]["away_end"] == "15:00"


class TestGetScheduleOverride:
    def test_finds_matching_override(self):
        overrides = [
            {"schedule_id": "s1", "date": "2026-06-29", CONF_SCHEDULE_TIME: "08:00"},
            {"schedule_id": "s2", "date": "2026-06-30", CONF_SCHEDULE_TIME: "09:00"},
        ]
        assert get_schedule_override("s1", "2026-06-29", overrides) == overrides[0]

    def test_returns_none_when_missing(self):
        overrides = [{"schedule_id": "s1", "date": "2026-06-29", CONF_SCHEDULE_TIME: "08:00"}]
        assert get_schedule_override("s2", "2026-06-29", overrides) is None
        assert get_schedule_override("s1", "2026-06-30", overrides) is None
        assert get_schedule_override("s1", "2026-06-29", None) is None
        assert get_schedule_override("s1", "2026-06-29", []) is None


class TestValidateScheduleOverride:
    def test_requires_schedule_id_and_date(self):
        with pytest.raises(ValueError, match="schedule_id and date"):
            validate_schedule_override({"date": "2026-06-29"})
        with pytest.raises(ValueError, match="schedule_id and date"):
            validate_schedule_override({"schedule_id": "s1"})

    def test_requires_at_least_one_field_beyond_id_date(self):
        with pytest.raises(ValueError, match="at least one field"):
            validate_schedule_override({"schedule_id": "s1", "date": "2026-06-29"})

    def test_normalizes_target_soc_float(self):
        result = validate_schedule_override({
            "schedule_id": "s1",
            "date": "2026-06-29",
            CONF_SCHEDULE_TARGET_SOC: "85",
        })
        assert result[CONF_SCHEDULE_TARGET_SOC] == 85.0
        assert result["schedule_id"] == "s1"
        assert result["date"] == "2026-06-29"

    def test_normalizes_departure_and_away_fields(self):
        result = validate_schedule_override({
            "schedule_id": "s1",
            "date": "2026-06-29",
            CONF_SCHEDULE_TIME: "08:30",
            CONF_SCHEDULE_AWAY_START: "10:00",
            CONF_SCHEDULE_AWAY_END: "15:00",
            CONF_SCHEDULE_DEPARTURE_AT_START: 1,
        })
        assert result[CONF_SCHEDULE_TIME] == "08:30"
        assert result[CONF_SCHEDULE_AWAY_START] == "10:00"
        assert result[CONF_SCHEDULE_AWAY_END] == "15:00"
        assert result[CONF_SCHEDULE_DEPARTURE_AT_START] is True


class TestApplyOccurrenceOverride:
    def test_merges_fields_into_occurrence(self):
        occurrence = {
            "schedule_id": "s1",
            "date": "2026-06-29",
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_TIME: "07:00",
        }
        override = {
            "schedule_id": "s1",
            "date": "2026-06-29",
            CONF_SCHEDULE_TIME: "08:45",
            CONF_SCHEDULE_TARGET_SOC: 90.0,
        }
        result = apply_occurrence_override(occurrence, override)
        assert result[CONF_SCHEDULE_TIME] == "08:45"
        assert result[CONF_SCHEDULE_TARGET_SOC] == 90.0
        assert occurrence[CONF_SCHEDULE_TIME] == "07:00"

    def test_returns_occurrence_unchanged_when_no_override(self):
        occurrence = {"schedule_id": "s1", "date": "2026-06-29"}
        assert apply_occurrence_override(occurrence, None) is occurrence


class TestMergeScheduleOverride:
    def test_merges_into_schedule_template(self):
        sched = validate_schedule({
            CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
            CONF_SCHEDULE_RECURRING: True,
            CONF_SCHEDULE_DAYS: [0],
            CONF_SCHEDULE_TIME: "07:00",
        })
        override = {
            "schedule_id": sched[CONF_SCHEDULE_ID],
            "date": "2026-06-29",
            CONF_SCHEDULE_TIME: "09:15",
        }
        result = merge_schedule_override(sched, override)
        assert result[CONF_SCHEDULE_TIME] == "09:15"
        assert sched[CONF_SCHEDULE_TIME] == "07:00"

    def test_returns_schedule_unchanged_when_no_override(self):
        sched = {CONF_SCHEDULE_TIME: "07:00"}
        assert merge_schedule_override(sched, None) is sched
