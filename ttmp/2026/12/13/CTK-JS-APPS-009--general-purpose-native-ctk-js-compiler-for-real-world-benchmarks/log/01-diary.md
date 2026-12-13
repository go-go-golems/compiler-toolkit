---
Title: Diary
Ticket: CTK-JS-APPS-009
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T10:15:26.870002055-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary


## Step 1 — Define the untrained experiment

Starting at c82880a, I opened APPS-009 to separate the compiler build from target inputs.

### Prompt Context

**User request (verbatim)**

> ok, so next then , ticket for the full general purpose native CTK, compiling all our realworld benchmarks.
>
> then design doc, then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> thenv ault report

**Interpretation**  Build one reusable compiler and verify previously unseen scripts without target training. Publish the resulting project report in the vault.

### What I did

Created the ticket, guide and tasks. Inspected APPS-008 packaging, the benchmark definitions and WASI host.

### Why

Eliminate both the embedded source and coverage selection.

### What worked

The Node import probe for JS_WORKLOADS returned ten real programs. The pinned Octane and ladder directories and APPS-001 inputs exist locally.

### What didn't work

The initial `echo $T/design-doc/01-*.md` before doc creation returned `no matches found`. `ls apps/js/out` returned `No such file or directory`. The benchmark helper uses third-party caches instead.

### What I learned

The host already supplies fd_read. APPS-005 used an entered-body list for TypeScript.

### What was tricky to build

The compiler and its input impose separate language and memory requirements.

### What warrants a second pair of eyes

Inspect source refusals and ensure that no recorded target bodies enter the build.

### What should be done in the future

Implement and run the entire matrix.

### Code review instructions

Start with design-doc/01. $S denotes this ticket’s scripts and $W its work directory.

### Technical details

Heavy commands run through batch in sequence. No timing requests.

## Step 2 — Read a new script through WASI

After 56a6a71 I added an opt-in input builtin. This checkpoint covers input only.

### Prompt Context

See Step 1.

### What I did

Added WholeOptions.stdin, the matching image global, an fd_read extern and a streaming UTF-8 decoder in runtime/stdin.rtq. Added a focused native test.

### Why

Only the compiler needs input. A single WASI page per read is independent of the length of a script. A code point may straddle reads.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` accepted 711 builtins. `batch bash $S/03-test.sh` passed with interval 1 and heap verification after both corrections.

### What didn't work

`batch bash $S/03-test.sh` first failed with `ctk-js: heap verifier: broken rule 4 at address 1324208` and `wasm trap: unreachable`. The next run failed at `Expected "actual" to be strictly unequal to: 0`. The existing RunMain reports an uncaught JS exception on stdout and exits normally. Assert the UTF-8 diagnostic instead. An exploratory `rg ... apps/js/src/tag*` also gave `no matches found` and `rg ... apps/js/src/rtq/module.ts` gave `No such file or directory`. The runtime builder lives in lib.ts.

### What I learned

VerifyString rejects wide strings without a wide code unit. Scratch must use bytes until the representation is known.

### What was tricky to build

Decode each chunk to raw UTF-16 before allocating a string. The first continuation can produce a surrogate pair, so reserve one extra unit.

### What warrants a second pair of eyes

Review standard input access isolation, byte bounds and the invariant at each allocation.

### What should be done in the future

Exercise the fixed decoder in the compiler and compare with Node.

### Code review instructions

Review stdin.rtq and stdin.test.ts together. The invalid sequences cover truncation, surrogate code points, overlong input, bad continuation and invalid leading byte.

### Technical details

The 65,535 ASCII units place the next four-byte character across the reader boundary. UTF-8 decoding preserves JavaScript source offsets.

## Step 3 — Remove training and compile unseen programs

Reader commit a876177. This step packages the compiler, separates its input from the build and exercises the native pipeline.

### Prompt Context

See Step 1.

### What I did

Extracted bundle.mjs from APPS-007 and replaced the embedded entry with a stdin driver. Added the native build script, a command-line linker and a differential runner. Used `batch bash $S/01-build.sh` and `batch node --conditions=ctk-source $S/02-programs.mjs unicode richards` for the first check.

### Why

No coverage or training execution can be needed when a compiler receives a program for the first time.

### What worked

First build translated 4,860 functions and emitted 4,859 entries, including the existing stub for ctor. Build peak 16,403,856 KiB. The first compiler (3b55a0d2…) with the initial reader emitted working assembly for Unicode and Richards. Node matched both. The target reported typeof readStdin as undefined.

### What didn't work

`batch node --conditions=ctk-source $S/02-programs.mjs acorn-parse typescript` produced `uncaught ReferenceError: Proxy is not defined` on both. The runner tried to assemble the error text and cc reported `Error: no such instruction: \`uncaught ReferenceError:Proxy is not defined'`. `rg ... packages/mid/src/*root*` gave `no matches found`. The root pass lives in opt/gcroots.ts.

### What I learned

The translateFunction exception path used Proxy even before any operation threw. The IR already has a finite set of throwing operations.

### What was tricky to build

Replaced the Proxy with an object inheriting from the builder and explicit overrides of THROWING. Kept mutable source location and cursor on the original builder. Compiler errors now go to stderr.

### What warrants a second pair of eyes

Check handlers under both source and bytecode generation. Confirm that the two interpreter helper diagnostics stay off the compilation path.

### What should be done in the future

Rerun the large probes on the rebuilt compiler. Determine actual graph storage requirements.

### Code review instructions

Compare apps/js/src/translate.ts to ir.ts THROWING, then follow apps/js/tools/native-compiler/entry.js. The second build includes the verified reader.

### Technical details

The script takes no training input and chooses no body set. The builder records peak RSS separately. File-backed stdin crosses 65,536 bytes in the Unicode case. The two large programs are 505,784 and 10,364,987 bytes.

## Step 4 — Pause with a list of missing capabilities

After 8049a4f the user wrote “ok hold on, keep a list of the stuff we are missing we'll need to implement, ok”. I let the active build finish and launched no additional workloads.

### Prompt Context

See Step 1.

### What I did

Created design-doc/02, linked it from the index and preserved the first four probe receipts plus the rebuild summary.

### Why

The first failure in a target and a refusal inside an interpreter helper have different implications for the native compiler.

### What worked

`batch bash $S/01-build.sh` completed with 4,858 compiled entries. Compiler SHA-256 starts e81f88e9. `docmgr doctor --ticket CTK-JS-APPS-009` passed.

### What didn't work

No additional failures during this step. Acorn and TypeScript remain unverified after the handler change.

### What I learned

The two build diagnostics persist. The benchmark evidence so far does not establish a memory failure.

### What was tricky to build

Preserved the first failed compiler stdout separately from the assembler diagnostic. Removed local paths from that diagnostic.

### What warrants a second pair of eyes

Confirm the catch path, invalid input exit and compiler fingerprint before combining results.

### What should be done in the future

Resume with the checklist when requested. Finish the matrix and vault report afterward.

### Code review instructions

Start at design-doc/02 and compare sources/01-first-probes.json with sources/02-rebuild.json.

### Technical details

The rebuild peaked at 14,334,712 KiB in Node. The compiler shared object is 19,016,736 bytes. No scheduled jobs remain for this ticket.

## Step 5 — Resume the two blocked inputs

I resumed at f4b21bc with the exact shared object in the checklist. The aim is to establish how far a previously unseen program gets through the native compiler before extending it.

### Prompt Context

**User prompts (verbatim)**

> continue

> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Interpretation** Resume APPS-009, keep evidence of each diagnosis and preserve checkpoints in git. The goal remains output agreement with Node across the real programs using a single native compiler.

### What I did

Started `batch node --conditions=ctk-source $S/02-programs.mjs acorn-parse typescript`. Reviewed the bytecode translation, module metadata, root placement and function emission code while it ran.

### Why

The previous run reached Proxy only. A run with the handler correction can isolate later failures and show which compilation stage needs attention.

### What worked

Acorn translated and lowered all 367 functions. The last line from the native compiler was `emitting x64`. This is evidence that the handler path reached the backend. A probe of `readSync(fd, Buffer.alloc(9))` on AGENTS.md returned `9 # AGENTS.`. I used that prefix read to identify raw uncaught exceptions without reading a large assembler file.

### What didn't work

- The Acorn job accumulated more than 325 CPU seconds at about 2,082,628 KiB RSS with no assembly written. `gdb -q -nx -batch -ex 'set debuginfod enabled off' -ex 'bt 12' -ex detach -p 3821530` returned `ptrace: Inappropriate ioctl for device.` No stack was obtained. I ended my compiler process with `kill -TERM 3821530`. The runner captured status 143. This was an operator interruption. No allocator failure was reported by this process.
- `packages/toolkit/src/attr*` used the wrong path. The shell reported `no matches found: packages/toolkit/src/attr*`. The implementation is in data.ts. An attempted read of packages/mid/src/opt/legalize.ts reported `No such file or directory`. Legalization lives in packages/mid/src/legalize.ts.
- The same runner then started TypeScript. After over 185 CPU seconds I stopped this pre-streaming process with `kill -TERM 3873012`. It had parsed the file and printed `translating 21748`. Status 143 again records my intervention.

### What I learned

Acorn reached the backend. TypeScript completed source generation. A whole-module compiler keeps the full set of graphs through instruction selection. The actual operation consuming CPU during these attempts is unknown.

### What was tricky to build

The prior runner buffered compiler stderr until exit. I gave each job its own compiler.log, left stdout on disk and removed the size condition for catching uncaught exceptions.

### What warrants a second pair of eyes

Do not classify the two manual terminations as memory exhaustion. Compare the diagnostic stages and the new compiler's ability to produce output. There is no time comparison between the unfinished baseline and the new compiler.

### What should be done in the future

Test streaming translation, selection and emission. Verify it produces runnable targets, including an exception path and values live across GC.

### Code review instructions

Read `sources/03-interrupted.json` and compare the compilerSHA fields, then inspect `scripts/02-programs.mjs`.

### Technical details

The builder used the same compiler.so for both probes. The 2,082,432 and 2,078,976 KiB peaks refer to compiler RSS measured by /usr/bin/time. Neither number measures the live heap.

## Step 6 — Compile disjoint bodies with one set of declarations

The design revision in design-doc/01 records the choice of unit. I implemented the changes across the JS compiler and the x64 emitter and exercised them first with the Node-hosted compiler.

### Prompt Context

See Step 1.

### What I did

Refactored emitModule around startModule. Added streamX64, RuntimeModule.describe, the source-only streamProgram driver and a test of a forward call to a function that may throw. Separated signature assignment from final memory layout and indexed names, signatures and table entries.

### Why

Discard each function's Ign, TJS, Mid and machine graph once its assembly is written. Keep static resources shared. Calls across fragments use the normal generic entry.

### What worked

`batch bash $S/03-test.sh apps/js/test/stream-program.test.ts packages/backend/test/local-mid.test.ts` passed the new native test with forced GC, verification and a catch edge. `batch node_modules/.bin/tsc -p apps/js/tsconfig.json` passed. `batch bash $S/03-test.sh packages/backend/test/local-mid.test.ts` passed after the fix below.

### What didn't work

The same two-test command initially failed in the old emitter at packages/backend/src/x64/module.ts:177 with `ReferenceError: nIF is not defined`. The extraction moved the declaration inside startModule. The wrapper now uses layout.nImportFuncs.

### What I learned

Module names, function types and global types suffice for selection. Initial data and card-table offsets can be finalized after the source functions.

### What was tricky to build

A direct call without a definition in the current fragment needs potentially collecting treatment. The existing precise root pass accepts an empty collector list for exactly that. The runtime retains its reachability-based pass.

### What warrants a second pair of eyes

Review the stable index assumptions, the final descriptor, the lifetime of per-body metadata and the root-stack discipline. The baseline trades optimization for shorter graph lifetimes.

### What should be done in the future

Exercise the new path in a native compiler. Keep refusals and output matches distinct.

### Code review instructions

Start in apps/js/tools/native-compiler/entry.js. Follow streamProgram into wholeRuntime, finishImage, keepRoots and streamX64. Compare the two emitters' use of startModule.

### Technical details

The new builder was started with `batch bash $S/01-build.sh`. esbuild retained 4,361 functions on the generic path. Its input excludes the static specialization pipeline via ordinary dependency elimination. No coverage list was supplied.

## Step 7 — Match Acorn and React with one native binary

Commit 3d2384a completed the streaming integration. The rebuilt compiler generated working code for both applications without a training run.

### Prompt Context

See Step 1.

### What I did

Ran `batch node --conditions=ctk-source $S/02-programs.mjs acorn-parse react-ssr`. Added scripts/04-receipt.mjs to snapshot rows only when their compilerSHA matches the current file.

### Why

Detect stale work files after a compiler rebuild and avoid combining results across compiler versions.

### What worked

Acorn matched 732 bytes of Node output. React matched `5179 2944188655` followed by a newline. Both processes returned zero and the compiler diagnostics reported 367 and 372 functions respectively. The shared object was 16,634,576 bytes. The outer build peaked at 12,768,792 KiB.

### What didn't work

No new failures in this pair. The prior interrupted runs provide no elapsed-time or speedup baseline.

### What I learned

The two compiler invocations still used about 2 GiB of peak resident memory. Earlier release of IR is compatible with the same high-water mark in a copying collector.

### What was tricky to build

A correct prefix cannot prove complete assembly. The revised runner uses a positional read for the terminal comment. A six-byte read at offset two in AGENTS.md returned `AGENTS`.

### What warrants a second pair of eyes

The baseline runs generic JavaScript code. A timing comparison with a profiled compiler would need separate configuration and evidence.

### What should be done in the future

Finish the remaining applications and review all compiler diagnostics.

### Code review instructions

Compare the first two program rows of sources/04-streaming.json to the corresponding Node outputs and the compiler SHA-256. The article is a draft until the matrix is complete.

### Technical details

Started `batch node --conditions=ctk-source $S/02-programs.mjs unicode richards deltablue navier-stokes splay crypto semver-many picomatch-many cookie-many mustache preact markdown typescript` for the remaining checks. Each is serial in the same scheduled request.

## Step 8 — Use the benchmark harness as the reference

After 0edd6ae the remaining runner reached Crypto. Its direct Node launch rejected a legal sloppy assignment because the script inherited module semantics from the repository.

### Prompt Context

See Step 1.

### What I did

Inspected tools/bench-js/js/node-run.cjs and verified that `../_third_party/node-v22.23.5-linux-x64/bin/node tools/bench-js/js/node-run.cjs "$W/crypto/input.js"` produced `Encrypt 1 256 0599c0900f04d914` and `Decrypt 1 ok`. Switched the oracle to the pinned runner. Added user instructions in apps/js/tools/native-compiler/README.md.

### Why

The original comparison ran JS as an ES module. The CTK source path and existing harness compile it as a function body. A comparison must use the same input semantics.

### What worked

`../_third_party/node-v22.23.5-linux-x64/bin/node --conditions=ctk-source "$S/04-receipt.mjs"` verified all eight successful outputs so far against v22.23.5, preserving the input digest and compiler identity.

### What didn't work

The matrix command in Step 7 reported `ReferenceError: setupEngine is not defined` at crypto/input.js:180:13 before the native attempt. `node22()` under sandboxed Node 24 returned `no node v22.23.5: run npm run node22 -w apps/js (or bench.ts build)`. The explicit Node 22 probe succeeded. The receipt command first returned `spawnSync /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/node-v22.23.5-linux-x64/bin/node EPERM` under sandboxing. Retried the same command with permission. `ls -l apps/js/.node*` and `ls -dl ../../_third_party/*node*` found no matches. The installed binary is one level up.

### What I learned

A failed reference run is distinct from a native failure. Node's vm.compileFunction uses the source as a function body. This is also how CTK handles top-level sloppy assignment.

### What was tricky to build

The active matrix already loaded its own runner. scripts/04-receipt.mjs compares saved output for completed cases against the pinned reference only after verifying input SHA-256. This avoids recompiling correct native output.

### What warrants a second pair of eyes

Review the script-mode entry and the pinned version. Error messages printed on stdout by the Node driver must fail comparison.

### What should be done in the future

Retry Crypto after the active serial run. Inspect any other inputs that do not reach the compiler.

### Code review instructions

See scripts/oracle.mjs and scripts/04-receipt.mjs. Node wrote timing telemetry automatically. I did not use that telemetry for a speed comparison.

### Technical details

The initial receipt includes a failed Crypto oracle. Its replacement is expected only after the corrected driver and compiled target both run.

## Step 9 — Keep literal data out of large instruction graphs

The first streaming binary matched 11 applications plus the Unicode probe. Two individual initializers remained expensive, so I measured their structure and changed the representation of nested constants and long declaration lists.

### Prompt Context

See Step 1.

### What I did

Used parseProgram and children in scripts/06-initializers.mjs. Reused the elements-kind classifier, image FixedArray storage, existing array allocation and literal stores. Added a TJS recipe for nested constants and an initializer pass before scope analysis.

### Why

The generic path expanded thousands of data entries into individual stores. TypeScript separately creates thousands of function declarations and property values in one body. Emitting one body at a time still requires a complete graph of that body.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` accepted 712 builtins. `batch bash $S/03-test.sh apps/js/test/stream-program.test.ts` passed both tests. `batch node_modules/.bin/tsc -p apps/js/tsconfig.json` passed. The script-mode reference verified 12 passing rows including Unicode for the first streaming compiler.

### What didn't work

The Step 7 matrix wrote 584 bytes for Markdown-it. After more than nine CPU minutes I stopped that compiler with `kill -TERM 4065974`. TypeScript parsed the whole source, reported 21,748 functions and emitted 58,644 bytes for the first 11. After more than six CPU minutes I stopped that attempt with `kill -TERM 4092433`. Both returned 143. The ticket does not claim either would fail with unlimited time. `apps/js/src/front/literal*.ts` had no match. Literal shape analysis is in src/source.ts.

### What I learned

TypeScript has a body with 4,289 function declarations. The largest arrays in Markdown-it and TypeScript contain 1,315 and 1,538 entries. Acorn and React gave empirical comparison values for the first outlining thresholds.

### What was tricky to build

Move function creation while keeping variable bindings, initialization order and later assignments in their original lexical scope. An object with special property behavior keeps its normal translation. Literal storage must preserve holes and nested array identity.

### What warrants a second pair of eyes

Review generated arrow function boundaries and addresses. Check eligibility against side-effecting initializers, function names, directives, getter semantics and fresh array objects.

### What should be done in the future

Run the rebuilt compiler against the unchanged inputs including Crypto with the script-mode reference. The raw results of the first streaming version remain in 04-streaming.json.

### Code review instructions

Review front/outline.ts, whole.ts arrayRecipe, runtime/js.rtq JSCloneArrayLiteral and the two tests in stream-program.test.ts.

### Technical details

`node --conditions=ctk-source $S/06-initializers.mjs` found 312 new helper functions for TypeScript. Markdown-it, Acorn and React stayed at zero. The next build started with `batch bash $S/01-build.sh`.

## Step 10 — Admit the constant rows of mixed array literals

The all-constant rule in 97aff3d missed the selected package. I changed the granularity to eligible children and added a structural assertion.

### Prompt Context

See Step 1.

### What I did

Ran `batch bash $S/05-driver.sh`. Started `batch node --conditions=ctk-source $S/02-programs.mjs crypto markdown acorn-parse react-ssr unicode richards deltablue navier-stokes splay semver-many picomatch-many cookie-many mustache preact`. Inspected the array expression in Markdown-it with boilerplateOf. I stopped the runner and compiler via `kill -TERM 4113424 4115326` after confirming the initial rule excluded that input.

### Why

An all-static example proves the materialization algorithm but cannot show whether the real compiler selects it for the large table.

### What worked

Compiler 29c3ac7d linked and ran Crypto, matching Node 22. The malformed source produced `compilation failed: SyntaxError: Unexpected token (1:9)` and `Compiler did not finish writing assembly`, with no target linked. After correcting the rule `batch bash $S/03-test.sh apps/js/test/stream-program.test.ts` passed both cases.

### What didn't work

The 1,315-element array had 61 object nodes and three computed slots. The original rule required every item to be static. The terminated matrix returned 143. `batch node_modules/.bin/tsc -p apps/js/tsconfig.json` initially reported `apps/js/test/stream-program.test.ts(66,52): error TS2367: This comparison appears to be unintentional` for the new assertion. Fragment extensions are inspected through AnyValue, as in map-effects.test.ts. The same type-check then passed.

### What I learned

Array materialization and filling computed slots occur at separate stages. The presence of a nested array ensures a tagged outer representation, which permits placeholders.

### What was tricky to build

Replace only the static rows. Reuse literal lowering for the other rows and preserve the bytecode's original computed writes. Assert that the compiler actually selected array_recipe.

### What warrants a second pair of eyes

Check dynamic row identity and effects. The test observes two separate evaluations and a mutation to a nested object.

### What should be done in the future

Recompile and inspect real TJS with scripts/07-table.mjs before rerunning the full matrix.

### Code review instructions

Review arrayRecipe and literal in whole.ts together with the mixed table test. The README describes the native driver.

### Technical details

The successful Crypto control is preserved in 06-crypto-control.json. The complete new receipt will use a different digest.

The final build for this step translated 4,377 functions and emitted 4,376 entries. `batch node --conditions=ctk-source $S/07-table.mjs > $T/sources/07-table.json` measured four clone calls and 1,376 TJS values with generic access versus 16,397 values for the inline-cache expansion. This comparison also changes property lowering. The call counts establish actual selection. Full execution is the independent correctness check.

## Step 11 — Verify every registered benchmark on the corrected binary

The compiler built from f513789 matched all ten entries in the real-program group in tools/bench-js. Three additional package programs and the independent input test also matched. The remaining TypeScript attempt is separate.

### Prompt Context

See Step 1.

### What I did

Ran `batch node --conditions=ctk-source $S/02-programs.mjs markdown crypto acorn-parse react-ssr unicode richards deltablue navier-stokes splay semver-many picomatch-many cookie-many mustache preact`. Collected the rows with scripts/04-receipt.mjs, which filters earlier compiler digests. Ran `batch bash $S/05-driver.sh` and launched `batch node --conditions=ctk-source $S/02-programs.mjs typescript`.

### Why

Keep the evidence for the registered group independent of a much larger experimental compiler application.

### What worked

The command returned zero. All 14 completed rows have compilerSHA 2561d24e… and reference v22.23.5. The Markdown-it run emitted 10,953,939 bytes of assembly and ran all the way to matching HTML. The malformed source driver returned the expected syntax error and rejected incomplete assembly.

### What didn't work

No failure in this matrix subset. No claims about the incomplete TypeScript attempt.

### What I learned

The mixed-array correction reached the initializer that the original all-static implementation missed. Completion and exact stdout were measured. The experiment cannot attribute elapsed time to a particular pass.

### What was tricky to build

The helper collects partial receipts safely by matching compiler identities. Prior test results stay in 04-streaming.json.

### What warrants a second pair of eyes

Check that the benchmark harness and reference see the exact same source, especially for the non-strict Crypto input. The Unicode test crosses the read boundary deliberately.

### What should be done in the future

Assess TypeScript separately and complete the report.

### Code review instructions

Read design-doc/03, compare the results table against sources/06-final.json and inspect the stage, both exit statuses and Node output for each case.

### Technical details

The 16,837,136-byte native compiler is separate from the 2,265,136-byte Acorn target and the 1,974,688-byte React SSR target. RSS refers to compilation of the target. The receipt does not measure execution memory.

## Step 12 — Check that the TypeScript initializer completes and account for rejected bodies

Commit 57e9aa0 stored the first 14 comparisons. The separate command from Step 11 is still running. This checkpoint documents what can be established before that process exits.

### Prompt Context

See Step 1.

### What I did

Inspected the growing assembly with `tail -c 1024 "$W/typescript/program.s"` and read `$W/typescript/compiler.log`. Checked the APPS-001 driver, the rejection branch of streamProgram and the current compiler build receipt. Corrected the misplaced final entries of Step 11, the diagram in design-doc/01 and the build RSS in the tool README.

### Why

Crossing the old initializer establishes progress. A completed link and comparison require separate evidence. Distinguish code generated for TypeScript's implementation from the TypeScript string that its driver transpiles.

### What worked

The compiler reported `compiling 22060 functions` and completed `.size __ctkw_f2968, . - __ctkw_f2968`, beyond the interrupted attempt at the twelfth source body.

### What didn't work

The command `batch node --conditions=ctk-source $S/02-programs.mjs typescript` has already reported `lowering flatMapIterator a resumable function`. At this checkpoint mapDefinedIterator, singleIterator, arrayReverseIterator, getElementIterator and entries have the same diagnostic. They are nested functions.

### What I learned

A nested rejection produces a callable signature whose implementation aborts. This differs from a rejected root, which stops emission. The count from compileTree includes both executable functions and rejected bodies.

### What was tricky to build

An old result.json exists while a fresh run is in progress. The assembly and diagnostic log are current. Use the receipt script only after the command returns to classify this row.

### What warrants a second pair of eyes

Review whether resumable functions are exercised by the transpileModule call before describing the scope of the result.

### What should be done in the future

Record the final diagnostic count, stage and stdout. Preserve any execution failure separately from the list of refused bodies.

### Code review instructions

Read apps/js/src/whole.ts:2341–2345 and the APPS-001 drivers/typescript.js. Compare the source counts in sources/05-initializers.json and the log.

### Technical details

The 312 helpers explain the change from 21,748 to 22,060. The submitted JavaScript bundle occupies 10,364,987 bytes. The peak file is written at process exit.

## Step 13 — Measure what the existing pass hooks can see

After 5060bbd I checked whether the existing instruments could explain the silent interval without changing the active compiler.

### Prompt Context

**User question (verbatim)**

> why are th compilers "stalling", wat causes that, and why is it so hard to figure out they are stalling? do you we need more instrumentation / can we leverage some of our instrumentation?

### What I did

Inspected packages/toolkit/src/instrument.ts, tools/bench-js/compile-time.ts, apps/js/src/stages.ts, the streaming x64 emitter and the compiler name file. Probed a two-function program using Node and prepared scripts/08-observe.mjs to isolate the Markdown-it literal in both revisions.

### Why

Function completion cannot identify an active pass. Closure names in the compiler and in the program being compiled have distinct identities.

### What worked

`nm -n "$W/compiler.so"` showed __ctkw_f3 and __ctkw_f4. Function 236 in names.json is CollectGarbage. A tk.stage call inside tk.instrument produced a stage/input-body event. The current TypeScript assembly passed __ctkw_f5390.

### What didn't work

The same instrument saw zero events across compileSource, translate and generic speculateWhole. The x64 emitter discards its per-function statistics in streaming mode. These observations limit the usefulness of a trace of returning passes alone.

### What I learned

The source frontend and hand-written lowering require explicit stages. Node-hosted and native profiles measure different engines, even for the same source algorithm.

### What was tricky to build

The existing benchmark tool records optimizeMid and compileMid. streamX64 uses the same selection and allocation implementations with a different lifetime. A replay should use the streaming path directly.

### What warrants a second pair of eyes

Confirm the distinction between per-pass self time and time outside any instrumented step. No CPU samples from the interrupted jobs exist.

### What should be done in the future

Run the focused replay after the single active batch job exits. Keep the backend the same and inline caches disabled in both revisions. Inspect the nested steps before assigning a cause.

### Code review instructions

See design-doc/03, Diagnosing a long interval without output. For an equivalent probe run the code below from the repository root.

### Technical details

```sh
node --conditions=ctk-source --input-type=module <<'JS'
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileSource } from './apps/js/src/front/generate.ts';
import { translate } from './apps/js/src/translate.ts';
import { speculateWhole } from './apps/js/src/whole.ts';
let seen = new Set();
const observe = {before(e){seen.add(e.kind + '/' + e.name)}};
tk.instrument(observe, () => {
  const {program} = compileSource('function add(a,b){return a+b} add(1,2)');
  const {module} = translate(program);
  const {tjs} = speculateWhole(module,{types:false,ics:false});
  console.log('TJS functions', tjs.fns.length,'automatic', [...seen]);
  tk.stage('input-body', () => {}, tjs.fns[0]);
  console.log('with stage', [...seen]);
});
JS
```

The output was `TJS functions 2 automatic []` and `with stage [ 'stage/input-body' ]`. A git archive probe returned apps/js/src/whole.ts under the expected path.

## Step 14 — Separate termination from compiler cost and profile the isolated table

Commit 1b98471 added a replay for the table. While the uninstrumented TypeScript job was running I received the follow-up questions recorded below.

### Prompt Context

**User questions (verbatim)**

> are we stalling again?

> what are we compiling? is that a reasonable size?

> what's the sigterM? was stuff slow because we are profiling or using instrumentation?

### What I did

Checked the current assembly size, counted completed .size directives, read the package version from APPS-001 and compared the input sizes. After the batch client exited, checked `batch --list` and read the signal handling in the scheduler. Saved sources/08-terminated.json and moved the incomplete assembly and log to partial-* in the TypeScript work directory.

### Why

Retain partial evidence even when the wrapper did not write result.json. The previous result in that directory describes a different binary. Distinguish interrupted jobs from a compiler refusing a source construct.

### What worked

`batch node --conditions=ctk-source --cpu-prof --cpu-prof-dir=$S/work --cpu-prof-name=table.cpuprofile $S/08-observe.mjs` returned 0. The single table occupied 23,483 Mid values and 556,159 assembly bytes at 3d2384a. At f513789 the same table occupied 2,639 Mid values and 63,267 bytes. Both use generic streaming compilation. I summed the hit counts below each named stack frame using the profile nodes.

### What didn't work

`batch node --conditions=ctk-source $S/02-programs.mjs typescript` ended with status 143 at 12:22 ET, without a compiler error or a peak RSS record. The last completed label was __ctkw_f13719. There were 12 resumable diagnostics and 140,484,667 bytes of text. There was no completion marker and no surviving batch job. I did not send the signal. The sender is unknown.

### What I learned

batch exits 128 plus the signal number on its own signal handler and can also propagate a child status. The scheduler documents 137 for its memory kill. 143 alone identifies neither sender nor resource cause. This invocation had no pass recorder or profiler. External time recorded peak RSS on completed invocations only.

### What was tricky to build

With streaming, previous labels do not give a resumable compiler checkpoint. The runtime image builder and shared pools still live in the process. I relaunched the same command from the beginning in an attached terminal, after the replay exited.

### What warrants a second pair of eyes

Review the limits of a Node-hosted replay. The order of the two profiles is fixed. Count samples under emitTable only. Passing a single source expression avoids conflating the cost of selection with initialization of the rest of the module.

### What should be done in the future

Finish the TypeScript check and record all diagnostics. The next native profile should sample compiler.so and attach the current input body at each stage.

### Code review instructions

Compare sources/08-terminated.json and sources/09-observe.json with design-doc/03. See /home/manuel/.local/bin/batch:81 for signal handling and scripts/02-programs.mjs for the uninstrumented harness.

### Technical details

From 682 original backend samples under emitTable, allocate in regalloc.ts included 277 and run in select.ts included 241. At the new revision the corresponding counts were 34 and 38 of 89. These counts cannot establish the profile of the interrupted native binary. The archived CPU profile stays in ignored scripts/work.

## Step 15 — Resolve a silent compiler interval to checkGrammarModifiers

After 45932b4 I used the earlier incomplete assembly to identify a large function during a second compilation.

### Prompt Context

**User question (verbatim)**

> 5which functions are those? that's in typescript compiler itself? how do other compilers handle such issues?

### What I did

At 12:46:55 `ps -C ctkc-wasi -o pid,stat,etime,time,rss,pcpu,wchan` reported 99.7% CPU and 2,082,472 KiB RSS. I read the prior assembly at byte 75,042,513, looked up the next label using `node --conditions=ctk-source $S/09-labels.mjs 7319 7320 7321 7322 7323` and confirmed the declarations with rg in the installed typescript/lib/typescript.js.

### Why

The reader sees no output from the start of input lowering until the writer has completed an entire function. We can check whether this particular interval occurs before unusual code volume.

### What worked

f7320 is checkGrammarModifiers at line 100103 of the bundle and 93348 of TypeScript 5.9.3. The next labels match reportObviousModifierErrors, findFirstModifierExcept and findFirstIllegalModifier. Both files have 936,407 bytes spanning the .type through .size of f7320. The retry passed the interval by 12:49:14.

### What didn't work

Counting emitted bodies is insufficient for naming them. Twelve declarations had reserved their indices but did not emit in the streaming loop. My first reference query attempted to call .content.map on a string and got `TypeError: Cannot read properties of undefined (reading 'map')`. Reading the returned text directly worked.

### What I learned

The compiler under test, unlike Sparkplug, still selects instructions and allocates registers for every implemented body. Go's phi placement provides a different example of adjusting one algorithm to function size. Both primary references are linked in the report.

### What was tricky to build

The scope map must be built after outlining. The lightweight label probe stops before bytecode generation, checks for source refusals and requires the same function count. I used the actual first label in the saved assembly.

### What warrants a second pair of eyes

The 1,027 call instructions in the large body include error paths. They are not a dynamic execution count. The bytes are assembly text.

### What should be done in the future

Record pass entry before a long job and sample the active phase. Avoid guessing that the cause is register allocation from the output size.

### Code review instructions

Read scripts/09-labels.mjs against generate.ts:51–87 and whole.ts:2312–2357. Inspect design-doc/03 for the label table and the limits of the comparisons.

### Technical details

Assembly stayed fixed through the reads at 12:44:45 and 12:48:53. No debugger or profiler ran against this process. Rechecking the earlier text is a diagnostic, not a gate on exact output.

## Step 16 — Wrap up the native compiler experiment and publish the evidence

At cbd51bd the TypeScript attempt was still running. I stopped after the requested wrap-up and documented its exact boundary.

### Prompt Context

**User requests (verbatim)**

> ok this is kind of reaching diminishing returns? what's ahead of us overall?

> ok, just write your findings up, and then give me a concise report of how our efforts to self-compile and compile JS to native are going

> and open a PR as well

### What I did

Checked the last label, counted .size directives and compared the digest of compiler.so with sources/06-final.json. After Ctrl-C, batch returned 130. `batch --list` and `ps -p 142051 -o pid,stat,comm` confirmed no compiler process remained. Saved sources/10-typescript-partial.json, updated the checklist and published the full report to go-go-parc in ca80111.

### Why

Separate the requested untrained experiment from the earlier coverage-selected TypeScript application. Leave an explicit open task for finalization and linking.

### What worked

Verified the 14 completed records against their captured Node output, both exit statuses and the same compiler hash. The count includes ten registered programs, three additional packages and a Unicode probe. docmgr doctor passed. Vault main and origin/main both resolve to ca8011180d72cab53c349736d716283c07355989. Two unrelated untracked vault paths were left alone.

### What didn't work

`batch node --conditions=ctk-source $S/02-programs.mjs typescript` produced no completion marker. I interrupted it on wrap-up after the last source body. No link, run or final peak measurement occurred. One status check returned `bwrap: Can't bind mount /oldroot/ on /newroot/: Unable to apply mount flags: remount "/newroot/mnt/pico": No such device`. An approved status check outside the sandbox succeeded. A later sandbox command worked normally.

### What I learned

All 22,060 declarations are accounted for by 22,043 implemented bodies and 17 resumable refusals. The earlier APPS-005 executable matched the same input digest with 1,655 selected bodies. Current evidence cannot resolve the cost within the final shared phase.

### What was tricky to build

A previous result.json remains in the work directory. Its compiler hash differs. The canonical receipt therefore correctly lists this row as pending. The two partial receipts carry independent evidence.

### What warrants a second pair of eyes

Review changes across the entire APPS-001 through APPS-009 branch. Shared backend and Mid changes require coordinator review. No full gate or timing request was made.

### What should be done in the future

Instrument finalization and isolate the large body before spending another long native compilation. A second compiler generation remains untested.

### Code review instructions

Start at design-doc/03 and compare sources/06-final.json with sources/10-typescript-partial.json. Review the native tool's README for direct invocation. Check the attached PR against published main.

### Technical details

At the start of publication `git fetch origin main` and `git rev-list --left-right --count origin/main...HEAD` gave 0 and 53. No open PR existed for the branch. `git diff --check origin/main` was clean. The largest branch blob checked was 139,580 bytes.
