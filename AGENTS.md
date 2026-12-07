# AGENTS.md — compiler-toolkit

The goal is a compiler toolkit that supports many kinds of compiler (front ends for different languages, different
binary backends, and beyond the traditional arrangement) and makes it easy to iterate on optimizations, IRs and whole
compiler architectures. Every target, RV32 and the ESP32-P4 included, is one backend among several, not the
destination (README.md).

An npm-workspaces monorepo:

- `packages/toolkit` is `@go-go-golems/compiler-toolkit`, the toolkit: no runtime dependencies, the only package
  published to npm.
- `apps/` holds compilers built on it, each a private package until named for publishing. They link the toolkit
  through the workspace, so they always build against the toolkit in the same commit.

Read `packages/toolkit/README.md`, then `docs/guide.md` (the manual) and `docs/design.md` (why it is shaped this way).
Run `npm install` once at the root; `npm test` there runs every workspace. Node 22.18+ runs the TypeScript directly.

## The toolkit (`packages/toolkit`)

- **Erasable TypeScript only** (`erasableSyntaxOnly`: no enums, namespaces or parameter properties); a field the
  constructor assigns is `declare`d. `src/` type-checks against plain ES2022 with no host types, so a Node-only API
  there is an error.
- **Tests in both modes.** `npm test` type-checks, then runs every test with `TK_CHECKS` off and on; both end with
  `fail 0`. `npm run test:dist` builds `dist/` and runs the tests against it and its declarations. A change to `src/`
  comes with a test; a type change with a case in `test/types.test.ts` (`expect<Equal<…>>()`, or `@ts-expect-error`).
- **QuickJS-compatible** (it runs on an ESP32-P4): nothing QuickJS lacks (`structuredClone`, `Array.prototype.at`, …),
  and one-line `import { … } from '…'` so `scripts/quickjs-check.mjs` can bundle. When `src/` changes, run
  `QJS=/path/to/qjs-run npm run test:quickjs`.
- **No runtime dependencies** unless a commit says why.
- **The guide is the reference:** a changed public function or option changes `docs/guide.md` in the same commit.
  `docs/design.md` is the original design: add to its decisions, don't rewrite them.
- **The public API is `src/index.ts`:** what is reachable from `tk`, or exported there as a class or type. The rest is
  internal.
- **Semver.** In 0.x a minor version may break the API, and its commit says how. Release as "Releasing" in the README
  describes; never publish from a working copy.

## The applications (`apps/`)

- Use the toolkit only as `@go-go-golems/compiler-toolkit`, never through a relative path. Apps run against its sources
  with `--conditions=ctk-source` (`customConditions: ["ctk-source"]` in their tsconfig).
- A toolkit change an app needs goes into the toolkit with its own test, in the same PR when they belong together.
- `npm test` runs an app's tests, in its directory or from the root.

## Gates: correct output, not identical output

A compiler change may change the generated code (assembly, Wasm, binaries) in any way; it must keep every program's
behaviour correct. Never require byte-identical output, of your own work or another agent's: shared code serves
several targets, and freezing one target's output blocks improvements for all of them.

- **Gated:** correctness on every target and engine the change touches: the app's tests in both modes, its conformance
  and spec suites at their current counts, differential tests against a reference, benchmark and example checksums.
- **Reported, not gated:** speed and size, measured with the app's documented protocol and recorded in the diary. A
  slowdown is a finding to explain.
- **Where:** `npm run gate -- full` runs every gate at once on uu (x86-64) and bling (AArch64), from any worktree
  ([`tools/gate`](tools/gate); the expected counts are in `tools/gate/suites.ts`); `npm run gate` alone is the quick
  check on the laptop. Timed runs go through `tools/bench/uu.sh` on uu's reserved CPU, never on the laptop.
  `tools/uu/README.md` is uu's protocol.
- **How much to run:** uu and bling are shared, so test what your change reaches, not everything:
  - native only by default: the interpreter and the RV32 emulator are the slow engines, run only when the user asks
    for them (`npm run gate -- … --engines interp,rv32emu`; the harness and corpus scripts take `--engines` too). "skip
    the rv32 emulator and interpreter unless explicitly requested", "native only by default" (the user, 2026-12-07);
  - while working, run your own tests, then `npm run gate -- affected --base <the commit your branch started from>`;
    `--base` keeps a parent branch's changes out of the selection;
  - run the full gate once per pull request, on its final tree. Never run it after every edit, and never repeat a full
    suite another agent is running on nearly the same tree;
  - run long jobs on uu or bling detached (`setsid nohup`, output to files), since an ssh-attached job dies with its
    connection;
  - wait for them with a background notification, not a polling loop.
- **Which outputs changed** is a diagnostic, never a requirement.

## Refactors: the end result is gated, not each step

The gates apply to what lands on `main`. On a work branch, a refactor, cleanup or migration may break correctness or
speed along the way ("we care about end results, not correctness or performance at each step", the user, 2026-12-06).

- Don't keep old paths, flags or shims alive just to stay green: replace directly, and delete the old code in the same
  work. Prefer simple, composable code to preserving every old option.
- The pull request passes every gate, says so, and is measured where speed or size can change.
- Briefs to other agents state this rule and the gates the result must pass.

## The diary

Work happens in docmgr tickets under `ttmp/` (`docmgr ticket create`, `docmgr doc add --doc-type log`). Each ticket's
`log/` holds a diary written as you go: the request (verbatim the first time), what was done, what failed with the exact
command and error, and the commits. Never invent output. Each subagent keeps its own diary file. `ttmp/` is in no npm
package.
