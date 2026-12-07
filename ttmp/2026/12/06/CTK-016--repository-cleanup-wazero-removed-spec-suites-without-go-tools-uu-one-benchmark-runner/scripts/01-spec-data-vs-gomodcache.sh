#!/usr/bin/env bash
# 01-spec-data-vs-gomodcache.sh — CTK-016: the spec test data `npm run spec:fetch` extracts (apps/wasm/src/spec/data.ts:
# wazero's source release v1.9.0, a pinned GitHub archive) against what the spec runner read before, the Go module
# cache's copy of github.com/tetratelabs/wazero@v1.9.0 (`go mod download`). Needs a machine that still has that module
# in its cache; reads both, runs nothing from either. Exit 0 when every file is equal.
#   bash ttmp/2026/12/06/CTK-016--*/scripts/01-spec-data-vs-gomodcache.sh        (from the repository root)
set -euo pipefail
new=$(cd apps/wasm && npm run -s spec:fetch 2>/dev/null)
old=${GOMODCACHE:-$(go env GOMODCACHE)}/github.com/tetratelabs/wazero@v1.9.0/internal/integration_test/spectest
for s in v1 v2; do
  diff -r "$new/$s" "$old/$s/testdata"
  echo "$s: $(ls "$new/$s" | wc -l) files, identical to $old/$s/testdata"
done
