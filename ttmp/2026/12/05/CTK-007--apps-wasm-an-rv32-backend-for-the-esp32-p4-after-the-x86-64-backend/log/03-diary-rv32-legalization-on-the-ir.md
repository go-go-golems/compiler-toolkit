---
Title: 'Diary: RV32 legalization on the IR'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:27:46.485955016-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: RV32 legalization on the IR

The diary of phase R1 of CTK-007 without bounds checks: IR-to-IR passes that turn the `wasm` IR into a legalized IR
(`wasm-rv32`) with no i64 or f64 values and only operations an RV32IMAFC core executes directly or through a named
helper. Kept by the legalization agent, in the worktree `compiler-toolkit-wt/rv32-legalize` on branch
`ctk-007/rv32-legalize`. Steps are chronological (oldest first).

## Step 1: The task, what exists, and the design of the legalized IR

I read the briefs and the code this work builds on, confirmed the spec baseline on the original IR, and fixed the
design before writing code: which ops the legalized IR has, how a 64-bit value becomes a pair, how the passes are
structured on the toolkit, and how the spec runner gets a second engine without touching the other agent's files.

### Prompt Context
**User prompts (verbatim), as relayed by the main agent:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "let's plan out a riscv32 backend too, which we can then implement once we are satisfied with our performance"
3. "can we start work in parallel?"
4. "make sure the subagents keep diaries as well."

**Assistant interpretation:** I am the legalization agent of CTK-007: phase R1 of the design doc (sections 4.3 to 4.6)
except bounds checks. A legalized IR whose new ops all have an `eval` (RISC-V meanings where RISC-V and Wasm differ),
the passes i64 → pairs, f64 → pairs plus helper calls, f32 fixups and i32 division traps, a spec-runner engine that
runs the whole suite through the legalized IR, and a reference doc of every expansion with RV32 instruction counts.
The x86-64 agent (branch `ctk-006/wasm`) owns the bounds-check pass, the native spec engine, `ir.ts`, `translate.ts`
and the backend; I own `apps/wasm/src/rv32/` and `apps/wasm/test/rv32-*.test.ts`.
**Inferred user intent:** Start the RV32 work now, in parallel with x86-64, on the part that does not depend on the
x86-64 results: the IR-level legalization, verified by the spec suite, so that the RV32 instruction selector (R2) has a
precise input.
**Commit (code):** N/A (no code yet)

### What I did
- Read CTK-007's design doc (sections 2, 4.1-4.6, 6, 8), CTK-006's design doc and front-end diary,
  `apps/wasm/README.md`, the header comments and code of `src/ir.ts`, `numeric.ts`, `translate.ts`, `runtime.ts`,
  `spec/runner.ts`, `spec/main.ts`, the toolkit README and guide sections 3-6, 10, 12, and the toolkit sources
  `lower.ts`, `frag.ts` (edges), `ir.ts` (`IR`, `Op`, `Fragment`, `Builder._make`, `Fn.builder`, `Module.fn`,
  `Module.run`), `pass.ts`, `context.ts`.
- `git show ctk-005/typed:apps/typed/src/backend/rv32-interp.ts` (in the main checkout): the RV32F semantics to start
  from (`toInt` with rounding modes and saturation, `fminmax`, `fcompare`, the `fsgnj` formula, `mulh`/`mulhu`,
  RISC-V `div`/`rem`).
- Looked at the other agent's branch read-only (`git log ctk-006/wasm`, `git show e771d5d`): its plan has a
  bounds-check legalization inserting `mem.check(addr) {offset, bytes}` on the wasm IR and a native spec engine; no
  engine interface in the runner yet.
- Baseline, `cd apps/wasm && npm run spec`: `v1: 18830 passed, 0 failed, 430 skipped`, `v2: 27343 passed, 0 failed,
  602 skipped (…), 1 refused with another message`, 5.1 s.

### Why
- The representation of pairs, the helper ABI and the module boundary decide every expansion and the engine, so they
  come first.

### What worked
- Everything needed is in the worktree; the spec data is in the Go module cache as for phase 1.

### What didn't work
- `pgrep -af 'bench/run.ts|bench-native|bench-wazero'` printed one line and exit 0: it matched the shell running it
  (the pattern is in its own command line). No benchmark was running. From now on: `pgrep -af '[b]ench/run.ts|[b]ench-native|[b]ench-wazero'`.

### What I learned
- `tk.lower` maps each source value to exactly one target value and makes the target function's parameters one per
  source parameter (`_fn` in `lower.ts`), so it cannot split an i64 parameter into two. The type-splitting passes
  therefore rebuild each function with `mod.fn(name, params)` and builders from `fn.builder(block)`, inside a
  `tk.pass(…).module(…)` so that every value records the pass as its actor.
- `Wasm.fragments` is public: `tk.ir('wasm-rv32').use(...Wasm.fragments)` gives the new IR the same numeric, memory
  and table ops with the same `eval` lambdas, and the ops `ir.ts` defines directly can be copied from `Wasm.ops`. Ops the
  other agent adds to `ir.ts` (such as `mem.check`) are then copied too.
- `runtime.ts` uses an instance's `ir` only through `ir.run(fnName, args, inst)` and `ir.meta.fnNames`. An engine can
  therefore hand `instantiate` a facade whose `run` converts Wasm values to pairs, runs the legalized function and
  converts the results back: the whole runtime (linking, tables, globals, traps, start) is reused unchanged.
- `Module.run` gives `eval` only `(args, attrs, ctx)`, not the value: a helper op must carry what its `eval` needs in
  attributes.

### What was tricky to build
- N/A (design).

### What warrants a second pair of eyes
- The decisions below, especially the module boundary and the helper ABI.

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
The design, as decided before coding:

- **The IR `wasm-rv32`** = `wasm`'s fragments and ops (copied, same `eval`s) + target ops. After legalization only an
  allowlist remains: i32 ops, the f32 ops whose Wasm meaning is the F instruction's (`add`, `sub`, `mul`, `div`,
  `sqrt`, `const`, `load`, `store`, `reinterpret`), memory/table/ref/global/control ops, and:
  - `rv.mulh`, `rv.mulhu`; `rv.div`, `rv.divu`, `rv.rem`, `rv.remu` (no trap, x/0 = -1, x%0 = x, overflow gives
    INT_MIN and 0); carry and borrow are `i32.lt_u`, which is `sltu`;
  - `rv.fmin.s`, `rv.fmax.s`; `rv.fcvt.w.s`, `rv.fcvt.wu.s` with a static rounding mode attribute (saturating, NaN to
    the maximum); `rv.fcvt.s.w`, `rv.fcvt.s.wu`; `rv.feq.s`, `rv.flt.s`, `rv.fle.s`; `rv.fsgnj.s`, `rv.fsgnjn.s`,
    `rv.fsgnjx.s`;
  - `trap_if(c) {msg}`: traps with Wasm's message when `c` is not zero;
  - `helper(args…) {name, ty}`: a call of a named libgcc/libm routine; `ty` lists its results as `call`'s does;
  - `pair.load(p) {offset, align}` → (lo, hi) and `pair.store(p, lo, hi)`: 8 bytes, bounds checked once for the whole
    width, so a trapping store writes nothing; `global.get_pair` / `global.set_pair` for i64 and f64 globals;
  - `call` and `call_indirect` with the legalized calling convention (arguments and results flattened).
- **Pairs:** an i64 or f64 value becomes two i32 SSA values, low word first, everywhere: parameters, results, block
  parameters, call arguments, tuples. A value with several results is a tuple with `proj`s, as before.
- **Passes:** `i64` (rebuild, wasm → wasm-rv32), `f64` (rebuild, wasm-rv32 → wasm-rv32), `f32` and `div` (in place,
  `replaceWith`), then `dce`, `verifySSA` and a legality check. Between the i64 and f64 passes two bridge ops exist,
  `f64.split` and `f64.join`, for `reinterpret` across the two types; the f64 pass removes them.
- **The engine:** `compileRv32(bytes, features)` returns a `Compiled` whose `ir` is a facade over the legalized module;
  the runner gets an optional `compile` in its options (the one shared-file edit, recorded when made).

## Step 2: The legalized IR, the four passes and the engine; the whole suite passes at every stage

I wrote the IR `wasm-rv32`, the RISC-V semantic helpers, the helper table, the type-splitting engine with the i64 and
f64 cases, the in-place f32 and division passes, the pipeline with a legality check, and the spec engine behind a
facade. The passes were written together and then checked stage by stage over the whole suite (`RV32_STAGE=copy`,
`i64`, `f64`, `f32`, `div`): every stage gives the original counts, v1 18,830 passed and v2 27,343 passed with the same
skips. Because the suite passed the i64 stage on the first run, I broke two expansions on purpose; the suite caught one
and missed the other, so I added a differential test that compares every numeric op before and after legalization on
edge and random values, and it catches both.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Items 1 to 3 of the brief: the IR with target ops, the passes, the spec engine with the
exit criterion (v1 and v2 without SIMD pass on the legalized IR as on the original).
**Inferred user intent:** An executable, spec-checked legalized IR as the input of the RV32 selector.
**Commit (code):** see the commit after this entry ("CTK-007 rv32 legalization: …")

### What I did
- `apps/wasm/src/rv32/` (all new):
  - `riscv.ts`: `mulh`, `mulhu`, `div`, `divu`, `rem`, `remu`; `fcvtWS` (fcvt.w[u].s with every static rounding mode,
    saturating, NaN → max; `shiftRound` ported from Typed's `rv32-interp.ts`), `fcvtSW`, `fminmax`, `fcmp`, `fsgnj*`.
  - `boundary.ts`: `toLegal`/`fromLegal` between Wasm values and pairs, `lo32`/`hi32`/`join`, and the convention
    (header comment).
  - `helpers.ts`: 34 helpers (libgcc `__divdi3` … `__floatundisf`, libm `sqrt`, `floor`, `ceil`, `trunc`,
    `nearbyint`) with evals on Wasm values, and `callHelper`, which accepts a 64-bit argument as a BigInt (before its
    type is split) or as two words (after).
  - `ir.ts`: `WasmRv32` = `tk.ir('wasm-rv32').use(...Wasm.fragments)` + a copy of every op `Wasm` defines or extends,
    + the target ops (`rv.*`, `trap_if`, `helper`, `pair.load`/`pair.store`, `global.get_pair`/`global.set_pair`,
    the bridges `f64.split`/`f64.join`) + `call`/`call_indirect` with the legalized convention (`callLegal`).
  - `split.ts`: the rebuild engine (`splitPass`): parameters, block parameters, edges, `ret`, calls and helpers,
    `select`, constants, globals and 8-byte loads/stores of the split type by itself; per-op cases for the rest; an
    op that touches the split type without a case is an error naming it.
  - `i64.ts` (`I64_CASES`, `i64Pass`), `f64.ts` (`F64_CASES`, `f64Pass`), `fixups.ts` (`f32Pass`, `divPass`,
    in place with `replaceWith`), `legalize.ts` (`legalize(mod, {upTo})`, `STAGES`, `LEGAL_OPS`, `verifyLegal`),
    `engine.ts` (`LegalModule`, `compileRv32`, `rv32Engine`).
- Tests: `test/rv32-legalize.test.ts` (differential, every numeric op; constant i64 shift counts 0-68 and -1; the
  legal-op allowlist; every op of `wasm-rv32` legal or legalized; helpers present; provenance) and
  `test/rv32-spec.test.ts` (28 spec scripts through the engine; i64/f64 across the boundary; a trapping 8-byte store
  writes nothing; 64-bit division traps).
- **Edits to shared files** (for the merge by hand):
  - `apps/wasm/src/spec/runner.ts`: `RunOptions.compile?: (bytes, features) => Compiled`, used by `load`
    (`(opts.compile ?? compile)(…)`), and `Compiled` added to the type import from `../runtime.ts`. 4 lines.
  - `apps/wasm/src/spec/main.ts`: `import { rv32Engine } from '../rv32/engine.ts'`; `const engine =
    argv.includes('--rv32') ? rv32Engine : {}`; `runScript(name, { suite, verbose, ...engine })`. 3 lines.
  - `apps/wasm/package.json`: the script `"spec:rv32": "node --conditions=ctk-source --stack-size=4000
    src/spec/main.ts --rv32"`. 1 line.

### Why
- One IR for every stage (a superset of `wasm`), with an allowlist checked at the end, keeps each pass simple: a pass
  may leave ops for a later pass (the i64 pass emits `f32.lt` and `f64.ge` for the range checks of conversions; the
  f32 and f64 passes legalize them).
- Pair loads and stores, not two 4-byte accesses: one bounds check for the 8 bytes, so a store that runs past the end
  writes nothing (the bounds-check pass of the other agent can treat them as one access of 8 bytes).
- Helper evals that never throw (saturating conversions, x/0 = -1) make helpers pure: speculating one is safe.
- f64 `min`/`max` inline (NaN tests on the bits, two comparison calls, OR/AND of the bits for ±0) instead of a helper:
  libm's `fmin` has the wrong NaN rule, and libgcc has no min.

### What worked
- `RV32_STAGE=copy npm run spec:rv32`, then `i64`, `f64`, `f32`, `div`: each stage `v1: 18830 passed, 0 failed, 430
  skipped (…), 0 refused with another message` and `v2: 27343 passed, 0 failed, 602 skipped (…), 1 refused with another
  message`, `scripts failing: none`.
- After the whole pipeline, over all 2,163 spec modules that compile (`scripts/20-count-legalized-values.ts div`): no value of type i64 or f64, no `i64.*`/`f64.*` op; 37,121 values before, 47,351 after; 1,020 helper
  calls, 350 `trap_if`, 2,214 `pair.load`, 2,186 `pair.store`.
- `npm test` in `apps/wasm`: 95 tests, 0 fail, plain and `TK_CHECKS=1` (7.5 s for both).

### What didn't work
- First type check, `npx tsc -p tsconfig.json`:
  ```
  src/rv32/ir.ts(81,19): error TS2345: Argument of type '{ [field: string]: unknown; args?: … }' is not assignable to parameter of type 'OpSpec<AttrDecl, number | "*"> & { attrs?: NoReservedAttrs<AttrDecl> | undefined; }'.
  src/rv32/ir.ts(136,3): error TS2322: Type '{ name: string; ty: "str"; }' is not assignable to type 'undefined'.
  src/rv32/split.ts(236,34): error TS2774: This condition will always return true since this function is always defined. Did you mean to call it instead?
  ```
  (first line shortened). The copied spec gets a cast; `name` is a value member (`v.name`), so the helper's attribute
  is `sym`; the case lookup is typed `Case | undefined`.
- The first whole run of the `copy` stage took 50 s instead of 5 s. `br_table.0.wasm` alone took 79,522 ms to
  legalize (measured with what is now `scripts/21-time-legalize.ts br_table copy`): `v.edges` is a getter that builds the whole edge list, and my
  terminator rebuild read it once per edge of a `br_table` with thousands of targets. Read once: 161 ms.
- Mutation check of the i64 stage (`sed` on `i64.ts`, restored from a copy afterwards): a wrong carry in `i64.add`
  failed `i64:38 assert_return: add(18446744073709551615, 1) = [-4294967296], expected [0]` and four more; but a
  wrong crossing word in the variable `shr_u` (`hi << (n ^ 31)` instead of `(hi << 1) << (n ^ 31)`) passed every
  i64 script: the suite's variable-shift cases do not reach it. The differential test fails on it
  (`every numeric op of the wasm IR gives the same results after legalization`), which is why it exists.
- `pgrep -af '[b]ench/run.ts|…'` still matched another agent's shell whose command line contained the pattern (a
  `ps | grep` of its own, running gb-riscv32's `npm run golden`); no benchmark timing run was in progress. The load
  average was 27 at the time, so wall times in this step are noisy.

### What I learned
- The toolkit's `Value.history()` across a rebuild: values record the pass that rebuilt them last (`created by
  rv32-f64` for a `rv.mulhu` the i64 pass made), and no origin links to the source module: `Builder._origin` is internal.
- `int_exprs` and `i64` together do not exercise every word of a 64-bit shift; random operands do.

### What was tricky to build
- Mixed i64/f64 ops while f64 is still one value: `i64.reinterpret_f64` becomes `f64.split` (a tuple of two words) and
  `f64.reinterpret_i64` becomes `f64.join`; conversions become helper calls whose `eval` accepts the f64 side as a
  BigInt or as two words, so the same helper op is right before and after the f64 pass.
- Values with several results: the engine maps them to one list per result (each one or two values), and their `proj`s
  pick a list; a tuple op that is only copied (a `pair.load` in the f64 pass) keeps its projs as copies.
- Variable 64-bit shifts without a branch: the crossing word is `(x >>> 1) >>> (n ^ 31)`, which is 0 for n = 0
  (where `x >>> (32 - n)` would be x, since shifts take the count modulo 32), and bit 5 of n selects the halves.

### What warrants a second pair of eyes
- `callLegal` in `rv32/ir.ts`: same-instance calls go straight to the legalized function and bypass `invoke`'s depth
  counter; stack exhaustion still becomes a trap at the nearest `invoke` (the export call). `call` and `skip-stack-guard-page`
  pass.
- The f64 `min`/`max` expansion (`f64.ts`, `minmax`) and the range checks of every trapping conversion.
- The legal-op allowlist (`LEGAL_OPS`): `mem.check` from the other agent's bounds-check pass will need to be added at
  the merge.

### What should be done in the future
- The reference doc of every expansion with RV32 instruction counts (next step).
- A public origin for builders in the toolkit (`b.origin(...)`, pending as a PR per CTK-006's front-end diary) would
  let rebuilt values trace back to the wasm IR.

### Code review instructions
- Start with `apps/wasm/src/rv32/ir.ts` (header), then `split.ts`, `i64.ts`, `f64.ts`, `fixups.ts`, `legalize.ts`,
  `engine.ts`, `boundary.ts`.
- `cd apps/wasm && npm test`; `npm run spec:rv32`; `RV32_STAGE=i64 npm run spec:rv32 -- v1 i64`.

### Technical details
- `npm run spec:rv32` (whole pipeline) takes about 15 s on this machine under load, against 5 s for `npm run spec`.
- Scripts (ticket `scripts/`): `20-count-legalized-values.ts [stage]` counts types and ops after a stage over every
  spec module; `21-time-legalize.ts <script> [stage]` times compile and legalize per module (now `br_table`: compile
  29 ms, legalize 43 ms).

## Step 3: The target ops against RISC-V's tables; bit counts as libgcc calls without Zbb

Two gaps after Step 2. The target ops' evals were only checked through the passes that use them, so a wrong entry in
a corner the passes never reach (fcvt with RUP or RMM, `mulh` of two negatives) would go unnoticed until the emulator;
`test/rv32-riscv.test.ts` now checks `riscv.ts` against the results the RISC-V unprivileged spec tabulates. And the
legal-op list still had `i32.clz`, `i32.ctz` and `i32.popcnt`, which RV32IMAFC cannot execute: the design doc records
ESP-IDF's `-march` for the P4 as `rv32imafc_zicsr_zifencei_xesppie`, "no Zcb, Zcmp, Zba or Zbb". A new stage,
`rv32-bits`, turns them into libgcc calls (`__clzsi2`, `__ctzsi2`, `__popcountsi2`), with a select for 0, since libgcc
leaves clz and ctz of 0 undefined. A `zbb` option keeps them as instructions, for when phase R0's probe finds Zbb.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** The brief's "every op is executable on RV32 directly or through a named helper", checked
against the P4's actual ISA, and the target ops' RISC-V meaning tested on their own.
**Inferred user intent:** A legalized IR the selector can lower without surprises.
**Commit (code):** see the commit after this entry ("CTK-007 rv32 legalization: bit counts …")

### What I did
- `test/rv32-riscv.test.ts` (6 tests): M's division table (x/0 = -1, x%0 = x, INT_MIN/-1 = INT_MIN, INT_MIN%-1 = 0),
  `mulh`/`mulhu`; `fcvt.w.s` under all five rounding modes on ±2.5, 3.5, -0.5, 0.4 and a subnormal, the saturation
  table (NaN and +inf → 2^31-1, -inf → -2^31; unsigned: NaN, +inf → 2^32-1, -inf and negatives → 0), the largest f32
  below 2^31; `fcvt.s.w[u]` ties to even; `fmin.s`/`fmax.s` with one NaN, two NaNs (canonical), ±0; comparisons with
  NaN and ±0; sign injection keeping a NaN payload.
- `src/rv32/fixups.ts`: `BIT_FIXES` and `bitsPass` (`rv32-bits`): `i32.clz x` → `select(32, helper __clzsi2(x),
  eqz x)`, the same for ctz; `i32.popcnt x` → `helper __popcountsi2(x)`.
- `src/rv32/helpers.ts`: the three helpers (evals give 32 for 0, so they never fail).
- `src/rv32/legalize.ts`: stage `bits` (after `div`; the i64 pass makes i64's counts out of i32's, so it must come
  after); `LegalizeOptions.zbb`; `LEGAL_OPS` without the three ops and `LEGAL_OPS_ZBB` with them; the legality check
  takes the set that matches. `engine.ts`'s `compileRv32` takes the same options.
- `test/rv32-legalize.test.ts`: `BIT_FIXES` in the coverage test; a test that with `zbb` the six bit-count ops
  (i32 and i64) give the same results and call no helper.
- Ticket scripts 20 and 21 default to every stage instead of `div`.

### Why
- A helper call rather than an inline sequence for clz/ctz: the branch-free binary search is about 15-20 instructions
  and the design doc's table already names libgcc for these. Counting bits is rare in the benchmark set; if R0 finds
  Zbb, `zbb: true` makes them one instruction each.
- `extend8_s`, `extend16_s`, `rotl` and `rotr` stay legal: without Zbb they are fixed two- and four-instruction
  sequences (`slli`/`srai`; `sll`, `srl`, `neg`, `or`), which selection emits directly; they need no call.

### What worked
- `node --conditions=ctk-source --test test/rv32-*.test.ts`: 44 pass, 0 fail (rv32-riscv's 6 passed on the first run).
- `npm run spec:rv32` (now through `bits`): `v1: 18830 passed, 0 failed, 430 skipped (…), 0 refused with another
  message`, `v2: 27343 passed, 0 failed, 602 skipped (…), 1 refused with another message`, 9.2 s.
- `scripts/20-count-legalized-values.ts`: 2,163 modules, 47,453 values after legalization, 1,060 helper calls (40
  more than through `div`: the bit counts), no i64 or f64 value or op.
- `npm test` in `apps/wasm`: 102 tests, 0 fail, plain and `TK_CHECKS=1`.

### What didn't work
- The first run of script 20 after adding the stage printed the same counts as before (`helper 1020`): its default
  stage was hard-wired to `div`. Changed both scripts to default to every stage; the rerun shows `helper 1060`.

### What I learned
- ESP-IDF's `-march` for the P4 (design doc §2 table) has no Zbb; whether the silicon has it is phase R0's question.

### What was tricky to build
- N/A (a small pass on the existing pattern).

### What warrants a second pair of eyes
- Whether libgcc as linked by ESP-IDF provides `__clzsi2`/`__ctzsi2`/`__popcountsi2` for rv32 (libgcc builds them from
  `libgcc2.c` on every target; check the firmware's link map when R2 links a module).

### What should be done in the future
- The reference doc of every expansion (next step).

### Code review instructions
- `apps/wasm/src/rv32/fixups.ts` (`count`, `BIT_FIXES`), `legalize.ts` (`LegalizeOptions`, `legalCheck`),
  `test/rv32-riscv.test.ts`.
- `cd apps/wasm && node --conditions=ctk-source --test test/rv32-*.test.ts`.

### Technical details
- Pipeline now: `rv32-i64`, `rv32-f64`, `rv32-f32`, `rv32-div`, `rv32-bits` (skipped with `zbb`), `dce`,
  `verifySSA`, `rv32-legal`. `RV32_STAGE` accepts `copy`, `i64`, `f64`, `f32`, `div`, `bits`.

## Step 4: The reference doc of every expansion

I made the reference doc that the brief asks for with
`docmgr doc add --ticket CTK-007 --doc-type reference --title "RV32 legalization: every expansion"`, which created
`reference/01-rv32-legalization-every-expansion.md`. It lists the pipeline, the pair and calling convention, the module
boundary, and one table per domain (i64, f64, f32, i32). Each row has the Wasm op, its legalized sequence and an
estimated RV32IMAFC instruction count, with a Zbb column where that extension changes the count. It also has the helper
table with libgcc's comparison contract, the target ops, the counts over the spec modules, and the known slow spots.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Item 4 of the brief: a reference doc listing each changed Wasm op, its expansion and its
estimated RV32 instruction count.
**Inferred user intent:** The selector's author (and the R4 tuning) can see each expansion's cost without reading the
passes.
**Commit (code):** see the commit after this entry ("CTK-007 rv32 legalization: the reference doc …")

### What I did
- Wrote the doc from the code of `i64.ts`, `f64.ts`, `fixups.ts`, `split.ts`, `helpers.ts`, `ir.ts` and `boundary.ts`,
  counting each expansion's instructions under a stated cost model. The model: an i32 op is 1 instruction; a
  constant is free in a 12-bit immediate, else +c; **sel** is a select (branch plus move, or branch-free with a mask,
  since there is no Zicond); **call** excludes the helper's body; `trap_if` is one branch to the stub.
- `docmgr doc relate` with the seven files of `src/rv32/` that the doc describes.

### Why
- The counts are estimates, labeled as such. Nothing runs on the P4 yet, and the selection choices (branch or
  branch-free select, branch fusion) are R2's to make.

### What worked
- `docmgr doc relate --doc … --file-note …` (7 files): `related 7 file(s) … (added 7, updated 0, removed 0)`.

### What didn't work
- My first count for `i64.clz`/`ctz` without Zbb was "4 + 5 sel + 2 calls". Recounting the code gives 3 + 3 sel + 2
  calls: the outer select tests `hi` directly, and each i32 count adds `eqz` and one select. Corrected before the
  commit.
- `docmgr doctor --ticket CTK-007` reports `unknown_topics — unknown topics value(s): compiler (7 docs), riscv (7 docs),
  wasm (7 docs)`. That warning predates this doc; the topics come from the ticket. I left the vocabulary alone, since
  it is shared.

### What I learned
- Writing the table exposed costs that the spec counts hide. f64 comparisons are a call each, so `f64.min`/`max` make
  two calls and the f64 → integer conversions make three or four. `i64.trunc_f64_*` tests for NaN with a `__nedf2`
  call because it runs before the f64 split. These are listed under "Known slow spots" as R4 candidates.

### What was tricky to build
- Keeping the counts honest about what selection decides (branch fusion of comparisons, the form of a select). The
  doc counts the value form and names the cheaper branch form where it exists.

### What warrants a second pair of eyes
- The convention claim: under `ilp32f`, a 2×XLEN argument takes two consecutive registers, low word first, without
  even alignment, and an f64 travels in GPRs because FLEN is 32. That is my reading of the RISC-V psABI and should be
  checked against the ESP-IDF toolchain when R2 calls the first helper.

### What should be done in the future
- Replace the estimates with measured cycles from the cycle model and the board (R2/R4).

### Code review instructions
- Read `reference/01-rv32-legalization-every-expansion.md` next to `apps/wasm/src/rv32/i64.ts`, `f64.ts` and
  `fixups.ts`.

### Technical details
- N/A

## Step 5: Handoff: merge notes, toolkit needs, open problems

Phase R1 of the brief is done, except for the bounds checks, which belong to CTK-006. The suite passes through
every stage, the tests pass in both modes, and the reference doc is written. This step collects what the main agent
needs for the merge and what is left open.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** The brief's final report items: shared-file edits, toolkit needs, open problems.
**Inferred user intent:** A merge that needs no archaeology.
**Commit (code):** see the commit after this entry ("CTK-007 diary Step 5 …")

### What I did
- Collected the merge notes, toolkit needs and open problems below. I ran no new code, so the last validation is
  Step 3's (`npm run spec:rv32`; `npm test`, 102 tests in both modes).

### Why
- The other agent (CTK-006, branch `ctk-006/wasm`) changes the same app, so the shared-file edits have to be listed
  for the merge.

### What worked
- N/A (no new runs).

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- **Merge with `ctk-006/wasm`**:
  - `apps/wasm/src/spec/runner.ts`: the `RunOptions.compile` option (4 lines). CTK-006 adds a native spec engine
    there too, so check that the two engine hooks agree. Mine is only `compile?: (bytes, features) => Compiled`.
  - `apps/wasm/src/spec/main.ts`: `--rv32` (3 lines).
  - `apps/wasm/package.json`: `spec:rv32` (1 line).
  - `LEGAL_OPS` in `src/rv32/legalize.ts` has to accept CTK-006's bounds-check op (`mem.check {offset, bytes}`,
    according to their commits `e771d5d`/`11f48e3`). `WasmRv32` copies every op of `Wasm` when its module loads, so
    the op itself comes along. The coverage test in `rv32-legalize.test.ts` fails until the op is listed as legal,
    which is intended.
  - Legalization should run after the bounds-check pass. The `pair.load`/`pair.store` checks (8 bytes, once) can then
    become `mem.check` + unchecked pair accesses, or keep their own check.

### What should be done in the future
- **Toolkit needs** (none blocking; this work changes nothing in `packages/toolkit`):
  1. `tk.lower` maps values 1:1 and cannot split a value, a function parameter or a block parameter into several.
     `split.ts` is a rebuild engine of its own (about 300 lines). A toolkit "type-splitting rebuild" (a map from one
     value to a list of values, applied through parameters, edges and calls) would replace it and serve other
     narrow targets.
  2. A public `b.origin(v)` (the internal `Builder._origin`; CTK-006's diary mentions a pending PR). Values rebuilt
     by a pass record only "created by rv32-…" and do not link to the wasm IR value they came from.
  3. `name` is a reserved value member, so it cannot be an attribute (the type error in Step 2). The error is a type
     error on `attrs: { name: 'str' }` that says nothing about the name; a message naming the reserved key would help.
  4. Deriving an IR from another by copying its fragments and ops (`R.use(...Wasm.fragments)`, then `R.op(name,
     {...op.spec})` for each op) works but needs a cast (`as any`) on the spec. An `ir.derive(name)` or a typed copy
     would make it supported.
  5. `v.edges` builds the whole list on every read. Reading it per edge in a loop is quadratic (79.5 s on
     `br_table.0.wasm`, Step 2). A note in the API docs, or caching, would help.
- **Open problems** (also in the reference doc's "Known slow spots"):
  - f64 comparisons cost one call each, so f64 `min`/`max` and f64 → integer conversions make 2-4 calls. An inline
    comparison on the bits is an R4 candidate.
  - `i64.trunc_f64_*` tests for NaN with a `__nedf2` call. An inline bit test after `f64.split` would avoid it.
  - Whether ESP-IDF's libgcc provides every helper in `HELPERS` for rv32 (`__clzsi2`, `__popcountsi2` and the
    soft-fp set). Check the link map when R2 links the first module.
  - NaN payloads of f64 arithmetic: the helper evals return the canonical NaN (any NaN result is allowed by Wasm).
    The real soft-fp may propagate payloads. Both are valid Wasm; the differential test allows either.

### Code review instructions
- `git log --oneline 9862ad3..` on `ctk-007/rv32-legalize`: three code and doc commits, then this entry.

### Technical details
- N/A
