---
Title: Array and sequence differential diary
Ticket: CTK-CL-014A
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/reference/01-reviewing-and-replaying-registered-array-and-sequence-expressions.md
      Note: Qualification and follow-up
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/30-first-findings.txt
      Note: Initial mismatches and setup failures
    - Path: repo://ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/sources/30-summary.txt
      Note: Qualified result counts and controls
ExternalSources: []
Summary: Qualification of registered array and sequence expressions in the persistent VM.
LastUpdated: 2026-12-15T12:33:55.396752704-05:00
WhatFor: Record source review, comparisons and failures during CTK-CL-014A.
WhenToUse: Read before replaying this ticket or extending the reviewed set.
---

# Array and sequence differential diary

## Step 1 — Establish the registration domain and probe the reference

The previous three suites matched 2,175 distinct names. Counting all array and sequence tests as additions would duplicate 41 array and 57 sequence registrations. I joined each name against the matched packet tables before authorizing any new expressions.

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

**Assistant interpretation** Continue the array and sequence ticket by qualifying both chapters against original registered forms. Preserve independent tests of the previous observations.

**Inferred user intent** Build compiler infrastructure with objective behavioral evidence and documented limits.

### What I did

- Read the revised CTK-CL-014A guide and reviewed the CL-004 registrar, CL-006 inventory, CL-011 observation functions, CL-013 recovery assertions and CL-014 exact numerical tokens.
- Added a ticket-local Gate job. Used an empty approved set first and recorded the available source, normalized form, feature tags, helper mentions and old overlap for all 4,643 registrations. No test expression was evaluated in that probe.
- Inspected the pinned auxiliary definitions and the operations, local functions, quoted callbacks, error cases, reader syntax, allocation sizes and iteration patterns in the candidate expressions. Selected finite operations and their reviewed helpers. A manifest at `scripts/30-reviewed.tsv` names every registration and the first dependency behind each omission.
- Asked the coordinator to implement DOLIST and COMPLEMENT in the application. This makes the original CHECK-VALUES and DO-SPECIAL-STRINGS forms and predicate compositions available without rewriting the expressions. Confirmed the sequence implementation covers EVERY and MAKE-LIST.
- With coordinator approval, extended the CL-004 observer to encode bit vectors, active vector prefixes, and ranked arrays. Use the pinned regression framework's equality predicate for complete array and sequence packets. Retain the previous comparison rule for the other drivers.

### Why

The SBCL implementation can specialize array element storage differently from the VM. The upstream predicate compares the values at visible positions for vectors and row-major contents at the same dimensions for higher ranks. An observer based on storage kinds alone could miss fill pointers or treat the same visible sequence as two different values. Independent assertions in the Lisp expressions still test array capabilities, types, identity and dimensions.

### What worked

The register-only Gate request on tree `a9f195c1e9836afc` took five seconds. A vector of capacity four and fill pointer two passed the upstream comparison with a vector of length two. The wire examples included rank zero, a 2 by 2 array, a trailing empty dimension, a bit vector, a shorter active prefix and a character vector. See `sources/30-probe.txt`.

### What didn't work

- Automatic approval timed out on the first tmux submission with “The automatic permission approval review did not finish before its deadline.” The permitted retry succeeded.
- `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/ansi-sequences` on `ff5dfbf8d5c0a040` never reached the registrar. Job 674d75-j2 reported `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/world/arrays.ts' imported from /home/manuel/code/wesen/go-go-golems/compiler-toolkit/apps/common-lisp/src/world/types.ts`. The fetch script imports the app. Retried after the other contributor delivered the real array module.
- A single inspection request for all 1.84 MB of registration rows was truncated, causing `SyntaxError: Unterminated string in JSON at position 332 (line 1 column 333)`. Reading the Gate log in chunks recovered all 4,643 complete rows.

### What I learned

4,402 expressions have verified original text. The 241 remaining registrations consist of 240 generated or unlocated forms and one unverified literal. Merely matching a helper name can overestimate requirements. Some S1 and S2 occurrences introduce lexical variables. Conversely quoted functions such as EVENDIGITP may not be counted as helper calls.

### What was tricky to build

The archive includes many expressions that take a callback or nested source as data. I checked the finite functions used by the higher-order calls, the explicit EVAL bodies, the condition helpers and the ten BREAK callbacks that must remain unreachable on empty inputs. The reference process runs without a terminal, with its debugger disabled, a bounded job duration and an explicit manifest. Empty-input guards exercise real sequence behavior.

### What warrants a second pair of eyes

The error helpers for vector push accept any error. Supplement their original assertions with independent controls. Also check metadata requirements in the array constructors and predicates when extending type support.

### What should be done in the future

Run the complete reference sequence, compare every resulting packet in a fresh Session and report each missing dependency, setup failure and disagreement separately.

### Code review instructions

Compare the 98 historical names to the manifest, and follow the data flow from the previous inventory to the selected original forms, registered expected packets, SBCL results and VM observations.

### Technical details

The Gate probes link 74-inventory and 72-ansi-sequences, then unlink only those two configurations. The initial manifest digest is `382631d5e6ae6ecfca9b2fd50a387330b84c641876c15ee7ae2a2b958eaca92d`. Entries marked execute comprise 1,030 array forms and 2,615 sequence forms.

## Step 2 — Diagnose COPY-SEQ.19 on the reference host

The first SBCL run reached the end of the array cases and stopped making observable progress near COPY-SEQ. The second run printed each entry name and reproduced the stall on the same expression. A bounded diagnostic isolated the operation to the host's vector copying implementation.

### Prompt Context

**User prompt (verbatim)** Same continuing request as step 1.

**Assistant interpretation** Keep reference failures visible while making progress on every independent expression.

**Inferred user intent** Identify the implementation responsible for an observed failure and retain evidence needed to reproduce it.

### What I did

- Used `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/ansi-sequences` in tmux throughout. The first 3,645-name request ran on tree `8f0db6a0c220a8a7`. A diagnostic on `61d16abc5f8edec2` added temporary per-name logging.
- Verified that both SBCL processes were executing within the directories of the two affected jobs before sending them SIGTERM. The jobs were 83bc3f-j2 and db7697-j2. The second recorded COPY-SEQ.19 as the active identity.
- Probed `sb-ext:with-timeout` with a returning operation, then applied it to every reference observation. The time of the complete earlier registration-only job, five seconds, is a conservative single-expression ceiling for this reviewed set. The enclosing suite has its own timeout.
- Tagged COPY-SEQ.19 as `reference-timeout` in the ledger, preserving its registration and original text. Retained CONCATENATE.31 and .32 with the same NIL storage category. Encoded NIL vectors by length since their elements cannot be read. Verified all remaining 3,644 reference packets in seven seconds.

### Why

A test where the reference never returned cannot establish a VM disagreement or a positive comparison. The distinct NIL storage policy in the runtime also requires a direct VM check.

### What worked

Tree `7cfd9713e35f8a4f`, job 6d8f28-j2, agreed with the registered expectations on all 3,644 names including the earlier 98. Both remaining NIL-vector cases completed. CONCATENATE.32 returned the empty NIL-vector token `#N0`.

### What didn't work

The first two Gate requests above failed after interruption with `cl/ansi-sequences/ok on laptop: 0 passed, expected at least 1; 1 failed`. The interrupted SBCL child had not completed the registration file. The second request reported `Error: ENOENT: no such file or directory, open '/home/manuel/.cache/ctk-gate/gated/local-jobs/db7697-j2/tmp/ctk-cl-ansi-ICugnK/expressions.ndjson'`. The bounded request on tree `93d19d1d8b500219` reported `Unhandled SB-EXT:TIMEOUT` and `Timeout occurred after 5 seconds.` The backtrace shows SB-KERNEL:VECTOR-SUBSEQ* from `(COPY-SEQ (MAKE-ARRAY (QUOTE (0)) :ELEMENT-TYPE NIL))` before the observer could inspect the return value.

### What I learned

The pin determines the test code. The SBCL executable still depends on the host. Keep this identity in the ledger for reassessment on other versions.

### What was tricky to build

The output stream buffered partial rows. The last visible row was COPY-SEQ.5, which was only a lower bound. Per-identity trace plus a bounded stack capture resolved the difference.

### What warrants a second pair of eyes

NIL vector observations specify specialization and visible length. Never inspect elements of that type. The two implementations may disagree about the separate STRINGP question.

### What should be done in the future

Check the VM on all 3,644 reference-qualified cases and the NIL example independently. Include the older suites during integration.

### Code review instructions

Read `sources/30-trace-end.txt` and `sources/30-nil-fault.txt` before the passing `sources/30-baseline-summary.txt`. The per-name logging was removed after diagnosis.

### Technical details

The revised manifest digest is `52ac2a5e14c7c43e571ddb8614028184da67de04840b31618213b115212c0448`. All other names retain their earlier authorization.

## Step 3 — Distinguish setup failures from disagreements during execution

The first live run placed 3,155 successful comparisons beside 489 failures. The largest group failed before any expression ran. Compiling the upstream SIGNALS-ERROR macro requires CASE. The earlier helper specialization did not exercise that dependency. The runtime now includes CASE and NTH-VALUE in response to the initial run.

### Prompt Context

**User prompt (verbatim)** Same continuing request as step 1.

**Assistant interpretation** Use original helpers whenever practical. Identify precisely which omitted language services prevent a result.

**Inferred user intent** Expose missing compiler pieces while testing new vector storage, sequences and callbacks under real programs.

### What I did

- Committed the ledger, Gate registration, SBCL observations and timeout investigation as a3fc66a.
- Extended the existing CL-011 observation function with logical array metadata and row-major access. A direct string already supplies the same code-point representation. No application module needed a test-only export.
- Loaded the actual PRINTABLE-P caller macros from the archive in a fresh Session for each entry. Set REGRESSION-TEST::*COMPILE-TESTS* to NIL to select their normal EVAL paths. The local PRINTABLE-P fixture checks an unescaped PRINC-TO-STRING result with a condition handler.
- Reported actual failure clusters to the array, sequence and integration owners. Agreed to leave pathnames in the stream and pathname ticket, and to retry all three original expressions every run.

### Why

The array and sequence chapters contain error checks that inspect datum identity and expected type. Catching an arbitrary host error would defeat their purpose. Running the actual macros makes the relevant checks explicit in the archived source.

### What worked

On `ae2e14f952b5b206` the first run returned 925 array matches and 2,230 sequence matches. The seven SIGNALS-TYPE-ERROR cases all worked on the first attempt. All observed packets whose executions completed matched the reference.

### What didn't work

- `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/ansi-sequences` in tmux, job ae4cf2-j2, failed after 20 seconds. 485 setups reported `signals-error:126: expected a function name or lambda`. VECTOR-PUSH-EXTEND.23 reported `arrays/vector-push-extend.lsp#VECTOR-PUSH-EXTEND.23:496: unbound function NTH-VALUE`.
- COUNT.ALLOW-OTHER-KEYS.2, COUNT-IF.ALLOW-OTHER-KEYS.2 and COUNT-IF-NOT.KEYWORDS.2 each ended with `unknown dispatch #p`. The pathname is supplied to :ALLOW-OTHER-KEYS. Replacing it with T would change the input. I retained each source and the expected packet and classified the identified reader failure separately.
- Automatic approval for the first expanded tmux probe timed out again with “The automatic permission approval review did not finish before its deadline.” The retry includes the VM consuming the same expansion after the reference verifies it.

### What I learned

The helper inventory cannot determine fixture requirements alone. Function designators used as quoted callbacks need actual definitions. For all selected conditions the original helper was available except its dependency on printing in a standard I/O environment.

### What was tricky to build

The original VECTOR-PUSH helpers use a broad handler. Add independent assertions requiring a TYPE-ERROR with the identity of the actual copied vector. Separately check ARRAY-HAS-FILL-POINTER-P on that same object. The type service has not yet implemented arbitrary SATISFIES predicates, which is relevant to a negative TYPEP check in isolation.

### What warrants a second pair of eyes

The exact pathname identity set may be retired when the reader supports #P. Any different failure still blocks the suite. A successful match must be counted automatically.

### What should be done in the future

Compare the new runtime against the full set. Examine special integer vectors with original calls and a validated compile-time fixture.

### Code review instructions

Inspect `sources/30-first-findings.txt`. It contains the full summary, one representative setup failure and every remaining diagnostic. `sources/30-first.txt` records the Gate verdict.

### Technical details

The local array observer queries `arrayInfo(h, word)` and `rowMajorRef(h, word, i)` directly on the borrowed result. No session operation is allowed to invalidate this result during inspection.

## Step 4 — Expand the integer-vector set and qualify the complete ledger

The 38 additional integer-vector tests all use the same macro. Its compile-time LOOP expressions build a type list independent of the test values. This made it possible to precompute precisely that list and validate it against the original macro on every run. All nested runtime loops, type checks and user expressions stayed intact.

### Prompt Context

**User prompt (verbatim)** Same continuing request as step 1.

**Assistant interpretation** Extend practical coverage where the only missing facility is an independently verifiable constant computation.

**Inferred user intent** Probe many actual array layouts and callback interactions while keeping the claims auditable.

### What I did

- Reviewed the 38 source bodies, the integer-vector constructor and its expansion. Added the ordered literal in `scripts/30-types.lisp` and a proof using SBCL MACROEXPAND-1 before starting the VM. Reclassified precisely 38 ledger entries. Recorded every original setup and expected packet.
- Replayed `npm run -s gate -- test --here --base 7964fd9 --no-supersede --suites cl/ansi-sequences` in tmux with the two owned links. After success I removed both and notified the coordinator.
- Extracted the complete tables using `sh ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/scripts/30-results.sh /home/manuel/.cache/ctk-gate/gated/local-jobs/78e40c-j2/log`. The postprocessor checked both chapter sizes and unique names.
- Committed the shared VM observer, driver, fixtures and evidence as 4f49eb3. Added the reference report and related the evidence via docmgr.

### Why

The comparison checks the actual fixture's type choices. The VM still expands the user's macro and executes the runtime loops. The result offers additional evidence about specializations and displacement without claiming general LOOP support.

### What worked

The Gate request on tree `7214d80a929b70bf` passed in 24 seconds. The preflight assertion reported `TYPES 64 equal to archive expansion`. It produced 3,682 verified reference packets. The VM matched 1,031 array and 2,648 sequence packets, preserving every earlier observation in these chapters. Six wire controls, 26 independent push witnesses and the direct empty NIL-vector copy control also passed. `docmgr doctor --ticket CTK-CL-014A` reported “All checks passed”.

### What didn't work

The three exact #P forms from step 3 remain unresolved. For these identities the ledger records the full expected packet, the reader error and a null observed packet. The name set and error text are checked independently. No other mismatch survived the run. The reference timeout remains outside the differential denominator and its VM-only witness is reported separately.

### What I learned

There are 3,581 new matches and 98 earlier matches, yielding 5,756 distinct executed and matched names across these evidence tables. The addition count excludes every unsupported input and every separate control. The 38 specialized integer tests account for 19,456 requested configuration combinations. Some choose the same representation after element upgrading.

### What was tricky to build

The upstream implementation generates its constant type expression with an APPEND containing two LOOP expressions. The replacement preserves the surrounding quotation and each runtime DOLIST. The fixed archive digest and SBCL equality assertion protect against drift in either input. The original helper also narrows or widens incompatible types based on minimum and maximum elements, so physical layout counts cannot be inferred from the requested type count.

### What warrants a second pair of eyes

Inspect the type-list proof and the exact pathname diagnostics. Read the 26 push checks beside the original broad handlers. The earlier aggregate is a set union of matched observations on separate trees. The coordinator owns the combined replay after all app edits.

### What should be done in the future

Use CTK-CL-014C to retire the three pathname reader exceptions and later use full LOOP expansion with the same type-list proof. Revisit COPY-SEQ.19 in a separately bounded reference process before reclassification.

### Code review instructions

Read `reference/01-reviewing-and-replaying-registered-array-and-sequence-expressions.md`, then inspect `sources/30-type-probe.txt`, `sources/30-summary.txt`, `sources/30-results.tsv` and `sources/30-outside.tsv`. The identity manifest and result tables account for all 4,643 names.

### Technical details

The final manifest digest is `ccaec09e858af173dbd13961f13bc141213c60850e188e463f23fb3c9ecad994`. Timing refers to the Gate request wall duration, including orchestration. No target benchmark is inferred.
