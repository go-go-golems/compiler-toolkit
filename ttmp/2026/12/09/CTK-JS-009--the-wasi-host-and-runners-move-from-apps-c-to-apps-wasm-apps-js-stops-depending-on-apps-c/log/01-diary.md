---
Title: Diary
Ticket: CTK-JS-009
Status: active
Topics:
    - compiler
    - javascript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Diary of CTK-JS-009: moving the WASI host and runners from apps/c to apps/wasm."
LastUpdated: 2026-12-09T01:12:24.489730541-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

Entries oldest first.

## 2026-12-09 — the request, and the plans before the move

The coordinator's brief, with the user's request quoted in it:

> ## The user's request
> I proposed (quoted): "move the four files into apps/wasm and export them as `@go-go-golems/ctk-wasm/wasi`, `/run/interp` and `/run/native`; update the 25 apps/c files, apps/js and apps/workbench; drop apps/js's dependency on ctk-c, with no shims, per AGENTS.md; update the gate tests that list what apps/c reaches." The user answered: "yes".

Worktree `compiler-toolkit-wt/js-009`, branch `ctk-js-009/wasi-runners` at 559cb09 (origin/main 71681a1 plus the
ticket commit).

What I read: the ticket's index.md, AGENTS.md, `apps/c/src/run/*.ts`, the three package.json files, `apps/js/src/engines.ts`,
every importer (`git grep` for `run/wasi-host`, `run/interp`, `run/native`, `run/profile`, `NATIVE_OUT`,
`WASI_HOST_SRC`, `MidProgram`), `.gate.d/` (lib.ts's `C_CORE`, 30, 36, 10, 90), `tools/gate/test/plan.test.ts` and
`same-plans.test.ts`, the cli doc for `plan --changed`.

Findings that shaped the design doc (design-doc/01):

- `native.ts` builds `apps/c/native/wasi-host.c`, which includes apps/wasm's `runtime.h`: it has to move with
  `native.ts` (to `apps/wasm/src/native/`), or apps/wasm would read an apps/c file.
- `profile.ts` is also used by `test-host.ts`, `rv32emu.ts` (they stay) and `test/profile.test.ts`: a fourth export,
  `./run/profile`.
- apps/wasm already has `Compiled` = `{ module, ir, features }`; `MidProgram` becomes `Compiled & { profile? }` there.
- apps/workbench has no direct dependency on ctk-wasm today; it gets one.
- No "collector stress" suite exists in `.gate.d/` on this tree (`grep -n stress .gate.d/*.ts` finds only the
  MicroPython gcstress comments in 36-suites-realworld.ts); the brief's mention is presumably another branch's.

### The plans before the change

`npm run -s gate -- plan test --base 71681a1 --changed apps/c/src/front/parse.ts`:

```
plan test on tree 3b52cacfe988 against 71681a1: the checks of the workspaces it changed, at their quick variant: the package tests in both modes, apps/js's package ladder, and for a compiler change spec native and the bench checksums
  changed: apps/c
  request 1: test worktree: 8 demands, 8 items, about 20 core-minutes; expected about 3 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/c                             x64        1 item    3.0 min on 4  1a48883fab1b26d2?
    why: the type-check of every workspace the change reaches
    required    typecheck/apps/js                       x64        1 item       12 s on 1  81e9b6784ec31489?
    required    typecheck/apps/workbench                x64        1 item       12 s on 1  45a0709d099edc68?
    required    typecheck/tools/bench                   x64        1 item       12 s on 1  3826d53d99f5b12b?
    why: apps/js's package ladder (the measure of its progress): real npm packages against node, interpreted and compiled whole
    required    ladder/js                               x64        1 item       18 s on 1  7836ae2c642273c7?
    required    ladder/js                               arm64      1 item       18 s on 1  b3b27ff3147e3c86?
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    required    bench                                   x64        1 item    1.6 min on 2  3becb4f9c8a9f70f?
    required    bench                                   arm64      1 item    1.6 min on 2  323eeda0600b6852?
```

`npm run -s gate -- plan test --base 71681a1 --changed apps/js/src/engines.ts`:

```
plan test on tree 3b52cacfe988 against 71681a1: the checks of the workspaces it changed, at their quick variant: the package tests in both modes, apps/js's package ladder, and for a compiler change spec native and the bench checksums
  changed: apps/js
  request 1: test worktree: 4 demands, 4 items, about 33 core-minutes; expected about 4 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/js                            x64        1 item    4.0 min on 4  d6711edae2210751?
    required    test/apps/js                            arm64      1 item    4.0 min on 4  6248f5b6c37416dd?
    why: apps/js's package ladder (the measure of its progress): real npm packages against node, interpreted and compiled whole
    required    ladder/js                               x64        1 item       18 s on 1  7836ae2c642273c7?
    required    ladder/js                               arm64      1 item       18 s on 1  b3b27ff3147e3c86?
```

At `checkpoint`, the apps/c-only change also plans `test/apps/js` (x64, arm64). At `pr`, an apps/js-only change
plans the real-world suites only as `recommended` under "the others, as far as the budget goes (their inputs did not
change)"; PR #46's case was an apps/js change that edited `apps/c/package.json`, which reaches them all.

## 2026-12-09 — the move (4ef8d8a), the gate's expectations (fb46d19)

Design doc committed first (6b0f9e0). Then `git mv` of the four TypeScript files to `apps/wasm/src/run/` and of
`apps/c/native/wasi-host.c` to `apps/wasm/src/native/`. Inside apps/wasm the moved files import `../runtime.ts` and
`../native/build.ts` (not the package's own name). `MidProgram` is `Compiled & { profile? }` in runtime.ts; apps/c's
`Lowered` extends it and apps/c's index no longer exports it (the workbench's `ctk.ts` and tools/bench's `kernels.ts`
import it from ctk-wasm). Importers were rewritten with a small python script over `git grep -l` (20 files), then by
hand: `apps/c/src/run/memdir.ts` (its `./wasi-host.ts` was not in the grep's patterns), `tools/bench/programs.ts`
(a relative `../../apps/c/src/run/native.ts`), apps/js's `engines.ts`, the workbench's two workers and libc test.
Doom's page server read the host by a relative path into apps/c; it now uses
`fileURLToPath(import.meta.resolve('@go-go-golems/ctk-wasm/wasi'))`, checked:

```
$ cd apps/c && node -e "console.log(import.meta.resolve('@go-go-golems/ctk-wasm/wasi'))" --input-type=module
file:///home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-009/apps/wasm/src/run/wasi-host.ts
```

`npm install` changed package-lock.json by two lines (apps/js loses ctk-c, apps/workbench gains ctk-wasm).
`npx tsc -p tsconfig.json` is clean in apps/wasm, apps/c, apps/js, apps/workbench and tools/bench.
`git grep -n "@go-go-golems/ctk-c" apps/js` prints nothing (exit 1).

Local check of the runner tests (laptop, as AGENTS.md's "run your own tests"):
`node --conditions=ctk-source --stack-size=4000 --test test/native.test.ts test/profile.test.ts test/wasi-fs.test.ts test/rv32emu.test.ts test/link.test.ts`
in apps/c: `pass 58`, `fail 0` (4:22). The native host was built into `apps/wasm/out/wasi/`.

tools/gate's tests then failed twice (`npm test` in tools/gate: `fail 2`), both expected:

- plan.test.ts `#26` (an apps/c-only PR): `+ 'bench t:apps/c tc:apps/workbench tc:tools/bench'` against
  `- 'bench ladder/js t:apps/c tc:apps/js tc:apps/workbench tc:tools/bench'`: apps/js is no longer reached. Updated
  its `test` and `checkpoint` (checkpoint drops `ladder/js` and `t:apps/js`).
- same-plans.test.ts: `corpus/c-testsuite#engine=interp`'s inputs lost `'apps/c/native/**'` (C_CORE). Added
  difference 8 (normalized out, and asserted in "the differences the move meant are the only ones").

After: `node --conditions=ctk-source --test test/plan.test.ts test/same-plans.test.ts`: `pass 30`.

### The plans after the change

`npm run -s gate -- plan test --base 71681a1 --changed apps/c/src/front/parse.ts`:

```
plan test on tree 059c3b04d843 against 71681a1: the checks of the workspaces it changed, at their quick variant: the package tests in both modes, apps/js's package ladder, and for a compiler change spec native and the bench checksums
  changed: apps/c
  request 1: test worktree: 5 demands, 5 items, about 19 core-minutes; expected about 3 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/c                             x64        1 item    3.0 min on 4  18bde2f34ed98f16?
    why: the type-check of every workspace the change reaches
    required    typecheck/apps/workbench                x64        1 item       12 s on 1  13a4e6cbbe8074f8?
    required    typecheck/tools/bench                   x64        1 item       12 s on 1  183ce5f5af8eb809?
    why: for a compiler change: the spec suites natively and the benchmarks' checksums
    required    bench                                   x64        1 item    1.6 min on 2  78c18b096e2fd615?
    required    bench                                   arm64      1 item    1.6 min on 2  276c4dec95d68d35?
```

`npm run -s gate -- plan test --base 71681a1 --changed apps/js/src/engines.ts`:

```
plan test on tree 059c3b04d843 against 71681a1: the checks of the workspaces it changed, at their quick variant: the package tests in both modes, apps/js's package ladder, and for a compiler change spec native and the bench checksums
  changed: apps/js
  request 1: test worktree: 4 demands, 4 items, about 33 core-minutes; expected about 4 min on idle hosts (configured times)
    why: the tests of the workspaces it changed, checks off and on
    required    test/apps/js                            x64        1 item    4.0 min on 4  54f5317c6ad51406?
    required    test/apps/js                            arm64      1 item    4.0 min on 4  897ecc7a2a4273da?
    why: apps/js's package ladder (the measure of its progress): real npm packages against node, interpreted and compiled whole
    required    ladder/js                               x64        1 item       18 s on 1  9ae88d3f6eb48341?
    required    ladder/js                               arm64      1 item       18 s on 1  b316cceedb25e660?
```

At `checkpoint`, the apps/c-only change no longer plans `test/apps/js` or `ladder/js`; at `pr` they are only
`recommended` under "the others, as far as the budget goes". The apps/js-only change plans no `realworld*` suite at
`test` or `checkpoint`; at `pr` all 25 real-world lines are `recommended` (the "rest" row), none required — as before for
this file. What changes for apps/js is that it never edits apps/c's package.json again. Residual coupling: an apps/js
change that needs a *new* runner export would edit `apps/wasm/package.json`, which apps/c's suites read as a dependency;
the four exports cover what apps/js uses today.

Not found: the "collector stress suite" the brief names; `.gate.d/` on this tree has none.

## 2026-12-09 — `test` on the branch: r2473 PASS

`git push origin refs/heads/ctk-js-009/wasi-runners:refs/heads/ctk-js-009/wasi-runners`, then
`npm run -s gate -- test --base 71681a1 --detach` → `submitted r2473: test ctk-js-009/wasi-runners: 827 items`.
The lockfile changed, so it type-checks every workspace. It queued about 5 minutes behind a timing request (r2471).
My first `timeout 590 npm run -s gate -- wait r2473 | tail -40` was cut by the `timeout` at 826 of 827 items (exit 0
from `tail`, not a verdict); `npm run -s gate -- status r2473` still said ACTIVE, so I waited again:

```
PASS  test ctk-js-009/wasi-runners (r2473) on tree 059c3b04d843ea1f after 10:43: 827 items, 827 run, 0 shared, 0 already proven
pass  test/apps/c @x64                     uu        checks-off 223 (1 skipped), checks-on 223 (1 skipped)
pass  test/apps/wasm @x64                  uu        checks-off 276 (2 skipped), checks-on 276 (2 skipped)
pass  test/apps/wasm @arm64                bling     checks-off 278, checks-on 278
pass  test/apps/js @x64                    uu        checks-off 306, checks-on 306
pass  test/apps/js @arm64                  bling     checks-off 306, checks-on 306
pass  test/apps/workbench @x64             uu        checks-off 16, checks-on 16
pass  test/tools/bench @x64                uu        checks-off 4
pass  test/tools/gate @x64                 uu        checks-off 253 (5 skipped)
pass  ladder/js @x64 / @arm64                        interp 7
pass  spec/native @x64 / @arm64                      v1 18830 (430 skipped), v2 52811 (1112 skipped), eh 205 (9 skipped)
pass  bench @x64 / @arm64                            13 per build
(and the nine type-checks: ok)
```

## 2026-12-09 — `checkpoint` on the final tree: r2497 PASS

`npm run -s gate -- checkpoint --base 71681a1 --detach` → `submitted r2497: checkpoint ctk-js-009/wasi-runners: 3366
items` (tree be4a88edef88c7f9 at HEAD 8e56a8c, the diary commit after fb46d19; ttmp/ is no suite's input). Two of my
`timeout 580 … wait r2497` calls ran out (exit 124) while zstd ran; the third returned:

```
PASS  checkpoint ctk-js-009/wasi-runners (r2497) on tree be4a88edef88c7f9 after 10:40: 3366 items, 2548 run, 0 shared, 818 already proven
pass  test/apps/c @x64          checks-off 223 (1 skipped), checks-on 223 (1 skipped)
pass  test/apps/wasm @x64       checks-off 276 (2 skipped), checks-on 276 (2 skipped);  @arm64 278, 278
pass  test/apps/js @x64/@arm64  checks-off 306, checks-on 306
pass  test/apps/workbench @x64  checks-off 16, checks-on 16
pass  test/tools/bench 4, test/tools/gate 253 (5 skipped), every other workspace's tests
pass  ladder/js @x64/@arm64     interp 7
pass  spec/native, spec/native-checked @x64/@arm64   v1 18830, v2 52811, eh 205
pass  corpus/c-testsuite/native 219 (1 known), corpus/torture/native 1518 (126 known), libc-test/native 120
pass  bench @x64/@arm64         13 per build
pass  realworld/doom/native 8+9 ref, lua 8+35 ref, sqlite 4+5 ref, zstd 14+14 ref
```

The real-world suites ran once, as the brief expected (the move changes apps/c's sources and apps/wasm's).

### For the branches that merge this

- CTK-JS-008 (`ctk-js-008/bench`): `tools/bench/js.ts` imports `@go-go-golems/ctk-c/run/native` → `@go-go-golems/ctk-wasm/run/native`.
- CTK-JS-005 (`ctk-js-005/collector`): its `stress/js-gc` suite (`when: 'reached'` at checkpoint) is the "collector
  stress suite"; an apps/c-only change no longer reaches it. Its plan.test.ts edits conflict with case #26 here: #26
  becomes `test: 'bench t:apps/c tc:apps/workbench tc:tools/bench'`, `checkpoint:` without `stress/js-gc`, `t:apps/js`,
  `ladder/js`. Every other case keeps its `stress/js-gc`.
- All four (004, 005, 006, 008): `apps/js/src/engines.ts`, the workbench workers and libc test, `tools/bench/programs.ts`
  and `kernels.ts` have the old import lines from main; git takes this branch's lines unless they edited them.
  Anything new must import from `@go-go-golems/ctk-wasm/{wasi,run/interp,run/native,run/profile}` and `MidProgram` from
  `@go-go-golems/ctk-wasm`; apps/js must not re-add `@go-go-golems/ctk-c`.
