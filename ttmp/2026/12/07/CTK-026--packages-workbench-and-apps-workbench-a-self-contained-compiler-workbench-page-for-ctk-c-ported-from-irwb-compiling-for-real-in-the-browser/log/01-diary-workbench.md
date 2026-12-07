---
Title: 'Diary: workbench'
Ticket: CTK-026
Status: active
Topics:
    - workbench
    - ctk-c
    - browser
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T11:24:59.488601479-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: workbench

The compiler workbench for ctk (ticket CTK-026): a self-contained web page that compiles C with ctk-c in the browser,
with no backend, and shows every stage and pass. Ported from the user's IR Workbench (IRWB,
`/home/manuel/code/wesen/2026-11-24--compiler-workbench`, read-only reference) to TypeScript, rebuilt for ctk. Worked in
the worktree `compiler-toolkit-wt/workbench` on branch `ctk-026/workbench`, from origin/main at 8ac0ded (PRs #18 and #19
merged). Design: [../design/01-design-the-ctk-compiler-workbench.md](../design/01-design-the-ctk-compiler-workbench.md).

## Step 1: The request, the ticket, and what there is to port

The coordinator briefed this agent with the user's six messages and the decisions already made (TypeScript port, no
legacy, no agent, presets become projects, two packages, Wasm runs in the page and the native targets are inspectable
assembly, one self-contained HTML file, sources from the pinned third-party cache, pass tracing hooks in mid that do not
change output). This step created the ticket, read both repositories, and installed the workspace.

### Prompt Context
**User prompt (verbatim):**
1. "what would it take to make a self contained webpage, with sqlite and doom maybe (as source), with the compiler, that one can use to compile either _for real_ and inspect the intermediate passes and all that. Kind of a compiler workbench like https://github.com/wesen/2026-11-24--compiler-workbench o something"
2. "can we bundle the source into the html ? or like maybe have it fetch a copy so as not to bloat it too much, but basically make it self contained in a user's browser without the need for a backend"
3. "i guess compiling for x86 is cool for educational purposes."
4. "The goal of the project is a powerful compiler toolkit that can support many not just traditional compiler setups (different languages frontends and binary backends), but make it easy to iterate on different optimizations or different IRs or different new compiler architectures."
5. "how much of the compiler-workbench can you reuse / package?"
6. "ok, so we should just port it over as typescript, cut off any legacy and fully target ctk, remove the agent, adapt the presets concept to be about projects. create a new docmgr ticket and design doc, then start the work"

**Assistant interpretation:** Create CTK-026 with a design doc; measure first whether ctk-c can compile SQLite and Doom
inside a browser Worker; then build `packages/workbench` (the generic shell, ported from IRWB's site to TypeScript, with
an adapter interface) and `apps/workbench` (ctk-c's adapter, pass tracing, projects, views, the single-file build);
smoke-test it in headless Chromium; tests in both checks modes; gate; local commits only.
**Inferred user intent:** A teaching and iteration tool for the toolkit: anyone can open one HTML file, compile real
programs (SQLite, Doom) with ctk-c, watch each optimizer pass change the IR, read the generated Wasm and native
assembly, and run the result, with the shell reusable by the toolkit's other front ends.
**Commit (code):** N/A (ticket only)

### What I did
- Read this repo's `AGENTS.md`, `apps/c/src/index.ts` (the compile API), `packages/mid/src/opt/pipeline.ts`,
  `packages/backend/src/{index,compile}.ts`, `src/rv32/index.ts`, `src/wasm/{index,pipeline}.ts`, `apps/c/libc/{library,members,pack,fetch}.ts`,
  `apps/c/src/{archive,resolve}.ts`, `apps/c/realworld/manifest.ts`, and the SQLite and Doom manifests.
- Read IRWB's `site-src/` (`index.html`, `ui.js`, `dock.js`, `md.js`, `main.js`, most of `views.js`, the heads of
  `compiler.js`, `engine-worker.js` and the CSS) and `tools/build-site.mjs`.
- `docmgr ticket create --ticket CTK-026 …`, `docmgr doc add --doc-type design --title "Design: the ctk compiler workbench"`,
  `docmgr doc add --doc-type log --title "Diary: workbench"`.
- `npm install` at the root of the worktree (it had no `node_modules`): "added 16 packages".

### Why
The brief asks for the design doc to be committed before the code, and for feasibility to be measured first.

### What worked
- The third-party cache is at `compiler-toolkit-wt/_third_party` (`$CTK_THIRD_PARTY`'s default, beside the repository):
  `sqlite-3.54.1/` and `doom-e257a09-freedoom-0.13.0/` are extracted there.
- ctk-c's compile API needs no file system: `compileProgram(inputs, { resolve, libc, defines, … })`.

### What didn't work
- `apps/c/package.json` has no `exports` field, so `@go-go-golems/ctk-c` cannot be imported as a package yet: the
  workbench adds an `exports` map (`.` → `src/index.ts`), as the brief allows.
- The C library (`libc/library.ts`, `members.ts`, `resolve.ts`) reads files with `node:fs`; the browser needs its own
  `Library` over an in-memory file tree, built from the same member list at build time.

### What I learned
- IRWB's shell is plain DOM code over a global `UI` namespace: `dock.js` (a split tree of tiles of tabs, drag to
  move or split, saved in localStorage), `md.js` (a small Markdown renderer and a highlighter), `views.js` (each view
  is `{ title, on: [events], render(el, ctx) }`), `main.js` (header, project picker, events to views). Its program
  model (revisions, checks, strategies, the typed language, Candela, the DSL, the agent) is all legacy here.
- The toolkit already prints IR: `Fn.toString()` and `Value.toString()` (`%3 = add %x, %x`), so the mid printer can
  start from it.
- ctk-c's lowering records source positions with `b.loc(file:line:col, text)` on every value (`lower.ts`), which the
  toolkit's `v.trace()` follows back: that is the provenance the lineage view can show.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
- The npm user config has `min-release-age=7`: new dev dependencies (esbuild) must resolve to a release at least 7 days
  old; the setting is not to be changed.
- No Playwright package is installed; Chromium builds are in `~/.cache/ms-playwright` (`chromium-1254`,
  `chromium_headless_shell-1254`). The smoke tests drive Chromium over the DevTools protocol with Node's built-in
  `WebSocket`, so no browser-automation dependency is needed.

## Step 2: main merged (CTK-025), the hooks, the browser C library, and phase 1: it is practical

The coordinator reported that PR #20 (CTK-025) was merged, main at e822d43: `apps/c/src` is now in `front/`, `sema/`,
`lower/`, `link/` and `run/`, and `wasi-host.ts` is `src/run/wasi-host.ts`. I merged `origin/main` into
`ctk-026/workbench` (merge commit 0b41de1; my uncommitted edits stashed and popped back without conflicts) and pointed
the new `exports` map of apps/c at the moved files. The gate's base is now e822d43.

Then the feasibility measurement, with the real pieces rather than a mock: the observe hooks, ctk-c's adapter, the
packed C library, the worker bundle and a single-file page opened from `file://`. ctk-c compiles Doom in 4.9 s and
SQLite in 8.6 s inside a Chromium worker, peak renderer memory under a gigabyte, with V8's default stack. No fallback
is needed.

### Prompt Context
**User prompt (verbatim):** see Step 1. The coordinator, mid-task: "For CTK-026: PR #20 (CTK-025) is merged; main is
now e822d43. … merge `origin/main` into `ctk-026/workbench` at your next coherent point. … Your gate base becomes
e822d43. Note the merge in your diary."
**Assistant interpretation:** Merge main now (before more edits to apps/c), then measure phase 1.
**Inferred user intent:** Know early whether compiling SQLite in a browser is realistic.
**Commit (code):** none yet (design doc first)

### What I did
- `git stash && git merge --no-edit origin/main && git stash pop`; fixed `apps/c/package.json`'s new exports
  (`./wasi-host` → `src/run/wasi-host.ts`, `./resolve` → `src/front/resolve.ts`).
- apps/c: an `exports` map (`.`, `./libc`, `./libc/members`, `./libc/fetch`, `./libc/pack`, `./resolve`,
  `./wasi-host`, `./realworld/manifest`, `./realworld/fetch`); `ARCH_VARIANT` exported from `libc/members.ts`.
- The hooks (they observe, never change; §5 of the design):
  - `packages/mid`: `OptOptions.observe(pass, fn)` in `optimizeMid` after each pass on each function (the pipeline's
    control flow rewritten with two small helpers, same passes in the same order);
  - `apps/c`: `CompileOptions.observe(stage, { file, ir, fn })`, exported type `CompileObserver`;
  - `packages/backend`: `observe(stage, module)` in `compileMid` (on the stopwatch's laps) and `compileRv32Mid`;
    `EmitOptions.observe(stage, fn)` in the Wasm emitter.
- `apps/workbench/build/libc-pack.ts`: the C library as data (879 members, 1,203 files, 2.7 MB of text), self-checked
  (every member's virtual preprocessing reads the same files as on disk), cached in `$CTK_THIRD_PARTY`
  (`ctk-workbench-libc-1-ctk-c-libc-23a1768d5170576f917a.json`, built in 23.9 s).
- `apps/workbench/src/{vfs,libc,ctk,worker,native}.ts`: the in-memory include search, the browser `Library`, ctk-c's
  adapter with the `Tracer`, the worker entry, the native backends' chunk.
- `packages/workbench/src/{adapter,project,worker,blob,diff}.ts`, `src/build/index.ts`: the adapter types, projects,
  the worker protocol, blob unpacking, the Myers line diff, the single-file HTML builder with the CSP hashes.
- `apps/workbench/build/{projects,bundle,cdp}.ts`: the built-in projects from the cache, esbuild bundles, a DevTools
  client on node's WebSocket.
- `npm install -D esbuild -w apps/workbench` → esbuild 0.28.2 (min-release-age honoured by npm), pinned exactly.
- Scripts: `scripts/01-probe-mid-text.ts`, `02-adapter-node.ts`, `03-feasibility-page.ts`, `04-feasibility.ts`.

### Why
The page's design depends on the numbers: if SQLite took minutes or gigabytes, the plan was precompiled modules with
per-unit recompiles.

### What worked
- `02-adapter-node.ts` (node): every example compiles; the adapter's Wasm equals `wasmBinary(program)` with a trace on
  ("same as wasmBinary: true" for hello, loops, fib, sort, mandel, freestanding, doom).
- `04-feasibility.ts doom,sqlite,doom-x64` (log `various/feasibility-1.log`):
  - `doom: ok true, compile 4935 ms (in worker 4925), wasm 853 ms 451644 B` — renderer peak RSS 740 MiB;
  - `sqlite: ok true, compile 8561 ms (in worker 8446), wasm 2532 ms 902980 B` — 921 MiB;
  - `doom-x64: … x64 2391 ms 119473 lines` — 873 MiB.
- Bundles: worker 406 KiB (133 KiB gzipped), native chunk 282 KiB (90 KiB), the C library 780 KiB gzipped.

### What didn't work
- `build/projects.ts` first assumed the manifests' `root` was the source tree: `ENOENT … _third_party/sqlite-3.54.1/sqlite3.c`
  and `… _third_party/LICENSE`; both manifests have `root: ""` (the tree is `include[0]` for Doom, `0/sqlite-amalgamation-3540100` for SQLite).
- `freestanding.c` compiled to 0 functions: without the library, only `main` and `export_name` functions are roots. The
  example now exports its functions with `__attribute__((export_name(…)))`.
- Chromium: `FATAL:…zygote_host_impl_linux.cc:144] No usable sandbox!` — the laptop has unprivileged user namespaces off;
  `cdp.ts` passes `--no-sandbox` (it opens only pages the build made).
- The peak-memory reader first found no renderer: zygote-forked processes rewrite their cmdline with spaces, and their
  children hang off non-main threads; fixed (`/proc/<pid>/task/*/children`, split on `\0` and spaces).
- The first background run of `04-feasibility.ts hello` sat for 180 s without output (stopped); the same command in the
  foreground finished in seconds. Not reproduced; noted.

### What I learned
- No stack trouble in the browser: ctk-c's recursion over SQLite fits Chromium's default worker stack.
- The browser compile is a little faster than node's for the same adapter (Doom 4.9 s vs 6.2 s): node runs the
  TypeScript sources through its type stripping, the page runs esbuild's minified bundle.
- The toolkit prints every IR already (`String(value)` per op format), so the "mid printer" is ~20 lines
  (`printFunction`): lines with the value's ref, its source position and its block.

### What was tricky to build
- Lazily loaded native backends that share the worker's IR registry: a self-contained chunk would carry its own copy of
  the toolkit and mid, and mid values made by one copy are not the other's. The native chunk is bundled with the
  toolkit and mid replaced by `globalThis.__ctkShared` (an esbuild plugin), and the worker loads it with
  `importScripts` of a Blob URL on first use.

### What warrants a second pair of eyes
- `optimizeMid`'s control flow was rewritten to report each pass; it must run the same passes in the same order as
  before (checked by reading; packages/mid's tests and the gate will tell).

### What should be done in the future
N/A

### Code review instructions
- Hooks: `git diff e822d43 -- packages/mid/src/opt apps/c/src/index.ts packages/backend/src`.
- Rerun phase 1: `node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/04-feasibility.ts doom,sqlite`.

### Technical details
- The libc pack is 2.7 MB of text because it holds every header of the sysroot (a program may include any) besides the
  files the members read.
