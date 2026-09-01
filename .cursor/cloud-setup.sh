#!/usr/bin/env bash
# Python test/runtime environment for Charging Assistant cloud agents.
set -euo pipefail

cd /workspace

if ! python3 -m venv --help >/dev/null 2>&1; then
  py_minor="$(python3 -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
  if command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update -qq
    sudo apt-get install -y -qq "python${py_minor}-venv" || sudo apt-get install -y -qq python3-venv
  else
    echo "python3-venv is required but could not be installed automatically" >&2
    exit 1
  fi
fi

rm -rf .venv
python3 -m venv .venv
.venv/bin/pip install -q --upgrade pip
.venv/bin/pip install -q -r requirements.txt -r requirements_test.txt

echo "Python environment ready at /workspace/.venv"
