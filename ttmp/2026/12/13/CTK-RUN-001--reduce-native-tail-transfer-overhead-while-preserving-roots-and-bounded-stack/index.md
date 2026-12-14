---
Title: Reduce native tail transfer overhead while preserving roots and bounded stack
Ticket: CTK-RUN-001
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T22:17:26.464848775-05:00
WhatFor: ""
WhenToUse: ""
---

# Reduce native tail transfer overhead while preserving roots and bounded stack

The [native transfer investigation](design-doc/01-eliminate-per-transfer-native-allocations-and-measure-the-remaining-entry-cost.md) follows the measured regression in [CTK-SCHEME-006](../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/index.md). The compiler eliminated redundant closures and removed the global dispatcher. Runtime measurements now isolate substantial costs in the native implementation of proper tail calls.

The [diary](log/01-native-tail-transfer-investigation-diary.md) and [tasks](tasks.md) distinguish the completed diagnosis from the proposed runtime changes.

## Implementation and measurement

Read the [technical report](analysis/01-compiling-native-tail-jumps-across-scheme-elixir-and-webassembly.md) for the proof, the [implementation diary](log/02-native-tail-implementation-diary.md) for the commands and the [four-way measurements](sources/tail-jump.jsonl) for all samples. The Chapter 5 compiler made 6,079 requests before this change. With native jumps it made zero. On the current GC-enabled compiler its paired median fell from 566.89 to 198.15 µs per invocation.

The [local package verdict](sources/final.txt) reports checks off and on. The [shared checkpoint submission](sources/checkpoint.txt) covers both native hosts. Check `npm run -s gate -- status r5763` for its verdict. The [failure record](sources/fault.txt) is a deliberate omission of the active-root scan that was reverted before the final runs.

## Reproducing the paired run

The gate uploads a source tree without git history. Prepare the temporary original C runtime and the finite ordinary-call Scheme control locally in an isolated worktree. The benchmark uses the pinned source from CTK-SICP-001 and requires no downloaded inputs. Launch the long-running commands inside tmux.

```sh
ticket=ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack
bash "$ticket/scripts/prepare.sh"
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base d13863c --suites run/tail,run/tail-counts
OUT="$ticket/sources" tools/bench/uu.sh tail-repeat
npm run -s gate -- unlink
rm "$ticket/scripts/base.c" "$ticket/scripts/variants/ordinary.ts"
rmdir "$ticket/scripts/variants"
```

Use a new timing label for each repeat. The original pool-only experiment used the same ticket setup before the jump planner existed. The four-way experiment contains that variant as a control. The two temporary source files and the worktree-local gate link do not belong in the committed tree.
