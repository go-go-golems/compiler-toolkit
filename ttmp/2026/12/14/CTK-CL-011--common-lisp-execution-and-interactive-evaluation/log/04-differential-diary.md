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
