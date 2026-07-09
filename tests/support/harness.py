"""Shared Node.js harness runner for shadow-DOM panel tests."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent


def run_harness(path: Path, *, timeout: int = 30) -> None:
    """Run a Node harness script and assert a zero exit code."""
    result = subprocess.run(
        ["node", str(path)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=timeout,
    )
    assert result.returncode == 0, result.stderr or result.stdout
