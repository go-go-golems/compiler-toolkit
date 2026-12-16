---
Title: Implementation diary
Ticket: CTK-CL-022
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
LastUpdated: 2026-12-16T03:25:29.472440826-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Separate successful arithmetic from control transfers

The native backend can inline every arithmetic operation in a loop and still spend much of the execution time outside generated code. I counted both kinds of events before choosing the next optimization. A second spelling of the same computation supplied a useful control.

### Prompt Context

**User request (verbatim)**

ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).

Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.

Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.

 Commit and push the bsidian vault when done (go-go-parc vault).

**Continuation (verbatim)**

continue

### What I did

Created an isolated worktree at `1d36da4`, installed the locked workspace offline and created the ticket. Read the checked bytecode lowering, flow, specialization, transfer and activation interfaces. Added a Gate-only probe overriding `Native.extend` to request the existing `sites` node once, before the normal compiler consumes the same graph. Counted runtime requests after definition, excluding the top-level driver. Verified each full one-value result packet.

### Why

The previous native review reduced the work performed at a boundary. Reducing the number of boundaries requires identifying which operations stop generated code despite successful arithmetic.

### What worked

`6f9a6de0fabd9fb2` completed ten programs. The `incf` sum at n = 10 needed 104 requests, the `setq` variant 64 and the explicit `tagbody` 18. Each executed 31 fast calls with zero misses. Nested sums needed 559 requests. The mutation control called through CAR and must stay observable. See `sources/00-scalar.txt`. Columns are PC, incoming packet depth, effect initial, active slots, opcode, parameters, ordinary edges, possible transfers and inline operator. The three counts after the function index are reachable points, resumption PCs and frame words.

### What didn't work

An exploratory source search in `apps/common-lisp/src/library` reported `No such file or directory`. The first Gate probe below failed on tree `6e107c353b3ff578` with `TypeError: Cannot convert undefined to a BigInt` at `Inspect.extend` in `00-scalar.mjs:19:30`. The function name in bytecode is optional. Replaced its use with the test case name and repeated the same command.

### What I learned

`dotimes` expands into nested scopes, block and tagbody keys and local transfers. A guarded call has edges for possible condition transfers. They are essential to ordinary execution but are unreachable on a successful primitive-only path. The normal edge after a pure call and the exact local destination of a GO have different meanings.

### What was tricky to build

Macro expansion for LOOP itself caused another compilation. The observation window for runtime counters starts after DEFUN completes.

### What warrants a second pair of eyes

Check PC 12 through 18, 33, 47 and 51 of triangle. Check the scope markers and ordinary branch directions. Compare the 31 inline calls against the 104 observed requests.

### What should be done in the future

Choose a proof that excludes observable writes on a failed attempt, reuse the existing guarded arithmetic and lower local control through Mid.

### Code review instructions

Read `scripts/00-cases.mjs`, `scripts/00-scalar.mjs` and `gate/50-scalar.ts` with `apps/common-lisp/src/world/native-flow.ts`.

### Technical details

```sh
git worktree add -b ctk-cl/022-regions /tmp/ctk-cl-022-regions 1d36da4
cd /tmp/ctk-cl-022-regions
npm ci --offline
docmgr ticket create --ticket CTK-CL-022 --title "Compile guarded scalar control flow for native Common Lisp" --topics frontend,testing && docmgr doc add --ticket CTK-CL-022 --doc-type design-doc --title "Compiling complete arithmetic loops with guarded native regions" && docmgr doc add --ticket CTK-CL-022 --doc-type log --title "Implementation diary"
docmgr task add --ticket CTK-CL-022 --text 'Inspect real loop expansions, service requests, native instruction maps and source checksums' && docmgr task add --ticket CTK-CL-022 --text 'Specify the supported control flow, guard placement, proof checks, measurements and handoff to the runtime' && docmgr task add --ticket CTK-CL-022 --text 'Implement guarded control flow using toolkit and Mid primitives with an inspectable selection policy' && docmgr task add --ticket CTK-CL-022 --text 'Exercise positive cases, invalid proofs, late guard failure and ordinary effects on both targets' && docmgr task add --ticket CTK-CL-022 --text 'Measure against the VM, current native and SBCL with isolated uu timing and publish the report'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/50-scalar.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1d36da4 --no-supersede --also cl/scalar-probe --suites cl/scalar-probe; npm run -s gate -- unlink 50-scalar.local.ts
```
