#!/usr/bin/env bash
# Use one batch slot and a fresh compiler process for each input.
set -eu
s=$(realpath "$(dirname "$0")")
status=0
if [[ $# -eq 0 ]]; then set -- mustache preact markdown typescript; fi
for name in "$@"; do
  for route in source import; do
    bash "$s/00-run.sh" 02-compare.mjs "$name" "$route" || status=1
  done
done
exit "$status"
