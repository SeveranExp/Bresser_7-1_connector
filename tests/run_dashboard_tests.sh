#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

node --check "$root/esphome/web/bresser-dashboard.js"
python3 "$root/tests/check_dashboard.py"
