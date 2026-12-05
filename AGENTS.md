# AGENTS.md — compiler-toolkit

This repository is an npm-workspaces monorepo:

- `packages/toolkit` is `@go-go-golems/compiler-toolkit`, a composable compiler toolkit with no runtime dependencies.
  It is the only package published to npm.
- `apps/` holds real compilers built on the toolkit, each its own package, private until it is named for publishing.
  They depend on the toolkit through the workspace link, so they always build against the toolkit in the same commit.

For the toolkit, read `packages/toolkit/README.md` first, then `packages/toolkit/docs/guide.md` (the manual) and
`packages/toolkit/docs/design.md` (why it is shaped this way). Run `npm install` once at the root; `npm test` at the
root runs every workspace's tests.

## Rules for the toolkit (`packages/toolkit`)

- **Tests in both modes.** `npm test` runs every test with the checks mode off and on (`TK_CHECKS=1`); both must end
  with `fail 0`. A change to `src/` comes with a test.
- **QuickJS compatibility.** The toolkit runs under QuickJS on an ESP32-P4. Do not use `structuredClone`,
  `Array.prototype.at`, or anything else that QuickJS lacks; keep imports one-line `import { … } from '…'` so
  `scripts/quickjs-check.mjs` can bundle them. Run `QJS=/path/to/qjs-run npm run test:quickjs` when `src/` changes.
- **No runtime dependencies.** The package has none; keep it that way unless a commit says why.
- **The guide is the reference.** A public function or option that changes is changed in `docs/guide.md` in the same
  commit. `docs/design.md` is the original design document: leave its decisions as written and add to them.
- **The public API is `src/index.js`.** Anything not reachable from `tk` there is internal.
- **Versions.** Semantic versioning; while 0.x, a minor version may break the API, and its commit says how. Releases
  follow "Releasing" in `packages/toolkit/README.md`; never publish from a working copy.

## Rules for the applications (`apps/`)

- An application uses the toolkit only through `@go-go-golems/compiler-toolkit` (the package name, never a relative
  path into `packages/toolkit`), as an outside user would.
- A toolkit change an application needs goes into the toolkit with its own test, in the same PR when they belong
  together.
- An application's own tests run with `npm test` in its directory and from the root.

## The diary

Work happens in docmgr tickets under `ttmp/` (`docmgr ticket create`, `docmgr doc add --doc-type log`). Each ticket
keeps a diary in `log/`, written as you go: what was asked (the request quoted verbatim the first time), what was done,
what failed with the exact command and error, and the commits. Never invent output. A subagent keeps its own diary
file in the ticket. `ttmp/` is not part of any npm package.
