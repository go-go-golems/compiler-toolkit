---
Title: 'Diary: phase 1, packages/mid'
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
Summary: "The phase 1 agent's diary for CTK-015: apps/wasm's IR, eval tables, SSA builder and target-independent passes moved into packages/mid (@go-go-golems/ctk-mid), with MidRuntime; the gates on uu and bling."
LastUpdated: 2026-12-06T19:00:52.883775712-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: phase 1, packages/mid

## Step 1: The brief, the design's phase 1, and the plan

The coordinator gave me phase 1 of CTK-015: move apps/wasm's IR and its target-independent passes into a new private
workspace package, `packages/mid` (`@go-go-golems/ctk-mid`), so that ctk-c (phase 3) and Typed (phase 6) can lower to
it later. The work is a move: no new ops, no `ptr`, no facts, no new passes, no renames beyond what the move needs,
behaviour unchanged, and the end state of the branch passes every gate (npm test in both modes, the spec suites on five
engines, c-testsuite, torture, the bench check, and the CTK-012 suite on bling). Intermediate commits may be broken, and
no shims or re-export stubs stay in apps/wasm.

I read the design document (§1.1, §2, §4.1–4.5, §7.1, §10), the ticket's index.md (the user's decision on question 2),
AGENTS.md, tools/uu/README.md and gates.expected, then mapped apps/wasm's import graph to see what the IR drags along.

### Prompt Context
**User prompt (verbatim):** (the coordinator's brief, quoted in its parts that set scope) "You are implementing **phase
1 of CTK-015** in the compiler-toolkit monorepo: move apps/wasm's IR and its target-independent passes into a new
private workspace package, `packages/mid`. Other front ends (ctk-c now, Typed later) will lower to this IR in later
phases." … "**Move into `packages/mid`** (`@go-go-golems/ctk-mid`, `private: true`). Use `git mv` where a file moves
whole, so history follows: `apps/wasm/src/ir.ts` (as mid's IR) and its eval tables `numeric.ts` and `simd.ts`; the SSA
builder, extracted from `translate.ts`. The Wasm decoding and translation stay in apps/wasm and use mid's builder;
`opt/{ranges, unroll, checks, clone, vectorize}` (and `opt/index.ts` as fits); `rv32/{inline, retdup}`; the bounds
legalization from `backend/legalize.ts`." … "a `MidRuntime` interface, which apps/wasm's `Instance` implements, wherever
mid's eval needs memory, tables or globals; apps/wasm imports mid by package name." … "**No new ops.** No `ptr`, no
facts, no new passes, no renames beyond what the move needs." … "The end-results rule (user, 2026-12-06): \"we care about
end results, not correctness or performance at each step. you can even break correctness temporarily if it makes easier
for you to refactor / cleanup / produce high quality simple composable code.\""
**Assistant interpretation:** A mechanical extraction of the `wasm` IR, its evals, the Braun SSA construction and the
listed passes into a new package, with an interface for the interpreter context; apps/wasm (and apps/c's import lines)
updated to import it by package name; gates green on the final tree.
**Inferred user intent:** Give the C and Typed front ends one SSA IR with an optimizer to lower into, without a long
rebase for everyone: move fast, keep behaviour, leave the code simpler.
**Commit (code):** N/A (reading)

### What I did
- `git log`, `git status` in `compiler-toolkit-wt/mid`: branch `ctk-015/mid` at f44b48d, clean.
- Read the design doc sections named in the brief, index.md, AGENTS.md, tools/uu/README.md, tools/uu/gates.expected.
- Listed every relative import in apps/wasm (src, test) and every importer of apps/wasm outside it (apps/c through
  `@go-go-golems/ctk-wasm`, tools/bench/kernels.ts through relative paths into backend/rv32 and native/).
- `docmgr doc add --ticket CTK-015 --doc-type log --title "Diary: phase 1, packages/mid"`; docmgr named the file
  `02-diary-phase-1-packages-mid.md`, which I renamed to the brief's `02-diary-phase1-packages-mid.md`.

### Why
The IR file is not self-contained: what it imports decides what else has to move.

### What worked
The import graph closes quickly. ir.ts imports opcodes.ts (LOADS, STORES, SIGS, SIMD, accessBytes, simdName, typeOf),
simd.ts, numeric.ts, module.ts (ValType) and runtime.ts (only the type `Instance`, as the evals' context). opcodes.ts
imports module.ts and simd.ts; module.ts imports simd.ts; simd.ts imports numeric.ts. So {ir, numeric, simd, opcodes,
module} is closed once `Instance` is replaced by `MidRuntime`. The passes to move import only those, the toolkit and each
other. No exported name collides across the moved files, so the package's index can `export *` from each.

### What didn't work
N/A

### What I learned
- The IR has a contract beyond its ops: functions carry `fn.meta.params/results/index/locals` and the module
  `meta.fnNames` (ir.ts reads `params` and `fnNames`; inline.ts reads `results` and `index`). `ModuleMeta` (translate.ts)
  types the module side, and the three selectors import it from translate.ts.
- `backend/x64/simd.ts`, `backend/a64/simd.ts`, `backend/*/ir.ts` and `rv32/ir.ts` share names with moving files; an
  import rewrite must resolve paths, not match names.
- apps/c imports LOADS, STORES, SIGS, BINARY, UNARY, TRAPPING, OPS, FC_OPS, Trap and the module types through
  `@go-go-golems/ctk-wasm`'s index, which re-exports them from files that move.

### What was tricky to build
N/A (plan only)

### What warrants a second pair of eyes
The decisions below, where the design is silent.

### What should be done in the future
N/A

### Code review instructions
N/A

### Technical details
Decisions where the design or the brief is silent (recorded here before the work, revisited in later steps if they
change):
- **opcodes.ts and module.ts move too, whole.** ir.ts needs opcodes.ts's instruction lists and signatures and
  module.ts's value types; splitting either is not mechanical. The design (§4.1) already makes the module description
  ("a WasmModule without its code section") part of mid, and phase 2's Wasm emitter needs the opcode tables (apps/c's
  encode.ts uses OPS/FC_OPS today). The decoder-only parts (CompileError, Instr, usesSimd) come along; they are small.
- **ModuleMeta moves from translate.ts to mid's ir.ts**, beside the code that reads `fnNames`: phase 3's C lowering has
  to fill the same module meta for the backends, without importing apps/wasm's translator.
- **Layout:** `packages/mid/src/{ir, numeric, simd, opcodes, module, runtime, ssa, legalize}.ts` and
  `src/opt/{ranges, unroll, checks, clone, vectorize, inline, retdup}.ts`; inline and retdup go to `opt/` because the
  design makes them target-independent passes "enabled per target" (§7.1). `src/runtime.ts` holds `MidRuntime`;
  `src/ssa.ts` the SSA builder; `src/index.ts` replaces `opt/index.ts` as the one barrel (`export *` from every file).
- **No identifier renames:** the IR stays `Wasm`/`WasmIR`/`WasmValue` and the toolkit IR keeps the name `wasm`; the brief
  forbids renames the move does not need. Renaming to `Mid` belongs with phase 2a's new ops.
- **The SSA builder keeps Braun's method names** (`writeVar`, `readVar`, `seal`) rather than the design's prose
  `def`/`use`, for the same reason.
- **Tests:** numeric.test.ts (it tests numeric.ts alone) moves to packages/mid; every other test needs the Wasm front
  end or a backend and stays in apps/wasm. A new small test drives the SSA builder without Wasm, since it is a new
  interface for front ends.
- **Commit plan:** first a commit of pure `git mv`s (broken, but renames at 100 % similarity, so `git log --follow`
  works), then the edits.

## Step 2: The move (a3b80b4) and the package (e81da55)

Two commits. The first is nothing but `git mv`: the IR and the four files it imports, the five passes of `opt/`, inline
and retdup into mid's `opt/`, the bounds legalization, `opt/index.ts` (which becomes the package index) and
numeric.test.ts. The tree does not build there, which the end-results rule allows, and every file keeps its history at
100 % similarity. The second commit makes it a package: `MidRuntime`, the SSA builder taken out of translate.ts,
`ModuleMeta` moved into ir.ts, and every importer pointed at `@go-go-golems/ctk-mid`.

The type checks of mid, apps/wasm, apps/c and tools/bench were clean on the first try after the edits, and the tests
passed: mid 9/9 in both modes, apps/wasm 257/257 in both modes (the six numeric tests left with numeric.test.ts).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Do the move, then make the package build with the interfaces the brief names.
**Inferred user intent:** see Step 1
**Commit (code):** a3b80b4 — "CTK-015 phase 1: move apps/wasm's IR, eval tables and target-independent passes into
packages/mid (renames only)"; e81da55 — "CTK-015 phase 1: packages/mid (@go-go-golems/ctk-mid) with MidRuntime and the
SSA builder; apps/wasm and apps/c import it"

### What I did
- `git mv` of 15 files (table in Technical details), committed alone as a3b80b4.
- `packages/mid/package.json` (`private: true`, exports `.` with the `ctk-source` condition, as apps/wasm),
  `tsconfig.json` (apps/wasm's settings), and `tsconfig.src.json` (src/ with `types: []`, as packages/rv32 has it:
  mid's sources need no host API, so a Node-only call there is a type error). `npm run check` runs both.
- `scripts/05-mid-imports.ts` (this ticket): resolves every relative import of every .ts file under apps/wasm, apps/c,
  tools/bench and packages/mid against the file's *old* place, and rewrites imports of moved files: to the relative
  path inside mid, or to `@go-go-golems/ctk-mid` outside it, merged into one value and one type import per file
  (namespace imports `* as S` stay their own statement); imports of names from `@go-go-golems/ctk-wasm` that now live
  in mid (apps/c) are split off to ctk-mid. Imports over 150 characters are wrapped one name per line. It reported
  what it could not do: ir.ts's import of apps/wasm's runtime.ts, the dynamic imports of rv32-legalize.test.ts, and
  `export … from` lines (only apps/wasm's index.ts needed a change).
- By hand:
  - `src/runtime.ts` (new): `MidRuntime` with `MidMemory`, `MidTable`, `MidGlobal`; ir.ts's 34 `ctx: Instance`
    annotations became `ctx: MidRuntime`; `class Instance implements MidRuntime` in apps/wasm's runtime.ts (an
    `implements` clause is erasable).
  - `src/ssa.ts` (new): `SsaBuilder` — the fields and methods of FuncTranslator that implemented Braun et al.
    (`defs`, `sealed`, `incomplete`, `incompleteSet`, `incoming`, `varParams`, `fwd`, `zero`, `nblocks`; `resolve`,
    `newBlock`, `edgesOut`, `writeVar`, `readVar`, `readVarRec`, `newVarParam`, `zeroOf`, `addOperands`,
    `tryRemoveTrivial`, `seal`), moved verbatim, with `locals` renamed `types` (the variable types, given to the
    constructor) and `entry` taken from `b.current` at construction; and `constOf`. FuncTranslator holds `ssa` and
    keeps the operand stack, control frames and `jump`; the "Locals" paragraph of its header moved to ssa.ts.
  - `ModuleMeta` from translate.ts to ir.ts; the three selectors and the two compile pipelines import it from mid.
    ir.ts's header now states the meta contract (`fn.meta.index/params/results/locals`, `module.meta: ModuleMeta`).
  - `src/index.ts`: `export *` from every file of the package, with a map of the files in its header. legalize.ts
    imports checks/unroll/vectorize directly (through the index it would be a cycle).
  - apps/wasm's index.ts no longer re-exports module.ts, opcodes.ts and numeric.ts (no shims); apps/c imports those
    names from ctk-mid, and its package.json and apps/wasm's depend on `@go-go-golems/ctk-mid` 0.1.0.
    `npm install --offline` linked the workspace; the lockfile gained exactly the package and the two dependencies.
  - Comments and docs that named the old paths (`backend/legalize.ts`, `rv32/inline.ts`, prepare.ts's pass list,
    apps/wasm's README file table), and a root README row for packages/mid.
  - CTK-015's spike script 01 imports `Wasm` and the module helpers from ctk-mid (it ran on a test module afterwards).
- `test/ssa.test.ts` (new): the builder without Wasm — a loop gets parameters for exactly the two variables it changes
  (the read-only one's parameter is trivial and goes when the header is sealed), unwritten variables of all six types
  are zeros in the entry block, a join of two values is a parameter and of one value none; each checked by
  `tk.std.verifySSA` and by running the function.

### Why
- Separate rename commit: `git log --follow` and blame keep working across the move.
- The script, not sed: `./simd.ts`, `./ir.ts` mean different files in different directories (backend/x64/simd.ts,
  backend/*/ir.ts, rv32/ir.ts), so only path resolution tells which imports moved.

### What worked
- `npx tsc -p tsconfig.json` in packages/mid, apps/wasm, apps/c, tools/bench: no errors; mid's src-only check too.
- `npm test` in packages/mid: 9 pass, 0 fail, in both modes.
- apps/wasm, laptop, `node --conditions=ctk-source --test --test-concurrency=4 test/*.test.ts` and the same with
  `TK_CHECKS=1`: 257 pass, 0 fail each.

### What didn't work
- My first rewrite of the inlining tests' titles produced `test('inlining (mid's opt/inline.ts): …` inside a
  single-quoted string; caught on review before running, changed to `(mid opt/inline.ts)`.

### What I learned
- No exported name collides across the 15 moved files, so `export *` is safe; a namespace import of simd.ts
  (`import * as S`) in the tests now imports the whole package as `S`, which works unchanged.

### What was tricky to build
- The builder's contract with a front end is implicit in translate.ts: every block must come from `newBlock` (it
  registers the block's incoming edges), and `edgesOut()` must follow every terminator with edges. ssa.ts's header
  writes it down, since phase 3 is the first front end that is not this translator.

### What warrants a second pair of eyes
- `MidRuntime`'s shape (Technical details): it is exactly what ir.ts's evals call, nothing more — no stack pointer yet,
  as the brief says no new ops; phase 2a adds what `frame.enter` needs.
- apps/c now imports the instruction tables and module types from ctk-mid; ctk-c's code is otherwise untouched.

### What should be done in the future
- Phase 2a may rename `Wasm`/`WasmIR`/`WasmValue` and the toolkit IR name `wasm` to mid when the mid-only ops land.

### Code review instructions
- `git show a3b80b4 --stat -M` (renames only), then `git show e81da55 -- packages/mid apps/wasm/src/translate.ts
  apps/wasm/src/runtime.ts`; the rest of e81da55 is import lines.
- Check: `npm test -w packages/mid`; in apps/wasm `npx tsc -p tsconfig.json` and the tests.

### Technical details
Old path → new path (all `git mv`):

| apps/wasm/… | packages/mid/… |
|---|---|
| src/ir.ts, numeric.ts, simd.ts, opcodes.ts, module.ts | src/ (same names) |
| src/opt/{checks,clone,ranges,unroll,vectorize}.ts | src/opt/ (same names) |
| src/rv32/inline.ts, src/rv32/retdup.ts | src/opt/inline.ts, src/opt/retdup.ts |
| src/backend/legalize.ts | src/legalize.ts |
| src/opt/index.ts | src/index.ts (rewritten as the package barrel) |
| test/numeric.test.ts | test/numeric.test.ts |

New: src/runtime.ts (`MidRuntime`), src/ssa.ts (`SsaBuilder`, `constOf`, from translate.ts), test/ssa.test.ts.

```ts
export interface MidRuntime {
  mem0(): MidMemory;                          // u8, dv, size, pages, grow, fill, copyWithin
  readonly strictBounds: boolean;
  readonly globals: readonly MidGlobal[];     // { value }
  readonly tables: readonly MidTable[];       // size, get, set, grow, fill
  readonly funcs: readonly unknown[];         // what ref.func gives
  call(func, args): unknown[];
  callIndirect(table, sig, i, args): unknown[];
  memoryInit(data, d, s, n); dataDrop(data); tableInit(table, elem, d, s, n); elemDrop(elem); tableCopy(dst, src, d, s, n);
}
export class SsaBuilder {
  constructor(b: AnyBuilder, types: readonly ValType[]);   // starts in b.current, the entry (sealed)
  newBlock(name, params?): Block;  edgesOut(): void;  seal(blk): void;
  writeVar(x, blk, v): void;  readVar(x, blk): Value;  resolve(v): Value;
}
```

## Step 3: The CTK-012 suite on bling does not fit this tree; an adapted one

I started the gates on uu (`tools/uu/sync.sh mid1 bash tools/uu/gates.sh`, running) and, in parallel, the AArch64 suite
on bling with CTK-012's `scripts/05-suite.sh`. That suite failed within a minute, for reasons outside this change: it
predates CTK-016's tooling, which this branch carries.

### Prompt Context
**User prompt (verbatim):** see Step 1 (the brief: "**AArch64:** the CTK-012 suite runs on bling with
`ttmp/2026/12/06/CTK-012--*/scripts/05-suite.sh OUTDIR`, from the worktree.")
**Assistant interpretation:** Run the AArch64 correctness suite once on the final tree.
**Inferred user intent:** The move touches what the a64 backend imports; prove the AArch64 path still works.
**Commit (code):** N/A

### What I did
- Checked bling for running jobs of the toolkit (none) and that `~/ctk-arm64/ct/node_modules` lacked the new workspace
  (it did: rsync excludes node_modules, so a new workspace needs `npm ci` there). Synced with CTK-012's `01-bling.sh
  true`, then `ssh manuel@bling.local 'cd ~/ctk-arm64/ct && taskset -c 0-3 npm ci …'`: "added 13 packages",
  `ctk-mid` linked.
- `ttmp/2026/12/06/CTK-012--*/scripts/05-suite.sh $SCRATCH/bling-suite` → exit 1:
  - npm-test: "ℹ pass 115 ℹ fail 136"; every failure is
    `Error: no spec test data in /home/manuel/ctk-arm64/_third_party/wasm-spectest-wazero-1.9.0/v2: run \`npm run
    spec:fetch -w apps/wasm\` (or set CTK_SPEC_DIR)` (a64.test.ts, checks.test.ts, …);
  - spec-plain, spec-checked: the same error for v1;
  - bench-build: `npm error Missing script: "bench:build"`;
  - checksums: "ok", vacuously (nothing was built).
- Wrote `scripts/06-a64-suite.sh` (this ticket): the same steps for this tree — sync, `npm ci`, `npm run spec:fetch`
  (the pinned download, sha256-checked, extracted into `~/ctk-arm64/_third_party`), npm test, `spec:a64` plain and
  `--checked` with 4 jobs, and `tools/bench/bench.ts check` (which builds for AArch64 on an arm64 host,
  `hostTarget()`), work directory `~/ctk-arm64/bench-mid1`. Everything through CTK-012's `01-bling.sh`, pinned to
  cores 0-3. Started it.

### Why
CTK-016 replaced the Go/wazero spec checkout by `npm run spec:fetch` and apps/wasm's bench build by tools/bench; the
CTK-012 script still calls the old ones. I left CTK-012's script alone (another ticket's) and wrote the equivalent here.

### What worked
- The diagnosis: the errors name the missing data and the removed script, not anything mid touches.
- `scripts/06-a64-suite.sh $SCRATCH/bling-suite2` on e81da55, exit 0:
  - npm-ci "added 13 packages"; spec-fetch "extracted into /home/manuel/ctk-arm64/_third_party/wasm-spectest-wazero-1.9.0";
  - npm test (apps/wasm, on AArch64): "ℹ pass 257 ℹ fail 0" in both modes;
  - spec-plain and spec-checked: "v1: 18830 passed, 0 failed, 430 skipped …, 1 refused with another message" and
    "v2: 52811 passed, 0 failed, 1112 skipped …, 2 refused with another message", "scripts failing: none";
  - bench-check: "check: 130 of 130 cells equal clang's results (13 workloads × 10 builds)".
  This tree is not the final one (Step 4 merges ctk-016/cleanup); the suite runs again on the final commit.

### What didn't work
The suite as given (above).

### What I learned
bling's copy keeps node_modules across syncs; any branch that adds a workspace needs `npm ci` there first.

### What was tricky to build
N/A

### What warrants a second pair of eyes
Whether `tools/bench/bench.ts check` on bling is the right stand-in for the old bench-build plus checksums.

### What should be done in the future
CTK-012's 05-suite.sh should be updated the same way (or replaced by 06-a64-suite.sh) once ctk-016/cleanup is on main.

### Code review instructions
`scripts/06-a64-suite.sh` against CTK-012's `scripts/05-suite.sh`.

### Technical details
N/A

## Step 4: ctk-016/cleanup merged (b7f501e)

The coordinator: "ctk-016/cleanup moved to b7f501e: PR #13's review fixes. … tools/uu/gates.sh now fails when a spec
runner exits non-zero, and when a requested stage's expected key has no result. … tools/bench/results.ts `combine`
refuses cells whose n, unit or checksum differ. Merge ctk-016/cleanup into ctk-015/mid before your final gate run, so
you gate with the fixed script." Merged as b636e3e, without conflicts: b7f501e touches tools/uu/gates.sh,
tools/bench/results.ts and its test, and CTK-016's diary, nothing in apps/ or packages/.

### Evidence and commits
- `git merge --no-edit ctk-016/cleanup` → b636e3e.
- The uu run started before the merge (`tools/uu/sync.sh mid1 bash tools/uu/gates.sh`, on e81da55 with the old
  gates.sh) was in its corpora stage then, with `test 1249 0` and all ten `spec/*` keys at their expected counts and 0
  failed; I let it finish as an early signal. The gate of record is the run on the final commit, with the fixed script.

### Noteworthy decisions or failures
None.

### Remaining requirements and next action
The final gates on uu and the AArch64 suite on bling, both on the final commit.

## Step 5: origin/main merged; the gates on the final tree

The coordinator: "PR #13 (ctk-016/cleanup at b7f501e) is merged. origin/main is now ce73582, which is that tree.
Before your final gate run, merge origin/main instead of ctk-016/cleanup; the result is the same tree. Your phase 1 PR
will target main." I merged origin/main (060b61f); `git diff --stat d11fd0c HEAD` is empty, so 060b61f has d11fd0c's
tree. Both gates passed on it: uu with the fixed gates.sh, and the AArch64 suite on bling.

### Evidence and commits
- `git merge origin/main` → 060b61f ("Merge origin/main into ctk-015/mid (ce73582 …)"); tree = d11fd0c's.
- uu, `tools/uu/sync.sh mid1 bash tools/uu/gates.sh` on 060b61f: "all gates passed", exit 0.
  `~/ctk-uu/gates/mid1/results.txt`:
  - `test 1249 0`;
  - `spec/{interp,native,native-checked,rv32,rv32-emu}/v1 18830 0` and `…/v2 52811 0` (all ten);
  - `c-testsuite/interp 216`, `c-testsuite/native 217`, `c-testsuite/rv32emu 217`;
  - `torture/interp 1455`, `torture/native 1455`, `torture/rv32emu 1455`;
  - bench: "check: 130 of 130 cells equal clang's results (13 workloads × 10 builds)".
  Stage times: npm test 19:23:54–19:27:40, spec –19:28:06, corpora –19:35:28, bench –19:37:02.
  The earlier run on e81da55 (old gates.sh) had the same counts, done 19:23:47.
- bling, `scripts/06-a64-suite.sh` on d11fd0c (same tree as 060b61f), exit 0: npm test 257/0 in both modes; spec
  a64 v1 18830/0 and v2 52811/0, plain and `--checked`, "scripts failing: none"; bench check 130 of 130.
- Laptop, the diagnostic `scripts/07-output-hashes.ts` on f44b48d (`git archive` into the scratchpad, node_modules
  linked) and on this tree, for apps/wasm's 26 test modules and 4 of WAMR's standalone modules (tsf, gcc_loops,
  brotli, HashSet): the IR text, x86-64 and AArch64 assembly (plain and checked) and the RV32 image. All 180 hashes
  (30 modules × 6) are equal (`diff` empty, "IDENTICAL"), none an error: the move changes no generated code, as
  expected of it; a diagnostic, not a gate.
- packages/toolkit is unchanged (`git diff f44b48d HEAD -- packages/toolkit` is empty), so test:dist and the QuickJS
  check were not needed.

### Noteworthy decisions or failures
- The first diagnostic run also took two csmith modules from `_fuzz/`; one failed every backend with `Set maximum
  size exceeded` and the next ran for minutes. I stopped it, and stopping it went wrong first: `for p in $(pgrep -u
  "$USER" -f 'node --conditions=ctk-source --stack-size=4000 mid/ttmp/2026/12/06/CTK-015'); do kill $p; done` matched
  its own shell, whose command line contains the pattern (the tool reported "Exit code 144"), the self-match the
  user's notes warn about. I then killed by PID (1606465, 1624019, 1624020, 1624022, found with `ps --ppid`); the
  chain had already started the second tree, because `(…) | tail -3 && …` takes tail's exit status. Reran without
  the csmith modules.
- No timing: nothing changed beyond moves and the extraction of the SSA builder, whose code is the same.

### Remaining requirements and next action
The report to the coordinator. No push, no PR (the coordinator's).
