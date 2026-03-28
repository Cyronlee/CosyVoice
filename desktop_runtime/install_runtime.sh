#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

python -m pip install --upgrade pip setuptools wheel
python -m pip install --no-build-isolation -r "${SCRIPT_DIR}/requirements.runtime.txt"

