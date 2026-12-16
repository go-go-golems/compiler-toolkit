---
Title: Implementation diary
Ticket: CTK-CL-023
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Joint qualification of compilation, execution, bounded storage, transport and deployment
LastUpdated: 2026-12-16T04:49:10.447375163-05:00
WhatFor: Establish the evidence for the combined Common Lisp application
WhenToUse: Before changing activation, recovery or compiler behavior and before making release claims
---

# Implementation diary


## Step 1 — Freeze the reference and define the combined deployment study

The component studies converge at the same public session. I created a separate branch for the combined product, before merging any of them.

I used the CL-018 branch at `1e9ec88` as the starting point. The native x64 RT request was still in progress. I kept each completed registry result separate from this new study.

### Prompt Context

**User request (verbatim)**

ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).

Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.

Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.

 Commit and push the bsidian vault when done (go-go-parc vault).

**Continuation (verbatim)**

continue

### What I did

- Compared the product paths with `d088918` and reviewed the six heads against their common ancestor `8df03f6`.
- Traced the public compilation, image and receiver APIs, the ownership lifecycle and the arithmetic lowerer. Wrote a design covering a real interaction between those subsystems.
- Checked the ticket with docmgr and uploaded the guide before integration.

### Why

The earlier compiler can remain an independent comparison even while the new worktree combines activation, recovery and compilation changes.

### What worked

Git found no product differences between the specified CL-018 commits. Docmgr reported all checks passed. The reMarkable listing confirmed `CTK-CL-023 Qualifying the integrated Common Lisp compiler and runtime` under `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp`.

### What didn't work

The inspection `rg -n 'Space 123|#\\\\Space|right-margin' apps/common-lisp/test/*pretty*` in the CL-020 tree reported `zsh:1: no matches found: apps/common-lisp/test/*pretty*`. Searching the actual `*test.ts` files identified `readability.test.ts`. The Git ancestor command used the plain `git merge-base HEAD "$c"` fallback because this Git does not support the attempted `--short` switch on that command.

### What I learned

The earlier scalar experiment's aggregate performance depends heavily on whether an inner call crosses the machine interface. The release comparison must retain the helper workload.

### What was tricky to build

A held closure has an identity even after its source name is reassigned. Testing the named entry alone could miss incorrect replacement of a saved function.

### What warrants a second pair of eyes

Check the matching of enabled CTK and SBCL names, and the receiver-side capacity calculation in the proposed study.

### What should be done in the future

Merge the product paths, verify the public client in Gate and submit the long controls as soon as the intended runtime is settled.

### Code review instructions

Read the guide through section 5, then inspect CL-019’s bounded drive, RET6’s frame choice and CL-022’s private exit. Check the matrix method against the packed CL-018 observations.

### Technical details

```sh
git worktree add -b ctk-cl/023-integrated /tmp/ctk-cl-023-integrated 1e9ec88
cd /tmp/ctk-cl-023-integrated
npm ci --offline --no-fund --no-audit
docmgr ticket create --ticket CTK-CL-023 --title "Qualify the combined Common Lisp compiler and runtime" --topics frontend,testing && docmgr doc add --ticket CTK-CL-023 --doc-type design-doc --title "Validating deployment and language behavior after compiler and runtime integration" && docmgr doc add --ticket CTK-CL-023 --doc-type log --title "Implementation diary"
docmgr task add --ticket CTK-CL-023 --text "Reconstruct independent baselines, document the supported domain and deliver the full guide before combining work" && docmgr task add --ticket CTK-CL-023 --text "Integrate compiler, runtime and Gate changes in a separate worktree and identify the exact product tree" && docmgr task add --ticket CTK-CL-023 --text "Exercise measured cross-feature interactions with the same program from source, compiled file and restored image" && docmgr task add --ticket CTK-CL-023 --text "Run the inherited regression sets and checkpoint, then reconcile all four ordered registries by test name" && docmgr task add --ticket CTK-CL-023 --text "Verify real ASDF systems, stream and host applications, recovery under churn and distribution checks on both hosts" && docmgr task add --ticket CTK-CL-023 --text "Measure compilation and program cost on the integrated compiler against the frozen comparisons" && docmgr task add --ticket CTK-CL-023 --text "Publish the qualified scope, limitations, reproduction procedure and deep technical review"
git diff --exit-code d088918 HEAD -- apps packages tools .gate.d package.json package-lock.json
docmgr task check --ticket CTK-CL-023 --id gr93 && docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/design-doc/01-validating-deployment-and-language-behavior-after-compiler-and-runtime-integration.md --file-note "apps/common-lisp/src/world/session.ts:Load and restore a receiving session" --file-note "apps/common-lisp/src/world/machine.ts:Coordinate activation and recovery" --file-note "apps/common-lisp/src/world/native.ts:Observe native graph selection and execution" --file-note "ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-matrix.py:Regenerate and compare ordered results" --file-note "ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh:Exercise installed applications and the upstream test operation" --file-note "ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh:Select the inherited studies" && docmgr doctor --ticket CTK-CL-023
remarquee upload bundle /tmp/ctk-cl-023-integrated/ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/design-doc/01-validating-deployment-and-language-behavior-after-compiler-and-runtime-integration.md --name "CTK-CL-023 Qualifying the integrated Common Lisp compiler and runtime" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep 023
```

## Step 2 — Integrate the product and exercise a complete restored client

The product state is `68463ac`. No files under `packages/` changed from the CL-018 control. The integrated session now uses both entry-time executable selection and bounded storage recovery. A directly invoked client can measure them through public counters.

I added the original eager rebuild as a separate experiment after receiving the final CL-017 counts. I revised the guide and verified its new reMarkable upload before adding the preload selection.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Merged RET7 at `5c3573c`, RET6 at `5068534`, CL-020 at `39c26fc`, CL-021 at `8739239`, CL-022 at `bea785b` and CL-019 at `1a527b2`. Imported the finished CL-017 control in `08c9af2`, then the selected CL-019 implementation in `68463ac`.
- Inspected the auto-merged activation, condition, session and control-flow paths. Recorded the [product identifiers](../sources/00-product.txt).
- Implemented the [raster program](../scripts/01-raster.lisp), [driver](../scripts/01-deployment.mjs) and [Gate declaration](../gate/50-deployment.ts). Reused the existing system driver for a preload study.

### Why

The reported CL-017 memory failure was triggered by first explicitly installing the test system and then requesting TEST-OP. Its replacement run proved both the reload and the full tests separately. Retain the shorter direct comparison and repeat the original combined path.

### What worked

Local request `r1` passed two items on `056e472ec809a20b`. [The deployment log](../sources/01-local.txt) shows the complete sequence in both checks modes. The restored client observed two recoveries before the named entry was redefined. An old function held by Lisp still entered its own program and recovered after the edit. The original 8,192-word capacity sufficed and included the 44-word allowance. The restored deferred run linked six units and the eager run linked 38.

### What didn't work

Before importing the finished reference I looked up `ls ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test*` in the new tree and zsh reported `no matches found: ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/25-test*`. Merging the completed CL-017 receipts supplied that reference. After the local run `ls .gate.d/*local*` reported `zsh:1: no matches found: .gate.d/*local*` because Gate had removed its local link.

### What I learned

A materialized call path and a source-evaluation path had the same answer, recovery and kernel counters. The number of activated units differed. The session receiving the image chose its own deployment.

### What was tricky to build

The final addition must overflow the immediate range after several successful iterations. A width of floor(maximum/3) and four rows gives a largest product of three widths but a last sum of six widths. A second ordinary input checks that the miss did not corrupt later entries.

### What warrants a second pair of eyes

Review the exact point when the result packet is cleared, the condition is released and the previous executable remains attached to its older frame.

### What should be done in the future

Submit the ordered language, full system, initial installation, historical and focused studies on the isolated product.

### Code review instructions

Inspect the small client and its returned value packets before the counters. Compare each kernel hit or miss against the native observation callback. Verify the preloaded ASDF study still uses the original upstream acceptance conditions.

### Technical details

```sh
git merge --no-ff --no-stat 6f3cbc9 -m "Merge RET7 explicit study inputs for combined Common Lisp qualification"
git merge --no-ff --no-stat 76e003c -m "Merge RET6 activation policy for combined Common Lisp qualification"
git merge --no-ff --no-stat 748a3fa -m "Merge CL-020 readable file values for combined Common Lisp qualification"
git merge --no-ff --no-stat 9327936 -m "Merge CL-021 live compilation conditions for combined Common Lisp qualification"
git merge --no-ff --no-stat 8599848 -m "Merge CL-022 guarded loops for combined Common Lisp qualification"
git merge --no-ff --no-stat a75b075 -m "Merge CL-019 storage recovery and registration controls for combined Common Lisp qualification"
git merge --no-ff --no-stat 835cf24 -m "Merge CL-017 original system-operation results for combined Common Lisp qualification"
git merge --no-ff --no-stat 6d2adb3 -m "Merge CL-019 consolidated root lifetime for combined Common Lisp qualification"
remarquee upload bundle /tmp/ctk-cl-023-integrated/ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/design-doc/01-validating-deployment-and-language-behavior-after-compiler-and-runtime-integration.md --name "CTK-CL-023 Integrated qualification including the original eager system rebuild" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/gate/50-deployment.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1e9ec88 --no-supersede --also cl/deployment,typecheck/apps/common-lisp --suites cl/deployment,typecheck/apps/common-lisp; npm run -s gate -- unlink 50-deployment.local.ts
git ls-tree 68463ac apps/common-lisp/src apps/common-lisp/test packages tools/gate .gate.d package.json package-lock.json >ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/sources/00-product.txt && git diff --check 1e9ec88 68463ac -- apps packages tools .gate.d && docmgr task check --ticket CTK-CL-023 --id sl6f
```

## Step 3 — Check the registry comparison and revise the bounded storage expectation

Implementation `a35fe4f` started the long application runs. I imported the frozen ordered runs from `ddce3ec` into `8c97b7b` and exercised the comparison against deliberate changes. The compiler sources remain at `68463ac`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Started r9935 (six upstream operations), r9928 (four full registries), r9998 (historical feature suites), r9948 (deployment applications), r9942 (combined checkpoint), r10134 (individual and combined controls) and the Flexi Streams rerun in isolated Gate configurations. Only ticket evidence and Gate links differ across the product trees.
- Wrote [the comparison](../scripts/02-compare.py) using the existing receipt reader and [a mutation test](../scripts/02-negative.py). It checks each registration in order, test results and diagnostics. Invocation totals may change.
- Replaced the previous assertion of no Lisp condition on vector exhaustion in the CL-018 recovery study. The CL-019 experiment made this particular vector allocation visible as a storage condition. Its original witness still lives in CL-019 and the previous qualification in `ddce3ec`.
- Captured the local [comparison](../sources/02-join.txt) and [debugger and recovery](../sources/02-recovery.txt) results.

### Why

Totals do not detect a lost pass if a different test begins passing. The same issue applies to a fixed number of cleanup actions when a refusal fails to reach Lisp or reaches it twice.

### What worked

Local r1 on tree `a8ea44e7ce2c2e26` passed both items. The oracle rejected changed generator state and a reordered set of names, detected exchanged outcomes with unchanged totals and detected an edited failure report. An extra native invocation did not affect the answer. VM and native completed both modes of the recovery exercise. Across 43 refusal cycles the code delivered 43 conditions, ran the following small operations and retained 87 stores. A subsequent caught preflight made 44 signals without another debugger stop.

### What didn't work

No failed commands in this step.

### What I learned

A debugger stop is a useful place to force collection. The pressure frame with its source and the observed condition must remain meaningful until the debugger returns. The cycle compares heap usage again after recovery.

### What was tricky to build

I retained the original profiles and candidate in separate temporary directories so a partial download cannot overwrite any reference file. Partial comparisons say that a final verdict is withheld.

### What warrants a second pair of eyes

Confirm that every observed difference in detailed results is reviewed by name, even when all four candidate counts agree.

### What should be done in the future

Replay the churn and fault studies on hardware. Collect and reconcile the packed records and every upstream completion marker.

### Code review instructions

Inspect the assertions in `scripts/02-compare.py` and `scripts/02-negative.py`. Then compare the updated `92-recovery.mjs` assertions with `02-recovery.txt` and the old qualification.

### Technical details

```sh
git merge --no-ff --no-stat ddce3ec -m "Merge the four frozen ordered registry references for combined Common Lisp qualification"
git worktree add -b ctk-cl/023-upstream /tmp/ctk-cl-023-upstream a35fe4f && cd /tmp/ctk-cl-023-upstream && npm ci --offline --no-fund --no-audit
bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh combined 1e9ec88
git worktree add -b ctk-cl/023-profiles /tmp/ctk-cl-023-profiles a35fe4f && cd /tmp/ctk-cl-023-profiles && npm ci --offline --no-fund --no-audit
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1e9ec88 --no-supersede --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native; npm run -s gate -- unlink 52-observe.local.ts
git worktree add -b ctk-cl/023-inherited /tmp/ctk-cl-023-inherited a35fe4f && cd /tmp/ctk-cl-023-inherited && npm ci --offline --no-fund --no-audit
bash ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/scripts/48-replay.sh 1e9ec88
git worktree add -b ctk-cl/023-deploy /tmp/ctk-cl-023-deploy a35fe4f && cd /tmp/ctk-cl-023-deploy && npm ci --offline --no-fund --no-audit
bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh deploy 1e9ec88
npm run -s gate -- plan checkpoint --base 1e9ec88
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 1e9ec88 --no-supersede
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/gate/50-deployment.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/51-entry.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/52-regions.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/53-paired.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/gate/62-diagnostics.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/77-owners.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/77-coefficients.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1e9ec88 --no-supersede --also cl/deployment,cl/entry,cl/regions,cl/region-paired,cl/storage-probe,cl/storage-demand,cl/storage-full,cl/storage-literal,cl/storage-historical,cl/storage-exits,cl/storage-owners,cl/storage-dispose,cl/readability-probe,cl/readability-floats,cl/readability-coefficients,cl/diagnostic-focused,cl/diagnostic-observe,cl/diagnostic-observe-sbcl,cl/diagnostic-schema-native,cl/diagnostic-schema-vm,cl/diagnostic-schema-sbcl --suites cl/deployment,cl/entry,cl/regions,cl/region-paired,cl/storage-probe,cl/storage-demand,cl/storage-full,cl/storage-literal,cl/storage-historical,cl/storage-exits,cl/storage-owners,cl/storage-dispose,cl/readability-probe,cl/readability-floats,cl/readability-coefficients,cl/diagnostic-focused,cl/diagnostic-observe,cl/diagnostic-observe-sbcl,cl/diagnostic-schema-native,cl/diagnostic-schema-vm,cl/diagnostic-schema-sbcl; npm run -s gate -- unlink 77-coefficients.local.ts; npm run -s gate -- unlink 75-readability.local.ts; npm run -s gate -- unlink 77-owners.local.ts; npm run -s gate -- unlink 70-pressure.local.ts; npm run -s gate -- unlink 62-diagnostics.local.ts; npm run -s gate -- unlink 53-paired.local.ts; npm run -s gate -- unlink 52-regions.local.ts; npm run -s gate -- unlink 51-entry.local.ts; npm run -s gate -- unlink 50-deployment.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/gate/51-compare.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1e9ec88 --no-supersede --also cl/join-control,cl/fault-recovery --suites cl/join-control,cl/fault-recovery; npm run -s gate -- unlink 92-faults.local.ts; npm run -s gate -- unlink 51-compare.local.ts
git worktree add -b ctk-cl/023-streams /tmp/ctk-cl-023-streams a35fe4f && cd /tmp/ctk-cl-023-streams && npm ci --offline --no-fund --no-audit
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/62-gray.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1e9ec88 --no-supersede --also cl/tgs,cl/flexi,cl/flexi-files-kafka,cl/flexi-files-tilton,cl/flexi-files-mac_chars,cl/flexi-files-hebrew,cl/flexi-files-russian,cl/flexi-files-xjt,cl/flexi-files-unicode_demo-utf8,cl/flexi-files-unicode_demo-ucs2_le,cl/flexi-files-unicode_demo-ucs2_be,cl/flexi-files-unicode_demo-ucs4_le,cl/flexi-files-unicode_demo-ucs4_be --suites cl/tgs,cl/flexi,cl/flexi-files-kafka,cl/flexi-files-tilton,cl/flexi-files-mac_chars,cl/flexi-files-hebrew,cl/flexi-files-russian,cl/flexi-files-xjt,cl/flexi-files-unicode_demo-utf8,cl/flexi-files-unicode_demo-ucs2_le,cl/flexi-files-unicode_demo-ucs2_be,cl/flexi-files-unicode_demo-ucs4_le,cl/flexi-files-unicode_demo-ucs4_be; npm run -s gate -- unlink 62-gray.local.ts
```
