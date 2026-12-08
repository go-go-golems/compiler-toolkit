#!/usr/bin/env bash
# 03-asm-delta.sh — CTK-013: for two fingerprint directories of 02-fingerprints.ts (BEFORE, AFTER), one line per x86-64
# assembler file that changed: instructions before and after (lines that are instructions, not labels or directives),
# and the lines removed and added by diff. RV32 images: which changed, and their sizes.
#   ttmp/.../scripts/03-asm-delta.sh BEFORE AFTER
set -euo pipefail
B=${1:?usage: $0 BEFORE AFTER}; A=${2:?usage: $0 BEFORE AFTER}
count() { grep -cE '^  [a-z]' "$1" | tr -d '\n'; }
printf '%-28s %8s %8s %8s %8s\n' file before after removed added
for f in $(cd "$A/x64" && ls *.s); do
  cmp -s "$B/x64/$f" "$A/x64/$f" && continue
  rem=$(diff "$B/x64/$f" "$A/x64/$f" | grep -c '^<' || true)
  add=$(diff "$B/x64/$f" "$A/x64/$f" | grep -c '^>' || true)
  printf '%-28s %8s %8s %8s %8s\n' "$f" "$(count "$B/x64/$f")" "$(count "$A/x64/$f")" "$rem" "$add"
done
for d in scalar simd; do
  [ -d "$A/rv32/$d" ] || continue
  for f in $(cd "$A/rv32/$d" && ls *.img); do
    cmp -s "$B/rv32/$d/$f" "$A/rv32/$d/$f" && continue
    printf 'rv32/%-23s %8s %8s bytes\n' "$d/$f" "$(stat -c %s "$B/rv32/$d/$f")" "$(stat -c %s "$A/rv32/$d/$f")"
  done
done
