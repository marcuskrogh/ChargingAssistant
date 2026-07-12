#!/usr/bin/env bash
# Run the Charging Assistant test suite locally (mirrors CI, minus hassfest).
#
# Layers (pytest markers):
#   scripts/run-tests.sh                 # full suite minus @system (CI default)
#   scripts/run-tests.sh -m unit           # fast pure-Python unit tests
#   scripts/run-tests.sh -m integration    # coordinator, WS, HA entity wiring
#   scripts/run-tests.sh -m harness        # Node shadow-DOM panel harnesses
#   scripts/run-tests.sh -m system         # live HA on localhost:8123 (optional)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ ! -d .venv ]; then
  python3 -m venv .venv
fi

# shellcheck disable=SC1091
source .venv/bin/activate

python -m pip install -q --upgrade pip
pip install -q -r requirements.txt -r requirements_test.txt

export PYTHONPATH="$ROOT"
export CI=1

python -c "import custom_components.charging_assistant.const; print('import check OK')"

pytest tests/ \
  -m 'not system' \
  -ra \
  --asyncio-mode=auto \
  --cov=custom_components/charging_assistant \
  --cov-report=term-missing:skip-covered \
  --cov-fail-under=90 \
  --tb=short \
  "$@"
