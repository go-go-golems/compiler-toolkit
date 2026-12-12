---
Title: Profile and comparative experiment protocol
Ticket: CTK-JS-030
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-030--domain-specific-ir-for-react-ssr/sources/edges.tsv
      Note: Measured costs
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:28:47.734555449-05:00
WhatFor: ""
WhenToUse: ""
---

# Profile and comparative experiment protocol

## The new denominator

The previous run's four native tracks answer questions about equality at selected JavaScript sites. They do not enumerate every caller in the executable. This study rebuilds revision 2e41a57 using the pinned React program and profile, runs the six renders under Callgrind and checks stdout against Node. `scripts/01-profile.sh` uses the existing 017 builder and 023 symbol resolver. `sources/profile.tsv` sums self instructions. `sources/edges.tsv` records calls and inclusive costs. The run printed `51078 891038458`. Total Ir was 475,000,948. Ir counts executed instructions under instrumentation and is not a cycle count or elapsed time.

| Caller of ForInEnumerate | Calls | Inclusive Ir |
|---|---:|---:|
| pushStartGenericElement | 8,730 | 53,033,862 |
| exports.createElement | 7,254 | 35,231,038 |
| pushStartInstance | 1,200 | 5,877,600 |
| pushStyleAttribute | 1,200 | 5,023,200 |
| pushStartSingletonElement | 12 | 41,820 |
| Total | 18,396 | 99,207,520 |

The first two edges alone contribute 88,264,900 instructions. Searching solely for the name of a React renderer would miss the construction work. The five edges together account for 20.89% of the process. This is the cost of the current subtree. Some work, including production of own keys, remains necessary. In a recursive call graph an inclusive edge can exceed the whole process instruction count because descendants are charged repeatedly. Avoid adding overlapping edges such as renderNode and renderElement.

## What can disappear?

Look inside the enumeration subtree. It calls OwnPropertyKeys 36,792 times, AddElement 65,628 times directly and OwnPropertyAttributes 32,814 times. Each accepted key can be inserted into two lists. On the shortcut, OwnPropertyKeys still creates lists for a receiver and its terminal prototype, but the caller can reuse the receiver list directly. AddElement inside OwnPropertyKeys still executes. Predict a large reduction in the two extra lists and attribute checks, not elimination of every array push.

An alternative is escaping. In the pinned bundle `react-ssr6.js:805–840`, `escapeTextForBrowser` first coerces text, runs a regular expression, then switches on UTF-16 units. Replacing just the switch may miss the common no-match case. Replacing the entire operation requires establishing the behavior of coercion and of the regexp call. Another alternative is `ArrayPrototypePush`, with 46,874 calls and 43,214,245 inclusive instructions from CallFunction. It has observable array length, growth and indexed property semantics. Enumeration offers a larger measured budget and a single existing builtin boundary. The architecture comparison needs no React function recognition.

## Controlled experiment

Hold the program, training profile, compiler checkout, target, generic fallback, runtime helper and site eligibility fixed. The only intended difference between variants is where a program call acquires the specialized meaning. Compare with an unselected build. An option enables a variant for that compilation. A second compilation with the option absent should use the ordinary path. Avoid editing the installed source between runs.

```text
for each representation:
    compile the same input with the selected policy
    count selected sites and inspect at least one origin
    require ordinary Mid at the backend boundary
    compare focused program output with Node
    compare six-render output with Node
    record execution cost and code size for distinct generated programs
```

Static selections include generic and optimized versions of functions. Dynamic calls count the executions of those sites. A site might be selected in a cold version and never run. Use site information for diagnosis and whole-process counts for the aggregate result. If emitted code is identical, report that observation and share one execution cost measurement where possible. Identity is a reason to avoid redundant profiling, never a correctness requirement. If it differs, inspect the first divergence and count each distinct build.

For each representation, record how much new surface appears in shared packages, which existing passes can operate unchanged, how the result is verified, what happens to locations, and whether the abstraction enabled a unique optimization. Use the direct call as the minimum-cost alternative. The previous timing run r4702 is historical context only. No wall-clock speedup can be inferred from this study.

## Counterexamples for the review

- An enumerable key on the parent must appear. A hidden key on the child can suppress it.
- A nonempty grandparent defeats a parent-only proof. Null prototypes have no inherited keys.
- Numeric keys must retain numeric ordering before strings. Symbols must be absent.
- Mutating the prototype between calls must affect the next list. Mutating the receiver during a loop must preserve the existing next-key checks.
- An accessor should run only if the loop body reads it. Reading a name must not fetch its value.

The short path deliberately relies on the runtime's own-key implementation. If a counterexample exposes different filtering there, restrict the eligible shape or repair that discrepancy before using the path. A favorable aggregate checksum does not settle these cases.
