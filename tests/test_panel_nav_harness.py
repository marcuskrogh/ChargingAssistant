"""Regression tests for panel navigation and content-link harnesses."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.harness import run_harness

pytestmark = pytest.mark.harness

ROOT = Path(__file__).resolve().parent.parent
PANEL_NAV_HARNESS = ROOT / "tests" / "panel_nav_clicks.harness.mjs"
CONTENT_LINKS_HARNESS = ROOT / "tests" / "content_links.harness.mjs"
UTILS_HARNESS = ROOT / "tests" / "utils.harness.mjs"


def test_panel_nav_clicks_harness_passes() -> None:
    """In-panel nav links must route to the correct page."""
    run_harness(PANEL_NAV_HARNESS)


def test_content_links_harness_passes() -> None:
    """Delegated content links must route without full page reload."""
    run_harness(CONTENT_LINKS_HARNESS)


def test_utils_harness_passes() -> None:
    """Shared utils helpers (todayDateStr, forecastAnchorMs) must work."""
    run_harness(UTILS_HARNESS)
