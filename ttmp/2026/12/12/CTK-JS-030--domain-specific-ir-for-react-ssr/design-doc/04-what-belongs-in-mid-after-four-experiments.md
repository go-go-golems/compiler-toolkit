---
Title: What belongs in Mid after four experiments
Ticket: CTK-JS-030
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Policy boundaries
    - Path: repo://packages/backend/src/compile.ts
      Note: Selector construction
    - Path: repo://ttmp/2026/12/12/CTK-JS-034--mid-intrinsics-as-the-baseline/sources/account.txt
      Note: Measured costs and hashes
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:46:04.326723228-05:00
WhatFor: ""
WhenToUse: ""
---

# What belongs in Mid after four experiments

## What the comparison measures

Each policy specializes a JavaScript program's request for a `for…in` key list. The four mechanisms share the helper in `apps/js/runtime/keys.rtq`. The runtime tests the current receiver and its parent on every request. The compiler decides how to represent selection, and the runtime determines whether a particular invocation can return an own-key list.

The API is `compileWhole(module, { profile, ssrEnumeration: policy })`. Omitting `ssrEnumeration` retains ordinary compilation. The ticket intentionally supplies an API experiment, without a new CLI, plugin loader or framework detector. All implementations coexist in the original worktree. Independent files let the three agents and coordinator work in parallel while sharing the same runtime. Builds were serialized through batch.

| Representation | Policy | Six-render Ir | Shared object bytes |
|---|---|---:|---:|
| Pre-experiment at 2e41a57 | omitted | 475,000,948 | 2,896,880 |
| TJS, 031 | tjs | 432,446,269 | 2,896,952 |
| Private Mid, 032 | extended | 432,448,682 | 2,896,952 |
| Separate SSR, 033 | separate | 432,446,283 | 2,896,952 |
| Mid intrinsic, 034 | intrinsic | 432,446,273 | 2,896,952 |

All four produced Node's `51078 891038458`. The baseline predates addition of the helper. The focused test compiled all four options and then an unselected program in one process and confirmed that the last program did not retain the helper. No new timing job was requested. r4702 measured an older tree. There is no new Node wall-time ratio.

The first three non-extended implementations tested by the comparison script emitted identical assembly. Their shared objects differ in temporary object names in the string table, so comparing linked files initially led to redundant counting. The script now compares assembly before deciding to count. The extended build differs first in stack-slot placement in `exports.createElement#call`. Of the 2,409 additional process instructions versus intrinsic, 2,399 appear in the self cost of `pushStyleAttribute#direct`. The other ten net instructions are accounted for by loader and library differences. The code differences are real. Their size here is insufficient to select a preferred representation on execution cost.

## Why the helper saves work

A direct call count in Mid includes cold copies. All four policies selected 34 calls with 21 distinct caller/location pairs. All lists matched, including duplicates. Five callers actually ran the helper 18,396 times. The unoptimized path performed 65,628 direct `AddElement` calls inside `ForInEnumerate`. These disappear in the profiled program. The own-key helper is still invoked 36,792 times. The fast path removes duplicate list maintenance. The workload did not exercise a measurable generic enumeration fallback. The focused test includes parent mutation, a hidden shadow and a deeper chain to cover that boundary.

| Dynamic caller | Generic inclusive Ir | Selected inclusive Ir |
|---|---:|---:|
| pushStartGenericElement | 53,033,862 | 30,585,140 |
| exports.createElement | 35,231,038 | 15,029,508 |
| pushStartInstance | 5,877,600 | 2,732,400 |
| pushStyleAttribute | 5,023,200 | 8,967,083 |
| pushStartSingletonElement | 41,820 | 23,124 |
| Total | 99,207,520 | 57,337,255 |

The style edge regressed even though the total fell. The collector ran six times before and five in the intrinsic build. Its cost can shift between call sites. These aggregate tables cannot assign each collection to a specific style invocation. Counting inclusive savings plus collector savings would double-count nested work.

## Which meaning does each verifier see?

The shared SSA verifier checks graph structure. A well-formed graph can compute the keys twice and return the second result. The 033 control constructed exactly that graph. The project-local verifier requires a single effect on the original parameter followed by return of that exact value. This makes an otherwise implicit requirement executable. The check still cannot prove the runtime's shadowing semantics. The proof in study 01 and a counterexample test remain necessary.

| Approach | Added expression of intent | Additional obligations | Decision |
|---|---|---|---|
| 034 | A known direct call selects a guarded helper | Resolve names and signatures in this module, exclude runtime callers | Smallest sufficient implementation for one call |
| 031 | One named tagged operation with a call effect | Preserve location and representation, consume in TJS lowering | Useful if a later JS pass consumes the decision |
| 033 | Two local operations and a rewrite over a closed region | Extract receiver, verify effects and project back | Most useful next research platform for relationships among operations |
| 032 | Machine operations and a temporary semantic node coexist | Module identity, evaluator and poison behavior, type boundary, root transfer, selector setup | Reserve for transformations that must inspect actual Mid operations |

A single call could be verified directly in TJS. The separate IR would earn its graph construction cost if it lets a pass relate several operations without decoding arbitrary JavaScript. The 40-line selector in `apps/js/src/ssr-ir.ts` makes that hypothesis cheap to test. Its private graph disappears after projection, so a normal trace sees the resulting call and the original site. This experiment inspected Mid locations and used Callgrind edges. It did not add a trace-repl track for the temporary graph.

## How small should shared Mid be?

The measured result supports keeping framework semantics local. It does not establish that the current 240 Mid operation names should be removed or split. The experiment did expose specific costs.

- **Definition identity.** The first private Mid build failed in selection even after its extension was removed. Passing the module's actual definition to the native lowering factories fixed the failure while preserving the toolkit's strict identity check. This also supports a potential independent parser extension.
- **Type visibility.** Registering an operation inside a dynamic fragment can leave its name out of the inferred TypeScript union. The 033 pass hit TS2367. Prefer directly typed local definitions or explicitly declared fragment shapes. A generic registry would not by itself resolve this.
- **Metadata.** Origins, source locations and GC root marks have different meanings. Replacing a tagged value may require copying all three, but copying a root mark to an unrelated machine integer would be wrong. Make transfer explicit in local lowering code. A shared utility would need to express which facts survive a particular replacement.
- **Semantic verification.** Keep the exactly-once rule in the SSR project. The toolkit can already compose graph verification and local checks. Adding property-specific checks in Mid would spread knowledge of JavaScript into unrelated compilers.
- **Observability.** Check bytecode locations at the projection boundary. If future passes need to explain a decision inside a short-lived graph, record the rule and source location before projection. Preserving every intermediate module would raise memory use.

## Recommended next study

Compare the intrinsic with a small project-local IR for a pair of related operations. Capture the key emitted by `ForInNext` and a keyed read using that exact key on the same receiver. Let a verifier require that the original enumeration position and receiver reach the read unambiguously. At the read, validate the current descriptor name and data-field kind. Any mismatch performs the original lookup exactly once. Include an intervening mutation and an accessor counterexample. Stop if the local graph cannot prove more or simplify validation compared to direct TJS matching.

The four implementations remain optional for review. Keep the intrinsic as the comparison control. There is no evidence here for enabling a React preset by default or building a general dialect system.

## Reproduction and scope

From the compiler root with the existing pinned data, set D to `ttmp/2026/12/12/CTK-JS-034--mid-intrinsics-as-the-baseline`. Use study 03's existing baseline. To rebuild the four variants run `batch bash "$D/scripts/02-compare.sh"`. Run `python3 "$D/scripts/03-account.py"` after the baseline and experiment builds. For a fresh checkout the ignored pinned inputs and native tooling must be available. The committed `sources/account.txt` and `sources/*.tsv` support review without builds.

The ticket probes, the native fixture and the private-definition tests are focused evidence. Both selector targets generated assembly for a small function. Only x86-64 ran the benchmark. Build-stage timing samples from sequential local jobs have no controlled CPU isolation and are unsuitable for ranking compilation speed. No broad suite or gate was requested.

## Later

- Separate GC charges from the style edge if it becomes a performance target.
- Revisit a shared lowering utility once a second project demonstrates the same metadata contract.
- Consider a trace-repl rule event for short-lived local graphs when a multi-operation transformation needs it.
