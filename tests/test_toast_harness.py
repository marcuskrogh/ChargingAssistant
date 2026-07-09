"""Regression test for toast helper JS harness."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.harness import run_harness

pytestmark = pytest.mark.harness

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "toast.harness.mjs"


def test_toast_harness_passes() -> None:
    """Toasts must render inside the panel shadow root, not document.body."""
    run_harness(HARNESS)
