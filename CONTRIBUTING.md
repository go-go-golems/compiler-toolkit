# Contributing to Compiler Toolkit

[Repository](README.md) · [Architecture](packages/README.md) · [API design](packages/toolkit/docs/api-design.md) · [Gate user guide](tools/gate/docs/user-guide.md) · [Repository instructions](AGENTS.md)

## Start from a checkout

Use Node.js 22.18 or newer and npm. From the root, install the locked workspaces and try a small program.

```sh
npm ci
npm run -s example -w apps/automata
```

The example should report `states: [ 12, 4, 3 ]` and `witness: null`. You can now change [the expression](apps/automata/src/example.ts) and see how the state counts change.

Workspaces import each other by package name. `node --conditions=ctk-source file.mjs` selects the TypeScript sources in this checkout. An ordinary import of the toolkit uses its built `dist/` entry. To inspect that build, run `npm run build -w packages/toolkit`.

## Choose the right place

- **A new language or a specialized transformation** belongs in [an app](apps/README.md). Start with a runnable input, document its supported subset and check its result. [Automata](apps/automata/README.md) is a compact example of a compiler with several inspectable stages.
- **A reusable capability** belongs in [the library](packages/README.md) that owns the behavior. Check existing fragments, analyses and extension points first. For new APIs, follow the [composition and documentation examples](packages/toolkit/docs/api-design.md).
- **A toolkit API change** goes through [`src/index.ts`](packages/toolkit/src/index.ts). Include examples in the [manual](packages/toolkit/docs/guide.md), a runtime test and, for type changes, a [type test](packages/toolkit/test/types.test.ts). Update the callers in the same change.
- **A new workspace** needs an entry in the appropriate directory guide and a [Gate suite](.gate.d/10-suites-packages.ts). Review the [planner fixtures](tools/gate/test/plans.ts) after changing suite selection. Regenerate them with `npm run plans:update -w tools/gate` when the expected plan changes.

Toolkit source uses erasable TypeScript and ES2022 without Node globals. Keep it compatible with QuickJS and free of runtime dependencies. See the [toolkit tests](packages/toolkit/README.md#testing) for the source, distribution and QuickJS checks.

## Check a change

Gate plans checks from the diff against a base revision. Use the branch point for stacked work. For a branch based on `origin/main`, preview the selection, then run it locally.

```sh
npm run -s gate -- plan test --base origin/main
npm run -s gate -- test --base origin/main --here
```

A clean checkout may select no work. To see a specific example without editing anything, run the [sample plan](tools/README.md#see-what-a-change-would-run). Inspect the required suites before starting a large run.

- **Local runs** use the same planner and an in-process scheduler. Linux with `strace` supports enforced file access. Check [local execution requirements](tools/gate/docs/user-guide.md#12-without-the-server---here) and the relevant app guide for native toolchains or data. The [CI workflow](.github/workflows/test.yml) lists the pinned inputs for Wasm, C and QuickJS.
- **Shared runs** require access to the project hosts. Omit `--here` to use the scheduler. Use `test` while iterating and `checkpoint` at a milestone. Read [the working loop](tools/gate/docs/user-guide.md#8-the-working-loop) before submitting. The coordinator handles final PR verification.
- **New checks** can begin in a ticket. See [the feature test playbook](tools/gate/docs/playbook-feature-tests.md) and [task-specific configuration](tools/gate/docs/user-guide.md#10-task-specific-gate-setups). Promote permanent definitions to [`.gate.d/`](.gate.d/) and remove local links before submitting.

## Send a pull request

Describe the observable change. Include a small input and its expected result, the checks you ran, any missing coverage and any public API migration. For compiler changes, compare behavior across the relevant engines. Assembly, encodings and allocation choices can legitimately change.

Report speed and size separately from correctness. Use [the benchmark protocol](tools/bench/README.md) for timings. If you changed an optimization plan, include [evidence of which passes ran and what changed](packages/toolkit/docs/optimization-studies.md).

Keep engineering notes, scripts and reproduction logs in the relevant [docmgr ticket](ttmp/). Keep runtime code and permanent tests independent of ticket directories.
