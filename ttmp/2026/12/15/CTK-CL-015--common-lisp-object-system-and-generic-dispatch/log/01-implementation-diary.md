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

## Step 2 — Use one precedence rule and retain a redirected call through argument binding

After uploading the revised guide I committed the updated design and baseline in `12f672b`. I implemented the class registry, object type recognition and safe VM redirection in `dcd7fe0`.

### Prompt Context

Continuing the request in Step 1.

### What I did

I extracted the existing precedence algorithm into `nominal-types.ts` and parameterized it by ordered direct parents. The symbol hierarchy used for condition and derived type queries and the identity graph used for standard classes now call that same function. A bare World remains free of class allocations. The session installs public classes before user forms. I moved the shared class operations out of the structure implementation and added a probe over every class on the reference list. I extended `Machine.binder` to return the existing call redirection and reproduced a collector issue before repairing it.

### Why

Reusing the mutable FIND-CLASS association would let an unrelated new class replace a live method specializer. An instance tagged only by name would also make a record containing a class in another field appear to be an instance. The private tag identifies the instance representation. The second field is the class object itself. Its direct parents are traced through an immutable-by-convention vector whose replacement changes the graph revision.

### What worked

The named probe found all 85 registered reference names, with a valid class precedence list ending at T for each. Job `349213-j4` passed 37 focused tests including the preexisting condition, structure and type groups. After the redirect fix the follow-up `0da3b9-j4` passed five direct tests and the same request passed typecheck and the class probe. Tree `3344eafd6f6227ee` is the fixed follow-up.

### What didn't work

The first typecheck in `68e7f4-j2` reported `src/world/types.ts(11,15): error TS6196: 'World' is declared but never used.` I removed the obsolete import. The deliberately failing redirect job `a310bb-j2` reported `AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value: assert(target !== undefined && h.alive(target))` at `object-types.test.ts:115`. The command sequences are below.

### What I learned

The calling bytecode retains the original packets during a primitive call. A newly created continuation or argument in a redirected call is absent from those packets. A host entry can allocate while interpreting actuals or while making a rest list for a compiled method. I now root only the current redirected target and its arguments until a frame takes over or the entry returns.

### What was tricky to build

The method body can return a second redirect. The registered provider must refer to the current target and arguments on every collection. Rooting the first target and accumulating all successive ones would prevent collection through a long sequence of calls. A finally block releases that provider on both return and transfer.

### What warrants a second pair of eyes

Check the direct superclass projection for names whose type is more precise than their class, including BOOLEAN and KEYWORD. Check the weak forward reference index and the invalidation of cached orders when redefining an ancestor.

### What should be done in the future

The next steps are generic registration of CLASS-NAME, shared condition and standard slot operations, class-aware print methods and load form compilation for literal instances.

### Code review instructions

Read [the class census](../sources/01-registry.txt), then `test/object-types.test.ts`. Follow the two instances of `linearize` and inspect the target lifetime in `Machine.invoke`. Test cases are also registered in the app for both check modes.

### Technical details

The tests use the local scheduler for development. I split the narrow redirect group out of the type, condition and structure group after reproducing the ownership bug.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/class-probe,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/class-probe,cl/object-types,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/redirect; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/redirect,cl/class-probe,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
```

## Step 3 — Run the real object fixtures with a copyable random state

The upstream universe constructs random states when it prepares instances for dispatch. Skipping that class would have changed the input population. I added the design supplement and uploaded the revised guide, then implemented the random state as an ordinary Lisp structure in commit `64f2b0b`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Registered generic CLASS-NAME methods and used the same canonical name for its writer.
- Added one host seed operation. The library implements state copying, the SplitMix64 transition, integer rejection sampling and scaling to the result format.
- Regenerated the embedded library and tested bindings, representation, relocation and independent state copies.

### Why

The library already knows how to define a structure and how to relocate it. Keeping the algorithm in Lisp exercises those paths and makes the state inspectable.

### What worked

The minimal host seed probe worked. The first combined check passed on tree `674c23f464a0d5a7`. The second check on `bd75a994efeac8e8` included all seven focused library tests. Both runs used the x64 development gate. The cloud upload reported OK.

### What didn't work

The preceding typecheck at job `5ad78d-j2` reported `src/world/generics.ts(4,93): error TS6133: 'Signature' is declared but its value is never read.` The method implementation removed the unused import. See the first command below.

### What I learned

A copied state needs an independent mutable slot. Its current integer contents can be shared. The bottom of the floating-point range also needs a representable number of steps strictly below the argument.

### What was tricky to build

A fixed width remainder favors some results for a non-power-of-two bound. Masking a sufficiently wide draw and rejecting out-of-range draws works for multiword bounds as well.

### What warrants a second pair of eyes

Inspect the subnormal grid and the entropy source. The generator is for Common Lisp sampling and reproducibility. It makes no cryptographic claim.

### What should be done in the future

Keep distribution checks separate from deterministic replay with two copies of one state.

### Code review instructions

Follow `lib/random.lisp` to the host method in `session.ts` and examine the copy and relocation tests. Verify the generated source matches the library.

### Technical details

```sh
remarquee upload bundle ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/design-doc/01-implementing-classes-generic-functions-and-method-combination.md --name "CTK-CL-015 Class and method implementation including shared object fixtures" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
npm run -s embed-library -w apps/common-lisp
```

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/redirect,cl/class-probe,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/class-probe,cl/redirect,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-random,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
```

## Step 4 — Use the same operations on classes, conditions and generic functions

I introduced an optional selector experiment in `c450807` and brought the existing condition and documentation operations into the same method protocol in `130ded2`. The initial selection policy continues to run the direct selector until comparison data is available.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Reused the definition decoder for DEFINE-CONDITION, then installed condition readers and writers as specialized methods. The existing condition representation still owns its report functions and inherited fields.
- Moved documentation from package primitives into methods. Class and method objects keep their own documentation after replacement.
- Used two names for a detached class in the regression test. DEFCLASS can create a new binding while old objects keep their descriptor.
- Added generic selection metadata with revision, class generation, combination definition and EQL matches.

### Why

A shared accessor can have one method for a condition and another for a standard instance. Replacing the whole function when installing the second accessor would discard valid behavior.

### What worked

The combined condition, type, redirect and library run passed four demands on `7121b6adabf19925`. The introductory example and object documentation tests passed alongside the compiler and package tests on `ee4ce6962d857681`, 26 cases.

### What didn't work

The first protocol run (`c3b826-j3`) reported `LispFault [Error]: cannot print record readably` twice. The test helper tried to print class objects returned by setup definitions. I changed those setup calls to evaluate directly and asserted the relevant identities as Lisp values.

### What I learned

A reported name, the symbol's class binding, and the class that an instance belongs to are three observations. They can disagree during a legal edit.

### What was tricky to build

Only retain a selected plan while all of its defining data still agree. An arbitrary argument used in a missed EQL test must never become a root.

### What warrants a second pair of eyes

Review method captures and ownership on replacement. The method-combination definition lives in the normal versioned symbol namespace.

### What should be done in the future

Measure both selector policies with real argument mixtures. Add compiler processing of load forms and print methods next.

### Code review instructions

Follow `object-protocol.ts` from session installation into `Classes.access`, inspect `documentation.ts` and run the test file through the suite below.

### Technical details



```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-types,cl/redirect,cl/object-random,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-protocol,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-protocol; npm run -s gate -- unlink 40-class.local.ts
```

## Step 5 — Save instance slots and resolve built-in precedence

The full archive made the missing operations concrete. The initial object replay paired 658 cases. After the method and class implementations it paired 777. The final 28 required ALLOCATE-INSTANCE on a structure class and MAKE-LOAD-FORM operations. I implemented them in `698896f`, then fixed the order of several built-in parent edges in `7111df0`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Installed structure allocation beside the other metaclass operations. Extended the condition storage model with allocation that leaves local slots unbound and skips defaults.
- Added default error methods, proper class lookup and two-form slot saving. Restore read-only structure fields through a private initializer with a destination-side type check.
- Added precise precedence regressions for VECTOR, READER-ERROR, SIMPLE-ERROR and SIMPLE-WARNING.

### Why

A general construction method runs user initialization code. Restoring an object through that method would duplicate effects and bind originally unbound slots. The two generated forms separate storage from initialization.

### What worked

The x64 typecheck and protocol tests passed on `7059849a63189153`. The separate archive replay `7559af-j2` on `59d3d02d8e745d5b` paired all 805 objects. Direct precedence, type and condition tests passed on `a8dbe4d7b62791ac`. The archive operator then paired 84/84 clients on `566a88e6aced2bc5`.

### What didn't work

The first broader client pass `7559af-j3` returned NIL where T was expected on READER-ERROR-CPL, SIMPLE-ERROR-CPL, SIMPLE-WARNING-CPL, BIT-VECTOR-CPL, STRING-CPL.1 and VECTOR-CPL. Two more cases needed the missing pathname fixture. The exact campaign commands and inputs are in log/05.

### What I learned

A reachability test cannot detect reversed local superclass order. The method-combination tests force the order to become a Lisp result.

### What was tricky to build

Read-only structure fields must accept their construction values. Ordinary setter checks still reject subsequent assignment. A quoted reference to the original in the second form must become the newly created identity when linked.

### What warrants a second pair of eyes

Review the field ordinal resolved in the receiving layout and its type check. Verify that a detached class fails the proper-name test.

### What should be done in the future

The next step links generated forms for literal objects into a real compiled file.

### Code review instructions

Review `load-forms.ts` and the new allocation tests in `object-protocol.test.ts`. See the [VECTOR precedence list](https://www.lispworks.com/documentation/HyperSpec/Body/t_vector.htm) and [SIMPLE-ERROR precedence list](https://www.lispworks.com/documentation/HyperSpec/Body/e_smp_er.htm).

### Technical details



```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-protocol,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/redirect,cl/object-types,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
```

## Step 6 — Order creation and initialization programs as a dependency graph

Commit `0924a93` reuses the existing loader's result slots. I expanded the design guide after examining the exact data flow requirements of [MAKE-LOAD-FORM](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ld_.htm).

### Prompt Context

Continuing the request in Step 1.

### What I did

- Combined the representation of LOAD-TIME-VALUE sites and MAKE-LOAD-FORM products. Each product supplies one verified program and can supply a second initializer.
- Recorded references during relocation and followed edges through literal containers. Used the toolkit's iterative strongly connected component algorithm for the full relation and for mandatory edges inside a cyclic group.
- Passed a live, temporary macro environment handle to the method. Compiled the returned forms in the null lexical environment, including their own load-time sites.

### Why

An initializer may depend on another initializer. For example, a parent creator can read the child's freshly filled field. A global create phase followed by a global fill phase would read that field too early.

### What worked

The first x64 trial on `ee28fb5c05510575` passed the existing unit, structure and load-time cases. The second run on `10b8068720eb9eb6` passed typecheck and 32 cases (`c72b71-j3`). It demonstrated the toolkit SCC call on genuine file dependencies. One test destroyed the compiler, reloaded the same cyclic graph twice in two receiving worlds, forced collection, and checked that mutations stayed in the earlier load.

### What didn't work

No unexpected failures in those two focused requests. The new negative tests intentionally exercise both immediate and data-mediated cycles and observed `circular creation forms`.

### What I learned

The direct calls to the loader already provided the right hook for publishing a creation result. No extra heap identifier or destination format was needed.

### What was tricky to build

Do not put the source object into the saved file. The compile-time map from its word to the reserved index must be available when visiting the second form. A generated LOAD-TIME-VALUE nested in a creation form belongs to load time, even if the surrounding definition also runs at compile time.

### What warrants a second pair of eyes

Check the ordering of preferred edges when references pass through the fields of data literals. The compiler's cyclic test cases depend on the ordering convention of `tk.std.scc`.

### What should be done in the future

Use these same file programs in CL-017 for persistence across processes.

### Code review instructions

Start at `test/object-load.test.ts`. Trace `KernelSession.process`, `UnitBuilder.add`, `ordered` and finally `CompiledFile.instantiate`. The receiver links its own class identities.

### Technical details



```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites typecheck/apps/common-lisp,cl/object-load; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-load,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
```

## Step 7 — Restore reader ownership and run both application architectures

I ran the integrated Common Lisp application on both executors. Bringing the implementations together exposed interactions between generated methods, stream reporting and the reader's allocation baseline. The corrections include `6e38e9b` for method keywords, `b45cc41` for stream-level generic operations and `b7fdcec` for lazy private identities.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Retrieved the individual failed jobs, isolated the classes, warning and ownership paths, then reran those files alongside the new protocols.
- Corrected the keyword test to exercise an unknown key rather than a key permitted by another applicable method.
- Replayed the application with checks off and on for both architectures, then issued an independent replay of all ticket campaigns through this milestone.

### Why

A fresh reader should have no retained private names before it reads anything. Installing identifiers for session-only record layouts during World construction broke that baseline.

### What worked

`cl15-cache3.txt` shows all three local demands passing on `6fe234904041bf87`, including 39 cache, class, recovery and ownership cases plus 27 protocol cases. The remote application request `r7305` passed 269/269 items on `63ba4338bbdc6c82` with 626 tests per architecture and mode. The historical union `r7313` passed 77/77 items on `3f263830d9743be7` in 3:39.

### What didn't work

- `r7301` on `88ccfb2973332c46` reported five failures in each architecture and mode. The two class tests reported `unknown keyword argument` during an intermediate edit of system initarg forwarding. Recovery expected a single warning event and received four. Both ownership failures reported `2 !== 0` for symbols without a home.
- My initial experiment with zero-length records passed ownership but `1ab5f3-j3` reported `2 !== 0` on the empty heap in packages.test.ts. Retaining private symbols only when first needed satisfies both invariants.
- `0c17aa-j3` returned `9` instead of `:REJECTED`. The less-specific method accepted :OTHER. I now assert that result and use :ABSENT for the negative check.

### What I learned

The effective keyword set is the union of all applicable methods' declarations. Only the selected body must be able to ignore keys it does not bind.

### What was tricky to build

Known default class slots and generic &KEY methods share a call boundary. Only operations that forward initializer lists can defer validation to effective-slot computation.

### What warrants a second pair of eyes

Check the before/after branch points of initialization, and the receiver's outermost stream event.

### What should be done in the future

Rerun the full history after choosing the dispatch policy and completing the extra measurements.

### Code review instructions

Start with [the first verdict](../sources/cl15-remote1.txt), [the integrated retry](../sources/cl15-remote2.txt) and [the historical replay](../sources/cl15-all1.txt).

### Technical details



```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9eb47fc --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-cache,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-cache,cl/object-protocol,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-cache,cl/object-protocol,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9eb47fc --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp
bash ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/05-replay.sh
```

## Step 8 — Compare dispatch policies and select two recent effective methods

The direct selector now has a measured alternative. Commits `ae55b59` and `c2b7f4c` prepared the counters, tests and additional slot. I selected the default, added help and exported the narrow handle in `791f3fd`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Timed a dispatch pilot, the one-selection cache, then all permutations of three policies on uu. I checked call counts separately from timing.
- Added a case for the default, a contextual help example and negative type cases. Reused Documented from the toolkit to keep callbacks lazy.
- Repeated the CL-014D startup experiment in the same environment as the preceding implementation.

### Why

The alternating input has two distinct keys. Retaining one repeatedly replaces the selection about to be used. Retaining two is the smallest change capable of reusing both. The test with three keys constrains eviction and verifies that a suspended effective method survives recursive calls.

### What worked

The last sweep (`r7395`) measured 13,310 hits for 13,312 alternating arguments and 12,542 for 12,544 EQL alternations. On the + combination the direct, one-slot and two-slot medians over 8,192 iterations were 4,717.151, 270.472 and 264.424 ms. The two-slot policy retained five extra words on this case. With class edits all policies retained 9,728 extra words before access and zero after access. `cl15-check-help2.txt` passed both items on `328e9d7b16ae99d2`.

### What didn't work

- My first workload check (`51da78-j2`) reported `AssertionError [ERR_ASSERTION]: edits`, actual 8, expected 4. I counted the sample calls but overlooked one MAKE-INSTANCES-OBSOLETE protocol invocation per edit. The corrected check, settlement case and three-policy workload all passed.
- `python3 ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/07-startup.py cl15-startup` raised `AssertionError` on line 28 with the old fixed allocation count. The timed session observations alternated between 1,126 and 1,127 allocations. A fresh 64-bit random seed can be immediate or require a heap integer. I retained the raw counts and now report both extrema separately from the inspection sample.
- The first help request included the method test configuration and only typechecked. The reported demand list exposed that the cache is in 40-class. I issued the second request with that configuration.

### What I learned

With the nontrivial method body, even a 2,815/2,816 hit count gave only 1.020 times paired speedup. A selection hit still performs the call. Session construction after the initial session now took 15.154 ms median versus 9.402 previously, with overlapping timing ranges. Inspection retained 3,117 words versus 1,964.

### What was tricky to build

Only the matching specializer needs a place in an EQL key. Storing the caller's argument there would retain temporary values. Protect the old selection throughout compilation of a recursively invoked effective method, even on eviction.

### What warrants a second pair of eyes

The global class revision invalidates independent generics. Review that cost before adding dependencies per class. The allocation range is observed. Seed selection is an explanation consistent with the current integer representation.

### What should be done in the future

Revisit slot migration and dispatch invalidation during RET4. Preserve both direct and one-slot configurations for controlled comparison.

### Code review instructions

Read `generic-cache.ts` with `test/generic-cache.test.ts`, then `scripts/06-dispatch.mjs` and `sources/cl15-three-policies.csv`. The tests exercise a retained combination during collection.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-workloads; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/95-dispatch-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources tools/bench/uu.sh cl15-dispatch-pilot; npm run -s gate -- unlink 95-dispatch-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/95-dispatch-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources tools/bench/uu.sh cl15-selection; npm run -s gate -- unlink 95-dispatch-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/95-dispatch-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources tools/bench/uu.sh cl15-three-policies; npm run -s gate -- unlink 95-dispatch-timing.local.ts
python3 ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/07-report.py cl15-three-policies > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/cl15-three-policies.csv
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/42-methods.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-cache,typecheck/apps/common-lisp; npm run -s gate -- unlink 42-methods.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/object-cache,typecheck/apps/common-lisp; npm run -s gate -- unlink 40-class.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/94-startup-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources tools/bench/uu.sh cl15-startup; npm run -s gate -- unlink 94-startup-timing.local.ts
python3 ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/07-startup.py cl15-startup > ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/cl15-startup.csv
```

## Step 9 — Compare the compiler and resulting programs with SBCL

The [benchmark report](../analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md) records the program sources, data, process boundaries and both sets of observations. Each compilation and each reload runs code from the resulting file.

### Prompt Context

**User prompt (verbatim)**

> how do we benchmark against sbcl (all metrics you can thiink of) so far? answer cncisely
>
> we're comparing both compiler metrics and resulting program metrics, right?
>
> do we have any optimization passes already? on the CL bytecde? what is our IR transformation stack
>
> benchmark report

**Assistant interpretation** Measure the compiler, loader and actual program on one reserved CPU. Confirm the backend used.

**Inferred user intent** Identify the expensive paths before spending effort on optimization.

### What I did

I probed Python child resource usage, V8 memory reporting and SBCL counters locally and in request `r7391` on uu. I then wrote a worker for each compiler and a controlling process. The pilot `r7393` established that both workers could complete all thirteen cases, and `r7397` added alternating order and a separate recompile/reload process. I stored the four-round results and input digest.

### Why

Running a compiler without driving the compiled code conflates the cost of translating a loop with the cost of running it. Measuring the whole Node process for every element would answer a different question. The first-call test isolates the initial dispatch separately.

### What worked

The final run on tree `6fdac05bb85fccbc` passed in 56 seconds. The same source produced all thirteen checksums on each side of each round. CTK took 42.66 ms to compile and write versus 20.99, then 15.01 ms to load versus 1.21. The geometric mean of the thirteen paired steady wall-time ratios was 1,305.56. No specialized or declined call was observed.

### What didn't work

V8's queried `total_allocated_bytes` property was undefined on the target runtime. The available CTK arena counters exclude host allocations. I recorded peak process RSS via wait4 and labeled each allocation column with its own coverage. The two artifact formats are distinct. In particular a benchmark snapshot is unsuitable for untrusted files or interchange.

### What I learned

The emitted stable bytecode is verified, then executed by Machine. Elision of redundant boxes happens during lowering. The optional arithmetic adapter can optimize Mid for a proven subset. None of those observations establishes a general bytecode optimization pass.

### What was tricky to build

One process builds the file and a different one has to reconstruct it. A third process handles repeated use so the former process's RSS and initialization figures remain interpretable. The first run of the uniform kernel consumes one item. The steady runs consume full byte-domain batches.

### What warrants a second pair of eyes

Both driver protocols include process communication in the wall time. The sample calibration bounds the usual cost, not every scheduling delay. Inspect the CPU and minimum sample columns. The measured kernels omit large user applications.

### What should be done in the future

Use the same executable cases to evaluate architecture changes and keep program and compiler costs separate. Establish the portable file boundary in CL-017.

### Code review instructions

Read `47-input.lisp`, the independent arithmetic expectations in `47-compare.py`, the runtime counter boundaries in each worker and `48-compare.py`. Recompute the CSVs from the saved JSONL.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/47-paired.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9eb47fc --no-supersede --suites cl/sbcl-counters; npm run -s gate -- unlink 47-paired.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/47-paired.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9eb47fc --no-supersede --suites cl/sbcl-programs; npm run -s gate -- unlink 47-paired.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/96-paired-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources tools/bench/uu.sh cl15-cross-pilot; npm run -s gate -- unlink 96-paired-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/96-paired-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources tools/bench/uu.sh cl15-ctk-sbcl-two; npm run -s gate -- unlink 96-paired-timing.local.ts
python3 ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/48-compare.py cl15-ctk-sbcl-two
```

## Step 10 — Recover both verdicts and publish the integrated study

Compiler and program evidence is committed as `801f441`. The [project report](https://github.com/go-go-golems/go-go-parc/blob/12f8e20/Projects/2026/12/15/PROJECT%20REPORT%20-%20CTK-CL-015%20-%20Class%20Identity%20and%20Effective%20Methods%20in%20a%20Live%20Common%20Lisp%20Compiler.md) is on go-go-parc main at `12f8e20621aea640393c85c5e368fd32e254364f`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Joined each registration to the pinned inventory. Recorded 805 object, 95 additional structure, 84 class client and 57 documentation cases.
- Submitted a checkpoint without local links and an independent replay of 63 named suites. Retrieved both verdicts from the scheduler after reconnection.
- Uploaded the integrated guide and paired study, checked the ticket, wrote and pushed the article. I verified remote main against the local commit.

### Why

Two earlier campaigns overlap by 1,299 registered structure cases. A sum of successful assertions would overstate coverage. Independent measurements also keep host startup out of the program execution result.

### What worked

Checkpoint r7401 completed 286/286 on ac6f4ad23be09a99 in 4:30. The x86-64 and AArch64 processes each reported 632 checks in each mode. Replay r7407 completed 79/79 on fbfeb6d0b75f6365 in 4:40. The [ledger](../sources/42-coverage.tsv) totals 15,040 distinct cases. Docmgr reported all checks passed. Remarquee reported OK for CTK-CL-015 Object protocol implementation and benchmark results.pdf. The dashboard returned HTTP 200 and data for two hosts.

### What didn't work

Both first clients ended with `gate: the connection closed`. The submission logs retain the request ids. The initial combined Tailscale and dashboard inspection timed out in automatic approval review before execution. I retrieved the requests separately, followed by an independent local HTTP check. The previous dashboard reconnect was a transport failure on port 22, also resolved.

### What I learned

Registered coverage and architecture-level replay answer different questions. The referenced CLHS slot correction disagrees with one local SBCL observation. A VM error for DOCUMENTATION.FUNCTION.T.9 still prevents pairing that program.

### What was tricky to build

Keep a single history of distinct registrations. The separate long-method-combination program file has 28 cases outside the pinned inventory. These stay outside the reported denominator.

### What warrants a second pair of eyes

The class-version guard can invalidate a generic even when none of its relevant classes changed. An untouched instance can hold intermediate layouts until its next access.

### What should be done in the future

Read the revised RET4 design before implementation. Compare common slot metadata and the cost of a layout transition before changing the representations.

### Code review instructions

Start at the ticket index and the benchmark report. Inspect the final request logs and run `scripts/42-evidence.py` from the repository root. Compare output to the per-chapter ledger. Check the class and printer exceptions in the respective implementation diaries.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 9eb47fc --no-supersede
bash ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/05-replay.sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r7401
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r7407
python3 ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/42-evidence.py
remarquee upload bundle ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/design-doc/01-implementing-classes-generic-functions-and-method-combination.md ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md --name "CTK-CL-015 Object protocol implementation and benchmark results" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
docmgr doctor --ticket CTK-CL-015 --stale-after 30
git -C ../go-go-parc push origin main
git -C ../go-go-parc ls-remote origin refs/heads/main
```
