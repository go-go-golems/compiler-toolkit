# @go-go-golems/ctk-c-workbench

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
  (`tk.instrument`: every stage of apps/c, every pass of mid and of ctk-backend); the `Tracer` (time per step, and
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
