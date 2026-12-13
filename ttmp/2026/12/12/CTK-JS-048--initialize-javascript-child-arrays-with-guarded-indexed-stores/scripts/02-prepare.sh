#!/usr/bin/env bash
# From the repository root. Use the timing workspace while it is retained on uu.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
r=$s/work/replay
w=$r/work
mkdir -p "$w" "$s/work/sources"
cp -p ttmp/2026/12/12/CTK-JS-044--*/scripts/0[1-9]-* "$r/"
patch -d "$r" -p0 < "$s/05-context.patch"
if [[ $# == 1 ]]; then
  src=manuel@uu.local:ctk-uu/timing/$1/work/js/react-ssr
  scp -B "$src-N200-R200-SEED12345.iteration.pgo.so" "$w/baseline.so"
  scp -B "$src-N200-R200-SEED12345.js" "$w/react-ssr200.js"
  scp -B "$src-N2-R50-SEED54321.profile.json" "$w/profile.json"
  sha256sum "$w/baseline.so"
fi
# Rebuild the inputs when no uu workspace is supplied. Check both hashes either way.
bash "$r/01-input.sh"
