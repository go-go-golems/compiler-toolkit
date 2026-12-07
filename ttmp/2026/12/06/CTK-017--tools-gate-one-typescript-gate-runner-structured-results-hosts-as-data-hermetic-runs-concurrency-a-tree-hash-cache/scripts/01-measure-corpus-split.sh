#!/usr/bin/env bash
# 01-measure-corpus-split.sh — on uu, in a synced copy (~/ctk-uu/gate-measure): how long each corpus takes per engine
# when the engines run as separate processes (4 jobs each, 3 at a time = 12 jobs, on CPUs 0-5,16-21), to decide how
# tools/gate splits the corpus suites. Prints one line per run: name, seconds, exit, the pass line.
#   ssh manuel@uu.local 'bash ~/ctk-uu/gate-measure/ttmp/2026/12/06/CTK-017--*/scripts/01-measure-corpus-split.sh'
set -uo pipefail
. ~/ctk-uu/env
cd ~/ctk-uu/gate-measure
out=~/ctk-uu/gate-measure-logs
rm -rf "$out"; mkdir -p "$out"
node="node --conditions=ctk-source --stack-size=4000"
tp=$CTK_THIRD_PARTY
one() { # corpus engine
  local c=$1 e=$2 script dir
  case $c in
    c-testsuite) script=apps/c/corpus/c-testsuite.ts; dir=$tp/c-testsuite/tests/single-exec ;;
    torture) script=apps/c/corpus/gcc-torture.ts; dir=$tp/gcc-torture/gcc/testsuite/gcc.c-torture/execute ;;
  esac
  local t0=$(date +%s)
  taskset -c 0-5,16-21 $node $script --engines "$e" --jobs 4 --dir "$dir" --work "$out/$c-$e" --out "$out/$c-$e.details.json" \
    --json "$out/$c-$e.json" > "$out/$c-$e.log" 2>&1
  local rc=$?
  echo "$c/$e $(( $(date +%s) - t0 )) s exit $rc: $(grep -E "^$e: [0-9]+ pass" "$out/$c-$e.log")"
}
echo "start $(date +%T)"
for c in torture c-testsuite; do
  for e in interp native rv32emu; do one $c $e & done
  wait
done
echo "done $(date +%T)"
