"""Integration tests for PresenceOrchestrator."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

pytestmark = pytest.mark.integration

from custom_components.charging_assistant.const import LEARNING_MIN_COVERAGE, LEARNING_MIN_DAYS
from custom_components.charging_assistant.presence_orchestrator import PresenceOrchestrator
from tests.support.bootstrap import NOW, make_hass


@pytest.fixture
def orchestrator(hass):
    orch = PresenceOrchestrator(
        hass,
        "test_entry",
        car_connected_sensor="binary_sensor.car_plugged_in",
        target_soc_pct=80.0,
        read_presence_sample=lambda: True,
    )
    orch._presence_log.async_load = AsyncMock()
    orch._presence_model_store.async_load = AsyncMock(return_value=None)
    orch._presence_log.async_save_now = AsyncMock()
    orch._presence_model_store.async_save = AsyncMock()
    orch._presence_log.events = MagicMock(return_value=[])
    orch._presence_log.stats = MagicMock(return_value={"events": 0})
    return orch


@pytest.mark.asyncio
async def test_async_load_restores_model(orchestrator):
    orchestrator._presence_model_store.async_load.return_value = {"version": 1, "ready": False}
    await orchestrator.async_load()
    assert orchestrator.model == {"version": 1, "ready": False}


def test_setup_listeners_registers_three_trackers(hass, orchestrator):
    with patch(
        "custom_components.charging_assistant.presence_orchestrator.async_track_state_change_event",
    ) as track_state, patch(
        "custom_components.charging_assistant.presence_orchestrator.async_track_time_change",
    ) as track_time:
        track_state.return_value = MagicMock()
        track_time.return_value = MagicMock()
        orchestrator.setup_listeners()

    track_state.assert_called_once()
    assert track_time.call_count == 2


def test_shutdown_listeners_unsubscribes(orchestrator):
    unsub = MagicMock()
    orchestrator._unsub_presence_sensor = unsub
    orchestrator._unsub_presence_heartbeat = unsub
    orchestrator._unsub_nightly_training = unsub

    orchestrator.shutdown_listeners()

    assert orchestrator._unsub_presence_sensor is None
    assert unsub.call_count == 3


def test_get_learned_schedule_without_model(orchestrator):
    payload = orchestrator.get_learned_schedule()
    assert payload["available"] is True
    assert payload["suggestions"] == []
    assert payload["min_days"] == LEARNING_MIN_DAYS
    assert payload["min_coverage"] == LEARNING_MIN_COVERAGE


def test_get_learned_schedule_with_ready_model(orchestrator):
    orchestrator._presence_model = {
        "ready": True,
        "probabilities": [[0.1] * 96 for _ in range(7)],
        "version": 1,
    }
    with patch(
        "custom_components.charging_assistant.presence_orchestrator.suggest_schedules",
        return_value=[{"type": "away"}],
    ):
        payload = orchestrator.get_learned_schedule()
    assert payload["suggestions"] == [{"type": "away"}]


@pytest.mark.asyncio
async def test_async_train_presence_model_persists(orchestrator, hass):
    model = {"ready": False, "status": "insufficient_data", "num_samples": 0}
    hass.async_add_executor_job = AsyncMock(return_value=model)

    with patch(
        "custom_components.charging_assistant.presence_orchestrator.train_model",
        return_value=model,
    ):
        result = await orchestrator.async_train_presence_model()

    assert result == model
    assert orchestrator.model == model
    orchestrator._presence_model_store.async_save.assert_awaited_once_with(model)


@pytest.mark.asyncio
async def test_async_train_presence_model_if_stale_skips_fresh_model(orchestrator):
    orchestrator._presence_model = {
        "version": 2,
        "trained_at": NOW.isoformat(),
        "ready": True,
    }
    orchestrator.async_train_presence_model = AsyncMock()

    with patch(
        "custom_components.charging_assistant.presence_orchestrator.MODEL_VERSION",
        2,
    ):
        await orchestrator.async_train_presence_model_if_stale(max_age_hours=24.0)

    orchestrator.async_train_presence_model.assert_not_awaited()
