---
Title: 'Design: the ctk compiler workbench'
Ticket: CTK-026
Status: active
Topics:
    - workbench
    - ctk-c
    - browser
    - wasm
DocType: design
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A self-contained HTML page that compiles C with ctk-c in the browser (no backend), shows every stage and optimizer pass, and runs the result; ported from IR Workbench to TypeScript as packages/workbench (the shell and an adapter interface) and apps/workbench (ctk-c's adapter and the page)."
LastUpdated: 2026-12-07T11:24:59.078527268-05:00
WhatFor: ""
WhenToUse: ""
---

# Design: the ctk compiler workbench

## 1. What it is

One HTML file. Open it (from a web server or from disk) and it compiles real C programs with ctk-c, in the browser,
with no server behind it: small examples, SQLite's amalgamation (250,000 lines), Doom. Every stage of the compile can
be inspected: the time each stage took, the IR of chosen functions after every optimizer pass with a diff to the pass
before, the control-flow graph, where a value came from (the toolkit's provenance), and the output for each target:
Wasm text, x86-64, AArch64 and RV32 assembly. The Wasm output runs in the page: Doom in a canvas, SQLite as a SQL
console, other programs in a terminal.

It serves the toolkit's goal (the user: "a powerful compiler toolkit that can support many not just traditional
compiler setups … but make it easy to iterate on different optimizations or different IRs or different new compiler
architectures"): the shell knows nothing of C. A front end plugs in through an adapter (§3), so Typed, Q1, Tix or the
Wasm front end can get the same workbench by writing one.

The page is ported from the user's IR Workbench (IRWB, `wesen/2026-11-24--compiler-workbench`) to TypeScript, with its
legacy cut off (§2) and its preset picker turned into projects (§4).

Two workspaces:

| workspace | package | what |
|---|---|---|
| `packages/workbench` | `@go-go-golems/ctk-workbench` | the shell: dock, views, UI helpers, CSS, projects and their storage, the worker plumbing, the trace views, the single-file HTML builder; the adapter interface |
| `apps/workbench` | `@go-go-golems/ctk-c-workbench` | ctk-c's adapter (compile with tracing, outputs, lineage), the browser C library, the built-in projects, the runners (WASI terminal, SQL console, Doom canvas), the build of `workbench.html` |

## 2. IR Workbench: what is ported, adapted or dropped

IRWB's site is `site-src/` (plain JS and CSS, about 7,300 lines with the DSL and Candela) over a TypeScript layer,
`src/workbench/` (about 4,700 lines: programs with revisions, checks, strategies, projects with scripts) and IRWB's own
IR framework and typed language. Only the shell is reusable: the program model is IRWB's framework through and through.

| IRWB file | lines | here |
|---|---|---|
| `site-src/dock.js` | 680 | **ported** to `packages/workbench/src/page/dock.ts`: the split tree of tiles of tabs, dragging a tab onto a strip, a tile or an edge, gutters, maximize, the add-view menu, the narrow (phone) mode, layout presets ("Layout" menu, kept under that name: they are not projects). The view list is no longer a constant: the views registered decide. UI-script tiles (`u-*`) dropped. |
| `site-src/ui.js` | 51 | **ported** to `page/ui.ts`: escaping, storage, toasts, guarded handlers. |
| `site-src/md.js` | 188 | **ported** to `page/md.ts`: the Markdown renderer (for the about box and project notes) and the highlighter, with C's keywords; IRWB's link kinds reduced to `project:`, `file:`, `view:`. |
| `site-src/main.js` | 489 | **adapted** to `page/app.ts`: header, project picker (IRWB's `#presetBtn`/`presetMenu`, now projects), theme, hash routing, event-to-view refresh. Step/Run/Undo/Check, revisions, the book, wb events: dropped. |
| `site-src/views.js` | 1533 | **adapted**: Projects (IRWB's `presetlist` view), Files, Editor (the overlay editor), Source, IR, CFG (its layered layout), Lineage, Timeline, Console kept in spirit and rewritten for the trace model (§5). Facts, Pipeline, Checks, RV32 (image runs), Run (IRWB's evaluator form), Scripts, Code, Book, Reference: dropped or replaced by the new Output and Run views. The console's JavaScript REPL (`new Function`, `'unsafe-eval'`) is dropped: the Console is the log of compiles and runs. |
| `site-src/compiler.js` | 484 | **dropped** (passes and strategies of IRWB's framework). |
| `site-src/engine-worker.js` | 146 | **adapted**: its request/reply protocol became `packages/workbench/src/worker.ts`; its Candela engines dropped. |
| `site-src/agent.js`, `agent.css` | 581 | **dropped** (the user: "remove the agent"). |
| `site-src/dsl.js`, `candela.js` | 2213 | **dropped** (UI scripts, Candela). |
| `site-src/kiln.css`, `app.css`, `port.css` | 940 | **ported** with the rules of dropped views removed, into `page/workbench.css`. |
| `site-src/index.html` | 33 | **adapted**: the shell's markup is written by the page script; the document comes from the single-file builder. |
| `tools/build-site.mjs` | 199 | **adapted** to `packages/workbench/src/build` (one HTML file, inline scripts by hash, blobs) and `apps/workbench/build/build.ts`. Vendored scripts, SRI-checked lazy files, the book: dropped. |
| `src/workbench/*.ts` | 4700 | **dropped**: revisions, checks and evidence, strategies, `choose`, Candela, the typed language's programs. From `projects.ts` only the idea survives: a built-in project's edits are an overlay kept in the browser, reset brings the original back (`packages/workbench/src/project.ts`, now in IndexedDB rather than localStorage, since Doom's and SQLite's files do not fit there). |

## 3. The adapter interface

`packages/workbench/src/adapter.ts`. Two halves, because compiling runs in a Worker and running a program needs the
page (a canvas, the keyboard):

```ts
interface CompilerAdapter {                      // in the worker
  name: string;
  targets: TargetInfo[];                         // ctk-c: wasm (runs), x64, a64, rv32 (to read)
  compile(files: Record<string, string>, spec: CompileSpec, progress): Promise<CompileSummary>;
  output(target: string, progress): Promise<OutputResult>;   // made on demand, once per compile
  lineage(ir: string, fn: string, ref: string): Promise<LineageResult>;
  file(path: string): Promise<string | null>;   // a file the compile read (a library header)
}
interface Runner { kind: string; … }             // in the page: wasi (terminal), exports, sqlite, doom
```

- **A compile** returns `CompileSummary`: diagnostics with positions, every function of the result with its size, every
  file read, a few counts, and a **trace** (`CompileTrace`):
  - `stages`: each stage's name, group (`front`, `link`, `lower`, `mid`, or a target), total time and number of runs (a
    pass runs once per function);
  - `functions`: for each traced function, its steps in order (`FnStep`: stage, group, whether the IR changed, and the
    IR after the step when it did, as an `IRSnapshot`).
- **An `IRSnapshot`** is one function's IR as lines, each with the value it defines (`%12`, for lineage), its source
  position (`file:line:col`) and its block, plus the blocks with their successors (the CFG). The shell renders and
  diffs snapshots without knowing the IR.
- **An output** (`OutputResult`) is a listing (Wasm text or assembly), the binary when there is one (the Wasm module the
  page runs, the RV32 image), the index of where each function starts, and its own trace (the backend's stages, with
  the traced functions' IR after each: mid after legalization, the machine IR after selection).
- **Lineage** answers for one value: its text, its history (the toolkit records the pass or rule behind every
  mutation), the chain of values it was made from back to the C source line (`v.trace()`), its uses and arguments.

The worker protocol (`worker.ts`): `{ id, method, args }` calls, `{ id, progress }` notes, `{ id, ok, value | error }`
replies; calls run one at a time; `init` makes the adapter from what the page sends (packed data). Binary results
are transferred.

## 4. Projects

IRWB's presets (the header's picker of example programs) become **projects**:

```ts
interface ProjectSpec {
  id; title; about; group; licence;
  compile: { sources; include; defines; target; optimize; trace: string[]; options };  // options: the front end's own
  run: { kind; args; stdin; files; external };   // external: files the user supplies (Doom's WAD)
  layout: string;                                // the dock layout it opens in
  focus: { file?; fn? };                         // where to start reading
}
```

- **Built-in projects** come with the page: the examples (hello, loops, recursion, sorting, Mandelbrot, a
  freestanding one with no C library), SQLite (a SQL console, and speedtest1), Doom. Their files are in compressed
  blobs (one per group), unpacked when the project opens.
- **User projects** and the user's **edits to built-in projects** are kept in IndexedDB as an overlay
  (`ProjectRecord`: the base project, the spec fields set, the files written or deleted). Reset drops the overlay; a
  duplicate copies it; a new project starts empty.
- **Traced functions:** a small program traces everything (`['*']`, capped at 400 functions); SQLite and Doom name
  theirs (`sqlite3VdbeExec`, `R_DrawColumn`), and the user changes the list in the project's settings or by clicking a
  function in the IR view's picker.

## 5. Pass tracing

Hooks, small and separate, that observe and change nothing:

| where | hook | events |
|---|---|---|
| `packages/mid` `optimizeMid` | `OptOptions.observe(pass, fn)` | after each of `inline`, `simplify`, `tre`, `gvn`, `licm`, `idiom`, `promote`, `unswitch`, `sr` on each function |
| `apps/c` `compileProgram` | `CompileOptions.observe(stage, { file, ir, fn })` | `preprocess`, `parse`, `analyze` per file; `libc`; `link`; `lower`; the optimizer's events; `dead` |
| `packages/backend` `compileMid` (x86-64, AArch64) | `observe(stage, module)` | `legalize`, `hoist`, `vectorize`, `unroll`, `retdup`, `checks` (mid), `select` (machine IR) |
| `packages/backend/rv32` `compileRv32Mid` | `observe(stage, module)` | `ir-passes` (mid), `legalize` (the `wasm-rv32` IR), `select` (machine IR) |
| `packages/backend/wasm` `emitModule` | `EmitOptions.observe(stage, fn)` | `legalize`, `prepare`, `reducible`, `split-edges` per function |

The adapter's `Tracer` times the gap between events (its own printing excluded) and, for traced functions, prints the
function (`printFunction`: the toolkit's `String(value)` per line, with the value's ref and source position) and keeps
it when it differs from the step before. No new printer was needed: the toolkit prints every IR (mid, `wasm-rv32`, the
machine IRs) through its ops' formats.

**Tracing does not change the output**: a test compiles the examples with and without a trace and compares the Wasm
bytes and the assembly. The IR view shows a step's IR, or its diff to the previous step (a line diff, LCS on lines
with the value numbers kept, since the toolkit keeps a value's number through passes).

## 6. Packaging and sizes

`npm run build -w apps/workbench` writes `apps/workbench/dist/workbench.html` (and, with `--full`,
`workbench-full.html` with Freedoom's WAD inside). Inside the one file:

| part | how | size: raw → in the page (base64 of gzip -9) |
|---|---|---|
| the page script (shell, views, runners) | inline `<script>`, allowed by hash | 87 KiB (minified, not packed) |
| the compiler worker (ctk-c, toolkit, mid, Wasm backend) | blob, unpacked to a `Blob` URL, `new Worker` | 406 KiB → 177 KiB |
| the native backends (x86-64, AArch64, RV32) | blob, unpacked and loaded by the worker on first use (`importScripts` of a Blob URL), sharing the worker's toolkit and mid (`globalThis.__ctkShared`) | 282 KiB → 120 KiB |
| the runner worker (apps/c's WASI host) | blob, a `Blob` URL per run | 15 KiB → 7 KiB |
| ctk-c's C library (wasi-libc's members' files, the headers, the index) | blob, unpacked in the worker | 3,536 KiB (JSON) → 1,040 KiB |
| the examples | inline in the project index | small |
| SQLite (amalgamation, shell.c, speedtest1.c, our REPL and VFS) | blob `files-sqlite` | 11,818 KiB → 3,956 KiB |
| Doom (doomgeneric, 82 files, our platform layer) | blob `files-doom` | 1,803 KiB → 558 KiB |
| **`workbench.html`** | | **6,015 KiB** |
| Freedoom's WAD (`workbench-full.html` only) | blob `external-freedoom1.wad` | 28,120 KiB → 13,615 KiB; the full page 19,630 KiB |

Measured by `npm run build -w apps/workbench -- --full` on 2026-12-07 (the build prints these). Base64 costs a third
over the gzip size; the page could hold the gzip bytes more compactly, but base64 inside an inert `<script>` element is
the simplest form a `file://` page can read without a fetch.

Sources come from the pinned third-party cache (`$CTK_THIRD_PARTY`, fetched and sha256-checked by apps/c's realworld
harness), never from the repository. Licences, shown in the about box and each project's info: doomgeneric is GPL-2.0
and its source is in the page with its licence file; Freedoom is BSD-3-Clause and is not in `workbench.html`; SQLite
is public domain; wasi-libc is MIT / Apache-2.0 with LLVM exception (its licence files are in the C library blob);
our files are MIT.

**The C library in the browser.** apps/c's library (`libc/library.ts`) reads wasi-libc from disk. The build packs it
(`build/libc-pack.ts`): every file the 879 members read (found by preprocessing each), every header a program may
include, the archive's index, and each member's macros and include search, under virtual paths (`/wasi-libc`,
`/ctk-c/libc/overlay`, `/ctk-c/sysroot/include`, `/ctk-c/include`). The page's `Library` (`src/libc.ts`) preprocesses a
member as library.ts does, over that file map. The pack checks itself while it is made: each member's preprocessing
over the virtual files reads the same files as over the disk.

## 7. The run views

- **Terminal** (`wasi`): the Wasm module runs in its own Worker with apps/c's WASI host (`src/run/wasi-host.ts`,
  node-free), stdout and stderr streamed to the terminal, argv and stdin from the run configuration; Stop terminates
  the worker.
- **Exports** (`exports`): a freestanding module's exports called with the arguments the run configuration lists.
- **SQL console** (`sqlite`): our `sqlite_repl.c` exports `repl_open`, `repl_buffer` and `repl_exec`, so a page that may
  not block still runs a line at a time: the terminal's input line goes to `repl_exec`, results come back on stdout.
  (SQLite's own `shell.c` blocks on stdin; it is in the project and runs as a WASI command with its stdin given.)
- **Doom** (`doom`): the page's own thread, as apps/c/realworld/doom/web does: `doom_start`, then `doom_tick` from
  `requestAnimationFrame`, `ctk_dg` imports drawing into a canvas, the keyboard forwarded. The WAD comes from beside the
  page (a hosted page fetches `freedoom1.wad` from its own origin), from a file the user drops or picks, or from
  `workbench-full.html`; it is kept in IndexedDB once loaded.

## 8. The CSP and the offline model

```
default-src 'none'; script-src 'sha256-…' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline';
img-src data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'
```

- Only the page's own inline scripts run (by hash); Wasm may be compiled (the programs the page builds); workers and
  the native chunk load from `blob:` URLs the page makes from its own data. Everything else is refused.
- **No network** but the page's own origin: a hosted page may fetch the WAD beside it; from `file://` the page fetches
  nothing (Chromium refuses `file:` fetches anyway). There is no backend, no CDN, no analytics.
- Blob workers work from `file://`, so the page works when opened from disk. Storage (IndexedDB, localStorage) is per
  origin: from `file://` Chromium gives every file one opaque origin's storage, which persists.

## 9. The gate

- **Unit tests, both checks modes** (`npm test` in each workspace):
  - `packages/workbench`: projects and the overlay (open, write, reset, duplicate, list), the line diff, blob packing
    round trip, the worker protocol over a `MessageChannel`, the CSP hashes of `singleHtml`.
  - `apps/workbench`: tracing changes nothing (Wasm bytes and x86-64 assembly with and without a trace, on the
    examples); the trace has the passes and a changed step per traced function; the browser library compiles and runs a
    hosted program as the node library does (same output); the packaged build round trip (blobs unpack to the files);
    the optimizer hook (mid's `observe`) sees every pass `OPT_PASSES` names.
- **Suites**: both workspaces in `tools/gate/suites.ts` (`test/packages/workbench`, `test/apps/workbench`), native only.
- **Smoke test** (`npm run smoke -w apps/workbench`, not in the gate: it needs Chromium): headless Chromium over the
  DevTools protocol, the page served and from `file://`: compile and run hello; compile Doom and run frames; compile
  SQLite and run a query.
- The changed packages' own suites: `packages/mid`, `packages/backend`, `apps/c` (the hooks).

## 10. Phases

1. **Feasibility** (§11): ctk-c compiling SQLite and Doom to Wasm in a Worker in headless Chromium, timed, with peak
   memory.
2. **`packages/workbench`**: the shell ported to TypeScript, the adapter interface, projects, worker plumbing, build
   helpers.
3. **`apps/workbench`**: ctk-c's adapter, the tracing hooks, the browser C library, projects, views, runners.
4. **Packaging**: `workbench.html` (and `-full`), smoke-tested served and from `file://`.
5. Tests, gate, commits.

## 11. Feasibility (phase 1)

Measured on the laptop (rough numbers, not uu's protocol), 2026-12-07, with
`ttmp/…/scripts/04-feasibility.ts`: the workbench's own setup, a page opened from `file://` that starts the compiler
worker from a blob, initializes it with the packed C library, and compiles the project with ctk-c's adapter (a trace
of one function on), then makes the Wasm output. Chromium 158 (Playwright's chrome-headless-shell), default V8 flags (no
larger stack). Peak memory is the renderer process's VmHWM. Log: `various/feasibility-1.log`.

| project | lines | compile (worker) | Wasm output | x86-64 output | renderer peak RSS |
|---|---|---|---|---|---|
| hello | 9 (+ 159 library files) | 0.9–1.1 s | 0.13 s, 31 KB | | |
| Doom (82 units) | 66,541 | 4.9 s | 0.85 s, 452 KB | 2.4 s, 119,473 lines | 740–873 MiB |
| SQLite (amalgamation + console + VFS) | 285,908 | 8.6 s | 2.5 s, 903 KB | | 921 MiB |

By stage group (ms): Doom front 1,623, link (the library's members) 1,210, lower 426, mid's optimizer 1,657; SQLite
front 1,037, link 1,219, lower 1,393, optimizer 4,693. Node, for comparison (`scripts/02-adapter-node.ts`, the same
adapter): Doom 6.2 s, SQLite about 10.8 s; node's peak RSS for both in one process 2.4 GB.

**Verdict: practical.** SQLite compiles in under 10 s and a gigabyte, Doom in 5 s, inside a worker, with V8's default
stack (ctk-c's recursion, which node runs with `--stack-size=4000`, fits in Chromium's worker). No fallback
(precompiled modules with per-unit recompiles) is needed. The page shows progress per unit and per stage, and a compile
can be cancelled by terminating the worker.
