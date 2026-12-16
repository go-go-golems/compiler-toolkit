#!/usr/bin/env bash
# Run at the repository root after a complete request. Save a whole Gate log,
# keeping the worker's raw units and original completion counter checks.
set -euo pipefail
request=${1:?request ID}
group=${2:?stage 40 or 41}
[[ $request =~ ^r[0-9]+$ && ( $group = 40 || $group = 41 ) ]]
client=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
out=$(dirname "$0")/../sources
shift 2
for pair in "$@"; do
  suite=${pair%@*}
  arch=${pair#*@}
  [[ $suite =~ ^[a-z-]+$ && ( $arch = x64 || $arch = arm64 ) ]]
  file="$out/$group-$suite-$request-$arch.txt.gz"
  if [[ -e "$file" ]]; then
    gzip -t "$file"
    continue
  fi
  "$client" log "$request" "cl/rss-$suite@$arch" --tail 5000 | gzip -n > "$file.partial"
  gzip -t "$file.partial"
  mv "$file.partial" "$file"
done
