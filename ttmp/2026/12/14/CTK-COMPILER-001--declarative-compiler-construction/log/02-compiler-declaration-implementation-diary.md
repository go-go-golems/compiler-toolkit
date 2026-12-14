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
