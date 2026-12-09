#!/usr/bin/env bash
# 03-bytecodes-used.sh — which bytecodes a probe's own functions use, and which of them apps/js's translator lacks.
#
#   03-bytecodes-used.sh <probe.cjs> <out-dir>
#
# Bundles the probe driver with the workspace's esbuild (as CTK-JS-001's probes were bundled), captures it with the pinned
# node 22.23.5 through apps/js's CLI (`bytecode`, which prints every function of the program that node compiled while
# running it), and counts the bytecodes used (wide and extra-wide forms merged) and those not in TRANSLATED
# (apps/js/src/translate.ts). Run from the worktree root. Needs ~/.cache/ctk-js/node-v22.23.5-linux-x64 (CTK-038's
# scripts/01-fetch-node-22.23.5.sh).
set -euo pipefail
probe=$(realpath "$1"); out=$(realpath "$2"); name=$(basename "$probe" .cjs)
root=$(git rev-parse --show-toplevel)
mkdir -p "$out"
"$root/node_modules/.bin/esbuild" "$probe" --bundle --platform=node --format=iife --outfile="$out/$name.bundle.js" --log-level=warning
export PATH="$HOME/.cache/ctk-js/node-v22.23.5-linux-x64/bin:$PATH"
(cd "$root/apps/js" && node --stack-size=4000 --conditions=ctk-source src/cli.ts bytecode "$out/$name.bundle.js") > "$out/$name.bytecode.txt"
cd "$root/apps/js"
node --conditions=ctk-source -e "
import('./src/translate.ts').then(m => {
  const fs = require('fs');
  const text = fs.readFileSync('$out/$name.bytecode.txt', 'utf8');
  const fns = (text.match(/parameters \(the receiver included\)/g) || []).length;
  const counts = new Map();
  for (const l of text.split('\n')) { const x = /^\s+\d+\s+([A-Z][A-Za-z0-9]*?)(?:\.Wide|\.ExtraWide)?(?:\s|$)/.exec(l); if (x) counts.set(x[1], (counts.get(x[1]) || 0) + 1); }
  const missing = [...counts.keys()].filter(b => !m.TRANSLATED.has(b));
  console.log('$name: ' + fns + ' functions, ' + counts.size + ' distinct bytecodes; not translated: ' + (missing.map(b => b + ' ' + counts.get(b)).join(', ') || 'none'));
});"
