#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
mkdir -p "$s/work"
export TMPDIR=$s/work TK_CHECKS=1
node --conditions=ctk-source --stack-size=4000 --test --test-concurrency=1 "$@"
