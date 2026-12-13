---
Title: Implementation diary
Ticket: CTK-WB-002
Status: active
Topics:
    - js
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/workbench/build/js-projects.ts
      Note: Ordered catalog and expected results
    - Path: repo://apps/workbench/build/smoke.ts
      Note: Live and imported trace checks
    - Path: repo://apps/workbench/projects/js/README.md
      Note: Index of the lessons
    - Path: repo://apps/workbench/src/js/decode.ts
      Note: Data-only validation
    - Path: repo://apps/workbench/src/js/guide.ts
      Note: Guide navigation and Markdown
    - Path: repo://apps/workbench/src/js/pipeline.ts
      Note: Native lowering and function identity
    - Path: repo://apps/workbench/src/rv32-listing.ts
      Note: Backend symbols and comments
    - Path: repo://apps/workbench/test/examples.test.ts
      Note: Compiles and runs each guide
    - Path: repo://packages/workbench/src/page/instruction.ts
      Note: Aligned IR and value origins
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T11:57:57.709172436-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1. Scope two modes of inspection

The previous experiment established a path to real assembly. This ticket turns it into an interactive workflow. I separated the existing workbench prerequisite from concurrent Elixir and planning edits first.

### Prompt Context

> ok, do that. new ticket + design doc + implement and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

The preceding request was to follow JS through IR and optimization into RISC-V assembly. I interpreted the approval as covering both capture import and live browser compilation.

**Commit** `f10f5ca` — CTK-WB-001: share workbench tracing and add browser JS and Ign inspection

### What I did

Created CTK-WB-002, the design and the task list with docmgr. Inspected the current adapter, trace recorder, RV32 emitter and Node imports.

### Why

The previous implementation had no commit. Staging only workbench files and their dependency hunks gives the new code a usable base.

### What worked

The prior workbench passed browser smoke and milestone r4894. The index was empty before I staged the workbench.

### What didn't work

`git diff --cached --check` reported `new blank line at EOF` in the previous diary and `trailing whitespace` in browser-c.log. Trimmed those lines and the check passed.

### What I learned

The current V8 branch also changes profile.ts. Keep the host boundary small and review during integration.

### What was tricky to build

The gate plan fixture and lock contain unrelated Elixir additions. I applied only the workbench hunks to the index.

### What warrants a second pair of eyes

Review the scope of staged dependencies and the trust boundary for loaded data.

### What should be done in the future

Implement the Node producer first.

### Code review instructions

Read the design, then compare `git show --stat f10f5ca` with the pre-existing workbench.

### Technical details

Base `39f7e27`. Package-lock, suite minima and recorded workspace inputs follow their respective workspaces.

## Step 2. Capture compiler snapshots at the producer

The shared workbench landed in `f10f5ca`, and `2ff81da` records the design. Both the CLI and the browser worker now use the same compiler adapter.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Added a package entry for whole compilation and a conditional host import. Split out the C adapter's backend and assembly helpers. Instrumented Mid and native compilation, attached value information to snapshots and added the capture command.

### Why

A completed mutable graph cannot explain values removed earlier. A body may live under a physical direct-entry name while the user follows its JS name.

### What worked

The esbuild resolution probe returned `function 1095830 [ 'apps/js/src/browser-host.ts' ]` with stub runtime texts. The actual build injects the ordered runtime. `npm run -s gate -- test --here --base 39f7e27 --suites task/pipeline,typecheck/apps/workbench` passed. The Node capture measured 3,131,443 bytes.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites typecheck/apps/workbench,typecheck/packages/workbench` reported `build/bundle.ts(51,16): error TS18048: 'r.outputFiles' is possibly 'undefined'.` and `src/js/pipeline.ts(75,5): error TS2322` with `Type 'unknown' is not assignable to type 'Uint8Array<ArrayBufferLike> | undefined'.` Narrowed the build output for write:false and typed the backend result.

### What I learned

The profiled trace includes speculate, lower, inline, simplify, bounds-checks, rv32-i64, rv32-f64, dce and select-rv32. The exact sequence can change.

### What was tricky to build

Node detects proxies without running traps. Browser feedback conservatively omits receiver shapes. Each backend mutates a fresh module clone.

### What warrants a second pair of eyes

Review `apps/js/src/profile.ts` when merging V8 work. Remote JS checks are running as r4897.

### What should be done in the future

Exercise both targets in the page and import saved records.

### Code review instructions

Start in `apps/workbench/src/js/pipeline.ts`, follow `printFunction` and `assemblyIndex`, then inspect `test/pipeline.test.ts`.

### Technical details

`npm run capture -w apps/workbench -- :twice twice.json --train` runs the trusted fixture. The artifact excludes programs, profiles and image bytes.

## Step 3. Open a capture without using the compiler

The producer landed in `2e28654`. The same IR, Passes, CFG, Lineage and Output views now display files loaded through Settings.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Validated the version, targets, numbers, nested steps, successors and listing indices. Projected just view data into an in-memory project and limited the target menu to the two saved listings. Disabled Compile, editing and Run during inspection.

### Why

Project files, remembered targets and worker graphs belong to the live session. Opening a saved result should change none of them.

### What worked

`npm run -s gate -- test --here --base 39f7e27 --suites task/pipeline,typecheck/apps/workbench,typecheck/packages/workbench` passed, as did `--suites browser/js,typecheck/apps/workbench` with the local browser suite. Both HTTP and file loaded a Node capture with a deliberately inert HTML-like source, disabled the worker connection and reopened the saved `return 17` edit.

### What didn't work

An early `node -e` probe while the producer was running reported `Error: Cannot find module './apps/workbench/dist/twice-rv32.json'`. I waited for the writer and checked all three files. No import checks failed.

### What I learned

Unprofiled Twice occupied 3,131,370 bytes on RV32, 2,533,955 on x64 and 2,596,003 on AArch64. The import budget rounds up the existing 20,150,095-byte full offline artifact to 20 MiB. It bounds input before text decoding. It is not a bound on heap usage.

### What was tricky to build

The JS picker uses `twice` while the Mid snapshot has `twice#direct`. The CFG and IR must both select using the logical name, with pin comparison using the physical name.

### What warrants a second pair of eyes

Review the read-only branches in project and execution views. A source position absent from a capture must not trigger a worker file lookup.

### What should be done in the future

Exercise the compiler worker's actual native path, its cancellation and the shared C page.

### Code review instructions

Read `decode.ts` and `import.ts`, then `Workbench.inspect`, `select` and the CDP smoke helper `inspectCapture`.

### Technical details

The measured symbol was `f268:` on RV32 and `__ctkw_f268:` on the other backends. The assembly index uses the module's current names. All three generated JSON files are ignored build products.

## Step 4. Inspect native targets from the page

Commit `8d6f29f` established read-only inspection. Live compilation now opens Output when the selected target needs a backend and uses separate workers for recording and Run.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Added a native section to JS Settings, a one-shot profile option, project-aware targets, and a visible Cancel button during output generation. The inspector brings IR and Output forward. The existing optimizer switch in CompileSpec controls Mid.

### Why

Saving a profiling preference in a project would execute a later edit without a fresh choice. The page passes this option to just one compile. Changing the assembly target reuses the resulting Mid graph.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites browser/js,typecheck/apps/workbench,typecheck/packages/workbench` passed. HTTP and file loaded three backends, switched profiling and optimization off, retained a jump to twice and returned 42 through Ign.

### What didn't work

No failures in live1. Observed cost was considerable. Chromium reported peak renderer RSS of 1,295 MiB served and 1,357 MiB from disk during the multi-target workflow, compared with 215 and 219 MiB in the import smoke. These are whole-session peaks, not the cost of one function.

### What I learned

Whole compilation includes the runtime. Native compilation should remain opt-in. Reading a capture is considerably lighter for demonstrations.

### What was tricky to build

The visible Output view can ask for results while a settings compile is still pending. Starting the compile before switching target lets the existing promise coordinate demand. Rejected bodies now leave a named step and the CLI checks that some selected function reached the backend.

### What warrants a second pair of eyes

Confirm Cancel interrupts an actual native request and that the AArch64 listing does not change the runner. The extended smoke checks this.

### What should be done in the future

Compare shared C behavior and verify test counts before the checkpoint.

### Code review instructions

Read `apps/workbench/src/js/views.ts`, `page.ts`, `Workbench.compile` and `build/smoke.ts` together.

### Technical details

The worker with all three backends was 1,746,140 bytes before compression. The complete live1 HTML was 804,668 bytes. Browser tests use a fresh Chromium profile on each origin.

## Step 5. Compare the downloaded QuickJS tool and refine the IR listing

Live inspection landed in `48cffdb`. During verification the user asked:

> can you look at ~/Downloads/qjs-bench-workspace.zip . Is that our workbench already? or does it just look similar? what do you think of it

> i like the visual look of the IR listings and such, i think. whta do you think?

> ok

I treated this as direction for a small, separately reviewable listing refinement.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Read archive members with Python zipfile, without executing bundled Wasm or scripts. Compared the design note and dock with our page and with the original IR Workbench. Added function-specific result and mnemonic columns to our virtual list, opcode colors and a compact operation trail above the existing provenance table.

### Why

Aligned instructions make calls and branches easy to find. Our existing trace rows already supply an ordered chain. The page should not guess identity from text matches or SSA numbers.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites browser/js,test/apps/workbench,test/packages/workbench,typecheck/apps/workbench,typecheck/packages/workbench` passed before the listing change, including cancel during native generation. The app reported 22 tests in both modes. After the listing change the shared package reported 15 in both modes. C smoke passed. The new JS smoke initially caught a layout discrepancy.

### What didn't work

The ZIP scan initially prefixed already qualified names, producing `KeyError: "There is no item named 'qjs-bench/qjs-bench/' in the archive"`. Repeated with `z.read(n)` on full names. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites browser/js,browser/c,test/packages/workbench,typecheck/apps/workbench,typecheck/packages/workbench` reported `FAIL served: profiled RV32, aligned IR, opcode trail, Mid passes, CFG, historical lineage and assembly jump` and the equivalent file result. `--suites task/listing` measured 318.28125 CSS pixels with results and 318.265625 without, a 1/64 pixel difference.

### What I learned

The ZIP credits Form Skate. It has a second runtime for replay, an eight-byte opcode log, and a pass comparison based on longest common subsequences. Searching all its non-Wasm members for the toolkit or package names returned no matches. The shared dock here was ported from IR Workbench.

### What was tricky to build

Using min-width let glyph rounding change the result column. Switching to the measured width for both columns puts each opcode at a common origin. The strict equality check stays in place. The trail only shows recorded edges. After RV32 legalization a value may retain a source position without a chain to every earlier IR.

### What warrants a second pair of eyes

Review custom instruction formatting, HTML escaping, visibility of long operands and the source positions in [the screenshot](../sources/listing.png).

### What should be done in the future

Watch memory consumption when extending profiling to larger programs. Keep runtime replay out of this ticket.

### Code review instructions

See `packages/workbench/src/page/instruction.ts`, the IR and Lineage views, `ui.test.ts` and the Chromium geometry check. The test minima follow observed passes. Only the two workbench rows were staged in the gate configuration.

### Technical details

`npm run -s gate -- link` with the WB-001 browser and WB-002 pipeline scripts installs local-only suites. `task/listing` opens a built HTML page, prints measured offsets and captures the current layout through CDP. `xdg-open` returned success for the updated local JS workbench on Twice.

## Step 6. Verify both page origins and submit the checkpoint

The listing refinement and revised test minima landed in `2f77b30`. [The final screenshot](../sources/listing.png) shows the addition selected at Mid, its origins at right and the RV32 body below.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Repeated the shared UI, type and browser checks after fixing column widths. Opened the built page using `xdg-open` at `workbench-js.html#twice`. Captured another example as a script and checked both selected entries in the imported listing.

### Why

The first experiment covered a function body, the direct calling convention and optimized RV32. A recursive script with optimization disabled exercises a different input mode, code generator and entry set.

### What worked

All 16 local items passed in `sources/listings2.txt`. The Chromium probe measured 318.265625 CSS pixels for every opcode in the selected TJS listing. The C check included SQLite, Doom, x64 inspection and the core page. The Node script capture produced 3,673,034 bytes and the reader resolved `main` and `fib` at zero-based assembly lines 96332 and 96613.

### What didn't work

`npm run -s gate -- log r4897 --job j4898` and the same command for j4899 reported `gate: j4898 is not a job of r4897: log shows the jobs whose outcomes r4897 has (j4900, j4901, j4902)` and the equivalent for j4899. The gate only exposes logs for finished jobs via this command. Used `explain` for active jobs.

### What I learned

The local two-origin tests are independent of remote host coverage. `npm run -s gate -- explain r4903` confirmed that the JS suites on both hosts share the already running jobs from r4897.

### What was tricky to build

The working copy includes other ongoing tickets. Staged only workbench, JS and the two workbench minima. Unlinked `53-pipeline.local.ts` and `47-browser.local.ts` after the local smoke runs. The checkpoint scope includes JS stress and benchmark correctness, the gate and both workbench packages. It omits the unrelated Elixir workspace and untouched compilers.

### What warrants a second pair of eyes

Check the final verdict by request id and read failures from the corresponding jobs. The local visual smoke is separate from the remote checkpoint.

### What should be done in the future

Record the remote outcome and close the ticket after review.

### Code review instructions

Review `sources/live2.txt`, `sources/listings2.txt`, `sources/layout2.txt` and the screenshot. The most useful manual check is to click `f64.add` in the Mid snapshot and inspect the lineage and assembly index.

### Technical details

`npm run -s capture -w apps/workbench -- ../js/corpus/fib.js dist/fib-a64.json --script --fn fib --fn main --target a64 --no-opt` produced the script artifact. `npm run -s gate -- checkpoint --base 39f7e27 --no-supersede --suites test/apps/workbench,test/packages/workbench,typecheck/apps/workbench,typecheck/packages/workbench,test/tools/gate,typecheck/tools/gate,typecheck/apps/js,test/apps/js,ladder/js,bench-js,bench-js-programs,stress/js-gc` submitted r4903 with 1,119 items.

## Step 7. Separate a JS function from RV32 runtime code

The user asked:

> what is all the riscv32 assembly that's generated for such a small twice function, and can we add debug symbols and other comments to it to make it more readable?

During the gate run the user also asked:

> can you forward the gate dashboard in a tmux?

The browser verification record landed in `487e38c`.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Counted functions, labels, directives and instruction lines in the generated RV32 listing. Used the RV32 emitter's ordered functions and allocation stats, the assembler's resolved symbols, and the exported helper and trap tables. Kept machine code and assembly unchanged. Added a Function and Whole module selector and comments in Output, plus symbol range validation in JSON import.

### Why

A small direct function was hard to identify in the surrounding whole-program output. A name alone misses the extent of the function. Instructions can change size during relaxation, so deriving byte offsets by counting lines would be misleading.

### What worked

The unprofiled example listed 269 functions and 168,228 lines. The 27 instruction lines of `f268` include frame setup, checks, helper calls, cold paths and return. `main#call` had folded the result to 42. `task/pipeline` and both workbench type checks passed. The profiled JSON with symbol metadata and comments measured 4,594,522 bytes.

### What didn't work

The unquoted `tmux has-session -t =ctk-gate-dashboard` probe failed with `zsh:1: ctk-gate-dashboard not found`. Quoting the exact name fixed expansion. An unquoted curl argument failed with `zsh:1: no matches found: http://127.0.0.1:8731/api/state?window=1h`. The quoted URL returned live job data. The gate dashboard remains available through the requested tmux session.

### What I learned

`emitModule` appends functions and stats together. `printAs` emits one line per entry in `Func.code`, including block labels. The image stores symbol offsets relative to its code base. The compiler has no DWARF line program for these instructions.

### What was tricky to build

Output now renders a window onto the original listing. Translating the index for the gutter, highlights, notes and jumps consistently avoids looking up the wrong instruction. JSON import verifies the line range against the associated function index.

### What warrants a second pair of eyes

Review `rv32-listing.ts`, especially address provenance and trap names. No assignment of a source line to an individual native instruction is inferred. Verify the captured and live views both jump to `twice#direct`.

### What should be done in the future

The user's resumable-optimizer follow-up was explicitly a question. No server or session implementation was added. The natural home is CTK-API-001 over `tk.graph` with JS and Typed as clients.

### Code review instructions

Follow the value returned by `backends.compileRv32` through `src/js/pipeline.ts`, then inspect the JSON decoder and the Output view in `packages/workbench`.

### Technical details

`tmux new-session -d -s ctk-gate-dashboard 'npm run -s gate -- dashboard'` forwarded the read-only page to `http://127.0.0.1:8731/`. A local GET returned HTTP 200. `npm run -s gate -- test --here --base 39f7e27 --suites task/pipeline,typecheck/apps/workbench,typecheck/packages/workbench` verified assembly and capture metadata.

## Step 8. Verify RV32 symbols and revisit the roadmap before expanding the library

This entry backfills the discussion while the remote checks ran. The user asked:

> what is the gate doing?

> so can I test the new workbench? are you still working on it?

> so imagine if we kept the compiler running as a server, and it would load twice or whatever, and t hen we could query it dynamically for different views, say the input / output of a specific pass, or what a pass would change if configured differently, etc... without having to rerun the full thing, or even having to run the pipeline up to that point if we can cache the previous results. What would that look like, and is our compiler structure / toolkit adapted for that? (just a question, don't implement that or so, answer concisely)

> how does that mesh with all our cleanup and refactoring and consolidation tickets we worked on before? do you remember those? where would you integrate building a resumable optimizer toolkit? or can this be made at the toolkit level for any kind of IR and passes?

The next requests were:

> ok, can you add plenty of interesting examples to the workbench, besides just twice. from simple to complex, showcasing different things, adding documentation files to each so we can read what things are about.

> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) . backfill diary if you haven't written to it

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Verified the annotated build from `9793710`, checked the live gate and explained the scope. Read the architecture measurements, CTK-API-001, CTK-JS-RESTRUCTURE-002, CTK-MID-001 and the actual Mid pass sequence. Added two separate example tasks.

### Why

The user asked about future resumability, then requested a concrete example collection. Keeping those decisions distinct avoids changing compiler architecture for an educational library.

### What worked

Local JS and C Chromium checks, both type checks and 22 app and 15 package tests per mode passed in `sources/symbols2.txt`. The scoped remote checkpoint r4915 passed all 24 items. Inspected the [annotated screenshot](../sources/listing.png) with the direct body at code offset 0x7751c. The saved example has 33 rows including labels, a 16-byte frame and both floating-point helpers.

### What didn't work

An initial `rg` search for the graph at `packages/toolkit/src/graph.ts` returned `No such file or directory`. The implementation is `packages/toolkit/src/stages.ts`. `ls apps/workbench/examples` likewise failed because C examples live under `projects/examples`.

### What I learned

CTK-ARCH-001 measured policy changes reusing source, Ign and profiles. A graph per session is already supported. Mid uses conditional cleanup and per-function repeats. Real resumability additionally needs the selected pass invocation, its inputs and any non-IR state. The API ticket should own that work with JS and Typed as clients.

### What was tricky to build

`compileModules` iterates every input as a source. Adding a README to a linked module project would parse the Markdown as JS. Keep documentation accessible in the project but out of module compilation and the entry menu.

### What warrants a second pair of eyes

Review the CLI and built page against the same project catalog. Preserve edited examples through the existing project overlay mechanism.

### What should be done in the future

Add individual source and Markdown files. Run every original example, check its documented answer, and verify navigation in the built page.

### Code review instructions

See `apps/js/src/modules.ts`, `apps/workbench/build/build.ts`, `packages/workbench/src/page/md.ts` and `apps/workbench/src/js/projects.ts`. The C workbench already packs project data into a blob.

### Technical details

Local command `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites browser/js,browser/c,test/apps/workbench,test/packages/workbench,typecheck/apps/workbench,typecheck/packages/workbench`. Repeated the screenshot with `task/listing` and unlinked both ticket scripts. The earlier JS and stress requests were still running when the user asked for examples.

## Step 9. Build a sequence of 20 executable examples

The preceding diary backfill and verification landed in `9a2f8a9`. The source and guide now live side by side in each project directory.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

### What I did

Grouped 20 projects into expressions, loops and calls, state and effects, algorithms and modules. Preserved the Twice and Linked modules ids. Moved their inline code into the same file layout as the new lessons. Added an expected answer, a traceable function and an edit to try in each guide.

### Why

A guide should work both in the checkout and in the single offline page. Reuse the workbench blob packer and project store. The CLI uses the same files as the page. Catalog order supplies a reading sequence without depending on directory iteration.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites task/examples,typecheck/apps/workbench` passed 20 example cases and the type check. Every case compiled without diagnostics, produced an Ign snapshot for its selected function, ran to its expected result and had that answer in its README.

### What didn't work

An initial multi-file tool call failed to parse with `SyntaxError: missing ) after argument list` before running any edits. Split the edits and test creation into two calls. No example required a compiler change.

### What I learned

Module compilation takes a file map and compiles every value. The adapter must omit Markdown before calling it, even with a valid JavaScript entry. The entry picker uses the same predicate.

### What was tricky to build

The test for the old module project relied on its array position. It now selects its stable id. Tests call the same runner as the workbench, including module linking and export serialization.

### What warrants a second pair of eyes

Check the documentation against the traces, especially dynamic addition and array indexing. Scripted native checks run the capture command separately for each eligible lesson so one runtime cannot leak into another.

### What should be done in the future

Render the Markdown and add links to move through the sequence. Check behavior after edits, a project change and a page reload.

### Code review instructions

Start with `apps/workbench/build/js-projects.ts`. Read one simple project such as clamp and then the three files in ledger. See `test/examples.test.ts` for the catalog contract.

### Technical details

`npm run -s gate -- test --no-supersede --base 39f7e27 --suites task/native-examples` requests one trained RV32 capture per single-file project. The suite reads the output back and checks for an entry in the symbol table. Module lessons stay on the linked Ign path.

## Step 10. Open each guide beside its source

The examples requested in Step 8 landed in the preceding milestone. This step connects the reading sequence to the dock and records three remote results that came back while I worked on navigation.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

**Commit** `d98091c` added the source library, guides and executable result checks.

### What I did

Added a Guide tab for the JS page. It renders the open project's README with the workbench Markdown renderer. Its buttons follow the same order as the project menu. The footer links open the source, IR, Run and Settings. Workbench help remains available below the lesson and on imported traces. Added an [index](../../../../../../apps/workbench/projects/js/README.md) for readers outside the page.

### Why

A source-only directory would require switching between the browser and a checkout. Placing the Markdown next to the code also lets a user duplicate and edit a project with its instructions. The existing About tab already has a home in every layout.

### What worked

The remote command from Step 9 passed as `r4921` in 2:33. All 18 single-file projects produced an RV32 capture with their selected symbol. The earlier JS test `r4897` completed after 44:10 with all 501 items. Scoped checkpoint `r4903` passed with 1,119 items including JS tests, ladder, benchmarks and GC stress on both architectures. See [host](../sources/js-host.txt), [checkpoint](../sources/checkpoint.txt) and [captures](../sources/lessons-rv32.txt).

### What didn't work

Code inspection caught two issues before relying on the page. The shared view factory overwrote an app-supplied About view, and opening Guide once at startup would lose it when the project menu reapplied a layout. Changed the default assignment to `??=` and moved the initial tab into the existing project focus record.

### What I learned

The same project opening code runs for the URL fragment, the project menu and the Projects list. A focus tab can also bring Run forward for an interactive demo. The JS app no longer needs to read shared layout preference keys.

### What was tricky to build

Previous and Next preserve the current layout and reopen Source and Guide. A normal selection uses the project's preferred tab on desktop. Narrow screens and manually customized layouts keep control of the active tab. The C page has no preferred tab and keeps the default About rendering.

### What warrants a second pair of eyes

Check the first and last navigation buttons, transitions through the menu, and the Settings link from the ledger. A Markdown file should be visible in Files but absent from the list of module entries.

### What should be done in the future

Complete browser and gate checks. Capture the result in the ticket and record any corrections.

### Code review instructions

Review `packages/workbench/src/page/{app,views}.ts` for focus and defaulting, then `apps/workbench/src/js/guide.ts` and `build/smoke.ts` for the JS-specific behavior.

### Technical details

Started `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites browser/js,typecheck/apps/workbench,typecheck/packages/workbench,test/apps/workbench,browser/c`. Submitted `r4923` for workbench, type checks and gate tests after raising the expected total from 22 existing cases by 20 documented projects. The project-menu focus change followed this submission.

## Step 11. Verify guide navigation and hand the workbench to Claude Code

The additional requests were

> ok, let's wrap up the workbench stuff and pass it on to our colleague claude code opus 5.5 thinking medium. Can you tell them to congtinue work on the workbench by writing a handoff doc, and also say it should be made elegant and feature-rich like the qjs workbench?

> do you know how to start a claude code agent ?

The user explicitly selected “Start it in tmux with Opus 5.5 and medium effort”.

### Prompt Context

See [Step 1](#step-1-scope-two-modes-of-inspection) for the original request.

**Commit** `dc0f1aa` added the Guide, project focus, example index, gate minimum and browser checks.

### What I did

Completed the browser checks, inspected the Guide screenshot, captured the annotated RV32 view, checked both remaining ticket tasks and wrote the [handoff](../reference/01-workbench-handoff-for-claude-code.md). Reopened the ZIP's README and design note in place to point the next developer at concrete sections of the reference.

### Why

The next developer should be able to reproduce the starting point, select the same expression and judge whether the new interaction makes a compiler change easier to explain. The first proposed task is comparing one expression across two passes.

### What worked

[The local gate](../sources/examples2.txt) passed 16 items in 7:36. It reported 42 app cases in both modes, both type checks and both browser suites. Chromium navigated from Twice to Clamp and back, opened Euclid’s loop from the header, then ran the three-file ledger and verified just three JS entry choices. The C suite passed including SQLite, Doom and the core build. [The follow-up checkpoint](../sources/examples-focus.txt) passed all 55 items in 1:28, with 26 run and 29 already proven. [The screenshot run](../sources/guide-layout.txt) passed in 20 seconds.

### What didn't work

No failing verdict in this step. The local gate was submitted before the last focus edit. Its unenforced browser job subsequently built the page from the live checkout. The separate remote checkpoint on the focus edit covers the submitted source tree.

### What I learned

The ZIP's design note is the most useful entry point for the visual language. Its execution timeline relies on a recording engine. Compiler provenance is already available here, so pass navigation is a better first experiment than replay.

### What was tricky to build

Gate event links are scoped to this checkout. Removed the two ticket links after the screenshot so Claude can decide which checks to run. Left unrelated working changes and the dashboard alone.

### What warrants a second pair of eyes

Open [Guide](../sources/guide.png) and [Output](../sources/listing.png). Check the proposed pass comparison against today's Pin and diff before changing shared widgets.

### What should be done in the future

Launch Claude in a dedicated tmux session after committing the handoff. Confirm what the CLI actually selected before reporting success.

### Code review instructions

Start at the [handoff](../reference/01-workbench-handoff-for-claude-code.md) and follow its code map. The command checks showed Claude Code 2.1.346 with `--effort medium` and `--model` available.

### Technical details

Remote command for r4923 and r4929 was `npm run -s gate -- checkpoint --base 39f7e27 --no-supersede --suites test/apps/workbench,typecheck/apps/workbench,test/packages/workbench,typecheck/packages/workbench,test/tools/gate`. The screenshot used `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 39f7e27 --suites task/listing`. Ran `npm run -s gate -- unlink 53-pipeline.local.ts 47-browser.local.ts`. `docmgr doctor --ticket CTK-WB-002` reported all checks passed after close.

### Handoff confirmation

Commit `5d8f534` closed verification and added the handoff. Started `claude --model claude-opus-5-5 --effort medium --name ctk-workbench` with the handoff path and a request to implement and verify the pass-comparison work, in tmux session `ctk-workbench-claude` from the repository root. The pane showed “Opus 5.5 with medium effort” and the initial ticket inspection. The new work belongs to Claude's next ticket. Attach with `tmux attach -t ctk-workbench-claude`.
