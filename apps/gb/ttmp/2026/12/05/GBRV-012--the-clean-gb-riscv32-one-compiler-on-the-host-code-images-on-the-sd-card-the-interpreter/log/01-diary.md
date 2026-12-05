---
Title: Diary
Ticket: GBRV-012
Status: active
Topics:
    - gameboy
    - riscv
    - esp32-p4
    - compiler
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T15:15:39.726148461-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The diary of GBRV-012: the clean gb-riscv32, built from the lab (`wesen/2026-12-04--gb-riscv32`). Steps are in
chronological order. The plan is [design-doc/01](../design-doc/01-plan.md).

## Step 1: Scope, survey of the lab, plan and skeleton

The user decided on a fresh repository for "one clean version" of the lab's work, the toolkit as its own npm package
(CTK-001 in go-go-golems/compiler-toolkit, done and published), and then, answering my recommendation, that the
compiler is too slow to run on the P4. This step turns those decisions into a scope and a plan, from a survey of what
the lab actually contains, and creates this repository's skeleton.

### Prompt Context
**User prompt (verbatim):** "compiler is too slow for P4, Build it ,commit at appropriate intervals and keep a
detailed diary as you work (using the diary format from the skill)"

The conversation that led here, verbatim and in order:
- (three paragraphs)

  > merge, rebase.
  >
  > Now that we have done all this work and refactoring, we want to make this "professional", clean everything up and
  > keep like, one clean version of it all.
  >
  > What does that mean? What options do we have?

- "we could make a fresh repo, if you want."
- "Hold on, go-go-golems/riscv32. what other questions did you have? No need to migrate ttmp, new repo"
- "go-go-golems/gb-riscv32 sorry, and ake separate repo with npm package for toolkit and call it like
  go-go-golems/compiler-toolkit @go-go-golems/compiler-toolkit"
- "which do you recommend?" (answered: the toolkit compiler as the only compiler, the interpreter, compiling on the
  device; book code ported in, in the lab first; public; a lockfile for the npm 7-day rule)

**Assistant interpretation:** Build the clean product now, without the on-device compiler: the interpreter, the
toolkit compiler on the host, and its output on the P4 as code images loaded from the SD card. Commit at coherent
points, and keep this diary in the skill's investigation format.
**Inferred user intent:** A repository that holds one working version of the system, readable and checkable, instead
of the lab's four compiler generations and six engines; on-device compiling is not worth its cost.
**Commit (code):** see Step 2 (the skeleton is committed with the first content).

### What I did
- **Read the lab's state** (lab main at 714a976, PR #1 merged):
  - `firmware/main/app_main.c` header: engines `gcc`, `book`, `bookc`, `ours`, `oursc`, `p4`, plus the interpreter;
    `p4jit.c` (697 lines) is the only QuickJS user (`grep -ln "JS_\|quickjs" firmware/main/*` → `p4jit.c`).
  - Lab GBRV-006's design doc (§1-6): the encoder (phase 1) is done; the code image (§3.3), the loader (§3.4), SD
    storage (§3.5) and Stage 2 at machine level (phase 2) were never built. So `ours` is still assembled by GNU `as`
    and linked into the firmware, and the only engine that runs code from our own encoder is `p4`, compiled on the
    chip. §3.6 gives the on-chip compile time: "all of SML ... (65 minutes today)".
  - Lab GBRV-004 §13.2, µs per frame on the board, SML CPU only: gcc 188.3, oursc 190.2, ours 195.2; with PIE
    rendering 544.7 / 547.4 / 552.1. Interpreter only: 630.8 / 850.3 / 1075.0 (SML / Metroid II / SML2). A frame is
    16.7 ms, so even the interpreter runs 15x faster than real time.
  - `hir/p4/compile.js`: the pipeline the toolkit port (lab GBRV-011) reproduces byte for byte is Stage 1 (no chaining;
    post cleanups `thread,fold,bits,sink`).
  - `hir/p4/encode.js` header: the only references outside the code are calls to `gb_read_slow`/`gb_write_slow`
    (`auipc`+`jalr`, never relaxed when the runtime is more than 1 MiB away) and absolute addresses of jump tables
    (`lui %hi`/`%lo` and table words).
  - The files the toolkit compiler loads (`node -e "require('./hir/tk/compile.js'); require('./hir/tk/encode.js')"`
    over `require.cache`), and each kept module's own `require`s. Book files really needed once the `book` backend
    option and `blocksOf`'s home in `hir/p4/compile.js` are gone: `lib/hir/ir.js` 495, `text.js` 389,
    `rv32/isa.js` 180, `rv32/select.js` 537, `rv32/freq.js` 184, `flow.js` 171, `lib/sem/core.js` 303,
    `specialize.js` 248, `lib/sm83/spec.js` 263, and only the `O2` name list of `passes.js` (1,892). The vendored
    `irwb.js` (10,035) is required by `hir/tk/regalloc.js` alone.
  - The book's licence: `"license": "ISC"` in `imports/one-machine-many-targets/book/package.json`, no author field.
  - `tools/recompile-game.sh`: the host pipeline is training runs of `gbrv-host-profile` (seeded "monkey" input) →
    profiles → `discover` → `blocks` (max 48 instructions) → `groupsOf` (cap 32) → per region compile.
    `hir/p4/records.js` writes the same records the compiler takes (`[[bank, pc, n], ...]` per region).
  - `tools/board-lock.sh` keeps its lease in `$HOME/.cache/gbrv-board.lock`, shared with any repository.
  - `/dev/serial/by-id/` does not exist: the PicoCalc is not connected.
- **Wrote the plan,** design-doc/01: scope, kept and dropped parts with reasons, layout, a relocatable code image
  (a change from lab GBRV-006's fixed `link_base`), the checks for each part, eight phases, follow-ups.
- **Created the repository** `/home/manuel/code/wesen/go-go-golems/gb-riscv32`: `git init -b main`, `roms` as a link
  to the lab's `roms/` (ignored), `.gitignore`, `docmgr configure --root ttmp`, `docmgr init --seed-vocabulary`,
  ticket GBRV-012 with this diary and the plan, `AGENTS.md` (the lab's rules, adapted), `LICENSE` (MIT), `NOTICE`
  (the book's ISC terms).

### Why
- **No on-device compiling** removes QuickJS (81k lines) from the firmware and the whole Stage 3 machinery, and makes
  the image loader the only new firmware code.
- **The gcc engine goes too,** although it is 1-4% faster than `ours` on the board: it is a second compiler, needs a
  firmware build per set of games, and every engine already has 25x headroom.
- **A relocatable image** instead of GBRV-006's fixed `link_base`: `esp_mmu_map` chooses the alias address at run
  time, and three relocation kinds are enough (above), so nothing forces a fixed address.
- **Golden tables** of per-region CRCs make the lab's compiler unnecessary after the port, while it can still be run
  as an oracle (`GBRV_LAB`) when a CRC differs.

### What worked
- The survey answered every scoping question from the lab's own files; no design question is left for the user before
  building.

### What didn't work
- N/A

### What I learned
- The lab's "fastest engine" (`ours` with Stage 2) depends on GNU `as` text rewriting that our encoder does not do;
  the clean product starts at Stage 1 speed (3.7% slower than gcc on SML) and Stage 2 at machine level is the first
  follow-up.
- The interpreter alone is 15x faster than real time, so a game without an image is still fully playable: the
  loader's refusals are safe in practice, not only in principle.

### What was tricky to build
- N/A (planning step)

### What warrants a second pair of eyes
- Dropping the gcc engine and Stage 2's speed for now (plan §2, §8).
- The book's licence: ISC by its `package.json`, with no named author. NOTICE reproduces the ISC terms; the user
  should confirm that this is how the book is to be credited.

### What should be done in the future
- The phases of the plan, in order.

### Code review instructions
- Read design-doc/01, then this step's "What I did" for the evidence behind each scoping decision.

### Technical details
- Lab checkout used for reading: `/home/manuel/code/wesen/2026-12-04--gb-riscv32/.claude/worktrees/gbrv-011-toolkit`
  (branch `gbrv-011/toolkit-port`, at 714a976 = lab main).

## Step 2: Golden tables from the lab

Before any code moves, the lab's compiler records what it produces, so the port can be checked region by region
without the lab afterwards. `tools/golden-from-lab.mjs` runs the lab's toolkit compiler read-only (`GBRV_LAB`) on
the lab's own inputs and writes `tests/golden/<game>.json`: hashes of the inputs, and per region the size and CRC of
its machine code with and without compressed instructions. The totals equal the lab's GBRV-011 results to the byte.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 2: the reference the compiler port must reproduce.
**Inferred user intent:** A port that provably produces the lab's code.
**Commit (code):** see the commit that adds this step (hash in Step 3).

### What I did
- Read the lab's GBRV-011 `scripts/08-machine-code-check.js` for the inputs the machine code depends on:
  `build/layout-rv32.json` (the `gb_t` offsets, made by `hir/ours/gbt.js` with `riscv32-esp-elf-gcc`),
  `build/games/GAME/p4/regions.json` (records), the region's tag `GAME_p4`, the runtime addresses
  `syms = { gb_read_slow: 0x480946fa, gb_write_slow: 0x48094a00 }`.
- Checked that the inputs are current and reproducible:
  - `build/games/*/prof/` holds only `monkey1.txt`..`monkey6.txt` per game (host training runs, no board miss lists).
  - `build/layout-rv32.json` was written 12-04 21:31; the last change to `runtime/gb.h`/`gb_apu.h` is f4e35e2 at
    16:39, so the layout is current. (The `static_assert` failure of the lab's stale `ours-fw`, `region_blocks` 107720,
    is that directory's age, not the layout's: the current value is 107672.)
- Wrote `tools/golden-from-lab.mjs` (ES module; `createRequire` on the lab checkout). Per game: the profiles merged
  in file order, `recordsOf(rom, profile, 32)`, then for every region `compileRegionTk` and `encodeModuleTk` at
  `BASE = 0x4a000000`, norvc and rvc. Each region is encoded alone at the same base, unlike script 08 (which placed
  them one after another), so a change in one region cannot shift another's CRC.
- Ran it: `GBRV_LAB=<lab worktree> node tools/golden-from-lab.mjs`.

### Why
- Hashes of the profiles, the records and the layout are in each table, so a later difference can be traced to its
  input before suspecting the compiler.
- Only counts, sizes and CRCs are committed (AGENTS.md): the records themselves (bank, pc, length per block) stay
  under `build/`.

### What worked
- `sml: 265 regions, 1602 blocks; norvc 771340 bytes, rvc 553016 bytes; 17.9 s`
- `metroid2: 521 regions, 2897 blocks; norvc 1158652 bytes, rvc 831932 bytes; 22.4 s`
- `sml2: 942 regions, 3888 blocks; norvc 1887392 bytes, rvc 1337424 bytes; 48.8 s`
- These totals equal lab GBRV-011's (`build/gbrv011/20-machine-code-tk-backend.txt`: sml norvc 771,340, rvc 553,016;
  metroid2 1,158,652 / 831,932; sml2 1,887,392 / 1,337,424), so region sizes do not depend on the base.
- The records rebuilt from the profiles equal the lab's stored `regions.json` for all three games (sha256 of the
  `regions` arrays), and so do the ROM CRCs (sml `2c27ec70`).
- Files: `tests/golden/sml.json` 14,802 bytes, `metroid2.json` 27,299, `sml2.json` 47,776.

### What didn't work
- N/A

### What I learned
- The encoder refuses addresses within 256 KiB of 0 (`LOW = 0x40000` in `hir/p4/encode.js`), because `ld` would relax
  a `lui` there. An image therefore cannot be encoded at base 0; it is encoded at a nominal base and relocated
  (plan §4 is adjusted in Step 5's design).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `SYMS` are the lab's fixed addresses from script 08, not a real firmware's. They only make the `auipc`/`jalr`
  immediates deterministic; the image relocates those calls at load time.

### What should be done in the future
- The host emulator here must reproduce `profilesSha256` from its own training runs (phase 3), and the compiler
  `regionsSha256` and every row (phase 4).

### Code review instructions
- `tools/golden-from-lab.mjs`; rerun with a lab checkout to see the same files (they are deterministic).

### Technical details
- Row: `[blocks, insns, recordsCrc32, norvcBytes, norvcCrc32, rvcBytes, rvcCrc32]`; the lab revision used is in
  `made.lab` (714a976).

## Step 3: The runtime and the host emulator, equal to the lab's

The C runtime and the host emulator move first, because everything else is checked through them: the training runs
feed the compiler's discovery, and the host's hash lists are what the board must reproduce. They move unchanged
(`gb_t`'s layout is baked into compiled code, so `runtime/gb.h` must not change). The JavaScript they need (the
instruction table and the interpreter generator, the CPU test and its oracle, the book's SM83 spec and sem core)
becomes ES modules. Every check equals the lab: the CPU test passes, the 18 training profiles are byte-identical,
and 8,000-frame frame and sound hash lists are identical for all three games.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 3.
**Inferred user intent:** The emulator half of the product, proven identical to the lab's.
**Commit (code):** 4a646c4 — "GBRV-012 phase 3: the runtime and host emulator, identical to the lab's" (corrected in Step 5: Step 4 first quoted this message wrongly)

### What I did
- **Copied unchanged** from the lab (714a976): `runtime/*.c`, `runtime/*.h`, `runtime/gen/interp_ops.inc`,
  `host/main.c`, `tests/cpu/cpu_vectors.c`, `tools/board-lock.sh`.
- **Wrote `ttmp/.../scripts/01-cjs-to-esm.mjs`**, a converter for the CommonJS forms the lab uses (built-in requires,
  `require` of a path into a namespace or named imports, `module.exports = {…}`, `require.main === module`,
  `__dirname`); anything else is printed as `TODO` with exit 1, so no file is converted silently wrong.
- **Converted:** `recomp/sm83.js` → `compiler/sm83/sm83.js`, `recomp/gen-interp.js` → `compiler/sm83/gen-interp.js`,
  the book's `lib/sm83/spec.js` → `compiler/sm83/spec.js`, `lib/sem/core.js` → `compiler/sem/core.js`,
  `lib/sem/specialize.js` → `compiler/sem/specialize.js`, `tests/cpu/gen-vectors.js`, `tests/cpu/check-meta.js`.
- **Fixed by hand** what the converter flagged:
  - `gen-interp.js`: one-line `require` of two built-ins; its output path (one directory deeper now); the generated
    file's first line names the new paths.
  - `specialize.js`: the book loads `../sm83/spec.js` lazily (`const P = () => spec || (spec = require(…))`), to avoid
    a load cycle; there is none (spec imports only `sem/core.js`), so it is a static import.
  - `gen-vectors.js`: its three `require(path.join(BOOK, …))` become imports of `compiler/`.
- **Added:** `package.json` (private, ES modules, node >= 22), `Makefile` (the lab's, without `host-game`; `gen`
  regenerates the interpreter's cases), `games.json` (each game's ROM file name and start keys, from the lab's
  `tools/recompile-game.sh`), `tools/train.sh` (the training runs of that script's step 1).

### Why
- The lab's `host-game` target and the compiled-program registry belonged to the gcc engine. `host/main.c` declares
  `gbrv_programs` weak, so without a registry it runs the interpreter alone; it stays unchanged for now, and its
  lockstep and misses options become dead code to remove in the clean-up (Step 4's list).
- `games.json` is the one table of games for shell tools and the compiler.

### What worked
- `node compiler/sm83/gen-interp.js` → `255 + 256 cases`; against the lab's `runtime/gen/interp_ops.inc` only line 1
  differs (the paths in the "Generated by" comment).
- `make -s host`: exit 0, 0 warnings.
- `make cpu-test`: `check-meta: 500 opcodes, 397896 vectors: 0 opcodes with metadata mismatches (0 findings)`;
  `cpu_vectors [test-bus (logged RD/WR)]: 500 opcodes, 1462272 vectors (93978 data accesses), 0 mismatching vectors
  in 0 opcodes`; the same for `[flat (production RD/WR)]`; `cpu-test: PASS`.
- `tools/train.sh` for the three games: 13.3 s in all; every `build/games/GAME/prof/monkeyN.txt` is byte-identical to
  the lab's (`cmp`), and the sha256 over them equals the golden tables' `profilesSha256` for all three games.
- Hash lists: the lab's host built from the lab's sources into the scratchpad
  (`make -C <lab> B=<scratch>/labbuild <scratch>/labbuild/host/gbrv-host`) and this one, each running every game for
  8,000 frames with `--monkey 77:500 --hash-every 1 --sound-hash`: frame hash, cycle count and sound hash lines are
  identical (16,000 lines per game).

### What didn't work
- N/A

### What I learned
- The host emulator's output does not depend on where its sources live or on the generated file's comment: the
  profiles, the frame hashes and the sound hashes are all identical.

### What was tricky to build
- Keeping the lab's build directory untouched: the lab worktree's `build/` is a link to the lab's main checkout, so
  the lab's host was built with `B=<scratch>`.

### What warrants a second pair of eyes
- `compiler/sem/specialize.js`'s static import replacing the book's lazy one (no cycle exists; checked by loading it).

### What should be done in the future
- Clean-up list for the runtime and host, each to be checked by these same hash lists: `host/main.c`'s `--lockstep`,
  `--misses`, `--no-blocks` and the program registry; the renderer variants (`ref`, `span`, `packed`, `words`, `pie`)
  down to what the firmware uses; `GBRV_BOOK_VECTOR_MODEL`; the sound unit's experiment knobs (`APU_STAGE`,
  `GB_APU_REBASE`, `GB_APU_COUNT`).

### Code review instructions
- `make host cpu-test`; `tools/train.sh sml`; compare with a lab checkout as above.

### Technical details
- Training: `gbrv-host-profile ROM --frames 20000 --keys START --monkey SEED:500 --hash-every 0 --profile FILE`,
  seeds 1-6, START from `games.json`.

## Step 4: The compiler on the published toolkit, equal to the lab's on all 1,728 regions

The compiler moves into `compiler/` as ES modules on `@go-go-golems/compiler-toolkit` 0.1.0 from npm. The book code it
loaded from the lab's `imports/` becomes files of this repository (with a "From:" line and NOTICE), and the vendored
graph library (irwb, 10,035 lines) is gone: liveness runs on the toolkit's dataflow solver, the loop and dominator
queries on the toolkit's. The two backends of the lab become one (the toolkit backend; the book backend and the
conversions that compared the two are dropped). The golden check, written here as `tests/golden/check.mjs`,
recomputes every game's records from this repository's own training profiles and compiles and encodes every region:
all 1,728 regions of the three games are byte-identical to the lab's, with and without compressed instructions.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 4.
**Inferred user intent:** One compiler, on the published toolkit, provably the lab's.
**Commit (code):** d218d47 — "GBRV-012 phase 4: the compiler on the published toolkit, equal to the lab's on all 1,728 regions"

### What I did
- **Toolkit from npm:** `npm install --before="$(date -u +%Y-%m-%dT%H:%M:%SZ)" --save-exact
  @go-go-golems/compiler-toolkit@0.1.0`. The user's `min-release-age = 7` stays as it is; the one-off `--before`
  lets the install through and `package-lock.json` pins the version
  (`sha512-X5idgF1e5jGuHLBRhxWqCEC7QWvmcIDvUebfuPNLBNQIczgz84Kuo5Z19EOOG+88Jt7u6O/+bbIRSMv90gv+2A==`).
  `diff -r node_modules/@go-go-golems/compiler-toolkit/src <lab>/imports/irwb-toolkit/src`: no difference.
- **Converted** with `scripts/01-cjs-to-esm.mjs` (path maps per file), into this layout:

  | here | from the lab |
  | --- | --- |
  | `compiler/frontend/discover.js`, `regions.js` | `recomp/discover.js`, `recomp/regions.js` |
  | `compiler/frontend/records.js` | `hir/p4/records.js` without its CLI, plus `blocksOf` from `hir/p4/compile.js` |
  | `compiler/frontend/module.js`, `sem.js`, `build.js` | `hir/ours/module.js`, `hir/ours/sem.js`, `hir/tk/build.js` |
  | `compiler/hir/ir.js`, `text.js` | the book's `lib/hir/ir.js`, `lib/hir/text.js` |
  | `compiler/hir/hir.js`, `passes.js`, `cleanup.js` | `hir/tk/hir.js`, `passes.js` (+ the book's O2 list), `cleanup.js` |
  | `compiler/rv32/isa.js`, `freq.js` | the book's `lib/hir/rv32/isa.js`, `freq.js` |
  | `compiler/rv32/machine.js` (new) | `V0`, `useDef`, `succOf` from the book's `lib/hir/rv32/select.js` |
  | `compiler/rv32/liveness.js` (new) | the book's `lib/hir/flow.js` `liveness`, on the toolkit's solver |
  | `compiler/rv32/layout.js` (new) | `layout` from `hir/asm.js` |
  | `compiler/rv32/mir.js`, `select.js`, `regalloc.js`, `mclean.js`, `backend.js` | `hir/tk/` of the same names |
  | `compiler/rv32/encode.js`, `rvc.js` | `hir/p4/encode.js` + `hir/tk/encode.js`, `hir/p4/rvc.js` |
  | `compiler/compile.js` | `hir/tk/compile.js`, the toolkit backend only |

- **Fixed by hand** the 21 `require(path.join(…))` lines the converter flagged (all became plain imports of files in
  `compiler/`), and the two multi-line `module.exports` of `ir.js` and `isa.js`.
- **Replaced irwb** (the vendored library the book's code used):
  - `ir.js verify`: `I.dominators` + `I.dominates(idom, a, b)` → `tk.std.dominators(g).dominates`.
  - `freq.js`: `naturalLoops` → `tk.std.loops(g).all`; `dominators`/`dominates` and `depthFirst(g).rpo` → the
    toolkit's.
  - `regalloc.js`: `naturalLoops` → `tk.std.loops(g).all` (it only counts each block's loop depth).
  - `liveness.js`: the book solved liveness with irwb's `solve` and `setLattice`, joining blocks that no path reaches to
    the entry by edges that carry nothing (an `edge` hook). The toolkit's `dataflow` has no edge hook and visits only
    what the entry reaches, so the graph gets a root before the entry and before every unreachable block, whose
    transfer is the empty set.
- **Dropped:** the book backend path of `compile.js` (`backend: 'book'`, `toBook` into `allocateModule`), the
  `encodeModuleTk` wrapper file (merged into `encode.js` as `encode`, `encodeAll`, `codeSize`), `canon` in `hir.js`,
  `fromMachine`/`addMachine`/`toMachine`/`canonMf` in `mir.js` (they compared the two backends in the lab).
  `toBook` stays: with `text.js print` it is how to look at a region's HIR.
- **Headers:** each moved file's first line names its new path, and a second line says where it comes from (the lab
  file and ticket, or the book file and NOTICE). The rest of the old comments still name lab paths in places.
- **`tests/golden/check.mjs`** (`npm run golden [GAMES] [all|a-b|k,…]`): checks the ROM's CRC against the table,
  merges `build/games/GAME/prof/*.txt` in sorted order, runs `recordsOf` (cap from the table) and compares the sha256 of
  the records with the table's `regionsSha256`, then per region compiles (`compileRegion`, L from the table, tag
  `GAME_p4`), encodes norvc and rvc at the table's base and symbols, and compares the row.
- **`tests/compiler/`**: `synthetic.mjs` (a 32 KB program written for the tests: a counted loop, a store, a call),
  `compile.test.mjs` (its records and its machine code pinned), `liveness.test.mjs` (a loop and an unreachable block).
  `scripts/02-synthetic-from-lab.cjs` compiles the same program with the lab's compiler.

### Why
- The toolkit's solver instead of an exact port of irwb's `solve`: liveness is the least fixed point of a monotone
  problem, so it does not depend on the order a solver visits blocks in. Only the sets matter, and the allocator sorts
  the intervals it builds from them (`[...iv.values()].sort((a, b) => a.s - b.s || a.r - b.r)`), so the order of a
  set's members does not reach the machine code either. The golden check was the test of that reasoning; an exact port
  was the fallback.
- `tk.std.loops(g).all` is sorted innermost first where irwb's list was in discovery order. The allocator only counts
  each block's loop depth. `freq.js` takes, for each block, the smallest loop body around it (`cur.size > body.size`)
  and counts the loops each header heads. Both libraries make one loop per header (back edges grouped by header), and
  two natural loops with different headers are either disjoint or one strictly contains the other, so the loops around
  a block all differ in size: the smallest is unique and neither result depends on the list's order.
- Pinned machine code for a synthetic program: CI has no ROMs, and the compiler's exactness is the property most
  likely to break silently.

### What worked
- `node tests/golden/check.mjs` (all three games, every region):
  `sml: records equal; 265 regions, 0 differ; 19.8 s`, `metroid2: records equal; 521 regions, 0 differ; 26.8 s`,
  `sml2: records equal; 942 regions, 0 differ; 38.8 s`; exit 0; 1:26 wall.
- `npm test`: 3 pass, 0 fail.
- The lab's compiler on the synthetic program (`scripts/02-synthetic-from-lab.cjs`) prints byte-for-byte what
  `node tests/compiler/synthetic.mjs` prints (`cmp`): rows `[21,269,3880,"13ca4e8b",3136,"1b4acdfa"]` and
  `[1,1,60,"30069845",52,"91f30873"]`.
- `node compiler/sm83/gen-interp.js` after the header edits: `runtime/gen/interp_ops.inc` unchanged.

### What didn't work
- N/A (the converter's 21 `TODO` lines are its intended output for path-built requires, not failures).

### What I learned
- The toolkit's graph algorithms are exact replacements for the book's vendored ones in this compiler: no region of
  the three games changes by a byte.
- Discovery with an empty profile still finds code (the entry and the restart vectors, which zero-filled ROM space
  makes runs of NOPs), so a synthetic ROM is enough to run the whole pipeline.

### What was tricky to build
- Liveness without an edge hook: the root node is not one of the blocks (index `blocks.length`), its successors are
  the entry and the unreachable blocks, and its own transfer returns the empty set; the result arrays leave it out.

### What warrants a second pair of eyes
- `compiler/rv32/liveness.js`: the root construction, and `max: 100_000 + 256 * blocks.length` (irwb's limit was by
  iterations too; the toolkit throws `TkError` past it).
- The "order does not matter" argument for `loops().all` in `freq.js` (Why, second point); the golden check agrees on
  1,728 regions.

### What should be done in the future
- Comments that still name lab paths (`hir/ours/…`, `hir/tk/…`, `GBRV-0xx` phases): rewrite in the docs phase.
- Exports nothing in the repository uses (for example `blockFunction`, `residualOf`, the `*Fn` variants in
  `mclean.js`): keep as API or remove, decided with the docs.

### Code review instructions
- Start with `compiler/compile.js` (the pipeline in 25 lines), then `compiler/rv32/liveness.js` and the irwb
  replacements (`git grep -n "tk.std" compiler/`).
- Validate: `tools/train.sh sml && tools/train.sh metroid2 && tools/train.sh sml2` (needs the ROMs in `roms/`), then
  `npm run golden` and `npm test`.

### Technical details
- Golden encoding: base `0x4a000000`, `gb_read_slow 0x480946fa`, `gb_write_slow 0x48094a00` (from the tables).
- A row is `[blocks, instructions, crc32(JSON of the records), norvc bytes, norvc crc32, rvc bytes, rvc crc32]`.

## Step 5: Code images: the format, the writer, the C loader and its host check

A game's compiled regions now become one relocatable file, a code image, that the firmware can load at whatever
address its code cache has. The encoder lists every place whose bits depend on the address, the writer stores those
bits as zeros, and the loader's portable half (`runtime/gb_image.c`) checks the file and fills them in. The image
carries the `gb_t` layout it was compiled for as a string; the runtime formats its own from the same list in
`runtime/gb_abi.h`, so a firmware whose `gb_t` differs refuses the image and names the field. The host check passes on
all three games: each image, placed by the C loader at three bases, is every region encoded directly at its address.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 5.
**Inferred user intent:** Compiled code reaches the board as a file on the SD card, checked before it runs.
**Commit (code):** 4187d72 — "GBRV-012 phase 5: code images — format, writer, C loader, host check on all three games"

### What I did
- **`runtime/gb_abi.h`:** one X-macro list of what compiled code bakes in: the 29 `gb_t` offsets, pointer size,
  `GB_RESYNC_ALL`, the lookup cache's size and entry shape, `gb_block_ent`'s offsets (the golden layout's 37 keys, in
  its order), and the runtime functions (`gb_read_slow`, `gb_write_slow`).
- **`tools/gb-layout.mjs`** (from the lab's `hir/ours/gbt.js`): compiles the list with the host cc (names, host values)
  and with `riscv32-esp-elf-gcc -S` (RV32 values from the `.word` lines); `--write` stores
  `compiler/gb-layout-rv32.json`; without it, exits 1 when the file differs from the toolchain.
- **Encoder:** `encodeModules` returns `relocs` (`call` with the runtime symbol, `hi20`/`lo12`/`abs32` with an offset
  from the base) and `baseFree` (false when a runtime call was relaxed). `la` of a runtime function throws: never
  emitted, and not relocatable as designed.
- **`compiler/image.js`:** `buildImage` compiles and encodes each region alone at `0x4a000000` with the runtime
  stand-ins at `0x40000000`/`0x40000010` (160 MB away), clears the relocated bits, lays regions at 4-aligned offsets,
  sorts the block table and refuses a block in two regions; `readImage`; `abiString(L)`; `compilerId()` (package
  version, sha256 of `compiler/`, toolkit version).
- **Format** (specified in `runtime/gb_image.h`): 96-byte header, CRC-32 of bytes [24, end), flags (RVC), ROM CRC and
  banks, ABI string, info string, code, regions (16 B), blocks (12 B), relocations (12 B).
- **`runtime/gb_image.c`:** `gbi_open` checks header, CRC, every table's bounds and order, each block (bank, pc,
  region, entry) and each relocation (kind, bounds, alignment, the instruction it sits on, zero bits, no overlap);
  `gbi_abi`, `gbi_check_abi` (names the first differing entry), `gbi_check_rom`, `gbi_relocate`, `gbi_blocks`.
- **Host check:** `tests/image/image_tool.c` (the loader as a command: `abi`, `check`, `place`; `make image-tool`),
  `tests/image/lib.mjs` (place at `0x4a000000`, `0x4a123454`, `0x40800000` with the lab's runtime addresses; compare
  each region with `encode` at base + offset, and the block tables with the image's blocks),
  `tests/image/image.test.mjs` (synthetic program: placement with and without RVC, every relocation kind present,
  acceptance for its ABI and ROM, seven refusals), `tests/image/check.mjs` (`npm run image-check`, the games).
- **`tools/gbrv.mjs`:** `records GAME`, `image GAME [--norvc] [--out FILE] [--sd MOUNT]` (also writes
  `MOUNT/gbrv/<crc>/images/GAME.gbimg` and `game.txt`), `inspect FILE`.
- Plan §4 rewritten to what was built.

### Why
- A nominal base instead of base 0: the encoder throws for code within 256 KiB of address 0 (where `ld` would relax a
  `lui` into `c.lui` or an x0-relative access, which it does not model). At a base far from the runtime nothing about
  the layout depends on the address, and the relocations carry the rest.
- Each region encoded alone: then the image's region k at base B is exactly what the golden check encodes (the same
  module at a different address), so the loader check and the golden check speak about the same bytes.
- The layout as a string, not a hash: a refusal can say which field moved (`compiled for another runtime: the image
  has "cyc=20", this runtime "cyc=24"`), and the firmware needs no table of its own besides `gb_abi.h`.
- Relocated bits zero in the file: the image does not depend on the nominal base, and the loader can verify each site.

### What worked
- `node tools/gb-layout.mjs rv32 --write`: the RV32 layout equals the golden tables' `inputs.layout` exactly, key order
  included.
- `build/tests/image_tool abi` and `abiString(layoutFor('host'))`: identical strings.
- `npm test`: 7 pass (3 compiler, 4 image).
- `node tests/image/check.mjs`:
  - `sml: 265 regions, 1602 blocks, code 553016 bytes, image 806016 bytes, relocations {"call":2853,"hi20":157,"lo12":157,"abs32":15914}; … 0 problems; 28.1 s`
  - `metroid2: 521 regions, 2897 blocks, code 831932 bytes, image 1183772 bytes, relocations {"call":3715,"hi20":263,"lo12":263,"abs32":21440}; … 0 problems; 39.1 s`
  - `sml2: 942 regions, 3888 blocks, code 1337424 bytes, image 1828668 bytes, relocations {"call":8588,"hi20":323,"lo12":323,"abs32":26512}; … 0 problems; 65.8 s`
  The code sizes equal the golden RVC totals.
- `node tests/golden/check.mjs` again after the encoder change: `sml: records equal; 265 regions, 0 differ`,
  `metroid2: … 521 regions, 0 differ`, `sml2: … 942 regions, 0 differ`; exit 0.
- `node tools/gbrv.mjs records sml`: `ROM crc32 2c27ec70, 4 banks; 6 profiles; 1602 blocks in 265 regions, 6833
  instructions`.

### What didn't work
- The first run of the refusal test: `AssertionError [ERR_ASSERTION]: accepted: …/synthetic-crc.gbimg`. The test read
  the header with `new DataView(readFileSync(file).buffer)`; a small file's Buffer is a view into Node's shared pool,
  so the offsets came from the pool's start, and the "damaged" byte was flipped somewhere else. Fixed by copying into a
  fresh `Uint8Array` first (`lib.mjs` already compared Buffers through `subarray`, so it was not affected).
- I first wrote a stray assertion into the refusal test (matching an unedited copy against `/^ok$|.*/`) and removed it
  before the run.

### What I learned
- Jump tables dominate the relocations: about 85% are `abs32` words, 12 bytes of relocation each for a 4-byte word.
  The image is 30-46% larger than its code for it (fine on an SD card; a table-run relocation kind would shrink it).
  *(Correction, Step 7, by the main agent: computed from the counts above, `abs32` is 83.4% (sml), 83.5% (metroid2)
  and 74.2% (sml2) of the relocations, and the images are 45.7%, 42.3% and 36.7% larger than their code.)*
- With RVC, `hi20`/`lo12` come only from jump tables (`lahi` and the `%lo` load), one pair per table; no region takes
  a function's address (`la`).

### What was tricky to build
- Matching the encoder's `%hi`/`%lo` exactly: the `lui` holds `%hi(table)` and the load `%lo(table + imm)`, separately,
  as the assembler resolves them; the relocations carry those two values, not one.
- Keeping the layout lists in step: the order of `GB_ABI_FIELDS` is the order of the string and of the JSON, and both
  are checked (the golden layout, and C against JS on the host).

### What warrants a second pair of eyes
- `gbi_open`'s checks (`runtime/gb_image.c`): an image is untrusted input on the board.
- `check_reloc`'s alignment rule: 2 bytes with RVC, 4 without, 4 for `abs32`.

### What should be done in the future
- The firmware half (phase 6). A compact relocation for jump tables if image size ever matters.

### Code review instructions
- Format: `runtime/gb_image.h`; writer: `compiler/image.js`; loader: `runtime/gb_image.c`; encoder changes:
  `git diff d218d47 -- compiler/rv32/encode.js`.
- Validate: `npm test`; `npm run image-check` (ROMs and profiles needed); `node tools/gb-layout.mjs` (exit 0 = the
  committed layout is the toolchain's).

### Technical details
- Relocation fields: `call` sets auipc[31:12] = (S - P + 0x800) >> 12 and jalr[31:20] = (S - P) & 0xfff; `hi20`
  lui[31:12] = (T + 0x800) >> 12; `lo12` [31:20] = T & 0xfff; `abs32` the word = T (T = base + value).

## Step 6: The firmware: the interpreter plus the image engine, without the lab's engines

The firmware moves over with its devices (LCD, keyboard, sound on core 0, SD card and battery saves, console)
unchanged, and loses everything that existed to compare engines: the gcc, book, bookc, ours, oursc and p4 engines,
QuickJS and the on-chip compiler, the cost model's calibration commands and counters, and the PIE renderer's test and
bench commands. In their place is the image engine: when a game loads, it reads the game's code image from the SD card,
checks it against the runtime and the ROM, relocates it into the code cache (the lab's executable PSRAM alias) and runs
it. The firmware builds with no warnings, its partition table is byte-identical to the lab's, and a stale layout file
now stops the build. It has not run on the board yet: the PicoCalc is not connected.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 6.
**Inferred user intent:** A firmware that is the product: the interpreter, plus compiled code from the SD card.
**Commit (code):** ca7f0b3 — "GBRV-012 phase 6: the firmware — the interpreter plus the image engine, without the lab's engines"

### What I did
- **Copied unchanged** from the lab (714a976, a clean tree): `firmware/partitions.csv`, `sdkconfig.defaults` (one
  comment rewritten), `main/{lcd,kbd,sound,snd0,console}.{c,h}`, `font5x7.h`, `sdcard.{c,h}`, `tools/gbrv.py`,
  `tools/fw-build.sh`.
- **`sdcard.c`:** `sd_image_list` and `sd_image_read` for `<card>/gbrv/<rom crc32>/images/NAME.gbimg`, under the card's
  mutex like the save path (no unmount in between).
- **`main/image.c` (new):** the code cache from the lab's `p4jit.c` (`cc_init` unchanged: 2 MB of PSRAM, 64 KB aligned,
  mapped again with `esp_mmu_map`; the write-back and instruction-cache invalidation of `cc_place`, as `cc_sync`), and
  `img_load`: pick the image (the one named after the game, else the only one), read it, `gbi_open`, `gbi_check_abi`
  against `gbi_abi()`, `gbi_check_rom`, size against the cache, block tables in PSRAM, `gbi_relocate` straight into the
  alias with `gb_read_slow`/`gb_write_slow` (from `GB_ABI_SYMS`), sync, `gbi_blocks`, a `gb_program`. `img_print`
  prints `#IMAGE {...}`: what was loaded (name, sizes, address, load time, info) or why nothing was.
- **`main/app_main.c`:** the lab's, edited: engine selection, `G.slice`/`gbx`, `p4jit`, `cal`, `pie test|bench`,
  `xmem|js|p4`, the `GBRV_G_PSRAM` variant and the `#PERF` counters removed; `load_game` loads the image when the game
  changes (detaching the old program first) and `gb_init` gets it as the program; new commands `images`,
  `image`, `image use NAME|none`; `games` without engine columns; the status bar says COMPILED or INTERP; the PIE
  renderer stays the default (it is the product's renderer: pixel-identical to `words`, 0.38-0.56 of its time).
- **`main/gbrv_games.h`, `main/CMakeLists.txt`:** a game is name, title, ROM; the ROM path and title come from
  `games.json`; no generated code, no QuickJS, no embedded bundles. A generated `gb_layout_check.c` turns
  `compiler/gb-layout-rv32.json` into one `_Static_assert` per `GB_ABI_FIELDS` entry.
- **`tools/gbrv.py`:** `compare` runs `build/host/gbrv-host` (this repository has no per-game host builds); ROMs and
  start keys come from `games.json`.
- **`gb_image.c`:** the ABI refusal message quotes with `'`, because the firmware prints it inside JSON (test updated).

### Why
- The plan's table dropped "PIE experiments"; on reading `app_main.c` the PIE *renderer* turned out to be the default,
  so only its test and bench commands went. Recorded here as a refinement of the plan.
- The sound measurement commands (`sound synth|none|path`) stay for now: they are working features with their own
  checks (`#CORE0`), and removing them belongs with the runtime's APU knobs in the clean-up list.
- The layout assert: the loader would refuse every image of a stale layout at run time with a clear message, but the
  build is where that mistake should surface.

### What worked
- `tools/fw-build.sh`: `Project build complete`, no `warning:` lines. The first build: `build/fw/gbrv-p4.bin`
  1,514,768 bytes, sha256 `bd6a6fbe…`; the committed state: 1,514,768 bytes, sha256 `ec1e55f818d5eeff…`.
- `build/fw/partition_table/partition-table.bin`: sha256 `72721dc3…d571d30`, the same as the lab's build;
  `firmware/partitions.csv` identical (`cmp`).
- The layout assert: the generated file compiles; with `GB_LAYOUT_cyc` changed to 24 the RV32 compiler stops with
  `error: static assertion failed: "gb_t layout: cyc differs from compiler/gb-layout-rv32.json (node tools/gb-layout.mjs
  --write, then rebuild the images)"`.
- `npm test` after the message change: 7 pass.

### What didn't work
- No board: `ls /dev/serial/by-id/` → `No such file or directory`. Nothing in this step has run on the P4.

### What I learned
- The lab's `compare` in `gbrv.py` compared the board with the per-game host build that linked the gcc regions; here
  the reference is the interpreter, so compiled code on the board must reproduce the interpreter's frame hashes and
  cycle counts. That is the strongest check phase 8 can make.

### What was tricky to build
- Ordering in `load_game`: the old game's save is flushed under the old CRC before `cur_crc` changes, and the old
  program is detached (`use_program(NULL)`) before `img_unload` frees its tables and `img_load` overwrites its code.

### What warrants a second pair of eyes
- `img_load`'s error paths (every allocation and the file buffer freed; `why` reused for the ABI message).
- Writing relocated code through the alias and then syncing once over the whole code, instead of per region as the
  lab's compiler did per function.

### What should be done in the future
- Phase 8 on the board: upload each image (`tools/gbrv.py put build/games/GAME/GAME.gbimg <crc>/images/GAME.gbimg`),
  `images`, `image`, then `tools/gbrv.py compare GAME 3000 compiled` against the interpreter, refusal tests (a damaged
  file, another game's image), timing against the lab's `ours`/`oursc` numbers.

### Code review instructions
- `firmware/main/image.c`, then `git diff --no-index <lab>/firmware/main/app_main.c firmware/main/app_main.c`.
- Validate: `tools/fw-build.sh` (needs ESP-IDF v5.4.2 and the ROMs).

### Technical details
- Code cache: `CC_BYTES` 2 MB; the largest image's code is SML2's 1,337,424 bytes.

## Step 7: README, three documents and CI without ROMs

With every part in place, the repository gets the documentation a newcomer needs: a README (what the project is,
its status, the route from a ROM to the board, the tests and what each needs), `docs/architecture.md` (runtime,
dispatcher contract, compiler stages, images, firmware tasks, checks), `docs/image-format.md` (the format explained,
with `runtime/gb_image.h` as the normative text) and `docs/provenance.md` (each part's origin in the lab and the
book). CI runs what needs no ROM: the generated interpreter is current, `npm test`, `make cpu-test`, and the firmware
built in ESP-IDF's container. Both jobs were run locally in a fresh worktree without `roms/`; they pass.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 7, first half: documentation and CI.
**Inferred user intent:** A repository someone else can understand, build and trust without reading the lab.
**Commit (code):** 2e56677 — "GBRV-012 phase 7: README, architecture/image-format/provenance docs, CI without ROMs"

### What I did
- `README.md` rewritten; `docs/architecture.md`, `docs/image-format.md`, `docs/provenance.md` new.
- `.github/workflows/ci.yml`: job `host` (node 22: `npm ci`, regenerate `runtime/gen` and `git diff --exit-code`,
  `make host`, `npm test`, `make cpu-test`); job `firmware` (container `espressif/idf:v5.4.2`, `idf.py build`).
- Checked each factual claim in the documents against the code or the lab before committing (below).

### Why
- Firmware in CI: the build is the only check of the firmware that does not need the board, and it now includes the
  layout asserts of Step 6, so it also guards `compiler/gb-layout-rv32.json`. Without ROMs the CMake file skips each
  game with a warning and embeds none; `load_game` already refuses an index outside `gbrv_ngames`.

### What worked
- In `git worktree add --detach` of HEAD plus the new files (no `roms/`): `npm ci`; `gen-interp.js` wrote
  `255 + 256 cases`, `git diff --exit-code runtime/gen` clean; `make host`; `npm test` 7 pass; `make cpu-test`
  `PASS` (8.2 s locally, vectors 1,462,272, 0 mismatching).
- The firmware in the same worktree (local ESP-IDF 5.4.2, the same command as CI): exit 0, three
  `gbrv: no ROM for … skipped` warnings, `gbrv-p4.bin` 662,656 bytes, `gbrv_ngames = 0`.
- Claims checked: the ROM CRC in the README's `put` example (`2c27ec70`, sml, computed with zlib); Makefile targets
  `host` and `cpu-test`; `tools/train.sh` and `tools/gbrv.mjs` output paths; relocation shares from Step 5's counts.

### What didn't work
- Two claims in my first drafts were wrong and are corrected before the commit:
  - `docs/provenance.md` attributed the PIE renderer to GBRV-007; `git log --diff-filter=A` in the lab gives
    6a7303a "GBRV-001: PIE span renderer (ppu_span_pie) for the ESP32-P4, verified against words on the board".
  - README and `NOTICE` said parts of `tests/cpu/` come from the book; the files are the lab's (2b13b8a, "CPU oracle
    test vs the book's spec"), which use the book's specification as their oracle. `NOTICE` now names `compiler/` only.
- Step 5's diary said "about 85%" of relocations are `abs32` and images are "30-46%" larger than their code; computed
  from its own counts it is 74.2-83.5% and 36.7-45.7%. Corrected there with an attributed note.

### What I learned
- The CI's firmware job cannot run the static layout check unless the build reaches `gb_layout_check.c`, which it does
  regardless of games; good, because that is the check most likely to catch a forgotten `gb-layout.mjs --write`.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The workflow has not run on GitHub (the repository is not published yet). The `espressif/idf` container runs as root
  with the checkout owned by another user; ESP-IDF's version lookup through git may warn. First run to be watched.

### What should be done in the future
- The rest of phase 7: the clean-up list (below in tasks.md), then ask before creating and pushing the public repo.

### Code review instructions
- Read `README.md`, then `docs/architecture.md`; compare `docs/image-format.md` with the comment in
  `runtime/gb_image.h`.

### Technical details
- Relocations per game (Step 5): `abs32` 15,914 of 19,081 (sml), 21,440 of 25,681 (metroid2), 26,512 of 35,746 (sml2).

## Step 8: Clean-up of the lab's experiment code in runtime, host and firmware

What the lab built to compare engines and measure costs goes: `gb_t`'s `slice` and `on_block` hooks, the host's
compiled-program paths (`--no-blocks`, `--lockstep`, `--misses`, `--block-stats`; the host can never have compiled
code, images are RV32), `--sound-trace` and the APU's measurement-only `NONE` mode, the firmware's `sound
synth|none|path` (the sound path is now always core 0's), the PIE bench, and comments that named lab files as if they
were here. The PIE self-test stays and becomes a host test, `make pie-test`, because the lab already ran it on the
host with the SIMD operations emulated. What the host computes is unchanged on every hash list I recorded before.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 7: the clean-up list.
**Inferred user intent:** One clean version: no code whose only purpose was an experiment in the lab.
**Commit (code):** 3b58c5a — "GBRV-012 clean-up: the lab's experiment code out of runtime, host and firmware; make pie-test"

### What I did
- **Baseline first:** `scripts/03-host-hashes.sh OUT` records, without timing fields, the host's frame hashes (with
  cycle count, PC, bank) and sound hashes for sml, metroid2 and sml2 (3,000 frames each, seed 77), the reference
  renderer (sml), the reference machine `--step` (metroid2) and the sound split with its check (sml2). Recorded before
  any edit, again after all of them.
- **Runtime:** `gb_t.slice` and `gb_t.on_block` and their calls in `gb_run.c` removed; `GB_APU_NONE` removed from
  `gb_apu.c/.h`; the PIE bench (`ppu_span_pie_bench`, `time_*`, the cycle counter) removed; comments in `gb.h`,
  `gb_cpu.h`, `gb_interp.c`, `gb_apu.c` rewritten where they named `recomp/`, `hir/gbx.c`, `hir/ours/gbt.js` or the
  lockstep check.
- **Host (`host/main.c`):** the weak `gbrv_programs`, `--no-blocks`, `--lockstep` (`clone_into`, `on_block`),
  `--misses`, `--block-stats`, `--sound-trace`, `--sound none`, renderers `span`/`packed` removed; the stats line keeps
  only interpreter numbers, the first line drops `"program"`.
- **Firmware:** `sound synth|none|path` removed; `core0()` was always true in the product and is gone, with the
  path-1 branches of `run_script`, the frame loop, `apply_sound`, `attach_unit`; `snd0_adopt` removed; renderers
  `pie|words|ref|none` (F-key cycle `pie → words → ref`).
- **Kept on purpose:** the book's renderer steps and the vector model in `ppu_span.c`, and the four stages of
  `gb_apu.c`: both files are the book's (vendored, forked), and staying close to upstream is worth more than the lines.
  `hram`'s alignment: its offset is part of the images' ABI.
- **PIE test:** `tests/pie/pie_check.c` from lab GBRV-001 `scripts/08-pie-span-host-check.c` (unchanged below a new
  header); `make pie-test`; in CI, README, architecture and provenance.
- **NOTICE:** names `runtime/` (ppu_span, gb_apu) as well as `compiler/`.

### Why
- `slice`/`on_block` sit after the last field the ABI uses (`stats.region_blocks` at 107,672), so removing them
  moves no offset compiled code depends on; `node tools/gb-layout.mjs` confirms.

### What worked
- Hash lists after vs before (`diff`, the removed `"program":false` field stripped from the old header): 0 differing
  lines in all six (`sml` 3,061 lines, `metroid2` 3,061, `sml2` 3,061, `sml-ref` 21, `metroid2-step` 13, `sml2-split`
  1,532 with `{"split_check":{"reads":0,"probes":72000,"differ":0}}`).
- `npm test` 7 pass; `make cpu-test` PASS; `make pie-test`: `pie: operations ok`, `pie: 2000 random cases, 44128
  spans, 0 cases differ`, `q3 untouched`, `PASS`.
- `node tools/gb-layout.mjs` (RV32, ESP-IDF's gcc) exit 0: equal to `compiler/gb-layout-rv32.json`.
- Firmware: `Project build complete`, no warnings; 1,510,384 bytes (4,384 fewer).
- `make host` with `-Wall -Wextra`: no warnings (nothing left half-used).

### What didn't work
- The first `make pie-test`: `error: unknown type name '__u_char'` from `/usr/include/x86_64-linux-gnu/sys/types.h`.
  Cause: my new header comment contained `GBRV-001--*/scripts`, and its `*/` ended the comment early. Rewritten
  without the glob.
- Step 7's `NOTICE` change was wrong in the other direction: while dropping `tests/cpu/` I narrowed it to
  `compiler/`, but `runtime/ppu_span.c` is vendored and `runtime/gb_apu.c` forked from the book (their headers say
  so). Found when reading `gb_apu.c` to decide whether its stages could go; fixed here, in the same commit as the
  clean-up. Commit 2e56677 has the incomplete NOTICE.

### What I learned
- The host emulator runs about 88 M SM83 instructions/s (sml2, 3,000 frames in 0.105 s, 58% of the cycles halted),
  so a full hash-list comparison of all three games takes under a second; cheap enough to run on every runtime change.

### What was tricky to build
- The firmware's sound path: `run_script`'s `cum` was the path-1 running hash, assigned from `snd0_cum()` only on path
  0; with path 1 gone it is now declared after the loop from `snd0_cum()`. The `#GBRV run` line's `scum` is the same
  value as before on the product path.

### What warrants a second pair of eyes
- The firmware edits are not yet run on the board. They only fold `snd_path = 0, snd_none = 0, snd_synth = 0`, but the
  frame loop's pacing branch is the one that matters for sound; phase 8 should check `sound hash on` + `run` (#SND)
  against the host's `--sound-hash --sound-split` list as well as the frame hashes.

### What should be done in the future
- The compiler's comments that name lab paths (next step), then publish.

### Code review instructions
- `git show --stat HEAD`; read the diffs of `firmware/main/app_main.c` and `host/main.c`.
- Validate: `make host && ttmp/.../scripts/03-host-hashes.sh /tmp/a` on the parent commit and on this one, then `diff -r`
  (the parent's header lines carry `"program":false`).

### Technical details
- `runtime/gb.h`: the comment on the sound unit no longer says "Last, so that every field above keeps its offset"; the
  layout is now guarded by `gb_abi.h` and the firmware's static asserts, not by field order.

## Step 9: The compiler's dead code and its comments

The compiler still carried the lab's region chaining (GBRV-004 Stage 2: a region tail-calling another region's
function), which nothing here asks for and an image could not hold, and three builders of the book's module form
that only the lab's differential tests called. They go, with two dead helpers. The comments that named lab files as
if they were here (`hir/tk/…`, `hir/ours/…`, `recomp/…`) now name this repository's files, or say "the lab's" where
the reference really is to the lab. The machine code of all 1,728 regions is unchanged.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Plan phase 7: the last two clean-up items, comments and unused exports.
**Inferred user intent:** Code a newcomer can read without the lab next to it.
**Commit (code):** ed1cef9 — "GBRV-012 compiler clean-up: no region chaining, no lab-only builders; comments name this repo's files"

### What I did
- `scripts/04-unused-exports.mjs`: the exports of `compiler/` that no module of `compiler/`, `tools/` or `tests/`
  imports: 80. Then per name, references in its own file outside comments and its definition/export lines: 14 with
  none at all.
- **Removed:** `module.js` `regionsModule`, `blockFunction`, `hostModule`, and chaining (`chainExits`, `TAIL`, the
  `chain`/`tails`/`name` parameters of `regionFunction`/`singleFunction`, the `CX`/`exitTo` branches); `build.js`
  `regionsModuleTk`'s `{ chain }` option and the stand-in import; `encode.js` `codeSize` and `layoutSize` (only
  `codeSize` used it); `sm83.js` `constSnippet` (it made the C regions' snippets); two imports left unused.
- **Kept:** `hir.js` `toBook` (with `text.js` `print`, the way to look at a region's HIR at any point: a debugging
  path, as its header says); the book modules' API (`text.print`, `sem/core.js` `readSet`/`writeSet`/`showTemplate`,
  `specialize.deadCode`); `sm83.js` `KINDS` (documents the kinds) and `mnemonic`. The other 66 exports are used inside
  their modules; an unneeded `export` keyword costs nothing, so they stay.
- **Comments:** headers of `module.js`, `build.js`, `cleanup.js`, `passes.js`, `backend.js`, `encode.js`,
  `mclean.js`, `regalloc.js`, `rvc.js`, `select.js`, and lines in `sem.js`, `hir.js`, `ir.js` rewritten.
- **Headers fixed:** in ten files the `// From:` line I inserted in phase 4 (after line 1) split the first sentence.
  Moved to the end of the first paragraph (mechanically where line 1 did not end a sentence; `select.js`,
  `backend.js`, `regalloc.js` by hand), and the paragraphs I joined reflowed to 120 columns.

### Why
- Chaining: `compile.js` never passes `chain`, and an image has no relocation kind for a jump into another region's
  code (regions are placed independently). Keeping it would mean keeping code nothing can exercise.

### What worked
- `npm run golden` after the removals and again after the comment edits: `sml: records equal; 265 regions, 0 differ`,
  `metroid2: … 521 regions, 0 differ`, `sml2: … 942 regions, 0 differ` (sizes and CRCs, RVC and not).
- `npm test` 7 pass; `node --check` on every changed file.

### What didn't work
- My scripted header edit for `select.js` failed (`AssertionError` on the expected text): the mover had left its
  `// From:` line in place because line 1 ends in `)`, so lines 1 and 3 were not adjacent. The edits after it in the
  same script did not run; redone by hand.
- The first pass of the mover put `backend.js`'s `// From:` between a colon and the list it introduces, and
  `regalloc.js`'s after "The book's header follows."; both moved by hand.

### What I learned
- Phase 4's mechanical header insertion broke ten first sentences, and I did not notice then. A check that reads
  each file's header as prose would have caught it.

### What was tricky to build
- Removing chaining without changing block numbering: the HIR's value and block numbers come from the order of
  `fb.block` calls, which the golden CRCs would expose. With `chain` null, `toOthers` and `chainExits` created no
  blocks, so deleting them keeps the order; the golden check confirms.

### What warrants a second pair of eyes
- N/A beyond the diff: the golden check covers every line of the region builders that can run.

### What should be done in the future
- Publish (ask first), then phase 8 on the board.

### Code review instructions
- `git show HEAD -- compiler/frontend/module.js`, then the header diffs.
- Validate: `npm test`, `npm run golden` (needs the ROMs and profiles).

### Technical details
- `git diff --stat` of the code and comments: 16 files, 83 insertions, 260 deletions.

## Step 10: Published as go-go-golems/gb-riscv32; the first CI run passes

The repository is public on GitHub with `main` at ed1cef9, and CI's first run passed both jobs. Before asking the
user, I audited what a push would expose. Their answer to "Should I create go-go-golems/gb-riscv32 on GitHub and push
main now?" was "Public, push now (Recommended)". The image check, last run in phase 5, was run again on the final
state and matches it exactly.

### Evidence and commits
- Audit: 140 tracked files, none binary (`file --mime-encoding`), no `*.gb|*.gbc|*.sav|*.gbimg|*.bin|*.zip` and no
  `roms/`, the user's email in no file; two lines of this diary (Step 1) name local home-directory paths.
- `gh repo create go-go-golems/gb-riscv32 --public --source . --remote origin --push` → `https://github.com/go-go-golems/gb-riscv32`,
  `* [new branch] HEAD -> main`.
- CI run 47569871215: `host` success in 33 s (npm ci, generated interpreter current, make host, npm test, cpu-test,
  pie-test); `firmware` success in 2 min 5 s (`gbrv: no ROM for …` ×3, `Building C object
  …/gb_layout_check.c.obj`, `Generated …/gbrv-p4.bin`).
- `npm run image-check` on ed1cef9: sml 265 regions / 1,602 blocks / code 553,016 / image 806,016; metroid2 521 /
  2,897 / 831,932 / 1,183,772; sml2 942 / 3,888 / 1,337,424 / 1,828,668; 0 problems at 4a000000, 4a123454, 40800000,
  the same numbers as phase 5.

### Noteworthy decisions or failures
- CI annotations: "Node.js 20 is deprecated. The following actions target Node.js 20 …: actions/checkout@v4,
  actions/setup-node@v4". Moved to `@v7` (latest releases: checkout v7.0.1, setup-node v7.2.0).
- The firmware job logged `git rev-parse returned 'fatal: detected dubious ownership in repository at
  '/__w/gb-riscv32/gb-riscv32'` (ESP-IDF's version lookup; the build was unaffected), as Step 7 expected:
  `git config --global --add safe.directory "$PWD"` before the build.

### Remaining requirements and next action
- Phase 8 on the board (PicoCalc not connected): flash, upload the three images, `images`/`image`, `tools/gbrv.py
  compare GAME 3000 compiled` against the host's interpreter, `#SND` against the host's `--sound-hash --sound-split`,
  refusals, timing against the lab. Then tag the lab `lab-final`.


## Step 11: Phase 8 on the board: images load, frames and sound equal the host's, bad images are refused, timing

The PicoCalc was connected, so this step ran phase 8 on the board. I flashed this repository's firmware, put the three
games' images on the card and checked them three ways against the host's interpreter: frame hashes and cycle counts,
compiled and interpreted, and sound hashes. I made three bad images and had the board refuse each one. Then I timed
every game in both modes with both renderers and compared the numbers with the lab's.

Everything agreed. All three games give the host's frame hashes, cycle counts and sound hashes. The loader refuses a
damaged image, an image compiled from another ROM, and an image compiled for another runtime, and each message names
the reason. Compiled code runs SML at 540 µs a frame with PIE and sound, against 990 µs interpreted, and runs SML2
paced, with sound, at about 5.5% of each frame, with no underruns. Without drawing, this code is 10-14% slower than the
lab's Stage 2 code, which chained regions. That is the one speed gap left, and it is a known one.

### Prompt Context
**User prompt (verbatim):** "ok connected."
**Assistant interpretation:** The PicoCalc is on USB again: run phase 8 (board validation) now.
**Inferred user intent:** Prove that the clean repository works on the hardware, not only on the host, before the lab
is retired.
**Commit (code):** see Evidence below (this step's commit holds the README's performance section, the sound script and
this entry)

### What I did
- Built the firmware (`build/fw/gbrv-p4.bin`, 1,510,384 bytes, sha256 `e9f4cbac53b0…`) and the images
  (`npm run image`: sml 806,016 bytes in 15.6 s, metroid2 1,183,772 in 24.3 s, sml2 1,828,668 in 35.2 s).
- `tools/board-lock.sh acquire gbrv012-board` at 16:53:56 EST. Before flashing, `cmd games` showed the lab's firmware
  (`compiled=yes ours=no oursc=no`).
- `python3 -I tools/gbrv.py flash build/fw/gbrv-p4.bin`: "Wrote 1510384 bytes (799996 compressed) at 0x00010000 in 14.6
  seconds", "Hash of data verified." After that, `cmd games` listed the three games without the lab's engine
  columns, `cmd image` printed `#IMAGE {"ev":"none","why":"no image for this ROM on the card"}`, and `cmd sd` showed the
  card mounted (`"name":"SD32G"`, 30,336 MB free).
- `tools/gbrv.py put build/games/G/G.gbimg CRC/images/G.gbimg` for each game:
  - `2c27ec70/images/sml.gbimg: 806016 bytes at 6000000 baud in 1.72 s (459 KB/s), 1 resent (1 short); card write
    866 ms, verify 570 ms, crc acc5dc15`
  - `dee05370/images/metroid2.gbimg: 1183772 bytes … in 2.29 s (505 KB/s), 0 resent; card write 1260 ms, verify
    833 ms, crc 4d94cbbb`
  - `635a9112/images/sml2.gbimg: 1828668 bytes … in 3.59 s (498 KB/s), 0 resent; card write 1932 ms, verify 1282 ms,
    crc 9e2ad2bc`

  The CRCs equal the host's (`zlib.crc32` of each file).
- `cmd game sml`: `#IMAGE {"ev":"loaded","name":"sml","crc32":"2c27ec70","file":806016,"code":553016,"regions":265,
  "blocks":1602,"relocs":19081,"at":"0x4a000000","ms":1460,"info":"game=sml;regions=265;rvc=1;compiler=gb-riscv32
  0.1.0 (compiler sha256 53e85d0f2a6a, toolkit 0.1.0)"}`. sml2 reported `"relocs":35746,"at":"0x4a000000","ms":3305`.
- `tools/gbrv.py compare GAME 3000 compiled`, then `… interp`, for each game. This runs 3,000 frames of seeded input
  on the board and on `build/host/gbrv-host`, with a hash every 100 frames.
- Wrote `scripts/05-board-sound-compare.py`. It runs the same input with `sound hash on` on the board and
  `--sound-hash` on the host, then compares each printed frame's sample hash, the cumulative hash and the sample count.
- Made three bad images from sml's in `build/refusal/` (not committed):
  - `damaged`: one code byte flipped, header CRC left as it was;
  - `abi`: `;cyc=20;` changed to `;cyc=24;` in the ABI string, CRC recomputed, so the file is well-formed but for
    another runtime;
  - `other`: metroid2's image.

  I put all three in sml's directory next to `sml.gbimg`, then ran `game sml`, `images`, and `image use` with each
  one.
- After the refusals: `image use sml`, then `compare sml 3000 compiled` again.
- `tools/gbrv.py bench sml,metroid2,sml2 3000 none,pie` (sound on). Then `sound off`, the same bench with renderer
  `none` (the lab's "isolated" condition, GBRV-007), and `sound on`.
- Paced play: `sound clear`, `game sml2`, `monitor 62`, `sound`.
- Removed the three bad images (`cmd sd rm 2c27ec70/images/NAME.gbimg`: `ok` ×3) and released the lease at 17:02:29.
- Found the lab's numbers for the same conditions (below). Added a "Performance" section to the README and marked the
  status row as validated on the board.
- A second short session (lease 17:04:19-17:04:52) for `image use none`, which I had not run: flash again (AGENTS.md:
  never assume the board still runs what you left), `game sml`, `image use none`, `stats`, `images`, `image use sml`,
  `stats`.

### Why
- Compiled code on the board is checked against the host's interpreter, which is the reference: two independent
  executors of the same ROM and input agreeing on every 100th frame hash and on the total cycle count leaves little
  room for a wrong compiled block. Interpreted mode is checked too, because the firmware's interpreter is the fallback
  whenever no image loads.
- Sound is checked separately because the frame hash does not cover the samples, and core 0 makes them.
- The bad images exercise all three of the loader's lines of defence. The first is the file CRC (`gbi_open`). The
  second is the ABI string (`gbi_check_abi`), which a well-formed image can only fail by being built for another
  `gb_t` layout or another set of runtime symbols. The third is the ROM check (`gbi_check_rom`).
- Putting the bad images next to `sml.gbimg` also tests the default pick with several images in one directory.

### What worked
- Frames, compiled (`compare … compiled`, 3,000 frames, 30 hashes each):

  | game | result | µs/frame | compiled share | final hash | cycles |
  |---|---|---:|---:|---|---:|
  | sml | `30 hashes compared, 0 differ` | 547.2 | 0.9543 | 3146913e | 210,501,780 |
  | metroid2 | `30 hashes compared, 0 differ` | 678.0 | 0.9713 | 304fffc7 | 210,609,488 |
  | sml2 | `30 hashes compared, 0 differ` | 637.2 | 0.9778 | 4b8fb0ed | 210,423,660 |

- Frames, interpreted: `sml interp: 30 hashes compared, 0 differ` (996.6 µs; same hash 3146913e, same cycles),
  `metroid2 interp: … 0 differ` (1,308.9 µs), `sml2 interp: … 0 differ` (1,452.5 µs).
- Sound: `sml compiled sound: 30 frames compared (of 30 printed), 0 differ`, and the same for metroid2 and sml2.
- Default pick: with `sml`, `damaged`, `abi` and `other` in the directory, `game sml` loaded `sml` by name (`#GBRV
  {…,"image":"sml",…}`); `images` listed all four, with `sml 806016 (loaded)`.
- Refusals, each with its reason:
  - `image use damaged` → `#IMAGE {"ev":"none","why":"the image's CRC does not match (damaged)"}`
  - `image use abi` → `#IMAGE {"ev":"none","why":"compiled for another runtime: the image has 'cyc=24', this runtime
    'cyc=20'"}`
  - `image use other` → `#IMAGE {"ev":"none","why":"compiled from another ROM (CRC differs)"}`

  After the refusals the game ran interpreted (`stats`: `"mode":"interp"`). `image use sml` loaded it again, and the
  compiled compare afterwards was `0 differ` with the same hash and cycles as before, so the earlier refusals left
  nothing behind in the code cache.
- `image use none` → `#IMAGE {"ev":"none","why":"none chosen (image use none)"}`, `"mode":"interp"`, and `images` showed
  `sml 806016` without "(loaded)". `image use sml` → loaded, `"mode":"compiled"`.
- Bench, 3,000 unpaced frames, sound on, µs per frame (hashes equal between modes in every pair):

  | | SML | Metroid II | SML2 |
  |---|---:|---:|---:|
  | compiled, pie | 540.1 | 670.9 | 630.7 |
  | interp, pie | 990.1 | 1,302.5 | 1,446.8 |
  | compiled, none | 198.3 | 236.5 | 280.3 |
  | interp, none | 646.5 | 869.2 | 1,098.8 |
  | compiled, none, sound off | 197.5 | 235.6 | 278.6 |

- Paced play, SML2, 62 s with sound and PIE. The last status lines: `"fps":59.75,"emu_us":970,…,"load":0.058,
  "compiled_share":0.9830` and `"fps":59.71,"emu_us":894,"load":0.053`. Sound: `"played_hz":32768.0,"underruns":0,
  "dropped":0`. `#CORE0LOAD {"secs":62.8,"c0_busy_pct":0.581,"frames_per_s":59.76}`.

### What didn't work
- `grep -rhoE … --include=*.md .` in zsh: `(eval):1: no matches found: --include=*.md`, the glob problem from Step 9
  again. I used `grep -rlE … . | grep "\.md$"` instead.
- In the first README draft I wrote that loading an image takes 1.5-3.3 s, "mostly reading the card". I had not
  measured the split: the upload's read-back took 1,282 ms for SML2's whole file, against 3,305 ms for the load. I
  removed the clause before committing. The same draft said that image code "runs as fast as the same code linked into
  the firmware did in the lab". That is not the same code, because the lab's Stage 1 went through the book's backend.
  It is replaced by the measured comparison below.
- No failure on the board. Opening the port printed one `unknown command ��Z…` (line noise at open, answered with
  `#OK`), as with the lab's tool.

### What I learned
- The lab's numbers for the same conditions (L2 256 KB, 3,000 bench frames):

  | | SML | Metroid II | SML2 | source |
  |---|---:|---:|---:|---|
  | lab Stage 2 `ours`, renderer none, sound off | 176.9 | 202.9 | 246.6 | GBRV-007 design-doc/01 Table 1 ("isolated") |
  | this repo, the same | 197.5 | 235.6 | 278.6 | this step |
  | lab Stage 2 `ours`, pie, sound on | 529.0 | 648.8 | 607.5 | GBRV-007 Table 1 ("realistic") |
  | this repo, the same | 540.1 | 670.9 | 630.7 | this step |
  | lab Stage 1 `ours`, CPU only, before the sound unit | 195.2 | | | GBRV-004 design-doc/01 §13.2 |
  | lab interp, pie, sound on (old sound path) | 1,078.8 | 1,359.4 | 1,550.3 | GBRV-005 design-doc/01 §13.4 |
  | this repo, interp, pie, sound on | 990.1 | 1,302.5 | 1,446.8 | this step |

  - Without drawing, the lab's Stage 2 code is 10.4% (SML), 13.9% (Metroid II) and 11.5% (SML2) faster than this
    repository's. With drawing and sound the gap is 2.1-3.7%.
  - Stage 2 is region chaining plus the entry routine (GBRV-004 B2). Step 9 removed the chaining as code an image
    could not hold: the lab linked its Stage 2 code into the firmware and never wrote images (GBRV-006 reached its
    encoder; it planned chaining as a machine-level pass with the helpers in the firmware, §3.2).
  - Against Stage 1, which also had no chaining, SML is 197.5 µs here against 195.2. The lab's GBRV-008 puts the muted
    sound unit at 1.6-2.5 µs over no unit, so code run from the PSRAM code cache shows no measurable cost.
  - The interpreter is 4-8% faster than the lab's GBRV-005 numbers, which were taken on the old sound path that GBRV-008
    replaced. That fits the sound change and says nothing new about the interpreter.
- The firmware's sound in paced play costs core 0 0.58% of its time, as in GBRV-008 (0.4-0.7%).

### What was tricky to build
- Making an ABI refusal that reaches `gbi_check_abi`. An edited ABI string with the old CRC fails the CRC check
  first, so the test image needs its CRC recomputed (bytes [24, end) at offset 20). The changed entry keeps its
  length (`cyc=20` → `cyc=24`) so that it can be changed in place; a longer string would move every later section and
  the header's offsets. On the host, `build/tests/image_tool check … --rom 2c27ec70 4` printed `ok` for this image,
  because it compares ABI strings only when given one (`--abi FILE`, the target runtime's string), and I gave none.
  The board compares against its own string and refused it.
- Whether a refused load can damage the next one. Nothing is written to the code cache until every check has passed
  (`img_load` relocates and syncs the caches only when `err` is NULL), so a refusal cannot leave half-written code.
  The compiled compare after the refusals, with the same hash and cycles as before, confirms this on the hardware.

### What warrants a second pair of eyes
- After `image use none`, `stats` still showed `"compiled_share":0.9446`. I did not check whether that counter is
  meant to reset when the program changes. It is a display question, not a correctness one: `mode` was `interp`.
- The default pick when several images exist and none is named after the game ("several images … choose one with
  `image use NAME`") was not exercised on the board: one of the four was always named `sml`. It is three lines of
  `img_load`.
- The comparison with the lab mixes firmwares from different dates (Stage 1 before the sound unit, Stage 2 after
  GBRV-008). The Stage 2 rows are the like-for-like ones: same conditions and the same L2 size.

### What should be done in the future
- Stage 2 in images, if the 10-14% CPU-only gain matters (2-4% of a realistic frame): chaining as a pass over machine
  functions, with the chaining helpers and the entry routine in the firmware, reached through CALL relocations (GBRV-006
  design §3.2).
- Tag the lab `lab-final` now that this repository matches it on the board (ask first: it is a push to the lab's repo).
- `compiled_share` after `image use none` (above).

### Code review instructions
- `README.md`: the Status row and the Performance section. Check the numbers against this step's tables.
- `ttmp/…/scripts/05-board-sound-compare.py`: how it drives the board and the host and what it compares.
- To repeat on a board: `tools/board-lock.sh acquire ROLE`, flash, `put` each image, then `python3 -I tools/gbrv.py
  compare GAME 3000 compiled`, `… interp`, `python3 -I ttmp/…/scripts/05-board-sound-compare.py GAME`, and
  `python3 -I tools/gbrv.py bench sml,metroid2,sml2 3000 none,pie`.

### Technical details
- The bad images were made like this (offsets from `runtime/gb_image.h`):

  ```python
  code_off = struct.unpack_from('<I', b, 52)[0]; b[code_off + 100] ^= 1            # damaged
  off, ln = struct.unpack_from('<II', b, 36)                                         # abi string
  b[off + i : off + i + 8] = b';cyc=24;'; struct.pack_into('<I', b, 20, zlib.crc32(b[24:]))
  ```

- The code cache was at `0x4a000000` for every load, the first address of the executable alias that `esp_mmu_map`
  handed out.
- The ABI string starts `a=0;b=1;c=2;d=3;e=4;h=5;l=6;fz=7;fn=8;fh=9;fc=10;sp=12;pc=14`.
