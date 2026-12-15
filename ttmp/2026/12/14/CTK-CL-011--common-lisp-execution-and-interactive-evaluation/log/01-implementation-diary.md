---
Title: Implementation diary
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
Summary: "Executing Lisp bytecode with a persistent runtime"
LastUpdated: 2026-12-14T23:20:26.832560049-05:00
WhatFor: "Executing Lisp bytecode with a persistent runtime"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-011.

## Step 1 — Measure a persistent program and specify how the machine will execute it

The cross-ticket contracts have become concrete. Captures are binding IDs in a stable order. Special reads use symbol words. The collector traces every closure field after its fixnum code ID.

### Prompt Context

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

**Interpretation.** Connect verified Core to an interactive system and measure redefinition, precise lifetime and control behavior.

### What I did

Read world/{heap,core,analyze,resolve}.ts and recorded `sbcl --noinform --disable-debugger --script ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/01-session.lisp` in sources/session.txt. Reviewed the executable plan against the transfer rules and the heap owner added alive for pruning metadata.

### Why

The closure must outlive compilation and its creator. A transfer may be replaced by another transfer during cleanup.

### What worked

SBCL printed 11, (16 5), (2 9), (1 2), 2. This gives independent observations for both cases. docmgr doctor passed.

### What didn't work

No reference run failed. A stack depth check alone cannot prove dynamically selected transfers correct.

### What I learned

Use an indexed literal vector shared by each program and its closures. Metadata does not need to pin vectors.

### What was tricky to build

The protected result is an ordered sequence. A pending sequence must stay rooted even when cleanup makes other calls.

### What warrants a second pair of eyes

Verify unwinding through several activations and dynamic binding restoration on an error.

### What should be done in the future

Implement bytecode, primitive dispatch, frame execution and top-level session.

### Code review instructions

Read the guide and run scripts/01-session.lisp, then inspect the live types in world/core.ts.

### Technical details

Initial delivery command `remarquee upload bundle ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/design-doc/01-executing-lisp-bytecode-with-a-persistent-runtime.md --name "CTK-CL-011 Bytecode and interactive execution" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`.

## Step 2 — Implement the explicit machine and recover update ordering from the oracle

`32e946c` documented the design before execution. The first application tests exercised closures, arguments and transfers. The independent replay caught bugs in the order of effects that those examples missed.

### Prompt Context

Implementation continues the request in Step 1.

### What I did

- Implemented `dd6f9ab` on the agreed instruction contract. Lowering and verification are in `528b844` and `d701422`. The execution loop owns frame, operand, binding and control stacks.
- `6d39a3d` adds a REPL and history. `5241d02` fixes update order and adds the internal character store target. The same parser now handles leftmost keyword selection in bytecode and host procedures.

### Why

A pending result has to survive another call. A retained closure needs its vectors even after the source reader releases the literal objects. A variable place may change while its update amount is computed.

### What worked

The Node readline probe with one line returned `hello`. `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` passed 183 per mode, followed by 198 and 201 per mode on subsequent snapshots. The `cl/vm-oracle` replay went from two wrong answers to none after the ordering change. The original baseline was 275/435. The expanded measured tree matched 473/650 while text work was in flight.

### What didn't work

The first `tmux new-session -d -s cl011-repl` launch hit `The automatic permission approval review did not finish before its deadline`. The retry passed. `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites cl/vm-oracle` reported `INCF.ORDER.4` returning [1,1] instead of [2,2], and `DECF.ORDER.4` returning [-1,-1] instead of [0,0]. See the differential diary for exact paths and the initial failing ledger.

### What I learned

The closed compiler evaluated the delta before loading the variable. The new emitter previously evaluated the arithmetic call left to right, reading the old value first. A lexical temporary in Core makes the order explicit.

### What was tricky to build

A lexical exit needs activation identity. Using a binder ID alone would let a closure escape into a later invocation. Suspended transfers need an explicit root on the control stack.

### What warrants a second pair of eyes

Check a transfer crossing another pending transfer. Verify keyword leftmost selection with duplicate :ALLOW-OTHER-KEYS.

### What should be done in the future

Finish the text and predicate domain, rerun the independent oracle, then qualify the integrated branch.

### Code review instructions

Start with test/session.test.ts and the guide amendment. Inspect Machine.target, unwind, step and Session.evaluate.

### Technical details

The REPL only reprocesses an unfinished suffix. The bare session returns a borrowed packet. A root provider keeps that result alive until the next evaluation. The session owns the metadata table and drops entries for reclaimed pools.

## Step 3 — Qualify the live path against the old suite and both native hosts

The oracle stays a separate diagnostic job. The standard workspace gate exercises the live VM and the older closed path on both hosts.

### Prompt Context

Finalize the initial execution milestone requested in Step 1.

### What I did

Integrated primitive commits `26afd2a`, `20e6390`, `e05b664` and `fde284c`. Reviewed `f1b3587` and `00d12b9` for oracle selection. Updated the guide and added a runnable example.

### Why

The historical denominator was 435. New matches cannot substitute for a lost previous case.

### What worked

`npm run -s gate -- checkpoint --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp,test/packages/toolkit,typecheck/packages/toolkit` passed as r6834 with 213 application tests per mode per architecture, 87 toolkit tests per mode on x64 and both type checks. The 800-case guard passed with 766 matches and no disagreements. The revised PDF uploaded successfully. Vault article `3865df4` pushed to main.

### What didn't work

`npm run -s gate -- plan checkpoint --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp,test/packages/toolkit,typecheck/packages/toolkit` initially reported `error: unable to create temporary file: Read-only file system`. Repeated with execution outside the sandbox to allow Git temporary metadata. The 34 unsupported expressions remain classified in sources/vm-fixed-set.tsv.

### What I learned

A control-flow example requiring a library operation still depends on that operation. Keep compiler refusals and missing functions separate.

### What was tricky to build

One oracle helper was split by exact identity so that specialized definitions cannot inflate ordinary case counts.

### What warrants a second pair of eyes

Check the CLI history and runtime roots under repeated redefinition. Coverage excludes externally supplied reader macros and untrusted input.

### What should be done in the future

Prioritize macro expansion and general places. Use the adjacent RET1 experiment to check whether all local function cells are needed.

### Code review instructions

Inspect sources/vm-baseline.json, vm-fixed-set.tsv, vm-guard.json and cl011-checkpoint.txt. Read the four contributing diaries alongside this log.

### Technical details

The revised guide is `CTK-CL-011 Bytecode and interactive execution - measured edition.pdf`. Gate reported a server version difference and no failed demands. The request is a narrowed milestone, not a whole-repository verdict.
