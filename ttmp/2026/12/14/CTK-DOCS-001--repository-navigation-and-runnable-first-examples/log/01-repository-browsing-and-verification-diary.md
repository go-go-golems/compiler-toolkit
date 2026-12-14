---
Title: Repository browsing and verification diary
Ticket: CTK-DOCS-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Review notes, commands and verification for the repository landing pages."
LastUpdated: 2026-12-14T16:47:06.165839202-05:00
WhatFor: "Review the first-run experience from a fresh checkout."
WhenToUse: "When updating examples, navigation or package boundaries."
---

# Repository browsing and verification diary

## Step 1 — Follow the first visit

I read the front page, the toolkit tutorial and the Workbench instructions from the perspective of a developer deciding whether to try the library. I compared the inventory with the workspaces and public exports.

### Prompt Context

> Update READMEs and all that to make sure we are up to snuff and have a nice repo experience for people browsing the repo

### What I did

- Checked the package metadata, Gate event names, existing examples and the location of the pass, graph and SSA implementations.
- Inspected the captured Workbench graph for the Halide example.

### Why

The front page mixed the goals of a library consumer, someone trying a compiler and a contributor. Its tour omitted several complete workspaces. Its Gate command referred to a retired event.

### What worked

All 19 app workspaces already had guides. The toolkit quick start already demonstrates rewriting and tracing. Those pages can keep the details while the root provides a short first experiment.

### What didn't work

The backend directory had no entry page. The toolkit source map assigned several components to a file they had moved out of. The Wasm page introduced implemented targets as future phases.

### What I learned

A visitor can study three different choices here. A stage graph can stop at a plan, a compiler can use shared Mid targets, and a language can implement its own output entirely.

### What was tricky to build

The same toolkit README accompanies the npm package. Its instructions must distinguish a published install from running the current checkout.

### What warrants a second pair of eyes

Check links in GitHub directory views and the standalone package. Keep the first example independent of shared hosts and downloaded spec suites.

### What should be done in the future

Validate the displayed commands and cross-check the navigation against the workspace list on this branch.

### Code review instructions

Begin on the root page. Pick one app from the directory, follow it to code and come back via the package map. Compare the public API examples with the gate results below.

### Technical details

- Review baseline was `570a7a6` on `ctk-arch/integration`.
- The local command probes reported Node v24.18.0 and Python 3.13.2.

## Step 2 — Publish the tour and run the documented examples

The landing page now goes from a running compiler to a short pass pipeline, then to an offline Workbench experiment. Readers can branch into the library map, domain compilers, tool guides or contributor workflow. I committed these changes as `3ce1034`.

### What I did

- Separated npm installation from checkout instructions and checked the sources behind the public API table. Added the missing backend guide and a diagram of compiler routes.
- Added application, package and tool indexes. Linked the long tutorials to the relevant sections and moved the Scheme macro ahead of the SICP compiler.
- Reused the existing Halide Workbench capture from CTK-ARCH-004 under a stable documentation path. The layout shows the plan and unrequested downstream stages.
- Added a [ticket Gate suite](../gate/84-readme.ts), [example runner](../scripts/readme.mjs) and [local link audit](../scripts/check-links.py). Removed the worktree link after verification.

### Why

An example that looks correct in isolation can fail when the reader appends the next block. A directory listing also provides little guidance on which compiler illustrates a particular design.

### What worked

- The lockfile dry run passed. The root example reduced two constants and an add to `const 42`. All 15 toolkit JavaScript blocks ran in order, including the original trace and the lowering to `slli`.
- The backend example executed the emitted WebAssembly function and printed 42. The second block emitted AArch64 assembly. The Scheme macro returned 42 and the Wasm frontend accepted its 83-function binary.
- Automata, Halide, miniKanren and equality saturation all showed the decisions described in the app directory. The EVM baseline contained `ADD` and the optimized listing contained `PUSH1 0x2a`. Workbench built the five-language page into a temporary directory.
- The final [Gate run](../sources/readme-gate.txt) passed in six seconds. The [audit](../sources/links.txt) checked 633 inline local links, including 143 heading fragments, and all 29 workspace entries.

### What didn't work

- `python3 ttmp/2026/12/14/CTK-DOCS-001--repository-navigation-and-runnable-first-examples/scripts/check-links.py` initially reported `README.md:51: missing apps/workbench/docs/halide-graph.png`. The screenshot was still untracked. I staged the copied file and reran the check.
- `npm run -s gate -- test --here --base 570a7a6 --suites task/readme` passed the quick start alone. Extending it to the tutorial exposed `SyntaxError: Identifier 'rv' has already been declared`. I renamed the second binding in the instrumentation example.
- The same command then reported `TkError: cannot erase %3 (add): 1 use remains (ret in entry): replaceWith(…) first`. That line deliberately demonstrated an invalid edit. I commented out the deliberate errors with instructions to try each separately and ran every JavaScript block in order.
- An attempt to extract the log with `sed -n "5,$p"` failed with `sed: -e expression #1, char 2: unexpected ','`. I used `tail -n +5` instead.

### What I learned

The original quick start still worked. The important failures were in the transition between sections. Checking a complete file catches both name collisions and unintended early termination.

### What was tricky to build

The installed package and the working tree resolve the same import through different conditions. The docs distinguish the two contexts. The checks ran against workspace sources with Node v24.18.0. The current registry release was not installed separately.

### What warrants a second pair of eyes

The screenshot is a prior real capture. The suite built the standalone page but did not replay browser clicks. The local link audit ignores external URLs. The broader PR Gate event `r6702` belongs to the pre-documentation source commit `570a7a6`.

### What should be done in the future

When examples or compiler surfaces change, repeat [these commands](../index.md#reproduce-the-checks) with the new base. Refresh the capture if the graph panel changes.

### Code review instructions

Read the top-level README and the three directory indexes, then compare [actual output](../sources/readme.txt) with the optimizer, backend, EVM and Wasm examples. Review `git show --stat 3ce1034` for the public files.

### Technical details

- `npm run -s gate -- plan test --changed packages/toolkit/test/examples.test.ts` selected the toolkit tests and typecheck with the local link removed.
- `git diff --check 570a7a6` passed for the public documentation. All scripts and captured check output belong to this ticket.
