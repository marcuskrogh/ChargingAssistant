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

    result = subprocess.run(
        ["node", str(HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout
