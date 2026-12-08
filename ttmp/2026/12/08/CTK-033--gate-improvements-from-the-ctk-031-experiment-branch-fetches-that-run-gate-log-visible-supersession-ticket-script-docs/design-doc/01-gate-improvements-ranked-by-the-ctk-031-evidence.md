---
Title: Gate improvements ranked by the CTK-031 evidence
Ticket: CTK-033
Status: active
Topics:
    - gate
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: tools/gate/src/remote.ts
      Note: the submit-time data probe (515-532), records (551), hostsView (602-624)
    - Path: tools/gate/src/scheduler.ts
      Note: supersession (346-351), unrunnable (422-428), drains (637-645), retries (727-741), the cores estimate (973-990), explain (1150-1167)
    - Path: tools/gate/job.ts
      Note: a fetch failure returned as infra (197-201)
    - Path: tools/gate/src/cli.ts
      Note: option parsing of server commands (79), status (83-102), requester and task defaults (250-251), ledger lines (410-420)
    - Path: tools/gate/src/render.ts
      Note: status lines; failures grouped without regard to failuresAllowed (13-28)
    - Path: tools/gate/src/verdict.ts
      Note: the judge takes the suite from the local checkout (59)
    - Path: tools/gate/src/plan.ts
      Note: --suites asks for and filters at once (116-159)
    - Path: tools/gate/docs/config-api.md
      Note: fetch (114, 513-528), event ordering (29, 306)
    - Path: tools/gate/docs/user-guide.md
      Note: logs on the host (556-557, 885-887), .local links (802-853)
ExternalSources: []
Summary: "Eighteen gate improvements, ranked by how many of CTK-031's four agents hit each and what it cost them, each with its verified cause at 203187b (identical on origin/main 1d3adfc), the proposed interface, the test that shows it fixed, and its size; the isolation gaps as design questions."
LastUpdated: 2026-12-08T06:00:00-05:00
WhatFor: "The gate's backlog after CTK-031: what to change, in what order, and how to know it is done."
WhenToUse: "Before working on tools/gate, its docs or .gate.d/ after the EH experiment."
---

# Gate improvements ranked by the CTK-031 evidence

## 1. What this ticket is for

The gate is how every test in this repository runs: `npm run gate -- EVENT` in a worktree plans what the event needs,
uploads the tree, submits it to one shared server (gated, on uu), and judges the verdict. CTK-031 put four coding
agents (A, B, C, D) on one real task, WebAssembly exception handling, against that server at the same time, to find out
where the gate fails the people and agents who use it. The user's words: "we judge if `gate` has been used effectively,
the actual work done doesn't really matter all that much, it's more to check if gate needs to be improved (or its
documentation, its behavior, or the gate scripts, etc...)", and "write down everything that doesn't work well, so that
we can improve gate".

This document turns that experiment's evidence into a ranked backlog. Each improvement states the problem with the
evidence quoted (request ids, friction-log entries), the cause verified in the source at `file:line`, the proposed
change with its interface, the test that would show it fixed, and its size. The experiment's own write-up, with every
count this document cites, is CTK-031 `design-doc/02-results-what-four-agents-showed-about-the-gate.md` on branch
`ctk-031/experiment`. The agents' friction logs are in their worktrees, `compiler-toolkit-wt/eh-<l>/ttmp/2026/12/08/
CTK-032-<L>--*/various/gate-friction.md`.

All `file:line` references are at 203187b, the agents' base. `git diff --stat origin/main 203187b -- tools/gate
.gate.d` is empty and `origin/main` is 1d3adfc, so every reference holds on current `origin/main` as well. Paths under
`tools/gate/` are written from that directory (`src/remote.ts` is `tools/gate/src/remote.ts`); others from the
repository root.

## 2. The gate in brief

Seven terms carry the rest of the document.

- A **request** is one submission: a requester (by default the worktree's directory name, `eh-a`), a task (by default
  the branch, `ctk-032/a`), an event, and the tree's hash. The server numbers requests: `r418`.
- An **event** is what the requester asks for: `test` while iterating, `checkpoint` at a milestone, `pr` for a pull
  request. The planner's table in `.gate.d/90-events.ts` says which suites each event takes.
- A **demand** is one suite on one architecture that the request needs proven, such as `spec/eh-interp @x64`. The
  server turns demands into **jobs** that run on a **host** (uu for x64, bling for arm64). Each job runs **items**, and
  each item ends `pass`, `fail`, `error` or `not-run`.
- A **fetch** (`g.fetch` in `.gate.d/`) is a repository command that downloads and checks the data a suite reads. A
  suite names its fetches; the job runs them in the tree before the suite.
- A **`.local` link** is a worktree's own configuration file: a numbered script in the ticket's `gate/` directory,
  linked into `.gate.d/` by `npm run gate -- link`. Files load in filename order, shared and `.local` together.
- **Supersession**: a new request from the same requester for the same task and event ends the older one, which then
  reports `the request was superseded`.
- A **drain**: after three infrastructure failures in a row on one host, the scheduler gives that host no jobs for two
  minutes, for every requester.

One request from the experiment shows how these fit, and where the first problem lies. Agent A added a suite
`spec/eh-interp` that names a new fetch, and submitted a `test`:

```
npm run gate -- test --base 203187b76a1b --engines interp --detach            → r418
05:31:38 unrunnable r418 spec/eh-interp @x64: no x64 host has data:wasm-exceptions-4be0857b2e01-wasm-tools-1.264.0
spec/eh-interp @x64: error (no x64 host has data:wasm-exceptions-…): tag, throw, throw_ref, try_table
```

The fetch would have created that data, but it never ran: the server decided at submission that no host could run the
demand, because no host already had a directory of that name. All 20 EH items of r418 ended in `error` before a job
started. Section 4.1 explains why.

## 3. The ranking

### 3.1 How the order was decided

Each improvement is ordered by how many of the four agents hit the problem, weighted by what it measurably cost
(requests lost, minutes, workarounds, harm to other users), as the blind judge ranked its findings. The order was then
checked against each agent's own list of the three to five changes that would have helped it most, written after it
saw its feedback. The two orders agree at the top: each of the first three improvements is the first, second or third
entry in every agent list that mentions it. The coordinator's friction entries count as evidence from a fifth user;
items supported only by them rank below items the agents hit, and section 4.4 says why one of them is still urgent.

The columns: **agents** lists who hit it ("coord." is the coordinator); **judge** is the judge's finding number in
CTK-031 `results/judge/findings.md` (18 findings), "—" when it is not a judge finding; **agents' lists** gives the rank
in each agent's `gate-friction-summary.md` ("A1" is A's first). Sizes: XS under two hours, S under a day, M one to
three days.

### 3.2 The list

| rank | id | improvement | agents | measured cost | judge | agents' lists | size |
|---:|---|---|---|---|:-:|---|:-:|
| 1 | B1 | a branch's own fetch runs instead of making its suite unrunnable | A, C, D | 4 requests (r418, r394, r406, r929); 3 different workarounds; D's led to writes on both hosts | 1 | A1, C1, D1, D5 | S |
| 2 | C1 | `gate log`: a failing job's log through the CLI; the ledger leads with failures | A, B, C, D | B's r542 sent on a guess; 36 ssh calls into gated's directories (A 4, B 1, C 15, D 16) | 2 | A2, B1, C2, D4 | M |
| 3 | C2 | supersession announced at submit; `--no-supersede`; a note on parallel checkpoints | A, B, C | 8 superseded requests, 2 lost milestone verdicts (r591, r717); A's workaround ran 4 checkpoints at once | 3 | A3, B3 | S |
| 4 | D1 | docs: "A suite of your own" (event numbering, import base, inputs, record keys, fetch rules), and errors that say so | C, D | C about 25 min, D about 35 min (their estimates); 7 failed or empty `plan` runs; r430, r959, r971, r985 | 4, 9, 15 | C4, D3 | S |
| 5 | R1 | AGENTS.md and `.gate.d/` comments: a branch's suite joins an event from a file numbered above 90; a new fetch's data | C, D | part of D1's cost; `AGENTS.md:76` shows `45-name.ts` | 4 | D5 | XS |
| 6 | B2 | a fetch's failure is the demand's error, not a host fault | D (and every requester) | r941 incomplete; uu and bling drained 2 min each, the window's only drains | 5 | D2 | S |
| 7 | B3 | an ended request is judged by the expectations it was submitted with | A, B, coord. | A about 10 min and a hand-built judge on gate internals | 6 | A4 | S |
| 8 | C3 | one verdict vocabulary: allowed failures marked in `status`; `explain` does not contradict it | C, coord. | C about 15 min on a regression that was not there; the coordinator's r216 and r283 | 7 | C3 | S |
| 9 | C4 | `--also SUITE`: one more suite without filtering the event's plan | A, C, D | r484 cancelled (5,252 items planned); D's interpreter suite never ran; C's 18 hand spec runs | 8 | A5, C5 | S |
| 10 | C5 | server commands reject unknown options (exit 2) | B, D | B's `wait r766 --detach` blocked 1,117 s; D's `ledger --verbose` led to ssh | 10 | B2, D4 | XS |
| 11 | C6 | `no record` names the key it looked for and the keys the records have | D | 2 requests (r971, r985); D about 25 min | 9 | D3 | XS |
| 12 | C7 | `wait` made discoverable from `status` and `explain` | A, B, C | A about 20 `status r554`; B 42 `explain`, 14 `ledger`; C 13 `status`, 3 `sleep` loops | 11 | B4, C3 | XS |
| 13 | D2 | docs: which event, when; what a quick unit test is | A, B, D | A 9 checkpoints and 0 `test` in its continuation; D 0 checkpoints | 12, 13 | B4 | XS |
| 14 | B4 | a request records the gate code it ran under; a mismatch with the tree's `tools/gate` is refused or warned | coord. | one 20-minute PR gate (r228) rerun; a correctness risk for any PR that changes the scheduler or executor | — | — | S |
| 15 | B5 | a request records its HEAD commit, branch and worktree | coord. | the coordinator could not tell which commit r283 covered | — | — | XS |
| 16 | C8 | `status` without ids shows the caller's own requests; `--all` for everyone's | coord., D | two extra commands per lookup; D's call exposed other requesters | — | — | XS |
| 17 | C9 | `explain`'s estimate names the headroom and overrun jobs | A | small | 18 | — | XS |
| 18 | C10 | `link DIR` links what is new and skips what is linked already | A | under a minute | 17 | — | XS |
| — | D0 | how a configuration is composed: shared code imported by name (`#gate/*`), suites joined to events by `g.join` whatever the file's number; D1 and R1 depend on it | C, D (the user's design request) | as D1 and R1 | 4 | C4, D3 | S |

D0 was added after the ranking, at the user's request during implementation (section 6.0); it is not ranked by evidence
of its own, since it removes the cause of D1's first two facts rather than documenting them.

The ids name the groups: **B** gate behaviour (section 4), **C** CLI (section 5), **D** documentation (section 6),
**R** this repository's `.gate.d/` and agent instructions (section 7). Section 8 states the isolation gaps as design
questions; section 9 lists what the experiment found that is not the gate.

### 3.3 What the evidence does not call for

Two parts of the gate behaved as designed under four agents' load, and the plan leaves them alone. There were no
preemptions, and `explain` named the reason for every wait it was asked about ("queued for four cores", "shared: made
for eh-a"). The queue waits, though long for checkpoints on x64 (median 771 s), follow from two documented rules: two
of uu's twelve cores are kept for `test` work (`src/policy.ts:22`, `headroom.share: 0.17`), and a wide job reserves its
start (`src/scheduler.ts:973-990`). In the 136 minutes in which some x64 job was queued, uu had on average 10.17 of its
12 cores busy.

## 4. Gate behaviour

### 4.1 B1 — A branch's own fetch runs (rank 1)

**Problem.** Three of four agents added a suite with a new fetch, as the brief and AGENTS.md tell them to, and each
suite was unrunnable on its first request. A: r418, `no x64 host has data:wasm-exceptions-4be0857b2e01-wasm-tools-1.264.0`
on all five EH demands. C: r394 (`no x64 host has data:spec-eh`), then r406 (`…data:wasm-spectest-eh-wazero-1.12.0`).
D: r929 (`no x64 host has data:eh-spec`). C's friction log, 03:40: "a *new* data set can never start … Severity:
blocked". D's, 04:20: "the data must exist *before* the first request, at a path equal to the fetch's name, and
neither the user guide nor the config API says so."

The three workarounds moved data outside the gate's mechanism. A made its runner download and verify the data itself.
C extracted the EH scripts under the committed `spec` fetch's directory and pinned `spec` as the two archives' sha256s
joined. D created the directory on uu and bling by hand over ssh (six host-write commands, 08:40:54 to 08:53:42),
which set up the drains of B2. The agents' own estimates: A 10 to 20 minutes, C about 40, D about 45.

**Cause.**

- `src/catalogue.ts:82`: `needsOf` turns every fetch name into a host need, `data:<name>`, beside the suite's `data`
  entries.
- `src/remote.ts:515-528`: at submission the server asks each host whether a directory of each needed name exists under
  its third-party directory. Only `data:spec` is left out of the question, by name.
- `src/deploy.ts:86` and `src/hostd.ts:49`: the fetches of the configuration that `server up` deployed are assumed
  present on every host ("the data jobs fetch into their tree themselves … every host has it"). A fetch that a branch
  adds is not in that deployment.
- `src/scheduler.ts:422-428`: a demand whose need no host has is unrunnable, before any job.
- `job.ts:197-201`: the job runs every fetch of its suite in the tree before the suite, which is what would have
  created the data.
- `docs/config-api.md:114` ("data fetched in the tree before it runs") and `:524-525` ("run in the tree's root before a
  job of a suite that names it") promise that the fetch runs. Nothing says the data must exist first.

**Change.** A fetch is something the job does, not something the host must already have. `needsOf` returns only the
suite's `data` entries; fetch names stay what `config-api.md` says they are, data pins of the fingerprint. The
`data:spec` exception in `src/remote.ts:515` goes with it, since `spec` is then a fetch like any other. Host data that
only some hosts have (the Game Boy ROMs, `data:gb-roms` in `test/scheduler.test.ts:310`) stays a need, declared with
`data`. The submit note says what will happen:

```
submitted r418: test ctk-032/a
  spec/eh-interp: fetch wasm-exceptions-4be0857b2e01-wasm-tools-1.264.0 (.gate.d/91-eh-spec.local.ts) runs before its jobs
```

`config-api.md` §8.5 gains two sentences: a fetch runs before every job of a suite that names it, on whichever host
runs the job; a suite whose data must already be on a host declares it in `data`, not `fetch`.

**Test.** In `test/remote.test.ts`, a host with no data and a suite with `fetch: ['new-data']` whose command creates
`$CTK_THIRD_PARTY/new-data`: the request passes, and the submit note names the fetch. The existing test at
`test/scheduler.test.ts:310` (`no x64 host has data:gb-roms`) still passes.

**Size.** S.

**Decision and as built (CTK-033 implementation, 2026-12-08).** Of the two ways out (let the job run a request's own
fetch, or refuse at plan time a suite whose fetch no host has yet), the build takes the first. Refusing at plan time
would only move r418's dead end earlier: the agent would still have to create the data by hand on every host, which is
what D did and what set up B2's drains. The job already runs every fetch of its suite before the suite (`job.ts`), so
the data a branch's `.local` script adds reaches its first request with no step by hand, on whichever host runs it, and
a fetch that fails is the demand's error (B2), which the plan-time refusal would never have seen. What differs from the
plan:

- `needsOf` (`src/catalogue.ts`) returns only `data`; the server's data question (`src/remote.ts` `submit`) lost its
  `data:spec` exception, and the deployment lost its `fetches` list (`src/deploy.ts` `deployment`, `remoteHosts`;
  `src/hostd.ts` `Deployment`), as did `--here`'s host (`src/here.ts`): with fetches no longer needs, nothing reads it.
- The submit note is the server's, so it names the fetch's `what`, not the `.gate.d/` file (the server never sees the
  configuration's files): `spec/eh-interp: fetch NAME (WHAT) runs before its jobs, on each host that runs one: no host
  has its data yet`. The server asks the hosts (the existing `has` op) for the fetches' names with the data needs, and
  notes only a fetch whose data no host has, so a request on the committed `spec` fetch prints nothing new.
- R1's interim `02-data.ts` line ("a new fetch's data must be present … until B1") was not written: B1 landed first.

> **Correction (the same implementer, during the final `test --here`, 2026-12-08):** the sentence above, "so a request
> on the committed `spec` fetch prints nothing new", was wrong as first built. The note looked for the data under the
> fetch's *name* (`_third_party/spec`), but the spec fetch's data is `_third_party/wasm-spectest-wazero-1.9.0`, so every
> request with `spec/native` printed `spec/native: fetch spec (…) runs before its jobs, …: no host has its data yet`
> even where the data was present (seen in the final `--here` run's output). Fixed: `Fetch` has an optional `dir`
> (default the name) that the note looks for, and `.gate.d/02-data.ts` sets the spec fetch's `dir` from
> `SPEC_DATA.name` in `apps/wasm/src/spec/data.ts`. `test/remote.test.ts`'s B1 case checks a fetch whose data is under
> its `dir` (fails with the old `src/remote.ts`).
- `test/same-plans.test.ts` documents the one difference from the phase-7 snapshot: `data:spec` left the spec suites'
  needs (difference 3).
- Tests: `test/remote.test.ts` ("a suite's own fetch runs in its job"): a host with no data, a suite whose fetch makes
  `$CTK_THIRD_PARTY/new-data` and whose runner exits 3 without it, passes and gets the note; with the old `needsOf` it
  ends `incomplete` with `no x64 host has data:new-data`. `test/toy.test.ts` ("a ticket script's new fetch runs in the
  first job"): a linked `ticket/gate/20-data.ts` declares a fetch and a suite reading its data; the first `test --here`
  passes and prints the note, the second does not. `test/scheduler.test.ts`'s `no x64 host has data:gb-roms` case is
  unchanged and passes.

### 4.2 B2 — A fetch's failure is the demand's error, not a host fault (rank 6)

**Problem.** D's r941 ran its fetch on both hosts; the fetch failed, and the scheduler took both shared hosts out of
service:

```
08:45:46 retry j951 spec/native-eh @x64 did not run on uu (the exception-handling spec suite's test data
         (apps/wasm/src/spec/ehdata.ts) could not be fetched or checked (exit 1): Error: ENOTEMPTY: directory not
         empty, rename '…/_third_party/eh-spec.tmp-681226' -> '…/_third_party/eh-spec'); queued again as j953
08:45:47 uu takes no jobs for 2.0 min: 3 infrastructure failures in a row (…)
08:45:50 bling takes no jobs for 2.0 min: 3 infrastructure failures in a row (…)
```

These were the window's only two drains, and r941 ended `incomplete`. D's friction summary, item 2: "A fetch whose exit
is 1 with a message naming my script is a *job* error (the demand fails, the item is `error`, the host is healthy)." D
had not noticed the drain until its feedback told it.

The fetch failed because its target directory already existed (D had made it by hand) and the script at D's commit
75c5f8d renamed onto it without checking; the retries ran one after another and each failed the same way (CTK-031
results §5.4). Whatever the script's fault, a branch's own command failing deterministically is evidence about the
branch, not about the host.

**Cause.**

- `job.ts:199-201`: a fetch that exits non-zero returns `infra(…)`.
- `src/scheduler.ts:637-645`: every `infra` end counts toward the host's streak; at three (`src/policy.ts:32`,
  `suspectAfter: 3`) the host is drained, and the next drain lasts twice as long (`:645`).
- `src/scheduler.ts:727-741`: an `infra` end is retried before the demand gets `error`.
- `job.ts:197`, a comment: the fetch "must be safe to run twice at once (two jobs of a tree)". The documentation
  (`docs/config-api.md:513-528`) states neither this nor that a fetch must succeed when its data is already present.

**Change.** A new end kind for a job whose setup failed for a reason in the tree: `JobEnd.kind: 'setup'`
(`src/types.ts:250`), returned by `job.ts` for a failing fetch, with the fetch's error line. The scheduler delivers
`error` to the job's items at once, with the note `fetch <name> failed on <host>: <line>`; it does not retry, and does
not touch the host's streak (neither `infraStreak` nor `well()`). `infra` stays for what is the host's: the tree
missing from the host, `node_modules` that cannot be prepared, a dead agent. `config-api.md` §8.5 states the fetch
contract: it may run before every job, on every host, and at the same time as itself; it must exit 0 when its data is
already in place and correct, and say "remove X and fetch again" when it is not, as `apps/wasm/src/spec/data.ts` does.

**Test.** `test/scheduler.test.ts`: three jobs on one host ending `{ kind: 'setup', error: 'fetch x failed' }` produce
no `drain` note and no `retry` note, and items with outcome `error`; the request is `incomplete`.
`test/remote.test.ts`: a suite whose fetch command exits 1 gives the same, and the host takes the next job.

**Size.** S.

**As built (2026-12-08).** As planned. `job.ts` ends a job whose fetch exits non-zero with `setup: "fetch NAME failed on
HOST (exit N): <the log's last error line>"` in `end.json` (and checks for a stop before judging the fetch, so a job
stopped during its fetch ends `stopped`, not `setup`); the driver maps it to `JobEnd.kind: 'setup'`; the scheduler
notes `setup`, delivers `error` with that message to the job's items, retries nothing, and calls neither `well()` nor
the drain; the client's judge treats a setup end like an infra end (not a final run; its message is the demand's
reason). The fetch contract is in config-api §8.5 and the failure table of `docs/scheduler.md`. Tests:
`test/scheduler.test.ts` "a setup end … no retry, no drain, the host stays well" (three setup ends on one host, then the
host takes the next job; three infra ends still drain it) and `test/remote.test.ts` "a suite whose fetch fails …" (a
fetch printing D's `ENOTEMPTY` message and exiting 1). Without the change the scheduler test fails at once (no `setup` note), and the
remote one never ends (19 minutes, then stopped by hand; diary Step 8): the third `infra` end drains the host, a
failure on a drained host costs no attempt (`src/scheduler.ts` `unfinished`, `hostsFault`), so each probe fails, drains
the host again for twice as long, and is retried for free. A deterministic failure of the tree thus never ends under
`infra`; `setup` removes that path for fetches. The remote test now has a 60 s timeout so a regression fails instead of hanging.

### 4.3 B3 — An ended request is judged by the expectations it was submitted with (rank 7)

**Problem.** `wait`, `status` and `ledger` judge a request with the suites of the checkout they run in. When that
checkout has moved on, an old request is judged against expectations it never had. A, friction log 06:54: `wait r644`
→ `spec/eh-checked/legacy_try_delegate on bling: no record (expected at least 26 passed)`, and "The suite was added
after r644 was submitted." At 07:28 A read `src/verdict.ts` and wrote a script that imports `loadConfig` and
`judgeRequest` and judges r644 and r738 with the expectations from `git show <commit>:…/91-eh-spec.ts`; it printed
`r644 PASS 27 demands 4152 items` and `r738 PASS 27 demands 4152 items`. B saw the same note on r371. The CTK-031
collection agent hit it too: `status r350` from the experiment's worktree printed "(judged with this checkout's
configuration, tree 2eb439ff8683852f; the request ran tree a4878babdf95daa3 …)", so it could not use the gate to judge
the agents' requests at all.

**Cause.**

- `src/verdict.ts:59`: `judgeDemand` finds the suite by name in the local configuration's suites.
- `src/cli.ts:356`: the note "(judged with this checkout's configuration …: wait from that tree's checkout for its own
  expectations)"; documented at `docs/cli.md:204-209`.
- The submitted suite is already on the server: each demand carries `run: JobRun` (`src/types.ts:73`), whose `suite`
  is "the suite, as the configuration declared it" (`:89`), expectations included. `records` (`src/remote.ts:551`)
  returns only the suite's name.

**Change.** `records` returns each demand's submitted suite (`ds.spec.run?.suite`); `judgeDemand` uses it, and falls
back to the local suite only for a request that carries none (one from before the change). The verdict line says
which: `PASS checkpoint ctk-032/a (r644) … (judged by the expectations it was submitted with, config 09e93ed9a2c8)`.
`wait --as-configured` judges by this checkout's suites instead, for the case where a minimum was raised and the
question is whether an old request meets it.

**Test.** `test/remote.test.ts`: submit a request whose suite expects `{ v1: at(5) }`; judge it with a local
configuration expecting `{ v1: at(9), v2: at(1) }`; `wait` passes and names the submitted configuration;
`wait --as-configured` fails with `no record` for `v2`. A restart from the snapshot keeps `run.suite` (it is part of the
demand the snapshot stores).

**Size.** S.

**As built (2026-12-08).** `DemandRecords.submitted` carries `ds.spec.run?.suite`; `judgeDemand`/`judgeRequest` take
`{ asConfigured }` and report `by` (`submitted`, `configured`, or `mixed` for a request of which only some demands
carry a suite); `DemandVerdict.suite` is the suite actually used, which `ledger` and `log` now read for
`failuresAllowed` instead of looking the name up in the local configuration. `RequestView.config` gives the request's
configuration hash. The note is a line under the verdict, not on it, and appears only when this checkout's tree is not
the request's or the request was judged by the local configuration (`--as-configured`, or a request from before B3).
`wait --as-configured` is the one new option (C5 declares it). Test: `test/remote.test.ts` "an ended request is judged
by the suites it was submitted with …": the suite as submitted expects `k`, the local one also `v2`; judged by
default it passes, `asConfigured` fails with `listed/v2 on here: no record`, and a `Remote` restarted on the same state
directory still returns `submitted`. With the B3 sources at HEAD: `AssertionError … the snapshot keeps the submitted
suite … actual: undefined`.

### 4.4 B4 — A request records the gate code it ran under (rank 14; a correctness risk)

**Problem.** The coordinator's friction log, 2026-12-08: `npm run gate -- pr` in `gated-review` (PR #30, which changes
`tools/gate/src/remote.ts`) passed as r228, but "its jobs ran on the dashboard branch's server and executor, not on
#30's", because the server had been started earlier from the `dashboard` worktree. "Cost: one wasted 20-minute PR gate
(r228) … Unnoticed, a PR that changes the executor would be gated by the old executor." The same gap means CTK-031
cannot say which version of gated ran the agents' jobs. Only the coordinator hit it, because only the coordinator
sends `pr`; it ranks low on evidence, but a PR that passes on code other than its own is a wrong verdict, which none of
the other items produces.

**Cause.**

- `src/deploy.ts:233-249`: `server up` copies the client's `tools/gate` and `deploy.json` to each host's `gated/app/`
  with `rsync --delete`, and only then (`:251-254`) checks whether a server runs; if one does, it prints "the server
  runs (pid N); `server down` then `server up` to restart it with the new code" and returns 0. The code on disk is then
  the new code while the running server runs the old, and an executor the server starts later (after a host comes
  back) starts from the new code on disk.
- No message of the submit protocol carries a version of the gate (`src/types.ts:103-126`, `RequestSpec`), and the
  server's log line for a request (`src/remote.ts:532`) names requester, event, task, tree and configuration only.
- The job's own runner is the tree's (`src/types.ts:86`, "the job runs the tree's own `agent.ts --job`"); the scheduler
  and the executors are the server's.

**Change.**

- At start, the server computes a hash of its own `tools/gate` sources (`serverCode`) and returns it with the
  toolchains, which the client already asks for before planning (`src/cli.ts:276`).
- The client computes the same hash of its tree's `tools/gate`. When they differ, `test` and `checkpoint` print
  `the server runs gate code <hash>; this tree's tools/gate is <hash>: its scheduler and executors are not this
  tree's`; `pr` and `integrate` exit 2 when the branch changes `tools/gate`: `gate: pr: this branch changes tools/gate
  and the server runs other gate code (<hash>): npm run gate -- server down, then server up from this tree`.
- The request records `serverCode`; `status` and the server log print it.
- `server up` with a server running copies nothing and says so, so the code on disk always matches the running server.
- User guide §7.2 says that `server up` keeps whatever code already runs.

**Test.** `test/server.test.ts`: a server started with code hash X; a client whose `tools/gate` hashes to Y gets the
warning at `test` and exit 2 at `pr` on a change to `tools/gate`; the request view carries X. A deploy test on a
temporary directory: `server up` leaves `gated/app` unchanged while a pid is alive.

**Size.** S.

**As built (2026-12-08).** `src/code.ts`: `gateCode(dir)` (sha256 over path and bytes of every file of the gate's
directory except `node_modules/`, `out/`, `test/`, `docs/`, `examples/`, `sim/`, Markdown and dot-files: the runtime
imports none of the excluded directories), `isGateCode(rel)`, and `codeCheck` (the warning and the refusal). The server
gets its code through a new op, `{"op":"code"}`, not in the `toolchains` reply: an older server answers `unknown op
code`, which the client reads as "does not name its code" (null), while a changed `toolchains` reply would have needed
a version check of its own. `Server` takes `{ code }`; at start the server hashes the copy it runs from and logs
`gated: listening on … (pid N, gate code X)`; on `submit` it sets `RequestSpec.serverCode` itself, dropping any value the
client sent. `RequestView.serverCode`, the server's per-request log line (`…, gate code X`), and a `status` line
(`gate code X (the server's)`, with this checkout's when it differs). The refusal counts a change to the gate when a
changed file is under `toolIn(root)` and `isGateCode`; it also refuses when the server does not name its code, since
nothing then shows the branch's code runs. The messages name the gate's directory (`vendor/gate` in the toy).
`server up` asks for the pid first and copies nothing when the server runs; `server status` adds the start line, which
names the code. `serverCommand` takes an optional `ServerExec` (ssh and rsync) so a test can run `up` without hosts.
Tests: `test/code.test.ts` (the hash's coverage, `codeCheck`'s three outcomes, `server up` with a fake `ServerExec`: no
rsync while a pid answers, the pid asked before any copy otherwise), `test/server.test.ts` (a server's code, recorded
on a request whatever the client sent; a server without one says null) and `test/toy.test.ts` (a real `pr --base main`
against an in-process server running other code: exit 2 with the refusal; `test` warned; the same code: no word, and
the `pr` gets as far as copying the tree). Without the change these fail (`Cannot find module '…/src/code.ts'`; with only
`src/server.ts` and `src/client.ts` at HEAD, `TypeError: c.serverCode is not a function`). The `server up` test was not run against the old `deploy.ts`, which would have used
real ssh.

### 4.5 B5 — A request records its HEAD commit, branch and worktree (rank 15)

**Problem.** The coordinator's friction log: "the server knows a request's tree hash, not its commit. The vault-report
agent could not tell from the server whether r283 covered a given commit." CTK-031's design (design-doc/01 §6, "Gaps
in per-agent attribution") lists the same gap for attributing requests to agents; its collector had to match by
requester or task and flag mismatches.

**Cause.** The client knows the HEAD and prints it (`src/cli.ts:322`, `… on tree ${tree} (HEAD ${info.head} +
changes)`), but the request carries only the tree and the configuration stamp (`src/cli.ts:295`;
`src/types.ts:98-126`).

**Change.** `RequestSpec.source?: { head: string; dirty: boolean; branch: string | null; worktree: string }`, set by
the client. The server's log line (`src/remote.ts:532`) and `status` print `HEAD 1a2b3c4 (+changes) on ctk-032/a`.
Section 8.3 asks whether the server should also record who connected.

**Test.** `test/server.test.ts`: a submitted request's view and the server log carry the client's head and branch.

**Size.** XS.

**As built (2026-12-08).** `RequestSpec.source` (`RequestSource`: `head` abbreviated, `dirty`, `branch` or null,
`worktree` the client's absolute root), set in `submitPlanned` for every event command, `--here` included;
`RequestView.source`; `sourceLine` in `src/render.ts` gives `HEAD 1a2b3c4 (+changes) on ctk-032/a, worktree /w/eh-a`
(`on a detached HEAD` without a branch), used by the server's per-request log line and a `status` line (`from …`). C2's
other-requests note now also counts requests from the same worktree under another requester name (`r1 milestone-1 as
ada, from this worktree`), which is what C2's plan asked for once B5 gave the worktree; supersession itself stays by
requester. Tests: `test/remote.test.ts` (view, log line, the worktree in the note; a request without a source counts
by requester only) and `test/toy.test.ts` (`test --here --json` carries `{ head, dirty: true, branch: 'work', worktree
}`). Both fail with B5's sources at HEAD.

## 5. CLI

### 5.1 C1 — `gate log`, and a ledger that leads with failures (rank 2)

**Problem.** Every agent had to leave the CLI to see why an item failed. B, friction log: `ledger r383` and `wait r383
--json` gave "remote paths (`uu:~/ctk-uu/gated/jobs/0cfb9f-j386/log`, …); the JSON likewise contains counts and paths,
not test output". B guessed a fix (splitting WASM2/WASM3) and sent r542, which failed identically; its first session
ended with the failure unexplained, and B read the log over ssh only after r766, at 07:02:05. A read its job log over
ssh at 05:35:54-05:36:23 (and found `rg` missing on uu's ssh PATH). C made 15 ssh calls, including `grep` over the
server's `server.log` and a loop over every job directory to find its own. D made 16, ending in
`~/ctk-uu/gated/state/lines/j969.jsonl`. C's friction summary: "with `gate log r617` neither would have crossed my mind,
because the answer would have been one command away." A also found the ledger unhelpful while a request ran: "The
ledger's first page lists pending regular suites and hides the exception item details."

**Cause.**

- `docs/user-guide.md:556-557` and `:885-887` tell the reader to read the log "at the path the verdict names
  (`HOST:<host root>/gated/jobs/<server id>-<job>/log`)", on the host. `docs/cli.md:21-37` has no command for it.
- `src/verdict.ts:49-52` builds that path; nothing fetches it.
- `src/cli.ts:410-420`, `ledgerLines`: everything that did not pass, pending included, in demand order, first 50 lines;
  the job id each ledger line carries (`src/scheduler.ts:1143`, `job`) is not printed.
- The executor already answers small questions from the server (`src/hostd.ts:161-163`, the `has` op), so the server
  can reach a host's files without the client's ssh.

**Change.**

```
npm run gate -- log ID [SUITE[@ARCH]] [--tail N] [--item ITEM]
```

For each failing demand of request ID (or the one named), it prints the job id, the host, the failing items' `error`
fields from their records, and the last N lines (default 40) of the job's log, which the server fetches from the
executor through a new `tail` op beside `has`. It serves only jobs the request has (its own, or ones it shared or took
evidence from). `ledger` lists failures first, then errors, then pending items, and prints each line's job id. A `wait`
whose verdict fails ends with `npm run gate -- log ID` for each failing demand. The user guide's §5.3 and §11 name
`gate log` in place of the host path.

**Test.** `test/remote.test.ts` (its fixture has a failing suite: "known failures by count"): `log` on a failing
request prints the runner's failure lines and the items' `error`; `log` for a job of another request is refused. A
`ledgerLines` unit test: with pending and failed lines mixed, failed come first and carry their job ids.

**Size.** M.

**As built (2026-12-08).**

- The executor's new op is `tail` (`src/hostd.ts`: `{op:'tail', re, id, lines}` → `{ev:'tail', re, lines|null, why?}`),
  reading at most the log's last megabyte; a pruned job directory gives `why`, not an error. The server's driver method
  is `Remote.logOf` (`Remote` already has a private `log`, its logger); the socket op is `log` with `opts`, and the
  client's method is `log`. `--here` serves it in-process.
- Beyond the plan's options, `--job J` names one job: the ledger now prints job ids, and it is how "a job of another
  request is refused" is enforced (`j12 is not a job of r5: log shows the jobs whose outcomes r5 has (…)`). A demand the
  request does not have is refused too, listing the ones it has.
- Naming a demand (`log ID SUITE[@ARCH]`) shows its jobs even when they passed, so an agent can read what a passing run
  printed (as first built, only when none of the demand's jobs failed, and `--job J` showed nothing for a passing job
  without its suite; fixed after review of PR #31 in d6fada2: an explicit demand or job enumerates every matching job,
  those with failures first); without a name, a demand whose failures its suite allows (judged by the client) is one line, `N known
  failures (the suite allows them; …)`, so `log` agrees with C3's vocabulary.
- The ledger's order is `fail`/`flaky`/`timeout`, then `error`/`not-run`, then `pending`/`deferred`; each line carries
  `[jN]`, and a ledger with failures ends `why they failed: npm run gate -- log ID (a job's log: --job J)`. A failing
  `wait` prints `log: npm run gate -- log ID SUITE@ARCH` per failing demand.
- Tests: `test/remote.test.ts` "log gives a request's failing items by job …" (the `known` suite's `bad1`, `bad2`, the
  `#gate known: …` line of its log, `--tail 1`, a named passing demand, an unknown demand, another request's job);
  `test/cli.test.ts` (new) for the ledger order and `log`'s arguments and text. With the C1 sources at HEAD:
  `TypeError: remote.logOf is not a function` and `SyntaxError: … does not provide an export named 'logLines'`.

### 5.2 C2 — Supersession announced, optional, and not worked around (rank 3)

**Problem.** Eight requests were superseded, and no agent knew the rule when it submitted. B, friction log: "What I
expected: the earlier checkpoint to finish before the replacement milestone was submitted" (r717, which ran 264 s
before r766 ended it). A, 06:31: `wait r591` → `3330 items, 12 run, 0 shared, 0 already proven; the request was
superseded`, and "The first checkpoint lost its independent verdict." A then gave each later checkpoint its own
`--task` label (seven labels, `ctk-032/a-tail-calls` to `ctk-032/a-final-counts`); at 06:55 r689, r738, r771 and r799
were active together, about 4,150 items each, and A's requests used 60,941 core-seconds in all, 2.9 times the next
agent. A's summary, item 3: "warn when a new task label creates a second active checkpoint in the same worktree."

**Cause.**

- `src/scheduler.ts:346-351`: a new request ends every active request with the same requester, task and event, and
  writes a `supersede` note to the server's log, which the client does not show.
- `src/types.ts:122`: `supersede?: boolean` exists (default true); no CLI flag sets it (`src/cli.ts:217-243`).
- `docs/scheduler.md:85` is the only statement of the rule; `docs/cli.md` and `docs/user-guide.md` do not mention it.
- `src/cli.ts:333` prints the server's submit notes, so a note is the natural place to say it.

**Change.**

- The server adds a note when a submission supersedes, in this form: `supersedes r591 (eh-a, ctk-032/a, checkpoint):
  its queued jobs are cancelled and its running jobs stopped, unless this request shares them`.
- `--no-supersede` sets `supersede: false`, for a milestone that must keep its own verdict.
- When the requester has other active requests of the same event under other tasks from the same worktree (B5 gives
  the worktree), a note names them with their unfinished items and core-hours, for example `eh-a has 3 other active
  checkpoints (r689, r738, r771: 12,450 items to go)`.
- `docs/cli.md` (the submit options) and the user guide §7.3 state the rule and the flag.

**Test.** `test/scheduler.test.ts` has a `supersede` case ("three requests six seconds apart"): add that the second
submission's notes name the first, and that with `supersede: false` both run to their ends. A `test/remote.test.ts`
case for the other-task note.

**Size.** S.

**As built (2026-12-08).**

- The scheduler records the requests a submission superseded on the new request (`RequestState.supersedes`), and the
  server turns them into the note, in the plan's form plus `(--no-supersede keeps it)`.
- The other-requests note is built before B5, so it groups by **requester** rather than worktree: the requester
  defaults to the worktree's directory name (`src/cli.ts`), which is the worktree in every CTK-031 case. It names each
  other active request of the same event with its task and the items they still have to go, and appears for other
  tasks and for a `--no-supersede` request beside its own task's: `ada has 2 other active checkpoints (r2 milestone-1,
  r3 milestone-2: 4 items to go): each runs to its own end`. Core-hours were left out: pending items are what the
  scheduler knows without estimates.
- Tests: `test/scheduler.test.ts` (the supersede case now checks `supersedes`; a new case for `supersede: false`, which
  the scheduler already honoured), `test/remote.test.ts` "a submission names the request it supersedes …", and
  `test/toy.test.ts`'s `--here` run passes `--no-supersede` (without the change: `unknown argument --no-supersede`).

### 5.3 C3 — One verdict vocabulary (rank 8)

**Problem.** The gate prints the same request's outcome in words that disagree. C, friction log on `status r617`:
`realworld/lua engine=native @x64: fail: lua/ref/lua/hello, … and 26 more`, for a suite whose failures are allowed:
"Nothing in the line says the failures are allowed … I went looking for a regression in the native runtime that was not
there … about 15 minutes of ssh". The coordinator saw the same on `status r216`, and on r283 `explain` printed "r283 is
done: fail" while `status` printed `PASS after 20.6 min pr ctk-029/review …`: "An agent reading `explain` would think
its request failed."

**Cause.**

- `src/render.ts:22-28`: `status` groups the scheduler's item failures by cause and prints them as `fail`, whatever the
  suite's `failuresAllowed`.
- `src/cli.ts:89-95`: for an ended request, `status` rewrites only the first word of the head line from the suites'
  judgement and adds "(by this configuration's suites; the scheduler's item verdict is fail)".
- `src/scheduler.ts:1153`: `explain` on an ended request prints the item-level verdict.
- `src/cli.ts:410-416`: `ledger` already separates "known failures (suites that allow them)"; `status` does not.

**Change.** `status` renders failures from the judged demands. A demand that fails the gate prints as now; a demand
that passes with allowed failures prints one line of the form `realworld/lua engine=native @x64: N known failures
(allowed; P passed, at least M required)`. While a request is active, the same lines carry `(allowed)`. `explain` on an
ended request prints `r283 ended; its verdict: npm run gate -- status r283`, and labels any item counts as
`items: P passed, F failed (known failures included)`.

**Test.** `render` and `status` tests with a `failuresAllowed` suite whose records have failures and pass their
minimum: no line contains `: fail:`; one contains `known failures (allowed`. `explain` on an ended request does not
print `fail`.

**Size.** S.

**As built (2026-12-08).** `render` (`src/render.ts`) takes `allowed`, a map from demand to its known-failures line
(ended and judged to pass) or null (active); `src/cli.ts` `allowedOf` builds it from the judged demands (B3: the
submitted suite's `failuresAllowed`), and `status` now judges every request it shows, active ones included, to know
which suites allow failures. The known-failures line sums the passed counts and the suite's minimums for the demand's
architecture. `explain` on an ended request prints two lines and no outcome word: `rN ended (done); its verdict: npm run
gate -- status rN` and `items: P passed, F did not pass (known failures included: status judges them by their
suites)` ("failed" would contain the word the test forbids). Tests: `test/cli.test.ts` "a demand whose suite allows its
failures is known failures, never fail" (ended, active, and a suite that allows nothing); `test/remote.test.ts`'s log
case renders the real `known` request (`known @x64: 2 known failures (allowed; 18 passed, at least 18 required)`);
`test/scheduler.test.ts` "explain on an ended request …". Without the change: `SyntaxError: … no export named
'allowedOf'` and the explain test fails.

### 5.4 C4 — `--also SUITE`: one more suite without filtering the plan (rank 9)

**Problem.** An agent that adds an interpreter suite has two ways to run it, and neither is what it wants. A's r484,
`checkpoint --engines interp`, planned 5,252 items, including `corpus/c-testsuite/interp`, `corpus/torture/interp` and
the Doom, Lua, SQLite and zstd interpreter runs; A cancelled it after 16 s and declared a private engine `eh-interp`.
C named its engine `eh` "so that `g.onRequest(['interp','rv32emu'])` does not keep it out". D declared `spec/interp-eh`
with `engine: 'interp'` and never passed the flag in six requests, so the suite never ran through the gate. C's
summary, item 5, asks for "one suite, one arch, one host … *adding* to what the event takes": "with a 2–3 minute
single-suite request I would have used the gate 15 times instead of the shell" (C ran 18 spec suites by hand).

**Cause.**

- `.gate.d/60-inputs.ts:17`: `g.onRequest(['interp', 'rv32emu'])`, so interpreter suites run only on request.
- `src/plan.ts:116-120`, `:139`, `:158`: `--engines E` takes every on-request suite of engine E that the event takes;
  `--suites NAME` asks for an on-request suite by its exact name but also keeps only what it matches, dropping the rest
  of the event's plan. `docs/cli.md:75-76` documents both.
- `src/plan.ts:137`: a suite runs only if a row of the event table takes it, which is why a branch's new suite also
  needs an event row (D1).

**Change.** `--also p,q` (on submit and on `plan`): each named suite is added to the event's plan as `required`, with
`why: asked for with --also`, whether or not it is on request and whether or not a row takes it; nothing else is
filtered. Refused at `pr` and `integrate`, whose plan is the tracked table's. `plan` prints the added suites under their
own heading.

**Test.** `test/plan.test.ts`: `test --also spec/x` (an on-request suite no row takes) plans the event's demands plus
`spec/x`; `--suites spec/x` still plans only `spec/x`; `pr --also spec/x` throws. A `test/toy.test.ts` case runs it
with `--here`.

**Size.** S.

**As built (2026-12-08).** As planned, with exact names only (a glob would make `--also` a filter's cousin; an unknown
name is refused: `--also spec/nowhere: no such suite`). Added suites come after `--suites`' selection, so `--suites`
never filters them; a suite the event takes already gets a note instead of a second demand. `plan` shows them under
their own `why: asked for with --also` line. The refusal at `pr`/`integrate` names `g.join` as the way to make a suite
part of the tracked table. Tests: `test/plan.test.ts` (an interpreter suite no `test` row takes: added required;
`--suites` with the same name plans nothing and says why; `--suites` plus `--also`; `pr` refused; an unknown name) and
`test/toy.test.ts` (`test --here --also test/b` for an opt-in `test/b`: 6 items instead of 3; `plan pr --also` exits 2).
With `src/{plan,cli}.ts` at HEAD both fail (`actual: [ 'test/packages/mid' ]`).

> **After review (PR #31, chatgpt-codex-connector, 2026-12-08):** as first built, `--also` bypassed the every-suite
> policy: the guard ran on the table's choice before the additions, so `test --also <every remaining default suite>`
> selected every suite. The guard now also runs on the final selection when `--also` added anything (`policy: test with
> --also selects every suite, which only pr and above may: ask for fewer, or send pr`); 9ca0840, tested in
> `test/plan.test.ts` ("--also cannot make test or checkpoint select every suite").

### 5.5 C5 — Server commands reject unknown options (rank 10)

**Problem.** B ran `npm run gate -- wait r766 --detach` at 07:01:48; the flag was ignored and the command blocked for
1,117 s, until r766 ended. D ran `ledger r929 --verbose` at 08:30:40, got the same four lines as without it, and "went
reading server state over ssh instead of asking why the flag did nothing" (friction 05:40, about 10 minutes).

**Cause.** `src/cli.ts:79` collects the request ids as every argument that does not start with `--` and never looks at
the rest. `docs/cli.md:45` promises exit 2 for "an unknown command or argument"; submit commands keep the promise
(`src/cli.ts:243`), server commands do not.

**Change.** Each of `wait`, `status`, `explain`, `ledger`, `cancel`, `hosts` and `log` declares its options (`wait`:
`--json FILE`, `--as-configured`; `status`: `--all`; `log`: `--tail N`, `--item ITEM`); anything else exits 2 before
contacting the server: `gate: wait: unknown option --detach (wait takes --json FILE; to submit without waiting, pass
--detach to the event)`.

**Test.** A CLI test: `wait r1 --detach` exits 2 with that message and opens no connection; `wait r1 --json f` is
accepted.

**Size.** XS.

**As built (2026-12-08).** `serverArgs(cmd, args)` in `src/cli.ts` runs before the deployment is resolved, so a bad
option exits 2 before anything is contacted; `log` keeps its own parser (`logOptions`, which already refused unknown
options) and is called from there. `status` takes no options yet (C8 adds `--all`). Two hints: `--detach` on `wait`
(the plan's) and `--verbose` on `ledger` (pointing at `log`). `hosts` also refuses a positional argument. Tests:
`test/cli.test.ts` "server commands take only their own options …" and `test/toy.test.ts` "a server command with an
option it does not take exits 2 before it connects": the toy declares no server, so `wait r766 --json f` fails on that
while `wait r766 --detach` exits 2 with the usage line and no word of the server.

### 5.6 C6 — `no record` names the keys (rank 11)

**Problem.** D's r971 and r985 failed with `spec/native-eh/tag on uu: no record (expected at least 6 passed)` while the
demand showed `eh 98`. D had keyed its expectations by script name; a record's key is the runner's key, here the suite
word `eh`. D, friction 05:35: "neither doc shows the records' shape next to it (it is in apps/wasm/src/spec/main.ts's
comment …)". Two requests and about 25 minutes, by D's estimate.

**Cause.** `verdict.ts:64-72`: the judge builds `byKey` from the records and, for an expected key without one, prints
only that key and its minimum. `docs/config-api.md:115` says "by runner key" without showing a record.

**Change.** `spec/native-eh/tag on uu: no record with key "tag" (expected at least 6 passed); the records have keys:
eh`. The record shape goes into D1's documentation.

**Test.** `test/verdict.test.ts`: an expectation `{ tag: at(6) }` against records keyed `eh` gives a message naming
both.

**Size.** XS.

**As built (2026-12-08).** As planned; with no records at all the message ends `the runner wrote no records`, and more
than eight keys are cut to eight and a count. The user guide's enforced-run example (§5.3) shows the new line, now
checked by the toy test it came from. Test: `test/verdict.test.ts` "an expected key with no record names the key …".

### 5.7 C7 — `wait`, discoverable from `status` and `explain` (rank 12)

**Problem.** Three agents polled instead of waiting. A ran `status r554` about 20 times from 05:41 to 05:54. B made 42
`explain` and 14 `ledger` calls, for example `explain r859` eight times from 07:28 to 07:40. C ran 13 `status` calls,
three in `sleep N; status` loops, and reported r617 as "still running when the session ended" from a snapshot taken
minutes before it ended. C, friction log: every call printed `ACTIVE  checkpoint ctk-032/c on <tree> (r617)`, "which
reads like 'in progress, ask again' and never like 'there is a command that returns when the verdict is in'". The judge
classed this as agent error; two agents' lists (B4, C3) ask for the output to point at `wait`.

**Cause.** `src/render.ts:13-14` prints the head line of an active request with no hint; `src/cli.ts:104-105` prints
`nothing to wait for` from `explain` when nothing is blocked. `wait` already reports progress every minute
(`src/cli.ts:377-381`); `docs/cli.md:180-183` mentions it only under `--detach`.

**Change.** An active request's `status` ends with `(npm run gate -- wait r617: returns with the verdict; progress
every minute)`. `explain` on a request with nothing blocked says `nothing blocked: its jobs are running; npm run gate
-- wait r859`. The user guide §7.3 says to wait rather than poll.

**Test.** A `render` test: an active view's lines contain `wait r…`.

**Size.** XS.

**As built (2026-12-08).** The `wait` line is added by `render` for any active view (so `status` and the old client's
`status` both carry it). `explain` adds `nothing blocked: its jobs are running; npm run gate -- wait rN` when no job it
waits for is queued or behind another, and `… its last results are being recorded …` when it waits for none. Tests:
`test/cli.test.ts` "an active request's status names wait …", `test/scheduler.test.ts` "explain on a request whose
jobs all run …". Docs: cli.md's server-commands section and user guide §7.3 ("Wait, do not poll").

### 5.8 C8 — `status` shows the caller's own requests by default (rank 16)

**Problem.** The coordinator's friction log: `status` without an id "listed CTK-029's old requests (r1, r62, r118,
r122, …), each 'judged with this checkout's configuration' and several shown as FAIL. Finding my own request meant
grepping for the branch name." D ran `status` without ids during a diagnosis and, by its own account, saw other
requesters' requests it did not need.

**Cause.** `src/cli.ts:84` asks the server for `requests`; `src/server.ts:128-130` returns every active request and the
last ten ended ones, of all requesters.

**Change.** `status` without ids lists the requests of this worktree's requester (active, then its last ten ended);
`status --all` lists everyone's. The `requests` op takes an optional `requester`. Whether others' requests should be
visible at all is design question 8.2.

**Test.** `test/server.test.ts`: two requesters; `status` from one lists only its own; `--all` lists both.

**Size.** XS.

**As built (2026-12-08).** The `requests` op takes `filter: { requester?, worktree? }` (`RequestFilter`); a request
matches by requester or, with B5, by `source.worktree`, so `status` also lists what this worktree sent under another
`--requester`. `status` without ids sends `{ requester: basename(root), worktree: root }`; `--all` sends none, and is
the one option C5's table gives `status`. The listing (`listRequests`, active then the last ten ended of the matching
ones) moved to `src/render.ts`, shared by the server and `--here`. An empty listing says how to see everyone's. Tests:
`test/server.test.ts` (three requests, two requesters, one under another name from the same worktree) and
`test/toy.test.ts` (the real `status` and `status --all` against an in-process server). §8.2 stays the user's
question.

### 5.9 C9 — `explain`'s estimate names the headroom and overrun jobs (rank 17)

**Problem.** A, friction log 07:07, on `explain r845`: jobs "remained held with `waiting for 4 cores on uu, free in
about 0 s`". The judge marked the finding low confidence; the code explains it.

**Cause.** `src/scheduler.ts:976-990`: the time at which enough cores would be free is computed from each running
job's start plus its estimated duration, floored at now (`:980-981`), so jobs that have overrun their estimates give
"0 s". The cores the waiting job needs include the headroom kept for `test` work (`width = w + keep`, `:978-979`), but
the message prints only the job's own cores (`:990`).

**Change.** `waiting for 4 cores on uu (and 2 kept for test work); the jobs holding them have run past their estimates`
when the estimate is now; `… free in about N min` otherwise.

**Test.** `test/scheduler.test.ts`: a running job whose estimate has passed; the blocked text names the headroom and
says `past their estimates`.

**Size.** XS.

**As built (2026-12-08).** As planned: the reservation loop keeps, for the best host, its `keep` and whether the time
is "now" only because a job it counted on is past its estimate (`startedAt + estimate <= now`). Test:
`test/scheduler.test.ts` (8 of uu's 12 cores busy for about 20 s; a 4-core checkpoint job waits with `(and 2 kept for
test work), free in about 20 s`; 60 s later the same job says `the jobs holding them have run past their
estimates`). User guide §7.4's headroom bullet quotes both forms.

### 5.10 C10 — `link DIR` links what is new (rank 18)

**Problem.** A, friction log 06:27:35: `npm run gate -- link ttmp/…/CTK-032-A--…/gate` → `gate: .gate.d/91-eh-spec.local.ts
exists already (gate unlink 91-eh-spec.local.ts first)`, when it wanted to link a second file beside the first.

**Cause.** `load.ts:150` refuses any name already in `.gate.d/`; documented at `docs/cli.md:284-287`.

**Change.** For a directory, a link that already points to the same file is reported (`… (linked already)`) and
skipped; a name taken by another file is still refused.

**Test.** `test/toy.test.ts` ("link and unlink a ticket's script"): link a directory, add a file, link it again; the new
file is linked and the old one reported.

**Size.** XS.

**As built (2026-12-08).** For a named file as well as a directory: linking the same file again is idempotent either
way, and refusing it ("exists already … unlink first") was the misleading part. A name taken by another file is
refused and now says what it is linked to (`… exists already, linked to ../ticket/gate/50-only-a.ts (gate unlink …
first)`). `link` returns `already: true` for such files; the CLI prints `(linked already)`. The existing toy test's
"a name already taken is refused" check now uses another directory's file of the same name.

## 6. Documentation

### 6.0 D0 — How a configuration is composed (added during implementation; D1 and R1 depend on it)

This section was added on 2026-12-08, while CTK-033 was being built, at the user's request. The user, on reading D1 and
R1: "maybe there is a better solution to the 090 thing? it looks like we now use the numbering to have "includes" for
like a standard library, instead of making it easier to define things? maybe we should support importing?", and then:
"update the design doc or so to make sure we keep proper design". It replaces D1's first two facts (the file number and
the import base) with a design that makes them unnecessary; D1 then documents that design, and R1 points agents at it.

**The problem.** A configuration is a set of numbered scripts, and the number does two jobs that have nothing to do with
each other.

- **Joining an event.** A script adds a suite to an event only by `g.event.replace(name, fn)` on the table that
  `.gate.d/90-events.ts` declares, so it must load after 90. C, friction 03:15: with `45-…local.ts`, `g.event.replace`
  fails, "and the numbering that works (95) is not documented anywhere I found". D, 03:50: `gate: 45-eh-spec.local.ts:
  event test: replace of an event nobody declared`. The number 45 came from the instructions (`AGENTS.md:76`,
  `ttmp/…/<ticket>/gate/45-name.ts`) and the CTK-032 brief copied it (`gate/45-eh-spec.ts`).
- **Sharing helpers.** `.gate.d/lib.ts` (the constants `ALL`, `NODE`, `at(…)`) is reached by a path relative to the
  importing file, and `load.ts:14-16` imports a `.local` link's target by its real path, so a ticket script's `./lib.ts`
  resolves in the ticket's folder. C, 05:28: `Cannot find module '…/eh-c/ttmp/.gate.d/lib.ts'`; "five `../` … land in
  `ttmp/`, not in the repository root; it is six". D, 03:40, inlined the constants instead.

The judge counted 7 failed or empty `plan` runs between C and D for these two alone (finding 4).

**Principles.** The configuration keeps these from now on; each later change to `.gate.d/` or the loader is checked
against them.

1. **A file's meaning does not depend on its number,** except for precedence between definitions of the same name: a
   `replace` or `remove` sees what earlier files declared, and of two the later wins. A `.local` file overrides a shared
   one of a lower number that way.
2. **Shared code is imported by name,** never by a path relative to where a file happens to live: the same import works
   in `.gate.d/` and in a ticket's folder.
3. **Adding to something never requires replacing it.** A suite joins an event by saying so; the event's table is not
   rewritten to do it.

**The interfaces.**

- **`#gate/*`, a subpath import of the repository's package.** The repository's root `package.json` declares
  `"imports": { "#gate/*": "./.gate.d/*" }`, and every script imports shared code as `import { ALL } from
  '#gate/lib.ts'`. Node resolves a `#` specifier from the package scope of the importing file's real path (the nearest
  `package.json` above it), so it resolves the same from `.gate.d/` and from `ttmp/…/<ticket>/gate/` (no `package.json`
  between them and the root), through the loader's `?sha256=` cache-busting URL, and with Node's type stripping;
  TypeScript (`moduleResolution: nodenext`) resolves it for the type-check. Both were verified before building (diary
  Step 3). The gate does not implement the mapping: it is Node's, declared by the repository, and the name `#gate/` is
  this repository's convention, which the gate's docs recommend. The gate's part is an error that says what to do: an
  import that fails in a `.local` file names its own directory and suggests `#gate/…`; an import of `#gate/…` in a
  repository whose `package.json` has no such entry says which entry to add.
- **`g.join(event, take)`, a declaration that adds a row to an event.**

  ```ts
  interface GateConfig {
    /** add a take row to an event, whichever file declares the event and whatever this file's number: joins are
     * collected while the files load and appended to the event's own rows after the last file */
    join(event: Event, take: Take): void;
  }
  // a ticket's script, any number:
  g.join('test', { suites: ['spec/eh'], when: 'reached', strength: 'required', why: 'the EH spec suites (CTK-032)' });
  ```

  - *Checked at the call:* the event is one of the gate's events (`45-x.ts: join tset: no event tset (test,
    checkpoint, …)`), and the take has exactly the keys of an event's row (`suites`, `when`, `strength`, `why`), as
    `g.event`'s rows do.
  - *Applied after every file has run* (`Builder.finish`): each join's row is appended to its event's `take`, after the
    event's own rows as the last `replace` left them, in the order the joins were declared. A join to an event that no
    file declares (or one a later file removed) is an error naming the event and the file: `45-x.ts: join test: no file
    declares event test (events: checkpoint, pr)`. A join's pattern that names no suite, or a `*` row in an event that
    may not take everything, fails with the same messages as an event's own rows, naming the joining file.
  - *What it means to the planner:* the planner takes, for each suite, the first row that takes it (`src/plan.ts`).
    Appended rows therefore add a suite where the event's own rows do not take it for this change, and never change
    the strength the event's own rows give it. That is principle 3: a join adds and never overrides.
  - *Where it shows:* `config` counts joins per file (`45-x.local.ts -> …: 1 suite, 1 join`) and lists them in
    `--json` (`joins: [{ event, suites, when, strength, file }]`); `plan` prints a joined row's reason with its file
    (`why: the EH spec suites (CTK-032) (g.join in 45-x.local.ts)`), and the demands carry it in `why`.
  - `g.event.get(name)` during loading returns the event's own rows: joins are not visible until every file has run.
- **What `replace` and `remove` still mean.** Unchanged: `g.event.replace(name, fn)` rewrites an event's own
  definition (its rows, its budget, its campaigns) as earlier files left it; `g.suite.replace` and the other
  declarations' `replace`/`remove` likewise. They are the one place where order matters, and that order is precedence
  between definitions of the same name (principle 1). A `replace` of an event no earlier file declared still fails, and
  its message now says what to do: `45-x.ts: event test: replace of an event no file before this one declared (files
  load by number; to add a suite to an event from a file of any number: g.join('test', row))`.

**Alternatives considered.**

- *Keep the numbering and document it* ("number your file above 90; import with six `../`"). This was D1 as planned.
  It leaves two unrelated jobs on one mechanism, makes every ticket script depend on the number of a shared file it
  does not otherwise know, and breaks again whenever the shared files are renumbered. Rejected: documentation of an
  accident.
- *Pass helpers on the `g` object* (`g.lib.ALL`). The helpers are the repository's, not the gate's; the gate would
  need a hook to load them, its types would not know them, and a script could not use them at module top level or in
  types. Rejected.
- *A package export from `@go-go-golems/ctk-gate`.* The gate's package knows no repository (CTK-029 phase 7), and a
  package's exports are paths inside that package: it cannot point at a repository's `.gate.d/lib.ts`. Rejected.
- *`g.join` or a suite-side `in: { test: 'required', … }`.* A suite's declaration is carried to its job (`run.suite`)
  and hashed into its fingerprint (`inputs.ts` `definition` excludes expectations and hints, but a new field would need
  excluding too); event membership in it would tie what a job runs to which events take it. A row also needs `when`
  and `why`, which `in:` would have to repeat per event, and `in:` could not join an existing suite of main's to an
  event without a `suite.replace`. `g.join` reuses the row type, the row checks and the planner's first-match rule
  unchanged. Chosen: `g.join`.
- *Two-phase loading of everything* (run every file's declarations, then every file's changes) *or deferring only
  joins.* Two phases would change what `replace` and `get` see, which ticket scripts already rely on, and would need
  every script split in two. Deferring only joins changes nothing that exists. Chosen: defer only joins.

**Invariants and tests.**

- *Order independence:* in `test/config.test.ts`, the same configuration with a joining file numbered `05` and `95`
  loads to the same events (the same rows in the same order) and the same plans.
- *This repository:* `test/same-plans.test.ts` shows the same plans after `.gate.d/` switches to `#gate/*` imports, and
  `.gate.d/`'s type-check (`test/config.test.ts`) passes.
- *The toy:* a ticket script `ticket/gate/45-x.ts`, linked as `.gate.d/45-x.local.ts`, imports `#gate/lib.ts` and
  joins a new suite to `test`; `test --here` runs it. Before the change the same script fails (`g.join is not a
  function`; written the old way, with `event.replace`, it fails with `replace of an event nobody declared`).
- *Errors:* a join to an undeclared event, and a join whose pattern names no suite, each name the event and the file.

**Migration.** This repository's root `package.json` gains the `imports` entry and its `.gate.d/*.ts` import
`#gate/lib.ts`. Nothing is removed: a ticket script written for the old rule (numbered above 90, adding rows with
`event.replace`, importing with `../`) loads as before. `AGENTS.md`'s example `45-name.ts` becomes correct as it stands
(R1).

**Size.** S.

**As built (2026-12-08).** As designed, with these details the design did not fix:

- `checkTake` (`config.ts`) checks a row's `when` and `strength` values as well as its keys, for an event's own rows and
  for joined ones alike (before, a misspelt `when` was accepted and the row never held).
- `config`'s summary line names each joined row with its file (`events test, pr (1 row joined: test extra/a by
  45-x.local.ts)`), besides the per-file count and `--json`'s `joins`.
- `test/selfcontained.test.ts` lists `#gate/lib.ts` as a specifier `test/toy.test.ts` holds as data (the text of the
  toy's scripts), so the scan still checks that file's own imports.
- The user guide's worked example (§2.2) imports `#gate/lib.ts` and its `package.json` declares the entry; CTK-029's
  `scripts/07-toy-repository.sh`, which writes that example out, is that ticket's history and was left as it is (its
  `./lib.ts` inside `.gate.d/` still works).
- Tests, each failing without the change (config.ts, load.ts, plan.ts, cli.ts, index.ts restored to HEAD):
  `test/config.test.ts` "g.join adds a row … from a file of any number" (`05-join.mjs: g.join is not a function`) and
  "a join to an event nobody declares …"; `test/toy.test.ts` "a ticket script numbered 45 imports #gate/lib.ts and
  joins its suite to test" (without the change, the relative import's error has no hint and `g.join` does not exist).
  `test/same-plans.test.ts` passes unchanged after this repository's `.gate.d/` moved to `#gate/lib.ts`.

### 6.1 D1 — "A suite of your own" (rank 4)

*Depends on D0 (section 6.0): the section is written around imports by name and `g.join`, not around numbering; the
file-number and import-base facts below are what D0 removes.*

**Problem.** Adding a suite from a ticket, which the brief and AGENTS.md ask every implementer to do for new data or
expectations, depends on five facts that live only in code or comments. C and D found them by failing; A avoided two of
them by luck (it numbered its files 91 and 92 and imported nothing from `.gate.d/`).

- **The file number.** C, friction 03:15: with `45-…local.ts`, `g.event.replace` fails, "and the numbering that works
  (95) is not documented anywhere I found"; about 15 minutes. D, 03:50: `gate: 45-eh-spec.local.ts: event test:
  replace of an event nobody declared`.
- **The import base.** C, 05:28: `Cannot find module '…/eh-c/ttmp/.gate.d/lib.ts'`; "five `../` … land in `ttmp/`, not
  in the repository root; it is six". D, 03:40: it inlined the constants instead.
- **Inputs.** C's r430 and D's r959: `read outside its inputs: apps/wasm/p4/host/serial.ts`, after each had shortened
  `inputs.own` while copying a committed suite. D: "the failure message is exact and helpful; this one is on me."
- **Record keys.** D's r971 and r985 (C6).
- **Fetch rules.** B1 and B2: where the data goes, and that a fetch must succeed when its data is already there.

The judge counted 7 failed or empty `plan` runs between C and D for the first two alone. C estimates about 25 minutes
and D about 35 for the documentation part.

**Cause.**

- `docs/config-api.md:29` ("A later file sees what earlier ones declared") and `:306` are the only lines on ordering;
  `docs/user-guide.md:802-853` (§9) shows only a `suite.replace` at number 50, never a branch's new suite joining an
  event.
- `load.ts:14-16`: "A file is imported by its real path (a `.local` link's target) … so that its own relative imports
  resolve where it lives" is a code comment only.
- `src/plan.ts:137`: a suite runs only if an event row takes it; `.gate.d/90-events.ts:24` takes `spec/native` by its
  exact name.
- `config.ts:279`: the error `event test: replace of an event nobody declared` does not say that the event is declared
  later, nor by which file.
- `docs/config-api.md:115`: "by runner key", with no record shown.

**Change.** A new section in `docs/config-api.md` §8, with a pointer from user guide §9, "A suite of your own", built
around one complete ticket script that a test loads:

```ts
// ttmp/2026/12/08/CTK-NNN--…/gate/95-eh-spec.ts: numbered above 90-events.ts, so it can add the suite to events
import { ALL, at, NODE } from '../../../../../../.gate.d/lib.ts'; // six levels: gate/, the ticket, DD, MM, YYYY, ttmp/
// …then g.fetch (name, what, argv); g.suite (workspaces, fetch, expect keyed by the runner's record key, inputs left
// out or covering every import); g.event.replace('test', …) adding a take row
```

Beside `expect`, a record line as a runner writes it (abridged: `{"key":"eh","passed":98,"failed":0,"skipped":2}`),
and the fetch contract from B2. Two error messages change with it:

- `config.ts:279`: `45-eh-spec.local.ts: event test: replace of an event that is declared later, by 90-events.ts:
  number this file above 90`.
- `load.ts`: a `.local` file whose import fails with `ERR_MODULE_NOT_FOUND` gets `(a linked file's relative imports
  resolve from its own directory, ttmp/2026/12/08/CTK-…/gate/; the repository root is ../../../../../../)`.

With C4 (`--also`), an event row is needed only for a suite that should join `test` or `checkpoint` for good; the
section says so.

**Test.** The example file is loaded by a test (as `test/toy.test.ts` loads its fixtures) and plans its suite under
`test`; `test/config.test.ts` checks the new error text for a file numbered 45 that replaces an event.

**Size.** S.

**As built (2026-12-08), after D0.** The section is config-api **§11** "A suite of your own", not a subsection of §8:
§8 holds the API's smaller functions, and a new top-level section at the end changes no section number that other pages
cite. Its example is D's `95-eh-spec.ts` (`ctk-032/d`) rewritten as D0 allows: numbered **45** (the number
`AGENTS.md` gives), `import { ALL, at, NODE } from '#gate/lib.ts'` instead of the inlined constants, `g.join('test',
row)` and `g.join('checkpoint', row)` instead of two `g.event.replace` calls; D's `g.dataPins` (which imports a file
only D's branch has) is a sentence pointing at §8.2 instead. Around it: where the file lives and how a number matters,
imports, the fetch contract (B1, B2), inputs (copy a working list whole), a record line beside `expect` (C6's message),
`g.join` versus `--also` (C4), and `config`/`plan` output printed for a copy of this repository's configuration with
the script linked. The two error messages the plan lists were D0's (`config.ts` replace error naming `g.join`, `load.ts`
import hints) and are tested there. Test: `test/suite-of-your-own.test.ts` reads the script from between the page's
`<!-- example:suite-of-your-own -->` markers, links it into a temporary copy of the repository's tracked configuration
(other top-level entries symlinked), loads it and plans `test` and `checkpoint` for a change to
`apps/wasm/src/spec/main.ts`: `spec/native-eh` required, why `… (g.join in 45-eh-spec.local.ts)`; `--also
spec/interp-eh` adds the interpreter's. With the page at HEAD the test fails (no example between markers). User guide §9
points at §11. `types.ts`'s `expect` comment now says what C6's row in the generated table says.

### 6.2 D2 — Which event, when (rank 13)

**Problem.** The judge's findings 12 and 13 are agent errors, but both show the docs leave the choice of event to
inference. A sent r350, a checkpoint, 2.5 minutes into its turn on a tree with six failing package tests, and 9
checkpoints and no `test` in its continuation. B's r766, r826, r859 and r894 were checkpoints for fixes and single
added tests (66 minutes of request time). D sent no checkpoint and ran the spec runner by hand 46 times; D's response:
"a line in tools/gate/docs/user-guide.md … repeating the brief's rule would have given me something to violate
knowingly rather than absent-mindedly." (The continuation prompt's request for checkpoints at milestones confounds A's
and B's counts; CTK-031 results §7.2.)

**Cause.** The rule is in a comment (`.gate.d/90-events.ts:1-3`) and in `AGENTS.md:62-63`; the user guide's §4 explains
events and rows but not when to send which, and nothing in the gate's docs says what counts as a quick unit test
outside the gate.

**Change.** A short user-guide section, "Which event, when": `test` while iterating; `checkpoint` on an integrated,
working milestone, one active at a time (with C2's note); a quick unit test by hand is one test file while editing it,
and a workspace's suite, a spec suite or a real-world build goes through the gate.

**Test.** None beyond review.

**Size.** XS.

**As built (2026-12-08).** User guide §4.1.1 "Which event, when", after §4.1 "Why events": four points (`test` while
iterating, `checkpoint` at a working milestone with C2's supersession and note, `pr`/`integrate` the coordinator's, and
by hand only one test file while editing it, with `--also` for one more suite), then the three CTK-031 cases and what
the rule makes of them. `AGENTS.md` is unchanged: it already gives the first two points.

## 7. This repository's `.gate.d/` and agent instructions

### 7.1 R1 — Event numbering and new fetches, where agents look first (rank 5)

*Depends on D0 (section 6.0): with `g.join` and `#gate/*`, `AGENTS.md`'s `45-name.ts` is correct as it stands; R1
becomes `AGENTS.md` and the `.gate.d/` comments describing `#gate/*` and `g.join`.*

**Problem.** The number 45 that failed for C and D came from the instructions: `AGENTS.md:76-77` gives a ticket's
script as `ttmp/…/<ticket>/gate/45-name.ts` (linked as `.gate.d/45-name.local.ts`), and the CTK-032 brief copied it
(`gate/45-eh-spec.ts`). A suite in a file numbered 45 can be declared but cannot join an event. D's summary, item 5:
neither `02-data.ts` nor `20-suites-wasm.ts` "says that the data must exist on the gate hosts under the fetch's name
before the first request".

**Cause.** `AGENTS.md:76-77`; `.gate.d/90-events.ts:1-14` (the header explains rows, not how a branch adds to them);
`.gate.d/02-data.ts:1-2`.

**Change.** `AGENTS.md:76-77`: the example becomes `95-name.ts`, "numbered above 90 when it adds the suite to an event
(`.gate.d/90-events.ts` declares the events)". The header of `90-events.ts` gains one line on how a branch's script
adds a take row. Until B1 lands, `02-data.ts` gains: "a new fetch's data must be present at `$CTK_THIRD_PARTY/<name>` on
every host that runs a suite naming it (CTK-033 B1)"; B1 removes the line. The CTK-032 brief on `ctk-032/base` gets the
same correction if the experiment is run again.

**Test.** `npm run gate -- config` still loads; review.

**Size.** XS.

**As built (2026-12-08), after D0.** `AGENTS.md`'s example stays `45-name.ts`; the bullet now says the number matters
only for a `replace` of a shared definition, shows `import { ALL, at, NODE } from '#gate/lib.ts'` and
`g.join('test', { … })`, says a new fetch needs nothing prepared on the hosts, and points at config-api §1.1.
`.gate.d/90-events.ts`'s header says how a branch adds a row (`g.join`, any number, after the table's rows);
`.gate.d/lib.ts`'s header says it is imported as `#gate/lib.ts`; `.gate.d/02-data.ts`'s header states B1's and B2's
fetch rule (runs before every job on any host; exits 0 when its data is in place; data nothing can make is `data`)
instead of the interim "must be present on every host" line, which B1 made unnecessary. No test can fail for comments:
`npm run gate -- config` loads, and `test/config.test.ts` (the `.gate.d/` type-check) and `test/same-plans.test.ts`
pass. The CTK-032 brief on `ctk-032/base` is not changed here (only if the experiment runs again).

## 8. Isolation: design questions

The experiment's brief forbade agents to inspect other requesters' requests, and CTK-031 could only observe whether
they did. The gate enforces no boundary between requesters. These are stated as questions because each answer depends
on what the gate should be: a tool shared by trusted users, or a service that keeps them apart.

### 8.1 Should a requester be able to read other requesters' job directories?

Every job's directory, log and records live under one Unix user's home on each host (`~/ctk-uu/gated/jobs/<server
id>-j<N>/`, `~/ctk-uu/gated/state/lines/`), and the agents reached them with the same `ssh manuel@uu.local` the gate
uses. C grepped `server.log` and looped over all job directories; D listed and grepped all of `jobs/0cfb9f-j*` and
`state/lines`, and wrote to both hosts' third-party directories. The user guide sends readers to the host for logs
(`docs/user-guide.md:556-557`). C1 removes the reason to ssh; it does not remove the ability. The options range from
documenting that agents do not ssh to gate hosts, through an ssh key for agents that can only run the gate's client, to
one Unix user per requester.

**Status: not decided; the round runs without.** The recommendation below stands for the user to take up later.

**Recommendation (the implementer, 2026-12-08; the decision is the user's).** No technical boundary now: state the rule
and rely on C1. Every requester's client already needs ssh and rsync to each host, as the user it runs as, to upload
its tree (`src/deploy.ts` `upload`) and to forward the server's socket (`forward`), so a key that cannot read job
directories cannot submit either; restricting it means first moving uploads behind the server's socket, a larger change
than any of this ticket's items. With C1, an agent has a sanctioned way to read a failing job (`gate log`), so the rule
"read jobs through `gate log`; do not ssh into the gate hosts' `gated/` directories" can go into `AGENTS.md` and the
user guide §7 as policy, and an experiment's collector can keep counting violations as CTK-031 did. Revisit when the
gate serves requesters that are not one user's agents, or an experiment needs separation enforced rather than
observed: then (1) uploads through the server, (2) agent keys limited to forwarding the socket, (3) job directories
owned per requester.

### 8.2 What should a requester see of others' work?

`status` without ids lists every requester's requests with task, tree and failures (`src/server.ts:128-130`); `hosts`
lists every running job with its requester (`src/remote.ts:618-619`, `… for eh-a`); `explain` names the requester a
shared job was made for (`src/scheduler.ts:1162`, `shared: made for eh-a`). B ran `hosts` three times and wrote in its
report turn that it had read other requesters' rows. Some of this is what makes a wait explainable ("queued behind
eh-a's checkpoint"). The question is whether the default shows other requesters by name, by an anonymous label, or only
in aggregate, and whether `status --all` (C8) needs a privilege.

**Status: not decided; the round runs without** (beyond C8's default, which lists one's own requests). The
recommendation below stands for the user to take up later.

**Recommendation (the implementer, 2026-12-08; the decision is the user's).** Keep names visible where they explain a
wait (`hosts`, `explain`'s `shared: made for …`, `status --all`), with `status` defaulting to one's own (C8, built), and
no privilege for `--all`. Among one user's agents the names are not sensitive, and an anonymous label would make
"queued behind eh-a's checkpoint" unexplainable, which is the information that saved agents ssh trips. If an
experiment needs agents not to see each other, a server option that replaces other requesters' names with `another
requester` in `hosts` and `explain` (and makes `status --all` show only counts) is small and can be added then; it
should be an option of the server, not the default.

### 8.3 Should the server know who is asking?

The requester is any string: `basename(repo)` by default, overridden by `--requester` (`src/cli.ts:231`, `:250`), and
the task by `--task` (`:232`, `:251`). A used seven `--task` labels, which also took its checkpoints out of
supersession (C2). Any client can `cancel` any request (`src/cli.ts:114-115`, `src/server.ts:124`; the brief's "never
`cancel` a request that is not yours" is policy only). Queries (`status`, `explain`, `ledger`, `wait`, `cancel`,
`hosts`) leave no record of who asked (`src/server.ts:116-131` logs nothing; only submissions reach the server log,
`src/remote.ts:532`). The options: record the ssh user and the client's worktree with every request and query (B5
records the worktree); refuse `cancel` from another requester without `--force`; derive the requester on the server
and treat `--requester` as a label.

**Decided (the user, 2026-12-08, relayed by the coordinator):** "Add the small `cancel` guard … Yes, in CTK-033". The
recommendation it took, as written before the decision:

**Recommendation (the implementer, 2026-12-08).** Keep the requester a label the client
states, and add a seatbelt to the one destructive query. The server cannot tell agents apart: every client forwards the
socket over ssh as the same login (`manuel@uu`), so the connecting process's credentials (`SO_PEERCRED`) are the same
user for all, and an "ssh user" would always read the same. What can be recorded cheaply is what the client says, and
B5 now does (HEAD, branch, worktree, with every request). For `cancel`, have the client send its requester and
worktree, and the server refuse a request of another requester and another worktree unless `--force`, logging every
cancel with who asked; that catches the mistaken id, which is the realistic failure, without pretending to be access
control. Logging the read-only queries is not worth the log volume. A server-derived identity needs a transport that
carries one (per-agent ssh keys with a forced command, or per-agent Unix users), which is §8.1's larger change.

**As built (2026-12-08).** The client sends `by: { requester, worktree }` with `cancel` (the requester is the
worktree's directory name, the default of every submit command; the worktree its root), and `--force` when given
(`cancel ID… [--force]`, declared in C5's option table). The server (`Server.cancel` in `src/server.ts`, so a local
server and the remote one alike) cancels as before when the request is the caller's: the same requester, or a request
whose `source.worktree` (B5) is the caller's worktree. Otherwise it refuses unless `force`: `r7 is ada's, from worktree
/w/ada, not yours (bo, worktree /w/bo): npm run gate -- cancel r7 --force cancels it anyway` (exit 2 at the CLI). Every
cancel goes to the server log, refused or done: `cancel r7 by bo (worktree /w/bo): refused, the request is ada's, from
worktree /w/ada` and `cancel r7 by bo (worktree /w/bo) with --force: the request was ada's, from worktree /w/ada`. A
client from before this change sends no `by`; its cancel is allowed and logged as `by a client that did not say who it
is`, so an older checkout is not locked out (the guard is a seatbelt, not access control). `--here` has one worktree
and no guard. Test: `test/server.test.ts` "cancel: another requester's request from another worktree is refused …"
(refusal and its log line, `--force` and its log line, one's own by name and by worktree); without the server change:
`AssertionError [ERR_ASSERTION]: Missing expected rejection.` `test/cli.test.ts` checks that `cancel` takes `--force`.
Docs: cli.md `cancel`, user guide §7.3.

## 9. Not the gate

Two problems the experiment met belong elsewhere.

- **`package-lock.json` lacks the gate's `bin` entry.** `tools/gate/package.json:14` declares `bin` (`ctk-gate`); the
  lock's `packages["tools/gate"]` entry has none, so `npm install` in a fresh worktree rewrites the lock. All four
  experiment worktrees started with `M package-lock.json`, restored by hand (the coordinator's friction log). The fix
  is to commit the lock as npm writes it.
- **Codex keeps the git metadata read-only.** In the Codex cells every `git commit` failed with `fatal: Unable to
  create '…/.git/worktrees/eh-a/index.lock': Read-only file system` and was retried with an escalation: A 21
  escalations (19 for git), B 27 (25 for git), with `--add-dir <repo>/.git` in the first turn and
  `sandbox_workspace_write.writable_roots` in the continuation. This is the harness's sandbox, for the next experiment
  to solve (CTK-031 results §9).

## 10. Order of work

`tasks.md` lists one task per improvement in the rank order of section 3.2. Three dependencies cut across it: C2's
other-task note needs B5's worktree; D1's text should follow B1, B2 and C4, whose contracts it documents; R1's
`02-data.ts` line is removed when B1 lands. B1, C1 and C2 together answer the problems that every agent that met them
ranked first, second or third.

*Revised order (2026-12-08, with D0):* B1, **D0**, C1, C2, R1, B2, B3, C3, C4, C5, C6, C7, **D1**, D2, B4, B5, C8, C9,
C10. D0 comes right after B1 because D1 and R1 depend on it and its design was asked for first; D1 moves after C7 so
that it documents D0, B1, B2, C4 and C6 as built (C6 gives it the record shape). B1 had already landed when D0 was
added.
