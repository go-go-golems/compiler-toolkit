---
Title: Where the 48 original base commits landed
Ticket: CTK-GATE-CORE-001
Status: active
Topics:
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T18:36:23.127950865-05:00
WhatFor: ""
WhenToUse: ""
---

# Where the 48 original base commits landed

The implementation began at local commit `16fc40f`. GitHub main was at `53ad03d` when the original PR comparison showed 55 commits on our side, including seven Gate commits. The other 48 were already part of the local base. The branch for [PR #103](https://github.com/go-go-golems/compiler-toolkit/pull/103) isolates the Gate changes and integrates the subsequent upstream coverage work.

At the time of the follow-up question both local and remote main pointed to `f5dfe78` (PR #102). None of those 48 IDs was an ancestor of that commit. Nineteen of the original changes match patches individually. For the other 29 the merged subjects, source trees and changes to saved records give more information than the commit graph alone.

## Inventory in original order

The second column gives the matching commit on main when Git recognizes an equivalent patch. The comparison uses `git cherry -v f5dfe78 16fc40f` and an independent join of stable patch IDs in the two histories. Equivalence of a patch does not imply identity of the surrounding tree.

| Original | Patch on main | Commit subject |
|---|---|---|
| `1bbcbdd` | d98a1e0 | CTK-API-001: replace pass.about and text with doc and help, bind parameters and compose Typed pipelines |
| `3d121ea` | 8eae623 | CTK-API-001: expose reusable JS specialization and compare real optimizer variants on private TJS copies |
| `a515ddc` | 67af5d7 | CTK-JS-RESTRUCTURE-002: record Acorn and React SSR timing, peak memory and checksums |
| `082f4d5` | d78d0e5 | CTK-API-001: type choice controls, release invalidated artifacts and localize inline numbering |
| `513f672` | 689337f | CTK-WB-001: inspect TJS passes, reuse feedback, generate controls and switch captures to format 2 |
| `38fb680` | 8a066a2 | CTK-API-001: close the definition and session migration with release checks and vault report |
| `e990150` | a235526 | CTK-STD-001: share sealed variables and SSA repair between Ign and Mid, remove ctk-mid/variable-ssa |
| `8f408a3` | 9fbd6b1 | CTK-WB-001: distinguish a hot inline from its generic fallback and verify both workbench modes |
| `0eb32fc` | See group below | CTK-ROADMAP-001: record the verified review stack for PRs 92 through 94 |
| `68d35d7` | 35ec29c | CTK-STD-001: solve block argument liveness once for Ign, Mid specialization and GC roots |
| `3f146f0` | See group below | CTK-ROADMAP-001: record open review stack and isolated workbench branch verdict |
| `f249808` | ab0c60e | CTK-STD-001: separate IR definitions, value edits, function ownership and builder construction |
| `328a7b1` | 54810a2 | CTK-STD-001: stop unary cycle detection at joins so latch reads preserve loop inputs |
| `32d68ef` | 6057a83 | CTK-MID-001: build Mid artifacts from common declarations and migrate C and JS |
| `4bb1148` | f77ebd8 | CTK-MID-001: move execution to ctk-run and build both targets from prepared programs |
| `20d13ea` | 5c9299b | CTK-MID-001: record runner coverage and prepared program measurements |
| `a3477fb` | See group below | CTK-ROADMAP-001: reconcile the implementation diaries, review stack and vault revisions |
| `96a187f` | 8eb2c8f | CTK-RTQ-001: bind effects and class layouts to checked definitions and break runtime import cycles |
| `fe64c67` | See group below | CTK-EBPF-001: design a JavaScript slice policy for sched_ext and pin the guest ABI |
| `c48c9af` | b20378c | CTK-RTQ-001: install collector shapes per module and restore the missing-field fault test |
| `61f16fe` | See group below | CTK-EBPF-001: compile JavaScript weight policies through checked Mid to a sched_ext BPF object |
| `55cd472` | See group below | CTK-EBPF-001: exercise the scheduler in an isolated kernel and expose Mid policy decisions |
| `a4ece2a` | See group below | CTK-EBPF-001: close the guest experiment and record the published scheduler report |
| `f696092` | See group below | CTK-SCHEME-001: scope Scheme semantics and the native tail-call experiment |
| `d53cd9a` | See group below | CTK-CL-001: map the Common Lisp port and establish SBCL and Mid reference probes |
| `26bfc59` | See group below | CTK-JVM-001: define the bytecode importer and verified class-file emitter experiment |
| `972b6d1` | See group below | CTK-CL-001: check cleanup and multiple values across SBCL, Mid, Wasm and native code |
| `2cd0b0f` | ab8c529 | CTK-RTQ-001: separate declaration and body checks, module construction and runtime algorithms |
| `a144c8f` | See group below | CTK-JVM-001: round trip javac bytecode through Mid and verify independent Java 21 output |
| `1463e2a` | See group below | CTK-SCHEME-001: isolate the missing native tail entries with a Guile differential |
| `f9dc003` | See group below | CTK-CL-001: preserve nine SBCL reference cases for the proposed language profile |
| `92ab989` | See group below | CTK-JVM-001: preserve the operand stack through joins and verify the local fallback |
| `94542b6` | db5027c | CTK-MID-001: preserve ordinary callers of native Mid tail chains without decoded Wasm bodies |
| `26ab355` | See group below | CTK-SCHEME-001: verify both tail-call strategies against Guile after the native repair |
| `82d5fd8` | f6340be | CTK-RTQ-001: compare moving terms in RTQ and direct Mid and select direct lowering |
| `24c0891` | See group below | CTK-JVM-001: trace a stack join through Mid to a verified Java 21 class and document both ports |
| `02ab33c` | See group below | CTK-SCHEME-001: document binding resolution, proper tail calls and first-class continuations |
| `bbaa365` | See group below | CTK-CL-001: document Common Lisp expansion, dynamic exits, runtime and validation |
| `9178503` | See group below | CTK-ROADMAP-001: register the Scheme, Common Lisp and JVM implementation workspaces and native Elixir dependencies |
| `b3b68fe` | See group below | CTK-JS-RESTRUCTURE-001: test negation with mixed and numeric callers after BigInt support |
| `3fcabe0` | See group below | CTK-SCHEME-002: resolve lexical bindings and expand Scheme forms with source positions |
| `07e98cd` | See group below | CTK-CL-002: preserve multiple values through nested cleanup and cross-function exits |
| `436efd0` | See group below | CTK-JVM-002: read and write Java 21 scalar methods with SSA joins and stack-map frames |
| `01b769b` | See group below | CTK-SCHEME-002: lower lexical closures and tail transfers to Mid and check against Guile |
| `bbae8d1` | See group below | CTK-ELIXIR-002: lift lexical closures and check guarded application and exact arithmetic against BEAM |
| `36cd25b` | See group below | CTK-CL-002: document the result area protocol and reproduce the cross-function differential |
| `fc7090b` | See group below | CTK-SCHEME-002: record Guile results and trace hygiene, shared bindings and mutual calls |
| `16fc40f` | See group below | CTK-JVM-002: verify Java 21 methods under OpenJDK and document the scalar translation |

## Where the remaining groups appear

| Original group | Count | Evidence on main at f5dfe78 |
|---|---:|---|
| Roadmap | 4 | The roadmap and diary include the earlier series and later additions. Workspace registration is reflected in the root manifests, which match the original base. See also 48423eb. |
| eBPF and sched_ext | 4 | 95e1bf4 combines the implementation and guest experiment. The scx source agrees. Its README has later additions. |
| Scheme | 7 | d6bd107 combines the implementation and adds Chibi R7RS coverage. The Scheme source agrees. |
| Common Lisp | 6 | 2a8a513 includes multiple values, nonlocal control and ANSI comparisons. The Common Lisp source agrees. |
| JVM | 6 | e4bdfd8 and f8a04eb include the class-file work, an entry-backedge repair, OpenJDK checks and a shared gate definition. |
| Elixir | 1 | 6cd7097 and e366ad4 include closure lowering, subsequent capture changes and additional validation. |
| JavaScript negation | 1 | e4b7000, 90e3795 and 047cf46 record the correction and its integration. The apps/js tree agrees. |

These are group-level findings. They do not assert a one-to-one cherry-pick for these 29 commits. The end-tree comparison outside ttmp shows 23 added files and 17 modified files on main. No non-ticket files were deleted. In ttmp the comparison shows 66 added, 29 modified and seven deleted paths. Four original JavaScript logs and one workbench log are absent. JVM validation now has a shared suite in `.gate.d/73-jvm.ts` and an OpenJDK script under `apps/jvm/conformance/` in place of the earlier ticket locations.

## Reproduction

Run from the repository root with both histories available locally. The first command reproduces the main table. The two name-status commands give the application and evidence differences respectively.

```sh
python3 ttmp/2026/12/13/CTK-GATE-CORE-001--gate-core-and-evidence/scripts/04-base-inventory.py
git diff --name-status 16fc40f f5dfe78 -- . ':!ttmp'
git diff --name-status 16fc40f f5dfe78 -- ttmp
```
