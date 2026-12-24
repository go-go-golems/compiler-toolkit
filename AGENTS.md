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
Before designing, reviewing or refactoring a JavaScript or TypeScript API, read
[`packages/toolkit/docs/api-design.md`](packages/toolkit/docs/api-design.md). Apply its review checklist to
toolkit and application APIs. Show a minimal caller, a composed extension and passive inspection. Keep mutable
state with its owner, preserve callback timing, and expose static or contextual help on author-facing components.

Run `npm install` once at the root. Node 22.18+ runs the TypeScript directly.

**Don't run full test suites unless the user asks for it.** ["Tests while you work"](#tests-while-you-work) says what to
run instead.

## The toolkit (`packages/toolkit`)

- **Erasable TypeScript only** (`erasableSyntaxOnly`: no enums, namespaces or parameter properties); a field the
  constructor assigns is `declare`d. `src/` type-checks against plain ES2022 with no host types, so a Node-only API
  there is an error.
- **Tests in both modes.** The suite (`npm test`, run by the gate and CI) type-checks, then runs every test with
  `TK_CHECKS` off and on; both end with `fail 0`. `npm run test:dist` builds `dist/` and runs the tests against it
  and its declarations. A change to `src/` comes with a test; a type change with a case in `test/types.test.ts`
  (`expect<Equal<…>>()`, or `@ts-expect-error`).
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
- `npm test` in an app's directory is its whole suite: the gate's and CI's to run, not yours.

## Tests while you work

"don't run full unit test suites here unless asked for" (the user, 2026-12-24). This holds for the coordinator and for
every subagent, also at the end of a ticket; put it into every brief.

- **Not without being asked:** `npm test`, at the root or in a workspace; all of a workspace's test files in another
  way (`node --test test/*.test.ts`, a loop, several commands side by side); `npm run gate -- EVENT --here`; starting a
  full CI run again (`gh run rerun`).
- **Do run** the workspace's type-check and the tests of what you changed, by file and by name, in one mode:

  ```sh
  npm run check
  node --conditions=ctk-source --test --test-name-pattern='a power has' test/slopes.test.ts
  ```

- **Whole suites run once, elsewhere:** in the gate's request for your event (next section), on uu and bling, and in the
  pull request's CI.
- **Say what was not run** in the report and the diary, and leave it to the user. Don't run it to be able to say more.
- A CI run that failed before its tests (a download, a runner) is reported with its cause, and not started again.

## Gates: correct output, not identical output

A compiler change may change the generated code (assembly, Wasm, binaries) in any way; it must keep every program's
behaviour correct. Never require byte-identical output, of your own work or another agent's: shared code serves
several targets, and freezing one target's output blocks improvements for all of them.

- **Gated:** correctness on every target and engine the change touches: the app's tests in both modes, its conformance
  and spec suites at their current counts, differential tests against a reference, benchmark and example checksums.
- **Reported, not gated:** speed and size, measured with the app's documented protocol and recorded in the diary. A
  slowdown is a finding to explain.
- **Where:** every test request goes through **gated**, one scheduler on uu for every agent and the user
  ([`tools/gate`](tools/gate)). `npm run gate -- EVENT` plans what the event needs of your worktree, uploads it,
  submits it and waits for the verdict; uu (x86-64) and bling (AArch64) run the jobs. What the gate checks (suites,
  their expected counts, hosts, the event table) is the repository's configuration, the numbered scripts in
  [`.gate.d/`](.gate.d) (`npm run gate -- config` lists them). Timed runs are `tools/bench/uu.sh LABEL …` (a `timing` request: one of uu's two timing CPUs, its L3 group
  idle while it runs), never on the laptop. `tools/uu/README.md` is uu's protocol. How to use the gate (the working
  loop, reading a failure, writing suites, task-specific setups) is its user guide,
  [`tools/gate/docs/user-guide.md`](tools/gate/docs/user-guide.md): read chapters 1 and 8 before your first request.
- **How much to run** is policy in code, the planner's table [`.gate.d/90-events.ts`](.gate.d/90-events.ts) (`npm run
  gate -- plan EVENT` prints what an event would run, nothing runs). Ask for the event, not for suites:
  - **agents:** `npm run gate -- test --base <the commit your branch started from>` while working, and `npm run
    gate -- checkpoint --base …` at a milestone. No other verdict event: neither selects every suite, however far a
    change reaches (`--base` keeps a parent branch's changes out). A `timing` request (`tools/bench/uu.sh`) is a
    measurement, not a verdict: send one when the work needs a number;
  - **the coordinator:** `npm run gate -- pr` once per pull request, on its final tree, and `npm run gate --
    integrate --parts A,B,…` on a combined branch. A `pr` verdict lists every required item; one that was not run is
    `not-run`, never a pass;
  - **a pull request that reaches no shared compiler code** (no `packages/`, no lowering an app shares; for example
    apps/js work, tools, a new workspace): its final verdict is a narrowed checkpoint instead of `pr`. `pr` also runs
    every suite the change does not reach, as recommended work for up to 30 minutes (the real-world C programs among
    them), which such a change does not need. Run `npm run gate -- plan checkpoint --base origin/main`, then `npm run
    gate -- checkpoint --base origin/main --suites <every suite the plan says the change reaches>`, on x86-64 and
    AArch64; the verdict on the PR says it was narrowed and why. When the change reaches `packages/mid`, the backends or
    another app's lowering, the real-world suites are among the reached ones: keep them. "we don't need the realworld
    tests for js relevant work, except if we modify the mid IR or lowering" (the user, 2026-12-09);
  - Off the LAN, use Tailscale with MagicDNS. The gate connects to `manuel@uu`. Check `npm run gate -- hosts`
    and follow the [SSH setup instructions](tools/gate/README.md#hosts) if the hostname or host key fails.
  - native only by default: the interpreter and the RV32 emulator run only when the user asks (`--engines
    interp,rv32emu`). "skip the rv32 emulator and interpreter unless explicitly requested", "native only by
    default" (the user, 2026-12-07);
  - a request outlives its client: `--detach` returns at once, `npm run gate -- wait ID` gets the verdict later,
    `explain ID` says why it waits, `hosts` what uu and bling are doing;
  - without the server (CI; on the laptop only when the user asks): `npm run gate -- EVENT --here` runs the same plan on
    this machine, in-process, through the same scheduler and executor.
- **Your ticket's own gate configuration:** a suite your branch adds, a minimum it changes, an engine it is working on
  goes into a numbered script in your ticket (`ttmp/…/<ticket>/gate/45-name.ts`, committed with the ticket), linked for
  your worktree with `npm run gate -- link ttmp/…/<ticket>/gate`. The link (`.gate.d/45-name.local.ts`) is git-ignored,
  so merging brings the file but never the link; every command prints the loaded files first, `.local` ones marked.
  The number only matters when the script replaces a shared definition (it must load after it). Import `.gate.d/`'s
  shared code by name, `import { ALL, at, NODE } from '#gate/lib.ts'` (a relative `./lib.ts` resolves in the ticket's
  folder); add your suite to an event with `g.join('test', { suites: ['spec/eh'], when: 'reached', strength:
  'required', why: '…' })`, not `g.event.replace`; give new data a `g.fetch` (its job makes the data on whichever host
  runs it: nothing to prepare on the hosts). `npm run gate -- pr` refuses a configuration with a `.local` file: before
  the pull request, move what main needs into `.gate.d/` as a regular numbered file and `npm run gate -- unlink`. The
  gate's `docs/config-api.md` `1.1, "How a configuration is composed".
- **Building a feature's tests and keeping their load down** (cheapest level first, tiers 0–2, a ticket's own suite,
  one checkpoint per milestone): [`tools/gate/docs/playbook-feature-tests.md`](tools/gate/docs/playbook-feature-tests.md).
  Read it before writing a feature's tests.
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
