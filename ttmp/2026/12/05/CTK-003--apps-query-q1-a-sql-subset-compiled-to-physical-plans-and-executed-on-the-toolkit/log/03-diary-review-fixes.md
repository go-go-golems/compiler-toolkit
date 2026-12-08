---
Title: 'Diary: review fixes'
Ticket: CTK-003
Status: active
Topics:
    - compiler
    - typescript
    - query
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:40:48.368899452-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: review fixes

The review findings on PR #3 (go-go-golems/compiler-toolkit), addressed by a subagent of the main agent. Steps are in
chronological order.

## Step 1: Reproduce both findings

The Codex review of PR #3 has two P2 findings, both about the hash aggregate's running FLOAT sum (`hashagg` adds
FLOATs in arrival order; `sortagg` and the reference evaluator add them exactly). Finding 4814342574
(`apps/query/src/planning.ts:55`): `observesRunning` lets every sort and limit pass a running sum up as if it only
observed it, but a sort whose key reads the sum decides the order with it, and a LIMIT above then keeps the wrong
group. Finding 4814342575 (`apps/query/src/physical.ts:78`): the overflow check is on the exact sum of the
magnitudes, but a running sum can still round past `Number.MAX_VALUE` to Infinity.

Both reproduce on the unchanged branch (`fd50f79`), in a scratch program and in two new tests that fail.

### Prompt Context
**User prompt (verbatim):** "Ok In a separate subagent, address code review issues: https://github.com/go-go-golems/compiler-toolkit/pull/2 https://github.com/go-go-golems/compiler-toolkit/pull/3 https://github.com/go-go-golems/compiler-toolkit/pull/4"
and "make sure the subagents keep diaries as well."
**Assistant interpretation:** For each Codex finding on the three PRs, reproduce it, fix it with a test that fails
before the fix, run each app's gates, commit and push to the PR branch, and answer the review thread; keep one diary
per ticket. This diary is the one for PR #3 (CTK-003, branch `ctk-003/query`).
**Inferred user intent:** The three PRs become mergeable without known correctness gaps, with evidence for each fix.
**Commit (code):** N/A (reproduction only)

### What I did
- Read both findings with `gh api repos/go-go-golems/compiler-toolkit/pulls/3/comments` (reviewed commit `106e00b`;
  the comments are anchored on `fd50f79`).
- A scratch program (`/tmp/claude-1000/s/143966256292/scratchpad/q1/repro.ts`, not committed) with
  `CREATE TABLE t (id INT, g INT, v FLOAT, PRIMARY KEY (id)); STATS t ROWS 1000 NDV (g 10);` (the statistics make
  `hashagg` the cost planner's choice) and the reviewer's two cases. Output:
  ```
  top plan:
  query top (ordered)  output: g ← t.g, s ← n2.s
  n4   λ 1
  n3   └ τ s DESC, g ASC, s ASC
  n2     └ hashagg group t.g; s = sum(t.v)
  n1       └ seqscan t AS t (g, v)
  ...
  top   reference: [[1,1]]  compiled: [[2,0.5]]
  total reference: [[1,1.7976931348623157e+308,3.5953862697246315e+307]]  compiled: [[1,null,null]]
  ```
  (`null` there is `JSON.stringify(Infinity)`.)
- Two tests in `apps/query/test/language.test.ts`, both failing on `fd50f79`:
  ```
  node --conditions=ctk-source --test --test-name-pattern 'FLOAT sum|overflows falls back' test/language.test.ts
  ✖ a sort that reads a FLOAT sum before the group columns decide the order keeps the sum exact (12.280271ms)
    AssertionError [ERR_ASSERTION]: top
      actual: [ [ 2, 0.5 ] ],
      expected: [ [ 1, 1 ] ],
  ✖ a hash aggregate's running sum that overflows falls back to the exact sum (2.055095ms)
      actual: [ [ 1, Infinity, Infinity ] ],
      expected: [ [ 1, 1.7976931348623157e+308, 3.5953862697246315e+307 ] ],
  ```

### Why
- Both are real. The first changes which rows a query returns, not only a value's last bits. The second returns a
  non-finite SUM and AVG that the reference does not, and only under one plan.

### What worked
- The reviewer's numbers reproduce exactly.

### What didn't work
- N/A

### What I learned
- The workbench has the first bug too: its pinned physical plan for `shop/paid_summary` (`test/reference/shop.json`)
  is `sort total DESC, ...` over a `hashagg` with `total = sum(p.fee)` (`fee` is FLOAT). Any fix therefore makes the
  port's plan for that query differ from the workbench's.
- The binder appends every output column to an ORDER BY as tie-breaker keys (`bind.ts`, `const all = [...keys,
  ...output...]`). A rule "a sort whose keys read a running sum is a decision" would therefore turn every ordered query
  that outputs a FLOAT sum into `sortagg`, even `ORDER BY g` on the group column, where the tie-breakers never decide
  anything.
- Why the existing checks did not catch the second finding: `compare.ts` accepts a bounded value when
  `|actual - expected| <= bound`, and the reference's bound is Infinity when the magnitudes are this large
  (`sumBound`), so `Infinity` was "within the bound".
- LIMIT requires ORDER BY (`bind.ts`), and FROM has no subqueries, so above the (single) aggregate there are only
  HAVING (select), projection, DISTINCT, sort and limit.

### What was tricky to build
- N/A (reproduction only).

### What warrants a second pair of eyes
- N/A yet.

### What should be done in the future
- See the fix steps.

### Code review instructions
- `apps/query/src/planning.ts` `observesRunning`; `apps/query/src/physical.ts` `aggregateValue`.

### Technical details
- Finding 1 data: group 1 `[1e16, 1, -1e16]` (exact sum 1, in arrival order 0), group 2 `[0.5]`.
- Finding 2 data: `u = 2 ** 971`, `[Number.MAX_VALUE - 3*u, 0.75*u, 0.75*u, 0.75*u, 0.75*u]`, one group.

## Step 2: An overflowing running sum falls back to the exact sum (finding 4814342575)

`aggregateValue` in `physical.ts` now keeps the running sum only when it is finite; otherwise the hash aggregate
adds the group again with `exactSum`. That value is the reference's, and it is finite: its magnitude is at most the
magnitudes' exact sum, which the existing check has already proven finite. AVG divides that sum, so it is fixed too.
This is the remedy the reviewer proposed. Raising an overflow error instead would make the error depend on the plan,
which the language promises it does not.

Committed alone with its test (`6908015`); the sort test was held back from that commit so the commit's tree passes.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Fix the second finding, with the failing test from Step 1.
**Inferred user intent:** A hash aggregate gives no non-finite result the reference does not.
**Commit (code):** 6908015 — "apps/query: a hash aggregate whose running FLOAT sum overflows adds the group again exactly"

### What I did
- `apps/query/src/physical.ts` `aggregateValue`: `inOrder` (the running sum, FLOAT under `hashagg` only), `sum = inOrder
  finite ? inOrder : exactSum(numbers)`; the header comment on `hashagg` says so.
- `apps/query/README.md`: the "`SUM` and `AVG` are exact" bullet says what happens on overflow.
- Committed with only the overflow test: saved the full `test/language.test.ts`, cut the sort test out, committed,
  restored the file.

### Why
- See the first paragraph.

### What worked
- `node --conditions=ctk-source --test test/language.test.ts`: 8/8 with the overflow test (the sort test not in the
  file); `npx tsc -p tsconfig.json` exit 0.
- `cd apps/query && npm test` on that state: `ℹ tests 35 / ℹ pass 35 / ℹ fail 0` and the checks run `4 / 4 / 0`
  (17 s).
- The scratch reproduction now prints `total ... compiled: [[1,1.7976931348623157e+308,3.5953862697246315e+307]]`.

### What didn't work
- No failures in this step.

### What I learned
- The rest of the hash aggregate's results are unchanged: only a non-finite running sum takes the new branch.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- That `exactSum` is finite whenever `exactSum(|x|)` is: `|Σx| <= Σ|x|` exactly, and rounding is monotone, so the
  rounded `|Σx|` is at most the rounded `Σ|x|`, which is finite.

### What should be done in the future
- N/A

### Code review instructions
- `apps/query/src/physical.ts` `aggregateValue`; test `a hash aggregate's running sum that overflows falls back to the
  exact sum` in `apps/query/test/language.test.ts`.

### Technical details
- N/A

## Step 3: A sort that compares on a FLOAT sum keeps it exact (finding 4814342574)

`observesRunning` used to let every sort pass a running sum through. Now a sort counts as a decision when it
compares on a bounded column, and the planner then chooses `sortagg`. The rule is narrower than "a key reads the
sum". The binder appends every output column to an ORDER BY as tie-breakers, so that blunt rule would also remove the
hash aggregate from `ORDER BY g` over `GROUP BY g`, where those tie-breakers never compare anything. A sort is
therefore still only an observation when the keys before the first key that reads a sum include every column its
rows are unique on. Above an aggregate, those are the group columns.

The corpus has one query this changes: `shop/paid_summary`. The workbench's pinned plan for it is a `hashagg` under
`sort total DESC`, which is the same bug. Instead of editing the workbench's fixture, `test/reference.test.ts` now
lists the port's own plan, strategy and work for that query as a deliberate divergence. The README explains the
rule; its tour block changed in one number (`top_spenders`: same rows, counted work 47 → 65).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Fix the first finding, with the failing test from Step 1; keep the README and tests true
or change them deliberately.
**Inferred user intent:** The compiled plan returns the reference's rows, not only values within a bound.
**Commit (code):** 33845e3 — "apps/query: a sort that compares on a FLOAT sum keeps that sum exact"

### What I did
- `apps/query/src/planning.ts`: `uniqueOn` (the columns an operator's rows are unique on: an aggregate's group,
  kept by select/filter/sort/limit/distinct/hashdistinct and by a projection that passes every one of them as a plain
  column), `sortedBefore` (walks the sort keys; true once every unique column is covered by an earlier plain column
  key, false at the first key that `readsAny` bounded column), and `observesRunning` uses them for `sort` (limits still
  pass).
- `apps/query/test/language.test.ts`: `a sort that reads a FLOAT sum before the group columns decide the order keeps
  the sum exact`. It checks the reviewer's `top` (now `[[1, 1]]` and `sortagg`) and a `last` query (`ORDER BY g DESC
  LIMIT 1`), which keeps `hashagg`. Both are compared with the reference.
- `apps/query/test/reference.test.ts`: `DIVERGENCES['shop/paid_summary']` with the port's strategy (optimizer;
  2797400 / 2797400 / 19002312400), physical plan text (a `sortagg` over `sort (enforcer) customer ASC`; estimated
  work 2797400) and work (optimizer; 11151 / 11151 / 479738), dumped by a scratch script
  (`/tmp/claude-1000/s/143966256292/scratchpad/q1/dump.ts`). `expectedOf` asserts that the workbench's plan really
  differs, so a stale entry fails. The workbench's values were 1182400 (estimate) and 6912 (work).
- `apps/query/README.md`: the semantics bullet; a paragraph after the `endpoint_weights` example (a sort that
  compares on a sum; the tie-breaker argument); the reference test bullet; "Three differences remain" with the new
  one. Blocks regenerated with `node ttmp/2026/12/05/CTK-003--*/scripts/03-readme-blocks.mjs --write`.

### Why
- The uniqueness rule is what makes the tie-breakers harmless. Without it the planner would lose the hash aggregate
  for most ordered queries that output a FLOAT sum.
- A divergence list instead of editing `test/reference/shop.json`: the fixtures are "the workbench's outputs", made
  by script 02 from the workbench. Editing them would make that claim false for one query without saying so.

### What worked
- Scratch reproduction: `top   reference: [[1,1]]  compiled: [[1,1]]`, plan `sortagg group t.g` over an enforcer.
- `cd apps/query && npm test`: `ℹ tests 36 / ℹ pass 36 / ℹ fail 0`, checks run `4 / 4 / 0`. This includes
  `differential.test.ts` (every alternative against the reference on 100 random and the exhaustive small databases)
  and `readme.test.ts`.
- README blocks script, check mode: `29 blocks, 0 stale`, exit 0.
- Root `npm test`: toolkit `ℹ tests 35 / ℹ pass 35 / ℹ fail 0` twice; app `36 / 36 / 0` and `4 / 4 / 0`.
- The toolkit was not touched (no QuickJS check needed).

### What didn't work
- The first `Edit` of `planning.ts` was refused (`File has not been read yet`); the `sed` that added `readsAny` to the
  import ran anyway, and tsc then failed with
  `src/planning.ts(4,37): error TS6133: 'readsAny' is declared but its value is never read.` Read the file and
  reapplied the edit; tsc exit 0.
- `npm test` after the fix, before the README and fixture work: exit 1,
  `✖ every output block and code excerpt of the README is current` (`README.md:138: stale output of q1
  examples/tour.sql --data examples/tour.json --stage results`; the diff was `top_spenders (2 rows, 47 work)` →
  `65 work`) and `✖ shop: the join orders, ...` (`paid_summary: strategy costs: optimizer 2797400, expected 1182400`).
  Both were expected consequences, handled as above.

### What I learned
- `top_spenders` in the README's tour is the reviewer's pattern exactly (`ORDER BY total DESC LIMIT 2` over a FLOAT
  `SUM`).

### What was tricky to build
- Uniqueness must hold under the sort's comparison, not only under grouping. GROUP BY's equality is `valuesKey`
  (JSON: NULL = NULL, -0 = 0) and the sort's is `order` (NULL = NULL, numbers by `<`), and within one column type
  they agree. So two groups never tie on all group columns in the sort.

### What warrants a second pair of eyes
- `uniqueOn`'s list of pass-through kinds covers the logical and physical operator names. A new operator kind above
  an aggregate would get `undefined`, which is the conservative answer: the sort then counts as a decision.

### What should be done in the future
- N/A

### Code review instructions
- `apps/query/src/planning.ts` `uniqueOn`, `sortedBefore`, `observesRunning`; `test/language.test.ts` (the two new
  tests); `test/reference.test.ts` `DIVERGENCES`, `expectedOf`.
- `cd apps/query && npm test`; `node ttmp/2026/12/05/CTK-003--*/scripts/03-readme-blocks.mjs`.

### Technical details
- `paid_summary`'s sort keys: `total DESC, customer, customer, fees, total, average`. The first key reads the bounded
  `n5.total` before `o.customer` is covered, so this is a decision.

## Step 4: Push and replies

The branch was pushed as a plain fast-forward, and both review threads were answered.

### Evidence and commits
- `git push`: `fd50f79..93697c6  ctk-003/query -> ctk-003/query` (6908015 overflow, 33845e3 sort, 93697c6 diary).
- Reply to 4814342574 (sort): https://github.com/go-go-golems/compiler-toolkit/pull/3#discussion_r4814743089
- Reply to 4814342575 (overflow): https://github.com/go-go-golems/compiler-toolkit/pull/3#discussion_r4814743153

### Noteworthy decisions or failures
- The workbench's fixtures were left as the workbench wrote them; the one divergence is listed in the test.

### Remaining requirements and next action
- The trial merge of #2 → #3 → #4 on `origin/main`, recorded in the CTK-005 review-fixes diary.

## Step 5: Trial merge of #2 → #3 → #4

The updated branches were merged in order onto `origin/main` (`77ed3c7`) in a scratch worktree (not pushed). The
known conflicts (between #2 and #3: `packages/toolkit/test/more.test.ts`, the guide's RuleSet table and
`package-lock.json`; for #4, the lock) were resolved by the recorded rerere resolutions. Regenerating the lock with
`npm install --package-lock-only` changed nothing. `npm ci` and the root `npm test` passed: toolkit 36/36 twice,
query 36/36 and 4/4, tensor 31/31, typed 35/35. The details, and one failure of mine (the root tests ran during
another agent's benchmark run), are in CTK-005's `log/05-diary-review-fixes.md`, Step 4.

### Evidence and commits
- Scratch merge commits `ac28e73` (tensor), `4cc31ef` (query), `456f585` (typed), on top of `77ed3c7`; not pushed.

### Noteworthy decisions or failures
- See CTK-005's review-fixes diary, Step 4.

### Remaining requirements and next action
- None for this PR; it is ready for the merge in order #2 → #3 → #4.
