#!/bin/sh
# Does the comparison of 06-random-batches.ts notice a wrong program? Each line breaks the prototype in one place.
# From the repository root: sh <this file>
cd "$(dirname "$0")" || exit 1
root=$(git rev-parse --show-toplevel)
try() {   # name, sed script
  rm -rf mutant; mkdir mutant
  for f in prototype.ts prototype-open.ts workloads.ts 06-random-batches.ts; do sed "s#'\.\./\.\./\.\./\.\./\.\./\.\./#'../../../../../../../#" "$f" > "mutant/$f"; done
  sed -i "$2" mutant/prototype.ts
  if cmp -s mutant/prototype.ts prototype.ts; then echo "$1: the mutation does not apply"; fi
  if out=$(cd "$root" && node --conditions=ctk-source "$OLDPWD/mutant/06-random-batches.ts" 21 60 2>&1); then echo "$1: NOT NOTICED"; else echo "$1: noticed ($(echo "$out" | grep -m1 -o 'added to [a-z]*, batch [0-9]\|[a-z]*, batch [0-9]\|matches of [a-z0-9 ]*\|Error.*' | head -1))"; fi
}
try 'nothing broken' 's/zzz/zzz/'
try 'an insert variant reads the last round instead of the batch' "s/phase === 'round' ? lo : start/lo/"
try 'a round variant reads the whole batch' "s/phase === 'round' ? lo : start/start/"
try 'begin does not move start' "s/ c.set(start(id), c.get(count(id)));//"
try 'an old view reads the delta too' "s/view === 'old' ? since(plan)(t.id) : hi(t.id)/hi(t.id)/"
try 'input relations do not advance' "s/if (!derived.has(q)) if (link/if (false) if (link/"
try 'the insert variants do not run' "s/        run(first);//"
rm -rf mutant
