---
Title: Implementation diary
Ticket: CTK-CL-010
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:21:01.940325374-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Fix the interface with reader and virtual machine

The starting point is 6c90fb0. The single-package compiler turns source into forms for a Mid calling convention. The persistent world needs one compilation per top-level form and lexical addresses that survive return. I took ownership of the transformation between occurrences and executable plans.

### Prompt Context

**User prompt (verbatim):**

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation:** Deliver the front-end ticket, coordinate VM consumption, and supply evidence for the coordinator's report and uploads.

**Inferred user intent:** Establish Common Lisp semantics explicitly enough that more than one backend can consume them.

### What I did

- Read `apps/common-lisp/src/resolve.ts`, `apps/hm/src/closures.ts`, `apps/scheme/src/core.ts` and toolkit stage graph examples.
- Used `docmgr doc add` and `docmgr task add` on CTK-CL-010. Shared `scripts/core-contract.ts` with CTK-CL-011 before either compiler or VM work.
- Checked the Common Lisp HyperSpec sections linked in the guide.

### Why

A captured lexical variable and a dynamic variable require different access even when source names match. Binding IDs avoid repeated symbol resolution during evaluation.

### What worked

The reader exposes occurrences and the VM can use one namespace of numeric binding IDs. A representative graph already exists in `apps/hm/src/index.ts` and `apps/hm/test/runtime.test.ts` demonstrates the extension and inspection operations.

### What didn't work

`ls apps/common-lisp/src/world` recorded `ls: cannot access 'apps/common-lisp/src/world': No such file or directory` before the implementation directories existed. `git diff --cached --check -- ttmp/2026/12/14/CTK-CL-010--common-lisp-semantic-compiler` reported `new blank line at EOF.` in the guide, index, diary and review notes. Removed the trailing empty lines. The first proposed signature took a heap. The VM designer confirmed that the compiler also needs the world's special declarations, so the draft now specifies a world.

### What I learned

The reader keeps only the current occurrence rooted. The lifetime contract must accompany the graph API.

### What was tricky to build

Program entry and nested lambdas need the same owner convention. Using lambda zero for the top-level form eliminates a separate scope representation.

### What warrants a second pair of eyes

Check special declarations in default expressions and lexical control transfers through a closure.

### What should be done in the future

Run the VM against these plans under collection stress. Document any API changes at the transition to execution.

### Code review instructions

Read the guide, then compare `scripts/core-contract.ts` with the CTK-CL-011 consumer. Review a closure whose parameter default captures an outer binding.

### Technical details

Word is a bigint. Lexical binding and lambda indices are numbers in separate arrays. A global SETQ can therefore carry a Word target without allocating a lexical binding.

## Step 2: Resolve names and verify capture plans

The implementation now produces typed, location-bearing Core expressions. I kept the closure plan outside the source resolver so a transformation can request analysis again. The underlying traversal checks lexical scope when putting together the plan.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Use the toolkit stage graph and keep semantic compilation independent of storage selection.

**Inferred user intent:** Establish a reusable base for later backend experiments.

**Commit (design):** c30efdd — docs(cl): specify and review lexical Core and the VM interface

### What I did

- Added `core.ts`, `resolve.ts` and `analyze.ts` in `apps/common-lisp/src/world/`. Kept the VM's contract unchanged.
- Implemented default visibility, dynamic declarations, mutually recursive function scope, explicit value contexts, lexical targets and tag indexing.
- Read Gate guide chapters 1 and 8 and the feature-test playbook. Probed `npm run -s gate -- plan test --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp`.

### Why

In a raw materialized syntax tree, a lexical read of a variable and a dynamic read have the same symbol. The resolver consults separate variable, function, block and tag maps. Numeric binding IDs identify declarations even when names are identical. Scope checking then needs only the set of visible IDs.

### What worked

The planner reported tree `4074741cb0c0` with Common Lisp tests for x64 and arm64 plus x64 typecheck. The reader's `Occurrence` has the fields expected from our design. VM implementation is a parallel task. This checkpoint records the implementation for integration, without a test verdict yet.

### What didn't work

- `rg -n 'kind\(|integer(Value)?\(|special\b|cl\(|\.package\(' apps/common-lisp/src/world/{world,heap}.ts` reported `rg: apps/common-lisp/src/world/world.ts: No such file or directory (os error 2)` while CTK-CL-007 was still in progress.
- `npm run -s gate -- plan test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` returned `gate: unknown argument --here`. Removed execution-only options for planning.
- The corrected plan in the sandbox returned `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. Repeated with approval for the planner's temporary index.

### What I learned

The source graph is reusable while world declarations remain fixed. A previously resolved plan cannot infer a new proclamation without rerunning resolution.

### What was tricky to build

Treating captured defaults like function bodies misses their narrower scope. Reserve a lambda's number before resolving parameters, then walk defaults before declaring their respective bindings. The analyzer follows the same order and refuses references to later parameter IDs.

### What warrants a second pair of eyes

Check that CTK-CL-011 uses `Expr.context` when deciding whether to save one or all results and matches the compiler's end-position tag index.

### What should be done in the future

Exercise the semantic graph, corrupt a plan to expose stale metadata and measure capture counts in sparse and dense use cases once reader and world code are ready.

### Code review instructions

Inspect `resolve.ts` functions `parameters`, `local` and `expression` beside `analyze.ts` functions `visit` and `walk`. The latter marks uses in an enclosing function when a child captures a grandparent binding.

### Technical details

Resolution extends maps when entering lexical regions. Analysis uses a stack of binding IDs with marks. Scope exit drops precisely the IDs above each mark. Result records are freshly allocated for bindings and lambdas, leaving the resolved representation independently inspectable.

## Step 3: Verify scope failures and compare closure sizes

I tested the resolver against the live World, Reader and Heap assembled in this worktree. I also checked the closure analysis against every subset of three parameters in a nested function. Three is the smallest parameter set with a possible gap between two referenced positions. Reversing source use order tests whether capture layout remains sorted.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Exercise the public graph as a compiler author and the Core output as a VM consumer.

**Inferred user intent:** Report a measurable result and its limitation.

**Commit (code):** 7119220 — feat(cl): resolve ordinary lambdas, values and lexical transfers into checked Core

### What I did

- Added semantic tests in `apps/common-lisp/test/world-compiler.test.ts`. Introduced invalid capture, assignment, lexical read, jump index and value-context metadata in test-owned plans. Each test expects the verifier to reject the particular defect.
- Added an explicit compile-time diagnostic for unexpanded reader syntax in operator position. Quoted syntax remains available as data.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` twice in detached tmux sessions `cl010-1` and `cl010-2`. The first run checked the initial ten semantic tests. The second covered the expanded set of eighteen.

### Why

The current VM consumes numeric lexical IDs. A stale plan can compile and type-check while addressing an unrelated activation. Corrupting a plan in its own test avoids changing the shared worktree's compiler while other tickets are integrating.

### What worked

| Log | Local request and tree | Result |
|---|---|---|
| `sources/test-1.txt` | r1, `a2e0deccebb8ca87` | PASS in 20 s, 19 items, checks-off 137, checks-on 137, typecheck OK |
| `sources/test-2.txt` | r1, `d2a98278b0b16e4d` | PASS in 18 s, 21 items, checks-off 157, checks-on 157, typecheck OK |

Both runs used x64, with the two named suites only. The aggregate counts include the rest of the workspace. The shared tree advanced during both runs, so these verdicts apply to the listed trees. The coordinator owns the integrated milestone checkpoint.

### What didn't work

No Gate failure. The dense layout retained three words out of three available. Selective capture gave no space saving for that case. The local summary reports aggregate wall time only. I could not recover a separate elapsed time for the new file from `rg -A16 'sparse and dense closures' /home/manuel/.cache/ctk-gate/gated/jobs/*/log`, which returned no match.

### What I learned

A sparse closure used one of three parameters. The graph extension returned field counts `[0, 0, 1, 1]` for a parent, intermediate and inner lambda plus the synthetic entry. The intermediate function receives the outer variable despite never reading it directly.

### What was tricky to build

A special parameter is bound before defaults to its right run. A write to an outer variable from a closure created in a default still constitutes a capture even with zero reads. A final tag can target the statement count itself. The fixtures exercise all three cases.

### What warrants a second pair of eyes

The verifier validates typed Core and expects the structural union from `core.ts`. It is not a deserializer for untrusted data. The VM must arrange dynamic extent and root lifetime separately.

### What should be done in the future

CTK-CL-012 should expand reader syntax before resolution. CTK-CL-011 must demonstrate execution across collection and redefinition. The layout comparison establishes a field count only. A timing claim requires a separate scheduled benchmark.

### Code review instructions

Start with the test named “all subsets of a three-variable environment propagate through a nested closure”. Then read `analyze.ts` at the child capture loop. Reproduce the workspace run with the Gate command above.

### Technical details

The no-capture case has an empty result vector of binding IDs. Cases with repeated or reverse-order reads retain ascending unique IDs. The baseline is the count of enclosing required parameters. There is no second runtime implementation.

## Step 4: Prepare the project report and hand off integration

The implementation and semantic tests are committed. I wrote a separate textbook article for the coordinator to publish to go-go-parc and reviewed it against the actual API exports. The compiler repository retains this diary, the design guide and the two Gate summaries.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Teach the reusable compiler technique in a durable article, separate from the work log.

**Inferred user intent:** Help another compiler author understand and test the same decision about captures and scope.

**Commit (code):** 888e1eb — test(cl): verify lexical scope, control transfers and selective closure layouts

### What I did

- Wrote “What a Common Lisp closure must retain” as a staged handoff in `sources/article.md`. The coordinator moves the file into the vault and owns its commit and push.
- Matched `formCompiler` to the public alias in `apps/common-lisp/src/index.ts` and checked the field-count table against the tests.
- Updated the contract snapshot to define its own word type so it is self-contained.

### Why

The project report must teach a reader how the compiler arrives at its result. The separate guide supports implementation planning and the diary preserves investigation history.

### What worked

`docmgr doctor --ticket CTK-CL-010 --stale-after 30` reported “All checks passed”. The final article ties its claims to the scoped Gate run and separates planning measurements from runtime evidence.

### What didn't work

No publication attempt was made by this subagent. Publication and the combined integration checkpoint belong to the coordinator.

### What I learned

The public compiler name is `formCompiler`. Inside the source directory the export from `resolve.ts` is `compiler`.

### What was tricky to build

A tag at the end of a tagbody names a legal destination. The reviewed article explicitly distinguishes the statement count from a jump beyond that count.

### What warrants a second pair of eyes

Review the article's account of storage against CTK-CL-011. The compiler supplies facts that permit several possible layouts.

### What should be done in the future

The next compiler pass should expand macro forms before they reach this resolver.

### Code review instructions

Read `sources/test-2.txt` and `test/world-compiler.test.ts` together. The measured layout is observable via `formCompiler(...).get('core')`.

### Technical details

The coordinator requested that the ticket stay open for the integrated checkpoint. I restored active status with `docmgr meta update --ticket CTK-CL-010 --field Status --value active` after a concurrent close. The coordinator confirmed delivery of the guide at `/ai/2026/12/14/Compiler-Toolkit/Common-Lisp/CTK-CL-010 Semantic compiler.pdf`.
