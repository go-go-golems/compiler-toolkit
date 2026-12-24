---
Title: Diary
Ticket: CTK-HDL-001
Status: review
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/docs/circuits.md
      Note: The document of step 3
    - Path: repo://packages/toolkit/test/circuits.test.ts
      Note: Tests of every change
ExternalSources: []
Summary: Which program needed which change to the toolkit, what went wrong on the way, and what ran at the end.
LastUpdated: 2026-12-23T23:50:00-05:00
WhatFor: Trace the claims of the pull request to commands and results.
WhenToUse: Before reviewing the changes of CTK-HDL-001.
---

# Diary

The work was done by Claude in a chat with Manuel, in a cloud workspace without access to uu and bling. The programs that
needed these changes belong to a textbook and are not in this repository: a front end for a part of Verilog, a mapper from
gates to look-up tables, and a packer for the iCE40. Steps 1 to 3 were written down at the end, from notes. Where they
mention a failure, its exact output was not kept.

## Step 1: Three IRs for circuits

A clocked circuit is a function without loops that runs once in every cycle. Three IRs share the same clocked ops (`input`,
`reg`, `next`, `output`): words, gates, and look-up tables. This worked at once with the toolkit as it was. Five things
were missing, and each had been written by hand somewhere before it became part of the toolkit.

### Prompt Context

**User prompt (verbatim)**

> for the hdl stuff, when you get to it, use / look at github.com/go-go-golems/compiler-toolkit and see how it can be used / extended / improved as a foundation for the textbook and building HDL compilers. Especially wrt custom IRs and custom optimization passes and such

**Assistant interpretation** Build the front end, the mapper and the packer on the toolkit, and bring back what is
missing as general changes with tests and documentation.

### What I did

- **`commutative: true`.** A rule for `and(x, not(x))` had to be written twice. The matcher now tries both orders. The
  rest of the pattern and `.when` decide which one holds, so a condition can reject the first order and take the second.
- **`tk.std.cse`.** Gates exist twice after almost every pass. It works along the dominator tree and leaves effects alone.
- **`tk.std.sweep`.** Two registers that only feed each other are never dead for `dce`, because each `next` is an effect.
  `into: 0` says that an effect only matters if its argument 0 is read, and `sweep` removes such a cycle.
- **`{ many: true }`** in `tk.lower`. A word becomes a list of bits. Parameters and phis become several, too.
- **`.same(…)`**, for the clocked ops that two IRs share.
- **`eval` gets the value.** `next(r, d)` has to know the name of the register behind `r`.

### What didn't work

- Attributes cannot be called `name`, `id` or `uses`. The IRs use `reg` and `pin`.
- The first `next` had the name of the register as an attribute as well. The two could contradict each other after a pass
  that merged registers.

## Step 2: Combinators and stages

- `tk.fixpoint(a, b)` was accepted, and `b` was read as the options. It never ran. Now it is an error that shows the right
  form.
- The compiler is a graph of stages, from the text to the bits. A remark in the text changed the tree and so made
  everything new. A stage can now compare its new value with the old one: `.node(name, needs, f, { same })`. If they are
  the same, it keeps the old one, and the stages behind it do not run.

## Step 3: Documentation

`docs/circuits.md` builds a small hardware compiler: an IR for words, one for gates, rules and passes, a lowering to
bits, and a check that compares both. Its examples ran with a script outside of the repository, which compared every
output with the comment in the text. The guide has the new functions in sections 2, 7, 10, 11 and 19.

### What didn't work

- `eval` got its fourth parameter as a required one in the type. `packages/mid` calls `eval` with three arguments and no
  longer passed its type-check. The parameter is optional for callers now.

## Step 4: Two traps

A language for digital filters was put on top of the words, with the ops `input`, `before`, `times`, `add` and `output`.

- `b.before(x, …)` did not make an op. It called the builder's own method `before` and returned the builder. The error
  came later and somewhere else: `times takes 1 arg, got 0`. `tk.ir(…).op('before', …)` now says that the name is taken. No
  IR in this repository uses such a name.
- The rules stopped after 10,000 firings with the message that they may not terminate. In that case the program really was
  wrong (two bits had the same name). But a netlist with 12,000 double inverters needs 12,000 firings, and that is not a
  loop. The limit is now 10,000 or 20 for each value, whichever is more.

### What to review first

- `search` in `src/rules.ts`: with commutative ops the matcher backtracks. The test `commutative: a pattern matches both
  orders, also deep inside, and a condition may choose the order` has a pattern whose first order fails only in `.when`.
- `sweep` in `src/std/passes.ts`: an effect is removed if its `into` argument is not read by anything that is kept.

## Step 5: The pull request

### Prompt Context

**User prompt (verbatim)**

> open a PR for ctk btw

The five commits were made on 1c3b9de and put on top of 7bb25562 without a conflict. Then they became two, with the guide
in the same commit as the code. The type tests of the lowering to lists were added here.

### What ran

On x86-64 Linux with Node 22.24.0, on the tree of the pull request:

- `npm test` and `npm run test:dist` in `packages/toolkit`: 99 tests pass with checks off and on, from the sources and
  from `dist/` (102 after step 6).
- `npm run check` in all 44 workspaces that have it: every type-check passes.
- `npm run test:quickjs` with the QuickJS of the Python package `quickjs` 1.19.4 in place of `qjs-run`: the new tests pass.
  Three tests fail, and the same three fail on 7bb25562, with an error in Pass.with (see step 8 for the cause):
  *binding parameters and deriving a pipeline …*, *parameters type the body …* and *replay seals checkpoints …*.
- The tests of the 41 other workspaces, on the commit of step 6: 35 pass. `apps/sqlite`, `apps/c`, `apps/wasm`, `apps/qjs`
  and `apps/workbench` need sources that this machine cannot fetch (SQLite, wasi-libc, QuickJS), and the same tests fail
  on 7bb25562. `apps/js` had not finished after 20 minutes on two cores.

Not run: `npm run gate -- pr`, anything on AArch64, and `npm run gate -- test --here`, whose plan has 54 items and about
287 core-minutes.

## Step 6: What the review found

The automatic review of the pull request named three errors. Each is real: the three new tests fail without the fix.

- `cse` stopped with `Do not know how to serialize a BigInt` if an attribute of type `any` was a bigint, and it took two
  different symbols for the same value. The key of a value now writes bigints as `1n` and numbers symbols like objects, by
  identity.
- `sweep` erased the root of an expression if the root has `into`. The root is marked first now.
- `.same('br')` passed the attributes where the builder expects the target block. `.same` now makes the op itself, with
  the matching blocks as targets and with the arguments of each edge. A phi has no case; the lowering carries it over with
  its inputs, as before.

## Step 7: Verify the review fixes and introduce the circuit example

### Prompt Context

**User prompt (verbatim)**

> create a nice README, address the code review issues, then tell me and i'll merge #139, while you can already unify both.

The review and documentation belong on #139. Integrate the second client on a separate branch. The merge belongs to the owner.

### What I did

Checked all three review threads against `8d0ca40d` and the regressions in `circuits.test.ts`. Commit `b85efadb` adds an executable README example with visible outputs and unobserved state, connects it from the root and makes the longer counter tutorial executable in order.

### Why

The fixes were already on the head. Repeating them would add no coverage. The missing piece for readers was an example small enough to check exhaustively.

### What worked

Both source modes passed 102 tests, as did the distribution suite and type check via the local gate. Ran the README and the counter JavaScript examples with checks off and on. One AND survives. The counter shrinks from 55 gates to 19 and the incorrect rewrite is detected.

### What didn’t work

`npm run -s gate -- plan test --base 7bb25562` initially printed `error: unable to create temporary file: Operation not permitted` in the sandbox. It succeeded with worktree index access. `npm run -s gate -- hosts` reported `ssh: Could not resolve hostname uu: nodename nor servname provided, or not known`. The local command below initially reported `gate: laptop is x64, this machine arm64`. With the correct architecture the logs showed `taskset: spawn taskset ENOENT`. Stopped the stalled local request and disabled Linux affinity on Darwin only for the local run. No scheduler or host changes in the PR.

### What I learned

The register identity is an input to the write. Marking the expression root before traversing such inputs matters when the root is itself a conditional effect.

### What was tricky to build

The negative example in the counter tutorial used to stop execution before the graph chapter. It now fails the example if the bad rewrite escapes verification.

### What warrants a second pair of eyes

Check the observed state and the role of `into`. A full remote gate is still outstanding.

### What should be done in the future

Check the integration with nested bodies separately. Leave the merge to the owner.

### Code review instructions

Read the new README example, then the three regressions added by `8d0ca40d`. The loop test executes both lowering modes and inspects carried block arguments.

### Technical details

`npm run -s gate -- test --here --base 7bb25562 --suites test/packages/toolkit,typecheck/packages/toolkit,local/dist` ran 20 items on local ARM64 with the existing source and type checks and a local suite invoking `npm run test:dist`. This narrowed check excludes the remote jobs. Removed the temporary local configuration and restored the runner before committing.

## Step 8: Check the QuickJS failure on the reviewed code

### Prompt Context

See step 7. The existing review record reported three QuickJS failures. The local engine reproduced them.

### What I did

Traced `not a function` in `Pass.with` to `Object.hasOwn`. Used the same own-property check as the toolkit’s parameter definitions. Corrected the earlier diagnosis.

### Why

The method name in a QuickJS stack trace is not the name of the missing built-in. The toolkit needs to distinguish own parameter names from inherited properties on older engines too.

### What worked

The installed Python QuickJS engine returned `undefined` for `typeof Object.hasOwn`. After the one-line change the entire toolkit passed QuickJS, Node with checks disabled and enabled, type checking and the distribution build.

### What didn’t work

`git push origin HEAD:refs/heads/ctk/hdl-001` failed with `Permission to go-go-golems/compiler-toolkit.git denied` for the terminal account. The connected GitHub app reported write access. Verified the base revision and compared the Git tree of the documentation with its local counterpart before publication.

### What I learned

The earlier three failures arose in pass parameter binding. The pass was looking up a parameter by name.

### What was tricky to build

Keep shared tests unmodified. The local QuickJS adapter supplies only a script loader and print.

### What warrants a second pair of eyes

The local run uses the installed QuickJS library rather than the embedded target, with no stack budget qualification.

### What should be done in the future

The coordinator’s remote gate remains outstanding.

### Code review instructions

Compare the property check in `src/pass.ts` with `src/docs.ts`. Read the binding tests in definitions, replay and types.

### Technical details

The previous local command plus `local/quickjs` ran all 21 selected items successfully. Used `npm run test:quickjs` with a local runner backed by Python QuickJS. The temporary Darwin host and affinity adjustments are absent from the commit.
