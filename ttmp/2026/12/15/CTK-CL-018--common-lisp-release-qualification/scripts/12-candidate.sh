#!/usr/bin/env bash
# Run from the worktree root. Keep long upstream test operations in a
# separate request so a short application failure is visible immediately.
set -euo pipefail
client=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
config=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/61-application.ts
if ! [[ .gate.d/61-application.local.ts -ef "$config" ]]; then
  npm run -s gate -- link "$config"
  trap 'npm run -s gate -- unlink 61-application.local.ts' EXIT
fi
case "$1" in
  upstream) suites=(
    cl/asdf-ppcre-upstream
    cl/asdf-native-ppcre-upstream
  ) ;;
  combined) suites=(
    cl/asdf-ppcre-upstream
    cl/asdf-native-ppcre-upstream
    cl/asdf-native-ppcre-preload
  ) ;;
  deploy) suites=(
    cl/asdf-sample
    cl/asdf-resume
    cl/asdf-edges
    cl/asdf-alexandria
    cl/asdf-native-alexandria
    cl/asdf-cl-ppcre
    cl/asdf-native-cl-ppcre
    cl/asdf-events
    cl/asdf-native-events
    cl/asdf-events-reference
    cl/asdf-reference
    cl/file-sbcl
    cl/file-receive
    cl/ffi
    cl/ffi-drift
    cl/sqlite
    cl/ffi-release
    cl/restored-query
    cl/ansi-construction
    cl/image-process
    cl/image-stress
    cl/image-receive
    cl/image-system
    cl/install-clean
    cl/install-node22
    cl/install-artifacts
    cl/install-upgrade
    cl/install-systems
  ) ;;
esac
selection=$(IFS=, ; echo "${suites[*]}")
args=(--base "${2:-1cc4a2c}" --also "$selection" --suites "$selection")
npm run -s gate -- plan test "${args[@]}"
"$client" test "${args[@]}" --no-supersede
