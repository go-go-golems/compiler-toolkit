# C and JavaScript workbenches

Build a standalone page for either compiler. Both use the dock, project editor, workers and inspection views in `@go-go-golems/ctk-workbench`. They keep separate projects, saved targets and dock layouts. The C page keeps the original storage keys.

## JavaScript

```sh
npm run build -w apps/workbench -- --js
npm run smoke -w apps/workbench -- --js
```

Open `apps/workbench/dist/workbench-js.html` directly, or use `/workbench-js.html` on the local server below. The JS build needs no C libraries or project downloads.

1. Compile **Twice**. Open **Output** and hover over an instruction to see operand types and implicit accumulator use. Click a mapped instruction to jump to the source.
2. Open **IR** and select a value for Ign lineage. Pin the snapshot, edit the function and compile. Choose **diff** to compare against the pin. Unpin to compare steps within a compilation. Changing projects drops the pin.
3. **Run** returns 42. Try **Linked modules**, which imports `add` from `math.js` and exports `total`. **Stop** terminates the execution worker and leaves the compiler available for inspection.
4. **Settings** selects an entry file, how to parse it (function body, script or module package) and which functions to trace. Modules compile all files in the project. **Diagnostics** is available through the dock's + menu or About. Refused functions appear there even if the rest of the file compiled.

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
