#!/usr/bin/env bash
# Run the guide author's trial scripts, a few at a time under `batch`. Usage: 02-run-trials.sh TRIALS_CHECKOUT OUT_DIR
# The checkout: git worktree add --detach DIR 7bb25562; cd DIR; git am …/sources/trials/patches/*.patch; npm ci
set -u
cd "$1"; out=$2; mkdir -p "$out"
run() { local t; t=$(date +%s); timeout 500 batch node --stack-size=4000 --conditions=ctk-source "trials/$1.ts" > "$out/${1//\//-}.txt" 2>&1; echo "$1 exit $? $(( $(date +%s) - t ))s"; }
for s in datalog/{delta-first,examples,update-example,updates,negation,removal,best-values,best-values-mid} \
  prolog/{control,control-random,conformance,long-loops,stored-clauses,collector,collector-random,collector-speed,what-stays,trace,memory,rv32}; do run "$s" & done
wait
