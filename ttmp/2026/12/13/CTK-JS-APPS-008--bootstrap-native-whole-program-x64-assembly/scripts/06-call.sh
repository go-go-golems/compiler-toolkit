#!/usr/bin/env bash
# Diagnostic for the recorded build only. Production validation uses 04-check.
set -euo pipefail
cd "$(dirname "$0")/work"
objdump -d -Mintel --disassemble=__ctkw_f313 program.so > twice.txt
gdb -nx -batch -x ../06-call.gdb --args ./ctkc-wasi ./program.so twice > calls.log
grep -E '^(direct |ConsoleLog |42$|\[Inferior)' calls.log
