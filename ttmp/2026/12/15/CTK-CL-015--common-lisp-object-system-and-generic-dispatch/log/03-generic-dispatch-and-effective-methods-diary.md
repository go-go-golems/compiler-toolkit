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
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/generic-cache.ts
      Note: Measured one- and two-entry selection reuse
    - Path: repo://apps/common-lisp/src/world/generic-dispatch.ts
      Note: Class and EQL specificity, order and applicability
    - Path: repo://apps/common-lisp/src/world/generics.ts
      Note: Generic and method identity, registration, lookup and tracing
    - Path: repo://apps/common-lisp/src/world/method-call.ts
      Note: Lexical next-method continuations
    - Path: repo://apps/common-lisp/src/world/method-combinations.ts
      Note: Effective callable construction and standard control flow
    - Path: repo://apps/common-lisp/src/world/method-effective.ts
      Note: Generated lexical references and argument correspondence
    - Path: repo://apps/common-lisp/src/world/method-groups.ts
      Note: Qualifier patterns and ordered groups
    - Path: repo://apps/common-lisp/src/world/method-syntax.ts
      Note: Lowering DEFGENERIC and DEFMETHOD
    - Path: repo://apps/common-lisp/test/generic-cache.test.ts
      Note: Coverage for alternating and rotating keys, owner retirement and reentry
    - Path: repo://apps/common-lisp/test/generics.test.ts
      Note: Focused semantics and lifetime checks
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/21-long.mjs
      Note: Independent supplementary archive replay
ExternalSources: []
Summary: Dispatch selection, lexical next methods, method combination and lifetime tests.
LastUpdated: 2026-12-15T16:37:11.718554832-05:00
WhatFor: Record experiments, tests and implementation of the method subsystem.
WhenToUse: Review dispatch and updates to generic definitions.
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

## Step 5. Execute standard auxiliary methods on the VM stack

A primary-only recursive program already survived 16,384 steps. Giving it both before and after methods exposed a host recursion bug. The result of the primary call had to stay live during the after methods. The previous implementation saved it in a recursive host call. A shared compiled Lisp function now owns that control flow.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Measure a genuine failure mode for callable method combinations, keep collector ownership precise, and check the seam with class initialization and printing.

**Inferred user intent** A method's behavior should remain usable in deep recursion and under redefinition.

**Commits** Step 4 landed in `a10e51b`.

### What I did

Moved standard method grouping into `Combinations`. With no auxiliary methods, a selected primary still redirects directly to its body. Otherwise the selected groups, actual arguments and a traced invocation token enter a lazily compiled helper. Two DOLIST forms run the auxiliary groups. MULTIPLE-VALUE-PROG1 saves the complete primary result during after calls. Reused the effective-method CALL-METHOD operation to invoke each body.

Validated the lifetime of a saved continuation over both replacement and FMAKUNBOUND. Corrected qualifier agreement to EQUAL while keeping EQL specializers and class identity. Checked nested MAKE-METHOD calls with replacement arguments, and tested the CONTROL-ERROR rule when the next list is absent. Extended `overridden` to accept the system printer's several defaults. Added a flag for the class protocol to delegate initarg validation to its slot-aware checker. A rest-only host method no longer bypasses key validation just because its own implementation forwards arguments. Document lookup now uses the installed combination object directly.

### Why

A single compiled helper is sufficient for all arrangements of standard auxiliary methods. Compiling each generic separately on every cache miss would create program objects in the dispatch path. A single ordinary helper lets the VM handle stack growth, control transfers and saved values using its existing implementation. The class agent independently marks the ordinary class protocol methods. With the coordinator's permission, `object-protocol.ts` marks the structure allocation method.

### What worked

`baf3f4-j2` passed the 12 tests including the new recursion case. `8dffe8-j2` passed 15/15 and measured exactly 32,771 active VM frames, one outer program and two per invocation. The initial call plus 16,384 recursive steps produced 16,385 before and 16,385 after invocations with final packet `(:DONE :SECOND)`. The active generic and detached primary both survived forced collection while the saved continuation was reachable. Both were reclaimed after assigning NIL to that last reference. `c06611-j2` on tree `9c443f2660f36dea` passed all 15 after the initarg and documentation changes.

### What didn't work

`npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/methods` via tmux failed in `1e68e4-j2` on tree `cb75cf0b869b22c0`. The test `before and after methods use VM frames and keep each primary packet` reported `Maximum call stack size exceeded`. The stored log elides duplicate `<string>:186:` spans to keep the original stack readable. A source search with a shell wildcard for `apps/common-lisp/test/generic-*` reported `zsh:1: no matches found`. The relevant tests live in `generics.test.ts`.

### What I learned

[Agreement](https://www.lispworks.com/documentation/HyperSpec/Body/07_fc.htm) is a different relation for qualifiers than for specializers. Two independently allocated strings with identical contents are valid agreeing qualifiers. [Generic keyword checking](https://www.lispworks.com/documentation/HyperSpec/Body/07_fe.htm) is independent of whether a method uses a host callback or bytecode.

### What was tricky to build

A before method can replace a primary and release its last ordinary binding. The compiled helper receives a traced token for the entire selection before any callback runs. Both the ordinary and synthesized methods capture each call's token, so a repeated next call never consumes the previous invocation's state.

### What warrants a second pair of eyes

Review the slot-aware checker alongside `Method.initargs`. Only a built-in method intentionally delegating that responsibility should set this field. Confirm the no-change fast path of `overridden` handles exactly the supplied default method identities.

### What should be done in the future

Exercise selection cache replacement and retained method plans in the coordinator's experiment. Check the group diagnostic path and the remaining combination edge cases.

### Code review instructions

Read `Combinations.series`, `Combinations.standard` and `MethodCalls.advance`, then `test/generics.test.ts`. The four Gate outputs and summaries use prefixes `sources/20-{aux,series,lifetime,initargs}`.

### Technical details

The shared series function contains no captured method objects. Its arguments carry the before, primary and after lists and the token. A nonlocal exit unwinds the same VM instructions as it would in an ordinary explicitly written MULTIPLE-VALUE-PROG1.

## Step 6. Make method group diagnostics usable and recheck both Gate suites

The grouping procedure previously accepted :DESCRIPTION and discarded it. The final descriptor retains the variable, description, required flag and patterns as literals. The order remains a separate evaluated expression in the lexical environment of the combination definition.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Complete the standard method-group protocol and close the independent method checks.

**Inferred user intent** Keep grouping and error handling understandable for a person writing a custom combination and usable in the existing compiler.

**Commits** Step 5 landed in `6e38e9b`.

### What I did

Added lazy FORMAT of the group role when equally specific methods in the same group would be ambiguous. The default description includes the variable and the patterns. An unmatched method now uses the public [INVALID-METHOD-ERROR](https://www.lispworks.com/documentation/HyperSpec/Body/f_invali.htm) path. Added tests for explicit role formatting, missing role matches and an explicit [METHOD-COMBINATION-ERROR](https://www.lispworks.com/documentation/HyperSpec/Body/f_meth_1.htm) with a computed argument.

### Why

A user-provided role description can refer to method qualifiers. Formatting it only when needed avoids executing a user formatter while a method would otherwise be selected successfully.

### What worked

`npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/methods` in tmux, `fbd910-j2` on `10353f5072cb04b3`, passed all 16 focused tests and the paired SBCL probes. With just the two archive links, `npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/method-long` in tmux, `ec6fd7-j2` on `3a933022bd30ad78`, passed all 28 supplementary cases again. Both local 42 links and the temporary inventory link were removed by filename after the requests.

### What didn't work

The previous parser accepted a description without keeping it. Code review against the [long-form grouping rules](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_4.htm) identified this before the final diagnostic tests. All added assertions passed on their first run.

### What I learned

The static descriptor and its dynamic ordering form have different evaluation times. Keeping that distinction in generated syntax lets the compiler preserve lexical evaluation without an additional interpreter.

### What was tricky to build

A formatter may execute Lisp and allocate. The original qualifier values and descriptor must remain live while the formatter executes. Method selection already retains the method objects, and the descriptor is an active argument to the grouping operation.

### What warrants a second pair of eyes

Check `groupMethods` for left-to-right predicate calls, wildcard tails and the placement of the ambiguity check. The independent long replay uses the same archive digest and source setup as the object agent's registry harness.

### What should be done in the future

The coordinator owns combined class checks, the direct versus cached comparison and the final host checkpoints. The scope here covers standard generic and method objects. Programmable metaclasses and an external metaobject protocol are separate work in the roadmap.

### Code review instructions

Start with `sources/20-roles.txt` and `sources/20-complete.txt`. Follow the three failing-by-design Lisp calls in the final test to their specific diagnostics in `method-groups.ts` and `method-combinations.ts`.

### Technical details

Related the diary to the implementation, tests and supplemental script via `docmgr doc relate --doc`. The two Gate summaries are `sources/20-gate-roles.txt` and `sources/20-gate-complete.txt`.

## Step 7. Decide on the smallest alternative that can reuse alternating keys

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Add one experimentally justified selection policy, compare its semantics with the existing policies and let the coordinator measure it under the isolated timing protocol.

**Inferred user intent** Use the object system to test a compiler strategy in a realistic workload. Count missed opportunities and make the negative result reproducible.

**Commits** Step 6 landed in `ad7e53b`. The decision below precedes the implementation.

### What I did

Read `sources/cl15-selection.csv`, `scripts/06-dispatch.mjs`, `scripts/09-cache.mjs`, `generic-cache.ts` and `generic-cache.test.ts`. The coordinator's first run has 13,312 alternating calls with 13,312 misses and 13,311 replacements under `last`. The EQL alternation has 12,544 misses and 12,543 replacements. The measured paired speedups are 0.927 and 0.894 respectively. The combined workload benefits from retaining effective code, with 8,191 hits in 8,192 calls and a paired speedup of 18.274.

### Why

Direct search is the simple control. Retaining one selection works for uniform calls and preserves a compiled effective method. It cannot retain both keys that alternate on these traces. Two is the smallest useful change. A larger table or global polymorphic cache would add retention without evidence that any measured case needs it. The experimental policy is named `two` and the default stays `direct`.

### Technical details

Use one invalidation decision and one list of EQL candidates per generic. Keep the most recently used selection first. Compare class identities and matching specializer words once per argument, with no saved arbitrary argument. A hit in the second position promotes it. A miss fills an empty slot first, then evicts the least recently used. Counter `retained` counts valid selections, `invalidations` counts invalidated generic tables, and `replacements` counts evictions at capacity. Mutate only cache ownership and keys. Active executions retain their own selection and next continuations.

### What warrants a second pair of eyes

The second effective plan must be traced just as the first is. Neither should survive invalidation solely because the host still indexes an old table. Reentry while a generator runs may evict the very selection being compiled. An eventual plan publication must land on that selection, without overwriting its replacement.

### What should be done in the future

Test class and EQL alternation plus a rotating third key. Use a retained literal created by the generator to observe plan reachability directly. Run the existing object cache and class tests in Gate once the shared configuration is free. The coordinator owns timing and the final default.

### What I implemented

Added `two` beside `direct` and `last`, using a shared table per generic. Capture the method, class and combination revisions once for that table and gather matching EQL candidates once. Compute a probe key at lookup from class identities and matching candidate words, in precedence order. On a miss at capacity, give the displaced key storage to the next probe. The evicted selection may still be in use during a recursive call. No lookup changes its methods, keys or pending plan. The owner explicitly traces both currently valid assembled plans.

Added tests in `test/generic-cache.test.ts`. The existing `scripts/09-cache.mjs` runner already imports the suite and three independent integration files, so it needs no change. The shortest two complete cycles exercise both second-slot hits with two classes or two distinct EQL outcomes. Two cycles through three keys verify the displacement boundary. A noncyclic trace verifies that promotion changes which key is replaced. Additional tests inspect temporary literal lifetime through the collector and cause a long combination generator to reenter itself twice while its effective method is under construction.

### What didn't work

The first `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts` returned `(linked already)`. Between that check and the request, the configuration was unlinked after the coordinator's smoke test. The first tmux invocation of `npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-cache` reported `nothing to submit`. I recorded this in `sources/20-gate-two.txt` and repeated the link and request after handoff.

### What worked

Rerunning `cl/object-cache` in tmux on `0b5bcc734e73768e` gave `36c772-j2`, 42 passed and 0 failed. The two alternating traces each made two initial misses and two subsequent hits with zero replacements. The rotating-three negative control made six misses, four replacements and zero hits. The promotion trace made two hits, three misses and one replacement. Reentry during combination generation retained both nested plans and recorded two hits, three misses and one replacement.

### What I learned

The VM can expose each plan's ownership without a debugging API. The combination generator constructs a fresh list and places it in the effective form as a quoted literal. Returning that literal as a value lets the test capture its heap identity. After dropping the borrowed result, a collection distinguishes retention by a plan from ordinary return ownership. Exactly the least recently used literal retired on eviction. Both remaining literals retired on invalidation, and both replacement literals retired after FMAKUNBOUND.

### What was tricky to build

Publishing a compiled plan to a mutable slot could install it on a newer key after reentry. Each miss allocates the normal fresh selection, and only that selection receives its compiled plan. This works even when an invocation has lost its cache slot before its generation finishes.

### Code review instructions

Read `Dispatch.entry`, `Dispatch.lookup` and `Dispatch.references` in `generic-cache.ts`. Inspect `generic-cache.test.ts` for the four traces and the two lifetime tests. `sources/20-gate-two-run.txt` and `sources/20-two-run.txt` contain the confirmed Gate record. Only `40-class.local.ts` was unlinked after this check.
