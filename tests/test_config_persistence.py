"""Tests for config entry persistence helpers and runtime state hydration."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from custom_components.charging_assistant.config_persistence import (
    UPDATE_CONFIG_CONF_MAP,
    persist_config_updates,
    persist_entry_fields,
)
from custom_components.charging_assistant.const import (
    CONF_DEPARTURE_TIME,
    CONF_SESSION_COST,
    CONF_SESSION_ENERGY,
    CONF_SMART_CHARGING_ENABLED,
    CONF_TARGET_SOC,
)


def test_update_config_conf_map_covers_tuning_keys():
    assert "target_soc" in UPDATE_CONFIG_CONF_MAP
    assert "grid_limit" in UPDATE_CONFIG_CONF_MAP


def test_persist_config_updates_writes_mapped_fields():
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {"ev_name": "EV"}
    persist_config_updates(hass, entry, {"target_soc": 85.0, "unknown": 1})
    hass.config_entries.async_update_entry.assert_called_once()
    saved = hass.config_entries.async_update_entry.call_args.kwargs["data"]
    assert saved[CONF_TARGET_SOC] == 85.0
    assert "unknown" not in saved


def test_persist_entry_fields_merges_runtime_state():
    hass = MagicMock()
    entry = MagicMock()
    entry.data = {"ev_name": "EV"}
    persist_entry_fields(hass, entry, {
        CONF_SESSION_ENERGY: 3.5,
        CONF_SESSION_COST: 0.42,
        CONF_DEPARTURE_TIME: "2026-07-05T07:00:00+00:00",
    })
    saved = hass.config_entries.async_update_entry.call_args.kwargs["data"]
    assert saved[CONF_SESSION_ENERGY] == 3.5
    assert saved[CONF_SESSION_COST] == 0.42
    assert saved[CONF_DEPARTURE_TIME] == "2026-07-05T07:00:00+00:00"
    assert saved["ev_name"] == "EV"


@pytest.mark.asyncio
async def test_coordinator_hydrates_persisted_runtime_state():
    from tests.support.coordinator_fixtures import ChargingAssistantCoordinator, _make_entry, _make_hass

    future = (datetime.now(timezone.utc) + timedelta(hours=6)).isoformat()
    entry = _make_entry()
    entry.data = {
        **entry.data,
        CONF_SESSION_ENERGY: 4.2,
        CONF_SESSION_COST: 0.9,
        CONF_DEPARTURE_TIME: future,
        CONF_SMART_CHARGING_ENABLED: False,
        CONF_TARGET_SOC: 72,
    }
    coord = ChargingAssistantCoordinator(_make_hass(), entry)
    assert coord._session_energy_kwh == pytest.approx(4.2)
    assert coord._session_cost == pytest.approx(0.9)
    assert coord._departure_time is not None
    assert coord._smart_charging_enabled is False
    assert coord._target_soc_pct == 72


def test_set_departure_persists_to_config_entry():
    from tests.support.coordinator_fixtures import ChargingAssistantCoordinator, _make_entry, _make_hass

    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord.hass = hass
    departure = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()
    coord.set_departure(departure, 88)
    hass.config_entries.async_update_entry.assert_called()
    saved = hass.config_entries.async_update_entry.call_args.kwargs["data"]
    assert saved[CONF_DEPARTURE_TIME] == departure
    assert saved[CONF_TARGET_SOC] == 88
