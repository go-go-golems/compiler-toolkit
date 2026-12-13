---
Title: Guarding a string switch without replaying JavaScript effects
Ticket: CTK-JS-040
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/ssr-dispatch.ts
      Note: Implementation under review
ExternalSources: []
Summary: "A local canonical guard removed 208,764 generic comparisons on six renders. Timed React SSR improved 5.21% incrementally and 21.44% versus ordinary PGO with the selected SSR passes."
LastUpdated: 2026-12-12T15:58:32.739411122-05:00
WhatFor: "Implementation decisions, worked examples and validation for CTK-JS-040."
WhenToUse: "Before extending this compiler transformation or interpreting its measurements."
---

# Guarding a string switch without replaying JavaScript effects

The production React server renderer compares an HTML tag with a series of string literals. In six renders, one chain of 21 tests executed 208,764 general JavaScript equality calls in the previous optimized build. The new build executes zero at those sites on the same input. It still has all 21 calls available when the input needs a content comparison.

The new guard reduced adjusted execution time by **5.21%** in a 200-render comparison on the timing host. In a second experiment the full selected set of SSR optimizations reduced time by **21.44%** relative to the current compiler's ordinary profile-guided build. The first percentage is an increment on top of earlier work. The second includes that increment and the earlier selected passes. Adding them would count the same work twice.

The change is an opt-in compiler transformation. The benchmark still runs more than three and a half times as long as Node. This report separates what happened in the generated code from the compiler engineering that made it possible to check the result.

## 1. The execution problem

The workload in `tools/bench-js/programs/react-ssr.driver.js` builds and renders a product list. A renderer must decide what to output when an element's children are complete. Some tags require special treatment. In this bundle, `renderElement#2ad511063387` contains a switch whose comparisons occupy bytecode offsets 1231 through 1374. A common path reaches the last comparison.

Strict equality of strings compares their contents. The runtime can sometimes answer it with a comparison of two tagged values. An **internalized string** has a canonical representative for its contents. If both operands are canonical in the same runtime, equal contents imply identical representatives. The program's literal table in `apps/js/src/image.ts` supplies internalized strings. The subject may instead be an equal string constructed dynamically.

```js
const part = "di"
const tag = part + "v"
console.log(tag === "div")
```

This expression must print true regardless of whether concatenation returned the literal object. A guard that established only “this is a string” would be inadequate. Conversely, a failed canonicalization check is a perfectly ordinary JavaScript input, including the case of a number that will compare unequal. The implementation keeps the full general comparisons for these inputs.

The earlier CTK-JS-035 study captured two TurboFan compilations. After load elimination all 21 comparisons in the second compilation shared a single checked input, node 1003. The earlier compilation used node 962. The observed eager deoptimization at offset 1386 involved feedback for a subsequent named property read. The trace did not identify a string comparison failure as the cause. Those observations motivate sharing the subject check. The current implementation does not need to reproduce V8's recovery mechanism.

## 2. Locate the decision before choosing an IR

Compiler Toolkit translates JavaScript bytecode into a graph and then into TJS, its typed JavaScript intermediate representation. At this stage the compiler can still see the strict-equality operator, the string literals, the common subject and the original destinations. Mid subsequently represents the lower-level operations and calls used to implement those choices. The native backend selects instructions from that representation.

The existing profile-driven optimization in `apps/js/src/whole.ts` can insert `check_internalized_string` with a bailout state and reuse the checked value when its definition dominates another comparison. Dominance means that all paths to the use have already passed through that definition. A bailout resumes in general code at a recorded program point. The state contains the live values needed to continue there.

`apps/js/src/narrow.ts` and `whole.ts` exclude functions with exception handlers from important speculative paths. The earlier trace records 55 `catch_branch` terminators in the renderer. This is a structural count, not a count of actual exceptions. A guard that splits a block can disconnect an exception handler if it leaves a throwing operation behind. The exclusion has a correctness purpose.

The consequence in this example is that no initial canonical check exists for the reuse optimization to find. The existing balanced tree transformation in `apps/js/src/ssr-dispatch.ts` starts from an already checked subject. It cannot turn general calls into an identity comparison by itself.

The first experiment therefore begins at TJS. The supported domain consists of a chain of strict comparisons on one previously evaluated tagged value, distinct string constants, private intermediate comparisons and simple case exits with no edge arguments. The containing function has a handler. The renderer name, offsets and feedback slot are used only to measure the example. They never select an optimization in production code.

### The actual head contains prior effects

`scripts/01-shape.ts` captures the pinned six-render bundle and inspects the current TJS. The first branch is in block `b1205`, which has two incoming predecessors. The important distinction is between entering this block normally and entering the middle of the comparison chain.

```text
b1205
    store formatContext                  @1207
    store keyPath                        @1213
    %956 = load chunks                   @1217
    %957 = load resumableState           @1223
    %958 = string_constant "title"       @1229
    %959 = generic_compare strict_eq %a3, %958
    br %959, b1381(), b1239()
b1239
    %960 = string_constant "style"
    %961 = generic_compare strict_eq %a3, %960
    br %961, b1381(), b1246()
```

The compare at 1231 has one use. The successor at 1239 has one predecessor. Both tests use `%a3`. There are no arguments on either case exit. The final comparison at 1374 tests `"head"` and its miss goes to `b1379`. The full inspected values and locations are in `sources/shape.txt`.

The stores and reads must happen before either implementation of the switch. Retrying the head from the start could repeat property setters or getters. Hoisting the guard to function entry would change which path evaluates them. Splitting immediately before the first comparison preserves both incoming paths and all preceding effects.

## 3. Guard once and retain the original chain

The new `strings` policy in `WholeOptions.ssrExperiments` selects `guardLiteralChains` after the normal speculative passes and before lowering to Mid. It operates on the TJS graph. A shared matcher also serves the earlier `dispatch` policy. The latter continues to select balanced trees for subjects already proved canonical by a bailout check. The new fast chain stays in source order, keeping the experiment focused on representation and recovery.

```mermaid
flowchart TD
  P["Earlier stores and loads, executed once"] --> S{"Immediate small integer?"}
  S -->|yes| O["Original generic comparisons"]
  S -->|no| M{"Map is internalized one-byte or two-byte string?"}
  M -->|no| O
  M -->|yes| F["Identity comparisons on the original subject"]
  O --> E["Original first matching exit or default"]
  F --> E
```

The TJS terminator `branch_internalized` has an already evaluated operand and two ordinary successors. It needs neither a frame state nor an exception handler to recover from a miss. An immediate small integer has no heap object header, so lowering tests its tag before dereferencing the object. For a heap object, the map is its runtime layout descriptor. The shared predicate compares it with the two canonical string layouts. Passing that test makes the original tagged subject suitable for identity comparison.

```text
find a strict literal chain and validate its exits
create the fallback block
move the original first test and its terminator into that block
leave every operation before the test at its original point
branch on the subject's canonical representation
    on failure execute the original fallback
    on success compare identities in original order
        on the first hit take that arm's original exit
        otherwise take the original default
```

The minimum of two comparisons follows from the purpose of sharing a check. A single operation provides no second use. This is not a general profitability model. A compiler choosing among longer chains should eventually consider execution frequency and duplicate code size.

Three checks prevent common implementation errors.

- **Private uses and control flow.** Later arms must have the expected literal, comparison and branch shape. An extra side effect or entry point must retain its original execution. The matcher never jumps over an arbitrary case expression.
- **Availability of values.** The fast blocks make their own literal operands. A value defined inside an old comparison block would be unavailable on the fast path bypassing it. Both paths use the original subject.
- **Origin and lifetime.** Each fast test records the original comparison as its origin and retains its source position. A set of covered tests prevents a second rewrite of a suffix or the content fallback during the pass.

CTK-048 also supports the form where a protected comparison has a `catch_branch` before its boolean branch. The matcher accepts only a private normal continuation consisting of the branch itself, and rejects earlier effects in the protected prefix. Moving the actual terminator with the comparison keeps its handler arguments. The renderer chain measured here uses the ordinary form. The separate CTK-048 report gives the proof and the throwing getter tests.

## 4. Which changes are shared?

The four implementation tickets have different products. Only one new selected chain appeared in this renderer. It is important to distinguish code executing during compilation from code executing in the resulting binary.

| Ticket | Implementation | What the benchmark exercises |
|---|---|---|
| CTK-JS-040, `95fa49b` | Local canonical guard and original fallback, plus measurement support | One newly selected chain in the timed guarded build |
| CTK-048, `b59c9c7` | Protected normal successor recognition and preserved handler | A separate native test covers the protected shape. The measured head uses an ordinary branch |
| CTK-049, `0b9cfe0` | Shared keyed-miss state and heap precondition for returning calls | The previous and guarded combined policies select the same 14 indexed sites |
| CTK-047, `bd5f61c` | Private Mid projection and standard-operation checks | Both timed SSR variants use the separate enumeration IR. The private module path has its own tests |

The timing comparison holds the compiler revision fixed. It cannot attribute an independent performance change to each of these commits. In particular, the common Mid work does not explain the difference between the two timed builds with the same enumeration policy.

The guarded build can be requested through the existing compiler API.

```ts
const result = compileWhole(module, {
  profile,
  ssrEnumeration: 'separate',
  ssrExperiments: ['indexed', 'dispatch', 'output', 'scan', 'strings'],
})
```

This configuration includes the previously measured enumeration helper, indexed reads, balanced dispatch for already checked strings, output append and character scanning. It excludes the earlier `props` experiment, which regressed on this workload, and avoids selecting several interchangeable enumeration representations at once. The default compiler does not enable this set of application experiments.

## 5. Verify the behavior before measuring it

The differential in `apps/js/test/guarded-strings.test.ts` compiles a small source program, checks TJS structure and compares the whole native result against execution by Node. It includes early and late literal matches, a two-byte literal, an equal string assembled from parts, null, an immediate number, unknown text, an effectful case expression and throwing getters. A second chain places the comparisons inside a protected region. The fixture also checks a cleanup that throws and reads of live state in a handler.

A comparison of output alone would allow an accidentally disabled optimization to pass. The test therefore requires the expected number of guards, three identity tests and three retained content comparisons in the ordinary fixture. It also checks that the effectful case has no selected guard. The protected case verifies the actual fallback terminator and continuation. Both components passed with toolkit checking enabled, separately and then in one consolidated program.

The new tests for CTK-049 use four controlled joins. Two permit a redundant load to disappear and two retain it. The native alias and append fixture verifies content and side-effect counts. CTK-047 checks that an unconsumed instruction is rejected by both standard consumers and a projected program round-trips to 42. The focused native selector test covers assembly selection for x64 and AArch64. TypeScript checks passed in the JS and Mid workspaces. There was no full conformance suite or integration verdict.

## 6. Count the actual machine calls

The measurement script uses the call-site attribution support developed for trace-repl. It captures the six-render program, loads its matching training profile, calls `compileWhole`, applies `optimizeMid` and uses `nativeCalls` in `apps/js/src/native-costs.ts`. The collector asks the x64 backend for labels at call instructions. After linking, `nm` supplies the label addresses. Callgrind records instruction positions, dynamic call counts and the instructions charged below each call.

`siteOfValue` in `apps/js/src/stages.ts` follows compiler origins to the corresponding source location. The script filters on caller `renderElement#direct`, target `GenericStrictEqual` and the 21 bytecode offsets identified in TJS. It checks that every offset has a machine site. A zero count thus means a retained fallback had no executions in this input. It does not mean the measurement lost the call instructions.

| Six-render measure | Previous combined policy | With the string guard |
|---|---:|---:|
| Original comparison sites found in the binary | 21 | 21 |
| Executions of the general helper at these sites | 208,764 | 0 |
| Inclusive instructions charged under these calls | 19,327,656 | 0 |
| Whole-process Callgrind instructions | 377,308,463 | 357,125,974 |
| Labelled shared object, bytes | 3,621,496 | 3,625,592 |
| Node and CTK output | `51078 891038458` | `51078 891038458` |

The difference is **20,182,489 instructions**, or **5.35%**. The first old site ran 9,942 times and the last ran 9,930 times. The first test's count is a useful denominator for this input. Approximately 21 comparisons ran per entry. The same case order is still present in the generated fast chain, with inexpensive identity tests.

The process difference exceeds the inclusive helper count by 854,833 instructions. The process measure includes caller work, the new guards, layout changes and unrelated execution. Inclusive call costs omit work before and after a call and can overlap for nested calls. Assigning that residual to one optimization would require separate evidence. The two labelled binaries grew by 4,096 bytes in this comparison. The uninstrumented pair grew by the same number of file bytes. A file-size increment includes alignment and is not the exact size of the added machine instructions.

## 7. Timing against Node

I ran two dedicated requests on `uu`, an AMD Ryzen 9 3950X, under the repository timing scheduler. Both used CPU 15 and Node 22.23.5 with V8 12.4.254.21. Each request used three rounds, 200 renders per measured process, seed 12345, and a separate profile training workload of two renders of 50 rows each with seed 54321. The driver in `tools/bench-js/js.ts` defines these parameters. All six workload cells across both comparisons returned `51078 891038458`. Startup cells passed as well.

The benchmark reports two quantities. **Wall time** is the median lifetime of the process, including startup. **Adjusted runtime** uses the median of Node's internally measured run time minus the corresponding startup-program median. For a native build it subtracts the native startup-program wall median from its wall median. `tools/bench-js/render.ts` defines these conventions. This approximates the execution component for this workload. It still includes warm-up and setup performed during the run. Neither measure adds CTK's ahead-of-time compilation to each render.

### The incremental experiment

Request `r4708` ran tree `39962a80be4edc0a`. Both CTK variants used the previous combined policies. Only the second requested `strings`.

| Build | Median wall ms | Adjusted ms | Adjusted ms per render | Relative to Node |
|---|---:|---:|---:|---:|
| Node | 345.186 | 310.417 | 1.552 | 1.00× |
| Previous combined | 1,160.203 | 1,157.285 | 5.786 | 3.73× |
| Combined with guarded strings | 1,099.847 | 1,096.945 | 5.485 | 3.53× |

The native time saved is 60.340 ms over 200 renders, about 0.302 ms per render. Dividing by 1,157.285 gives the **5.21%** reduction. The two native workload wall ranges were 1,157.82–1,160.50 ms and 1,098.50–1,104.85 ms. The startup cells were noisy in relative terms, but their medians were about 2.9 ms each. The wall-time change is visible before adjustment as well.

### The cumulative opt-in experiment

Request `r4711` ran tree `c30cdf322f21ee23`. The control was `ours-pgo`, the current profile-guided compiler without the optional SSR policies. It includes earlier improvements already present in the normal compiler. The comparison build enabled the complete selected set shown in Section 4.

| Build | Median wall ms | Adjusted ms | Adjusted ms per render | Relative to Node |
|---|---:|---:|---:|---:|
| Node | 344.621 | 310.729 | 1.554 | 1.00× |
| Ordinary CTK PGO | 1,436.999 | 1,434.020 | 7.170 | 4.62× |
| Selected SSR passes including guarded strings | 1,129.436 | 1,126.514 | 5.633 | 3.63× |

The combined reduction is 307.506 ms, or **21.44%** of the profile-guided control. The guarded configuration ran 2.70% longer here than in the first request. Each table therefore keeps its own Node and CTK controls. Three rounds demonstrate the observed difference in these runs. They cannot establish a stable percentage across workloads, machines or later compiler versions.

For historical perspective, the adjusted CTK measurements after CTK-JS-023, CTK-JS-027 and CTK-JS-029 were about 2,009, 1,637 and 1,423 ms respectively. Those records are under the corresponding tickets' `sources/timing` directories. They include compiler changes that both of today's builds inherit. A comparison across those historical runs is useful for describing progress but cannot cleanly attribute an effect to a single change.

### Compile time, size and memory

The scheduler builds binaries before reserving the execution interval. The following compilation observations are individual measurements. The guarded configuration went in opposite directions against its two controls. There is insufficient evidence for a compilation speedup.

| Request | CTK configuration | Recorded compile seconds | Register allocation seconds | Shared object bytes |
|---|---|---:|---:|---:|
| r4708 | Previous combined | 35.312 | 14.690 | 2,897,200 |
| r4708 | Guarded | 33.240 | 12.823 | 2,901,296 |
| r4711 | Ordinary PGO | 33.145 | 12.871 | 2,896,904 |
| r4711 | Guarded | 35.227 | 15.165 | 2,901,296 |

The scheduler sampled peak summed resident memory across each job's process tree. Build jobs reached approximately 5.84 and 6.02 GiB. Execution jobs reached approximately 280 and 274 MiB. A job includes multiple configurations and the harness. These values cannot be used as separate Node and CTK memory measurements. `sources/timing/memory.tsv` records the job IDs and sample counts.

## 8. Reproduction and review

The measurements are in `ttmp/2026/12/12/CTK-JS-040--exception-aware-specialization-in-tjs`. The source probe and Callgrind driver use the earlier worktree's pinned JS-023 bundle and matching training profile. The scheduler requests build their own profile for the timed workload. The timing patch adds isolated names and distinct output paths to the benchmark harness only for the duration of a request. It is reversed on exit. The compiler options themselves are present in the application code.

```sh
J=ttmp/2026/12/12/CTK-JS-040--exception-aware-specialization-in-tjs
batch bash "$J/scripts/01-shape.sh"
batch bash "$J/scripts/02-test.sh" apps/js/test/guarded-strings.test.ts
batch bash "$J/scripts/03-count.sh" combined
batch bash "$J/scripts/03-count.sh" guarded
batch bash "$J/scripts/04-timing.sh" js040-guarded-ssr
batch bash "$J/scripts/04-timing.sh" js040-ssr-stack ours-pgo
```

For a new timing request use a fresh label. Read the saved measurements first. `sources/combined.json` and `sources/guarded.json` contain site, program counter, dynamic calls and inclusive instructions. The two JSON files in `sources/timing` contain the individual samples. The CSV files contain wall times. The Markdown reports include adjusted times and stage costs. The state files record CPU occupancy and clocks.

The implementation starts at `guardLiteralChains` and `normalTest` in `apps/js/src/ssr-dispatch.ts`. Follow `branch_internalized` through `apps/js/src/tjs.ts` to `lowerWholeBody` in `apps/js/src/whole.ts`. Compare the shared map predicate with the existing bailout form. The test checks that both routes preserve the old general comparisons. The separate reports for CTK-047, CTK-048 and CTK-049 describe their contracts and independent cases.

## Later

- Inspect the remaining dynamic costs on the guarded build before selecting another target. The old switch budget is already consumed on this input.
- Measure a separate decision-tree experiment only if the remaining identity tests are themselves costly.
- Keep an application-specific optimization opt-in until other programs establish its profitability and the relevant integration checks have run.
