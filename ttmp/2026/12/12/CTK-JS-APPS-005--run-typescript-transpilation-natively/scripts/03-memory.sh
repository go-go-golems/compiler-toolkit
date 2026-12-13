#!/usr/bin/env bash
# Same transpileModule input, fresh processes. Measure the process high-water
# mark, separate from AOT compilation. No timing verdicts.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/12/CTK-JS-APPS-001--*/scripts)
w=$s/work
mkdir -p "$w"
export TMPDIR="$w"
node -e 'const fs=require("node:fs"), ref=JSON.parse(fs.readFileSync(process.argv[1]));
  const sha=require("node:crypto").createHash("sha256").update(fs.readFileSync(process.argv[2])).digest("hex");
  require("node:assert/strict").equal(sha,ref.sha256); process.stdout.write(ref.stdout);' \
  "$p/../sources/typescript.node.json" "$p/work/typescript.js" > "$w/reference.txt"
node22=$(node --conditions=ctk-source --input-type=module -e "import {captureNode} from '@go-go-golems/ctk-js'; process.stdout.write(captureNode())")
test "$("$node22" -v)" = "$(node -p "require('$p/../sources/typescript.node.json').node")"
for engine in node native; do
  if [[ $engine == node ]]; then
    cmd=("$node22" "$p/work/typescript.js")
  else
    cmd=("$w/ctkc-wasi" -- "$w/typescript.so" typescript)
  fi
  /usr/bin/time -o "$w/$engine.kib" -f '%M' "${cmd[@]}" > "$w/$engine.txt"
  cmp "$w/reference.txt" "$w/$engine.txt"
  printf '%s %s KiB\n' "$engine" "$(cat "$w/$engine.kib")"
done
printf 'engine\tpeak_rss_kib\toutput\nnode\t%s\tmatch\nnative\t%s\tmatch\n' \
  "$(cat "$w/node.kib")" "$(cat "$w/native.kib")" > "$s/../sources/memory.tsv"
