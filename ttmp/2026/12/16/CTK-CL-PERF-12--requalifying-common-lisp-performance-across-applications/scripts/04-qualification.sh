#!/usr/bin/env bash
# Replay one of the six isolated correctness requests. Run from the repository
# root in a tmux session. A group of six profiles shares one new log area.
# Pass the exact argument-copy commit as the fourth argument for the rerun.
# With detached requests use the printed ID with the same tailnet gate wait.
set -euo pipefail
set -o noclobber
worktree=${2:?absolute path to a new detached worktree}
evidence=${3:?absolute path to a new evidence directory}
case "$worktree:$evidence" in /*:/*) ;; *) echo "use absolute paths" >&2; exit 1 ;; esac
mkdir -p "$evidence"
git worktree add -q --detach "$worktree" "${4:-e4389bd3d0ff966c28036df71f8a319fbb949745}"
cd "$worktree"
npm ci --offline --ignore-scripts --no-audit --no-fund
git rev-parse HEAD
git status --short
case "$1" in
    10-ordinary)
        npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts
        npm run -s gate -- plan test --base e544e74 --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native > "$evidence/10-ordinary.plan"
        cat "$evidence/10-ordinary.plan"
        ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native --no-supersede --detach
        ;;
    11-stack)
        npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/stack/73-stack.ts
        npm run -s gate -- plan test --base e544e74 --also cl/rt-native --suites cl/rt-native > "$evidence/11-stack.plan"
        cat "$evidence/11-stack.plan"
        ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --also cl/rt-native --suites cl/rt-native --no-supersede --detach
        ;;
    12-integrated)
        npm run -s gate -- plan checkpoint --base ab414dc > "$evidence/12-integrated.plan"
        cat "$evidence/12-integrated.plan"
        ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base ab414dc --no-supersede --detach
        ;;
    14-combined)
        bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh combined e544e74
        ;;
    15-deploy)
        bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh deploy e544e74
        ;;
    16-pressure)
        npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/57-format.ts
        npm run -s gate -- link ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/gate/50-deployment.ts
        npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/gate/75-events.ts
        npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts
        npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts
        npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts
        ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/format,cl/deployment,cl/perf-events,cl/qual-printing,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite,cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort --suites cl/format,cl/deployment,cl/perf-events,cl/qual-printing,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite,cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort
        ;;
    *) echo "use 10-ordinary, 11-stack, 12-integrated, 14-combined, 15-deploy or 16-pressure" >&2; exit 1 ;;
esac
