---
Title: 'Diary: front end'
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/binary.ts
      Note: the decoder (Step 2)
    - Path: repo://apps/wasm/src/ir.ts
      Note: the wasm IR with eval (Step 3)
    - Path: repo://apps/wasm/src/runtime.ts
      Note: instances, linking, calls (Step 3)
    - Path: repo://apps/wasm/src/spec/runner.ts
      Note: the spec runner (Step 4)
    - Path: repo://apps/wasm/src/translate.ts
      Note: translation to SSA, Braun et al. with block parameters (Step 3)
    - Path: repo://apps/wasm/src/validate.ts
      Note: the validator (Step 2)
    - Path: repo://ttmp/2026/12/05/CTK-006--apps-wasm-a-webassembly-compiler-on-the-toolkit-x86-64-first-measured-against-wazero/scripts/01-probe-decode-validate.ts
      Note: decode/validate probe over all spec modules (Step 2)
ExternalSources: []
Summary: 'Phase 1 of CTK-006: the Wasm decoder, validator, SSA translation, the wasm IR with eval, and the spec runner'
LastUpdated: 2026-12-05T20:33:43.463983301-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: front end

The diary of phase 1 of CTK-006 (the front end of `apps/wasm`), kept by the front-end agent. Steps are in
chronological order. The main agent's diary is `01-diary.md`; phase 0 (benchmarks) has its own.

## Step 1: The task, the toolkit, the spec data, and the plan

I read the design doc (sections 3.1 and 4 are mine), the toolkit's README, the guide (sections 1 to 6, 11 to 18),
`frag.ts` (how `tk.frag.edges` stores edges and how `module.run` interprets them), `types.ts`, the sibling Typed
port's IR (on its branch, read with `git show`, to see how it got past TypeScript's type depth), and wazero's spec
runner next to the JSON scripts. From those I fixed the plan for the front end and the representation choices before
writing code.

### Prompt Context
**User prompts (verbatim), as relayed by the main agent:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "can we add a x86-64 backend then first, maybe for the wasm compiler. i don't care about compile time so much at
   first but about the speed of the result"

**Assistant interpretation:** I am the front-end agent: phase 1 of the design (decoder, validator, SSA translation
with block parameters and Braun et al.'s algorithm, the `wasm` IR whose ops evaluate with exact Wasm semantics, the
spec runner over wazero's converted suite, a CLI and a short README), in `apps/wasm` on branch `ctk-006/wasm`. Phase 0
(benchmarks) runs in parallel in another worktree and owns `apps/wasm/bench/`.
**Inferred user intent:** An IR that is correct by the spec suite before any machine code exists, so the x86-64
backend (phase 2) and the optimizer (phase 3) can be checked against it.
**Commit (code):** N/A (no code yet)

### What I did
- Read `ttmp/…/design-doc/01-design-a-wasm-compiler-on-the-toolkit-x86-64-first.md`, `packages/toolkit/README.md`,
  `packages/toolkit/docs/guide.md`, `packages/toolkit/src/frag.ts`, `src/types.ts`, parts of `src/ir.ts`
  (`Module.run`, `IR.op`, `IR.extend`, `Fragment`) and `src/std/passes.ts`.
- `git show ctk-005/typed:apps/typed/src/ir.ts`: the Typed port adds operator families with
  `tk.fragment(…).define<{ [K in …]: { args: 2; attrs: {} } }>(…)`, one type step per family.
- `D=$(go env GOMODCACHE)/github.com/tetratelabs/wazero@v1.9.0/internal/integration_test/spectest`: `v1/testdata` has
  73 scripts, `v2/testdata` 148 (77 of them `simd_*`). `spectest.go` there is wazero's runner; `testdata/spectest.wat`
  is the host module (globals 666, `table` 10..20, `memory` 1..2, the `print*` functions that drop their arguments).
- Counted the commands: v1 has 15,788 `assert_return`, 1,091 `assert_malformed`, 989 `assert_invalid`, 458
  `assert_trap`, 95 `assert_unlinkable`, 15 `assert_exhaustion`; v2 has 45,657 `assert_return` (most in SIMD), 2,408
  `assert_trap`, 2,143 `assert_invalid`, 1,803 `assert_malformed`.
- Listed the expected messages of the binary `assert_malformed` and of `assert_invalid`. v1 and v2 name some errors
  differently ("invalid UTF-8 encoding" / "malformed UTF-8 encoding", "zero flag expected" / "zero byte expected",
  "invalid mutability" / "malformed mutability", "invalid section id" / "malformed section id").

### Why
- The representation choices decide every `eval`, the runner's comparisons and what the backend sees, so they come
  first.

### What worked
- Everything needed is offline: the toolkit in the worktree, the suite in the module cache.

### What didn't work
- N/A

### What I learned
- `tk.frag.edges`'s `ret` returns only its first argument (`control: a => ({ ret: a[0] })`); multi-value needs more.
  `IR.extend(name, fields)` is `Object.assign(op.spec, fields)` on this IR's own op, so `ret`'s `control` can be
  replaced for the `wasm` IR alone.
- `tk.std.fold` knows one constant op (named `const`, or `constant: true`, with one attribute). Wasm has four typed
  constants, so the toolkit's `fold` cannot fold the `wasm` IR as is.
- wazero's runner checks only that a malformed or invalid module is refused, and accepts any NaN where a specific NaN
  is expected. Ours will be stricter: the message must match, and a specific NaN must match bit for bit.
- The v1 suite is the MVP suite: wazero runs it with `CoreFeaturesV1`, so some of its modules are invalid or malformed
  only without the 2.0 features. The decoder and validator need feature flags.

### What was tricky to build
- N/A (planning)

### What warrants a second pair of eyes
- The plan below, in particular the value representations.

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
The plan:

- **Values in `eval`.** i32: a JavaScript number, signed (`| 0`). i64: a `BigInt`, signed 64-bit
  (`BigInt.asIntN(64, …)`), because a number cannot hold 64 bits and a pair would make every `eval` a carry
  computation; the BigInt code reads like the spec. f32: its bit pattern as an unsigned 32-bit number; f64: its bit
  pattern as an unsigned 64-bit `BigInt`. Arithmetic converts to a JavaScript number, computes (`Math.fround` for
  f32), and converts back; a NaN result is the canonical NaN, which satisfies both `nan:canonical` and
  `nan:arithmetic` (the spec allows it). `neg`, `abs`, `copysign`, `reinterpret`, loads, stores, constants, `select`
  and calls never turn a float into a number, so a NaN's payload survives them bit for bit.
- **Ops.** One op per Wasm instruction that computes, named as in Wasm (`i32.add`, `f64.convert_i64_u`,
  `i64.load32_u`), so selection and rules see the type in the op's name. Families of ops come from fragments with
  `define<…>` (type depth). Ops that can trap (division, truncation, loads, stores) carry an effect, so `dce` keeps
  them and nothing hoists them. Every value has a `type` member (from the op, or a side table for block parameters).
- **Control.** `tk.frag.edges`: blocks with parameters. Locals become SSA values with Braun et al.'s algorithm, with
  block parameters in the place of phis: an operand of a parameter is the argument on each incoming edge.
- **Order.** Decoder and validator against `assert_malformed`/`assert_invalid`; then translation and i32 with control
  flow; then all of v1; then the v2 scope.

## Step 2: The decoder and the validator, calibrated on every binary module of both suites

I wrote the app's skeleton (`apps/wasm`, package `@go-go-golems/ctk-wasm`, tsconfig as the Typed app's), the module
AST (`module.ts`), the opcode tables (`opcodes.ts`), the decoder (`binary.ts`) and the validator (`validate.ts`). To
calibrate both before anything else existed I wrote a probe that decodes and validates every binary module the
scripts mention and compares with what the script expects: `module` accepted, `assert_malformed` and
`assert_invalid` refused with the script's message. It is now `scripts/01-probe-decode-validate.ts`. Five rounds
took v1 from 44 mismatches to 4 and v2 from 10 to 2, and the remaining ones are explained below.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Build step 1 of the order: decoder and validator, checked against the
`assert_malformed`/`assert_invalid` scripts.
**Inferred user intent:** A front end that refuses exactly what the spec refuses, so that later stages only ever see
valid modules, and the refusal messages are checkable.
**Commit (code):** 7e9d8ef — "CTK-006 apps/wasm: the decoder and the validator of the Wasm front end"

### What I did
- `binary.ts`: a `Reader` with the reference interpreter's LEB128 rules, and a `Decoder` for all sections (custom
  with the name section, type, import, function, table, memory, global, export, start, element in its 1.0 form and
  its eight 2.0 forms, code, data in both forms, data count) and every instruction including the `0xFC` prefix.
- `validate.ts`: the algorithm of the spec's appendix (operand-type stack, control stack, `unreachable` making the
  stack polymorphic), constant expressions, limits, imports, exports, start, element and data segments.
- Feature flags `WASM1`/`WASM2` (sign extension, saturating truncation, multi-value, bulk memory, reference types),
  because wazero runs v1 with the 1.0 features.
- The probe, run as `node --conditions=ctk-source probe.ts v1 v2`, after each round of fixes.

### Why
- The messages matter: `assert_malformed` and `assert_invalid` name them, and the runner holds us to them.

### What worked
- The validator needed one fix in total (below); the decoder needed most of the work.
- Final probe: `v1 ok 2426 bad 4` and `v2 ok 3316 bad 2`.

### What didn't work
- First run of the probe, v1: `v1 ok 2386 bad 44`. Every module with a data section was refused, e.g.
  `address.json:3 address.0.wasm expected ok got malformed: unexpected content after last section`: my section order
  table had data count (12) after data (11). The order is `[0,1,2,3,4,5,6,7,8,9,12,10,11]`.
- `binary.json:6 binary.4.wasm expected malformed: unexpected end got malformed: magic header not detected`: a file
  shorter than 4 bytes is "unexpected end"; I checked the magic first.
- `binary-leb128.json:290 binary-leb128.32.wasm expected malformed: integer representation too long got malformed:
  unexpected end of section or function`, and `binary.json:626 binary.72.wasm expected malformed: malformed value type
  got malformed: unexpected end of section or function`: I limited reads to the section. The reference interpreter
  does not; it reads on past the end and checks "section size mismatch" afterwards, so a LEB128 that runs over the
  end of its section is still "integer representation too long". I removed the limit. Same for `binary.81`
  (`got malformed: length out of bounds`): in 1.0 a block type is read as a value type.
- `unreached-invalid.json:539 unreached-invalid.87.wasm expected invalid: type mismatch got ok`: in 1.0 all labels of
  a `br_table` must have the same types, even in unreachable code; 2.0 relaxed that. Now a rule when reference types
  are off.
- v2, second round, `v2 ok 3308 bad 10`:
  - `binary-leb128.json:1073 binary-leb128.90.wasm expected malformed: integer representation too long got
    malformed: malformed function type`: type codes are read as a signed 7-bit LEB128, so `e0 7f` is too long, not
    another tag.
  - `binary.json:796 binary.86.wasm expected malformed: integer representation too long got malformed: integer too
    large` (and `binary.91`, `binary.92`): the limits flag is a 1-bit unsigned LEB128 (`uN(1)`), whose rules give
    exactly that message.
  - `memory_init.json:190 memory_init.4.wasm expected invalid: unknown data segment got malformed: data count section
    required` (and `memory_init.9`): the data count section is only required if there is a data section to count.
  - `table_init.json:385 table_init.8.wasm expected invalid: unknown table 0 got invalid: unknown elem segment 0 (in
    function 0)` (and `table_init.10`): `table.init` checks the table before the segment.

### What I learned
- The reference interpreter's decoder is the specification of the messages; reading its structure (no section-local
  reads, sN/uN with bit counts) fixed whole groups of mismatches at once.

### What was tricky to build
- The 1.0/2.0 split: the same bytes are malformed in one and valid in the other (data count section, `0xFC`, block
  type indices, element segment flags), and some 1.0 validation rules disappear in 2.0.

### What warrants a second pair of eyes
- The remaining mismatches, all accepted by the runner as refusals with another message:
  - `binary.json:425 binary.56.wasm expected malformed: unexpected end of section or function got malformed: length
    out of bounds` (also `binary.69`, `binary.77`, `custom.6`, and v2's `binary.106`): a vector or name length larger
    than what is left. Which of the two messages comes first depends on when the reference interpreter checks; both
    say "truncated".
  - `select.json:324 select.2.wasm expected invalid: invalid result arity got invalid: type mismatch (in function 0)`:
    the text was `(select (result) …)`, but wabt encoded it as the untyped `select` (`0x1b`), for which "type
    mismatch" is right. No binary decoder can see the difference.

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/binary.ts` (`Reader`, `decode`, `Decoder.instrs`), `apps/wasm/src/validate.ts`
  (`CodeValidator.instr`).
- Run `node --conditions=ctk-source ttmp/.../scripts/01-probe-decode-validate.ts v1 v2` from the repository root.

### Technical details
- Messages carry the index (`unknown local 3`), and code errors end with ` (in function N)`; the runner compares by
  prefix.

## Step 3: The wasm IR, the translation to SSA, the runtime

With the front of the pipeline stable I wrote the middle: the numeric semantics (`numeric.ts`), the `wasm` IR with an
`eval` per op (`ir.ts`), the translation from the structured code to blocks with parameters (`translate.ts`), and
instances (`runtime.ts`). The first type check had four errors; after those, the first spec scripts I ran (control
flow and i32) passed except for the two scripts that recurse until the stack runs out.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step 2 of the order: SSA translation and the IR with `eval`, starting with i32 and
control flow.
**Inferred user intent:** An IR the x86-64 backend can select from, whose interpreter is the reference.
**Commit (code):** 6cafcc1 — "CTK-006 apps/wasm: the wasm IR with exact eval, translation to SSA, the runtime"

### What I did
- `numeric.ts`: `UNARY` and `BINARY` tables keyed by mnemonic (136 numeric ops), the traps, NaN handling,
  `formatF32/F64` for messages.
- `ir.ts`: `tk.ir('wasm').use(tk.frag.edges, typeMember, numeric, memory, tables)` plus constants, `select`,
  globals, `call`, `call_indirect`, `proj`, `unreachable`; `ret` extended to return all operands; `param` and `arg`
  extended with a type. 194 ops in all (with the edges fragment's).
- `translate.ts`: one `FuncTranslator` per function: an operand stack of SSA values, a control stack of frames whose
  label is a block (lazily made end block, loop header, the function's return block), and Braun et al.'s variable
  lookup with block parameters in the place of phis.
- `runtime.ts`: `Memory`, `Table`, `Global`, `Instance`, `instantiate` with import checks and both instantiation
  semantics (1.0: check everything fits, then write; 2.0: segment by segment, a trap stops it), `invoke` with a
  depth limit.

### Why
- One op per instruction with the type in the name keeps selection rules simple (`i32.add` is one rule, not a rule
  with a type test), and the eval tables are the Wasm semantics in one place.

### What worked
- The translation produced verifiable SSA from the first run; `fac`, `block`, `br_table`, `loop`, `if`, `i32` passed.

### What didn't work
- `npx tsc -p tsconfig.json` in `apps/wasm`, first run:
  ```
  src/ir.ts(34,48): error TS2322: Type 'unknown' is not assignable to type 'IrType'.
  src/ir.ts(49,24): error TS2345: Argument of type 'any' is not assignable to parameter of type 'never'.
  src/ir.ts(56,27): error TS2345: Argument of type 'any' is not assignable to parameter of type 'never'.
  src/translate.ts(281,34): error TS2345: Argument of type 'AnyValue' is not assignable to parameter of type 'Value<WithOp<...EdgesShape...>>'. Type 'AnyValue' is not assignable to type 'EdgesValue'. ... missing the following properties from type 'EdgesValue': own, edges, setEdge
  ```
  (the last line shortened). The first three: a cast in the `type` getter, and the functions of `Object.entries` over
  a `satisfies` table are a union that only accepts `never`; cast each to `(a: unknown) => unknown`. The last: with
  `BlockOf<WasmIR>`, `block.params.indexOf(v)` wants the precise value type; the translator uses `Block<any>`.
- First spec run, `node --conditions=ctk-source src/spec/main.ts v1 i32 block br br_if br_table loop if call fac
  local_get local_set local_tee`:
  ```
  call:273 assert_exhaustion: mutual-runaway threw SyntaxError: Invalid regular expression: /call stack/i: Maximum call stack size exceeded
  fac:89 assert_exhaustion: fac-rec threw SyntaxError: Invalid regular expression: /call stack/i: Maximum call stack size exceeded
  ```
  The JavaScript stack ran out before my depth limit (2000) did, and testing the RangeError's message with a regexp
  overflowed again. Now the message is tested with `includes`; if that overflows too, the new RangeError is a stack
  overflow as well and an outer `invoke` turns it into the trap. Other RangeErrors pass through as bugs.

### What I learned
- How deep the interpreter can go: `fac-rec` reaches 1536 frames at node's default stack and 8192 with
  `--stack-size=4000` (a bisection over the argument). So `limits.maxDepth` (now 100000) is never what stops it; the
  JS stack is, and `npm run spec` passes `--stack-size=4000`.

### What was tricky to build
- Braun et al. with block parameters. A phi's operands are here the arguments on each incoming edge, so the
  translator keeps a registry of incoming edges per block (terminator and edge index); adding an operand appends an
  argument with `setEdge`, and removing a trivial parameter removes argument j from every incoming edge, replaces
  the uses, erases the `arg`, and recurses into parameters that used it. While the operands of a parameter are being
  added, the parameter is in a set that stops a premature trivial check on it (otherwise it is removed while it still
  has edges to fill).
- `if` without `else` whose block has parameters: the false edge goes straight to the end block and carries the
  `if`'s parameters through.
- Multi-value: a call with several results is a value of type `tuple` with `proj` values for the parts; block
  results are parameters of the end block.

### What warrants a second pair of eyes
- `FuncTranslator.tryRemoveTrivial` and `addOperands` in `translate.ts`.
- `bigToF32` in `numeric.ts` (i64 to f32 rounded once, not through a double).

### What should be done in the future
- N/A

### Code review instructions
- `apps/wasm/src/translate.ts` top comment, then `instr()`; `apps/wasm/src/ir.ts` top comment.
- `npm run wasm -- ir <file.wasm>` shows the IR of any module.

### Technical details
- `fac-opt` from `fac.0.wasm`, as the CLI prints it, shows what a loop becomes: the header `loop3` has the two locals
  the loop changes as parameters, and the `br_if` back edge carries them:
  ```
  loop3:
    %4 = arg
    %5 = arg
    %6 = i64.mul %4, %5
    %7 = i64.const -1
    %8 = i64.add %5, %7
    %9 = i64.const 1
    %10 = i64.gt_s %8, %9
    br %10, loop3(%6, %8), next4()
  ```

## Step 4: All of v1 and of v2 without SIMD pass on the IR interpreter

The whole v1 suite passed on the first full run, which I did not trust, so I broke the semantics on purpose to see
the runner fail. In v2 one instruction had no translation (`ref.is_null`); after that both suites pass, also with
every module checked by `tk.std.verifySSA` and with `TK_CHECKS=1`.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Steps 3 and 4 of the order: all of v1, then the v2 scope; everything else reported by
name.
**Inferred user intent:** The exit criterion of phase 1.
**Commit (code):** 3941a30 — "CTK-006 apps/wasm: the spec runner (all of v1, v2 without SIMD pass), the CLI, README"

### What I did
- `npm run spec` (`node --conditions=ctk-source --stack-size=4000 src/spec/main.ts`) over v1, then v2.
- Mutation checks: with `i32.add` adding 1 when an operand is 7, and `f32.neg` going through a JS number, `i32` and
  `f32_bitwise` were run; then with `i32.add` wrong when `b === 1` and `select`'s operands swapped in the translator,
  `i32 select loop fac`. Both files were restored from copies in the scratchpad afterwards (they were not committed yet).
- The runner checks every translated module with `tk.std.verifySSA`; the whole suite again with `TK_CHECKS=1`.

### Why
- A runner that passes everything might be checking nothing.

### What worked
- v1: `v1: 18830 passed, 0 failed, 430 skipped (text-format modules and unsupported values), 0 refused with another
  message` in 2.1 s.
- The mutations were caught: `f32_bitwise:369 assert_return: neg(2143289344) = [2143289344], expected [4290772992]`
  (the NaN payload lost its sign flip through a number), and with the second set `v1: 563 passed, 77 failed`, e.g.
  `select:180 assert_return: select_i32(1, 2, 1) = [2], expected [1]`, `loop:311 assert_return: as-select-first() =
  [2], expected [1]`. (The first `i32.add` mutation, `a === 7`, was not hit by any `i32` case, so that run showed
  only the `f32_bitwise` failure.)
- After the fix below, v2: `v2: 27343 passed, 0 failed, 602 skipped (text-format modules and unsupported values), 1
  refused with another message`, `scripts out of scope (57): simd_address … simd_store8_lane`.
- With verifySSA, both suites in 5.0 s; with `TK_CHECKS=1` too, 16.3 s; same results.

### What didn't work
- First v2 run: 59 failures in five scripts, all from one gap:
  `ref_is_null:1 module: ref_is_null.0.wasm: translate: no translation for ref.is_null` (also `ref_func`,
  `table_get`, `table_grow`, `table_set`; the rest of each script then failed with `Error: no module (current)`). The
  op existed in the IR; the translator's switch had no case. Added.

### What I learned
- All 430 (v1) and 602 (v2) skips are text-format modules (`"module_type": "text"`, counted with `grep -o`): the
  `assert_malformed`/`assert_invalid` cases that only exist at the text level. No value was unsupported.
- The toolkit's `module.run` is fast enough as the reference interpreter: the heaviest script, `memory_grow`, takes
  0.75 s; I did not need a driver of my own.

### What was tricky to build
- N/A beyond Step 3.

### What warrants a second pair of eyes
- The runner's message policy (`messageMatches` in `src/spec/runner.ts`): v1 → v2 renames, the truncation class.

### What should be done in the future
- N/A

### Code review instructions
- `cd apps/wasm && npm run spec`; `npm run spec -- v2 bulk -v`.

### Technical details
- Per-script times, v2, the slowest: `memory_grow` 758 ms, `memory_copy` 420, `memory_fill` 411, `call_indirect` 233,
  `call` 188, `skip-stack-guard-page` 118; everything else under 35 ms.

## Step 5: Tests, the CLI, the README; the commits

I wrote the tests for `npm test`, the CLI and the README, registered the workspace in `package-lock.json`, and made
the three commits of phase 1. Each was checked on its own: the commit exported with `git archive` into the
scratchpad, the root `node_modules` linked in, `npm test` run there (4, then 16, then 58 tests passed, twice each).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Items 5 to 7 of the brief: a fast `npm test`, the CLI, a short README; commits.
**Inferred user intent:** Phase 1 finished in a state the backend agent can build on.
**Commit (code):** 7e9d8ef, 6cafcc1, 3941a30 (Steps 2 to 4)

### What I did
- `test/asm.ts` (writes small binaries: LEB128, sections, a module from types and code bytes),
  `test/decode.test.ts`, `test/numeric.test.ts`, `test/translate.test.ts`, `test/spec.test.ts` (20 v1 and 22 v2
  scripts, chosen for coverage and speed; any refusal with another message than the known `select:324` fails).
- `npm test` in the app: `tsc`, `node --test`, and `node --test` again with `TK_CHECKS=1`. From the root, `npm test`
  runs both workspaces: toolkit 32 + 32, wasm 58 + 58, about 5 s.
- `src/cli.ts`: `decode`, `validate [--v1]`, `ir [function]` (index, export name or IR name), `run <export> args…`.
- `apps/wasm/README.md`.
- `typedParams(b, block, types)` in `ir.ts`: block parameters with their types, for the translator and for later
  passes that add parameters.
- `npm install --offline` at the root: `package-lock.json` gets `apps/wasm` (19 lines).

### Why
- The backend agent will run `npm test` all the time; it has to stay fast (a few seconds for the app).

### What worked
- `npm test` from `apps/wasm`: 58 pass, 0 fail, twice; 1.3 s for one run, 3.0 s with the `TK_CHECKS=1` run. From the
  root: everything passes.

### What didn't work
- `npm run wasm -- ir fac.0.wasm fac-opt` failed with `TypeError: module has no function 'fac-opt'`: functions are
  named from the name section (`fac-rec-named`) or `f<index>`, not from exports. The CLI now also takes an export
  name.
- The ticket copy of the probe first resolved the app one directory too high:
  `url: 'file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/wasm/ttmp/apps/wasm/src/binary.ts'`
  (`ERR_MODULE_NOT_FOUND`); six `..` from `scripts/`, not five.

### What I learned
- The toolkit's IR `meta` is copied with `copyData` (plain data only), so the module metadata the translator stores
  (function names, types, imports) has to stay plain arrays and objects.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- Toolkit needs met in phase 1 without changing the toolkit (for the main agent to decide):
  - `tk.frag.edges`' `ret` returns only its first operand from `module.run`; Wasm functions return several. I
    extended `ret` with a `control` returning all operands (`IR.extend`). A multi-value `ret` in the fragment would
    be cleaner for every multi-result language.
  - `arg` has no attribute, so block parameter types live in a side table (`ARG_TYPE`, `follows: 'replace'`) and
    `typedParams()` must be used to make parameters. Typed parameters in the fragment would remove a way to get
    untyped values.
  - `tk.std.fold` knows one constant op with one attribute; Wasm has four (`i32.const`/`i64.const` with `value`,
    `f32.const`/`f64.const` with `bits`). Phase 3 needs fold over several constant ops or its own fold.
  - `BlockOf<IR>['params']` is typed so precisely that `indexOf(AnyValue)` does not type-check; the translator uses
    `Block<any>`.
  - Not needed in phase 1: the pending toolkit PRs #2 to #4 (matched value in rules, as-patterns, `b.origin`,
    `tk.choose({per:'fn'})`).
- Open in the front end: no text-format parser (the 430 + 602 text-format commands stay skipped); memories are
  capped at 16384 pages (1 GiB) in the interpreter, beyond which `memory.grow` returns -1, as the spec allows.

### Code review instructions
- `cd apps/wasm && npm test`; `npm run spec`; `npm run wasm -- ir <file> <export>`.

### Technical details
- N/A
