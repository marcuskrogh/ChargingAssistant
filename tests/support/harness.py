"""Shared Node.js harness runner for shadow-DOM panel tests.

All ``tests/*.harness.mjs`` files are independent node scripts. Running them
one subprocess at a time made the harness layer the slowest part of the suite
(25 sequential interpreter cold-starts), so the first ``run_harness()`` call
launches every harness concurrently and caches the results; each pytest
wrapper then just asserts its own file's outcome, keeping per-file failure
granularity at roughly the wall-clock cost of the slowest single harness.
"""

from __future__ import annotations

import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Dict, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent.parent
TESTS_DIR = ROOT / "tests"

_MAX_PARALLEL = 8
_TIMEOUT_S = 30

# path -> (returncode, stdout, stderr)
_results: Optional[Dict[Path, Tuple[int, str, str]]] = None


def _run_one(path: Path) -> Tuple[int, str, str]:
    try:
        result = subprocess.run(
            ["node", str(path)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
            timeout=_TIMEOUT_S,
        )
        return result.returncode, result.stdout, result.stderr
    except subprocess.TimeoutExpired as exc:
        return 124, exc.stdout or "", f"timeout after {_TIMEOUT_S}s"


def _run_all() -> Dict[Path, Tuple[int, str, str]]:
    paths = sorted(TESTS_DIR.glob("*.harness.mjs"))
    with ThreadPoolExecutor(max_workers=_MAX_PARALLEL) as pool:
        outcomes = pool.map(_run_one, paths)
    return dict(zip(paths, outcomes))


def run_harness(path: Path, *, timeout: int = 30) -> None:
    """Assert that a Node harness script exits zero (batch-run and cached)."""
    global _results
    path = Path(path).resolve()
    if _results is None:
        _results = _run_all()
    if path not in _results:
        # Not part of the standard glob (new location?) — run it directly.
        _results[path] = _run_one(path)
    returncode, stdout, stderr = _results[path]
    assert returncode == 0, stderr or stdout
