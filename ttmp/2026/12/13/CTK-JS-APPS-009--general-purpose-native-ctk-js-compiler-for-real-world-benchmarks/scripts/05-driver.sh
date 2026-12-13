#!/usr/bin/env bash
# Run from the worktree root through batch. Verify the shell driver's failure boundary.
set -euo pipefail
w=$(realpath "$(dirname "$0")")/work
d=$(mktemp -d "$w/invalid.XXXXXXXX")
printf 'function (\n' > "$d/source.js"
if apps/js/tools/native-compiler/ctk-js "$w" "$d/source.js" "$d/program.so" 2>"$d/error"; then
  echo 'invalid input linked' >&2
  exit 1
fi
cat "$d/error"
grep -Fq 'Compiler did not finish writing assembly' "$d/error"
test ! -e "$d/program.so"
