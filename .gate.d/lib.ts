// lib.ts — what several of this repository's gate scripts share. Not a numbered script, so the gate does not load it as
// one (load.ts): the scripts import it by name, `import { … } from '#gate/lib.ts'` (the root package.json maps #gate/*
// to .gate.d/*), so the same line works in a ticket's script linked as .local (tools/gate/docs/config-api.md §1.1).

import type { Arch, Expectation, Tier, Tool } from '@go-go-golems/ctk-gate';

/** node as the runners need it: the sources through the `ctk-source` condition, and a deep stack for the compilers */
export const NODE = ['node', '--conditions=ctk-source', '--stack-size=4000'];

/** what a hosted C program needs under $CTK_THIRD_PARTY (apps/c/libc/fetch.ts's pinned names; `npm run libc:fetch -w
 * apps/c` makes them): wasi-libc, ctk-c's C library since CTK-018; compiler-rt, for the clang reference's builtins
 * (apps/c/libc/reference.ts); libc-test, for wasi-libc's own suite */
export const WASI_LIBC = 'wasi-libc-wasi-sdk-34',
  COMPILER_RT = 'compiler-rt-18.1.8',
  LIBC_TEST = 'libc-test-18e28496';

/** the tiers of a suite every gate takes (a type-check is `quick` only: a workspace's tests type-check first) */
export const ALL: Tier[] = ['affected', 'full'];

/** the toolchains of a suite that compiles or links native code (a C compiler, the clang reference, gcc's builds, make) */
export const NATIVE_TOOLS: Tool[] = ['node', 'cc', 'clang', 'gcc', 'make'];

/** what reading this repository's gate configuration reads beyond .gate.d/: the real-world manifests and patches (the
 * suites and the data's pins) and the files that pin the other data (02-data.ts), apps/js's test262 pin
 * (46-js-front-end.ts), apps/qjs's QuickJS manifest, patch and test262 pin (47-qjs.ts), and apps/sqlite's SQLite manifest
 * and patch (48-sqlite.ts) */
export const GATE_READS = ['apps/jvm/conformance/jtreg.json', 'apps/c/realworld/*/manifest.json', 'apps/c/realworld/*/**/*.patch', 'apps/c/libc/fetch.ts', 'apps/wasm/src/spec/data.ts', 'apps/wasm/src/spec/ehdata.ts', 'apps/js/tools/node22.json', 'apps/js/tools/test262-pin.ts', 'apps/js/ladder/manifest.json', 'tools/bench-js/programs/octane.ts', 'apps/qjs/quickjs/manifest.json', 'apps/qjs/quickjs/*.patch', 'apps/qjs/tools/test262-pin.ts', 'apps/sqlite/sqlite/manifest.json', 'apps/sqlite/sqlite/*.patch'];

/** the runner of a workspace's tests per file and checks mode, the node:test reporter it loads, and the package.json node
 * reads beside them for their module type (tools/gate/node-tests.ts, CTK-JS-010): what a test/<ws> job runs from its
 * copy of the tree */
export const TEST_RUNNER = ['tools/gate/node-tests.ts', 'tools/gate/reporter.ts', 'tools/gate/package.json'];

/** every workspace's package.json: the gate reads the workspace graph */
export const WORKSPACE_PACKAGES = ['apps/*/package.json', 'os/*/package.json', 'logic/*/package.json', 'packages/*/package.json', 'tools/*/package.json'];

/** ctk-c as its runners read it: the compiler, its headers and its C library (the WASI host and the native runtime are
 * packages/run's since CTK-MID-001, read as a dependency) */
export const C_CORE = ['package.json', 'src/**', 'include/**', 'libc/**'];

export const at = (min: number): Expectation => ({ min });
export const byArch = (min: Partial<Record<Arch, number>>): Expectation => ({ min });
