---
Title: Implementation diary
Ticket: CTK-CL-015
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implement classes and instances, method dispatch with combinations, class redefinition and integration of condition classes."
LastUpdated: 2026-12-15T10:05:00.256923452-05:00
WhatFor: "Implement classes and instances, method dispatch with combinations, class redefinition and integration of condition classes."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Verify the class identity example before implementation

CL-014D closed in `9eb47fc`. Its 13,999 reviewed identities leave 805 object registrations unpaired. I traced the existing class, type and callback paths and refreshed the object design at this commit before beginning implementation.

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

**Assistant interpretation** Continue the industrial Common Lisp roadmap in measured, independently reviewed increments.

**Inferred user intent** Produce a usable compiler and a reusable toolkit, preserving evidence that a new contributor can independently evaluate.

### What I did

I ran a reference and storage probe through the local Gate, checked the CLHS on class identity, method argument precedence, slot changes, initialization and object externalization, and added a worked integration design to [the guide](../design-doc/01-implementing-classes-generic-functions-and-method-combination.md). I related seven more source files and evidence paths. The revised guide has 7,741 words and the tablet upload succeeded.

### Why

The original guide anticipated several tickets that have since landed. The machine already has a captured-callable constructor and the type service already computes the precedence rule. File compilation now supplies linked stage graphs. The new design should depend on those features.

### What worked

Gate job `074d60-j2`, tree `36d4bebf6e10a63b`, passed. SBCL 2.2.9.debian returned (25 :MS) and (8 :RAW). A receiver used after detaching its class kept both its class identity and the ordered applicable methods. After restoring the association and revising the class the old slot retained its value and the new slot contained :NEW. Doctor passed and remarquee reported OK.

### What didn't work

The first permission review for staging the Gate command in tmux timed out with “The automatic permission approval review did not finish before its deadline.” The permitted single retry succeeded. A read-only source lookup of `cat apps/common-lisp/test/conditions.test.ts` returned `No such file or directory`. The relevant file is `condition-classes.test.ts`. The baseline session resolves two of 85 names in the reference class inventory.

### What I learned

The type service has names for a larger set of type classifiers than it has actual class objects. METHOD selection cannot use symbol binding alone. A class may lose a name, remain a specializer and be reachable through an existing instance.

### What was tricky to build

The historic algorithm should stay in one place while the class graphs involving detachable identities use class-object edges. The solution must also preserve the existing type algebra and condition matching.

### What warrants a second pair of eyes

Review the state transitions on the four reference lines, especially any changes to the actual values of existing local slots. Check that no non-portable SBCL metaclass names become requirements.

### What should be done in the future

Implement shared type services and the public system methods, coordinate the storage, generic and archive work, then check the integrated system under collection and compare direct lookup with recorded plan reuse.

### Code review instructions

Read [the probe](../scripts/01-class.lisp), [the output](../sources/01-before.txt) and the integrated sections at the end of the guide. The earlier design diary preserves the initial proposals.

### Technical details

Working base `9eb47fc`. The probe used `tmux` session `cl15-baseline`.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/class-probe; npm run -s gate -- unlink 40-class.local.ts
```

```sh
remarquee upload bundle ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/design-doc/01-implementing-classes-generic-functions-and-method-combination.md --name "CTK-CL-015 Object protocols and dispatch - integrated implementation guide" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
docmgr doctor --ticket CTK-CL-015 --stale-after 30
```
