---
Title: Five local IR experiments and native results
Ticket: CTK-JS-035
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Policy integration
    - Path: repo://ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/sources/account.tsv
      Note: Measured instruction totals and changes
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T14:13:36.783967128-05:00
WhatFor: ""
WhenToUse: ""
---

# Five local IR experiments and native results

## Reading the experiment

An intermediate representation (IR) records a program in terms a compiler can inspect and change. In this compiler, typed JavaScript (TJS) still knows about property reads and string guards. Mid expresses lower-level operations such as comparisons, calls and branches. By the time a comparison reaches Mid, recovering why it was safe to compare two string identities may require analysis of many instructions.

The CTK-JS-033 approach adds a transient graph for one recognized region. A region here is a set of related operations with explicit inputs and exits. Each operation defines a value. In static single assignment form (SSA), every use refers to one definition and that definition must be available on every path to the use. The toolkit checks these structural rules. The application must still check JavaScript meaning. For example, two uses of the same object value need not see the same properties after a callback.

```text
TJS operations     -> recognize related operations -> local graph
       |                                               |
       | ordinary lowering                   check and rewrite
       |                                               |
       +-------------------> Mid calls and branches <--+
                                     |
                             native instructions
```

Follow a switch on a tag name in CTK-JS-037. The existing guard establishes that equal strings have a canonical identity. Each local arm records the checked subject, a literal address in the program image and the number of the original exit. Sorting changes the comparison order. It must preserve the association between each literal and its case body.

```text
for each candidate chain
    require the same checked subject and pure private intermediate tests
    build one arm per distinct literal
    verify SSA, original exits and literal addresses
    partition arms by numeric address
    at each leaf test equality and branch to the old hit or miss
```

If the input is an equal string built dynamically, the original guard still controls whether this code runs. A tree with no final equality would send unknown tags to a real case. The local graph can describe this choice without asking every Mid consumer to implement JavaScript string semantics.

The five policies have different insertion points in `apps/js/src/whole.ts`. Props and indexed transform TJS. Dispatch runs during branch emission. Output replaces a builtin table entry, and scan changes a Mid call to a guarded helper. The latter two graphs describe an implementation choice. The RTQ runtime code still performs the work. A simpler direct selector would serve either single builtin. The graph offers more leverage where it can verify relationships among several source operations.

## Six-render comparison

| Ticket | Policy | Selected | Callgrind Ir | Change | Shared object bytes |
|---|---|---:|---:|---:|---:|
| 033 | base | — | 432,447,193 | — | 2,896,952 |
| 035 | indexed | 14 | 429,905,960 | −0.59% | 2,897,032 |
| 036 | props | 6 | 450,466,487 | +4.17% | 2,892,856 |
| 037 | dispatch | 3 | 431,377,426 | −0.25% | 2,896,952 |
| 038 | output | 1 | 406,761,501 | −5.94% | 2,897,032 |
| 039 | scan | 1 | 406,655,062 | −5.96% | 2,897,024 |
| Joint | indexed+dispatch+output+scan | 19 | 377,307,951 | −12.75% | 2,897,176 |

Each row measures one native x86-64 process including the host. Ir counts executed instructions under Callgrind. It cannot predict elapsed time or a speed ratio to Node. Every row matched Node's `51078 891038458` before and under instrumentation. Selected counts describe compile-time edits of different kinds. A single edited call can affect many thousands of executions.

Run from the repository root with the local CTK-JS-023 pinned program, expected output, profile and cached Node executable identified in scripts/13. All rows use `ssrEnumeration: 'separate'` and the same profile. `WholeOptions.ssrExperiments` enables each policy and `WholeProgram.ssrSelections` exposes the counts. Omitting the options leaves the experiments off.

```sh
A=$(echo ttmp/2026/12/12/CTK-JS-035--*)
batch bash "$A/scripts/11-cases.sh" 5 6 7 8 9
batch bash "$A/scripts/13-compare.sh" base indexed props dispatch output scan
batch bash "$A/scripts/13-compare.sh" indexed+dispatch+output+scan
python3 "$A/scripts/14-account.py"
```

Read `sources/account.tsv` for process totals followed by the largest changes in self instructions and call counts. The individual `.counts` files contain selected caller, callee, calls and inclusive instructions plus named self costs. Inclusive edges overlap. The combined run measures the net change directly.

## CTK-JS-035 — Using enumeration position for a guarded field read

The pass selected 14 static reads. During six renders `exports.createElement` made 10,824 calls to `SSRGetEnumerated` and the same number to `LoadField` through it. Its remaining ordinary keyed calls numbered 1,200. The dynamic calls through the specialized helper all reached the field loader. This is a property of the measured workload. The mutation and inherited-property cases deliberately require the fallback.

The other large caller illustrates why this is a modest result. `pushStartGenericElement` still made 13,542 calls to `JSGetKeyed`. Its speculative path can use a bailout to retain facts across the access. A runtime fallback that calls a getter could invalidate those facts. Improving this site requires retaining its original bailout semantics when a descriptor check misses. Widening the pattern matcher alone would be unsafe.

## CTK-JS-036 — When removing a props store invalidates a layout prediction

The benchmark selected six transformations. The result was a regression despite the favorable focused graph. An instruction-count comparison points directly at the caller whose assumptions changed.

| Calls from getChildFormatContext | Before | With props |
|---|---:|---:|
| FillMapCell | 1 | 9,942 |
| GenericStrictEqual | 0 | 139,350 |
| createFormatContext | 24 | 7,266 |

The call to `FillMapCell` validates a prediction about an object's field layout and caches the matching runtime map. A successful fill normally makes future checks inexpensive. The increase in calls coincides with generic equality returning to a function that previously shared a single internalized-string guard. `GenericStrictEqual` alone gained 9,205,140 self instructions across the program.

The code suggests a specific reason. The pinned renderer creates the four-property object `{insertionMode, selectedValue, tagScope, viewTransition}` at `react-ssr6.js:894–900`. The next function reads `parentContext.tagScope` before its switch. In the training data, map path `m182` marks all four names as literal placeholders. In `apps/js/src/layout.ts:119–126` the model treats those fields as tagged because the first definition stores undefined. The runtime in `runtime/maps.rtq:140` can choose a double representation if the first value is numeric. Moving a numeric argument into the first definition removes exactly the fact on which the model relied. The handler comparison in `runtime/ics.rtq:751` includes representation.

These observations localize the regression and explain why the local proof is incomplete as a profitability test. The aggregate profile does not log each failed claim or establish a particular runtime representation for every call. A direct comparison of the expected and observed handlers at that site would settle the remaining question. Keep the policy off. A conservative revision would retain a placeholder when the first value could become numeric and forward proven reads independently.

The broader lesson is that a store can be unobservable in JavaScript while remaining relevant to a compiler's own representation contract. This is a useful additional property for the local IR. Its verifier could require evidence that a rewritten construction still agrees with every downstream layout prediction it intends to preserve.

## CTK-JS-037 — Lowering a guarded string switch to a balanced decision tree

Three chains were selected in the pinned renderer. The self instruction counts isolate the functions where changes occurred.

| Direct function | Original self Ir | Tree self Ir |
|---|---:|---:|
| getChildFormatContext | 3,522,345 | 3,318,766 |
| pushStartInstance | 3,498,767 | 2,925,227 |
| pushAttribute | 2,331,304 | 2,038,646 |

Together the three functions account for a reduction of 1,069,777 instructions. The process difference is 1,069,767. This close agreement explains why the large relative change inside one switch has a small whole-program effect. The baseline already uses the representation checks from CTK-JS-029. Replacing the remaining equality sequence is a smaller opportunity.

## Choosing the right representation

A list of pairs could encode the same mapping. In the prototype the application still performs the sorting and emits the tree. The graph makes the subject, the exit mapping and source origins inspectable, but it does not by itself prove the branch bodies safe to bypass. The enclosing TJS analysis does that work. I would retain a local plan and compare a frequency-ordered chain only if new profile data warrants another lowering strategy. Neither lexical string order nor a general-purpose switch instruction needs to be added to shared Mid for this experiment.

## CTK-JS-038 — Reserving output storage for one JavaScript push

The selector changed one indirect table entry. The dispatcher called `SSROutputPush` 46,874 times. Of those requests, 19 transferred to the original implementation. The generic builtin made 78,122 calls to `SetElement` before specialization and 19 afterward. The regular keyed store path elsewhere in the program continued to use `SetElement`.

The original push subtree accounted for 37,322,480 inclusive instructions. The replacement accounted for 18,371,964, including its rare fallback. The helper entered `GrowFastElements` 94 times. Growth was still necessary. The whole-process saving exceeds the difference between those two inclusive edges. Collection and allocation work can move among callers. The matched totals are the measure of overall benefit.

This experiment does not establish that intermediate array lengths may be hidden across separate JavaScript calls. It establishes the narrower result that one call on a checked packed tagged array can reserve once and publish once. That distinction avoids assumptions about callbacks between pushes.

## CTK-JS-039 — Finding the first character that needs HTML escaping

The scan policy retargeted one raw call in `RegExpBuiltinExec`. It executed 13,279 times in this benchmark. The helper fell back 1,222 times, leaving 12,057 requests for the specialized loop. That count is larger than the old trace's 8,445 calls from `escapeTextForBrowser` to `CallFunction`. The runtime edge includes other paths. A single caller's call count is not the denominator for a shared runtime optimization.

The generic engine made 84,651 calls to `RegExpMatchAt` before selection and 1,241 afterward. Its self cost fell from 17,068,852 to 610,478 instructions. The number of calls from `RegExpExecRaw` to `AllocateWords` fell by exactly 12,057. This supports the prediction that each specialized search avoids setting up the generic matcher. The collector ran four times instead of five, another reason to keep whole-process savings separate from any one helper's cost.

## Which abstraction should survive?

The runtime supplied most of the benefit. A literal equality test in the compiler would be sufficient to select this particular hand-written implementation. The local IR earns its cost only if the compiler goes on to generate or verify a family of scanners. A useful second case would be a parser's fixed delimiter set. It would require an explicit rule for the first matching position and the same distinction between code units and code points. A shared instruction for React escaping has no demonstrated use outside this project.

A SIMD implementation would also need to identify the earliest lane, bound every tail load by the string length and respect one-byte and two-byte layouts. This experiment first establishes the opportunity with the simpler scalar loop. The published numbers describe that implementation alone.

## Recommendation

Keep the experiments opt-in. Prioritize review of the two guarded runtime implementations. Together with indexed and dispatch they saved 55,139,242 instructions at a cost of 224 extra file bytes. Treat a local IR as useful when it encodes a checkable relationship, such as identity between an enumeration receiver and a later read. Keep specialized operations out of shared Mid until there is a second consumer. A shared utility for checking signatures on retargeted calls would serve scan and future builtin substitutions once the direct and indirect contracts are clear.

## Later

- Record actual handlers for the props regression before choosing a layout-aware rewrite.
- Preserve bailout state for speculative indexed reads before widening selection.
- Measure elapsed time through the coordinator before making a speed claim.
