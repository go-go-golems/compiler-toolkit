---
Title: From megamorphic loads to reusable property facts
Ticket: CTK-JS-050
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/ics.rtq
      Note: Absence handler and prototype epoch
    - Path: repo://apps/js/src/maps.ts
      Note: Existing fact lifetime and effect rules
    - Path: repo://apps/js/src/whole.ts
      Note: Static planning and inline cache selection
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/edges.tsv
      Note: Check helper fallback counts
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/sites.tsv
      Note: Native call attribution
    - Path: repo://ttmp/2026/12/12/CTK-JS-050--share-javascript-property-facts-across-access-iteration-and-construction/sources/slot-evidence.json
      Note: Bytecode reads and shared profile slots
ExternalSources: []
Summary: Three property-access costs in the post-048 renderer and a plan for testing reusable JS facts.
LastUpdated: 2026-12-12T21:42:37.641832429-05:00
WhatFor: Decide which property outcomes can be guarded, retained and safely shared.
WhenToUse: Before changing access planning or adding a new IR.
---

# From megamorphic loads to reusable property facts

## Decision for the next session

Start with the two `props.ref` reads. Together they reached general property lookup 903,200 times during the 200-render run. CTK recorded only missing properties at both sites during training. Its existing cache can remember a verified absence. The first question is whether the live receiver maps recur often enough to make that cache profitable.

Keep the implementation decision open. The proposal is to test a change to JavaScript access planning using the existing runtime first. A shared analysis becomes worthwhile when another optimization can consume the same validated information. The three measured cases below give us a way to make that judgment.

## Baseline and scope

Use the compiler at `023ff0e`, including 045–049. The [048 report](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/design-doc/02-react-ssr-timing-and-native-costs-after-child-array-initialization.md) contains the full commands, input hashes and noise analysis. These numbers describe the pinned React SSR program with 200 renders of 200 rows, seed 12345. CTK trained on two renders of 50 rows, seed 54321.

| Metric | Node 22.23.5 | Default CTK PGO | CTK with SSR passes |
|---|---:|---:|---:|
| Startup-adjusted median, first unflagged request | 350.38 ms | 1,305.79 ms | 743.73 ms |
| Same calculation over all twelve samples | 376.49 ms | 1,314.24 ms | 745.48 ms |
| Peak renderer RSS, separate process | 88.28 MiB | 12.25 MiB | 12.25 MiB |

The elapsed gap is approximately twofold. The ratio changes from 2.12× to 1.98× depending on the sample set. The local hardware counters recorded 2.84× as many retired instructions and 2.12× as many cycles for CTK SSR as for Node. These are separate measurements from the scheduled timing. The [Callgrind total](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/proof.json) for CTK SSR is **7,363,577,255 instructions**. Use that denominator throughout this document.

048 already cut the cost of the child array assignment at `exports.createElement@186` by 42.89% while keeping its call count constant. That result is a reason to measure the cost of the complete path, including guards and misses. A change in helper count alone can mislead.

## Three cases that look similar in a profile

A **map** identifies an object's runtime layout. A **holder** is the object on which a property lookup finds the requested name. A lookup can find an own property, reach a prototype, or finish without finding the name. A **feedback slot** aggregates observations during training. Different bytecode offsets can share a slot. A **megamorphic** CTK slot has stopped retaining a short list of receivers. The normal limit is four distinct receivers. A proxy can also cause the recorder to discard the list.

| Property and bytecode site | Training evidence | Executed helper | Calls | Inclusive instructions | Budget |
|---|---|---|---:|---:|---:|
| `ReactElement@0` and `retryNode@64` read `props.ref` | Megamorphic, absent only | `GetProperty` | 903,200 | 227,457,200 | 3.09% |
| `exports.createElement@11,22` read `config.key` | Megamorphic, own or absent | `GetProperty` | 283,000 | 70,026,000 | 0.95% |
| `renderElement@6,12` read `type.prototype` | One map, own | `LoadICMiss` | 240,400 | 130,778,864 | 1.78% |
| **Selected calls** | | | **1,426,600** | **428,262,064** | **5.82%** |

These figures are the work attributed to the selected call sites. A successful specialization still executes instructions. They give neither predicted savings nor a percentage of the elapsed gap to Node.

The [slot extract](../sources/slot-evidence.json) preserves the exact bytecode labels for the last two rows and `retryNode`. [048 feedback](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/feedback.json) covers both `ref` slots. The [dynamic call table](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/sites.tsv) keeps the original site even when inlined.

- **Missing in training.** The two `ref` slots each recorded 1,146 reads. In the measured batch, `ReactElement@0` accounts for 411,600 inlined and 40,000 standalone calls. `retryNode@64` adds 451,600. Both source expressions cost 113,728,600 instructions each. These are independent reads on potentially different objects at different times. Reusing one read's value at the other site would require an identity and effect proof we do not have.
- **Mixed results.** The expression `void 0 !== config.key && (key = "" + config.key)` reads the property once or twice. The two offsets share slot 1, which recorded 724 reads in total. Their measured call counts are 241,800 and 41,200. If the first lookup invokes a getter, the second may have a different value or throw. This is a useful control against overgeneralizing absence or eliminating observable reads.
- **Repeated reads with one training shape.** The expression `type.prototype && type.prototype.isReactComponent` reads `type.prototype` at offsets 6 and 12. Slot 0 recorded 604 reads of an own property on map `m46`. Each offset calls `LoadICMiss` 120,200 times. Why a reusable entry failed to serve these receivers is open. Check the actual function layout and descriptor, the entry that `UpdateLoadIC` can install, and invalidation before attempting read elimination.

The name `LoadICMiss` can be misleading. It checks additional entries before doing a full lookup. In [this run's edge table](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/edges.tsv), total calls into `LoadICMiss` equal 422,074. Its two outgoing edges to `UpdateLoadIC` and `GetProperty` also have 422,074 calls each. The control flow at `apps/js/runtime/ics.rtq:387–393` establishes that every invocation reached the full lookup. The costs of these nested calls are already included in the caller.

For V8, the [joined retryNode trace](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/retryNode.json) shows megamorphic feedback at 64, `JSLoadNamed` during typed lowering and a call in the last captured TurboFan graph. This evidence does not show V8 folding `props.ref` to a constant. We are testing a CTK opportunity independently of what V8 selected there.

## Where CTK already has the pieces

All paths in this table are relative to `apps/js` at the baseline revision.

| Location | Current responsibility and implication |
|---|---|
| `src/profile.ts:221–222,601–603,658–695,746–763,818` | Records the holder separately from the bounded receiver list. Holder observations can survive the loss of that list. |
| `src/whole.ts:285–308,332–369,1013` | `planOf` rejects megamorphic feedback for static specialization. `accessPlan` also rejects it for ordinary inline caching. The named load falls back to `GetProperty`. These are two different decisions. |
| `src/access.ts:38–102` | `wayOf` already groups several receiver shapes that share a field layout or absence result. The generated check validates the accepted maps before using the common result. |
| `src/whole.ts:2021–2038` and `src/ics.ts:130–155` | Lower normal and speculative loads. A constant handler checks the prototype epoch, a counter advanced by relevant changes to the marked prototype chain. |
| `runtime/ics.rtq:153–179,181–267,273–302,387–393,900–925` | `SetICEntry` replaces a matching map, first empty slot or last slot. `UpdateLoadIC` can install an absent constant after validating the lookup. `LoadICHit` checks it. A speculative miss must bail out before an observable getter runs. |
| `src/maps.ts:1–22,108–150` and `src/iteration.ts:1–44,212` | Track map and field facts across control flow. Iteration already uses shared effect predicates and relates a particular key to a snapshot and receiver. |
| `src/construction.ts:1–35,94–165` and `src/virtual.ts:1–22,66` | Recognize private definitions, reads, materialization and copies. Virtualization tracks per-field values where identity has not escaped and can reconstruct an object at bailout. |

## First experiment

**Supported input domain.** Start with fixed, non-index string property reads for which CTK recorded executed `get_named` operations, megamorphic feedback and exactly the holder set `["absent"]`. Keep special names such as `length` and `__proto__` on their existing paths. Exercise the current supported JS runtime and ordinary fast objects. Use the existing miss path whenever the live receiver or prototype chain fails to establish absence. Never use a particular React function name, property spelling or bundle offset as a compiler condition.

An inline cache is a small set of previously validated answers at one operation. Treating all megamorphic loads as generic is simple and avoids cache churn. The proposed trial asks whether predictable missing-property results justify using the existing cache for just this subset. Raising the global feedback limit would change unrelated programs and enlarge dispatch sequences. A new shared cache would add a replacement policy before we know whether reuse is sufficient.

```text
during named-load planning
    if the slot matches the experimental domain
        choose the existing constant-handler path with real cache storage
    otherwise
        keep the existing plan

during execution
    if the receiver map and prototype epoch match a learned absence
        return undefined
    otherwise
        take the existing miss continuation for this operation
```

Use the existing bounded cache capacity as the first comparison point. Its limit already governs ordinary polymorphic sites. No capacity optimum has been measured. Inspect the last-entry replacement behavior if maps cycle. In `whole.ts`, a site with zero entries owns no storage. Also check which handler kinds are admitted inline and which `ALL_LOAD_KINDS` can install on a miss. The existing generic and speculative continuations have different rules for calling JavaScript.

1. Reproduce with a small function reading one fixed name from five different ordinary layouts. Five is the first count above `MAX_POLYMORPHISM`. Establish that the receiver list disappeared and that the holder observations survived.
2. Train on absence. Execute with a present own value, an own value equal to `undefined`, a property added to a prototype after warmup, an inherited getter with a visible counter, and a throwing getter. Compare observable output and access order with Node. Keep dictionary and unsupported cases on the ordinary path. A getter must run exactly when JS evaluation calls for it.
3. Check the generated TJS at both `ref` sites. Verify that the two `config.key` reads retain their mixed-result behavior. Compare work in the callers, cache probes and full lookups, then the complete 048 workload using the same input and profile. Use the [048 reproduction procedure](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/design-doc/02-react-ssr-timing-and-native-costs-after-child-array-initialization.md#reproduction-and-evidence-checks) and `batch` for heavy commands. Keep only small evidence in the ticket.
4. Retain a local change only if semantics hold and the whole-program cost improves with the targeted path. If repeated failed probes erase the benefit, record that result and stop expanding this approach. A time claim requires its own scheduled measurement.

## What could be shared across the JS passes

The next question is whether one optimization can supply information another currently rediscovers. The existing JS-local IRs have different jobs. Keep their operations and start with a common interpretation of what each has proved.

```text
training observation ──► select a candidate
                               │
live map, descriptors,         ▼
prototype dependencies ─► validated fact about (object, key)
                               │
                   check intervening effects
                     ┌─────────┼────────────┐
                     ▼         ▼            ▼
                 named read   iteration   construction
                     └─────────┼────────────┘
                               ▼
                         ordinary TJS → Mid
```

A useful distinction is between **no own property**, **absent on the whole chain**, **a known field location** and **a known value**. Each requires different evidence. For example, a field overwrite can invalidate a known value while leaving its location unchanged. A prototype change can invalidate an absence proof while leaving the receiver map unchanged. A user callback can change several objects through aliases. Keep facts across a join only when justified on every incoming path. A generic miss that runs JavaScript and returns to optimized code can invalidate facts. A terminal bailout has no such returning edge.

Consider `props = {}` followed by an enumeration of `config`, filtered assignments to `props` and a read of `props.ref`. A validated enumeration could establish that no copied key was `ref`. Proving that the destination still lacks an own `ref` also requires accounting for every other write, alias and setter. Proving that reading it returns `undefined` additionally requires checking the destination's prototype chain. An own property whose value is `undefined` must remain distinguishable for ownership checks. A snapshot of source keys alone proves none of these destination conditions.

Prefer extending `maps.ts` and the existing JS access plans once two concrete consumers need a fact. Iteration and construction are the first pair to evaluate. A new whole-program object IR would duplicate control flow, effects and recovery state already in TJS. Putting descriptor and prototype semantics in Mid would couple unrelated frontends to JavaScript. Revisit shared toolkit infrastructure only if a second use needs the same language-independent operation.

## Later

The following numbers are tentative sequencing labels. Only 050 has been opened.

- **051** — Implement the selected named-load policy if the small experiment supports it.
- **052** — Test passing a validated key or absence fact from iteration to construction and a later read.
- **053** — Revisit escape and materialization in `virtual.ts` once the construction facts survive the relevant effects.
- **054** — Investigate the integer loop bound in `flushSubtree`. Its back edge is integer, but [the header](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/loop.tsv) still contains conversions. The 7.26% self share covers the whole function.
- **Type propagation** — Study repeated type tests and strict comparisons separately. `TypeofKind` and `GenericStrictEqual` account for 4.56% of [self instructions](../../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/self.tsv) together. That total includes useful work.
