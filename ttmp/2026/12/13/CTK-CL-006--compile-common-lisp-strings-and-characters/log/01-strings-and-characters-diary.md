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

## Step 3. Check all 186 newly accepted original forms

After the compiler commit `de31ec4`, I constrained the resolved operation names, updated the application documentation and saved the complete registry results. The compiler checks still use a separate allowlist for execution.

### Prompt Context

See step 1. Retain earlier cases and measure against original bodies and SBCL.

### What I did

I reviewed accepted source spans in the pinned files, grouping comparison cases with identical evaluation-order shapes. Checked character and string literal syntax, arithmetic cases with strings, per-slot mutation of newly created strings, comparison keyword order, multiple values and helper calls. Added the names to 06-reviewed-text.txt. Added character and string observations to the SBCL and JavaScript sides of the comparison. Joined the inventory by name against CTK-CL-005.

### Why

The old wire encoding used one token per observed value. Strings can contain spaces, control characters and literal delimiters. Encoding characters as #C followed by the decimal code and strings as #S with dot-separated codes keeps atom, character and string observations distinct.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 30aa102 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed c100739e0ce309a6 after constraining the text operation type. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- checkpoint --here --base 30aa102 --suites cl/coverage,test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed cdd0842a8ba95731, 111 tests in each checks mode, type checking and cl/coverage. The log contains 435 HEADS records. `python3 ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/04-save.py /home/manuel/.cache/ctk-gate/gated/local-jobs/8bf3f7-j4/log ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources` and `python3 ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/scripts/01-text-delta.py` produced the ledger and the name-based comparison.

### What didn't work

No gate failures at this step. CLASS-ACCESSORS-HAVE-GENERIC-SETF-FUNCTIONS remains a compiled printed-body gap without literal source evidence.

### What I learned

All 232 previous direct observations and 17 helper-assisted observations remained. Added 176 direct checks and ten specialized-helper observations. There are now 21,393 rejected bodies out of 21,829 registrations. Of the 348 earlier text-only candidates, 136 verified originals and 212 blocked bodies remain.

### What was tricky to build

The 186 new names include candidates outside the strings and characters chapters. In particular, four sequence cases exercise list behavior through shared sequence operations.

### What warrants a second pair of eyes

The new strict assertions on the two status totals should evolve only alongside additional reviewed expressions. Inspect the per-name transitions before altering them.

### What should be done in the future

Update the HyperSpec reference map requested by the coordinator, submit the dual-host checkpoint and write the project report.

### Code review instructions

Inspect scripts/06-reviewed-text.txt with the original pinned suite and the first-blocker changes in sources/transitions.json. The original observations and helper-assisted observations remain separate columns in the reference map.

### Technical details

`npm run -s gate -- unlink` removed the 74-inventory, 76-ansi and 76-test262 links. `npm run -s gate -- plan checkpoint --base 30aa102` reached workspace tests on x64 and arm64 plus x64 type checking.

## Step 4. Regenerate the operation-to-reference map

The ANSI inventory and observation changes landed at `de53c18`. I also completed the reference update explicitly requested by the coordinator.

### Prompt Context

Coordinator, verbatim

> Please also update CTK-COVERAGE-001/scripts/cl-reference.py and regenerate cl-reference.md with your HEADS log on your existing branch, include new text forms and update old prose accurately. Pass primary's /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec as the second argument. Include in your diary. I'll review then publish.

### What I did

Updated the older script’s ledger path and extracted public text spellings from the unary list, explicit dispatches and character and string relation suffixes. Generated the reference using the completed local-checkpoint log and the existing primary HyperSpec directory.

### Why

The resolver now delegates text argument handling to text-forms.ts. Looking only for switch cases in resolve.ts would miss all those operations.

### What worked

`python3 ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/cl-reference.py /home/manuel/.cache/ctk-gate/gated/local-jobs/8bf3f7-j4/log /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/13/CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/specs/HyperSpec` reported 149 forms and 435 observations. The generator checked every symbol reference and the name-to-status mapping. Repeated generation after the prose adjustment reproduced the same counts.

### What didn't work

No missing page or mismatched observation was reported. The old script targeted the previous ledger, corrected before regeneration.

### What I learned

117 distinct public spellings occur at the head of a registered form in at least one matched expression. The remaining 32 have no matching head in these bodies. Local fixtures include SYMBOL-NAME as well as the list fixtures from the earlier work.

### What was tricky to build

One operator table specifies suffixes for two distinct comparison families. The source resolver also uses internal names such as SET-CHAR that must stay out of the public index.

### What warrants a second pair of eyes

Review the new CHAR/= and STRING/= entries against the local HyperSpec and inspect the separate helper-assisted column.

### What should be done in the future

Keep the generator updated with new source dispatch modules. Public source operations should always map to a real local reference page.

### Code review instructions

Read the diff in CTK-COVERAGE-001/scripts/cl-reference.py and check the generated sources/cl-reference.md. The only changes outside the compiler, its inventory driver and CTK-CL-006 are these two requested files.

### Technical details

The reference generator uses the existing HEADS lines from the same gated comparison job. There is no independent corpus execution.

## Step 5. Record the dual-host request and technical report

The reference index landed in `d4cab03`. I completed the ticket documentation, retained the submission record and prepared the branch for coordinator review.

### Prompt Context

The coordinator requested a final narrowed detached submission, no direct publishing, and a detailed textbook-style technical report.

### What I did

Wrote the report around the native example, tag allocation, fixed-width scalar slots, comparison control flow and measured transitions. Linked all saved files from the ticket index.

### Why

The implementation and complete ledger support independent review of one example, one compiler path or one ANSI name.

### What worked

`npm run -s gate -- checkpoint --base 30aa102 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede --detach` submitted r5744 on tree 0b31b815a4d53952 with 21 items across x86-64 and AArch64. `docmgr doctor --ticket CTK-CL-006 --stale-after 30` reported all checks passed. `git diff --check` passed.

### What didn't work

No additional validation failures. The detached receipt confirms submission only.

### What I learned

The chapter breakdown attributes 95 new direct observations to strings, 63 to characters, 14 to sequences and four to other chapters. Growth extends beyond the chapters that name the feature.

### What was tricky to build

The report distinguishes literal Unicode handling from ASCII classification and separates reference-index counts from semantic coverage.

### What warrants a second pair of eyes

Review the named 435 observations against the regenerated index and the bounds on each supported source domain. Confirm the final remote verdict independently.

### What should be done in the future

The coordinator can query `npm run -s gate -- wait r5744` from tmux. A useful next analysis is to classify the 198 still-unclassified calls among the remaining earlier text-only cases.

### Code review instructions

Read the report and then compare the local gate receipt and the remote submission. Publish the report from the ticket reference directory after review.

### Technical details

No push, PR, vault publication or changes to shared compiler or gate infrastructure. The branch base is 30aa102. Commits through this step are 028a511, de31ec4, de53c18 and d4cab03.
