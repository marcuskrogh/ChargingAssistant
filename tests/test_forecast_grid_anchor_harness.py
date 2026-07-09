"""Regression test for the forecast-grid-anchor JS harness."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.harness import run_harness

pytestmark = pytest.mark.harness

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "forecast_grid_anchor.harness.mjs"


def test_forecast_grid_anchor_harness_passes() -> None:
    """Forecast index -> timestamp conversions must anchor at state.plan_start."""
    run_harness(HARNESS)
