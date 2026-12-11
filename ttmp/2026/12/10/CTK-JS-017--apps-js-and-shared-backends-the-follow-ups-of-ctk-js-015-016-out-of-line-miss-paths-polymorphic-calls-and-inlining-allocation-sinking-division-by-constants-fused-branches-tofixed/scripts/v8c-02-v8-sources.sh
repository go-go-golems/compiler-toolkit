#!/bin/bash
# v8c-02-v8-sources.sh — TurboFan's sources at V8 12.4.254.21 (node 22.23.5's V8), the files analysis/01 cites, into
# ~/.cache/ctk-js/v8-12.4.254.21/compiler/ beside the partial copy CTK-JS-015 used. Pinned by tag; each file's sha256
# is printed and compared with the list below once it is filled in (an empty list only prints them).
set -euo pipefail
dir=$HOME/.cache/ctk-js/v8-12.4.254.21/compiler; mkdir -p "$dir"
base=https://raw.githubusercontent.com/v8/v8/12.4.254.21/src/compiler
files="pipeline.cc js-inlining-heuristic.cc js-inlining-heuristic.h js-inlining.cc load-elimination.cc load-elimination.h
checkpoint-elimination.cc escape-analysis.cc escape-analysis-reducer.cc js-native-context-specialization.cc
property-access-builder.cc access-info.cc map-inference.cc simplified-lowering.cc js-create-lowering.cc
js-call-reducer.cc csa-load-elimination.cc redundancy-elimination.cc"
for f in $files; do
  [ -s "$dir/$f" ] || curl -fsS -o "$dir/$f" "$base/$f"
done
(cd "$dir" && sha256sum $files) | tee "$dir/SHA256SUMS.txt"
