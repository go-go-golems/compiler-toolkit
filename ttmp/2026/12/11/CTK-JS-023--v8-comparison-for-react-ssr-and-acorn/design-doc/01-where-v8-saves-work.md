---
Title: Where V8 saves work
Ticket: CTK-JS-023
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://tools/bench-js/js.ts
      Note: Training and timed inputs
    - Path: repo://ttmp/2026/12/11/CTK-JS-023--v8-comparison-for-react-ssr-and-acorn/scripts/07-cost.py
      Note: Native self and edge costs
    - Path: repo://ttmp/2026/12/11/CTK-JS-023--v8-comparison-for-react-ssr-and-acorn/scripts/08-sites.js
      Note: Bytecode joins
ExternalSources: []
Summary: "Native GC, repeated map validation and React enumeration dominate the opportunities. Includes per-function costs and V8 joins."
LastUpdated: 2026-12-11T22:40:15.623210477-05:00
WhatFor: ""
WhenToUse: ""
---

# Where V8 saves work

**Follow-up on current main.** The counts and ranking below describe 08bafb2a. CTK-JS-024 and 025 changed collection and regex allocation. [Report 02](02-why-acorns-map-checks-fail.md) gives fresh baselines and resolves candidate 2. The parser prototype was in dictionary mode. Its methods matched training, but validation rejected them.

CTK-JS-018 measured profiled native React at **7.2236× Node time** (2.805 s for 200 renders) and Acorn at **6.1745×** (3.103 s for eight parses) on uu. See `CTK-JS-018--*/sources/integration/timing/js018i-after-p.csv:39,9`. Start by measuring repeated image-slot scans in the collector. For Acorn, two parser functions alone spend 1,539 M instructions validating maps. For React, enumeration and comparison are stronger targets than flattening. All instruction figures below are for the counted processes, in millions of x86-64 Callgrind Ir. They include startup and the final checksum. Node percentages are samples of elapsed execution from separate runs. Subtracting a tick percentage from an instruction percentage would not measure a speedup.

## React SSR

The native count covers six renders of the same 200-row page, including one final HTML hash. It totals **1,001.89 M**. The Node profile covers 200 renders and 992 ticks, 212 unaccounted. The shorter native run gives the hash more weight. Rows are selected self costs unless marked inclusive. They overlap where indicated.

| Work | Native PGO | Node 22.23.5 |
|---|---|---|
| Rendering and dispatch | `flushSubtree` 15.81 M, `retryNode` 13.93 M, `renderElement` 13.81 M, `createElement` 11.15 M. The 247,444 calls into `CallFunction` cost 7.67 M self. | `pushStartInstance` 5.1%, `retryNode` and `renderElement` 4.0% each, `renderNode` 3.7%, `flushSubtree` 2.9%. |
| Collection and allocation | 14 collections cost 314.07 M inclusive. Image slot visits alone cost 187.12 M. The collector's fill edge costs 58.72 M. Three allocation helpers cost 41.45 M self. | GC 8.4%. The trace records 41 scavenges. |
| Property enumeration and array growth | Enumeration helpers cost 77.11 M. Element add, store and growth cost another 74.35 M across all callers. `pushStartGenericElement` calls `ForInEnumerate` 8,730 times and `JSGetKeyed` 13,542 times. | `ForInEnumerate` and `ArrayPrototypePush` each 0.7%. Megamorphic LoadIC and KeyedStoreIC each 2.4%. Inlined work stays with the caller. |
| Comparisons and strings | `GenericStrictEqual` 68.40 M, `StringEqual` 36.63 M across all callers. `StringAdd` 0.82 M and `Flatten` 1.49 M. `RegExpMatchAt` 17.06 M. | `StrictEqual_Baseline` 0.9%, `StringAdd_CheckNone` 2.2%, `RegExpPrototypeExec` 2.4%. |

Evidence in `sources/react-ssr.self.tsv:2–40,67,88`, `react-ssr.edges.tsv:29–53,63–103,135`, `react-ssr.summary.txt` (exact helper groups) and `react-ssr200.prof.txt:11–35,111`. Inclusive edges contain descendants, including collections during allocation. Recursive edge totals can exceed the process total.

Training saw 306 monomorphic, five polymorphic and three megamorphic named load slots. Calls split 260/1/1. The single polymorphic keyed load in `pushStartGenericElement` accounts for all 1,142 polymorphic keyed reads. At bytecode 66 the two tjs keyed loads cover speculative and fallback code. The one-render counter records **1,455 exits**, equal to the number of enumerations per render. Later calls in that invocation can therefore pay generic dispatch. There are 40,996 calls from this function to `CallFunction` in six renders. The count does not identify which calls followed an exit. See `react-ssr.training.tsv:30–36,123–125`, `pushStartGenericElement.json:1` and `react-ssr.bail.txt:5–13`.

At `Row#3674dcdebd85@88`, the URL expression in `tools/bench-js/programs/react-ssr.driver.js:11–14` reaches a string add with a numeric id. The joined graph shows `NumberToString` and `StringConcat` in TurboFan. Our `string_add` exits **200 times**. All 12 V8 named loads and ten calls in Row have monomorphic feedback. The selected sites retain five TurboFan map checks versus eleven tjs checks. These are static counts across different representations, including our cold code. The finding supports handling mixed addition before optimizing flattening. Even removing all self work in StringAdd and Flatten buys only 2.32 M here. See `Row.json:1`, `react-ssr.summary.txt:1–4` and `react-ssr200.trace.txt` original line 149.

## Acorn parse

The distinction between a parser and its checksum changes the interpretation of the profile. The loop parses the 244,654-character source eight times. The driver then walks the **last** AST once (`tools/bench-js/programs/acorn-parse.driver.js:5–16`). In training, `visit` contributes **13,986 of 14,018** megamorphic keyed reads and 2,312 of 2,581 megamorphic keyed writes. Only 32 of those reads remain outside the walk. Spending effort on megamorphic keyed access as a parser optimization would target the wrong phase.

Named loads split 1,388/13/19 sites by mono/poly/mega and calls split 635/1/0. In `pp.readWord1`, all eleven trained named load slots are monomorphic (122,440 hits), as are three calls (46,476 hits). See `acorn-parse.training.tsv:21–27,425–427,469–472`. The selected 45 bytecode sites in `pp.readWord1.json:1` all join. At offset 10 both compilers load a field. Across those sites TurboFan retains two CheckMaps and four LoadField nodes versus six check_maps and eight load_field in tjs. V8 also has 13 uninitialized load slots. It would be wrong to treat every emitted fallback as a hot operation.

V8 reoptimizes `pp.next` after insufficient feedback for a named access and later deoptimizes `visit` on a wrong map. See `acorn-parse8.trace.txt` original lines 51, 81, 133, 422–435. The original bailout run was interrupted. The follow-up measured 778,061 exits in one parse before the fix and 18,408 afterward. It used the same V8 bytecode importer for training and execution.

The counted native run totals **27,521.96 M**. Node has 993 ticks, 221 unaccounted, at the same input size. The first two rows overlap substantially.

| Work | Native PGO, eight parses and one walk | Node 22.23.5 |
|---|---|---|
| Collection | 68 collections cost 12,589.94 M inclusive (45.7%). Image slot visits alone cost 8,718.42 M. | GC 6.0%. Ten scavenge lines in the separate GC trace. |
| Regex and allocation | `RegExpMatchAt` 1,344.17 M self. `RegExpExecRaw` makes 289,990 calls to `AllocateWords`, costing 12,429.79 M **including collection**. `AllocateWords` itself costs 696.74 M across callers. | `RegExpPrototypeTestFast` 1.5%. A compiled keyword expression appears separately at 0.9%. |
| Property checks | `FillMapCell` 3,899.72 M self (14.2%), `GetProperty` 577.44 M, `DictionaryFind` 443.21 M. | LoadIC 10.8%, LoadIC_Megamorphic 1.5%, KeyedLoadIC_Megamorphic 1.0%. V8 still pays for property access. |
| Parser and calls | `pp.readWord1` 400.70 M, `pp.skipSpace` 340.65 M, `pp.nextToken` 255.71 M, `pp.next` 224.85 M. `CallFunction` 361.27 M across 11.65 million calls. | `pp.next` 4.9%, `pp.readWord1` 1.2%, `pp.skipSpace` 1.1%, CallFunction_ReceiverIsNotNullOrUndefined 1.9%. |
| String work and comparison | `SubString` 193.89 M, `Flatten` 28.21 M, `StringAdd` 5.40 M, `GenericStrictEqual` 342.30 M. | StringSubstring 1.5%, StringAdd_CheckNone 0.1%, StrictEqual_Baseline 1.3%. |
| Final tree walk | `visit` calls `ForInEnumerate` 32,831 times, costing 1,141.62 M inclusive. | ForInEnumerate 0.1% across the process. The trace shows a wrong-map exit in `visit`. |

See `acorn-parse.self.tsv:2–35,73,135`, `acorn-parse.edges.tsv:90–110,163–189,203–220`, `acorn-parse.summary.txt` and `acorn-parse8.prof.txt:11–29,114–123,156`. Inside `pp.readWord1`, there are 970,480 calls each to CallFunction, isIdentifierChar and GenericLessThan, 839,512 to GenericAdd, and 130,968 slices. Just ten LoadICMiss calls coexist with 130,968 FillMapCell calls (`acorn-parse.edges.tsv:176,298,351–358,458–462,1482`). Optimizing conventional IC misses alone misses this cost.

## Where the instructions could go away

**Image scanning.** In `apps/js/runtime/gc.rtq:138–169,213–243`, each dirty 512-byte card starts with its first intersecting object. The visitor walks every tagged field, including entire indexed tails (`apps/js/src/rtq/gc.ts:345–370,460`). The same large array can be scanned on multiple cards. Live image pointers re-mark cards. Acorn makes 403,137,763 image slot visits and React 8,608,624. V8's trace shows young-generation scavenges and the pinned source exposes parallel scavenging and remembered sets (`flag-definitions.h:1788,1880–1881`). That evidence establishes a different collector, but does not count duplicate slots in either engine. Limiting visits to fields on the current card is simpler than changing collectors. At the observed self costs, each million redundant visits removed saves about **21.6 M Acorn or 21.7 M React** before range-check overhead. One average collection avoided saves **185.1 M or 22.4 M** inclusive. Do not count both savings for the same collection.

**Map validation.** The cold branch in `apps/js/src/ics.ts:714–728` calls `FillMapCell`. It tests the current map and prototype epoch, validates a claim when possible and can return failure (`runtime/ics.rtq:785–820`). The 6,151,900 fills make 6,151,181 calls to DictionaryFind. The edges alone cannot distinguish failure from epoch changes. The follow-up counted 768,884 dictionary rejections per parse. Neither a wrong field offset nor epoch churn explains the two leading edges. V8 builds a guard over a known map set (`compiler/property-access-builder.cc:83–107`) and can optimize again after deopt. Our hot path already checks maps. The missing opportunity is to stop paying for repeated validation. In `pp.fullCharCodeAtPos` the 1,324,832 entries are matched by 1,324,832 fills costing **931.36 M** inclusive, despite two monomorphic training loads. The same pattern costs **607.39 M** in `pp$9.eat` (`acorn-parse.edges.tsv:104–105,161–162,183,204,220`). Those two edges give a **1,538.75 M** gross target if a cheap stable outcome replaces both. More inlining alone would retain the checks.

**Regex execution.** The matcher interprets a word program and allocates and fills a fresh stack of `r + 64 × (r + 2)` words per execution (`runtime/regexp.rtq:46–53,1205–1220,1429–1453`). V8 specializes guarded test calls and enables tier-up to compiled regex code (`compiler/js-call-reducer.cc:8502–8588`, `flag-definitions.h:2442–2454`). The profile confirms the fast builtin. It does not reveal V8's scratch storage policy. Our stack allocation edge costs 12,429.79 M, of which at most 11,269.04 M can be the slow allocator edge across **all** AllocateWords callers. That leaves at least **1,160.75 M** of direct setup work exposed. Reusing storage while resetting live registers is a smaller experiment than compiling regexes. The extra 1,344.17 M matcher self is the absolute ceiling for optimizing dispatch and matching alone.

**Enumeration.** V8 checks the enum cache and can use its indices to load a field directly (`interpreter-generator.cc:2974–2998`, `compiler/js-native-context-specialization.cc:2582–2661`). Our `runtime/keys.rtq:178–206` allocates result and visited arrays, walks prototypes and materializes own keys. React makes 18,396 enumerations and 36,792 calls from them to OwnPropertyKeys. The two leading callers account for 15,984 enumerations. If their shapes qualify, their proportional share of ForInEnumerate self alone is **43.09 × 15,984 / 18,396 = 37.44 M**. This assumes equal self cost per enumeration and excludes avoided child calls. A cache needs guards for prototype changes, indices and shadowing. A faster dictionary sort alone leaves the allocations and keyed-load exit.

**Equality.** The three React callers pushStartInstance, renderElement and pushAttribute make 795,834 strict comparisons. They spend **72.12 M** inclusive on them (`react-ssr.edges.tsv:63,87–88`). V8 has distinct reference and string equality lowerings (`compiler/simplified-lowering.cc:3283,3611`). Our generic helper checks number and string types before StringEqual can exploit identity or internalization (`runtime/generic.rtq:512–542`, `runtime/strings.rtq:301–321`). No captured graph proves V8 uses reference equality at those three sites. At the observed mean 65 self instructions per generic comparison, specializing those calls exposes **51.7 M** before guards. Simply speeding up string contents comparison leaves this type dispatch.

## Ranked candidate tickets

Rank reflects likely impact on each workload and the strength of the observed mechanism. Gains are conditional gross instruction budgets per measured run. No change was timed. They are not additive.

1. **Bound dirty-card visits — conjecture.** Restrict indexed field visits to the card intersection and measure duplicate slot addresses. Preserve forwarding and re-marking.<br>
   Expected gain scales with duplication, **21.6–21.7 M per million repeats removed**, up to 8,718 M Acorn and 187 M React. Zero if no visits repeat.
2. **Stabilize parser map checks — resolved in 31158ed.** Validate inherited data functions on marked dictionary prototypes and invalidate on replacement.<br>
   The original **1,539 M** gross budget covered just two callers. Report 02 measures the whole-program effect across 115 affected cells.
3. **Reuse regex scratch space — evidenced allocation cost.** Reuse a rooted stack between nonoverlapping matches, reset the required registers and retain growth on overflow.<br>
   Target **1,161 M** Acorn setup instructions before reset costs. Any collections avoided also reduce ticket 1's opportunity.
4. **Cache enumerable fields — evidenced exits.** Start with stable React props and use guarded cached keys and indices through the keyed load. Preserve generic enumeration on change.<br>
   Target **37 M** React self instructions for the leading callers under the eligibility assumption. Treat the one-time Acorn walk separately.
5. **Specialize strict tag comparisons — conjecture.** Restrict the change to proven internalized strings at the three React dispatch sites. Keep content comparison for other strings.<br>
   Target **52 M** React self instructions if all three callers qualify. The unknown fraction of eligible operands puts this behind enumeration.

## Later

- Revisit wider speculation only for residual failures after the dictionary fix.
- Coordinate mixed string/number addition with CTK-JS-022. The 200 Row exits are observed, but their downstream cost is unresolved.
- Defer regex compilation until the scratch-space experiment separates allocation from matching.

## Method and reproduction

The scripts reuse bench-js and CTK-JS-017's `v8c-07-build-native.ts` at compiler revision `08bafb2a`. The inputs are the fixed workloads in `tools/bench-js/js.ts:105–106`. React uses R=200 and seed 12345, trained on two renders at R=50 and seed 54321. Acorn 8.17.0 parses its distribution, trained on two parses of React 19.2.7 production. The link in `01-input.ts:8` prevents ancestor packages from changing the versions.

The original two-size subtraction required a second build. After the interruption I used whole runs and explicit caller edges to separate one-time work. Callgrind 3.22 counts repeated string instruction iterations, so fills may look disproportionately costly relative to cycles. Script 07 resolves native symbols and reconciles self totals against the footer. Both counts matched Node stdout. Script 10 groups training slots by one receiver or target, multiple, or the recorder's megamorphic flag. Training hits are distinct from native executions.

From the repository root the commands for these profiles run sequentially. The V8 references use the pinned 12.4.254.21 source snapshot. Script 03 runs Node's `--prof` separately from `--trace-opt --trace-deopt --trace-gc`. Script 13 preserves original line numbers in excerpts.

~~~sh
s=ttmp/2026/12/11/CTK-JS-023--v8-comparison-for-react-ssr-and-acorn/scripts
bash "$s/02-count.sh" react-ssr 6
bash "$s/02-count.sh" acorn-parse 8
bash "$s/03-v8.sh" react-ssr200 acorn-parse8
bash "$s/06-bail.sh" react-ssr
python3 "$s/07-cost.py" react-ssr acorn-parse
python3 "$s/10-feedback.py"
~~~

For fresh captures run `bash "$s/05-join.sh" react-ssr200 Row react-ssr 39233` in the foreground. Once ready, use `bash "$s/09-query.sh" 39233 Row flushSubtree retryNode pushAttribute pushStartGenericElement renderElement` in another shell. Stop the server and repeat with `05-join.sh acorn-parse8 pp.readWord1 acorn-parse 39234` and `09-query.sh 39234 pp.readWord1 pp.readWord pp.next pp.nextToken pp.skipSpace pp.finishToken visit`. Stop that server and run `python3 "$s/12-summary.py" react-ssr acorn-parse`. Script 11 records the earlier session's query sequence.

Script 08 joins name, bytecode digest and offset. It counts final tjs and mid operations and TurboFan nodes at selected instructions. The original captures covered Row and pp.readWord1. Report 02 adds pp.fullCharCodeAtPos and pp$9.eat. Null feedback elsewhere gives no evidence about polymorphism. The join omits unattributed and differently keyed inlined nodes. The committed extracts omit binaries, archives and raw profiler logs.

## Gate

The local planner ran before capture. No test or gate request was submitted.

~~~

> gate
> node tools/gate/bin/gate.ts plan checkpoint --base origin/main

config: .gate.d/ 01-hosts.ts, 02-data.ts, 10-suites-packages.ts, 20-suites-wasm.ts, 30-suites-c.ts, 35-suites-bench.ts, 36-suites-realworld.ts, 37-suites-js-gc.ts, 40-suites-gb.ts, 45-bench-js-programs.ts, 50-campaigns.ts, 60-inputs.ts, 90-events.ts
plan checkpoint on tree a4081fdaacd7 against origin/main: everything in test, the tests of the workspaces it reaches, the representative real-world programs natively (SQLite, Lua, zstd, Doom), and the conformance corpora of a changed front end; not the round trips, not the slow engines
  changed: none
  request 1: checkpoint worktree: 0 demands, 0 items, about 0 core-minutes; expected under a minute on idle hosts (configured times)
~~~
