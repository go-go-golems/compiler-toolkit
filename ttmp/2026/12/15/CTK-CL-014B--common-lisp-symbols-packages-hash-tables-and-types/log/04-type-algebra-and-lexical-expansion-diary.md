---
Title: Type algebra and lexical expansion diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implement type expansion, membership, representation-aware subtype proofs and dispatch."
LastUpdated: 2026-12-15T13:11:44.037824809-05:00
WhatFor: "Record algorithm choices, Gate measurements and known limits."
WhenToUse: "Read alongside the type implementation."
---

# Type algebra and lexical expansion diary

## Step 1 — Record the SBCL type reference

Implement type expansion, membership, representation-aware subtype proofs and dispatch. The implementation is based on the revised design at 983e309.

### Prompt Context

**User prompt (verbatim)**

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

**Assistant interpretation** Build the type service portion of CTK-CL-014B alongside package and table changes.

**Inferred user intent** Preserve consistent semantics for interpreted operations, separately compiled forms and runtime checks with evidence for both definite and uncertain answers.

### What I did

- Inspected the activation guide, the VM callback protocol, condition classes, array upgrades and lexical destructuring.
- Read [DEFTYPE](https://www.lispworks.com/documentation/HyperSpec/Body/m_deftp.htm), [deftype lambda lists](https://www.lispworks.com/documentation/HyperSpec/Body/03_dh.htm), [TYPEP](https://www.lispworks.com/documentation/HyperSpec/Body/f_typep.htm), [SUBTYPEP](https://www.lispworks.com/documentation/HyperSpec/Body/f_subtpp.htm) and [the three type selection forms](https://www.lispworks.com/documentation/HyperSpec/Body/m_tpcase.htm).
- Registered the ticket's `cl/types` suite in `gate/66-types.ts` and ran an initial SBCL probe on 13 forms. Then added the machine-local type scope, DEFTYPE, SATISFIES and type dispatching macros. The parent agent connected `Types.enter` and `installTypes`.
- Moved TYPEP and TYPE-OF registration out of ConditionClasses and reran the suite with the first two regression tests.

### Why

The existing macro binder already handles supplied-p, nested patterns, declaration scope and the environment argument. Passing a definition kind lets the same generated binding select the DEFTYPE-specific default without a second binder. STORE-VALUE in CTYPECASE uses the place plan and retries through the existing restart stack.

### What worked

`npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/types` in tmux on tree `6bc3de7cf0d08325` produced `sources/30-probe.txt`. It confirmed omitted optional and keyword values are the symbol * and that explicit NIL stays NIL. On tree `6a7d88ad5e16835f` both new tests passed including fresh loading, redefinition, unwinding and correcting an array place exactly once. The 13 oracle rows are reference observations here. VM comparisons follow after the subtype implementation.

### What didn't work

- A first local edit request was rejected by the JavaScript parser with `SyntaxError: missing ) after argument list` due to an incorrectly quoted replacement string. No shell command ran. Replacing the nested quotes with a template string corrected the edit.
- `npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/types,typecheck/apps/common-lisp` via tmux passed cl/types but failed the app typecheck with `src/world/world.ts(297,9): error TS2722: Cannot invoke an object which is possibly 'undefined'.` Notified the package agent who owns the changed line. See `sources/30-typecheck.txt`.

### What I learned

SBCL excluded 0.1d0 from the open interval above 1/10. The stored value is 3602879701896397/36028797018963968. Its numerator times ten exceeds the denominator by two. Keep the existing mathematical comparison and explicitly check the difference.

### What was tricky to build

The type expander belongs to the symbol and can outlive the invocation that created it. The service must use the current machine each time, restoring the previous machine on a transfer. Expansion input, environment and output need roots until the consumer completes.

### What warrants a second pair of eyes

Review heap tracing across an expansion that itself calls TYPEP. The global environment is represented by NIL, while a lexical environment handle remains valid during its creating macro call.

### What should be done in the future

Implement a normalized type representation for exact subtype decisions, storage selection, coercion and condition aliases. Test generated relation matrices and the permitted uncertain families.

### Code review instructions

Read `type-operators.ts`, `pattern.ts::macroLambda` and `types.ts::enter`. Link only the 66 file, use the second command in tmux and unlink `66-types.local.ts`.

### Technical details

The type definition is an EVAL-WHEN over compile, load and execute situations. Its body installs an ordinary Lisp closure in the symbol's traced typeExpander cell and the docstring in its TYPE documentation cell. No compiler special form or environment cache is required.
