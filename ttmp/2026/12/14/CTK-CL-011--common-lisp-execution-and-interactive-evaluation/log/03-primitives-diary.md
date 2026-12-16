---
Title: Primitives diary
Ticket: CTK-CL-011
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Bootstrap procedures for the Common Lisp VM."
LastUpdated: 2026-12-14T23:36:47.265242864-05:00
WhatFor: "Trace primitive design decisions and experiments."
WhenToUse: "When changing function contracts, packets or root ownership."
---

# Primitives diary

## Step 1: Define the boundary between VM calls and primitive operations

I reviewed the complete CTK-CL-011 guide, the immediate and heap representations, package lookup, the older generated list routines and the current Core and bytecode definitions. Calls transfer an already rooted argument array. A primitive returns a packet of zero or more words. The VM publishes that packet before the next allocation.

### Prompt Context

**User prompt (verbatim)**

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Assignment (verbatim)**

> Next assignment CTK-CL-011 bootstrap primitives. Guide uploaded (32e946c), read full guide. Own ONLY apps/common-lisp/src/world/primitives.ts, test/primitives.test.ts and CL-011/log/03-primitives-diary.md (own skill diary, include exact request). Commit focused milestones. Same test rules. Need primitives(world: World): Map<string, (args: Word[]) => Word[]> keyed by uppercase CL names. Host args fully rooted by me until result published, subexpressions in primitive may need scope. Export eql(heap: Heap, a: Word, b: Word): boolean for catch. I handle FUNCALL, APPLY, SYMBOL-VALUE, BOUNDP. Please implement quality exact integer + ratio operations (+ - * / = /= < > <= >= 1+ 1- MOD etc), basic predicates, pairs/LIST/LIST*/APPEND/LENGTH etc, vectors/string, symbols, VALUES and VALUES-LIST, ERROR and other useful simple primitives as appropriate. Study existing selector and helpers. Give me inventory. Handle supported types honestly. Test independent of session first and add meaningful negative cases. No work on shared docs, public exports, article or vault. Avoid arbitrary thresholds. Use only scoped git commit pathspecs.

**Assistant interpretation** — Install named bootstrap functions using the existing world, share list and equality operations with VM callers and test packets without executing a Session.

**Inferred user intent** — Establish usable language behavior with exact arithmetic, real object identity and collection safety.

### What I did

- Read the guide delivered in `32e946c`. Inspected `lists.ts` and `text-forms.ts` for reusable paths, `world/names.ts` for the external symbol inventory and `world/heap.ts` for value representations.
- Agreed on `primitives(world)`, `eql(heap,a,b)`, `list(heap,words,tail)` and `unpack(heap,word)` with the VM author.
- Probed reference behavior in SBCL and verified JavaScript signed integer division and floating signed-zero comparisons in Node.

### Why

- Keep symbol resolution and activation behavior with the VM. Implement ordinary procedures over rooted words. A host callback that re-enters evaluation would require its own frame management and falls outside the bootstrap interface.
- Use integer numerators and positive denominators while folding exact operations. Round once at integer quotient extraction. Return the exact remainder as the second result of the division family.
- Use selector paths from the existing source compiler. Its generated Form routines assume a separate memory layout and are unsuitable for the moving host heap.

### What worked

- `sbcl --noinform --disable-debugger --non-interactive --eval '(print (list (eql 0.0 -0.0) (eql 1.0f0 1.0d0) (eql 2/4 1/2) (multiple-value-list (round -7/2)) (multiple-value-list (floor 7/3 -2/5)) (multiple-value-list (ceiling -7/3 2/5)) (mod -7 3) (rem -7 3) (append (list 1 2) 3)))'` printed `(NIL NIL T (-4 1/2) (-6 -1/15) (-5 -1/3) 2 -1 (1 2 . 3))`.
- `node -e 'console.log(-5n%3n, -5n/3n, -3n & 1n, Object.is(-0,0))'` produced `-2n -1n 1n false`. Division truncates toward zero. Floor, ceiling and nearest-even require explicit adjustment.

### What didn't work

- No failures in this step.

### What I learned

- EQL for floating values distinguishes both signed zero and declared precision. Catch tag equality should use the same operation.

### What was tricky to build

- A quotient can be a heap integer and its remainder another heap object. Protect the first result before constructing the second.

### What warrants a second pair of eyes

- Check arithmetic signs, distinct type predicates, identity of APPEND's final argument, cyclic list behavior and root publication.

### What should be done in the future

- Implement packet-producing functions and the sequence and symbol inventory. Compare results under stress and normal allocation.

### Code review instructions

- Review `world/primitives.ts` together with the direct invocation tests in `test/primitives.test.ts`.

### Technical details

- Bootstrap arithmetic accepts exact integers and ratios. EQL additionally understands floats and complex numbers. Formatting, the ANSI condition hierarchy, generalized places and higher-order sequence functions are later work.

## Step 2: Implement exact numeric packets and list operations

The registry now installs 111 named procedures. The VM receives ordinary host functions for these and separately handles operations requiring activation state. The tests construct a World and call the map directly under allocation stress.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Implement exact arithmetic and shared call/list semantics first.

**Inferred user intent** — Make the bootstrap usable by real VM programs without shortcutting identity or multiple values.

### What I did

- Added canonical arithmetic folds, cross-product comparisons, quotient and remainder packets, signed bit operations, predicates, EQL and iterative EQUAL on pair graphs.
- Reused `selector` from `lists.ts` for every supported selector in `standardNames`. Added construction, sharing, mutation, packet conversion and cycle-aware list inspection.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` through tmux.

### Why

- A direct procedure test isolates representation errors from call dispatch. The same gate request ran Session tests in the shared worktree.

### What worked

- Local x64 request `r1` on `56ddffb321f46463` passed 27 items. Common Lisp tests passed 190 per mode and its typecheck passed. The seven direct tests in job `341d04-j2` ran in 486.932331 and 440.614844 ms.
- All 111 names resolved as external COMMON-LISP symbols. The arithmetic cases matched the SBCL observations.

### What didn't work

- No failing assertions. This first registry did not yet include ERROR. A cleanup that replaces an error with a transfer can pass even when the original call failed through an unbound function. Add a direct error-message check before completion.

### What I learned

- Returning multiple results requires an explicit lifetime boundary even for arithmetic. The large quotient test forces allocation while constructing the rational remainder.

### What was tricky to build

- For x = a/b and y = c/d, adjust the truncated quotient of ad/bc and reconstruct the remainder as (ad − qbc)/bd. The sign of c matters when selecting the adjustment. The denominator bd stays positive.

### What warrants a second pair of eyes

- Confirm that all argument Words remain rooted in the VM during REST construction. VARARGS and APPLY create temporary argument arrays.

### What should be done in the future

- Complete the sequence, vector, symbol and error inventory, then rerun both checks modes.

### Code review instructions

- Begin with `primitives` and its arity helpers. Read `divide` with the signed reference cases and `eql` with the signed-zero test.

### Technical details

- The gate was narrowed to the two Common Lisp suites on x64. Wider integration belongs to the coordinator.

## Step 3: Cover sequence representations, symbol lookup and signed arithmetic

The direct tests now compare all thirty CA...R and CD...R paths through a binary tree, plus FIRST through TENTH and REST. They check 288 quotient/remainder packets independently of Lisp arithmetic, using sign conditions and the quotient identity. The registry at this point contains 139 names.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Test the actual heap kinds and package rules before fuller library integration.

**Inferred user intent** — Provide reproducible coverage for the less obvious branches of the host procedures.

**Previous commit** — `26afd2a` — “feat(common-lisp): implement exact arithmetic, packet results and pair operations”.

### What I did

- Added indexing and copying for lists, strings, bit vectors and simple vectors. Added MEMBER and ASSOC with EQL, ACONS, symbol creation and lookup, character conversion and plain-string ERROR.
- Implemented large indices on circular lists by storing the remaining count at each visited cell and skipping whole periods upon repetition.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` in tmux twice.

### Why

- Character positions are Unicode scalar indices. The heap already represents strings as scalar elements. Rebuilding via its public constructors preserves element kinds and rejects invalid contents.
- Two adjacent divisors, four and five, cover exact and inexact midpoints. Whole-part magnitudes two and three cover both quotient parities. Each residue and sign combination exercises all four division conventions.

### What worked

- Local x64 request `r1` on `4d0e5bd52ac05f7e` passed 198 tests per mode plus typecheck. After adding path and arithmetic sweeps, `r1` on `bc743294b6de4a44` passed all 27 requested items, 200 tests per mode plus typecheck. The 14 direct tests in job `e5eccb-j2` took 277.631334 and 744.98513 ms.
- The new ERROR test checks the actual message from a primitive call without a cleanup masking a different failure.

### What didn't work

- Automatic review of the previous combined `git add`, `git diff --cached --check` and `git commit` command reported “The automatic permission approval review did not finish before its deadline.” I retried with the same three paths and separate commands. The commit succeeded.
- The coordinator's broader VM oracle exposed missing comparisons and string operations. The shared branch only supported two-argument STRING= at this stage. The next step will transfer all text ownership to the separate string module.

### What I learned

- An EQUALP comparison may span different vector representations. SBCL returned `(T T T NIL T T T NIL)` for the cross-type checks described in the next step.

### What was tricky to build

- The first match for MEMBER returns the original list tail. ASSOC returns the original pair. The dotted tail of APPEND must be shared with the last argument.

### What warrants a second pair of eyes

- The sequence routines currently copy through host arrays. Revisit large traversals at the library milestone if allocation evidence warrants it.

### What should be done in the future

- Add EQUALP, TREE-EQUAL and ENDP. Integrate the string module and recheck names and oracle coverage.

### Code review instructions

- See the final two tests in `primitives.test.ts` for enumerations. Compare `INTERN` with `LispPackage.status` in `world.ts`.

### Technical details

- No change to the public application entry module was needed.

## Step 4: Match equality across heap layouts and share text registration

The differential oracle found additional language behavior that can be implemented within the VM's current domain. I added ENDP, EQUALP and TREE-EQUAL, generalized the iterative pair traversal to operate on arrays and transferred all character procedures to the string module's owner. Registration now exposes one set of checked procedure constructors and a string designator converter.

### Prompt Context

**User prompt** — See step 1.

**Assistant interpretation** — Use differential findings to close bootstrap gaps and keep one owner for each primitive.

**Inferred user intent** — Improve real program support while preserving a focused component boundary.

**Previous commit** — `20e6390` — “feat(common-lisp): add sequence operations and package-aware symbol lookup”.

### What I did

- Compared the SBCL reference behavior of different array types, numerically equal values in different representations, binary64 rounding and leaf identity.
- Used the same iterative worklist for all three structural comparisons. EQUALP additionally compares vectors across compatible representations and follows cyclic vector references. TREE-EQUAL accepts only EQL leaves.
- Exposed `Registration` as a type for `installStrings` and made duplicate name registration an error. The VM owns installation of the private CTK setter. The registry checks standard-name accessibility independently of this private name.

### Why

- The represented binary value of 0.1d0 differs from the mathematical ratio 1/10. Coercing the exact operand to a float before testing would silently identify them. Decode the finite binary64 sign, exponent and significand and compare by cross multiplication.

### What worked

- `sbcl --noinform --disable-debugger --non-interactive --eval '(print (list (equalp #*011 #(0 1 1)) (equalp "a" #(#\A)) (equalp 1 #C(1.0 0.0)) (equalp 1/10 0.1d0) (equalp 1/2 0.5) (equalp 0.0 -0.0) (equalp 1.0d0 1.0f0) (tree-equal (list (copy-seq "a")) (list (copy-seq "a")))))'` printed `(T T T NIL T T T NIL)`.
- `Heap.floatValue` returns the single-format value exactly widened into binary64. The equality check uses that common representation for both formats.
- `npm run -s gate -- test --here --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` submitted local request `r1` for `cdc6be9d86cfc12b`. Job `2246d9-j2` recorded 26 passing items and 205 tests per mode. Job `2246d9-j3` recorded a passing typecheck. The 18 direct tests took 568.874099 and 786.366655 ms.
- The final direct diagnostic listed 187 procedures, comprising 186 COMMON-LISP names and the private CTK character setter. Machine additionally installs APPLY, FUNCALL, SYMBOL-VALUE and BOUNDP.

### What didn't work

- The terminal capture ended after submission because the final Enter was queued before the verdict. `tmux list-sessions -F '#{session_name}' | grep '^cl011-prim-equality'` returned no match. I checked both jobs' `results.jsonl` and logs directly to count the 27 outcomes instead of claiming a captured terminal verdict.
- `tail -15 /home/manuel/.cache/ctk-gate/gated/local-jobs/2246d9-j{2,3}/log` reported `tail: option used in invalid context -- 1`. A loop using `tail -n 11` on each file separately worked.

### What I learned

- EQUALP requires distinct numerical equality and case-folding behavior. The same traversal suffices for arrays of several representations, with the element rules supplied by the comparison operation and existing text conversion.

### What was tricky to build

- A cyclic array can share a subarray or point to itself. Pairing the two compared object identities in a visited set prevents repeated work while avoiding a false result when a shared object on one side must be checked against two different objects on the other.

### What warrants a second pair of eyes

- Character case conversion matches the current ASCII classification policy. TREE-EQUAL, MEMBER and ASSOC implement the default EQL comparison. General predicate callbacks would need VM reentry.
- Arithmetic operators are exact-only even though EQUALP compares floats and complexes. ERROR takes one plain string. The arithmetic and condition profiles remain separate.

### What should be done in the future

- The integration coordinator owns the full VM oracle and the milestone checkpoint across all merged work. CTK-CL-014 can use VM call continuations for generalized predicates.

### Code review instructions

- Follow `equal`, `realValue` and `Registration` in `world/primitives.ts`. Check the final four direct tests and the private-name exception in the installation test. Compare the output of the reference probe above.

### Technical details

- Numeric conversion uses 52 stored fraction bits and the 11-bit binary64 exponent with bias 1023. A zero exponent selects the subnormal scale without adding an implicit leading one. The signed-zero distinction is retained in EQL but removed by the numeric comparison used for EQUALP.

**Commit (code)** — `e05b664` — “feat(common-lisp): integrate text procedures and structural equality across layouts”.

`docmgr doctor --ticket CTK-CL-011 --stale-after 30` reported “All checks passed” after the implementation commit.
