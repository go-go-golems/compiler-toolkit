# Compiler workbenches

[Experiment with a pass](#experiment-with-a-pass) · [JavaScript](#javascript) · [Language laboratory](#language-laboratory) · [Compare runs](#compare-two-js-optimization-runs) · [C](#c) · [Build an adapter](../../packages/workbench/README.md)

Compile a program in the browser, inspect the IR before and after each pass and follow a value to its source. Each page is a standalone HTML file with its own projects, saved targets and layout. The compiler runs in a Web Worker.

## Experiment with a pass

Use Node.js 22.18 or newer and run `npm ci` once at the repository root. Pick **one** of the following builds, then open the corresponding file from `apps/workbench/dist/` directly in a browser. For the C page, see [its additional data requirements](#c).

```sh
npm run build -w apps/workbench -- --typed
npm run build -w apps/workbench -- --js
npm run build -w apps/workbench -- --languages
```

| Page in `apps/workbench/dist` | Starting project | First experiment |
| --- | --- | --- |
| `workbench-typed.html#constants` | Constants | Compile O1 and open Output. In **Layout → Lab** choose the second `fold` for `poly`. Pin it and disable it. Four earlier occurrences are reused, three later occurrences run. |
| `workbench-js.html#hot-call` | Inline a hot call | Select **RV32**, **Layout → Lab**, then **Record profile**. This executes the trusted example. Choose `sum` and `tjs.inline`, pin it, change **Inline budget** to `0` and apply. Compare the surviving call and its decision. |
| `workbench-languages.html#scheme` | Closure capture | Select **Layout → Lab**. In **Experiment** switch from direct to checked lowering. Inspect the Core forms and open **Graph**. Both paths return 42. |

**Graph** reads a snapshot of stage names, dependencies, output labels, help and computation counts. Reading a graph never requests a new output. Typed and JavaScript expose their compiler graphs here. When using the JavaScript native route, two occurrences of the same Mid pass can have different controls. The worker reads the occurrence identity from the trace.

**Experiment** addresses an occurrence in the selected pipeline. Select a row to inspect its input and output. A pin keeps a snapshot for comparison after an edit. Replaying a pass can reuse the trained input and earlier optimizer checkpoints. Lowering and output generation still run for the changed program. Changing the source or restarting the worker discards that reuse. A saved capture is read-only.

**Decisions** reports facts collected by the optimizer. **Allocations** separates training counts from static object transformations and target register information. Try `shapes` for JS literal sites, `strength` for the Typed signed division proof, and `regalloc-lab` for intervals crossing a call. Select a source location to see recorded mappings. Some generated instructions have no source.

The Typed page includes the three examples offline and emits RV32. **Run** evaluates Typed source on deterministic inputs. The JS page offers RV32, x86-64 and AArch64 listings. Profiling is opt-in for trusted inputs. A cold program can have allocation counts and no specialized pass sequence. JS module projects keep their existing bytecode workflow.

## JavaScript

```sh
npm run build -w apps/workbench -- --js
npm run smoke -w apps/workbench -- --js
```

Open `apps/workbench/dist/workbench-js.html` directly, or use `/workbench-js.html` on the local server below. The JS build needs no C libraries or project downloads.

### Explore the examples

The [example index](projects/js/README.md) links to each project's source and guide. The page includes all 20 projects offline. Pick one in the header, then open **Guide** beside **Run** or from **Settings**. Each guide gives the expected result, something to find in the compiler and an edit to try. **Previous** and **Next** follow the sequence. You can also open a project directly by adding its id to the URL, for example `workbench-js.html#gcd`.

Try [Euclid’s loop](projects/js/gcd/README.md) for control flow, [Two independent counters](projects/js/counter/README.md) for closures, [A postfix calculator](projects/js/stack/README.md) for an interpreter inside the interpreter, or [A modular ledger](projects/js/ledger/README.md) for calls across three files. Each opens on its suggested function. The expected answers describe the original sources. Use the project's reset action to discard your edits.

### Follow a value from JS to assembly

1. Compile **Twice**. Open **Output** and hover over an instruction to see operand types and implicit accumulator use. Click a mapped instruction to jump to the source.
2. In **Settings** enable **Profile once** for this trusted example and click **Inspect RV32**. The compiler worker executes the entry to collect feedback and opens IR and Output. Leave profiling off to compile without executing the program. **Cancel** terminates the compiler worker. The next compile starts a fresh one.
3. In **IR** choose `twice`. Open **Passes** and select `ign/translate`. Step forward with ▶, which skips unchanged passes. Follow the addition through Ign (`add`), TJS (`float64_add`), Mid (`f64.add`), RV32 legalization (the `__adddf3` helper) and instruction selection. Click a value to see its recorded origins, uses and source in **Lineage**. **CFG** follows the current step. Each stage only shows links the compiler actually recorded.
4. **Output** jumps to the selected function's assembly, following its direct entry where available. Switch the header to **x86-64** or **AArch64** to compare backends. Select **Bytecode** to go back to the frontend. Open **Layout → Compiler** for side-by-side views. [Compare passes](#compare-passes-and-follow-a-value) to see what a step did.
5. **Run** uses Ign regardless of the displayed assembly. Twice returns 42. Try **Linked modules**, which imports `add` from `math.js` and exports `total`. **Stop** terminates the execution worker and leaves the compiler available for inspection.
6. **Settings** selects an entry file, how to parse it (function body, script or module package) and which functions to trace. Modules link the project's source files. Markdown files stay out of compilation. **Diagnostics** is available through the dock's + menu or the workbench help in **Guide**. Refused functions appear there even if the rest of the file compiled.

## Language laboratory

Open `workbench-languages.html` from the build directory and select a bundled project. Use **Experiment** for a declared output and **Run** for its result. The display worker keeps printable snapshots. Run rebuilds the selected route with the current inputs in a disposable worker. **Stop** terminates it. Use trusted, self-contained inputs. The worker provides no host filesystem or native execution.

| Project | Supported input | Inspect and run |
| --- | --- | --- |
| Scheme | Closed program in `main.scm` | Direct lowering or checked L0–L3. Both execute through the Mid interpreter. Select Core to follow binding identities and captured variables. |
| Common Lisp | Source in `main.lisp` with a nullary entry | Review layout and Mid. Return values and specials are decoded while the interpreter's memory is live. |
| Elixir | Normalized quoted JSON in `quoted.json` and an exported entry plus encoded arguments in `call.json` | The parser runs outside the browser. Compare the Ex evaluator with Mid. Switch specialization and inspect pattern decisions and heap statistics. |
| Halide | `filter.json` with shape, schedule, separable kernel and byte pixels covering the full input region including its halo | Inspect the loop plan alone or compare a serial result with Mid lowered to WASI WebAssembly. The example's 3 × 3 output uses a 5 × 5 input because the kernel reads one neighbor on either side. |
| miniKanren | `query.json` with names, structured body, optional named relations, finite nonnegative `limit` and `maxSteps` | Compare checked and specialized plans. Numeric terms use exact safe JSON integers converted to BigInt. Read the stop reason along with the answers. Exhausting the step budget leaves the search inconclusive. |

### Inspect a loop plan

Choose **Halide · image schedules** and **Layout → Lab**. In **Experiment**, request **Loop plan**, then open **Graph**. Expand `plan` to see its inputs and help. The graph shows which computations ran without asking the compiler for another result.

![Halide filter data beside the stage graph, with the loop plan computed and the serial and Mid stages unrun](docs/halide-graph.png)

Select **Serial filter** and **Run**, then repeat with **Mid program**. Compare the nine output pixels. The first is 63, the sum of the first three columns in each of the first three input rows. Change the schedule from `rolling` to `inline` in `filter.json` and compare scratch storage while keeping the pixels fixed.

The authoritative project fixtures are in [language-projects.ts](build/language-projects.ts). The [worker adapter](src/languages/compiler.ts) maps each compiler's result to printable evidence. [The pass study](../../packages/toolkit/docs/optimization-studies.md) describes how to compare costs and outcomes outside the UI.

## Compare two JS optimization runs

Open [Inline a hot call](projects/js/hot-call/README.md) and select `sum`. Check **Profile once**, then inspect and pin a TJS step. Set **Inline budget** to zero and check **Profile once** again. With the same entry, source, mode and trace selection, the worker reuses the recorded observations. Look for **reuse profile** in the stages. Compare `tjs.inline` to the pinned result, then try disabling **Eliminate redundant loads**. The disabled step disappears. Neither control affects unprofiled compilation. **Optimize Mid** is independent.

The worker holds one revision. An unprofiled native request clears training. Reopen the project or cancel the worker to collect fresh observations for identical input. Training permission is never saved in the project. To reproduce an experiment in a new capture, pass `--train --max-callee 0 --no-eliminate-loads`. Format 2 records both settings and the resolved explanations. Regenerate version 1 captures from their sources.

Native inspection accepts small function bodies and scripts supported by the JS whole-program compiler. Linked modules use bytecode and Ign. The browser skips object-shape feedback when it cannot distinguish a Proxy safely. For Node feedback or a lighter viewing session, import a saved trace.

### Compare passes and follow a value

Both workbenches have this in **IR**. Try it on [Euclid's loop](projects/js/gcd/README.md) with **Profile once**: choose `mid/lower`, click `f64.eq`, press `c` and then `]` twice. At `simplify` the comparison reads `%35` in place of `%10`, and the line under the listing says why.

- **Listing** marks the rows a step changed. **Compare** puts the step before it on the left. `~` is changed, `+` added, `−` removed and `↕` moved. A value that only got another number is not a change. **Only changes** folds the rest. Click a fold to open it.
- Click a value to **follow** it. The boxes under the listing are the passes that changed it, and each one takes you there. Below them are the two versions, what the compiler recorded, its inputs and uses, and links to the source line, Lineage and the function in Output. The value stays selected, and its row stays in place, while you step. **Passes** shows what each step did to it.
- A reason is always a recorded event or origin, such as `simplify: replaced by %35`. Otherwise the view says nothing was recorded. The link to Output counts the lines recorded for the value. x86-64, AArch64 and Wasm record none, so there it opens the function.
- **Pin** keeps a step on one side while you move. Pin, change the source or a setting and compile again to compare two compiles. They share no identities, so their text is compared and the header says **matched by text**. Changing projects drops the pin.

| Key in IR | |
| --- | --- |
| `↑` `↓` `Page Up` `Page Down` `Home` `End` | select a value |
| `n` `N` | next, previous changed row |
| `]` `[` | next, previous step that changed the function |
| `}` `{` | next, previous step that changed the followed value |
| `c` `u` `p` | Compare, Only changes, Pin |
| `Enter` `s` `o` | open Lineage, Source, Output. `Escape` returns to the same row |

### Read the code a target makes

**Output** shows one function of any target. The arrows on the left are its branches, with loops in colour. Branches to traps and slow paths have no arrow. Click a line to read it below the listing: what it does, the registers it reads and writes, and where it goes.

On RV32 and Bytecode a line also names the value it was emitted for. Follow a value in IR and its lines are marked here. Click a line here and its value is followed in IR. In Euclid's loop, `f64.eq` is two moves and `call __eqdf2`. These links are recorded by the compiler, for the traced functions. Code that computes no value says what it is: prologue, epilogue, copy, slow path or trap. A value can have no line of its own, such as a constant that became part of another instruction.

| Key in Output | |
| --- | --- |
| `↑` `↓` `Page Up` `Page Down` `Home` `End` | read a line |
| `n` `N` | next, previous line of the followed value |
| `Enter` | go where the branch goes |
| `i` `l` `s` | open IR, Lineage, Source. `Escape` returns to IR |

**Whole module** shows the surrounding runtime, startup and call wrappers. The function picker can open `main#call`, `twice#call` or `twice#direct`. The direct entry contains the arithmetic. Optimizing the caller can fold `twice(21)` to `42` while the separate function still exists.

**Comments** (RV32) shows the compiler symbol, frame size, named callees, helper signatures and trap explanations. The `code +0x…` address is an offset from the start of the assembled code after compression and relaxation. These annotations travel in the JSON capture. The generated image and its ABI are unchanged, and it has no DWARF line table.

### Open a Node capture

```sh
npm run capture -w apps/workbench -- :twice dist/twice.json --train
npm run capture -w apps/workbench -- :shapes dist/shapes.json --train
npm run capture -w apps/workbench -- ../js/corpus/fib.js dist/example.json --script --fn fib --fn main --target a64 --no-opt
```

Paths are relative to `apps/workbench`. Choose a new output file. Target ids are `rv32` (default), `x64` and `a64`. Omit `--script` for a function body. Repeat `--fn` to select functions. Use `:example-id` for any of the 18 single-file examples. The command traces the example's suggested function by default, or all functions for a file path. `--train` runs trusted input to collect a profile. `--no-opt` skips the Mid optimizer. The backends still perform required lowering.

In **Settings → Import trace…** select the JSON file. It includes source and both listings, so share it as you would the source. The page accepts `ctk-js-workbench/2` up to 64 MiB. The trace is read-only and lives in memory. Reopen a project in the header to resume editing.

Use trusted examples supported by `@go-go-golems/ctk-js/browser`. A worker keeps the page responsive. It provides no security sandbox. The terminal displays the function result or serializable module exports. A module parse error can have a local offset with no filename, so the page will leave that diagnostic unlinked.

## C

ctk-c's compiler workbench: **one HTML file** that compiles C with ctk-c in the browser, with no backend, shows every
stage and optimizer pass, and runs the result. Built-in projects: small examples, SQLite 3.54.1 (a SQL console, and
speedtest1), Doom (doomgeneric with Freedoom). Design and measurements: CTK-026's design doc.

```sh
npm run build -w apps/workbench             # dist/workbench.html (about 6 MB)
npm run build -w apps/workbench -- --full   # also dist/workbench-full.html, with Freedoom's WAD inside (about 20 MB)
npm run build -w apps/workbench -- --core   # also dist/workbench-core.html: the compiler, libc and the examples only
node --conditions=ctk-source apps/workbench/build/serve.ts   # http://127.0.0.1:8026/ (serves the WAD beside the page)
npm run smoke -w apps/workbench             # the built page in headless Chromium, served and from file://
npm test -w apps/workbench
```

Publishing the built page to slop: [PUBLISH.md](PUBLISH.md).

- `src/ctk.ts`: the adapter (the compiler half, in the worker): ctk-c under the toolkit's instruments
  (`tk.instrument`: every stage of apps/c, every pass of mid and of ctk-backend); the shared `Tracer` from `@go-go-golems/ctk-workbench/trace` (time per step, and
  `tk.instruments.trace`); outputs (Wasm with its text listing; x86-64, AArch64 and RV32 assembly from the native
  chunk, `src/native.ts`, loaded on first use); lineage through the toolkit's provenance.
- `src/libc.ts`, `build/libc-pack.ts`: ctk-c's C library (wasi-libc) as data the browser compiles against.
- `src/page.ts`, `src/runners.ts`, `src/run-worker.ts`: the page, its runners (a WASI terminal, exported functions,
  the SQL console, Doom in a canvas) and the worker that runs programs with apps/wasm's WASI host.
- `build/`: the projects from the pinned third-party cache (`projects.ts`), esbuild bundles, the page's build, a
  static server, the smoke test and its DevTools client (`cdp.ts`, on node's WebSocket; Chromium from Playwright's
  cache or `$CHROME`).

Third-party sources come from `$CTK_THIRD_PARTY` (fetched and sha256-checked by apps/c's realworld harness), never from
the repository. doomgeneric is GPL-2.0 and its source ships in the page with its licence; Freedoom is BSD-3-Clause;
SQLite is public domain; wasi-libc's licences ship with the library's files.
