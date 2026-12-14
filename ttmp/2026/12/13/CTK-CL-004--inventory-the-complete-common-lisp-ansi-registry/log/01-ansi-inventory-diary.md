---
Title: ANSI inventory diary
Ticket: CTK-CL-004
Status: active
Topics:
    - testing
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Account for every registered ANSI body, preserve source provenance, and measure missing capabilities."
LastUpdated: 2026-12-13T21:00:51.208874861-05:00
WhatFor: "Choose the next Common Lisp compiler work from reproducible observations."
WhenToUse: "Running or extending the full pinned inventory."
---

# ANSI inventory diary


## Step 1. Anchor the experiment in the previous registry

The previous source audit covered 127 expressions. The new requirement is a per-name inventory, including the cases for which the existing compiler cannot produce a program.

### Prompt Context

**User prompts (verbatim)** “how is common lisp coming along?”, “what do we use for coverage?”, “ok, what do you suggest next?” and “yes, go ahead. make tickets or design docs if you think you need them.”

**Assistant interpretation** The coordinator proposed “Automate Common Lisp coverage. Classify all 21,829 ANSI tests by missing capability, then implement the highest-impact features.” This workstream supplies the inventory and measurement first.

**Inferred user intent** Choose the next compiler work using evidence from the complete suite.

### What I did

Fetched current main. Created ctk-cl/inventory at 5490a1b in the existing Common Lisp worktree. Read the coverage registry, RT structures, prior SBCL comparison, compiler and repository gate instructions.

### Why

Reading file declarations alone omits generated test definitions. RT already supplies a complete name and state table.

### What worked

The verified archive is present in the shared third-party cache. The previous receipt records 21,823 pending names, four disabled and two omitted.

### What didn't work

`rg -n '^(deftest|^(deftest\s*$' /tmp/ctk-ansi-count.kr18diYe --glob '*.lsp'` reported `error: unclosed group`. Fixed-string search found 17,330 matching lines, which cannot serve as the registry denominator.

### What I learned

The registry exposes the body and expected results independently of the source text.

### What was tricky to build

The source reader and the RT loader see different syntax for generated tests. Each row needs a provenance field independent of compile success.

### What warrants a second pair of eyes

Review the literal source comparison and keep helper-dependent tests separate from pure expressions.

### What should be done in the future

Run a gated compiler inventory before deciding which expressions can be compared safely.

### Code review instructions

Read the design and compare its population against CTK-COVERAGE-001/sources/ansi-registry.json.

### Technical details

The earlier CTK-CL-003 worktree receipts remain untouched.

## Step 2. Check every registered body with the real compiler

The design landed in `1ca313c`. A gated probe verified the loader, source matcher, transient NDJSON transport and compiler pass against the pinned population.

### Prompt Context

See step 1. The inventory must account for the generated cases even when no body can be extracted verbatim.

### What I did

Read the CTK-COVERAGE-001 registry script and its output, then walked RT entries in order and matched source by chapter, name and the printed body. Used the existing compiler API on all records. Counted raw diagnostic groups before introducing broader capability labels.

### Why

The registered expression can differ from the literal text because generating macros and reader syntax have already run. A printed expression still tells us which operation the compiler would refuse.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 5490a1b --suites cl/coverage --no-supersede` passed on tree 250fc35e910a068c in 22 seconds. The registry yielded 21,829 distinct names with the expected states. The probe matched 17,015 original source expressions and submitted 4,814 printed bodies. All 146 compile successes had original text. The previous 127 names were all included.

### What didn't work

The lookup `rg -n "(deftest|signals-error)" /tmp/ctk-ansi-count.kr18diYe/ansi-aux-macros.lsp` reported `No such file or directory`. Auxiliary definitions live in auxiliary/. No gate failure at this step.

### What I learned

12,923 rejections start in token recognition. Another 2,583 report that a literal atom was required. Neither observation implies that fixing this one error makes the body runnable.

### What was tricky to build

The scanner reads candidate forms with *read-eval* disabled and leaves candidates it cannot verify on the registered-form route.

### What warrants a second pair of eyes

Review the 19 newly accepted forms against their archived source before adding them to the oracle. Inspect double counting where a macro wrapper encloses an unsupported call.

### What should be done in the future

Add the SBCL differential, per-name ledger and overlapping feature counts.

### Code review instructions

Inspect the fixed pin and metadata assertions in 01-inventory.mjs, then ctk-source and ctk-scan in 02-register.lisp.

### Technical details

The first-probe-summary.txt file holds the most frequent refusals. This is an acceptance probe with no semantic passes yet.

## Step 3. Separate helper signatures from semantic verification

The full compilation probe landed in `0216acd`. I retained that population and added two independent checks. Only reviewed source reaches execution. The helper experiment uses throwaway compilations.

### Prompt Context

See step 1. The coordinator requested readable TSV columns, classification of dialect, harness and comparison gaps, and quantitative priorities.

### What I did

Reviewed the 19 additional source expressions and preserved all 127 previously verified names. Compared SBCL observations with registered values and CTK results. Classified signatures by inspecting registered call heads. Saved the per-case table and chapter aggregates.

### Why

The same list operation can occur inside a test helper, in a generated body or behind unsupported syntax. Count these dimensions separately.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 5490a1b --suites cl/coverage --no-supersede` passed on trees a12b0ebd4ba24e52 and 2b09d2dc53d8d7fa. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- checkpoint --here --base 5490a1b --suites cl/coverage --no-supersede` passed on dda5dbd25bb3d666. Repeating 04-save.py on the last two successful job logs reproduced both files exactly. The 146 checked expressions include 138 from data and control flow, six from numbers and two from misc.

### What didn't work

The same test command first failed the helper experiment with `Error: CNM-GF-08 expects 2 arguments` in d1cd8e-j2. Classifying fixed-arity rejection keeps those names blocked. I deliberately set the SETQ.1 expectation to 42n and reran that command. ba4c39-j2 failed with `AssertionError [ERR_ASSERTION]: SETQ.1`, `actual: [ 'NIL' ]`, `expected: [ 42n ]`. Removed the fault before checkpoint.

### What I learned

299 blocked expressions compile once callable helper signatures exist. No helper semantics were tested by that experiment.

### What was tricky to build

Generated forms, escaped objects and circular structure can occur. The metadata walker records visited cells and skips quoted code. Source text only enters the evidence path after matching the RT form and chapter.

### What warrants a second pair of eyes

The approved set and SHA-256 are the execution boundary. Registration itself executes trusted upstream initialization. A future revision requires a fresh review.

### What should be done in the future

Measure quotes and cons operations in CTK-CL-005 using the same registry and a larger reviewed set.

### Code review instructions

Read 02-register.lisp before 01-inventory.mjs. Compare the per-case headings against sources/summary.json. Reproduce the negative control in a throwaway checkout.

### Technical details

Checkpoint job 625ab3-j2 produced 21,829 unique records plus the TSV header. The old ticket and shared registry were read-only inputs.

## Step 4. Publish the measured priority

Commit `f180a1d` contains the verified corpus, scripts and evidence. The report turns those observations into a scoped follow-up.

### Prompt Context

See step 1 and the request for a textbook-style project report.

### What I did

Documented the denominator, trusted registration boundary, source matching, observation protocol, negative control and comparison of overlapping families.

### Why

The candidate count is meaningful only when language, harness and comparison support are assessed independently.

### What worked

`docmgr doctor --ticket CTK-CL-004 --stale-after 30` reported all checks passed.

### What didn't work

No additional validation failures.

### What I learned

Lists occur among 7,432 blocked originals. In 372 originals no other tagged family was present. Strings follow with 348 single-family originals.

### What was tricky to build

The summary distinguishes helpers with missing signatures from groups like SIGNALS-ERROR requiring actual conditions.

### What warrants a second pair of eyes

Review name-by-name transitions when the compiler gains representation changes.

### What should be done in the future

Start CTK-CL-005. Keep earlier tables intact.

### Code review instructions

Follow the report replay commands from the recorded commit. Inspect the named TSV and summary JSON.

### Technical details

The coordinator publishes the technical report to the vault and owns integration.

## Step 5. Close the ticket against the merged inventory and distributed receipts

PR #112 merged at 5b1d2ad. The final receipts landed in #113 at 1f9552a. All tasks were checked before integration, but the ticket status was still active.

### Prompt Context

“merge all PRs as they go and you think is reasonable”

### What I did

Checked the merged name-by-name ledger, the edition of the report in go-go-parc and the final app results. Updated the ticket status and links.

### Why

Preserve the original baseline as well as the expanded result.

### What worked

The baseline contains 146 verified bodies and 21,683 refusals. The pinned registry has 21,829 names.

### What didn't work

The status field still read active after the last checked task. Closed it with docmgr. No tests failed in r5659 or r5668.

### What I learned

The extra three workspace fixtures exercise gaps in upstream syntax observations and do not contribute to the ANSI total.

### What was tricky to build

CTK-CL-004 and CTK-CL-005 describe successive revisions. Never sum their verified counts.

### What warrants a second pair of eyes

A macro-generated acceptance without original source evidence remains separate.

### What should be done in the future

Future work can use the per-operation HyperSpec index to choose the next language feature.

### Code review instructions

Read CTK-COVERAGE-001/sources/cl-reference.md and cl-r5668.txt. The 88-case run r5659 is preserved in CTK-CL-005.

### Technical details

The go-go-parc reports were published in 2f708b4 and fcece53 with final checkpoint details in 94c137f. The final x64 and AArch64 checkpoint reported 91 passing tests per mode on each host, with 17 of 17 scheduled items passing.
