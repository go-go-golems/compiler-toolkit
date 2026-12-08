---
Title: 'Diary: mid-level IR design'
Ticket: CTK-015
Status: active
Topics:
    - compilers
    - ir
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The design agent's diary for CTK-015: reading the toolkit, apps/c, apps/wasm and the open branches, spikes, and the design document for a shared mid-level IR."
LastUpdated: 2026-12-06T16:39:22.6280707-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: mid-level IR design

## Step 1: The brief, the worktree and the plan

The coordinator asked for the design document of CTK-015, a shared mid-level IR for the toolkit's compilers: design
only, no compiler code, small measurement spikes allowed under the ticket's scripts/. I work in the worktree
`compiler-toolkit-wt/mid` on branch `ctk-015/mid` (made from `ctk-009/simd`, PR #9 stacked on PR #5). The ticket
already has an index.md with the goal and the proposed phases (D, 1–6) and no other documents.

The brief carries a hypothesis to test against the code: ctk-c's `goto` dispatch loop is the main reason it is 1.3–1.9×
slower than clang→wasm32 on interpreters, and the reason sqlite3VdbeExec is 1.1 MB of RV32 code against clang's 39 KB.
While I was setting up, the coordinator corrected the second half: after RV32 spill-slot coalescing (949378e on
ctk-011/realworld) sqlite3VdbeExec is 200,184 bytes against clang riscv32 -O2's 39,006 (5.1×); the 1.1 MB was mostly
spill accesses beyond 12-bit sp offsets; other functions are 1.7–4.3× clang's (yy_reduce 43,460 / 9,998, sqlite3Select
29,388 / 11,478). The dispatch is one suspected cause among others (spills, register pressure, missing optimizations),
and CTK-014 is decomposing it. The design must not rest on the dispatch being the cause.

### Prompt Context
**User prompt (verbatim):** "ok can we introduce IRs (since they are so easy to create with compiler-toolkit) in ctk-c
to make all this work easier / more reusable? what would you do? Like I would like a lot of the work we do with ctk-c to
ultimately be reusable for other languages and compiler setups", then "ok, we should do it. what subagents do we need to
wait on / what PR do we need to merge / how tdo we approach this strategically? What other cleanups / simplifications /
cleaning of legacy / deprecated stuff can we do?"
**Assistant interpretation:** Write the design document for one shared mid-level IR (CFG + SSA, typed) that front ends
lower into, Wasm translates into, one optimizer runs on, and a structurizer (to Wasm) and the native backends consume;
decide types, ops, memory model, control flow, ABI, structurizer, backends, passes, testing, budgets and migration;
challenge the coordinator's hypothesis where the code disagrees; measure with small spikes.
**Inferred user intent:** Make the work done for ctk-c (optimizations, backends, testing) reusable by other languages
and compiler setups, and stop paying for C's detour through Wasm trees on the native path.
**Commit (code):** N/A (design phase)

### What I did
- `git status`, `git log`, `git worktree list` in the worktree: clean, on `ctk-015/mid` at 7eae0d3 (the ticket commit).
- Read the ticket's index.md and the repository's AGENTS.md.
- `docmgr doc add --ticket CTK-015 --doc-type log --title "Diary: mid-level IR design"` and
  `docmgr doc add --ticket CTK-015 --doc-type design-doc --title "The mid IR: one SSA IR between front ends, the
  optimizer, Wasm and native backends"`. docmgr put the design doc under `design-doc/`, not the empty `design/`.

### Why
The diary is mandatory for every agent; the design doc is the deliverable.

### What worked
docmgr created both documents.

### What didn't work
N/A

### What I learned
The worktree list shows the branches the brief names: arm64 (ctk-012), gaps (ctk-014), realworld and its split
branches rw-* (ctk-011), vec (ctk-013), simd (ctk-009), wasm (ctk-006), c (ctk-008).

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
Read in this order: the toolkit (README, ir.ts, frag, passes, std), apps/wasm's IR and translate, apps/c's codegen and
wir and its passes, the realworld branch's setjmp and coalescing, then the side branches (arm64, vec, typed, tensor,
query, gaps).

### Code review instructions
N/A

### Technical details
N/A

## Step 2: Reading the code, and three surveys in parallel

I read the toolkit and the two compilers the design joins, and sent three read-only Explore agents to survey what
lies around them: (a) apps/typed, apps/tensor and apps/query; (b) the arm64 backend, the vectorizer and SIMD; (c) the
CTK-011 diaries and CTK-014's gap analysis. Their reports came back as messages; I checked the claims the design leans
on against the code or the diaries they cite.

The reading moved the hypothesis in two directions. First, the dispatch is worse than "one indirect branch per
backward jump": in a function with `goto`, *every* statement is lowered to basic blocks (codegen.ts `lower_`), so every
`for`/`while` back edge also goes through `$state` and the `br_table`, and apps/wasm then sees one natural loop where
the C had many. CTK-014 measured exactly that: `--goto-all` multiplies the instructions on kernels without goto by
1.89 (ctk-c 1.129× clang, 2.131× with it), because ctk-c's LICM/SR and apps/wasm's loop passes "see no loop".
Second, the dispatch is not the only cause: CTK-014 puts 25 % of lua-fib's excess on `memory.copy` runtime calls
(struct copies, no SROA), and names missing inlining and library code; the RV32 size blow-up was spill addressing
(fixed by slot coalescing, now 5.1× clang for sqlite3VdbeExec).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Gather the facts the design must rest on.
**Inferred user intent:** A design grounded in the code as it is, not in the hypothesis.
**Commit (code):** N/A

### What I did
- Read packages/toolkit/README.md (concepts: ops, fragments `cfg`/`ssa`/`edges`/`machine`, passes, rules, lowerings,
  analyses, checks mode), frag.ts's `edges` (terminators jump/br/switch/ret/trap and the generic `branch(kind, own,
  edges)` builder that lets an IR add its own terminators), std/graph.ts (depthFirst, dominators, loops, scc).
- Read apps/wasm/src/ir.ts whole (the `wasm` IR: tk.frag.edges, one op per Wasm instruction with exact eval, `type`
  per value, effects read/write/trap/call, mem.check/mem.checks/mem.inbounds, 18 SIMD op kinds), translate.ts's
  header (Braun et al. SSA construction from locals), and the headers of opt/*, rv32/*, backend/{common,x64,rv32}/*.
- Read apps/c on ctk-011/realworld: codegen.ts (header; setjmp/longjmp globals and `sjSplit`/`longjmp`/`padLoop`;
  the basic-block scheme `lower_`, `cfgBody`, `switchTable`), wir.ts whole, the headers of opt/cse/licm/inline/sr/tre/
  emit/encode, and the CTK-008 design doc's ABI, goto-scheme and alternatives sections.
- Agents: Explore ×3 (prompts in this session's transcript); reports summarized below.

### Why
The brief asks to challenge the hypothesis where the code disagrees; that needs the code and the measurements.

### What worked
- The surveys came back with file:line references that I spot-checked (a64 selects from the `wasm` IR directly; the
  vectorizer runs on the `wasm` IR in x64's pipeline only; typed's backend shares no code with apps/wasm's).

### What didn't work
N/A

### What I learned
- **apps/c's goto scheme** (codegen.ts `cfgBody`): blocks laid out in source order inside `loop $L`; a forward jump is
  `br $Bj`, a backward one `local.set $state k; br $L`, and the loop head is `br_table` over the entries (since 05c4489
  only the entry, backward-jump targets and setjmp landings). Every loop of such a function becomes a back edge to `$L`.
- **setjmp/longjmp** (9020325): unwinding by returning. After every call that may unwind: `global.get $jtok; br_if
  $pad`. A function with setjmp is forced into the basic-block scheme; its pad compares `$jtok` with its token and
  re-enters the dispatch at `$jsite`. Whole-program `unwindAnalysis` keeps programs without longjmp unchanged.
- **apps/wasm's IR is already the mid IR's core**: SSA on blocks with parameters, exact eval for every op, effects,
  types per value, v128 as a type with 18 op kinds. The x64 and a64 selectors lower from it directly; RV32 legalizes it
  into `wasm-rv32` first. Its passes (ranges, unroll, checks, clone, vectorize, rv32 inline/retdup) are generic SSA
  passes that match Wasm op names.
- **apps/typed** is not SSA (locals with get/set, trees), has 18+ passes of which most are generic, and its own RV32
  backend (linear scan, own encoder, own emulator) duplicating apps/wasm's + packages/rv32. It has no GC, closures or
  tagged values, so it fits a mid IR; its gaps are f32 min/max and conversion semantics (RISC-V's), frame arrays
  (an addressable stack), `caddr`, and its ilp32f host ABI with flat memory.
- **CTK-014** (no ranked list yet): LLVM knockouts on 13 kernels — loop-all 1.217, inline 1.167, loop-rotate 1.139,
  unroll-all 1.107, tailcallelim 1.042, instcombine 1.032, indvars 1.030, jump-threading 1.021, gvn/early-cse/sroa
  alone ≈ 1.00. Real-world excess: functions in the basic-block scheme (luaV_execute 57–76 % of fib/spectral's
  excess), memory.copy calls (25 % of lua-fib's excess), inlining, library code (strchr 99.6M vs 5.8M Ir).
- **arm64**: selects from the `wasm` IR with `tk.lower`, shares backend/common and much of x64/module.ts; 1.15× clang
  -O2 on GB10. **Vectorizer**: proves trip counts, no-overlap (runtime extent tests), bounds (runtime `mem.inbounds`)
  and no-signed-wrap (signed ranges, "nsw derived instead of declared") that a C front end knows.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The claim that the goto scheme turns every loop of a goto function into the one dispatch loop rests on `lower_`'s
`while`/`for`/`do` case (`terminate({k:'jump', to: head})`, and `cfgBody`'s `jump()` for `j <= from`), and on
CTK-014's `--goto-all` measurement; the spike in Step 3 checks it on SQLite.

### What should be done in the future
Spikes: translation cost and loop structure of ctk-c's vs clang's SQLite module; how irreducible real C is.

### Code review instructions
N/A (no code)

### Technical details
Survey agents' reports: (a) typed/tensor/query, (b) arm64/vec/SIMD, (c) CTK-011/CTK-014 — kept in this session; the
numbers quoted above are the diaries' (rw-sqlite-lua `log/05-diary-sqlite-and-lua.md` Steps 4, 9, 10;
realworld `log/06-diary-quickjs.md` Step 11; gaps `log/01-diary-gaps.md` Steps 3, 5, 6).

## Step 3: Spikes — the Wasm IR's view of SQLite, and how irreducible real C is

Two measurements decide parts of the design: what ctk-c's goto functions look like to apps/wasm's IR (and what they
cost to translate), and how often a structurizer would meet irreducible control flow in real C. Both are scripts in
the ticket's scripts/ (01–03), plus the running example (04).

Spike 01 found more than I expected: translating ctk-c's SQLite module into the `wasm` IR takes 228–290 s and 1.7 GB,
against 4.2 s for clang's module of the same program, and sqlite3VdbeExec alone is 182.6 s of it. But the module the
spike first read (rw-sqlite-lua's `out/…/ctkc.wasm`, 14:03) predates 05c4489 (14:25), the fix that puts only the
entry, backward targets and setjmp landings into the dispatch's br_table, so those numbers overstate today's compiler.
I rebuilt the module at realworld's HEAD (Step 4 has the result). Spike 03 found 3 irreducible functions out of 5,281,
each made reducible by copying 7 to 14 blocks.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Spikes "kept small and committed under the ticket's scripts/".
**Inferred user intent:** Ground the structurizer and budget decisions in numbers.
**Commit (code):** N/A (spike scripts committed with the design, Step 5)

### What I did
- `npm install --prefer-offline --no-audit --no-fund` in the mid worktree (it had no node_modules; workspace links
  only, "added 11 packages").
- scripts/01-wasm-ir-stats.ts: decode, validate, translate (function by function, timed, via `translateFunc` reached
  by a relative import — a spike may reach inside apps/wasm), then per large function: body bytes, Wasm instrs,
  locals, Wasm loops, br_table targets; in the IR: blocks, block parameters, values, natural loops (`tk.std.loops`),
  the largest loop's blocks.
- Ran it on rw-sqlite-lua's `apps/c/out/realworld/sqlite/speedtest1/{ctkc,ref}.wasm` (`ref` = clang -O2 wasm32 +
  ctk-c's libc compiled by clang, per realworld/build.ts).
- scripts/02-c-to-ll.sh: SQLite 3.54.1 (CTK-011's defines), Lua 5.4.9 (src/*.c minus lua, luac, onelua, ltests),
  QuickJS 2026-06-04 (quickjs.c twice: with `-D__EMSCRIPTEN__ -DCONFIG_STACK_CHECK` as ctk-c builds it, and natively
  with computed goto; libregexp, cutils, dtoa) → `clang -O0 -S -emit-llvm` into the scratch directory. The archives
  are CTK-011's pinned downloads in `_third_party/`; clang only parses them.
- scripts/03-ll-cfg-stats.ts: per function, blocks, edges, natural loops, reducibility (a retreating edge whose target
  does not dominate its source), irreducible regions (`tk.std.scc`) with their entries, and a node-splitting cost (the
  blocks each non-kept entry reaches before another entry).

### Why
§1.2 of the design needs the dispatch's effect on the IR; §5.3 needs to know whether a dispatch fallback matters.

### What worked
Spike 03 (all files):
```
all: 5281 functions, 3 irreducible (0.06 %)
  sqlite3VdbeExec        1692 blocks, 31 loops   multi-entry regions [blocks, entries, copied]: [25, 2, 7]; targets: %abort_due_to_error
  JS_SetPropertyInternal  148 blocks,  4 loops   [38, 3, 14]; targets: %prototype_lookup
  JS_CallInternal        1146 blocks, 19 loops   [1083, 2, 11]; targets: %exception
with setjmp: luaD_rawrunprotected (3 blocks)
```
Per file: lua-lvm.ll has `indirectbr` in luaV_execute natively (LUA_USE_JUMPTABLE under GNU C); quickjs-native.ll has
it in JS_CallInternal (DIRECT_DISPATCH); the wasm32 configuration has none.

Spike 01, clang's module:
```
1407 functions, 1093402 body bytes; decode 207 ms, validate 191 ms, translate 4249 ms; 304432 IR values; heap +571 MiB
sqlite3VdbeExec  49135 bytes 22509 instrs 47 locals 75 wloops | 2396 blocks 527 params 13666 values 75 loops, largest 2155 blocks, 441 ms
```
Spike 01, ctk-c's module of 14:03 (pre-05c4489):
```
2279 functions, 665782 body bytes; decode 173 ms, validate 138 ms, translate 228285 ms; 327191 IR values; heap +1700 MiB
slowest to translate: sqlite3VdbeExec 182.6 s, sqlite3Pragma 19.6 s, sqlite3_str_vappendf 8.4 s, sqlite3WhereCodeOneLoopStart 4.4 s
sqlite3VdbeExec  39002 bytes 16945 instrs 547 locals 1 wloop 1602 brtbl | 2674 blocks 30718 params 40472 values 1 loop, 2668 blocks
```
(the first, untimed run of the same module said translate 290124 ms: the machine was busier.)

### What didn't work
- The first run of spike 01 crashed after translating: `TypeError: Cannot read properties of undefined (reading
  'length')` at `l.blocks` — `tk.std.loops`' Loop has `body`, not `blocks`. Fixed; its totals line had printed.
- `T=ttmp/2026/12/06/CTK-015*/…` in zsh did not expand in an assignment (`Cannot find module '…/CTK-015*/scripts/…'`);
  I resolve the ticket path once with `echo` instead.
- `gcc -O2 -o …/scratchpad/ex` failed with `cannot open output file …/ex: Is a directory` (an earlier directory of that
  name); used `exbin`.

### What I learned
- In ctk-c's module **every** large SQLite function has exactly one Wasm loop and one natural loop holding nearly all
  its blocks (sqlite3Pragma, sqlite3_str_vappendf, sqlite3Select, sqlite3WhereCodeOneLoopStart, balance_nonroot,
  sqlite3Update — SQLite uses goto everywhere); clang's have 23–83 loops each.
- With every block a dispatch entry, block parameters explode (30,718 vs 527: three quarters of the function's values
  are the dispatch's phis), and Braun's construction in translate.ts becomes the bottleneck.
- Real C is almost always reducible, and its irreducible regions are small to split; the one big region
  (JS_CallInternal's interpreter loop + `exception:`) needs only its 11-block exception path copied.

### What was tricky to build
Reading the CFG from LLVM text: a block's successors are the `label %x` operands of its terminator, and `switch`
spans several lines until `]`. The entry block has no label line.

### What warrants a second pair of eyes
The node-splitting cost in 03 is a lower bound ("the blocks each non-kept entry reaches before meeting another
entry"); a full controlled node splitting may copy more when copies re-enter other copies.

### What should be done in the future
Re-run spike 01 on a module built by today's compiler (Step 4).

### Code review instructions
`node --conditions=ctk-source scripts/01-wasm-ir-stats.ts MODULE.wasm [TOP] [NAME…]`;
`scripts/02-c-to-ll.sh OUT_DIR`; `node --conditions=ctk-source scripts/03-ll-cfg-stats.ts OUT_DIR/*.ll --top 15`.

### Technical details
Laptop runs, one or two processes at a time; timings are indicative only (no timing outside uu).

## Step 4: Today's numbers, the running example through ctk-c, and the design document

I rebuilt ctk-c's SQLite module with the realworld branch as it is now and re-ran spike 01, ran the running example
through ctk-c to get its real wasm trees, and wrote the design document. The rebuilt module changes the headline: the
dispatch fix 05c4489 already took translation from 228 s to 6.3 s (clang's: 4.2 s). What stays is the structural
finding: every large function of ctk-c's SQLite module is still one loop in the IR, with 3.3× clang's block parameters.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Finish the measurements and write the design for a capable newcomer: concepts in
dependency order, one running example, diagrams, decisions with reasons and rejected alternatives.
**Inferred user intent:** A plan the next agents can execute phase by phase.
**Commit (code):** see Step 5

### What I did
- Rebuilt SQLite's speedtest1 with ctk-c at realworld 1ebc820 (its HEAD by then: `Merge branch 'ctk-011/harness'`),
  into the scratch directory, from the realworld worktree:
  `node --conditions=ctk-source apps/c/src/cli.ts -O1 -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0
  -DSQLITE_OMIT_LOAD_EXTENSION=1 -I …/sqlite-amalgamation-3540100 …/speedtest1.c …/sqlite3.c
  apps/c/realworld/sqlite/vfs.c -o $SCRATCH/ctkc-sqlite-1ebc820.wasm` (23 s).
- Spike 01 on it:
  ```
  2280 functions, 649631 body bytes; decode 54 ms, validate 48 ms, translate 6304 ms; 214787 IR values; heap +557 MiB
  slowest to translate: sqlite3VdbeExec 1.9 s, sqlite3Pragma 0.7 s, sqlite3WhereCodeOneLoopStart 0.3 s
  sqlite3VdbeExec  34107 bytes 16020 instrs 499 locals 1 wloop 249 brtbl | 2411 blocks 1713 params 10655 values 1 loop, 2405 blocks
  sqlite3Pragma    14912 …  241 locals 1 wloop | 1104 blocks 1491 params  5454 values 1 loop
  sqlite3Select     8237 …  180 locals 1 wloop |  607 blocks  672 params  2947 values 1 loop
  ```
- The example (scripts/04-example.c) with ctk-c `--run` prints `8 -1 -2`, as gcc -O2 does; `--wir` gave the basic-block
  tree quoted (abridged) in the design's §3.1: `(br_table [2 3 6] dflt=2 (local.get local=14))` and `(local.set
  local=14 (i32.const 2)) (br label=1)` for every `goto next`.
- Spike 03's per-program totals for the design's table: SQLite 2,482 functions, Lua 1,054, QuickJS 1,745.
- Wrote the design doc (design-doc/01-…md): §1 today and the measurements, §2 the picture, §3 the example today, §4
  the IR concept by concept (decisions 1–5) with the example in mid, §5 the structurizer with the example as structured
  Wasm, §6 the backends with the example's loop on RV32 (hand-written, labelled so), §7 passes, §8 testing, §9 budgets,
  §10 migration, §11 deletions, §12 decisions table, §13 open questions.
- Updated index.md (phase D done, links), tasks.md (the phases), changelog.md. `docmgr doctor --ticket CTK-015`: only
  the ticket's pre-existing unknown-topic warnings (architecture, compilers, ir).

### Why
The first spike-01 module was stale; a design number must come from the compiler as it is.

### What worked
ctk-c compiles all of SQLite in 23 s; the translation of its output is now fast enough that the remaining argument is
structural (one loop per function), not time.

### What didn't work
- My first fill of the design's placeholders failed on an assertion (`AssertionError: The memory figures above…`): the
  text said "The heap figures above"; the script stops before writing, so nothing was half-applied.
- An early draft gave per-program function counts (2,300 and 863) that I had not measured; I replaced them with spike
  03's (2,482 and 1,054) before committing.

### What I learned
- The module the CTK-011 harness left in rw-sqlite-lua's out/ predates 05c4489: any number taken from out/ needs its
  build time checked against the fixes.
- `codegen.ts` uses `trunc_sat` for float → int (so C's conversion is pure already) and keeps no qualifiers on types
  (so `volatile` and `restrict` need sema work in phase 3).

### What was tricky to build
Keeping the running example honest: the mid listing (§4.8), the structured Wasm (§5.2) and the RV32 loop (§6) are
hand-derived, and say so; only §3.1 is compiler output. The CFG of §4.8 is reducible because no call that may unwind
precedes the setjmp; the design says when it would not be.

### What warrants a second pair of eyes
- Decision 1b (`ptr` as a type, loads taking `ptr`, the translator inserting `ptr.fromint`): the main cost is churn in
  ranges/checks/vectorize, which must look through `ptr.fromint`.
- Decision 3: facts never remove sandbox checks. This is conservative on purpose.
- §5.1's reuse of the IRC allocator for Wasm-local coalescing (K unbounded): plausible, untested.

### What should be done in the future
Phase order and the open questions in §13 go to the user. CTK-014's ranked list, when it lands, should reorder §7.2.

### Code review instructions
Read the design's §12 (decisions table) first, then §4 and §10. Re-run the spikes with the commands in Step 3.

### Technical details
Module paths: rw-sqlite-lua `apps/c/out/realworld/sqlite/speedtest1/{ctkc,ref}.wasm` (ctkc 14:03, pre-05c4489);
the rebuilt module is in the scratch directory and not committed (a build output).

## Step 5: Commit

The design document, this diary, the spike scripts and the ticket's index/tasks/changelog are committed on
`ctk-015/mid` as 7bf1676; not pushed, as the brief asks.

### Evidence and commits
- 7bf1676 — "CTK-015: design of the mid IR (one SSA IR between front ends, the optimizer, Wasm and native backends),
  with spikes".
- `docmgr doctor --ticket CTK-015`: only the pre-existing unknown-topic warnings.

### Noteworthy decisions or failures
No compiler code changed. The spikes read other worktrees' outputs and sources and wrote only to the scratch directory.
The mid worktree got `npm install` (workspace links; node_modules is ignored).

### Remaining requirements and next action
The user's answers to the design's §13 (phase order with one agent, Wasm output quality during the migration, `-fwrapv`
default, an unsandboxed native mode, packages/mid's publication, computed goto); then the merges of §10.1 and phase 1.
