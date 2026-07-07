"""Regression tests for Charging Assistant overview page rendering."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OVERVIEW_JS = ROOT / "custom_components" / "charging_assistant" / "www" / "js" / "pages" / "overview.js"
HARNESS = ROOT / "tests" / "overview_render.harness.mjs"
STATES_HARNESS = ROOT / "tests" / "overview_states.harness.mjs"
SCHEDULE_HARNESS = ROOT / "tests" / "overview_schedule.harness.mjs"
DAILY_SAVINGS_HARNESS = ROOT / "tests" / "daily_savings.harness.mjs"
SCROLL_PRESERVE_HARNESS = ROOT / "tests" / "scroll_preserve.harness.mjs"


def test_overview_plan_summary_defines_currency() -> None:
    """Plan summary must resolve currency before formatting prices."""
    source = OVERVIEW_JS.read_text(encoding="utf-8")
    start = source.index("function buildPlanSummary")
    end = source.index("function buildDepartureInline", start)
    block = source[start:end]
    assert "const currency = currencySymbol(state)" in block


def test_overview_render_harness_passes() -> None:
    """Overview must render charge windows without throwing a currency ReferenceError."""
    result = subprocess.run(
        ["node", str(HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_overview_states_harness_passes() -> None:
    """Overview must render across the full state matrix without throwing."""
    result = subprocess.run(
        ["node", str(STATES_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_overview_schedule_harness_passes() -> None:
    """Overview today-schedule card must render occurrences and skip data attributes."""
    result = subprocess.run(
        ["node", str(SCHEDULE_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_daily_savings_harness_passes() -> None:
    """Daily savings KPI helper must compute non-negative values."""
    result = subprocess.run(
        ["node", str(DAILY_SAVINGS_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_scroll_preserve_harness_passes() -> None:
    """Scroll preservation and slot-based overview updates must not regress."""
    result = subprocess.run(
        ["node", str(SCROLL_PRESERVE_HARNESS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout
