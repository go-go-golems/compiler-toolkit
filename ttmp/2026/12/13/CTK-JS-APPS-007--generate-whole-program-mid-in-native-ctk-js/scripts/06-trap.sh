#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/work"
gdb -nx -batch -x ../06-trap.gdb --args ./ctkc-wasi ./compiler.so compiler > trap.log
tail -28 trap.log
