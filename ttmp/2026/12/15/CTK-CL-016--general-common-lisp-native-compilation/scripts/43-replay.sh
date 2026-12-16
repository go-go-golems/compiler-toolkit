#!/usr/bin/env bash
# Run from the repository root. All historical cases retain their own contract.
set -euo pipefail
ticket=ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation
client=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
link=86-native-evidence.local.ts
if [[ -L ".gate.d/$link" || -e ".gate.d/$link" ]]; then
  echo "Configuration already present: $link" >&2
  exit 1
fi
npm run -s gate -- link "$ticket/gate/86-native-evidence.ts"
trap 'npm run -s gate -- unlink "$link"' EXIT
npm run -s gate -- plan test --base e888dc4 --also test/apps/scheme,typecheck/apps/scheme,cl/flow-probe
"$client" test --base e888dc4 --no-supersede --also test/apps/scheme,typecheck/apps/scheme,cl/flow-probe
