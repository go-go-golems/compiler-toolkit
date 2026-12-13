#!/usr/bin/env bash
set -eu
s=$(realpath "$(dirname "$0")")
mkdir -p "$s/work"
export TMPDIR="$s/work"
exec node --conditions=ctk-source --test "$@" apps/js/test/package-native.test.ts
