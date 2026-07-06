"""Regression test for statistics page JS harness."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "statistics_page.harness.mjs"


def test_statistics_page_harness_passes() -> None:
    """Statistics page must preserve selection, monthly grid, and comparison rendering."""
    result = subprocess.run(
        ["node", str(HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout
