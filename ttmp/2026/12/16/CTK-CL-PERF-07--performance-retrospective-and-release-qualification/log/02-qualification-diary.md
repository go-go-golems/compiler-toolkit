---
Title: Qualification diary
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/reference/01-running-and-reconciling-the-common-lisp-qualification-registries.md
      Note: Procedure and decision
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/03-smoke.py
      Note: Live system construction diagnostic
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/04-controls.py
      Note: Missing profile and wrong omission controls
ExternalSources: []
Summary: Registry comparison tooling for the integrated Common Lisp candidate.
LastUpdated: 2026-12-16T11:36:09.335262348-05:00
WhatFor: Reproduce candidate checks and understand the optional native stack evidence.
WhenToUse: Before submitting or reconciling an ordered qualification request.
---

# Qualification diary

## Step 1: Locate the existing execution and evidence boundaries

I started the qualification tooling in a clean worktree at `6ae49ca` merged with `f3172eb` as `1895ff6`. The first step revised the design guide before changing the evaluator or writing new tooling.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Prepare reproducible commands, evidence joins and focused validation. The coordinator runs the integrated matrices and owns the vault.

**Inferred user intent** Measure improvements without silently changing which programs run, which results are compared or which paths count as exercised.

### What I did

- Read the CL-018 evaluator, identity ledger and SBCL comparison alongside CL-023's cross-revision join and the two sets of packed logs.
- Inspected `b650c78` for the native stack builder, observation restrictions and exact counter definitions. Checked the shortest complete chapter from `15-native-x64.txt`.
- Probed `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r10231`. Gate reported four items run in 136.5 minutes on tree `7e93cbdfee467f22`. This was a read-only query.
- Created this diary through docmgr and added the dated revision to the [guide](../design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md).

### Why

An RT worker can finish successfully with failing tests. The existing ledger regenerates the expected names by inventory and chapter, verifies raw markers and digests and reconstructs failure text. A new evaluator would add a second definition of an eligible name and of a successful answer.

### What worked

`npm install --offline --no-audit --no-fund` installed 40 packages. The prior CL-018 scripts are present, the archived r10231 request still has a verdict and the local docmgr root resolves to this worktree.

### What didn't work

- `ls -ld node_modules` returned `ls: cannot access 'node_modules': No such file or directory` before the offline install.
- `cat .docmgr*` returned `zsh:1: no matches found: .docmgr*`. The repository has `.ttmp.yaml`, located with `docmgr status --summary-only`.
- `rg -n 'rt-(native|vm)|r10231|r8844' ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/{log,reference}/*.md` reported `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/reference/*.md`. The prior submission commands are in its log directory.

### What I learned

An executable observer disables the very stack being studied. A counter sampled from the machine can show which cases used it without changing the selector.

### What was tricky to build

The existing runner operates only as a CLI. The coordinator agreed to a narrow extension in the original script so that both profiles run precisely the same loop.

### What warrants a second pair of eyes

The optional stack configuration has the native deployment's language semantics. Its evidence must remain identifiable when invocation and entry counts happen to agree with the ordinary profile.

### What should be done in the future

Use only the integrated candidate for full reruns. Keep the four-profile comparison independent of any optional experiment.

### Code review instructions

Read `03-run.mjs`, `03-ledger.py` and `15-matrix.py` under CL-018, then inspect CL-023's `02-compare.py`. Compare their obligations with the new design section.

### Technical details

The frozen registration includes 21,830 names with two exclusions. Each full worker should observe 21,828 calls to RT across 24 groups. The 75 eligible names of system construction are a small diagnostic subset.

## Step 2: Record optional native stack coverage inside the existing RT transcript

**Commits** `2616853` (design), `e6ec084` (include reconciled native stack), `42e58cb` (runner and optional profile).

The change to CL-018 is deliberately narrow. With whitespace ignored, the original chapter and case loop gains an exported entry point, optional backend and sampled rows. The original CLI still takes the exact same arguments. The new optional Gate declaration inherits the original native suite's data, owners, targets, time budget and deployment name. It changes only the input set and entry point for a separate request.

### Prompt Context

See Step 1 for the user request. The coordinator approved extending the original CL-018 runner and requested evidence from real programs in a short sample.

### What I did

- Inspected `import.meta.main` use in CTK-SICP-001. The original runner exports `run` and dispatches the CLI under this guard.
- Attached one optional row per name to the compressed chapter payload. Each field is an independent counter. The default runner emits no samples.
- Added the [stack profile](../scripts/01-stack.mjs) and a [separately linked Gate file](../gate/stack/73-stack.ts).
- Compared the shortest chapter against the archived r10231 projection, including the two omissions. Started with a recursive descent control using the same profile.

### Why

The machine increments the nested-call count only after the generated segment returns. Deltas at RT case boundaries preserve the activation policy. The optional rows include case names to detect missing, shifted and duplicate records.

### What worked

The independent recursion control returned the expected integer and produced `[8192, 1, 1, 1, 0, 2]` on both hosts. That is one segment, one nested call, one published frame, no full-stack exit and a maximum depth of two. The initial VM sample also completed all 75 active calls on both machines.

### What didn't work

- `git merge --no-edit b650c78` reported `CONFLICT (content): Merge conflict in apps/common-lisp/src/world/native-mid.ts`. I aborted the validation merge. The coordinator combined the callbacks and stack support in `46c709a`. Merging that commit needed no application edits.
- `npm run -s gate -- plan test --base 1895ff6 --no-supersede --also cl/registry-sample --suites cl/registry-sample` reported `gate: unknown argument --no-supersede`. It is a submission option. The plan without that option contained just the two sample jobs.
- `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1895ff6 --no-supersede --also cl/registry-sample --suites cl/registry-sample` gave [r10751](../sources/01-smoke.txt). Both [uu](../sources/01-x64.txt) and [bling](../sources/01-arm64.txt) reported `AssertionError` at `assert list(observed.items()) == list(expected.items()) and len(expected) == 75`. The chapter has 75 active records and 77 total rows. Corrected the check to require 75 active rows and both named exclusions separately.
- `tail -5 ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/0{2-smoke,3-controls}.txt` reported `tail: option used in invalid context -- 5`. Used `tail -n 5` on each file.

### What I learned

The smallest complete chapter includes both excluded pathname tests. It is a useful control for status accounting. Every positive count in the recursion probe belongs to the probe alone.

### What was tricky to build

A new suite name would require rewriting verified Gate headlines or changing the original matrix reader. A separate request preserves the inherited native suite name and a different input fingerprint. The comparison must explicitly verify that all expected stack samples are present.

### What warrants a second pair of eyes

Check `git diff -w 42e58cb^ 42e58cb -- ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs` to see the change without reindentation. Direct and importing callers must each invoke exactly one registry.

### What should be done in the future

Save status and logs for each independent request. Explicitly detect if a deployment has no measured nested calls.

### Code review instructions

Compare `Machine`'s stack statistics with `profile().sample` and the chapter table in `coverage`. In particular, peak is cumulative.

### Technical details

The full registration is still performed before enabling any native backend. A CLI run with an original profile has no new `samples` field in its JSON. The original result digest covers the same answer rows and the outer digest covers the entire transcript including measurements.

## Step 3: Validate the archived joins and live chapter comparison

**Commit** `fa3697c` — test(cl): reconcile release registries and verify deployment attribution by case

I compared the actual short runs on both machines and kept the deployment limits visible. The tooling now separates the four ordinary observations from an optional independent two-profile request. The two full matrices were planned only. The coordinator will submit them on the integrated revision.

### Prompt Context

See Step 1. The user requested implementation and a detailed engineering diary. The coordinator requested exact launch and reconciliation commands together with the historical projection and costs.

### What I did

- Submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1895ff6 --no-supersede --also cl/registry-sample --suites cl/registry-sample` and retained both per-host logs.
- Submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1895ff6 --no-supersede --also cl/registry-proof --suites cl/registry-proof`. Compared the two complete archived matrices and exercised the CL-018 and CL-023 controls.
- Added malformed-sample controls. Submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 1895ff6 --no-supersede --also cl/registry-proof,cl/registry-sample --suites cl/registry-proof,cl/registry-sample`. Unlinked `72-registry.local.ts` after collecting the checkpoint.
- Probed the two-line capture format with `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10231 cl/rt-native@arm64 --tail 2`. Verified that the header, END and packed digest are available in that response.
- Ran only local Gate planning for the four ordinary observations and the two alternate profiles. Recorded both plans and the measured earlier request time.
- Wrote the [operating procedure](../reference/01-running-and-reconciling-the-common-lisp-qualification-registries.md), including all six request inputs, comparison commands and the claim boundaries.

### Why

A candidate with the old aggregate count could still have changed any test's disposition. The prior checks use ordered identities, disposition, normalized reader keys, diagnostics, omissions and active counts. The new profile only adds deployment identity and coverage validation.

### What worked

- [r10771](../sources/02-smoke.txt) completed both items in 126 seconds. Every deployment matched the same 75 active cases and both omitted names on uu and bling.
- [r10774](../sources/03-controls.txt) passed the archived proofs in 29 seconds. The comparison detected an omitted name turned into a success.
- [r10790](../sources/06-checkpoint.txt) passed all three focused items in 93 seconds. The new controls also rejected a missing stack sample, a reordered sample and a changed word count.
- The optional dry plan contained exactly two native items with distinct fingerprints from the regular profiles. The regular dry plan contained four items.

### What didn't work

The system construction sample did not demonstrate stack coverage. Every eligible RT name recorded zero runs. No new command failures occurred after correcting the first sample's omitted-row count.

### What I learned

The native workers selected 75 cases and invoked generated code for 72. Selection, execution, segment entry and nested calls require independent measurements. No path coverage can be inferred from a successful profile label.

### What was tricky to build

A packed observation already carries two independent hashes. I attached the optional samples to the existing chapter record, which is covered by the transcript hash. This leaves the original answer digest and per-name comparison unchanged. Each chapter's sample sequence must match the corresponding non-omitted projection, including cases that contributed zero calls.

### What warrants a second pair of eyes

Check the two submissions' underlying candidate revisions before interpreting differences, especially if binding or stack changes land in between. A change in the inherited Node version also changes the profile header compared by CL-023.

### What should be done in the future

When the final application and compiler are ready, execute the four ordinary workers. Keep the two stack workers distinct. Publish any changed failures by name and report how many names actually exercised a nested call. Only the coordinator is submitting the full runs.

### Code review instructions

Read `scripts/02-compare.py` from `main` to `project` and `coverage`. Inspect the malformed cases in `scripts/04-controls.py` and the actual registration sample in `scripts/03-smoke.py`. Compare the two `*-plan.txt` files before linking a long suite.

### Technical details

The archival control showed 97 names with changed invocation counts on each native architecture between r8844 and r10231. This is a useful positive control for preserving the distinction between language answers and generated code behavior. No elapsed time or object count gates conformance.
