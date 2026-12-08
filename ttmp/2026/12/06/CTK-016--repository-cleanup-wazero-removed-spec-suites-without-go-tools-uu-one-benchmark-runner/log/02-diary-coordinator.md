---
Title: 'Diary: coordinator'
Ticket: CTK-016
Status: active
Topics:
    - cleanup
    - benchmarks
    - infrastructure
    - webassembly
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T19:15:18.245635203-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: coordinator

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-06 - Entry Title

<!-- Log entry content -->

## 2026-12-06 - Entry Title

<!-- Previous log entry -->

## Step 1: PR #13 and its review: a gate that could pass on nothing, and combined results of different sizes

The cleanup agent's work (its diary is `01-diary-cleanup.md`) became PR #13 after these merges into the branch:
- my docs branch: the tightened AGENTS.md and the CTK-011 diary Step 12;
- main with PR #12, plus the CTK-012 diary Step 3.

`tools/uu/gates.sh` passed on that tree. The user asked me to merge #13 too. Before that, the automated review raised two
findings, both real, and I fixed them first. The P1 finding means the gate tool itself could report success while
measuring nothing.

### Prompt Context
**User prompt (verbatim):** "merge it too" (after "https://github.com/go-go-golems/compiler-toolkit/pull/12 <- address code review comment, then merge and continue")
**Assistant interpretation:** Merge PR #13 as well. Its review findings are fixed first, as for #12, since the P1 one
concerns the gates.
**Inferred user intent:** Land the cleanup so the shared IR work (CTK-015) builds on main.
**Commit (code):** the commit after this entry, "tools: PR #13 review fixes (…)"

### What I did
- **Gates on b66d229** (`tools/uu/sync.sh cleanup2 bash tools/uu/gates.sh`):
  - test 1243/0;
  - spec v1 18,830 and v2 52,811 on five engines;
  - c-testsuite 216/217/217; torture 1,455 ×3;
  - bench check 130/130;
  - "all gates passed".
- **Review 4819627844 (P1, `tools/uu/gates.sh:98`).** The script ignored a spec runner's exit status. Its final check
  then skipped any expected key without a result line (`|| continue`). So five spec runners that died without a
  summary gave "all gates passed". Fixed in two places:
  - each runner's `wait` status is checked, and a non-zero exit fails the gate;
  - every expected key of a stage that ran must have a result, or it fails with "KEY: no result". Keys of stages that
    were not requested are still skipped.
- **Review 4819627849 (P2, `tools/bench/results.ts:128`).** `combine` merged cells by workload, build and engine
  alone. Runs with another `n` (P4-model runs with another `--div`) were averaged into one median, and checksums that
  differed were dropped silently. It now throws when `n` or `unit` differ, or when both files have a checksum or
  expected value and they differ.
- **Tests:**
  - `tools/bench/test/bench.test.ts`: other `n` throws; another checksum throws; a missing checksum still combines.
  - gates.sh, checked with a stub `node` (it exits 1 and prints nothing) on PATH, running the spec stage:
    - the old script printed "all gates passed";
    - the new one fails each engine (`FAILED: spec interp (exit 1; …)` and so on), reports each of the 10 spec keys
      as "no result", and exits 1.

### Why
- A gate that passes when nothing ran is worse than no gate. The fix makes "no result" a failure for every stage that
  was asked for.

### What worked
- The checks above. `npx tsc --noEmit` in tools/bench is clean.

### What didn't work
- My first stub check printed `exit` with no number, because `${PIPESTATUS[0]}` sat inside a subshell after a pipe.
  Rerunning with the output redirected to a file gave `exit 1`.

### What I learned
- N/A.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- `stage_of` maps the keys of `gates.expected` to stages (test, spec/*, c-testsuite/*, torture/*). A new kind of key
  with no mapping counts as always requested, so a missing result for it fails. That is the safe default.

### What should be done in the future
- N/A.

### Code review instructions
- `tools/uu/gates.sh`: the spec stage's wait loop and the final check loop. `tools/bench/results.ts`: `combine`.

### Technical details
- The stub run: `PATH=$S/bin:$PATH HOME=$S CTK_THIRD_PARTY=$S bash tools/uu/gates.sh spec`, with `$S/bin/node` being
  `exit 1`.

## Step 2: #13 and #14 merged; phases 2 and 3 and CTK-017 started; the user's priorities recorded

PR #13 (this cleanup) is merged. CTK-015's phase 1 (`packages/mid`) became PR #14, which the user merged. Three agents
now work in parallel, each in its own worktree:
- CTK-015 phase 2 (the mid ops, then the structurizer);
- CTK-015 phase 3 (C → mid, replacing `codegen.ts` and the tree passes);
- CTK-017, a TypeScript gate runner (`tools/gate`) to replace `tools/uu/gates.sh` and the per-ticket suite scripts.

The user also set how progress is judged: performance and coverage, with fewer PRs.

### Prompt Context
**User prompt (verbatim):** "Mergedd #14. We don't necessarily need to make so many PRs, I overall care about
progress on performance and coverage (i.e., being able to build increasingly complex codebases). Create a new ticket to
make a coherent typescript tool like you suggest, then." and "yeah and then - or run one agent on it in parallel,
switching over only after those PRs merge."
**Assistant interpretation:**
- Open a ticket for the gate runner I had proposed: structured records, hosts as data, hermetic runs, concurrency, a
  tree-hash cache.
- Build it with one agent now, and switch the gates over only after CTK-015's phases 2 and 3 merge.
- Batch work into fewer PRs.
**Inferred user intent:** Spend effort on faster code and bigger programs, not on PR overhead or fragile gate scripts.
**Commit (code):** bb011aa — "CTK-017: ticket and design for tools/gate, …" (on ctk-017/gate)

### Evidence and commits
- **#14:** opened from ctk-015/mid c4bf28f, with the gates the phase 1 agent recorded (uu `mid1` all passed; bling
  suite passed). The user merged it at 618c13f.
- **Phase 2:** branch ctk-015/p2-structurizer, worktree `compiler-toolkit-wt/mid-p2`, gate name `mid2`. Its first
  commits are titled `mid 2a:`; phase 3 merges them.
- **Phase 3:** branch ctk-015/p3-c-to-mid, worktree `compiler-toolkit-wt/mid-p3`, gate name `mid3`. It deletes
  `codegen.ts` and the tree passes, with no `--mid` flag.
- **CTK-017:** ticket and design doc on ctk-017/gate (bb011aa), worktree `compiler-toolkit-wt/gate`, copy names
  `gate-*`. It leaves `tools/uu/gates.sh`, `gates.expected` and `sync.sh` alone until phases 2 and 3 merge.
- **Vault reports** are owed for the work since CTK-008 C3. Four report agents write them:
  - SIMD and the vectorizer (CTK-009, CTK-013, #10);
  - real-world C (CTK-011, #11);
  - AArch64 (CTK-012, #12);
  - the gaps and phase 1 (CTK-014, CTK-015, CTK-016, #13, #14).

  Their diaries go into each ticket's `log/` on this branch.

### Noteworthy decisions or failures
- **The gate runner's design** (CTK-017's design doc) rests on the evidence of 2026-12-06:
  - the false green fixed in Step 1;
  - four layers of drifting ticket scripts;
  - copies that weren't hermetic.

  It also says what a gate cannot fix: the automated reviewer found 7 real bugs in PRs whose gates had all passed.
  Those need better tests, not a better runner.
- **Left out of CTK-017:** a fluent DSL, runtime file tracing, campaigns and bisect.
- **TypeScript, not Go:** the runners are TypeScript, and CTK-016 removed Go.

### Remaining requirements and next action
- Watch the three agents. Merge phase 2 into phase 3 when the coordinator is asked to.
- One PR for phases 2 and 3 together (the user's "fewer PRs").
- After they merge, CTK-017 switches over.
- Run `tools/uu/setup.sh` on uu once no branch needs the old env.

## Step 3: PR #15 (tools/gate) opened; its review finding fixed: `--suites` could select nothing and pass

The gate agent finished the switch-over. On the user's go-ahead I pushed `ctk-017/gate` at 9a2c5cb and opened PR #15.
CI passed on Node 22 and 24. The automated review raised one P2 finding, and it was real: in the quick tier, a workspace's
type-check was dropped as redundant because its test suite was selected, and only then did `--suites` filter the test
suite out. `--suites typecheck/apps/typed` on an apps/typed change therefore ran nothing and passed. That is a false
green, the failure the gate exists to prevent. I fixed it myself (the gate agent was idle; a small change).

### Prompt Context
**User prompt (verbatim):** "ok, let me know ewhen the PR is open (1.)" and "do 2. as well"
**Assistant interpretation:**
- Open the gate's PR from its proven state.
- Fold the coordinator's docs branch into it.
- Address the review as for earlier PRs.
**Inferred user intent:** Land the gate before phases 2 and 3, so they can use it.
**Commit (code):** the commit after this entry, "tools/gate: --suites applies before redundant type-checks are dropped; …"

### Evidence and commits
- **The fix:**
  - `select()` applies `--suites` before computing which workspaces' tests make their type-checks redundant;
  - a `--suites` pattern that names no suite at all is refused ("no such suite") instead of becoming an empty run that passes;
  - gate.ts turns such usage errors into one line on stderr with exit status 2. Before, it printed an uncaught stack.
- **Checks:**
  - **the reviewer's example:** `node tools/gate/gate.ts quick --changed apps/typed/src/index.ts --suites typecheck/apps/typed --dry-run` now lists `laptop typecheck/apps/typed`. The real run: "gate quick: PASS: 1 jobs on laptop, 1 records, 1 passed", exit 0;
  - **a mistyped suite:** `--suites typecheck/apps/typd` gives "gate: --suites typecheck/apps/typd: no such suite", exit 2;
  - **an unknown host:** `--hosts mars` gives "gate: unknown host mars (laptop, uu, bling)", exit 2;
  - **tests:** `tools/gate` `npm test` 32 passed, 0 failed (select.test.ts gained the review's case and the typo case);
  - **type-check:** `tsc -p tools/gate --noEmit` reports no errors.

### Noteworthy decisions or failures
**A check I first misread.** My first check of the typo case printed "exit 0". That was `tail`'s status in a pipe, not
node's. Run without the pipe, it was 1, with a stack trace, which led to the one-line message.

### Remaining requirements and next action
- PR #15 waits for the user's merge.
- After it merges, phase 3 merges main, switches to `npm run gate`, and ports phase 2's round-trip suites into
  `tools/gate/suites.ts`.
- A vault report for PR #15 is being written.

## Step 4: #15 merged; phase 4a, CTK-018 (wasi-libc) and CTK-019 (Doom) started; CTK-020 designed

The user merged PR #15 (`tools/gate`, 6ebc821). Phase 4a (`ctk-015/p4a-passes`) merged main and ported phases 2 and
3's gate additions into `tools/gate/suites.ts`. Phase 3 finished (b4d5a61, diary only): its final gates passed on
37eb0e8, torture 1448 + 7 listed undefined behaviour on the interpreter, 1455 on native and rv32emu. Two tickets
started on the user's request ("ok, new docmgr ticket + design-doc + worktree + subagent for Option A. …", "and also
start doom in another"):
- CTK-018: the design is f398270, on `ctk-018/wasi-libc`.
- CTK-019: the ticket is b67018b, on `ctk-019/doom`. Its agent wrote its own design, 51745ba.

Both branches start from 37eb0e8. CTK-020 (the gate as a client of one scheduler on uu) is a design only, 3fc32b9 on
this branch: "Create design doc, but don't implement, we'll do that another day."

### Evidence and commits
- f398270, b67018b, 51745ba, 3fc32b9.
- Phase 3's report: c-testsuite 217/218/218, torture as above, CoreMark 5/5 and Embench 19/19 on every engine.

### Noteworthy decisions or failures
The user, on load: "do agents still run too many tests? like for doom, we shouldn't need all that much, right?"
Two agents were running the same 35-minute real-world ladder on nearly the same tree. Phase 3's round-trip ladder was
stopped; the Doom and libc agents' gates were narrowed. AGENTS.md gained "How much to run" (bbdf7d8) after "can you
make that part of agents.md? so we don't get stuck again". A push and PR of it was refused by the permission
classifier; the user then said "let them ride a long", so it goes out with the phases 2+3+4a PR.

### Remaining requirements and next action
Phase 4a's passes, then one PR for phases 2+3+4a carrying this branch's documents.

## Step 5: Native only by default: the gate's engines, and the real-world ladder in 3 minutes instead of 35

The user asked why the full gate's ladders took so long ("what are both 35-minute ladders? 35?? so we still have to
wait 40 minutes?"). Then they decided: "skip the rv32 emulator and interpreter unless explicitly requested", and
"native only by default". I made the change on `ctk-017/native-default` (512c33e, from phase 4a's 35a7b02) and ran
the native ladders on uu through the gate. They took 3 min 39 s. The run also found that phase 4a's new optimizer
breaks QuickJS natively.

### Prompt Context
**User prompt (verbatim):** "skip the rv32 emulator and interpreter unless explicitly requested." and, while I worked,
"native only by default"
**Assistant interpretation:** Every gate suite on the interpreter or the RV32 emulator runs only when asked for; the
harness and corpus scripts default to native; agents stop running those engines.
**Inferred user intent:** Gate runs measured in minutes; the slow engines kept for when they are needed.
**Commit (code):** 512c33e — "tools/gate, apps/c: native only by default; the interpreter and the RV32 emulator on
request"

### What I did
- **`Suite.engine`** on every spec, corpus and real-world suite.
- **`select.ts`:** `ON_REQUEST = ['interp', 'rv32emu']`. A suite on one of them runs only with `--engines`, or its
  exact name in `--suites`. A run logs how many it left out.
- **The ladders:** one suite per project and engine. The native one runs the reference build; the others pass
  `--no-reference`. The native ones are now in the affected and full tiers.
- **Defaults:** realworld.ts, c-testsuite.ts and gcc-torture.ts default to native.
- **Docs and tests:** the gate's README, apps/c's README and AGENTS.md (57d7bac, this branch). The tier test was
  rewritten.
- **Agents:** phase 4a, Doom and libc were told, and phase 4a stopped its run of the full ladders on all engines.

### Why
The interpreter's and the emulator's runs were 35 of a full gate's roughly 45 minutes. The native ladder's runs take
seconds per program.

### What worked
- **Tests:** tools/gate 32/32 in the worktree; apps/c type-checks.
- **Dry run of full:** 30 suites on uu and 5 on bling, with "native only: 37 suites on interp and rv32emu not run".
  With `--engines interp,rv32emu`: 67 on uu.
- **The run on uu** (gate-native-20261207-053444-dc71): 14 jobs, 3 min 39 s. Every native and reference count as
  expected except QuickJS.

### What didn't work
- **QuickJS native:** `realworld/quickjs/native` and `realworld-rt/quickjs/native` both "3 passed, expected at least
  8; 5 failed". `hello`, `test_language`, `test_builtin` and `test_std_wasi` end in "wasm trap: out of bounds memory
  access"; `test_bigint` in an assert with a wrong value. The reference build is 8/8; phase 3's ladder (2150868) had
  native 8/8.
- **The cause:** phase 4a's optimizer (ccfc3e7), whose ladder had not run. Reported to it, with the log path and a
  one-minute reproduction.
- **My first version of the test's slow-suite check** matched `test/packages/rv32` (a name ending in `rv32`). It now
  reads the suites' `engine`.

### What I learned
The engines were the ladder's whole cost: native build plus runs is under a minute per project.

### What was tricky to build
- **Exactly what asks for a slow engine.** A prefix such as `--suites corpus/torture` takes only the native suite. An
  exact name or `--engines` asks for the others.
- **`--with realworld`** still parses, so existing commands keep working.

### What warrants a second pair of eyes
- **What runs by default now:** undefined behaviour is no longer detected by default, nor is RV32 code run before the
  board. The README says when to ask for them.
- **Minute estimates:** the native ones are mine, from phase 3's results.

### What should be done in the future
- Set the native ladders' `minutes` from the gate's own run records.
- Phase 4a merges 512c33e and fixes QuickJS.

### Code review instructions
Start with `tools/gate/select.ts` (`ON_REQUEST`, `asked`), then the realworld section of `suites.ts`, then
`test/select.test.ts`. Validate with `npm test -w tools/gate`, and `node tools/gate/gate.ts full --dry-run`, with and
without `--engines interp,rv32emu`.

### Technical details
The run record is in `gate-native/tools/gate/out/runs/gate-native-20261207-053444-dc71.json`.

## Step 6: PR #16 (phases 2+3+4a) opened; the review's three findings fixed

Phase 4a finished at 0bf1a9f: kernels 1.181, main's 1.181 in the same run; real-world programs 1.526 against main's
1.922. The user said "yes" to opening one PR for phases 2+3+4a. I merged the docs branch (dde523f) and ticked CTK-015's
tasks (f82cfaf). The full gate passed on that head: 35 jobs, 5 min 16 s. Then I opened
https://github.com/go-go-golems/compiler-toolkit/pull/16. The automated reviewer (chatgpt-codex-connector) left three
P2 findings, which I fixed in 3a300aa with a test each. Each test failed before its fix.

### Prompt Context
**User prompt (verbatim):** "yes" (to "Should I open it now?"), then "Address code review omments
https://github.com/go-go-golems/compiler-toolkit/pull/16"
**Assistant interpretation:** Open PR #16. Later, fix the review's findings on its branch, gate the fixes, and push.
**Inferred user intent:** The phases' work on main, with the reviewer's correctness findings fixed first.
**Commit (code):** 3a300aa — "PR #16 review: GVN keys SIMD loads by shape and signedness; a negative shift count is
masked; the compiler reads no environment"

### What I did
- **gvn.ts:** a load's key is kind, address and offset, plus `attrKey(v, 'offset')`. That picks up the shape and
  signedness of SIMD loads. A scalar load's key is unchanged, so store forwarding still matches it.
- **simplify.ts:** in `(x + a) << k`, the constant moved outward is `a << (k & (bits - 1))`, where it used to be
  `a << (k % bits)`.
- **apps/c:**
  - `CompileOptions.optimizeSkip` and `optimizeFunctions` are new, and `optimizerBisection(env)` turns the two
    environment variables into them;
  - the CLI, realworld/build.ts and corpus/corpus.ts pass it on;
  - index.ts reads no environment any more.
- **Gate minimums:** packages/mid 41 → 43 and apps/c 173 → 174, for the new tests.

### Why
- **SIMD loads:** GVN merged a signed and an unsigned `v128.load_extend` of one address. Lane 0 of a 0xff byte read -1
  for both, where the unsigned one should give 255.
- **Shift count:** BigInt's `%` keeps the sign, so a negative count shifted the constant the other way. `(x + 1) << -1`
  gave 0 instead of -2147483648.
- **`process.env`:** compileProgram threw "process is not defined" without node, which broke the API index.ts's header
  promises.

### What worked
- **Before the fixes:** "f: call 0 actual: [ 0, 0 ], expected: [ 256, 0 ]" (gvn) and "actual: [ 0, '0n' ], expected: [
  -2147483648, '48n' ]" (simplify). After them, both pass.
- **Tests:** packages/mid 43/43 in both modes, and the no-process test passes.
- **Gate:** `gate affected --base f82cfaf`: PASS, 30 jobs on uu, bling, 78 records, 433654 passed, 5 min 12 s, tree
  cc6e3bcd1a52 (HEAD 3a300aa).

### What didn't work
N/A

### What I learned
GVN keys built from strings drop any attribute you leave out. The `attrKey` that pure values already used covers every
attribute but those named as irrelevant (facts, align, hint), and loads now use it too.

### What was tricky to build
Keeping the bisection variables usable from the real-world harness, which script 19 runs. The harness and the corpus
runner are node code, so they read the variables. The compiler only gets options.

### What warrants a second pair of eyes
Other places that key values by string, e.g. licm's invariant loads, if they build their own keys. I checked the shifts
by constant counts in simplify and sr: sr accepts counts 1–3 only.

### What should be done in the future
Reply on the review threads, if the user wants that (not done: replies on GitHub need their yes).

### Code review instructions
`git show 3a300aa`. Tests: `npm test -w packages/mid`; `node --conditions=ctk-source --stack-size=4000 --test
--test-name-pattern="without node" apps/c/test/compile.test.ts`.

### Technical details
The run record is `tools/gate/out/runs/mid-p4a-20261207-100902-f232.json`, in the mid-p4a worktree.

## Step 7: PR #17 opened; its CI lacked wasi-libc's sources

PR #17 (CTK-018 wasi-libc and CTK-019 Doom, branch `ctk-018/libc-doom`) was opened after the user's "yes". GitHub CI then
failed on both Node versions. All 107 failures were one error: "Error: no wasi-libc-wasi-sdk-34 in
/home/runner/work/compiler-toolkit/_third_party/wasi-libc-wasi-sdk-34: run `npm run libc:fetch -w apps/c`". The gate on uu
and bling passed because their third-party directories already held the extraction. The CI workflow fetched only the
spec data. It now also runs `npm run libc:fetch -w apps/c`, which downloads wasi-libc, libc-test and compiler-rt, each
pinned by its sha256.

### Evidence and commits
- **The failed run:** https://github.com/go-go-golems/compiler-toolkit/actions/runs/47813066245.
- **The error count:** `gh run view --log-failed`, grepped per error: 107 times "no wasi-libc-wasi-sdk-34", nothing else.
- **The fix:** the commit that adds the fetch step to `.github/workflows/test.yml`.

### Noteworthy decisions or failures
A host the gate doesn't cover, CI, missed data the gate's hosts had. The gate checks a suite's `data` before it runs,
but `npm test`'s own use of the library has no such declaration.

### Remaining requirements and next action
CI green on PR #17, then the user's merge.

## Step 8: PR #17 merged; PR #18 (phase 4b) opened; its review finding fixed

The user merged PR #17 through me ("nerge #17"). I merged the new main into `ctk-015/p4b-backend` (cb3e97d). Its four
conflicts were all both sides adding code: the attributes in sema.ts and tast.ts, a test each in frames.test.ts, and
the summed test minimums in suites.ts. The full gate passed on that merge: 38 jobs, 7 min 09 s. Then "open PR" became
https://github.com/go-go-golems/compiler-toolkit/pull/18, and its vault report is go-go-parc e8df38d. I corrected
the PR description where the report agent found it disagreeing with the records: binary_trees was ctk-c's number, not
our backend's; the programs' "before" was phase 4a's run, not a same-run base; the image size came from a build before
`memory.fill`. The automated review then found one P2, fixed in 9b89800.

### Evidence and commits
- **The finding:** deadSlots erased writes into unread slots even without memoryUB, where they can trap.
- **The test:**
  - it failed with `actual: [ 7 ], expected: 'trap: out of bounds memory access'`;
  - the test runtime's `fill` and `copyWithin` had clamped like typed arrays, so they now trap out of bounds as Wasm does;
  - packages/mid passes 55/55 in both modes.
- **Gate:** `gate affected --base cb3e97d: PASS: 33 jobs on uu, bling, 83 records, 433970 passed, 9316 skipped; 6 min 36
  s; tree 77baa34babfc (HEAD 9b89800)`.

### Noteworthy decisions or failures
- **What goes:** without memoryUB, a write goes only when it provably lands inside the slot: a store at a constant
  offset, or a fill of a constant length. A copy never goes, because its source may lie outside memory.
- **The test harness:** a runtime that is laxer than Wasm hides exactly this class of bug, so the test runtime now
  traps like Wasm.

### Remaining requirements and next action
- Push 9b89800 and this step.
- A reply on the review thread needs the user's yes.

## Step 9: PR #19 (CTK-021 and CTK-022 as one PR) opened; gb-riscv32 archived; the review's two findings fixed

The user answered "1. archive 2. one PR". I merged origin/main (0985c71, PR #18) and `ctk-021/backend-package` into
`ctk-022/gb-app`. The one conflict was the gate's workspace allow-list in `tools/gate/test/select.test.ts`, where each
side added an entry; I kept both. The full gate passed: `gate full: PASS: 43 jobs on uu, bling, 97 records, 434196
passed, 9316 skipped; 7 min 10 s; tree 64b245c00f30 (HEAD ce2e1ee)`. I opened
https://github.com/go-go-golems/compiler-toolkit/pull/19. Then, with the user's "yes" to closing it with a pointer, I
closed go-go-golems/gb-riscv32 PR #1, which had been imported with its history, and archived the repository. The user
then said "address code review issues"; both findings are fixed in 6bbb6cc.

### Evidence and commits
- **P2, ROM0 remapping.**
  - **The bug:** under MBC1 mode 1, a ROM of more than 32 banks maps bank `(hi<<5)&mask` at 0x0000-0x3FFF. The
    specializer folded bank 0's bytes there. I reproduced it with `residualOf` on a 1 MB synthetic ROM: `ld a,(0x0200)`
    in bank 33 gave `{"s":"set","name":"A","e":{"k":"const","w":8,"v":165}}`, bank 0's byte. After the fix it gives a
    load.
  - **The test:** `tests/compiler/rom0.test.ts` has 2 tests, and both fail without the fix.
  - **Our games are unchanged:** they are 64-512 KB, so their ROM0 can't be remapped. `npm run golden` gives
    synthetic 0 differ, sml 265, metroid2 521 and sml2 942 regions, 0 differ.
- **P1, the pinned-bytes gate.** `compile.test.ts` now checks discovery, one entry per block, and encoding. The pinned
  rows moved into `npm run golden`.
- **Tests:** apps/gb has 13 in each mode, and its gate minimum is 13.
- **Gate:** `gate affected: PASS: 5 jobs on uu, 6 records, 60 passed, 1 skipped; 2 min 22 s; tree be26250ad82d (HEAD
  6bbb6cc)`.
- **CI:** the `gb-firmware` job passed on its first GitHub run (3 min 35 s).

### Noteworthy decisions or failures
- `residualOf` is exported for the test.
- ROM0 code now reads its own ROM0 bank instead of bank 0. For banks ≤ 32 this changes nothing, because rom0_bank is
  always 0 there.

### Remaining requirements and next action
- Reply on the two review threads once the user says yes.
- The vault report agent for PR #19 is running.

## Step 10: PRs #20, #21 and #22; the instrumentation and profiling tickets; PR #21's review fixed

**PRs:**
- **PR #20** (CTK-025, the ctk-c README and the `apps/c/src` layout) opened and merged.
- **PR #21** (CTK-026, the workbench) opened at the user's "ok, open PR". The coordinator docs branch rides along in it.
- **PR #22** (CTK-023 and CTK-024 merged into `ctk-023-024/ladder`) opened. Its full gate failed only my own wrong minimum: apps/c 212, where uu skips one test, so 211. It was fixed in 3553905 and the suite re-run.

**Tickets:**
- **CTK-027** (pass instrumentation) from the user's "add a new ticket for instrumentation". Its design records that mid's passes are credited to "user".
- **CTK-028** (Doom's speed in the workbench, and runtime profiling: `-fprofile`, a name section, native symbols) from "doom feels a bit slow ... can ctk add profiling instrumentation?". It was extended with the user's "it should be useful for native backends as well if possible".

**The review:** the user then said "Address code review issues: https://github.com/go-go-golems/compiler-toolkit/pull/21". Three P2 findings, all fixed in 4db7041.

### Evidence and commits
- **The worker** transferred cached buffers. `test/worker.test.ts` failed before the fix with `DataCloneError: Cannot
  transfer object of unsupported type`, and passes after.
- **The editor** deferred both the file and the stale flag. The new smoke step "Run right after typing uses the edit"
  printed `FAIL` on the old code (rebuilt and run), and `ok` after.
- **The stale flag** was cleared by the compile's end. It is now `Revisions`, unit-tested in `test/revisions.test.ts`,
  with a smoke step: "an edit made during a compile leaves the result stale", ok.
- **Smoke** (served, `--skip sqlite,doom`): all passed. packages/workbench 10/10 and apps/workbench 16/16 in both
  modes; tools/gate 32/32.

### Noteworthy decisions or failures
- **Gate:** the fixes touch only the two workbench workspaces, so I ran their tests and the smoke test, not the gate.
- **The first old-code test run hung** instead of failing: the test's MessageChannel stayed open after the assertion.
  I stopped it, restored the fixed file, and the test now closes its ports in `finally`.

### Remaining requirements and next action
- Replies on the three review threads, after the user's yes.
- The vault reports for #21 and #22 are running.

## Step 11: #22 merged; main into #21, the P1 gc-roots finding fixed; phase 4c started

**Merges and answers:**
- **The user** merged #22 ("sorry #22", correcting "Merged #21") and asked "what'se next, once it's merged?".
- **#21 conflicted with main** in `apps/c/src/index.ts`. Git's recorded resolution from the docs branch's earlier merge kept both sides. The gc-roots pass now also reports a `gcroots` stage to the observe hook (6ca6eb5). The merged tree passed apps/c 212/212, packages/workbench 10/10 and apps/workbench 16/16, in both modes.
- **The user pasted #22's P1 review finding:** a named collector small enough to inline disappears, and `-fgc-roots` then finds no call to it.
  - **Fix (62c248b):** the collectors named in `-fgc-roots=` are marked `noinline` before optimizing, by mid's new `keepCollectorsCalled`.
  - **Test:** a `WRAPPED_COLLECTOR` variant of the gc-roots test. It failed before the fix (`AssertionError`, the program printed "roots missed" instead of KEPT) and passes after. All six gc-roots tests pass.
  - **The reply** is on the #22 thread.

**Phase 4c:**
- **The user:** "ok, schedule all these, i'm ging to run errands, you can work as you want, and merge PRs once you address their code review comments."
- **Three agents started from main cd43b1d,** each in its own worktree and branch:
  - `ctk-015-4c/inline-a64`: AArch64 timing, then `always_inline`;
  - `ctk-015-4c/vectorize`;
  - `ctk-015-4c/rv32-remat`, which includes a board session under the lease.
- CTK-027 starts when #21 is merged, since it builds on the observe hooks and the workbench. CTK-028 is still running on `ctk-028/perf-profiling`.

### Evidence and commits
6ca6eb5 (merge), 62c248b (fix). The affected gate against main selects nearly every suite, since mid changed. That run is #21's gate, logged in `tools/gate/out/pr21-affected.log`.

### Noteworthy decisions or failures
- **Where the fix went:** into #21, because #22 was already merged and #21 was open anyway.
- **An empty call:** a stray `gh api -X POST …/pulls/22/comments` with no body went out by mistake. It was rejected, and nothing was posted (the thread list shows only the bot's comment).

### Remaining requirements and next action
Merge #21 when the gate passes and no new review comments remain, then start CTK-027.

Gate (added after the run): `gate affected: PASS: 53 jobs on uu, bling, 117 records, 435368 passed, 9316 skipped; 14 min 50 s; tree 883f2fc5b5d3 (HEAD 62c248b)`.

## Step 12: #21, #24 and #25 merged; overtesting corrected; a Run-view bug found by the first full smoke run

**Merges** (the user, at the start of this run: "ok, schedule all these, i'm ging to run errands, you can work as you want, and merge PRs once you address their code review comments"):
- **#21 (the workbench), 0f36cec:** after main and the #22 gc-roots fix (62c248b) were merged in. Its gate: `gate affected: PASS: 53 jobs … tree 883f2fc5b5d3 (HEAD 62c248b)`.
- **#24 (CTK-028), 9ebe938:** with fixes for the two P2 review findings and for two defects its vault report found (644352f), each with a test that fails before the fix. The user set the P1 aside: "not the P1 gate full test one, it's fine".
- **#25 (CTK-027), ba6f512:** with main merged in (ae1a30e), and `-fprofile` made a toolkit module pass. Two P2 review findings were fixed (14af02f): fuel now counts at the start of each application, and trace compares prints at every step.

**Overtesting.** The user asked "are we overtesting again?" and then "are we still overtesting? what's going on?".
- **Cause:** three phase 4c agents, one future PR, each ran an `affected` gate that selected every suite, and CTK-027 ran one in the middle of its work. My briefs said "if affected selects everything, it is the gate", without saying "per PR, not per agent".
- **Correction:** I told the agents to run targeted `--suites` runs only. The rule is saved in the how-work-is-gated memory.
- **Contention on uu:** CTK-027's timing waited 50 minutes in uu's timing queue, and the uu half of the RV32 agent's gate waited 45 minutes for a slot. Both were cancelled.
- **The user's question** "why does doom run the full gate?": its changes to native symbols and to the inliner reach every native program. It ran once, on its final tree.

**A bug in main** found by the first full smoke run after merging #24 into #25:
- **What failed:** "Doom runs: null". #24's profiled stop waits 300 ms, and opening another project in that window kept the old Run screen. Run then started SQLite's runner with Doom's Wasm: `cannot instantiate: Import #0 "ctk_dg"`.
- **How it was missed:** my #24 smoke runs had all skipped Doom (`--skip doom`). The same smoke test against main failed the same way, which confirmed the cause.
- **Fix:** 36ce1b7/58d9950. `openProject` awaits the running session, and the Run view reuses its screen only for its own project.

**Transcripts:** the user asked for the transcripts of this work. Their index is `various/transcripts-index.md` (0cdc285): 110 transcripts, 88 of them about compiler-toolkit.

### Evidence and commits
- **Gate lines:**
  - **#24:** `gate affected: PASS: 43 jobs … tree e85f63cdfbd5 (HEAD c7c2754)`.
  - **#25:** `gate affected: PASS: 50 jobs … tree e39cb8f53b1d (HEAD c0be906)`.
  - **After the merges and fixes:** package tests and the full served smoke test, listed in each PR body.
- **Vault reports pushed:** #22 0308a6b, #21 c5db01d, #24 7af19b0, #25 5e36e16 (+874a4eb, cc95d3f).

### Noteworthy decisions or failures
- **Where fixes went:** the P1 fix from #22's review went into #21, because #22 was already merged. The Run-view fix went into #25, which needed it to pass.
- **#25's fuel test** used `assert.notEqual`, which QuickJS's assert shim lacks: "not a function". It was replaced by `assert.ok`.

### Remaining requirements and next action
- **Phase 4c:** RV32 is done (Doom on the P4 12.46 → 12.21 ms, MicroPython +3% on x86-64 not explained). Vectorization and inline/AArch64 are still running; both were told to merge main (ba6f512).
- **Then:** combine the three branches, run one full gate, and open the PR.

## Step 13: Phase 4c combined and opened (PR #27), the sema/lower split (PR #26), CTK-029 for gated

Phase 4c's three branches were merged into `ctk-015-4c/combined`. Its first full gate found a real bug: rematerialization blocked `relieve` at jumps. I fixed it, the second gate passed, and PR #27 was opened. CTK-025's split agent finished with byte-identical output, and PR #26 was opened. The user's gated prototype was reviewed and became CTK-029. Both PRs got vault reports.

### Evidence and commits
- **User prompts (verbatim):**
  - "are we overtesting? what's up"
  - "what would __GNUC__ do?"
  - "so now we're waiting on uu and then we open the 4c PR? Wht's next?"
  - "can you start the splitting? In fact actually, we implemented a prototype version of a better scriptable / pluginable gate tool, in ~/Downloads/gated.zip and ~/Downloads/SCENARIOS.md . Look at it and tell me what you think."
  - "what's declared-inputs branch?"
  - "create a new docmgr ticket + design doc for the new gated."
- **The combined branch:** f2a085a merged `ctk-015-4c/vectorize` with no conflicts.
- **First gate (failed):** `gate affected: FAIL: 42 jobs on uu, bling, 101 records, 434898 passed, 9314 skipped, 4 failing verdicts; 15 min 53 s; tree babd84def538 (HEAD f2a085a)`. It failed in test/apps/c (checks-off) and realworld-rt/xz/native with `no register left for a value that cannot be spilled`.
  - The failing test, run in each worktree: rv32-remat fails alone; vectorize and inline-a64 pass.
  - **The fix, 92b3a67:** `rematerializable` refuses a value that a terminator passes as an edge argument.
  - **Second gate (passed):** `gate affected: PASS: 42 jobs on uu, bling, 102 records, 435139 passed, 9315 skipped; 25 min 38 s; tree afb73938dd22 (HEAD 92b3a67)`.
- **MicroPython, timed on uu (5 rounds, load about 1), ctk-c:**
  - micropython: 3948 → 4059 ms (+2.8%);
  - micropython-nothrow: 1016 → 1043 ms;
  - clang: 1985 vs 1978 ms.
  - Records committed in a476dcc.
- **PR #27** (phase 4c) is https://github.com/go-go-golems/compiler-toolkit/pull/27; vault report 4576eb5.
- **PR #26** (the split; agent's diary `CTK-025 log/02-diary-the-sema-and-lower-split.md`) is https://github.com/go-go-golems/compiler-toolkit/pull/26.
  - Snapshot identical for 706 programs.
  - `gate affected: PASS: 32 jobs on uu, bling, 82 records, 4079 passed, 59 skipped; 21 min 13 s`.
  - Vault report bc26c61.
- **CTK-029:** the ticket, design doc and tasks are in 817fe21 and e079c2f.
  - gated.zip sha256 84e6f133…; SCENARIOS.md sha256 192e5555….
  - The prototype was unzipped into a fresh job tmp directory and only read; none of it was run.
- **Memory:** how-work-is-gated gained "Csmith once, on the final tree".

### Noteworthy decisions or failures
- **The narrowed per-agent testing missed the allocator bug.** The RV32 agent's targeted list omitted test/apps/c and xz. The one full gate on the combined branch caught it, which is the rule's purpose. CTK-029's planner should bring in an allocator's special-case suites when the allocator changes.
- **Two shell mistakes, both mine:**
  - the first combined gate didn't start, because `tools/gate/out` was missing in the new worktree;
  - the first design-doc write failed, because a quoted glob wasn't expanded.
- **No extra Csmith on the combined branch.**
- **Not re-checked:** the RV32 board was not checked again after 92b3a67.

### Remaining requirements and next action
- **PRs #26 and #27:** address the review comments, then merge (authorized).
- **`__GNUC__`:** waiting on the user's decision.
- **CTK-029:** phase 1 waiting on the user's go-ahead.
- **MicroPython +2.8%:** a follow-up.

## Step 14: CTK-029 phases 1-6 built and integrated; #27 merged; uu trusts bling; phase 7 designed and started

CTK-029 was run as one ticket and one PR. Two parallel agents built phases 1+2 and phase 3, which I merged. Two more built phases 4+5 and phase 6, and an integration agent merged those, switched result reuse on, and ran the PR's gate through the new server with enforcement on. #27 got one more review fix and was merged. The user then asked for the gate to become a self-contained tool configured by `.gate.d/`, which became phase 7. I wrote its design, and an agent now implements it, removing the legacy runner as well.

### Prompt Context
**User prompts (verbatim):**
- "ok, do CTK-029"
- "we just need one PR for all of CTK-029 once it's all done"
- "are we overtesting in the subagents?"
- "yes trust bling on uu"
- "we're good, let's wait for the gate runner to land, remove the legacy one, then use the new gate runner to do 4."
- "so tools/gate is nto generic in that the behavior for this repo is not encoded as a separate script?"
- "what the imported gated.zip generic?"
- "yes ultimately i will want to make them a self contained tool. They should be able to load testing scripts from .gate.d/...js , and also .gate.d/worktrees/XXX/...js (so that worktree specific tests can be added) so that it's easy to configure the setup for a specific repository."
- "actually, make it so that the worktree specific overrides are symlinked as ....local.js (which is git ignored), and order of the files 01-... 02-... determines loadnig order. repeat back . they can be js or ts, really"
- "the symlink is not committed, and usually the files will be in a ttmp/... within the worktree, and thus kept in git, but "disabled" when merging back. gate link is nice."
- "ok, can we update ctk-029 then to overhaul that"
- "you decidewhat's best. Impement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
- Plus a pasted codex P2 on PR #27 (vectorize.ts:723, "Reject runtime counts whose minimum advance exceeds u32").

**Assistant interpretation:** Build all of CTK-029 on branches and open one PR at the end. Keep subagent testing narrow. Then make the gate repo-independent, configured by numbered `.gate.d` scripts with worktree `.local` symlinks, and remove the legacy runner.

**Inferred user intent:** A gate tool that is reusable across repositories, that plans how much to test, and that stops the overtesting seen on 2026-12-07.

**Commit (code):**
- 3ab611e — "vectorize: a run-time count's least vector advance must fit in 32 bits (PR #27 review)"
- 89985a8 — "Merge main (PR #26 …) into phase 4c"
- 2a09639 (phases 1-3 merged)
- e90dbfe (the phase 7 design)
- 90bc440 (the phase 7 design merged)

### What I did
- **#27, after #26's merge:** #26 had made #27 conflict. I re-applied always_inline's three lines in the split files (`sema/tast.ts`, `sema/decl.ts`, `lower/function.ts`); apps/c passed 221/221 in both modes.
- **#27's review comment (3ab611e):** `fits(k)` in the interleave choice, plus a refusal. The tests `bigstep` and `hugestep` were added.
  - Without the fix, the verdict test fails ("AssertionError: bigstep"), and the differential run hangs until a 900 s timeout.
  - mid 63 and apps/wasm 266 pass.
  - I replied on the thread (discussion_r4834186626). CI passed, and I merged: eb32b09.
- **CTK-029 phases 1+2 and 3:** two agents in parallel. I merged them as 2a09639.
  - The ticket's files had been cherry-picked separately into each branch, so git saw add/add conflicts. I re-merged them against the ticket's original with `git merge-file`.
  - suites.ts takes both sides. Phase 3's diary was renumbered 02.
  - tools/gate 33 and tools/gated 84 pass.
- **Phases 4+5 and 6:** two agents in parallel. The phase 6 agent's every-suite enforced run was stopped after the user asked about overtesting. That kind of check now rides on the PR's one gate, which is recorded in the how-work-is-gated memory.
- **Integration (log/05):**
  - r62, the PR gate through gated with enforcement on: `FAIL … (r62) … after 21:48: 5958 items, 5958 run`, with 1 failure (a stale ticket-references entry from the merge). Reruns: r118, r122 PASS. r127 shows reuse working live: "2 already proven".
- **uu trusts bling:**
  - bling's ED25519 host key (SHA256:mnWC1UaJ…, checked equal to the laptop's) added to uu's known_hosts.
  - My attempt to create a key and authorize it on bling was blocked by the permission classifier. The user ran the key creation, and I ran the authorized_keys line at the user's direct request.
  - The key `~/.ssh/id_ed25519_gated` is accepted on bling with `from="192.168.0.200",restrict`. From uu, `ssh bling.local hostname` prints `bling`.
- **Phase 7:** I reviewed how generic the code is. The original zip's `src/` had no repository names; ours had them in catalogue.ts, plan.ts, inputs.ts and select.ts. I wrote design-doc/02 and decided its three open questions:
  - the package stays at `tools/gate`;
  - `link` takes files inside the worktree;
  - no `.local` at `pr`.

  An agent is now implementing it on `ctk-029/gated`.

### Why
- The user asked for one PR per ticket, and for an end to overtesting. Whole-suite checks are flags on the one final gate.

### What worked
- The planner replayed the phase 4c day: 681 against 1,103 core-minutes, and the bug found at 31:11 instead of 74:12.
- Enforcement found no undeclared reads on the integrated tree.

### What didn't work
- The phase 7 design's first `Write` failed ("File has not been read yet"), so the first commit held docmgr's template; it was amended (e90dbfe).
- `git worktree remove ../compiler-toolkit-wt/gated-p7` was run from inside gated-a, where the relative path is wrong: "fatal: … is not a working tree".
- The user first ran the authorized_keys template with a literal `KEY`. That was fixed by restoring the backup.

### What I learned
- A narrowed per-agent suite list needs the final full gate; the remat bug (Step 13) and the stale-reference merge bug both showed it.

### What was tricky to build
- Making phase 7 keep r62's evidence. The fingerprint must hash resolved definitions, not the file that defines them.

### What warrants a second pair of eyes
- The uu→bling key: a passphrase-less key, limited by `from=` and `restrict`. It is the one new standing credential.

### What should be done in the future
- After CTK-029 merges: Wasm exception handling (item 4), using the new runner.

### Code review instructions
- `git log 2a09639..90bc440` on ctk-029/gated, and the CTK-029 diaries 01-05.

### Technical details
- N/A
