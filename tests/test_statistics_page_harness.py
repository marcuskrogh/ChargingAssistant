"""Regression test for statistics page JS harness."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.harness import run_harness

pytestmark = pytest.mark.harness

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "statistics_page.harness.mjs"


def test_statistics_page_harness_passes() -> None:
    """Statistics page must preserve selection, monthly grid, and comparison rendering."""
    run_harness(HARNESS)
