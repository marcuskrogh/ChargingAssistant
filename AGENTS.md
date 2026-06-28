# AGENTS.md

## Cursor Cloud specific instructions

Charging Assistant is a **Home Assistant custom integration** (under
`custom_components/charging_assistant/`) that computes an optimal EV charging schedule by
solving an LP with HiGHS (`highspy`). It is not a standalone runnable app — it is loaded
by a full Home Assistant install. The Cursor Cloud update script installs
`numpy`/`scipy`/`highspy`, `pytest`/`pytest-asyncio`, `homeassistant`, and the sibling
`mbc` library (editable from `/agent/repos/mbc`).

- **Tests** (from repo root): `python3 -m pytest`. `pytest` is not on `PATH` — use
  `python3 -m pytest`. There is no lint/type-check tooling and no CI in this repo.
- **`homeassistant` must be installed to run the tests.** Unlike HeatingAssistant, this
  repo has no `conftest.py` HA stub, and `custom_components/charging_assistant/__init__.py`
  imports `homeassistant` at import time — so test collection fails with
  `ModuleNotFoundError: No module named 'homeassistant'` without it. The update script
  installs it.
- HiGHS-dependent tests in `tests/test_controller.py` auto-skip if `highspy` is missing
  (it is installed, so they run).
- `mbc` is declared in `requirements.txt`/`manifest.json` but is **not imported** by the
  component; the LP is solved directly via `highspy` in `controller.py`.
