---
Title: Scheme implementation diary
Ticket: CTK-SCHEME-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:25:16.342002015-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme implementation diary

## Step 1. Turn the research into a private app

The prior research closed with commit `02ab33c`. The new ticket starts with the same three-procedure example and adds real source processing, first-class procedures and mutable captured locations.

### Prompt Context

**User prompt (verbatim, relayed by coordinator)**

> which tickets can we start ? all three? we only wrote design docs, right?

The coordinator proposed three implementation tickets with separate agents and central coordination for shared changes.

**User acceptance (verbatim)**

> ok

**Standing user request (verbatim)**

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created CTK-SCHEME-002, a design, tasks and this diary. Added the private workspace manifest and TypeScript configuration following the Elixir application. Read the gate guide and feature playbook, the Mid control helper and the workbench trace API. The coordinator owns gate requests, workspace registration and commits.

### Why

The fixture reader in CTK-SCHEME-001 delegated syntax to Racket. It could not preserve source locations or resolve a shadowed primitive. A lexical resolver and a uniform closure representation are needed for general application across procedure boundaries.

### What worked

The existing workspace glob includes `apps/*`. The existing public Mid and toolkit packages expose the typed labels and switch edges required by the proposed dispatch loop.

### What didn't work

No implementation request has run yet. The research-only input shapes cannot express shared locations, so the prototype remains as evidence and is not imported into the app.

### What I learned

Mid has explicit control edges with typed block parameters. A dispatch header inside one function generalizes the earlier fixed tail group to an unknown callee.

### What was tricky to build

A nested closure that only constructs another closure still needs to carry the latter's free locations. Capture analysis must account for that transitive dependency.

### What warrants a second pair of eyes

Review initialization of recursive groups, macro reference identity, and memory lifetime under repeated application.

### What should be done in the future

Implement the frontend and lowering, run the behavior tests and compare portable examples with Guile.

### Code review instructions

Start with the supported subset in the design. Compare the selected transfer contract with the section 1 counterexample from CTK-SCHEME-001.

### Technical details

Workspace `@go-go-golems/ctk-scheme` uses TypeScript with `ctk-source` and the repository's checks-off and checks-on test scripts. Starting revision `bbaa365`.

## Step 2. Resolve variables, syntax and captured locations

The workspace registration, design and initial diary landed in `9178503`. The first compiler milestone reads the source directly and resolves every variable use to a lexical ID.

### Prompt Context

**User acceptance (verbatim)**

> ok

Continuing the implementation assignment with the scope in step 1.

### What I did

Added `reader.ts` for located forms and `core.ts` and `expand.ts` for the resolved expression vocabulary. The resolver expands internal definitions, named let, direct and first-class primitives and a flat positional syntax rule. Each procedure accumulates a set of free bindings.

### Why

A source name can denote a variable, a primitive or a syntax keyword. A call cannot be specialized by spelling when the operator has been shadowed. A nested closure also needs access to the same mutable location after its parent's call has returned.

### What worked

A minimal import of `read` and `expand` under `node --conditions=ctk-source --input-type=module` on `(let ((x 1)) (lambda () (lambda () (set! x 2) x)))` printed `[ [ 0, 'x0true' ], [ 1, 'x0true' ] ]` when mapping each procedure to its ID and its free bindings' name, ID and cell flag. Both procedures capture binding zero as a cell.

### What didn't work

No failed source probe at this stage. Compiler verification and execution remain to be checked.

### What I learned

Marking the binding object itself when resolving `set!` lets earlier lexical references observe the final location decision at lowering time.

### What was tricky to build

Each macro invocation needs a fresh set of introduced keys. The expander looks first for a binder with the generated key and then for a definition-site binding. Input syntax keeps its original keys.

### What warrants a second pair of eyes

Check that an introduced temporary cannot capture a caller's variable and a local operator cannot capture the template's definition-site addition.

### What should be done in the future

Connect the resolved graph to Mid, check invocation with lexical environments and compare examples using Guile.

### Code review instructions

Start at `expand`, follow `body` through recursive initialization and `use` through the active procedure chain, then inspect `letForm`.

### Technical details

One pattern clause, flat arguments and no literals or repetition form the supported transformer language. Arbitrary Scheme macros and procedural expanders remain outside this iteration.
