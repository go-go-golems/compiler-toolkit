#!/bin/bash
# The existing tests of the three apps with the prototype in the place of apps/datalog/src, in a copy of the repository.
# Usage: 07-in-the-app.sh <an empty directory>, from the repository root
set -eu
root=$PWD ticket=$(cd "$(dirname "$0")" && pwd) to=$1
mkdir -p "$to"
git archive HEAD package.json package-lock.json packages apps tools logic .gate.d | tar x -C "$to"
cp -al "$root/node_modules" "$to/node_modules"
rm -r "$to/apps/datalog/src" && cp -r "$ticket/prototype" "$to/apps/datalog/src"
cd "$to"
for app in datalog hm sqlite; do
  echo "== $app"
  (cd apps/$app && npx tsc -p tsconfig.json | cut -c1-240 || true)
  # reporters print a failing test's name twice; the first is enough
  (cd apps/$app && node --conditions=ctk-source --test test/*.test.ts 2>&1 | grep -E '^(✖|ℹ (tests|pass|fail))' | awk '!seen[$0]++' || true)
done
