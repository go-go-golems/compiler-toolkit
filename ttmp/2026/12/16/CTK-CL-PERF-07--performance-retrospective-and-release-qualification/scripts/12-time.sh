#!/usr/bin/env bash
# From the repository root in tmux. Run one study at a fresh revision and
# label. The detached worktree contains only the candidate and one Gate link.
# Usage: bash <this-script> e544e74 clperf07-system system
set -euo pipefail
revision=$1
label=$2
case "$label" in */*|.*|''|*[!A-Za-z0-9._-]*) exit 2;; esac
case "$3" in
  system) config=ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/52-measure.ts;;
  helpers) config=ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/gate/51-rotation.ts;;
  events) config=ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/gate/75-events.ts;;
  groups) config=ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/gate/51-measure.ts;;
  calls) config=ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/gate/77-calls.ts;;
  products) config=ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/gate/51-products.ts;;
  *) exit 2;;
esac
directory="/tmp/ctk-$label"
results=$(cd "$(dirname "$0")/../sources" && pwd)
[[ ! -e "$results/$label.jsonl" ]]
git worktree add -q --detach "$directory" "$revision"
cd "$directory"
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run -s gate -- link "$config"
git rev-parse HEAD
git status --short
PATH="$directory/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
OUT="$results" tools/bench/uu.sh "$label"
