#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cc -std=gnu11 "$1" -Wall -fPIC -shared -I "$here/../../../../../../apps/common-lisp/src/foreign" -I "$2" \
   -DSQLITE_TEMP_STORE=3 -DSQLITE_OMIT_LOAD_EXTENSION "$here/39g-alien.c" "$2/sqlite3.c" \
   -lm -pthread -o sqlite.so
