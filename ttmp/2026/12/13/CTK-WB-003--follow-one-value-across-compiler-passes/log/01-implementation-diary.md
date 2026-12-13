---
Title: Implementation diary
Ticket: CTK-WB-003
Status: active
Topics:
    - js
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T13:03:10.812429702-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

Steps are in the order the work happened. Steps 1 to 4 were written together after Step 4, from the commands, saved output and commits of the session. Later steps are written as they happen.

## Step 1: Take over the workbench and record what today's diff says

The handoff recommends making one changed expression readable across two passes. I read it, the repository rules, the gate guide (chapters 1 and 8), the feature-test playbook and the relevant QJS Bench views, then recorded the existing diff before changing anything.

The main checkout has unfinished Elixir, roadmap and gate changes. I work in a separate worktree so they stay out of my commits and out of the tree the gate tests.

### Prompt Context

**User prompt (verbatim):** "Please take over work on the compiler workbench in this repository. Read AGENTS.md and ttmp/2026/12/13/CTK-WB-002--javascript-pipeline-inspection-through-native-assembly/reference/01-workbench-handoff-for-claude-code.md first. The user wants an elegant, feature-rich workbench like QJS Bench, especially the IR listings. Continue with the first implementation recommended in the handoff, through implementation, browser verification, a detailed diary in a new ticket and scoped commits at appropriate intervals. Preserve unrelated changes, use the gate as instructed, and leave the persistent compiler server for a separate request. Use tmux for long-running commands. Do not push or publish."

**Assistant interpretation:** Improve the existing IR and Passes views so a reader can follow one value through a change, and prove it in the browser.

**Inferred user intent:** Understand what the optimizer did to an expression without finding it again by eye at every step.

**Commit (docs):** 3add89b — "CTK-WB-003: design following one value across passes, with today's diffs as the baseline"

### What I did

- `git worktree add -b ctk-wb-003/follow-a-value ../compiler-toolkit-wt/wb-follow main` at `48152d9`, then `npm ci`. `48152d9` is the gate base for the whole ticket.
- Wrote `scripts/01-baseline.mjs` and ran it in tmux on `twice`, `gcd` and `stack` with a profile on RV32. It saves each step's IR as text and one screenshot per example.
- Read how the toolkit records history and origins (`packages/toolkit/src/ir.ts`) and wrote the design.

### Why

The handoff warns that a textual diff can mistake renumbered values for changed semantics. I wanted the real cases before choosing a way to match values.

### What worked

The baseline shows two failures of the text diff. `rv32/rv32-i64` in `twice` renumbers every value, and the diff marks the same addition as removed and added. `mid/simplify` in `gcd` changes an operand from `%10` to `%35` and the diff does not say why. See `sources/before-twice-steps.txt` and `sources/before-gcd.png`.

### What didn't work

`packages/toolkit/src/provenance*.ts` does not exist. The search failed with `(eval):1: no matches found: src/provenance*.ts`. Provenance is in `ir.ts`.

### What I learned

A value keeps its object and its id while passes edit a function. Lowerings make new values whose origin is the old one. `mod.clone()` copies have the copied value as origin and no `created by` event. An erased value keeps its history, including `replaced by %35`.

### What was tricky to build

N/A. This step only measured.

### What warrants a second pair of eyes

The choice to work on a branch. The previous tickets committed to `main` directly.

### What should be done in the future

N/A

### Code review instructions

Compare `sources/before-gcd.png` with the design's first section.

### Technical details

The steps of `twice` that change it: 0 ign/translate, 1 tjs/speculate, 2 mid/lower, 3 mid/inline, 4 mid/simplify, 18 rv32/bounds-checks, 24 rv32/rv32-i64, 25 rv32/rv32-f64, 29 rv32/dce, 32 rv32/select-rv32, 33 rv32/user, 34 rv32/dce. `stack`'s final step has 1,486 lines in the page.

## Step 2: Record identities and compare snapshots by them

Each printed line now carries the identity of its value, the identities it was made from, and each snapshot carries the events since the one before it. `compare.ts` pairs values by these, and `track` follows one value through all steps.

Two RV32 passes recorded no origins at all, so the path broke there. They now can, on request.

### Prompt Context

See Step 1.

**Commit (code):** 288db17 — "backend: record what each RV32 legalized value was rebuilt from, on request"

**Commit (code):** 32fa965 — "workbench: compare snapshots by recorded identity and follow a value through them"

### What I did

- `packages/workbench/src/trace.ts`: `identify` and `Tracer.events`. `adapter.ts`: the fields. `compare.ts`: `compare`, `track`, `changedTokens`.
- `packages/backend/src/rv32/legal/split.ts`, `legalize.ts`, `compile.ts`: `keepOrigins`, off by default. The workbench turns it on.
- `apps/workbench/src/js/decode.ts` validates the new fields. Captures without them still open.
- Tests: `packages/workbench/test/compare.test.ts` (9 cases), `packages/backend/test/rv32-origins.test.ts`, and a comparison of the live and decoded path in `apps/workbench/test/pipeline.test.ts`.

### Why

The text diff stays only for snapshots with no shared identity. Keeping origins keeps every stage's module alive, so ordinary compiles should not pay for it. The Wasm backend already has an option of this name and reason.

### What worked

`scripts/02-compare-captures.mjs` on profiled captures. Changes, additions and removals by identity, against lines added and removed by text:

| Example, step | By identity | Only renumbered | By text |
| --- | --- | --- | --- |
| twice, rv32-i64 | ~3 +2 −1 | 2 | +8 −7 |
| gcd, rv32-i64 | ~13 +4 −3 | 11 | +29 −28 |
| stack, rv32-f64 | ~465 +533 −238 | 1,305 | +2198 −1903 |

These are from before the fix to block parameters in Step 3. The largest comparison took 17.6 ms.

### What didn't work

- The first run fell back to text at `rv32-i64` and `rv32-f64` because `splitPass` named no origins. In `stack` that fallback took 342 and 358 ms. `keepOrigins` fixed both.
- `tk.pass('fold').fn(…)` in the new test: `TypeError: tk.pass(...).fn is not a function`. Then `.func`, which does not exist either. The method is `.run`.
- Three of the nine tests then failed with `TypeError: a has no blocks: .use(tk.frag.cfg) to define functions`. The test IR needed the fragment.
- Two `grep` calls failed in zsh with `(eval):1: no matches found: --include=*.ts`. The pattern needs quotes.

### What I learned

The profiled `stack` capture was already 22,125,444 bytes before this work, over the importer's 20 MiB limit. It could never be opened. It is 29,322,353 bytes now. About 14 MB is the lineage stored for every value at every step. The limit is 64 MiB.

### What was tricky to build

- An operand number can be reused by another value. `rename` gives an operand without a successor a form that equals nothing, so it always counts as changed.
- One value can become several. The pair is the value itself, else the same operation, else a call, else the first. The rest are additions that name their origin.
- `mod.fn` gives parameters no origin. With the same number of parameters before and after, they pair by position. With another number they do not pair.

### What warrants a second pair of eyes

`copied` in `trace.ts` recognizes a clone from its public history, because `_cloneOf` is internal to the toolkit.

### What should be done in the future

Store lineage once per value in a capture, which would shrink large traces.

### Code review instructions

Start with `compare.ts` and its tests. Then `node --conditions=ctk-source scripts/02-compare-captures.mjs CAPTURE --rows 25`.

### Technical details

Identities are one counter in the worker. They are never compared between compiles.

## Step 3: Build the comparison and the followed value into IR and Passes

The IR view has a marked Listing and a two-column Compare, a fold for unchanged rows, and a strip under the listing for the followed value. Stepping keeps the value, its place on screen and the keyboard focus. Passes counts each step's changes and shows what it did to the value.

### Prompt Context

See Step 1.

**Commit (code):** 879db87 — "toolkit: block parameters take the builder's origin, as the guide says of every value built next"

**Commit (code):** ceb7f93 — "workbench: compare a step side by side and follow one value through the passes"

### What I did

- New `packages/workbench/src/page/ir-view.ts`. `app.ts` holds what is followed (`S.follow`), finds it at the shown step (`locate`) and remembers the shown stage over a recompile or a change of target (`places`).
- `dock.ts` gives the focus back after a view renders again. Escape returns to IR from Lineage, Source, Output and CFG.
- `b.params(block, n)` now takes the origin set by `b.origin(…)`, with a test.

### Why

QJS Bench explains the selected row next to its passes. It has three passes and can show three columns. We have up to 43 steps, so two columns and a path of the steps that changed the value fit better.

### What worked

With real clicks and keys in Chromium, `gcd` at `simplify` shows `%11 = f64.eq %4, %10 → %11 = f64.eq %4, %35` and `%10 · simplify: replaced by %35`. Followed on, the same value becomes `helper __eqdf2` and then `call`. A step in `stack` took 39 to 52 ms in ten presses of ▶. See `sources/after-gcd-compare.png`, `after-gcd-rv32.png`, `after-stack-compare.png`, `after-narrow.png` and `after-gcd-dark.png`.

### What didn't work

- The first version said "No event recorded on this value" at `rv32-f64`, although the origin is recorded. It now says `rv32-f64: made from %9`.
- Block arguments still showed as removed and added. `b.params` ignored the origin, against the guide's "the values built next". That is the toolkit fix.
- The existing pink tint of the selected source line covered the colors of removed and added rows. In IR it now only colors the position label.
- `node --test test/more.test.ts` without `--conditions=ctk-source` failed as a whole file. With the condition all 16 pass.

### What I learned

With block parameters fixed, `rv32-i64` no longer counts as a change of `gcd`'s comparison. Its operands pair with their rebuilt block arguments.

### What was tricky to build

Every selection used to rebuild the view, which lost the scroll position and the focus. The view now keeps its list while the listing is the same and only redraws rows. When the step changes, it puts the followed row at its old distance from the top. When the new list is too short to scroll that far, the row moves.

### What warrants a second pair of eyes

- `sides` in `ir-view.ts` puts the earlier snapshot on the left, also when the pin is the later one.
- The toolkit change reaches every workspace, although it only adds provenance.

### What should be done in the future

Parameters of functions rebuilt by the RV32 split have no origin when their number changes.

### Code review instructions

Build the page, open `#gcd`, enable **Profile once**, inspect RV32 and follow the README section "Compare passes and follow a value".

### Technical details

Compare uses two columns from a tile width of 680 pixels and `−`/`+` rows below it. Each mark has a glyph and a color.

## Step 4: Count the work before and after, and run both pages

I asked both builds the same question: why does `gcd`'s comparison read `%35` after `simplify`? Then both browser suites ran through the gate.

### Prompt Context

See Step 1. While this ran the user added, verbatim: "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)". I had committed but not written the diary. Steps 1 to 4 are the backfill.

**Commit (docs):** e0cebc0 — "CTK-WB-003: record the walk before and after, with screenshots"

### What I did

- `scripts/04-before-walk.mjs` drives the page built from the base in the main checkout. `scripts/03-shots.mjs` drives the new one.
- Extended `apps/workbench/build/smoke.ts`: the addition in `twice` followed with the keyboard alone, pins in both directions, a removed value and its return, an imported trace, and calls in C's `hello` followed to x86-64.

### Why

The handoff asks for the number of manual selections, and to keep or drop the experiment based on it.

### What worked

| | Before | After |
| --- | --- | --- |
| Actions from `mid/lower` | 9 | 4 |
| Values selected by hand | 4 | 1 |
| Learned that `%10` was replaced by `%35` | no | yes |

Before is every action in `sources/before-walk.txt` after choosing `mid/lower`. After is click, `c`, `]`, `]`. I keep the experiment.

Both browser suites passed, served and as a local file: `sources/browser1.txt`, 2 items in 3:03.

### What didn't work

The first smoke run had three failures, all in my new checks. The shortened path made `}` `}` go one step too far, to `select-rv32`, which failed two of them. The third expected the row at exactly the same height in an 8-line function that cannot scroll (`12 to 7`). The check now asks that the row is in view.

### What I learned

The old Lineage could not answer the question at all. It shows the history up to the step it was printed in, and the replacement happens in the next one.

### What was tricky to build

Keys have to be sent through `Input.dispatchKeyEvent`. A synthetic event would not test the focus.

### What warrants a second pair of eyes

The gate verdict above is for the browser suites only. The required suites of the changed packages have not run yet.

### What should be done in the future

Run the scoped checkpoint. The change reaches the toolkit and the backend, so it includes the suites those reach.

### Code review instructions

Read `followValue` in `apps/workbench/build/smoke.ts`.

### Technical details

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 48152d9 --suites browser/js,browser/c`

## Step 5: Test the packages, QuickJS, C, old traces and a pin across an edit

The four changed packages passed on uu, and the toolkit's tests passed on QuickJS. I then looked at the states no screenshot had covered: the C page, a pin kept across an edit, a trace captured before this ticket and the largest trace.

The scoped checkpoint was submitted as r4943 on tree `d30dc76ba14ea1f3`. Its verdict is in the next step.

### Prompt Context

See Step 1 and the follow-up in Step 4.

**Commit (docs):** "CTK-WB-003: check C and a pin across an edit, and record the package tests"

### What I did

- Focused gate test r4934, `sources/test1.txt`.
- `scripts/05-shots-pin-c.mjs` for `sources/after-c-loops.png` and `after-pin-edit.png`.
- `scripts/06-toolkit-on-quickjs.sh`, which builds QuickJS with ctk-c and runs `quickjs-check.mjs` on it. Output in `sources/quickjs.txt`.
- Imported a `twice` trace captured from the base commit and the 29 MB `stack` trace in Chromium, and stepped through every change.

### Why

`AGENTS.md` asks for the QuickJS run when the toolkit's `src/` changes. Old traces and C use the same view with less recorded data.

### What worked

- r4934 passed 60 items in 1:34. In each mode: toolkit 62, backend 28, workbench 24, the app 42.
- QuickJS passed all 62 toolkit tests with checks off and on.
- In C's `sum_squares`, `%16` shows `%22 · simplify: replaced by %23`.
- The pin survives the edit. The header reads "matched by text" and keeps the stage, `mid/simplify`.
- The old `twice` trace opens and every comparison says "matched by text". The `stack` trace steps in 10 to 18 ms and follows an addition to step 42.

### What didn't work

- No `qjs-run` binary was found on this machine. A search of the whole disk hit the two-minute limit and I stopped it.
- CTK-011's `64-qjs-runner.sh` failed on every file with `apps/c/out/native/ctkc-wasi: No such file or directory`. The WASI host is now in `apps/wasm/out/wasi`. I left that script as the record of its ticket and wrote script 06.
- The import check first ended with `Error: timed out waiting for Page.loadEventFired`. Opening the same URL with the same fragment does not load the page. The script uses a new tab.

### What I learned

`sum_squares` is inlined and removed in C's `loops`, so its path ends in Mid and x86-64 has no steps for it.

### What was tricky to build

N/A

### What warrants a second pair of eyes

Across an edit, one inserted value renumbers the rest, and the text comparison shows it (`+27 −27` for one changed operator in `gcd`). It is labelled, and it is still a poor view of a small edit.

### What should be done in the future

- Pair two compiles by structure, labelled as a guess.
- Lineage for C asks for the final IR and shows `Error: sum_squares is not in the mid IR` in red for a removed function. That message is from before this ticket. The strip under the listing already has the recorded path.

### Code review instructions

Run `scripts/06-toolkit-on-quickjs.sh` with `CTK_THIRD_PARTY` set.

### Technical details

`npm run -s gate -- checkpoint --base 48152d9 --no-supersede`
