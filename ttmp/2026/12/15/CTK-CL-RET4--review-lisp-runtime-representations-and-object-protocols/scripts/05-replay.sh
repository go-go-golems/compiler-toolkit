#!/usr/bin/env bash
# Run from the repository root. The prior cohort joins the same Gate test
# request as this review's probes and the two Scheme application checks.
set -euo pipefail
ticket=ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols
client=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
links=()
cleanup() {
  for link in "${links[@]}"; do
    npm run -s gate -- unlink "$link"
  done
}
trap cleanup EXIT
for script in 51-graphs 52-slots 53-selections 54-dispatch-holdout 55-reentrant-slots 85-prior; do
  link=$script.local.ts
  if [[ -L ".gate.d/$link" || -e ".gate.d/$link" ]]; then
    echo "Configuration already present: $link" >&2
    exit 1
  fi
  npm run -s gate -- link "$ticket/gate/$script.ts"
  links+=("$link")
done
"$client" test --base 235f3ad --no-supersede --also test/apps/scheme,typecheck/apps/scheme
