#!/usr/bin/env bash
# 02-strace-cost.sh — CTK-044: what the gate's enforcement tracing (enforce.ts traceArgv: strace -ff --seccomp-bpf
# -e trace=%file, failed calls only) costs on one heavy apps/js test file, on uu.
#
#   ssh manuel@uu.local 'bash -s' < 02-strace-cost.sh TREE FILE MODE ROUNDS
#
# Copies gated's uploaded tree TREE (~/ctk-uu/gated/trees/TREE, with its node_modules) to ~/ctk-uu/ctk044-strace/, then
# runs `node --conditions=ctk-source --test FILE` in apps/js ROUNDS times plain and ROUNDS times traced, interleaved
# (plain, traced, plain, …), each under /usr/bin/time; MODE `on` sets TK_CHECKS=1. Work started by hand on uu sources
# ~/ctk-uu/env, which pins it to CPUs 0-7 and 16-23 (tools/uu/README.md). One test process at a time.
set -euo pipefail
TREE=${1:?tree} FILE=${2:?file} MODE=${3:-off} ROUNDS=${4:-3}
source ~/ctk-uu/env
W=~/ctk-uu/ctk044-strace
if [ ! -e "$W/.copied-$TREE" ]; then
  rm -rf "$W"; mkdir -p "$W"
  cp -a ~/ctk-uu/gated/trees/"$TREE"/. "$W"/
  touch "$W/.copied-$TREE"
fi
cd "$W/apps/js"
env=(); [ "$MODE" = on ] && env=(TK_CHECKS=1)
T=$W/trace; mkdir -p "$T"
echo "host $(hostname) tree $TREE file $FILE checks-$MODE rounds $ROUNDS; load $(cut -d' ' -f1-3 /proc/loadavg); pinned to $(taskset -pc $$ | sed 's/.*: //')"
for r in $(seq 1 "$ROUNDS"); do
  for how in plain traced; do
    rm -rf "$T"/*
    pre=(); [ "$how" = traced ] && pre=(strace -ff -qq --seccomp-bpf -Z -y -s 4096 -e trace=%file -o "$T/t")
    s=$(date +%s.%N)
    /usr/bin/time -f "%e %U %S %M" -o "$W/time.txt" env "${env[@]}" "${pre[@]}" node --conditions=ctk-source --test --test-concurrency=1 "$FILE" >"$W/out-$how-$r.txt" 2>&1 || echo "  (exit $?)"
    read -r wall user sys rss < "$W/time.txt"
    files=$(ls "$T" | wc -l); bytes=$(du -sb "$T" | cut -f1)
    pass=$(grep -Ec '^# pass ' "$W/out-$how-$r.txt" || true); res=$(grep -E '^# (pass|fail) ' "$W/out-$how-$r.txt" | tr '\n' ' ')
    echo "round $r $how: wall ${wall}s user ${user}s sys ${sys}s maxrss ${rss}KB; trace files $files, $bytes bytes; $res; load $(cut -d' ' -f1 /proc/loadavg)"
  done
done
