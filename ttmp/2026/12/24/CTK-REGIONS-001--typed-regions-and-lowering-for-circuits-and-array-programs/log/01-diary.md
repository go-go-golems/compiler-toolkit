---
Title: Diary
Ticket: CTK-REGIONS-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/meaning/src/lower.ts
      Note: Direct case caller
    - Path: repo://packages/toolkit/docs/guide.md
      Note: Runnable example in section 20
    - Path: repo://packages/toolkit/src/emit.ts
      Note: Structured output
    - Path: repo://packages/toolkit/src/lower.ts
      Note: One path for CFG copies and body lowering
    - Path: repo://packages/toolkit/src/std/passes.ts
      Note: Scope and liveness
    - Path: repo://packages/toolkit/test/regions.test.ts
      Note: Mixed feature tests
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-24T10:27:55.768997-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The commit IDs in the experiment records refer to local verification branches. For a fresh clone,
`git diff 72ba929d..42044efc` shows the changes to review. The published implementation and
local `0e5688a6` share Git tree `f0df8cc0c0de3c255fdb3fcc163d480bde689fd2`.
All subsequent differences in the tested tree and the pull request are confined to this ticket.

## Step 1: Use one copier for a branch and a loop body

### Prompt Context

> create a nice README, address the code review issues, then tell me and i'll merge #139, while you can already unify both.

PR 139 has its own README, regression tests and review history. This ticket is the follow-up for combining those changes with the typed region extensions used by an array compiler.

### What I did

Started from the combination of main `55c61fb5` and PR 139 at `c68ce6ce` in `328bda82`. Commit `0e5688a6` teaches `.same` to copy bodies and parameters. It also adds typed regions, scoped hoisting and text emission, updates the direct caller in meaning, and tests and documents the combined API. The integration stays on a separate branch.

### Why

The previous client called `.keep` for a shared operation. PR 139 already had `.same` for the same purpose, including flow edges. Maintaining two entry points would require every fix to branch targets, phi operands and scope to be applied twice. The same concern applies to CSE and liveness.

### What worked

The section 20 example produced the sums 0 and 9, then 8 for a specialized input and 9 from emitted JavaScript. The local ARM64 checkpoint passed 103 of 105 items. Toolkit passed 123 tests in each checks mode and circuit passed 65 in each. Tensor passed 31 with checks on, typed passed 43 with checks off. All 43 type checks, distribution and QuickJS passed.

In an isolated copy of visc at `59552d7`, replaced the 12 uses of `.keep(` with `.same(` and linked this toolkit as the package. `npm test` passed 86 tests, and `npm run test:gpu` passed 28 with a private working directory and the shared GPU lock. The source repository still uses its existing dependency.

### What didn’t work

- `git apply --check ../ctk-visc.patch` reported `error: patch failed: packages/toolkit/src/lower.ts:13`. Merged against the common base per file and reconciled the overlapping implementations. A first local merge helper, `python3 ../ckmerge.py`, stopped with `ValueError: substring not found` at an old marker.
- The first local `npm run -s gate -- test --here --base df9043a7` selection included a workspace absent from this checkout. It reported `gate: 95-arm.local.ts: suite test/apps/infer: replace of a suite nobody declared`. Removed that entry from the temporary configuration.
- Type checking caught `src/lower.ts(170,46): error TS2345: Argument of type 'AnyBuilder' is not assignable to parameter of type 'BuilderOf<T>'.` Narrowed the builder at dispatch. It also caught `packages/meaning/src/lower.ts(92,31): error TS2554: Expected 5 arguments, but got 4.` Passed the flat caller's bindings and tested that case.
- `npm run -s gate -- hosts` reported `ssh: Could not resolve hostname uu: nodename nor servname provided, or not known`. Used the local scheduler. Its two failures are both `test/packages/meaning`, `test/guide.test.ts`, the first program in the computed-goto guide with checks off and on. The native runtime compile reports `The deprecated ucontext routines require _XOPEN_SOURCE to be defined` and `no member named 'pc' in 'struct __darwin_mcontext64'`. Compiling the original runtime source with its header from upstream `55c61fb5` reproduces the errors on macOS.

### What I learned

The copier must respect two kinds of scope. A control-flow edge points to a mapped block. A loop parameter belongs to a particular invocation of a nested body. An operation inside that body may still use a value defined outside it.

### What was tricky to build

A value defined in one sibling cannot replace the value in a second sibling. Conversely a live write inside a body must keep its owner alive. The tests combine these cases with control flow and calls that return several target values.

### What warrants a second pair of eyes

Read the five-argument dispatch in lowering and the direct call in meaning together. Check the rules for hoisting out of a possibly empty body and for following a live operation back to its owners. A one-to-many copy must remap every yielded value.

### What should be done in the future

Run `npm run gate -- checkpoint --base 72ba929d` on the configured Linux hosts. Coordinate the dependency update in the client after review of the combined changes. Keep its GPU-specific runtime settings separate.

### Code review instructions

Review `git diff 72ba929d..42044efc`. Start with section 20 of the toolkit guide and `packages/toolkit/test/regions.test.ts`. Follow `.same` into `packages/toolkit/src/lower.ts` and compare the availability and liveness rules in `packages/toolkit/src/std/passes.ts`. See `packages/meaning/test/lower.test.ts` for the flat case.

### Technical details

Local checkpoint command:

```sh
npm run -s gate -- checkpoint --here --base 328bda82 \
  --suites 'test/packages/toolkit,typecheck/*,local/dist,local/quickjs,test/apps/tensor,test/apps/circuit,test/apps/typed,test/packages/meaning'
```

The laptop used a temporary arm64 suite selection, a local QuickJS runner and no Linux CPU affinity wrapper. The tests and assertions were unchanged. No local adaptations are part of the commits. The Linux checkpoint remains open.

## Step 2: Check the actual merge of PR 139 on Linux

### Prompt Context

> #139 merged

### What I did

Fetched `origin/main` at `72ba929d` and merged it into `ctk/regions-001` in `9348c2be`. Compared the resulting Git tree with `d9dc1381`. Ran the five affected suites through the local gate on Linux ARM64.

### Why

The earlier macOS checkpoint could not compile the native runtime used by the computed-goto example. A Linux run tests that code with its target system headers.

### What worked

The actual merge of PR 139 and the preparatory merge `328bda82` had identical trees. Bringing main into the integration branch changed no files. The Linux checkpoint executed all 60 selected items from tree `8b58cf9169249da1` in 78 seconds. All passed, including the guide in both modes.

| Suite | Checks off | Checks on |
| --- | ---: | ---: |
| toolkit | 123 | 123 |
| circuit | 65 | 65 |
| meaning | 73 | 73 |
| tensor | outside selection | 31 |
| typed | 43 | outside selection |

### What didn’t work

- `npm run -s gate -- hosts` still reported `ssh: Could not resolve hostname uu: nodename nor servname provided, or not known`. The Tailscale ping reported `lookup uu: no such host`.
- In zsh, `git fetch --depth=1 origin "$base:refs/heads/gate-base"` produced `fatal: couldn't find remote ref 72ba929dda24bf04f63a60a6754d2f0976834348efs/heads/gate-base`. Braced the variable.
- The checkpoint below initially stopped with `gate: no merge base with origin/gate-base: give the changed files (--changed)`. Included both parents of the merge in the shallow copy.
- With only the workspace symlinks, the offline gate attempted `npm ci` and reported `node_modules: npm ci failed (exit 1)`. Stopped the retry and staged the complete installed dependencies, including their lockfile.

### What I learned

Both former guide failures disappear with the target Linux runtime. Neither the example nor the compiler needed a workaround.

### What was tricky to build

The scheduler needs the commit ancestry to select tests. The local environment also needs the complete installed dependency tree to work offline.

### What warrants a second pair of eyes

The verdict covers the five named suites on ARM64. The remote x86-64 jobs and the full coordinator gate remain separate.

### What should be done in the future

Run the coordinator gate on the configured hosts before merging the follow-up. Update the client dependency separately once the API lands.

### Code review instructions

Inspect `git diff 72ba929d..42044efc`. The local comparison `git diff --exit-code d9dc1381 9348c2be` reported no changes. In `packages/meaning/test/guide.test.ts` the test reads the computed-goto guide directly.

### Technical details

The disposable Linux environment used Node 24.22.3 and GCC 14.2 from existing local images with networking disabled. A local gate file selected ARM64 for the host and suites. Test code and expectations were unchanged. `origin/gate-base` points at `72ba929d` in that copy.

```sh
npm run -s gate -- checkpoint --here --base origin/gate-base \
  --suites test/packages/meaning,test/packages/toolkit,test/apps/circuit,test/apps/typed,test/apps/tensor
```

## Step 3: Types are given once, and side tables follow a region

The review of PR 143 has two findings, and both are right. `typed` changed a parameter behind the back of the module: no writable check, no new revision. And a clone lost what a side table knew about a region. Both are corrected. A lowering lost the entries of a region in the same way, which the review did not mention.

### Prompt Context

**User prompt (verbatim):** "Ok address the code review issues in #143"

**Assistant interpretation:** Correct the two findings of the review with tests, on the branch of the pull request. Do not merge it.

**Inferred user intent:** Make #143 ready to merge.

### What I did

- Reproduced both with a small program. After `p.typed('f64')`, a cached analysis still said `i32` at the same revision, and `snapshot().fn('f').params[0].typed('f64')` went through. The entry of a region was `undefined` in a clone, in a snapshot, and after `tk.lower(…).same('sum', …)`.
- `typed(t)` asks whether the function is writable, writes to the history and the log (`set-type`), and advances the revision. The same type again changes nothing. Another type throws.
- A type that is known when a parameter is made belongs to its creation (`Place.type`). `mod.fn(…, { types })`, the parameters of regions and those of lowerings use this, so building a function logs what it did before.
- `copyEntries(from, to)` in `src/attributes.ts` copies the entries of all side tables. Clones use it for blocks, values and regions, and lowerings for blocks and for the regions that `.same` copies.
- Two tests in `test/regions.test.ts`. Both fail on the code before. The guide says when a type can be given, and that entries follow a region.

### Why

- The review offers two ways: a type that can only be given once, or a logged change. A change needs more than a log entry. In `add(n, x)`, the type of the addition has been computed from `n` when it was built, and it would stay `i32`. The type of an owner comes from what its bodies yield, and the types of a body's parameters from the owner. `verifySSA` already reports a type that its arguments contradict. So a type is given once, and giving it is logged, because an analysis can have seen the parameter without a type.
- `typed` is new in this pull request. No code on `main` can depend on giving a second type.

### What didn't work

- The first version of the guide said "To change types, lower to a new module". That is wrong: a lowering gives each parameter the type of the one that it stands for. The sentence is gone.
- The first error message read `has the type the string 'i32' already`.

### What was tricky to build

- N/A

### What warrants a second pair of eyes

- A lowering to an IR with other types keeps the parameter types of the source, and they cannot be replaced afterwards. A lowering with `{ many: true }` and another number of parameters leaves them without a type, and `typed` can give them one. No code in this repository needs more. A client that does would want a hook such as `.params(p => type)`.

### What should be done in the future

- `npm run test:quickjs` was not run. There is no `qjs-run` on this machine. The change uses nothing new to QuickJS (`?.` and `for … of`).

### Code review instructions

- `typed` in `src/value.ts`, then `copyEntries` and its five callers.

### Technical details

- Run by name in both modes: the two new tests. With checks on: all of `test/regions.test.ts`. The type check of the toolkit is clean. Whole suites are left to the gate and to GitHub.
