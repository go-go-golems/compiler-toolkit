#!/usr/bin/env bash
# 11-local-tests.sh — diary steps 4 and 8: the only tests run by hand. The focused test with the fix and with apps/js/src
# stashed (main's code: it must fail there), the corpus counts a new corpus program changes, and the type-check.
set -euo pipefail
cd "$(dirname "$0")/../../../../../../apps/js"
node --conditions=ctk-source --test test/inplace.test.ts
git stash push src/ -q && { node --conditions=ctk-source --test test/inplace.test.ts || true; git stash pop -q; }
node --conditions=ctk-source --test --test-name-pattern='random arguments' test/tjs.test.ts
for i in 1 2 3; do CTK_JS_COVERAGE=1 node --conditions=ctk-source --test test/generic-coverage-$i.test.ts 2>&1 | grep -E 'functions:|int32:|generic:|refused:' | tr -s ' \n' ' '; echo; done
npx tsc --noEmit -p .
