# AGENTS.md — compiler-toolkit

This repository is an npm-workspaces monorepo:

- `packages/toolkit` is `@go-go-golems/compiler-toolkit`, a composable compiler toolkit with no runtime dependencies.
  It is the only package published to npm.
- `apps/` holds real compilers built on the toolkit, each its own package, private until it is named for publishing.
  They depend on the toolkit through the workspace link, so they always build against the toolkit in the same commit.

For the toolkit, read `packages/toolkit/README.md` first, then `packages/toolkit/docs/guide.md` (the manual) and
`packages/toolkit/docs/design.md` (why it is shaped this way). Run `npm install` once at the root; `npm test` at the
root runs every workspace's tests. Node 22.18 or later: the code is TypeScript, and node runs it directly.

## Rules for the toolkit (`packages/toolkit`)

- **TypeScript, erasable only.** The sources are TypeScript that node can run by stripping the types
  (`erasableSyntaxOnly`: no enums, namespaces or parameter properties). A class field the constructor assigns is
  `declare`d, so the JavaScript stays what it was. `src/` is type-checked against plain ES2022 with no host types, so
  a Node-only API there is a type error.
- **Tests in both modes, on the sources and on the build.** `npm test` type-checks everything, then runs every test
  with the checks mode off and on (`TK_CHECKS=1`); both must end with `fail 0`. `npm run test:dist` builds `dist/`,
  type-checks the tests against its declarations and runs them on it. A change to `src/` comes with a test; a change
  to the types comes with a case in `test/types.test.ts` (`expect<Equal<…>>()`, or `@ts-expect-error` for what must
  be refused).
- **QuickJS compatibility.** The toolkit runs under QuickJS on an ESP32-P4. Do not use `structuredClone`,
  `Array.prototype.at`, or anything else that QuickJS lacks; keep imports one-line `import { … } from '…'` so
  `scripts/quickjs-check.mjs` can bundle them. Run `QJS=/path/to/qjs-run npm run test:quickjs` when `src/` changes.
- **No runtime dependencies.** The package has none; keep it that way unless a commit says why.
- **The guide is the reference.** A public function or option that changes is changed in `docs/guide.md` in the same
  commit. `docs/design.md` is the original design document: leave its decisions as written and add to them.
- **The public API is `src/index.ts`.** Anything not reachable from `tk` there, or exported from it as a class or a
  type, is internal.
- **Versions.** Semantic versioning; while 0.x, a minor version may break the API, and its commit says how. Releases
  follow "Releasing" in `packages/toolkit/README.md`; never publish from a working copy.

## Rules for the applications (`apps/`)

- An application uses the toolkit only through `@go-go-golems/compiler-toolkit` (the package name, never a relative
  path into `packages/toolkit`), as an outside user would. Applications are TypeScript too; they run against the
  toolkit's sources with `--conditions=ctk-source` (and `customConditions: ["ctk-source"]` in their tsconfig).
- A toolkit change an application needs goes into the toolkit with its own test, in the same PR when they belong
  together.
- An application's own tests run with `npm test` in its directory and from the root.

## Changing a compiler: correctness is the gate, not identical output

A change to a compiler (an optimization, a new pass, a backend change, a fix) must keep every program's behaviour
correct. It may change the generated code (assembler text, Wasm modules, object files, binaries) in any way. Never make
"the output stays byte-identical" a requirement, for your own work or in instructions to another agent: shared code
serves several targets, and freezing one target's output blocks improvements that would help it too.

- **What gates a change** is correctness, on every target or engine the change touches: the application's tests in
  both modes; its conformance and spec suites at their current counts (no new failures); differential tests against a
  reference; and the checksums or expected outputs of its benchmarks and example programs.
- **What is reported, not gated,** is speed and size. A change that plausibly moves them says so with measurements,
  taken with the application's documented protocol (timed runs on a quiet machine, a cycle model, a board), and the
  diary records them. A slower result is a finding to explain, not a failed gate.
- **Where:** the gates run on uu with `tools/uu/gates.sh` (counts in `tools/uu/gates.expected`); timed runs go
  through `tools/bench` on uu's reserved CPU (`tools/bench/uu.sh`), never on the laptop. `tools/uu/README.md` is the
  machine's protocol.
- **Which outputs changed** is a useful diagnostic (a script that lists the modules whose code differs before and
  after, with the reason for each), never a requirement.

## The diary

Work happens in docmgr tickets under `ttmp/` (`docmgr ticket create`, `docmgr doc add --doc-type log`). Each ticket
keeps a diary in `log/`, written as you go: what was asked (the request quoted verbatim the first time), what was done,
what failed with the exact command and error, and the commits. Never invent output. A subagent keeps its own diary
file in the ticket. `ttmp/` is not part of any npm package.
