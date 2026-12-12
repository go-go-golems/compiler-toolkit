#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
w=$s/pinned
export TMPDIR=$w CTK_THIRD_PARTY=$w
for k in react-ssr acorn-parse; do
  node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 apps/js/src/cli.ts run "$w/${k}1.js" --whole --engine native --profile "$w/$k.json" --count-bailouts >"$w/$k.out" 2>"$s/../sources/$k.bail.txt"
  diff "$s/../sources/$k"*.stdout "$w/$k.out"
done
