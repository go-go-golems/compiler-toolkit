#!/usr/bin/env bash
set -euo pipefail
s=$(realpath "$(dirname "$0")")
w=$s/work
export TMPDIR=$w GOWORK=off
cd "$1"
exec go run ./cmd/trace-repl serve --archive "$w/capture" --addr 127.0.0.1:39244
