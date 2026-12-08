---
Title: 'Diary: declared inputs, enforced'
Ticket: CTK-029
Status: active
Topics:
    - tooling
    - testing
    - ci
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T18:44:44.439249952-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: declared inputs, enforced

CTK-029 phase 6 (design doc §6.6, §7 phase 6): every gate suite declares what it reads; one function fingerprints
those inputs on a tree, for the gate and for gated's catalogue; each job can run in a work directory that holds only
its declared inputs, where a read outside them fails, naming the file. Branch `ctk-029/inputs`, worktree
`compiler-toolkit-wt/gated-d`, from `ctk-029/gated` 2a09639 (phases 1-3). Phases 4-5 are another agent's, on
`ctk-029/server`, in parallel.

> **Note (integration, 2026-12-07):** this diary was `log/03-diary-declared-inputs-enforced.md` on `ctk-029/inputs`;
> it is `log/04-…` since the merge with phases 4-5, whose diary is `log/03-…`. Its scripts were renumbered with it:
> `scripts/02-sim-test-files.ts` is `03-sim-test-files.ts`, `scripts/03-selection-before-after.ts` is
> `04-selection-before-after.ts` (phase 5's `02-quiet-calibration.sh` keeps 02). References below are updated.

## Step 1: Reading the design, the phase 2-3 diaries, CTK-017's set-aside branch and the code

I read design §4.3, §5 "As built", §6.6, §7 phase 6, §8 and §10; diaries 01 and 02 (phase 2's open issues: inputs finer
than a workspace, `integrate` evidence, the ticket folders CTK-003 and CTK-007 that code still names); CTK-017's
set-aside commit c7d6541 (`refs.ts`, `roots.ts`, their tests, the move of apps/query's README checker); and today's
`tools/gate` (`suites.ts`, `select.ts`, `gate.ts`, `agent.ts`, `cache.ts`, `types.ts`) and `tools/gated/src`
(`catalogue.ts`, `inputs.ts`, `plan.ts`, `policy.ts`, the scheduler's evidence). No code changed in this step.

### Prompt Context
**User prompt (verbatim):** "create a new docmgr ticket + design doc for the new gated." and "ok, do CTK-029"; earlier,
from CTK-017, as the coordinator quotes it: "fewer heuristics: keep only declared facts, and make declarations
checked"; and, relayed by the coordinator: "we just need one PR for all of CTK-029 once it's all done".
**Assistant interpretation:** CTK-029 phase 6 on its own branch: ticket folders inert by a checked rule, root files by
precise rules, declared inputs per suite (finer than a workspace where cheap and true, root files, third-party data by
pin, toolchains), one fingerprint function for the gate and gated, enforcement by sparse work directories with a loud
"read outside its inputs", the evidence-reuse switch made ready (audit 5% at `pr`, 7-day expiry, `keyBy: 'inputs'`)
but not turned on, and `affected` selection following the declarations. No PR, no push, no full gate.
**Inferred user intent:** evidence that is safe to reuse across trees, because what a check reads is a declared fact
that a run checks, not a guess.
**Commit (code):** none in this step.

### What I did
- `npm install` in the worktree; baseline: tools/gate `tests 33, pass 33, fail 0`; tools/gated `tests 84, pass 84,
  fail 0`.
- `git grep -n -E 'ttmp/' -- . ':!ttmp'` outside Markdown: the readers today are
  - apps/query/test/readme.test.ts: runs CTK-003's `scripts/03-readme-blocks.mjs` (a real read);
  - CTK-007: `apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r{4,5}.json` (provenance fields in result data),
    `packages/rv32/test/fixtures/cycles.json` ("about": provenance), `packages/rv32/src/cycles/p4-v1.ts` and
    `packages/backend/src/{abi,rv32/abi}.ts` (comments): none reads the folder;
  - `apps/gb/runtime/gb_apu.c` (GBRV-005, a comment);
  - `tools/bench/uu.sh`: `--exclude 'ttmp/**/sources'`, an rsync exclude: it names ttmp/ to leave it out, not to read it.
- Checked the tools: `strace` is on the laptop (6.8), uu (5.16) and bling (6.8); `ptrace_scope` is 1 on all three
  (a process may trace its own children), so an enforced job can be traced without sudo.
- Where data is pinned: `apps/c/libc/fetch.ts` (wasi-libc, libc-test, compiler-rt: sha256 each),
  `apps/wasm/src/spec/data.ts` (the spec archive), `apps/c/realworld/*/manifest.json` (archives' sha256; the
  extraction's name carries the patches' hash). Not pinned: the c-testsuite and gcc-torture checkouts, gb-roms.

### Why
- c7d6541 sits on an older main (merge base 7d4fd49): `select.ts` and `gate.ts` changed since (native-only engines,
  `--engines`), and `plan.ts`/`prs.ts` use `ticketReaders`, which it removes. A cherry-pick would conflict in the
  files it most needs to change, so I bring it in by hand: refs.ts, roots.ts and their tests as they are, apps/query's
  move by checkout of its three files, select.ts/gate.ts adapted.

### What worked
- N/A (reading).

### What didn't work
- N/A.

### What I learned
- The scheduler's DEFAULT policy already says `keyBy: 'inputs'` (the simulation's scenarios rely on it); `Local`
  takes `policy?: Partial<Policy>` and falls back to DEFAULT. So "keyed by tree until phase 6" is not yet anywhere in
  code: the server branch would get cross-tree reuse by default. The switch has to be a named policy.
- node_modules here holds 7 entries, the workspaces as relative links (`node_modules/@go-go-golems/ctk-mid ->
  ../../packages/mid`), no nested node_modules in any workspace (lockfile: 81 entries, none under a workspace). A
  sparse tree can therefore get a node_modules of its own: links to the full one's third-party packages, and the
  workspace links as they are, which dangle when the workspace is not declared.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- N/A.

### What should be done in the future
- See the next steps.

### Code review instructions
- N/A.

### Technical details
- `git merge-base c7d6541 HEAD` → 7d4fd49 ("CTK-017: a run in place keeps its temporary files outside the tree").

## Step 2: Ticket folders inert, root files precise, declared inputs per suite, selection that follows them

I brought c7d6541's first part in by hand and built the declarations on it. `refs.ts`, `roots.ts`, their tests and
apps/query's move came by `git checkout c7d6541 -- …` (the files are new or unchanged since); `select.ts`, `gate.ts`
and gated's planner were adapted by hand. Then `tools/gate/inputs.ts`: each suite's declared inputs resolved, and one
fingerprint function; `suites.ts` declares them; `select.ts` and gated's planner match changed files against them.
Committed as 0f3b46f.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** items 1-4 and 7 of the brief: refs.ts, roots.ts, declarations, the fingerprint,
selection by declared inputs.
**Inferred user intent:** see Step 1.
**Commit (code):** 0f3b46f — "CTK-029 phase 6: declared inputs per suite; ticket folders inert, root files precise;
selection follows the declarations"

### What I did
- `refs.ts`: c7d6541's rule, plus `NAMES` (a line that names ttmp/ without reading it, with why; a stale entry fails)
  for `tools/bench/uu.sh`'s rsync exclude, and tools/gated exempt beside tools/gate (both handle ttmp/ paths as data).
  CTK-003: apps/query's README checker is `apps/query/scripts/readme-blocks.mjs` (c7d6541's move). CTK-007: its
  folder is only named in data (bench results' and a fixture's provenance fields) and comments, which the rule leaves
  alone: settled as data, nothing moved. The repository-wide check is the suite `check/ticket-references`, not a
  unit test of tools/gate (it reads every workspace).
- `roots.ts`: as c7d6541, plus `rootReach(…, head)` reading a commit's side (a commit has no untracked files, so a
  .gitignore there reaches nothing).
- `inputs.ts` (new): `resolve(suite, workspaces)` → globs from the root: `ROOTS` (package.json, package-lock.json),
  each dependency by `LIB` (default: the workspace without `test/`, `tests/`, `docs/`, Markdown; apps/c also without
  `corpus/`, apps/wasm without `bench/results/` and `p4/`), the suite's own workspaces (`inputs.own`, default all),
  `inputs.paths`; data names; tools. `reads()`, `filesOf()`, `dataPins()`, `fingerprint()`.
- `suites.ts`: `inputs` on every suite that reads less or more than its workspace (spec: apps/wasm `package.json`,
  `src/**`; corpora and libc-test: ctk-c's core and `corpus/**`; a real-world suite: the core, `corpus/**`,
  `realworld/*.ts`, its own project directory; typecheck: no Markdown; tools/gate and gated: the manifests, the data
  pins' files, the workspaces' package.json; tools/gate also gated's `src/` (tsc follows gate.ts's import of the
  planner)); tools per suite.
- `select.ts`: `Affected` now carries the effective changed files (ttmp/ out, a root file's workspace entries as
  `<ws>/package.json`), `reach(a, suite)` / `reachOf(a, resolved)`: reached when it reads a changed file, own when
  that file is in its own workspace; `changeAgainst(repo, {base, head?, changed?})` for the gate and the planner.
- gated: families carry `inputs` (resolved), `fingerprinter(repo, tree, toolchains)` uses the shared function per
  family and architecture (no toolchain: `?`), `plan --toolchains FILE`; the PR fixture records each case's root reach
  (`scripts/01-pr-changes.ts` rerun).

### Why
- Tests and documents of a dependency are not what its dependents import; a real-world project's directory is its own
  suites'. These are declarations; an enforced run (Step 3) checks them.

### What worked
- `npm run -s gate -- affected --base 2a09639 --dry-run` on this work: `changed: 23 files; workspaces apps/query,
  tools/gate, tools/gated; documents of apps/query` → 4 suites (test/apps/query, test/tools/gate, test/tools/gated,
  check/ticket-references); the diary and the CTK-003 script select nothing.
- `npm run -s gate -- plan pr --base 2a09639`: 0.4 s with fingerprints of every family.

### What didn't work
- `tools/gate`'s `npm test` failed at its type-check after select.ts changed:
  `../gated/src/plan.ts(22,57): error TS2305: Module '"../../gate/select.ts"' has no exported member 'ticketReaders'.`
  — tools/gate's tsc follows gate.ts's dynamic `import('../gated/src/plan.ts')` into tools/gated. That is an input of
  tools/gate's type-check and tests, now declared.
- Two scenarios failed on the new suite: `small-change-pr` ("bo's pull request runs the 6 test files" — it also runs
  check/ticket-references, which reads every workspace) and `same-work-twice` (cy's edit of tools/gate also changes
  that check's inputs). The expectations now count what reads the edited workspace.

### What I learned
- The phase 2 fixture's #27 parts changed only `apps/wasm/test/*` in apps/wasm: with declared inputs the spec runner
  does not read them, so `spec/native-checked` leaves rv32-remat's and vectorize's checkpoints. zstd's manifest
  change (#27, inline-a64) now reaches the gate's and gated's tests (they read the manifests): true, and new.
- #21's lockfile change adds esbuild: roots.ts says `package-lock.json: node_modules/@esbuild/aix-ppc64 changed (not
  a workspace's own entry or link)`: everything, rightly.

### What was tricky to build
- Keeping one notion of "reached": the gate's quick tier, `affected`, and the planner's `own`/`reached` all go through
  `reachOf`, so a workspace's Markdown reaching its own tests is no longer a rule of its own: a test suite declares its
  whole workspace (documents included), dependents' `LIB` and type-checks leave Markdown out.

### What warrants a second pair of eyes
- `LIB`'s exclusions (`!corpus/**` for apps/c; `!bench/results/**`, `!p4/**` for apps/wasm): an enforced run of the
  dependents (bench, test/apps/workbench, test/tools/bench) is what checks them (Step 4).

### What should be done in the future
- N/A here; enforcement next.

### Code review instructions
- `tools/gate/inputs.ts`, then `select.ts` (`affected`, `reach`, `changeAgainst`), `suites.ts`'s `inputs`;
  `tools/gate/test/select.test.ts`'s first two tests.

### Technical details
- tools/gate `tests 38, pass 38`; tools/gated `tests 84, pass 84` at 0f3b46f.

## Step 3: Enforcement: each job in a copy of its declared inputs, traced

`--enforce` (an optional `Plan.enforce`, so agent.ts's plan stays compatible for the server branch) makes the agent run
each job in a sparse copy of the tree that holds only the suite's declared inputs, with a node_modules of its own, under
`strace -ff -Z -y -e trace=%file`. After the job, every failed call on a path that is a file or directory of the whole
tree, and not declared, is a read outside its inputs: the job fails, naming it. Committed as 98e7bf5.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** item 5 of the brief: the work directory, the loud failure, the check in the gate's tests.
**Inferred user intent:** see Step 1.
**Commit (code):** 98e7bf5 — "CTK-029 phase 6: enforced runs (--enforce): each job in a copy of its declared inputs, a
read outside them fails by name"

### What I did
- `tools/gate/enforce.ts`: `treeList` (git's list in place, a walk in a copy), `sparseTree` and its link farm
  (packages linked by real path; workspace links copied relative, so they dangle when the workspace is not declared),
  `traceArgv`, `missedPaths`, `outsideReads` (a workspace link's miss is named as the workspace's file).
- `agent.ts`: enforced jobs under `<run>/enforce/<suite>` (a copy) or `<host root>/enforce/<run>/<suite>` (in place:
  outside the worktree, or node's resolution would climb into the real node_modules); `CTK_THIRD_PARTY` set for them;
  an enforced pass cached under its own key; `toolchain()` gains `make` and `wasi-sdk`.
- `verdict.ts`: a job with `outside` fails: `<suite> on <host>: read outside its inputs: <files> (declare them in
  suites.ts, inputs; README.md "Declared inputs")`.
- `gate.ts`: `--enforce`; each job's `inputs` fingerprint (its host's toolchain from the agent's hello).
- `test/enforce.test.ts`: globs, declarations, strace lines, and a real enforced run of four node one-liners in a
  small git repository: a declared read passes; `readFileSync('w/other.txt')` fails naming it; `existsSync` of it
  (the job copes, exits 0) fails naming it; a suite marked `unenforced` passes in the whole tree.

### Why
- strace with `-Z` logs failed calls only, so a long job's trace stays small; `--seccomp-bpf` stops the tracee only
  on file calls. A miss is checked against the whole tree's file list, so node's module probing (paths that are no
  tree file) is not a finding.

### What worked
- Enforced on the laptop after the fixes below: `npm run -s gate -- full --hosts laptop --enforce --no-cache --suites
  test/tools/gate,test/tools/gated` → `gate full: PASS: 2 jobs on laptop, 2 records, 123 passed, 3 skipped; 25 s`.

### What didn't work
- The first enforced test run found nothing: strace 6.8 prints `openat(AT_FDCWD</tmp>, "w/other.txt", …)` with
  `-y`, and my pattern expected `AT_FDCWD, `. The pattern takes both now (strace 5.16 on uu prints the plain form).
- The first enforced run of the cheap suites (`--suites test/apps/query,test/tools/gate,test/tools/gated,
  check/ticket-references,…`) failed, as it should have:
  - `test/tools/gate on laptop: read outside its inputs: apps/c/package.json, apps/c/realworld/chibicc/ilp32.patch,
    apps/wasm/package.json, packages, tools/bench` and
  - `test/tools/gated on laptop: read outside its inputs: apps/c/realworld/chibicc/ilp32.patch`.
  The gate reads every workspace's package.json (readWorkspaces) and the patches a manifest names (`ours:ilp32.patch`,
  not under `patches/`): declared (`WORKSPACE_PACKAGES`, `apps/c/realworld/*/**/*.patch`).
- The second: `test/tools/gate on laptop: read outside its inputs: apps/typed/tsconfig.json` — the gate's end-to-end
  test runs apps/typed's real tests (and, in the quick tier, check/ticket-references over every workspace). Narrowed
  to `only: ['test/apps/typed']`, and apps/typed plus the toolkit's package declared for the gate's tests.
- And `Error: the item lister of test/packages/toolkit listed no items` in gated's tests: the simulation's model
  listed every workspace's test files from the repository. That is a directory listing, which the trace cannot see
  (the directory exists in the sparse copy, holding fewer entries); the run failed only because the list was empty.
  The model now reads a snapshot, `tools/gated/sim/test-files.json` (112 test files in 15 workspaces), written by
  `scripts/03-sim-test-files.ts`.

### What I learned
- The nested case: tools/gate's own enforced-run test skips inside an enforced gate (strace does not trace under
  strace), so the gate's tests count 41 there and 42 otherwise; the expectation is 41.

### What was tricky to build
- Module resolution: a sparse tree inside the worktree (the laptop's run directory is under tools/gate/out) would
  let node climb to the worktree's node_modules for a missing package and read the real tree. Sparse trees live under
  the host's root instead.

### What warrants a second pair of eyes
- The trace sees failed opens, stats, accesses and execs; a directory listing that returns fewer entries is invisible
  to it (the gated model case above). A suite that enumerates a directory it declares only part of can pass with less.

### What should be done in the future
- Decide whether `--enforce` becomes the default of remote runs (Step 4 measures what it costs).

### Code review instructions
- `tools/gate/enforce.ts`, the enforced block of `agent.ts`'s `runOne`, `verdict.ts`'s first new lines;
  `tools/gate/test/enforce.test.ts`.

### Technical details
- strace argv: `strace -ff -qq --seccomp-bpf -Z -y -s 4096 -e trace=%file -o <dir>/t <job argv>`.

## Step 4: The switch for evidence reuse, ready and off; npm's workspace list as an input

Reuse across trees is safe only with enforced inputs, and while it is new it is audited. gated's scheduler now keeps
who proved an item, when and on which tree; it drops evidence older than seven days; it keys a fingerprint that ends in
`?` by tree whatever the policy; and under an audit policy a `pr` re-runs a random 5% of what it would take from
another tree's evidence. Two policies say which is which: `SERVING` (by tree, what the server runs now, Local's
default) and `REUSE` (by inputs, with the audit). Nothing is switched on. Committed as 05fd47a.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** item 6 of the brief (the switch: audit, expiry, `keyBy: 'inputs'`, two scenarios) and
item 7 (before/after counts).
**Inferred user intent:** see Step 1.
**Commit (code):** 05fd47a — "CTK-029 phase 6: the switch for evidence reuse, ready and off (audit, expiry,
SERVING/REUSE); npm's workspace list as an input"

### What I did
- `tools/gated/src/policy.ts`: `AUDIT = { share: 0.05, events: ['pr'] }`, DEFAULT with audit share 0 and
  `evidenceMaxAgeMs` 7 days, `SERVING` (keyBy tree), `REUSE` (keyBy inputs, AUDIT). `src/local.ts` defaults to SERVING.
- `src/scheduler.ts`: `Proof {job, at, tree}` per item; expiry; the audit sample (request-wide, at least one, required
  items from another tree's evidence; `Scheduler.random` can be seeded); a re-run that does not pass fails the request
  with `audit: <job> proved it on <tree>, with the same inputs; here it is <outcome>`, counts in
  `stats.disagreements`, shows in `RequestView.audit`, and drops that work's evidence.
- Scenarios in `sim/scenarios/inputs.ts`, a new group "Evidence that is safe to reuse":
  - `audit`: a planted failure (every torture program fails on bo's tree, fingerprint unchanged). Under REUSE the
    first `pr` re-runs 259 of the 5179 items it would take from main's evidence; 85 torture programs among them fail,
    the request fails, the evidence is dropped, the next request runs all 1518 programs. Under DEFAULT (keyBy inputs,
    the prototype's, with no audit) the same request passes: a false green.
  - `undeclared-input`: apps/query's tests read apps/typed undeclared; cy breaks it. Whole tree under REUSE: both prs
    pass, cy's with apps/query's 6 test files from main's evidence; the audit re-ran 259 items, none of those (a 5%
    sample catches 6 bad items among 5180 about 26% of the time). Enforced: main's pr already fails, nothing is evidence.
- Scheduler tests: SERVING vs REUSE vs `?`; the 7-day expiry boundary; the audit (5 of 103, a pass, then a
  disagreement that fails and drops evidence; same tree, checkpoint and recommended items are not audited).
- npm: every npm-run suite read all workspaces' package.json. First declared as paths (WORKSPACE_PACKAGES), which made
  #24 (it edits `packages/mid/package.json`) select every typecheck and every test. Replaced by `inputs.npm`: the files
  are in the job's copy, but the fingerprint takes the workspace list (`dir=name`), and `roots.ts` rule 4
  (`workspaceListReach`) says whether a change altered it. #24's expectations went back to what they were.
- libc-test and the real-world suites declared `apps/c/corpus/**`; neither imports it: dropped.
- `scripts/04-selection-before-after.ts`: `select` of 2a09639 (git archive into a temp dir) against now.

### Why
- `?` fingerprints by tree: unpinned data (c-testsuite, torture checkouts, gb-roms) or an unknown toolchain must not
  make two trees look the same.
- The audit is request-wide so a small request still checks at least one item.

### What worked
- `npm test` in tools/gated: `tests 89, pass 89`; tools/gate: `tests 43, pass 43`.
- Enforced on the laptop: `npm run -s gate -- full --hosts laptop --enforce --no-cache --suites
  test/apps/query,test/tools/gate,test/tools/gated,test/packages/mid` → `gate full: PASS: 4 jobs on laptop, 6
  records, 291 passed, 3 skipped; 44 s`.

### What didn't work
- First seed of `undeclared-input` (3): the audit happened to pick one of apps/query's test files, so "the audit
  misses it" did not hold — `FAIL in the whole tree: main's pull request passes, and cy's passes too …`. Seeds 1, 4,
  5, 7 miss; the scenario uses 7 and states the chance (26%) instead of pretending the audit cannot catch it.
- `node sim/run.ts --only audit,undeclared-input` → `Error: no scenario audit,undeclared-input (--list)`: the runner
  takes names as plain arguments.
- The synthetic suite `test/apps/typed` in select.test.ts collided with a real suite name's memo (`inputsOf` is
  memoized by name): renamed `npm/apps/typed`.

### What I learned
- npm reading package.json files is a fact about the files' presence and a few fields, not their contents; declaring
  it as file inputs was correct but too coarse.

### What was tricky to build
- Telling the audit's sample size in the scenario: `foreign` is every item of the pr minus what the change reaches,
  plus the audited ones (they are counted as run).

### What warrants a second pair of eyes
- `audit` under DEFAULT: DEFAULT's keyBy is `inputs` (the prototype's), so "without the audit" is DEFAULT (reuse, no
  audit), not SERVING. The README and the scenario say "without the audit", which is what DEFAULT is.

### What should be done in the future
- N/A

### Code review instructions
- `tools/gated/src/scheduler.ts` (`submit`'s audit block, `deliver`'s disagreement, `keyOf`), `src/policy.ts`,
  `sim/scenarios/inputs.ts`, `test/scheduler.test.ts`'s three new tests; `tools/gate/roots.ts` rule 4 and
  `inputs.ts` `npm`.

### Technical details
- Before/after (`node ttmp/2026/12/07/CTK-029--*/scripts/04-selection-before-after.ts`), suites / runs / core-minutes
  of `affected`:

| pull request | files | before (2a09639) | now |
|---|--:|--:|--:|
| #21 | 70 | 49 / 54 / 199 | 50 / 55 / 199 |
| #22 | 73 | 39 / 44 / 192 | 40 / 45 / 192 |
| #24 | 37 | 40 / 45 / 193 | 41 / 46 / 193 |
| #25 | 29 | 48 / 53 / 198 | 49 / 54 / 198 |
| #26 | 22 | 31 / 32 / 174 | 32 / 33 / 174 |
| #27 | 31 | 37 / 42 / 190 | 40 / 45 / 192 |

  The +1 everywhere is the new suite `check/ticket-references`; #27's +3 are tools/gate's and tools/gated's tests
  (it changed tools/gate/suites.ts, which they now read). These pull requests change shared compiler code, so
  precision does not shrink them; single-file changes do (see Step 5).

## Step 5: Heavy suites enforced one at a time; the docs

Before the one run over every suite, I ran the heavy suites enforced alone, on the laptop (one job at a time, at most
four cores) and two cheap ones on uu and bling to exercise the copy hosts. Two more undeclared reads turned up and are
declared now. The gate's and gated's READMEs and the design's §6.6 describe what was built. Committed as 6945442.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** item 5's check, narrowed (single suites first), and the documentation.
**Inferred user intent:** see Step 1.
**Commit (code):** 6945442 — "CTK-029 phase 6: declarations the enforced runs found (realworld/wasi,
apps/wasm/p4/host); docs"

### What I did
- `npm run -s gate -- full --hosts laptop --enforce --no-cache --suites <one suite>` for bench, realworld/doom/native,
  spec/native, test/apps/c; `--hosts uu,bling --suites test/apps/wasm,test/packages/mid`.
- Declared `apps/c/realworld/wasi/**` for every real-world suite, `apps/wasm/p4/host/**` for spec (LIB of apps/wasm
  now leaves out `p4/firmware/**` only).
- tools/gate/README.md section "Declared inputs"; tools/gated/README.md (policies, the switch, 26 scenarios); design
  §6.6 "As built" and a note under §10 question 4.

### Why
- One suite at a time keeps the laptop within four cores and makes each finding readable.

### What worked
- bench: `gate full: PASS: 1 jobs on laptop, 13 records, 169 passed, 0 skipped; 2 min 43 s`.
- realworld/doom/native (after the fix): `PASS: 1 jobs on laptop, 2 records, 17 passed, 0 skipped; 1 min 12 s`.
- spec/native (after the fix): `pass laptop spec/native v1 18830 (430 skipped), v2 52811 (1112 skipped) 1 min 45 s`.
- test/apps/c: `pass laptop test/apps/c checks-off 219, checks-on 219 7 min 50 s` (uu's unenforced figure is about
  3 minutes on its faster cores; the laptop's own figure was not measured, no timing was asked for).
- uu and bling copies: `PASS: 3 jobs on uu, bling, 6 records, 1146 passed, 4 skipped; 1 min 28 s`; the run record
  says `{"files":84,"traced":true}` for mid on uu, `{"files":320,"traced":true}` for apps/wasm on both, and the log's
  header `#gate enforced: 84 of the tree's 2112 files (its declared inputs), traced`. strace 5.16 on uu and 6.8 on
  bling both work with `--seccomp-bpf`.
- `npm test`: tools/gate `tests 43, pass 43`; tools/gated `tests 89, pass 89`.

### What didn't work
- `realworld/doom/native on laptop: read outside its inputs: apps/c/realworld/wasi/missing.c (declare them in
  suites.ts, inputs; README.md "Declared inputs")`, and with it `0 passed, expected at least 8; 8 failed`: the
  manifests of doom, lua and quickjs name `ours:../wasi/missing.c`, a directory shared by the projects.
- `spec/native on laptop: read outside its inputs: apps/wasm/p4/host/serial.ts` with `ERR_MODULE_NOT_FOUND`:
  `apps/wasm/src/spec/rv32board.ts` imports `../../p4/host/serial.ts` and `wasmrt.ts` (for `--rv32-board`).
- A background laptop run of twelve heavy suites at once was refused by the session's permission check; I ran them
  one at a time instead.

### What I learned
- Both findings are exactly the kind of dependency a workspace-level rule hides: a shared directory beside the
  per-project ones, and source importing from a firmware directory's host side.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `realworld/*.ts` (the harness) is declared whole for every project; the harness is shared, so that is right, but it
  means a harness change reaches every project.

### What should be done in the future
- N/A

### Code review instructions
- `tools/gate/suites.ts` (`realworld`, `spec`), `tools/gate/inputs.ts` LIB, the READMEs.

### Technical details
- Single changed files, `affected` before (2a09639) and now, suites / runs / core-minutes
  (`scripts/04-selection-before-after.ts`):

| one changed file | before | now |
|---|--:|--:|
| apps/c/test/realworld.test.ts | 31 / 32 / 174 | 2 / 2 / 12 |
| apps/c/realworld/zstd/manifest.json | 31 / 32 / 174 | 9 / 10 / 61 |
| apps/c/corpus/gcc-torture.ts | 31 / 32 / 174 | 4 / 4 / 24 |
| packages/mid/test/opt.test.ts | 37 / 42 / 190 | 2 / 2 / 1 |
| apps/wasm/test/remat.test.ts | 35 / 40 / 189 | 2 / 3 / 8 |
| apps/wasm/bench/results/…-r5.json | 35 / 40 / 189 | 2 / 3 / 8 |
| apps/c/README.md | 1 / 1 / 12 | 1 / 1 / 12 |
| tools/uu/timed.sh | 49 / 54 / 199 | 0 / 0 / 0 |
| .github/workflows/test.yml | 49 / 54 / 199 | 0 / 0 / 0 |
| README.md | 0 / 0 / 0 | 0 / 0 / 0 |

  Rerun after realworld/wasi and p4/host were declared: the same numbers. The zstd manifest reaches, in every tier:
  zstd's six real-world suites, apps/c's tests and typecheck (their own workspace), apps/workbench's and tools/bench's
  (they depend on apps/c, whose LIB includes realworld/), tools/gate's and tools/gated's tests (they read the
  manifests' pins), check/ticket-references and bench.

## Step 6: The full enforced run, stopped at the coordinator's request; what the PR's gate should show

I started the one enforced run over every suite (`npm run -s gate -- full --enforce --no-cache`, run
gated-d-20261208-003427-5e82, uu and bling). After about four minutes the coordinator asked me to stop it: it would be a
second full gate, and the PR's one full gate will run with `--enforce` on the merged tree instead. I stopped it, checked
that uu and bling hold nothing of it, and closed the phase.

### Prompt Context
**User prompt (verbatim):** see Step 1. Then, relayed by the coordinator: "Please stop the full enforced run (`gate
full --enforce --no-cache` over every suite, run gate-gated-d-20261208-003427-5e82) now, and clean up its processes on
uu and bling with the gate's own stop/reap, not a broad pkill. […] No more full or near-full runs."
**Assistant interpretation:** stop the run; leave the check over every suite to the PR's gate; say what was verified
one suite at a time, the invocation, and what may still need declaring.
**Inferred user intent:** don't overtest: one full gate per PR.
**Commit (code):** this step's commit — "CTK-029 phase 6: tasks, changelog, diary"

### What I did
- Stopped the driver (the background task). Its agents' input ended, so each stopped its jobs and removed its copy (the
  gate's own stop; README "How a run works" step 9). The driver printed `gate full: FAIL: 55 jobs on uu, bling, 17
  records, 72324 passed, 1542 skipped, 52 failing verdicts; 4 min 10 s`, the failures all `interrupted`.
- Checked both hosts: no process names the run (`ps -eo pid,args | grep "[g]ated-d-20261208-003427"`), no agent
  registration in `gate-agents/`, and the run directory holds only `logs/` and `records/` (44K on uu, 172K on bling),
  as every finished run does until the 3-day cleanup. Nothing to reap.
- Before the stop, bling had passed three suites enforced: `test/apps/wasm` (257), `spec/native` (v1 18830, v2
  52811), `bench` (13 × 13). uu's jobs had not started.
- tasks.md phase 6 ticked; changelog.

### Why
- See the prompt: the PR's gate with `--enforce` is the enforcement check over every suite.

### What worked
- The gate's own stop: closing the driver left nothing running.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Suites never run enforced (they run first in the PR's gate): gb/cpu-test, gb/pie-test, gb/image-check;
  corpus/c-testsuite/native, corpus/torture/native; libc-test/native (I dropped `apps/c/corpus/**` from it on an import
  grep); spec/native-checked, spec/rt-native (same declaration as spec/native); the real-world suites other than doom,
  and realworld-rt; test/apps/workbench.

### What should be done in the future
- The coordinator's PR gate: `npm run gate -- full --enforce` on the merged tree. A failure reading `<suite> on <host>:
  read outside its inputs: <files>` is a missing declaration: add the paths to that suite's `inputs` in suites.ts (or to
  `LIB` in inputs.ts when dependents read them) and rerun that suite alone.

### Code review instructions
- N/A

### Technical details
- Verified enforced one suite at a time (all PASS): laptop — test/tools/gate, test/tools/gated, test/packages/toolkit,
  mid, rv32, backend, workbench, test/apps/query, tensor, typed, gb, test/tools/bench, check/ticket-references, bench,
  realworld/doom/native, spec/native, test/apps/c; uu — test/packages/mid, test/apps/wasm; bling — test/apps/wasm (and
  spec/native, bench in the stopped run).
