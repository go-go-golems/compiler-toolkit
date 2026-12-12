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
Summary: ""
LastUpdated: 2026-12-11T22:40:15.623210477-05:00
WhatFor: ""
WhenToUse: ""
---

# Where V8 saves work

CTK-JS-018 measured profiled native React at **7.2236× Node time** (2.805 s for 200 renders) and Acorn at **6.1745×** (3.103 s for eight parses) on uu. See `CTK-JS-018--*/sources/integration/timing/js018i-after-p.csv:39,9`. This investigation asks which work to remove first. All instruction figures below are for the counted processes, in millions of x86-64 Callgrind Ir. They include startup and the final checksum. Node percentages are samples of elapsed execution from separate runs. Subtracting a tick percentage from an instruction percentage would not measure a speedup.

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

V8 reoptimizes `pp.next` after insufficient feedback for a named access and later deoptimizes `visit` on a wrong map. See `acorn-parse8.trace.txt` original lines 51, 81, 133, 422–435. Our bailout-count run was interrupted. No Acorn exit frequency can be inferred from the presence of bailout states or from the V8 events.
