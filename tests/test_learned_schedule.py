"""Coordinator integration tests for the self-learning schedule feature."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest

from tests.test_coordinator import (
    NOW,
    ChargingAssistantCoordinator,
    _make_entry,
    _make_hass,
    _make_solution,
)


def _prepare(coord: ChargingAssistantCoordinator) -> None:
    coord._controller.solve = MagicMock(return_value=_make_solution())
    coord._price_forecast = [0.12] * 12


@pytest.mark.asyncio
async def test_update_records_presence_heartbeat():
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    _prepare(coord)

    await coord._async_update_data()

    events = coord._presence_log.events()
    assert len(events) == 1
    assert events[0]["connected"] is True


@pytest.mark.asyncio
async def test_update_skips_presence_without_sensor():
    hass = _make_hass(car_connected=True)
    entry = _make_entry(car_connected_sensor="")
    coord = ChargingAssistantCoordinator(hass, entry)
    _prepare(coord)

    await coord._async_update_data()

    assert coord._presence_log.events() == []


@pytest.mark.asyncio
async def test_update_skips_presence_when_sensor_unavailable():
    hass = _make_hass(car_connected=True)
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    _prepare(coord)
    hass.states.get.side_effect = lambda entity_id: None

    await coord._async_update_data()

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
        "slots_per_day": 48,
        "p_away": [0.9 if 0 * 48 + 16 <= i < 0 * 48 + 32 else 0.1 for i in range(336)],
        "confidence": [0.8] * 336,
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
    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord._presence_model = {"trained_at": (NOW - timedelta(hours=2)).isoformat()}
    coord.async_train_presence_model = AsyncMock()

    await coord.async_train_presence_model_if_stale()
    coord.async_train_presence_model.assert_not_awaited()


@pytest.mark.asyncio
async def test_train_if_stale_retrains_old_or_missing_model():
    hass = _make_hass()
    entry = _make_entry()
    coord = ChargingAssistantCoordinator(hass, entry)
    coord.async_train_presence_model = AsyncMock()

    coord._presence_model = None
    await coord.async_train_presence_model_if_stale()
    assert coord.async_train_presence_model.await_count == 1

    coord._presence_model = {"trained_at": (NOW - timedelta(days=3)).isoformat()}
    await coord.async_train_presence_model_if_stale()
    assert coord.async_train_presence_model.await_count == 2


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
        "custom_components.charging_assistant.coordinator.async_track_state_change_event",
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
