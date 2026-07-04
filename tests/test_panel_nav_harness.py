"""Regression tests for panel navigation and content-link harnesses."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PANEL_NAV_HARNESS = ROOT / "tests" / "panel_nav_clicks.harness.mjs"
CONTENT_LINKS_HARNESS = ROOT / "tests" / "content_links.harness.mjs"
UTILS_HARNESS = ROOT / "tests" / "utils.harness.mjs"


def _run_harness(path: Path) -> None:
    result = subprocess.run(
        ["node", str(path)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_panel_nav_clicks_harness_passes() -> None:
    """In-panel nav links must route to the correct page."""
    _run_harness(PANEL_NAV_HARNESS)


def test_content_links_harness_passes() -> None:
    """Delegated content links must route without full page reload."""
    _run_harness(CONTENT_LINKS_HARNESS)


def test_utils_harness_passes() -> None:
    """Shared utils helpers (todayDateStr, forecastAnchorMs) must work."""
    _run_harness(UTILS_HARNESS)
