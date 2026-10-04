"""Regression test for the mobile panel scrollport."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.harness import run_harness

pytestmark = pytest.mark.harness

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "panel_scroll.harness.mjs"


def test_panel_scroll_harness_passes() -> None:
    """A fast scroll on the mobile shell must land on the true top and bottom."""
    run_harness(HARNESS)
