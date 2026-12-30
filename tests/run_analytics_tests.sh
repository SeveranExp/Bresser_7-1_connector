#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
binary="${TMPDIR:-/tmp}/bresser-analytics-tests-bin"

g++ -std=c++17 -Wall -Wextra -Werror -pedantic -pthread \
  -I "$root/esphome/includes" \
  "$root/tests/bresser_analytics_test.cpp" \
  -o "$binary"

"$binary"

python3 - <<'PY'
import json

for path in [
    "/tmp/bresser-analytics-aggregate.json",
    "/tmp/bresser-analytics-raw.json",
    "/tmp/bresser-analytics-bounded-aggregate.json",
    "/tmp/bresser-analytics-bounded-raw.json",
]:
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    assert isinstance(data["samples"], list)
    print(f"{path}: valid {data['resolution']} JSON with {len(data['samples'])} samples")
PY
