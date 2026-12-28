---
Title: Diary
Ticket: CTK-GRAPHICS
Status: active
Topics:
    - js
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T11:19:46.691937356-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 2026-12-28 · Assign compiler ownership

**Request**

> perfect. Create the tickets, you can group I think F12-GPU-VECTOR, F12-NOISE-RENDERER  and CTK-GRAPHICS-GPU + CTK-GRAPHICS-PARTITION. CTK tickets in CTK (look if we need to merge some PRs first), F12 tickets here.

> ok, merge both.

> you can turn it from draft into ok

**Investigation**

The first gh pr list returned "error connecting to api.github.com".
Retrying with network access showed two relevant PRs. An unquoted
GitHub contents path also produced "zsh:6: no matches found". Quoting
the query exposed apps/shader/src. The search for CTK-FX was inconclusive.
Do not assume the compute compiler implements that project.

**Decision**

Merged #149 at 72420a1 and marked #148 ready before merging at
74a0bd2. Verified both heads with git merge-base --is-ancestor against
origin/main. Both PRs had two successful GitHub checks. The draft
noted an SSH issue with the shared gate. No full gate rerun here.

Begin with Clunk in F12-OS book/kern/devloop/host/noise-figures.js and the parser in host/noise-draw.mjs. At half level, moving the origin from 800 to 801 changes the screen coordinate from 840.5 to 841.5 without recomputing the 6.5 offset. The attached guide explains the original experiment. This ticket owns the shared frontend. The sibling tickets own executable backends.

This is planning work. See the task list for implementation.

The copied Clunk probe matched sources/graph.txt byte for byte on 74a0bd2. All three compiler tickets passed docmgr doctor.

## Step 1: Locate the frontend and define a joint experiment

The Clunk line at x = 247 moves along the y axis by 13 times the level.
A compiler can separate that movement from the geometry of the line.
A driver can independently verify the resulting coordinates.

### Prompt Context

**User prompt (verbatim):** "ok, do both, design doc (+ 1 deepseek review, it's fine), then implement, with commit + diary, then vault report when done."

**Assistant interpretation:** Update the compiler guide with the driver fixture
and implement the frontend after the joint design review.

**Inferred user intent:** Support multiple execution paths from one drawing
while preserving all pen effects.

### What I did

Read F12-OS revision babf51c files book/kern/devloop/host/noise-draw.mjs
and noise-figures.js. Inspected CTK 1b77b38 including apps/circuit/src
and apps/js/src/front. Updated design-doc/01 and incorporated the single
DeepSeek newcomer review in sources/deepseek.md.

### Why

The existing generator retains JavaScript control flow. Rebuilding control
flow would add another place where callback timing could diverge. Keep
executable control flow and associate it with an inspectable site list.

### What worked

A Node source-mode import printed "Program function" for Acorn parse
and tk.graph. A second probe parsed the actual catalog with
ecmaVersion:2022 and locations:true. Passing the whole tree through
apps/js/src/front/scopes.ts analyze returned root, scopeOf, fnOf, refs,
holeChecks and annexB. children(tree).length was 1.

### What didn't work

git ls-files | grep -Ei 'ctk-fx|/fx/' produced no matches. I cannot
attribute any code here to CTK-FX. The reviewer could not tell where
the compiler ended or which examples had run. I added status, site
identity, output types and scope boundaries.

### What I learned

The existing JavaScript app resolves lexical bindings including
captured references in arrows. I chose it over Circuit because its
resolver can distinguish two bindings with the same name.

### What was tricky to build

The endpoints can be transformed exactly, while the real pen vibrates
intermediate points. The guide makes the boundary explicit.

### What warrants a second pair of eyes

Check that the independent driver fixture uses the same coordinates.

### What should be done in the future

Implement and check the graph without changing the F12 release pipeline.

### Code review instructions

Read noise-figures.js lines 403–458 beside the guide. Reproduce the
probe with node --conditions=ctk-source on scripts/01-graph.mjs,
passing the absolute CTK root directory.

### Technical details

Half level yields local y coordinates 40.5 and 92.5. With origin 800
the endpoints reach 840.5 and 892.5. The extra six strokes depend on
a strict comparison with 0.03.

## Step 2: Preserve call order and follow Echo's helper arguments

The first catalog run revealed a missed dependency in a nested
function. I followed the caller's parameters back through the closure
and reran the whole drawing comparison. The new inventory exposed
both the delayed envelope and the clock in Echo.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Build the frontend, probe passive inspection
and count exact agreement before choosing a backend.

**Inferred user intent:** Give backend implementers executable evidence.

**Commit (design):** 044b179.

### What I did

Used the existing Acorn parser, lexical resolver and tk.graph. Added
apps/js/src/drawing.ts, focused tests and a differential harness in
scripts/02-catalog.mjs. The script takes a trusted F12 checkout as
its only argument. Each catalog gets fresh private state.

### Why

Keeping an ordered site table and executable branches avoids flattening
calls out of loops. Only a small set of read-only line samples qualifies
for reuse. Treat helper calls conservatively where opaque work remains.

### What worked

node --conditions=ctk-source --test --test-name-pattern=drawing
apps/js/test/drawing.test.ts passed both tests. The first complete
catalog run saw 248 call sites. It agreed with 12,347 pen and envelope
events, 305,457 Canvas actions after the pen and 3,106 scene actions.
The next representable level above .03 enabled six more strokes.

### What didn't work

npm run check -w apps/js reported "Property 'part' does not exist on
type 'Selection & { params: Readonly<{}>; }'." Replaced part with the
documented fn selection. See sources/check-first.txt and check2.txt.

node --conditions=ctk-source on scripts/02-catalog.mjs failed at
"assert(sites.some(s => s.geometry.includes("delayedLevel")))".
See first-catalog.txt. Echo passed q = p.lv(i * 0.17) to leg via s,
which the nested P function captured. I added the union of the
corresponding arguments at local arrow calls, preserving the opaque mark.

npm run -s gate -- test --base 1b77b38 --detach submitted r12552 for
the superseded first version. Its estimate was six hours for 41,786
items. I ran npm run -s gate -- cancel r12552 after the failure above.
No local workspace-wide tests were run.

### What I learned

A conservative dependency must remain visible to an inspector even
when the corresponding geometry cannot be reused.

### What was tricky to build

D maps a fixed line through an inline callback. Only a pure translation
by a known captured offset may cache the shifted array. Other closures
remain in source order.

### What warrants a second pair of eyes

The pen consumes point arrays read-only. A consumer that mutates those
arrays would not satisfy this contract.

### What should be done in the future

Make the change categories explicit and reduce the generated code size.
Review the runtime handoff separately.

### Code review instructions

Inspect sources/clunk.json and the matching line in sources/sites.jsonl.
Check the ordered branch tally in sources/catalog.txt. The source
revision and invocation are in Step 1 and the script header.

### Technical details

The two Clunk translation sites and eleven static lines are candidates.
These counts do not measure frame time. The generated catalog grew
from 52,198 to 55,841 bytes in the first version.

## Step 3: Reduce the generated source and check both host architectures

The initial backend put a method selector at every site. The real pen
already dispatches methods directly. I removed that extra table and
limited source edits to sites with a reusable geometry argument.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Leave a small, measurable frontend that
the hardware and Wasm teams can independently exercise.

**Inferred user intent:** Preserve existing drawing semantics without
committing to an execution target prematurely.

**Commit (code):** f29c8bf, first complete catalog comparison.

### What I did

Added source spans and classified edit, frame, instance, per-sample
and loop inputs separately. Generalized the translation proof to use
the captured variable's resolved identity and a literal scale. Added a
renamed-offset test, a nested helper and the existing palette fixture.
Ran the focused three tests and type-check, then repeated the catalog
script. All passed. See sources/focused.txt and sources/catalog.txt.

### Why

Each follow-up backend needs one source identity even when a loop
produces many effects. A loop iteration need not represent a vertex.
Dust emits a disc per iteration. The pen's indexed displacement uses
a sample position within a path. I recorded both independently.

### What worked

The final emitted source used 52,709 bytes versus 55,841 in the
first implementation and 52,198 for the trusted source. Site 5 in
HEADS/clunk has source interval [11367,11400), level-dependent local
points, palette-dependent paint and per-instance placement.
Running the same half-level Clunk twice reused the very same array.

Remote test r12567 passed three demands. Checkpoint r12571 reused all
three proofs. They were narrowed to task/drawing and typecheck/apps/js
using ticket-local gate/75-drawing.ts. The drawing tests ran on x64
and ARM64, type-check on x64. Config e14cacef6884. See sources/narrow-*
for commands' plans and verdicts.

### What didn't work

The original package request selected unrelated JavaScript pipeline
tests, including Test262, for a module none of them imports. The
narrow run intentionally excluded the full package, ladder, corpus and
language suites. No full gate is claimed. The gate also warned that
its server code revision differed from this checkout.

### What I learned

Direct source edits reduce generated source size by 3,132 bytes here.
This is a size measurement, not a browser speed measurement.

### What was tricky to build

The list of effects is not an execution trace. Exposing exact source
ranges lets each consumer resolve a site without conflating location
with the number of dynamic visits.

### What warrants a second pair of eyes

Keep the opaque label whenever helper analysis is incomplete. The
specialization proves the local line only. Its pen and palette may vary.

### What should be done in the future

Measure the candidate in the downstream rendering ticket, including
pacing and onset. Leave the F12 generator in place until then.

### Code review instructions

Use the index example. Inspect apps/js/src/drawing.ts translation,
record and emit. Check the adjacent-level count in the saved result.

### Technical details

To repeat the targeted request, npm run -s gate -- link the ticket's
gate directory. Use npm run -s gate -- test --base 1b77b38 --suites
task/drawing,typecheck/apps/js and substitute checkpoint after a pass.
Remove the local link after the run.

The first cleanup command, npm run -s gate -- unlink 75-drawing,
reported "gate: no .local link 75-drawing in .gate.d/ (75-drawing.local.ts)".
Giving the full 75-drawing.local.ts basename removed this ticket's link.

## Step 4: Archive the handoff and prepare the vault report

The drawing implementation and narrowed verification were committed
at 637b964. The ticket was closed after docmgr doctor passed. The main
session owns publication of the locally reviewed report.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Write a technical retrospective after closure.

**Inferred user intent:** Leave the evidence readable for the next backend team.

### Evidence and commits

The report follows the exact .03 threshold pair, nine samples and
the missed delayed dependency. I checked the counts against catalog.txt
and the dependency records against sites.jsonl. The scoped source
commits are f29c8bf and 637b964. No F12 source files changed in this
worktree. I did not publish or push.

### Noteworthy decisions or failures

The report distinguishes the compiler's source size and operation
comparisons from the unresolved cost of a live frame. See
sources/report-review.md for the local reading pass.

### Remaining requirements and next action

Parent session reviews the rendered report and publishes it in
go-go-parc. The implementation is available to the Wasm and GPU
tickets via the paths in the index.
