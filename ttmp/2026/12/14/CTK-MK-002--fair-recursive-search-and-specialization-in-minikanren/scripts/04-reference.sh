#!/bin/sh
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
dir=$1
# Reuse CTK-MK-001's pinned collections. Bootstrap from the root with
# sh ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/scripts/02-reference.sh "$dir"
test "$(git -C "$dir/hosted-minikanren" rev-parse HEAD)" = 867755c61acd064a07dfcfd0849b01a70f315bed
racket -S "$dir" -S "$dir/dep-threading/threading-lib" \
  -S "$dir/dep-classes/syntax-classes-lib" \
  "$here/03-reference.rkt" > "$dir/recursive.json"
cp "$dir/recursive.json" apps/minikanren/test/recursive.json
