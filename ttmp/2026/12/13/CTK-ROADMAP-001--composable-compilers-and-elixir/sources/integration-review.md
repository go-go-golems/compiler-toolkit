# Integration review at 5490a1b

The ten workstreams cover three distinct questions. Which artifacts retain their identity through a compilation session? What can be passed to a second frontend? How does the result reach an executable target? The following review follows the public calls and records the tests that would expose a broken boundary. The [roadmap](../ROADMAP.md) remains the design index.

## Source identity and optimization in JavaScript

The two entry paths meet at `Program`. The source generator in `apps/js/src/front/generate.ts` emits the program. The V8 path in `import-program.ts` reconstructs reachable functions from the listing and source. `browser.ts` exports the frontend, `ModuleSession`, the instruction decoder, `functionKey`, translation and the host runtime. Node-specific capture stays outside that entry. The workbench imports the browser entry for compilation and the pipeline entry for the optimizer. There is no `apps/js/src/whole.ts` entry to maintain alongside the new phases.

The translation in `apps/js/src/translate.ts` assigns variables to the accumulator, receiver, arguments, context and register file. It records exceptional as well as normal successors. The common SSA implementation can insert block parameters after seeing a back edge. Mid uses the same implementation through `SsaBuilder extends VariableSsa` in `packages/mid/src/ssa.ts`. Mid supplies the type and zero initialization of each local. Requiring the toolkit to choose the initial value would incorrectly impose Mid's local semantics on Ign.

`apps/js/src/whole/session.ts` accepts a frontend function. The graph contains a source, Ign, training selection, profile, specialized TJS, optimizer settings, optimized TJS and linked program. The optimizer owns a clone of the specialized module. The linked Mid result belongs to the graph until copied. This ownership rule allows the workbench to compare two settings. Sharing a mutable specialized module across variants would let the first invocation remove calls that the second needs to inspect.

The independent passes in `whole/optimize.ts` include inlining, virtualization, access splitting, load elimination and retyping. `whole/guards.ts` and `whole/resumes.ts` preserve the transition to generic execution. A property lookup with effects must not execute again merely because a later guard failed. Review `apps/js/test/map-effects.test.ts`, the profile instrumentation tests and the linking tests together. The isolated [flow and link receipt](../../CTK-JS-RESTRUCTURE-002--javascript-optimization-and-lowering/sources/js-split2.txt) passed 24 and 12 tests respectively in each checks mode.

## Two clients of the public API

| Edit or query | Reusable state | Work demanded by the next read | Check |
| --- | --- | --- | --- |
| JS `maxCallee` edit | Ign, profile and specialized TJS | Clone and optimize, then link only on demand | `apps/js/test/session.test.ts` |
| JS change to training | Ign | Profile and specialization, then downstream stages on demand | Same test with a second session kept alive |
| Typed pipeline edit | `project` and `r0` | Clone the typed module, apply the chosen pipeline, then select RV32 if requested | `apps/typed/src/compiler.ts` and `apps/typed/test/passes.test.ts` |
| JS guard help | Existing specialized value and operation metadata | Compute a serializable description and operand IDs | `Tjs.opNamed('untag_int32').help({ value })` |

The JS session regression requires run counts of 1, 1, 1, 3, 0 for Ign, profile, specialization, optimization and linking after the original budget, a zero budget and restoration. It compares variants to independent compilation and verifies that the second session retained its result. The Typed client uses `tk.graph` and `tk.pipeline` with a different stage graph. Its pipeline clones `r0` before applying the passes in `apps/typed/src/passes/pipelines.ts`. Both clients consume graph and pipeline facilities. Their IRs, stage names and target choices remain local. See [the API release evidence](../../CTK-API-001--composable-compiler-api/sources/choice-release.txt) for the distribution and QuickJS runs.

## Browser, Mid and execution

The browser uses separate adapters. `apps/workbench/src/worker.ts` serves the C adapter and `apps/workbench/src/js/worker.ts` serves the JS adapter or runs a payload. `js/compiler.ts` owns the source match and rejects stale artifacts after a failed compile. `js/pipeline.ts` obtains the profile, records changes to settings and requests optimized TJS under instrumentation. The test at `apps/workbench/test/pipeline.test.ts` connects a changed hot call to the same source and profile. `apps/workbench/test/js.test.ts` checks that offsets from a second module refer to that module's source. The compiler worker can therefore retain live IR objects while the page receives ordinary trace data.

`packages/mid/src/program.ts` owns function declaration, definition and module metadata. An application can supply a complete program to `@go-go-golems/ctk-run`. Binary decoding is unnecessary on the direct Mid path. The [host cutover evidence](../../CTK-MID-001--mid-program-construction-and-execution/sources/mid-hosts-final.txt) cross-checks Wasm, browser and native clients and their dependencies.

## Runtime and Elixir

The Elixir frontend lowers ordered clauses and bindings to Ex. The native client in `apps/elixir/src/native.ts` passes the program to `nativeInstance` and exposes a session with explicit close. Term layout and collection belong to `apps/elixir/src/mid`. The JS runtime retains RTQ bindings, layout, initialization and source loading in `apps/js/src/rtq`.

The [term experiment](../../CTK-RTQ-001--runtime-language-separation/sources/terms.ndjson) compared 32-bit and 64-bit representations under a moving call. Direct Mid and RTQ both returned `a8` when the live reference was marked and trapped in the unmarked negative control. The direct route used three globals and the RTQ route thirteen. A shared RTQ package would introduce JS-related setup into Elixir without improving this result. The reusable contract is the representation of a live reference across an allocating call.

The [native Elixir measurement](../../CTK-ELIXIR-002--native-elixir-compilation/sources/ctk-elixir1.jsonl) checks 33 demo calls and tail depths through 1,048,576. Specialization reduced demo allocations from 40 to 38. The allocation fixture ran 32,767 iterations and reduced 98,301 allocations to zero. These are different workloads. The latter is an example of complete elimination under favorable conditions.

## Performance and remaining verification

The [three-round native measurement](../../CTK-JS-RESTRUCTURE-002--javascript-optimization-and-lowering/sources/js-restructure2-native.md) reported correct results for startup, Acorn and React SSR. For Acorn the compiler took 319,108 ms in total, of which 127,123 ms were register allocation. React took 153,834 ms with 61,493 ms in allocation. Those measurements justify investigating the allocation phase. They do not identify a regression from the refactor because this run compared execution to Node and did not include a pre-refactor compiler build.

Remote checkpoints r5182 and r5175 reached the 80-minute second-attempt limit for x64 JS. The 63 and 77 unfinished items respectively remain timeouts. AArch64 JS passed both requests. The r5175 results include successful ladder, benchmark, program and GC checks on both hosts. These older attempts cover different revisions. The focused integrated tests and the follow-up checkpoints are tracked separately in the [diary](../log/01-roadmap-diary.md).
