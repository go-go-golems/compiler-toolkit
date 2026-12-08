---
Title: 'Diary: implementation'
Ticket: CTK-035
Status: active
Topics:
    - gate
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The implementation of CTK-035's six gate usability fixes (design-doc/01), one step per item, with commands, failures and commits."
LastUpdated: 2026-12-08T11:45:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: implementation

The diary of the subagent that implements CTK-035's six gate usability fixes, in the order of design-doc/01 §8. Steps
are chronological (oldest first).

## Step 1: The brief, the evidence, the baseline and the design

I read the repository's `AGENTS.md`, `tools/gate/README.md`, `docs/cli.md`, the relevant sources (`src/cli.ts`,
`src/scheduler.ts`, `src/remote.ts`, `src/plan.ts`, `src/verdict.ts`, `src/render.ts`, `src/server.ts`, `src/client.ts`,
`src/here.ts`, `job.ts`, `verdict.ts`, `prepare.ts`) and the judge's findings of CTK-031 round 2 (`findings.md`,
`findings-F.md` … `findings-H.md` in the eh-experiment worktree), took the test baseline, confirmed one bug the brief
did not name (explain counts a superseded request's never-run items as passed), and wrote design-doc/01 before any
code.

### Prompt Context
**User prompt (verbatim):** the coordinator's brief to this subagent, relaying the user's approval ("ok.") of the list.
Its opening and the six items, verbatim:

> Implement CTK-035: six usability fixes to **gated** (`tools/gate`) in the compiler-toolkit repository. They come
> from a blind review of how four coding agents used the gate, plus the coordinator's own reading of their
> transcripts. The user approved the list ("ok.").
>
> 1. **A job that dies before reporting becomes one line with its cause.** […] **Wanted:** one line per such job, of
>    the form `<suite> @<arch>: did not report (N items): <the first error line of its log, or the exit status>`, plus
>    the `log` command that shows it. Root causes are ranked above their consequences in the verdict's summary.
> 2. **`--suites` warns when it drops the changed workspace's own tests.** […] **Wanted:** the plan and the submission
>    name what `--suites` removed of the `own` rows (`--suites leaves out test/apps/wasm, test/packages/mid: the tests
>    of what you changed; add them, or use --also`). Keep it a warning, not a refusal.
> 3. **`log` accepts a job id.** `log j1226` today prints `gate: no request j1226`. A job id should resolve to its
>    request and behave like `log <request> --job j1226`.
> 4. **`status` shows a superseded request as superseded.** […] **Wanted:** `SUPERSEDED by rMMMM …` with its counts at
>    the time. It must never be shown as a FAIL. Check `wait` and `ledger` for the same mistake.
> 5. **An ETA.** […] Say "about" and round. With no history, give the configured estimate and say so. Design how the
>    estimate is computed (queue position, cores, the packer) before coding: write it in the design doc.
> 6. **`status --head`.** What is proven about the current tree: for HEAD (or the working tree, if dirty) list the
>    requests whose tree matches, by event, with their verdicts. Then say what's missing for the next event (`no
>    passing checkpoint on this tree`). This is so an agent can check its evidence before it says "done". Design the
>    output first.

(The brief's "How to work" section: design first, one commit per item with a test that fails without the fix, narrow
tests only, no `checkpoint`/`pr`/`server` and nothing on uu, update `docs/cli.md` and the README but not
`docs/user-guide.md`, push the branch at the end, no PR.)

**Assistant interpretation:** Six changes to the gate's client and server, designed in a design doc first, built one
commit each with a test checked to fail without the fix, documented in `cli.md`, and pushed on
`ctk-035/gate-usability`.
**Inferred user intent:** The gate's output stops costing agents minutes the ways round 2 showed, and an agent can
check its evidence before it says it is done.
**Commit (code):** N/A (design only; the commit follows this step).

### What I did
- Worktree `compiler-toolkit-wt/gate-usability`, branch `ctk-035/gate-usability` at 0f28126; the ticket directory was
  there, untracked.
- `cd tools/gate && npm test` → `ℹ tests 189 … ℹ pass 189 ℹ fail 0`, 36 s wall.
- Verified the brief's citations: `src/scheduler.ts:751` is the `the runner reported no outcome for it` note;
  `src/cli.ts:446` the `ledgerLines(…, 20, …)` call in `waitFor`; `src/cli.ts:476-491` `LEDGER_ORDER` and
  `ledgerLines`. `src/plan.ts:169` is the `everything` check; the `--suites` filter is three lines further, at 172.
- Probed a superseded request with the scheduler's test driver (a throwaway script, deleted): 3,315 items, none run →
  `view` `{"total":3315,…,"run":0,"pending":0}` state `superseded`; `explain` → `r1 ended (superseded); its verdict:
  npm run gate -- status r1` / `items: 3315 passed, 0 did not pass (…)`; `ledger` → 3,315 lines, all `pending`.
- `docmgr doc add --ticket CTK-035 --doc-type design-doc --title "Six usability fixes: design"` and `… --doc-type log
  --title "Diary: implementation"`; wrote design-doc/01 (§2-§7, one per item).

### Why
- The brief asks for the design before code, and for item 5 the estimate's computation in particular. Writing it
  showed two things the brief did not say: the coarse `suite 0 (1 failed)` comes from the client's verdict summing a
  record-less line (src/verdict.ts:81-82), not from the scheduler; and `status --head` on an exact tree hash would lose
  every checkpoint the moment the agent writes its diary (`ttmp/` is in the tree hash), so it also lists this
  worktree's requests whose tree differs only in the configuration's inert directories.

### What worked
- The scheduler being a state machine with no clock makes the ETA a forward run of the real scheduler on a copy of its
  live state (design §6.3), with no second model of the packer.

### What didn't work
- N/A.

### What I learned
- A superseded request's `pending` is 0 (endRequest detaches its items), which is why `explain` counts them as passed
  and `ledger` as `pending`: the same root as the status FAIL.
- `job.ts` runs from the tree, `remote.ts` from the server: the first error line has to be found by the job (the tree's
  code) and carried in `end.json`, with the exit status as the fallback for trees from before.

### What was tricky to build
- N/A (design).

### What warrants a second pair of eyes
- Design §2.3's reading of "the verdict's summary" as the ledger section (the demand lines keep the plan's order).
- Design §7.2's inert-directory equivalence for `status --head`.

### What should be done in the future
- N/A.

### Code review instructions
- Read design-doc/01; each section names the files and lines it changes.

### Technical details
- Evidence: `compiler-toolkit-wt/eh-experiment/ttmp/2026/12/07/CTK-031--*/results/round-2/judge/findings.md` #3
  (dead jobs), #4 (`--suites`), #6 (`log j1226`), #5 and #9 (waiting, durations), #2 (no checkpoint of the delivered
  state).
