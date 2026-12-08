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

## Step 3: The page: runners, the build, the smoke test, the tests; two commits

With the adapter and the shell in place, I wrote ctk-c's page half: the runner worker, the four runners, the page
script, the About text, the build of `dist/workbench.html` (and `--full`), a static server and a headless-Chromium
smoke test, then the unit tests of both workspaces and their gate suites. The built page works served and from
`file://`: hello compiles and runs, the freestanding example's exports answer, SQLite compiles in the page and answers
a query in its console, Doom compiles and runs frames in a canvas, the x86-64 output loads the native chunk.

The hooks went in as their own commit (579bcaa), then the two workspaces (a606b5a).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phases 3–5: the app, the single-file page, its smoke test, tests in both modes, the gate.
**Inferred user intent:** A page one can open from disk and use for real: compile, inspect, run.
**Commit (code):** 579bcaa — "CTK-026: observe hooks for pass tracing in ctk-c, mid's optimizer and the backends;
ctk-c's exports map"; a606b5a — "CTK-026: packages/workbench (the shell, ported from IR Workbench) and apps/workbench
(ctk-c's workbench page)"

### What I did
- `apps/workbench/src/run-worker.ts`: runs a module in a worker with apps/c's WASI host (`wasiHost`, `jsImports`,
  `memFS`, `WasiExit`); modes `command` (`_start`), `exports` (calls "name arg…"), `repl` (`repl_open`, then each line
  through `repl_buffer`/`repl_exec`). A freestanding module's `env` imports are stubbed to throw if called.
- `src/runners.ts`: `wasi`, `exports`, `sqlite` (the terminal's prompt; a statement goes when a line ends in `;` or is a
  dot command), `doom` (doom.js's host ported: `ctk_dg` imports, the palette as ABGR, doomkeys, `requestAnimationFrame`
  ticks, `window.doom` with frames and a frame hash for tests; the WAD via `ctx.external`).
- `src/page.ts`, `src/about.ts`: the blobs → built-in projects (each group unpacked once, on first open), `connect()`
  (a Blob worker, `WorkerClient`, `init` with the packed library and the native chunk), the About text with the
  licences and a table of the build's blobs.
- `build/build.ts`, `build/serve.ts` (127.0.0.1 only: the page, the full page, the WAD from the cache), `build/smoke.ts`.
- `build/cdp.ts`: `Log.enable` (CSP violations come as log entries); Chromium spawned `detached` and killed by process
  group.
- Tests: `packages/workbench/test/{project,diff,build,worker}.test.ts` (8), `apps/workbench/test/{trace,libc,build}.test.ts`
  (16). `tools/gate/suites.ts`: `test/packages/workbench` and `test/apps/workbench` (data: wasi-libc, sqlite-3.54.1,
  doom-e257a09-freedoom-0.13.0), and the two workspaces allowed in `tools/gate/test/select.test.ts`'s check.
- READMEs for both workspaces.

### Why
The smoke test is the acceptance test the brief asks for (served and `file://`; hello, Doom frames, a SQLite query); it
needs Chromium, so it is not in the gate, while the unit tests (trace changes nothing, the browser library, the page's
build round trip) are.

### What worked
- `npm run build -w apps/workbench -- --full`: `workbench.html, 6015 KiB (worker 406 KiB→177 KiB, native 282 KiB→120 KiB,
  runner 15 KiB→7 KiB, libc 3536 KiB→1040 KiB, files-sqlite 11818 KiB→3956 KiB, files-doom 1803 KiB→558 KiB, page 87 KiB→87 KiB) in 1042 ms`;
  `workbench-full.html, 19630 KiB (freedoom1.wad 28120 KiB→13615 KiB)`.
- `node --conditions=ctk-source build/smoke.ts` (laptop, rough timings): all passed, both sessions. Served: hello
  897 ms / 31 functions and runs ("hello from ctk-c, 2 arguments"), trace 22 steps, x86-64 10,911 lines, freestanding
  `add(2, 3) = 5`, SQLite 8,352 ms / 1,702 functions and `42|xyz` for `SELECT sum(a), group_concat(b, '')`, Doom
  4,030 ms / 648 functions and `{"frames":20,"hash":3867676485,"exited":null}`, no console errors; renderer peak RSS
  1,581 MiB (all of it in one page). `file://`: the same, SQLite 9,122 ms, Doom 5,989 ms (in workbench-full.html), same
  frame hash; peak 1,136 MiB.
- Screenshots (not committed): the IR view with a step, the diff of `sqlite3VdbeExec` (8,369 lines) at mid/simplify
  against the previous change (+68 −203), the CFG with its back edge, Doom's Freedoom title screen beside the
  `R_DrawColumn` source and Wasm output. The IR view of `sqlite3VdbeExec` renders in 30 ms, its diff in 46 ms (virtual list).
- Tests: packages/workbench 8/8 and apps/workbench 16/16 in both checks modes (apps/workbench: 30 s off, 67 s on);
  tools/gate 32/32.

### What didn't work
- The first CDP try printed its results and then hung (`timeout 120` → exit 124): after `close()`, node still had two
  sockets open — Chromium's zygote and renderers inherited the stderr pipe and outlived the SIGKILL of the main process.
  Fixed: spawn `detached`, kill the process group (`process.kill(-pid)`), destroy the pipe.
- packages/workbench's CSP test failed on my own regex: `The input was expected to not match the regular expression
  /unsafe-inline'[^;]*script|…/` — it matched `style-src 'unsafe-inline'; img-src … script`. Now
  `/script-src[^;]*'unsafe-(inline|eval)'/`.
- tools/gate's suites check: `AssertionError [ERR_ASSERTION]: test/packages/workbench: packages/workbench` — the test's
  fixed workspace list did not know the new workspaces; added them as the earlier new ones were.

### What I learned
- Chromium reports CSP violations through the Log domain, not as exceptions: the smoke test enables it, and the
  console stayed clean.
- From `file://` there is no fetch of the WAD (opaque origin); the full page carries it, and once loaded either way it
  is kept in IndexedDB.

### What was tricky to build
- The SQL console in a non-blocking page: SQLite's shell blocks on stdin, so `sqlite_repl.c` exports `repl_open`,
  `repl_buffer` and `repl_exec`, and the runner worker stays alive between lines; the terminal sends a statement when a
  line ends in `;`.

### What warrants a second pair of eyes
- The full smoke session's renderer peak (1.6 GB) is the sum of SQLite's compile, Doom's compile and the running game in
  one page; a phone would not manage it, a laptop does.
- `apps/workbench`'s gate suite reads SQLite's and Doom's sources from `$CTK_THIRD_PARTY` (the build test); the gate
  checks they are there before the job starts.

### What should be done in the future
- A precompiled-output cache per project (so Doom runs before it is compiled) and per-unit recompiles; not needed for
  speed now (§11).

### Code review instructions
- `npm run build -w apps/workbench -- --full && npm run smoke -w apps/workbench`; open
  `apps/workbench/dist/workbench.html` from disk, or `node --conditions=ctk-source apps/workbench/build/serve.ts`.
- `npm test -w packages/workbench -w apps/workbench`.

### Technical details
- The page's CSP: `default-src 'none'; script-src 'sha256-…' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src
  'unsafe-inline'; img-src data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'`.

## Step 4: The gate passes; it counts as the final gate

`npm run gate -- affected --base e822d43` on a606b5a passed: 45 jobs on uu and bling, 434,248 passed, 12 min 22 s. Because
the root lockfile changed (two new workspaces) and the hooks touch packages/mid, packages/backend and apps/c, "affected"
selected every native suite: `gate full --dry-run` selects the same 40 suites on uu and 5 on bling. The coordinator
decided (message during the run): "Count it as your final gate if it passes and you don't change mid, backend or
apps/c/src afterwards. Don't run `gate full` on top of it. … For later changes confined to packages/workbench and
apps/workbench, run only those two workspaces' tests and the smoke test." So no `gate full` was run.

### Evidence and commits
- `gate affected: PASS: 45 jobs on uu, bling, 101 records, 434248 passed, 9316 skipped; 12 min 22 s; tree d7487060d9c5
  (HEAD a606b5a)`; run record `tools/gate/out/runs/workbench-20261207-171337-2148.json`.
- Among them: `test/packages/workbench: checks-off 8, checks-on 8`, `test/apps/workbench: checks-off 16, checks-on 16
  (5 min 37 s)`, `test/apps/c: 199/199`, `test/packages/mid: 55/55`, `test/packages/backend: 10/10`, `test/tools/gate: 31`,
  corpora, realworld (lua, sqlite, zlib), spec on bling, bench, gb.
- `npm run gate -- full --dry-run`: `uu: 40 suites, bling: 5 suites` — the same selection.

### Noteworthy decisions or failures
- apps/workbench's suite took 5 min 37 s on uu (97 s on the laptop, both modes): its tests build the C library pack
  and the page, which share the host with the corpora. `minutes` in suites.ts raised from 2 to 6 so the packer starts it
  early (tools/gate tests 32/32 after the change). That edit is to tools/gate only, not to mid, backend or apps/c.

### Remaining requirements and next action
- Commit the docs (design §6 sizes, diary, tasks, changelog) and the suites.ts timing; report to the coordinator.

## Step 5: The project menu never opened (it was clipped), and the target menu was empty until the first compile

The user rebuilt `workbench-full.html` from main (1d3adfc) and reported: "thedropdown for presets doesn't work it seems". The "presets" are the header's project menu, which was IRWB's preset picker; its element is `#projMenu`, class `menu presets`.

The menu does open: clicking the button sets `hidden=false` once, and the menu gets `display: flex` at 380×483 px below the button. But `.bar .proj` has `overflow: hidden` (workbench.css:818). That rule was added so the project title could shrink in a narrow header, and it clips the absolutely positioned menu to the button's box. What shows at the menu's place is the dock's tab row, so the click looks like it does nothing. The bug has been there since CTK-026 landed (a606b5a). The smoke test switches projects through the URL hash, so it never used the menu.

A second, smaller defect: the target `<select>` was empty, with 0 options, until the first compile. The worker connects at boot and sets `targets`, but nothing redraws the header until something else does.

### Prompt Context
**User prompt (verbatim):** "where''s workbench-full.html and can we recreate it with all the new stuff?", then "thedropdown for presets doesn't work it seems"
**Assistant interpretation:** Rebuild the full workbench from current main, then find and fix the broken header dropdown.
**Inferred user intent:** A working workbench page with the phase 4c compiler changes in it.
**Commit (code):** see below — "workbench: the project menu opens on top (the header no longer clips it); the target menu fills when the worker starts"

### What I did
- Built from main in a fresh worktree, `compiler-toolkit-wt/wb-main`: `CTK_THIRD_PARTY=…/_third_party npm run build -w apps/workbench -- --full`. It took 22 s: `workbench-full.html` is 19,641 KiB, and `workbench.html` 6,026 KiB. `npm run smoke -w apps/workbench` passed every check.
- Reproduced the bug in Chromium with the Playwright MCP tools on `serve.ts`'s page. After clicking `#projBtn`, `#projMenu` was not `hidden` and was `display: flex`, but `document.elementFromPoint` inside the menu's rectangle returned `tabact`, a dock tab. Its parent `.proj` had `overflow: hidden`. Injecting `.bar .proj{overflow:visible} .bar .projbtn{overflow:hidden}` made the menu the element on top.
- The fix:
  - workbench.css: `.bar .proj` no longer clips, and `.bar .projbtn` does, so the title still truncates in a narrow header.
  - app.ts: the target `<select>` starts disabled with a `target` placeholder; `renderBar()` runs when the worker connects; the menu is enabled once the targets are known.
- smoke.ts gained two checks in both sessions: "the target menu has N targets before any compile", and "the project menu opens on top of the page (N projects)". The second clicks `#projBtn` and requires `elementFromPoint` inside the menu to be inside the menu.

### Why
The project menu is the main way to switch projects in the page. A smoke check that only uses the URL hash cannot see a menu that is clipped.

### What worked
- **With the fix:** smoke all passed, including `ok served: the target menu has 4 targets before any compile` and `ok served: the project menu opens on top of the page (9 projects)`, and the same for `file:`. Tests: packages/workbench 10/10, apps/workbench 16/16.
- **Without the fix** (app.ts and workbench.css stashed, rebuilt): `FAIL served: the target menu has 0 targets before any compile`, `FAIL served: the project menu opens on top of the page (9 projects)`, the same two for `file:`, and `smoke: 5 failed`.

### What didn't work
N/A

### What I learned
`overflow: hidden` on a positioned container clips its absolutely positioned descendants, menus included. Truncation belongs on the element whose text is truncated.

### What was tricky to build
Nothing. The first look was misleading because the menu's state was correct (not hidden, `display: flex`) while nothing appeared on screen. `elementFromPoint` is the test that shows it.

### What warrants a second pair of eyes
- The narrow-screen rules (`@media (max-width: 640px)` and `1060px`) still truncate the title. Check the header at about 600 px wide.
- The fifth failure in the no-fix run was not identified. It is presumably knock-on from the same bug; with the fix every check passes.

### What should be done in the future
N/A

### Code review instructions
`packages/workbench/src/page/workbench.css` (the `.bar .proj` rule), `packages/workbench/src/page/app.ts` (`connection()`, `renderBar()` and the header markup), `apps/workbench/build/smoke.ts` (the two header checks). Run `npm run build -w apps/workbench -- --full && npm run smoke -w apps/workbench`.

### Technical details
- The cause line, before: `.bar .proj { flex: 0 1 auto; min-width: 120px; overflow: hidden; }`.
- The page's `#projMenu` is `position: absolute; top: calc(100% + 6px)` inside `.proj`, which has `position: relative`, so `.proj` is its containing block and its overflow clips the menu.

## Step 6: PR #32's review: a one-target adapter never got its target

The automated review of PR #32 (comment 4842443847, `packages/workbench/src/page/app.ts:507`) found a real bug in Step 5's fix. The target `<select>` starts with one placeholder option. `renderBar()` rebuilt the options only when their count differed from the number of targets, so an adapter with exactly one target matched the placeholder's count and never got its option: the menu stayed on the placeholder, enabled. The comparison is now by ids, in a helper with a unit test.

### Prompt Context
**User prompt (verbatim):** see Step 5 (standing authorization to address review comments and merge)
**Assistant interpretation:** Fix the review finding at its cause, with a test that fails without the fix.
**Inferred user intent:** A working target menu for every adapter, not only for apps/workbench's four targets.
**Commit (code):** see below — "workbench: the target menu compares target ids, not counts, so a one-target adapter replaces the placeholder (PR #32 review)"

### What I did
- **`targetOptions(shown, targets)`** in `src/page/ui.ts` returns the options' HTML, or null when the select already shows exactly those ids in order, or when there are no targets. `renderBar()` uses it.
- **`test/ui.test.ts`:**
  - a one-target adapter replaces the placeholder;
  - four targets do too;
  - no rebuild when the ids already match, or when there are no targets;
  - a rebuild when the targets change;
  - escaping.
- **With the old count comparison put back into the helper:** `✖ the target menu replaces its placeholder, even for a one-target adapter`, and `ℹ pass 1 ℹ fail 3`. Restored: `ℹ pass 4 ℹ fail 0`.

### Why
The smoke test's page has four targets, so it cannot see a one-target adapter. A helper that needs no DOM can be tested in node.

### What worked
- packages/workbench: `npm test`, 14/14 in both modes.
- apps/workbench: 16/16.
- The full build, then `npm run smoke -w apps/workbench`: "smoke: all passed", including the two header checks in both sessions.

### What didn't work
N/A

### What I learned
A count is not an identity. A placeholder makes "same number of options" true for the wrong options.

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
N/A

### Code review instructions
`packages/workbench/src/page/ui.ts` (`targetOptions`), `app.ts` (`renderBar`), `test/ui.test.ts`.

### Technical details
PR gate before this change: `PASS  pr ctk-026/project-menu (r1267) on tree 62424285e6b13e4e after 4:38: 5957 items, 2746 run, 0 shared, 3211 already proven`.
