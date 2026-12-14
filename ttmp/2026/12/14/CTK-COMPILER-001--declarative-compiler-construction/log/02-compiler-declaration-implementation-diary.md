---
Title: Compiler declaration implementation diary
Ticket: CTK-COMPILER-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation history, decisions and Gate evidence for the compiler declaration worktree.
LastUpdated: 2026-12-14T12:06:21.226818178-05:00
WhatFor: Review the stage API, application migrations and verification commands.
WhenToUse: During review and when extending one of the four declarations.
---

# Compiler declaration implementation diary

## Step 1. Establish one declaration for computation, metadata and help

I started in a dedicated worktree at `207a9bd` with the four existing compilers. Their graph already owned the only authoritative dependency list and the callback cache. The shared work was to make the topology and the intended outputs accessible before requesting a result.

### Prompt Context

**User prompt (verbatim)**

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation.** Implement CTK-COMPILER-001 on `ctk-arch/compiler` and coordinate the public contract with the language and Workbench clients.

**Inferred user intent.** Make authoring a new compiler and inspecting it from another tool follow the same composable API. The subsequent preference for fluent definitions prompted a second pass over the prototype.

**Commits.** `8adc1d5` introduced the typed projection. `169fd9f` replaced the projection with stage handles. `79ee556` exported `Documented` for application-defined objects.

### What I did

- Ran `npm install --offline --ignore-scripts --no-audit --no-fund` and `docmgr doc add --ticket CTK-COMPILER-001 --doc-type log --title 'Compiler declaration implementation diary'`.
- Probed `node --conditions=ctk-source --input-type=module -e "import {tk} from '@go-go-golems/compiler-toolkit'; let g=tk.graph('probe').node('a',()=>7); console.log(g.names,g.stageNamed('a').help(),g.runs('a'),g.get('a'))"`. The existing graph exposed `[ 'a' ] { summary: '' } 0 7`.
- Added the handle, export, type and runtime tests and revised `packages/toolkit/docs/guide.md` along with the public signatures.
- Shared commits with both clients. Reviewed how help callbacks, cache ownership and key inference interact. Replaced the design sketch in section 3 with the implemented API.

### Why

Two arrays of metadata required every consumer to rejoin their contents with the stage definition. `stageNamed` already held the documentation object. The same object can expose the live assignment flag, completed call count and a detached dependency list. Filtering these handles selects output labels directly. There is no second graph or cache.

### What worked

- `npm run gate -- test --base 207a9bd --suites typecheck/packages/toolkit,test/packages/toolkit --detach` followed by `npm run gate -- wait r6181` passed all 17 items. Both modes reported 77 tests on uu and the type check passed.
- Ran `npm run gate -- link ttmp/2026/12/13/CTK-API-001--composable-compiler-api/gate` and `CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base 207a9bd --suites definitions/dist,definitions/quickjs`. The previous ticket defines the required jobs and keeps runner data outside the source checkout. Both items passed locally in r1, tree `cf851e51c091a3a4`, after the value export was added. See `log/gate-dist.log`. Ran `npm run gate -- unlink` afterward.

### What didn't work

- `npm run gate -- plan test --base 207a9bd --suites test/packages/toolkit | head -22` failed inside the sandbox with `error: unable to create temporary file: Read-only file system`. Gate snapshots the worktree in Git. Reran with approval for access to the protected index.
- `npm run gate -- test --base 207a9bd --suites test/packages/toolkit --detach` initially failed with `gate: uu unreachable: ssh: connect to host uu.local port 22: Connection timed out`. Retrying with type checking included reached uu.

### What I learned

The concrete result type belongs to `get` at a literal key. Iterating over a mixed set of endpoints gives a union. Keep display policy with the caller. A minimal JavaScript private-field probe returned `true []` after changing the underlying state. QuickJS then exercised the real handle implementation including private fields.

### What was tricky to build

The handle must be live, but reads of its dependencies must be safe to edit from JavaScript. The node copies its dependency array at construction and the handle copies it again on access. One runtime case mutates both arrays, forces a help callback to throw if accidentally invoked, and checks that demand still resolves in the original order.

### What warrants a second pair of eyes

Review the distinction between live handles and detached arrays. A UI that saves handles across revisions will see current counters. It must save numbers if it wants a comparison.

### What should be done in the future

Migrate Typed and Halide, then Query and miniKanren. Exercise the same methods with real data and compare an edited instance to a fresh one.

### Code review instructions

Read `packages/toolkit/src/stages.ts` next to `packages/toolkit/test/definitions.test.ts` and `types.test.ts`. Check the `@ts-expect-error` case for a nonexistent output. The manual example in section 15 demonstrates a contextual help callback.

### Technical details

An output is a property of the existing definition. `g.stageNamed('opt').output('Optimized program').doc(spec)` returns the same handle on each chained call. The inspection methods expose no producer, cached value or version. `get` and `set` still use the original typed stage graph.

## Step 2. Put two dissimilar compilation routes under real demand

Typed needs replayable optimization and a custom RV32 backend. Halide needs one scheduled plan for repeated pixel buffers as well as a real lowering to Mid. Both have editable inputs and outputs with different owners. A cold declaration preserved the full computation graph in each case.

### Prompt Context

**User prompt.** See Step 1. The request for composable definitions guided the route choices.

**Assistant interpretation.** Use the same graph handles to offer real outputs and explain exactly which computation each one triggers.

**Inferred user intent.** A consumer can discover what a compiler provides and choose one result without paying for every other result.

**Commits.** `4986535` for Typed and `7d58530` for Halide.

### What I did

- Added help to the Typed graph and all nine stages. Marked initial and optimized Typed IR, selected RV32 IR, image and listing as outputs. Exported the existing `resolvePlan` and `TypedPipeline` through the browser entry so editors can work with pre-filter occurrence IDs.
- Split Halide into a host-independent `browser.ts` entry, an assembly extension and the existing native session. The callable `direct` endpoint closes over a plan and invokes `execute` for each input buffer.
- Used typed chained declarations for `withAssembly`. Both `x64` and `a64` consume `mid` and each calls `compileMid` with a private IR clone and verification enabled.
- Ran `npm install --offline --ignore-scripts --no-audit --no-fund` after declaring the direct backend dependency. The lockfile changed by one dependency line.

### Why

Putting backend imports into the browser entry would force the bundler to resolve both assembly targets when a caller only needs a pixel function. Adding the optional extension once at the main entry keeps both targets composable. Native execution remains an explicit host session with a closer.

### What worked

`npm run gate -- test --base 207a9bd --suites typecheck/apps/typed,typecheck/apps/halide,test/apps/typed,test/apps/halide --detach` and `npm run gate -- wait r6187` passed 21 items on tree `b4b10c60204c0e5d`. Typed reported 40 tests in its configured checks-off mode. Halide reported 18 in each mode on both uu and bling. Both type checks passed.

- The existing Typed replay test still reused four passes after disabling `4:fold` and executed the remaining three. Reading optimized results left the RV32 stages cold. Replacing the project started a new optimizer session. The fresh and edited modules agreed in the evaluator and their machine images passed the established oracle.
- The named Halide directional fixture produced its pinned output under inline and rolling schedules. Rolling reduced producer evaluations and reused the checked domain. Replacing the kernel and shape with the asymmetric fixture produced the expected output and agreed with a fresh graph. Both targets stayed cold.
- The impulse case ran both native targets against one cached Mid object, then a schedule edit rebuilt just the requested target. Existing native execution tests compared pixels with independent Halide results on both architectures.

### What didn't work

No implementation failures occurred in this request. The exposed assembly endpoints generate text. The existing `nativeSession` remains the behavioral check for host execution and uses the same backend on a private copy.

### What I learned

The dependency between a plan and executable code does not include the frame buffer. Invoking a saved function twice made this visible. The second invocation did not alter the first result.

### What was tricky to build

The browser entry has to avoid static imports of `native.ts`. Deferring a graph callback would still leave that module in the bundler's dependency graph. The optional assembly extension preserves the inferred typed key set by keeping the result of each chained `node` call.

### What warrants a second pair of eyes

Review the native session lifecycle, the scope of the optional assembly imports and the distinction between a cached plan and one invocation's buffers. The IR comparison checks preservation of one borrowed input across backend calls. It makes no assumption about generated assembly identity.

### What should be done in the future

Integrate the browser entry into Workbench with the coordinator. Apply the same contract to Query strategy edits and miniKanren search limits.

### Code review instructions

Read `apps/typed/src/compiler.ts` with `test/replay.test.ts`, then `apps/halide/src/browser.ts` and `assembly.ts` with `test/pipeline.test.ts`. Read `apps/halide/src/index.ts` last to see the host boundary.

### Technical details

The optional extension mutates the supplied graph just as `node` does. Keep its return value for the TypeScript type that contains `x64` and `a64`. The original handle references still observe the same graph state.

## Step 3. Edit the plan selection without recompiling unrelated stages

A query planner may need to compare entire plans. A search client may want to run one plan repeatedly with different limits. I implemented these two cases using separate inputs and independent demand, then checked that the results stayed meaningful across actual edits.

### Prompt Context

**User prompt.** See Step 1. The user placed special emphasis on sound interfaces and requested substantive implementations.

**Assistant interpretation.** Demonstrate a policy change that actually selects a different join plan. Compare independently compiled alternatives with real ordered results and test bounded recursive search.

**Inferred user intent.** The stage contract should make the dependencies of a compiler edit observable while leaving each language in control of semantics.

**Commits.** `ea100c7` retained literal handle keys. `f2158c4` migrated Query. `b465ccd` migrated miniKanren.

### What I did

- Tightened the type of `g.stageNamed('twice').name` to the literal `'twice'`. The type test checks that `g.get(handle.name)` still gives a number. Iteration correctly gives a union.
- Replaced the captured Query file and option object with graph inputs `file` and `policy`. The constructor captures initial primitive values once. Shared `tk.param` controls now supply the CLI's validation, strategy defaults, descriptions and the compiler's policy type.
- Consulted `apps/query/test/reference/uni.json` for a pair of queries with different winning strategies. Reused the established scaled corpus in all three Query test files and tested per-query and module scope on an explicit university database.
- Added miniKanren help and checked/specialized labels to the actual compiler. Exercised a recursive duplicate-producing query, answer and step bounds, and replacement with a finite relation whose tuples are pinned by the hosted reference.

### Why

The first query experiment from CTK-ARCH-002 changed the measured work but did not distinguish a different plan. The scaled university schema includes two queries whose sampled costs prefer different orders. `names_by_course` favors the optimizer, while `department_load` favors the syntactic order. A module-wide winner has to trade these choices off.

### What worked

- `npm run gate -- test --base 207a9bd --suites typecheck/apps/query,typecheck/apps/minikanren,test/apps/query,test/apps/minikanren --detach` and `npm run gate -- wait r6307` passed 33 items. Query reported 37/4 and miniKanren 51/51 on both native architectures.
- The first Query test landed in the differential file, which runs only with checks off. I moved it to the file the package explicitly exercises in both modes and added a source-position assertion. `npm run gate -- test --base 207a9bd --suites typecheck/packages/toolkit,test/packages/toolkit,typecheck/apps/query,test/apps/query,typecheck/apps/typed,test/apps/typed,typecheck/apps/halide,test/apps/halide,typecheck/apps/minikanren,test/apps/minikanren --detach` and `npm run gate -- wait r6321` passed all 71 items. Query now reported 37/5. Typed reported 40, the toolkit 77/77 and both architectures reported 51/51 for miniKanren and 18/18 for Halide. All five type checks passed.
- In the university case, scope changed the plan for `names_by_course` and its measured work on the same sample. The edited and fresh plans returned Bert, Ann and Cleo in that order. `department_load` returned Math 2 and Arts 1. Changing the year condition excluded every offering.
- The recursive search produced two occurrences of `again` with the same answer limit on both plans. A one-step budget stopped both after a single machine step. Changing to the split query rebuilt only the demanded plan until specialization was explicitly requested.

### What didn't work

No test failed during these requests. The first test location missed the checks-on invocation. Gate's per-mode counts exposed the gap and the second request confirmed the fix.

### What I learned

The `chosen` stage's evaluation of candidates can include temporary physical lowering even while the graph's `physical` node is cold. A cold final node alone cannot be interpreted as evidence that no candidate was ever lowered.

### What was tricky to build

File edits have a different invalidation boundary from cost edits. The test explicitly changes the file and reads an operator trace to make sure the new name appears. Parsing stays cached. Replacing the SQL then invalidates the syntax and all its demanded consumers.

### What warrants a second pair of eyes

The CLI now obtains its allowed values and default from `policyParams`. A supplied policy replaces the previous policy. If a caller needs partial updates it should merge its own known input first.

### What should be done in the future

Record the measured callbacks and the new declaration pattern in the implementation tutorial. Hand off final integrated verification to the coordinator.

### Code review instructions

Compare `apps/query/src/compile.ts` against `test/checks.test.ts` and the pinned costs in `test/reference/uni.json`. Then read `apps/minikanren/src/compile.ts` and `test/recursive.test.ts` together. The existing executor still owns search limits and answer order.

### Technical details

The two strategies remain `tk.choose` with function or module scope. Cost comparisons retain the seeded sample and existing alternative order. `QueryPolicy` is inferred as `Partial<Settings<typeof policyParams>>`, so callers can omit a setting and use the declaration's default.

## Step 4. Reproduce the four edit sequences and publish the tutorial

I recorded complete edit sequences using public graph methods. The tutorial connects those observations with the declarations in source. It explains why a repeated search may yield a different result even when no producer ran.

### Prompt Context

**User prompt.** See Step 1 and the original instruction to provide detailed intern-facing material.

**Assistant interpretation.** Give a new contributor a repeatable, runnable way to observe all four graphs and explain the difference between compile-time decisions and runtime work.

**Inferred user intent.** Validate composability on the actual compiler entry points and leave a reviewable record of what each edit did.

**Commit.** `9641cb3` contains the demand study, Gate configuration and evidence. This final documentation change adds the tutorial and ticket handoff.

### What I did

- Added `scripts/01-demand.mjs` and `gate/78-declarations.ts` inside this ticket. The study checks each expected result and records the producers that completed during each demand.
- Ran `npm run gate -- link ttmp/2026/12/14/CTK-COMPILER-001--declarative-compiler-construction/gate` and `npm run gate -- link ttmp/2026/12/13/CTK-API-001--composable-compiler-api/gate` to reuse the existing distribution and QuickJS job definitions alongside the tutorial.
- Ran `CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base 207a9bd --suites definitions/dist,definitions/quickjs,compiler/demand` in tmux. Saved the verdict as `log/gate-routes.log` and the demand job's application output as `log/01-demand.txt`. Removed both local links with `npm run gate -- unlink`.
- Created the reference with `docmgr doc add --ticket CTK-COMPILER-001 --doc-type reference --title 'Building and editing compilers with live stages'`. Related the production files to the tutorial, linked it and this diary from the ticket index, updated the changelog and checked all four tasks.

### Why

The full tests verify behavior on real programs, images, relations and databases. The additional compact example exposes the exact stages rerun after a single edit. This makes the dependency boundaries easier to review.

### What worked

- Gate's local r1 on `46e5e9f81c246da0` passed all three jobs in 24 seconds. The demand study recorded no producer work during the repeated read in each compiler. Typed reran just `optimized` on the pipeline edit. Halide reran `plan` and `direct`. Query reran `chosen` and `physical`. miniKanren ran only `specialized` after the checked plan was already available.
- Ran `npm run gate -- plan checkpoint --base 207a9bd --suites typecheck/packages/toolkit,test/packages/toolkit,typecheck/apps/query,test/apps/query,typecheck/apps/typed,test/apps/typed,typecheck/apps/halide,test/apps/halide,typecheck/apps/minikanren,test/apps/minikanren`. The scoped plan reached the five type checks and seven package and architecture combinations.
- Ran `npm run gate -- checkpoint --base 207a9bd --suites typecheck/packages/toolkit,test/packages/toolkit,typecheck/apps/query,test/apps/query,typecheck/apps/typed,test/apps/typed,typecheck/apps/halide,test/apps/halide,typecheck/apps/minikanren,test/apps/minikanren --detach` and `npm run gate -- wait r6350`. The narrowed checkpoint passed on tree `a565f40e9374e88a`. All 71 items were already proven by r6321. No items ran again.
- `docmgr doctor --ticket CTK-COMPILER-001 --stale-after 30` reported all checks passed. `git diff --check` was clean.

### What didn't work

There were no failures in this step. The individual worktree checkpoint deliberately covers only the modified workspaces. The coordinator will run integration against the combined tree.

### What I learned

A repeated miniKanren request with a larger answer limit returned a second identical solution without invoking a producer. The graph caches the compiled plan. Each search creates its own state. The measured update is a useful distinction for anyone building a viewer.

### What was tricky to build

The local and remote Gate requests have separate identifiers. Each local request was r1. I retained both tree hashes and their logs so the two local verdicts can be distinguished. The script lives under `ttmp`, so the ticket suite declares it as an additional input.

### What warrants a second pair of eyes

Check that the tutorial's result table matches the script log, especially the distinction between assigned inputs and rerun computations. Check that the browser bundle uses the Halide subpath.

### What should be done in the future

The coordinator owns final integration with the other branches and any repository-wide PR verdict. Keep the ticket active for integration review.

### Code review instructions

Start with `reference/01-building-and-editing-compilers-with-live-stages.md`. Compare its typed excerpts against `apps/halide/src/browser.ts` and `assembly.ts`. Use `scripts/01-demand.mjs` to reproduce the table through the ticket's Gate job.

### Technical details

The script snapshots `stage.runs` before a request and compares the values immediately afterward in declaration order. It records stage identities, with no claims about execution order or elapsed compiler time. The displayed run counts remain independent of target code timing.
