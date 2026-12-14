---
Title: Roadmap diary
Ticket: CTK-ROADMAP-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T10:29:26.296129683-05:00
WhatFor: ""
WhenToUse: ""
---

# Roadmap diary

## Step 1 — Recover the design context

The user wants durable design work that survives a context reset. I created the parent first and mapped the ten proposed outcomes to ticket IDs. The four suggested starters are a first wave within those ten.

### Prompt Context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

The earlier conversation asked for chunky work, allowed hard cutovers, and asked us to set agent features aside. Scope here is planning, with no compiler edits or external publication.

### What I did and why

I checked `git rev-parse HEAD` (39f7e27273752a68f8c15fa5d14773a6a43711e2), `docmgr status` (107 tickets), and the workbench source plus CTK-026 and CTK-046–049. The sibling checkout was on research/r5 at 1a40417. The previous review found useful UI components outside this tree. It also found C settings and Wasm execution assumptions in the current shell. Keeping the shell and trying JS gives us concrete evidence about what to change.

### What worked

`docmgr ticket create --ticket CTK-ROADMAP-001 --title 'Composable compilers and Elixir' --topics tooling,js` created the workspace. `docmgr ticket resume --ticket CTK-ROADMAP-001 --with-glaze-output --output json` returned a resume object. The initial task has ID i6gc. Existing untracked `apps/Untitled` is unrelated.

### What didn't work

No failure creating the parent. The preceding chat's browser bundle experiment was inconclusive because esbuild could not be resolved. Keep import counts separate from bundle results.

### What I learned and what was tricky

Plans for shared compiler APIs depend on the order of side effects, how long values remain live and who owns mutable modules. Preserving those decisions across handoffs matters more than agreeing on a directory layout.

### Review and next action

Review `ROADMAP.md` first, particularly the two possible RTQ outcomes. Create each child with a design, tasks, diary and source references. Validate the ticket tree before reporting. No implementation commits.

## Step 2 — Publish the planning checkpoint

I wrote the roadmap before creating the ten child workspaces. Their designs, tasks, links and source relations are in place. The user request is in Step 1. This checkpoint covers documentation, with implementation deliberately left open.

### Evidence and commits

- `node ttmp/2026/12/13/CTK-ROADMAP-001--composable-compilers-and-elixir/scripts/01-imports.mjs` reproduced the 66-file inventory and the simulated checker cut from 11 to 3 files. Two cycles remained. See `sources/imports.txt`. This was a static experiment, not a bundle or a compiler verdict.
- A Python scan parsed frontmatter, resolved related repository files and checked 258 local Markdown links including anchors. Each ticket contained a design and log.
- `docmgr doctor --ticket ID` reported all checks passed for the parent and every child. `docmgr milestone record` with operation `roadmap-published` recorded planning task i6gc after a dry run. `docmgr ticket resume --ticket CTK-ROADMAP-001` reported phase checkpoint and the starting tickets. No Git commit was made.

### Noteworthy failures and decisions

The initial `tmux new-session -d -s ctk-doc-create` invocation with the docmgr batch reported `error connecting to /tmp/tmux-1000/default (Operation not permitted)`. The authorized retry and the task batch both completed with exit 0. A placeholder search `rg 'TODO|\§|\$\{|<!--' ttmp/2026/12/13 --glob '!tasks.md'` used an invalid escape and reported `error: unrecognized escape sequence`. A fixed-string search succeeded. The gate was not run because this task changed ticket documentation and supplied a structural inspection script only.

### Remaining work

Read ROADMAP.md and start 01, 02, 03 and the browser experiment in 06. Keep 09's package extraction conditional on a real term representation. Update the roadmap when evidence changes cross-ticket decisions.

## Step 3. First parallel implementation

> Ok, then start the 3 tickets for now, and we'll see where we are once we are finished. You can use agents if you think it can be parallelized

I coordinated CTK-ARCH-001, CTK-ELIXIR-001 and CTK-WB-001 from `39f7e27`. The two application agents maintained separate diaries and ownership. I updated the lockfile, repository index and gate fixture. The package manifest changes link three local workspaces. The offline install added no new third-party dependency. I compared tracked paths against the V8 worktree through `0edd6ae`. There was no intersection at that snapshot. No branch was merged. The existing untracked `apps/Untitled` is unrelated and untouched.

See the [architecture diary](../../CTK-ARCH-001--architecture-experiments/log/01-design-diary.md) for sandbox, timing and browser details, [Elixir evidence](../../CTK-ELIXIR-001--executable-elixir-frontend/log/02-elixir-frontend-implementation-diary.md) for the oracle and [workbench evidence](../../CTK-WB-001--workbench-for-multiple-languages/log/02-workbench-implementation-diary.md) for the UI. The first remote [combined test](../../CTK-ARCH-001--architecture-experiments/sources/combined.txt) passed 26 items before updating the workbench minima.

`npm run -s gate -- checkpoint --base 39f7e27 --suites test/apps/workbench,test/packages/workbench,test/apps/elixir,typecheck/apps/workbench,typecheck/packages/workbench,typecheck/apps/elixir,typecheck/tools/gate,test/tools/gate,typecheck/apps/js,typecheck/apps/c,typecheck/packages/toolkit` returned [57 of 58](../../CTK-ARCH-001--architecture-experiments/sources/checkpoint.txt) in r4880. `the plans differ from fixtures/plans.json in 54 places` identified the stale fixture. I removed all ticket links, ran `npm run -w tools/gate plans:update`, and reviewed the 223 added lines. They cover the Elixir suites and new transitive input paths. The command reported 19 cases and 140 families. Repeating the checkpoint gave r4894. This checkpoint covers the three changed workspaces, gate tests and typechecking of their compiler dependencies. The root package lock also selects unrelated workspaces. No PR or combined-branch verdict was requested. No commits yet.


[Checkpoint r4894](../../CTK-ARCH-001--architecture-experiments/sources/checkpoint2.txt) passed all 58 selected x64 items on tree `90b616242c8e32f1`. Thirty ran and 28 had matching evidence. The gate suite reported 279 passes and five skips. Elixir passed seven tests per mode, the workbench app 20 and the shared shell 14. All seven typechecks passed. This is a scoped implementation milestone. The large JS branch and its own engine gates remain separate.


I repeated the overlap check against the sibling at `e94e131` using its merge base `d15191e` and both worktrees' untracked paths, excluding `apps/Untitled`. No common paths. This says nothing about later commits or compatibility of the JS browser export after the merge. No production source or test file had trailing whitespace in the checks on tracked and new files.

## Step 4. Restart the implementation on the merged compiler

The branch is based on `1aa481b`. The previous snapshot predates both the native streaming path and two workbench milestones. I committed the local Elixir workspace and preserved its test integration in `14aaef4`.

### Prompt Context

**User prompt (verbatim)**

> Ok, go at it then. I will go take a long walk and I expect you to plow through these tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> At the end of each,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
> Commit and push the bsidian vault when done (go-go-parc vault).

I interpret this as the implementation sequence in the preceding assessment, with a separate article in go-go-parc for each completed ticket and local compiler commits. The goal is to demonstrate reuse in actual compilers.

### What I did

Checked the rebase, compared the roadmap with the JS APPS designs, inspected both workbench changes and the native compiler entry, and ran the original import census. Submitted `npm run -s gate -- checkpoint --base 1aa481b --no-supersede --suites test/apps/elixir,typecheck/apps/elixir,test/tools/gate,typecheck/tools/gate` as r4986.

### Why

The pending Elixir inputs included the lockfile and gate fixture. A separate checkpoint isolates these from changes to the source compiler.

### What worked

The rebase preserved the previous patch ID. The census saw 73 local TS modules. The portable browser and whole entries reached 17 and 50 modules respectively without direct Node imports in either closure.

### What didn't work

`git diff --cached --check` reported `log/02-elixir-frontend-implementation-diary.md:49: new blank line at EOF.` Removed excess final blank lines in previously uncommitted tickets. The second check passed.

### What I learned

The merged tree already shares VariableSsa between Mid and Ign. Streaming invokes generic TJS function by function and emits the shared runtime last.

### What was tricky to build

Retaining optimized modules makes target switching inexpensive. Retaining all streaming fragments would defeat their purpose. Keep separate scheduling decisions around shared phases.

### What warrants a second pair of eyes

Check profile keys when functions share a name and bytecode. Check the native driver independently from the browser entry.

### What should be done in the future

Cut the frontend at Program, then expose the optimizer phases and bind them to explicit graph dependencies. Use the native instrumentation design when separating streaming stages.

### Code review instructions

Read ROADMAP.md, the two restructuring designs, the measured architecture decisions and `apps/js/tools/native-compiler/entry.js`.

### Technical details

The active vault is the sibling go-go-parc repository. Preserve its two unrelated untracked research paths. The compiler worktree also contains an unrelated `apps/Untitled`.

## Step 5. Publish the two completed technical reports

The first reports cover the experiments and executable frontend in the merged baseline. Each follows a concrete program or artifact through the implementation.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Wrote and pushed both technical reports under `Projects/2026/12/13` in go-go-parc.

### Why

Readers need the evidence for the cut between frozen inputs and mutable IR, and a way to follow a real frontend that consumes the toolkit.

### What worked

The remote main ref matched `179f20b287e5b880b3aead361cafb8fcf07e7102` after push.

### What didn't work

No publication failure.

### What I learned

The frontend already has a useful execution contract even before a native representation has been chosen.

### What was tricky to build

Kept experiment results distinct from planned native and interactive work.

### What warrants a second pair of eyes

The Elixir account describes the supported quoted forms and their ordered clause semantics. Compare with the tests in `apps/elixir`.

### What should be done in the future

Add the implementation reports as each milestone passes its gates.

### Code review instructions

In the vault review `git show 179f20b`. The compiler commits are `14aaef4` and `5a1ba7a`.

### Technical details

 - `Projects/2026/12/13/PROJECT REPORT - CTK-ARCH-001 - What a compiler can reuse after an optimization changes.md`
 - `Projects/2026/12/13/PROJECT REPORT - CTK-ELIXIR-001 - Compiling ordered Elixir patterns into executable control flow.md`

## Step 6. Open separate drafts with verified review boundaries

The working branch contains overlapping changes in commit order. A separate worktree lets the review history group the timing results with the JS restructuring and the hot-call test with the workbench.

### Prompt Context

The user asked “can we open one (or more?) PRs?” and then “just answer here concisely”. After the proposal for three stacked drafts the user said “ok, do it”.

### What I did

Checked origin/main at `1aa481b`. Created three new branches. The second adds the measured timing report to `94b68f2`. The third includes the API, workbench and its hot-call assertion correction. I used a separate Git worktree and ordinary cherry-picks to leave the local main history and uncommitted liveness changes alone. Published the branches atomically, opened three drafts and fetched GitHub's changed filenames for each.

### Why

The Native Elixir work and the shared algorithms have independent acceptance criteria. The team can start reviewing the completed earlier boundaries now.

### What worked

GitHub reports open drafts [#92](https://github.com/go-go-golems/compiler-toolkit/pull/92), [#93](https://github.com/go-go-golems/compiler-toolkit/pull/93) and [#94](https://github.com/go-go-golems/compiler-toolkit/pull/94). I checked their head and base hashes and compared all 121, 122 and 108 changed paths with Git. No missing paths or extra paths.

### What didn't work

The first read probe for #90 used repo_full_name. GitHub's connector returned `repository_full_name [required]: Missing required property`. The corrected probe returned the PR metadata. The list-files tool takes repo_full_name. No publication failed.

### What I learned

The API release checks passed in both modes. Reports for the JS changes and API reached go-go-parc at `29ec059` and `7f5f682`.

### What was tricky to build

A chained comparison needs the previous branch as its base. Comparing every branch to main would include the earlier changes again.

### What warrants a second pair of eyes

Verify subsequent retargeting before merging dependent drafts. Keep the server requests independent and leave the unrelated apps/Untitled untouched.

### What should be done in the future

Record final gate outcomes, and review the shared algorithms against these newly published boundaries.

### Code review instructions

Read #92, #93 and #94 in order. The PR descriptions link to the exercises, technical reports and scoped verification.

### Technical details

Heads at creation were `5a1ba7a`, `67af5d7` and `9fbd6b1`. The main branch was not pushed. The isolated worktree has the exact code of #94.

### Review state

The user followed up with “no need to draft them, open them”. I marked [#92](https://github.com/go-go-golems/compiler-toolkit/pull/92), [#93](https://github.com/go-go-golems/compiler-toolkit/pull/93) and [#94](https://github.com/go-go-golems/compiler-toolkit/pull/94) ready for review. A separate metadata fetch confirmed state open and draft false for all three. Their base branches and commits stayed unchanged. The isolated workbench branch passed all 31 focused items. No merge was requested.

## Step 7. Backfill the cross-ticket commit record

I audited the ticket diaries against the local commits since the merged baseline. The individual entries cover implementation and debugging. Some closing commits were missing from their own histories, and the branch tips in GitHub differ from the implementation history. This index separates those two records.

### Prompt Context

**User prompt (verbatim)** “commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill). backfill diary if necessary. always diary”

I understand this to cover investigation and failures as well as completed milestones. A reviewer should be able to resume a ticket from the evidence in the repository.

### What I did

I compared `git log --reverse --oneline 1aa481b..HEAD` to the dated ticket diaries, checked the three GitHub PR states, and read the running gate logs without staging incomplete output.

### Why

The ticket diaries carry the commands and diagnostics. One chronological index also explains why a local fix can exist without appearing in the review stack.

### What worked

| Work | Local commits in order | Report in go-go-parc |
|---|---|---|
| Executable Elixir and architecture baseline | `14aaef4`, `5a1ba7a` | `179f20b` |
| JS import and emission | `d0971e3`, `124a63b` | `29ec059` |
| JS profiling, compilation and measurement | `84eed23`, `694604c`, `059beae`, `94b68f2`, `a515ddc` | `29ec059` |
| Composition and JS sessions | `1bbcbdd`, `3d121ea`, `082f4d5`, `38fb680` | `7f5f682` |
| Workbench | `513f672`, `8f408a3` | `e541449` |
| Publication record | `0eb32fc`, `3f146f0` | See the reports above |
| Shared algorithms and toolkit IR | `e990150`, `68d35d7`, `f249808`, `328a7b1` | `3037ff0`, corrected in `6fa1fcb` |
| Mid and execution | `32d68ef`, `4bb1148`, `20d13ea` | `8f71528` |

### What didn't work

No new failures during the audit. The STD diary Step 5 records the previously observed SSA regression and its repair. The Mid diary Step 3 covers the missing Wasm input and successful repeat.

### What I learned

The distributed checks outlive individual commits. A gate result applies to its submitted snapshot. I will keep checkpoint results with the original tickets.

### What was tricky to build

The local history interleaves the workbench and toolkit changes. The isolated PR #94 tree has its own 31-item workbench verdict. It excludes subsequent shared compiler work.

### What warrants a second pair of eyes

Check the PR base before merging each dependent branch. GitHub returned three open results for `is:pr is:open draft:false` in this repository. The local main branch remains unpublished.

### What should be done in the future

Continue with the RTQ checker and runtime layout boundary. Record the pending remote outcomes in their own ticket logs.

### Code review instructions

Use Step 6 for the three GitHub heads. Use this table to follow the compiler worktree. Read the ticket's failure and verification sections before interpreting a check as conclusive.

### Technical details

Open requests at the audit were `r4990` and `r5002` for JS emission, `r5020` for JS optimization and `r5095` for the shared changes. The local Mid repeat ran 134 items successfully. The untracked file `apps/Untitled` is outside this work.

## Step 8. Move three port studies into independent workspaces

The three research tickets have executable evidence. I accepted their handoffs, closed the studies and published the reports. I then restarted the same agents on separate implementation tickets.

### Prompt Context

The study requests are recorded verbatim in the CTK-SCHEME-001, CTK-CL-001 and CTK-JVM-001 diaries. The user then asked “which tickets can we start ? all three? we only wrote design docs, right?” I proposed three -002 tickets with one agent each. The user answered “ok” and asked “so how are things going overall? what's all cooking? concisely”.

### What I did

Reviewed the studies, their evidence and the implementation boundaries. Registered the new npm workspaces through the existing globs. Added the dependencies for Elixir lowering and host execution. Updated ROADMAP.md with one row per study and successor.

### Why

Keep language-specific representations and reference implementations independent, while centralizing package registration and test scheduling.

### What worked

JVM 24c0891, Scheme 02ab33c and Common Lisp bbaa365 closed the studies. Adapted all three for go-go-parc and confirmed the remote main hashes e6c7388, 09260c6 and c943ee4. All relative study links to checkout files resolved before publication.

### What didn't work

The new manifests reached a local gate snapshot before the lockfile. `npm run -s gate -- test --here --base 5a1ba7a --suites js/emission,typecheck/apps/js` hit `npm error Missing: @go-go-golems/ctk-common-lisp@0.1.0 from lock file` and other new workspaces during npm ci. `npm install --offline --ignore-scripts --no-audit --no-fund` added four workspaces. Scheduled the same request against the updated tree.

### What I learned

The three studies all used Mid edges. Their runtime contracts differ enough that combining the frontends now would hide essential semantics.

### What was tricky to build

Gated prepares an isolated copy. Repairing the checkout cannot change an existing snapshot, so each request has a separate log.

### What warrants a second pair of eyes

The research tickets are complete. Their successors have separate acceptance criteria and need independent executable evidence.

### What should be done in the future

Register the workspace tests with their measured counts, retain local oracle suites for host tools, and track the new native backend checkpoint separately.

### Code review instructions

Start at the handoff table in ROADMAP.md. Read the language-specific study before its new design. Check the lockfile for workspace links only.

### Technical details

The publication commits contain project notes only. Local source file links point at this checkout. The compiler branch remains local.

## Step 9. Verify the language workspaces and the bottom of the PR stack

The three production workspaces reached their first milestones. I registered their standard test and typecheck suites and compared the scoped results against the port studies.

### Prompt Context

See Step 8 for the implementation request and [the frontend diary](../../CTK-ELIXIR-001--executable-elixir-frontend/log/02-elixir-frontend-implementation-diary.md) for the two GitHub questions.

### What I did

Commits 9178503, 3fcabe0, 07e98cd, 436efd0, 01b769b, 36cd25b, fc7090b and 16fc40f cover registration, Scheme lexical lowering, Common Lisp transfers and both JVM directions. Native Elixir work began with bbae8d1. Reviewed GitHub and prepared the local #92 fix in e4b7000. Applied the same sibling rule to anonymous application in the integrated frontend.

### Why

All four workspaces use standard npm checks. Live reference tools remain ticket-local because the shared executors do not declare all three tools.

### What worked

The second request passed all 14 items. Per mode the counts are Scheme 8, Common Lisp 12, JVM app 5 and JVM package 6. Guile agreed on seven, SBCL on 30, OpenJDK on 60 method/input combinations per mode. Each ticket holds its own raw output.

### What didn't work

`npm run -s gate -- test --here --base bbaa365 --suites test/packages/jvm,typecheck/packages/jvm,test/apps/common-lisp,typecheck/apps/common-lisp` failed on `src/code.ts(71,11): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.` and two class tests. The JVM diary covers the missing attribute count, repair and fault injection. The first attempt to stage the registration commit found `new blank line at EOF` in the CL design. Trimmed it before committing.

### What I learned

An opcode with the correct stack effect can still compute a different value. Both the typed fixture and the actual JVM runner rejected the deliberately changed XOR.

### What was tricky to build

The GitHub stack predates these implementations. Its CI results must be kept distinct from the integrated compiler gates.

### What warrants a second pair of eyes

The Scheme workspace currently retains allocations during execution. Common Lisp expects typed input. The JVM loader assumes verified inputs. Gate results apply to those profiles.

### What should be done in the future

Continue native Elixir on the same Mid contracts and publish each finished study in the vault.

### Code review instructions

Inspect sources/language-first.txt and sources/language-second.txt and each child’s own design and log. Review the four corresponding rows in .gate.d/10-suites-packages.ts.

### Technical details

The parser, code and host checks were run via gated on x64. Checkpoints r5020, r5095 and r5162 cover earlier snapshots.

### Milestone receipts

The integrated sibling change landed in `a3ffeed` and the standard language gates in `82dd17f`. The Common Lisp, Scheme and JVM implementation reports are published in `go-go-parc` as `c526b44`. The push and subsequent remote main lookup agreed. No compiler branch was pushed during this milestone.

## Step 10. Refresh the PR heads and fix the planner assumptions exposed by language workspaces

The stack must preserve the tested profile of every workspace. Two planner tests had assumptions tied to an earlier set of workspaces. The change below affects the tests and their data. Scheduling policy stays in the event definitions.

### Prompt Context

> ok, merge tem, and open the next PRs. Do you have full test suites for testing coverage of JS, elixir, scheme, common lisp, ebpf, jvm? to make sure our implementation is valid?

### What I did

I pushed the reviewed corrections together with `git push --atomic origin ctk-refactor/01-architecture-elixir ctk-refactor/02-js-compiler ctk-refactor/03-api-workbench`. The heads are e4b7000, 90e3795 and 047cf46. I submitted checkpoints r5182, r5175 and r5224 with bases 1aa481b, e4b7000 and 90e3795. All were still running at the last check. I prepared the seven follow-up branches in an isolated worktree and compared the resulting tracked production tree with the integrated one.

### Why

The new workspaces add mandatory unit tests to checkpoint and PR. The earlier fixed ratio between all suite counts eventually fails even if the specialized workload is unchanged.

### What worked

The [port run](../sources/port-regression.txt) passed all language tests in both modes, with 36 CL, 35 Scheme, 14 Elixir, 5 JVM frontend and 6 JVM package tests per mode. `npm run -s -w tools/gate plans:update` regenerated the fixtures without ticket links. `npm run -s gate -- test --here --base bbaa365 --suites test/tools/gate,typecheck/tools/gate` passed all 30 items on the [rerun](../sources/port-planner.txt), with 279 checks passed and 5 skipped.

### What didn't work

The initial gate run of test and typecheck for apps/common-lisp, apps/scheme, apps/jvm, packages/jvm, apps/elixir and tools/gate failed 1 of 55 items. The job 717b2e-j7 reported `AssertionError [ERR_ASSERTION]: #27 inline-a64: checkpoint` and `assert.ok(!d[i] .family.startsWith('test/apps/c') && from[0] === 'p')`. The receipt records the selected suites. The original shell invocation is unavailable in this backfill.

### What I learned

Common Lisp shares the prefix of the C workspace name. Part reuse depends on the input fingerprint of each family. A string prefix cannot establish input equality.

### What was tricky to build

For inline-a64 the checkpoint and PR select 30 and 57 families after typechecking is excluded. Both include 17 mandatory workspace tests. The remaining 13 of 40 meet the original half-budget for selectable checks. I asserted exact equality on workspace membership separately.

### What warrants a second pair of eyes

Check the planner test against future cases that change the mandatory workspace set. Compare reviewed branch diffs from each immediate parent, including lockfiles and fixture changes.

### What should be done in the future

Wait for each head’s CI and distributed gate. Recheck the base before merging each child. The coverage ticket tracks the separate question of upstream suite completeness.

### Code review instructions

Read tools/gate/test/plan.test.ts before reviewing the regenerated plans. Check .gate.d/10-suites-packages.ts against each checks-on and checks-off count in the port receipt.

### Technical details

The production changes in 3160d50, 487e7b5, 4a7160c, f782d86 and 1f2cfdb each have independent child-ticket evidence. No PR merge or full conformance result is implied by the local gate.
### Planner and branch receipts

The integration commit is `3e12e21`. Review branch 08 carries the planner fix in `48423eb`. I merged this into 09 and then 10. `git diff --stat 3e12e21 -- ':!ttmp'` in the isolated worktree at `00e176b` printed no changes. See [the coverage investigation](../../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/log/01-coverage-implementation-diary.md) for the distinction between test selection and standards coverage.

### Follow-up review stack

I ran `git push --atomic origin ctk-refactor/04-mid-runtime ctk-refactor/05-rtq ctk-refactor/06-scx ctk-refactor/07-scheme ctk-refactor/08-common-lisp ctk-refactor/09-jvm ctk-refactor/10-elixir-closures ctk-refactor/11-coverage` after checking remote refs. I opened the following regular PRs against their immediate parent while the original stack ran its checks. The first new PR uses #94 as its base until that parent lands.

- [#95](https://github.com/go-go-golems/compiler-toolkit/pull/95) Share SSA construction and build executable Mid programs without a Wasm detour (`f2a3d96`)
- [#96](https://github.com/go-go-golems/compiler-toolkit/pull/96) Separate RTQ checking, runtime layouts and collector initialization (`afb2a92`)
- [#97](https://github.com/go-go-golems/compiler-toolkit/pull/97) Compile a JavaScript scheduling policy to eBPF for Linux sched_ext (`95e1bf4`)
- [#98](https://github.com/go-go-golems/compiler-toolkit/pull/98) Lower a lexical Scheme core to Mid and exercise R7RS examples (`d6bd107`)
- [#99](https://github.com/go-go-golems/compiler-toolkit/pull/99) Preserve Common Lisp multiple values and dynamic exits across compiled calls (`48423eb`)
- [#100](https://github.com/go-go-golems/compiler-toolkit/pull/100) Read and emit Java 21 class files for scalar methods (`32b2f36`)
- [#101](https://github.com/go-go-golems/compiler-toolkit/pull/101) Lift Elixir anonymous functions and replay Kernel examples (`00e176b`)
- [#102](https://github.com/go-go-golems/compiler-toolkit/pull/102) Inventory the ANSI Common Lisp suite and map language references to coverage (`3ed4eba`)

This records publication for review. The pending 92–94 checkpoints remain separate from the local implementation evidence.

## Step 11. Consolidate the review stack and carry findings into the surviving branches

I reduced eight follow-up reviews to three by changing the comparison bases. These merge targets keep the original commits and have no history rewrite. Each review has its own worktree for validation.

### Prompt Context

> you can consolidate your PRs if you want, we don't need to start dozens of them either. you can work on one branch per feature and just push to that

> ok, where are we at overall? common lisp / scheme / jvm are a bit "stretch projects" don't make them the priority. and of them, scheme is the most important.

> you can work on them in parallel all you like, that's not a problem.

> merge the PRs when they are ready / open the PRs when ready

### What I did

I checked each new PR head and review thread before retargeting #96 to the branch of #94 and #102 to the branch of #97. #97 already uses #96 as its parent. I checked ancestry across the entire chain with `git merge-base --is-ancestor` and closed #95 and #98 through #101 with references to the consolidated reviews. No source branch was deleted. I retained links to the four JVM and Elixir review findings in #102.

### Why

The eight new reviews made independent navigation possible but increased review and CI overhead. The three remaining changes separate infrastructure, scheduler policy and language examples. The current priority is integration and native Elixir. Scheme is the next language priority.

### What worked

The GitHub listing showed six open non-draft PRs with the expected bases. I planned checkpoints for #96 and #97 and submitted r5287 and r5339 against 047cf46 and afb2a92 with --no-supersede. The shared compiler plan includes real-world suites. The scheduler application request uses its listed suites. The [offline references](../../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/SPECS.md) were committed as 65f7665, reviewed as fde9e43.

### What didn't work

The first comment-summary query using `gh pr list --limit 40 --json number,comments --jq '.[]|select(.number>=95 and .number<=102)|[.number, .comments[]| [.author.login,.body[:92]]]'` reported `expected an object but got: number (102)`. I grouped the comments expression and verified that all eight top-level summaries were from the review connector. `npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,test/packages/jvm` reproduced [the three implementation regressions](../sources/review-repro.txt). The JVM and Elixir diaries describe how the failures were fixed.

### What I learned

The new base for the consolidated languages PR already has all the shared compiler work. Its two prerequisite branches leave the language changes out of the compiler diff.

### What was tricky to build

Closing a review does not transfer its comments. I saved links to each discussion and tested the issues explicitly before updating the remaining branch.

### What warrants a second pair of eyes

Use the review heads and their gate tree IDs. The laptop integration workspace contains separate native Elixir work in progress that is outside the PR.

### What should be done in the future

Merge sequentially once the active reviews are clear, the corresponding gate passes and the head still matches. Retarget each child to main when the parent lands.

### Code review instructions

Inspect #96, #97 and #102 in order after #92 through #94. Review the child diaries and regression receipts. Do not infer that a pending gate has passed.

### Technical details

The client sessions retain their own compiler snapshots. The gate request identifiers and GitHub head hashes must be checked together before merge.

### Integrated review gate

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base bbaa365 --suites jvm/openjdk,jvm/jtreg,test/apps/jvm,typecheck/apps/jvm,test/packages/jvm,typecheck/packages/jvm,test/tools/gate,typecheck/tools/gate,test/apps/elixir,typecheck/apps/elixir` passed [49 of 49 items](../sources/review-final.txt) on x64. Gate units passed 279 with 5 skips. Both JVM checks, all three language workspaces in both modes, and the corresponding typechecks passed. The [live Elixir result](../../CTK-ELIXIR-002--native-elixir-compilation/sources/review-closures.txt) independently compared BEAM and Ex.

The JVM changes were committed as `2b14d50`. The remaining changes in this checkpoint are the Elixir capture and dispatch corrections and the shared evidence.

### Checkpoint heads and prior results

The Elixir review fix landed locally as `b71f4bc`. I cherry-picked `2b14d50` and `b71f4bc` into the surviving language branch as `f8a04eb` and `e366ad4`. `git diff --exit-code b71f4bc -- ':!ttmp'` printed no differences there. `git push origin ctk-refactor/11-coverage` advanced #102. The [plan](../sources/pr102-plan.txt) includes both JVM suites with the ticket links removed. I submitted `npm run -s gate -- checkpoint --no-supersede --base 95e1bf4` as r5385 against tree 07bdb9d43c3ef4ba.

| PR | Head | Checkpoint | Submitted tree |
|---|---|---|---|
| #92 | e4b7000305 | r5182 | 24f9ca9859b563c3 |
| #93 | 90e3795415 | r5175 | 34af6831f9f4a0a0 |
| #94 | 047cf46e00 | r5224 | e6c789c6e9f0071a |
| #96 | afb2a923bc | r5287 | 8c6dd722c00cc237 |
| #97 | 95e1bf4f71 | r5339 | 6f61bba57579236d |
| #102 | e366ad44e0 | r5385 | 07bdb9d43c3ef4ba |

All six compiler checkpoints and the GitHub workspace jobs were still running at this check. The firmware jobs passed. The earlier r5020 on 94b68f2 plus changes finished with 1,092 of 1,096 passing. Both architectures in both modes failed numbers-types.test.ts on the old snapshot. `git diff 94b68f2 ctk-refactor/02-js-compiler -- apps/js/test/numbers-types.test.ts` confirms the later mixed BigInt caller fix is present on the active head. I retained the [earlier failure receipt](../../CTK-JS-RESTRUCTURE-002--javascript-optimization-and-lowering/sources/js-optimizer-checkpoint.txt).

I committed the coverage and correctness addenda for Elixir, Mid, Scheme, CL, JVM and eBPF in go-go-parc. `git push origin HEAD:main` and `git ls-remote origin refs/heads/main` confirmed `7a098209bda1aec20c62c0723e5cf5a4014a5c19`. The unrelated vault files remain untouched.

## Step 12. Merge all six reviews on the explicit optimistic instruction

> merge optimistically, since those will all run again anyway, and we want to move on.

I checked each PR head against its submitted commit and changed each remaining child’s base to main after its predecessor landed. I used GitHub’s normal merge operation with the expected head SHA. The instruction above superseded waiting for the active checkpoints. I left the gate clients running. No gate or CI result is inferred from a successful merge.

| Review | Commit on main |
|---|---|
| [#92](https://github.com/go-go-golems/compiler-toolkit/pull/92) | `8727b664a15e2be77a857d524d69a8209d3f67f7` |
| [#93](https://github.com/go-go-golems/compiler-toolkit/pull/93) | `29672cfb754e6ea453a2ea14032c1403bcc30c64` |
| [#94](https://github.com/go-go-golems/compiler-toolkit/pull/94) | `6b9c87734bffbf2e60b842c59d1566bfd787c5ef` |
| [#96](https://github.com/go-go-golems/compiler-toolkit/pull/96) | `53ad03d0379bb8e06579877e2eeae80e93f65c48` |
| [#97](https://github.com/go-go-golems/compiler-toolkit/pull/97) | `9936680ebd96139d0a986579095c79129b398b38` |
| [#102](https://github.com/go-go-golems/compiler-toolkit/pull/102) | `f5dfe78036c04fd1433ab014996f08fc3d7f0a87` |

`git fetch origin main` returned `f5dfe78036c04fd1433ab014996f08fc3d7f0a87`. I ran `git merge-base --is-ancestor` for all six submitted heads against origin/main. All succeeded. `git rev-parse 'origin/main^{tree}' 'e366ad4^{tree}'` printed `07bdb9d43c3ef4bab780876f2e0d2bd31cdcfdba` twice. This is also the tree submitted as r5385. [The post-merge GitHub run](https://github.com/go-go-golems/compiler-toolkit/actions/runs/49178461216) was queued at verification time. The change was merged before validation finished.

The local integration history reached `764ab7a` via separate commits from the review stack. `git diff --shortstat origin/main HEAD -- ':!ttmp'` showed no tracked changes outside the ticket tree. I retained the original history under `ctk-refactor/integration-history` and based the local landing notes on the merged main tree. This keeps the earlier receipts accessible without bringing the duplicate implementation commits into future changes. The untracked native Elixir files and unrelated work remain in the checkout.

## Step 13. Run the native Elixir and SICP systems, then merge the language updates

The implementation continued on f5dfe78. The latest integrated tree is 0a52d74. This integration log records the shared evidence and the user’s change of priority.

### Prompt Context

“are you working on other thingsin parallel too?”

“start scheme + lisp in parallel, might as well. in fact scheme would be cool to be serious about it, i would like to compile SICP with this”

“is there a specification / validation suite to cover scheme spec coverage”

### What I did

Split Scheme and Common Lisp into separate branches with their own agents. I selected the [textbook inputs](../../CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/index.md), wrote the driver, verified source hashes, ran Guile comparisons and checked the Chibi denominator. Merged Elixir #104 (1a6f87b), Common Lisp #105 (b4ec399), the JVM and C verification repairs #106 (5adf90f) and Scheme #107 (0a52d74).

### Why

Broader program tests must coexist with a specification suite. Only a fraction of R7RS is exercised by the textbook.

### What worked

All 55 SICP programs agreed with Guile via Mid, Wasm and native x64. This includes both evaluators and the compiler generating a factorial program which the register simulator executed. Scheme passed 47 in each mode. 127 original ANSI expressions agreed with SBCL. The two groups of project reports were committed and pushed in go-go-parc as 17d17d2 and e4bf727.

### What didn't work

The shared clients printed `gate: the connection closed`. `npm run -s gate -- explain r5466` confirmed the request was still live. Reattached nine tmux clients with `npm run -s gate -- wait ID`. The repaired failures are described in the JVM and Mid logs. In the Scheme worktree `npm run -s gate -- plan checkpoint --base 5adf90f` failed with `unable to create temporary file: Read-only file system` until allowed to write Git objects. `git -C /tmp/ctk-landing-notes rebase origin/main` reported a content conflict in CTK-MID-001/log/01-design-diary.md. Kept both verification entries in 6e2803a.

### What I learned

The Chibi selection reproduces exactly from the full file with SHA-256 1d712e27d81f7a04c2efefb004d786db512c4855bc6028100990501564810be5. It covers 27 out of 986 plain sites, with 347 reviewed. Counts of specialized test forms are separate.

### What was tricky to build

The SICP publisher sources contain different versions of procedure definitions. The selected evaluator must bind the original host apply before defining its own apply. A chapter-wide load would also enter interactive loops.

### What warrants a second pair of eyes

Native AArch64 results remain pending. Do not infer a full-language pass from selected programs or treat a disconnected client as a failed test.

### What should be done in the future

Check r5551 for Scheme, r5541 for Common Lisp, r5538 and r5544 for repairs, and r5466 for the broader compiler tree. Earlier unrelated checkpoints still have their own clients.

### Code review instructions

See the final local Scheme [receipt](../../CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/sources/final.txt), the chapter counts in final.jsonl and the [Elixir timings](../../CTK-ELIXIR-002--native-elixir-compilation/sources/ctk-elixir1.jsonl).

### Technical details

`npm run -s gate -- checkpoint --base 5adf90f --suites test/apps/scheme,typecheck/apps/scheme,test/tools/gate,typecheck/tools/gate --no-supersede` submitted 51 items in r5551. The branch changes only the Scheme workspace, gate configuration and ticket evidence.

## Step 14. Audit the merged clients and separate missing evidence from failed assertions

Merged 5490a1b into the isolated integration worktree at 66c4e31. Commit f7db2f0 records the Lisp and Scheme handoffs.

### Prompt Context

“ok, how we are doing big picture?” and “ok, what do you suggest next?”

### What I did

Compared the current code with all ten roadmap rows. Followed JS from source and listings through Ign and TJS. Reviewed Typed graph and pipeline ownership, both browser adapters, the Mid program builder and the native Elixir session. Reviewed the runtime owner’s term experiment, native differential and allocation evidence. Wrote sources/integration-review.md.

### Why

The original design describes intent. The active source and client tests show which interfaces actually survived.

### What worked

`git diff --name-status origin/main..HEAD -- apps packages tools .gate.d` was empty. The cross-host receipts for r5541 and r5551 passed. Verified the publications on go-go-parc origin/main including 17d17d2, e4bf727, 23fc036 and 8517868.

### What didn't work

`npm run -s gate -- wait r5175` and `npm run -s gate -- wait r5182` ended with `timed out after 80.0 min on uu, attempt 2`. The outstanding x64 counts were 77 and 63. `npm run -s gate -- link --help` returned `gate: --help: no such file or directory`. Used the link example in the gate manual. `ls /tmp/_third_party/qjs-run` returned `No such file or directory`. Used the previously populated ticket data directory for the public API checks.

### What I learned

The JS suite on arm64 completed in both older checkpoints. The JS compiler run also passed the benchmark programs, GC stress and ladder on both hosts. The two timeouts cannot be reported as green.

### What was tricky to build

The older compiler and architecture PRs have distinct source trees. The new request tests the merged sources and cannot retroactively pass an old verdict.

### What warrants a second pair of eyes

Check the results of r5572 and r5568. The old integrated tree r5466 contains the JVM failure which led to #106. Keep the verification of that change separate.

### What should be done in the future

Collect the remaining distributed results. Prioritize direct-call analysis only after a measurement and a separate implementation decision.

### Code review instructions

Review the source paths in sources/integration-review.md. Cross-check the numeric cases in the local emission suite and the count in the final receipts.

### Technical details

Ran `npm run -s gate -- test --here --base 1aa481b --suites js/emission,js/flow,js/link,definitions/session,rtq/bindings,rtq/terms,rtq/sources,rtq/collector,task/hosts,task/program-js,test/apps/typed,test/apps/elixir,test/packages/mid,test/packages/run,test/packages/workbench,typecheck/apps/elixir,typecheck/apps/typed,typecheck/apps/js,typecheck/apps/workbench` and `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 1aa481b --suites definitions/dist,definitions/quickjs,task/program-c,test/apps/workbench,test/packages/toolkit,typecheck/packages/toolkit,test/tools/gate,typecheck/tools/gate` in tmux. These requests are independent of the 220-item x64 run. `npm run -s gate -- checkpoint --base 1aa481b --suites test/apps/js --arch x64 --no-supersede --detach` submitted r5572. A ticket-only override projects the observed throughput of 139 completed items over 120 minutes onto the current suite. The scheduler accepted it and the link was removed. The wait client runs in tmux ctk-r5572.

The first `docmgr doctor --ticket CTK-ROADMAP-001` reported `missing_related_file — related file not found: repo://apps/js/src/whole.ts`. Updated seven document relations across five designs to the actual linking, specialization, inline cache and runtime files. Preserved the historical descriptions. `git diff --cached --check` flagged `sources/integration-review.md:45: new blank line at EOF.` Trimmed it and repeated the check. The remote JS request was listed with 220 items on tree 18d8309cdfd4de0f.

## Step 15. Reconcile the two integrated checks with earlier remote checkpoints

The final scoped checks were run on the merged implementation. Preserve the two older x64 timeouts alongside two independent remote checkpoints and keep the narrower merged-tree rerun identifiable.

### Prompt Context

Complete consolidation. The JS suite is also running independently on uu with the ticket timeout.

### What I did

Recorded the two local receipts, copied r5162 and r5385 into the parent, renamed the r5175 and r5182 receipts to keep the original worktree files intact, and closed the five remaining implementation tickets with the measured handoffs.

### Why

These requests cover different source trees. A successful suite inside a failed request is useful evidence for the covered change. The request retains its failure.

### What worked

The handoff run finished 73 of 73 after 34:50. The public API selection finished 60 of 60 including the distribution and QuickJS probes. r5162 passed 656 of 656. The r5385 results include successful JS tests across both hosts.

### What didn't work

`npm run -s gate -- wait r5385` reported `FAIL  checkpoint ctk-refactor/11-coverage (r5385)`. Failing suites were test/apps/c, jvm/jtreg and jvm/openjdk on x64. The JS link and RTQ source and collector jobs needed the scheduler's second attempt on the local handoff run.

### What I learned

The merged JS path now calls ctk-run/instance. Its intact client behavior therefore needs fresh evidence even with earlier JS suites passing.

### What was tricky to build

A count of completed gate items is different from the number of Node test cases inside a job. The handoff selection has 73 items, including a single job covering 68 collector tests per mode.

### What warrants a second pair of eyes

Review the timeout history and the remaining r5572 request. Earlier r5385 is a useful two-host comparison before native Elixir moved the JS host.

### What should be done in the future

Track r5544 for the separate C and JVM repairs and r5572 for the full x64 JS request.

### Code review instructions

Read sources/handoffs.txt and sources/public-api.txt before comparing the earlier remote summaries. The coverage inventory in 8f35828 explains the difference between paths and executed Test262 observations.

### Technical details

`npm run -s gate -- test --here --base 1aa481b --suites js/emission,js/flow,js/link,definitions/session,rtq/bindings,rtq/terms,rtq/sources,rtq/collector,task/hosts,task/program-js,test/apps/typed,test/apps/elixir,test/packages/mid,test/packages/run,test/packages/workbench,typecheck/apps/elixir,typecheck/apps/typed,typecheck/apps/js,typecheck/apps/workbench` and `npm run -s gate -- test --here --base 1aa481b --suites definitions/dist,definitions/quickjs,task/program-c,test/apps/workbench,test/packages/toolkit,typecheck/packages/toolkit,test/tools/gate,typecheck/tools/gate`. The JS results in r5385 include all 17 benchmark and 11 program comparisons in each listed mode.

## Step 16. Merge consolidation and the Common Lisp inventory

The implementation review and the two code workstreams now have separate branches. The time-consuming remote checks retain their own tmux clients.

### Prompt Context

“merge all PRs as they go and you think is reasonable”

### What I did

Opened #110 at 243340e and merged it as d244af5. The roadmap report was pushed to go-go-parc in 8f83d13. Opened #112 at c2fd0f8 and merged it as 5b1d2ad. Verified each merge as an ancestor of origin/main and advanced the local checkout by fast-forward.

### Why

The user wants to integrate finished work while repeated cross-host checks run. Verified local behavior and looked for review findings before merging.

### What worked

The #110 planner reported zero demands. The CL full inventory and 91 tests per checks mode passed on x64 in the final local run. The CL-004 and CL-005 reports were pushed as 2f708b4 and fcece53. No outstanding review threads on either PR at merge.

### What didn't work

The first `npm run -s gate -- plan checkpoint --base origin/main` for #110 failed at `git -C /tmp/ctk-landing-notes add -A` with `error: unable to create temporary file: Read-only file system`. Running the same planner with permission to create the Git snapshot succeeded.

### What I learned

The Common Lisp inventory distinguishes 232 directly matched original bodies, 17 matches depending on specialized helpers, one unverified printed acceptance and 21,579 source refusals. The 97-form index is syntactic evidence.

### What was tricky to build

The restored HyperSpec lives in the primary checkout. Used its symbol map to resolve all 97 local reference links from the isolated CL worktree.

### What warrants a second pair of eyes

The Scheme PR review found an unused variadic procedure whose rest argument was missing. See 763ce9-j2 and fix f1d8ecf. The review thread was resolved after the regression passed.

### What should be done in the future

Collect the corrected Scheme gate r5672, the CL gate r5668, the timing lane r5651 and the full JS selection r5572.

### Code review instructions

Compare the per-name ledger to the HyperSpec index in CTK-COVERAGE-001. The three CTK fixtures for 32 missing operations are separate from ANSI successes.

### Technical details

The final CL checkpoint was `npm run -s gate -- checkpoint --base origin/main --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede --detach`. Its pre-selector predecessor was r5659. The JS deadline change is still a ticket-only setting.

### Review and integration of the Scheme branch

I pushed the corrected local evidence as `210442f` and updated #111 with its 82 cases per mode and the corrected r5672 submission. The local run passed 15/15. I verified that the reviewed head matched `210442f50f68dfbb52b3e63ecac05bed0eeceacc` and there were no unresolved current review findings. Merged as `05f5e6a` and fast-forwarded both main and the documentation branch. A repository query for open PRs returned an empty result after these merges. The subsequent documentation work records any delayed scheduler results separately.

### Completed distributed receipts

After `e4ff457` the CL r5668 checkpoint completed on tree `5119e9d689641575`. The earlier CL r5659 finished 17/17, with 88 tests per mode per host. The new 17/17 includes all 91 tests per mode on uu and bling plus successful typechecking. The CTK-CL-005 sources contain r5659.txt and CTK-COVERAGE-001 contains cl-r5668.txt. The original Chibi baseline r5559 and full implementation r5568 also passed on both hosts. CTK-SCHEME-004 now has its final integration task checked and both tickets have their receipts.

`docmgr doctor --ticket CTK-SCHEME-004` reported `unknown topics value(s): frontend (3 docs)`. I registered this existing topic in ttmp/vocabulary.yaml with `docmgr vocab add --category topics --slug frontend --description 'Compiler frontends, source language semantics and translation to intermediate representations'`. Repeating the doctor command returned `All checks passed`.

## Step 17. Close the roadmap with the final JavaScript and Scheme checks

The final merged-code observations for this review have returned. The three feature PRs are merged, and the last documentation update consolidates the receipts and the follow-up design.

### Prompt Context

“merge all PRs as they go and you think is reasonable”

### What I did

Saved the r5572 and r5672 verdicts. Updated the roadmap, closed the parent task etgt and revised the published reports for JavaScript, Common Lisp and Scheme.

### Why

The longer JS selection completes the evidence missing from the two timeout receipts. Cross-host Scheme checks must include the variadic fix.

### What worked

`npm run -s gate -- wait r5572` exited 0 in 117:43 on 18d8309cdfd4de0f. All 220 items ran on x64. Checks off passed 769 and checks on passed 662 with 14 skipped. `npm run -s gate -- wait r5672` exited 0 on 52b531958eb3b604 after 78:04 with 25 of 25, including 82 Scheme cases per mode on each host.

### What didn't work

The earlier broad r5385 remains failed. Its unrelated C and JVM repair selection r5544 is separate from the successful JS and language selections. The controlled Scheme timing also showed a regression in three of four examples.

### What I learned

A verified smaller program can still take longer. In r5694 the SICP compiler example took 487.06 microseconds against 189.46 before the change. The dynamic profile counted 6,079 tail transfers.

### What was tricky to build

The scheduler reports provisional items before the job exits. I waited for the actual ledger before counting either request as passed.

### What warrants a second pair of eyes

The negative timing result is reproducible. The proposed CTK-RUN-001 runtime experiment has not been implemented. No claim of all-target or full-language conformance follows from the scoped checks.

### What should be done in the future

Keep the native runtime work separate. Return to CTK-COVERAGE-001 for broader per-language reference mapping.

### Code review instructions

Review the new entries at the top of ROADMAP.md, then open the ticket-specific receipts. The first implementation checkpoints and the earlier failure evidence remain for historical comparison.

### Technical details

e4ff457 and e36f74b record the previous merges and remote receipts. b0a3494 and 49061b8 record the performance study. The go-go-parc update was committed and pushed at 94c137f8d0f7ad8caeb16b23bec72d7e4ae3a378. The remote main ref matched.
