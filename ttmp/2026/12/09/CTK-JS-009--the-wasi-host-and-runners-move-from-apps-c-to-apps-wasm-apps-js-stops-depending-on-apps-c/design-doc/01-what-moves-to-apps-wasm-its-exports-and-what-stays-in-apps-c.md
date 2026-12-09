---
Title: What moves to apps/wasm, its exports, and what stays in apps/c
Ticket: CTK-JS-009
Status: active
Topics:
    - compiler
    - javascript
    - wasm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The WASI host, its interpreter and native runners, the profile reader and the native C host move from apps/c to apps/wasm under src/run/ and src/native/; exports ./wasi, ./run/interp, ./run/native, ./run/profile; MidProgram moves to apps/wasm's runtime.ts."
LastUpdated: 2026-12-09T01:12:23.630390486-05:00
WhatFor: ""
WhenToUse: ""
---

# What moves to apps/wasm, its exports, and what stays in apps/c

## The problem

apps/js depends on apps/c (`@go-go-golems/ctk-c`) only to run a compiled program as a WASI command. That makes every
apps/c change reach apps/js in the gate (its tests, `ladder/js`, its type-check), and an apps/js change that needs
another export edits `apps/c/package.json`, an input of every real-world suite. The layer is not C's: it runs a Wasm
module (in mid) on an engine with WASI preview 1, which is apps/wasm's job. The decision to move it into apps/wasm
(not a new package) is the ticket's (index.md, the user's "yes", 2026-12-09).

## What moves

| from (apps/c) | to (apps/wasm) | export |
|---|---|---|
| `src/run/wasi-host.ts` | `src/run/wasi-host.ts` | `@go-go-golems/ctk-wasm/wasi` (node-free) |
| `src/run/interp.ts` | `src/run/interp.ts` | `@go-go-golems/ctk-wasm/run/interp` (node-free) |
| `src/run/native.ts` | `src/run/native.ts` | `@go-go-golems/ctk-wasm/run/native` (node: `cc`, child processes) |
| `src/run/profile.ts` | `src/run/profile.ts` | `@go-go-golems/ctk-wasm/run/profile` (node-free) |
| `native/wasi-host.c` | `src/native/wasi-host.c` | (a source `run/native` builds; `WASI_HOST_SRC`) |
| `MidProgram` in `src/lower/lower.ts` | `MidProgram` in `src/runtime.ts`, beside `Compiled` | `@go-go-golems/ctk-wasm` (type) |

Files keep their names (git sees renames; review and blame follow). The exports:

- `./wasi` is the host, the name the proposal gave it. It is node-free and imports only types, so the workbench's
  workers and Doom's page import it in a browser.
- `./run/interp` (`runWasi`) and `./run/native` (`buildWasiHost`, `compileNative`, `runNative`, `hostFlags`,
  `WASI_HOST_SRC`, `NATIVE_OUT`) as proposed. `run/native` stays its own export so a browser bundle never pulls node in.
- `./run/profile` is a fourth export the proposal did not name: apps/c's `test-host.ts` and `rv32emu.ts` and its
  `-fprofile` test read the counters with `profileFuncs` and `profileOf` too, and they stay in apps/c (below).
  Folding it into `./wasi` would make the host module re-export what it does not define.

**The native C host.** `native.ts` builds `native/wasi-host.c`, which includes apps/wasm's `runtime.h` and links
`libctkwasm.so`. Left in apps/c, apps/wasm would build a file of apps/c's by path, a dependency apps/wasm must not have.
It moves next to `runtime.c` and the spec host `host.c` in `src/native/` (`NATIVE_SRC`), so `-I${NATIVE_SRC}` and the
rebuild check read one directory. apps/c's `native/` directory is then empty and goes, with `native/**` in the gate's
`C_CORE` and `native/` in apps/c's `files`: apps/c's suites read the C host as part of apps/wasm's sources (the gate's
workspace closure), as they read `runtime.c` today.

**Where native builds go.** `NATIVE_OUT` was `apps/c/out/native`; it becomes `apps/wasm/out/wasi` (apps/wasm's `out/`
is ignored already). Not `out/native`, which the spec runner and apps/wasm's tests use: one directory per user keeps a
spec run and a C run from racing on more than the runtime they share. The host binary keeps its name, `ctkc-wasi`
(the bench, the real-world harness and the Doom host know it).

## The type the runners take

The runners took apps/c's `MidProgram`, `{ module, ir, features, profile? }`, which has nothing of C in it. apps/wasm
already has its first three fields as `Compiled` (what `instantiate` takes), so it becomes, in `src/runtime.ts`:

```ts
/** a program in mid as the WASI runners take it: a module to instantiate, and -fprofile's counters when it has them */
export interface MidProgram extends Compiled {
  profile?: ProfileLayout;
}
```

exported from `@go-go-golems/ctk-wasm` as a type. The name stays, so no caller changes beyond its import. apps/c's
`Lowered` extends it (`import type { MidProgram } from '@go-go-golems/ctk-wasm'` in `lower.ts`); apps/c's index stops
exporting `MidProgram` (no re-exports), and its users (`src/index.ts`'s `wasmBinary`, `run/midfile.ts`,
`run/test-host.ts`, `run/rv32emu.ts`, `realworld/doom/build.ts`, the workbench's `src/ctk.ts`, tools/bench's
`kernels.ts`) import it from ctk-wasm.

## What stays in apps/c, and why

- `run/test-host.ts`: the freestanding test programs' host (`putchar`, `print_*`): apps/c's tests' convention, not WASI.
- `run/rv32emu.ts`: the RV32 engine. It runs the WASI host on packages/rv32's emulator; moving it would make apps/wasm
  depend on `@go-go-golems/rv32`, and only apps/c uses it. It imports the host and profile from ctk-wasm.
- `run/memdir.ts`: a host directory loaded into a `MemFS` and written back (node), used by apps/c's CLI and harnesses.
- `run/midfile.ts`: a program in mid's text format between processes (node), apps/c's real-world harness and bench.

These may move later if another app needs them; nothing in apps/js does today.

## Imports inside the moved code

None reaches apps/c: `wasi-host.ts` imports types from ctk-mid and `Instance` (now `../runtime.ts`), `profile.ts`
ctk-mid, `interp.ts` the host, profile and `../runtime.ts`, `native.ts` node, `../native/build.ts` and `MidProgram`.
Inside apps/wasm they import by relative path (the package does not import itself).

## The changes, by app

- **apps/wasm**: the five files, `MidProgram`, four exports in `package.json`, the README (a section on running WASI
  commands), and the moved files' tests stay where they are (apps/c's tests exercise them through C programs; apps/js's
  whole-program tests through JS).
- **apps/c**: about 25 importers move to `@go-go-golems/ctk-wasm/{wasi,run/interp,run/native,run/profile}`; the three
  exports and `native/` go from `package.json`; Doom's page serves the host from `import.meta.resolve('@go-go-golems/ctk-wasm/wasi')`;
  the README's `run/` tree and docs/libc.md's engine table point at apps/wasm.
- **apps/js**: `src/engines.ts` imports ctk-wasm; `@go-go-golems/ctk-c` leaves its dependencies.
- **apps/workbench**: the workers and `test/libc.test.ts` import `@go-go-golems/ctk-wasm/wasi`; it gains a
  dependency on ctk-wasm (it had it only through ctk-c).
- **tools/bench**: `programs.ts` imports `run/native` from ctk-wasm, `kernels.ts` `MidProgram`.
- **The gate**: `C_CORE` loses `native/**`; the planner tests' recorded plans (`plan.test.ts`'s cases, same-plans)
  change where apps/c no longer reaches apps/js, each said in the commit.

## Alternatives

- **A new package under `packages/`**: the runners use apps/wasm's interpreter and native runtime, so the package would
  depend on an app. Rejected in the ticket.
- **Re-exports left in apps/c for a release**: AGENTS.md's refactor rule says replace directly; every importer is in
  this repository.
- **Keeping `wasi-host.c` in apps/c with `native.ts` taking its path**: every caller (apps/js, the bench) would then
  need apps/c to name the file, the coupling this ticket removes.
