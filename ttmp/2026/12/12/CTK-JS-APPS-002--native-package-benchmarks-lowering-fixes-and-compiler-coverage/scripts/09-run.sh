#!/usr/bin/env bash
set -eu
s=$(realpath "$(dirname "$0")")
mkdir -p "$s/work"
export TMPDIR="$s/work"
exec node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$s/$1" ttmp/2026/12/12/CTK-JS-APPS-001--*/scripts
