#!/bin/bash
# Use the 200-render binary built by script 13.
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
w=$s/work/sample
export TMPDIR=$w
perf record -e cycles:u -F 997 --all-user -N -o "$w/perf.data" -- "$w/native/ctkc-wasi" "$w/react-ssr200.so" program >"$w/perf.out"
diff "$old/../sources/react-ssr200.stdout" "$w/perf.out"
perf report --stdio --no-children -g none --percent-limit 0 -i "$w/perf.data" >"$w/perf.txt"
perf script -i "$w/perf.data" -F period,ip,sym,dso >"$w/samples.txt"
perf annotate --stdio -i "$w/perf.data" -s GenericStrictEqual | sed 's/[[:space:]]*$//' >"$s/../sources/equality.asm.txt"
