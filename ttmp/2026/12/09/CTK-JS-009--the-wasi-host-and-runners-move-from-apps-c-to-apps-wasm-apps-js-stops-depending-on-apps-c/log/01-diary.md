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
