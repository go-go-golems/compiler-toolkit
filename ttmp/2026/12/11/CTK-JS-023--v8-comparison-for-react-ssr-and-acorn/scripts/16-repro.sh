#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
export TMPDIR="$s/pinned"
cli() { node --conditions=ctk-source --stack-size=4000 apps/js/src/cli.ts "$@"; }
cli profile "$s/14-prototype.js" --v8 -o "$TMPDIR/proto.json" 2>"$TMPDIR/proto.txt" >"$TMPDIR/proto.expected"
cli run "$s/14-prototype.js" --v8 --whole --engine native --profile "$TMPDIR/proto.json" --count-bailouts
