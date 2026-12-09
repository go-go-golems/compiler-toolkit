---
Title: Diary
Ticket: CTK-042
Status: active
Topics:
    - gate
    - timing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T20:36:43.459080324-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 1. The request and the design

The user, verbatim: "can't we have like, 2 timing cpus? out of our 16 cores", and, to the options (a second CPU in the
reserved group; a second group reserved; a second group borrowed): "let's not worry about boost clock, do B".

Read:
- `tools/uu/timed.sh`, `tools/uu/setup.sh` and `tools/bench/uu.sh`;
- uu's host in `.gate.d/01-hosts.ts`, `hostSpec` in `src/deploy.ts`, and the executor's lock watcher;
- the scheduler's `quiet` and `preparing` maps (host to one timed job).

uu's L3 groups, from sysfs:

    cpu15 L3: 12-15,28-31
    cpu11 L3: 8-11,24-27

`~/ctk-uu/env` line 8 pins to `0-11,16-27`.

The job database shows a 20-minute timeout killing every full timed run once (r1379, r1454, r1661, r1672), so the
timeout goes to 60 minutes here as well, as the user had been told.

Branch `ctk-042/two-timing-cpus`, from `ctk-041/elastic` 843353a: CTK-040, CTK-041 and CTK-042 go to `main` in one
pull request, since each needs its gate code deployed before its `pr` gate. The design doc was written before any
code.

## 2. The implementation

**Configuration** (`types.ts`, `config.ts`). A host's `timing` is now `{ cpus: number[] }`; it was `timing: true`. The
loader refuses anything else: `timing is { cpus: [...] }, the CPUs reserved for timed runs, at least one, each once`.

**The timing resource** (`src/deploy.ts`, `hostSpec`). `exclusive.timing` has one unit per timing CPU.

**The executor** (`src/hostd.ts`).
- `timingLocks(cpus, dir)` names the locks. The first CPU's is `.timing.lock`, so trees' older scripts keep working;
  any other's is `.timing.CPU.lock`.
- `watchLock` reports the host measuring while any lock is held.
- A timed host's jobs get `CTK_UU_TIMING_CPUS` in their job file's env.
- The constructor option `timingLock` became `timingLocks`.

**`tools/uu/timed.sh`.** It reads `CTK_UU_TIMING_CPUS` (default `15`), and each CPU's L3 group from
`/sys/devices/system/cpu/cpuN/cache/index3/shared_cpu_list`.
- The throughput set is the online CPUs outside every timing group.
- It takes the first free lock with `flock -n`; with none free, it waits for the first CPU's.
- The idle check and the interference report cover its own group less its CPU, and the state file names the CPU,
  its group and the throughput set.
- The clock probe is now built to a name of its own first, since two runs may build it at once.
- `bash -n` passes. It is not run on the laptop: its re-pin loop would move every process of the laptop's user. It
  is checked on uu after the deployment.

**`tools/uu/setup.sh`.** The env file pins to `0-7,16-23` and exports `CTK_UU_TIMING_CPUS="15 11"`.

**`.gate.d`.**
- uu has `cores` 8, `timing: { cpus: [15, 11] }` and `quietCores: 8`.
- The timed family's `timeout` is 60 (it was 20).
- `npm run gate -- config` loads.

**Tests.** `test/timing.test.ts`, 4 tests:
- `hostSpec` gives 2 units, and the loader refuses `timing: true`, empty lists, duplicates and strings;
- the lock names;
- the executor with two lock files sees a real `flock` on the second one and its release;
- the scheduler runs two timed jobs at once, makes a third wait (`timing on uu is held by j…, j…`), keeps memory-heavy
  work waiting while either measures, and lets the third start when one ends.

**Docs.**
- `tools/uu/README.md`: the reserved groups, the budgets, the timed-run steps, the transition;
- the user guide §7.5, ordering table and introduction;
- `scheduler.md`, `db.md`, `config-api.md` (`timing`, and the example) and the gate README's host table.

**Meanwhile.**
- At 01:38 UTC, with the gate idle, the server was restarted on CTK-041's code (gate code `cd2e0a858c86`).
- The job database migrated to schema 3, and the server loaded the measured use of 41 families.
- CTK-038's timing run r1693 had been cancelled by its agent after waiting 43.9 minutes.

**The full suite.** 252 tests: 251 pass. `same-plans.test.ts` failed on `bench/timed` (`timeoutMin: 60` against 20, and
the timed demand's `timeoutMs: 3600000`). The test now lists this as difference 5, and passes.
