#!/usr/bin/env bash
# Read the preserved Gate output only. An RT pass begins with its pending
# test count and ends with RT's own success line. Each qualified name is
# one registered RT test. Repetition changes the run count, not coverage.
set -euo pipefail
cd "$(dirname "$0")/../sources"
gzip -dc 29-rt-*.txt.gz | awk '
  /^r[0-9]+ cl\/asdf-.*alexandria @/ { job=$1 " " $2 " " $3; jobs++ }
  /Doing [0-9]+ pending tests of [0-9]+ tests total/ {
    active=1; passes++; perJob[job]++; distinct=0; calls=0
  }
  active {
    for (i=1; i<=NF; i++) {
      if ($i ~ /::/) {
        calls++; total++
        if (!seen[passes,$i]++) { distinct++; present[$i]++ }
      }
    }
  }
  /No tests failed\./ && active {
    print job, "pass", perJob[job], "calls", calls, "distinct", distinct
    active=0; successes++
  }
  END {
    for (name in present) {
      names++
      if (present[name] == passes) common++
      else print "Observed in", present[name], "of", passes, "passes", name
    }
    print jobs, "jobs,", successes, "successful RT summaries from", passes, "starts"
    print total, "calls,", names, "unique names,", common, "shared across all passes"
  }
'
