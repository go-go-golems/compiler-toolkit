#!/bin/sh
# 11-ctkc-micropython.sh — the ctk-c-built MicroPython (a WASI command compiled to a shared object by apps/wasm's
# native backend) as a command upstream's run-tests.py can run: MICROPY_MICROPYTHON=<this script>, with CTKC_HOST (the
# ctkc-wasi host, apps/c/out/native/ctkc-wasi) and CTKC_SO (ctkc.so) in the environment.
#
# The host's file system root is / (run-tests.py names the tests by absolute path); the WASI command has no working
# directory of its own, so it gets the real one as PWD (the port changes to it, main.c), and MICROPYPATH as run-tests.py
# sets it.
#
# With no arguments on a terminal the native port says it has no REPL (main.c); WASI reports every standard stream as a
# terminal, so the WASI build cannot tell, and this script says it instead (run-tests.py's REPL feature checks would
# otherwise wait for a prompt forever).
if [ $# -eq 0 ] && [ -t 0 ]; then
  echo "micropython: no REPL in this port: give a file, -c or -m" >&2
  exit 2
fi
exec "$CTKC_HOST" --dir / --env "PWD=$(pwd)" ${MICROPYPATH+--env "MICROPYPATH=$MICROPYPATH"} "$CTKC_SO" micropython "$@"
