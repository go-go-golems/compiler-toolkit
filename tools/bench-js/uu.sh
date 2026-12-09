#!/usr/bin/env bash
# tools/bench-js/uu.sh — a timed run of the JS benchmarks on uu, from the laptop (README.md): tools/bench/uu.sh with
# `bench-js` first, which makes the one timing family (.gate.d/50-campaigns.ts) run tools/bench-js/bench.ts's `build`,
# then its `run --no-build` under tools/uu/timed.sh. The results (LABEL.json, .md, .csv, .state.txt) come back to OUT;
# `bench.ts report LABEL.json --js-csv LABEL.js.csv` makes the JS CSV.
#   tools/bench-js/uu.sh LABEL [options…]     e.g. tools/bench-js/uu.sh js-2 --rounds 5
#   OUT=DIR   where the results come back (default tools/bench-js/out/results)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
label=${1:?usage: $0 LABEL [options…]}; shift
OUT=${OUT:-$here/out/results} exec "$here/../bench/uu.sh" "$label" bench-js "$@"
