---
Title: Diary
Ticket: CTK-JS-020
Status: active
Topics:
    - js
    - quickjs
    - compiler
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T21:07:25.015459823-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-11 — the request

The user, 2026-12-11, verbatim:

> ok, can you make a sideticket where we use quickjs + first futamura projection to create a JS compiler, alongside
> JS-019? that should work, right?

Earlier in the same conversation the user had asked:

> can we modify quickjs to compile its bytecode to our intermediate representation ? … for a full meta loop

> can we translate quickjs bytecode/VM/IR into our own IR with a compiler pass? why pass trough typescript?

The coordinator's brief: CTK-045 (branch `ctk-045/specialize`) builds the generic interpreter-specialization pass in
`packages/mid` (the intrinsics `ctk_specialize_on`, `ctk_assume_constant`, `ctk_assume_private`, the facts channel, the
per-copy check, on a toy interpreter); this ticket owns QuickJS. Phases: A, a design doc (where the compiler lives, the
build pipeline, binding bytecode to specialized code and the fallback, the annotations as a patch, the test plan, the
requirements on CTK-045); B, groundwork that does not need the pass (QuickJS on ctk-c with switch dispatch and no-op
annotation macros, a build-time bytecode dump, an engine entry that runs JS on ctk-c-compiled QuickJS natively, and a
test262 baseline for it, compared with node and with CTK-JS-019's apps/js number); C, with the pass, the integer and
control-flow subset specialized on apps/js's corpus, callgrind counts, code size and compile time; D, stop after B if
the pass is not usable, and say what it needs. Targeted tests while building, one narrowed native checkpoint at the end,
a mid-course note on what testing costs. The coordinator's explainer is copied into `sources/01-specialize-explainer.html`.

Worktree `compiler-toolkit-wt/js-020`, branch `ctk-js-020/quickjs-futamura` from origin/main 8be63b2.

## Step 1 — reading

Read AGENTS.md, the gate user guide ch. 1 and 8, the explainer, and QuickJS's real-world suite:
`apps/c/realworld/quickjs/manifest.json` (QuickJS 2026-06-04, `https://bellard.org/quickjs/quickjs-2026-06-04.tar.xz`,
sha256 `b376e839…ad2a`, fetched by `apps/c/realworld/fetch.ts` into `$CTK_THIRD_PARTY`, which for a worktree is
`compiler-toolkit-wt/_third_party/quickjs-2026-06-04`; the manifest may list `patches`, applied with `patch -p1`).
Findings that shape the design:

- QuickJS is already built with the switch: `ours:quickjs-wasm32.c` defines `__EMSCRIPTEN__` before including
  `quickjs.c`, which sets `DIRECT_DISPATCH 0` (ctk-c has no computed goto). Issue 2 of the brief is solved already.
- ctk-c's programs are wasm32 programs (ILP32): `quickjs.h` takes NaN-boxing there (`JSValue` is a `uint64_t`). The
  native engine compiles the mid program with ctk-backend and runs it under apps/wasm's native WASI host.
- `run-test262.c` ships in the QuickJS tarball: QuickJS's own test262 driver.
- State of the parallel branches at the start: `ctk-045/specialize` is at origin/main (8be63b2), no commits yet, no
  remote branch. `origin/ctk-js-019/front-end` (a0da077) has `apps/js/tools/test262.ts` (pinned test262 commit
  `380d42b73e4b`, `test/language` less `module` and `async` tests, ign 9,688 of 18,229), tied to apps/js's engines by
  its imports.



## Closing

Stopped by the coordinator: the user re-scoped to a guide first, then a build agent. The guide and its diary are
`design-doc/01-intern-guide-quickjs-futamura.md` and `log/02-guide-diary.md`.
