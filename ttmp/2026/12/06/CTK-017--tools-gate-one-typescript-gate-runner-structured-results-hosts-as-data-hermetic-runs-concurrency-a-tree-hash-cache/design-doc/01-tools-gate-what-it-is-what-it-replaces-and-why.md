---
Title: 'tools/gate: what it is, what it replaces, and why'
Ticket: CTK-017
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
Summary: "One TypeScript gate runner for compiler-toolkit: structured result records where a missing result fails, one gate definition for laptop, uu and bling, hermetic runs, concurrency within host budgets, and a tree-hash cache. It replaces tools/uu/gates.sh, gates.expected and the per-ticket suite scripts."
LastUpdated: 2026-12-06T19:49:36.358263434-05:00
WhatFor: ""
WhenToUse: ""
---

# tools/gate: what it is, what it replaces, and why

## 1. Summary

`tools/gate` is the repository's one way to answer "does this tree pass?": `npm run gate -- [tier]` from any worktree.

- **Hosts:** it runs the declared suites on the declared hosts: the laptop, uu.local (x86-64) and bling (AArch64).
- **Records:** every runner writes a structured result record. The gate compares records with the expectations and
  fails on anything missing, crashed or below its count.
- **Output:** it prints one summary, writes one JSON record of the run, and can render a Markdown block for a diary or
  PR description.
- **Replaces:** `tools/uu/gates.sh`, `tools/uu/gates.expected`, `tools/uu/sync.sh`, and the per-ticket suite scripts
  (CTK-012's `05-suite.sh`, CTK-015's `06-a64-suite.sh`). Those are deleted, not wrapped.
- **Stays:** `tools/uu/timed.sh`, `setup.sh` and `calib.c`, and `tools/bench`. Timing and campaigns are other jobs.

**The user's priority** (2026-12-07): "I overall care about progress on performance and coverage (i.e., being able to
build increasingly complex codebases)". The gate serves that:
- it makes a full check fast and trustworthy, so agents spend their time on compilers;
- it records coverage (which real-world codebases build and pass, and how many tests) as data, so progress is visible.

## 2. Why: what went wrong on 2026-12-06

Seven PRs (#10–#14 and their fixes) were gated by hand-run scripts across three machines. The evidence:

- **A false green.**
  - `gates.sh` ignored the spec runners' exit status, and its final check skipped expected keys that had no result
    line, so five dead runners printed "all gates passed" (PR #13 review, fixed in b7f501e).
  - The same day, a fresh uu copy without `node_modules` made every runner die with `ERR_MODULE_NOT_FOUND`. Only the
    fix caught it.
  - **Root cause:** results scraped from text with awk, and absence treated as "not measured".
- **Drift.** Gating went through four layers of scripts, each of which stopped working when the tree moved:
  - CTK-006's `27-pr5-review-gates-uu.sh` (run from another worktree) wrapped CTK-011's `18-uu-gates.sh` with a sed
    patch for corpus paths;
  - CTK-012's `05-suite.sh` broke the moment CTK-016 changed where spec data and the bench runner live;
  - phase 1 of CTK-015 had to write a replacement into its own ticket.
- **Copies that aren't hermetic:** stale `node_modules` on bling, a missing `npm ci` on uu, and collisions on copy
  names.
- **Shell fragility:**
  - ssh re-quoting;
  - `| tail` hiding exit codes;
  - `PIPESTATUS` lost in subshells;
  - zsh not splitting variables;
  - `pgrep -f` loops that match themselves.
- **"What to run" was decided by hand each time.** The coordinator's reasoning was right, but nothing recorded it:
  - an AArch64-only fix: the bling suite only;
  - a tools-only fix: the spec stage;
  - docs-only merges: nothing;
  - #11 merged at a tree identical to the gated one.
- **Time.** A full uu run is about 13 minutes, with its stages one after another (phase 1's measurement):
  - npm test 3 min 46 s, of which apps/c with `TK_CHECKS=1` is about 116 s;
  - spec 26 s;
  - corpora 7 min 22 s;
  - bench 1 min 34 s.
  - bling's AArch64 suite comes on top, run separately.
  - Several agents gating at once on uu had no queue.

**What a gate cannot fix.** Every PR passed its gates, and the automated reviewer still found 7 real bugs: the
vectorizer's wrong code, three in the C library, the AArch64 array entry, and two in the gate tooling itself. Better
tests (differential, fuzz, coverage of real codebases) are the answer there. The gate's job is to run them reliably,
quickly, and without false greens.

## 3. Concepts

| Concept | What it is |
|---|---|
| **suite** | one runnable check: a command (argv array, cwd, env), the host kinds it needs (arch, tools), its cost (jobs, expected minutes), the workspaces it depends on, and the parser that turns its output into records |
| **record** | `{ suite, key, host, passed, failed, skipped, exit, ms, log }`, one per measured thing (e.g. `spec/native/v2`) |
| **expectation** | per key: a minimum `passed` and `failed: 0`, or a custom predicate. Today's `gates.expected` becomes data in the gate definition |
| **host** | where suites run: `laptop` (local, `-j4`, no timing), `uu` (ssh, x86-64, 12 jobs, reserved CPUs excluded, `~/ctk-uu/`), `bling` (ssh, aarch64, 4 cores, `~/ctk-arm64/`). Declared as data |
| **tier** | which suites run: `quick` (laptop: type-check and the tests of changed workspaces), `affected` (suites whose workspaces changed, on their hosts), `full` (everything on every host; what a PR needs) |
| **run** | one invocation: its tree hash, tier, hosts, the records, the verdict. Saved as JSON |

## 4. Decisions

1. **TypeScript, in this repository** (`tools/gate`, a workspace like `tools/bench`). The runners and result schemas
   are TypeScript, node is on every host, and CTK-016 just removed Go. If another repository needs it later, extract
   it then. Do not design for generality now.
2. **Records, not text.**
   - Each runner gains `--json FILE` or writes its records itself:
     - `apps/wasm/src/spec/main.ts`;
     - the corpus scripts;
     - `tools/bench/bench.ts check`;
     - the real-world harness.
   - **npm test** gets a custom `node:test` reporter, `--test-reporter`, that counts pass, fail and skip per file and
     per workspace, in both checks modes.
   - **Verdicts:**
     - a missing record fails;
     - a non-zero exit fails;
     - a count below expectation fails;
     - any failure fails.
   - Skips are reported, never silently treated as passes.
3. **The corpus scripts move into the repository.** c-testsuite and GCC torture still live in a ticket's scripts
   (`ttmp/2026/12/05/CTK-008--*/scripts/12-c-testsuite.ts` and `13-gcc-torture.ts`). A gate must not depend on ticket
   folders. Move them, with `git mv`, to where they belong (e.g. `apps/c/corpus/`) and leave the ticket copies as
   history.
4. **One definition for all hosts.**
   - `tools/gate/suites.ts` and `hosts.ts`: typed data.
   - The bling suite is the same suites on another host, not a script.
5. **Hermetic, observable runs.**
   - **The copy:** a per-run directory on the remote host (rsync of the worktree, excluding `node_modules` and outputs).
   - **Dependencies:** `npm ci` when the lockfile hash differs from the copy's marker; the spec data fetched by its
     pinned sha256.
   - **Remote commands:** the driver ships a JSON plan over **stdin** to `node tools/gate/agent.ts` on the host. No
     shell strings cross ssh.
   - **Processes:** every child is spawned in its own process group and killed by group. Exit codes are always checked.
6. **Concurrency within each host's budget.**
   - Suites declare their jobs.
   - The scheduler packs them up to the host's limit: uu 12, bling 4, the laptop 4.
   - Hosts run in parallel.
   - **Goal:** a full run in about 7 minutes wall time instead of 13 plus bling's.
   - **Across agents:** a lock or queue per host, so two agents' full runs don't overload uu (uu's timing lock already
     exists for timed runs).
7. **A cache by tree hash.** The key is:
   - the git tree of the worktree, untracked files included (e.g. `git add -A` into a temporary index, then
     `git write-tree`);
   - the suite's definition;
   - the host's toolchain (node, clang, gcc versions).

   A key that already passed is reported as cached, and `--no-cache` forces a run. This makes "this exact tree already
   passed" free; #11's merge was such a case.
8. **Affected selection is conservative.**
   - It uses the workspace dependency graph from the package.json files, and each suite's declared workspaces.
   - A change outside any workspace (tools/, root files) selects the full tier; `ttmp/` and `*.md` select nothing.
   - **Not used:** runtime tracing of loaded files. A wrong impact graph is a new source of false greens.
   - `full` always runs everything, and a PR is gated on `full`.
9. **Coverage as data.** The real-world ladder is a suite (`realworld`, opt-in in `full` until it is fast enough),
   with one record per project and engine, e.g. `realworld/sqlite/rv32emu 4/4`. The run JSON keeps every count, so a
   later report can show coverage over time.
10. **Output.**
    - A summary table on stdout.
    - `--json` for the run record.
    - `--md` for a Markdown block, to paste into a diary or PR.
    - The exit status is 0 only for a full pass.

**Not in scope (deliberately):**
- a fluent JS API or DSL;
- plan passes and live mutation of running jobs;
- "fragments";
- bisect;
- campaigns (Csmith and timing stay in their tools: CTK-011's fuzz scripts, `tools/bench`);
- the ESP32-P4 board (it has its own lease; a later host, maybe).

## 5. Migration and switch-over

**Build alongside.** The new tool is developed while the old one stays. CTK-015's phases 2 and 3 run in parallel and
use `tools/uu/gates.sh`. The switch happens only after their work merges.

**Before switching, prove the new gate is at least as strict:**
- on the same tree, it reports the same counts as `gates.sh` and bling's suite;
- injected faults fail it, each with a clear message:
  - a runner that dies;
  - missing spec data;
  - a missing `node_modules`;
  - a failing test;
  - a count below expectation;
  - a timeout;
  - a host that is unreachable.

**The switch, in the same branch** (one PR, after phases 2 and 3 merge):
- delete `tools/uu/gates.sh`, `gates.expected` and `sync.sh`;
- update `AGENTS.md` (the gates' "Where" line), `tools/uu/README.md` and the READMEs;
- give the ticket suite scripts a note that points to the gate.

## 6. The tool's own tests

- **Unit tests:** record comparison and verdicts, the scheduler's packing, cache keys, affected selection on synthetic
  workspace graphs.
- **Fault injection with fake runners:** each failure mode in §5 fails the gate. A run with a dead runner must never
  print a pass.
- **One end-to-end run** of the `quick` tier on the laptop in the test suite. `full` is too slow for `npm test`.
