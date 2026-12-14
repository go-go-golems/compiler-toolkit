---
Title: Scheme conformance diary
Ticket: CTK-SCHEME-005
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T19:25:48.380266841-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme conformance diary


## Step 1. Set the execution target and trace the first candidate

CTK-SCHEME-004 measured the gaps. CTK-SCHEME-005 owns the implementation and teaching material. The branch begins this work at 3963806.

### Prompt Context

“ok, create a second ticket to basically implement scheme to pass all chibi tests”

“Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.”

“Then, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)”

### What I did

Created the ticket, related source files and added a gate-local trace script.

### Why

A first change should exercise ordinary compilation, host observation and a negative control.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/guide` passed on x64 in job b3bab3-j2. The closure returned 168 as a tagged integer and decoded to 42. All five boolean=? events passed with a source definition.

### What didn't work

Before the experiment each call reported `unbound identifier boolean=?`. Changing the first oracle to false produced `expected #f, got #t` as intended.

### What I learned

The executable procedure fits the current variadic library. Its compiled results are independently checkable.

### What was tricky to build

The reference PDFs are restored in the main checkout and ignored by Git. Link their manifest and the publisher in the intern guide.

### What warrants a second pair of eyes

The isolated passes are not part of the permanent baseline yet.

### What should be done in the future

Finish the guide, upload, then implement and gate changes.

### Code review instructions

Review scripts/01-trace.mjs, gate/75-scheme-guide.ts and sources/trace.jsonl.

### Technical details

The local link was removed after the probe. No implementation change in this step.

`git diff --cached --check` reported `01-from-the-chibi-baseline-to-full-scheme-execution.md:28: new blank line at EOF.` Removed the trailing placeholder blank before committing the ticket.

## Step 2. Deliver the intern guide

Commit 055999e established the scope and measured examples. The guide follows a closure from source to a decoded word and describes the transition to complete event capture.

### Prompt Context

Continue the request for a detailed guide and reMarkable delivery before implementation.

### What I did

Wrote eight chapters with source locations, diagrams, API examples, event analysis, design alternatives and gate instructions. Reviewed the reading sequence, clarified lookup versus comparison failures and added workspace setup.

### Why

An intern needs to connect each failed test to the relevant compiler phase.

### What worked

`docmgr doctor --ticket CTK-SCHEME-005` passed after metadata correction. `remarquee upload bundle /tmp/ctk-sicp/ttmp/2026/12/13/CTK-SCHEME-005--implement-r7rs-small-scheme-through-the-complete-chibi-suite/design-doc/01-from-the-chibi-baseline-to-full-scheme-execution.md --name "CTK-SCHEME-005 Implementing Scheme with Chibi" --remote-dir /ai/2026/12/13/CTK-SCHEME-005 --toc-depth 2 --non-interactive` reported `OK: uploaded CTK-SCHEME-005 Implementing Scheme with Chibi.pdf -> /ai/2026/12/13/CTK-SCHEME-005`.

### What didn't work

The initial doctor command warned `Unknown vocabulary value for Topics` for frontend. Used the repository's tooling and testing topics. `tmux list-panes -t ctk-chibi-upload -F '#{pane_current_command}'` returned `can't find window: ctk-chibi-upload` after the upload had exited successfully.

### What I learned

The guide distinguishes 220 macro-blocked checks from the rest of the 378 I/O assertions.

### What was tricky to build

The diagram and pseudocode must keep runtime observations separate from return values.

### What warrants a second pair of eyes

The proposed control and object representations require experiments. The delivery receipt covers cloud upload only.

### What should be done in the future

Install the demonstrated derived procedures in the real library.

### Code review instructions

Read design-doc/01 and sources/upload.txt. Probe evidence is in sources/trace.jsonl.

### Technical details

The documentation captures the audited 3963806 baseline before compiler changes.

## Step 3. Extend the base library and stop at the shortest list

Guide commit 9ad7667 preceded the first implementation. This stage works entirely through derived procedures in library.ts.

### Prompt Context

“Then, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)”

### What I did

Added variadic equality for symbols and Booleans, make-list and list-set!, optional predicates for member and assoc and termination across all lists supplied to map and for-each.

### Why

These operations already have the primitives they need. A check for an empty element in the remaining cursor list runs before taking any further heads.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` yielded 276 matches, 8 failures, 953 rejected and 3 unverified. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 50 tests per mode and typecheck.

### What didn't work

The initial traps at 1180 and 1695 were caused by fixed arity and looking only at the first cursor. The prior `unbound identifier make-list` at 1754 now reaches `unbound identifier vector-for-each`.

### What I learned

Exactly 13 more assertions passed with no lost matches. The memberships and association operations return the original tail or pair.

### What was tricky to build

Avoid applying map recursively to its own one-list helper. Keep the single-list path and check additional cursors before projecting them.

### What warrants a second pair of eyes

Check comparator argument order and termination with the finite list last.

### What should be done in the future

Address the macro and arithmetic failures next.

### Code review instructions

Inspect data.test.ts and the 14 changed TSV rows. See sources/lists.txt and lists-tests.txt.

### Technical details

Survey job 474617-j2 and test job 6fc8af-j2. No test corpus or expected values changed.

## Step 4. Match nested syntax patterns and expand local definitions

14f0346 landed list traversal. I then replaced the single positional transformer with ordered clauses and capture sequences.

### Prompt Context

Continue the implementation request in step 1.

### What I did

Added syntax.ts for ordered matching and template expansion. Reused lexical scope lookup for literal identities and introduced names. Flattened leading begin forms and allowed transformers to produce definitions. Added local recursive and nonrecursive syntax environments.

### Why

The original transformer treated a wildcard as a captured variable and rejected the ellipsis in both numeric I/O helpers.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` in 6ad6ee-j2 returned 297 matches, 7 failures, 933 unsupported and 3 unverified. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 51 per mode and typecheck.

### What didn't work

A Python replacement failed with `AssertionError: expand(operands: Datum[], at: string)` because the member was a function property. The partial edit ran the same survey in 8d7024-j2, yielding `TypeError: Cannot read properties of undefined (reading 'get')`. Supplied the use-site scope at both invocation points and reran.

### What I learned

21 new matches include 500. The 220 helper diagnostics moved to 198 missing read and 22 missing string->number. All four remaining macro cases involve vector syntax.

### What was tricky to build

Empty repeated groups need an empty capture even without a first input row. Nested definitions must see later bindings in the same scope.

### What warrants a second pair of eyes

Check variable identity in shadowed literal tests and nested macro generation. More general vector patterns still need the reader work.

### What should be done in the future

Extend the data representation and numerical behavior.

### Code review instructions

See scheme.test.ts for nested rows, literal identity, improper suffix and conflicting lengths. Check the changed event reasons in coverage.tsv.

### Technical details

The complete section table comes from job 6ad6ee-j2. Test jobs b933af-j2 and j3 are summarized in sources/macros-tests.txt.

## Step 5. Execute vector and bytevector operations in Mid

After 308640d the four remaining macro tests all involved vector data. Implementing vectors at this point exercises both the expander and indexed memory operations.

### Prompt Context

Continue the implementation request in step 1.

### What I did

Preserved container kind through reading, template expansion and quotation. Added vector and packed bytevector operations in vectors.ts, used derived procedures for traversal and snapshot copying, and removed the temporary test-harness rewrite of vector expectations.

### Why

Both containers need updates and alias preservation. A kind in the upper word leaves a 32-bit address plus the low extension tag. The raw allocators are private to library expansion.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` reached 377 pass, 7 failures, 853 unsupported and 3 unverified. All 26 macro cases match. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 52 tests per mode plus typecheck.

### What didn't work

The first survey (540e21-j2) had 17 new failures. At 1599 it printed `expected #u8(0 #xFF #x02), got #u8(0 255 2)`. Normalized the expected byte spellings. At 756 and 1722 it reported `expected #t, got #f`. Added structural vector and bytevector equality.

### What I learned

The second run (e30fe0-j2) gained 80 matches and no prior matches disappeared. The remaining vector cases involve text conversion and exact indices.

### What was tricky to build

Reject allocation sizes before truncation and scaling. Overlapping copies consume a snapshot. Negative indexes are rejected by the unsigned comparison.

### What warrants a second pair of eyes

The existing equal? implementation traverses finite trees. Cyclic graphs still need a visited-pair algorithm.

### What should be done in the future

Add scalar character values and Unicode operations before the remaining string and bytevector conversions.

### Code review instructions

Check the six changed diagnostic rows alongside the 80 matches. Inspect the tag checks and bounds in vectors.ts and the regression cases in data.test.ts.

### Technical details

Workspace results from fc7902-j2 and j3. No new external imports were needed.

## Step 6. Compile Unicode character operations with portable data tables

Commit af43171 added the indexed containers. The character work uses another extension kind with the scalar encoded directly in the low word.

### Prompt Context

Continue the implementation request in step 1.

### What I did

Added character tokens, named and hexadecimal scalar literals, simple case conversion, character comparisons, property predicates and digit values. Generated range tables from the Unicode 15.1 UCD installed under /usr/share/unicode. Included the license and generator.

### Why

The same immutable data segments and binary search execute on Mid and Wasm without adding a JavaScript runtime dependency.

### What worked

`node apps/scheme/tools/unicode.mjs /usr/share/unicode` produced the tables. `npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` reached 457 matches. All 79 character assertions matched. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 53 tests in each mode plus typecheck.

### What didn't work

The earlier source reader split punctuation inside character literals. The regression cases now cover #\\) and #\\;. No failing gate in this step.

### What I learned

The delta representation covers decimal digits in multiple scripts. Full case expansion differs from single-character case conversion.

### What was tricky to build

A table must precede the arena and survive reset. Track used primitives, round the table length to eight bytes and use its end for both initialization paths.

### What warrants a second pair of eyes

Inspect the supplementary-plane, sigma and surrogate controls in engines.test.ts.

### What should be done in the future

Implement the string operations with independent mutable storage and full expansion mappings.

### Code review instructions

Read the generator, characters.ts, data.ts and lower.ts together. Sources/chars-tests.txt records the verdict.

### Technical details

352636-j2 reported 457/7/773/3. dd41c1-j2 and j3 verified the workspace. The generator uses the local UCD only at regeneration time.

## Step 7. Add variable-width string mutation and full case mapping

After e76a795 the compiler could compare characters, but editing a string would also edit the corresponding symbol if both shared storage.

### Prompt Context

Continue the implementation and keep the diary with each milestone.

### What I did

Implemented UTF-8 encoding and decoding, scalar operations, string edits, conversions and comparisons. Extended character data lookup for full mappings. Added independent alias and non-BMP tests.

### Why

An immutable spelling can serve a symbol and many strings. A mutable string needs one additional indirection to replace its spelling without changing the other objects.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` gained 138 passes including 130/130 strings and 39/39 bytevectors. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 54 in each mode plus typecheck.

### What didn't work

The survey first reported `Error: scheme/base/%encode-text:1:1: missing )` (7da02a-j2). Closed the encoder definition. The workspace command then reported `Error: <input>:3:22: expected an identifier` in 49854f-j2. Doubled the backslash for the supplementary character in the TypeScript template literal.

### What I learned

A string index and a bytevector index have different units. The new test selects the same two scalars with [1,3) and [1,7).

### What was tricky to build

Copying a slice within one string must read the entire source before changing a destination byte. Edits use a temporary vector.

### What warrants a second pair of eyes

Indexing currently decodes the entire string. Repeated indexing allocates in the per-invocation arena.

### What should be done in the future

Keep the observation that one vector case needs acos separate from the representation work. Next implement binding and control forms.

### Code review instructions

Review src/strings.ts, spelling and mutable in lower.ts, and data.test.ts. Compare the reviewed TSV with the previous commit.

### Technical details

240aab-j2 yielded 595/7/635/3. No previous pass regressed. See sources/strings2.txt and sources/strings-tests2.txt, jobs 5ac74b-j2 and j3.

## Step 8. Compile result arity, delayed evaluation and record definitions

3532fe7 established the string baseline. The next group of rejections was dominated by forms whose execution can already be expressed with CTK procedures.

### Prompt Context

Continue implementation from the intern guide, preserving progressive commits.

### What I did

Added derived.ts for hygienic rewrites of case, do, case-lambda, let-values, let*-values, define-values and define-record-type. Added one checked layout for private payloads, then built promises, record payloads and non-singleton results on it.

### Why

Reusing the existing dispatch loop gives consumers the ordinary fixed and rest argument rules. An opaque tag prevents vectors from passing a record predicate.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` raised 595 to 645. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 58 per mode plus typecheck.

### What didn't work

No failed gate. The means example now reaches exp. Twelve other assertions need exact-integer-sqrt.

### What I learned

A definition of zero variables must still execute its producer. Arity checking can be delegated to an ordinary generated consumer.

### What was tricky to build

Simultaneous let-values closes all producers in the outer scope. Sequential producers close over previous answers. Promise forcing rechecks shared state after the thunk because the thunk can force the original promise.

### What warrants a second pair of eyes

Forwarded delay-force states are traversed in tail position. The arena still retains the chain. Review the record type token and private accessors.

### What should be done in the future

Finish typed event observation separately. Continue with exact and mixed numbers.

### Code review instructions

Inspect derived.ts together with the fresh-key callback in expand.ts. See the new generative, mutation, shadowing, delayed and arity regressions in data.test.ts.

### Technical details

c7da55-j2 reported 645/7/585/3. All 15 program structure and all 65 list events match. Sources/forms-tests.txt records 10ff1b-j2 and j3 results.

## Step 9. Handle mixed integer operations and probe typed math imports

ef806b2 exposed several arithmetic operations through multiple-value consumers. This step implements them and records the newly executable failures.

### Prompt Context

Continue Scheme implementation and record each milestone.

### What I did

Added signed floor and truncate pairs, mixed quotient operations, gcd and lcm folds, exact integer root iteration, predicates and exceptional floating constants. Preserved decimal points on nested integral doubles in the survey. Probed a two-argument math import before using it.

### Why

The original comparator conflated an exact integer inside a list with a boxed integral double. Floor and truncate must also choose different signs for nonzero remainders.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` gave 698 matches, including all nine division pairs. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 59 per mode plus typecheck.

### What didn't work

The survey log for 47cd69-j2 records ten transitions from unsupported to fail. Nine report `unreachable` while constructing powers larger than signed 32 bits. L1033 reports `expected 0.0+1.0i, got inexact NaN`. No prior passes were lost.

### What I learned

`npm run -s gate -- test --here --base 3963806 --suites scheme/import` reported `{ interp: -3.141592653589793, wasm: -3.141592653589793 }` for atan2(-0,-1) in cc51c3-j2. Mid passes f64 bits and Wasm passes numbers.

### What was tricky to build

The integer root recurrence uses q + floor((n - q)/2) to avoid adding two positive machine integers before dividing.

### What warrants a second pair of eyes

Verify the observer negative control for a nested double and the large root remainder in numbers.test.ts.

### What should be done in the future

Use the verified import path for transcendental functions. Extend the exact domain and remove the signed 32-bit overflow failures.

### Code review instructions

Review numbers.ts, library.ts, data.ts and the test/chibi comparator together. Reproduce the import probe using the ticket gate and scripts/02-import.mjs.

### Technical details

47cd69-j2 counted 698/14/525/3. d30c1e-j2 and j3 passed the workspace. The JS compiler BigInt runtime stores a uint64 magnitude, too small for this suite's 2^1000.

## Step 10. Resolve reachable transcendental functions

83b5cb0 verified the host signature. Applied it to the real transcendental library.

### Prompt Context

Continue numeric implementation on this feature branch.

### What I did

Added math.ts, discover imports from usedPrimitives before declaring any functions, and exposed compile(source).instantiate() so the survey and public run path share import resolution.

### Why

Mid already defines scalar double operators. The language needs transcendental functions that those operators do not include. Import them only for programs that use them.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` gained 29 passes. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 60 tests in each mode and typecheck.

### What didn't work

The third mean at line 199 now reaches an observable discrepancy, `expected 1800/497, got inexact 3.6217303822937628` in 53b14f-j2.

### What I learned

Optional arity for log and atan uses the same case-lambda expansion as user procedures.

### What was tricky to build

Signed zero is observable through two-argument atan even though numerical equality accepts either zero.

### What warrants a second pair of eyes

The native spec host has no math import provider. Preserve the existing standalone native cases.

### What should be done in the future

Promote exact division and overflow without adding a host dependency for integer operations.

### Code review instructions

See math.ts and the signed-zero Mid/Wasm cross-check in engines.test.ts. Verify imports are declared only for reachable operations.

### Technical details

53b14f-j2 counted 727/15/495/3. 90df28-j2 and j3 were green.

## Step 11. Promote exact integers and compare integral doubles without rounding the integer

89543a0 left exact arithmetic bounded by signed 32-bit words. The new representation supports the large roots, division and comparison tests in the corpus.

### Prompt Context

Implement the numeric tower while retaining ordinary cross-engine programs.

### What I did

Added a compiled Scheme limb library with sign, normalization, add/subtract, digit products and long division. Added decimal and radix literal decomposition and result decoding. Replaced old overflow trap expectations with value tests and BigInt differential checks.

### Why

A separate machine scope prevents limb operations from recursively invoking their own generic versions. Each 15-bit digit product plus carry stays in a signed 32-bit immediate. Results fold back to immediates when possible.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` reached 740 matches. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 61 tests per mode and typecheck.

### What didn't work

The first survey reported `Error: scheme/base/%normalize:1:1: missing )` in efc8b6-j2. After correction 281282-j2 reported `expected #f, got #t` on L823 and `expected #t, got #f` on L834. The conversion edit first failed with `Error: scheme/base/%real-int:1:1: missing )` in 948eae-j2. Closed the form and reran.

### What I learned

Converting an integral double to digits preserves comparison transitivity. Converting the exact integer to double lost a unit at 2^53 and 2^1000.

### What was tricky to build

Start Newton iteration above the square root. For k base-32768 digits, 256^k exceeds the root since 256 squared exceeds the radix.

### What warrants a second pair of eyes

The local test log shows substantial work on the mutual recursion example. These are diagnostic durations, not isolated benchmark data. Inspect dispatch overhead.

### What should be done in the future

Emit a direct machine operation for common operands and branch to the same library on promotion. Represent reduced fractions.

### Code review instructions

Check src/integers.ts and the ordinary machine scope in expand.ts. Trace long division and signed normalization with the negative BigInt examples.

### Technical details

f9f1ef-j2 counted 740/6/491/3. The workspace was 1730bf-j2 and j3. Large exact results beyond Number safe range are decimal text at the JS API.

## Step 12. Reduce exact fractions and preserve mixed operands

bc133dc established integer promotion. With reduced rational results all seven original executable discrepancies have now been repaired.

### Prompt Context

Continue exact arithmetic and cover the changes on a second backend.

### What I did

Added fractions.ts, exact conversion, rationalize, integral rounding with ties to even, reduced literal and quotient handling, and a direct Mid branch for binary machine operands. Index and scalar-code loops keep machine bindings. Added a Wasm test and single-evaluation controls.

### Why

An exact quotient must survive argument passing and arithmetic. The denominator stays positive, common factors cancel, and denominator one collapses to the integer representation.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` reported 772 matches. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed the ten test items (63 in each mode) and failed its typecheck. `npm run -s gate -- test --here --base 3963806 --suites typecheck/apps/scheme` passed after the test-only type correction.

### What didn't work

ce2394-j2 reported `Error: scheme/base/rationalize:1:1: missing )`. Closed the local definition. 3182ef-j3 reported `test/engines.test.ts(68,68): error TS2503: Cannot find namespace 'WebAssembly'.` Used the buffer interface in the type assertion.

### What I learned

The harmonic mean now returns 1800/497. L1033 is the one executable mismatch still open, requiring a complex square root.

### What was tricky to build

The slow branch reuses arguments already evaluated for the machine operation. A side effect in the numerator must run once.

### What warrants a second pair of eyes

The interpreter still spends considerable time compiling each isolated event. Keep ordinary freestanding programs free of host dependencies.

### What should be done in the future

Add rectangular and polar values. Share the numeric grammar between source reading and conversion.

### Code review instructions

Review integer and ratio dispatch in integers.ts, checked Mid division in numbers.ts and the new Wasm assertion. The failed combined verdict and successful type rerun are both retained.

### Technical details

3b50ec-j2 counted 772/1/464/3. 3182ef-j2 passed. See sources/rationals-types.txt for the corrected typecheck.

## Step 13. Preserve exact components of rectangular numbers

95e7365 reduced non-integral division. This change addresses the last executable discrepancy in that snapshot.

### Prompt Context

Continue implementation and check real and imaginary parts against independent expectations.

### What I did

Added the shared numeric grammar, complex arithmetic, predicates, roots, polar construction and separate component comparison. Probed reentrant allocation for the next runtime boundary.

### Why

An imaginary exact zero collapses to its real component. An inexact zero remains observable. A floating-point-only complex representation would lose this distinction.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` reached 799 passes with no remaining executed mismatch. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 64 per mode and typecheck.

### What didn't work

No gate failed. Four numeric assertions still stop at `unbound identifier string->number`. The other incomplete groups remain visible.

### What I learned

`npm run -s gate -- test --here --base 3963806 --suites scheme/reentry` reported 1n and 2n for both Mid and Wasm when calling memory.grow reentrantly. Reuse module allocation rather than introducing a host heap.

### What was tricky to build

The square root of a negative real must produce an imaginary result. Complex equality compares each component numerically. Exactness remains visible to eqv?.

### What warrants a second pair of eyes

Inspect large magnitudes for floating overflow and the treatment of signed zero. The real transcendental imports still accept real arguments only.

### What should be done in the future

Use the shared syntax at runtime and retain typed observations across writer tests.

### Code review instructions

Read numeric-syntax.ts, complex.ts, integers.ts and test/chibi/survey.ts. Inspect scripts/03-reentry.mjs and the separate host probe receipt.

### Technical details

597c44-j2 counted 799/0/438/3. 1c4783-j2 and j3 verified the workspace. fd4d82-j2 exercised reentry.

## Step 14. Share literal and runtime conversion with the module arena

02febd7 left four missing conversion assertions in the numeric section. This milestone covers all 223 numeric assertions in the pinned file.

### Prompt Context

Continue the ticket, retaining independent reference evidence.

### What I did

Introduced Objects, a host service registry, and module exports for reentrant allocation and text interning. Shared numeric parsing and construction between Core and runtime values. Added optional radix handling and finite decimal printing.

### Why

Reusing the arena prevents pointers into a separate host heap. Reentry requires obtaining the memory view after every potential growth. Keep exact integer label formatting available on the native host.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` reached 804. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 65 per mode and typecheck.

### What didn't work

No failed gate. Reference L2465 rejects an otherwise plausible hexadecimal ratio. Inspected /tmp/ctk-chibi-lib/sexp.c, include/chibi/sexp.h and bignum.c to determine the cause.

### What I learned

Chibi's one-bit signed fixnum on the reference host carries 62 positive magnitude bits. Above that boundary sexp_read_bignum reads the denominator as decimal. The conversion API rejects alphabetic digits there. Literal syntax continues to honor the radix.

### What was tricky to build

Avoid importing a real printer into programs whose observable numbers are all exact, including SICP generated labels. The expansion phase identifies real producers before expanding internal helpers.

### What warrants a second pair of eyes

Check the closed-program real producer inventory as new APIs are added. The Chibi conversion restriction is implementation-specific and documented.

### What should be done in the future

Use the runtime bridge for port data. Preserve the observer's ability to compare every event independently.

### Code review instructions

Read host.ts, objects.ts, numeric-syntax.ts and lower.ts. Follow the repeated main invocation in numbers.test.ts. No user environment is read.

### Technical details

dbd9c4-j2 counted 804/0/433/3. 007910-j2 and j3 verified both modes and types.

## Step 15. Read and write shared data and observe each generated assertion

37aa319 connected typed runtime services. The reader and writer reuse that boundary. This step makes both numeric helper results independently visible.

### Prompt Context

Continue implementation and retain the evidence behind each corpus change.

### What I did

Replaced the line tokenizer with a shared reader cursor. Added text and binary ports, datum labels, escapes and directives, graph-aware output and observation callbacks. The test harness drops expected expressions and records actual words synchronously.

### Why

A result decoded at the end would see later mutation. Reading an entire port also consumes too much when the caller wants one datum.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` reached 952 before the hook and 1,172 afterward. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 67 tests in each mode and typecheck on rerun.

### What didn't work

507c99-j2 reported `The input did not match the regular expression /expected one rest parameter/` with `Error: <input>:1:9: expected one dotted tail`. The reader now diagnoses this before lambda expansion. An initial edit looked for the shorter pattern and reported `AssertionError: (lambda (x . y z) x)'), /one rest parameter/`. Corrected the complete assertion. L2201 still produced `undefined datum label` without a Scheme condition.

### What I learned

Of the 220 helper observations, 198 compiled after adding ports and the rest needed when. All match with the new callback. Changing only the second expected result and requesting a nonexistent third result both fail.

### What was tricky to build

A label for a pair or vector must exist before its contents are populated. The writer distinguishes repeated references from cycles, labeling the former only in shared mode.

### What warrants a second pair of eyes

The first implementation of ports still needs default port selection and condition translation. Review host memory view use when the arena grows.

### What should be done in the future

Use captured continuations for conditions and dynamic extent. Keep untyped traps distinct in the test harness.

### Code review instructions

Inspect reader.ts, datum.ts, write.ts, ports.ts and test/chibi/survey.ts. Compare the negative controls in chibi.test.ts with the earlier single-return mechanism.

### Technical details

a95bff-j2 counted 952/1/86/201. 6946db-j2 counted 1172/1/64/3. 0b9cde-j2 and j3 verified the updated workspace.

## Step 16. Capture return paths and report Scheme conditions

Commit 8c004f6 supplied the reader, ports and live observer. This step accounts for the remaining 68 isolated observations.

### Prompt Context

Continue CTK-SCHEME-005 through the complete pinned Chibi suite.

### What I did

Added continuation conversion, dynamic extent, parameters, guards, handlers and distinct read and file conditions. Compiled quoted eval operands in fresh scopes. Added source preludes and injectable files, clocks, arguments and environment.

### Why

The last observation alone cannot distinguish an escaped continuation from a normal return. An untyped trap cannot prove that a handler saw the intended Scheme condition.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/control` passed the focused cases in 7a2168-j2. `npm run -s gate -- test --here --base 3963806 --suites scheme/chibi` produced 1,240 matches and zero other outcomes in 89cd3f-j2. `npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 70 tests per mode plus typecheck at 366233 before the whole-file changes.

### What didn't work

The survey in 8e2afe-j2 reported `Error: scheme/base/%guard:1:1: missing )`. Closed the definition. The control probe ccf85f-j2 included `unbound identifier open-input-file` and `expected #f, got 106` for 1848.1. Implemented virtual input and counted prior assertions in the setup.

### What I learned

The assertions sharing handler state emit earlier events while the setup runs. Their ordinal must include that prefix.

### What was tricky to build

Capture a return closure and the wind stack together. On re-entry leave unmatched frames from the inside and enter the destination frames from the outside. Retain shared locations across repeated calls.

### What warrants a second pair of eyes

Check condition identity and multiple values in src/control.ts. The corpus uses quoted eval and specific environment names. Computed eval and full export restrictions remain open.

### What should be done in the future

Exercise more dynamic port bindings and transfers between siblings.

### Code review instructions

Read continuations.ts beside control.ts and the end of data.test.ts. Check cases.ts prior counts against the original handler forms. Compare coverage.tsv to the reference order.

### Technical details

The reporter checks the raised bit before inspecting values. The test supplies a synthetic PATH. The default host reads no process variables.

## Step 17. Compile the complete source and verify native dispatch

The user asked “whats the procedure switch?” and “can this be compiled away?” while I was measuring execution of the whole source.

### Prompt Context

Require the original pinned program to run with every observation in order.

### What I did

Compiled the file with the Chibi reporter prelude. Kept root locations at fixed addresses and direct subtrees out of continuation conversion. Grouped procedure IDs for the Mid evaluator and used dense local jump-table indices. Replaced recursive traversal of the continuation chain with queued procedures and reverse propagation.

### Why

The evaluator scans switch edges. A group width w gives at most w + ceil(n/w) cases, minimized near sqrt(n). Native emitters already use indexed jumps. A known closure could bypass dispatch with a direct edge if its environment and tail semantics are preserved.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/whole` produced 1,240 matches. ee7200-j2 used the default stack. The input compiled to 4,927 procedures, down from 7,200. The last observation saw 8,388,608 bytes of memory capacity. `npm run -s gate -- test --here --base 3963806 --suites scheme/sicp` passed all 55 programs in cfea3d-j2.

### What didn't work

Whole-file jobs 797f94-j2 and 37705d-j2 reported `Error: r7rs-tests.scm:558:3: misplaced define-syntax` and `Error: r7rs-tests.scm:682:1: misplaced define`. Split top-level groups and recognized derived bindings by identity. With the default stack, a15687-j2 hit `RangeError: Maximum call stack size exceeded` in visit. The original SICP run 1290ec-j2 produced `trap 1 unreachable` on 21 native programs. Inner switches now subtract the group base.

### What I learned

Mid and Wasm both accepted nonzero labels. The native emitters index a dense target list by selector. Testing labels in the second group exposed the mismatch.

### What was tricky to build

The shared cell for a module binding must outlive every pending return. Excluding those bindings from free sets only works when lowering reserves the corresponding slots.

### What warrants a second pair of eyes

Review the grouping in lower.ts against packages/backend/src/x64/emit.ts and a64/emit.ts. Verification here is native x64 only.

### What should be done in the future

Make the single-source assertion permanent beside the isolated checks. Direct calls are an independent optimization.

### Code review instructions

Read scripts/05-whole.mjs and sources/whole-evidence.txt. Compare sicp.txt and sicp2.txt. Verify the intact chapter 5 compiler returns 720.

### Technical details

The gate receipts for whole3 through whole6 record 5:18, 3:26, 2:31 and 0:30 under varying load. These are diagnostic wall times only. No controlled benchmark was run.

## Step 18. Retain the whole-file check and address all three macro findings

Commit 0def2c7 established the full corpus result. The PR review identified three cases outside it.

### Prompt Context

The earlier request to check Codex findings applies to PR 109. Keep the full corpus as a permanent acceptance test.

### What I did

Added verifyWholeFile in test/chibi/whole.ts, shared by the regular tests and ticket probe. The baseline test requires every row to say pass. Added forward definition lookup, dotted tail normalization and recursive template repetition. Wrote regressions for all three.

### Why

Without an all-pass assertion a changed snapshot alone could authorize a regression. The full-file run also exposes missing events and shared state lost by source extraction.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites scheme/chibi-reference,scheme/sicp` passed both jobs ffab9d-j2 and j3. The pinned reference matched and the 55 differential programs passed. Initial workspace batches in b9e9f9-j2 passed the review cases and whole program.

### What didn't work

The reviewer reported `unbound identifier f`, `expected an identifier` and `missing ellipsis after x` on the three examples. The first `git diff --check` reported `apps/scheme/test/data.test.ts:224: new blank line at EOF.` Removed the extra trailing line and checked again.

### What I learned

Identifiers introduced before the end of definition discovery need the scope itself. Saving its current entry loses the forward reference.

### What was tricky to build

The innermost repeated rows can have different lengths. The emitter checks captures that traverse the same dimension together.

### What warrants a second pair of eyes

Inspect cases where a generated binding and a later definition use the same spelling. Confirm the use-site f cannot affect g.

### What should be done in the future

Keep extra language tests separate from the pinned source so they do not silently change the count.

### Code review instructions

Review expand.ts origins, syntax.ts repeat and the end of test/data.test.ts. Compare the isolated assertion index with verifyWholeFile, which takes no extracted forms.

### Technical details

After `npm run -s gate -- unlink`, `npm run -s gate -- plan checkpoint --base origin/main` reached only Scheme tests and typecheck. `npm run -s gate -- checkpoint --base origin/main --suites test/apps/scheme,typecheck/apps/scheme --no-supersede --detach` submitted r5568 for x64 and arm64. The wait client runs in tmux ctk-r5568. Submission is not a verdict.

## Step 19. Verify both modes and publish the technical report

Implementation commit b6111f6 contains the final test and macro changes. Vault commit 8517868e691b7c4a0fa29263c0ad334221bc9f43 contains the project report.

### Prompt Context

Complete the ticket with measured evidence and publish a technical report to go-go-parc.

### What I did

Checked the workspace verdict, both whole-program records, reference comparison, SICP differential totals and PR review. Published the project report and checked the remote vault revision.

### Why

Both the extracted and original-source paths must match the pinned reference with checks disabled and enabled.

### What worked

`npm run -s gate -- test --here --base 3963806 --suites test/apps/scheme,typecheck/apps/scheme` passed 74 tests in each mode and typecheck. b9e9f9-j2 printed `{ events: 1240, procedures: 4927, bytes: 8388608 }` twice. `docmgr doctor --ticket CTK-SCHEME-005` passed. `git ls-remote origin refs/heads/main` in go-go-parc returned the report commit.

### What didn't work

No failure in the final local gate. Cross-architecture checkpoint r5568 was queued at handoff. Its submission record cannot establish a pass.

### What I learned

Running a complete file complements the assertion index. The first catches interactions among definitions and the second localizes discrepancies.

### What was tricky to build

Keep the SICP sample scope separate from Chibi. The former exercised a freestanding native x64 host. Chibi uses the Mid instance with imported services.

### What warrants a second pair of eyes

The forward reference review thread still points to expand.ts. b6111f6 adds the scope lookup and a passing use-site shadowing regression. The other two review locations are outdated.

### What should be done in the future

Follow r5568 through the gate. Further language work includes computed eval, export isolation, additional port behavior and collection.

### Code review instructions

Read sources/full.txt, sources/reference.txt and sources/whole-evidence.txt. The project report is linked from index.md.

### Technical details

The local gate logged both modes under one suite. The separate remote plan includes arm64 and x64 tests plus typechecking. The publication commit was scoped to the new vault note.
