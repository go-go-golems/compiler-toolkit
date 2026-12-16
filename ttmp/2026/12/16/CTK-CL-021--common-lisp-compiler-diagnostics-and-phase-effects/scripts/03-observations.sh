#!/usr/bin/env bash
# Inspect retained CTK-CL-021 results without running a compiler.
set -euo pipefail
cd "$(dirname "$0")"/..
for f in sources/06-remote-*.txt.gz; do
  gzip -dc "$f" | awk '
    /^r9476 / { print $2, $3, $5 }
    /ℹ pass / { ++modes; tests += $NF }
    /\| ROW (file|compile)\// { ++rows }
    /\| (CTK|SBCL) .* PACKET / { ++packets }
    /\| (CTK|SBCL) .* HISTORY / { ++history }
    END {
      if (tests) print "  passed tests total", tests, "in", modes, "modes"
      if (rows) print "  condition records", rows
      if (packets) print "  receipt packets", packets, "histories", history
    }'
done
for f in sources/06-remote-schema-{native,vm}-*.txt.gz; do
  echo "$f"
  gzip -dc "$f" | grep 'NATIVE PACKET=' | sed 's/.* NATIVE //' | sort | uniq -c
done
