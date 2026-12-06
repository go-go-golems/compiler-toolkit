#!/usr/bin/env bash
# 02-bench-checksums-fingerprint.sh — the benchmark gate of CTK-009: build the benchmark modules and our two native
# builds, compare every checksum with native (CTK-006 scripts/06-quick-checksums.sh), and record the x86-64
# assembler's fingerprint (CTK-006 scripts/23-alloc-fingerprint.ts), so a change can be checked to leave the generated
# code unchanged: run before and after, then `diff BEFORE/fingerprint.txt AFTER/fingerprint.txt`.
#   ttmp/.../scripts/02-bench-checksums-fingerprint.sh OUT_DIR       (from the repository root)
set -euo pipefail
out=${1:?usage: $0 OUT_DIR}
mkdir -p "$out"
ctk6=$(echo ttmp/2026/12/05/CTK-006*/scripts)
until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do sleep 15; done
node apps/wasm/bench/build.ts > "$out/bench-build.log" 2>&1
npm run bench:build -w apps/wasm > "$out/ours-build.log" 2>&1
bash "$ctk6/06-quick-checksums.sh" > "$out/checksums.txt" 2>&1
node --conditions=ctk-source --stack-size=4000 "$ctk6/23-alloc-fingerprint.ts" > "$out/fingerprint.txt" 2>&1
cat "$out/checksums.txt"
grep -c ': asm ' "$out/fingerprint.txt" | sed 's/^/fingerprinted builds: /'
grep -c 'THROWS' "$out/fingerprint.txt" | sed 's/^/builds that throw: /' || true
