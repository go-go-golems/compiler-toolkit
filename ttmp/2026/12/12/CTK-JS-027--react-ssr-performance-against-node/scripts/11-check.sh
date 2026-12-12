#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
export TMPDIR=$s/work
for file in "$s/10-shadow.js" apps/js/corpus/forin.js; do
  node --conditions=ctk-source --stack-size=4000 "$s/work/copy/src/cli.ts" run "$file" --whole --v8 --engine native --check
done
