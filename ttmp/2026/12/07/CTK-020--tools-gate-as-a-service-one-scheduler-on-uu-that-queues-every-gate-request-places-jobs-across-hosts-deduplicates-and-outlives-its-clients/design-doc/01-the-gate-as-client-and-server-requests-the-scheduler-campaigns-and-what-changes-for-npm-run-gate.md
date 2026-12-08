---
Title: 'The gate as client and server: requests, the scheduler, campaigns, and what changes for npm run gate'
Ticket: CTK-020
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Turn npm run gate into a client of one long-lived gate server on uu: clients submit requests and wait or detach; one scheduler owns the capacity of uu and bling, places jobs, deduplicates identical work across agents, runs campaigns and timed runs as first-class jobs, and keeps running when a client disconnects. Design only; implementation later."
LastUpdated: 2026-12-07T00:09:43.624985615-05:00
WhatFor: ""
WhenToUse: ""
---

# The gate as client and server

**Status:** design only. The user, 2026-12-07: "create a ticket to make npm run gate a client - server, where the client
just queues a request to the server and then waits (or detaches), so that we have one scheduler decide where to run
what best. Create design doc, but don't implement, we'll do that another day."

## 1. Summary

Today every `npm run gate` is its own scheduler. The driver runs on the caller's machine, plans its own jobs, and
competes with every other run for uu and bling through per-host lock slots.

This ticket turns it into a client of **one long-lived gate server**, `gated`, on uu.
- **The client's job:**
  - turn the worktree into a request: a tree, a tier, suites, a requester, a priority;
  - send it to the server;
  - wait for the verdict while streaming progress, or detach and fetch it later.
- **The server's job:**
  - own the capacity of every host;
  - keep one queue;
  - decide what runs where, and when;
  - run identical work once for everyone who asked for it;
  - keep running when a client goes away.

Tiers, suites, records, verdicts and expectations stay as `tools/gate` defines them (CTK-017).

## 2. Why: what went wrong with one scheduler per run

The evidence is from 2026-12-06/07, with four to five agents working at once:

- **Duplicate work.** Two agents ran the same 35-minute real-world ladder on nearly the same tree at the same time:
  phase 3's final gates and phase 4a's baseline. Nothing could notice, because each run saw only itself.
- **No global placement.** A run takes one of uu's two slots, plus bling's one, and then packs its own jobs onto
  whole cores. A third run waits for a slot even when cores are idle, and a run never takes cores another run
  isn't using.
- **Runs die with their driver.** The coordinator's laptop crashed (a reboot), and every gate run attached to it
  died with its ssh connection. Agents learned to run long jobs detached (`setsid nohup`, output to files), and
  those jobs then became invisible to every scheduler.
- **Campaigns and timing live outside the gate.** Csmith campaigns, timed benchmark runs (`tools/bench/uu.sh`) and
  real-world rounds are ad-hoc scripts, each with its own lock. They compete blindly with gate runs for the same
  cores.
- **Agents block.** A full run takes 10–15 minutes, and an agent waits for it with a tool call open. With a queue it
  could submit, keep working, and pick up the verdict later.

## 3. The model

```mermaid
flowchart LR
  subgraph laptop / any worktree
    C1[npm run gate<br/>client] 
    C2[agent B's client]
  end
  subgraph uu
    S[gated<br/>queue · scheduler · store]
    R[(results + cache<br/>node:sqlite)]
    G[(trees<br/>bare git repo)]
    A1[jobs on uu cores]
  end
  subgraph bling
    A2[agent.ts<br/>jobs on A725 cores]
  end
  C1 -- push tree, submit --> S
  C2 -- submit --> S
  S --- R
  S --- G
  S -- local --> A1
  S -- ssh, JSON plan on stdin --> A2
  S -- progress, verdict --> C1
```

| Term | Meaning |
|---|---|
| **request** | what a client submits: a tree id, a tier or suite list (`full`, `affected --base X`, `--suites …`, `--with realworld`), the requester (agent name or `user`), a priority class, and wait or detach |
| **job** | one suite on one host architecture for one tree. The server expands a request into jobs, exactly as `select()` does today |
| **job key** | the suite's cache key: today the tree hash plus the suite definition plus the toolchain; after CTK-017's declared-inputs follow-up, the hash of the suite's own inputs. Two jobs with equal keys are the same work |
| **campaign** | long work that is not a gate check: a Csmith batch, a timed benchmark run, a real-world round. It is split into units the scheduler can place, and has its own record type |
| **resource** | what a job occupies: whole cores on a host (with their SMT siblings), and exclusive resources such as uu's reserved timing CPU, bling's timing core with its GPU lock, and later the P4 board lease |

## 4. The client

`npm run gate [tier] [options]` keeps its interface. In addition:

- **Submit:**
  - the client snapshots the worktree as `cache.ts` does today: a temporary index, `git add -A`, `write-tree`, so
    untracked files are included;
  - it commits that tree as a synthetic commit;
  - it pushes the commit to the server's bare repository as `refs/gate/<request-id>`.

  Git transfers only what the server lacks, so a second request from the same branch costs a few kilobytes. This
  replaces today's per-run rsync.
- **Wait** (the default): the client streams the server's progress lines and ends with the verdict, run record and
  exit status that today's driver gives. Interrupting the client does not cancel the request, unless `--cancel-on-exit`.
- **Detach:** `--detach` prints the request id and exits 0. Then:
  - `npm run gate -- wait <id>` streams it again and exits with its verdict;
  - `npm run gate -- status [<id>]` shows one request, or the queue;
  - `npm run gate -- cancel <id>` cancels it.
- **The quick tier on the laptop** keeps running locally, in-process, as today. It uses the laptop's own cores, which
  nobody shares, so a server adds nothing there. Only work on uu and bling goes through the server.
- **Transport:** no listening port. The client runs `ssh uu.local node ~/ctk-uu/gate/client-stub.ts` and speaks
  JSON lines over its stdin and stdout; the stub relays to the server's unix socket. This needs no network
  configuration and no new credentials, it is authenticated by ssh as today, and a dropped connection loses only the
  client's view of the request.

## 5. The server

**One process on uu,** started by a user systemd unit (`systemctl --user`, lingering enabled) or a `setsid nohup`
launcher, with a pid file. It is written in TypeScript in `tools/gate/server/`, with no dependencies beyond Node 24.

**State in `node:sqlite`** (available on uu's Node v24.18.0, checked 2026-12-07), so a restart resumes:
- requests;
- jobs and their states (queued, running, done, failed, lost);
- records;
- per-suite duration history;
- the cache.

**Trees:**
- a bare repository at `~/ctk-uu/gate/trees.git`;
- each job runs in a checkout made with `git worktree add` or `git archive`, plus `node_modules` from the lockfile-keyed
  cache (CTK-017);
- old refs and checkouts are pruned by age.

**Hosts:**
- **uu's jobs** run locally, each in its own process group, on the cores the scheduler assigned (`taskset`);
- **bling's jobs** go out through today's `agent.ts`, with a JSON plan over ssh stdin. Its tree is pushed from uu's
  bare repository, and its process groups and reaper work as in CTK-017.

**Survival:**
- a client disconnect changes nothing;
- a server restart marks running local jobs as lost if their process groups are gone, or adopts them through the
  reaper's registry if they're still alive, then requeues lost jobs once;
- a lost remote host makes its jobs `lost`, with the reason, and they are requeued once when the host returns.

## 6. The scheduler

**Inputs:** the queue, each host's free whole cores and exclusive resources, and each job's estimated duration and
width. The estimate is the median of the suite's history on that host, falling back to its declared estimate.

**Policy, in order:**

1. **Deduplicate.**
   - A job whose key already passed is answered from the store at once (the cache).
   - A job whose key is queued or running is attached to that job.
   - Equal keys mean the same work, whoever asked.
2. **Priority classes:**
   - **interactive:** an `affected` or `--suites` request from an agent waiting on it;
   - **PR:** a `full` request on a branch's final tree;
   - **campaign:** Csmith, real-world rounds, other background work;
   - **timing:** exclusive, on the reserved core, and never displaced.

   A class only orders the queue; nothing is preempted. A running job finishes.
3. **Fair share within a class:** among requesters, the one with the least core-time used in the last hour goes first.
   One agent's 26-job full run then cannot starve another's 2-job affected run.
4. **Placement:**
   - longest-first with EASY backfilling, as `schedule.ts` does now, but across all requests and all hosts at once;
   - a job goes to a host of its architecture with the most free cores that fit its width;
   - x86-64 jobs go to uu, arm64 jobs to bling.
5. **Supersede:** a new request from the same requester and branch can supersede that requester's older queued request
   (`--supersede`, the default for `affected`). Its unstarted jobs are dropped.

**Timing jobs** hold the reserved-CPU resource exclusively. While one runs, the scheduler keeps the reserved L3 group's
other CPUs free, enforcing what `tools/uu/timed.sh` checks today. Interference is still measured and recorded per run.

**Campaign units:**
- **a Csmith campaign** is N seed batches of, e.g., 50 programs each, which fill idle capacity at low priority, plus a
  final summary job;
- **a real-world round** is one job per project and engine;
- **a timing run** is one job holding the timing resource for its rounds.

## 7. What changes in today's code

| Today (`tools/gate`, CTK-017) | With the server |
|---|---|
| `gate.ts`: the driver plans, ships and waits | the client: snapshot, push, submit, wait or detach; local execution only for the laptop's quick tier |
| `select.ts`, `suites.ts`, `hosts.ts`, `verdict.ts`, `records.ts`, `report.ts` | unchanged; used by the server to expand requests and judge jobs |
| `schedule.ts`: one run's jobs on one host | the server's scheduler, across requests and hosts (§6) |
| `lock.ts`: flock slots per host | deleted; the server is the only thing placing gate jobs |
| `agent.ts`: runs a plan on a host | kept for bling (and any remote host); uu's jobs run in the server's process tree |
| `cache.ts`: whole-tree keys, entries on the host | the server's store; per-suite input keys once CTK-017's follow-up lands |
| `reap.ts`: registry and reaper | used by the server for its own jobs and on restart |
| `tools/bench/uu.sh`, the Csmith scripts, the real-world rounds | submit campaign requests instead of their own locking and detaching |

**A dependency:** deduplication across agents is only as good as the job key. With today's whole-tree keys, two
branches differing in one unrelated file never share a job. The declared-inputs follow-up (`ctk-017/declared-inputs`:
per-suite inputs, enforced) should land first or together with this.

## 8. Tests

- **Unit tests:**
  - request expansion;
  - dedup and attach;
  - fair share;
  - priority order;
  - supersede;
  - placement with backfilling;
  - the timing resource's exclusivity.
- **A scheduler simulation:** replay the run records of 2026-12-06/07 (gate runs, campaigns, timing) through the
  scheduler with fake runners. Report the makespan and each requester's wait against what happened. This is where
  the policy is tuned before it touches uu.
- **Fault injection,** as CTK-017's tests do:
  - a client killed mid-wait (the request completes, and `wait` picks it up);
  - a server restarted mid-run (jobs adopted or requeued once);
  - bling unreachable (jobs `lost`, then requeued);
  - two identical requests (one job);
  - a timing request while uu is busy (it waits for the reserved group to be free, and is never placed into
    interference).
- **End to end:** two clients on the laptop submit at once, one detached. Both verdicts must equal running each alone.

## 9. Phases (for the day it is built)

| Phase | Content |
|---|---|
| S1 | the server on uu: store, bare tree repository, the client's submit, wait and detach, uu-only execution, restart survival |
| S2 | bling through `agent.ts`; global placement; dedup and attach; supersede |
| S3 | priority classes and fair share; the scheduler simulation over recorded runs |
| S4 | campaigns: Csmith batches, real-world rounds, timing runs with the exclusive resource; `tools/bench/uu.sh` and the Csmith scripts become clients |
| S5 | `lock.ts` deleted; README, AGENTS.md ("How much to run") and `tools/uu/README.md` updated; the declared-inputs keys if not already in |

## 10. Open questions

1. **Server lifetime:** a systemd user unit with lingering (survives reboots, logs in the journal), or a
   pid-file launcher (no system configuration). Lingering may need the user to run `loginctl enable-linger`, since
   there is no sudo.
2. **Transport:** JSON lines over ssh stdio to a stub (recommended, as no port is opened), or HTTP over an
   ssh-forwarded unix socket. The latter is easier to give a status page later.
3. **The laptop as a host:** should idle laptop cores take x86-64 jobs? Recommended no: the laptop is the user's
   machine, and it crashes and sleeps.
4. **Preemption:** none in this design. Revisit only if the simulation shows interactive requests waiting behind long
   campaign units. A smaller unit size is the first remedy.
5. **The P4 board:** model the board lease as an exclusive resource later, so firmware tests queue like other jobs.
   Out of scope here.
