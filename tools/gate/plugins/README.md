# Experimental worktree Gate plugins

This is a prototype of a programmable verification planner. Use the root CLI:

    npm run gate -- list
    npm run gate -- describe gvn
    npm run gate -- plan gvn
    npm run gate -- test gvn
    npm run gate -- checkpoint gvn
    npm run gate -- integrate gvn
    npm run gate -- status gvn
    npm run gate -- use gvn
    npm run gate -- test
    npm run gate -- pr repository

`plan` returns JSON without executing. `--event checkpoint` selects an event for planning. `--hosts uu`, `--base HEAD`, `--plugin path`, `--json`, and `--param names='"^gvn:"'` (for `run`) are supported.

## Local plugins

Create `.gate/my-work.mjs` in the current worktree. All .js and .mjs files directly under .gate/ or .gate/plugins/ are loaded, after the built-in examples. Store helper modules in a different subdirectory. These scripts execute with your account privileges; only load trusted code. The legacy PR gate does not load local plugins.

    import { definePlugin, check, changed } from '../tools/gate/plugins/sdk.mjs';

    export default definePlugin('my-work', g => {
      g.task('my-change', t => t
        .on('test', p => p.require(check('mid/gvn'))
          .when(changed('packages/mid/src/facts.ts'),
            q => q.require(check('mid/memory'))))
        .on('checkpoint', p => p.local().require(check('test/packages/mid')))
        .on('integrate', p => p.require(check('spec/native-checked'))));
    });

Then run `npm run gate -- use my-change` and `npm run gate -- test`. Local task files and history are ignored by Git. The task start snapshot is the first actual invocation, and last-invocation is the previous completed invocation. Merge-base is the default change baseline.

## Real examples

- 01-optimizer: GVN, LICM, simplify, inlining; fragments and semantic impact.
- 02-c-frontend: macro expansion, GNU C, linker changes.
- 03-wasm: structurizer with dynamic failure diagnostics; vectorizer.
- 04-realworld: SQLite, zlib, QuickJS, chibicc, xz, zstd; optional budgeted corpus checks and prior failures.
- 05-worktree: infer tests and workspace typechecks from actual changed files.
- 06-backend: architecture-specific A64 verification, fragment methods, repository PR selection.
- 07-custom-runner: a parameterized JS runner compiling real C fixtures and comparing against checked-in reference output (explicit interpreter opt-in).

## Grammar

Build callbacks mutate component builders, yielding serializable check/task/area definitions. `runtime(id, fn)` or `runtime(id, options, fn)` marks a runtime function; serialized IR includes its id/options, not executable code. Runtime callbacks are reloaded from the plugin, not deserialized from JSON. `fragment.check/task/plan/step/area` provides reusable builder fragments, custom fluent methods and attributes.

Plans contain required/optional requests, selectors, conditions, mutation hooks, semantic areas, obligations and a DAG of steps. Required empty selectors fail. Optional requests are admitted according to estimated durations; this is not a hard deadline. Step dependencies default to pass; completion edges support diagnostics. Result hooks may append descendants only. Required failures remain failures even if diagnostics pass.

Node checks select explicit files, regex names, and checks-mode matrices. Each file/matrix cell is a separate structured-record suite. Existing suites retain their original expectations and data requirements. Arbitrary argv commands can report exit status or structured records; no shell is necessary. Register custom JS runners with `g.runner(id, r => r.parameter(...).execute(runtime(...)))`, then call them via `.runner(id, args)`. The local worker provides `ctx.exec(command, argv)`, `ctx.observe.test({key,id,status,detail})`, `ctx.fs`, `ctx.artifacts.json`, and `ctx.temp.file`; the agent supervises the worker and checks the resulting records. Custom JS runners are laptop-only for now, including worktree-local ones.

## Prototype limits

This is intentionally not a complete workflow engine. The plan is descriptive, not a portable executable serialization. Runtime hooks are trusted and unsandboxed. No typed artifact transport, remote JS runners, exact expected test identity catalog, automatic cross-snapshot evidence reuse, or subsumption yet. History is worktree-local, not a shared database. Runs currently disable the legacy cache and compare pre/post tree hashes; this detects ordinary concurrent edits, but does not guarantee immutable execution snapshots. History is last-result per check ID, not a complete parameter-indexed evidence ledger. Host choice explicitly restricts architectures. Budget estimates do not account for host concurrency, and the existing host runner handles process timeouts. No compatibility guarantees for this experimental grammar.

Run prototype tests with `node --test tools/gate/test/plugins.test.mjs`. They are also included in the gate workspace's npm test.
