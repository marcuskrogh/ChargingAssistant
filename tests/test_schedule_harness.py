"""Regression tests for schedule page and timeline constraint harnesses."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEDULE_PAGE_HARNESS = ROOT / "tests" / "schedule_page.harness.mjs"
TIMELINE_HARNESS = ROOT / "tests" / "timeline_constraints.harness.mjs"
CHART_LIVE_SOC_HARNESS = ROOT / "tests" / "chart_live_soc.harness.mjs"
PRICE_BAR_CHART_HARNESS = ROOT / "tests" / "price_bar_chart.harness.mjs"
LEARNED_SCHEDULE_HARNESS = ROOT / "tests" / "learned_schedule.harness.mjs"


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


def test_learned_schedule_harness_passes() -> None:
    """Learned-schedule section must render status, heatmap, and suggestions."""
    result = subprocess.run(
        ["node", str(LEARNED_SCHEDULE_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_chart_live_soc_harness_passes() -> None:
    """Overview plots must anchor stale MPC forecast at live sensor SoC."""
    result = subprocess.run(
        ["node", str(CHART_LIVE_SOC_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_price_bar_chart_harness_passes() -> None:
    """Price Forecast bar chart must render history bars and compact layout."""
    result = subprocess.run(
        ["node", str(PRICE_BAR_CHART_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout
