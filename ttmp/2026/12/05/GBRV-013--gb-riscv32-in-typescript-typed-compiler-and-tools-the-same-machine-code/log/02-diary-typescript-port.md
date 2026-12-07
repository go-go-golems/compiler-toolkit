---
Title: 'Diary: typescript port'
Ticket: GBRV-013
Status: active
Topics:
    - compiler
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The port of gb-riscv32's compiler, tests and tools to erasable TypeScript, layer by layer, each layer gated by npm run golden (1,728 regions), image-check, npm test, the generated files and the type check."
LastUpdated: 2026-12-05T21:45:47.402320862-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: typescript port

The port's subagent writes this diary (steps in chronological order). The main agent's diary is `01-diary.md`.

## Step 1: The brief, the baselines on unchanged main

I am the subagent that ports gb-riscv32's compiler, tests and tools (42 files, 8,886 lines of JavaScript) to
TypeScript in the worktree `~/code/wesen/go-go-golems/gb-riscv32-wt/typescript`, branch `gbrv-013/typescript`. The
rule that governs everything: the machine code may not change by a byte, and `tests/golden/` is never modified. Before
touching a file I ran every gate on the unchanged tree (`1a3b4b6`, `main` `1e32fdf` plus the ticket workspace) to have
the numbers the port must reproduce.

### Prompt Context
**User prompt (verbatim):** "have we published the typsescript version? Can we port gb-riscv32 to typescript to make
it more readable / robust?"
**User prompt (verbatim, about the subagents):** "make sure the subagents keep diaries as well."
**Assistant interpretation:** The main agent's brief to me: port `compiler/` (30 files), `tests/**` and `tools/*.mjs`
to erasable TypeScript that node runs directly, in layers (leaves first), `git mv` for every file, one commit per
layer with all gates green; real types for the core data; no behaviour change; readability refactors afterwards, each
gated by `npm run golden`; the toolkit's ten importers typed against 0.2.0's declarations once it is on npm.
**Inferred user intent:** A compiler that is easier to read and harder to break, provably the same compiler.
**Commit (code):** N/A (baselines only)

### What I did
- Read `AGENTS.md`, `README.md`, the ticket's `01-diary.md` Step 1, GBRV-012's diary Step 4 (how the compiler moved
  onto the toolkit), the toolkit's `tsconfig.json`, `package.json` and README, and `apps/wasm/src/ir.ts` in the
  `ctk-006/wasm` worktree (how a typed IR is defined: `tk.fragment(…).define<Ops<…>>`, `ValueOf`, `AnyValue`).
- Import graph of the 42 files (`grep -oE "from '[^']+'"`): `sm83/spec.js` imports `sem/core.js`, and
  `rv32/encode.js` imports `rv32/mclean.js` (which imports the toolkit), so the first layer is not closed under
  imports: during the port `tsconfig.json` has `allowJs` (with `checkJs` off), so a TypeScript file may import a file
  that is still JavaScript; it goes when the last file is ported.
- `npm install --save-exact -D typescript@7.0.2 @types/node@24.19.4` (the toolkit's versions). Both are older than
  the `min-release-age = 7` limit (7.0.2: 2026-07-08; 24.19.4: 2026-11-25), so no `--before` override was needed.
  `npx tsc --version` → `Version 7.0.2`.
- Benchmark check before the heavy runs: `ps -eo pid,args | grep -E 'bench/run.ts|bench-native|bench-wazero' | grep
  -v -E 'zsh -c|grep'` (plain `pgrep -f` also matches the shells of other agents whose command line contains the
  pattern). Nothing was timing.

### Why
- Baselines first: the brief asks for `make cpu-test` and the regenerated `interp_ops.inc` "the same as before the
  port", which needs a before.

### What worked
The baselines (unchanged tree, `1a3b4b6`):

| gate | result |
|---|---|
| `npm run golden` | `sml: records equal; 265 regions, 0 differ; 68.1 s`, `metroid2: … 521 regions, 0 differ; 72.8 s`, `sml2: … 942 regions, 0 differ; 77.2 s`; exit 0, 3:39.9 wall (the host was loaded: load average 12.8 on 8 cores; GBRV-012 measured 1:26) |
| `npm run image-check` | sml 265 regions, 1602 blocks, code 553016, image 806016 bytes, relocations `{"call":2853,"hi20":157,"lo12":157,"abs32":15914}`; metroid2 521, 2897, 831932, 1183772, `{"call":3715,"hi20":263,"lo12":263,"abs32":21440}`; sml2 942, 3888, 1337424, 1828668, `{"call":8588,"hi20":323,"lo12":323,"abs32":26512}`; each "placed at 4a000000, 4a123454, 40800000: 0 problems"; exit 0 |
| `npm test` | tests 7, pass 7, fail 0 |
| `node compiler/sm83/gen-interp.js` | `wrote …/runtime/gen/interp_ops.inc: 255 + 256 cases`; `git diff --exit-code runtime/gen` exit 0 |
| `make cpu-test` | `gen-vectors: 500 opcodes, 1462272 vectors, 61.5 MB …`; `check-meta: 500 opcodes, 397896 vectors: 0 opcodes with metadata mismatches (0 findings)`; both `cpu_vectors` builds `0 mismatching vectors in 0 opcodes`; `cpu-test: PASS` |

Extra fingerprints, to compare after each layer: `sha256sum build/cpu-vectors/vectors.bin` →
`de1f97c748d01f59f550df607ba68e5b03584e262bffa0622e6015a85915be29`; the three images written by image-check:
`sml.gbimg 41c6029a…20a4395ad`, `metroid2.gbimg 23567f35…cfb6ef56ed2`, `sml2.gbimg d639e9f6…f14ada08a`.

### What didn't work
- `find / -path '*/apps/wasm/src/ir.ts' …` to locate the wasm app ran past the 2-minute limit; stopped it.
  `git worktree list` in compiler-toolkit showed it in `compiler-toolkit-wt/wasm` (branch `ctk-006/wasm`).

### What I learned
- TypeScript 7.0.2 is the native compiler (`tsc` from the `typescript` package); the toolkit checks with it.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- Baseline outputs were kept in the session's scratchpad (`base/golden.txt`, `image.txt`, `test.txt`, `cpu.txt`).

## Step 2: Toolkit 0.2.0 from npm, gated on its own

While the first layer was half done (renames and types in `sm83/`, `sem/core`, uncommitted), the coordinator reported
that `@go-go-golems/compiler-toolkit@0.2.0` is on npm and asked for the switch to be gated on its own before any
typing against it. I set the layer aside (`git stash push -u`), switched the toolkit on the unchanged JavaScript, ran
the golden check, committed, and restored the layer. The golden check passed; but I ran it while another agent's
benchmark was timing, which the brief forbids (What didn't work).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Coordinator's message (summary of its four points):** 0.2.0 is published (dist-tag `latest`, integrity
`sha512-QFqdWIPnIZzSQjA+qC2++NQ/J7w4qhusWYkLxBkNz88dBfjtlMNb0rbyPqVxNJNmcVQjmB1nu8lebvt535Pq4Q==`, with provenance);
install it with the one-off `--before` override and never change `min-release-age`; check `npm run golden` on 0.2.0
before typing anything; and the user's decision on compiler-toolkit's `packages/rv32`, verbatim: "yes, gb-riscv32
could use that package once it's ready and published" (not part of this port: gb-riscv32 keeps its own encoder; the
diary is to say where the two would meet).
**Assistant interpretation:** A commit of its own that changes only the dependency, proven by the golden check.
**Inferred user intent:** If anything changes the machine code, know whether the toolkit or the port did it.
**Commit (code):** 3597466 — "GBRV-013: @go-go-golems/compiler-toolkit 0.2.0 (typed, with declarations; the same
JavaScript as 0.1.0)"

### What I did
- `git checkout package.json package-lock.json` (they held only the TypeScript devDependencies), then
  `git stash push -u -m "gbrv-013 layer 1 in progress"`.
- `npm view @go-go-golems/compiler-toolkit@0.2.0 version dist.integrity dist-tags --json`: version `0.2.0`, the
  integrity above, `"latest": "0.2.0"`.
- `npm install --save-exact @go-go-golems/compiler-toolkit@0.2.0` without the override, to see the guard work:
  `npm error code ETARGET` / `No matching version found for @go-go-golems/compiler-toolkit@0.2.0 with a date before
  11/28/2026, 10:05:30 PM.` Then `npm install --before="$(date -u +%Y-%m-%dT%H:%M:%SZ)" --save-exact
  @go-go-golems/compiler-toolkit@0.2.0`: `package-lock.json` has `0.2.0`, the published integrity;
  `node_modules/@go-go-golems/compiler-toolkit/dist/` has the `.d.ts` files. `npm config get min-release-age` → `7`
  (unchanged).
- `npm run golden` on the unchanged JavaScript with 0.2.0: `sml: records equal; 265 regions, 0 differ; 18.0 s`,
  `metroid2: … 521 regions, 0 differ; 25.5 s`, `sml2: … 942 regions, 0 differ; 56.0 s`; exit 0; 1:40 wall.
- Committed `package.json` and `package-lock.json` alone (3597466), `git stash pop`, and reinstalled the TypeScript
  devDependencies (`npm install --save-exact -D typescript@7.0.2 @types/node@24.19.4`).

### Why
- The stash kept the commit to the dependency alone and the check on code that had no TypeScript in it.

### What worked
- The golden check: 1,728 regions, 0 differ, on 0.2.0.

### What didn't work
- **I ran the golden check during another agent's timing run.** The command was `ps -eo … | grep -E
  'bench/run.ts|bench-native|bench-wazero' | grep -v …; … npm run golden …`: the check printed two timing processes
  (`node apps/wasm/bench/run.ts --no-build --engines native,native-novec,wazero-compiler …` and `bench-native …
  matmul.so 140 --runs 9 …`) and the command went on regardless, because the check printed instead of stopping. An
  earlier wait (`until ! ps … ; do sleep 5; done`) had ended in a gap between two engines of the same run. The golden
  check ran for 1:40 next to that run; its timings may be disturbed.
- Correction: `scripts/03-wait-quiet.sh` waits until there has been no timing for a while (20 s by default), and the
  coordinator's later rule is in it: the marker file `~/.cache/ctk-timing.active` counts as timing too. Every heavy
  command from here on runs as `scripts/03-wait-quiet.sh && …`, right before the command.
- `npm test` and `npm run image-check` on 0.2.0 alone never ran: I stopped their waiting job after more than ten
  minutes of timing, to go on with the layer. The layer-1 gates run them on 0.2.0 (Step 3).

### What I learned
- npm's `min-release-age` refuses a release younger than its limit with `ETARGET` ("No matching version found … with a
  date before …"), not with a message about age.

### What was tricky to build
- `git stash pop` restores staged renames as an added `.ts` plus an unstaged deletion of the `.js`; `git add -A` on
  the paths at commit time makes git see the rename again.

### What warrants a second pair of eyes
- Whether the other agent's benchmark numbers from about 22:06-22:08 should be rerun.

### What should be done in the future
- N/A

### Code review instructions
- `git show 3597466` (two files). Validate with `npm run golden`.

### Technical details
- Where gb-riscv32 and compiler-toolkit's `packages/rv32` would meet: gb-riscv32's encoder is `compiler/rv32/isa.ts`
  (RV32IM encodings, register numbers, the calling convention), `rvc.ts` (RV32C and GNU as's choice of a compressed
  form per printed line) and `encode.ts` (gas's branch relaxation, ld's call relaxation and alignment, relocations for
  code images). Its input is the machine function in the book's shape (`mclean.view`: blocks of `{ op, rd, rs1, rs2,
  imm, cc, target, sym, … }`), its output bytes plus relocations that `compiler/image.ts` writes into images. A switch
  would replace those three files behind `encode(tm, fns, opts)` and would have to reproduce gas's and ld's sizes
  exactly; `npm run golden` and `npm run image-check` are the gates for it.

## Step 3: Layer 1 — sm83/, sem/core, rv32/{isa,rvc,encode} in TypeScript

The first layer: the SM83 table and its interpreter generator, the SM83 specification and sem's core it is written in,
and the RV32 encoder (base ISA, RVC, the encoder with relaxation and relocations). Seven files, in two commits: the
renames alone (so that git follows each file), then the types. All gates are green, and the three code images equal the
baseline's in every field but the info string (it names the compiler and the toolkit, which changed).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The leaves of the import graph first; real types for SM83 instructions, sem's
expressions and statements, RV32 formats and registers; no change in behaviour.
**Inferred user intent:** see Step 1.
**Commit (code):** 231c70a — "GBRV-013 layer 1, renames: sm83/, sem/core, rv32/{isa,rvc,encode} to .ts (content
unchanged but the imports)"; 8fafe49 — "GBRV-013 layer 1, types: the SM83 table and specification, sem's core, the
RV32 encoder"

### What I did
- `git mv` of `compiler/sm83/{sm83,spec,gen-interp}.js`, `compiler/sem/core.js`, `compiler/rv32/{isa,rvc,encode}.js`
  to `.ts`; `scripts/01-retarget-imports.mjs` pointed every importer at the new names (it rewrites the specifiers that
  resolve to an old path). `tsconfig.json` (the toolkit's options plus `allowJs: true, checkJs: false` for the port,
  `include: compiler, tests, tools`), `npm run typecheck` (`tsc -p tsconfig.json`), `engines.node >=22.18` (type
  stripping without a flag), the Makefile's `interp_ops.inc`, `SPEC` and `$(CPU_VEC)` rules, and CI (node 24, a type
  check step after `npm ci`, `node compiler/sm83/gen-interp.ts`).
- Types:
  - `sm83.ts`: `Entry`, a discriminated union on `kind`: `cond` exactly on `jpcc|jrcc|callcc|retcc`, `target` exactly
    on `rst`; `Kind`, `Writes`, `Def`, `Reg8`, `Flag`, `Operands`, `Decoded`, `Read`. The tables `R8`, `RP`, `CC`, `ALU`
    are `as const`.
  - `sem/core.ts`: `Expr` (on `k`: const, loc, tmp, imm, op) and `Stmt` (on `s`: let, set, ifetch, load, store, tick,
    if) as discriminated unions; `MachineSpec`, `Machine`, `BusRegion`, `Template`, `Builder` (every method of the
    builder `b`), `EvalEnv`/`ExecEnv`, `Io`, `TimedPath`.
  - `isa.ts`: `Reg`, the op names by format (`RTypeOp`, `ITypeOp`, `ShiftIOp`, `LoadOp`, `StoreOp`, `BranchOp`,
    `PseudoOp`, `MOp`), `MInst` (the machine instruction in the book's shape), `Insn`, and `Fields = Required<Insn>`
    for code where the op says which fields are there. The format tables are typed by their ops; the lookups by op
    (`RTYPE[op]`, …) became type guards (`isRType(op)`, …) that make the same test the code made (`!!` where it tested
    truthiness, `!== undefined` where it tested that).
  - `rvc.ts`: `Piece = [n: 2 | 4, word]`; `encode.ts`: `Section`, `Item`, `Table`, `Reloc`, `EncodeOptions`, `Encoded`.
- `encodeModule` (encode.js), not exported and called nowhere, is gone (`noUnusedLocals` found it); the header now
  describes `encodeModules`.
- To commit the renames alone after the typing was done: copied the typed files aside, wrote `git show HEAD:<f>.js`
  under the `.ts` names, retargeted the imports, committed, then put the typed files back and committed again.

### Why
- Two commits: with the types in the same commit, git's rename detection lost `isa`, which the typing changed by more
  than half; a rename commit keeps `git log --follow` and blame working.

### What worked
Gates on 8fafe49 (run in a copy of the commit, `git archive 8fafe49`, so that work on layer 2 could go on;
`scripts/04-gates.sh`, the heavy gates each behind `scripts/03-wait-quiet.sh`):

| gate | result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | tests 7, pass 7, fail 0 |
| `node compiler/sm83/gen-interp.ts` | `wrote …/runtime/gen/interp_ops.inc: 255 + 256 cases`; `git diff --exit-code runtime/gen` exit 0 |
| `make cpu-test` | `gen-vectors: 500 opcodes, 1462272 vectors, 61.5 MB`; `check-meta: … 0 opcodes with metadata mismatches (0 findings)`; both `cpu_vectors` runs `0 mismatching vectors in 0 opcodes`; `cpu-test: PASS`; `vectors.bin` sha256 `de1f97c7…5915be29` (the baseline's) |
| `npm run golden` | `sml: records equal; 265 regions, 0 differ`, `metroid2: … 521 regions, 0 differ`, `sml2: … 942 regions, 0 differ`; exit 0 |
| `npm run image-check` | sml 265 regions, 1602 blocks, code 553016, image 806016 bytes; metroid2 521, 2897, 831932, 1183772; sml2 942, 3888, 1337424, 1828668; 0 problems each; exit 0 |
| images vs the baseline's (`scripts/05-image-diff.mjs`) | `sml.gbimg: same but the info`, `metroid2.gbimg: same but the info`, `sml2.gbimg: same but the info` |

### What didn't work
- The first heavy-gate run waited behind `~/.cache/ctk-timing.active` for over ten minutes; I stopped it and ran the
  gates on a copy of the commit instead, so layer 2 could start meanwhile.
- I overwrote `04-gates.sh` (to add the image comparison) while a run of the same script was waiting in the copy: `sh`
  reads a script as it goes, so that run could not be trusted. Stopped it (TaskStop) and ran it again from the start.
- In zsh, `PAIRS="a b c"; for p in $PAIRS` loops once over the whole string (`cp: cannot stat 'compiler/sm83/sm83
  compiler/sm83/spec …'`): zsh does not split unquoted parameters. Used an array (`PAIRS=(…)`) instead.
- TypeScript errors on the way, each fixed: `illegal()` in sm83 (TS2322: the draft object is not an `Entry`; `as
  Entry`), `type Rd = Reg, Rs = Reg, K = number;` (TS1005; one declaration each), `CA.sub` possibly undefined (`!`),
  `C.isC(mi.rs1)` with `rs1` optional (`!`: the op says it is there), `encodeModule` unused (TS6133).

### What I learned
- The images' sha256 cannot be the gate across this port: the image's info string carries `compilerId()`, a hash of
  the compiler's sources and the toolkit's version, so every commit changes it and with it the image CRC. The
  comparison that matters is every other field, the code bytes above all: `05-image-diff.mjs`.
- That hash read only `.js` and `.json` files (Step 4).

### What was tricky to build
- `Entry`: `cond` and `target` exist on some kinds only, and the table builder fills an entry in steps; a draft type
  for the steps and one cast where an entry is complete kept the union exact without changing the builder's code.
- The guards: `RTYPE[op]` was tested by truthiness in some places and against `undefined` in others; each guard keeps
  the test of the place it replaced (an entry `0` would tell them apart).

### What warrants a second pair of eyes
- `isa.ts`'s guards, against the lookups they replace (`git show 8fafe49 -- compiler/rv32/isa.ts compiler/rv32/rvc.ts`).

### What should be done in the future
- `runtime/gen/interp_ops.inc` says it was generated by `compiler/sm83/gen-interp.js from compiler/sm83/sm83.js`: a
  stale name now, kept because the generated file must stay byte-identical (the gen gate). Change both in one commit
  after the port, if wanted (the runtime's C comments also name `.js` files).

### Code review instructions
- `git show 231c70a --stat` (renames), `git show 8fafe49`. Validate: `npm run typecheck && npm test && npm run golden`.

### Technical details
- `encode.ts` still imports `mclean.js` (layer 3), through `allowJs`.
- Info strings: baseline `compiler=gb-riscv32 0.1.0 (compiler sha256 53e85d0f2a6a, toolkit 0.1.0)`, layer 1
  `(compiler sha256 66e648741e56, toolkit 0.2.0)`.

## Step 4: The compiler id ignored the TypeScript sources

`compilerId()` (compiler/image.js) names the compiler in each image's info by a sha256 of `compiler/`'s files, but it
took only `.js` and `.json`: each file the port renamed dropped out of the hash, and at the end it would have hashed
the layout JSON alone. A fix that changes no machine code, so it got its own commit with a test.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** The brief's rule for non-output fixes: its own commit, with a test.
**Inferred user intent:** An image says which compiler made it; that must stay true across the port.
**Commit (code):** a22e361 — "GBRV-013: the compiler id hashes the TypeScript sources too (it took only .js and .json)"

### What I did
- New test in `tests/image/image.test.mjs`: the files `compilerSources()` hashes are every file under `compiler/`.
  With only the export added (`compilerSources`, the same filter), it failed, listing the 19 `.ts` files (`node --test
  tests/image/image.test.mjs` → the deepEqual diff with `- '…/compiler/frontend/build.ts'`, …). With `.ts` in the
  filter: `tests 5, pass 5, fail 0`.

### Why
- Found while checking the images: the hash would have stopped telling compilers apart.

### What worked
- The test failed before and passes after; `compilerId()` → `gb-riscv32 0.1.0 (compiler sha256 a413c3a7392a, toolkit
  0.2.0)`.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- `git show a22e361`; `node --test tests/image/image.test.mjs`.

### Technical details
- N/A

## Step 5: Layer 2 — hir/, sem/specialize, frontend/ in TypeScript; what the types found

The second layer: the book's Host IR and its text form, the HIR as a toolkit IR, the twelve HIR passes and our
clean-ups, the specializer, and the frontend (discovery, regions, records, lowering, the region module, the builder).
Twelve files, 4,264 lines, about 870 type errors when renamed. Renames in one commit, types in the next; every gate
is green. The types found one place where the code does not do what it says (callsIn, below), kept as it is because
the golden tables were made with it.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Coordinator's message (toolkit 0.2.0, summary):** type the ten files that import the toolkit against its
declarations, and use the typed IR definitions where the HIR and MIR are defined (`tk.fragment(…).define<…>`).
**Assistant interpretation:** Real types for the HIR (both shapes), its ops and the frontend's data; no change in
behaviour; what the types expose is recorded, not fixed.
**Inferred user intent:** see Step 1.
**Commit (code):** b9c8919 — "GBRV-013 layer 2, renames: hir/, sem/specialize, frontend/ to .ts (content unchanged but
the imports)"; 9b22e0f — "GBRV-013 layer 2, types: the HIR (book and toolkit), its passes, the specializer, the
frontend"

### What I did
- `hir/ir.ts` (the book's IR): `Module`, `Func`, `Block`, `Inst` (a union on `op`: `const` has `k`, `load` has `w r s?
  off?`, …), `Term` (`jump`, `br`, `switch`, `ret`, `trap`), `Edge`, `Global`, `Op`, `BinaryOp`, `PureOp`, `Region`,
  `Width`, `OpInfo`; the FuncBuilder's prototype methods (`add`, …, `select`) typed through `PureMethods<V>` and
  interface merging; fields as `declare` (a plain field declaration would define the property at construction: node
  keeps `f;` when it strips types, which changes the object).
- `hir/hir.ts`: the ops as a typed fragment, `tk.fragment('hir-ops').define<HirOps>(ir => { …the loop… })`, and
  `HIR = tk.ir('hir').use(tk.frag.edges, hirOps)`: `use` installs the fragments in order, so edges' ops come first and
  then the book's, as when the loop ran after `use(tk.frag.edges)`. `HValue`, `HFn`, `HBlock`, `HModule`, `HBuilder`
  = `ValueOf<typeof HIR>`, …; `fromBook`/`toBook` typed between `BIR.Module` and `HModule`.
- `hir/passes.ts`, `cleanup.ts`: typed on values of any IR (`AnyValue`, `Block<any>`, `Fn<any>`, `Module<any>`, the
  toolkit's `Edge`), with `Summary`, `MemCtx`, `Into`, the dataflow states (`LoadState`, `StoreState`), `Field`,
  `Target`, `CleanupStats`, `CleanupOptions`. A `globalMap(m)` helper replaced four copies of `new
  Map(m.meta.globals.map((g) => [g.name, g]))`.
- `sem/specialize.ts`: `Residual` (a sem statement with its `origin`; an `if` may carry `check`), `RExpr` (with a
  `label`), `Specialized`, `Instr`, `Code`, `SpecializeOptions`; a statement list's outcome as a union (`cond`
  undefined on the plain one, so `if (last.cond)` narrows).
- frontend: `Key`, `Profile`, `Insn` (a decoded instruction with `bank` and `key`), `Block`, `Found` (discover);
  `BlockRecord`, `RegionRecord` (records); `GbLayout` (every field of `gb-layout-rv32.json`) and `Layout` (plus
  `split12`), `Residuals` (module); `Addr`, `LowerCtx` (sem); build.ts's `FuncBuilder` over the HIR's types,
  `ModuleBuilder`.

### Why
- The passes on `AnyValue`: the toolkit hands a pass its function as `Fn<any>`, and `tk.frag.edges` types `own` and
  `edges` as `Value<any>`, which is not assignable to the HIR's own value type (`AnyValue` lacks `own`, `edges`,
  `setEdge` as named members: TS2345 at every edge access). The toolkit's wasm app types its translator the same way
  (`type Value = AnyValue`). The HIR's own types are used where code builds HIR (build.ts, hir.ts).

### What worked
Gates on 9b22e0f (in a copy of the commit):

| gate | result |
|---|---|
| typecheck | exit 0 |
| npm test | tests 8, pass 8, fail 0 |
| gen | `wrote …/interp_ops.inc: 255 + 256 cases`; sha256 `413d4cd2…` in the copy and in the worktree, where `git diff --exit-code runtime/gen` is clean |
| cpu-test | `0 opcodes with metadata mismatches (0 findings)`; both runs `0 mismatching vectors in 0 opcodes`; `cpu-test: PASS`; vectors sha256 `de1f97c7…5915be29` |
| golden | `sml: records equal; 265 regions, 0 differ`, `metroid2: … 521 regions, 0 differ`, `sml2: … 942 regions, 0 differ`; exit 0 |
| image-check | sml 265 regions, 1602 blocks, code 553016, image 806016; metroid2 521, 2897, 831932, 1183772; sml2 942, 3888, 1337424, 1828668; 0 problems; exit 0 |
| images vs baseline | `sml.gbimg: same but the info`, `metroid2.gbimg: same but the info`, `sml2.gbimg: same but the info` |

### What didn't work
- The gate script's gate 3 ran `git diff` in the copy of the commit, which has no `.git`: `gen: exit 129`, `warning:
  Not a git repository. Use --no-index to compare two paths outside a working tree`, so the run ended `all: FAIL`
  with every other gate passing. Gate 3 now compares the file's sha256 before and after regeneration (it works in a
  copy too), and the image comparison's exit status is no longer lost in a pipe (`| head -1 || st=1` tested `head`).
- First attempt at the passes: typed with the HIR's `HValue`; 2345 errors at each `t.own`/`t.edges` (`Type 'AnyValue'
  is not assignable to type 'EdgesValue' … missing the following properties: own, edges, setEdge`). Switched to
  `AnyValue` (Why).
- `ir.op(name, spec)` with `spec: OpSpec`: TS2345 (`NoReservedAttrs<AttrDecl>`: an attribute map typed by string
  index cannot prove it avoids the reserved names). The spec is cast to `OpSpec<{}>` there (hir.ts, mir.ts).

### What I learned
- **A block's `values()` takes no kind; a function's does** (`Fn.values(kind)` filters, `Block.values()` returns all).
  `hir/passes.ts` callsIn read `b.values('call').map((v) => v.attrs.f)`: it lists the `f` attribute of every value of
  the function, so a `faddr`'s function counts as a call site (and as a call for inlining's recursion test), and
  `undefined` is counted for every other value. The book's callsIn lists calls only. Not fixed: fixing it may change
  inlining decisions, and the golden tables (the lab's output) were made with this behaviour. The code now reads
  `b.values()` (the same call at run time) under a NOTE that says this.
- A global's `keep` (devirt leaves such a table alone) is read but nothing sets it (nor does the text form carry it);
  typed as optional with a comment.
- promote assumes every call's callee is in the module (`S.get(f)!`): true here (the host functions are declared), a
  TypeError otherwise, as before.

### What was tricky to build
- Keeping run-time behaviour while typing the dynamic calls: `b.loc(…).id(x.v)[x.op](…)` calls a builder method by
  name on the object `id()` returns (`this.self`, possibly a proxy); the typed version indexes that same object, not
  `b`.
- The parser holds placeholders (`?name`, strings) where value numbers go until a function's end; typed as `ValueId`
  with one cast where a placeholder is made.

### What warrants a second pair of eyes
- `hir.ts` and `mir.ts` now define their ops inside a fragment's setup (layer 3a for mir); golden and image-check
  are equal, but a reader should confirm nothing else reads `ir.fragments`.
- The callsIn finding: whether to fix it after the port, with new golden tables (a change of the machine code).

### What should be done in the future
- Measure what fixing callsIn would change (a branch with the fix, `npm run golden`), and decide with the user.

### Code review instructions
- `git show b9c8919 --stat`, `git show 9b22e0f`. Start with `compiler/hir/ir.ts` (the types), then `hir.ts` (the
  fragment), then `passes.ts` (search `NOTE (GBRV-013`). Validate: `npm run typecheck && npm test && npm run golden`.

### Technical details
- Strictness, measured on the typed code at this point (`npx tsc -p tsconfig.json --<option>`):
  `noUncheckedIndexedAccess` 510 errors (130 in passes.ts, 78 in sem/core.ts, 63 in specialize.ts, 50 in text.ts);
  `noPropertyAccessFromIndexSignature` 233; `exactOptionalPropertyTypes` 7; `noImplicitReturns` 1. Decision: none of
  them. `noUncheckedIndexedAccess` would add about 500 `!`s on reads whose index the op or the regex fixes (`v.args[0]`,
  `mm[1]`, `R8[i]`), saying nothing the code does not; the residual statements really carry `origin: undefined`
  (exactOptionalPropertyTypes would have to say so); the one implicit return is the book's verify (`return where(…)`).

## Step 6: Layer 3 — the backend (rv32/), compile and image in TypeScript

The third layer: the MIR and everything that turns HIR into machine code (selection, allocation, clean-ups, layout,
frequencies, liveness), the backend driver, `compileRegion` and the image builder. Eleven files, about 2,900 lines.
I did it in three steps (3a: the leaves; 3b: mclean, backend, compile, image; 3c: select and regalloc), each a renames
commit and a types commit, because the 3b files call select and regalloc and those were the largest. Every compiler
file is TypeScript now; the gates are green on 3a and on the last commit of the layer. The types found one wrong type
from layer 1 (a jump table's id) and two names nothing read.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Type the backend with real types for RV32 instructions, registers and image layouts,
using the toolkit's typed IR definition for the MIR; no change in the machine code.
**Inferred user intent:** see Step 1.
**Commit (code):** a2f3ea0, 8fa2160 (3a: renames, types); cbe7f74, f0c9b08 (3b); 39cad1b — "GBRV-013: a jump table's id
is a string (`<fn>$jt<n>`), not a number (types only)"; c352b82, f7b0236 (3c); 3c112df (diary Step 5 and the gate
script fixes).

### What I did
- 3a: `machine.ts` (`UseDef`, `MBlock`), `mir.ts` (the ops as a typed fragment `define<MirOps>`, see below; `MValue`,
  `MFn`, `Field`), `liveness.ts` (`LiveBlock`, `Liveness`), `layout.ts` (`DataLayout`), `freq.ts` (`FBlock`, `FFunc`,
  `HirProfile`, `Frequencies`).
- 3b: `mclean.ts`: an instruction's fields read and written through `at`/`set`, typed by the book's `MInst`:
  `at<K extends Field>(v, k): MInst[K]`; `MView` (a machine function in the book's shape). `backend.ts`: `Clobbers`,
  `RaOptions`; `compile.ts`: `CompileOptions`; `image.ts`: `RelocKind`, `ImageReloc`, `BuildOptions`, `ImageStats`,
  the image tables' rows as labelled tuples.
- 3c: `select.ts`: `SelectOptions`, `SelFn` (what it keeps in `fn.meta.mf`), `SelBlock` (`fn.meta.blocks[label]`),
  `SymRef`, `Address`; its op tables typed by the ISA's unions (`BIN: Partial<Record<string, RTypeOp>>`, `LOADOP`,
  `CMP: [BranchOp, swap]`, …). `regalloc.ts`: `Interval`, `Range`, `Span`, `Loc`, `Save`, `AllocOptions`; the book's
  code otherwise unchanged.
- The MIR as a typed fragment: `tk.ir('mir').use(tk.fragment('machine-blocks').define<MirOps>((ir) => { ir.hasBlocks =
  true; for (const op of …) ir.op(op, …) }))`. Before, the ops were added by a loop after `use()`; now inside the
  fragment's setup, after `hasBlocks` is set, in the same order. `MirOps` gives every `MOp` zero arguments and each
  instruction field as an attribute of any type.
- hir/ir.ts `fold`: the third operand is optional (only `select` has one; select.ts calls `fold` with two).

### Why
- Three sub-steps instead of one: the renames commit of 3b (6f065e0 in the first try) left the typecheck red until
  every file was typed. I undid it (`git reset --mixed HEAD~1`, the five typed leaves kept aside) and committed the
  leaves first, so that each commit's typecheck is clean except a renames commit's.
- The MIR passes on `Fn<any>`/`AnyValue`, as the HIR passes (Step 5): the toolkit hands passes untyped functions.

### What worked
Gates on 8fa2160 (3a) and on f7b0236 (the end of the layer), each in a copy of the commit:

| gate | 8fa2160 | f7b0236 |
|---|---|---|
| typecheck | exit 0 | exit 0 |
| npm test | 8 pass, 0 fail | 8 pass, 0 fail |
| gen | `255 + 256 cases`, sha256 `413d4cd2…` (unchanged) | the same |
| cpu-test | `0 findings`; `0 mismatching vectors in 0 opcodes` twice; `cpu-test: PASS`; vectors `de1f97c7…` | the same |
| golden | sml 265, metroid2 521, sml2 942 regions; `0 differ` each; records equal | the same |
| image-check | the same counts as Step 5 (code 553016 / 831932 / 1337424 bytes); `0 problems` ×3 | the same |
| images vs baseline | `same but the info` ×3 | `same but the info` ×3 |

The 3b commit (f0c9b08) and the table-id commit had only the light gates (typecheck clean, npm test 8/8); the heavy
gates at f7b0236 cover them.

### What didn't work
- The first 3b attempt, noted above: `npx tsc` after the renames gave compile.ts 10, image.ts 67, backend.ts 21,
  freq.ts 33, layout.ts 6, liveness.ts 5, machine.ts 4, mclean.ts 46, mir.ts 2, regalloc.ts 112, select.ts 69 errors.
- mir.ts, `ir.op(op, { args: 0, attrs, … })` with `attrs = Object.fromEntries(…)`: `error TS2322: Type '{ [k: string]:
  string; }' is not assignable to type 'AttrDecl & NoReservedAttrs<AttrDecl>'`; cast to `OpSpec<{}>` as in hir.ts.
- backend.ts against the still-JavaScript select.js and regalloc.js: `error TS2353: Object literal may only specify
  known properties, and 'layout' does not exist in type '{ fuse?: boolean | undefined; }'` (TypeScript inferred the
  options from their defaults); two casts marked TEMP in 3b, gone in 3c.
- A careless edit: I added an edit block whose old text did not exist (`edit 8: old text found 0 times`); the edit
  script applies all or nothing, so the file was unchanged and I reran it without that block.

### What I learned
- **A jump table's id is a string** (`${f.name}$jt${n}`, select.ts), but layer 1 typed `Sym.table`, `MFunc.tables[].id`,
  encode's `Table.id` and `tableAt` as numbers: nothing checked it while select was JavaScript. Fixed in the types only
  (39cad1b).
- Two names nothing read, found by `noUnusedLocals`: regalloc's `import { inst as viewOf }` and `spanAt` (a Map built
  from the spans and never used). Removed; building a Map has no effect, so no output changes.
- Where this backend and the toolkit's `packages/rv32` would meet (the coordinator asked to note it; the port does not
  depend on it): `isa.ts` (the RV32 formats, `MOp`, registers, `fits12`/`split`) and `rvc.ts` (compressed forms) are the
  same ground as `packages/rv32`'s instruction tables and encoder; `encode.ts` adds the `as`/`ld`-exact relaxation and
  the image relocations, which are this project's. A switch would replace isa/rvc behind `MInst`, gated by golden.

### What was tricky to build
- Typing calls of builder methods by op name (`bld[m.op](attrs)`) without `any`: the builder is cast to
  `Record<MOp, (attrs) => unknown>` at the one place each file does this.
- select's `rd` is `null` for a value without a result, and its emit drops only `undefined`, so a null `rd` would be
  stored; the emit's type allows `rd: Reg | null` and no emit passes a null one (they are on ops with results).

### What warrants a second pair of eyes
- The few `!`s on values the code proves elsewhere: `hb.terminator!` (verify), `layout!` in select (a layout is
  passed whenever a module has globals), `ourEntry`'s and `SPEC.decode`'s results for legal opcodes.

### What should be done in the future
- N/A for this layer (see Step 5 for callsIn).

### Code review instructions
- `git log --oneline 9b22e0f..f7b0236`; read `compiler/rv32/mir.ts`, `mclean.ts` (at/set), then `select.ts` and
  `regalloc.ts` (`git show f7b0236 -- compiler/rv32/regalloc.ts`: types and `!`s only, plus the two names removed).
  Validate: `npm run typecheck && npm test && npm run golden && npm run image-check`.

### Technical details
- At f7b0236 the files still in JavaScript are the tests and tools (layer 4): tests/compiler/{compile.test,
  liveness.test,synthetic}, tests/cpu/{check-meta,gen-vectors}, tests/golden/check, tests/image/{check,image.test,lib},
  tools/{gb-layout,gbrv,golden-from-lab}.

## Step 7: Layer 4 — tests and tools in TypeScript; the JSON inputs checked; allowJs off

The last layer: the twelve test and tool files (945 lines), the npm scripts, the Makefile's cpu-test rules, and the
file names in the README and docs/. With it no JavaScript is left in compiler/, tests/ or tools/, so tsconfig's
port-time `allowJs`/`checkJs` went. The brief asks for `unknown` plus checks at the input boundaries; the JSON inputs
(games.json, a gb_t layout, the golden tables) are now read that way, by a new tools/inputs.ts and
compiler/frontend/module.ts `asGbLayout`, with a test. All gates are green on the layer's commit.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Port the tests and tools, update package.json, the Makefile, CI, README and docs file
names, remove the port-time options, and check the inputs at the boundaries.
**Inferred user intent:** see Step 1.
**Commit (code):** 0fe3be2 — "GBRV-013 layer 4, renames: tests/ and tools/ to .ts; package.json, the Makefile, README
and docs name the .ts files"; 2c43797 — "GBRV-013 layer 4, types: tests and tools; JSON inputs read as unknown and
checked; allowJs off"; c254dbd — "GBRV-013: comments name this repository's files by their .ts names (52 lines;
comments only)"

### What I did
- Renames (0fe3be2): `git mv` of tests/compiler/{compile.test,liveness.test,synthetic}, tests/cpu/{check-meta,
  gen-vectors}, tests/golden/check, tests/image/{check,image.test,lib}, tools/{gb-layout,gbrv,golden-from-lab} to .ts;
  imports retargeted; `npm test` = `node --test tests/compiler/*.test.ts tests/image/*.test.ts`, `golden`,
  `image-check`, `gbrv` run the .ts files; the Makefile's `$(CPU_VEC)` rule and `cpu-test` run
  tests/cpu/gen-vectors.ts and check-meta.ts. README.md and docs/ (architecture, image-format, provenance: this
  repository's column only) name the .ts files of every layer. CI needed no change (it runs the npm scripts, make, and
  already `node compiler/sm83/gen-interp.ts`).
- Types (2c43797): gen-vectors (`CpuState`, `Access`, `SpecResult`, `Setup`, `Options`, `Visit`; the Writer's fields
  `declare`d), check-meta (against sm83's `Entry` and `Def`), lib (`CheckOptions`, `ToolResult`), gbrv (`Opts`, the
  commands table), golden-from-lab (the lab's CommonJS modules typed as ours that they match: `LabRecords`,
  `LabDiscover`; `LabCompile`, `LabEncode` for the toolkit compiler and encoder).
- Inputs: tools/inputs.ts `readGames`, `readGbLayout`, `readGolden` parse to `unknown` and check the fields read;
  module.ts derives `GbLayout` from `GB_LAYOUT_FIELDS` and `asGbLayout` checks every field is a non-negative integer
  (others allowed, and the same object returned, so that `abiString` keeps the file's order).
  tests/compiler/inputs.test.ts: the files in git pass, a layout without `cyc` or with `sp: -2` and a games file
  without `rom` are refused with the file and field named.
- Comments (c254dbd, scripts/06-rename-mentions.mjs): 52 comment lines name this repository's files by .ts names (a
  file's own first line, and mentions with a directory part that resolve to a .ts file here).
- tsconfig: `allowJs`/`checkJs` removed.

### Why
- tools/inputs.ts rather than a check in each reader: games.json was read in three places and a layout in five;
  one checked reader each. A layout's other fields are allowed because runtime/gb_abi.h may list fields this
  compiler does not read; the ABI string (all fields) is what the loader compares.
- golden-from-lab.ts names itself (.ts) in the tables it would write; the tables in git keep "tools/golden-from-lab.mjs",
  the file that made them (tests/golden/ is never modified).

### What worked
Gates on 2c43797, in a copy of the commit:

| gate | result |
|---|---|
| typecheck | exit 0 |
| npm test | tests 11, pass 11, fail 0 (the 8 before and the three of inputs.test.ts) |
| gen | `255 + 256 cases`; sha256 `413d4cd2…` (unchanged) |
| cpu-test | `node tests/cpu/gen-vectors.ts build/cpu-vectors/vectors.bin`; `0 opcodes with metadata mismatches (0 findings)`; `0 mismatching vectors in 0 opcodes` twice; `cpu-test: PASS`; vectors `de1f97c7…5915be29` (as before the port) |
| golden | sml 265, metroid2 521, sml2 942 regions, `0 differ` each, records equal |
| image-check | code 553016 / 831932 / 1337424 bytes; image 806016 / 1183772 / 1828668 bytes; `0 problems` ×3 |
| images vs baseline | `same but the info` ×3 (19081, 25681, 35746 relocations) |

`node tools/gbrv.ts` prints its usage (exit 2); `node tools/gbrv.ts records sml`: `sml: ROM crc32 2c27ec70, 4 banks;
6 profiles; 1602 blocks in 265 regions, 6833 instructions`.

### What didn't work
- tests/image/image.test.ts: `readdirSync(dir, { recursive: true })` is typed `(string | NonSharedBuffer)[]`
  (`error TS2345: Argument of type 'string | NonSharedBuffer' is not assignable to parameter of type 'string'`); the
  call now passes `encoding: 'utf8'`, node's default, so the result is the same.
- check-meta.ts: the switch over `e.kind` names every kind, so in `default` `e` is `never` (`error TS2339: Property
  'kind' does not exist on type 'never'`); the message reads the kind through a cast.
- The first try of tools/gbrv.ts typed `kinds[r.kind]` where readImage gives `RelocKind | undefined` for an unknown
  kind number (`error TS2538: Type 'undefined' cannot be used as an index type`); kept as it was (an unknown kind
  counts under 'undefined') with a `!` and a comment.

### What I learned
- check-meta.ts imported `path` and never used it (noUnusedLocals); removed.
- Node ≥ 22.18 strips types without a flag, so `engines` (`>=22.18`) needed no change.

### What was tricky to build
- Typing the lab's CommonJS modules without `any` leaking: `createRequire` returns `any`, so each `req(…)` result is
  given a declared type at once (`const { recordsOf, crc32 }: LabRecords = req(…)`, with `LabRecords =
  Pick<typeof Records, 'recordsOf' | 'crc32'>`).

### What warrants a second pair of eyes
- tools/inputs.ts's checks: they check what the tests and tools read, not the whole files (e.g. a golden row's
  contents are compared as JSON by tests/golden/check.ts, not checked field by field).

### What should be done in the future
- N/A.

### Code review instructions
- `git show 0fe3be2 --stat` (renames, names in docs), `git show 2c43797`, start at tools/inputs.ts and
  compiler/frontend/module.ts `asGbLayout`; `node --test tests/compiler/inputs.test.ts`.

### Technical details
- No file in compiler/, tests/ or tools/ is JavaScript now: `git ls-files compiler tests tools | grep -E
  '\.(js|mjs|cjs)$'` prints nothing.

## Step 8: Two readability refactors, the docs, the final gates; what fixing callsIn would change

With the typed version golden-clean (Step 7), the brief allows readability refactors as separate, golden-gated
commits, few and clearly better. I made two: one reader of a game's inputs instead of three copies, and one way to
append an instruction to the MIR instead of two. The README and docs/architecture.md now say TypeScript. Then I
measured, in a scratch copy, what fixing the callsIn quirk of Step 5 would change.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Few readability refactors, each its own commit and golden-gated; then finish.
**Inferred user intent:** see Step 1.
**Commit (code):** 3989dab — "GBRV-013 refactor: one reader of a game's ROM and profiles (tools/inputs.ts readGame),
not three"; f95282e — "GBRV-013 refactor: one way to append a book-shaped instruction to the MIR (mir.ts emitInst)";
58aa819 — "GBRV-013: README and docs/architecture.md say TypeScript (node >= 22.18 runs it as it is)"

### What I did
- 3989dab: tests/golden/check.ts, tests/image/check.ts and tools/gbrv.ts each read games.json, the ROM and the merged
  training profiles in the same six lines; gbrv's copy, with its errors for an unknown game and for missing profiles,
  is now tools/inputs.ts `readGame(repo, game, { rom, profiles })`, used by all three.
- f95282e: select.ts `emit` and regalloc.ts `emitWith` both turned an instruction's fields into attributes and called
  the builder's method for its op, each with its own cast of the builder; mir.ts (which owns `FIELDS` and `attrOf`)
  has `emitInst(bld, m)` and both call it.
- 58aa819: README.md (the compiler is TypeScript that node ≥ 22.18 runs as it is; the requirements line) and
  docs/architecture.md's heading.

### Why
- Both refactors remove a copy of code that must stay the same in each place (the game inputs the checks compile; the
  field-to-attribute mapping), and with it a cast. I stopped at two: the other repetition left is the six-line block of
  toolkit aliases (`type HValue = AnyValue; type HFn = Fn<any>; …`) at the top of the pass files, which reads fine
  where it is.
- callsIn (Step 5): measuring before deciding. The brief says a bug that would change the output is recorded, not
  fixed; whether this one changes the output was not known.

### What worked
Gates on 58aa819 (both refactors and the docs; in a copy of the commit):

| gate | result |
|---|---|
| typecheck | exit 0 |
| npm test | tests 11, pass 11, fail 0 |
| gen | `255 + 256 cases`; sha256 `413d4cd2…` (unchanged) |
| cpu-test | `0 opcodes with metadata mismatches (0 findings)`; `0 mismatching vectors in 0 opcodes` twice; `cpu-test: PASS`; vectors `de1f97c7…5915be29` |
| golden | sml 265, metroid2 521, sml2 942 regions, `0 differ` each, records equal |
| image-check | the same counts as every layer; `0 problems` ×3 |
| images vs baseline | `same but the info` ×3 |

The refactor commits between 2c43797 and 58aa819 are covered by this run: at 3989dab the compiler differs from 2c43797
in comments only (c254dbd), and its tests/golden/check.ts is the one this run used.

callsIn fixed (`b.values().filter((v) => v.kind === 'call')`), in a scratch copy of 58aa819, `node
tests/golden/check.ts`: `sml: records equal; 265 regions, 0 differ`, `metroid2: … 521 regions, 0 differ`, `sml2: …
942 regions, 0 differ`; the synthetic program's test passes too. On these programs the quirk changes nothing.

### What didn't work
- My first wait for the final golden gate was `until [ -s …/golden.txt ] && ! pgrep -f 'tests/golden/check.ts'; do
  sleep 5; done`: `pgrep -f` matched the shell running the loop (its command line holds the pattern), so it never
  ended; stopped it (TaskStop) and read the gate run's own output instead.

### What I learned
- The callsIn quirk is latent: no region of the three games has a function whose address is taken by a function the
  inliner considers (a `faddr` of a function in a region is what the quirk would count). A program where `f` takes its
  own address (`%1 = faddr f`) and `main` calls `f` shows it: with the quirk `f` counts as recursive and is not
  inlined; fixed, it is.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- Whether to fix callsIn now: it would not change the machine code of the games or of the synthetic program, it would
  make the pass agree with the book's (which lists calls only), and it would no longer agree with the lab's compiler
  that made the golden tables (the lab's hir/tk/passes.js has the same `b.values('call')`). I left it, with the NOTE in
  passes.ts.

### What should be done in the future
- Decide callsIn (above); if fixed: its own commit, with a test on the `faddr f` program, golden-gated.
- runtime/gen/interp_ops.inc's header names gen-interp.js and sm83.js, and comments in runtime/ C name .js files; the
  port kept them because the generated file must stay byte-identical and the runtime is out of scope.
- Comments that name files without a directory (`select.js useDef`) still say .js: many of them name the lab's or the
  book's file, so they need a reader, not a script.
- The switch to the toolkit's `packages/rv32` once it is published (the user's decision, Step 2): see Step 6 for
  where the two meet.

### Code review instructions
- `git show 3989dab`, `git show f95282e`; `npm run golden && npm run image-check`.

### Technical details
- Files still in JavaScript: none in compiler/, tests/ or tools/. The ticket's own scripts (scripts/*.mjs) stay
  JavaScript, as ticket scripts.
- In the end: 44 TypeScript files (the 42 ported, tools/inputs.ts, tests/compiler/inputs.test.ts), 9926 lines;
  380 non-null assertions (108 in passes.ts, mostly `map.get(k)!` on maps filled just before), 7 `as unknown as`
  casts.
