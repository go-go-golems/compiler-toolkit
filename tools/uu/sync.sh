#!/usr/bin/env bash
# tools/uu/sync.sh — copy this worktree to uu as ~/ctk-uu/NAME and run a command there (README.md). The copy is made
# with rsync --delete: node_modules, .git, build outputs and the tickets' downloaded sources stay out (`npm ci` in
# the copy makes node_modules; tools/uu/gates.sh does). The command runs in the copy after sourcing ~/ctk-uu/env,
# with JOBS (default 8) in its environment: uu is shared, keep a command to about that many parallel jobs.
#   tools/uu/sync.sh NAME CMD…           e.g. tools/uu/sync.sh cleanup bash tools/uu/gates.sh
#   NO_SYNC=1 tools/uu/sync.sh NAME CMD… run in the copy as it is
#   SYNC_THIRD_PARTY=1 …                 first copy the corpora and archives of $CTK_THIRD_PARTY (default: _third_party
#                                        beside the repository) to ~/ctk-uu/_third_party: read-only inputs, never run
#   WT=DIR …                             copy that worktree instead of the one this script is in
set -euo pipefail
UU=${UU:-manuel@uu.local}
wt=${WT:-$(cd "$(dirname "$0")/../.." && pwd)}
name=${1:?usage: $0 NAME CMD…}; shift
[ "$#" -gt 0 ] || { echo "usage: $0 NAME CMD…" >&2; exit 2; }
case $name in */* | .* | '' | scripts | tools | bin | opt | env | _third_party | results | gates | gomod | gocache | gopath)
  echo "$0: NAME '$name' is not a name for a copy" >&2; exit 2 ;;
esac
if [ -z "${NO_SYNC:-}" ]; then
  ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name ~/ctk-uu/_third_party"
  rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/*/out' --exclude 'apps/wasm/bench/out' \
    --exclude tools/bench/out --exclude 'ttmp/**/sources' "$wt/" "$UU:ctk-uu/$name/"
  if [ -n "${SYNC_THIRD_PARTY:-}" ]; then
    rsync -a "${CTK_THIRD_PARTY:-$wt/../_third_party}/" "$UU:ctk-uu/_third_party/"
  fi
fi
ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; export JOBS=${JOBS:-8}; cd ~/ctk-uu/$name && $(printf '%q ' "$@")"
