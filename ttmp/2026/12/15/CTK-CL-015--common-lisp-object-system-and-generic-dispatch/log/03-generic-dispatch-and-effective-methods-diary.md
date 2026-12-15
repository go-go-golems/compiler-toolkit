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

## Step 2 — Resolve definitions and retain lexical next-method state

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Support real method definition forms, tuple ordering, generic keyword validation, ordinary lambda-list compilation and continuation lifetimes.

**Inferred user intent** Use the same direct and higher-order call path for system hooks, user code and saved closures, with actual compiler and heap evidence.

**Commit** `cd93f40` supplies Step 1's bootstrap.

### What I did

Defined DEFGENERIC and DEFMETHOD as source macros, with private installation functions and the public ENSURE-GENERIC-FUNCTION. A method receives its lexical invocation token before the ordinary lambda list. Its FLET definitions capture the token. All calls stay in the existing VM and use the ordinary compiler's argument binding and implicit block logic. Method definitions evaluate EQL forms as source in the enclosing lexical environment at installation. Redefining a generic removes its own inline methods and checks the others for congruence.

### Why

[CALL-NEXT-METHOD](https://www.lispworks.com/documentation/HyperSpec/Body/f_call_n.htm) takes either a fresh packet or the original arguments, independent of assignments to parameter variables. Changed arguments must preserve the ordered applicable set. [Standard combination](https://www.lispworks.com/documentation/HyperSpec/Body/07_ffb.htm) reverses only the after methods. Lexical state and an immutable selected sequence let an invocation call the same next method more than once. The class agent also uses these paths for ordinary initialization side effects.

### What worked

Gate `c5598f-j2` on tree `09dc9704446f188f` passed all eight tests. A non-tail recursive method reached 16,386 VM frames for 16,384 recursive steps and a base case, matching the existing DEFUN test. A saved next-method closure retained an old replaced method and its captured list after collection. A method installed inside a BEFORE method ran only on the next call. The other tests cover keyword union and unchanged REST lists, direct and indirect invocation, first-class methods, inline method redefinition, writer names, thrown value packets and fresh file loading.

### What didn't work

The tmux test command from Step 1 with evidence file `sources/20-gate-standard.txt` failed at `100dc1-j2`, tree `84f51ae185dc207c`. The failing test harness requested a readable literal for the result of DEFMETHOD. The actual error was `cannot print record readably` with condition `PRINT-NOT-READABLE`. The test now obtains the setup's raw result and prints only the later call's packet. A diagnostic `rg` pattern initially reported `error: repetition operator missing expression` due to an unescaped plus sign. I switched to a character class. One subsequent tmux approval ended `aborted before dispatch` and no output was created. The retry succeeded. A premature source search for the coordinator's forthcoming `generic-cache.ts` and another for the uncreated `20-gate-packets.txt` both reported `No such file or directory`.

### What I learned

An invocation can outlive the method table, while a method definition can outlive its original generic. The two ownership paths cannot depend on one global mutable cursor.

### What was tricky to build

After methods need a complete result packet protected across calls that may allocate. An ordinary primary can instead return a redirected call directly. Arguments introduced by redirection depend on the coordinator's new Machine roots.

### What warrants a second pair of eyes

Review the contribution of applicable methods to keyword validity. The generic layer checks the union, and open method binders preserve the original arguments exactly. The method body is responsible for its own defaults.

### What should be done in the future

Compile short and long combinations as effective forms, using method objects as lexical references and the same invocation protocol. Integrate the measured dispatch-cache seam through `Selection.plan`.

### Code review instructions

Read `method-syntax.ts`, `Generics.definitions`, `MethodCalls.advance` and `MethodCalls.standard` with `test/generics.test.ts` open. For reproducibility inspect `sources/20-{standard,packets}.txt` and their Gate summaries.

### Technical details

A generic call validates count before selecting required arguments, branches to NO-APPLICABLE-METHOD when necessary, then validates names. A per-method record retains the owning callable, all selected method objects and actual argument words. The token's collector retirement callback removes its weak host entry.

## Step 3. Compile effective forms and retain the selected methods

Short combinations can designate a macro or special operator. Long combinations produce arbitrary Lisp using CALL-METHOD and MAKE-METHOD. Both now use the normal expansion and compilation entry point. A test that deliberately fails on an evaluated second operand demonstrates that OR can suppress evaluation.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Complete the standard and programmable method protocols with actual callable methods, and test interaction with file compilation, caching and class redefinition.

**Inferred user intent** Reuse the Lisp compiler for executable forms, leave choice of caching policy measurable, and validate semantics with a separate implementation.

**Commits** Step 2 landed in `b87f71e`. The coordinator's selection cache landed in `c450807`.

### What I did

Added `method-groups.ts` to parse options, qualify methods into the first matching group, enforce required groups and order the members. Added `method-effective.ts` to project arguments, bind lexical aliases and expand local CALL-METHOD. Added `method-combinations.ts` to combine groups or invoke a long-form generator, compile the generated form and use the selected invocation's arguments. Wired the coordinator's cache to selection, owner tracing, retirement and session shutdown. Added `overridden` for the PRINT-OBJECT and MAKE-LOAD-FORM integrations.

### Why

[DEFINE-METHOD-COMBINATION](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_4.htm) separates the time of method grouping from the invocation of an effective form. Compiling operands into ordinary Lisp preserves non-strict operators, complete result packets, lexical variables, normal error transfers and the existing compiler's relocation behavior. The implementation of [CALL-METHOD](https://www.lispworks.com/documentation/HyperSpec/Body/m_call_m.htm) uses the same lexical next chain for real and synthetic methods.

### What worked

`cl/methods` passed 11/11 on `4c151e-j2` and `fc2fea-j2`. The focused probe `d0630c-j2` on tree `5810314803584ea3` also passed 11/11 and reproduced the SBCL observations `(T T T)`, `(2 :PRIMARY)` and `(:LAST (1/2))`. They cover a class name, class object and EQL designator in FIND-METHOD, the identity policy through an around method, and a user-defined NO-NEXT-METHOD. The combined object replay by the object agent reached 777/805 on `3ab99f-j2` and 805/805 on `7559af-j2` after separate class integration.

### What didn't work

The first integrated `cl/ansi-objects` run `a55639-j2` found 658/805 before combination support, with `invalid standard method qualifier` and missing combination definitions. DEFGENERIC.ERROR.1–3 also disagreed after `cannot redefine a non-generic binding as a generic function`. The new parser uses the existing PROGRAM-ERROR path there. The MAKE-LOAD-FORM fixture also exposed the class-name form of FIND-METHOD. The SBCL probe established that an integer symbol was accepted in this context. The code resolves that symbol to a class before testing agreement.

### What I learned

Standard qualifiers do not apply to methods of an explicit short or long combination. Validation of the effective callable must happen under the selected combination. A method-group predicate may call Lisp, allocate or change definitions during construction.

### What was tricky to build

A long-form generator returns code referencing live method identities. The compiler needs relocatable code for the definition and ordinary scoped variables in the generated invocation. Substitute lexical arguments for identity-bearing method records in CALL-METHOD, keep the whole applicable method set during compilation, and give the resulting closure exactly that set at invocation.

### What warrants a second pair of eyes

Review the lexical variable projection and CALL-METHOD argument path for synthesized methods that escape with a next continuation. Check that a generator which replaces its own generic table cannot invalidate the selected list during compilation.

### What should be done in the future

Check the omitted long-form programs independently. Measure the host stack risk with recursive calls under after methods.

### Code review instructions

Read `method-groups.ts`, `method-effective.ts`, `method-combinations.ts`, then `test/generics.test.ts`. Review `sources/20-{combine,protocol,paired}.txt` and their corresponding Gate summaries.

### Technical details

All three focused runs used `npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/methods` in tmux. The script calls one source through SBCL and a new Session and asserts exact output equality.

## Step 4. Compare the omitted long-combination file independently

The pinned test archive's `objects/load.lsp` does not load `objects/define-method-combination-long-form.lsp`. The file is valuable for exercising combinations. Its 28 tests are supplementary evidence and do not change the official registry.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Confirm that long combinations work across an upstream test suite including named groups and argument expressions.

**Inferred user intent** Preserve genuine results with the input programs, setup and counts clearly distinguished.

**Commits** Step 3 landed in `390b289`.

### What I did

Reviewed the pinned source for I/O and other host operations. Read all ten definition blocks and the 28 literal test registrations, in order. Added a Gate entry for just this file. Reused `registry` for SHA-256 verification and isolated extraction, and the object ticket's `prepare` and `compare` functions to run upstream RT. Kept the supplemental packets in a separate trailing field in the driver output. The JS side proves the 28 identifiers are distinct and absent from the official entries.

### Why

This file closes a known gap in the regular object replay. Adding a new set of registered identities to release history would silently change its denominator.

### What worked

`d946b5-j2` on tree `92302dc7a9dc02bc` registered 28 tests and agreed on all 28 with SBCL and RT. The archived expected packet, SBCL result, VM expected values, VM result, and the RT comparison for each case agree. No setup failures remained.

### What didn't work

`npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/method-long` in tmux, `9a110b-j2`, returned 27 matches. `DEFINE-METHOD-COMBINATION-LONG.06.3` failed with `<string>:182: <eval>:0: unbound function SIGNALS-ERROR-ALWAYS`. I reviewed `auxiliary/ansi-aux.lsp` lines 340–343 and added exactly that definition through the existing section loader. Both requested safety settings then reached the intended missing-required-group error.

### What I learned

No custom expected-answer logic is needed. The standard fixture works for supplementary tests as soon as they get their own RT session and accurate prerequisite definitions.

### What was tricky to build

The pinned registry reader intentionally checks a fixed row count. The driver preserves the original rows and appends observations in one extension field, as the object suite does for supplementary metadata. Independent test registration starts after a saved RT tail.

### What warrants a second pair of eyes

Review the driver tail capture and `previous.has(id)` exclusion together. Confirm the archive revision and verify the helper line range on any archive change.

### What should be done in the future

Keep these cases independent until upstream includes the file in the normal load sequence.

### Code review instructions

Read `scripts/21-reference.lisp`, `scripts/21-long.mjs`, `scripts/32-vm.mjs` and `sources/20-{long,extra}.txt`. The recorded runs preceded splitting the suite to its own Gate file so a standard local method run can omit archive fetching.

### Technical details

Link the coverage ticket's `74-inventory.ts` and this ticket's `42-long.ts` together for the supplementary run. The normal focused run needs only `42-methods.ts`. The shared driver timeout matches the Gate command, and each reference observation uses the CL-004 per-case limit.
