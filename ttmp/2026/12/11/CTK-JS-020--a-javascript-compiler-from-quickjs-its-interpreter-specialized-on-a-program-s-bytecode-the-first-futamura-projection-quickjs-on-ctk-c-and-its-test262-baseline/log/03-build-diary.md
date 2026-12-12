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

## Step 3: The suites and the baselines (phase A, steps 6 and 7), and the phase A checkpoint

This step writes the two runners, measures the baselines, checks every failure against QuickJS built by gcc, and sends
phase A's one narrowed checkpoint. QuickJS on ctk-c passes 17,994 of test262's 18,229 selected language tests, and every
one of its 235 failures fails the same way on a gcc build: ctk-c adds no failure. On apps/js's corpus it passes 37 of
56; the other 19 print what QuickJS prints (its `console.log` formatting, its error messages), byte for byte the gcc
build's output.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Phase A steps 6 and 7 (guide §11.1), and the milestone's checkpoint (§10.1).
**Inferred user intent:** A conformance baseline for the QuickJS route, comparable with apps/js's.

### What I did

- `tools/corpus.ts`: `interp` compiles each program with QuickJS (`--compile`), runs it from its bytecode
  (`--run-bytecode`), compares stdout with node's `.stdout`. The corpus's convention (apps/js's runtime) ends stdout
  with `uncaught <String(e)>` when a program throws; the runner appends that line from qjs-main's report. A program
  may end with status 1 and an uncaught exception, as `exceptions.js`, `throw.js`, `trycatch.js` do under node.
  `KNOWN_GAPS` lists the 19 programs whose output is QuickJS's own, with the reason.
- `tools/test262.ts`: CTK-JS-019's data, selection and pass rules copied (its runner imports apps/js's engines), one
  native process per test with the program on stdin; parse-time negatives through `--compile - -`. A `node` reference
  column (`tools/node-script.ts`: the same text through `vm.Script` / `runInThisContext`, a process per test), not a
  gate item. `--walk-check`: each test's bytecode dumped and walked.
- `tools/fetch.ts` for the gate's `qjs-quickjs` fetch; `tools/test262-pin.ts`, the same commit and digest as
  CTK-JS-019's.
- Differential check of the failures against QuickJS built by gcc from the same patched sources and the same
  `qjs-main.c` (scratch build `qjs-gcc`, native 64-bit): the corpus by `diff` of stdout+stderr+status on all 56
  programs; test262's 235 failures re-run through `qjs-gcc` with the runner's own `verdict` (a scratch script).
- `gate/45-qjs.ts`: `EXPECT` raised to tests 7, corpus `interp` 37, test262 `interp` 17,994; minutes from the
  measurements (corpus 2, test262 6). Committed 80e9bc2.

### What worked

```text
$ node --conditions=ctk-source --stack-size=4000 tools/corpus.ts --jobs 8
qjs/corpus: 37 of 56 pass                                         (1.5 s)

$ for f in *.js; do … ctkc-wasi … qjs $f vs qjs-gcc $f …; done
56 programs, 0 differ between ctk-c and gcc builds

$ node … tools/test262.ts --engines interp --jobs 8 --summary … --records …
18229 items in 62 s
interp: 17994 of 18229 pass
       153  uncaught SyntaxError      (84 `import.source`/`import.defer` "meta expected", 45 accessor fields, 16 decorators, …)
        34  uncaught InternalError    (stack overflow: the tco tests, 100,000 tail calls)
        27  uncaught ReferenceError   ($262 not defined: no host object, as in apps/js's runner)
        20  uncaught Test262Error
         1  expected a ReferenceError at runtime time, it ran to its end

$ node --conditions=ctk-source gcc-diff.ts t262-interp.records qjs-gcc
235 interp failures: 235 fail on the gcc build too; pass there: 0 []

$ node … tools/test262.ts --engines node --jobs 8
18229 items in 793 s
node: 17747 of 18229 pass        (v24.18.0 through vm.Script: eval-code 202 of 295, 50 early errors V8 reports late)

$ node … tools/test262.ts --walk-check --jobs 6
18229 pass: 296,328 functions walked in the 13,805 tests that compile, every walk equal to QuickJS's stack_size
```

The baseline, on CTK-JS-019's selection (test262 380d42b73e4b, `test/language` less module, async and fixtures):

| engine | pass | of |
|---|---|---|
| QuickJS 2026-06-04 on ctk-c, interpreted, native x86-64 | 17,994 | 18,229 |
| node v24.18.0 (this runner's `vm.Script` column) | 17,747 | 18,229 |
| apps/js `ign` (CTK-JS-019's diary step 5, not re-run here) | 9,688 | 18,229 |
| apps/js `native` (CTK-JS-019, its sample) | 1,163 | 2,279 |

The phase A checkpoint, narrowed as guide §10.1 says:

```text
$ npm run gate -- checkpoint --base 8be63b2 --suites test/apps/qjs,typecheck/apps/qjs,qjs/corpus,test262/qjs --arch x64 --detach
submitted r4496: checkpoint ctk-js-020/quickjs-futamura: 18288 items, expected about 20 min (configured times: no run of these suites measured yet)
  test/apps/qjs, qjs/corpus, test262/qjs: fetch qjs-quickjs (…) runs before its jobs, on each host that runs one: no host has its data yet
```

### What didn't work

- The first `node` column spawned `tools/test262.ts --node-script` without `--conditions=ctk-source`: all 748 tests of
  `for-of` failed with `exit N: node:internal/modules/esm/resolve:N`. It also loaded the whole toolkit per process
  (66 s for 748 tests). A file with no imports but node's (`tools/node-script.ts`) fixed both: 31 s.

### What I learned

- node is not a better reference than QuickJS here: under `vm.Script` it passes fewer tests (eval-code and early
  errors), so the number to quote for "against node" is this column with its caveat.
- The corpus's `.stdout` files are node's `console.log` formatting; QuickJS's differs for objects, arrays and error
  messages, so 37 of 56 is QuickJS's ceiling on this corpus, not ctk-c's.

### What should be done in the future

- A `$262` host object (as QuickJS's own `run-test262.c` defines) would add up to 27 tests on every engine.
- When CTK-JS-019 is on main, one test262 runner core for both apps (pin, fetch, metadata, selection, summary).

## Step 4: CTK-045 merged; phase B's first stub, and four gaps of the pass on QuickJS

CTK-045 pushed 8d9c67d ("CTK-JS-020's R0, R5, R11 on the toy …") while phase A ran: its design doc §9.6 marks R0, R5,
R11 as met on the toy, R6 to come. That is the brief's condition for phase B, so I merged `origin/ctk-045/specialize`
(3b5bafb) and built the patch of guide §6.2 and a stub for `sum`. The pass refused, then failed internally, in five
ways; one was this ticket's patch, four were the pass meeting an interpreter of QuickJS's size and idioms for the
first time. With those fixed, `sum` specializes (2,259 nodes, 21 key values, 11 calls with the stack materialized),
binds at run time, and prints the interpreter's result.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The brief: "When its pass works on the toy, merge its branch and start phase B … Don't
build a competing pass."
**Inferred user intent:** The first Futamura projection on a real interpreter, with CTK-045's pass, not a new one.

### What I did

- `git merge --no-edit origin/ctk-045/specialize` (3b5bafb, no conflicts: CTK-045 touches apps/c and packages/mid).
- The patch is now made by `scripts/03-make-ctk-qjs-patch.ts` from the pristine `quickjs.c` (every edit must match
  exactly once): `ctk-qjs.h` included, a `ctk_code` field in `JSFunctionBytecode`, `JS_CallInternal` a wrapper of
  `js_call_bytecode(…, img)` that passes `ctk_no_image` (a `volatile` NULL, so the interpreter's own call is never a
  constant image), the image path of the prologue (sizes from the image, arguments always copied with a constant trip
  count, `ctk_assume_private(local_buf, alloca_size)`, no pointer into the private block stored in `sf`), the marker,
  the exception path (free the stack, return), the exit (`b_var_ref_count`, no generator exit), and `ctk_bind` calls in
  `JS_ReadFunctionTag` and `js_create_function`.
- `c/ctk-qjs-bind.c` (binding by content, FNV-1a, binary search), `c/ctk-qjs-noimages.c` (the interpreter build's empty
  table), `src/images.ts` (the subset, images and stubs as C), `src/compile.ts` (split out of `index.ts`),
  `buildProgram` in `src/build.ts` (the program's C included into `quickjs.c`'s unit through `CTK_QJS_PROGRAM`,
  because `js_call_bytecode` is static there), `cli.ts build FILE` and `run --engine spec --stats`.
- Commits: 0253e0c (the pass), 3c075bd (apps/qjs).

### What didn't work

Each line is the report of `npm run qjs -- build sum.js --engine spec --only sum`, in order:

1. `the key at then74 is not a constant (dptr), from loop71 key undefined`: the generator resume at the top of
   `JS_CallInternal` (`pc = sf->cur_pc; goto restart`) is reachable when `func_obj`'s tag is unknown. Fixed in the
   patch: `if (!img && (flags & JS_CALL_FLAG_GENERATOR))`.
2. `an address into private region 10 at an offset that is not constant`; with a temporary debug message:
   `%2780 = i32.shl %2774, … <- %2774 = call f39(%552)`: `get_u16(pc)` was a call. R0 is met on the toy, not here:
   `specializeMid` inlines with `inlineCalls(…, { callers })`, which keeps `MAX_CALLER` = 4,000 values per caller, and
   `js_call_bytecode` is far larger. Fixed: `maxCaller: Infinity` for interpreters.
3. `the address of a private region reaches i32.gt_u (%9828)`, debug `args p10+40,p10+24`: `while (sp > stack_buf)`.
   Fixed: two addresses into one region compare (and subtract) by their offsets.
4. `a i64.load of private region 11 at 0 reads a value stored as f64`: NaN-boxing's union (`__JS_NewFloat64`). Fixed:
   a same-width load of another type is a reinterpret.
5. `internal: region 10 at 0 missing on an edge into node 185`, debug `edge entries [] node entries [[0,8,"i64","dyn"],
   …]`: `spec.private` made a new region id each time its node was evaluated, so phase 2 named another region than
   phase 1's states (R4 "meets, untested" in CTK-045's table). Fixed: one region per marker, as `stack.slot` does.

The debug messages were temporary (`git checkout` before the fixes); the fixes are 0253e0c. apps/c's
`test/specialize.test.ts` (CTK-045's toys) still passes: `ℹ pass 3`, `ℹ fail 0`.

### What worked

```text
$ npm run qjs -- run loop.js --engine spec --only sum --stats       (loop.js: sum(1000000))
499999500000
ctk-qjs: 1 of 2 functions bound to compiled code

callgrind, laptop, native x86-64 (ctkc-wasi … qjs …):
  interp, empty.js        2,665,980
  interp, loop.js       497,679,108      (495 per iteration, as the guide's §1.4)
  spec,   loop (sum)    198,898,921      (196 per iteration: 164 in qjs_stub_1, 18 + 14 in two helpers it calls)
```

### What I learned

- The four pass gaps are general, not QuickJS hacks: a real interpreter is large (the inliner's limit), compares
  pointers into its stack, punns through unions, and allocates its frame with `alloca`. They belong in CTK-045; this
  branch carries them minimally (one commit, its message lists them).
- 196 instructions per iteration is 2.5× fewer than interpreted but far from the guide's "30 to 40 mid operations":
  the stub still runs 164. Where they go is phase B's next measurement (tag facts, R7, and the materializations).

### What warrants a second pair of eyes

- 0253e0c changes CTK-045's pass on this branch. When CTK-045 lands, its owner should take these four or replace
  them; the commit is self-contained for that.
- The image path stores NULL into `sf->var_buf`, `sf->arg_buf`, `sf->var_refs`. That is only sound for the subset
  (no closures over the frame, no `arguments`, no direct eval); `images.ts`'s `SUBSET` is what guarantees it.

## Mid-course note: is testing slowing this down?

Asked for by the brief. No. So far the testing has been: the two apps/qjs test files (2 s once QuickJS is cached),
CTK-045's `specialize.test.ts` once after touching its pass (13 s), and one narrowed checkpoint (r4496), sent with
`--detach` and not waited on. The local measurements (the corpus in 1.5 s, test262 on interp in 62 s, the walk check
in 10 min, the node column in 13 min) are the phase's deliverables, not verification rounds; the two long ones ran in
the background while phase B was being built. What does cost time is the build itself: every specialized program is a
build of all of QuickJS (about 20 s in ctk-c, 10 s native, plus the specializer), so a corpus run on `spec` is 56
builds; that cost is the product's, and the runner builds them in parallel child processes.

## Step 5: The specialized corpus made correct, one refusal at a time

The first whole corpus run on `spec` failed 8 of 56 programs, and in the programs that passed 37 stubs were refused,
for four reasons (one of them size: more than 20,000 nodes, 5 stubs). This step takes the refusals one at a time, each
first reproduced on a toy interpreter that runs in five seconds instead of a 40-second QuickJS build, then widens the
subset of opcodes. Along the way the laptop ran out of memory and rebooted (22:53, 2026-12-11): my re-run with
`--jobs 7` was one of the main loads.

### Prompt Context

**User prompt (verbatim, from the coordinator, 2026-12-12):** "Resume CTK-JS-020: commit your uncommitted work first,
then continue phase B. The laptop ran out of memory and rebooted at 22:53, which stopped you. Your corpus run with
`--jobs 7` (each QuickJS build allowed a 12 GB heap) was one of the main loads, so please run it with one job from now
on. […] 1. Review and commit the uncommitted files in sensible commits, the packages/mid/src/spec/specialize.ts change
included (say in the message what it fixes, with its test). […] 2. Fix the failing specialized corpus programs, one
program at a time. Reach a correct specialized corpus before any optimization. Report coverage honestly, including what
stays interpreted. 3. One narrowed native checkpoint at the end, one timing request if the numbers are worth having. No
repeated test262 or whole-corpus runs while developing. 4. The implementation report in design-doc/ […] Don't
overengineer: the smallest thing that answers whether the specialized QuickJS works and how fast it is. […] Start EVERY
heavy local command with `batch` […]" Then: "don't send a checkpoint, the user wants one test run at the end. All open
tickets get merged together and tested once on the combined result. […] Make sure the suites your branch adds are
registered in `.gate.d/`, so the integration run picks them up."
**Assistant interpretation:** Correct first, measured once, no gate request from this branch.
**Inferred user intent:** Know whether a specialized QuickJS works and how fast it is, without loading the machines.

### What I did

- The first spec run (before the reboot): 48 of 56. `coercions` did not build (`legalize-mid: qjs_stub_9: br (br) uses
  the frame %4501`); `maps` is V8 natives syntax, which QuickJS does not compile; the other six (`polycalls`,
  `profiles`, `regexps`, `regexpstrings`, `retype`, `shapes`) ended with `the build process ended with status 0 and no
  result`: I had stashed the working tree for a few seconds while they started, so they ran the committed runner.
- `buildProgram` builds a program again without a stub that a later stage refuses, so a program always builds.
- `scripts/10-spec-reports.py`: functions, specialized functions and refusals per program, from the builds' reports.
- `apps/c/test/specialize/boxed.c`: a toy built as `JS_CallInternal` is (NaN-boxed values, an alloca stack reached by
  pointer, helpers with a union, a runtime function that writes above the stack's top, arguments freed by index),
  checked copy by copy against the interpreter (`checkCopies`). Each fix below first failed on it, except the first.
- The fixes in `packages/mid/src/spec/specialize.ts`:

  | refusal on QuickJS | cause | fix |
  |---|---|---|
  | `br uses the frame` (13 stubs) | each copy of an inlined helper entered a frame of its own; copies that join passed the handle as a block argument | one frame around the specialization for the slots that stay memory; regions end at `frame.leave` |
  | `addresses into a private region differ where paths join` (18) | the exit frees locals and stack in a loop over an address; after 8 copies its turns joined | states with different addresses are never candidates for a join |
  | `reads memory the pass does not know` (1) | `js_post_inc_slow` writes `sp[0]`, a slot never written before | the word at an address passed to a call is read back |
  | `an address … at an offset that is not constant` (3) | `for (i = -2; i < call_argc; i++) JS_FreeValue(ctx, call_argv[i])` joined after 8 turns | a refused call is tried again with 64 copies per block |

- The subset widened by 50 opcodes (115 to 165) that are runtime calls, after a first correct run of the programs
  above (the commit's message says 47: a miscount).

### What didn't work

- The toy does not reproduce the first refusal: with the old pass it builds and passes. The corpus covers it
  (`spec/coercions`).
- The toy's first version held its values as a `union`, which ctk-c passes by address: `memory.copy into a private region
  from a source the pass does not know`. QuickJS's `JSValue` is a `uint64_t`; the toy's is now too.
- The per-copy check failed on the toy where the output was right: `key 6 (node 988): at loop1 (key 7), region 3 offset
  0: interpreter 0n, copy 1n`. The state still carried a helper's dead locals after the helper had returned. That is why
  `frame.leave` now ends a frame's regions; it also makes the states smaller.

### What I learned

- A toy that copies the interpreter's idioms finds the pass's gaps in seconds; the QuickJS build then only confirms.
- None of the refusals was a wrong output. The pass refuses what it does not understand, and no program that built
  printed anything else than the interpreter.

### Code review instructions

- Start at `specialize.ts`: `enter` (the node key with `addressesOf`), `value` (`frame.leave`, `stack.slot`),
  `callWithRegions`, and `emitInto`'s `slotOf`.
- `cd apps/c && node --conditions=ctk-source --stack-size=4000 --test test/specialize.test.ts`: 4 pass.

## Step 6: The corpus on spec, the instruction counts, the report

One whole run of the specialized corpus on the final pass and subset: every program QuickJS compiles prints what it
prints interpreted. Then the counts: specialized code executes 1.2 to 3.4 times fewer instructions than the
interpreter, and 3 to 41 times more than apps/js's profiled native code.

### Prompt Context

**User prompt (verbatim):** see Step 5; then, from the coordinator: "Once your report is finished, please merge
origin/integrate/2026-12-12 into your branch. […] Keep both sides' suites, regenerate the plans fixture the way its test
expects rather than merging it by hand, and run just the test that checks it plus apps/qjs's type-check. Then commit,
push and hand back. I take it from there: one PR for everything, then the integration run. Don't start further
optimization, put ideas under "next steps" in the report."

### What worked

```text
$ scripts/08-corpus-runs.sh's spec half, one job under batch:
FAIL spec/maps (25 ms): not built: maps: QuickJS does not compile it: SyntaxError: SyntaxError: unexpected token in expression: '%'
qjs/corpus: 55 of 56 pass
$ scripts/10-spec-reports.py: 55 programs, 532 functions, 420 specialized          (sources/05-corpus-spec.txt)
$ scripts/09-apps-js-pgo-callgrind.sh apps/qjs/out/measure                         (sources/06-callgrind-counts.txt)
```

- The kernels' output equals node's on ours-pgo, interpreted and specialized QuickJS.
- The implementation report is `design-doc/02-implementation-report.md`.

### What didn't work

- `nbody` gains almost nothing: `advance` and `energy`, where it spends its time, were refused (`more than 20000
  nodes`), so 86 % of its instructions are still the interpreter.

### What warrants a second pair of eyes

- 50 opcodes joined the subset and were tested by the corpus only. test262 has not run on specialized code.
- The integration run is the first gate run of the `spec` items (56 builds of QuickJS, about 35 s and 4 GB each) and the
  first run of any of this on AArch64.

## Step 7: Merged with the 2026-12-12 integration branch

`origin/integrate/2026-12-12` (42c4be7: main with 019, 021, 022, 023, 024, 025 and 045) is merged into this branch. Two
conflicts: `.gate.d/lib.ts`'s `GATE_READS` keeps both sides' files, and `tools/gate/test/fixtures/plans.json` was
regenerated with `npm run -w tools/gate plans:update` (19 cases, 138 families). After it: `test/plans.test.ts` and
`test/plan.test.ts` 32 pass, 0 fail; apps/qjs's type-check passes. Nothing was built or run on the merged compiler: the
corpus, the counts and the toys are from before the merge, and the integration run is what checks the combination.
