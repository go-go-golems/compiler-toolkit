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

## Step 2. Compile scalar characters, strings and indexed mutation

The design landed at `028a511`. I implemented the representation in the source compiler and exercised it with the unchanged gate first. A second probe connected the new observation types to the pinned oracle.

### Prompt Context

See step 1. The request specifies strings and characters with real compiled execution.

### What I did

Replaced the per-line lexer with a position-aware scanner for characters, strings, escapes, comments and source lines. Added immediate characters and aligned strings to atoms.ts. Shared the per-run allocation frontier between pairs and variable-size strings. Introduced text-forms.ts for source argument ordering and text.ts for Mid emission. Added the text.lisp native example and reader, mutation, comparison, page growth, shared-result and nonlocal exit tests.

### Why

String length must count code points. Mutating fresh strings must preserve identity. Distinctness comparisons need all pairs of arguments, and string ordering predicates report indices. The native test projects outcomes into integer and symbol results to keep the existing native host interface.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 30aa102 --suites cl/coverage,test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed on 32c64695f537c799 with 91 tests in both modes and the previous inventory. The first compiler probe found 186 new original bodies. The same command passed after source review at 8078644f6e671086. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 30aa102 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` then passed on 7c7c483eb167132e with 111 tests per mode plus type checking.

### What didn't work

The first editing snippet interpolated the generated source location prematurely and reported `ReferenceError: file is not defined` before executing. Replaced that fragment with ordinary string concatenation. The initial acceptance probe identified COPY-SEQ.1 and SUBSEQ-LIST.1 through .3 as potential false positives because only string handling existed. Added actual list support before invoking the oracle. No gate rejection occurred during this step.

### What I learned

The direct scanner retains literal punctuation, whitespace, embedded NUL and non-BMP code points. The existing program ABI can carry these values through lists and multiple values without changes to shared compiler packages.

### What was tricky to build

The EQUAL and EQUALP library routines now compare string contents, while TREE-EQUAL continues to use EQL at a leaf. CHAR and SCHAR places evaluate their string and index exactly once before the stored value.

### What warrants a second pair of eyes

Inspect mask 15 for cons tests, the lower bound on mutable addresses and the absolute index returned on proper-prefix string comparisons. Check repeated allocation when the previous run has already grown memory.

### What should be done in the future

Strengthen the typed operation surface, retain the measured oracle results and run the full linked checkpoint and the narrowed unlinked dual-host checkpoint.

### Code review instructions

Start at examples/text.lisp, then read text-forms.ts, text.ts, atoms.ts and the string tests. Inspect the comparison with SBCL separately from compiler changes.

### Technical details

One tagged length slot followed by one word per character is rounded to a multiple of 16 bytes. A test with 8,192 character slots plus its header guarantees the object crosses a 64 KiB page boundary.
