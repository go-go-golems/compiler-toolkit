---
Title: Implementation and measurements of the property iteration passes
Ticket: CTK-JS-042
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/ics.rtq
      Note: Inherited load cache policy
    - Path: repo://apps/js/runtime/keys.rtq
      Note: Map snapshots and array fallback
    - Path: repo://apps/js/runtime/ssr-indexed.rtq
      Note: Stable layout guard
    - Path: repo://apps/js/src/iteration.ts
      Note: Region graph and projection
    - Path: repo://apps/js/src/whole.ts
      Note: Opt-in selection and continuation lowering
    - Path: repo://ttmp/2026/12/12/CTK-JS-042--property-iteration-and-inline-caches-for-react-ssr/sources/stable.json
      Note: Combined six-render capture
    - Path: repo://ttmp/2026/12/12/CTK-JS-042--property-iteration-and-inline-caches-for-react-ssr/sources/unshared.json
      Note: Isolated guard sharing comparison
ExternalSources: []
Summary: Production cache change, five iteration optimizations and one-at-a-time React SSR instruction measurements.
LastUpdated: 2026-12-12T18:55:36.716316515-05:00
WhatFor: Review the implementation, reproduce the measurements and separate default behavior from opt-in selection.
WhenToUse: When building, profiling or reviewing CTK-JS-042.
---

# Implementation and measurements of the property iteration passes

## Result

The six-render React SSR workload ran **48,406,969 fewer native instructions**, a reduction of **14.99%**. CTK printed `51078 891038458` in every measured build. The driver compared the full standard output with Node and checked the pinned expectation. Of the changes in this ticket, only the inherited method cache change is enabled in ordinary builds. Of the total decrease, 19,840,597 instructions came from the cache change and 28,566,372 from the subsequent changes to the selected iteration path.

This is one Callgrind instruction count per variant on Linux x86-64. The earlier CTK-JS-041 comparison of 979.089 ms against 311.094 ms in Node was for 200 renders on the prior guarded build. We did not submit a timing or gate request. There is no new elapsed-time ratio against Node, and the instruction percentages do not convert directly to a time ratio.

## What to build

The new option for the iteration work is `ssrExperiments: ['iteration']`. The measured workload uses the following whole-program policy.

```ts
const p = compileWhole(module, {
  profile,
  ssrExperiments: [
    'iteration', 'dispatch', 'output', 'scan', 'strings'
  ]
});
optimizeMid(p.ir);
```

`ssrEnumeration` and the `indexed` selector have been removed. The old TJS, intrinsic, extended Mid and separate enumeration experiments are no longer alternative entry points. The JS frontend no longer supplies a custom Mid module to `RuntimeModule`. The shared Mid and backend packages did not change during this ticket. Existing callers of the old experiments must update their policy. The new path is selected by operations and value identity, with no check for React function names.

The selector recorded 34 regions with at least one change. The earlier selector reported 14 indexed reads. Those counts have different units. One list can have several reads, one read and no ownership call, or no reads at all. The fact that the graph selected a region says nothing about how often the code ran.

## Evidence by revision

Every row except the reference adds a change to the preceding row. Counts are whole-process instructions. The last two columns are the reduction from the preceding row and the reduction relative to the original build. Each label links to the native record.

| Build | Revision | Instructions | Fewer | Total drop |
|---|---|---:|---:|---:|
| [Original](../sources/loads.json) | `3e47050` | 322,947,891 | — | — |
| [Cache](../sources/cache.json) | `c50428d` | 303,107,294 | 19,840,597 | 6.14% |
| [One graph](../sources/region.json) | `dede324` | 303,107,294 | 0 | 6.14% |
| [Ownership](../sources/ownership.json) | `3f63208` | 298,240,600 | 4,866,694 | 7.65% |
| [Positions](../sources/positions.json) | `a5c4646` | 289,469,858 | 8,770,742 | 10.37% |
| [Snapshots](../sources/snapshot.json) | `a5966c4` | 277,719,188 | 11,750,670 | 14.01% |
| [Shared checks](../sources/shared.json) | `d35f7ab` | 275,305,212 | 2,413,976 | 14.75% |
| [Stable layout](../sources/stable.json) | `4c5da8d` | 274,540,922 | 764,290 | 14.99% |

Revisions identify the commits containing the corresponding changes and records. Profiling took place during development. The final revision also includes a separation of graph extraction from projection, variable naming changes, restoration of the ordinary class initializer and an additional differential case after its profile. The tests and type check include those changes. The captures supply a binary digest for each measured artifact.

The graph migration kept the same number of instructions. Its contribution is a single representation for decisions which would otherwise require several selectors to agree about the identity and lifetime of a key. Eliminating the allocation had the largest effect among the iteration changes. The final stable-layout rule had the smallest. Its guarded build used 120 additional bytes and removed 764,290 instructions. We retained it because it uses an existing map and one comparison without predicting a particular profiled layout.

### Separating guard reuse from changes in lowering

The shared-check row also changed how fields are lowered. To determine whether sharing itself mattered, [08-unshared.sh](../scripts/08-unshared.sh) ran a ticket-local copy of the final compiler with only the return from `availableField` replaced by an unavailable proof. Both arms retained the same direct `LoadField` lowering and stable-map selection. [That build](../sources/unshared.json) executed 276,513,764 instructions. **Reuse alone saved 1,972,842 instructions** on this configuration. At the two principal reads the unshared variant issued 13,542 and 10,824 extra checks of the descriptor. The difference overlaps the main table and should not be added to it.

A second interaction explains the position result. Before position forwarding, `pushStartGenericElement@66` still reached `JSGetKeyed` 13,542 times. After forwarding, its data-only helper handled 13,542 entries. At the earlier ownership site, offset 56, 4,812 calls to `CallFunction` disappeared because the read no longer forced later iterations onto the generic path. The position row therefore includes downstream changes to control flow. In the final build `exports.createElement@64` still has 2,400 ordinary calls and @107 still has 1,200 generic reads.

### Memory and size

The native object instrumented with call-site symbols grew from 3,626,456 bytes for the cache build to 3,636,584 bytes for the combined build. Those objects include profiling labels. They should not be compared to the unlabelled production object from CTK-JS-041. The compiler driver's high-water resident set was 3,935.8 MiB and 4,142.8 MiB respectively, with intermediate builds ranging from 3,638.3 to 4,170.0 MiB. This is `process.resourceUsage().maxRSS` for the parent Node process including IR, the cloned module, native attribution and parsing. It excludes child processes. A single sample per revision does not establish a compiler memory trend. Compilation time and standalone renderer memory were not measured.

## How one iteration executes

Follow the operations in [the extracted TJS](../sources/tjs.txt) for `pushStartGenericElement`. In this graph values such as `%30` name individual definitions. They distinguish a particular list from other lists, even if both use the same variable name.

```text
@28  %30 = enumeration of boxed props
@30        length of %30
@40  %43 = next(boxed props, position, %30)
@51  %46 = read the method from %45
@56        check %46, %45, props, %43, position, %30
                |
           details or hole
                |
         true or original invocation
                |
@66      live field read or original bailout
```

1. The image builder assigns one unique marked dictionary map to the interned `hasOwnProperty` function. An own miss on this exact map may continue to a prototype holder. The existing epoch protects against shadowing. The handler reads the live value from the holder. The initial 35,216 miss entries for loads named `call` became 11 in the production cache build and 9 in the combined build. All other dictionary receivers keep their original policy. See `apps/js/src/builtins.ts:582–586` and `apps/js/runtime/ics.rtq:204`.
2. `snapshotUsers` follows block arguments and bailout state into resume parameters. Opaque escapes, including a call into another loop version, retain an array. For a private snapshot, the runtime checks the parent, receiver storage and descriptor sequence. Dense enumerable string data fields can use the original tagged map. An array remains the fallback. The bound comes from the original sequence. A deletion can expose an inherited name, so a changed receiver still uses the shared presence test. See `apps/js/src/iteration.ts:53` and `apps/js/runtime/keys.rtq:200,284–310`.
3. The graph binds the receiver, method load, arguments and the actual next key. The TJS `iteration_guard` compares the two builtin identities at the original call. The lookup at @51 still runs. If the receiver map equals the original dense snapshot and the key was not skipped, the descriptor at this position supplies current field details. Otherwise the checked hint verifies bounds, key identity and field kind. A changed representation can retain the map, so the runtime reloads the details. See `apps/js/runtime/ssr-indexed.rtq:1–30`.
4. The guard returns a tagged small integer containing those details or the internal hole sentinel. `guarded_own_call` returns true only for a successful guard. On the slow arm it invokes the already evaluated method with exactly the two original JavaScript arguments and the existing exception handler. An arbitrary method returning true leaves the proof invalid. The boolean and the descriptor are separate values.
5. `availableField` reuses the proof only for the same receiver and key across safe single-predecessor paths. It stops at a join, an implicit resume, an intervening mutation or an unknown call. `preservesFieldLayout` reuses the frontend's existing effect classification. On a valid proof, `LoadField` reads the value at the original read. A missing proof can cause a fresh position check or a miss. A terminating miss transfers to the exact saved state. A returning miss performs the ordinary keyed lookup. See `apps/js/src/maps.ts:127`, `apps/js/src/iteration.ts:75,145–225` and `apps/js/src/whole.ts:1792–1822,2056–2074`.

### Decisions that changed during implementation

The design proposed a predicted stable layout when feedback justified it. The profile has four receiver shapes at one read with counts 538, 300, 300 and 4. The other read is megamorphic. Selecting only the most common shape would miss more than half the first site's training observations. Instead, the current dense map already certifies the actual layout in the current execution. This allows the stable rule to specialize each iteration locally without another map cell. A different layout immediately uses the checked descriptor path.

Guard sharing deliberately stops at control-flow joins. A general dataflow analysis would be more complicated and the observed hot reads already share the proof along single-entry paths. Likewise, filtered key lists stay arrays. No index table, second compiler, compatibility selector or profile format was needed.

## Reproduction and limits

The commands below use the repository root. The six-render script expects the same pinned input, expected output, Node binary and training profile as the original guide. The existing evidence can be read directly. Rerunning a command writes its named record, so use a fresh label when comparing a new build.

```bash
T=$(echo ttmp/2026/12/12/CTK-JS-042--*)
batch bash "$T/scripts/07-iteration.sh" review
batch bash "$T/scripts/08-unshared.sh"
```

Use [07-iteration.ts](../scripts/07-iteration.ts) with the compiler and selector names at the corresponding revision for earlier rows. The original reference and isolated cache experiment used the drivers at `1335f57`, which still had the original options. [06-shapes.ts](../scripts/06-shapes.ts) inspects the compiler before selection. The older guide and its original evidence remain historical records.

Scoped validation consisted of the JS TypeScript project check, the graph and effect cases under toolkit checks, and the two focused test files run serially through `batch`. The latter passed 13 tests with zero failures. The mutation fixture uses the existing `HOT` threshold to ensure that training actually emits the terminal load. Native results agree with Node for method replacement, deletion, reconfiguration, throwing getters, changing a number to a string, inserting a key, and skipping or revealing a name. The tests also cover an escaping list, an intervening call and a replacement method returning true after deleting the field.

## Review against published main

The fetched remote tip was `3d99208`, which was also the merge base of the work branch. The compiler diff at `4c5da8d` covers 45 non-ticket paths, including 34 under `apps/js`, six under `packages/backend` and five under `packages/mid`. The 11 shared-package changes predate CTK-JS-042. There are no main-only commits in this comparison.

I recommend opening review soon and separating the accumulated changes by responsibility. This is a proposed partition of the final diff. The original commits include experiments later removed, so taking the chronological range ending at each ticket would expose obsolete interfaces.

1. Review native cost attribution and trace-repl integration together, including the x64 call-site metadata and its tests.
2. Review the shared Mid construction, verification and backend selection changes with their own tests. Check the overlap with the first set in x64 selection.
3. Review JS runtime correctness and optimizations against the preceding changes. Keep default cache and enumeration correctness changes clearly distinguished from optional SSR passes. The chronological diary identifies the individual commits within this set.

The branch has not been pushed or rewritten. No pull request was submitted.

### Later

- Ask the coordinator for the standard scheduled 200-render comparison with Node before claiming elapsed-time gains.
- Run the appropriate cross-target gate for each review branch before landing the code.
- Revisit forwarded generic keys only if the remaining `createElement` calls account for enough measured work.
