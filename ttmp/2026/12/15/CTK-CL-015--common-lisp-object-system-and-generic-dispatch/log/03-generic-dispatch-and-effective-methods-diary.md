---
Title: Generic dispatch and effective methods diary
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
Summary: "Dispatch selection, lexical next methods, method combination and lifetime tests."
LastUpdated: 2026-12-15T16:37:11.718554832-05:00
WhatFor: "Record experiments, tests and implementation of the method subsystem."
WhenToUse: "Review dispatch and updates to generic definitions."
---

# Generic dispatch and effective methods diary

## Step 1 — Hook method objects into the existing closure and type protocols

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

**Assistant interpretation** Implement the CTK-CL-015 method subsystem against the revised, delivered guide. The coordinator owns session integration, nominal class types, the dispatch caching experiment, object replay and publication.

**Inferred user intent** Provide multiple dispatch and first-class methods that obey lexical scope, ordinary compiler semantics and collection. Make decisions and evidence reproducible for an intern.

### What I did

Read the revised guide, examined `Machine.binder`, `invoke`, `call` and `Heap.attach`, and reviewed the [congruence](https://www.lispworks.com/documentation/HyperSpec/Body/07_fd.htm), [keyword](https://www.lispworks.com/documentation/HyperSpec/Body/07_fe.htm) and [method installation](https://www.lispworks.com/documentation/HyperSpec/Body/f_add_me.htm) rules. Implemented an owned generic function closure, method record and direct ordered selection with the APIs the class implementation uses. Each closure captures its own identity. The collector accounts for metadata edges from each callable to its installed methods and from installed methods to the current owner. Retirement removes the host indexes.

### Why

A separate Machine procedure for every generic would add an entry to a permanent array on every redefinition. One shared binder accounts for all generic entries. The initial selector ranks the applicable methods lexicographically by the required argument precedence, with a matching EQL first.

### What worked

The coordinator's redirected-call probe passed after Machine rooted a fresh redirected argument list. An initial integrated typecheck on `5ad78d-j2` found one `TS6133` unused import of `Signature` in `generics.ts`. I removed it.

### What didn't work

`tmux new-session -d -s cl-methods-bootstrap 'npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/methods > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/20-gate-bootstrap.txt 2>&1'` initially received `The automatic permission approval review did not finish before its deadline.` The allowed retry launched. The first focused run reported `LispFault [Error]: unknown class T` in `bce7d5-j2`, tree `f387ee9fef267a04`. The isolated test omitted the `world.types.bootstrap()` step which a session performs before constructing the generic subsystem. I corrected the fixture. My log-copy helper initially used the previous ticket's directory, so `cat` and `sed` on `sources/20-bootstrap.txt` reported `No such file or directory`. I moved that new evidence file to the correct ticket and corrected the helper.

### What I learned

Keyword acceptance in system initialization has two components. A system method taking rest arguments can forward arbitrary slot names, while initialization checks those names against slots and the named keys declared by applicable methods. Rest alone contributes no names to this latter check.

### What was tricky to build

Detached method objects can rejoin a generic. Replacing a method removes its installed association without deleting the callable, its captures or its specializers.

### What warrants a second pair of eyes

The coordinator will add a lookup experiment. A cached dispatch must guard class and method revisions and EQL matches. Fresh argument validity and keyword checking remain per call.

### What should be done in the future

Add method and generic definitions, independent Lisp testing and standard and custom method combination.

### Code review instructions

Start with `world/generic-dispatch.ts` and the first test in `test/generics.test.ts`. Follow a system accessor through `Generics.builtin`, the binder and `remove`.

### Technical details

Gate configuration `gate/42-methods.ts` selects `scripts/20-methods.mjs`. Further local evidence uses `npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/methods` in a separate tmux session per run. Files prefixed `sources/20-gate-` contain Gate's verdict. The matching `sources/20-` file contains the job output with trailing spaces on diagnostics removed.

Job `2b4497-j2` passed on tree `11ce46ce50f21358`. The standalone test removes and reinstalls an old method after collection, verifies its captured text, and invokes its replacement through the same generic function.
