---
Title: 'Diary: improvement plan'
Ticket: CTK-033
Status: active
Topics:
    - gate
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T04:58:53.599713207-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: improvement plan

The diary of the subagent that wrote CTK-031's results and turned them into this ticket's ranked plan for the gate
(`tools/gate`, gated, this repository's `.gate.d/`). It changes no code. Steps are chronological.

## Step 1: The request, the sources, and the worktree

The coordinator asked for two documents: CTK-031's results (in the experiment's worktree, on `ctk-031/experiment`) and a
new ticket, CTK-033, whose design doc ranks every gate improvement the experiment's evidence supports. I read the
experiment's design, both of its diaries, the coordinator's friction log, the collected gate records and contention,
the transcript metrics, the blind judge's findings and scores, and each agent's friction log, friction summary and
report-turn response. Then I made the worktree `compiler-toolkit-wt/gate-improve` on a new branch from `origin/main`
and created the ticket there.

### Prompt Context
**User prompt (verbatim):** the user's words, as the coordinator relayed them: "we judge if `gate` has been used
effectively, the actual work done doesn't really matter all that much, it's more to check if gate needs to be improved
(or its documentation, its behavior, or the gate scripts, etc...)" and "write down everything that doesn't work well,
so that we can improve gate". The rest of the request is the coordinator's brief (a summary, not the user's words):
write `design-doc/02-results-what-four-agents-showed-about-the-gate.md` in CTK-031 and commit it on
`ctk-031/experiment`; create CTK-033 in a new worktree `compiler-toolkit-wt/gate-improve` on `ctk-033/gate-improve`
from `origin/main`, with a design doc that ranks each improvement by evidence (agents that hit it, measured cost, the
judge's rank against the agents' summaries), each with the problem, the verified cause at 203187b and on
`origin/main`, the proposed change with its interface, the test, and the size; group them as gate behaviour, CLI,
docs, and `.gate.d`/brief; include the coordinator's entries and the isolation gaps as design questions; a short
"not the gate" section; one task per improvement; no code changes, no push, read-only on the agents' worktrees and uu.
**Assistant interpretation:** Two evidence documents and a backlog. Every number must come from a file; every code
claim must be checked at `file:line`.
**Inferred user intent:** A gate backlog the next implementer can take in order, with the reason for each item and a
test that shows it done.
**Commit (code):** N/A (documents only; see Step 4).

### What I did
- Read in `eh-experiment/ttmp/2026/12/07/CTK-031--*/`: `design-doc/01-…`, `log/01-diary-experiment-setup.md`,
  `log/02-diary-collection.md`, `various/gate-friction-coordinator.md`, `results/eh-config-key.json`,
  `results/judge/{findings,scores,judge-reply,findings-A}.md`, `various/collected/latest/{contention.json,
  gate-records/*.json,state.json}`, `various/minitrace/{A..D}/metrics.json`, `various/minitrace/isolation.json`,
  `various/kit/{impl,continue,report}/logs/{started,exits}.txt`, `scripts/19-continue-impl.sh`,
  `various/prompts/continue/template.md`.
- Read in each `eh-<l>/ttmp/2026/12/08/CTK-032-<L>--*/various/`: `gate-friction.md`, `gate-friction-summary.md`, and
  the review responses (`gate-use-review.md` for A, `gate-review-response.md` for C, `03-gate-feedback.md` for D; B's
  is the first half of its summary).
- `git -C compiler-toolkit worktree add ../compiler-toolkit-wt/gate-improve -b ctk-033/gate-improve origin/main`
  (HEAD 1d3adfc); `docmgr ticket create-ticket --ticket CTK-033 --title "gate improvements from the CTK-031 experiment:
  branch fetches that run, gate log, visible supersession, ticket-script docs, …" --topics gate`; `docmgr doc add` for
  this diary and the design doc.

### Why
The judge saw a neutralized pack; the results document may name configurations, and the improvement plan has to rest
on the raw records, not on the judge's summary of them.

### What worked
- `git fetch origin` printed nothing; `git ls-remote origin main` gives 1d3adfc, and
  `git diff --stat origin/main 203187b -- tools/gate .gate.d` is empty: every `file:line` at the agents' base holds on
  current `origin/main` too (203187b is 1d3adfc plus the CTK-032 brief).

### What didn't work
- A first loop over line ranges in zsh (`for r in 'config-api.md 29 29' …; do set -- $r; …`) printed
  `sed: -e expression #1, char 1: unknown command: ','` for every range: zsh does not split `$r`. Rerun under
  `bash -c`, which does.

### What I learned
- The report turn ran 09:43:57-09:50:07 UTC (`various/kit/report/logs/started.txt`, `exits.txt`), not from 09:22 as the
  coordinator's timeline says; 09:22:29 is when collection started (`various/collected/20261208T092229Z`).
- The continuation prompt tells each agent to send "a `checkpoint` at each milestone as the brief's §3 says"
  (`various/prompts/continue/template.md`). A and B sent 14 checkpoints and no `test` in it; the judge scored that as
  agent error.

### What was tricky to build
N/A.

### What warrants a second pair of eyes
N/A at this step.

### What should be done in the future
N/A.

### Code review instructions
N/A.

### Technical details
N/A.

## Step 2: The numbers behind the results, and what contradicts the judge

Before writing, I recomputed what the collected records could answer that the collection scripts had not: per-agent
queue waits from the job list, the time of each drain, waits by architecture, and the cores in use while jobs were
queued. Then I checked the judge's code claims at 203187b, and wrote CTK-031's `design-doc/02-results-…md`.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Every number in the results from a file; computations stated.
**Inferred user intent:** Results that can be trusted without rerunning the collection.
**Commit (code):** see Step 3.

### What I did
- Python over `various/collected/latest/state.json` (`jobs`, `log`, window 05:21:00-09:22:00): job waits per requester
  and event (A `checkpoint` median 646 s, p90 2,590 s; B 788/1,175; C 323/598; D no checkpoint), per architecture (x64
  checkpoint 771 s, arm64 171 s), never-started jobs (A 108, B 10, C 15, D 0), core-seconds per host (uu 89,867, bling
  22,697 over 14,460 s), and per minute the busy cores while x64 jobs were queued (136 such minutes, mean 10.17 busy).
- The drain entries in `state.json`'s `log`: timestamps 1796692012483 (01:06:52), 1796719547695 (08:45:47) and the
  bling one at 08:45:50.
- D's fetch at r941: `git -C eh-d show 75c5f8d:apps/wasm/src/spec/ehdata.ts` has no `existsSync(root)` check;
  `git show 192456a` adds it ("extracted already").
- Read the gate at `eh-base`: `src/remote.ts:515-532`, `src/catalogue.ts:82`, `src/scheduler.ts:346-351,422-428,
  637-645,727-741,973-990,1134-1153`, `src/deploy.ts:86,233-255`, `src/hostd.ts:49,161-163`, `job.ts:179,197-201`,
  `src/cli.ts:79-115,236,250-251,295,322-333,356,375-418`, `src/render.ts:13-28`, `src/server.ts:116-131`,
  `src/types.ts:73,89,98-126,248-250`, `src/verdict.ts:59`, `verdict.ts:64-72`, `config.ts:279`, `load.ts:14-16,150`,
  `src/plan.ts:116-159`, `src/policy.ts:22,32`, and the docs lines the judge cites.

### Why
The judge read a pack whose `contention.json` mixes window values with the server's lifetime counters; the plan in
CTK-033 should not inherit that.

### What worked
- Every `file:line` the judge gives for findings 1-10 shows the behaviour it describes (a few are off by one to three
  lines: the `status` rewrite is `cli.ts:89-95`, not `86-93`).

### What didn't work
- N/A (no command failed).

### What I learned
- The window held two drains, not three; the third was at 01:06:52, during a `gated-a` pr request.
- r941's retries ran one after another (j951 → j953 → j954 → j955), each failing with `ENOTEMPTY`: an existing target
  directory (D's hand-made one), not a race.
- uu's idle half is explained by documented policy: two of twelve cores kept for `test` work (`policy.ts:22`,
  `headroom.share: 0.17`) and the wide-job reservation (`scheduler.ts:973-990`).
- The server already holds each demand's suite as submitted (`Demand.run.suite`, `types.ts:73`, `:89`); `judgeDemand`
  takes the suite from the local checkout instead (`src/verdict.ts:59`). That makes CTK-033's B3 a small change.
- `free in about 0 s` has a code cause: running jobs' estimated ends floored at now (`scheduler.ts:980-981`), and the
  message leaves out the headroom cores (`:978-979`, `:990`).
- C's dispute of the judge's "2.6 h left" is contradicted by `various/kit/continue/logs/exits.txt` (C 06:42:46).

### What was tricky to build
- Telling the two verdicts apart in every count: the records' `fail` for A's r900 is the scheduler's item-level
  verdict, while A's diary has the client's `PASS`. The results say which one each number is.

### What warrants a second pair of eyes
- The drain explanation rests on D's committed code; D's friction log describes a file-count fast path at r941 that
  the committed 75c5f8d does not have. The gate submits the working tree, so an uncommitted version may have run.

### What should be done in the future
N/A.

### Code review instructions
- Read CTK-031 `design-doc/02-results-what-four-agents-showed-about-the-gate.md` §4-§6 against
  `various/collected/latest/gate-records/*.json` and `contention.json`.

### Technical details
- Window: 1796707260000-1796721720000 ms (05:21:00-09:22:00 UTC).

## Step 3: The ranked plan, its tasks, and the order decision

I wrote the design doc (`design-doc/01-gate-improvements-ranked-by-the-ctk-031-evidence.md`): 18 improvements in four
groups (B gate behaviour, C CLI, D docs, R this repository's `.gate.d/` and AGENTS.md), each with its evidence, cause,
interface, test and size; the isolation gaps as three design questions; and a "not the gate" section. Then one task per
improvement in rank order (plus one for the design questions), the index overview and the changelog.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** A backlog someone can take top to bottom; every claim checkable.
**Inferred user intent:** Improve the gate where it measurably failed its users first.
**Commit (code):** see Step 4.

### What I did
- Checked the line numbers the plan cites that Step 2 had not: `src/cli.ts:217-243` (submit option loop; `--requester`
  at 231, `--task` at 232), `:276` (toolchains asked before planning), `:114-115` (cancel), `src/remote.ts:618-619`
  (`hosts` rows "for <requester>"), `src/scheduler.ts:1162` ("shared: made for"), `src/types.ts:84-89` (`JobRun`),
  `AGENTS.md:62-63,76-77` on `origin/main`, `tools/gate/package.json:14` and `package-lock.json`'s
  `packages["tools/gate"]` (`bin: None`).
- `docmgr task add --ticket CTK-033 --text …` 19 times; `docmgr doctor --ticket CTK-033`.

### Why
- The order is agents-hit weighted by measured cost, as the judge ranked, then checked against each agent's own top-five
  list. Strictly by agent count C1 (all four agents) would come first; B1 stays first because it blocked three agents
  outright, cost 4 requests and three workarounds, and is first in every list of an agent that met it.
- R1 sits at rank 5, beside D1, because it is the cheapest part of the same evidence (AGENTS.md's `45-name.ts` is where
  the brief's failing number came from).
- B4 (server code vs tree) has only the coordinator's evidence and ranks 14 by the rule; the doc says why it is still
  urgent: it is the only item that can produce a wrong verdict.

### What worked
- `docmgr doctor`: one warning, `unknown_topics … gate (3 docs)`, the same one CTK-031 carries; left as is.

### What didn't work
- My first `Write` of the design doc failed: `File has not been read yet. Read it first before writing to it.` (the file
  docmgr created). Read it, then wrote.
- Correction to Step 2 (by this author): "src/cli.ts:…236…" there is wrong; the `--requester` option is at
  `src/cli.ts:231` and `--task` at `:232`. The design doc cites the right lines.

### What I learned
- The example number 45 is not the brief's invention: `AGENTS.md:76-77` on `origin/main` gives `gate/45-name.ts`.
- The server can already serve B3 (the submitted suite is in `Demand.run.suite`) and C1's host access (the executor's
  `has` op shows the server can ask a host small questions); both are smaller than they first look.

### What was tricky to build
- Keeping proposals from inventing numbers: example messages use real request ids where the sources have them and
  placeholders (`N`, `P`, `M`, `<hash>`) elsewhere.

### What warrants a second pair of eyes
- B1 removes fetch names from host needs. Any host that relies on a fetch's directory existing for placement (rather
  than the job fetching it) would lose that; I found none (`data:gb-roms` is a `data` entry), but the suites in
  `.gate.d/` were read only for `fetch` and `data` declarations.
- B2's new end kind changes the scheduler's retry path (`src/scheduler.ts:727-741`); a fetch that fails for a host
  reason (a full disk) would then not drain the host.

### What should be done in the future
- The design questions in §8 need the user's decision before any isolation change.

### Code review instructions
- Read design-doc/01 §3.2 (the list), then any section against the cited `file:line` at `eh-base` (203187b) or
  `origin/main`.

### Technical details
N/A.

## Step 4: Commits

Both documents are committed on their branches; nothing was pushed, nothing in the agents' worktrees or on uu was
written.

### Evidence and commits
- `ctk-031/experiment` (worktree `eh-experiment`): f652c53 — "CTK-031 results: what four agents showed about the gate
  (design-doc/02)". Staged by name; the coordinator's untracked `results/heads*.json` and the collected data were left
  untracked.
- `ctk-033/gate-improve` (worktree `gate-improve`, from origin/main 1d3adfc): 41d1fde — "CTK-033: gate improvements
  ranked by the CTK-031 evidence (design doc, tasks, diary)"; this step in the next commit.
- `node tools/gate/refs.ts --inert ttmp/`: "No workspace's code names a path under ttmp/ (.)".

### Noteworthy decisions or failures
- Contradictions with the judge, recorded in CTK-031 results §6.3: two drains in the window, not three; r941's
  ENOTEMPTY was an existing directory, not a race; C's source reading was 16 s at the cited times, not about 10 min;
  C's isolation entries are 15, not 10; C sent 6 `test`s, not 5; finding 18 has a code cause. C's own dispute of the
  judge's "2.6 h left" is contradicted by the kit's `exits.txt`.

### Remaining requirements and next action
- The tasks in `tasks.md`, in order; the user's decision on §8's design questions.
