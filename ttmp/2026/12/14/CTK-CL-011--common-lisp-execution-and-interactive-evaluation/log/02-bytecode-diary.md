---
Title: Bytecode diary
Ticket: CTK-CL-011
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
LastUpdated: 2026-12-14T23:36:06.476917774-05:00
WhatFor: ""
WhenToUse: ""
---

# Bytecode diary

## Step 1: Agree on instruction effects before execution

The source graph now ends in verified Core. I read the uploaded CTK-CL-011 design at 32e946c and scoped this subtask to code generation and static verification. The VM and session have a separate owner.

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

**Assistant interpretation:** Lower the reviewed source semantics into executable instructions with explicit packet demand, control targets and checked joins.

**Inferred user intent:** Make the compiler pipeline independently inspectable and allow more than one eventual backend.

### What I did

- Reviewed `world/core.ts`, `world/analyze.ts` and the CTK-CL-011 guide. Looked for packet-stack verification in the toolkit and HM, Scheme, JVM and EVM source trees.
- Sent the machine owner a typed contract for `Instruction`, `Code` and `Bytecode`. Started `world/bytecode.ts` at the agreed boundary.

### Why

Existing stack code models a different instruction set. Lisp stack elements are packets, and every block, catch, tagbody and cleanup contributes implicit control-flow edges with different stack effects. A local worklist makes these effects explicit. The stage graph remains the existing toolkit graph.

### What worked

The Core nodes already fix evaluation order and result contexts. The graph extension pattern passed in the CTK-CL-010 semantic tests.

### What didn't work

No failure while establishing this contract.

### What I learned

A supplied optional argument must skip its initializer but still reach the same parameter binding operation. The supplied-p binding follows the selected value.

### What was tricky to build

A jump target inside TAGBODY is still inside its active extent. A RETURN-FROM or THROW target is after normal LEAVE. Jump offsets must encode that difference.

### What warrants a second pair of eyes

Review live stack behavior in the VM beside the verified packet depths.

### What should be done in the future

Compile the reference workload, inject malformed targets and joins and run scoped Gate checks.

### Code review instructions

Review the instruction types in `src/world/bytecode.ts` next to the lowering section of the design.

### Technical details

The linear instruction array belongs to one function. Every operation carries its source span. A counted operand for a call counts arguments and excludes the function packet.

## Step 2: Compile the expression union and derive the stack effects

The graph now extends Core with a bytecode output. The implementation compiles each lambda to an array of instructions, pools literal words by identity and verifies both immediate operands and reachable stack states before returning the result. I checked the instruction effects against the VM owner's draft dispatch loop.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Translate all Core expression variants and demonstrate independent failure detection.

**Inferred user intent:** Keep runtime state out of the compiler and make wrong code generation visible before execution.

### What I did

- Implemented `bytecodeCompiler`, `compileBytecode` and `verifyBytecode` in `apps/common-lisp/src/world/bytecode.ts`.
- Added nine focused graph, code generation and corruption tests in `apps/common-lisp/test/bytecode.test.ts`.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` inside detached tmux session `cl011-code-1`.

### Why

A simple linear scan cannot distinguish an unreachable continuation after a transfer from a live continuation reached by a catch. The verifier inspects every immediate and then visits only reachable operand states. A synthetic edge at each nonlocal target accounts for incoming transfers independently of where they originate.

### What worked

Local x64 Gate test r1, tree `368101963dd8e138`, PASS in 21 seconds. All 25 scheduled items ran. Workspace checks-off and checks-on passed 183 tests each, with typecheck OK. The summary reports total time only. The tree advanced to `23eb26a8898683ee` during the run. The coverage here is the two specified suites on the first tree.

### What didn't work

No unexpected failure. Deliberate mutations produced the expected diagnostics for invalid branch and tag destinations, inconsistent packet depths, invalid unreachable constants and operand underflow inside a nested scope.

### What I learned

The identity of a control record plus the current depth makes a compact merge state. Every reachable opener executes once during analysis, so two incoming edges that preserve the same dynamic region share the same region object.

### What was tricky to build

Core already propagates demand into conditional arms and binding bodies. Applying demand again would pop an extra packet after a discarded branch. Structured expressions therefore return after compiling their children. Packet-producing expressions emit demand adjustment at the end.

### What warrants a second pair of eyes

Check the transition between a protected form and its pending cleanup on both the implicit and normal edge.

### What should be done in the future

Strengthen the verifier's distinction between active and pending cleanup records. Integrate the runtime session tests after their author adds them.

### Code review instructions

Start with `lower` in `bytecode.ts`, compare `argument` with the supplied-argument test, and follow `edge` through the block and catch cases. For each mutation test compare the packet state immediately before the damaged instruction with what its replacement consumes.

### Technical details

The literal table is shared across functions in one program and uses word identity. The outer compiler graph retains the reader's lifetime contract. A successful graph query does not install a function definition.

## Step 3: Distinguish pending cleanup from active protection

A packet-depth proof alone permits a broken cleanup to discard the protected result. Both `drop` and `cleanup` remove one packet. Only the latter saves it for resumption. I refined the verifier's existing region identity to distinguish those states without changing the emitted instructions.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Diagnose faults that would otherwise survive typechecking and lead to an invalid cleanup at runtime.

**Inferred user intent:** Validate nonlocal transfer semantics on the integrated program.

**Commit (code):** 528b844 — feat(cl): lower verified Core to packet bytecode with checked control joins

### What I did

- Split active `protect` from `pending` in the verifier. The active record references its unique pending record and expected cleanup entry offset.
- Added a nested cleanup fixture in `test/bytecode.test.ts`. The fixture first redirects exceptional entry to RESUME. It then restores the original target but replaces the save with a plain DROP.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` in detached tmux session `cl011-code-2`.

### Why

Both a normal result and a pending transfer run the same cleanup. Their incoming operands have identical depth and their control stack must contain the same pending record. Operand depth cannot express that second invariant.

### What worked

Local x64 Gate test r1, tree `bf26ff5a4c32b304` at HEAD 528b844 plus changes, PASS in 15 seconds. All 27 scheduled items ran. Workspace checks-off and checks-on each passed 191 tests, with typecheck OK. The scoped run included ten bytecode tests. The scope remains the Common Lisp workspace and typecheck on x64.

### What didn't work

The first approval review for `tmux capture-pane -p -t cl011-code-2 -S -120 | sed '/^$/d' | tail -24` timed out with `The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.` One retry recovered the successful verdict. No request was resubmitted.

### What I learned

The verifier needs to track the saved result protocol even though the packet stack is identical on normal and exceptional entry.

### What was tricky to build

Using a fresh pending record on each edge would incorrectly diagnose the join. The protection opener creates one record, and both the implicit exceptional edge and explicit normal cleanup refer to it.

### What warrants a second pair of eyes

The verifier is scoped to typed compiler output. It does not validate an external binary representation. The VM must still check lifetime when a captured dynamic target is no longer active.

### What should be done in the future

The coordinator owns the combined checkpoint including later REPL and runtime changes.

### Code review instructions

Read the last test in `test/bytecode.test.ts` and compare the `protect`, `cleanup`, `resume` and `leave` cases in the verifier. Confirm the normal and exceptional paths agree on the pending state.

### Technical details

Both malformed programs are in-memory variants of test-owned instruction lists. No shared branch files are temporarily corrupted during Gate execution.
