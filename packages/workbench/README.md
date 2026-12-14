# @go-go-golems/ctk-workbench

This private package supplies the editor, compiler worker protocol and inspection views for the [standalone Workbench pages](../../apps/workbench/README.md). To try the interface, [build the language laboratory](../../apps/workbench/README.md#experiment-with-a-pass). To add another compiler, start with [`CompilerAdapter`](src/adapter.ts) and the [language worker](../../apps/workbench/src/languages/compiler.ts).

| entry | what |
|---|---|
| `.` | the adapter interface (`adapter.ts`), projects and their overlay store (`project.ts`), blob unpacking, the line diff |
| `./trace` | `Tracer`, `printFunction` and `lineage` for toolkit IR. Resolve source positions in the frontend. |
| `./page` | the page: the dock (tiles of tabs, layouts), the views (Projects, Files, Editor, Settings, Source, Passes, IR with diffs, CFG, Lineage, Output, Run, Console, About), the terminal, IndexedDB storage; `startWorkbench(config)` |
| `./worker` | the worker protocol: `serveAdapter` in the worker, `WorkerClient` and `adapterClient` in the page |
| `./build` | node: `singleHtml` (one HTML file, inline scripts allowed by hash in the CSP, data as gzip+base64 blobs), `packBlob` |
| `./workbench.css` | the styles (IRWB's Kiln design tokens and rules) |

A front end implements `CompilerAdapter` (compile a project's files into a `CompileSummary` with a trace of stages and
the traced functions' IR after each; outputs per target; lineage of a value) and gives the page its runners.
See [apps/workbench](../../apps/workbench/README.md) for C, JavaScript, Typed and the five language projects.

- Construct `ProjectStore(builtins, kv, blank)` with the frontend's blank project factory. Use a distinct database and `namespace` per frontend. Supply the new-file `template` and `examplePath` on the page.
- Contribute settings or more views using `views(wb)` on `WorkbenchConfig`. A view uses the same `on` events and `render` method as the built-in views. Enable `profiling` when the runner can supply profiles.
- A runner declares `target`. The shell requests that artifact for Run independently of the visible listing. Read `ctx.output.binary` for C or `ctx.output.program` for JavaScript. Keep the live compiler graph in the compiler worker. Output notes may carry a source location and hover help by zero-based listing line.
- A built-in project can set `focus.view` to bring a tab forward beside its initial source file, for instance `about` for a guide or `run` for an interactive demo. Custom layouts and narrow screens keep the user's tab choice. A frontend can supply its own `about` view through `views(wb)`.
- Set `inspect` on a target to bring Output forward when compiling it. Use `targetsFor` to filter by project. Pass one-shot options to `wb.compile(options)` for requests such as recording feedback.
- The IR view can pin one function snapshot for comparison after recompilation. For historical values, enable the last `history` argument of `Tracer` or `printFunction`. The page prefers `IRLine.lineage` at that step and otherwise asks the live worker. A step change, recompile, cancellation or project switch clears the selection.
- For read-only inspection, validate the capture in the frontend. Supply an isolated in-memory project, summary and listings to `wb.inspect(project, summary, outputs)`. Stored projects and their preferences remain separate.

## Lab

Open **Lab** on a JavaScript or Typed page to bring Experiment, IR, Output, Decisions and Source into one layout.

- **Typed** — Open *Constants all the way down* and choose the second `fold` in `O1`. IR compares the input and output of that occurrence. Pin the step and disable it. Four steps are reused, one is disabled and three run again. The pin keeps the old result on the left. The pipeline selector stays available in `r0`, even with no passes. A plan change clears the previous plan's disabled slots.
- **JavaScript** — Open *Inline a hot call*, choose a native target and select **Record profile** for trusted input. Select `tjs.inline`, pin it, set the budget to zero and apply. Decisions gives the compiler's reason for keeping the call. Select the value reference to find the call in IR. The edit uses the recorded training run. Recording a new profile executes the program in the worker.
- **Source** — Click a marked line to see all traced matches at that line. Select a match or press **Follow**. The list identifies direct native matches and prioritizes them. The output highlights the recorded instruction lines. A value with no instruction can still have trace history. Use the output inspector to navigate back to the IR, source or one of several contributing values.
- **Allocations** — Review function register counts. In Typed's register lab, choose a live range to see overlaps and inspect the location and call crossings. JS additionally reports observed creation events during training and separate static optimization counts. The training counts say nothing about heap traffic in the emitted program.

Enable `experiment` on the page and return `OutputResult.experiment` on the relevant targets. Use the same occurrence key in the ordered pass records, decisions and `FnStep.occurrence`. A skipped occurrence has a row with no step. Required occurrences set `editable: false`. Toolkit parameter descriptors drive the controls. The page writes options by parameter name and records disabled occurrence keys in `CompileSpec.options.disabled`. `training` enables the explicit one-shot recording action.

The worker owns the compiler graph. Output requests identify the compile that supplied it. A superseded project or revision cannot publish that reply. A pin holds one function snapshot and its settings in page memory, surviving recompilation and worker cancellation until you unpin it or change projects. Cross-run comparisons of matching IR kinds use text. Only comparisons within one run use its identities.

For shell tests while working on a branch, run the [repository gate](../../tools/gate/docs/user-guide.md) in tmux.

```sh
npm run gate -- test --base <branch-base> --suites typecheck/packages/workbench,test/packages/workbench
```
