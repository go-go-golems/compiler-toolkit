---
Title: Guide diary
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
Summary: "The diary of the agent that wrote design-doc/01 (the intern guide), its gate setup and the reMarkable upload."
LastUpdated: 2026-12-11T21:20:25.376791939-05:00
WhatFor: ""
WhenToUse: ""
---

# Guide diary

Entries are in chronological order. Commands are shown with their real output, abridged where marked.

## Step 1: The request, and reading the system end to end

This step gathered the evidence the guide rests on: QuickJS's pinned source, ctk-c's build of it, mid and its
optimizer, CTK-045's design of the specialization pass, CTK-JS-019's test262 runner, and the gate. It also verified,
on this laptop, the previous agent's claim that QuickJS on ctk-c runs a small script natively in about 2 ms.

### Prompt Context

**User prompt (verbatim):** "ok, create 020, Create  a detailed analysis / design / implementation guide that is for a
new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet
point sand pseudocode and diagrams and api references and file references. It should be very clear and technical.
Store in the ticket and the nupload to remarkable.

Then launch a subagent, don't overtest / test just barely enough / set up gate setup up front (and make it part of the
design doc), and write a vault report when the agent is done.. Tell the agent to commit at appropriate intervals and
keep a detailed diary as you work (using the diary format from the skill)"

Earlier in the same conversation, as the coordinator relayed them: "can we modify quickjs to compile its bytecode to
our intermediate representation ? … for a full meta loop"; "can we translate quickjs bytecode/VM/IR into our own IR with
a compiler pass? why pass trough typescript?"; "ok, can you make a sideticket where we use quickjs + first futamura
projection to create a JS compiler, alongside JS-019? that should work, right?"; "but functions who exist at build time
can also be folded as constants, no?"; "oh you mean at runtime."

During the work the coordinator relayed: the user said "again, minimal testing, let's move forward"; the guide's
testing chapter must say plainly: local focused tests on the changed files, at most one narrowed native checkpoint per
milestone and one at the end, no extra verification rounds; keep the gate setup as designed; submit no gate request.

**Assistant interpretation:** Write the intern guide (design-doc/01) for CTK-JS-020, with the gate setup designed and
written up front (a ticket gate script, its real `config` and `plan` output), commit it with the stopped run's files,
upload it to reMarkable. Implement nothing; a build agent starts from the guide.

**Inferred user intent:** A build agent (and the user) can start the QuickJS-specialization compiler without
reconstructing the context: what each part is, the contracts with CTK-045, the phases, and how little to test.

### What I did

- Loaded the skills ticket-research-docmgr-remarkable, diary, textbook-authoring, docmgr, remarkable-upload; read
  AGENTS.md.
- Ticket state: the stopped run left README, index, tasks, changelog, `sources/01-specialize-explainer.html`,
  `log/01-diary.md` and empty folders (`gate/`, `design-doc/`), all untracked. Added the closing line to its diary.
- QuickJS 2026-06-04 (`apps/c/realworld/quickjs/manifest.json`, sha256 `b376e839…ad2a`), extracted at
  `compiler-toolkit-wt/_third_party/quickjs-2026-06-04/quickjs-2026-06-04/`: `quickjs.c` (61,197 lines), `quickjs.h`,
  `quickjs-opcode.h` (244 `DEF` + 19 `def` short opcodes), `qjsc.c`, `run-test262.c`. Read `JS_CallInternal`
  (17772–20594), its dispatch macros (17787–17811), `OP_add` (19722), `OP_call` (18208), `OP_get_loc` (18557),
  `OP_if_false` (18885), `OP_catch` (18948), `OP_get_var` (18488), the `exception:` unwind (20545–20593),
  `JSStackFrame` (407), `JSFunctionBytecode` (685), `JSShape`/`JSObject` (974/990), NaN-boxing in `quickjs.h`
  (64, 74–95, 145–160, 284–287), `JS_FreeValue`/`JS_DupValue` (687/707), `ss_check`/`compute_stack_size`
  (35595/35636, called at 36001, stored at 36084), `JS_WriteFunctionTag` (37709), `JS_ReadFunctionBytecode` (38498,
  atoms relocated at 38522–38542), ROM-data mode (39341, 39375), `get_var_ref` (17023), `close_var_refs` (17559),
  `free_function_bytecode` (36166), qjsc's `output_object_code` (qjsc.c:179), `js_std_eval_binary`
  (quickjs-libc.c:4353).
- ctk-c: `apps/c/src/index.ts` (compileProgram: lower, then optimizeMid, dead, gcroots, profile), `sema/builtins.ts`
  and `lower/builtins.ts` (how `__builtin_*` become typed nodes then mid ops; alloca lowers to a stack-pointer bump),
  `front/pp.ts:74` (`__ctk_c__` predefined), `realworld/{manifest,fetch,build,run,realworld}.ts`, the QuickJS wrappers
  `quickjs-wasm32.c`, `quickjs-libc-wasi.c`, `repl-none.c`.
- mid: `packages/mid/src/{index,ir,facts,ssa}.ts`, `opt/pipeline.ts` (OPT_PASSES), headers of `opt/promote.ts`,
  `opt/sr.ts`; the toolkit guide's side tables (`packages/toolkit/docs/guide.md:1292`).
- CTK-045 (read only): its worktree `compiler-toolkit-wt/specialize`, branch `ctk-045/specialize`, commit 9ebb5ab
  "CTK-045: ticket, design of the interpreter specializer in mid (API first)": the design doc's contract (§0: the three
  intrinsics in `<ctk/specialize.h>`, `specializeMid` at call sites with a constant argument, `ValueFacts`, `refine`),
  algorithm (§3), facts (§4), per-copy check (§6). Its worktree has uncommitted work on `apps/c/src/*/builtins.ts`,
  `packages/mid/src/{ir,values}.ts`, `apps/c/include/ctk/` (not read: not committed).
- CTK-JS-019 (read only): `git show origin/ctk-js-019/front-end:…` of `apps/js/tools/test262.ts`, `test262-pin.ts`,
  `.gate.d/46-js-front-end.ts` (fetch `js-test262`, suites `front/js`, `test262/js`, joins to test and checkpoint).
- The gate: user guide ch. 1 and 8, `docs/config-api.md` §1, §1.1, §2, §3, §4, §6, §8; `.gate.d/` (lib.ts, 02-data.ts,
  10-suites-packages.ts, 35, 36, 45, 60, 90-events.ts).

### Verifying "QuickJS on ctk-c runs natively in about 2 ms"

Built QuickJS through the real-world harness, natively, no reference build (script `scripts/01-qjs-native-baseline.sh`
records the commands):

```
$ node --conditions=ctk-source --stack-size=4000 apps/c/realworld/realworld.ts run --no-reference --offline \
    --engines native --work $S/rw quickjs
quickjs: sha256 ok: quickjs-2026-06-04.tar.xz
quickjs: extracted already: /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/quickjs-2026-06-04
quickjs/qjs: ctk-c 204096 bytes, 82256 lines, 16336 ms
running 8 runs, 4 at a time
  8/8
… 52.46s user 2.68s system 164% cpu 33.440 total
```

All 8 runs passed (results.json: hello 136 ms, test_closure 79, test_language 45, test_builtin 115, test_loop 33,
test_bigint 53, test_cyclic_import 35, test_std_wasi 29: wall times of the harness, host start included).

Timed directly with the native WASI host (`apps/wasm/out/wasi/ctkc-wasi --dir . ctkc.so qjs FILE`), 100 runs each,
this laptop (x86_64, 8 cores), process start included:

```
empty.js: 1927 us per run (mean of 100, process start included)
small.js: 2017 us per run (mean of 100, process start included)
```

`small.js` is `sum(1000)` and a `console.log`. The claim holds: about 2 ms. These are laptop numbers for orientation,
not measurements under the repository's timing protocol (uu, `tools/bench/uu.sh`).

Instruction counts (callgrind), `sum(1000000)` (loop.js) and an empty script:

```
ctk-c qjs empty.js: Collected : 3015662
ctk-c qjs loop.js:  Collected : 498031382
gcc   qjs empty.js: Collected : 1372125          (_third_party/quickjs-native-gcc/qjs, the Makefile's -O2 build)
gcc   qjs loop.js:  Collected : 252262245
```

So about 495 instructions per loop iteration on ctk-c's build and about 251 on gcc's. callgrind_annotate puts 66.77 %
in one function of ctkc.so (`__ctkw_f444'2`, by its size JS_CallInternal), and lists `set_value` (2.81 %), `get_u16`
(2.41 %) and `JS_NewBool` (1.20 %) as functions of their own: not inlined into the interpreter.

Bytecode of `sum` with a gcc build of quickjs.c with `-DDUMP_BYTECODE=65` (`scripts/02-qjs-bytecode-dump.sh`;
output in `various/01-sum-bytecode-dump.txt`): 13 instructions per iteration, from pc 10 to `goto8 10`, the stack depth
at each pc from compute_stack_size's walk, catch position -1 everywhere.

### Why

- The guide must cite real lines and real numbers; the claim about 2 ms was the previous agent's and needed checking.

### What worked

- Everything above; the harness reused the existing extraction (no download).

### What didn't work

- My first `wc` used `_third_party/quickjs-2026-06-04/quickjs.c`; the archive's root is one level deeper:
  `wc: …/_third_party/quickjs-2026-06-04/quickjs.c: No such file or directory`. The manifest's `root` says so
  (`quickjs-2026-06-04`).
- My first look at the `-DDUMP_BYTECODE=1` output went through a `sed -n '/sum/,/^$/p'` filter, which stopped at the
  blank line after `sum`'s source line and showed no opcodes; the unfiltered output has them. Rebuilt with flag 65
  (pass 3 plus compute_stack_size's walk) to get the stack depth per pc as well.

### What I learned

- Atoms in a function's bytecode are rewritten to the runtime's atom ids when `JS_ReadObject` reads it
  (quickjs.c:38522–38542); a build-time copy of the bytes is only valid in a runtime that allocated the same atoms.
- `OP_add`'s overflow goes to a float64 (`__JS_NewFloat64`), not to the slow path, unlike the explainer's abridged
  handler; the slow path is `js_add_slow(ctx, sp)`, which takes the stack pointer.
- `OP_call` passes `call_argv = sp - call_argc`, a pointer into the caller's operand stack, and a callee without
  `JS_CALL_FLAG_COPY_ARGV` uses it as its `arg_buf` and may write to it (`OP_put_arg`): the caller's stack slots must be
  in memory at a call and reloaded after it.
- Captured locals are reached through `JSVarRef.pvalue = &sf->var_buf[idx]` (17038–17041): they must stay memory.
- The exception unwind (20545–20593) searches the operand stack for a `JS_TAG_CATCH_OFFSET` value at run time. On a
  stack of `dyn` slots the specializer cannot rule a slot out, so the pc after a catch would be dynamic.
- CTK-045 specializes at a call site with a constant argument, and folds loads only at constant addresses inside a
  declared constant range of the module's data. So the bytecode must be static data at a link-time address.

### What should be done in the future

- N/A for this step; the design consequences are in the guide (§6, §11).

## Step 2: The gate setup, written and planned

The guide's chapter 9 needed a real gate script, loaded and planned. I wrote `gate/45-qjs.ts`, linked it, ran
`config` and `plan` (with and without the future workspace), type-checked it with `.gate.d/tsconfig.json`, and unlinked
it. No gate request was submitted.

### What I did

- Wrote `gate/45-qjs.ts`: two fetches (`qjs-quickjs`, `qjs-test262`), four suites (`test/apps/qjs`,
  `typecheck/apps/qjs`, `qjs/corpus`, `test262/qjs`), their pins, joins of `qjs/corpus` to `test` and of `qjs/corpus`,
  `test262/qjs` to `checkpoint` (`when: 'reached'`). It declares nothing until `apps/qjs/package.json` exists: the gate
  checks that every suite's workspace is a workspace.
- Linked: `npm run -s gate -- link ttmp/2026/12/11/CTK-JS-020--…/gate` →
  `.gate.d/45-qjs.local.ts -> ttmp/…/gate/45-qjs.ts`.
- `config` without the workspace: `45-qjs.local.ts -> … (this worktree's own): pins, settings`, 128 suites (unchanged).
- Created a placeholder `apps/qjs/package.json` (the one the guide's phase A step 1 creates), then:

```
$ npm run -s gate -- config        (abridged)
  45-qjs.local.ts -> ttmp/…/gate/45-qjs.ts (this worktree's own): 2 fetchs, 4 suites, 2 joins
  132 suites, …; events … (4 rows joined: …; test qjs/corpus by 45-qjs.local.ts; checkpoint qjs/corpus,test262/qjs by 45-qjs.local.ts)
```

```
$ npm run -s gate -- plan checkpoint --base origin/main      (origin/main = 08bafb2; abridged)
plan checkpoint on tree a96934da18ea against origin/main: …
  changed: apps/qjs
  the workspace list: apps/qjs/package.json added
  request 1: checkpoint worktree: 23 demands, 23 items, about 147 core-minutes; expected about 15 min on idle hosts (configured times)
    required    test/tools/gate                         x64        1 item    1.0 min on 2
    required    typecheck/packages/toolkit … typecheck/tools/gate      (16 type-checks: the workspace list changed)
    required    test/apps/qjs                           x64        1 item    3.0 min on 2
    required    typecheck/apps/qjs                      x64        1 item       12 s on 1
    why: the corpus and test262's baseline through QuickJS on ctk-c (CTK-JS-020) (g.join in 45-qjs.local.ts)
    required    qjs/corpus                              x64        1 item    4.0 min on 2
    required    qjs/corpus                              arm64      1 item    4.0 min on 2
    required    test262/qjs                             x64        1 item   15.0 min on 4
    required    test262/qjs                             arm64      1 item   15.0 min on 4
```

```
$ npm run -s gate -- plan checkpoint --base 8be63b2 --suites test/apps/qjs,typecheck/apps/qjs,qjs/corpus,test262/qjs --arch x64
  request 1: checkpoint worktree: 4 demands, 4 items, about 74 core-minutes; expected about 15 min on idle hosts (configured times)
    required    test/apps/qjs                           x64        1 item    3.0 min on 2
    required    typecheck/apps/qjs                      x64        1 item       12 s on 1
    required    qjs/corpus                              x64        1 item    4.0 min on 2
    required    test262/qjs                             x64        1 item   15.0 min on 4
  --arch x64 leaves out qjs/corpus @arm64, test262/qjs @arm64
```

  The full outputs are in `various/02-gate-config-and-plan.txt`.
- `npx tsc -p .gate.d/tsconfig.json` with the link in place: exit 0 (the file is in its `--listFilesOnly`).
- Removed the placeholder, `npm run -s gate -- unlink` → `removed .gate.d/45-qjs.local.ts`; `git status` shows only
  the ticket folder.

### Why

- Conditional declaration rather than suites that name `apps/c` as their workspace: the inputs (and so the reach) of
  apps/qjs's suites are apps/qjs's own and its package.json dependencies; a stand-in workspace would make both wrong.
- `test262/qjs` joins `checkpoint` only, not `test`: at `test` it would make every iteration a 15-minute request,
  against the user's testing rule. `qjs/corpus` (a few minutes) is the end-to-end check at `test`.
- `test/apps/qjs` runs checks off only: its tests compile QuickJS; a TK_CHECKS pass doubles the minutes.
- Own fetch `qjs-test262` with CTK-JS-019's commit and digest: 019's `js-test262` is not on main; both fetch into the
  same directory, and the build agent can switch to `js-test262` once 019 lands.

### What I learned

- Adding a workspace changes the workspace list, which every type-check reads (`inputs.npm`), so the first checkpoint
  of apps/qjs takes all 16 type-checks and `test/tools/gate`; a narrowed checkpoint (`--suites`) leaves them out.
- `--arch x64` narrows a plan by architecture (`--arch x64 leaves out … @arm64`).

### What warrants a second pair of eyes

- The expectation minimums start at 1; the build agent must raise them to the measured counts per phase.
