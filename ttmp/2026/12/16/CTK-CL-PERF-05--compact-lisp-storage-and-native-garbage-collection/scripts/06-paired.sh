#!/usr/bin/env bash
# Run at the repository root with no active local Gate links.
set -euo pipefail
label=${1:?provide a Gate timing label}
config=54-heap-pair
suite=cl/heap-pair
if [[ ${2:-} = programs ]]; then
  config=55-heap-programs
  suite=cl/heap-programs
fi
dir=$(dirname "$0")
ticket=$(dirname "$dir")
route=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet
setup="$dir/06-control.ts"
worker="$dir/06-compare.mjs"
[[ ! -e "$setup" && ! -e "$worker" ]]
cleanup() {
  npm run -s gate -- unlink "$config.local.ts"
  rm -f -- "$setup" "$worker"
}
python3 "$dir/06-generate.py"
trap cleanup EXIT
npm run -s gate -- link "$ticket/gate/$config.ts"
"$route/gate" test --base 9b64a50 --no-supersede --suites "$suite"
PATH="$PWD/$route:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  OUT="$PWD/$ticket/sources" tools/bench/uu.sh "$label"
