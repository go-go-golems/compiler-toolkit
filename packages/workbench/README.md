# @go-go-golems/ctk-workbench

The compiler workbench's shell, for any front end on the toolkit: a page that compiles in a Web Worker and shows every
stage. Ported from IR Workbench's site (TypeScript, without IRWB's framework, agent or book). Design:
`ttmp/2026/12/07/CTK-026--…/design/01-design-the-ctk-compiler-workbench.md`.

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
See [apps/workbench](../../apps/workbench/README.md) for C and JavaScript.

- Construct `ProjectStore(builtins, kv, blank)` with the frontend's blank project factory. Use a distinct database and `namespace` per frontend. Supply the new-file `template` and `examplePath` on the page.
- Contribute settings or more views using `views(wb)` on `WorkbenchConfig`. A view uses the same `on` events and `render` method as the built-in views. Enable `profiling` when the runner can supply profiles.
- A runner declares `target`. The shell requests that artifact for Run independently of the visible listing. Read `ctx.output.binary` for C or `ctx.output.program` for JavaScript. Keep the live compiler graph in the compiler worker. Output notes may carry a source location and hover help by zero-based listing line.
- A built-in project can set `focus.view` to bring a tab forward beside its initial source file, for instance `about` for a guide or `run` for an interactive demo. Custom layouts and narrow screens keep the user's tab choice. A frontend can supply its own `about` view through `views(wb)`.
- Set `inspect` on a target to bring Output forward when compiling it. Use `targetsFor` to filter by project. Pass one-shot options to `wb.compile(options)` for requests such as recording feedback.
- The IR view can pin one function snapshot for comparison after recompilation. For historical values, enable the last `history` argument of `Tracer` or `printFunction`. The page prefers `IRLine.lineage` at that step and otherwise asks the live worker. A step change, recompile, cancellation or project switch clears the selection.
- For read-only inspection, validate the capture in the frontend. Supply an isolated in-memory project, summary and listings to `wb.inspect(project, summary, outputs)`. Stored projects and their preferences remain separate.

```sh
npm test -w packages/workbench
```
