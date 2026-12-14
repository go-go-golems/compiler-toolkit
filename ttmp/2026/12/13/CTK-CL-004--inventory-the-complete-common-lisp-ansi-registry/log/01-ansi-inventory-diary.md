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
