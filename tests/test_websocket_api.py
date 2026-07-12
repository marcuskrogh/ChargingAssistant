"""Integration tests for websocket_api command dispatch."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import pytest

pytestmark = pytest.mark.integration

from custom_components.charging_assistant.const import DOMAIN
from custom_components.charging_assistant.websocket_api import (
    _get_coordinator,
    _run_coordinator_command,
)
from tests.support.bootstrap import make_entry, make_hass


def _connection():
    conn = MagicMock()
    conn.send_result = MagicMock()
    conn.send_error = MagicMock()
    return conn


def test_get_coordinator_returns_first_entry(hass, coordinator):
    hass.data[DOMAIN] = {"test_entry": {"coordinator": coordinator}}
    assert _get_coordinator(hass) is coordinator


def test_get_coordinator_raises_when_missing(hass):
    hass.data[DOMAIN] = {}
    with pytest.raises(RuntimeError, match="coordinator not found"):
        _get_coordinator(hass)


@pytest.mark.asyncio
async def test_run_coordinator_command_sends_result(hass, coordinator):
    hass.data[DOMAIN] = {"test_entry": {"coordinator": coordinator}}
    coordinator.get_panel_state = MagicMock(return_value={"soc": 50.0})
    conn = _connection()
    msg = {"id": 42}

    await _run_coordinator_command(
        hass, conn, msg, "state_fetch_failed",
        lambda c, _m: c.get_panel_state(),
    )

    conn.send_result.assert_called_once_with(42, {"soc": 50.0})
    conn.send_error.assert_not_called()


@pytest.mark.asyncio
async def test_run_coordinator_command_refreshes_when_requested(hass, coordinator):
    hass.data[DOMAIN] = {"test_entry": {"coordinator": coordinator}}
    coordinator.async_refresh = AsyncMock()
    conn = _connection()
    msg = {"id": 7}

    await _run_coordinator_command(
        hass, conn, msg, "recalculate_failed",
        lambda c, _m: None,
        refresh=True,
        default_result={"ok": True},
    )

    coordinator.async_refresh.assert_awaited_once()
    conn.send_result.assert_called_once_with(7, {"ok": True})


@pytest.mark.asyncio
async def test_run_coordinator_command_sends_error_on_failure(hass, coordinator):
    hass.data[DOMAIN] = {"test_entry": {"coordinator": coordinator}}
    coordinator.set_smart_charging = MagicMock(side_effect=ValueError("bad toggle"))
    conn = _connection()
    msg = {"id": 99}

    await _run_coordinator_command(
        hass, conn, msg, "set_smart_charging_failed",
        lambda c, _m: c.set_smart_charging(True),
        refresh=True,
    )

    conn.send_error.assert_called_once_with(99, "set_smart_charging_failed", "bad toggle")
    conn.send_result.assert_not_called()


@pytest.mark.asyncio
async def test_run_coordinator_command_awaits_async_handler(hass, coordinator):
    hass.data[DOMAIN] = {"test_entry": {"coordinator": coordinator}}

    async def _async_handler(c, _m):
        return {"trained": True}

    coordinator.async_train_presence_model = AsyncMock(return_value={"ready": True})
    coordinator.get_learned_schedule = MagicMock(return_value={"suggestions": []})
    conn = _connection()
    msg = {"id": 3}

    async def _train(c, _m):
        await c.async_train_presence_model()
        return c.get_learned_schedule()

    await _run_coordinator_command(
        hass, conn, msg, "train_schedule_model_failed",
        _train,
    )

    coordinator.async_train_presence_model.assert_awaited_once()
    conn.send_result.assert_called_once_with(3, {"suggestions": []})
