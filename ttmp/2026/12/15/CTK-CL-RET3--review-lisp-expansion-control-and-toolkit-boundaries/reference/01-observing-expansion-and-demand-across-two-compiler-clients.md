---
Title: Observing expansion and demand across two compiler clients
Ticket: CTK-CL-RET3
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/expand.ts
      Note: Compiler macro expansion and observation
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Top-level preparation
    - Path: repo://apps/scheme/src/expand.ts
      Note: Introduced binding identity
    - Path: repo://apps/scheme/src/nanopass/pipeline.ts
      Note: Checked stage dependencies
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Runs and invalidation
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/scripts/02-stages.mjs
      Note: Executable comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/sources/stages-b.txt
      Note: Focused x64 measurements
ExternalSources: []
Summary: Lisp and Scheme reuse stage inspection while Lisp hooks distinguish attempted from accepted compiler macros.
LastUpdated: 2026-12-15T10:51:23.164499732-05:00
WhatFor: Separate macro invocations from accepted rewrites and stage demand.
WhenToUse: Compare compiler observations or rerun the cl/stages suite.
---

# Observing expansion and demand across two compiler clients

## What does a missing event mean?

**Each session invoked the TWICE compiler macro five times and accepted two rewrites.** A silent `Session.observe` log is consistent with both a declined optimization and a skipped compiler macro. The existing Lisp hook distinguishes them. Stage counters tell us whether a compiler producer ran again.

The [driver](../scripts/02-stages.mjs) at `8e927df` uses both compiler workspaces. Two local x64 runs passed. The [second job](../sources/stages-b.txt) on tree `e5e4a275cb2f14f1` and [its verdict](../sources/stages-gate-b.txt) capture the revised checks. The [first job](../sources/stages-a.txt) had the same observations. The revision removed a bytecode equality assertion. These are counts for a focused workload, with no timing or general conformance claim.

## When stages run

`watch` compares `graph.runs(name)` before and after `graph.stages().describe()`. It records deltas between requests and verifies object identity on unchanged reads. Each name in the table ran once during that action.

| Action | Newly executed producers |
|---|---|
| Describe either graph, reread unchanged nodes or invalidate without demanding | None |
| Lisp, request Core then bytecode | `syntax, resolved, core` followed by `bytecode` |
| Lisp, invalidate `resolved` then request bytecode | `resolved, core, bytecode` |
| Scheme, request direct then checked from existing expansion | `heap, direct` followed by `L0, L1, L2, L3, checked` |
| Scheme, invalidate `L2` then request direct | None |
| Scheme, request checked afterward | `L2, L3, checked` |
| Scheme, invalidate `expanded` then request both routes | `expanded, direct` followed by `L0, L1, L2, L3, checked` |

In Scheme a nested syntax-rules invocation introduced two `tmp` bindings beside a caller's `tmp`. The caller also rebound `+` to subtraction. Both routes returned 42 before and after recomputation. Both expansions used local binding IDs 0, 3 and 4. Their reuse in different expansions gives no cross-program identity guarantee. In Common Lisp two calls to MAKE-SYMBOL introduced two distinct uninterned TMP symbols beside the caller's interned TMP. The answer was 42.

## Observe effects independently

The cold Lisp graph uses `bytecodeCompiler` with a reader occurrence and a passive LET. A live `Session` expands user macros and requests bytecode before invoking the backend. The backend adds a consumer of Core and bytecode, requests it twice and checks that the existing producers still have one execution each. It reads special cells directly. No user macro graph is explicitly invalidated.

Each session submitted the hygiene example and these five additional forms. The macro increments a special and returns its unchanged `&whole` input for nonliteral arguments. For literal integers it supplies the answer immediately. TICK returns 21. Both TICK and TWICE count their own invocations. The hook counts calls by matching the actual compiler macro function. The table shows the two sessions with observation enabled.

| Input | Attempts and hook calls each | Observed rewrites | TICK | TWICE | Values |
|---|---:|---:|---:|---:|---|
| `(twice (tick))` | 1 | 0 | 1 | 1 | 42 |
| `(twice 21)` | 1 | 1 | 0 | 0 | 42 |
| Both forms under VALUES | 2 | 1 | 1 | 1 | 42, 42 |
| `(funcall #'twice (tick))` | 1 | 0 | 1 | 1 | 42 |
| Declining example under NOTINLINE | 0 | 0 | 1 | 1 | 42 |

With observation enabled the successful events pointed at `[0,10)` and `[23,33)` in the corresponding source strings. Disabling observation left all other counts and packets unchanged. Both policies agreed under ordinary and stress collection. Reading more stages caused no duplicate macro effects.

Use the existing stage collection for producer counts, `*MACROEXPAND-HOOK*` for live attempts under the tested hook and `Session.observe` for completed rewrites. No new API or shared name registry is warranted here. This experiment does not test cached Word lifetimes across explicit collection. The ownership experiment addresses that question.

## Reproduce from the repository root

Run through Gate in tmux and remove only this ticket's link afterward.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/89-stages.ts
npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/stages
npm run -s gate -- unlink 89-stages.local.ts
```
