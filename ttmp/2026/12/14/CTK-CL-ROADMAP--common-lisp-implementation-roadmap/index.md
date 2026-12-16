---
Title: Common Lisp implementation roadmap
Ticket: CTK-CL-ROADMAP
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Engineering an interactive Common Lisp implementation"
LastUpdated: 2026-12-14T23:19:02.985584401-05:00
WhatFor: "Engineering an interactive Common Lisp implementation"
WhenToUse: "Read before planning or changing this subsystem."
---

# Common Lisp implementation roadmap

[Design and implementation guide](design-doc/01-engineering-an-interactive-common-lisp-implementation.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

## Current sequence

After [CL-016](../../15/CTK-CL-016--general-common-lisp-native-compilation/index.md), **18 of the original 21** engineering and review tickets from CL-007 onward are complete. RET5 reviews backend reuse, CL-017 handles system loading and CL-018 covers release qualification. The [reviewed ledger](../../15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/42-coverage.tsv) covers 15,040 of 21,829 registered names. This is a count of distinct observed cases. Release qualification also requires the remaining programs and independent operational evidence.

The baseline is `6c90fb0`. The live counter now survives collection and redefinition. Try `npm run -s repl -w apps/common-lisp < apps/common-lisp/examples/counter.lisp` from the repository root. See the [application guide](../../../../../apps/common-lisp/README.md) and [execution ledger](../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-fixed-set.tsv).

The first five implementation tickets and two reviews define the initial milestone. The remaining implementation and review tickets are linked below. Refresh each design against the previous results before implementation. Keep this ticket active and update the sequence as evidence changes.

| Owner | Work | Dependency |
|---|---|---|
| [CTK-CL-007](../CTK-CL-007--persistent-common-lisp-world-and-definition-cells/index.md) | Symbol identity, namespaces and definitions | Heap contract |
| [CTK-CL-008](../CTK-CL-008--precise-common-lisp-heap-and-collection/index.md) | Stable handles, collection, roots | Word representation |
| [CTK-CL-009](../CTK-CL-009--common-lisp-reader-and-printer/index.md) | Read and print objects with source occurrences | 007 and 008 |
| [CTK-CL-010](../CTK-CL-010--common-lisp-semantic-compiler/index.md) | Binding analysis and closure plans | 009 |
| [CTK-CL-011](../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/index.md) | Executable bytecode and persistent interactive session | 007 through 010 |
| [CTK-CL-RET1](../CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/index.md) | Reconsider the boundary across those clients | Live workload |
| [CTK-CL-RET2](../CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/index.md) | First numeric specialization and shared native scalar interface | Live VM and closed compiler |
| [CTK-CL-012](../../15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/index.md) | Lexical macros, generalized places and file processing | RET2 |
| [CTK-CL-013](../../15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/index.md) | Conditions, restarts and the live debugger | 012 |
| [CTK-CL-RET3](../../15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/index.md) | Review Lisp expansion control and toolkit boundaries | 013 |
| [CTK-CL-014](../../15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/index.md) | Common Lisp numeric tower and arithmetic | RET3 |
| [CTK-CL-014A](../../15/CTK-CL-014A--common-lisp-arrays-and-sequences/index.md) | Common Lisp arrays and sequences | RET3 |
| [CTK-CL-014B](../../15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/index.md) | Common Lisp symbols packages hash tables and types | 014 and 014A |
| [CTK-CL-014C](../../15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/index.md) | Common Lisp streams pathnames and formatted output | 013 and 014A |
| [CTK-CL-014D](../../15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/index.md) | Common Lisp standard library and bootstrap | 014 through 014C |
| [CTK-CL-015](../../15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/index.md) | Common Lisp object system and generic dispatch | 014B and 014D |
| [CTK-CL-RET4](../../15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/index.md) | Review Lisp runtime representations and object protocols | 015 |
| [CTK-CL-016](../../15/CTK-CL-016--general-common-lisp-native-compilation/index.md) | General Common Lisp native compilation | RET4 |
| [CTK-CL-RET5](../../15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/index.md) | Review native runtime and compiler toolkit reuse | 016 |
| [CTK-CL-017](../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/index.md) | Common Lisp system loading and platform integration | RET5 |
| [CTK-CL-018](../../15/CTK-CL-018--common-lisp-release-qualification/index.md) | Common Lisp release qualification | 017 |

## Decision history

- 2026-12-14. Opened the first five engineering tickets and two reviews. The later identifiers reserve work, with detailed scope chosen from measurements at each review. Adjust assignments here when knowledge changes. Preserve superseded decisions and point to their replacements.
- [Baseline blocker census](sources/priority.txt) · [Reproduction](scripts/01-priorities.py)
- 2026-12-15. CTK-CL-007 through 011 passed r6834. The 800-expression replay matched 766, with 34 unsupported names. RET1 saved a cell in direct and escaping FLET, passed r6840 and retained all prior matches. The existing closed Lisp tests bypass the public native wrapper for i64. Bring the first reuse review forward while two consumers are available. RET2 now evaluates the exact scalar boundary with guarded numeric code. Revisit native allocation and stack interfaces after 016.

- 2026-12-15. RET2 unified signed i64 transport for the closed and live clients. The [experiment](../CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation-summary.txt) showed a held-out failure to optimize with two passes. Leave the numeric backend optional, with the standard Mid plan. Redefinition, guard failure and cleanup remain the VM's responsibility.

## Decision for the next implementation ticket

CL-012 closed all 34 gaps from the [800-case replay](../../15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/vm-fixed-set.tsv) and compared three phase histories against SBCL. The local checkpoint passed 276 tests per mode. Repeat the cross-host checkpoint when uu.local resolves again. Full upstream coverage is still open. Proceed to CL-013 using the live callback and transfer boundary in Machine.

The data and library work is split by operation and ownership. Numeric and array representations inform equality, hashing and type membership. Streams feed formatting and file operations. Those capabilities make a larger Lisp-language bootstrap possible. Reserve one review after the condition system, one after CLOS and one after general native code.

## Reading the evidence

- [Registry replay](../CTK-CL-009--common-lisp-reader-and-printer/sources/registry.json) measures graph reconstruction and distinguishes original source from other inputs.
- [Execution replay](../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-guard.json) checks selected original bodies. The case set includes the 435 prior successes.
- [Storage](../CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/sources/after.txt) measures allocations, moves and live code pools under two collection policies.
- [Specialization](../CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation.txt) compares generated expressions against SBCL. These do not count toward ANSI suite coverage.

## Reading copy

The [verified delivery list](sources/remarkable.txt) includes the eight guides and later editions. Use **CTK-CL Common Lisp - First milestone and complete design guides** in `/ai/2026/12/14/Compiler-Toolkit` for the latest reviewed set in one 53-page volume. Earlier separate files remain in same-named Common-Lisp folders. To regenerate the volume, run `scripts/02-volume.py` with a fresh staging directory, then use `remarquee upload bundle` on those Markdown files with `--toc-depth 2` and `--latex-header-file` pointing to `scripts/03-wrapping.tex`.

## Condition system milestone

[CTK-CL-013](../../15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/index.md) added handler search before unwind, programmable restarts, condition objects, basic stream reports and a live debugger. The correction for WARN.14 is in `3166060`. The [reference review](../../15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/reference/01-reviewed-ansi-condition-cases-and-differential-evidence.md) establishes 866 new matches plus 800 previous matches, with no shared IDs. The x64 checkpoint also passed the Workbench consumer. The local scheduler could not run the AArch64 job.

The [December 15 delivery list](sources/remarkable-2026-12-15.txt) confirms individual guides for every remaining ticket in `/ai/2026/12/15/Compiler-Toolkit/Common-Lisp`. Read the measured edition of CL-013 before starting [RET3](../../15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/index.md). Its first question is whether symbol and code metadata survive longer than the objects that need them.

## Expansion and recovery qualification

[RET3](../../15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/index.md) traced otherwise unreachable names and indexed the bound definitions of package entries. [Checkpoint r6952](../../15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/sources/r3-tailnet.txt) covers CL-012 through RET3 on both native architectures. All 126 items passed. SBCL comparisons used local x64 Gate. The [transport notes](scripts/04-tailnet/01-usage.md) give a scoped route to the two hosts. [The timed comparison](../../15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/sources/timing.csv) measures both correct collectors.

The next implementation is [CL-014](../../15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/index.md). Numeric procedures keep original operands alive through signal dispatch. Methods and table entries introduced in later tickets should either use existing traced fields or declare their outgoing edges at their owning word.

## Arithmetic qualification

[CL-014](../../15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/index.md) implemented the live numeric procedures through `2095bf3`. The [two-host checkpoint](../../15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/n14-checkpoint.txt) passed all 146 items, and the [reference request](../../15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/n14-replay.txt) passed 15 items. The reviewed union now has 2,175 matches out of 21,829 registrations with 509 additions in this ticket. The [coverage report](../../15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/reference/01-exact-numeric-observations-and-reviewed-ansi-matrix.md) distinguishes helper-dependent bodies and independent controls. The dashboard and scheduler can reach both hosts directly over Tailscale, and uu has SBCL for the x64 comparisons.

[CL-014A](../../15/CTK-CL-014A--common-lisp-arrays-and-sequences/index.md) now owns arrays and sequence operations. It must carry active string bounds into PARSE-INTEGER, preserve typed numeric elements across storage, use the split list operations and extend COERCE through the same type dispatch.

## Arrays and sequences qualification

[CL-014A](../../15/CTK-CL-014A--common-lisp-arrays-and-sequences/index.md) implemented logical views, coordinate-preserving adjustment, ranked literals and sequence operations through `9e52217`. [The review](../../15/CTK-CL-014A--common-lisp-arrays-and-sequences/reference/01-reviewing-and-replaying-registered-array-and-sequence-expressions.md) records 3,679 matches, 98 repeated names, 3 unresolved pathname cases and 961 exclusions. The combined reviewed union now has 5,756 of 21,829 names. The [replay](../../15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/a14-reference-all.txt) passed all 21 items. The [checkpoint](../../15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/a14-checkpoint.txt) passed 166 and the readtable follow-up passed 149. The published report is go-go-parc `95e45ac`.

[CL-014B](../../15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/index.md) needs the existing shared equality worklist, visible string contents, physical type bounds and the current symbol lifetime rules. A hash code compatible with EQUALP must agree for active vectors whose inactive contents differ.

## From data and I/O through library qualification

| Ticket | What the next implementation can use | Paired union | Reproduction | Vault |
| --- | --- | ---: | --- | --- |
| [CL-014B](../../15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/index.md) | Type membership, class names, symbol and table identity | 7,652 | [r7033](../../15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/b14-all.txt) and [r7068](../../15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/b14-checkpoint-2.txt) | `cf3f2ee` |
| [CL-014C](../../15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/index.md) | Stream operations, logical pathname handling, formatting and readable output | 8,812 | [r7130](../../15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/c14-all2.txt) and [r7123](../../15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/c14-checkpoint2.txt) | `d3df693` |
| [CL-014D](../../15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/index.md) | Lisp library, macro and compiler bindings, LOOP plans, nominal structures, file initializers and linked graphs | 13,999 | [r7247](../../15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/d14-all-wait.txt) and [r7240](../../15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/d14-checkpoint.txt) | `f9c239d` |

CL-015 must share the type graph and nominal class identities, preserve live calls and reload into a fresh world. Compare direct and cached selection using equal result packets under changes to methods and class precedence. Include the cost of the new standard protocol definitions at construction. CL-014D measured [startup through first use](../../15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/cl-library-graph.csv) on uu.

## Object protocol qualification

[CL-015](../../15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/index.md) completed [checkpoint r7401](../../15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/cl15-r7401.txt) and [historical replay r7407](../../15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/cl15-r7407.txt). Its [benchmark report](../../15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md) measures compilation, load and execution on the same host. The vault article is `12f8e20`. Standard objects have revisioned layouts. At the end of CL-015, conditions still used alternating name and value fields. The two most recent selections are reused per generic under definition guards.

RET4 should compare these representations, measure retention across class edits and test shared reachability observations in the Scheme compiler. CL-016 needs independent evidence for calls and live roots. CL-017 must also account for the 26 unavailable bindings visible from DOCUMENTATION.FUNCTION.T.9.

## Runtime and object review

[RET4](../../15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/index.md) completed [checkpoint r7540](../../15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/ret4-checkpoint.txt) and [cumulative replay r7549](../../15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/ret4-replay.txt). The selected runtime at `0a88cf6` shares effective field construction. Conditions keep immutable local field orders. Standard assignments revalidate their destination after a Lisp callback. Method plans use the precedence arrays involved in the original search. A collector experiment compared all 4,096 directed three-vertex graphs with their root sets on Common Lisp and both Scheme lowerings. The [decision record](../../15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md#findings-after-integration) explains the time and storage costs. The vault article is `c11cd68`. CL-016 must preserve identity, rooted arguments, pending values and effect order across generated calls.

[CL-016](../../15/CTK-CL-016--general-common-lisp-native-compilation/index.md) qualified the general native implementation on x64 and arm64. [Checkpoint r8518](../../15/CTK-CL-016--general-common-lisp-native-compilation/sources/cl16-resume.txt) passed 2,655 obligations and [replay r7792](../../15/CTK-CL-016--general-common-lisp-native-compilation/sources/cl16-replay.txt) passed 42,612. [The paired study](../../15/CTK-CL-016--general-common-lisp-native-compilation/sources/42-paired.txt) found a 0.729 ratio for guarded calls versus general native and 2.182 for the combined native path versus verified bytecode. The VM remains the default. RET5 needs to account for repeated activation traffic as well as compiler work. See go-go-parc `5472576`.

## Native architecture review and release candidate

[RET5](../../15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/index.md) reduced redundant native calls and input transfers and introduced shared slot placement. The combined implementation used 0.6161 of the original native time across the eight paired workloads on the repeated measurement. Its time relative to the VM was 1.6919. Keep the bytecode default. [Combined replay r8054](../../15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/ret5-replay.txt) and [checkpoint r7994](../../15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/sources/ret5-checkpoint.txt) passed. Read the [published report](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-RET5%20-%20Stable%20slots%20and%20native%20call%20boundaries%20in%20Common%20Lisp%20and%20Scheme.md) for the separate Scheme and Lisp publication protocols.

The [system integration](../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/index.md) and [release qualification](../../15/CTK-CL-018--common-lisp-release-qualification/index.md) tickets use this result as a starting point. The native backend is opt-in. A successful compiler checkpoint does not decide the standards or deployment claims of CL-018.

## Follow-up work from running real systems

The release evidence is tied to production code at `d088918`. Preserve that point for the four ordered registry runs, the platform matrix and the system measurements. The first complete VM run on AArch64 produced 21,818 matching packets for 21,828 active tests. A mismatch requires examination of the language rule, the form, its arguments and the reference. It does not automatically establish an implementation bug. Conversely, running the entire registry can miss failures that require a long-lived world, a real stream, or an actual build.

| Ticket | Reproduction | Decision to justify |
| --- | --- | --- |
| CTK-CL-RET6 | Loading the saved ASDF application linked 1,043 units and used one in two calls | Which entry should cause a unit to be linked, and who owns the executable when calls nest? |
| CTK-CL-019 | With all 8,192 words live, a prepared condition entered a handler whose first allocation and cleanup could not complete | How can a bounded world deliver a useful storage condition without exceeding the stated maximum? |
| CTK-CL-020 | A line break changed a printed Space to Newline on a real file. Case conversion changed a symbol's length. | How can the printer preserve token boundaries and identity under the active readtable? |
| CTK-CL-021 | A macro handled its own parse error but file compilation still reported failure to ASDF | Which dynamic extent owns a diagnostic and what can a caller safely load? |
| CTK-CL-022 | Three ten-iteration sums each completed 31 fast arithmetic operations and made 104, 64 and 18 native requests respectively | Can a guarded scalar loop keep its private state in generated code through local jumps and commit once? |

The reliability tickets can proceed independently against the same candidate. The optimization ticket consumes the activation interface in RET6. The combined build must repeat the affected whole-system checks, including the earlier storage witness with its new expected outcome. Record which historical assertions change and preserve the candidate logs. Only measurements of the combined build can establish its costs.

## Separating a release decision from the next optimization

CL-017 completed the system-loader milestone at `0da613b`. The frozen CL-018 build ran all four ordered registries in r8844. Each produced 21,818 matches, ten discrepancies and two upstream omissions from 21,830 registrations. The long CL-PPCRE jobs remain independent obligations. An aggregate pass count does not establish complete ANSI conformance.

| Completed study | Source or evidence | Measured decision | Published chapter |
| --- | --- | --- | --- |
| System integration | `0da613b` | Eight direct runs completed both file groups, the character comparison and both ASDF test actions. Repeat the original explicit preload case with the integrated compiler. | [CL-017](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-017%20-%20Compiling%2C%20loading%20and%20restoring%20Common%20Lisp%20systems.md) |
| Activation | `d1d11ad` | Keep the optional entry policy. It defers cold work but can charge it to the first request. | [RET6](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-RET6%20-%20Compiling%20a%20Common%20Lisp%20program%20when%20it%20is%20first%20called.md) |
| Evidence | `e9d46aa` | Include declared ticket scripts in the Gate fingerprint and recheck the historical suites. | [RET7](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-RET7%20-%20When%20a%20compiler%20test%20result%20belongs%20to%20another%20program.md) |
| Storage | `6d2adb3` | Protect 44 words within a bounded heap for the measured recovery paths. Share the session's result reader. | [CL-019](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-019%20-%20Recovering%20from%20allocation%20failure%20in%20Common%20Lisp.md) |
| Readable data | `5a1aa5f` | Preserve token boundaries and reversible case. Report the tested floating-point domain separately. | [CL-020](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-020%20-%20Reading%20back%20printed%20data%20in%20a%20Common%20Lisp%20compiler.md) |
| Diagnostics | `9838d8e` | Attribute diagnostics to the active compilation extent. An inner handler can consume its own error. | [CL-021](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-021%20-%20When%20a%20macro%20handles%20an%20error%20during%20Common%20Lisp%20compilation.md) |
| Integer control flow | `462e514` | A 256-element inline norm took 5.024 µs compared with 2,842.84 µs under ordinary native execution. A call to the same formula in another function still took 3,959.44 µs. | [CL-022](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-022%20-%20Compiling%20Common%20Lisp%20loops%20as%20guarded%20native%20control%20flow.md) |

The combined assessment is CTK-CL-023. Its production identifier is `68463ac`. Compare physical invocation counts as diagnostics and preserve the identity of every tested input. Re-run the real applications, resource experiments and release checks with the new components together. A private source delivery would concern trusted synchronous programs on Linux x86-64 and AArch64. The VM remains the default.

CL-024 proceeds separately from the candidate. Test direct calls of closed arithmetic definitions using the existing interval proof. Validate redefinition, observation, collection, cold call selection and image restoration. Then reassess the proof, activation and guard boundaries in RET8. A toolkit abstraction needs evidence from more than this use. Report any measured burden of a shared design as well as its useful effects.
