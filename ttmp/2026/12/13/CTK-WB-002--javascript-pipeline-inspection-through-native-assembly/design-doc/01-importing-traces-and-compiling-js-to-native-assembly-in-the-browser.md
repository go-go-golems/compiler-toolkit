---
Title: Importing traces and compiling JS to native assembly in the browser
Ticket: CTK-WB-002
Status: active
Topics:
    - js
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole/link.ts
      Note: Whole compilation
    - Path: repo://apps/workbench/src/js/compiler.ts
      Note: Existing JS adapter
    - Path: repo://packages/workbench/src/trace.ts
      Note: Snapshot printer
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T11:57:57.041987898-05:00
WhatFor: ""
WhenToUse: ""
---

# Importing traces and compiling JS to native assembly in the browser

## Question and scope

How does `return x + x` become a double-precision helper call on RV32? A reader needs one function selection, a way to move between changed steps and a way to inspect a value **as it existed at that step**. Reuse the workbench's Passes, IR, CFG, Lineage and Output views. A standalone listing loses the relationship between earlier values and later instructions.

Inputs are small trusted function bodies and scripts accepted by `compileSource` and the JS whole-program compiler, plus the data-only capture described below. Existing module projects retain bytecode, Ign and module execution. ModuleSession handles linking at run time and cannot be substituted for a whole-program entry. The targets here are RV32IMFC, x86-64 and AArch64 listings. Run still executes Ign. Producing assembly does not require a board or emulator.

## Evidence

The [first experiment](../../CTK-WB-001--workbench-for-multiple-languages/scripts/01-js-rv32.mjs) compiled the Twice project with a profile on `39f7e27`. It found `twice#direct` at function 268, assembled 269 functions into a 756,604-byte image and printed 15 inspection points including `float64_add`, `f64.add` and `__adddf3`. These are observations. Tests should follow actual function indices and semantics after optimization.

## One producer, two ways to inspect

1. Generate and verify bytecode and translate to Ign using `apps/workbench/src/js/compiler.ts`. Keep these steps cheap for editing and running.
2. On a native request, compile the project's Ign with `compileWhole`. Default to unprofiled compilation. An explicit profile option records feedback by running trusted source. A separate Mid optimizer switch permits comparisons. Cache the resulting module within a source revision only. Each backend receives a clone.
3. For each traced JS id select the direct entry when present, otherwise the call entry. Keep the JS id as the picker key and the physical symbol in the IR. Use `Tracer`, `printFunction` and toolkit instruments to record changed snapshots. Record source locations and lineage before mutation. Use the backend's function indices to jump to the right assembly even when imports precede the code. Avoid tracing the runtime for `*`, which means the project's functions.
4. A Node command uses that same adapter, strips executable artifacts and emits JSON. Store source, entry, compiler settings, compile summary, bytecode listing, one assembly listing, steps and per-snapshot value information. The existing `ctk-stages/1` format in `apps/js/src/stages.ts` targets bytecode joins with V8. It lacks the workbench's CFGs, listing indices and native steps. Use workbench records directly instead of teaching the page to reconstruct missing edges.
5. File import must check version, size and the nested fields consumed by the views, including graph and listing indices. Decode to data-only records. Imported projects live in memory, cannot run or replace an editor project and can be left by reopening a live project. No dynamic code from a file. Escape names and labels at the DOM boundary. A file need not contain any machine binary.

## Browser boundary

Use the JS package's own entry for whole compilation. Bundle the existing ordered RTQ texts at build time. Keep Node's reliable Proxy checks on the host. Browser recording must treat a receiver whose safety cannot be established as opaque. Reporting weaker feedback is preferable to invoking user traps while profiling. Use the real backends already bundled for C. Compile and profile inside a disposable compiler worker so Cancel can discard the graph. Scope outputs and selection to the active project, revision and target.

## Acceptance and review

Inspect Twice on disk and over HTTP. Compare two optimization settings, switch targets, inspect a changed pass and a value's source, and verify that Run is independent of the listing. Capture a Node result and load it in the page without invoking the compiler. Exercise malformed captures and returning to the original project. Check the module and C paths, Node-only profiling, and both checks modes through the gate. Record commands, failures and commit boundaries in [the diary](../log/01-implementation-diary.md).

## Decisions after implementation

A standalone Twice JSON file measured about 3.13 MB on RV32, 2.53 MB on x64 and 2.60 MB on AArch64. A single JSON file with plain text and structured snapshots worked with the existing virtual listings. Chunk loading would complicate navigation. Limit uploads to 20 MiB before reading, rounding up the measured 20,150,095 bytes of the already supported full C download to a whole MiB. This bounds the input alone. Prefer loading the JSON on smaller machines. The multi-target Chromium exercise peaked around 1.3 GiB per renderer, versus about 220 MiB for a session including capture import and no native compilation.

Save the optimizer flag with the project. Apply profiling as a one-shot compiler override when the user explicitly clicks Inspect with Profile once checked. Persisting that choice could execute changed source later. The output cache lives until the next compile and lets a second backend reuse typed lowering and optimization. A module project only offers Bytecode.

The user also pointed to QJS Bench's listings. The archive's `web-src/assemble.py` credits Form Skate for its visual language. It bundles a separate dock and two patched QuickJS Wasm engines. This work keeps the IR Workbench-derived shell. Prefer the existing virtual list, measure result and opcode columns from the current snapshot, and emphasize opcode families. A plain syntax highlighter could not align values with result-free instructions. Retain the original strings for diffing and use only toolkit-recorded origins for the operation sequence. QuickJS's pass alignment infers matches between opcode streams. There is no need for that approximation when the toolkit already supplies value provenance.

## Reading a whole-program RV32 listing

For JS compiled through `compileRv32Mid`, use `emitModule`'s paired function and allocation records with the assembler's relocated symbol table. Subtract the link base for a code-relative offset. A simple name substitution in the text loses frame sizes and fails to account for compressed instructions. Keep raw assembly and machine bytes intact. Provide the workbench with per-label metadata and notes on listing rows. The existing JSON capture can include these records without the binary.

Default to the selected function, with a whole-module switch for startup and runtime inspection. Preserve module line numbers and follow the function selector in either view. Use the backend's helper signatures and trap messages. Keep comments independently switchable. This provides useful names at function granularity. Full debugger source stepping would require line mappings carried through native emission.

## Guided projects

The [example library](../../../../../../apps/workbench/projects/js/README.md) covers small, trusted JS function bodies and linked module projects. Each directory ships editable source and one `README.md`. A catalog gives the reading order, entry mode, suggested function and expected value. Keeping the old inline examples in the browser would be simpler for two snippets, but it would leave the CLI and readers of the repository without the same source files. The build uses the existing blob packer and project overlay store. Only the built-in sources feed the CLI.

Use the existing About slot for a JS Guide view. Opening the project brings the guide forward on the standard desktop layout. Previous and Next use the same order as the picker. A source-only README would be visible in Files but would hide the instructions behind the code that readers are trying to inspect. The Markdown renderer and dock link handlers already support opening the relevant views. Module linking and entry selection share the same Markdown exclusion.

The catalog test checks the actual result in Ign and the selected snapshot, then checks that the README gives that result. The ticket's native probe generated and decoded a profiled RV32 listing for every one of the 18 single-file entries. Both module projects stay on the bytecode path.

## Later

- RV32 execution requires a runtime host and its own correctness gate.
- Module linking for whole-program compilation belongs in the JS compiler.
- V8 comparison remains with trace-repl.
- Streaming large traces needs evidence from larger interactive projects.
