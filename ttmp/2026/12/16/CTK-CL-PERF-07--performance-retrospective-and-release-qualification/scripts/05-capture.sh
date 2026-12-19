#!/usr/bin/env bash
# From the repository root, pass the Gate client, request and (if needed) "stack".
set -euo pipefail
gate=$1
request=$2
[[ $request =~ ^r[0-9]+$ ]] || exit 2
case ${3:-ordinary} in
  ordinary) modes=(vm native) ;;
  stack) modes=(native) ;;
  *) exit 2 ;;
esac
dest=${4:-$(dirname "$0")/../sources}/$request
mkdir -p "$dest"
capture() {
  local file=$1
  shift
  "$gate" "$@" > "$file.partial"
  mv "$file.partial" "$file"
}
capture "$dest/status.txt" status "$request"
grep '^PASS ' "$dest/status.txt"
for mode in "${modes[@]}"; do
  for arch in x64 arm64; do
    file=$dest/15-$mode-$arch.gate.txt
    # Only the final packed line and its immediately preceding END are needed.
    capture "$file" log "$request" "cl/rt-$mode@$arch" --tail 2
    grep -q '^    | LEDGER-GZIP ' "$file"
  done
done
