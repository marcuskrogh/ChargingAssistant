"""Regression tests for Charging Assistant panel sidebar-navigation lifecycle."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PANEL_JS = ROOT / "custom_components" / "charging_assistant" / "www" / "charging-assistant-panel.js"
HARNESS = ROOT / "tests" / "panel_lifecycle.harness.mjs"


def test_panel_lifecycle_handles_sidebar_navigation() -> None:
    """Panel must boot after HA sidebar navigation without a force reload."""
    source = PANEL_JS.read_text(encoding="utf-8")
    assert "connectedCallback" in source
    assert "setProperties" in source
    assert "_bootGeneration" in source
    assert "_renderGeneration" in source
    assert "_createGuardedContainer" in source
    assert "_resumePanel" not in source
    assert "_initialized" not in source

    # Self-healing watchdog: a stalled boot must be retried so the panel can
    # never get permanently stuck on "INITIALIZING…" requiring a force reload.
    assert "_startBootWatchdog" in source
    assert "_clearBootWatchdog" in source
    assert "BOOT_WATCHDOG_MS" in source
    assert "_ensureImportMap" in source
    assert "dataset.version" in source or "dataset?.version" in source
    assert "_ensureBooted" in source
    assert "_resetStaleBoot" in source
    assert "panel-hash.js" in source
    assert "_renderBootPlaceholder" in source
    assert "customElements.get" in source
    assert "(() => {" in source
    assert "customElements.get('ha-charging-assistant-panel')" in source

    # First paint must not block on the WebSocket round-trip: the page is
    # rendered immediately and coordinator state is fetched in the background
    # (the old blocking `this._state = await this._conn.getState()` is gone).
    assert "this._state = await this._conn.getState()" not in source
    assert "this._fetchState();" in source

    result = subprocess.run(
        ["node", str(HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_panel_hash_does_not_leak_onto_ha_routes() -> None:
    """Panel hashes must not persist on HA routes such as /config/integrations."""
    source = PANEL_JS.read_text(encoding="utf-8")
    assert "stripLeakedPanelHash" in source or "_stripLeakedPanelHash" in source
    assert "installPanelHashGuard" in source

    harness = ROOT / "tests" / "panel_hash.harness.mjs"
    result = subprocess.run(
        ["node", str(harness)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_panel_watchdog_recovers_stalled_boot() -> None:
    """A boot that stalls before a router exists must self-recover (no reload)."""
    harness = ROOT / "tests" / "panel_watchdog.harness.mjs"
    result = subprocess.run(
        ["node", str(harness)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_panel_remount_after_sidebar_navigation() -> None:
    """Fresh element must boot on every HA sidebar visit without a full reload."""
    harness = ROOT / "tests" / "panel_remount.harness.mjs"
    result = subprocess.run(
        ["node", str(harness)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_panel_global_scope_survives_cross_panel_navigation() -> None:
    """Entry script must not throw when another panel already declared BASE_PATH globally."""
    source = PANEL_JS.read_text(encoding="utf-8")
    assert "(() => {" in source
    assert "customElements.get('ha-charging-assistant-panel')" in source

    harness = ROOT / "tests" / "panel_global_scope.harness.mjs"
    result = subprocess.run(
        ["node", str(harness)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_panel_state_refresh_after_boot() -> None:
    """Coordinator state arriving after first paint must refresh the active page."""
    source = PANEL_JS.read_text(encoding="utf-8")
    assert "_stateSnapshot" in source
    assert "_scheduleStateRetry" in source
    assert "_isMeaningfulState" in source

    harness = ROOT / "tests" / "panel_state_refresh.harness.mjs"
    result = subprocess.run(
        ["node", str(harness)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout
