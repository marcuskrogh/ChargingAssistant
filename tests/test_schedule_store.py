"""Unit tests for ScheduleStore."""

from __future__ import annotations

import importlib.util
import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.unit

ROOT = Path(__file__).resolve().parent.parent
COMP = ROOT / "custom_components" / "charging_assistant"


def _install_ha_mocks() -> None:
    if "custom_components.charging_assistant.schedule_store" in sys.modules:
        return
    ha = types.ModuleType("homeassistant")
    ha.__path__ = []
    sys.modules.setdefault("homeassistant", ha)


def _load_schedule_store():
    _install_ha_mocks()
    pkg = types.ModuleType("custom_components")
    pkg.__path__ = [str(ROOT / "custom_components")]
    subpkg = types.ModuleType("custom_components.charging_assistant")
    subpkg.__path__ = [str(COMP)]
    sys.modules.setdefault("custom_components", pkg)
    sys.modules.setdefault("custom_components.charging_assistant", subpkg)

    for name, path in (
        ("const", COMP / "const.py"),
        ("time_utils", COMP / "time_utils.py"),
        ("schedule_model", COMP / "schedule_model.py"),
    ):
        if f"custom_components.charging_assistant.{name}" in sys.modules:
            continue
        spec = importlib.util.spec_from_file_location(
            f"custom_components.charging_assistant.{name}",
            path,
        )
        mod = importlib.util.module_from_spec(spec)
        sys.modules[f"custom_components.charging_assistant.{name}"] = mod
        spec.loader.exec_module(mod)

    spec = importlib.util.spec_from_file_location(
        "custom_components.charging_assistant.schedule_store",
        COMP / "schedule_store.py",
    )
    mod = importlib.util.module_from_spec(spec)
    sys.modules["custom_components.charging_assistant.schedule_store"] = mod
    spec.loader.exec_module(mod)
    return mod


store_mod = _load_schedule_store()
ScheduleStore = store_mod.ScheduleStore

from custom_components.charging_assistant.const import (  # noqa: E402
    CONF_PERSISTED_SCHEDULES,
    CONF_PERSISTED_SCHEDULE_OVERRIDES,
    CONF_PERSISTED_SCHEDULE_SKIPS,
    CONF_PERSISTED_SKIP_DATES,
    CONF_SCHEDULE_DAYS,
    CONF_SCHEDULE_ENABLED,
    CONF_SCHEDULE_ID,
    CONF_SCHEDULE_TARGET_SOC,
    CONF_SCHEDULE_TIME,
    CONF_SCHEDULE_TYPE,
    SCHEDULE_TYPE_DEPARTURE,
)


def _departure_schedule(schedule_id: str = "sched-a") -> dict:
    return {
        CONF_SCHEDULE_ID: schedule_id,
        CONF_SCHEDULE_TYPE: SCHEDULE_TYPE_DEPARTURE,
        CONF_SCHEDULE_ENABLED: True,
        CONF_SCHEDULE_DAYS: [0, 1, 2, 3, 4],
        CONF_SCHEDULE_TIME: "07:30",
        CONF_SCHEDULE_TARGET_SOC: 80,
    }


def test_from_entry_data_loads_schedules_and_skips():
    data = {
        CONF_PERSISTED_SCHEDULES: [_departure_schedule()],
        CONF_PERSISTED_SCHEDULE_SKIPS: [{"schedule_id": "sched-a", "date": "2026-06-29"}],
        CONF_PERSISTED_SKIP_DATES: [],
    }
    store = ScheduleStore.from_entry_data(lambda key, default: data.get(key, default))
    assert len(store.get_schedules()) == 1
    assert store.get_schedule_skips() == [{"schedule_id": "sched-a", "date": "2026-06-29"}]


def test_skip_and_resume_occurrence_notifies_on_change():
    on_changed = MagicMock()
    store = ScheduleStore([_departure_schedule()], [], [], on_changed=on_changed)
    store.skip_schedule_occurrence("sched-a", "2026-06-29")
    assert store.get_schedule_skips() == [{"schedule_id": "sched-a", "date": "2026-06-29"}]
    on_changed.assert_called_once()

    on_changed.reset_mock()
    store.skip_schedule_occurrence("sched-a", "2026-06-29")
    on_changed.assert_not_called()

    store.resume_schedule_occurrence("sched-a", "2026-06-29")
    assert store.get_schedule_skips() == []
    assert on_changed.call_count == 1


def test_legacy_skip_for_date_skips_all_schedules():
    store = ScheduleStore(
        [_departure_schedule("a"), _departure_schedule("b")],
        [],
        [],
    )
    store.skip_schedule_for_date("2026-06-29")
    skips = store.get_schedule_skips()
    assert {"schedule_id": "a", "date": "2026-06-29"} in skips
    assert {"schedule_id": "b", "date": "2026-06-29"} in skips
    assert "2026-06-29" in store.get_schedule_skip_dates()


def test_persist_fields_round_trip():
    store = ScheduleStore([_departure_schedule()], [], [])
    fields = store.persist_fields()
    assert CONF_PERSISTED_SCHEDULES in fields
    assert CONF_PERSISTED_SCHEDULE_SKIPS in fields
    assert CONF_PERSISTED_SKIP_DATES in fields
    assert CONF_PERSISTED_SCHEDULE_OVERRIDES in fields


def test_set_and_clear_occurrence_override():
    on_changed = MagicMock()
    store = ScheduleStore([_departure_schedule()], [], [], on_changed=on_changed)
    store.set_schedule_occurrence_override({
        "schedule_id": "sched-a",
        "date": "2026-06-29",
        "time": "09:00",
    })
    assert store.get_schedule_overrides() == [{
        "schedule_id": "sched-a",
        "date": "2026-06-29",
        "time": "09:00",
    }]
    on_changed.assert_called_once()

    store.clear_schedule_occurrence_override("sched-a", "2026-06-29")
    assert store.get_schedule_overrides() == []
