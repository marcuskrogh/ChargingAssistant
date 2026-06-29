"""Regression tests for schedule page and timeline constraint harnesses."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEDULE_PAGE_HARNESS = ROOT / "tests" / "schedule_page.harness.mjs"
TIMELINE_HARNESS = ROOT / "tests" / "timeline_constraints.harness.mjs"


def test_schedule_page_harness_passes() -> None:
    """Schedule page must render typed schedules and timeline without throwing."""
    result = subprocess.run(
        ["node", str(SCHEDULE_PAGE_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_timeline_constraints_harness_passes() -> None:
    """Timeline constraints must handle typed and legacy schedule formats."""
    result = subprocess.run(
        ["node", str(TIMELINE_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout
