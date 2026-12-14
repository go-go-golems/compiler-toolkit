---
Title: Integration and qualification diary
Ticket: CTK-EVM-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Reference tooling, design, review and independent qualification for Yul and EVM."
LastUpdated: 2026-12-14T15:03:40.003323141-05:00
WhatFor: "Implement and verify an independent compiler for Ethereum contracts."
WhenToUse: "When changing Yul semantics, optimization or EVM code generation."
---

# Integration and qualification diary

## Step 1 — Install two independent reference tools

The toolkit branch is ctk-arch/integration. Current HEAD ac318f2 contains the occurrence editor and the direct plan API. The earlier native checkpoint r6549 is still running.

### Prompt Context

> ok, install, create a docmgr ticket + design doc for adding yul + evm support, and the necessary work / additional IRs / compiler stuff. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then, implement in a new agent at an appropriate time (if you need to refactor thiings or so). when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

The previous discussion asked how to support Ethereum in this compiler. I am implementing strict Yul input and a direct EVM backend, with two external tools for reference evidence.

### What I did

Created CTK-EVM-001 and its design and log documents. Verified the SHA-256 of solc-static-linux from Solidity v0.9.0 and installed it under /home/manuel/.local/bin. Launched `GOBIN=/home/manuel/.local/bin go install github.com/ethereum/go-ethereum/cmd/evm@v1.17.11` in tmux. Both are available by name.

### Why

solc provides an independent compilation of the same Yul text. Geth executes bytecode with real EVM semantics. Keeping both in an external test suite avoids runtime dependencies on either tool.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-tools` passed. The standalone Yul object compiled to 11 bytes and returned the word 42 for calldata 40, with the result saved in sources/probe-output.txt.

### What didn't work

The pre-install probes `solc --version` and `evm --version` returned `zsh:1: command not found: solc` and `zsh:1: command not found: evm` respectively. The second probe still failed while Go was compiling. The installed binaries now report solc 0.9.0+commit.e1c1dafd and evm 1.17.11-stable.

### What I learned

solc --help lists Osaka as its default. The example explicitly requests Cancun for reproducible opcode selection. The Geth invocation exercises that opcode set on its available VM.

### What was tricky to build

The distinction between code executed during deployment and runtime code changes what output to compare. The initial smoke test executes a standalone code body directly.

### What warrants a second pair of eyes

Review target semantics, function and loop boundaries, memory ownership, observable effects and reference isolation.

### What should be done in the future

Complete and upload the design, then hand the implementation to a new agent. Qualify against the reference toolchain independently.

### Code review instructions

Read scripts/01-tools.mjs, gate/84-evm-tools.ts and the recorded results. The smaller 256-bit folding probe lives in CTK-ARCH-004/scripts/09-word256.mjs.

### Technical details

Verified solc SHA-256 6e88607e4b42b2bf5094d2e4722c2b0f00da68221887f2a65ceaec6e68e1e08c. The local Go build produced 12b9be376e6f05d11a477fec7a5dd4f1ee2976870fcf3978d48d3259de030e91. Only the Solidity digest is an upstream release checksum.

## Step 2 — Check the delivery and generate an independent compiler input

Commit `2c26fe0` contains the guide. The PDF upload succeeded and `remarquee cloud ls /ai/2026/12/14/CTK-EVM-001 --long --non-interactive` listed the file. The implementation agent received the guide and owns the app. I own the external checks.

### Prompt Context

See Step 1 for the request.

The follow-up request was “12make sure to do solid coverage.”

### What I did

Used `CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-reference` to compile Counter.sol and recompile its generated IR as strict Yul. Saved both listings, trimming only whitespace on the boundaries and line ends.

### Why

Generated functions, ABI dispatch and object offsets exercise cases a hand-written input could miss. A separate Geth probe established what a successful result, revert, invalid instruction and storage update look like.

### What worked

Gate passed. The Solidity method identifier was `b20eb4c4`. A creation run returned executable bytes. Geth reported 20,681 gas used on that creation.

### What didn't work

The reference job succeeded. A misleading observation in `evm run --gas 1000000 --input '' --statdump --dump fe` was process status 0 with `error: invalid opcode: INVALID` on stdout. The comparison must parse the execution outcome.

### What I learned

Storage maps omit absent slots. The account also contains the code and code hash, so the account root cannot be a correctness comparison across compilers.

### What was tricky to build

An empty return can accompany success or revert. Testing hex data alone would miss a real difference.

### What warrants a second pair of eyes

Check that each call runs with fresh state. Deployment code is executed in a separate invocation in the chosen fixtures, which have no constructor state.

### What should be done in the future

Add independent expected answers and a boundary matrix, then run both plans through the same execution checks.

### Code review instructions

Inspect `scripts/02-reference.mjs`, `scripts/03-generated.mjs`, `scripts/Counter.sol` and the two Yul listings in `sources/`. Compare `gate/85-evm-reference.ts` with the initial tool probe.

### Technical details

The reference compiler is configured for Cancun, with viaIR and metadata CBOR disabled for the Solidity input. The first gas limit was a provisional probe. The qualification script will bind its limit to a documented execution budget.

## Step 3 — Build a reference corpus with independent answers and trace checks

After `31dc24a` I added a deterministic matrix, a second Solidity contract and observability checks. All 253 reference programs now pass. This run validates the test harness. It says nothing yet about our emitted code.

### Prompt Context

See Step 1 for the request.

The requested solid coverage includes errors and side effects that return values alone would miss.

### What I did

Ran `CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-differential` with `--reference` in the suite. Probed the trace using the same command with `task/evm-trace`. Removed the reference-only argument from the default Gate suite for end-to-end comparisons.

### Why

Exercise all pure operations, loop and call boundaries, dispatch, state rollback, logs, memory expansion, code/data layout, precompiles and malformed ABI calls. Keep literal and dynamic variants in the same return buffer to detect differences in folding.

### What worked

The final reference run executed 335 invocations including nine creation runs and a direct Solidity control for both forms of both contracts. The matrix has 225 programs with 25 operations per form. All 294 fixture calls passed. Saved the per-program report in `sources/reference-results.txt`.

### What didn't work

Three invocations of the differential command failed during trace setup. First `SyntaxError: Unexpected non-whitespace character after JSON at position 110 (line 2 column 1)` from splitting on an escaped newline. Then `ADDRESS absent from STOP` because solc removed dropped values. Finally `PREVRANDAO absent from ADDRESS,...` because Geth reports the old mnemonic DIFFICULTY. The preceding commit check `git diff --cached --check` also identified `Counter.yul:242: new blank line at EOF.`, removed before commit.

### What I learned

Write context values to a log to force their consumption. Inspect opcode numbers in the trace. The separate LOG0–LOG4 test checks actual topics, offsets and memory bytes. It cannot establish what a transaction receipt contains after a later revert.

### What was tricky to build

Select the third arithmetic operand by adding the two indexes modulo the set size. All operand pairs appear for all three positions. This is pair coverage, not a Cartesian product of triples.

### What warrants a second pair of eyes

Verify that the EVM budget is the EIP-7825 cap used as a test ceiling. Only the compiler selects Cancun. Geth run uses its default synthetic environment. Do not infer Cancun mainnet gas costs from these measurements.

### What should be done in the future

Execute baseline and standard on each program. Investigate any errors before comparing generated sizes. Retain a clean Gate verdict and the measured output.

### Code review instructions

Read `scripts/04-corpus.mjs`, `scripts/05-compare.mjs` and `scripts/06-trace.mjs`. The latter records the exact log representation and generates the Sum contract listings.

### Technical details

Inputs are local, trusted source files and finite generated programs. Each Geth invocation gets fresh state. The job timeout bounds the corpus. The VM gas cap and spawnSync output bound apply independently.

## Step 4 — Run compiled images, isolate the size increase and check upstream Yul

The first complete differential run around `c11a360` passed 588 call comparisons. After testing two derived plans separately I tried one extra target-specific literal rewrite in `scripts/07-compact.mjs`. The run with all five plans passed 1,470 comparisons.

### Prompt Context

See Step 1 for the request.

The user asked “is there full coverage spec test suites out there?” I checked both the Ethereum execution specifications and Solidity’s release tree. They supply different kinds of evidence.

### What I did

Added two derived pipelines, then measured a third plan that re-encodes selected words with NOT and SHL. Downloaded the v0.9.0 source archive and indexed all 1,265 libyul .yul files. The local manifest stays outside the repository. `scripts/08-upstream.py` pins the archive digest and records the preparation commands.

### Why

The 294 curated calls distinguish mistakes by their outcomes. The upstream corpus puts pressure on the grammar and on legal programs no local fixture anticipated. Geth running precompiled state tests alone would leave our compiler unexercised.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-differential` passed on the 2, 4 and 5 plan runs. Standard made 12 images larger. Compact reduced 232 against standard and left 21 unchanged. The corpus gained 3,040 call gas in total. The alternative stays an experiment.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-controls` initially gave `TypeError: Cannot read properties of undefined (reading 'offset')`. The assembler had moved from preformatted text to typed lines. Switched to `l.ins?.name` and called `print()` without logging its module return. The same check then detected all four mutations.

### What I learned

`task/evm-upstream` initially found invalid dotted identifiers, reserved names, a Unicode-direction case, a nested loop scope mistake and missing hex paths. The implementation agent added fixes and regression tests in `352fb2d`. Two of the initial solc-only errors were the harness incorrectly treating a valid empty image as rejection.

### What was tricky to build

The first execution pass found 12 distinct observations from returned child images, self-relative offsets, sizes or copied code. Wrote program-specific checks for them. Also separated exceptional outcomes, multiple accounts and bounded-out execution.

### What warrants a second pair of eyes

Review `scripts/09-upstream.mjs` against upstream's annotated expectations. This experiment uses solc with Cancun selected on every input and does not run upstream's own optimizer pass assertions. Report exclusions separately.

### What should be done in the future

Recheck all final inputs with the layout checks. Review whether an opt-in size policy merits promotion after measuring stack pressure and gas on more contracts.

### Code review instructions

Start at `sources/compact-results.txt` and compare the baseline, foldOnly, dceOnly, standard and compact rows. Inspect the `PUSH32` lines and compare them with the optimized Solidity listings.

### Technical details

The first oracle used 335 VM invocations. The two-plan run used 933, four plans used 1,531 and five used 1,830 including fresh deployment and Solidity controls. No economic transactions or RPC calls are involved.

## Step 5 — Hold the supported inputs and execution checks constant

The compiler handoff is `352fb2d` with implementation diary `0b962c7`. All eight local Gate items passed on the final app. A second Gate job reproduced the per-file upstream assertions.

### Prompt Context

See Step 1 for the request.

The two independent checks exercise different boundaries. The upstream experiment is a coverage measurement with its own regression assertions, separate from Solidity’s official C++ runners.

### What I did

Ran the exact combined command in the ticket README. Compared actual return bytes, return or revert status, storage and selected event traces. Added the 12 separate layout assertions and tested four intentional one-byte corruptions outside the compiler's original image.

### Why

A test can appear green while silently accepting a smaller set of input programs. Read the reviewed per-file record during the regression job to protect previously accepted inputs, rejections and completed comparisons.

### What worked

The two installed tools and `apps/evm` agreed on 1,470 curated plan comparisons. Upstream counts were 1,012 both emitting and 227 both rejecting, 25 CTK rejections and one solc exception. Of the jointly accepted cases, 886 matched, 12 passed layout checks, 112 reached execution limits and two had empty reference code.

### What didn't work

Early `task/evm-upstream` analysis labeled multiple accounts, stack exhaustion and invalid return-data ranges inconclusive. The final harness keys multi-account slots by account, separates exhausted resources, and distinguishes the return-data exception. No unexplained observation differences remain among completed cases.

### What I learned

Returning a section or its size directly makes the chosen encoding observable. `scripts/11-layout.mjs` checks each such result against actual image slices or spans. Section metadata comes from the same compiler and is not an independent linker proof.

### What was tricky to build

Source-only acceptance is a different experiment from executing standard bytecode. All 1,265 files appear in the record. A solc exception is reported separately from its explicit source rejections.

### What warrants a second pair of eyes

The large source and runtime size cases use the assembler limit. These results do not imply deployment on a public chain. The 112 bounded-out executions remain unproven.

### What should be done in the future

Review the complete remote checkpoint before final handoff. Preserve the source SHA and fixture metadata when refreshing the suite.

### Code review instructions

Read `sources/qualified.txt`, `sources/upstream-results.txt`, `sources/final-comparison.txt` and `sources/controls-results.txt`. See the ticket README for the exact data preparation and local Gate invocation.

### Technical details

The independent controls changed SUB to ADD, REVERT to RETURN, SSTORE to TSTORE and LOG1 to LOG0. The app suite also detected a planted SUB fault. The agent restored that change before sign-off.

## Step 6 — Account for bounded runs and publish the full technical report

The qualification harness and per-file coverage check were committed as `4b70328`. The full report is in the ticket and in the go-go-parc vault. The vault main branch contains exactly the intended new article in commit `8e3493c973d000a6146724b629c5a7d840acea5e`.

### Prompt Context

See Step 1 for the request.

The requested style is a standalone technical explanation, with a reproducible account of what the tests cover.

### What I did

Instrumented the 112 resource-limited runs by outcome pair. Reran `CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites task/evm-upstream`. Wrote the 12-section report, then reviewed it for prerequisites and reconciled the tables using `scripts/12-article.py`.

### Why

Knowledge of a VM error category can distinguish a skipped experiment from a real semantic difference. An article that describes a successful compiler must also say what remains uncertain.

### What worked

Both sides hit resource limits in all 112. 65 pairs ran out of gas, 11 overflowed the gas calculation and eight ran out of stack on both sides. The other 28 reached different limits. In the vault, `git push origin HEAD:main` and `git ls-remote origin refs/heads/main` agreed on the full hash above. `docmgr doctor --ticket CTK-EVM-001 --stale-after 30` passed.

### What didn't work

Before reviewing the article, the opening assumed the reader knew Yul and gas, and the main results did not distinguish the 28 different resource limits. Added those explanations. No execution checks failed on the final resource report.

### What I learned

The five plan comparison and the upstream run have different denominators. The article keeps them separate and labels the direct Solidity output as an additional control.

### What was tricky to build

Only the YAML metadata differs in the vault copy. `scripts/12-article.py` checks every coverage row and all compiler measurement rows against the files in sources/ before producing the article on standard output.

### What warrants a second pair of eyes

Interpret comparisons as isolated invocations in Geth’s default environment. A public chain, constructor state shared across transactions and complete fork-specific fixtures were not part of the run.

### What should be done in the future

Record the final checkpoint outcomes. Report any unrelated failure without turning a partial run into a complete pass.

### Code review instructions

Read the `design-doc/02-*` article and compare `sources/resource-pairs.txt`. The corresponding vault path is `Research/2026/12/14/ARTICLE - Compiling Yul to Ethereum bytecode with word SSA and stack scheduling.md`.

### Technical details

The vault file has 856 lines and 80,038 bytes. The prior vault head was `7990e64`. The two untracked items in Research/2026/11/26 were left untouched. Only the vault was pushed.

## Step 7 — Correct the Gate snapshot and prepare the integration PR

The article and measurement checks are recorded in `81ea86b`. The cross-architecture run found a missing planner expectation. The corrected focused remote Gate verdict passed at `983275b`.

### Prompt Context

See Step 1 for the request.

The next request was “ok, open a PR”. The branch includes the architecture work preceding this ticket. The PR targets main and includes the integrated branch, not a second copy of the earlier Halide and miniKanren work already on main.

### What I did

Inspected `npm run -s gate -- log r6623 test/tools/gate@x64`. Regenerated with `npm run -w tools/gate plans:update` and compared the JSON to the previous revision. Removing just the new EVM strings and family keys yielded exactly the previous plan.

### Why

The planner keeps a fixture so changes in the tests scheduled for a compiler cannot pass unnoticed.

### What worked

`npm run -s gate -- test --task CTK-EVM-001 --base ac318f2 --suites test/tools/gate,test/apps/evm,typecheck/apps/evm` passed under r6698. Each EVM mode passed 27 tests on each host. The Gate suite passed 285 tests with five skipped. Type checking passed.

### What didn't work

`npm run -s gate -- checkpoint --base ac318f2 --task CTK-EVM-001` initially reported `the plans differ from fixtures/plans.json in 47 places` on r6623. After fixing the fixture the same command submitted r6700, superseding the earlier checkpoint. `git diff --check origin/main...HEAD` also found trailing whitespace on line 33 and a final blank line in the original architecture review, removed before submission.

### What I learned

The added families are `test/apps/evm` and `typecheck/apps/evm`. No existing family or test minimum changed in the fixture refresh.

### What was tricky to build

Keep the separate JS rerun, the workspace checks and the full PR verdict distinct. An in-progress checkpoint has no final verdict.

### What warrants a second pair of eyes

Review the new planner families, the compiler entry point and both EVM test files. Check the open coverage limits in the report.

### What should be done in the future

Use a clean worktree of the submitted commit for the PR event. Publish its actual status with the PR.

### Code review instructions

Read `sources/recheck.txt` for the focused pass, `sources/plan-failure.txt` for the diagnostic, and `sources/final-plan.txt` for the committed change scope.

### Technical details

The commit being prepared also records the focused result and these notes. Subsequent PR evidence can be added to the PR description without changing tested source files.
