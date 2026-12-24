#!/usr/bin/env bash
# Run apps/circuit with its device laws parsed from text and their
# slopes derived. Works on a copy; the repository is not changed.
#   scripts/01-try-laws.sh [OUT]     JOBS=6 processes at a time
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
out=$(mkdir -p "${1:-$here/../sources}" && cd "${1:-$here/../sources}" && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir "$work/app"; app=$work/app
cp -r "$root"/apps/circuit/{src,test,package.json,tsconfig.json} "$app/"
ln -s "$root/node_modules" "$work/node_modules"
cp "$here"/laws/{law,laws-infix,laws-scheme}.ts "$app/src/"
cp "$here"/laws/{compare,size}.ts "$app/"
# `flows` becomes the derived law; HAND=1 keeps the one in the PR
python3 -I - "$app/src/devices.ts" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
def once(a, b):
    global s
    assert s.count(a) == 1, a
    s = s.replace(a, b)
once("export function flows<N>(", "export function flowsHand<N>(")
once("const NUMBERS:", "export const NUMBERS:")
once("import { VT } from './net.ts';", """import { VT } from './net.ts';
import { derive, infix } from './law.ts';
import TEXT from './laws-infix.ts';
const LAWS = Object.fromEntries(infix(TEXT).map((l) => [l.name, l]));
export function flows<N>(kind: string, s: Arith<N>, par: (n: string) => N, u: N, w: N, nm = ''): Flow<N>[] {
  return process.env.HAND ? flowsHand(kind, s, par, u, w, nm)
    : derive(LAWS[kind], s, par, u, w, nm);
}""")
open(p, 'w').write(s)
PY
cd "$app"; mkdir log
job() { # name, checks, file, pattern
  local t=$SECONDS; [ "$2" = on ] && export TK_CHECKS=1 || unset TK_CHECKS
  local rc=0
  node --conditions=ctk-source --test --test-name-pattern="$4" "test/$3.test.ts" > "log/$1-$2.txt" 2>&1 || rc=$?
  printf '%-22s checks=%-3s exit=%s %4ss %s\n' "$1" "$2" "$rc" "$((SECONDS - t))" \
    "$(grep -E '^. (tests|pass|fail|skipped) ' "log/$1-$2.txt" | tr '\n' ' ')"
}
export -f job
{
  echo "compare - - -"; echo "size-hand - - -"; echo "size-derived - - -"; echo "types - - -"
  for c in on off; do
    echo "random-1 $c random ^random.circuits.do"
    echo "random-2 $c random ^random.stages.*.do.what"
    echo "random-3 $c random ^random.circuits,"
    echo "random-4 $c random ^random.stages,"
    echo "random-5 $c random ^triodes"
    echo "circuits-time $c circuits over.time$"
    echo "circuits-frequency $c circuits over.frequency$"
    echo "compile $c compile ."
    echo "kernels $c kernels ."
  done
} > jobs
export out
one() { case $1 in
  compare) node --conditions=ctk-source compare.ts > "$out/01-compare.txt" 2>&1 ;;
  size-hand) HAND=1 node --conditions=ctk-source size.ts > "$out/02-size-hand.txt" 2>&1 ;;
  size-derived) node --conditions=ctk-source size.ts > "$out/03-size-derived.txt" 2>&1 ;;
  types) if "$root/node_modules/.bin/tsc" -p tsconfig.json > log/types.txt 2>&1; then echo "types ok"; else echo "types FAILED"; head -20 log/types.txt; fi ;;
  *) job "$@" ;;
esac; }
export -f one; export root
xargs -P "${JOBS:-6}" -L1 bash -c 'one "$@"' _ < jobs | sort | tee "$out/04-tests.txt"
sum() { awk '/checks=/ { split($2, c, "=")
    for (i = 3; i < NF; i++) if ($i ~ /^(tests|pass|fail)$/) n[c[2], $i] += $(i + 1); m[c[2]] }
  END { for (k in m) print "total checks=" k ": tests " n[k, "tests"] ", pass " n[k, "pass"] ", fail " n[k, "fail"] }' "$1" | sort; }
sum "$out/04-tests.txt" > log/total; tee -a "$out/04-tests.txt" < log/total
for f in log/*.txt; do if grep -q '^✖ failing' "$f"; then echo "== $f"; sed -n '/failing tests/,$p' "$f" | head -20; fi; done | tee "$out/05-failures.txt"
