#!/usr/bin/env bash
set -euo pipefail
w=$(realpath "$(dirname "$0")")/work
mkdir -p "$w"
export TMPDIR="$w"
exec node --conditions=ctk-source --stack-size=4000 --max-old-space-size=24576 apps/js/tools/native-compiler/build.mjs "$w"
