---
Title: Numeric reference qualification diary
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/reference/01-exact-numeric-observations-and-reviewed-ansi-matrix.md
      Note: Evaluation scope and reproduction instructions
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/ansi-experiments.txt
      Note: Early negative results and probe outputs
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/ansi-partial.tsv
      Note: First integrated integer and parser comparison
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/ansi-qualified.txt
      Note: Local Gate evidence
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/ansi-registration-gaps.tsv
      Note: 42 missing bindings before registration
ExternalSources: []
Summary: Numerical observation probes, archived ANSI identity selection and comparison diary.
LastUpdated: 2026-12-15T11:32:41.866164287-05:00
WhatFor: Record source review, reference choices and the full VM differential history.
WhenToUse: Review this diary before expanding comparison coverage or interpreting a regression.
---

# Numeric reference qualification diary

## Step 1 — Separate the earlier numeric identities and test the observation format

The execution and recovery suites have already exercised a subset of the numbers chapter. The remaining originals need a precise numerical observation before a wider comparison will be meaningful.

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

**Assistant interpretation** Own the numeric reference runner, independent review of original forms and coverage evidence for CL-014.

**Inferred user intent** Extend demonstrated Common Lisp semantics while keeping the compiler, test evidence and remaining gaps understandable to subsequent maintainers.

### What I did

- Read the entry contract at c619523, the prior recovery guide and the current source registries and wire observers. Inspected the pinned upstream forms with read-only archive access.
- Counted 1,443 registered numeric identities, 1,437 located originals and six generated or unlocated. Matched 64 earlier execution and 90 recovery identities in this chapter.
- Created the log and reference report with docmgr. Set up a Gate probe that will run the 154 previous identities against SBCL, including explicit floating conversion and precision checks.

### Why

The CTK-CL-004 observer rejects fractions, floats and complex numbers. Adding branches in the existing scanner and its shared JavaScript observer avoids a parallel scanner and preserves the previous wire tokens. The coordinator approved those specific shared-file changes. Earlier cases remain independently required.

### What worked

The existing CL-011 registration interface takes a caller-selected name set, SBCL driver and timeout. It already checks pinned input and source identity. The CL-013 sources contain the prior VM observations.

### What didn't work

The initial directory inventory reported `ls: cannot access 'ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate': No such file or directory`. Created that ticket directory before adding the local Gate configuration. No runtime tests had been submitted yet.

### What I learned

The seven DIVIDE-BY-ZERO-TEST identities accept ordinary completion and the expected condition with the same zero-value result. Preserve the separate direct arithmetic condition assertions.

### What was tricky to build

A printable float lacks an unambiguous wire contract for signed zero and format. The intended wire records width, sign, significand and power-of-two exponent. Canonicalize nonzero significands by removing trailing zero bits on both sides. Zero uses exponent zero.

### What warrants a second pair of eyes

Review the raw precision probes, underflow choices and the additional identities before permitting execution.

### What should be done in the future

Authorize only finite, reviewed inputs. Recheck the old suites and compare both exact and policy-sensitive cases independently.

### Code review instructions

Start at CTK-CL-011 `registry` and CTK-CL-004 `ctk-value`. Compare the precision probe with the actual representation in `Heap`.

### Technical details

An original name at registration time makes a case a candidate. It is not evidence that executing the case is safe or that its result agrees.

### Initial probe

After linking 74-inventory and 80-numbers, tmux ran `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numbers`. Tree e6fd723b397dd642 passed in five seconds. SBCL reproduced all 154 earlier numeric packets before the shared changes. Job 2abec1-j2 identified negative single zero as `24 -1 0 0` and the smallest positive single and double as `24 1 1 -149` and `53 1 1 -1074`. DataView returned the expected sign bit for double negative zero and IEEE bits for single 1.5. The remaining 1,289 registrations were cataloged without executing their bodies. Both local links were removed. The verdict and probe output are in `sources/ansi-probe.txt` and `sources/ansi-probe-results.txt`.

## Step 2 — Extend value observations and measure the first integrated arithmetic subset

The initial expanded cohort contains all 154 previous numeric IDs and 506 new originals. The reference reached complete agreement with the upstream packets. A deliberately early VM replay demonstrates that integer parsing and the earlier cases work during integration.

### Prompt Context

**User prompt (verbatim)** Same continuing user goal as step 1.

**Assistant interpretation** Extend evidence to mixed arithmetic while distinguishing reference policy, VM preparation and numerical results.

**Inferred user intent** Detect discrepancies in the implementation without weakening the inherited requirements.

### What I did

- Committed the baseline in bcdca3d. Extended the shared CTK-CL-004 Lisp observer and CTK-CL-011 JavaScript observer with exact fractions, normalized dyadic records, recursive complex components and simple vectors.
- Retained EQUAL per ordinary expected result. Six tests return mutated vectors. For two simple vectors only, use the upstream regression harness's `equalp-with-case` from `rt.lsp`. It checks length, contents and EQL leaves. EQUAL alone compares those vectors by identity.
- Reviewed 263 ordinary bodies, 103 arity errors, 16 floating policy cases, 41 integer parsing cases, 42 angular cases, 31 macro expansion cases, three MAPCAR cases and seven division helpers. Checked explicit callbacks and all helper source definitions. Hashed the closed list in `scripts/30-reviewed.tsv` before executing it.
- Reused CTK-CL-013's specialized SIGNALS-ERROR, exact upstream equality macros and EXPAND-IN-CURRENT-ENV. Selected the active APPROX= definition by its complete lambda list. The earlier commented definition uses a different tolerance. A local EPSILON function dispatches the two real floating types through TYPEP until ETYPECASE is available.
- Sent the initial comparison results to the coordinator. No implementation changes outside the two approved observer extensions.

### Why

EXPT.16 returns a complex number with rational components. ROUND.21 returns two numeric results. INCF.ORDER.2 returns several integers and a vector. A generic string renderer cannot capture every distinction and cannot verify signed zero independently of formatting.

### What worked

The three requests below each ran `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numbers` in tmux with local 74 and 80, removing those links after each run.

- Tree 541d77e99549581a passed the reference-only comparison. The driver recorded SBCL's current traps and added UNDERFLOW while retaining OVERFLOW, INVALID and DIVIDE-BY-ZERO. This policy is confined to the child process. The direct observer checks include negative zero, both minimum subnormals, 1.5d0, a ratio, a complex ratio and a vector.
- The early VM replay on tree 1f4feab6d88f2bb4 matched 356 of 660, including 154 previous results, all 26 ordinary integer parsing results and all 15 integer parsing error outcomes. Each unexecuted or different packet still fails the suite.

### What didn't work

- The default SBCL policy on tree 4fd160c16b2689b8 failed with `SBCL mismatch EXP.ERROR.8`. A probe of the trap list established that underflow was absent. Declaring safety 3 is insufficient for this implementation choice.
- The early comparison failed 304 observations on tree 1f4feab6d88f2bb4. Representative diagnostics included `numbers/logandc2.lsp#LOGANDC2.3:16: unbound variable MOST-POSITIVE-FIXNUM` and `cannot print record readably` when a helper returned an unexpected condition. No reference packet was silently accepted.

### What I learned

The first execution of the expanded input set separated unsupported operations from packet disagreement. The old values remained stable even though the oracle could now compare additional value kinds.

### What was tricky to build

A simple-vector equality check was needed in addition to numeric wire encoding. The existing upstream function accepts arrays of more kinds, so the new branch is scoped to pairs of simple vectors only.

### What warrants a second pair of eyes

Inspect signed-zero tokens and the exact fixture definitions. Check the manifest digest before making any further eligibility changes.

### What should be done in the future

Finish the residual eligibility audit, add direct controls for the permissive division helper, verify a full comparison and rerun both older suites against the shared observer.

### Code review instructions

Compare `sources/ansi-reference-660.tsv`, `sources/ansi-partial.tsv` and `sources/ansi-experiments.txt`. The corresponding verdicts are in `sources/ansi-reference.txt`, `sources/ansi-traps.txt` and `sources/ansi-partial.txt`.

### Technical details

The initial 506-name TSV SHA-256 is `2b290e8eafd9102ab262caf5fe0c30338c28d2ace3163aac92a88e2afd43a00d`. Both the archive and selection are pinned separately. The tests compare behavior irrespective of bytecode contents.

## Step 3 — Audit every outstanding identity and add independent controls

After the 660-case comparison the remaining original set comprised 777 names. I inspected the registration bodies and upstream helper dependencies, then added three cases that require only scope already being implemented. The closed manifest now has 509 new names and the complete comparison has 663 names, including the 154 previous ones.

### Prompt Context

**User prompt (verbatim)** Same continuing user goal as step 1.

**Assistant interpretation** Investigate the entire remainder and qualify the deterministic subset without translating unsupported Lisp iteration into a different algorithm.

**Inferred user intent** Distinguish inherited assertions, new upstream coverage, generated controls and later language work.

### What I did

- Committed the extended shared observers and first VM evidence in e8630ba.
- Reviewed the remaining literal expressions and inspected the sources behind CHECK-TYPE-ERROR, CHECK-TYPE-PREDICATE, comparison symmetry helpers, random arithmetic inputs, FLOAT-BINARY-SEARCH and the cases involving sequence and class facilities.
- Added CIS.1 with both upstream equality helpers and UPGRADED-COMPLEX-PART-TYPE.ERROR.1 and .2 after confirming registration plans with the coordinator. The preceding 506 identities remain in the new manifest.
- Added a per-identity residual classifier in `scripts/30-numbers.mjs` and a postprocessing script that checks the disjoint union against 1,443 registrations. Added seven exact wire examples and direct controls around division and unwinding with heap stress and verification enabled.

### Why

590 expressions contain LOOP themselves. Other test expressions invoke helpers that hide the same dependency. Hand-translating them would only demonstrate behavior on substitute inputs. CIS.1 can run directly with the real =T helper. The malformed one-argument fallback call is short-circuited on a correct outcome. The two additional wrong-arity cases need no helper beyond the already reviewed typed handler.

### What worked

The existing source catalog permitted an exhaustive review of the 777 names without executing any unapproved expression. The other agents confirmed the numeric COERCE and complex-part type registrations are in scope.

### What didn't work

The initial eligibility calculation missed CIS.1 because it selected single helper names. A check against the complete complement showed its combined =T and EQLT dependency. The initial review also assumed UPGRADED-COMPLEX-PART-TYPE would be handled by a later ticket. The coordinator confirmed the operation is part of CL-014.

### What I learned

The 780 registrations left outside the comparison include 774 verified originals and six unlocated entries. One first dependency per row suffices to locate these bodies for later review.

### What was tricky to build

The direct division controls must remain distinct from the original helper packet. The original source runs unchanged. A separate witness applies / to the same literal arguments and checks condition kind, operation, operand order and completion of cleanup. A normal return and a different error take independent negative control paths.

### What warrants a second pair of eyes

The digest changed only after the three additional source checks. Compare the prior and current manifests. Revisit the helper exclusions when the actual LOOP and sequence implementations arrive.

### What should be done in the future

Run the expanded comparison after registration, then request the two older suites against the same shared wire implementation.

### Code review instructions

Inspect `residual`, `controls`, the reviewed TSV and `30-results.sh`. The script consumes completed Gate logs and does not run tests independently.

### Technical details

The final 509-name manifest digest is `2f5991856a3213eca031bb8cd89560be612d3e729dbe6ed14b84e426fa0223e6`. The operator test witnesses count separately from registered cases.

## Step 4 — Qualify the registered numeric operations and shared observers

The coordinator registered the real and complex operators before the remaining coercion functions were installed. The first run established that the improved arithmetic and the condition probes worked, while 42 reviewed identities still needed the missing functions. The subsequent combined run checked the complete approved set and both earlier suites.

### Prompt Context

**User prompt (verbatim)** Same continuing user goal as step 1.

**Assistant interpretation** Require all 663 numeric observations and verify the old suites after extending their shared comparison code.

**Inferred user intent** Establish practical evidence of improved behavior and a precise basis for continuing implementation.

### What I did

- Submitted `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numbers` in tmux with 74 and 80 linked. Saved job dc699f-j2 from tree `2960cacb1d44f57f` and identified each failure.
- After registration, submitted `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numbers,cl/vm-oracle,cl/ansi-recovery` in tmux with 74, 80, 79 and 87 linked. Unlinked those four files immediately afterwards and notified the coordinator.
- Ran `sh ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/scripts/30-results.sh /home/manuel/.cache/ctk-gate/gated/local-jobs/c5869c-j3/log` to collect the successful observations and classifications. Saved the older summaries from c5869c-j2 and c5869c-j4.
- Joined the two earlier tables and the new results by identity. There were 2,175 distinct names, with 154 repeated numeric comparisons.
- Committed the closed manifest, controls and observations as fe58b58. Added the detailed reference report and related the evidence with docmgr.

### Why

A passing new suite alone could miss changes in previously supported observations. A staged failure also tests whether a missing handler can be mistaken for the intended condition.

### What worked

All three jobs ran on tree `7e1e43766b4a15e3` in the combined 19-second request. Results were 800 of 800, 663 of 663 and 866 of 866. The separate direct checks covered seven finite word encodings, ten division faults with cleanup and both negative controls. The recovery job retained its six controls. `docmgr doctor --ticket CTK-CL-014` reported “All checks passed”.

### What didn't work

- The first command above failed with `cl/numbers/ok on laptop: 0 passed, expected at least 1; 1 failed`. Representative VM errors were `numbers/sin.lsp#SIN.12:17: unbound function COERCE` and `numbers/upgraded-complex-part-type.lsp#UPGRADED-COMPLEX-PART-TYPE.ERROR.1:2: <eval>:0: unbound function UPGRADED-COMPLEX-PART-TYPE`. The 621 matching cases and independent witnesses were retained. The remaining 40 plus two are in `sources/ansi-registration-gaps.tsv`.
- In a one-shot zsh command, using `path` as a loop variable before `head -12 ../sources/ansi-previous.txt | cut -c1-180` produced `zsh:1: command not found: head` and `zsh:1: command not found: cut`. Repeating the link review with loop variable `p` worked and found no missing Markdown paths.

### What I learned

The observations on upgraded complex-part types require the function binding to be present before testing its arity. Wrong-arity checks rejected the unrelated failure. This is a practical negative result for the condition helper.

### What was tricky to build

The total includes repeated registrations across suites. Counting successful comparisons directly would claim 2,329 cases. Joining on names avoids that error. The checkout changed concurrently with the request, so the recorded submission fingerprint matters.

### What warrants a second pair of eyes

Review the first dependency assigned to each residual group and the narrow specialization of EPSILON. Confirm the underflow trap setting when replaying the reference on a different SBCL installation.

### What should be done in the future

Replay the original iterating and array-dependent fixtures as the corresponding tickets land. Keep independent division controls even if the upstream test changes.

### Code review instructions

Read `reference/01-exact-numeric-observations-and-reviewed-ansi-matrix.md`, inspect `sources/numbers-results.tsv` and `sources/numbers-outside.tsv`, then compare the two stages in `sources/ansi-registration.txt` and `sources/ansi-qualified.txt`.

### Technical details

The suite's successful observer checks do not provide a target benchmark. Test request wall durations include orchestration. The coordinator owns cross-host qualification, publication, ticket status and the article.
