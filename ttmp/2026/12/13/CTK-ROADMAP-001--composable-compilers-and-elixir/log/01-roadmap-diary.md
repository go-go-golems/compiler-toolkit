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
