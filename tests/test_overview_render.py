"""Regression tests for Charging Assistant overview page rendering."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OVERVIEW_JS = ROOT / "custom_components" / "charging_assistant" / "www" / "js" / "pages" / "overview.js"
HARNESS = ROOT / "tests" / "overview_render.harness.mjs"


def test_overview_charge_windows_define_currency() -> None:
    """Charge windows card must resolve currency before formatting prices."""
    source = OVERVIEW_JS.read_text(encoding="utf-8")
    start = source.index("function buildChargeWindowsCard")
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
