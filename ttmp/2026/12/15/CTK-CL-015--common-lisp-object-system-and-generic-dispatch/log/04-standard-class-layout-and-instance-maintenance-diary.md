---
Title: Standard class layout and instance maintenance diary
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
Summary: ""
LastUpdated: 2026-12-15T16:37:17.892060758-05:00
WhatFor: ""
WhenToUse: ""
---

# Standard class layout and instance maintenance diary

## Step 1 — Probe the standard instance protocol and extract common definition forms

The [reviewed guide](../design-doc/01-implementing-classes-generic-functions-and-method-combination.md) sets the boundary between the type registry, classes and generic methods. I chose a reference program that changes two slot allocation kinds in the same definition. A second class change then uses the previous object through its generated accessors.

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

**Assistant interpretation** Implement the DEFCLASS and standard instance portion of the reviewed design and test against the standard, SBCL and the existing runtime.

**Inferred user intent** Develop a maintainable object system whose language operations are observable and replaceable through Lisp generic dispatch. Preserve traces of unsuccessful approaches and unexpected reference results.

### What I did

Reviewed the [slot inheritance rules](https://www.lispworks.com/documentation/HyperSpec/Body/07_ec.htm), [DEFCLASS](https://www.lispworks.com/documentation/HyperSpec/Body/m_defcla.htm), [class redefinition](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm), the [different class protocol](https://www.lispworks.com/documentation/HyperSpec/Body/f_update.htm) and the [missing](https://www.lispworks.com/documentation/HyperSpec/Body/f_slt_mi.htm) and [unbound](https://www.lispworks.com/documentation/HyperSpec/Body/f_slt_un.htm) slot rules. I added [a reference program](../scripts/10-classes.lisp), a driver and a focused pair of Gate suites. I extracted the existing condition-class declaration syntax, option decoder and precedence-ordered grouping into class-forms.ts. The coordinator is switching condition-classes.ts to this shared module. DEFCLASS compiles initforms and defaults into closures, with an earlier declaration of its class identity for a file compiler.

### Why

Two independent copies of the slot grammar would need duplicate fixes. Conditions already had the required handling for repeated initargs, compound writers, accessors, docstrings and closure captures. The class-specific changes are explicit option checks and a compile-time phase that registers the class without executing its shared initializers.

### What worked

[Gate](../scripts/10-probe.txt) tree `162bd28d320cd12b`, job `81fe40-j2`, produced [11 SBCL observations](../scripts/10-probe.json). The two transitioned slots read 21 and 32. A slot that remained shared retained 41. The previous object in CHANGE-CLASS remained usable and yielded a computed 74. The slot hooks returned multiple values while the public calls delivered only one.

### What didn't work

The first tmux invocation below timed out in approval with “The automatic permission approval review did not finish before its deadline.” One retry succeeded. A read-only lookup of the SBCL output using `ls -dt /home/manuel/.cache/ctk-gate/gated/local-jobs/*/log | sed -n '1,8p' | xargs -n1 grep -Hm1 '^{"reference"'` printed the expected line and exited 123 because some neighboring logs contained no match. I saved only the reference packet from the identified job.

### What I learned

SBCL omitted a discarded unbound slot BLANK from both the discarded-name list and the property list. [CLHS 4.3.6.2](https://www.lispworks.com/documentation/HyperSpec/Body/04_cfb.htm) distinguishes all discarded locals from the subset with values. Preserve the original observation and test that distinction directly. The paired program now keeps BLANK in the new definition, retaining the checks for the other discarded names and explicit NIL.

### What was tricky to build

Defining a class and running its initializers are separate effects. An ordinary file definition needs an identity for later method specializers without a second evaluation of user code during compilation.

### What warrants a second pair of eyes

Check the class-option dispatch in decodeDefinition and the compile-only DECLARE-CLASS operation. The first gate covered SBCL exclusively. Session verification follows the runtime changes.

### What should be done in the future

Exercise obsolete descendants, collection with both new and old storage reachable, nested slot hooks and replay of files loaded in a separate World.

### Code review instructions

Compare class-forms.ts with the condition implementation at `9eb47fc`, then follow each probe's expected value back to its source expression.

### Technical details

```sh
tmux new-session -d -s c15-layout-probe '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/classes-reference; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-probe.txt 2>&1'
```
