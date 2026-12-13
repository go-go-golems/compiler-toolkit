#!/bin/bash
# Measure exactly the same projection without sharing the invocation proof.
# No compiler option and no change to the primary sources.
set -eu
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/pinned)
mkdir -p "$s/work"
w=$(mktemp -d "$s/work/unshared.XXXXXX")
cp -R apps/js/{package.json,src,runtime} "$w/"
python3 - "$w/src/iteration.ts" <<'PY'
import sys
from pathlib import Path
p = Path(sys.argv[1])
a = p.read_text()
needle = 'const shared = availableField(site, resumes);'
assert a.count(needle) == 1
p.write_text(a.replace(needle, 'const shared = undefined;'))
PY
sed -e 's|@go-go-golems/ctk-js|./src/index.ts|' -e 's|\.\./.*/apps/js/src/|./src/|' "$s/07-iteration.ts" > "$w/cost.ts"
export TMPDIR=$w CTK_THIRD_PARTY=$p CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$w/cost.ts" "$p" > "$w/unshared.json"
cp "$w/unshared.json" "$s/../sources/unshared.json"
