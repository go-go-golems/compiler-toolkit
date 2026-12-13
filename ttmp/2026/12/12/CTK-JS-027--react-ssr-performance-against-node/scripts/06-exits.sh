#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
export TMPDIR=$s/work CTK_THIRD_PARTY=$old/pinned
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 apps/js/src/cli.ts run "$old/pinned/react-ssr1.js" --v8 --whole --engine native --profile "$old/pinned/react-ssr.json" --count-bailouts >"$s/work/one.out" 2>"$s/../sources/exits.txt"
diff "$old/../sources/react-ssr200.stdout" "$s/work/one.out"
