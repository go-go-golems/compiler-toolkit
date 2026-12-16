---
Title: Slots diary
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Experiment B, class and condition slot declarations, initialization and storage
LastUpdated: 2026-12-15T20:08:48.800273399-05:00
WhatFor: ""
WhenToUse: ""
---

# Slots diary

## Step 1 — Locate the two slot protocols at 84ba92f

I started the slot experiment in the `ctk-cl/ret4-slots` worktree after the RET4 design update. The standard layout already combines inherited slot declarations. The condition implementation computes part of that answer repeatedly and stores a name for each local value.

### Prompt Context

**User prompt (verbatim, from [the coordinating diary, step 1](01-implementation-diary.md#step-1--replace-planning-estimates-with-the-completed-object-protocol))**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Assistant interpretation** Measure the shared declaration calculation, storage and lifetime of condition and standard class slots in experiment B.

**Inferred user intent** Use two real consumers to find a simpler unit of reuse and keep its limits visible.

### What I did

- Confirmed `pwd`, `git status --short --branch`, `git rev-parse --short HEAD` as `/tmp/ctk-cl-ret4-slots`, `ctk-cl/ret4-slots`, `84ba92f`.
- Read the repository rules, toolkit README, guide, design and API checklist. Read RET4's design, Gate guide chapters 1 and 8, feature test playbook and CL-015 timing example.
- Checked `docmgr status --summary-only` and `docmgr doc add --help`, then created this diary with `docmgr doc add --ticket CTK-CL-RET4 --doc-type log --title 'Slots diary' --summary 'Experiment B, class and condition slot declarations, initialization and storage'`. Renumbered the generated 03 file to 04 to avoid collision with the parallel experiment.

### Why

One effective description can answer questions about names, keys, types, defaults and shared cells. Standard instances still require forward transitions between versions. Conditions need only the original local offsets and the current class definition.

### What worked

`node --version` reported v24.18.0. `tmux -V` reported 3.4. `npm install --offline --ignore-scripts` added 40 packages with no tracked change.

### What didn't work

`ls -d node_modules` returned `ls: cannot access 'node_modules': No such file or directory` in this fresh worktree. The offline install resolved that.

### What I learned

The nominal type symbol occupies the first record field. Type classification, printing and load forms depend on that position. Changing it would spread a condition representation decision across those clients.

### What was tricky to build

An instance may continue to hold an old local after the parent is redefined. Reusing current offsets would silently return another value. A shared vector of local names can preserve the creation order without retaining old initializers or reports.

### What warrants a second pair of eyes

The type checks and defaults can invoke Lisp. When a nested declaration replaces an ancestor during those calls, the old effective declaration must remain traceable for the duration of the outer operation.

### What should be done in the future

Measure the original representation with the same compiled workload as the candidate. Exercise reorder, inherited type checks, old values and reentrant defaults under stress collection.

### Code review instructions

Follow `class-forms.ts` through `Layouts.build` and `ConditionClasses.make`. Check the public slot path in `Classes.access` and `recordSlots`.

### Technical details

The baseline has `2 + 2n` arena words per condition and `6 + n` per standard object for n local slots. These counts include headers and exclude shared state. Compare zero, one, four (the crossover) and eight (twice the crossover).

## Step 2 — Probe old conditions and the compiled measurement fixture

I built `scripts/20-slots.mjs` around the existing Session compiler and the CL-015 direct machine-call protocol. The Gate test path does no timing. A pilot on uu will measure one complete byte sweep per phase. It will set the work per observation for the full run.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Establish the observable baseline before implementing the alternative.

**Inferred user intent** Avoid changing the meaning of a live old object while reducing its cost.

### What I did

Added `gate/52-slots.ts`, `gate/92-slots-timing.ts`, a timing wrapper and a driver. Added condition tests for multiple parent revisions, old locals, NIL, shared state, the two object constructors, typed inherited writes and a handler report.

### Why

The benchmark calls compiled functions, separating reading, registration, creation, steady reads, writes and redefinition. Initializers are deliberately absent for locals in the timing workload. The tests separately cover their dynamic ordering and effects.

### What worked

`npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/52-slots.ts` linked the suite. The planner selected both architectures. The first small driver completed on local x64, `r1` tree `b4cdb47a882e7eee`, 1/1 in 23 s.

### What didn't work

`npm run -s gate -- plan test --base 84ba92f --suites cl/ret4-slots` returned the following in the sandbox.

```text
gate: Command failed: git -C /tmp/ctk-cl-ret4-slots add -A
error: unable to create temporary file: Read-only file system
error: package-lock.json: failed to insert into database
error: unable to index file 'package-lock.json'
fatal: updating files failed
```

The same planner with permission to write the shared Git metadata succeeded. Gate runs in tmux with this access.

### What I learned

Even a ticket-only change can select an explicitly linked suite. Gate's `--here` excludes the second architecture and labels that omission.

### What was tricky to build

Live words after an explicit collection do not show total allocation. The driver adds the change in reclaimed words to the change in used words before the final collection. An explicit host root holds the instances, then the runner checks each handle after removing the root.

### What warrants a second pair of eyes

The single-shot first construction includes all demand-driven initialization. Compare that cost separately with the held batch.

### What should be done in the future

Use the pilot to size steady runs. Pair by phase, family, width and repetition.

### Code review instructions

The first local run and the subsequent run with the new tests used this command in `ret4-slots-probe` and `ret4-slots-baseline`.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 84ba92f --no-supersede --suites cl/ret4-slots
```

### Technical details

Each row contains the SHA-256 of the generated source, VM and case identifiers, checksum, heap allocations and words, collection count, retained objects and words, elapsed milliseconds and a separate collection interval. Only the isolated timing request reads a clock.

The second local run passed, `r1` tree `a1192d8f5a25b4b2` in 27 s with both new tests in both modes. The current class supplies its shared cell and the set of existing names. A new local on an older condition appears unbound, and trying to write it reaches the existing `missing condition slot` diagnostic. The old shared value died after replacing its only owner. These are observations of the existing implementation.
