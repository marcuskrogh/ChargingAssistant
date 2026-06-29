"""Regression tests for frontend ES-module cache-busting.

The panel is served as raw ES modules. `charging-assistant-panel.js` appends
`?v=${PANEL_VERSION}` to the *entry* modules it dynamically imports, but those
modules in turn statically import their siblings (utils.js, kpi-engine.js,
chart-helpers.js, overview.js). If those internal imports lack the version
query, Home Assistant's frontend service worker can serve a stale cached copy
after an update — producing errors like::

    LOAD ERROR — The requested module '../chart-helpers.js' does not provide
    an export named 'buildTimelineLegend'

(the entry module is fresh, but its dependency is stale). To prevent that, every
internal relative `.js` import under www/js must carry `?v=<PANEL_VERSION>`.
This test fails if any import is missing the query or pins a stale version.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONST_PY = ROOT / "custom_components" / "charging_assistant" / "const.py"
WWW_JS = ROOT / "custom_components" / "charging_assistant" / "www" / "js"

# Matches static imports of a relative .js sibling, capturing the path and any
# trailing ?v=NN query, e.g.  from '../chart-helpers.js?v=14'
_IMPORT_RE = re.compile(
    r"""from\s+['"](?P<path>\.\.?/[^'"?]+\.js)(?P<query>\?v=\d+)?['"]"""
)


def _panel_version() -> str:
    text = CONST_PY.read_text(encoding="utf-8")
    m = re.search(r'PANEL_VERSION\s*=\s*"(\d+)"', text)
    assert m, "PANEL_VERSION not found in const.py"
    return m.group(1)


def _internal_imports() -> list[tuple[Path, str, str | None]]:
    found: list[tuple[Path, str, str | None]] = []
    for js in sorted(WWW_JS.rglob("*.js")):
        src = js.read_text(encoding="utf-8")
        for m in _IMPORT_RE.finditer(src):
            found.append((js, m.group("path"), m.group("query")))
    return found


def test_every_internal_import_is_cache_busted() -> None:
    """Each internal relative .js import must carry ?v=<PANEL_VERSION>."""
    version = _panel_version()
    expected = f"?v={version}"
    imports = _internal_imports()
    assert imports, "no internal relative .js imports discovered — regex broken?"

    offenders = [
        f"{js.relative_to(ROOT)}: '{path}{query or ''}'"
        for (js, path, query) in imports
        if query != expected
    ]
    assert not offenders, (
        "internal imports missing or mismatched cache-bust query "
        f"(expected '{expected}'):\n  " + "\n  ".join(offenders)
    )
