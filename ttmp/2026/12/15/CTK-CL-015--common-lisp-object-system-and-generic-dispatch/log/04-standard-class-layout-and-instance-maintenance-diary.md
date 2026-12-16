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
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/class-forms.ts
      Note: Shared DEFCLASS and DEFINE-CONDITION syntax
    - Path: repo://apps/common-lisp/src/world/class-layouts.ts
      Note: Effective class layouts and storage
    - Path: repo://apps/common-lisp/src/world/classes.ts
      Note: Slot protocol and initialization
    - Path: repo://apps/common-lisp/src/world/output.ts
      Note: Generic printer and noninteractive descriptions
    - Path: repo://apps/common-lisp/test/classes.test.ts
      Note: Standard class behavior under collection
    - Path: repo://apps/common-lisp/test/printing.test.ts
      Note: Stream and dispatch regressions
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-classes.mjs
      Note: SBCL comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/11-records.tsv
      Note: Comparison of CLHS, SBCL and current image
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/11-transitions.mjs
      Note: Finite standard slot transitions
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/12-print.mjs
      Note: Independent SBCL comparison
ExternalSources: []
Summary: Implement and qualify the CLOS instance protocol, effective slots, class revisions and initialization.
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

## Step 2 — Define, migrate and trace standard instances

The reference and shared class grammar landed in `c25cb78`. I implemented the private storage model and standard protocols, then exercised them against SBCL and direct tests. The first two integrated runs identified a second reference anomaly and a root-class type bug respectively.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Implement creation, slot access, subclass propagation and redefinition using the common registry and method table. Coordinate ordinary class integration with the other record backends.

**Inferred user intent** Provide one observable Lisp dispatch path for system and user methods, with explicit evidence for callback order and memory retention.

### What I did

Classes installs DEFCLASS, WITH-SLOTS and WITH-ACCESSORS, the functions implementing the public slot protocol and the generic methods for allocation, initialization, obsolescence and class changes. The shared MethodTable installs generated readers and writers and resolves method keyword declarations before construction. Actual initialization arguments preserve duplicates and leftmost alias precedence. A private two-word record carries only the class of an unallocated instance into applicability checks. The probe never enters a user method.

Layouts tracks the direct definition on a class identity and builds effective slots from the precedence order. Local data occupies a separate vector so that the same instance record can change classes. The heap traces each version, its effective slot names, thunks, shared cells and its successor. Rebuilding a class publishes new layouts for existing descendants. An instance retaining an old version can follow each intervening transition on first access, even if a slot was dropped then reintroduced. The new vector becomes visible before the update hook. A guard prevents another migration during a callback. Class changes instead keep a separate temporary previous-state record while invoking the different-class hook.

### Why

A map from a slot name directly to the most recent offset loses the value in an obsolete shared cell. An old-to-new copy by name alone accidentally retains a field that was removed and later reintroduced. Version links preserve the required path. The class roots only its current version, allowing the obsolete path and the lexical scope captured in its initforms to be collected when no instance needs them.

### What worked

Typecheck passed on both requests. [The first request](../scripts/10-initial.txt), tree `ae6c20a05e4f7336`, job `55f341-j3`, passed seven direct groups. [The next request](../scripts/10-versions.txt), tree `53cce458d585d383`, job `9f94c8-j3`, paired [all eleven direct SBCL packets](../scripts/10-observed.jsonl). The 10 passing test groups include lexical scope under stress collection, inherited readers accessing local replacements for shared slots, lost and newly introduced slots, forced migration, observing an old instance after name detachment, prior-object visibility during CHANGE-CLASS, method replacement and a fresh-world compiled file. The weak lifetime assertion proved an obsolete initializer's result remained live before access and was gone once the record migrated and the update log was cleared.

### What didn't work

The initial invocation first received “The automatic permission approval review did not finish before its deadline.” A read of the pending `10-initial.txt` before the retry reported “No such file or directory”. The retry succeeded in submitting the test.

The first request preserved BLANK as unbound across a redefinition. The [reference result](../scripts/10-unbound.jsonl) was `(BLANK ADDED)` for the new slots, and the toolkit reported `(ADDED)`. [CLHS 4.3.6.1](https://www.lispworks.com/documentation/HyperSpec/Body/04_cfa.htm) defines additions through the absence of a name and preserves a retained unbound state. The current paired program supplies 55 to BLANK in the original instance. Separate local regressions retain the discarded unbound slot and the unbound retained case.

The second request had one failing group. `(typep (make-instance 'standard-object) 'standard-object)` returned NIL rather than T. The shared registry already classifies subclasses correctly. I reported the tagged root case to the registry owner.

### What I learned

A shared slot changing to local preserves its value, while the reverse direction discards the local value into the property list. A slot containing NIL contributes a pair. An unbound local contributes its name only. The old object's vector can be held as-is for CHANGE-CLASS because publishing the replacement swaps in a different vector.

### What was tricky to build

The class identity is also the object used for method dispatch. Parent redefinition must rebuild all affected layouts without running obsolete instance methods before a particular object is ready. Forward parents complicate timing further. A direct shared initializer can run immediately. An inherited value form may require the parent definition and runs at resolution.

### What warrants a second pair of eyes

Check which objects own generated method references, how heap metadata releases historic layouts and the selection of keywords for MAKE-INSTANCE, REINITIALIZE-INSTANCE and the two update hooks.

### What should be done in the future

Recheck the root-class fix with the owner. Stress accessors and class changes with a collection on every allocation, including dynamic protocol hooks.

### Code review instructions

Read class-forms.ts, then Layouts.build, Layouts.define, Classes.installProtocol and Classes.ensure. Finally compare the direct test for discarded unbound locals with both observations of BLANK.

### Technical details

```sh
tmux new-session -d -s c15-layout-initial '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/classes,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-initial.txt 2>&1'
tmux new-session -d -s c15-layout-versions '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/classes,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-versions.txt 2>&1'
```

## Step 3 — Isolate failed forward resolution and trace only live generated methods

The first implementation landed in `2ba6508`. The archive replay exposed two defects outside the direct examples. Both are fixed in the shared paths, with new regressions. Heap checks now cover migration in both directions with every allocation collecting.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Use independent evidence to repair semantic and lifetime issues that isolated examples did not cover.

**Inferred user intent** A failed declaration should not affect later valid work. Removed methods should have the same lifetime as other replaced callables.

### What I did

Read the other worker's object suite log `a55639-j2`. The nine FIND-CLASS failures followed a deliberate conflict in DEFCLASS.FORWARD-REF.4. I moved the end of the pending declaration state to the point where all parents exist, before attempting their linearization. I added a single check to the shared keyword parser, with approval from the coordinator. I made the generated method removal index weak, retained a prior inherited shared value when a new definition supplies its own cell, and added stress tests that read slots from update callbacks.

### Why

The forward declaration already has every parent once resolution becomes possible. If the class is then inconsistent, unrelated declarations must not retry its invalid ordering. For keywords, [CLHS 3.4.1.4](https://www.lispworks.com/documentation/HyperSpec/Body/03_dad.htm) and [3.5.1.5](https://www.lispworks.com/documentation/HyperSpec/Body/03_eae.htm) require the name itself to be a symbol. The shared parser already owns ordinary lambda lists, generic calls and initializer argument lists. Checking once there also handles open lists and calls supplying :ALLOW-OTHER-KEYS.

### What worked

[Gate](../scripts/10-stress.txt) tree `70fda7221769f439` passed typecheck and cl/classes. Job `3e5deb-j3` passed all 15 direct groups and all 11 paired SBCL observations. The coordinator fixed STANDARD-OBJECT root membership. New checks prove the replaced method and a detached unreferenced class are dead after collection. Repeated collections during slot migration preserved the discarded value list, the updated vector, the reentrant after method's result and the unboundness of a retained slot.

### What didn't work

The object worker's first workload `cl/ansi-objects` in job `a55639-j2` reported `<string>:192: <eval>:0: <eval>:0: inconsistent class precedence` in FIND-CLASS.15 through .23. SHARED-INITIALIZE.ERROR.4 reached observation and failed with `cannot print record readably` because an invalid call returned an object instead of raising PROGRAM-ERROR. A direct regression now checks the actual condition for functions, generic methods, MAKE-INSTANCE and SHARED-INITIALIZE. The worker retains the full archive invocation and records its independent results.

### What I learned

An invalid pending hierarchy could appear to be nine unavailable operations if each registration was treated independently. Reproducing the order of definitions and looking at the first deliberate conflict isolated the cause.

### What was tricky to build

An accessor definition remembers method identities to retire exactly the generated definitions. Tracing those identities as strong references kept already-replaced methods alive until redefinition. The generic now owns each active method. The removal index stores stable handle numbers only and retiring a superseded method is harmless.

### What warrants a second pair of eyes

Review the interaction between pending state and the class registry. The shared parser change also reaches the built-in keyword APIs and deserves full-suite checks by the coordinator.

### What should be done in the future

Qualify the archive with the condition, documentation, class identity and file work assembled. The coordinator owns both architecture gates and the archive worker owns the original registrations.

### Code review instructions

Check the final four tests in classes.test.ts and inspect the scope that protects an update's arguments before replacing the local vector.

### Technical details

```sh
tmux new-session -d -s c15-layout-stress '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/classes,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-stress.txt 2>&1'
```

## Step 4 — Enumerate local and shared slot transitions

The lifecycle fixes landed in `11639d0`. The two earlier observations of BLANK suggested that comparing against a second implementation alone might give the wrong conclusion about boundness. I therefore enumerated the whole one-slot transition space and compared both systems with the language rules.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Use a finite exhaustive program family to isolate which allocation and update rules need direct tests. Check how redefinition, initialization and CHANGE-CLASS interact.

**Inferred user intent** Produce reproducible evidence about the domain covered and expose any disagreement even when the toolkit agrees with the language specification.

### What I did

Added [11-transitions.mjs](../scripts/11-transitions.mjs) and the `cl/class-transitions` suite to [41-classes.ts](../gate/41-classes.ts). The program generator chooses one of two operations, DEFCLASS revision or CHANGE-CLASS. The original class either lacks the slot, or stores it locally or in the class. A present slot starts unbound, bound to NIL or bound to :OLD. The target slot is absent, local with an initform, or shared with an initform. This gives 2 × (1 + 2 × 3) × 3 = 42 transitions. These are separate directed checks and add no registrations to the ANSI inventory.

Each program preserves an instance in a global variable, changes its class or revises its class definition and forces collection before observation in the toolkit. A separate ALLOCATE-INSTANCE supplies a peer with uninitialized locals. After reading the changed object, the program writes :OBSERVED and reads the peer. This second observation tests shared storage directly.

### Why

[CLHS 4.3.6](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm) and [4.3.6.1](https://www.lispworks.com/documentation/HyperSpec/Body/04_cfa.htm) specify retained and new slots across redefinition. [7.2.1](https://www.lispworks.com/documentation/HyperSpec/Body/07_ba.htm) and [7.2.2](https://www.lispworks.com/documentation/HyperSpec/Body/07_bb.htm) describe the different-class update. The expected rule depends on the specific operation.

| Destination | DEFCLASS revision | CHANGE-CLASS |
| --- | --- | --- |
| Absent | No accessible slot | No accessible slot |
| Local | Preserve an old slot of either allocation, otherwise initialize | Preserve an old slot of either allocation, otherwise initialize |
| Shared | Preserve an old shared cell, otherwise initialize | Use the destination class's existing cell |

The third row matters when a class changes a slot's allocation. The value in a former local does not become the new shared value. A separate existing class already owns its shared value.

### What worked

The [first enumeration](../scripts/10-matrix.txt), job `c7c380-j2`, matched all 42 prescribed outcomes. The [combined request](../scripts/10-phases.txt), tree `91ab663eb9c053fc`, passed typecheck, cl/classes (`6fbe50-j3`, 17 direct groups and 11 paired packets) and cl/class-transitions (`6fbe50-j4`). See the [full matrix](../scripts/11-records.tsv) and [version and result counts](../scripts/11-summary.json).

I also changed an obsolete instance's class before reading a single slot. The update log first recorded the inherited revision, then a different-class hook observing the updated source and distinct new identity for the temporary copy, then the shared initializer. It selected only FRESH. The explicit :HELD argument overrode the before method, :SEED set through the shared protocol suppressed FRESH's initform, the destination's shared value reached a second instance and a keyword declared exclusively by INITIALIZE-INSTANCE was rejected by CHANGE-CLASS. A separate test confirmed an overriding shared declaration has storage independent from its former inherited cell.

### What didn't work

SBCL `2.2.9.debian`, measured by LISP-IMPLEMENTATION-VERSION in the driver, matched 41 of 42. In `redefine-class-unbound-class`, SBCL reported `(:FRESH :OBSERVED)` and the toolkit returned `(:UNBOUND :OBSERVED)`. The original slot is shared and unbound. The replacement definition retains shared allocation and supplies a new initializer. [CLHS 4.3.6](https://www.lispworks.com/documentation/HyperSpec/Body/04_cf.htm) specifies that the existing shared slot stays unbound. The check uses the prescribed result and records the SBCL observation independently. The earlier BLANK observations concerned an unbound local and its hook arguments, a separate question from the stored value observed here.

### What I learned

A class change that targets a local slot can use the common move operation for either kind of source. Default initialization arguments apply to creation alone. The eligibility of an initarg depends on the methods of the operation in progress, as specified by [CLHS 7.1.2](https://www.lispworks.com/documentation/HyperSpec/Body/07_ab.htm).

### What was tricky to build

A class lookup alone does not reveal whether previous storage still needs updating. The previous object must reflect the source instance after pending revisions. The method protocol may then read both state versions without accidentally updating the old vector again.

### What warrants a second pair of eyes

The experiment uses one slot and two fresh class names for each CHANGE-CLASS case. It does not exhaust class precedence graphs or side effects of arbitrary methods. Direct tests address multi-slot effects, inheritance, lexical captures and reentrant methods. After this run the coordinator requested a foreign allocation callback and local-only projection for condition literals. I added those to the existing slot storage protocol.

### What should be done in the future

The archive worker's independent run `3ab99f-j2` recovered the earlier FIND-CLASS and SHARED-INITIALIZE failures, with 777 of 805 object registrations matching at that point. The remaining 28 concerned structure ALLOCATE-INSTANCE and the two load-form APIs handled by the coordinator. Repeat the integrated checks after those land.

### Code review instructions

Compare the `retained` branch in the generator with the table above, the three output columns in the TSV, and the final two direct tests. A post-run `ls .gate.d/41*` reported `zsh:1: no matches found: .gate.d/41*` after the successful unlink.

### Technical details

```sh
tmux new-session -d -s c15-layout-matrix '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/class-transitions; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-matrix.txt 2>&1'
tmux new-session -d -s c15-layout-phases '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/classes,cl/class-transitions,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-phases.txt 2>&1'
grep '^CASE' /home/manuel/.cache/ctk-gate/gated/local-jobs/6fbe50-j4/log | cut -f2- > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/11-records.tsv
grep '^TRANSITIONS' /home/manuel/.cache/ctk-gate/gated/local-jobs/6fbe50-j4/log | cut -d ' ' -f2- > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/11-summary.json
```

## Step 5 — Qualify condition allocation through the common slot interface

The coordinator added the foreign storage backends. I exposed an optional allocation callback and forwarded the local-only storage selection used for literal capture. A joint regression allocates a condition, a structure and a standard instance with effectful initializers. None of the three initializers ran, the condition retained its shared value, and each public slot write was visible through the matching representation.

**Prompt context** The user request is quoted in Step 1.

**Validation** [Gate](../scripts/10-foreign.txt) tree `fd008907918559ab`, jobs `a6b645-j2` through `a6b645-j4`, passed typecheck, 18 direct groups, 11 paired SBCL forms and 42 independently checked transitions. The same one reference disagreement remained. No further failures. The coordinator owns complete file and host qualification.

```sh
tmux new-session -d -s c15-layout-foreign '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/classes,cl/class-transitions,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-foreign.txt 2>&1'
```

## Step 6 — Make PRINT-OBJECT generic without replaying user output

### Design supplement before implementation

The lifecycle and transition suites landed in `e483b7e`. The next entry covers output generated by WRITE, PRIN1, PRINC, PRINT, PPRINT, string variants, FORMAT and condition reports for the same synchronous Session. The [PRINT-OBJECT protocol](https://www.lispworks.com/documentation/HyperSpec/Body/f_pr_obj.htm) requires default methods on STANDARD-OBJECT and STRUCTURE-OBJECT and an applicable method for all objects. Install those on the existing method table and use an additional T method. Keep the data-only printer as the default body. Pretty-dispatch selection takes priority on a pretty write. An explicit PRINT-OBJECT call and a delegated default method bypass that selection for the current object alone. Children must retain dispatch. This separation also supports CALL-NEXT-METHOD in a custom printer.

The simplest alternative would call through the VM for every scalar and every cons. Doing that for ordinary structures would recursively enter the machine at every depth and bypass the printer's explicit work list. Instead ask MethodTable.overridden whether the selected plan contains a user method. Keep ordinary output iterative when only the three default methods apply. The actual stream is passed to methods and report functions. A protected callback can allocate, replace a slot, invoke another writer or transfer control. Pending emission work and the currently dispatched object must remain traced until the callback returns.

[PRINT-CIRCLE](https://www.lispworks.com/documentation/HyperSpec/Body/v_pr_cir.htm) covers cycles a user method reveals through writes to the supplied stream. The existing passive pass sees conses, arrays and structure fields but cannot see arbitrary objects chosen by Lisp. A second run of the method would duplicate side effects. For graphs with potentially opaque output, reserve insertion locations as values are first emitted. On a repeat, fill the original prefix with a definition label and write a numbered reference at the current location. Use the existing layout tape for pretty output and stream interception for buffered text. An independent destination starts its own numbering. [PRINT-LEVEL](https://www.lispworks.com/documentation/HyperSpec/Body/v_pr_lev.htm) must advance exactly once on the child path even when a method delegates to the default. Check all paths with a forced collection, an escaped method, a nested call and an SBCL comparison. Host debugger inspection remains independent of application-defined methods.

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Complete the class protocol at the Lisp-facing output boundary. Keep the same implementation for ordinary, nested and report-driven output. Reuse the formatter, layout tape and method selection services.

**Inferred user intent** Printer methods should be ordinary generic methods with the same applicability, stream, values and nonlocal-control semantics as other user methods.

### What I did

Inspected the existing printer, stream interception, pretty dispatch, machine and condition report code. EQUALP.36 in the pinned archive compares two distinct instances with matching slots and has no dependency on printing. Reported that finding to the coordinator. Requested a default method set for MethodTable.overridden so multiple applicable default methods can stay on the direct printer path.

The coordinator added [DESCRIBE](https://www.lispworks.com/documentation/HyperSpec/Body/f_descri.htm) and [DESCRIBE-OBJECT](https://www.lispworks.com/documentation/HyperSpec/Body/f_desc_1.htm) to the scope after reviewing the standard generic-function inventory. DESCRIBE resolves the supplied stream and discards method results. Use the class subsystem's delayed slot-names callback for a noninteractive report, including unbound slots. Track recursion on the actual destination for user methods that call DESCRIBE recursively, with an active object set and indentation. Calling the static printer alone would not handle recursive descriptions or user-defined generic methods.

I added standard generic methods and a fast check for applicable user methods. The default path reuses the pending printer stack and skips generic dispatch only for the root of a delegated write. I rooted pending tasks for destructive callbacks, kept per-destination label state alive across recursive calls and gave condition reporters the live output stream. I flagged system methods accepting initialization arguments so that the shared dispatch layer can distinguish those from unrestricted rest parameters.

### Why

An identity-only criterion for print recurrence cannot distinguish a method delegating to its superclass from an ordinary recursive write to the same object. The first needs the default renderer at the current print level. The second needs a back reference or the next print level.

### What worked

On tree `69dfec7700d0ca65`, job `f940bb-j3` matched all 11 SBCL packets and passed 31 printer, formatter and recovery tests. The class and typecheck suites passed in the same request. The ANSI agent separately confirmed the DESCRIBE-OBJECT entry in the function inventory. `scripts/12-packets.txt` records the comparison.

### What didn't work

Tree `a618ae4ab57ec1a7`, job `e6ddae-j3`, matched SBCL but failed recovery.test.ts:56 with four callbacks for one warning. The expected payload was `['error','WARNING: use "later"\n']`. The delivered events split it into `'WARNING: '`, `'use '`, `'"later"'` and a newline. I changed Output.warning to use Pretty.field on the same stream, preserving the Lisp stream identity and issuing one host write.

### What I learned

A wrapper sufficient for a top-level debugger report can change the identity and recursion behavior of a nested user writer. Tracking the operation by destination also makes object descriptions to independent streams independent.

### What was tricky to build

A repeated object can first appear inside user code after the passive graph walk has completed. Prefix reservations allow one execution of the Lisp method. The work stack must also survive an earlier callback deleting the only list link to a pending child.

### What warrants a second pair of eyes

Inspect transitions between direct output, the pretty tape and temporary formatting fields. A pending label has to be resolved before that field is rendered.

### What should be done in the future

Check recursive output with width-bearing FORMAT directives and mixed pretty flags. The coordinator runs cross-host and application checks.

### Code review instructions

Read Output.write, the default method installation, Printer.emit and LayoutTape.reserve alongside the new printing.test.ts cases. Compare the first two gate receipts below. No laptop performance conclusion is drawn from these checks.

### Technical details

```sh
tmux new-session -d -s c15-layout-print '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print.txt 2>&1'
tmux new-session -d -s c15-layout-print2 '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print,cl/classes,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print2.txt 2>&1'
```

**Implementation commit** `b45cc41` includes the generic output protocol, class method flag and first comparison.

## Step 7 — Resolve recursive FORMAT fields against the actual stream

### Prompt Context

**User prompt (verbatim)** (see Step 1)

**Assistant interpretation** Qualify the full nested printer call, including formatting operations that buffer output and temporarily change dynamic controls.

**Inferred user intent** Preserve circularity, observable stream identity and callback count across compositions of the printer and formatter.

### What I did

I verified [decimal directives](https://www.lispworks.com/documentation/HyperSpec/Body/22_cbb.htm), [fixed-point directives](https://www.lispworks.com/documentation/HyperSpec/Body/22_cca.htm) and [sharing in user methods](https://www.lispworks.com/documentation/HyperSpec/Body/v_pr_cir.htm). I extended the reference script with recursive width-bearing directives, alternate pretty settings, fallback printing and a first occurrence inside a padded field. The self-reference probe contains an explicit dynamic guard that prints `detached` if a broken protocol attempts to call the method again.

One layout tape now owns deferred insertions across local changes of *PRINT-PRETTY*. An installed pretty dispatch function can reveal cycles in a graph with no records. I included it in the decision to retain labels, with an object containing a cons as a direct regression. The field records its text range, reserves an insertion point at the appropriate end, and recalculates padding before line layout. Recalculation reads the completed text and never calls the method again. Normal fields with no outer tape use the existing Pretty.field stream interceptor.

### Why

A new string output stream changes the destination identity. The recursive output receives an unrelated definition table and loses references to the outer object. Capturing just text also fixes the field width too early. For a field printed before its later reference, the prefix itself occupies three columns in the test case.

### What worked

- `4c0cb9-j3` on `66c37e2e69b42d49` matched 16 independent reference results and passed the grouped tests.
- `63ce50-j3` on `c9054f230ff4b4ae` matched all 17 stable SBCL observations and passed 32 printer, recovery and formatter tests. The companion typecheck passed. The extra observed text was `<#1=(:X)   >/#1#`.
- `docmgr doctor --ticket CTK-CL-015` reported all checks passed after relating output.ts, printing.test.ts and scripts/12-print.mjs. The coordinator now owns any subsequent use of the local Gate link.

### What didn't work

- `330f59-j3` reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal`. Recursive noninteger ~5D gave `#1=<  #1#>` against `#1=<#1#>`. The method writing a fresh list twice gave `begin/#1=(:X)/#1#` against `begin/(:X)/(:X)` for both pretty settings.
- `63d9a8-j2` produced the same assertion failure on the noninteger fallback. An independent symbol probe yielded `<    X>|<    X>|<    X>|<    X>` against `<X>|<X>|<X>|<X    >`. I changed the integer fallback to ordinary aesthetic printing and kept the extra floating field width. With a persistent shared list both engines agreed about sharing.
- `452439-j2` reported `src/world/format.ts(311,54): error TS1002: Unterminated string literal.` and the companion job could not parse the file. A replacement string containing a dollar sign followed by a quote accidentally repeated the suffix of the file. I removed that duplicate and used a literal callback replacement.
- `89df70-j2` failed the new padded occurrence with `<#1=(:X)      >/#1#` against `<#1=(:X)   >/#1#`. I added the width recalculation above.

### What I learned

The identity of a list freshly allocated inside a method changes between executions of that method. Replacing the one allocation with a persistent list isolated that difference and left the two writes intact. The fresh-list result remains a separate regression in printing.test.ts. The two exploratory mismatches are excluded from the 17 stable exact comparisons and retained in scripts/12-fields.txt. I kept the single-execution implementation because it preserves actual identity within the method call, including when creating a list has visible side effects.

### What was tricky to build

The tape initially advances the stream's intercepted column using the then-current padding. Before layout, fields finalize inner ranges before enclosing ranges. A character count includes only the text that reaches the stream. The cost of adjusting fields is proportional to the sum of their nested text lengths and can be quadratic with deeply nested padded directives. Ordinary unpadded writes have no field work.

### What warrants a second pair of eyes

Review interactions between delayed prefixes, tabs depending on the provisional column, and line breaks inside a padded pretty block. The reference set does not cover every combination. Case conversion and multi-clause justification still use completed text fields.

### What should be done in the future

Use actual application workloads to decide whether deeply nested alignment needs a cumulative width index. Run the broader reference cohorts in the coordinated qualification.

### Code review instructions

Read the layout and formatter changes together with the last test in printing.test.ts. Replay cl/object-print through the ticket link. Compare the 17 paired outputs with the earlier failures in scripts/12-fields.txt.

### Technical details

```sh
tmux new-session -d -s c15-layout-print3 '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print3.txt 2>&1'
tmux new-session -d -s c15-layout-print4 '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print4.txt 2>&1'
tmux new-session -d -s c15-layout-print5 '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print5.txt 2>&1'
tmux new-session -d -s c15-layout-print6 '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print6.txt 2>&1'
tmux new-session -d -s c15-layout-print7 '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print7.txt 2>&1'
tmux new-session -d -s c15-layout-print8 '(npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts && npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-print,typecheck/apps/common-lisp; npm run -s gate -- unlink 41-classes.local.ts) > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/10-print8.txt 2>&1'
```

**Implementation commit** `7dcdd30` includes the layout and formatter fixes, the new reference cases, and both successful and unsuccessful observations. The final qualification for this step was the narrowed local request. Cross-host qualification belongs to the coordinator.
