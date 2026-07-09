"""Regression tests for stub-only panel page Node harnesses."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.harness import run_harness

ROOT = Path(__file__).resolve().parent.parent

CONFIGURATION_HARNESS = ROOT / "tests" / "configuration.harness.mjs"
TUNING_HARNESS = ROOT / "tests" / "tuning.harness.mjs"
PRICE_FORECAST_HARNESS = ROOT / "tests" / "price_forecast.harness.mjs"


@pytest.mark.harness
def test_configuration_harness_passes() -> None:
    """Configuration landing (#configuration) must render key cards."""
    run_harness(CONFIGURATION_HARNESS)


@pytest.mark.harness
def test_tuning_harness_passes() -> None:
    """Tuning page (#tuning) must render MPC form and status panels."""
    run_harness(TUNING_HARNESS)


@pytest.mark.harness
def test_price_forecast_harness_passes() -> None:
    """Price forecast page (#price-forecast) must render KPIs and chart host."""
    run_harness(PRICE_FORECAST_HARNESS)
