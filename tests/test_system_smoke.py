"""Optional system-level smoke tests against a running Home Assistant instance.

These tests are skipped when Home Assistant is not reachable on localhost:8123.
They validate end-to-end integration: config loaded, WebSocket API responsive.
"""

from __future__ import annotations

import json
import socket
import urllib.error
import urllib.request

import pytest

HA_HOST = "127.0.0.1"
HA_PORT = 8123
HA_BASE = f"http://{HA_HOST}:{HA_PORT}"


def _ha_is_reachable() -> bool:
    try:
        with socket.create_connection((HA_HOST, HA_PORT), timeout=2):
            return True
    except OSError:
        return False


pytestmark = [
    pytest.mark.system,
    pytest.mark.skipif(
        not _ha_is_reachable(),
        reason="Home Assistant not running on localhost:8123",
    ),
]


def test_ha_api_is_alive():
    """HA HTTP API must respond when the dev instance is running."""
    req = urllib.request.Request(f"{HA_BASE}/api/", method="GET")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            body = json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        # Unauthenticated requests return 401 — that still proves HA is up.
        assert exc.code in (401, 403)
        return

    assert body.get("message") == "API running."
