---
Title: Vault report on threaded interpreters
Ticket: CTK-GOTO-001
Status: review
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-23T20:20:37.372198257-05:00
WhatFor: ""
WhenToUse: ""
---

# Vault report on threaded interpreters

## Step 1. Reconstruct the branch experiment

**User prompt (verbatim)**

> write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).    about the branch / work itself (not your bugfixing). We forgot

The report follows CTK-GOTO-001 at af9b90e. The operation definitions come from the stacked base. The post traces the Audio loop, explains the Mid join, then separates native code, Wasm and specialization evidence.

### Sources and decisions

I checked the original guides against the generator, table analysis, emission and timing scripts. A Node arithmetic probe gave 116 through 459. Python YAML read the project date as 2026-12-23. The script prepares code before the measured run, so the post derives a break-even condition without assuming a measured decoder cost.

### What needed care

The earlier shell probe `cat AGENTS.md` in go-go-parc gave `cat: AGENTS.md: No such file or directory`. I used existing project reports and the vault skill. The local vault was eleven commits behind origin/main and fast-forwarded cleanly to 3d11bdc. Preserve the two unrelated untracked Research paths.

### Review

Check the worked branch displacements, units for each benchmark and revision-pinned links. The reported experiments are historical. No compiler performance suite was rerun.

## Step 2. Publish the report

The full report in the vault matches the ticket body. Validation covered YAML, 29 pinned file links against the Git tree, 15 Markdown table widths, four Mermaid blocks and the staged whitespace check. No visual rendering check was performed.

The sole path in vault commit 6ab8d2e6a2efd6ac4a6580eb1f4ddaf62a4c7f15 is Projects/2026/12/23/PROJECT REPORT - CTK-GOTO-001 - From operation meanings to threaded interpreters in compiler-toolkit.md. After the push, `git ls-remote origin refs/heads/main` returned the same hash. The compiler repository retains these local working documents.
