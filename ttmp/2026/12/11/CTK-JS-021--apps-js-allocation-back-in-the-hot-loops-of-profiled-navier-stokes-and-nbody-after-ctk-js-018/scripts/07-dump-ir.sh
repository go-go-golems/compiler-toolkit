#!/usr/bin/env bash
# 07-dump-ir.sh TREE OUT_DIR SIDE — diary step 2: the whole program's tjs (cli.ts tjs --whole) of navier-stokes and nbody
# compiled with their training profiles, one function's optimized mid (`mid … -O`), and the per-function extracts the
# design doc quotes. Reads the bench work dir OUT_DIR/SIDE/js (05-build-both.sh). The program comes first, then flags:
# `cli.ts tjs --whole X.js` reads `--whole` as the program (diary step 1).
set -euo pipefail
tree=$1 out=$2 side=$3
ns=$out/$side/js/navier-stokes-N2-SEED49734321 nb=$out/$side/js/nbody-2000
cd "$tree"
js() { node --conditions=ctk-source --stack-size=4000 apps/js/src/cli.ts "$@"; }
js tjs "$ns.listing" --whole --profile "$ns.profile.json" > "$out/$side-ns.tjs"
js tjs "$nb.listing" --whole --profile "$nb.profile.json" > "$out/$side-nb.tjs"
for f in addFields project; do
  js mid "$ns.listing" $f --whole -O --profile "$ns.profile.json" > "$out/$side-$f.mid"
  awk "/^fn $f\\(/,/^}/" "$out/$side-ns.tjs" > "$out/$side-$f.tjs"
done
js mid "$nb.listing" advance --whole -O --profile "$nb.profile.json" > "$out/$side-advance.mid"
awk '/^fn advance#direct/,/^}/' "$out/$side-advance.mid" > "$out/$side-advance-direct.mid"
grep -o 'call [A-Za-z_]*' "$out/$side-advance-direct.mid" | sort | uniq -c > "$out/$side-nbody-advance-direct-calls.txt"
# the speculative region of project (up to its first resume block), and op counts there
awk '/resume1:/{exit} {print}' "$out/$side-project.tjs" > "$out/$side-project-speculative.tjs"
grep -o '= [a-z_0-9]*\|^ *[a-z_]* ' "$out/$side-project-speculative.tjs" | sort | uniq -c | sort -rn > "$out/$side-project-ops.txt"
