#!/usr/bin/env bash
# tools/uu/gates.sh — the correctness gates of a worktree, on uu in its synced copy (README.md, "Gates"):
#   tools/uu/sync.sh NAME bash tools/uu/gates.sh [STAGE…]      (SYNC_THIRD_PARTY=1 the first time: the corpora)
# Stages, in order (default: all but realworld):
#   ci        npm ci; the spec suite's test data (npm run spec:fetch, into $CTK_THIRD_PARTY)
#   test      npm test: every workspace's tests, checks off and on
#   spec      the WebAssembly spec suites v1 and v2 on five engines at once: interp, native, native --checked, rv32
#             (the RV32 legalization on the interpreter) and rv32-emu; then, three at once, every module round-tripped
#             through mid (Wasm → mid → Wasm, the structurizer) on interp, native and rv32-emu (rt-*)
#   corpora   c-testsuite and GCC's torture tests on interp, native and rv32emu (CTK-008's scripts 12 and 13, 4 jobs
#             each, the two at once), from $CTK_THIRD_PARTY
#   bench     the benchmarks' checksums: every build of every kernel against clang's (tools/bench check)
#   realworld the real-world campaign (apps/c/realworld/realworld.ts all, 4 jobs): only when named
# Each stage logs into ~/ctk-uu/gates/NAME/ and adds `KEY PASSED FAILED` lines to results.txt there; the gate is
# every key of tools/uu/gates.expected at or above its count with nothing failed, npm test and the bench check
# succeeding. Prints a summary; exits 1 when a gate fails.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
cd "$repo"
name=$(basename "$repo")
out=$HOME/ctk-uu/gates/$name
stages=${*:-ci test spec corpora bench}
tp=${CTK_THIRD_PARTY:?source ~/ctk-uu/env first}
node="node --conditions=ctk-source --stack-size=4000"
mkdir -p "$out"
res=$out/results.txt
: > "$res"
bad=()
fail() { bad+=("$1"); echo "FAILED: $1"; }
has() { case " $stages " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

if has ci; then
  echo "== ci $(date +%T)"
  npm ci --no-audit --no-fund --loglevel=error > "$out/npm-ci.log" 2>&1 || { tail -20 "$out/npm-ci.log"; fail "npm ci"; }
  npm run -s spec:fetch -w apps/wasm > "$out/spec-fetch.log" 2>&1 || { tail -5 "$out/spec-fetch.log"; fail "spec:fetch"; }
fi

if has test; then
  echo "== test $(date +%T)"
  npm test > "$out/test.log" 2>&1; t=$?
  p=$(awk '/^ℹ pass /{s+=$3} END{print s+0}' "$out/test.log"); f=$(awk '/^ℹ fail /{s+=$3} END{print s+0}' "$out/test.log")
  echo "test $p $f" >> "$res"
  echo "npm test: exit $t, $p passed, $f failed"
  [ "$t" = 0 ] || fail "npm test (exit $t; $out/test.log)"
fi

if has spec; then
  echo "== spec $(date +%T)"
  engines=(interp native native-checked rv32 rv32-emu)
  pids=()
  for e in "${engines[@]}"; do
    case $e in interp) flags= ;; native) flags=--native ;; native-checked) flags="--native --checked" ;; *) flags=--$e ;; esac
    (cd apps/wasm && $node src/spec/main.ts $flags > "$out/spec-$e.log" 2>&1) &
    pids+=($!)
  done
  # main.ts exits 1 when a command fails, and a crash or missing data exits non-zero too (with no summary)
  for i in "${!pids[@]}"; do
    wait "${pids[$i]}"; s=$?
    [ "$s" = 0 ] || fail "spec ${engines[$i]} (exit $s; $out/spec-${engines[$i]}.log)"
  done
  # the structurizer's round trip, a second wave (the budget is about 8-12 jobs)
  rts=(rt-interp rt-native rt-rv32-emu)
  pids=()
  for e in "${rts[@]}"; do
    case $e in rt-interp) flags=--roundtrip ;; rt-native) flags="--native --roundtrip" ;; rt-rv32-emu) flags="--rv32-emu --roundtrip" ;; esac
    (cd apps/wasm && $node src/spec/main.ts $flags > "$out/spec-$e.log" 2>&1) &
    pids+=($!)
  done
  for i in "${!pids[@]}"; do
    wait "${pids[$i]}"; s=$?
    [ "$s" = 0 ] || fail "spec ${rts[$i]} (exit $s; $out/spec-${rts[$i]}.log)"
  done
  for e in interp native native-checked rv32 rv32-emu "${rts[@]}"; do
    awk -v e="$e" '/^v[12]: [0-9]+ passed, [0-9]+ failed/ { s = substr($1, 1, 2); print "spec/" e "/" s, $2, $4 }' "$out/spec-$e.log" >> "$res"
    echo "spec $e: $(grep -E '^v[12]: [0-9]+ passed' "$out/spec-$e.log" | cut -d, -f1-2 | paste -sd';')"
  done
fi

if has corpora; then
  echo "== corpora $(date +%T)"
  c8=$(ls -d ttmp/2026/12/05/CTK-008--*/scripts)
  rm -rf "$out/ct-work" "$out/gt-work"
  $node "$c8/12-c-testsuite.ts" --engines interp,native,rv32emu --jobs 4 --dir "$tp/c-testsuite/tests/single-exec" \
    --work "$out/ct-work" --out "$out/c-testsuite.json" > "$out/c-testsuite.log" 2>&1 &
  a=$!
  $node "$c8/13-gcc-torture.ts" --engines interp,native,rv32emu --jobs 4 --dir "$tp/gcc-torture/gcc/testsuite/gcc.c-torture/execute" \
    --work "$out/gt-work" --out "$out/torture.json" > "$out/torture.log" 2>&1 &
  b=$!
  wait $a || fail "c-testsuite (exit; $out/c-testsuite.log)"
  wait $b || fail "torture (exit; $out/torture.log)"
  awk '/^(interp|native|rv32emu): [0-9]+ pass/ { e = substr($1, 1, length($1) - 1); print "c-testsuite/" e, $2, "-" }' "$out/c-testsuite.log" >> "$res"
  echo "c-testsuite: $(grep -E '^(interp|native|rv32emu): [0-9]+ pass' "$out/c-testsuite.log" | cut -d' ' -f1-3 | paste -sd';')"
  # torture counts passes plus the tests of its known-UB list that raised UBError; a stale entry is a failure
  awk '/^counted (interp|native|rv32emu): [0-9]+ stale [0-9]+/ { e = substr($2, 1, length($2) - 1); print "torture/" e, $3, $5 }' "$out/torture.log" >> "$res"
  echo "torture: $(grep -E '^counted (interp|native|rv32emu): ' "$out/torture.log" | cut -d' ' -f2- | paste -sd';')"
  [ -n "${KEEP:-}" ] || rm -rf "$out/ct-work" "$out/gt-work"
fi

if has bench; then
  echo "== bench $(date +%T)"
  $node tools/bench/bench.ts check --work "$out/bench" > "$out/bench.log" 2>&1; t=$?
  tail -4 "$out/bench.log"
  [ "$t" = 0 ] || fail "bench checksums (exit $t; $out/bench.log)"
fi

if has realworld; then
  echo "== realworld $(date +%T)"
  (cd apps/c && $node realworld/realworld.ts all --jobs 4 --work "$out/realworld") > "$out/realworld.log" 2>&1 \
    || fail "realworld (exit; $out/realworld.log)"
  tail -5 "$out/realworld.log"
fi

# every expected key of a stage that ran: present, at or above its count, nothing failed (corpora report no failure
# count). A key with no line means its runner printed no summary (it crashed, or its data was missing): a failure.
stage_of() { case $1 in test) echo test ;; spec/*) echo spec ;; c-testsuite/* | torture/*) echo corpora ;; *) echo ;; esac; }
while read -r key want; do
  case $key in '#'* | '') continue ;; esac
  st=$(stage_of "$key")
  if ! line=$(grep -E "^$key " "$res"); then
    if [ -z "$st" ] || has "$st"; then fail "$key: no result"; fi
    continue
  fi
  set -- $line
  [ "$2" -ge "$want" ] || fail "$key: $2 passed, expected at least $want"
  [ "$3" = - ] || [ "$3" = 0 ] || fail "$key: $3 failed"
done < "$here/gates.expected"
echo "== done $(date +%T); logs in $out"
if [ ${#bad[@]} -gt 0 ]; then printf 'gate failed: %s\n' "${bad[@]}"; exit 1; fi
echo "all gates passed"
