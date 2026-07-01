"""Regression test for the forecast-grid-anchor JS harness."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "forecast_grid_anchor.harness.mjs"


def test_forecast_grid_anchor_harness_passes() -> None:
    """Forecast index -> timestamp conversions must anchor at state.plan_start."""
    result = subprocess.run(
        ["node", str(HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout
