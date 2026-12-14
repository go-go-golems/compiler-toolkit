#!/bin/bash
set -euo pipefail
src=$PWD/apps/scheme/test/chibi/r7rs-tests.scm
dir=$PWD/$(dirname "$0")
echo "$2  $1/source.tgz" | sha256sum -c -
build=$(mktemp -d "$3/chibi-XXXXXXXX")
tar --strip-components=1 -xzf "$1/source.tgz" -C "$build"
cd "$build"
cmp tests/r7rs-tests.scm "$src"
env -i PATH=/usr/bin:/bin make -s
chibi() {
  env -i PATH=/usr/bin:/bin LD_LIBRARY_PATH=. CHIBI_IGNORE_SYSTEM_PATH=1 CHIBI_MODULE_PATH=lib ./chibi-scheme "$1"
}
chibi tests/r7rs-tests.scm
# Two continuations start at column zero in this revision.
awk 'NR==41 {while ((getline line < reporter)>0) print line}
     /^\(/ && NR>=41 && NR!=729 && NR!=1213 {print "(set! ctk-line " NR ")"} {print}' reporter="$dir/reporter.scm" "$src" > instrumented.scm
echo "(close-output-port ctk-file)" >> instrumented.scm
chibi instrumented.scm
test "$(wc -l < reference.tsv)" -eq 1240
cmp reference.tsv "$(dirname "$src")/reference.txt"
