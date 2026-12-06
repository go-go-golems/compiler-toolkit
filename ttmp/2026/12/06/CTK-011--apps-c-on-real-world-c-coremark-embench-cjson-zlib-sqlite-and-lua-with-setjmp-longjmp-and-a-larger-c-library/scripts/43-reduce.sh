#!/bin/bash
# 43-reduce.sh — reduce a Csmith finding with cvise and 42-interesting.sh.
#
#   43-reduce.sh SEED_DIR [OPT [ENGINE]]          wrong output: ctk-c -O$OPT on $ENGINE (default: the first run that
#                                                  differed, from SEED_DIR/result.json)
#   FUZZ_KIND=crash FUZZ_MATCH='regex' 43-reduce.sh SEED_DIR OPT ENGINE   a crash or an error message to keep
#
# SEED_DIR is a finding's directory from 40-csmith.ts (it holds prog.c). The reduction works on a copy,
# SEED_DIR/reduce/prog.c, which cvise rewrites in place (its best so far); SEED_DIR/reduced.c is the result. cvise runs
# at most 4 tests at a time (the machine is shared).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir=$(cd "$1" && pwd)
run=$(python3 -c "import json,sys; v=json.load(open('$dir/result.json')); print(next((k for k,r in v['runs'].items() if k.startswith('ctk-') and r not in ('ok',) and not r.startswith('skipped')), 'ctk-O1-interp'))" 2>/dev/null || echo ctk-O1-interp)
opt=${2:-$(echo "$run" | sed -E 's/ctk-O([01])-.*/\1/')}
engine=${3:-$(echo "$run" | sed -E 's/ctk-O[01]-//')}
mkdir -p "$dir/reduce"
cp "$dir/prog.c" "$dir/reduce/prog.c"
cd "$dir/reduce"
export FUZZ_FILE=prog.c FUZZ_OPT=$opt FUZZ_ENGINE=$engine
echo "43-reduce: $dir: ctk-c -O$opt on $engine (${FUZZ_KIND:-wrong})"
# the test must hold on the original first
if ! (tmp=$(mktemp -d) && cp prog.c "$tmp/" && cd "$tmp" && "$here/42-interesting.sh"); then
  echo "43-reduce: the original is not interesting (see 42-interesting.sh); nothing to reduce" >&2
  exit 1
fi
cvise --n 4 --timeout 300 "$here/42-interesting.sh" prog.c
cp prog.c "$dir/reduced.c"
echo "43-reduce: $(wc -l <"$dir/reduced.c") lines in $dir/reduced.c"
