---
Title: Build diary
Ticket: CTK-JS-020
Status: active
Topics:
    - js
    - quickjs
    - compiler
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The build agent's diary: apps/qjs, QuickJS on ctk-c as an engine, the bytecode dump and decoder, the corpus and test262 baselines (phase A), and where phase B stands on CTK-045's pass."
LastUpdated: 2026-12-11T23:30:00-05:00
WhatFor: "What the build agent did, what failed with the exact command and error, the decisions, the numbers and the commits."
WhenToUse: "Reviewing apps/qjs, resuming CTK-JS-020, or writing its report."
---

# Build diary

Entries are in chronological order. Output is quoted as the commands printed it, abridged where marked.

## Step 1: The brief, and where the parallel branches stand

This step reads the guide (`design-doc/01-intern-guide-quickjs-futamura.md`, all of it), the gate script, the two
earlier diaries, and the state of CTK-045's and CTK-JS-019's branches, to decide how far this run can go. Phase A needs
nothing from anyone; phase B needs CTK-045's pass with R0, R5 and R11 (guide §5.7).

### Prompt Context

**User prompt (verbatim):** "Then launch a subagent, don't overtest / test just barely enough / set up gate setup up
front (and make it part of the design doc), and write a vault report when the agent is done.. Tell the agent to commit
at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

And since then: "again, minimal testing, let's move forward."

**Assistant interpretation:** Build CTK-JS-020 from the guide: phase A (apps/qjs, QuickJS on ctk-c with no-op
annotations, the build-time bytecode dump, the engine entry, the `qjs/corpus` and `test262/qjs` suites, the test262
baseline against node and apps/js); phase B and later only if CTK-045's pass is usable; one PR, not merged; minimal
testing (local focused tests, one narrowed checkpoint per milestone at most); a detailed diary; commits at each step.

**Inferred user intent:** Progress on a QuickJS-based JavaScript compiler without spending the session on test rounds,
and an honest statement of what the specializer still needs.

### What I did

- Read the guide (1,974 lines), `gate/45-qjs.ts`, `various/02-gate-config-and-plan.txt`, `log/01-diary.md`,
  `scripts/01-qjs-native-baseline.sh`, `scripts/02-qjs-bytecode-dump.sh`.
- `git fetch origin`: `origin/ctk-045/specialize` is at 5273eb7 ("specializer tests …, results and QuickJS
  assessment"); `origin/ctk-js-019/front-end` at 1ad765f; `origin/main` at 08bafb2 (CTK-JS-019 is not on main:
  `git show origin/main:apps/js/tools/test262.ts` fails).
- Read CTK-045's design doc §9 (worktree `compiler-toolkit-wt/specialize`, the same commit): §9.5 "Assessment: going
  on to QuickJS's `JS_CallInternal`".
- Read the pieces apps/qjs builds on: `apps/c/realworld/{manifest,fetch,build}.ts`, `apps/wasm/src/run/native.ts`,
  the package exports of apps/c (`.`, `./libc`, `./realworld/manifest`, `./realworld/fetch`) and apps/wasm
  (`./run/native`), `tools/gate/node-tests.ts`, CTK-JS-019's `apps/js/tools/test262.ts` and `test262-pin.ts`.

### What I learned

- CTK-045 at 5273eb7 meets R1 (intrinsics), R2 (call-site specialization on a constant argument), R3 (spec.const),
  and the facts channel, on its toys. Its §9.5 item 2 says of R5: "`JS_CallInternal` stores `sp` into its frame record
  and passes `sp` to every slow path … The spike refuses both. The pass needs *materialization* … This is the pass's
  work (CTK-045's successor)". R0 (helpers inlined before the pass) and R11 (prologue loops) are not addressed;
  its item 6 restates R11 ("Either key the stub on `argc` … or materialize `arg_buf`"). So, at the start of this run,
  phase B is blocked on R5 and probably R0 and R11; phase A goes first in any case and the question is asked again
  when it is done.
- The test262 data (`_third_party/test262-380d42b73e4b`) and the QuickJS archive are already on the laptop.
- `loadProject(name, { dir })` takes the manifest's directory, so apps/qjs can hold its own QuickJS manifest
  (`apps/qjs/quickjs/manifest.json`) and reuse `fetchProject` for the download, the sha256 and the patch.

## Step 2: apps/qjs: QuickJS on ctk-c, the bytecode dump, the decoder (phase A, steps 1 to 5)

This step creates the workspace and everything up to a working engine: QuickJS's release fetched and patched through
apps/c's real-world machinery, a `main` of our own with the build-time modes, a cached ctk-c build, the native run,
and the TypeScript decoder with QuickJS's stack-depth walk. `npm run qjs -- run ../js/corpus/fib.js --check
../js/corpus/fib.stdout` passes, through the source and through the bytecode pipeline.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase A of the guide (§11.1), steps 1 to 5.
**Inferred user intent:** The groundwork the specializer will need, without waiting for it.

### What I did

- `apps/qjs/package.json` (`@go-go-golems/ctk-qjs`, dependencies toolkit, ctk-c, ctk-wasm; `test` runs checks off
  only, guide §10.4), `tsconfig.json`, `README.md`; `.gitignore` gains `apps/qjs/out/`; `npm install` at the root.
- `apps/qjs/quickjs/manifest.json`: the same release and sha256 as apps/c's, `patches: ["ours:ctk-qjs.patch"]`, and
  sources/includes where `ctk-c:P` names a file of apps/c's package (its `quickjs-libc-wasi.c`, `wasi/missing.c`, the
  `wasi/` headers), resolved through `import.meta.resolve('@go-go-golems/ctk-c/package.json')`, not a relative path.
- `quickjs/ctk-qjs.patch`: phase A's patch only includes `ctk-qjs.h` after `dtoa.h` (guide §11.1 step 2).
  `c/ctk-qjs.h`: CTK-045's macro names (`ctk_specialize_on`, `ctk_assume_constant`, `ctk_assume_private`), empty unless
  `CTK_QJS_SPECIALIZE` under ctk-c (then `<ctk/specialize.h>`).
- `quickjs/quickjs-qjs.c`: apps/c's wasm32 configuration (`__EMSCRIPTEN__`, `CONFIG_STACK_CHECK`), then `quickjs.c`,
  then `c/ctk-qjs-dump.c` in the same unit (it reads `JSFunctionBytecode`, which `quickjs.c` keeps static).
- `c/qjs-main.c` replaces `qjs.c`: run a script (file or stdin), `--compile IN OUT` (`JS_EVAL_FLAG_COMPILE_ONLY` +
  `JS_WriteObject`), `--run-bytecode IN` (`JS_ReadObject` + `JS_EvalFunction`), `--dump IN` (every function's header
  and relocated bytecode as JSON lines). An uncaught exception: status 1 and `uncaught <constructor name>: <String(e)>`
  on stderr. A script is never guessed to be a module (`.mjs` only).
- `src/build.ts` (`buildQuickJS`: `fetchProject`, then `compileProgram` with `hosted(include)`, then `compileNative`;
  cached under `apps/qjs/out/build/quickjs-<key>/` where the key hashes QuickJS's tree, apps/qjs's C, apps/c's WASI
  port and the compilers' sources), `src/run.ts` (`runQjs`, `runQjsAsync`, `uncaught`), `src/bytecode.ts`
  (`parseOpcodes`, `decode`, `walk`, `disassemble`, `checkWalks`), `src/index.ts` (`compileJS`, `dumpBytecode`),
  `src/cli.ts` (`fetch`, `build`, `run`, `bytecode`, `walk-check`).
- Before ctk-c: `qjs-main.c` built with gcc against the patched tree (scratch, `qjs-gcc`), every mode tried: `sum`'s 41
  bytes in the dump are the guide's §2.4.2 bytes.

### What worked

```text
$ node --conditions=ctk-source --stack-size=4000 src/cli.ts build
building QuickJS with ctk-c (key 46c2d1b2b12e0b9f) into …/apps/qjs/out/build/quickjs-46c2d1b2b12e0b9f
built QuickJS: ctk-c 19307 ms, native 14761 ms, 199967 mid values, 1391880 bytes of shared object
… 34.995 total

$ … src/cli.ts run ../js/corpus/fib.js --check ../js/corpus/fib.stdout
6765
check: stdout equals ../js/corpus/fib.stdout
$ … src/cli.ts run ../js/corpus/fib.js --bytecode --check ../js/corpus/fib.stdout
check: stdout equals ../js/corpus/fib.stdout
```

`bytecode ../js/corpus/sum.js` prints `sum` exactly as the guide's §2.4.2 table (depths 0 0 1 0 0 1 0 1 2 1 …, leaders
0, 10, 17, 37). `walk-check` over the 56 corpus programs: 532 functions, every walk equal to QuickJS's `stack_size`;
`maps.js` does not compile (V8's `%HaveSameMap`).

### What didn't work

- `q="node … src/cli.ts"; $q run …` in zsh: `(eval):1: no such file or directory: node --conditions=ctk-source
  --stack-size=4000 src/cli.ts` (zsh does not split a variable); a shell function instead.

### What I learned

- The opcode numbering is the `DEF` lines in order; the `def` lines are temporary opcodes that share numbers with the
  short opcodes and never reach final bytecode, so the table skips them.
- `compute_stack_size`'s `stack_size` is the deepest stack after any instruction, not only on entry; the walk keeps
  both, and then agrees on every function seen.

### What was tricky to build

- The source of a few C files is apps/c's. Copying them would fork QuickJS's WASI port; a relative `../../c/…` path
  would break AGENTS.md's rule in spirit. The `ctk-c:` prefix in the manifest, resolved through the package, keeps one
  copy; apps/c's harness never reads this manifest (its `loadProject` only validates it).

### What warrants a second pair of eyes

- The build cache key (`buildInputs` in `src/build.ts`): it hashes the compilers' `src/` trees and apps/c's `libc/*.ts`
  and `members.json`, not wasi-libc's built archive itself; a rebuilt archive with the same sources keeps the key.

### Code review instructions

- Start at `apps/qjs/src/build.ts`, `apps/qjs/c/qjs-main.c`, `apps/qjs/src/bytecode.ts` (`walk`).
- `cd apps/qjs && npm run qjs -- build && npm run qjs -- bytecode ../js/corpus/sum.js`.
