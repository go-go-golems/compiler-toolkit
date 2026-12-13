#!/usr/bin/env bash
set -euo pipefail
s=$(realpath "$(dirname "$0")")
/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node "$@"
if [[ ${*: -1} == driver.cjs ]]; then
  for f in turbo/*.json; do
    if test -f "$f"; then cp "$f" "$s/work/"; fi
  done
fi
# Only V8's feedback constant strings have two bare quotes. Keep the raw files above.
if [[ ${*: -1} == driver.cjs ]]; then
  python3 - <<'PY'
import json
from pathlib import Path
for p in Path('turbo').glob('turbo-flushSubtree-*.json'):
    x = p.read_text()
    for k in ['#<template id=">', '#"></template>>']:
        assert x.count(k) == 1
        x = x.replace(k, k.replace('"', chr(92)+'"'))
    json.loads(x)
    p.write_text(x)
PY
fi
