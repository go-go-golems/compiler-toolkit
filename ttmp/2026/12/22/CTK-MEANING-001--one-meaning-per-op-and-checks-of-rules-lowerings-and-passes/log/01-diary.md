---
Title: Diary
Ticket: CTK-MEANING-001
Status: review
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/meaning/src/ranges.ts
      Note: Had the mistake about constants that step 1 describes
    - Path: repo://packages/meaning/src/term.ts
      Note: Recognizes a division that a pass wrote as a product
ExternalSources: []
Summary: How packages/meaning was built and checked, what it found, and what to review first.
LastUpdated: 2026-12-22T18:40:00-05:00
WhatFor: Trace the claims of the pull request to commands and results.
WhenToUse: Before reviewing packages/meaning.
---

# Diary

The work was done by Claude in a chat with Manuel, in a cloud workspace without access to uu and bling. Steps 1 and 2
were written down at the end of the work. Where they mention a failure, its exact output was not kept.

## Step 1: Give an op one meaning, and derive the rest

The question was whether the idea of a single definition, tried before on WebAssembly's instructions, carries over to
the IRs that people build with this toolkit. It does: an op's `means` is a function that takes the number instructions
as an argument. With numbers it is the op's `eval`. With a Mid builder it is the op's lowering. With ranges it bounds
the result, and with formulas it can be compared with another program for every input.

### Prompt Context

**User prompt (verbatim)**

> does this concept expand to "task specific IRs" like github.com/go-go-golems/compiler-toolkit allows us to build? or is compiler-toolkit already doing something similar?

Claude's answer ended with the offer "Want me to turn this into a small package for compiler-toolkit, with one meaning
per op and a checker for `tk.rules`?"

**Follow-up (verbatim)**

> yes, and a full user guide / implementation guide

**Assistant interpretation** Write the package, with tests and both guides, against `main` at b09a630.

**Inferred user intent** Make a new IR cheap to trust: one definition per op, and rules that are checked, not only
tested.

**Commit (code)** 590d056, "packages/meaning: say once what an op computes, and check what depends on it"

### What I did

- Wrote `packages/meaning` (`@go-go-golems/ctk-meaning`): `means`, `toMid`, `ranges`, `compare`, `checkOps`,
  `checkRules`, `checkLowering` and `checkPass`. It depends on the toolkit and on Mid, and on nothing else.
- Added the suite to `.gate.d/10-suites-packages.ts` with 56 tests in each mode, and the row in `packages/README.md`.
- Wrote both guides. `test/guide.test.ts` runs all of their examples and compares the output.

### Why

- The vocabulary of a meaning is Mid's, because Mid has an interpreter and backends that are tested against Wasm.
- The solver is part of the package. An external one would be the first runtime dependency of this repository's
  libraries.

### What worked

- Terms with sharing and algebra decide most comparisons before the solver starts.
- Ranges, terms, the solver and the lowering were each compared with direct computation on random programs.

### What didn't work

- `ranges` had a real mistake. It took `8 % 7` for a constant and gave it the range 0..6. Ten times more random
  programs found it. Constants are now computed exactly, there is a test for this case, and the random test runs 500
  programs.
- A test did not finish, because a counterexample was made smaller in steps of one. The steps are now powers of two,
  and there are at most 2,000 tries.
- A rule over an op with a text attribute was reported as wrong, because the check had no values to try for it. Such a
  rule is now open, with that reason.
- With `TK_CHECKS=1`, a test for an unknown property of a toolkit object throws. The argument checks use `in` and
  `instanceof`.
- npm 10.9.9 dropped the `libc` fields of other packages from `package-lock.json`. The new entries were added without
  letting npm rewrite the file.

### What I learned

- A mistake in a checker does not show in its verdicts. Each part needs its own comparison with something simpler.

### What was tricky to build

- Passes turn a division by a constant into a multiplication and a shift. No solver proves that quickly.
  `src/term.ts` recognizes such a product as a division, for signed, unsigned and 33-bit multipliers. The test tries
  every multiplier and shift for 4-bit numbers.
- Two loops can be compared for any number of turns only if they stay in step. `src/compare.ts` pairs their headers,
  gives both the same unknown values there, and asks whether the next turn starts with equal values again. When that
  fails, the answer holds for 8 turns and the result is open.

### What warrants a second pair of eyes

- The pairing of loops in `src/compare.ts`, and the division rule in `src/term.ts`. A mistake in either could make
  `compare` say "equal" too often. Step 2 found no such case in 356,957 runs.

### What should be done in the future

- Meanings for floats, SIMD and memory. These instructions are unknowns now, so most rules about them stay open.

### Code review instructions

- Read section 3 of the implementation guide with `src/check.ts` and `src/compare.ts` open.
- Run `npm test -w packages/meaning`.

### Technical details

- A rule is compared for every value of its variables. Its constants come from a list of about 50 numbers.

## Step 2: Check what is in the repository

The checks then ran on the toolkit's own material. They found one rule that is wrong, and it was in the guide.

### Prompt Context

**User prompt** See step 1.

**Commit (code)** 64ab3ce, "apps/typed: prove the rules of fold and simplify with packages/meaning"

### What I did

- Gave the ops of `apps/typed` and `apps/egraph` meanings and checked their rule sets:
  `scripts/03-rule-sets.ts`.
- Compared 3,000 random functions before and after each of Mid's passes: `scripts/01-mid-passes.ts`.
- Changed one place in each of 8,000 copies and compared testing with proving: `scripts/02-changed-copies.ts`.
- Added a test to `apps/typed` that keeps its rules proven.

### What worked

- 29 rules of `simplify`, 44 of `fold` and 3 equations are right. `div-to-shift` is reported as wrong, as it should
  be: `-1 / 8` is 0 and `-1 >> 3` is -1.
- The scripts printed this on c1bcb69:

```text
01-mid-passes.ts      {"equal":17976,"different":0,"unknown":24,"runs":356957,"disagree":0}
02-changed-copies.ts  {"copies":8000,"equal":5630,"different":2370,"unknown":0,"foundByRandom":1922,"foundByEdges":2326,"equalButDiffers":0,"ms":1.5,"slowest":1052}
04-clamp-clamp.ts     larger lo, smaller hi: {"equal":1695,"different":330,"unknown":0} of 2025 choices of limits
```

### What didn't work

- `clamp-clamp` in section 7 of the toolkit's guide took the larger `lo` and the smaller `hi`. For 20..30 inside 0..10
  and x = 0 that gives 20 instead of 10. It is wrong for every pair of ranges where the inner one lies above the outer
  one, and right for all others.

### What warrants a second pair of eyes

- The commit to `apps/typed` makes its tests depend on Mid. A change to Mid now selects them too. Leave the commit out
  if that is not wanted. Nothing else needs it.

## Step 3: Correct the rule, and prepare the pull request

The limits of the merged clamp are the inner limits, clamped by the outer clamp. The guide has that rule now, with a
sentence on why the obvious one is wrong. The test compares one clamp with two on 225 pairs of ranges.

### Prompt Context

**User prompt (verbatim)**

> do it and can you create a PR?

It answers the question "Do you want the corrected `clamp-clamp` in the toolkit's guide and test as a third commit?"

**Commit (code)** c1bcb69, "packages/toolkit: merge two clamps correctly in the guide and its test"

### What I did

- Changed the rule in `packages/toolkit/docs/guide.md` and `packages/toolkit/test/more.test.ts`.
- Wrote the scripts of step 2 anew for this ticket, with fixed seeds, and ran them. The implementation guide has these
  numbers now. Earlier runs with other seeds gave 34 open results of 18,000, and 2,347 copies that differ.

### What worked

- With the old rule the new test fails at `5..5 inside 0..0`. With the new rule it passes with checks off and on.
- `npm run -s gate -- test --base b09a630 --here` ran on this branch's final code, tree f905e965d97d. Only this diary
  changed after that. 106 of 148 items passed: the tests of `packages/toolkit` (87 per mode), `packages/meaning` (56
  per mode), `apps/typed` (43) and `tools/gate` (287, 5 skipped), all 33 type-checks, `jvm/jtreg` and `jvm/openjdk`.
- `npm run test:dist -w packages/toolkit` passed 87 tests per mode.

### What didn't work

- The gate's verdict is still FAIL, because the other 42 items did not run. They are the package ladder of `apps/js`:
  "fetch node-22.23.5 failed on laptop (exit 1)". This workspace cannot reach nodejs.org. The gate selects the ladder
  for any change in `packages/toolkit`. This branch changes only its guide and a test there.
- `go install github.com/go-go-golems/docmgr/cmd/docmgr@latest` failed with "dial tcp: lookup proxy.golang.org: no
  such host". This ticket was written by hand in docmgr's format, and `docmgr doctor` has not checked it.

### What should be done in the future

- Run `npm run gate -- pr` on uu and bling.
