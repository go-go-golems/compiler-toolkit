---
Title: Common Lisp source diary
Ticket: CTK-CL-003
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Lower Common Lisp source and lexical binding through the multiple-value ABI."
LastUpdated: 2026-12-13T18:45:15.3946549-05:00
WhatFor: "Replace manual case translations with executable input and comparable observations."
WhenToUse: "Extending the Common Lisp syntax or reproducing the SBCL comparison."
---

# Common Lisp source diary


## Step 1. Choose a source-level milestone

The existing Common Lisp compiler implements the multiple-value ABI. Its 24 translated ANSI cases start after reading and expansion, so they cannot exercise lexical binding or syntax. This task adds actual source input while keeping the existing Mid builder and transfer protocol.

### Prompt Context

**User prompt (verbatim)** “start scheme + lisp in parallel, might as well. in fact scheme would be cool to be serious about it, i would like to compile SICP with this”

**Assistant interpretation** The Common Lisp work runs independently while Scheme pursues SICP. The user also requested “commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill). backfill diary if necessary. always diary”.

**Inferred user intent** Make the compilers useful with real language examples and honest test counts.

### What I did

Read the earlier Common Lisp design, app, local HyperSpec entries and the pinned ANSI files. Created CTK-CL-003 and the design. Probed `node --version`, `npm --version` and `tmux -V`, which reported v24.18.0, 11.16.0 and 3.4. `npm install --no-audit --no-fund` added 32 packages in the new checkout.

### Why

The existing ABI handles dynamic cleanup. Adding lexical variable locations and primary-value consumption makes the source language usable without a second evaluator.

### What worked

`docmgr status --summary-only` identified the worktree-relative ticket root. The previous pinned ANSI files are present in the gate data cache.

### What didn't work

`cat /tmp/ctk-ansi-count.kr18diYe/data-and-control-flow/setq.lsp` reported `No such file or directory`. This suite includes PSETQ in the control chapter. The cached HyperSpec was in the primary checkout, because the restored archive is ignored.

### What I learned

The Scheme reader carries hygienic keys and adopts a different syntax for symbol case, keywords and dispatch. We considered sharing it. I will keep a small source reader here because its handling of these inputs differs.

### What was tricky to build

The previous negative sentinel convention would collide with source integers. Reserve one tag bit for symbols and retain full machine words in the ABI.

### What warrants a second pair of eyes

Review the primary-value rule on zero returns, and the lexical versus dynamic name spaces.

### What should be done in the future

Implement source compilation and direct ANSI comparisons.

### Code review instructions

Read the design beside apps/common-lisp/src/lower.ts and the ABI fixture in test/transfer.ts.

### Technical details

Base f5dfe78 on ctk-cl/core. The compiler uses a single 64 KiB shadow page and i64 payloads. No test verdict yet.

## Step 2. Compile source expressions and consume multiple values

Design and initial task breakdown landed in `ac4bf9a`. Source programs now enter the existing resolved compiler after ordinary reading, atom encoding and normalization. An intentional missing-value fault demonstrates the difference between integer zero and NIL.

### Prompt Context

See step 1. The requested Common Lisp track needs verifiable programs in parallel with Scheme.

### What I did

Implemented `read.ts`, `atoms.ts` and `resolve.ts`. Extended the static result layout and lowerer with one producer-binding form, parameter mutation, lexical frame cells and special restoration. Wrote the recursive cleanup example and 26 additional offline tests.

### Why

Every operand may have effects or transfer. The primary helper snapshots the first result word for later use while the complete producer area remains valid on a transfer. A separate evaluator would not exercise this contract.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed all seven gate items on b6448762224fe288 with 62 tests in each mode and the type check. This includes a recursive Mid and WebAssembly example with a pending transfer, assignment and a short result sequence.

### What didn't work

The first local run of that command reported `<input>:1:61: unsupported token 1+` and `<input>:8:21: unsupported token 1-`. Added these operators to the reader. A separate run with `scalar(0)` replacing `scalar(missing)` caused four behavioral failures per mode. The first, `(values (values 4 5) (values) (values -9))`, produced 0n in place of NIL. TypeScript also reported `TS6133: 'missing' is declared but its value is never read.` The fault was reverted. `npm run -s gate -- test --base f5dfe78 --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` started a preliminary fault run r5527. With six cases still queued and the fault already reproduced locally I ran `npm run -s gate -- cancel r5527`.

### What I learned

The earlier use of immutable parameter values was insufficient for SETQ. The existing caller argument array already provides separate mutable cells.

### What was tricky to build

LET must evaluate every initializer in the outer scope and only then install all bindings. LET* uses one binding producer per initializer. A missing lane outside the static result area requires no load.

### What warrants a second pair of eyes

Review ordinary and transferred producer completions, shadowed cells and the separation between block and catch tags.

### What should be done in the future

Add native coverage and retain the raw ANSI evidence. The workspace check alone does not establish the broader coverage.

### Code review instructions

Review source.test.ts and examples/bindings.lisp alongside the bind arm in lower.ts. See sources/source.txt, source-ok.txt and fault-local.txt.

### Technical details

`npm run -s gate -- plan checkpoint --base f5dfe78` first reported `error: unable to create temporary file: Read-only file system` from git in the sandbox. Rerunning with shared Git metadata access showed only the workspace and its type check.

## Step 3. Check original ANSI source and native execution

`git rebase origin/main` moved the design and implementation commits from `ac4bf9a` and `bd7e59d` to `39b3f84` and `556493f` on `1a6f87b`. The merged native Elixir work made the shared web executor available to both Common Lisp tests. The coverage ticket supplied a verified archive and fetch command.

### Prompt Context

See step 1. Also respond to the earlier question “why did you select such narrow selections?” by reporting both the overlap and the actual population inspected.

### What I did

Linked the coverage ticket and our gate. Read original selected expression text, including the helper for catch.11, and compared the Mid result to SBCL after it independently verified the upstream expected values. Enabled the recursive source fixture on the native spec host. Regenerated the gate plan fixtures with `npm run -s -w tools/gate plans:update` and unlinked both ticket configs.

### Why

The previous ABI path could exercise cleanup but hid symbol identity and lexical scope. A source expression can test those properties without re-encoding each case as TypeScript.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base f5dfe78 --suites cl/source --no-supersede` passed 127 expressions from 265 top-level DEFTEST forms in 20 files, including all prior 24 names. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 1a6f87b --suites cl/source,test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` passed all eight items on eff3801e9a4ddff7 after rebase, with 62 tests per mode, type checking and the source audit. See sources/ansi-output.txt and final-local.txt.

### What didn't work

The first two iterations of `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base f5dfe78 --suites cl/source --no-supersede` failed. SBCL reported `READ error during LOAD: end of file` on 02-source.lisp. Added the missing closing parenthesis. The next driver reported `AssertionError [ERR_ASSERTION]: is` when parsing the SBCL greeting as a result. Added --noinform to the invocation. Neither problem implicated compilation.

### What I learned

All 24 translated names reappear in the 127 source cases. The count increases by 103 unique cases. 138 forms in these files remain outside the selection.

### What was tricky to build

The ctk-run synchronous instance supports numeric i32 and f64 transport. For the native test the existing compileNative, buildHost and batched invocation preserve all i64 bits. This duplicates the earlier ticket’s line construction only inside the test. No new execution API is needed.

### What warrants a second pair of eyes

Review the source-selection allowlist and extraction on the pinned revision. Recheck that the native result vector includes final special cells.

### What should be done in the future

Await the distributed two-host checks. Expand beyond atom results with proper cons allocation in a separate ticket.

### Code review instructions

Read scripts/01-ansi.mjs and scripts/02-source.lisp together, then compare source.test.ts to examples/bindings.lisp. The README lists the exact syntax inventory.

### Technical details

`npm run -s gate -- test --base 1a6f87b --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` started r5533 on 1e28d339bb234730. This is a feature ticket, so the gate durations measure test cost only. The x64 local final run finished in six seconds.

## Step 4. Publish the report and submit the cross-host checkpoint

The source audit and native regression landed in `c4b7ee2`. The technical report accompanies the branch for the coordinator to publish in the vault. The local checks pass. Remote results are pending.

### Prompt Context

See step 1 and the standing request for a technical project report at the end of each ticket.

### What I did

Wrote the report in reference/, inspected its examples against the tests and the outcome table against the logs. Submitted `npm run -s gate -- checkpoint --base 1a6f87b --suites test/apps/common-lisp,typecheck/apps/common-lisp --no-supersede` through tmux. Linked the source audit and project report from the ticket index.

### Why

The compiler changes live entirely in apps/common-lisp. The plan includes unrelated workspaces because the architecture requirement and count changed in the shared suite table. The coordinator requested the two Common Lisp suites on their configured hosts.

### What worked

`docmgr doctor --ticket CTK-CL-003 --stale-after 30` reported all checks passed. The scheduler accepted r5541 on tree cc37b5f441bc49cb.

### What didn't work

No new compiler failures observed. The remote request has three queued jobs and no completed items at its first progress line.

### What I learned

The selected ANSI bodies cover 103 additional names, because every earlier translated name appears in the source selection.

### What was tricky to build

The distributed gate output files remain open while the tests run. Keep those live logs out of the commit until their final exit lines are available.

### What warrants a second pair of eyes

The local native host is x64. Confirm the AArch64 execution from the distributed verdict before claiming either host pair complete.

### What should be done in the future

Review r5541, attach the completed log and check task l36f if the final verdict passes.

### Code review instructions

Compare the opening example of reference/01-compiling-common-lisp-source-and-preserving-multiple-values.md with the primary helper in resolve.ts, then follow the four-value result in lower.ts.

### Technical details

The distributed test uses tmux session ctk-cl3-native for r5533. The final checkpoint is ctk-cl3-checkpoint for r5541. The coordinator owns PR publication and the vault push.

## Step 5. Verify the final native checkpoint

The implementation at c4b7ee2 landed in #105. This closes the handoff left by step 4.

### Prompt Context

“how is common lisp coming along?” and “what do we use for coverage?”

### What I did

Attached the completed r5541 receipt and compared the original-source comparison record to the published coverage description.

### Why

Source comparisons and compiler regression tests answer different questions. Counting the earlier translations again would inflate coverage.

### What worked

Checkpoint r5541 passed all 13 items. x64 and arm64 each passed 62 tests with checks off and on. The source job recorded 127 matches including the 24 earlier translations.

### What didn't work

No new discrepancy. The ANSI input is an explicit selection from 265 top-level forms read in the selected files.

### What I learned

The larger registry contains 21,829 names. The selection represents about 0.58% of registered names.

### What was tricky to build

Registering generated tests and reading literal deftest forms produce different counts.

### What warrants a second pair of eyes

Review the remaining unattempted names before claiming any percentage of language features.

### What should be done in the future

Track full-registry classification under CTK-COVERAGE-001.

### Code review instructions

Compare sources/checkpoint.txt and sources/ansi-output.txt to scripts/01-ansi.mjs. The project report was pushed to go-go-parc at 17d17d2.

### Technical details

`git diff --stat c4b7ee2..origin/main -- apps/common-lisp` was empty. Checkpoint tree cc37b5f441bc49cb includes the submitted changes.
