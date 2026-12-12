---
Title: Preserving handler edges during a block split
Ticket: CTK-048
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/src/frag.ts
      Note: Block arguments and edge updates
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:31:56.567174808-05:00
WhatFor: ""
WhenToUse: ""
---

# Preserving handler edges during a block split

## Decision and supported inputs

Study one protected JavaScript block split between two potentially throwing operations. Use the imported IR and TJS edge convention in `apps/js/src/ir.ts` and `tjs.ts`. A handler receives the original values live at the throw site. A normal path and a failed speculation may require different values. Restrict the first design to ordinary synchronous control flow with explicit successors.

## Why a structural split needs a client contract

`translate.ts` emits `catch_branch` with handler first and continuation second. `whole.ts` derives an active handler from the terminator. Moving that terminator to a suffix can silently disconnect an earlier throw. `narrow.ts` currently avoids the risk by excluding functions with handlers. The simplest solution for a pure string test is to stay outside the protected block. That leaves the more general problem of guarded calls and inlining inside protected blocks.

```text
prefix call throws  -> original handler with prefix state
prefix succeeds     -> guard
guard misses        -> generic operation at its resume point
guard succeeds      -> suffix
suffix call throws  -> original handler with suffix state
suffix succeeds     -> original normal continuation
```

First check how translation already partitions throwing instructions. Preserve edges through the toolkit's existing mutation operations, including predecessor and argument maintenance. Keep knowledge of pending exceptions, handler ordering and which operations may throw in TJS. A generic toolkit helper is justified only if the same mechanical update serves a second client, such as guarded inlining, without encoding JavaScript policy.

## Review and validation

Write one example where a getter increments a counter and another where cleanup throws. Vary each throw and force a miss between the calls. Verify the receiving handler, cleanup count, live values, edge arguments and ordinary return against Node. Follow structural verification with behavioral evidence. A valid SSA graph can lose an exceptional edge. Do not relax the global exclusion until the supported transformations have this evidence.

## Evidence from CTK-046

Section 8 of CTK-046 shows that `apps/js/src/translate.ts:418–425` already closes a protected block at a throwing operation. The two calls in the example should begin in successive blocks. Inspect a transformation inserting a guard after the first call and before its terminator. The pending-exception test must still happen before the guard can miss. Use `packages/toolkit/src/frag.ts:237–261` for edge replacement. Compare the active handler at `whole.ts:1735` with the inlining exclusions at `inline.ts:204,244`.
