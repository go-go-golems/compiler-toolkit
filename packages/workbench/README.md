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
- The IR view can pin one function snapshot for comparison after recompilation. Selection and lineage belong to the current compiler graph. Recompilation, cancellation and switching projects invalidate them.

```sh
npm test -w packages/workbench
```
