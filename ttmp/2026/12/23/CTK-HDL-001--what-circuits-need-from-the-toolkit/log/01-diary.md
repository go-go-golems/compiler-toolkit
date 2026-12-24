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
  Three tests fail, and the same three fail on 7bb25562, because this older engine has no `Array.prototype.with`:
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
