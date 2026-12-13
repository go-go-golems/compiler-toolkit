#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/work"
exec /usr/bin/time -f %M -o compiler.kib ./ctkc-wasi ./compiler.so compiler > program.mid
