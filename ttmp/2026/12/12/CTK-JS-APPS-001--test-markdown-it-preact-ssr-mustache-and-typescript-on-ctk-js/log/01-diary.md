---
Title: Diary
Ticket: CTK-JS-APPS-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Design, experiments, failures and results of the four-package comparison.
LastUpdated: 2026-12-12T22:03:29.103627781-05:00
WhatFor: Reproduce the probes and audit coverage claims.
WhenToUse: Before extending the package ladder.
---

# Diary

## Step 1 — Separate host and native coverage

Created CTK-JS-APPS-001 on branch `ctk-js-apps-001/package-probes` at `d15191e`, the merged #87 and #88 revision. The design uses one small output per package and keeps both CTK input paths separate.

### Prompt Context

**User prompts (verbatim)**

> we have a colleague working on patchos. What do you suggest? can we try these?
> |  |  |
> |---|---|
> | Markdown-it | Parsing, strings, arrays, object construction |
> | Preact SSR | An independent validation of our React-oriented optimizations |
> | Mustache | Template rendering, dynamic property lookup |
> | TypeScript compiler | A substantially larger compiler workload |

> Create a new ticket and design doc for testing these 4, then implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Build and run a reproducible comparison of these four applications. Keep this branch independent of PatchOS.

**Inferred user intent** Find a credible next application for native profiling or language coverage.

### What I did

Read `apps/js/ladder/{ladder,fetch}.ts`, `tools/bench-js/programs.ts`, the source and native APIs and the feature-test playbook. Created the ticket, design and diary with docmgr. The four open tasks separate design, reference data, trials and analysis.

### Why

The browser changes and the native path support different constructs. Reusing the ladder's interfaces with a ticket-local driver keeps this investigation off the permanent scheduler.

### What worked

`npm --prefix "$S" prefix` resolved the ticket scripts directory. The minimal source probe produced two functions and zero refusals. Outside the sandbox, `batch node --conditions=ctk-source --input-type=module -e "import {captureNode,compileSource,translate,HostRuntime} from '@go-go-golems/ctk-js';const c=compileSource('console.log(41+1)');console.log(captureNode(), c.program.functions.size, c.refused.length); new HostRuntime(translate(c.program).module).main()"` found the repository's Node 22.23.5, compiled one function, refused zero and printed 42.

### What didn't work

`ls node_modules/typescript/lib/{typescript,tsc}.js -l` reported `ls: cannot access 'node_modules/typescript/lib/typescript.js': No such file or directory`. The installed tsc.js launches an executable. Pin the JavaScript implementation separately. The in-sandbox `captureNode()` probe returned `null`. The batch probe above resolved the binary outside it.

### What I learned

The source path covers more than the subset V8 compiles for one execution. Their function counts need separate interpretation.

### What was tricky to build

A successful Node subprocess can still print an uncaught exception through the capture driver. The oracle must demonstrate that the package performed its intended operation.

### What warrants a second pair of eyes

Avoid attributing a bundle's missing host API to the compiler. Check emitted source and package identity first.

### What should be done in the future

Prepare isolated package versions and obtain a reference output for every case.

### Code review instructions

Read the interpretation rules in design document 01, then compare the proposed inputs with `apps/js/ladder/ladder.ts`.

### Technical details

Commands in later entries use `T` for this ticket from the repository root, `S=$T/scripts` and `W=$S/work`. Large artifacts stay outside Git.

## Step 2 — Establish the Node references

Pinned five packages in an isolated install including both Preact packages. The JavaScript compiler bundle transpiles a typed function and lowers nullish coalescing for ES2018. The three renderers produce inspectable strings with escaped text.

### Prompt Context

See Step 1. **Commit (design)** `35c98bf`.

### What I did

Ran `batch npm install --prefix "$S" --ignore-scripts --no-audit --no-fund --cache "$S/work/npm-cache"`. Added the drivers, `00-run.sh` and `01-capture.mjs`. Used the pinned Node capture driver and esbuild from the workspace. The script verifies output markers, package location and full reference identity on replay.

### Why

The existing ladder's permanent manifest would add work to every gate. The ticket uses its APIs but owns the four experimental programs and one package lock. The TypeScript driver selects the in-memory compiler by making `process` undefined at bundle time. Its system adapter at typescript.js:3768–3769 otherwise looks for Node filesystem services.

### What worked

A small package probe printed `<h1>one</h1>`, `<b>one</b>`, `one` and `5.9.3 let x = 1;`. The ESM probe produced a bold paragraph, a paragraph from Preact and a Mustache partial. The esbuild probe folded `typeof process` to `"undefined"`. With the correction below, `batch bash "$S/00-run.sh" 01-capture.mjs` captured four meaningful results. Bundle byte sizes were 16,477 for Mustache, 26,684 for Preact, 253,361 for Markdown-it and 10,364,987 for TypeScript.

### What didn't work

The first `batch bash "$S/00-run.sh" 01-capture.mjs` failed at `01-capture.mjs:30:36` with `AssertionError [ERR_ASSERTION]`. Preact printed `<span>Pen &lt;blue></span>` where I had assumed both brackets would be encoded. Updated the marker to match its actual output. The original Mustache template also put the two records together because standalone tags consumed the newline. Added a literal period after the partial and moved the initial receipt to `work/mustache.initial.json` before the final reference capture.

### What I learned

HTML serializers can differ even on this small input. Each driver must compare with its own reference. TypeScript's current workspace executable would not have exercised this workload.

### What was tricky to build

The reference must preserve the exact bytes used by the importer. The V8 listing uses Latin-1 as in `capture.ts`. The bundle uses UTF-8.

### What warrants a second pair of eyes

Check the emitted compiler output contains the nullish-coalescing rewrite and the empty diagnostic list. Transpilation alone is not a type check.

### What should be done in the future

Use these four fixed outputs for both CTK routes.

### Code review instructions

Inspect `scripts/drivers` and `sources/*.node.json`. The full TypeScript listing is about 25 MiB and stays ignored along with all bundles and downloaded packages.

### Technical details

The root package metadata was not changed. `00-run.sh` uses the JS benchmark compiler's stack and heap settings. Node reference and CTK execution share the same bundle.

## Step 3 — Compare the two frontend paths

**Commit (inputs and reference outputs)** `4082adb`. The Node captures were complete. I compiled each JS bundle from source and imported its V8 listing independently.

### Prompt Context

See Step 1. Determine how far each package gets and which failures affect the host, the native compiler or both.

### What I did

Wrote `02-compare.mjs` to verify the input hash, retain the last attempted stage on disk, record omissions, capture host console output and compare native stdout. Added `03-probe.sh` for serial execution with a fresh process per route. Ran `batch bash "$S/03-probe.sh" mustache preact markdown` and then `batch bash "$S/03-probe.sh" typescript`.

### Why

Both frontends use the same host and native compiler, so a mismatch specific to a listing needs a different investigation from a failure on both. I stopped before native compilation for inputs with missing functions.

### What worked

Source translation covered 47 Mustache, 54 Preact, 297 Markdown-it and 21,748 TypeScript functions. All four host executions matched Node. Mustache compiled and matched natively from source and the 35-function V8 listing.

### What didn't work

The first command exited 1. Markdown-it failed in `compileWhole` with `Error: encode2: int32_to_float64 has no mid value` at `apps/js/src/whole.ts:1649`. Preact exited 0 natively with `uncaught ReferenceError: setTimeout is not defined` on stdout. The listing path skipped one Preact function (`_ @17: CreateMappedArguments: no translation yet`) and three Markdown-it functions (first `f0 @1574: LdaConstant [233]: the constant is a constant V8 prints only the kind of`). Each host execution needed a missing function. The exact errors are in `sources/{preact,markdown}.import.json`.

TypeScript's first source execution matched the oracle and entered `compileWhole`. The generated bundle contains `function* mapIterator` at line 2516. `front/generate.ts:232,297` records this as a generator, `translate.ts:627` copies the kind, and `whole.ts:544` unconditionally refuses a resumable function. After confirming the process with `ps -p 2923794 -o rss,etime,%cpu,state,args` I sent `kill -TERM 2923794` to that source child only. The shell printed `Terminated` and continued to the import. I recorded neither a crash nor a completed compiler rejection. The listing skipped eight of 1,609 functions. First error was `exports @80080: LdaConstant.Wide [8809]: the constant is a constant V8 prints only the kind of`. The original stage checkpoint remains locally at `work/typescript.interrupted.json`.

### What I learned

The Node listing is smaller and less complete on all four inputs. A smaller function count can also hide unsupported bytecode. Node originally printed the result, so host failure on the imported IR alone cannot establish a source language limitation.

### What was tricky to build

The native path can build stubs for rejected functions. Under the design's complete-input criterion lowering the rest of a huge bundle adds no coverage once a definite refusal is known. I added a preflight for precisely the resumable metadata above. Its result has a distinct label, `ineligible`, separate from `rejected` returned by the compiler. I also made the comparison exit nonzero whenever either output fails to match, and made the wrapper default to all four packages.

### What warrants a second pair of eyes

Recheck the preflight whenever `wholeFunction` gains resumable support. The whole-module policy can exclude programs for which one particular invocation never needs the rejected code.

### What should be done in the future

Distinguish reading a timer during initialization from actually scheduling work. Check the typed IR of Markdown-it before concluding the cause is the frontend.

### Code review instructions

Start with the eight `sources/*.source.json` and `sources/*.import.json` receipts. Cross-check SHA-256 values against the four reference files. Look at both the stage and the recorded outcome. `complete` means the probe finished recording its verdict.

### Technical details

`batch bash "$S/00-run.sh" 02-compare.mjs typescript source` confirmed a host match and 18 functions with resumable metadata, first `mapIterator#2` (generator). It exited 1 at the eligibility check. `node --check "$S/02-compare.mjs"` and `bash -n "$S/03-probe.sh"` passed.
