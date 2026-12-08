---
Title: 'Diary: front end'
Ticket: CTK-009
Status: active
Topics:
    - compiler
    - webassembly
    - simd
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T08:00:27.594156256-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: front end

<!-- Log entries in chronological order: Step 1 first -->

## Step 1: The task, the front end as it is, and the baselines on every engine

I am the front-end agent of CTK-009, phase S1: WebAssembly's 128-bit SIMD in apps/wasm's decoder, validator, IR,
translator and interpreter, until the 57 `simd_*` spec scripts pass on the IR interpreter, with the x86-64 and RV32
engines refusing SIMD modules cleanly. Before writing code I read the front end and the spec runner, surveyed the
SIMD scripts (what they assert, in which value format, with which error texts) and recorded the counts of every engine
and the benchmark gate on the unchanged branch.

### Prompt Context
**User prompt (verbatim):** "Can we add SIMD support too? and PIE for rv32 esp32-p4?"
**Assistant interpretation:** (the coordinator's brief for S1) decode, validate, translate to the SSA IR and evaluate
every SIMD instruction exactly; a `v128` value type; few op kinds with attributes, written down for S2 to S4; v128
values in the spec runner; the native and RV32 engines refuse SIMD modules as "unsupported", counted separately.
**Inferred user intent:** SIMD everywhere eventually (x86-64, RV32, the P4's PIE); S1 makes the reference interpreter
exact so that every later backend can be checked against it.
**Commit (code):** N/A

### What I did
- Worktree `compiler-toolkit-wt/simd`, branch `ctk-009/simd` at 9184242; `npm ci` (exit 0); node v24.18.0.
- Read `apps/wasm/README.md`, `src/{opcodes,module,binary,validate,ir,translate,numeric,runtime}.ts`,
  `src/spec/{runner,main,native}.ts`, `src/rv32/engine.ts`, `src/backend/{compile,legalize}.ts`, the head of
  `src/opt/checks.ts`, the tests `test/{spec,rv32-spec,native,numeric}.test.ts` and `test/asm.ts`, sections 2, 3 and
  the Value reference of `packages/toolkit/docs/guide.md`, CTK-006's front-end diary (Steps 3 and 4).
- Surveyed the 57 SIMD scripts with a node one-liner over the JSON (commands, assert texts of binary modules, value
  types; output in Technical details).
- Wrote `scripts/01-spec-all-engines.sh` (the spec suite on interp, native, checked and rv32, a log each, after the
  machine-sharing wait) and ran it on the unchanged branch; wrote `scripts/02-bench-checksums-fingerprint.sh` (bench
  build, CTK-006's quick checksums and alloc fingerprint) and started it.

### Why
- Counts before any change, so "unchanged on non-SIMD scripts" can be checked by diffing logs.

### What worked
- Baseline, all four engines (`scripts/01-spec-all-engines.sh`):
  - interp: `v1: 18830 passed, 0 failed, 430 skipped …, 0 refused with another message`;
    `v2: 27343 passed, 0 failed, 602 skipped …, 1 refused with another message`; 57 SIMD scripts out of scope.
  - native: v1 18830 / 0 failed / 430 skipped / 1 msg≠; v2 27343 / 0 / 602 / 2 msg≠.
  - checked: the same as native.
  - rv32: the same as interp.

### What didn't work
- N/A

### What I learned
- The SIMD scripts have **no binary `assert_malformed`**: the 510 malformed cases are all text modules (skipped). The
  binary `assert_invalid` texts are only `type mismatch` (600), `invalid lane index` (48), `alignment must not be
  larger than natural` (20) and `unknown local 2` (1).
- v128 values in wazero's JSON: `{"type":"v128","lane_type":"i8"|"i16"|"i32"|"i64"|"f32"|"f64","value":[…]}`, one
  decimal string per lane, always unsigned (i8 0…255, i64 0…2^64-1), floats as their bit patterns; NaN lanes as
  `nan:canonical` / `nan:arithmetic` (f32 and f64 lanes only). `{"type":"v128"}` without a value only appears as the
  `expected` of an `assert_trap`.
- `simd_linking` registers a module (`Mv128`) and links a second one to its v128 globals.
- Value members that an attribute may not shadow include `op`, `fn`, `name`, `kind` (guide, Value reference) and the
  wasm IR's own `type` member: the existing ops use `ty`.
- The bounds legalization (`backend/legalize.ts`) finds accesses by kind in `LOADS`/`STORES` and takes their width
  from `accessBytes(kind)`: SIMD accesses must be added there, with a width that depends on attributes.
- `opt/checks.ts` treats anything that is not pure and not a known read as a barrier: SIMD loads not listed there
  are only a missed optimization, never wrong.

### What was tricky to build
- N/A (reading)

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `ttmp/2026/12/06/CTK-009--…/scripts/01-spec-all-engines.sh OUT_DIR` from the repository root.

### Technical details
- Survey of the 57 scripts: `module: 472, assert_return: 24273, assert_trap: 54, assert_malformed (text): 510,
  assert_invalid (binary): 669, register: 1`. Values: v128 lanes f32 25335, f64 25343, i32 6262, i16 4060, i64 3951,
  i8 3477; scalars i32 1036, i64 172, f64 170, f32 78; v128 without lanes 50.

## Step 2: v128 in the IR, the decoder, validator, translator and interpreter; all 57 SIMD scripts pass

I added SIMD to the front end in one piece: a semantics module `simd.ts` (the SIMD counterpart of `numeric.ts`), the
0xFD opcode table with its mapping onto 18 IR op kinds, the decoder's immediates, the validator's lane checks, the
`wasm-simd` IR fragment with an exact `eval` per kind, the translation, v128 values in the spec runner and an
"unsupported" count for engines that refuse a module. All 57 `simd_*` scripts passed on the first full run, which I
did not trust; a mutation harness then showed the runner catches every wrong semantics the suite's operands can
distinguish, and found two that they cannot.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** S1's deliverables 1 to 5: the v128 type, decoder and validator, IR ops with eval, the
spec runner, clean refusals in the native and RV32 engines.
**Inferred user intent:** An exact reference interpreter for SIMD that the backends of S2 to S4 can be checked against.
**Commit (code):** 2dc76eb — "CTK-009 S1: WebAssembly SIMD in apps/wasm's front end and interpreter"

### What I did
- `src/simd.ts` (new): `V128 = readonly number[]` (16 bytes, frozen), `lane`/`lanes`/`fromLanes`, `formatV128`; the
  tables `SIMD_UNARY` (50), `SIMD_BINARY` (72), `SIMD_COMPARE` (48), `SIMD_SHIFT` (12), `SIMD_TEST` (9) keyed by Wasm
  name; `splat`, `extractLane`, `replaceLane`, `shuffle`, `bitselect`; memory helpers. Float lanes call `numeric.ts`'s
  `UNARY`/`BINARY` lane by lane; i64 lanes too (`i64.add`, `i64.shl`, …).
- `src/opcodes.ts`: `FD_OPS` from a list of the 256 sub-opcodes (gaps as ''), the immediates `v128`, `shuffle`,
  `lane`, `memarg_lane`, the proposal `simd`; `SIMD` (name → `{kind, attrs, lanes?, bytes?}`), derived: memory and lane
  instructions by name pattern, the rest by which `simd.ts` table has the name; every signature into `SIGS`;
  `simdName(kind, attrs)` (the inverse); `accessBytes` knows SIMD widths.
- `src/module.ts`: `Features.simd` (WASM2 on, WASM1 off), `Instr.lane`/`lanes`, `value` may be a V128;
  `UnsupportedError`; `usesSimd(module)`.
- `src/binary.ts`: value type 0x7b, the 0xFD prefix, the four immediate kinds.
- `src/validate.ts`: lane index below the lane count, shuffle indices below 32 ("invalid lane index", after the
  alignment check); `v128.const` is a constant instruction.
- `src/ir.ts`: fragment `wasm-simd` with the 18 kinds (table in the reference document); loads and stores go through
  the scalar accesses' `accessEa` (bounds, strict mode); `accessWidth(v)` and `V128_ACCESS_KINDS`; a `format` that
  prints the Wasm name and immediates.
- `src/translate.ts`: a SIMD instruction becomes `b[kind](...args, {...attrs, offset, align, lane, lanes, value})`;
  `constOf('v128')` is `v128.const` zero. `src/runtime.ts`: `evalConst` takes `v128.const`.
- `src/backend/legalize.ts`: `boundsChecks` finds accesses with `accessWidth`, so v128 accesses get their `mem.check`.
- `src/spec/runner.ts`: `parseValue` and `v128Matches` (lane by lane, NaN classes per float lane), failure messages
  show v128s in the expected lane type; `outOfScope` returns null; `ScriptResult.unsupported`; a module whose compile
  throws `UnsupportedError` makes its instance a marker on which every command counts as unsupported (also through
  `register` and imports). `src/spec/main.ts`: an `unsup` column and a total line. `src/spec/native.ts`: the same
  counting (by instance id −1, and modules importing from an unsupported registered name).
- `src/backend/compile.ts`, `src/rv32/engine.ts`: `if (usesSimd(m)) throw new UnsupportedError(…)` after validation.
- `src/cli.ts`: `run` takes v128 arguments as `shape:lanes` and prints v128 results.
- `scripts/03-simd-mutations.ts`: twelve wrong versions of table entries, swapped in and out at run time (no file
  edits), each run against the scripts that should notice.

### Why
- **Bytes, not words or a BigInt.** Shuffles, swizzles, i8 lanes and memory are byte operations; a frozen array makes
  immutability real (a write throws in a module, which is strict code); it is host-endian-independent and converts to
  four words (S3) or 16 bytes (x86 constants) trivially.
- **Kinds by signature.** Five families (unop, binop, compare, shift, test) with `shape` and `operation`, plus the
  memory and lane kinds whose attributes are structural (width, lane, signedness). `operation` is the rest of the Wasm
  name, so `${shape}.${operation}` is the name: a backend keys its lowering table by name without parsing, and
  signedness/saturation are visible in it (`add_sat_s`). Separate boolean attributes for them would have made 236
  instructions into combinations that do not all exist.
- **Reuse numeric.ts** for float and i64 lanes, so NaN handling is the scalar ops' by construction.
- **Refuse after validation**, so invalid SIMD modules are still checked by every engine.

### What worked
- First full SIMD run (`npm run spec -- v2 <57 scripts>`): `v2: 25468 passed, 0 failed, 510 skipped …, 0 refused with
  another message`; the 510 skips are exactly the text-format `assert_malformed` count from Step 1.
- Whole interpreter suite: `v1: 18830 passed, 0 failed, 430 skipped …`; `v2: 52811 passed, 0 failed, 1112 skipped …,
  1 refused with another message` (52811 = 27343 + 25468).
- SIMD scripts with `--legalize bounds`, `--legalize bounds,checks` and with `TK_CHECKS=1`: each 25468 passed, 0
  failed. (strict mode makes an access no check covers an error, so the 54 SIMD `assert_trap`s passing under
  `bounds` means the checks are there; the unit test also counts them.)
- Engines (`scripts/01-spec-all-engines.sh … native checked rv32`): each `v1: 18830 passed, 0 failed`; `v2: 28133
  passed, 0 failed, 1112 skipped`, `v2: 24678 unsupported by this engine …, in 57 scripts`. Per-script lines of the
  non-SIMD scripts (name, passed, failed, skipped) identical to the baseline for all three. The 790 SIMD-script passes
  are the 669 binary `assert_invalid`s plus 121 in `simd_const`: 61 of its modules have no code at all (no SIMD), so
  the engines run them.
- `scripts/03-simd-mutations.ts`: `0 mutations not caught that should be (of 12; 2 are gaps of the suite)`.
- `npm test` (apps/wasm): 174 tests, 174 pass, in both modes.
- Bench gate (`scripts/02-bench-checksums-fingerprint.sh`): all 13 `ours ok … ours-checked ok`; `diff` of the alloc
  fingerprint against the baseline: identical (26 builds).

### What didn't work
- `npx tsc -p tsconfig.json` after the first draft of `ir.ts`/`simd.ts`:
  `src/ir.ts(275,115): error TS2345: Argument of type 'string' is not assignable to parameter of type '"i16x8" |
  "i32x4" | "i64x2"'` (and ten more of `… to parameter of type 'Shape'`), and `src/simd.ts(259,57): error TS2345:
  Argument of type 'any' is not assignable to parameter of type 'never'`. A `'str'` attribute is a `string` in eval;
  the evals now cast with `sh(shape)`. `t === 'f32' ? f32 : f64` has a union type whose parameter is `never`; typed
  as `(bits: any) => number`.
- First mutation run: `NOT CAUGHT` for four of twelve. Two aimed at the wrong script (`f32x4.min` is tested in
  `simd_f32x4`, `i64x2.bitmask` in `simd_boolean`); with the right scripts they are caught (76 and 1 failures). The
  other two are gaps of the suite, below.
- `node --test test/simd.test.ts`: `TypeError: module has no function 'lane'` — IR functions are named from the name
  section, and the hand-made modules have none (`f0` … `f5`). Fixed in the test.
- `npm test`: `✖ every op of wasm-rv32 is legal, or legalized by a pass` with `+ actual: [ 'v128.const', 'v128.load',
  'v128.load_extend', …`. `rv32/ir.ts` copies every op of the wasm IR, and this test requires each to be legal or
  replaced by a pass. The SIMD kinds are neither by design (the engine refuses SIMD before legalization); the test
  now exempts them with that reason, for S3 to remove. No RV32 code changed.

### What I learned
- The spec suite cannot tell `f64x2.nearest` from `trunc`: its operands are 0, ±0.5, ±1, ±6.28…, huge values, NaNs,
  all of which agree. And every `extmul_high` call of the three extmul scripts (52 in each: `_s` and `_u`) has
  uniform lanes, so the high and low halves are equal. `test/simd.test.ts` covers both.
- −32768·32767 / 2^15 is exactly −32767, so `q15mulr_sat_s(−32768, 32767)` is −32767 (I first expected −32768 and
  recomputed before trusting the test).

### What was tricky to build
- **The runner's unsupported state.** A refused module must not leave `current` null, or every later command fails
  with "no module (current)". The instance becomes a marker; `act` throws `UnsupportedError` on it, which the outer
  catch counts, and `assert_trap`'s inner catch and `assert_unlinkable`'s rethrow it instead of failing. A registered
  marker makes `resolve` throw, so a module importing from it is unsupported too. In the native runner the same with
  instance id −1, and the imports of each built module are kept to recognize importers.
- **Lane reads by shape.** `extract_lane` reads i32x4 and i64x2 lanes signed whatever `signed` says (they have no
  `_s/_u` form), float lanes as bits.

### What warrants a second pair of eyes
- `usesSimd` decides refusals by name pattern on instructions (`v128.*`, `[if]NNxM.*`) and by v128 in types,
  imports, globals, locals and block/select types. A module that only mentions v128 in a type it never uses is
  refused too, which is conservative.
- The opcode list in `opcodes.ts` was written from the spec's table; the binary spec modules exercise every
  instruction, and they all decode and pass, but a reviewer may want to diff it against the spec's appendix.

### What should be done in the future
- S2: v128 in the native ABI (globals, arguments, results) and the spec host; remove the refusal; `opt/checks.ts`
  `READS` may include SIMD loads.
- S3: legalize v128 to four words; remove the refusal and the test exemption in `test/rv32-legalize.test.ts`.

### Code review instructions
- Start with `apps/wasm/src/simd.ts`, then the SIMD section at the end of `src/opcodes.ts`, then `wasm-simd` in
  `src/ir.ts`; the reference document `reference/01-simd-in-the-ir.md`.
- `cd apps/wasm && npm test`; `npm run spec -- v2 simd_lane simd_f32x4 -v`; from the repository root:
  `node --conditions=ctk-source --stack-size=4000 ttmp/2026/12/06/CTK-009*/scripts/03-simd-mutations.ts`.

### Technical details
- Kinds and counts: unop 50, binop 72, compare 48, shift 12, test 9; load_extend 6, load_splat 4, load_lane 4,
  store_lane 4, load_zero 2, splat 6, extract_lane 8, replace_lane 6; one each of const, load, store, shuffle,
  bitselect: 236 instructions, 18 kinds.
- Slowest SIMD scripts on the interpreter: `simd_const` 148 ms, `simd_f64x2_pmin_pmax` 123 ms, `simd_f32x4_pmin_pmax`
  114 ms; the rest under 100 ms.

## Step 3: The gates, the commit, and where S1 stops

S1 is complete and committed. Every gate of the brief passed on the committed tree; nothing failed. This step is the
checkpoint for whoever continues: what passes, what does not exist yet, and what S2 must do first.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Validate at the S1 boundary, commit, and hand over.
**Inferred user intent:** A validated base for S2 to S4.

### Evidence and commits
- Commit 2dc76eb on `ctk-009/simd` ("CTK-009 S1: WebAssembly SIMD in apps/wasm's front end and interpreter"):
  code, tests, the reference document `reference/01-simd-in-the-ir.md`, scripts 01-03, tasks, changelog, this diary.
- Gates on that tree (logs in Step 2): `npm test` at the root, exit 0, apps/wasm 174/174 in both modes and every other
  workspace's tests passing; interpreter v1 18830 and v2 52811 passed, 0 failed (was 27343 in v2 without SIMD);
  native, native `--checked` and rv32: v1 18830, v2 28133, 0 failed, non-SIMD scripts identical per script to the
  baseline, 24678 SIMD commands counted as unsupported; SIMD scripts also pass with `--legalize bounds`,
  `bounds,checks`, `unroll,bounds,checks` and `TK_CHECKS=1`; bench checksums all `ours ok … ours-checked ok`; alloc
  fingerprint identical to the baseline (26 builds).
- No toolkit change was needed.

### Noteworthy decisions or failures
- The v128 representation (frozen 16-byte arrays) and the 18 op kinds are the contract for S2 to S4: see the reference
  document. Wasm names come back with `simdName(kind, attrs)`.
- `test/rv32-legalize.test.ts` exempts the SIMD kinds from "every op of wasm-rv32 is legal or legalized" because the
  engine refuses SIMD modules; S3 removes the exemption.

### Remaining requirements and next action
- S2 (x86-64): remove the refusal in `backend/compile.ts`; v128 in xmm registers; v128 globals, arguments and results
  in the runtime ABI and in the native spec host (`spec/native.ts` `encodeArg`/`resultMatches` throw `Unsupported` for
  v128 today); lower by `simdName`; test lowering on non-uniform lanes and rounding ties (the suite's two gaps).
- Optional, S2: `opt/checks.ts` `READS` could include the SIMD loads (barriers now; correct, conservative).
- S3 (RV32): four i32 words per v128, `rv32/boundary.ts` for the module boundary; remove the refusal in
  `rv32/engine.ts` and the test exemption.
