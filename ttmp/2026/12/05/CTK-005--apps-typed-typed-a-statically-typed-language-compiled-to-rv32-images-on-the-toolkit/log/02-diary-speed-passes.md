---
Title: 'Diary: speed passes'
Ticket: CTK-005
Status: active
Topics:
    - compiler
    - typescript
    - rv32
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T19:35:09.017155865-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: speed passes

The diary of the fork that ports the passes only the `speed` pipeline uses (inline, thread, copies, guards, subst-mem,
identities, rotate) from the compiler workbench onto the `typed` toolkit IR. Steps are in chronological order.

## Step 1: Reading the workbench passes and planning the port

The parent agent forked me to port the seven passes only `speed` uses. I read the workbench sources (read-only):
`inline.ts` (449 lines), `guards.ts` (499 lines: `threadTests`, `copyReads`, `guardPlan`), `rotate.ts` (68 lines),
`rules/identities.ts` (3 rules) and the bodies in `passes.ts` (`subst` at line 1052, `thread`, `guards`, `copies`,
`identities`, `subst-mem` at lines 1110-1185). I then read the toolkit side: `apps/typed/src/ir.ts` (helpers),
`passes/pass.ts` (fnPass, modulePass, rulesPass, checkTrees), `passes/analyses.ts` (liveness, ssa, evalRange) and the
toolkit's `Fn`/`Value`/`Block` API (`addBlock`, `moveTo`, `replaceWith`, `eraseAll`, the edges fragment).

### Prompt Context
**User prompt (verbatim):** see log/01 Step 1.
**Assistant interpretation:** The parent's directive: port inline, thread, copies, guards, subst-mem, identities and
rotate into `apps/typed/src/passes/speed.ts` (and `speed-*.ts`), export `SPEED_PASSES`, test them in
`test/speed.test.ts`, touch no other file and do not commit.
**Inferred user intent:** The `speed` pipeline of the toolkit port runs the same passes as the workbench's, so the
port's images can be compared with the workbench's at `speed`.
**Commit (code):** N/A (the parent commits).

### What I did
- Read the workbench sources listed above and the toolkit API they map onto.
- Planned the files: `speed.ts` (the registry, thread, copies, subst-mem, identities, rotate), `speed-inline.ts`,
  `speed-guards.ts`.

### Why
Inline and guards are each a few hundred lines in the workbench; keeping them in files of their own keeps `speed.ts`
readable.

### What worked
N/A (reading only).

### What didn't work
N/A.

### What I learned
- The workbench's `inline` never inlines a callee with a frame array (`refuseCallee`: "has a frame array",
  "zeroes a frame array", "addresses a frame array"). The directive says the caller's `arrayBytes` grows "as the
  workbench does (check how)": it does not grow, because such callees are refused. The port refuses them too.
- The workbench's `subst` rewrites every `get` of the substituted local in the block (`tx.rewrite(..., [b])`), not only
  the reader's: a read *before* the definition in the same block (the previous value of a local set once) would be
  rewritten too. The port rewrites only the reader's `get`.
- The workbench's `NOT_MOVABLE` (what `subst-mem` never moves) is `call result div rem caddr`; the toolkit IR also has
  `divu`/`remu`, which trap like `div`/`rem`. The port adds them.

### What was tricky to build
N/A yet.

### What warrants a second pair of eyes
N/A yet.

### What should be done in the future
N/A yet.

### Code review instructions
N/A (no code yet).

### Technical details
- `speed`: `inline inline cfg thread fold simplify constprop copies fold simplify dce cfg licm lvn strength thread
  guards bce subst-mem subst-mem dce cfg subst-mem identities rotate cfg`.

## Step 2: The seven passes on the toolkit IR

I wrote the passes in three files: `speed.ts` (thread, rotate, subst-mem, identities, copies, guards, inline's
registration and `SPEED_PASSES`), `speed-inline.ts` (inlining) and `speed-guards.ts` (`copyReads`, `guardPlan`,
`decideCompare`, `narrowBy`). Each pass is a `fnPass`, except `inline` (`modulePass`) and `identities` (`rulesPass`
with three `tk.rules` rules). Each pass alone kept the trees and agreed with r0 on the first sweep over the corpus.

### Prompt Context
**User prompt (verbatim):** see log/01 Step 1.
**Assistant interpretation:** Port the bodies faithfully; where the toolkit IR differs, keep the meaning and note it.
**Inferred user intent:** `speed` on the toolkit means what it means in the workbench.
**Commit (code):** N/A (the parent commits).

### What I did
- `inline`: a clone of the module before the pass is the source of callee bodies (one level per application, as the
  workbench's `src` store). Call-graph cycles via `tk.std.scc`; call sites counted in the clone; limits
  `maxSize 16, maxSingle 200, maxCaller 3000`; refusals as `refuseCallee` (cycle, frame array, `zero`, `aaddr`,
  leaves read away from their call, a `ret` whose tuple-ness disagrees with `sig.results`). A site: the values after
  the call's statement move to a continuation block `B_after_g`; each argument is `set` into the callee's parameter
  local right after its own tree (trees stay contiguous); callee locals live into its entry are set to 0 (`fconst 0`
  for f32); `jump` to the copied entry; the copied blocks follow B, then the continuation. `ret e` becomes
  `set x = e; jump C`, `eval e; jump C` (dropped when pure), `set r_j = e_j; jump C` for a record callee (leaf locals
  `g_rj`, and the caller's `result j` in C up to the next record call become `get g_rj`), or stays `ret e`.
- `thread`: `threadTests` on `tk.std.loops` headers; the decided form (`t = c; jump J` → `jump T|E`) included.
- `rotate`: `rotateSpec`'s body; the header's test is copied before each `jump H` (`copyTree` from ir.ts).
- `copies`: `copyReads` on the toolkit `ssa` view; the plan becomes `get.setAttr('local', y)`.
- `guards`: `guardPlan` (two dominator-tree walks, counters, checks with a trap arm, divisions); a division becomes
  `shr`/`and` by `replaceWith` reusing the constant (its value set to log2 k or k - 1); a decided check becomes a
  `jump` and its pure condition tree is erased.
- `subst-mem`: `subst` with `loads: true` (`substitute(f, loads)`): one substitution per block per run; the value's
  tree moves to just before the reader's `get`, which it replaces.
- `identities`: `shl(shr(x, const 3), const 3)` → `and x, -8`; `lt(and(x, const 15), const 8)` → `eqz(and x, 8)`;
  `shl(shl(x, const 1), const 1)` → `shl x, 2`.

### Why
The workbench's Tx edits (`replaceStmt`, `rewrite`, `make`) map onto builder-before-value plus `replaceWith`,
`moveTo` and `eraseAll`; keeping each tree contiguous before its statement keeps `checkTrees` and the backend happy.

### What worked
- `npx tsc -p tsconfig.json`: no errors in my files (the only errors at the time were in `named-sccp.ts`, another
  fork's; later none at all).
- First sweep, each pass alone, 50 projects, 10 cases: `alone: 50 projects x 7 passes, 0 failures; changed:
  inline 14, copies 33, subst-mem 36, rotate 34, guards 5, thread 7`.

### What didn't work
- My first scratch sources for inline used a `void` function and `out[0] = x`: `CompileError: main.typed:4:37:
  unknown type void`, then `main.typed:4:46: expected mutable local out`. Typed has no void functions and writes a
  buffer with `setCharCodeAt`; I rewrote the scratch source.

### What I learned
- The front end always lifts a call into `set t = call …` (or `eval call` for a record call), so at r0 inline sees
  only those two forms; `ret call` appears only after substitution.
- Nothing at r0 has the identities' trees (the corpus gets them only after `guards` turns `x / 8` into a shift).

### What was tricky to build
- Keeping trees contiguous when a call's arguments become separate `set`s: each `set` is built before the first
  value of the next argument's tree (`firstOf`), the last one before the call.
- Leaf locals of a record callee: the copied `tuple` is not needed; each leaf gets a `set` right after its tree and
  the tuple is erased.

### What warrants a second pair of eyes
- `inline`'s statement count includes terminators (`stmtsOf`); the workbench's blocks may fall through without a `br`,
  so the `maxSize 16` decision can differ at the margin.
- `subst-mem` rewrites only the reader's `get` (the workbench rewrites every `get` of the local in the block, which
  would also change a read of the local's previous value before its definition) and never moves `divu`/`remu`.

### What should be done in the future
- See Step 3 (cfg) and the report.

### Code review instructions
- Start at `apps/typed/src/passes/speed.ts` (`SPEED_PASSES`), then `speed-inline.ts` (`inlineSite`), then
  `speed-guards.ts` (`guardPlan`).

### Technical details
- New locals: `{name, type, param: false, mutable: true, temp: 'inlined from g' | 'leaf j of the inlined g',
  madeBy: 'inline'}`; names are made unique with `.n` (two inlinings of `acc` give `acc_n`, `acc_n.1`).

## Step 3: Validation: the test, the corpus sweeps, and speed's order

I wrote `test/speed.test.ts` and two sweeps (scratch scripts, outside the repository) over every non-Candela corpus
project. Each pass alone and my passes in speed's order agree everywhere; the full `speed` order cannot run yet
because the parent's `cfg` throws on r0.

### Prompt Context
**User prompt (verbatim):** see log/01 Step 1.
**Assistant interpretation:** Validate with checkTrees, programAgrees and imageAgrees; record failures exactly.
**Inferred user intent:** The passes are safe to put into `speed`.
**Commit (code):** N/A (the parent commits).

### What I did
- `test/speed.test.ts` (5 tests, about 1.7 s): the names; each pass alone on 15 corpus projects plus a source of the
  shapes (a record-result callee, the identities' trees, a guarded division, an `&&`, a while loop) with
  checkTrees / programAgrees / imageAgrees (12 cases) and "each pass changes a project" (every pass but identities
  must change a corpus project); inline's record leaves; the shapes of guards, identities, thread, rotate; my passes
  in speed's order on four projects.
- Sweeps: `/tmp/claude-1000/s/143966256292/scratchpad/speed/sweep.ts` (each pass alone; speed's order with the
  registered passes; my passes only), `steps.ts` (which pass changes how many projects in speed's order).

### Why
The test stays fast; the sweeps cover the whole corpus.

### What worked
- `node --conditions=ctk-source --test test/speed.test.ts`: `tests 5, pass 5, fail 0` (duration_ms 1742).
- `npx tsc -p tsconfig.json`: no errors at all.
- `SKIP=cfg node --conditions=ctk-source sweep.ts $PWD both 30`:
  `alone: 50 projects x 7 passes, 0 failures`;
  `speed (registered): [inline inline thread fold simplify constprop copies fold simplify dce licm lvn strength thread
  guards bce subst-mem subst-mem dce subst-mem identities rotate] over 50 projects, 0 failures`;
  `speed (mine only): [inline inline thread copies thread guards subst-mem subst-mem subst-mem identities rotate]
  over 50 projects, 0 failures`.
- In speed's order (no cfg) the passes change: inline 14 and 2, thread 7 and 2, copies 37, guards 5, subst-mem 19,
  10, 4, identities 1, rotate 34 projects.

### What didn't work
- The first test run: `AssertionError [ERR_ASSERTION]: guards changed no corpus project`. Guards fires at r0 only on
  bytecode-vm, chess-search, lz-roundtrip, regex-nfa, sha-chacha; I added `lz-roundtrip` to the list.
- The full speed order with cfg: every project throws in the parent's cfg, also `optimize(r0, ['cfg'])` alone:
  `TypeError: Cannot read properties of null (reading 'forEach')` at `cfgBody (src/passes/basic.ts:118:35)`
  (`(t.targets as TypedBlock[]).forEach(...)` with a `ret`, whose `targets` is null). Not my file; reported.

### What I learned
- Without cfg, speed's order grows the corpus images from 29376 to 40848 bytes (inlined callees stay, rotated headers
  and decided branches leave dead blocks): the size effect of speed can be judged only once cfg runs.

### What was tricky to build
N/A.

### What warrants a second pair of eyes
- The test's "every pass changes a corpus project" excludes identities by design (its trees appear only after guards).

### What should be done in the future
- Rerun `sweep.ts` with cfg once basic.ts's cfg handles `ret`/`trap` (null `targets`).
- Move the sweep into the ticket's `scripts/` if the parent wants it kept.

### Code review instructions
- `cd apps/typed && node --conditions=ctk-source --test test/speed.test.ts`.

### Technical details
N/A.
