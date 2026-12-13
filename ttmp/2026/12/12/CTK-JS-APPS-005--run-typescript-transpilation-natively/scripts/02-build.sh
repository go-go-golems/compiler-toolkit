#!/usr/bin/env bash
set -euo pipefail
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/12/CTK-JS-APPS-001--*/scripts)
mkdir -p "$s/work"
export TMPDIR="$s/work"
# Original runner had an 8 GiB heap. Leave at least a quarter of the 32 GiB
# batch budget for the assembler, off-heap storage and process overhead.
exec node --conditions=ctk-source --stack-size=4000 --max-old-space-size=24576 "$s/02-native.mjs" "$p"
