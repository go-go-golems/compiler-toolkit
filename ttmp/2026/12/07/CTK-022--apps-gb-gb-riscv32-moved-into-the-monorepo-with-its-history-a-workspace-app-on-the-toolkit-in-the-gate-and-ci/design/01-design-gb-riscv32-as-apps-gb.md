---
Title: 'Design: gb-riscv32 as apps/gb'
Ticket: CTK-022
Status: active
Topics:
    - gb
    - rv32
    - esp32-p4
DocType: design
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "gb-riscv32 moved into the monorepo as apps/gb: layout, history, ROMs, gate and CI; what is shared with the other P4 code later; lowering SM83 to mid"
LastUpdated: 2026-12-07T09:41:54.816742971-05:00
WhatFor: ""
WhenToUse: ""
---
# Design: gb-riscv32 as apps/gb

## Why

The user, asked whether gb-riscv32 should move into this repository as an app ("ok, do you think we should move
gb-riscv32 into this repsitory as an app as well (the other repo is an experimet)"), answered "yes" to moving it as
`apps/gb`, for three reasons: it can then use mid's optimizer and the RV32 backend from the workspace, which are not on
npm; there is one P4 platform to share instead of two firmwares; and the gate covers it.

This ticket is the move: the code with its history, a workspace app on the workspace toolkit, the ROM arrangement, the
gate and CI, and one check on the board. Using mid and the shared backend is a follow-up (below), as are sharing the
P4 firmware and converting to TypeScript.

## Layout

`apps/gb/` is gb-riscv32's tree as it was, minus what the monorepo provides:

| gb-riscv32 | here |
|---|---|
| `compiler/`, `runtime/`, `host/`, `firmware/`, `tests/`, `tools/`, `docs/`, `games.json`, `Makefile`, `README.md`, `LICENSE`, `NOTICE` | `apps/gb/` (same paths) |
| `AGENTS.md` | `apps/gb/AGENTS.md`, reduced to what is particular to the app (ROMs, the board); the root's rules apply |
| `package.json` (`gb-riscv32`, toolkit `0.1.0` from npm) | `apps/gb/package.json`, `@go-go-golems/ctk-gb` (private), toolkit `*` through the workspace |
| `package-lock.json` | removed: the root lockfile |
| `.github/workflows/ci.yml` | removed: its jobs are in the root `.github/workflows/test.yml` |
| `.gitignore` | ROM rules in the root `.gitignore` (whole tree); build outputs in `apps/gb/.gitignore` |
| `ttmp/2026/12/05/GBRV-012--*` | `ttmp/2026/12/05/GBRV-012--*` (the root's docmgr tree, same date) |
| `.ttmp.yaml`, `ttmp/_templates`, `ttmp/_guidelines`, `ttmp/vocabulary.yaml` | removed: identical to the root's |

The app is TypeScript since GBRV-013 (gb-riscv32's PR #1, merged here after the first import; see "History"). Every
node invocation runs with `--conditions=ctk-source` (the toolkit's TypeScript sources, as the other apps): the npm
scripts, and `NODE` in the Makefile. `npm run check` is `tsc -p tsconfig.json` with `customConditions: ["ctk-source"]`,
what the gate's `typecheck/apps/gb` runs; `npm test` runs it first. (Before GBRV-013 came in, a `tools/check.mjs` that
loaded every module stood in for it.)

## History

gb-riscv32's 11 commits come along, rewritten under `apps/gb/`: a scratch clone of the local checkout
(`git clone --no-local`), `git filter-repo --to-subdirectory-filter apps/gb` there, then a merge with
`--allow-unrelated-histories`. `git log -- apps/gb` shows all 11, and `git log --follow` works per file.
`git subtree add` was not used: it keeps the commits with their paths at the root, so `git log -- apps/gb` would show
only the merge.

The rewrite changes every hash. Hashes quoted in GBRV-012's diary and `apps/gb/docs/provenance.md` are the original
repository's; the map (from filter-repo's `commit-map`):

| gb-riscv32 | here | |
|---|---|---|
| 4d64efd | 9180018 | skeleton, golden tables |
| 4a646c4 | aa2f441 | phase 3: runtime, host emulator |
| d218d47 | 7ad1fe5 | phase 4: the compiler on the published toolkit |
| 4187d72 | f7efbf3 | phase 5: code images |
| ca7f0b3 | c6105e9 | phase 6: the firmware |
| 2e56677 | 7d99d68 | phase 7: docs, CI |
| 3b58c5a | eb8b30c | clean-up: lab code out |
| ed1cef9 | ec90a18 | compiler clean-up |
| eb65c6a | bd81992 | CI on actions v7 |
| b46ed1a | f926cfb | phase 8: validated on the board |
| 1e32fdf | 506e996 | diary Step 11 (gb-riscv32's main) |

**GBRV-013**, gb-riscv32's open PR #1 (branch `gbrv-013/typescript`, 27 commits: the compiler, tests and tools in
TypeScript, the same machine code), came second, the same way: fetched from origin into a scratch clone, rewritten with
the same filter (main's part maps onto the commits already here: 1e32fdf → 506e996 is the merge base), and merged
(5986abe), its conflicts resolved by re-applying CTK-022's changes on the TypeScript files. Its commits: gbrv-013's
1a3b4b6 (its first) → b990278 here, e9f6bd5 (its head) → b0459f0; the full map is filter-repo's `commit-map`
(the diary, Step 6). `git log -- apps/gb` shows all 38 plus CTK-022's own.

**GBRV-012** and **GBRV-013** moved to the root `ttmp/` with their date (`ttmp/2026/12/05/`), not kept under `apps/gb/ttmp`: one docmgr
root (`docmgr ticket list` finds it beside the CTK tickets), and the gate's ticket rule (`select.ts`: a file in a
ticket folder reaches the workspaces that name it) applies to it like any other ticket. Its vocabulary and templates
were the root's defaults, so nothing else needed merging.

## ROMs

The commercial ROMs never enter git: `*.gb`, `*.gbc`, `*.sav` and `roms` are in the root `.gitignore`, for the whole
tree. Nothing derived from their bytes is committed (profiles, records and images are under `apps/gb/build/`); the
golden tables hold only CRCs, sizes and counts.

Where they are: `apps/gb/tools/roms.ts` (and the same lookup in `tools/gbrv.py`) takes the first directory of
`$GB_ROMS`, `$CTK_THIRD_PARTY/gb-roms`, and `_third_party/gb-roms` beside the checkout (apps/c's default third-party
directory) that exists. `tools/inputs.ts` (`readGame`, and `checkedGame` for the checks), `tools/train.sh` and `tools/golden-from-lab.ts` use
it; `tools/fw-build.sh` passes it to the firmware build as `GBRV_ROMS` (the firmware embeds
the ROMs; without the directory it embeds none, as in CI). The old in-tree `roms` link is gone (still ignored).

The checks on the games skip a game whose ROM is missing, with a line saying why and where they looked;
`--require-roms` (the gate's) makes that an error. They train a game first when it has no profiles.

Copies: the laptop's `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/gb-roms/` (beside the
worktrees) and uu's `~/ctk-uu/_third_party/gb-roms/` (`$CTK_THIRD_PARTY` there), read-only files, sha256-identical to
gb-riscv32's `roms/` (a link to the lab's). bling has none: the ROM suite runs on x86-64 only.

## Gate and CI

`tools/gate/suites.ts`:

- `test/apps/gb` (and `typecheck/apps/gb`, the quick tier's `npm run check`, tsc): `npm test`, 11 tests since GBRV-013
  (7 before), with the toolkit's checks off and on (gb-riscv32 ran them off only).
- `gb/cpu-test`, `gb/pie-test`: `make cpu-test` (1,462,272 vectors against the SM83 specification) and `make pie-test`;
  each a few seconds.
- `gb/image-check`: `npm run image-check -- --require-roms`, data `gb-roms`: trains the three games and checks each
  image placed by the C loader at three bases against direct encoding.
- Not gated: `npm run golden`. It requires every region's machine code to equal the lab's tables, and this repository
  gates correct output, never identical output (root `AGENTS.md`, "Gates"): a toolkit change for another target may
  change gb's code without breaking it. It stays as the diagnostic of which regions changed. The behavioural check of
  compiled code is the board's `tools/gbrv.py compare` (a host-side one is a follow-up).

`.github/workflows/test.yml`: the `test` job's `npm test` now includes apps/gb's; two steps add the generated
interpreter's freshness check and `make host`, `make cpu-test`, `make pie-test`; a new job `gb-firmware` builds the
firmware in `espressif/idf:v5.4.2` (no ROMs: the firmware embeds none; the build checks the compiler's `gb_t` layout
file against the firmware's). The ROM checks do not run in CI.

## Later

Notes only; none of this is in CTK-022.

- **The P4 platform, shared.** Three firmwares now drive the same PicoCalc: `apps/gb/firmware` (LCD, keyboard, sound,
  SD card, console, the image engine and code cache), `apps/wasm/p4/firmware` (the Wasm engines and benchmarks, its own
  console) and Doom's (`apps/c/realworld/doom/p4/{ctkdoom,gccdoom}`). Their board code (the ST7789 LCD over SPI, the
  I2C keyboard, I2S sound, the SD card, the UART console protocol, the executable PSRAM mapping, the board lease) can
  become one ESP-IDF component, say `packages/p4` or `platform/p4`, with each app a thin `main`. Same partition table
  (the user's `/files` must survive every one). gb's image engine (check, relocate, cache-sync an RV32 code blob) is
  what a Wasm or C image loader on the P4 would need too.
- **gb on mid.** Lower SM83 regions to mid (packages/mid) instead of gb's own Host IR, then use the shared optimizer and
  the workspace's RV32 backend (packages/rv32) instead of `compiler/hir/passes.js` and `compiler/rv32/`. The SM83
  semantics (`compiler/sem`, `compiler/sm83/spec.js`) and region discovery stay; the gb runtime's ABI (`gb_abi.h`: the
  `gb_t` fields compiled code reads, `gb_read_slow`/`gb_write_slow`, the exit protocol) becomes a mid module
  description. The gate then is behaviour, since the code will differ: a host-side check that runs each region's
  compiled code (the workspace's RV32 emulator) against the interpreter on the training runs, plus the board's
  `compare`.
- **A host-side behavioural gate** for compiled code, before mid: run images on packages/rv32's emulator against the
  host interpreter's frame hashes, so that the gate (and CI, with a free test ROM) checks compiled code without the board.
- **gb-riscv32 on GitHub**: archiving it or pointing its README here is the user's decision.
