#!/usr/bin/env bash
# 01-guide-plan-examples.sh — rerun the `plan` examples of tools/gate/docs/user-guide.md, docs/cli.md and README.md
# on this worktree's gate, each in the setup the guide describes, and print each one's full output under a `== NAME`
# heading. The guide's request lines end with the expected time since the gate's estimates; this is where they come from.
#
#   scripts/01-guide-plan-examples.sh OUT_DIR     OUT_DIR must not exist; the toy goes in OUT_DIR/toy
#
# This repository's examples run in this worktree. Two need the user guide's task files linked as `.local` scripts
# (`gate link`); they are unlinked again at the end. The toy's examples run in the guide's toy repository, built by
# CTK-034's scripts/01-toy-repository.sh with this worktree's gate.
set -euo pipefail
out=${1:?usage: 01-guide-plan-examples.sh OUT_DIR}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
[ -e "$out" ] && { echo "$out exists" >&2; exit 2; }
mkdir -p "$out"
out=$(cd "$out" && pwd)
task=$(ls -d "$repo"/ttmp/2026/12/08/CTK-034--*/gate)
toyscript=$(ls "$repo"/ttmp/2026/12/08/CTK-034--*/scripts/01-toy-repository.sh)

run() { # NAME DIR ARGS…: one example
  local name=$1 dir=$2
  shift 2
  echo "== $name: plan $*"
  (cd "$dir" && node "$repo/tools/gate/bin/gate.ts" plan "$@" 2>&1) || true
}

{
  run first-session "$repo" test --changed apps/typed/test/two-and-two.test.ts
  run docs-change "$repo" test --changed tools/gate/docs/user-guide.md
  run ticket-change "$repo" test --changed ttmp/2026/12/08/notes.md
  run backend-test "$repo" test --changed packages/backend/src/x64/emit.ts
  run backend-checkpoint "$repo" checkpoint --changed packages/backend/src/x64/emit.ts
  run c-pr "$repo" pr --changed apps/c/src/sema/decl.ts
  run also "$repo" test --changed apps/wasm/src/spec/main.ts --also spec/interp
  run suites-spec "$repo" test --changed apps/wasm/src/spec/main.ts --suites spec
  run suites-spec-interp "$repo" test --changed apps/wasm/src/spec/main.ts --suites spec/interp
  run mid-test "$repo" test --changed packages/mid/test/opt.test.ts
  (cd "$repo" && node tools/gate/bin/gate.ts link "$task/45-task.ts" >/dev/null 2>&1)
  run task-ticket-change "$repo" test --changed ttmp/x.md
  run task-also "$repo" test --changed apps/wasm/src/spec/main.ts --also task/spec-memory-interp
  (cd "$repo" && node tools/gate/bin/gate.ts link "$task/95-task-checkpoint.ts" >/dev/null 2>&1)
  run task-campaign "$repo" checkpoint --changed packages/mid/src/opt/sccp.ts --suites task
  (cd "$repo" && node tools/gate/bin/gate.ts unlink >/dev/null 2>&1)

  # the toy, as chapter 5 leaves it (test/a declares the b file it reads), then with chapter 9's ticket linked
  "$toyscript" "$out/toy" "$repo/tools/gate" >/dev/null
  cat > "$out/toy/.gate.d/20-a-reads-b.ts" <<'TS'
// 20-a-reads-b.ts — test/a's runner also reads b's answer: declared, so a change to it reaches test/a
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite.replace('test/a', s => ({ ...s, inputs: { paths: ['b/src/answer.txt'] } }));
};
TS
  git -C "$out/toy" add -A && git -C "$out/toy" -c user.name=toy -c user.email=toy@example.invalid commit -q -m 'test/a reads b' && git -C "$out/toy" branch -f main HEAD
  run toy-declared "$out/toy" test --base main --changed b/src/answer.txt
  mkdir -p "$out/toy/ttmp/T-1/gate"
  cat > "$out/toy/ttmp/T-1/gate/50-slow-b.ts" <<'TS'
// 50-slow-b.ts — this branch's own: test/b gets a longer timeout while b is being reworked
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.suite.replace('test/b', s => ({ ...s, timeout: 10 }));
};
TS
  (cd "$out/toy" && node vendor/gate/bin/gate.ts link ttmp/T-1 >/dev/null 2>&1)
  run toy-ticket "$out/toy" test --base main --changed ttmp/T-1/gate/50-slow-b.ts
  (cd "$out/toy" && node vendor/gate/bin/gate.ts unlink >/dev/null 2>&1)
} | tee "$out/plans.txt"
