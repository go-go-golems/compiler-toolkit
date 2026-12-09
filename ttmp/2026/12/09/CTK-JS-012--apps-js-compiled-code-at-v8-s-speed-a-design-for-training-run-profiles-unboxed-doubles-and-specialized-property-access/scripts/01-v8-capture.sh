#!/usr/bin/env bash
# 01-v8-capture.sh — run CTK-JS-008 kernels under node 22.23.5 with V8's logging flags (TRACE-002 §2.9's set), for the
# feedback vectors, tier and deopt traces and TurboFan's graphs this design quotes. Not a timed run.
# usage: 01-v8-capture.sh OUTDIR [kernel:n …]   (default: mandel:900 fib:200 closures:300000 strbuild:3000 series:500000)
set -euo pipefail
out=${1:?OUTDIR}; shift || true
node=${CTK_JS_NODE:-$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node}
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
kernels=("$@"); [ ${#kernels[@]} -gt 0 ] || kernels=(mandel:900 fib:200 closures:300000 strbuild:3000 series:500000)
for kn in "${kernels[@]}"; do
  k=${kn%%:*}; n=${kn##*:}
  mkdir -p "$out/$k/turbo"
  { echo "const N = $n;"; cat "$repo/apps/js/bench/$k.js"; } > "$out/$k/$k.js"
  (cd "$out/$k" && "$node" --no-logfile-per-isolate --logfile=v8.log --log-ic --log-maps --log-deopt \
     --log-feedback-vector --log-function-events --trace-turbo --trace-turbo-path=turbo --trace-turbo-filter='*' \
     --trace-deopt-verbose --trace-opt-verbose "$k.js" > stdout.txt 2>&1; rm -f turbo-*.cfg)
  echo "$k: $(ls "$out/$k/turbo" | tr '\n' ' ')"
done
