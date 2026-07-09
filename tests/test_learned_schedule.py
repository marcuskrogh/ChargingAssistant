"""Coordinator integration tests for the self-learning schedule feature."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.integration

from tests.support.coordinator_fixtures import (
    NOW,
    ChargingAssistantCoordinator,
    _make_entry,
    _make_hass,
    _make_solution,
)


async def _setup_with_heartbeat(coord: ChargingAssistantCoordinator):
    """Register listeners and capture the quarter-hour heartbeat callback."""
    captured = {}

    def _capture_time_change(_hass, cb, **kwargs):
        if kwargs.get("minute") == [0, 15, 30, 45]:
            captured["heartbeat"] = cb
            captured["kwargs"] = kwargs
        return MagicMock()

    with patch(
        "custom_components.charging_assistant.presence_orchestrator.async_track_time_change",
        side_effect=_capture_time_change,
    ):
        await coord.async_setup_listeners()
    return captured


@pytest.mark.asyncio
async def test_heartbeat_registered_on_locked_quarter_hour_grid():
    hass = _make_hass(car_connected=True)
    coord = ChargingAssistantCoordinator(hass, _make_entry())

    captured = await _setup_with_heartbeat(coord)

    assert "heartbeat" in captured
    assert captured["kwargs"] == {"minute": [0, 15, 30, 45], "second": 0}


@pytest.mark.asyncio
async def test_heartbeat_records_presence_sample():
    hass = _make_hass(car_connected=True)
    coord = ChargingAssistantCoordinator(hass, _make_entry())
    captured = await _setup_with_heartbeat(coord)

    captured["heartbeat"](NOW)

    events = coord._presence_log.events()
    assert len(events) == 1
    assert events[0]["connected"] is True


@pytest.mark.asyncio
async def test_heartbeat_skips_presence_without_sensor():
    hass = _make_hass(car_connected=True)
    coord = ChargingAssistantCoordinator(hass, _make_entry(car_connected_sensor=""))
    captured = await _setup_with_heartbeat(coord)

    captured["heartbeat"](NOW)

    assert coord._presence_log.events() == []


@pytest.mark.asyncio
async def test_heartbeat_skips_presence_when_sensor_unavailable():
    hass = _make_hass(car_connected=True)
    coord = ChargingAssistantCoordinator(hass, _make_entry())
    captured = await _setup_with_heartbeat(coord)
    hass.states.get.side_effect = lambda entity_id: None

    captured["heartbeat"](NOW)

    assert coord._presence_log.events() == []


def test_get_learned_schedule_before_training():
    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)

    payload = coord.get_learned_schedule()
    assert payload["available"] is True
    assert payload["model"] is None
    assert payload["suggestions"] == []
    assert payload["log"]["events"] == 0
    assert payload["min_days"] > 0


def test_get_learned_schedule_without_sensor():
    hass = _make_hass()
    entry = _make_entry(car_connected_sensor="")
    coord = ChargingAssistantCoordinator(hass, entry)

    payload = coord.get_learned_schedule()
    assert payload["available"] is False


def test_get_learned_schedule_suggestions_use_target_soc():
    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord._target_soc_pct = 90.0
    coord._presence_model = {
        "ready": True,
        "status": "ready",
        "slots_per_day": 96,
        # Away Monday 08:00–16:00 on the locked 15-min grid (7×96 slots)
        "p_away": [0.9 if 8 * 4 <= i < 16 * 4 else 0.1 for i in range(672)],
        "confidence": [0.8] * 672,
    }

    payload = coord.get_learned_schedule()
    assert payload["suggestions"]
    departures = [s for s in payload["suggestions"] if s["type"] == "departure"]
    assert departures[0]["target_soc"] == 90.0


@pytest.mark.asyncio
async def test_train_presence_model_persists_result():
    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    hass.async_add_executor_job = AsyncMock(side_effect=lambda fn, *args: fn(*args))
    coord._presence_model_store.async_save = AsyncMock()

    model = await coord.async_train_presence_model()

    assert model["ready"] is False
    assert model["status"] == "no_data"
    assert coord._presence_model is model
    coord._presence_model_store.async_save.assert_awaited_once_with(model)


@pytest.mark.asyncio
async def test_train_if_stale_skips_fresh_model():
    from custom_components.charging_assistant.schedule_learner import MODEL_VERSION

    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord._presence_model = {
        "version": MODEL_VERSION,
        "trained_at": (NOW - timedelta(hours=2)).isoformat(),
    }
    coord._presence.async_train_presence_model = AsyncMock()

    await coord.async_train_presence_model_if_stale()
    coord._presence.async_train_presence_model.assert_not_awaited()


@pytest.mark.asyncio
async def test_train_if_stale_retrains_on_model_version_mismatch():
    """A fresh model from an older grid layout must be retrained, not kept."""
    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord._presence_model = {
        "version": 1,   # pre-lock 30-min grid
        "trained_at": (NOW - timedelta(hours=1)).isoformat(),
    }
    coord._presence.async_train_presence_model = AsyncMock()

    await coord.async_train_presence_model_if_stale()
    coord._presence.async_train_presence_model.assert_awaited_once()


@pytest.mark.asyncio
async def test_train_if_stale_retrains_old_or_missing_model():
    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord._presence.async_train_presence_model = AsyncMock()

    coord._presence_model = None
    await coord.async_train_presence_model_if_stale()
    assert coord._presence.async_train_presence_model.await_count == 1

    coord._presence_model = {"trained_at": (NOW - timedelta(days=3)).isoformat()}
    await coord.async_train_presence_model_if_stale()
    assert coord._presence.async_train_presence_model.await_count == 2


@pytest.mark.asyncio
async def test_presence_transition_listener_records_events():
    from types import SimpleNamespace
    from unittest.mock import patch

    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)

    callback_holder = {}

    def _capture(_hass, entities, cb):
        if entities == ["binary_sensor.car_plugged_in"]:
            callback_holder["fn"] = cb
        return MagicMock()

    with patch(
        "custom_components.charging_assistant.presence_orchestrator.async_track_state_change_event",
        side_effect=_capture,
    ):
        await coord.async_setup_listeners()

    assert "fn" in callback_holder
    event = SimpleNamespace(data={"new_state": SimpleNamespace(state="off", attributes={})})
    callback_holder["fn"](event)
    events = coord._presence_log.events()
    assert len(events) == 1
    assert events[0]["connected"] is False

    # unknown/unavailable states are ignored
    callback_holder["fn"](SimpleNamespace(data={"new_state": SimpleNamespace(state="unavailable", attributes={})}))
    assert len(coord._presence_log.events()) == 1
