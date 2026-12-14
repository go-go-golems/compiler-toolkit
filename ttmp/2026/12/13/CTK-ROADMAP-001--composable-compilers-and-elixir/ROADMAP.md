---
Title: Compiler toolkit roadmap and restart guide
Ticket: CTK-ROADMAP-001
Status: active
Topics: [tooling, js]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Scope, dependencies, experiments and integration rules for ten compiler projects."
LastUpdated: 2026-12-13T10:30:00-05:00
WhatFor: "Coordinate independently useful changes across the toolkit, JS, workbench and Elixir."
WhenToUse: "Read first after a context reset or before changing a shared boundary."
---

# Composable compilers and Elixir

**Start here after a context reset.** The initial design snapshot is `39f7e27273752a68f8c15fa5d14773a6a43711e2` on 2026-12-13. The table records dependencies. Use the implementation checkpoint below and the child diaries for actual delivery status.

Read the [parent design](design-doc/01-component-boundaries-and-migration-decisions.md) for interface decisions and [parent tasks](tasks.md) for integration progress. For any row below, open its design, then use its sibling `tasks.md` and latest `log/` entry to determine the next action. Recheck the actual tree, especially when several tickets have landed since this snapshot.

## Latest integration at 05f5e6a

- [#110](https://github.com/go-go-golems/compiler-toolkit/pull/110) consolidated the ten workstreams and the [JS coverage audit](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/test262.md). The companion report in go-go-parc is `CTK-ROADMAP-001` at `8f83d13`.
- [#112](https://github.com/go-go-golems/compiler-toolkit/pull/112) classified all 21,829 registered ANSI cases, then added immutable cons cells, quoted data and list operations. The [per-name transition report](../CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/transitions.json) records 146 retained and 86 new direct observations. Seventeen additional matches use helper definitions. The [HyperSpec index](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-reference.md) distinguishes syntax from execution and documents the separate local probes. [The local run](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-forms.txt) passed all 91 workspace tests per mode, the full inventory and typechecking. [r5668](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-r5668.txt) confirmed 91 per mode on x64 and AArch64.
- [#111](https://github.com/go-go-golems/compiler-toolkit/pull/111) replaced the Scheme dispatcher with direct calls, self-loop edges and typed table calls. [CTK-SCHEME-006](../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/index.md) measures 48.2% less dynamic arena allocation and 27.4% fewer Wasm bytes across 55 SICP programs. [The final local run](../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources/variadic.txt) passed all 82 cases per mode after the unused variadic initializer repair. This includes the 1,240 Chibi observations both in isolation and in one program. [r5672](../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources/r5672.txt) confirmed 82 tests in each mode on x64 and AArch64.

[The full merged x64 JS request](sources/js-r5572.txt) completed all 220 scheduled items on uu in 117:43. The tests reported 769 passes with checks off and 662 with checks on, with 14 skips in the latter mode. The earlier timeouts and earlier two-host checks below describe separate snapshots.

### Follow-up work

- [CTK-RUN-001](../CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/index.md) examines a native tail-transfer regression. On the same uu lane the SICP compiler example took 189.46 microseconds with the original dispatcher and 487.06 microseconds with specialized functions. The diagnostic ordinary-call version took 126.59 microseconds but cannot provide proper tail recursion. See the [interleaved results](../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources/scm-paired.jsonl).

- Investigate JS register allocation cost on the Acorn and React fixtures. These measurements describe the current cost and do not establish a regression.
- Keep Common Lisp, JVM and eBPF expansion separate from the consolidation. Among original single-hint ANSI candidates, 348 string and character cases now exceed the 303 remaining list cases.
- Keep the underlying reference and coverage data in [CTK-COVERAGE-001](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/index.md). Historical counts below refer to earlier snapshots.

## Integrated tree at 5490a1b

The [integration review](sources/integration-review.md) traces the ten workstreams through their current code, test clients and measurements. JS, Typed, the C and JS workbench adapters, Mid program execution and sequential Elixir are merged. The RTQ experiment selected direct Mid for Elixir. Use the review and current tasks before acting on the historical baseline below.

- [Chibi](../CTK-SCHEME-005--implement-r7rs-small-scheme-through-the-complete-chibi-suite/index.md) matches all 1,240 observations in both local modes, in isolation and in one original-source Mid program. The separate [textbook run](../CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/index.md) compares 55 selected SICP programs on Mid, Wasm and native x64 with Guile.
- [Common Lisp](../CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/index.md) matched SBCL on 127 original expressions, including the original 24 translations. The 21,829-name inventory is a separate count.
- [r5182](sources/js-r5182.txt) and [r5175](sources/js-r5175.txt) timed out in x64 JS. The [merged-tree request](sources/js-integrated.txt) subsequently [passed all 220 x64 JS items](sources/js-r5572.txt). The [ticket-only configuration](gate/68-js-timeout.ts) preserves the test selection and requirements.
- Scheme's remote checkpoint r5568 and the broad compiler checks are independent of these JS results. Follow the [integration diary](log/01-roadmap-diary.md) for scope and gate IDs.

### Final integration evidence

The [73-item handoff check](sources/handoffs.txt) covers JS emission, control flow and linking, both optimization clients, the host API, Mid, Elixir and runtime collection. The [60-item public API check](sources/public-api.txt) includes distribution, QuickJS, toolkit, workbench, C and scheduler checks. Both passed locally. The JS, Mid, RTQ and native Elixir child tickets contain the corresponding review entries.

The earlier [r5162](sources/rtq-r5162.txt) passed 656 items. [r5385](sources/coverage-r5385.txt) passed both JS hosts, including program and collection checks, and failed C and JVM checks. Both requests predate the extraction of the persistent native instance used by Elixir and JS. The [Test262 inventory](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/test262.md) records what the separate language selection covers.

## Language implementation handoff · 2026-12-13

Consult [CTK-COVERAGE-001](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/index.md) for language references, upstream denominators and gaps. The first inventory distinguishes ANSI registry entries from the translated cases that exercise the Common Lisp calling convention.

Start new frontends at the public toolkit and `mid.program`. Since the baseline below, JS source generation and optimization have been split. JS and the workbench exercise the pipeline and parameter APIs. SSA construction now lives in `tk.std.ssaBuilder`. The host entry points in `ctk-run` accept prepared Mid. RTQ checking takes a declaration catalog and the layouts belong to checked definitions. [The term comparison](../CTK-RTQ-001--runtime-language-separation/design-doc/01-testing-rtq-with-two-object-models.md#decision-after-the-native-experiment) selected direct Mid for Elixir. Follow each child diary for the exact revisions covered by the local and distributed gates.

| Study | Observation | Implementation |
|---|---|---|
| [Scheme](../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/design-doc/01-compiling-scheme-with-the-compiler-toolkit.md) | Separate tail callers lost the enclosing addition in seven cases. After `94542b6` both strategies agreed with Guile on all 16 x64 cases. | [Lexical core](../CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/index.md) with source spans, lexical identity and closures |
| [Common Lisp](../CTK-CL-001--port-common-lisp-to-compiler-toolkit/design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md) | A visible action between catches detected a bad destination. The single-function prototype passed 30 SBCL comparisons on each engine. | [Cross-function transfers](../CTK-CL-002--cross-function-common-lisp-values-and-exits/index.md) with pending values distinct from cleanup results |
| [JVM](../CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/design-doc/01-from-jvm-bytecode-to-mid-and-back-to-verified-class-files.md) | Stack joins became block parameters. Three generated classes verified. A verifier accepted a deliberately wrong arithmetic instruction. | [Class files and integer methods](../CTK-JVM-002--implement-a-java-21-class-file-frontend-and-scalar-jvm-backend/index.md) with independent frontend and backend tests |

The reusable unit is a typed control edge with explicit arguments. The JVM assigns these arguments positions on a stack or in locals. Scheme must preserve an enclosing continuation. Common Lisp must preserve a result count and a dynamic destination. A universal call protocol would impose unrelated costs on the other clients. Keep the language rules local. Use the same Mid verification, root placement and native calling conventions where those semantics suffice. Exercise any new shared primitive with the second consumer before moving it into the toolkit.

## Merged implementation baseline · 1aa481b

Use the earlier checkpoints below as history. [Elixir integration](sources/merged-baseline.txt) passed the scoped 33-item checkpoint r4986. The frontend and its gate configuration landed locally in `14aaef4`. Workbench tickets WB-002 through WB-004 now provide native inspection, pass comparison and links from RV32 output to emitted values. Use these views when adding session controls.

1. JS-RESTRUCTURE-001 now includes the [native source driver](../../../../../apps/js/tools/native-compiler/entry.js). Preserve outline, function addresses and profile keys across source and listing import. Separate compilation from module instantiation.
2. JS-RESTRUCTURE-002 shares lowering and runtime construction between two schedules. Whole-program optimization has global facts and profile feedback. Streaming declares every closure before emitting generic bodies one at a time. Keep that release point. Coordinate [APPS-010](../CTK-JS-APPS-010--native-compiler-instrumentation-and-scalability/index.md) stage measurements here. APPS-011 concerns suspended JS execution, separate from reusing a compiler stage.
3. Prototype API-001 with a real optimization switch during these cuts. Use Typed as the second client, then drive the remaining WB-001 controls from the same definitions. Compare a fresh baseline, a derived variant and a restored baseline, checking actual graph runs.
4. STD-001 starts at [VariableSsa](../../../../../packages/mid/src/variable-ssa.ts), already shared by Ign and Mid since `b06b2e8`. Review toolkit placement and edge liveness. Preserve the updater used for GC repair.
5. Continue MID-001, RTQ-001 and ELIXIR-002 against the program and term contracts below. Keep the decision on extracting RTQ conditional on the two implementations.

## First implementation checkpoint · 2026-12-13

Three workstreams started in parallel on `39f7e27` while the other worktree polished the JS compiler. The implementations are in this working tree. There is no merge or commit yet.

| Ticket | Working result | Next decision |
|---|---|---|
| [01 Architecture](../CTK-ARCH-001--architecture-experiments/design-doc/02-measured-decisions-for-lowering-sessions-browser-inspection-and-terms.md) | A typed lowering table, stage graph timings, worker and CLI documentation, esbuild reach and a term layout probe | Use existing graphs for individual sessions. Keep JS exits local. Test block-argument transfer on two real lowerings before changing the toolkit. |
| [06 Workbench](../CTK-WB-001--workbench-for-multiple-languages/log/02-workbench-implementation-diary.md) | [Build the JS page](../../../../../apps/workbench/README.md) for source, bytecode, Ign, diff and execution. The existing C page and both JS examples passed browser smoke tests. | 05 should generate the controls and documentation now implemented directly. Full TJS requires a browser-safe profile reader and injected RTQ sources. |
| [08 Elixir](../CTK-ELIXIR-001--executable-elixir-frontend/log/02-elixir-frontend-implementation-diary.md) | [Run a module](../../../../../apps/elixir/README.md) with ordered matching, guards, case and self tail calls. Twenty-one live outcomes agreed with BEAM. | Give 09 the tail-sharing fixture. Cross-function tail calls, native code and collection belong with 10. |

The shared workbench trace printer now serves C, JS and Elixir. Avoid a second shell or a new stage cache. Read [the evidence](../CTK-ARCH-001--architecture-experiments/design-doc/02-measured-decisions-for-lowering-sessions-browser-inspection-and-terms.md) before designing CTK-API-001. A full Acorn timing process exhausted the standard heap, even on the fresh-build side. Keep the large-program batch path able to release intermediate IR.

The JS branch had advanced to `e94e131` at the path comparison. None of its tracked or untracked paths intersected this implementation at that snapshot. Integrate the JS polishing work before 02 and 03 move files. Recheck the public browser export, the new compiler tools and the existing SSA helpers at the integrated revision. Regenerate the gate fixture after combining workspace edits.

[Scoped x64 checkpoint r4894](../CTK-ARCH-001--architecture-experiments/sources/checkpoint2.txt) passed all 58 items. [First implementation log and verdicts](log/01-roadmap-diary.md#step-3-first-parallel-implementation)

## What the user wants

Make it easy to build, inspect, change and compare compilers. Use the growing JavaScript engine to expose real pressure on the toolkit. Add a sequential Elixir frontend as an independent customer with very different semantics. Bring interactive experimentation back into the workbench. Work in substantial end-to-end tickets. A ticket may contain multiple commits and intermediate breakage. Migrate callers directly and remove displaced APIs and implementations. The user explicitly permits hard cutovers. Preserve observable program behavior and saved user work.

The preferred JS API uses a small fluent grammar of composable components, ordinary lambdas, fragments, useful diagnostics, inspectable definitions, configurable parameters and static or contextual `.doc()`. Use a DAG for dependencies and direct mutations inside a transformation. A short literal definition is still a good way to define a simple op. Do not create a new scripting language. Agent tools and an eval console are outside the project.

## Portfolio and integration order

Numbers are navigation aids. A dependency below means a decision or artifact the consumer needs, not permission to start reading or prototyping. The first implementation group was 01, 06 and 08. Coordinate 02 and 03 with the JS branch. Avoid simultaneous edits to the same shared file.

| Order and design | Deliverable | Handoff or dependency |
|---|---|---|
| 01 [CTK-ARCH-001](../CTK-ARCH-001--architecture-experiments/design-doc/01-deciding-which-compiler-apis-to-share.md) | Architecture experiments | Decisions for 03–06 and 09. Publish each result when ready. |
| 02 [CTK-JS-RESTRUCTURE-001](../CTK-JS-RESTRUCTURE-001--javascript-frontend-and-host-execution/design-doc/01-from-source-and-listings-to-executable-ign.md) | JavaScript frontend and host execution | Agree on Program, Ign and function keys with 03. Feeds 06. |
| 03 [CTK-JS-RESTRUCTURE-002](../CTK-JS-RESTRUCTURE-002--javascript-optimization-and-lowering/design-doc/01-splitting-whole-compilation-around-tjs-contracts.md) | JavaScript optimization and lowering | Preserve the 02 boundary. Feed proven needs to 04 and 05. |
| 04 [CTK-STD-001](../CTK-STD-001--shared-compiler-algorithms/design-doc/01-ssa-construction-and-liveness-over-block-parameters.md) | Shared compiler algorithms | Use real Ign and Mid clients. Coordinate SSA edits with 02 and 07. |
| 05 [CTK-API-001](../CTK-API-001--composable-compiler-api/design-doc/01-definitions-sessions-parameters-and-documentation.md) | Composable compiler API | Adopt in JS and Typed after the graph experiment. Feeds 06. |
| 06 [CTK-WB-001](../CTK-WB-001--workbench-for-multiple-languages/design-doc/01-adding-javascript-to-the-existing-workbench.md) | Workbench for multiple languages | Prototype on today's browser entry. Finish controls against 05. |
| 07 [CTK-MID-001](../CTK-MID-001--mid-program-construction-and-execution/design-doc/01-building-and-running-mid-programs-across-frontends.md) | Mid program construction and execution | Consume 04 where relevant. Supply one Mid artifact to 09 and 10. |
| 08 [CTK-ELIXIR-001](../CTK-ELIXIR-001--executable-elixir-frontend/design-doc/01-from-quoted-elixir-to-ordered-pattern-matching.md) | Executable Elixir frontend | Start on current toolkit. Supply executable semantics and cases to 09 and 10. |
| 09 [CTK-RTQ-001](../CTK-RTQ-001--runtime-language-separation/design-doc/01-testing-rtq-with-two-object-models.md) | Runtime language separation | Decide RTQ or direct Mid with 07 and 08. Package extraction is conditional. |
| 10 [CTK-ELIXIR-002](../CTK-ELIXIR-002--native-elixir-compilation/design-doc/01-terms-calls-and-collection-in-compiled-elixir.md) | Native Elixir compilation | Requires 07, 08 and the 09 decision. Independent of the full UI. |

### How the pieces fit

```text
JS source → scopes → bytecode ← V8 listing import
                        ↓
                       Ign ──→ host execution and profile recording
                        ↓
                  TJS and guards → JS runtime and linking ─┐
                                                         ↓
Elixir → quoted forms → ordered matches → Ex → terms → Mid program → backend
                                           ↓             ↑             ↓
                                       Ex eval         C, Wasm       runner

Toolkit definitions, passes, analyses and provenance support every path.
The workbench asks a compiler worker for views of artifacts and selected traces.
```

Typed remains a second session client with its own RV32 path. Query, Tensor and the Game Boy compiler keep their domain-specific outputs. A language can use the toolkit without adopting Mid, RTQ, a browser or a fixed stage sequence.

## Baseline to recover before making decisions

* **Core.** Read [toolkit README](../../../../../packages/toolkit/README.md), [guide](../../../../../packages/toolkit/docs/guide.md), [design `2](../../../../../packages/toolkit/docs/design.md) and [public API](../../../../../packages/toolkit/src/index.ts). Existing mechanisms include `tk.frag.edges`, typed builders, op evals, `tk.analysis`, `tk.std.dataflow`, `tk.view.graph`, `tk.lower`, `tk.seq`, `tk.graph` and instruments. The present graph caches by declared dependencies. [Typed](../../../../../apps/typed/src/compiler.ts) already uses it. Sessions, retention policies and rich docs in these designs are proposals.
* **JS.** At the baseline the 66 TS sources have 22,661 lines and the runtime has 18,826 RTQ lines. `front/generate.ts` has a 1,734-line class. `whole.ts` has 2,209 lines, including 693 in `wholeFunction` and 582 in `lowerWholeBody`. The root entry re-exports 200 runtime names. Split along ownership of state and observable behavior. No target file length or package count.
* **Two JS policies.** The host can restart eligible effect-free calls. A whole program must continue after prior effects. A failed guard after a getter cannot repeat the read. A miss handler that returns can invalidate a previously known field. Keep the original throw destination and exact live values. JS-specific reasoning belongs in TJS, where that information still exists.
* **Runtime.** RTQ combines a compiler for builtin functions with V8-shaped tags, maps, globals and GC. Mid already has precise and conservative root handling. A general root pass does not decide how to recognize an Elixir pointer or traverse a cons cell. Keep each heap's representation and scanning policy explicit.
* **Elixir.** A local `Code.string_to_quoted!` probe returned a `when` head and a list containing a `|` node for a guarded cons clause. It establishes a parser entry, not macro expansion. Start with a build-host parser and explicit normalization. Run trusted examples through Elixir for differential evidence. Browser editing of arbitrary Elixir source is a separate parser deployment question.

## What survived from IR Workbench

The sibling checkout is `../../2026-11-24--compiler-workbench` from repository root, branch `research/r5` at `1a40417` when reviewed. The toolkit came out of IRWB-143. Typed, Tix and Q1 have ports in this tree. The [CTK-026 inventory](../../07/CTK-026--packages-workbench-and-apps-workbench-a-self-contained-compiler-workbench-page-for-ctk-c-ported-from-irwb-compiling-for-real-in-the-browser/design/01-design-the-ctk-compiler-workbench.md) records the shell port. [packages/workbench](../../../../../packages/workbench/README.md) owns projects, overlays, worker protocol, dock, views and packaging. [apps/workbench](../../../../../apps/workbench/README.md) supplies the C integration, libc and runners.

Read the old `site-src/dsl.js` for cells, `ui.param`, panels, fragments, annotations and `ui.plan`. Its 1,702 lines refer directly to global UI state and a different program model. Reuse the interaction patterns through a real JS project in the present shell. Keep dynamic docs in the worker and send plain display data. Preserve the offline page and its existing script restrictions. The earlier framework of certificates and obligations was deliberately retired.

## Original experiments and decision criteria

The [import census](scripts/01-imports.mjs) and [recorded output](sources/imports.txt) are structural observations. Starting from `browser.ts` reaches 16 JS modules. From `whole.ts` it reaches 50. The direct Node imports on the latter path are in RTQ source I/O and profile recording. Simulating two cuts from `rtq/check.ts` reduces its closure from 11 to 3 files but leaves cycles between classes and heap, and GC and lib. This argues for passing declarations into checking. It cannot establish browser compatibility, checker correctness or runtime cost.

| Question | Smallest experiment | How to decide |
|---|---|---|
| Do we need richer lowering? | Lower arithmetic, a guard and a property miss with existing helpers, then compose the same cases | Share only the mechanism useful across clients. Retain JS continuation policy locally. |
| How much graph state should survive? | Change only inlining policy on a small function and a real program, then request two targets | Compare executed stages, retained artifacts and peak memory. Batch builds may release expensive inputs. |
| Can the shell serve JS? | Execute a browser-supported function and inspect Ign without Wasm | Move runner selection and settings to frontend descriptions. Full TJS in the browser is a separate result. |
| Can docs drive actual tools? | Resolve a guard and an inline parameter in a worker and CLI | Require useful text without a selection and precise links with one. Keep display code outside toolkit. |
| Should RTQ leave JS? | Express the same term primitives with direct Mid and RTQ | Extract only if both heaps remain intelligible and testable. Direct Mid is a complete outcome. |

## Prior research to retain

The [Mid audit](../../12/CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) distinguishes broad imports from actual semantic coupling. Its follow-ups have implementation reports. Use [CTK-047](../../12/CTK-047--composable-ir-definitions-and-lowering-boundaries/index.md) for private definitions and closing extensions, [CTK-048](../../12/CTK-048--control-flow-transformations-with-exceptional-successors/index.md) for protected splits and [CTK-049](../../12/CTK-049--effect-and-dataflow-contracts-for-speculation/index.md) for returning misses. Keep their counterexamples. [CTK-JS-050](../../12/CTK-JS-050--share-javascript-property-facts-across-access-iteration-and-construction/index.md) investigates shared property facts. Coordinate new analysis work with its current state.

## Validation and landing

Use the repository's [agent instructions](../../../../../AGENTS.md) and [gate guide](../../../../../tools/gate/docs/user-guide.md) chapters 1 and 8. Before writing feature tests read the [playbook](../../../../../tools/gate/docs/playbook-feature-tests.md). Record the branch starting commit separately for every workstream. The historical snapshot above is not a universal gate base.

```sh
docmgr ticket resume --ticket CTK-ARCH-001
npm run gate -- plan test --base <branch-start>
npm run gate -- test --base <branch-start>
npm run gate -- checkpoint --base <branch-start>
```

Replace the placeholders with the recorded commit. Use ticket-local gate scripts for new suites, minima or engines and promote required definitions before integration. Use native targets by default. Explicit requests are required for interpreter or RV32 emulator gate engines. The coordinator owns PR and combined-branch verdicts, including narrowed checkpoints for isolated changes under repository policy. Shared Mid or lowering changes retain reached real-world workloads. Preserve suite counts and behavior, differential results, example and benchmark checksums. Do not gate on identical generated code. Use the documented timing protocol on uu through `tools/bench/uu.sh` and record size, speed and memory findings separately.

Public toolkit changes require source and type tests, both checks modes, distribution and QuickJS coverage through the gate, and guide updates. Keep ES2022, erasable TS, dependency-free core and single-line imports. Run long jobs in tmux. Use local docmgr tickets for diaries, probes, evidence and exact failures. Do not read environment variables or secrets without asking.

## Restart and completion

1. Find the relevant row. Read its design, last diary entry, remaining tasks and current source symbols. Check for intervening changes with `git status --short` and path-scoped history.
2. Confirm incoming artifacts and the decision still open. If a prerequisite experiment rejected an idea, carry its evidence into the dependent design before coding.
3. At a handoff record the actual API, chosen alternative, baseline and result, gate ID and scope, commit, outstanding risk and next action. Link the evidence here if it changes another ticket. Keep the child's task list authoritative for local progress.
4. Close the program when the reorganized JS paths preserve behavior, JS and Typed exercise the public grammar, the workbench handles C and JS, and sequential Elixir runs through its own IR and native compilation. A documented decision against shared RTQ counts as resolution. Experimental UI extensions are optional.

## Later

- Full macro expansion, OTP, processes and distribution require a distinct Elixir runtime program.
- A universal dynamic-language IR or collector has no demonstrated common representation.
- Autotuning and equality saturation need separate optimization research and reproducible cost measurements.
- Agent tools, a general plugin registry and a new async scheduler lack a requirement in this migration.
