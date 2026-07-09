"""Unit tests for DebouncedJsonStore."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

pytestmark = pytest.mark.unit

from custom_components.charging_assistant.storage_base import DebouncedJsonStore


@pytest.mark.asyncio
async def test_debounced_json_store_load_and_save(hass):
    store = DebouncedJsonStore(hass, "charging_assistant.test")
    store._store.async_load.return_value = {"value": 1}

    loaded = await store.async_load()
    assert loaded == {"value": 1}
    store._store.async_load.assert_awaited_once()


@pytest.mark.asyncio
async def test_debounced_json_store_schedule_save(hass):
    store = DebouncedJsonStore(hass, "charging_assistant.test")
    builder = MagicMock(return_value={"saved": True})

    store.async_schedule_save(builder, 2.5)
    store._store.async_delay_save.assert_called_once_with(builder, 2.5)


@pytest.mark.asyncio
async def test_debounced_json_store_save_now(hass):
    store = DebouncedJsonStore(hass, "charging_assistant.test")
    payload = {"flush": True}

    await store.async_save_now(payload)
    store._store.async_save.assert_awaited_once_with(payload)
