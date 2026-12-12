#!/usr/bin/env bash
# 02-front-corpus.sh — the corpus through our front end (diary steps 2, 4): every program on ign, or on native, or a
# list of items, against node's corpus/<name>.stdout.
#   scripts/02-front-corpus.sh            ign only (~3 s): the fast check after each generator change
#   scripts/02-front-corpus.sh native     native only, 6 jobs (~3 min)
#   scripts/02-front-corpus.sh ITEM…      items as `<program>/<engine>` (e.g. inspect/ign retype/native)
set -euo pipefail
ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
cd "$ROOT/apps/js"
list() { node --conditions=ctk-source tools/front-check.ts --list-items | grep "/$1\$"; }
case "${1:-ign}" in
  ign) node --conditions=ctk-source tools/front-check.ts $(list ign) ;;
  native) node --conditions=ctk-source --stack-size=4000 tools/front-check.ts --jobs 6 $(list native) ;;
  *) node --conditions=ctk-source --stack-size=4000 tools/front-check.ts "$@" ;;
esac
