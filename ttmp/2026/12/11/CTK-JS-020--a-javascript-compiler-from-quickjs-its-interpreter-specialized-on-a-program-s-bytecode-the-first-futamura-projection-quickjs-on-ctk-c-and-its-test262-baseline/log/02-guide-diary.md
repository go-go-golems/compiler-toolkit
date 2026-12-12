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

## Step 3: Writing the guide (chapters 0 to 13)

I wrote `design-doc/01-intern-guide-quickjs-futamura.md` in four appends: chapters 0–5 (the existing systems and the
pass), 6–9 (this ticket's design: images, `js_call_bytecode`, binding, folding, apps/qjs), 10–13 (testing and the gate,
phases, risks and decisions, file index). The first draft was committed as 45f9356. Every QuickJS line number in it
was checked against `_third_party/quickjs-2026-06-04/quickjs-2026-06-04/quickjs.c` with `grep -n`/`sed -n` while
writing; every repository line against the worktree at 8be63b2.

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Coordinator mid-task message (verbatim):** "the user just said 'again, minimal testing, let's move forward.' Make the
guide's testing chapter say so plainly for the build agent: local focused tests on the changed files; one narrowed
native checkpoint per milestone at most, and one at the end; no extra verification rounds. Keep the gate setup as
designed. Don't submit any gate requests yourself."

**Interpretation:** §10.1 states those three rules as the first thing in the testing chapter, with the exact commands;
the gate setup of Step 2 is unchanged.

### What I did

- §6 (Proposal): `CtkImage` (relocated bytes, header fields, per-pc catch table, callee table, stub), generated as C per
  function; `JS_CallInternal` → wrapper around `js_call_bytecode(…, const CtkImage *img)`; the image path of the
  prologue (copy arguments always, so they are private; phase B only for `var_ref_count == 0`); the marker at the loop
  head; materialization at calls; the catch table replacing the run-time search; a worked specialized `sum` in
  simplified mid (labelled an illustration, not pass output); what specialization does not remove.
- §7: binding by content in one hook called from `JS_ReadFunctionTag` and `js_create_function`; the call path
  (mermaid sequence diagram); a table of what runs where.
- §8: callee folding (proven: script `const` bound once from `fclosure`, checked against `OP_put_var`'s `is_const`
  refusal at `quickjs.c:18525`; guarded: design only), `eval` of constant strings through the same binding, the heap
  snapshot (Wizer, StarlingMonkey + weval) design only.
- §9: apps/qjs layout, build pipeline pseudocode, CLI and API (all Proposal).
- §10: the testing policy (the coordinator's three rules), references, the two suites' design, the gate setup with
  the real `config`/`plan` output from `various/02-gate-config-and-plan.txt`, measuring (callgrind on the laptop is
  allowed because counts are load-independent; no timing), when real-world suites become required, before-PR steps.
- §11 phases A–D with steps, the decoder's walk as pseudocode, acceptance and the one gate request per phase; §12
  risks, ten decisions with alternatives, open questions; §13 file index.
- Added requirement R11 to §5.7: the prologue's three initialization loops (`quickjs.c:17874–17893`) index a private
  region by a loop counter outside any key context; with `split = 4` a fifth iteration joins to `dyn`.
- Removed `JS_ToBoolFree` from R5's list: it takes the value, not an address (`quickjs.c:18896`).
- Verified every opcode name the subset lists exists in `quickjs-opcode.h` (a loop of `grep -qE "^(DEF|def)\( *op,"`:
  no output, so none missing).
- Fixed the gate script's references to the guide's final numbering (§10, §11, §10.7) and re-checked it:
  `npx tsc -p .gate.d/tsconfig.json` exit 0, `gate config` loads `45-qjs.local.ts`, then `gate unlink`.
- Prepended the placeholder `apps/qjs/package.json` used for the plan to `various/02-gate-config-and-plan.txt`.

### Why

- The image and stub shape follow from what CTK-045 can fold (R2, R3): a constant address in the module's data and a
  call with a constant argument. A heap `JSFunctionBytecode` is neither.
- Binding by content is the only scheme I found that is correct whatever the run-time atom numbering is.

### What didn't work

- `docmgr changelog update … --file-note "$G:the guide"` failed with
  `Error: malformed --file-note value "01-intern-guide-quickjs-futamura.mdhe guide"`: zsh read `$G:t` as the `:t`
  (tail) modifier. Fixed with `"${G}:the intern guide"`.

### What I learned

- `compute_stack_size` records for-of positions as catch positions too (`OP_for_of_start`, `catch_pos = pos`), and the
  run-time unwinder closes such an iterator and *continues* the search (`quickjs.c:20559–20563`). So the static catch
  table needs a chain to the next marker out (`CtkCatch.outer`), not one entry.
- ctk-c passes a struct by value as a caller-frame copy by address and returns one through sret
  (`apps/c/src/lower/expr.ts:517–533`): the evidence for keeping NaN-boxing (decision 6).

### What warrants a second pair of eyes

- §6.5's catch-table code is a sketch; the build agent must check it against every unwinder case (`OP_ret`/`gosub`
  finally blocks, `OP_nip_catch`).
- §6.6's per-iteration estimate (30–40 mid operations) is an estimate, labelled so.

## Step 4: Second pass, reading as the intern

I reread the guide from §0 as its only reader and wrote down where I, without this conversation, would stop. Then I
revised and reconciled. Notes (N) and what was done:

- N21 §0 uses "ticket", "worktree", "the gate" before defining them → added a paragraph defining all three.
- N22 "image", "stub", "binding" appear in §1.3's diagram, defined only in §6–§7 → added a definition paragraph after
  the diagram.
- N23 §2.5.3 shows `get_loc`, but `sum`'s dump uses `get_loc_check` → added a sentence on `get_loc_check`
  (`quickjs.c:18730`).
- N24 §5.7's table started at R1; R0 (blocking) sat lower → moved R0 to the top.
- N11 `CtkCallFn` used in `CtkImage` but never defined → added its typedef (JS_CallInternal's signature).
- N12 the example image listed invented bytes (`0x5d, 0x00, …`) → replaced by a comment; no invented data.
- N14 the catch-table sketch handled one for-of marker and stopped → a loop over a constant chain (`outer`).
- N25 the wrapper's `js_call_bytecode(…, NULL)` is itself a call with a constant argument → noted that CTK-045 will
  try and report it, and what to ask for if the report is noise.
- Decision 6 had no evidence for "a struct is passed through memory" → cited `apps/c/src/lower/expr.ts:517–533`.
- Cross-references: listed every `§x.y` in the guide; all of this guide's exist; `§0.x`, `§3.4`, `§3.6`, `§4.5` are
  CTK-045's ("its §…"), checked against its headings at 9ebb5ab (`git show 9ebb5ab:<doc> | grep '^#'`).

What I did not change: the guide is long (about 1,950 lines). Chapters 2–5 are teaching material the build agent can
skip to §5.7; §0 says how the chapters depend on each other.

### Bookkeeping

- `docmgr doc relate` on the guide: the gate script, QuickJS's manifest, `apps/c/src/index.ts`,
  `packages/mid/src/opt/pipeline.ts`, `apps/wasm/src/run/native.ts`, the gate output file.
- Tasks: phases A–D, before-PR, the snapshot design (`docmgr task add`, six tasks).
- `docmgr doctor --ticket CTK-JS-020 --stale-after 30`: one warning, unknown topics `compiler`, `js`, `quickjs`
  (the vocabulary lists only chat, backend, websocket, tooling, testing, ci); left as is, as other tickets do.
- `index.md` overview filled.

## Step 5: Delivery

The guide went to the reMarkable as one PDF and the branch was pushed. No gate request was submitted (the coordinator's
instruction); no PR was opened.

- Commits on `ctk-js-020/quickjs-futamura`: c8a18c7 (ticket, stopped run's diary, gate setup, baseline scripts),
  45f9356 (guide first draft), 9cc0dfc (second pass, docmgr bookkeeping, diary steps 3–4), and this step's commit.
- `git push -u origin ctk-js-020/quickjs-futamura`: `* [new branch] ctk-js-020/quickjs-futamura -> ctk-js-020/quickjs-futamura`.
- `remarquee upload bundle <guide> --name "CTK-JS-020 QuickJS Futamura intern guide" --remote-dir
  "/ai/2026/12/11/CTK-JS-020" --toc-depth 2 --non-interactive`:
  `OK: uploaded CTK-JS-020 QuickJS Futamura intern guide.pdf -> /ai/2026/12/11/CTK-JS-020` (no `--force`; new folder).
  The mermaid diagrams render as code blocks in the PDF.
