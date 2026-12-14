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
