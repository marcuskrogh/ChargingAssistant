"""Helpers for exercising registered WebSocket command handlers in tests."""

from __future__ import annotations

from typing import Any, Callable
from unittest.mock import MagicMock

import custom_components.charging_assistant.websocket_api as ws_mod


def capture_websocket_handlers(register_fn, hass) -> dict[str, Callable[..., Any]]:
    """Call register_fn(hass) and return {handler_name: handler}."""
    captured: list[Callable[..., Any]] = []
    original = ws_mod.websocket_api.async_register_command

    def _register(_hass, handler):
        captured.append(handler)

    ws_mod.websocket_api.async_register_command = MagicMock(side_effect=_register)
    try:
        register_fn(hass)
    finally:
        ws_mod.websocket_api.async_register_command = original

    return {handler.__name__: handler for handler in captured}


def ws_connection() -> MagicMock:
    conn = MagicMock()
    conn.send_result = MagicMock()
    conn.send_error = MagicMock()
    return conn
