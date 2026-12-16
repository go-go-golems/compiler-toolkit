---
Title: Differential diary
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
Summary: ""
LastUpdated: 2026-12-14T23:40:17.922406535-05:00
WhatFor: ""
WhenToUse: ""
---

# Differential diary

## Step 1 — Define the reference comparison before selecting cases

The coordinator asked me to compare actual Session results with the pinned SBCL registration harness. The experiment will separate recovered source, supported language, helper requirements and true disagreements.

### Prompt Context

User request verbatim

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

Coordinator assignment

> After CL-009 take CL-011 differential evidence task. Read the full uploaded 011 guide. Implement a gated replay comparing actual VM results with the pinned reference data for existing CTK-CL-006 verified cases, and as many other concrete original forms as safely feasible from that inventory. Session, World, printer etc exported from @go-go-golems/ctk-common-lisp; new Session().evaluate(text,filename?) returns readonly Word[] borrowed until next evaluation. Only run reviewed trusted inputs; no unbounded or potentially harmful workload, no external messages. Distinguish unsupported library, source and actual disagreements etc. Keep scripts and evidence under CTK-CL-011/{gate,scripts,sources} with distinct names; separate diary CTK-CL-011/log/04-differential-diary.md with prompt. Commit at appropriate intervals, coordinate links before using them. No changes to app code, vault or other shared docs. Let me know of mismatches immediately so we can fix bugs. Do NOT mark ticket closed.

### What I did

I read the bytecode guide, Session, Machine, primitive and resolver definitions and the CTK-CL-004 registration harness. Inspected the CTK-CL-006 inventory and verified the cache archive with `sha256sum /tmp/_third_party/archives/ansi-test-b*.tar.gz`.

### Why

The reader-only replay did not execute expressions. A runtime comparison needs independent expectations and a reviewed source list. A new World for each row prevents global declarations or accidental mutations from leaking between unrelated test cases.

### What worked

The cache digest was `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9` as recorded by the earlier registration suite. The inventory identifies 408 verified expressions and 27 verified with specialized helpers.

### What didn't work

The first ticket listing `ls ttmp/2026/12/14/CTK-CL-011*/{scripts,gate,log,sources,design-doc}` reported `zsh:1: no matches found: ttmp/2026/12/14/CTK-CL-011*/gate`. I created the ticket-local gate directory.

### What I learned

CTK-CL-004 already extracts the original expression and checks all expected values with SBCL. Its explicit approval file is the correct place to separate registered data from expressions allowed to execute.

### What was tricky to build

The reference encodes characters and strings by scalar, pairs recursively and multiple results as a sequence of tokens. A printed list would obscure distinctions among zero results, a list as one result and several values.

### What warrants a second pair of eyes

Verify each additional approved case and each helper. No registered expression can acquire approval merely because the new reader accepts it.

### What should be done in the future

Run the pinned baseline, review concrete extensions to the allowlist, classify failures, share actual disagreements and repeat on the corrected app.

### Code review instructions

Follow CTK-CL-004 `02-register.lisp` from `ctk-source` to `ctk-observe`, then inspect the allowlist and observation encoder here.

### Technical details

The ticket owns the differential suite. All requests go through local Gate with base `6c90fb0` and no supersession. The coordinator owns the integrated checkpoint.

## Step 2 — Capture the baseline and surface two result disagreements

The isolated VM and SBCL disagree on two reviewed arithmetic updates. I sent their expected and actual values to the coordinator immediately. The source-level problem is observable when evaluating the delta modifies the variable being updated.

### Prompt Context

The original request and coordinator assignment continue. This run covers precisely the CTK-CL-006 verified set.

### What I did

- Built the ticket suite `gate/79-vm-oracle.ts`, observer `scripts/04-differential.mjs`, explicit additions file and result extractor `scripts/06-save-differential.py`.
- Linked CTK-COVERAGE-001 and this ticket. Removed the unrelated test262 link. Ran `CTK_THIRD_PARTY=/tmp/_third_party npm run -s gate -- test --here --no-supersede --base 6c90fb0 --suites cl/vm-oracle` in tmux. Removed both remaining links immediately after submission.
- Ran `python3 ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/06-save-differential.py /home/manuel/.cache/ctk-gate/gated/local-jobs/698082-j2/log ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-baseline`.

### Why

Each evaluation receives the actual original expression. The observer compares the whole ordered result packet while its borrowed words are still valid. It encodes strings and characters by Unicode scalar to match CTK-CL-004. Missing language operations must stay distinct from source failures and mismatched values.

### What worked

The [baseline ledger](../sources/vm-baseline.tsv) has 435 unique reviewed names. Of these, 256 ordinary cases and 19 with specialized helpers matched all returned words. No row failed to read. All expected values were checked by the pinned SBCL harness before the VM comparison.

### What didn't work

- Automatic approval timed out on the first tmux command with `The automatic permission approval review did not finish before its deadline.` The allowed retry succeeded. While diagnosing it, `tmux has-session -t cl011-vm-baseline` failed in the sandbox with `error connecting to /tmp/tmux-1000/default (Operation not permitted)`.
- [Local Gate](../sources/vm-baseline.txt) failed on tree `34c5fb7e9079f8a5`, request `r1`, job `698082-j2`, because the disagreement assertion expected an empty list. INCF.ORDER.4 expected `[2,2]` and returned `[1,1]`. DECF.ORDER.4 expected `[0,0]` and returned `[-1,-1]`.
- The other 158 rows had no value comparison. There were 141 missing functions, 15 compiler refusals and two STRING= calls with unsupported keyword arguments. The [summary](../sources/vm-baseline.json) gives a count by reason.

### What I learned

In `resolve.ts`, the arithmetic call received the variable read before the delta expression. In both failing cases observing the old variable after evaluating the delta is consequential.

### What was tricky to build

The baseline includes helper wrappers whose definitions normalize generalized booleans. I retained the exact CTK-CL-004 helper policy per individual row and recorded the helper names. The diagnostic probe runs only after a Session refusal and asks where the frontend stops on a fresh world.

### What warrants a second pair of eyes

The baseline differentiates unsupported procedures from execution errors. A missing macro can currently appear as an unbound function call. Treat the category as the first reported failure, not a conclusion about every underlying cause.

### What should be done in the future

Recheck the pair of disagreements after the resolver change. Add reviewed pending cases exercising ordinary lambda lists, closures, transfers, arithmetic and packet ordering.

### Code review instructions

Inspect `diagnose`, `observe` and the helper map. Verify the two rows in `vm-baseline.tsv` against the disagreed packets in `vm-baseline.json`.

### Technical details

The digest, extraction and registration sequence is the same one used by CTK-CL-004 and CTK-CL-009. This ticket keeps its own small caller because the earlier scripts are standalone historical experiments, not an importable library. CTK-CL-004's registration helper is reused directly.

## Step 3 — Check corrected updates and broaden reviewed source coverage

After the update-order fix landed in the worktree I expanded the allowlist to direct ordinary functions, multiple values and explicit transfers. The second run demonstrates a critical distinction. Zero disagreements among available results can coexist with many missing definitions.

### Prompt Context

The coordinator asked me to continue the reviewed-source expansion while separating the earlier 435 expressions from new cases. After we settled on 365 additional names, the coordinator asked to hold that selection stable.

### What I did

- Captured baseline commit `f1b3587` and inspected the archived source with Python's `tarfile` reader. A minimal path probe located the FLET file in the pinned archive. I reviewed concrete non-generative cases and omitted generated programs, unbounded loops, error-condition harnesses, large allocation cases and unreviewed calls. Program execution remained exclusively in Gate.
- Added an initial selection of 181 data and control flow tests plus 34 arithmetic expressions. Ran `CTK_THIRD_PARTY=/tmp/_third_party npm run -s gate -- test --here --no-supersede --base 6c90fb0 --suites cl/vm-oracle` in tmux and unlinked the local 74 and 79 scripts after submission.
- Saved the [expanded ledger](../sources/vm-expanded.tsv) with `python3 ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/06-save-differential.py /home/manuel/.cache/ctk-gate/gated/local-jobs/43bd35-j2/log ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-expanded`.
- Reviewed the remaining selections from the lambda, sequence, vector, symbol, list and arithmetic files. Added a hard check that historical expressions must all match in the final replay. I retained the 365-name expansion for all subsequent comparisons.

### Why

Coverage by successful result count alone conceals a regression if an implementation starts refusing a previously supported expression. The stable historical selection must be required to produce all 435 matching results. New work gets a separate denominator.

### What worked

The 650-case [request](../sources/vm-expanded.txt) on tree `53348ecd75612073`, local `r1`, passed its then-current disagreement criterion. INCF.ORDER.4 and DECF.ORDER.4 both matched. Of 435 historical names, 281 matched. Of 215 new names, 192 matched. No VM packet disagreed with SBCL.

### What didn't work

The 23 expanded refusals comprised twelve unsupported declarations, six unsupported non-symbol names or places, and five missing calls to MAPCAR, ASSERT or SYMBOL-FUNCTION. The historical set still contained unsupported text operations while the string work was in progress.

### What I learned

The expansion includes 193 data and control forms, 56 numeric expressions, 52 lambda expressions from evaluation and compilation, 24 array tests, 15 sequence tests, 13 cons cases and 12 symbol tests. The final selection has 357 ordinary cases and eight using the earlier specialized equality wrappers. The original NOTNOT implementation is supplied when the test references it directly or takes its function value in LAMBDA.13.

### What was tricky to build

The earlier helper detector found function calls in operator position. LAMBDA.13 references NOTNOT through FUNCTION. This needs the original harness definition even though its inventory row has an empty supplied-helper field. Its additional use is explicit in the new script. Four FLET and LABELS tests refer to names also used by global definitions or macros in the suite. They evaluate the original expression in isolation. They do not establish shadowing of a preloaded macro environment.

### What warrants a second pair of eyes

The output comparison covers the representable CTK-CL-004 wire values only. Array tests select or mutate elements and return comparable results. They do not compare raw array identities. The chosen circular list test returns NIL, so the observer does not need an encoding for cyclic result objects.

### What should be done in the future

Rerun after the new string and predicate implementations are available. Freeze the passing identity set and classify every remaining refusal.

### Code review instructions

Audit `05-reviewed-additions.txt` against `CTK-CL-006/sources/inventory.tsv`. The script checks uniqueness, source status, pending state and historical classification independently.

### Technical details

Use the two lists of outcomes in `vm-expanded.json`. The first expansion was intentionally measured before the category split for specialized new helpers. The 365-name run reports them separately.

## Step 4 — Preserve the matching identities and explain the remaining 34

The completed text and predicate work restored every one of the 435 earlier observations. The larger selection found 331 additional matching result packets and 34 specific unsupported cases. I retained those 34 in the gate so later feature work can report new matches.

### Prompt Context

The coordinator requested a fixed 800-case selection with all 766 successful identities guarded, leaving room for the remaining expressions to acquire support. The reader article handoff is recorded as go-go-parc `60c17e5`.

### What I did

The [first full selection](../sources/vm-fixed-set.txt) ran on tree `0f8bc540307d2b51`, local `r1`, job `274412-j2`. I saved its [ledger](../sources/vm-fixed-set.tsv) with `python3 ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/06-save-differential.py /home/manuel/.cache/ctk-gate/gated/local-jobs/274412-j2/log ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/sources/vm-fixed-set`. I then declared the ledger as a suite input, checked the approved membership set against all its names before starting SBCL and required every historically matched name to match again. A new success is counted independently of a lost result.

Replay from a clean ticket-link configuration. Run the test in tmux, preserve the verdict and inspect `~/.cache/ctk-gate/gated/local-jobs/<job>/log`. The paths below use this host's pinned cache.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001*/gate
npm run -s gate -- unlink 76-test262.local.ts
npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate
CTK_THIRD_PARTY=/tmp/_third_party npm run -s gate -- test --here --no-supersede --base 6c90fb0 --suites cl/vm-oracle
npm run -s gate -- unlink 79-vm-oracle.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
```

### Why

An aggregate threshold could pass a change that loses one closure test but gains an unrelated vector operation. The fixed set requires the 766 observed identities. It also rejects any incorrect returned packet, including a first attempt to support one of the remaining 34. This is a behavioral comparison. No generated instruction sequences or byte encodings are frozen.

### What worked

[Gate confirmed the identity check](../sources/vm-guard.txt) on tree `f8ac052e554e7568` in local request `r1`, job `8c6011-j2`. Its [summary](../sources/vm-guard.json) reports no regressions, new matches or disagreements. The new ledger matched the earlier 800 row observations. Both local requests passed on x64.

| Group | Selected | Matched | No packet to compare |
| --- | ---: | ---: | ---: |
| Historical, ordinary | 408 | 408 | 0 |
| Historical, specialized helper | 27 | 27 | 0 |
| Additional, ordinary | 357 | 324 | 33 |
| Additional, specialized helper | 8 | 7 | 1 |

Of the 766 matches, 711 used no supplied definitions, 21 used an unmodified upstream definition and 34 used at least one specialized equality or truth-value helper. The 800 names are a reviewed selection of original expressions from a registry of 21,829, not an execution count for that entire suite.

### What didn't work

The 34 remaining cases never returned a comparable result.

- Twelve declaration refusals concern FTYPE or DYNAMIC-EXTENT in FLET, LABELS, LET and function tests.
- Six symbol-only restrictions cover two local SETF function names and four INCF updates of a CAR inside UNWIND-PROTECT tests.
- Six unsupported places cover CDR, NTH, AREF and ELT updates.
- Ten calls reached an unbound function cell. MAPCAR accounts for four, COPY-TREE for two and SYMBOL-FUNCTION for one. The remaining three concern THE twice and ASSERT once. Those three need special syntax or macro support even though their first diagnostic is an unbound function.

### What I learned

Separating wire mismatches from unsupported operations gave actionable evidence before the text library was ready. The two genuine value errors were visible among 158 unrelated refusals. Requiring all 435 historical cases after those implementation changes confirmed that the previous coverage survived the transition to live Sessions.

### What was tricky to build

The registration script emits a separate expected packet for each case. The source snippet may have multiple lines or arbitrary characters. Reusing the existing serializer and extracting only names, categories and disagreement packets keeps the checked-in evidence independent from redistribution of upstream source. The [negative baseline](../sources/vm-baseline.json) is intentionally preserved alongside the successful final runs.

### What warrants a second pair of eyes

The suite accepts only the trusted pinned revision and explicitly reviewed expressions. Expected values come from evaluating the registered expressions and checking the registered results under SBCL. This does not test full suite loading, global macro definitions or the condition harness in the new VM.

### What should be done in the future

After the retrospective, repeat the same Gate request and examine both `regressions` and `newlyMatched`. Keep the 365-name list stable unless a separate review authorizes an extension.

### Code review instructions

Start at the approved ID checks in `scripts/04-differential.mjs`. Follow one of the INCF or DECF ORDER.4 failures from the baseline through the `vm-fixed-set.tsv` row. Then check the final set difference and empty disagreement assertion.

### Technical details

The `cl/vm-oracle` ticket suite compares behavior for a fresh Session per case against the existing register-and-check helper. The 74 and 79 links were removed after each submission. Final checkpoint coordination and ticket closure remain with the coordinator.
