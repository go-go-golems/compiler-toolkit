#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
mkdir -p "$s/work"
export TMPDIR=$s/work TK_CHECKS=1
policies=(indexed props dispatch output scan)
for n in "$@"; do
  node --conditions=ctk-source --stack-size=4000 "$s/10-case.ts" "${policies[n-5]}" ttmp/2026/12/12/CTK-JS-03"$n"--*/scripts/case.js
done
