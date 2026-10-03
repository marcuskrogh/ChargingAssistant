"""Regression tests for Charging Assistant overview page rendering."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.harness import run_harness

pytestmark = pytest.mark.harness

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "overview_render.harness.mjs"
STATES_HARNESS = ROOT / "tests" / "overview_states.harness.mjs"
SCHEDULE_HARNESS = ROOT / "tests" / "overview_schedule.harness.mjs"
DAILY_SAVINGS_HARNESS = ROOT / "tests" / "daily_savings.harness.mjs"
SCROLL_PRESERVE_HARNESS = ROOT / "tests" / "scroll_preserve.harness.mjs"
FORECAST_GRID_ANCHOR_HARNESS = ROOT / "tests" / "forecast_grid_anchor.harness.mjs"
EDITOR_REFRESH_HARNESS = ROOT / "tests" / "overview_editor_refresh.harness.mjs"
NEXT_SCHEDULES_HARNESS = ROOT / "tests" / "overview_next_schedules.harness.mjs"


def test_overview_render_harness_passes() -> None:
    """Overview must render charge windows without throwing a currency ReferenceError."""
    run_harness(HARNESS)


def test_overview_states_harness_passes() -> None:
    """Overview must render across the full state matrix without throwing."""
    run_harness(STATES_HARNESS)


def test_overview_schedule_harness_passes() -> None:
    """Overview today-schedule card must render occurrences and skip data attributes."""
    run_harness(SCHEDULE_HARNESS)


def test_daily_savings_harness_passes() -> None:
    """Daily savings KPI helper must compute non-negative values."""
    run_harness(DAILY_SAVINGS_HARNESS)


def test_scroll_preserve_harness_passes() -> None:
    """Scroll preservation and slot-based overview updates must not regress."""
    run_harness(SCROLL_PRESERVE_HARNESS)


def test_forecast_grid_anchor_harness_passes() -> None:
    """Forecast index -> timestamp conversions must anchor at state.plan_start."""
    run_harness(FORECAST_GRID_ANCHOR_HARNESS)


def test_overview_editor_refresh_harness_passes() -> None:
    """Overview Add stays open across refresh and saves without leaving the page."""
    run_harness(EDITOR_REFRESH_HARNESS)


def test_overview_next_schedules_harness_passes() -> None:
    """Away and Departure sit under the hero and summarize the next schedule."""
    run_harness(NEXT_SCHEDULES_HARNESS)
