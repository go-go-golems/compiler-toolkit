---
Title: Strings and characters diary
Ticket: CTK-CL-006
Status: active
Topics:
    - testing
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile text values and quantify the change against reviewed ANSI sources."
LastUpdated: 2026-12-13T23:12:04.591435291-05:00
WhatFor: "Extend the source compiler with strings and characters."
WhenToUse: "Reviewing CTK-CL-006."
---

# Strings and characters diary

## Step 1. Select the executable text subset

Started from 30aa102 in /tmp/ctk-strings on ctk-cl/strings. The preceding measured Common Lisp step found 232 verified original expressions, another 17 helper-assisted matches, and one accepted printed expression.

### Prompt Context

User, verbatim

> also In parallel, continue Common Lisp with strings and characters, and Scheme with runtime and garbage collection work. Keep JVM lower priority.

I own the Common Lisp portion. The coordinator publishes the report and integrates the branch.

### What I did

Created CTK-CL-006 with docmgr. Read the playbook, current Common Lisp reader, literal image, allocator and resolved routines. Checked the existing Scheme operations and the actual registered source for case, comparison, indexing and order-of-evaluation tests. Linked the existing archive and inventory gate scripts.

### Why

Character comparison ordering and string indexing have many direct examples. Case transforms and string construction test writable output memory.

### What worked

`git worktree add -b ctk-cl/strings /tmp/ctk-strings 30aa102` succeeded. `npm install --no-audit --no-fund` in tmux installed 32 packages with exit 0. Neither shared gate scripts nor the old ledgers changed.

### What didn't work

After launching the install, a stale `tmux has-session -t ctk-cl5-install` check reported `can’t find session: ctk-cl5-install`. The new session used ctk-cl6-install. Corrected that check and confirmed the install receipt. npm warned of an uncovered esbuild install script, which is unrelated to this frontend.

### What I learned

The existing 16-byte alignment leaves several distinguishable tags. A string may need more than one page, so fixed-cell growth is insufficient.

### What was tricky to build

Character syntax may refer to a quote character, a semicolon, a parenthesis or whitespace. Reading the prefix first protects these cases.

### What warrants a second pair of eyes

Review the distinction between ordinary EQUAL and TREE-EQUAL tests as well as ordering results at a nonzero offset.

### What should be done in the future

Implement the representations and compile supported operations. Probe the inventory first, then authorize only the reviewed expressions.

### Code review instructions

Read CTK-CL-005/sources/inventory.tsv and the new design. Confirm the dynamic gate links in this isolated worktree.

### Technical details

The coverage ticket now also links its Test262 suite. All working requests name only the CL suites. Commands run through gated in tmux.
