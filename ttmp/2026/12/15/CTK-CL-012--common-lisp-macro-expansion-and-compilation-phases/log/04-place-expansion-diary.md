---
Title: Place expansion diary
Ticket: CTK-CL-012
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/place-primitives.ts
      Note: Callable writers and mutations
    - Path: repo://apps/common-lisp/src/world/places.ts
      Note: Five-value place plans and DEFSETF
    - Path: repo://apps/common-lisp/test/places.test.ts
      Note: Executable Session probes
    - Path: repo://ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/scripts/places-probe.lisp
      Note: Independent SBCL observations
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T06:43:36.011027079-05:00
WhatFor: ""
WhenToUse: ""
---

# Place expansion diary

## Step 1 — Select the representation

CTK-CL-012 covers macro expansion and compilation phases. My part of the ticket implements generalized assignment in the compiler's live Common Lisp world. The approved design and request are in commit ecb51dd.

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

**Assistant interpretation** Implement the common assignment protocol and its associated accessors while the coordinator integrates the resolver and compilation phases.

**Inferred user intent** Require observable language behavior from a coherent compiler, including custom user-defined places and assignment macros.

### What I did

- Created this log via `docmgr doc add --ticket CTK-CL-012 --doc-type log --title 'Place expansion diary'`.
- Read the guide and inspected `world/resolve.ts`, `world/primitives.ts`, `world/syntax.ts`, `world/callbacks.ts`, `world/world.ts` and `lists.ts`.
- Checked [evaluation order](https://www.lispworks.com/documentation/HyperSpec/Body/05_aaa.htm), [delayed reads](https://www.lispworks.com/documentation/HyperSpec/Body/05_ac.htm), [VALUES nesting](https://www.lispworks.com/documentation/HyperSpec/Body/05_abc.htm), [macro fallback](https://www.lispworks.com/documentation/HyperSpec/Body/05_abg.htm), [DEFSETF](https://www.lispworks.com/documentation/HyperSpec/Body/m_defset.htm) and [DEFINE-MODIFY-MACRO](https://www.lispworks.com/documentation/HyperSpec/Body/m_defi_2.htm).

### Why

Keeping an independent primitive map would duplicate Registration's arity checks. We agreed to use its install hook, expose compound function names through the existing World, and compile each assignment from a plan containing the five components of GET-SETF-EXPANSION. The simpler alternative of extending the resolver's direct SET-CHAR rewrite cannot represent evaluation of one location followed by multiple writes or a Lisp-defined expander.

### What worked

The docmgr command created log/04. Existing code and tests exercise the syntax builder's underlying list APIs and the VM's multiple-value and dynamic-call support. The CLHS lookup confirmed computed keys are legal in long DEFSETF, requiring the ordinary runtime argument binder.

### What didn't work

The initial CLHS lookup via web.run inspected `r.content` and reported `TypeError: r.content is not iterable`. A one-page probe for m_defset.htm showed that this binding returns text directly. I read the text and verified the remaining pages.

### What I learned

A SETF expander has priority over an ordinary macro definition for the same name. After one step of macro expansion check for another expander, preserving local masking.

### What was tricky to build

For a multi-place VALUES, each child receives one primary value. A child's additional store variables must be bound to NIL. For SHIFTF and ROTATEF each receiver takes the previous packet through multiple-value binding.

### What warrants a second pair of eyes

Inspect variable capture in generated forms, delayed access when a later expression mutates the place and liveness under forced collection.

### What should be done in the future

Implement the protocol first. Then register builtins, test mixed user and built-in places through the Session and check the ticket's compatibility corpus with the coordinator.

### Code review instructions

Compare the approved guide's “Generalized assignment as a protocol” section with the old SETF, INCF and POP branches in `world/resolve.ts` at 8345863.

### Technical details

Scope covers the Session's supported data representations, including one-dimensional vectors, bit vectors, strings and conses. The coordinator owns resolver, wiring, guide, article and cross-host verdict.

## Step 2 — Compile places and exercise real writers

**Commit** 7720853 added `world/places.ts` and the first tests. The runtime registration and follow-up tests are in the next commit.

### Prompt Context

The request is unchanged from step 1. The coordinator also requested the standard DEFINE-MODIFY-MACRO surface.

### What I did

- Lowered assignment to ordinary Lisp syntax with sequential temporaries and one-value or multiple-value bindings. The five fields are the only internal plan. The compiler and Lisp code both consume it.
- Implemented ordinary SETF functions over the heap, property lists, ADJOIN and integer byte operations in `world/place-primitives.ts`. Reused Registration, selector, spine, vector, parseKeywords, NTHCDR and active-machine callbacks.
- Implemented both forms of DEFSETF by emitting DEFINE-SETF-EXPANDER. Long-form parameters receive new symbol identities each time. A generated lambda uses the ordinary parameter binder, including computed keys, supplied flags and defaults that refer to earlier parameters.
- Routed DEFINE-MODIFY-MACRO through GET-SETF-EXPANSION with its environment and the same delayed-access helper as INCF.
- Added Session tests in `apps/common-lisp/test/places.test.ts`, including forced collection, user expanders and multiple stores.

### Why

The simpler approach of evaluating the accessor as the first argument to the modifying function would observe the wrong old value if a subsequent argument changes the location. A deferred read fixes every modifier together. A separate matcher for long DEFSETF would need to replicate ordinary keyword processing.

### What worked

The coordinator's first integration passed type checking. After correcting the test syntax, `npm run -s gate -- test --here --base 8345863 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` in tmux passed 260 checks in each mode plus type checking on x64. See `sources/places-a.txt`, tree 33e4afc62c4d47ab, elapsed 1:04 with concurrent work. This is a correctness request, not a timing measurement.

### What didn't work

- The first `git diff --cached --check -- apps/common-lisp/src/world/places.ts apps/common-lisp/test/places.test.ts ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/log/04-place-expansion-diary.md` caught `04-place-expansion-diary.md:131: new blank line at EOF.` I also found the prompt extraction picked up a later section of the coordinator's log. I corrected both before committing.
- The coordinator's first run of the same Gate suites reported `places.lisp:406: unexpected )` in both modes, with 252 other passes. See `sources/cl012-integration.txt`. I removed the extra closing parenthesis in the computed-key fixture. The parser's position was accurate.

### What I learned

Generalized functions work for all ordinary locations. The standalone SET-CHAR path and a temporary SYMBOL-VALUE special case would be redundant. The coordinator removed SET-CHAR and I removed the SYMBOL-VALUE branch. Compound names are usable from FUNCALL, FLET and APPLY.

### What was tricky to build

A nested GETF can add a key to an empty list. The resulting head must be installed through the original writer. SUBSEQ reads the complete selected source prefix before storing anything because the target can share the source's spine. In PSETF the next place and value must observe all preceding computations, with every writer delayed.

### What warrants a second pair of eyes

The modifier's computed arguments must be protected through VM calls that collect. Confirm byte specifiers are distinct from other runtime records and callback results remain live. Test whether the independent SBCL observations agree before treating this as evidence.

### What should be done in the future

The array operations use the heap's one-dimensional representations. Add general array indexing and displaced arrays when the runtime supports them. Documentation metadata for DEFSETF awaits the language's documentation facility.

### Code review instructions

Start with `placeExpansion`, `plan`, `update` and `exchange`, then trace `writerParameters` through `defsetf`. In `place-primitives.ts`, inspect the use of the currently active Machine for NTHCDR and ADJOIN. Compare `places.test.ts` with the Gate output linked above.

### Technical details

The existing declaration handling accepts THE as a type assertion with no runtime verification. Realm-specific symbol identity determines CL recognition. Symbols and generated forms stay within the current world and the surrounding Syntax root scope.

## Step 3 — Compare independent effects and record the rejected computed keyword

**Commit** 0c5b526 installed runtime writers and added the tests qualified in step 2. I extended those tests with multi-store exchange using a source-defined expander, delayed reads in SHIFTF and assignment to symbol macros.

### Prompt Context

See [the initial request](#step-1--select-the-representation). This investigation checks one source-language boundary against a second implementation as requested in the roadmap.

### What I did

- Added `gate/85-places.ts` and `scripts/places-probe.lisp`, following the template already used for the pattern probes. With the coordinator's agreement I linked just this configuration for each probe, then unlinked it. The ordinary app suite remains unchanged.
- Compared each SBCL result with the assertions in `test/places.test.ts`. The gate job checks that the observation script runs. It does not independently compare its output.
- Related the implementation files, tests and probe to this log using `docmgr doc relate --doc` with four absolute file notes.

### Why

The [DEFSETF examples](https://www.lispworks.com/documentation/HyperSpec/Body/m_defset.htm) include keyword names obtained from variables. Matching only literal keyword syntax at expansion time misses that case. A second implementation is helpful, but its diagnostics must be reconciled with the specification.

### What worked

`sources/places-oracle-b.txt` and `sources/places-sbcl-b.txt` capture Gate tree 3e4e4609b95aae3e, SBCL 2.2.9.debian on x64. Five observations produced matching results.

| Case | Packet from both implementations |
|---|---|
| SETF, PSETQ, PSETF and INCF with index and value effects | `(4 NIL NIL 9 5 3 (9 4) 0)` |
| SHIFTF and ROTATEF with differing arities | `((1 2) 3 4 5 NIL NIL 5 NIL 3)` |
| Nested GETF update and removal | `(5 3 T NIL NIL)` |
| DEFINE-MODIFY-MACRO with a delta that changes the target | `(6 22 22)` |
| A later SHIFTF destination changes the first destination's value | `(7 2 (3))` |

### What didn't work

The initial invocation, reproduced below, exited 1 at the computed-key case. See `sources/places-oracle-a.txt` and the relevant log excerpt in `sources/places-sbcl-a.txt`. SBCL reported `Unknown &KEY argument: #:KEY0` during macroexpansion. I moved this form to the end and captured its diagnostic under HANDLER-CASE to preserve every other result. The VM produced `(7 8 9)` as the test expected. This sixth observation does not count toward the five agreements.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/85-places.ts
npm run -s gate -- test --here --base 8345863 --no-supersede --suites cl/places-oracle
npm run -s gate -- unlink 85-places.local.ts
```

The tmux approval for the follow-up reported `The automatic permission approval review did not finish before its deadline.` The permitted single retry succeeded. Both runs report removal of the link.

On `npm run -s gate -- test --here --base 8345863 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp`, tree f88e271860f575cb passed all 14 place tests in each mode and type checking. Two other tests in each mode failed, with 274 passing in each. See `sources/places-b.txt`. Both assertions in `expansion.test.ts` expected `(1+ 4)` while the printer produced `(|1+| 4)`. The coordinator adjusted the expansion tests to account for this spelling.

### What I learned

The generated lambda provides observable support for a computed keyword. The SHIFTF example also distinguishes saving every location before access from reading each value immediately after its own location.

### What was tricky to build

Captured packets must retain all of the first place's results for SHIFTF while the other values go to different-width receivers. The independent run confirmed both the two-result return and NIL padding.

### What warrants a second pair of eyes

Compare behavior against a newer SBCL when available, especially the computed-key case. The diagnostic is version-specific evidence. The test expectations are based on the language specification.

### What should be done in the future

Keep the computed-key probe separate from common-denominator oracle comparisons. The roadmap's array and documentation work can use the same place plans.

### Code review instructions

Read the SBCL source and paired diagnostics, then compare the symbol-macro and user-defined multi-store tests. All temporary Gate links for this investigation were removed.

### Technical details

The coordinator reran the same integration suites in `sources/cl012-live.txt`. Gate tree 3f7f38de3cb1f3c2 passed 276 tests in each checks mode and type checking on x64. This includes all fourteen dedicated place tests. The coordinator tracks cross-host qualification separately.
