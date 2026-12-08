---
Title: 'Diary: analysis and design guide'
Ticket: CTK-036
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The diary of the subagent that wrote CTK-036's analysis, design and implementation guide: the evidence gathered on uu (read-only), the computations, the document's drafts and the delivery."
LastUpdated: 2026-12-08T15:40:00-05:00
WhatFor: "How the CTK-036 guide's numbers were obtained, and what could not be verified"
WhenToUse: "Before trusting or re-deriving a number in the CTK-036 design guide"
---

# Diary: analysis and design guide

Entries in chronological order. Times are UTC unless a line says otherwise (uu's own clock and job logs print
US Eastern, UTC−5).

## Step 1: The request, the setup, and the first evidence from uu

I was started as a subagent to write CTK-036's analysis, design and implementation guide for an intern, store it in
the ticket, and upload it to reMarkable. The ticket existed (created by the caller); its index, tasks and changelog were
docmgr's empty templates. I read the repository's AGENTS.md, loaded the skills the brief named, created this diary, and
began checking the brief's claims against uu, the gate's read-only commands and the code.

The first finding beyond the brief: the timed command rebuilds every program workload inside `tools/uu/timed.sh`,
on the reserved CPU, after the separate build step already built them (bench.ts `buildAll`, lines 272-280: "programs
always: their run commands come from it"). In r1379's second attempt that took 5.9 minutes of the timed CPU.

### Prompt Context

**User prompt (verbatim):** "can you write upthe whole situation and also r1454 being single core running and thus
wasting plenty of opportunity in a new ticket. We'll have a friend implement it though. mae sure you explain everything
from the ground up. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all
the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and
diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the
nupload to remarkable."

(Quoted from the caller's brief, which gave it as the user's request verbatim. The brief added: worktree
`compiler-toolkit-wt/timing-design` on branch `ctk-036/timing-design` from main 9f3b7f5; read-only on the gate and uu;
commit and push the branch, no PR; upload to `/ai/2026/12/08/`.)

**Assistant interpretation:** Write one long design document (docmgr `design-doc`) that teaches the gate, the timing
path and uu from the ground up, reconstructs today's three requests (r1379, r1407, r1454) from evidence, analyses each
cause at file:line, designs the fixes with APIs, pseudocode and tests, estimates the gain, and plans the phases. Keep
this diary. Update the ticket's index, tasks and changelog. Commit, push, upload.

**Inferred user intent:** Someone outside today's sessions ("a friend") implements CTK-036 from this document alone,
so the document must be self-contained and every number in it must be traceable.

**Commit (code):** none yet.

### What I did

- `git status` / `git log` in the worktree: branch `ctk-036/timing-design` at 9f3b7f5, the ticket directory untracked.
- `docmgr doc add --ticket CTK-036 --doc-type log --title "Diary: analysis and design guide"` → this file.
- Read: `AGENTS.md`; the CTK-032 landing diary in `compiler-toolkit-wt/eh-land` (a55621e),
  `ttmp/2026/12/07/CTK-032--*/log/01-diary-landing-implementation-a.md` ("Findings to act on" 1, §5 gate requests).
- Read-only gate commands from `eh-land` (its node_modules): `npm run gate -- status r1454`, `explain r1454`, `hosts`
  at 20:34Z.
- Read over ssh (nothing written on uu): `~/ctk-uu/gated/server.log` (271 lines by 20:38Z), the job directories
  `~/ctk-uu/gated/jobs/0cfb9f-j1380`, `-j1420`, `-j1455`, `-j1456` (job.json, status.json, end.json, stop, log,
  results.jsonl), `~/ctk-uu/results/eh-base-9f3b7f5.{json,md,state.txt}`, `eh-final-9fb10f8.state.txt`,
  `~/ctk-uu/results/ctk029-calib/{alone,cap,full,alone2}.{json,md,state.txt}`, and the scheduler's snapshot
  `~/ctk-uu/gated/state/scheduler.json` (48 MB).
- Wrote two read-only analysis scripts into the ticket and ran them on uu through `ssh … python3 - ARGS < script`:
  `scripts/01-timeline-from-snapshot.py` (each request's jobs with queue/start/end, the history entry of
  `bench/timed`, every timed job, and how busy uu's 12 gate cores were while each timed job ran) and
  `scripts/02-cell-costs.py` (where a results file's round goes: kernels vs programs, per build, spread per cell).
- Read the code and docs the document cites (listed in its References): tools/bench (bench.ts, programs.ts,
  kernels.ts, stats.ts, README.md, uu.sh), tools/uu (timed.sh, README.md), .gate.d (01-hosts, 30-suites-c,
  36-suites-realworld, 50-campaigns, 90-events), tools/gate (src/scheduler.ts, src/catalogue.ts, src/remote.ts,
  src/render.ts, src/cli.ts, src/types.ts, job.ts, lock.ts, docs/scheduler.md, docs/config-api.md, docs/cli.md,
  docs/user-guide.md ch. 1, 3, 7, 10.5, test/capacity.test.ts, test/scheduler.test.ts, sim/scenarios/timing.ts),
  CTK-029's `scripts/02-quiet-calibration.sh`.
- Started two background waits (ssh polls of server.log / end.json every 30 s) for r1454's attempts.

### Why

- The brief asked to verify every claim and cite evidence; the snapshot holds every job's queue, start and end times,
  which the server log does not.

### What worked

- Timeline of r1379 from job logs and the results JSON: j1380 19:05:12-19:25:12 (stopped in round 2 of 5, log line 348
  `== round 2 of 5`, end.json `"stopped":true`); j1420 19:25:12.5-20:01:42: `bench.ts build` until timed.sh's
  `before:` at 14:31:13-05:00 (19:31:13Z), then inside timed.sh the program rebuild until the results' `started`
  19:37:07.370Z, then five rounds of 293.6-296.0 s to 20:01:42; state file `1829 s; exit 1`.
- r1454: j1455 started 20:18:12.372Z, build until `before:` 15:24:35-05:00 (20:24:35Z), round 1 at log line 227,
  round 2 at line 348; server.log line 271 `2026-12-08T20:38:12.284Z stop j1455 on uu: timed out after 20.0 min`;
  end.json `{"exit":null,"signal":"SIGTERM","timedOut":false,"ms":1199915,"stopped":true}`. j1456 (attempt 2) job.json
  `"cpus":"0,16"`, `"timeoutMs":2400000`, started 20:38:12.611Z. `explain r1454` at 37 s into j1456: `running on uu
  for 37 s, about 11.2 min left` / `expected to end in about 10 min (measured times)`.
- From the snapshot (saved 20:38:13Z): r1407's `corpus/torture engine=native` j1413 queued 19:21:59, started 20:01:42
  (the second j1420 ended), ran 1.9 min: waited 39.7 min. Every other r1407 job had ended by 19:31:41 (j1418 zstd).
  r1381 (timing of A's tree) j1382 queued 19:05:16, cancelled 19:35:26, last blocked `timing on uu is held by j1420`.
- The forecast's history for `bench/timed||x64`: `{'perItemMs': 700359.1, 'n': 2}`; the snapshot's timed jobs show
  the first sample was j1245 (`--workloads fib --builds clang,ours,ours-checked --rounds 3`, 1.2 min). So at r1379's
  submission the estimate was 8 s + ~65 s; after j1420 it is 8 s + 700 s ≈ 11.8 min, whatever the arguments.
- Gate-core use while each timed job ran (other jobs' cores × minutes, of 12 × duration): j1380 64.5 of 240.1 (27 %),
  j1420 14.9 of 438.1 (3 %), j1455 0.0 of 240.0 (0 %).
- `02-cell-costs.py` on eh-base-9f3b7f5.json: per round kernels ≈ 228 s, programs ≈ 66 s (measured mean 295 s); per
  build clang 90 s, ours 98 s, ctkc 107 s.

### What didn't work

- `ls -R $T` with `T=ttmp/2026/12/08/CTK-036--*/` failed with `ls: cannot access 'ttmp/2026/12/08/CTK-036--*/': No such
  file or directory` (a glob in a variable assignment is not expanded); used `T=$(ls -d …)`.

### What I learned

- Brief vs evidence: the brief said the checkpoint's torture job sat queued "for over 31 min"; the snapshot says 39.7
  min (and the CTK-032 diary said "about 17 minutes"). The calibration clocks were 3791-3797 MHz per round (the brief
  said 3792-3797). uu's load average at the timed runs' starts and ends was 1.10-2.39 (state files), not only 1.1-1.2.
- A `jobs: 0` timed job still gets one gate core from the executor (`remote.ts:408`,
  `h.cores.take(Math.max(1, j.width ?? j.cores))`), which is where its build runs (CPUs 0,16), while the scheduler
  counts it as 0 cores (`hosts`: `j1455 bench/timed @x64, 1 items, 0 cores`).
- The scheduler's item verdict for r1407 is `fail after 41.7 min` (known failures count as fails there); the client's
  verdict by suites is PASS (the CTK-032 diary).

### What was tricky to build

- uu's job logs print local time (EST); the server log and snapshot are UTC. Every time in the document is converted
  to UTC.

### What warrants a second pair of eyes

- j1380's internal split (rebuild vs rounds) is estimated from j1420's durations: its log has no timestamps between
  `before:` and the stop.

### What should be done in the future

- Record j1456's end and r1454's verdict when the background wait returns.

### Code review instructions

- The two scripts are read-only; rerun them as their headers say.

### Technical details

- Snapshot shape: `{"serverId","savedAt","scheduler":{"requests":[[id,…]],"jobs":[[id,…]],"history":{"$map":[…]},"log":[…]}}`.

## Step 2: The first draft, the second pass, and the ticket's bookkeeping

I wrote the guide as one design-doc (`docmgr doc add --ticket CTK-036 --doc-type design-doc --title "Timed runs that
answer fast: analysis, design and implementation guide"`), in five parts: the system from the ground up, the
2026-12-08 timeline, eleven findings with causes at file:line, the design D1-D9 with types, pseudocode and tests, and
the gain and the phases. Then I reread it whole, wrote review notes, and applied them in one patch. The numbers that
depend on r1454's second attempt (j1456) are placeholders until it ends.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** the document itself, and the ticket's index, tasks and changelog.
**Inferred user intent:** a self-contained guide for an implementer.
**Commit (code):** none yet.

### What I did

- More evidence for the design: `lscpu`, `/sys/devices/system/cpu/cpu*/cache/index3/shared_cpu_list`,
  `thread_siblings_list`, `acpi_cppc/highest_perf` and `free -g` on uu (read-only). CPPC highest_perf: cpu0 236 …
  cpu11 196, cpu12 181, cpu13 171, cpu14 166, cpu15 176; L3 groups `0-3,16-19`, `4-7,20-23`, `8-11,24-27`,
  `12-15,28-31`; 62 GiB, 56 available.
- The sign-test interval table (guide §12.3), computed with
  `python3 -I -c "from math import comb; …"` over n = 3 … 15, the largest k with
  `1 − 2·Σ_{i<k} C(n,i)/2^n ≥ 0.90`: n=5 k=1 93.8 %, 6 1 96.9, 7 1 98.4, 8 2 93.0, 9 2 96.1, 10 2 97.9, 11 3 93.5,
  12 3 96.1, 13 4 90.8, 14 4 94.3, 15 4 96.5; none for n = 3, 4.
- `scripts/02-cell-costs.py` extended with counts by spread: in r1379, cells with spread > 1 %: 51, > 2 %: 26, > 5 %:
  17, > 10 %: 6 (of 119 measured; 1 without samples).
- Kernel working sets for F8 from `apps/wasm/bench/src/{matmul,jacobi2d,sieve}.c`: `N 256` (three double arrays,
  1.5 MiB), `N 512` (two, 4 MiB), `SIEVE_SIZE (1u << 23)` (8 MiB).
- Verified while reviewing: `timing: true` becomes `exclusive: { timing: 1 }` in `src/deploy.ts` line 83; `tryStart`
  starts at scheduler.ts line 880; the job directory prefix `0cfb9f` is the snapshot's `serverId`; the `wait` command
  (`cli.ts` line 93-94) only calls `waitFor` and the rsync of results is at line 396, in the event path only.
- Ticket: 8 tasks (the guide, then phases 1-7), index rewritten, changelog entry, 7 files related to the guide.

### Why

- The design's "one core" argument needs evidence that cores differ; CPPC's per-core ranking on uu is that evidence.

### What worked

- The review found and fixed (comprehension first, then accuracy):
  1. the summary's "Why" pointed at the wrong findings (§8.2-8.7 shifted by one after F2 was added) and left F2 out;
  2. the summary's bullets read as if one attempt built, rebuilt, measured *and* timed out; rewritten as attempt 1
     stopped, attempt 2 did the whole job;
  3. "cell" used in the summary before it was defined;
  4. a code span with escaped backticks (`Array.from(…)` in §2.1) that would not render; replaced by the list of cores;
  5. §10's diagram showed one build demand "for both trees" while §10.7 argued for two; made both say one build
     demand per tree, with a `{side}` placeholder, and removed the `cd` sketch;
  6. the TIMED sketch used `$n` without defining it;
  7. "the brief" appeared twice in the guide (a reader does not have it); replaced by who said what;
  8. F8's claim that `full` "differs by no more than alone2" was loose per kernel (fib: +2.1 % vs −1.1 %); restated as
     the largest change per condition (+2.1 % vs +2.7 %), with the sensitivity limit of 5 rounds;
  9. F8's "working sets fit in the caches" made precise with the arrays' sizes (they fit in the 16 MiB L3, not L2);
  10. the estimate example had `perItemMs` 25600 for 40 items of 2,050 s (it is 51,250);
  11. §15.4 claimed the CTK-035 diaries show no out-of-memory failures; I did not read them, so the sentence now says
      this investigation did not look;
  12. the calibration's duration ("about an hour", 3 rounds) recomputed from r1379's cell costs: 5 rounds per block,
      about 33 s per round, 11 blocks, about 36 min;
  13. a reference to §11.4 that meant §11.3; the clang `base/` directory name colliding with the comparison's base side.

### What didn't work

- N/A (no command failed in this step).

### What I learned

- `--rounds` today is a fixed count; keeping `--rounds R` as `--min-rounds R --max-rounds R` keeps old command lines
  meaning what they meant.

### What was tricky to build

- Keeping the ASCII diagrams under about 100 columns for the PDF; the timeline is redrawn at 2 minutes per character
  once j1456's end is known.

### What warrants a second pair of eyes

- §21's build estimate (3 min for both trees on 8 cores) is a budget, not a measurement: today's build log has no
  per-unit times. Phase 1 adds them.
- The decision band (2 %) and the 90 % interval are proposals for the user.

### What should be done in the future

- Fill the j1456 placeholders; redraw the timeline; commit; upload.

### Code review instructions

- Read the guide's Summary, then §8 (findings) against the cited lines, then §10-§12.

### Technical details

- N/A beyond the above.

## Step 3: r1454's end, the numbers filled in, and the timeline redrawn

r1454's second attempt (j1456) ended at 21:14:58 with exit 1, and the request with `FAIL after 56.8 min`. The failing
cell is not r1379's expected gap: `micropython/micropython ours` was built on the branch and trapped at run time
(`trap: wasm trap: unreachable`), while `ctkc` ran the same workload. Both attempts printed the trap in round 1 (log line
334 of j1455 and j1456), so it was in a job log before 20:38:12 and the request reported it more than 36.7 min later.
I filled every placeholder of the guide from read-only sources, redrew §6.2 with `scripts/03`, and added the trap to F7,
F10 and D8. I did not judge whether the trap is a CTK-032 defect; that is CTK-032's question.

### Prompt Context

**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** record r1454's real outcome and finish the guide's numbers before delivering it.
**Inferred user intent:** every number in the guide comes from a checked source.
**Commit (code):** a219d65 — "CTK-036: r1454's end in the guide (FAIL after 56.8 min, a run-time trap), the waste numbers, the timeline redrawn"

### What I did

- Read the background watch's output (it had waited on uu for j1456's `end.json`): `{"exit":1,"signal":null,
  "timedOut":false,"ms":2206307}`; the record `{"item":"timed","key":"suite","outcome":"fail","ms":2206302,
  "error":"exited 1"}`; timed.sh `after: load 1.04 1.10 1.19; 2026-12-08T16:14:58-05:00; 1850 s; exit 1`.
- `ssh manuel@uu.local` with a short python3 over `~/ctk-uu/results/eh-final-9fb10f8.json`: `started`
  20:50:12.524Z, `finished` 21:14:58.580Z; rounds at 20:50:12, 20:55:09, 21:00:06, 21:05:03, 21:10:00 of 296.7, 297.4,
  296.8, 297.5, 297.7 s, CPU at 3794–3797 MHz; one bad cell, `micropython/micropython ours: trap: wasm trap:
  unreachable`; the micropython cells' medians (clang 1,977.8 ms, ctkc 4,051.2 ms; `micropython-nothrow` ok with all
  three builds).
- `npm run -s gate -- status r1454` from the eh-land worktree (read-only): `FAIL after 56.8 min  timing
  timing/eh-final-9fb10f8 on 416725587ea7676e (r1454)`, `1 items run`, `bench/timed @x64: fail: timed`.
- `scripts/01-timeline-from-snapshot.py … r1454`: j1456 queued and started 20:38:12, ended 21:14:58, ran 36.8 min,
  attempt 2, timeout 40 min; other jobs used 0.0 of 441.3 gate core-minutes during it; the scheduler's log lines
  `timeout: j1455 … j1456 runs it once more with 40.0 min` and `done: r1454 … fail after 56.8 min`.
- `grep -n "unreachable\|== round\|before:"` over both jobs' logs: the trap at line 334, between `== round 1` (227) and
  `== round 2` (348), in both.
- Filled the guide: §6.3's j1456 row, §6.4's r1454 row and a paragraph on the trap with the scheduler's log lines, §7's
  rows (r1454 held 56.8 min; builds 6.2 + 6.0 + 6.4 + 5.9 = 24.5 min; idle 175.6 + 423.1 + 240.0 + 441.3 = 1,280.0
  core-minutes; forecast 11.2 min left at 20:38:49, 36.2 min actual; 2 h 10 min from 19:05:12 to 21:14:58; a new row
  for the trap's lag), §21 (113.3 min held), the Summary, F6, F7, F10 and D8 (a run that traps is `wrong`, not
  `not-runnable`). §6.2 is now `python3 -I scripts/03-timeline-diagram.py 20:50:12 21:14:58` with a legend.
- Updated index.md (overview numbers, script 03 linked) and changelog.md.

### Why

- The guide's waste numbers and the timeline depended on j1456's end; the brief asked for r1454's real outcome.

### What worked

- Waiting with one background `ssh` loop on `end.json` instead of polling `status`.

### What didn't work

- `scripts/01` failed on its last section: `AttributeError: 'int' object has no attribute 'get'` at line 96. The
  core-use loop assigned `s, e = j["startedAt"], …`, shadowing `s`, the scheduler state, in every run where another
  job overlapped a timed job; I did not go back to check whether the earlier runs' output ended in the same error (I
  had read their tables, which come before). Renamed the loop variables to `js, je`; the rerun printed the three log
  lines above. A first guess (non-dict log entries) added a harmless `isinstance` guard that stays.

### What I learned

- The two `FAIL`s of the day look identical in `status` but are different in kind: r1379's is a known decoder gap on
  main, r1454's is a run-time trap on the branch. That makes F10's point with real data, and it shows D8 must keep a
  trapping run `wrong`.

### What was tricky to build

- Stating the trap's lag truthfully: the log has no timestamp for line 334 in j1455, only the bound that it came before
  the stop at 20:38:12.284; 21:14:58.580 minus that is 36.77 min, so the guide says "more than 36.7 min".

### What warrants a second pair of eyes

- The micropython trap on `ctk-032/eh` (`ours` only) should reach CTK-032's developer; this ticket only records it.

### What should be done in the future

- Commit, push, upload (Step 4).

### Code review instructions

- §6.3–§7 of the guide against the commands above; `git diff` of `scripts/01-timeline-from-snapshot.py`.

### Technical details

- N/A beyond the above.

## Step 4: Pushed and delivered to reMarkable

The guide is committed (c9f7a58, the draft; a219d65, r1454's end) on `ctk-036/timing-design` and pushed to origin; no
pull request, as the brief asked. The guide alone went to reMarkable as one PDF with a two-level table of contents; the
remarkable-upload skill does not ask for the diary in the bundle.

### Evidence and commits

- `git push -u origin ctk-036/timing-design`: `* [new branch]      ctk-036/timing-design -> ctk-036/timing-design`.
- `remarquee upload bundle …/design-doc/01-timed-runs-that-answer-fast-analysis-design-and-implementation-guide.md
  --name "CTK-036 Timed runs that answer fast" --remote-dir "/ai/2026/12/08/" --toc-depth 2 --non-interactive`:
  `OK: uploaded CTK-036 Timed runs that answer fast.pdf -> /ai/2026/12/08`.
- `docmgr doctor --ticket CTK-036`: `All checks passed`.

### Noteworthy decisions or failures

- No local test render and no cloud listing, per the upload skill; no `--force` (the name was new).

### Remaining requirements and next action

- Phases 1–7 (tasks z6z3 … h96m) are for the implementer. The `micropython/micropython ours` trap on `ctk-032/eh`
  belongs to CTK-032's developer.
