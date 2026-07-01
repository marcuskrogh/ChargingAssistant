#!/usr/bin/env bash
# Python test/runtime environment for Charging Assistant cloud agents.
set -euo pipefail

cd /workspace

python3 -m venv .venv
.venv/bin/pip install -q --upgrade pip
.venv/bin/pip install -q -r requirements.txt
.venv/bin/pip install -q pytest pytest-asyncio homeassistant

echo "Python environment ready at /workspace/.venv"
