---
Title: Streams and printer qualification diary
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md
      Note: Implementation plan and qualification criteria
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/85-initial.txt
      Note: Partial caller log through PRINT.SYMBOL.RANDOM.3
ExternalSources: []
Summary: Reproduce archived stream, printer and format cases across the reader, runtime and condition system.
LastUpdated: 2026-12-16T01:03:18.071389881-05:00
WhatFor: Identify and audit source changes, regression cases, unsuccessful attempts and commits.
WhenToUse: Before repeating an upstream observation or assessing unresolved discrepancies.
---

# Streams and printer qualification diary


## Step 1 — Read the live RT results and set the review boundary before implementation

The first inspection separates mistaken condition fields from failures to reconstruct an object. The refreshed [qualification guide](../design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md) describes the release experiment. My [applied guide](../reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md) follows the application's stream and printing paths at `1821c24`.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assignment.** Own stream and printer discrepancies from the first original chapter replay. The coordinating branch owns ticket publication, aggregate claims and other chapters.

### What I did

Created the separate `ctk-cl/018-streams` worktree and two docmgr documents. Read the first I/O log, the independent parser, the pinned printer helper, prior implementation history and the relevant HyperSpec pages linked in the reference. The initial failure snapshot ends immediately before execution of `PRINT.SYMBOL.RANDOM.4`.

### Why

The original Lisp predicates inspect data and replay printed output in a fresh standard readtable. Local checks based on a JS exception message or a writer and reader with identical dynamic bindings miss these errors.

### What worked

The offline installation added 40 packages. `docmgr status --summary-only` located the worktree root. The partial ledger at the capture point reported 1,360 completions, 1,353 successes and seven failures in the I/O selection, including 800/803 stream successes. The live log subsequently added `PRINT.SYMBOL.RANDOM.4` as another failure.

### What didn't work

The initial `git status -sb` attempted to enter the worktree before creation. The tool reported `Rejected("Failed to create unified exec process: No such file or directory (os error 2)")`. I located the base with `git worktree list` and added the worktree. Two source searches used unmatched zsh globs. `rg -n 'make-(broadcast|concatenated|two-way|echo)-stream|pprint-dispatch' apps/common-lisp/test/*{stream,pretty}*` reported `zsh:1: no matches found: apps/common-lisp/test/*pretty*`, and `rg -n 'invert|INVERT|readtableCase|READTABLE-CASE|caseMode' apps/common-lisp/src/{reader*,world}` reported `zsh:1: no matches found: apps/common-lisp/src/reader*`. I used `apps/common-lisp/test` and `apps/common-lisp/src/world` instead.

### What I learned

The shared I/O guard originated at `d4651309`. The broad `T` condition and current-table round trip originated at `26db2a4b`. `3dcdabea` already deals with potential numbers. These checks predate the Gray stream extension.

### What was tricky to build

An incorrect stream can still satisfy `STREAM`. An actual dispatch table is a record tagged by a symbol in the session's CTK package. A useful expected type must accept positive examples while rejecting the datum.

### What warrants a second pair of eyes

Review the distinction between stream component checks and subsequent I/O, and the standard-readtable requirement for readable output.

### What should be done in the future

Write application regressions and repeat the original entries via Gate, preserving all observed failures.

### Code review instructions

Inspect the first seven full diagnostics in `sources/85-initial.txt`. Match the bound readtable in upstream `RANDOMLY-CHECK-READABILITY` with the conditional logic in `Printer.symbol`.

### Technical details

```sh
git worktree add -b ctk-cl/018-streams /tmp/ctk-cl-018-streams 1821c24
cd /tmp/ctk-cl-018-streams
tmux new-session -d -c /tmp/ctk-cl-018-streams -s cl18-streams-install 'npm install --offline --no-fund --no-audit >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/85-install.txt 2>&1'
docmgr status --summary-only
docmgr doc add --ticket CTK-CL-018 --doc-type log --title 'Streams and printer qualification diary'
docmgr doc add --ticket CTK-CL-018 --doc-type reference --title 'Qualifying composite streams and the Common Lisp printer'
mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/03-streams* ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/85-streams-and-printer-qualification-diary.md
mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/01-qualifying* ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/7647d9-j3/log --partial
awk '/^#gate|^TREE |^PROFILE |^CHAPTER |^RESULT .*","fail",/ {print} /^START PRINT.SYMBOL.RANDOM.4$/ {print;exit}' /home/manuel/.cache/ctk-gate/gated/local-jobs/7647d9-j3/log > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/85-initial.txt
tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/auxiliary/printer-aux.lsp | grep -i -A83 '^(defun randomly-check-readability'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md --file-note 'apps/common-lisp/src/world/streams.ts:Direction queries and composite stream construction' --file-note 'apps/common-lisp/src/world/pretty.ts:Ownership of the dispatch table entries' --file-note 'apps/common-lisp/src/world/printer.ts:Readtable-sensitive symbol emission' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs:Original registered tests and chapter observations'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/85-streams-and-printer-qualification-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md:Implementation plan and qualification criteria' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/85-initial.txt:Partial caller log through PRINT.SYMBOL.RANDOM.3'
```

## Step 2 — Restore direction errors, pretty table types and readable symbol identity

**Commits** `5c25301` documents the first diagnosis and `0296b26` includes both application changes and tests. A controlled registration experiment then exposed a separate persistent printer-table mutation.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

I added Gate suite `cl/qual-printing`, reran its 51 prior cases plus three new regressions and corrected the resulting defects. I reused the existing stream direction query, tagged table type, and ordinary symbol escaping path. The design supplement now includes the next printer cases and the controlled order experiment.

### Why

Successful stream direction tests should retain the existing dispatch paths. A failing constructor needs an expected type that a Lisp handler can inspect. An active readtable alone cannot check whether a readable symbol spelling survives a standard reader.

### What worked

Gate `e203bd0ef4665985` reported typecheck and 54 unit tests in each checks mode. The matrix includes all four readtable modes times the three print cases and eight symbol names. In the isolated dispatch experiment `PPRINT-FILL.4` returned its own registered symbol on the first call and `NIL` after the invalid write. The selector now chose `IDENTITY` in the captured initial table.

### What didn't work

On `0848de6383ce3c81`, `cl/qual-printing` reported `checks-off 51 (3 failed)`. The stream error was `Error: streams.lisp:577: expected an output stream` and the handler type assertions returned `[1n,1n,1n,5n]` rather than `[5n,5n,5n,5n]`. The new symbol matrix also had a missing closing parenthesis, `Error: printing.lisp:624: missing )`. I fixed the test expression before rerunning. A passing symbol test after this correction must be read with the original archived failures, since its first run stopped during parsing.

`cl/print-effects` on `d28c00f65d4621e1` exited with `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:` with actual `{ before: true, priority: false, after: false }`. See `sources/86-before-log.txt` for both complete observations. Earlier exploratory paths in `rg -n 'function isReal|typeFault\\(.*REAL|\\(.*REAL.*[)]' apps/common-lisp/src/world/{arithmetic,numbers,number-ops,types,primitives}.ts` included `rg: apps/common-lisp/src/world/numbers.ts: No such file or directory (os error 2)` and the same diagnostic for `number-ops.ts`. `rg -n 'FORMAT.F.5|FORMAT.F.8' ttmp/2026/12/*/CTK-CL-*/{sources/*.tsv}` reported `zsh:1: no matches found: ttmp/2026/12/*/CTK-CL-*/{sources/*.tsv}`. Searching existing directories with `--glob '*.tsv'` worked.

### What I learned

A fresh set of special bindings can still refer to the previously mutated table. The prior case supplied a local table variable but never passed it as the fourth argument.

### What was tricky to build

The Gate runner registers all 21,830 names even for the three-call sequence. Its recorded symbols and Lisp predicates matter. The abbreviated diagnostic sequence is deliberately excluded from the full ledger.

### What warrants a second pair of eyes

Check the direct nominal type extension for dispatch defaults, the preexisting stream operational errors, the basename escaping rule, and the two dispatch observations in the diagnostic log.

### What should be done in the future

Check every priority independently of table size, restore precise mode errors, and test the structural output and numeric widths recorded in the additional guide section.

### Code review instructions

Compare `85-before-log.txt` with `85-cases-log.txt`, then search `86-before-log.txt` for `DISPATCH` and `OBSERVE`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/qual-printing; npm run -s gate -- unlink 85-streams.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp; npm run -s gate -- unlink 85-streams.local.ts
grep -E '^RESULT \["(PRINT-STRUCTURE.1|SET-PPRINT-DISPATCH.ERROR.4|PPRINT-FILL.4|PPRINT-NEWLINE.ERROR.1|PRINT-UNREADABLE-OBJECT.(2|3)|FORMAT.R.8|FORMAT.D.28|FORMAT.D.29|FORMATTER.O.29)","fail",' /home/manuel/.cache/ctk-gate/gated/local-jobs/7647d9-j3/log > ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/86-observations.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/86-print-effects.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-effects && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-effects; npm run -s gate -- unlink 86-print-effects.local.ts
```

## Step 3 — Isolate persistent priority effects and recover the interrupted FORMAT suffix

**Commits** `78bf1a7` documents the diagnostic and `8131fa1` checks the arguments and fixes the field lower bounds. I followed the before and after observations with a separate SBCL comparison.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

Validated real priorities independently of table length, returned finite keyword member types for mode errors, preserved structure identifiers under PRINC, and handled the bodyless unreadable marker separators. Added one exact minimum calculation for integers and object fields. Replayed the interrupted printer suffix and isolated generation of tiny values from the real-value formatter.

### Why

An omitted argument, a negative lower bound and a positive request for storage are distinct conditions even when a single parameter occupies that position. The latter still has the same resource check. The suffix probe saves repeating all earlier random tests to learn whether another case interrupts evaluation.

### What worked

`5c562eef74606baf` reported typecheck and three successful observations. The original `IDENTITY` selection no longer appeared. `23ddec36a18c9cf6` reported typecheck and 58/58 both modes. The suffix started with `FORMAT.A.58` returning its registered symbol, then completed 1,164 observations, including seven discrepancies. The differential probe `571a1becfee21f83` used the same Lisp source in both implementations. See `87-before-log.txt`.

### What didn't work

The initial full I/O job `7647d9-j3` stopped at `FORMAT.A.58` with `/rt.lsp:9402: <eval>:0: FORMAT field exceeds string length limit`, after 2,338 completions and 118 mismatches. An original form requested `~-100000000000000000000a`. The separate float probe observed `FLOATING-POINT-UNDERFLOW` during `EXP` at both tested offsets for both least-positive floats. I sent the report and the reproduction to the arithmetic owner. The decision to count printer mismatches remains independent of that fix.

Minor inspection issues included `ls .gate.d/*local.ts` reporting `zsh:1: no matches found: .gate.d/*local.ts` after unlink, and `rg -n 'formatCompiler|FormatPlan|FORMAT graph|~:@>' apps/common-lisp/{README.md,src/index.ts,test,docs}` reporting `rg: apps/common-lisp/docs: No such file or directory (os error 2)`. The API reference lives in the app README. The query `rg -n "case '\\\\n'|case '\\n'|case '%'" apps/common-lisp/src/world/format.ts` reported `rg: the literal "\\n" is not allowed in a regex`, so I used source ranges instead.

### What I learned

A correct two-argument dispatch method does not receive a call if its entry was erroneously replaced by a one-argument function. Seven remaining suffix discrepancies concentrate in nested literal blanks, a callback argument and single-segment justification. SBCL and the original expectations differ on several narrow decimal fields.

### What was tricky to build

The registration runner validates the same symbol names even when executing a selective experiment. A clean Gate exit for the suffix still recorded incorrect Lisp results. The ledger remains separate.

### What warrants a second pair of eyes

Inspect the ordered output of `86-effects-log.txt` and the `OBSERVE` lines in `86-suffix-sample.txt`. Verify the positive allocation limit and the behavior of a negative bignum in the local regressions.

### What should be done in the future

Resolve the seven remaining discrepancies, evaluate the zero-width numeric cases and replay both complete chapters without resetting shared state.

### Code review instructions

Inspect the code of `Formatter.params`, `minimum`, `Pretty.mode`, `CTK:UNREADABLE` and the original `SET-PPRINT-DISPATCH` form. The arithmetic owner can rerun `cl/print-fields` before merging any numerical changes.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/7647d9-j3/log --partial
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/86-print-effects.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-effects,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-effects,typecheck/apps/common-lisp; npm run -s gate -- unlink 86-print-effects.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/86-print-effects.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-suffix && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-suffix; npm run -s gate -- unlink 86-print-effects.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp; npm run -s gate -- unlink 85-streams.local.ts
grep -E '^OBSERVE .*false,|^SUFFIX|^#gate|^TREE|^REGISTERED|^DIGEST|^OBSERVE \["FORMAT(TER)?.A.58"' /home/manuel/.cache/ctk-gate/gated/local-jobs/bb0488-j2/log >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/86-suffix-sample.txt
```

## Step 4 — Compile fill breaks into the format plan and verify the chapter prerequisites

**Commits** `7b90dcd` adds focused measurements, `d71ab70` lowers implicit breaks and repairs field geometry, `26117b1` merges `1621685` for the real exponential cases, and `1a2b272` runs the original reviewed SBCL entries with a shared extraction policy.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

Moved implicit fill decisions to matched logical blocks. The compiler emits the existing fill directive with a zero-width span. Added controls for nested loops, conditionals, skipped blanks, tab sizes, positive and negative fields, the distinction between omitted and explicitly zero digits and a single right-aligned segment. Repeated the controlled invalid-priority experiment and all 1,164 suffix observations. Added a direct reference replay, ran the focused tests on both hosts, and compared the streams chapter with the same chapter after running files.

### Why

A runtime-only flag did not travel to recursively interpreted loop controls. A break should reach the same tape as a handwritten directive. Loading the file chapter is separately necessary to test stream predicates on a real open stream.

### What worked

Gate `0a9c893791446281` completed the two diagnostics. All seven suffix discrepancies cleared. Gate `f633121c147e2621` passed 61 unit tests in both modes and the typecheck. Remote `r8775` passed all four items on tree `b7e3c4236d3419e6`, including both modes on each architecture. The uu comparison retained all eight tiny results. Gate `a6ac26ccfac300d9` matched all 890 file and stream entries in VM and native. SBCL `2.2.9.debian` ran 14 original archived names, returning five successes and nine disagreements, including the five disputed narrow fields for which CTK follows the width rules.

### What didn't work

In `6bc56f67576ea5d4` selecting only streams and printer, `INPUT-STREAM-P.4`, `OUTPUT-STREAM-P.4`, `OPEN-STREAM-P.3` and `OPEN-STREAM-P.5` each reported `#<FILE-ERROR> [FILE-ERROR]` on both backends. The selective driver excluded `ENSURE-DIRECTORIES-EXIST.8`, which creates `scratch/`. I retained the running attempts and started a new longitudinal check on `278db3af04d7bb4f` with the file prerequisites in both modes.

Two source lookups used incorrect archive names. `tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/printer/format/format-justification.lsp` and `tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/files/files.lsp` both printed `Not found in archive` and `tar: Exiting with failure status due to previous errors`. `tar -tzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz` located `printer/format/format-justify.lsp` and `files/ensure-directories-exist.lsp`.

### What I learned

The same suite can register every name without installing a runtime side effect needed for a later observation. Correct order is an observable test precondition. The paired experiment establishes this independently of the initial I/O log.

### What was tricky to build

On the laptop the matching worker is identified by the local job directory, not its local r1 label. I kept the job paths and Gate trees adjacent to their diagnostics and recorded both modes individually.

### What warrants a second pair of eyes

Review the archived comparison against the fixed and exponential clauses of the HyperSpec, especially the distinction between an original discrepancy and a documented implementation decision. Check that `insertFill` never changes raw token records or affixes.

### What should be done in the future

Finish both original and corrected combined chapter executions. Preserve their individual digests and join the matching identities outside the worker.

### Code review instructions

Start at `format-plan.ts` and `test/format-plan.test.ts`. Follow the same `~:_` handler for both representations. Inspect `88-context-native.txt` for the exact invocation counts. See the sample from the uninterrupted suffix run in `86-suffix-fixed-sample.txt`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/86-print-effects.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-suffix,cl/print-effects && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-suffix,cl/print-effects; npm run -s gate -- unlink 86-print-effects.local.ts
grep -E '^OBSERVE .*false,|^SUFFIX|^#gate|^TREE|^REGISTERED|^DIGEST|^OBSERVE \["(FORMAT(TER)?.A.58|FORMAT.LOGICAL-BLOCK.(22|25|27|28|29)|FORMAT./.17|FORMAT.JUSTIFY.8)"' /home/manuel/.cache/ctk-gate/gated/local-jobs/c0bcf8-j3/log >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/86-suffix-fixed-sample.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp; npm run -s gate -- unlink 85-streams.local.ts
git merge --no-edit 1621685
npm run -s gate -- plan test --base 1821c24 --suites cl/rt-vm-printing,cl/rt-native-printing && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/rt-vm-printing,cl/rt-native-printing
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,cl/print-fields,typecheck/apps/common-lisp && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1821c24 --no-supersede --suites cl/qual-printing,cl/print-fields,typecheck/apps/common-lisp; npm run -s gate -- unlink 85-streams.local.ts; npm run -s gate -- unlink 87-fields.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8775 cl/print-fields@x64 --tail 60 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-uu-fields.txt 2>&1; tail -26 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-uu-fields.txt|cut -c1-180
npm run -s gate -- plan test --base 1821c24 --suites cl/rt-vm-streams,cl/rt-native-streams && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/rt-vm-streams,cl/rt-native-streams
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/c118dc-j2/log --save 88-context-vm
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/c118dc-j3/log --save 88-context-native
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/88-oracle.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-oracle && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-oracle; npm run -s gate -- unlink 88-oracle.local.ts
npm run -s gate -- plan test --base 1821c24 --suites cl/rt-vm-printing,cl/rt-native-printing && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/rt-vm-printing,cl/rt-native-printing
```

## Step 5 — Restore a nested printer and probe the decimal carry at a width boundary

The file and stream control is in `09e1a9b`. Commit `166c444` adds an independent cold-image observation. The long ordered groups still run with the implementation they captured before the decimal carry experiment.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

I read the existing image checks before choosing a new case. I saved a formatter containing an iteration and a fill break together with a custom print table and a Lisp callback. I closed the writer, restored the image, collected the heap and rendered the same two symbols at two margins. Then I extended the SBCL and CTK driver to include carries and scales next to the disputed `FORMAT.E.6` case. I documented the result and the derivation of the carry criterion before modifying the runtime.

### Why

A saved plan should consult current special bindings and each callback should run once per value. The width experiment tests an independent property. A numeric string can round to the intended magnitude yet violate the directive's explicit scale, and that difference can prevent detection of a real exponent overflow.

### What worked

The [restoration suite](../sources/87-restored.txt) passed 62 tests in each local checking mode and the typecheck. The wide and narrow renders made two calls each. The table retained its nominal type, including when inspected using the expected type of a new Lisp error. The [first carry probe](../sources/87-carry-log.txt) and [scale extension](../sources/87-scale-log.txt) completed on both implementations. The latter reproduced the missing overflow in CTK and SBCL with `~6,,1,1,'*e` and `9.9999e9`.

### What didn't work

Before the correction both implementations printed `10.e+0` for `~6e` and `9.9999`. CTK returned `1.0e+1` when a single fractional place was specified. SBCL printed `10.0e+0`. The first remote run `r8814` had two outcomes and a [queued AArch64 item](../sources/87-restored-queue.txt) when I moved to the next check.

I tried `tail -3 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/14-hosts.txt|cut -c1-100` in the CL-018 worktree. It reported `tail: cannot open 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/14-hosts.txt' for reading: No such file or directory`. I repeated the check in the correct CL-017 worktree. `tail -5 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-{carry,restored-hosts}.txt|cut -c1-155` reported `tail: option used in invalid context -- 5`, and `tail -n 5` with the same files worked.

### What I learned

The typed dispatch table, callback closure and formatter source already survive restoration. Their current layout need not appear in the image. The arithmetic probe shows why a reference implementation is an observation and why the scale must be checked independently against [CLHS 22.3.3.2](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm).

### What was tricky to build

The shorter and longer exponent can each change how much space remains for an optional zero. An input near the scale boundary exercises a different path from a value with an exact one-digit coefficient.

### What warrants a second pair of eyes

Follow `test/format.test.ts` from `writer.close()` to the first render in the restored session. Compare the `~6e` and `~6,1e` rows in the two captured logs before reviewing the carry rule.

### What should be done in the future

Apply the same single-rounding carry rule to both precision paths. Rerun the original fixed-point and exponential cases without conflating the two qualification trees.

### Code review instructions

The applied guide describes the precondition and integer bound under “Normalize the rounded coefficient before deciding field overflow”. The following commands were submitted through Gate from tmux. The diagnostic and scale probes print both implementations' answers even when they differ.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp; npm run -s gate -- unlink 85-streams.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp; npm run -s gate -- unlink 85-streams.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8814 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-restored-queue.txt 2>&1; tail -26 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-restored-queue.txt|cut -c1-180
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/printer/format/format-e.lsp | sed -n '330,462p'
```

## Step 6 — Normalize once and distinguish the original random test from its exact replay

Commit `78c1745` unifies the compact and explicit exponential rounding branch. I also recorded all the original real-field results and retained the specific arguments of a new discrepancy in a paired, deterministic reproducer.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

I replaced the separate exponent check with a digit-length test on the exact rounded coefficient. The only overflowing coefficient is the power of ten at the scale boundary. I removed the last zero and adjusted the exponent, then evaluated whether an optional zero or overflow marker now fits. I tested the same normalization through the exponential branch of `~G`. I ran the 56 fixed and 26 exponential RT names on each engine and brought their evidence into the ticket. When the random `FORMAT.E.26` case differed, I reran the actual two inputs with a direct integer checker.

### Why

Each operation has a different observer. The original RT suite compares a decimal string against a fraction supplied by `RATIONALIZE`. The direct check asks which decimal coefficient rounds the exact input at those positions. A third observation checks whether changing the execution engine alters a fixed answer.

### What worked

[The local Gate run](../sources/87-rounded.txt) passed typecheck, both modes of 63 tests and the paired field driver. I added the `~G` assertion after the local snapshot and confirmed the updated tests on [uu](../sources/87-precision-x64.txt). The [field-group collections](../sources/87-decimal.txt) each reached their last name. In the archived native selection all 82 observations invoked generated code. The [deterministic session comparison](../sources/87-frozen-log.txt) verified both exact results on both backends.

### What didn't work

The original comparisons report 76 matches in [VM](../sources/87-decimal-vm.txt) and 77 in [native](../sources/87-decimal-native.txt). On both, `FORMAT.F.5`, `FORMAT.F.8`, `FORMAT.F.45`, `FORMATTER.F.45` and `FORMAT.E.6` disagree on available space for a zero digit. The extra VM failure was `FORMAT.E.26`, whose failure packet ended with `"420779637556376" "420779637556377" NIL` and `"6902395" "6902396" NIL`. The [second remote run](../sources/87-precision-queue.txt) was also waiting for the ARM64 reservation when I finished the deterministic probe.

### What I learned

Both stored binary inputs fall below the corresponding decimal midpoint. The simpler round-tripping fractions fall above. SBCL, CTK VM and CTK native select the exact nearest coefficients. Altering `FORMAT` to use `RATIONALIZE` would introduce a different source of rounding error. The guide gives each significand, binary exponent and exact quotient calculation.

### What was tricky to build

The randomized case returns no trace when it passes. Only a replay on the original fixed arguments compares implementation choices for identical inputs. I kept the original VM failure separate from the subsequent successful direct checks. Neither group contributes additional names to the chapter denominator.

### What warrants a second pair of eyes

Read `auxiliary/printer-aux.lsp` under the pinned archive and compare its input to the fractions inspected by `87-fields.lisp`. Then check the two signed remainders in `87-fields.mjs`. The coefficient script is scoped to these two positive samples.

### What should be done in the future

Complete the remaining ordered groups, compare by exact name and keep their tree identities separate from this change. Collect the outstanding ARM64 jobs when Gate finishes them.

### Code review instructions

Check `format-numbers.ts` and its direct tests first. Then read the `DECIMAL` markers at the end of the focused RT logs, followed by `COEFFICIENT-CHECK` in the deterministic probe.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields,cl/qual-printing,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields,cl/qual-printing,typecheck/apps/common-lisp; npm run -s gate -- unlink 87-fields.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/86-print-effects.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-decimal-vm,cl/print-decimal-native && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-decimal-vm,cl/print-decimal-native; npm run -s gate -- unlink 86-print-effects.local.ts
npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp,cl/print-fields && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp,cl/print-fields
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8818 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-precision-queue.txt 2>&1; tail -26 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-precision-queue.txt|cut -c1-180
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8818 cl/qual-printing@x64 --tail 18 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-precision-x64.txt 2>&1; tail -26 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-precision-x64.txt|cut -c1-180
grep -E '^#gate|^TREE|^REGISTERED|^DIGEST|^OBSERVE |^DECIMAL' /home/manuel/.cache/ctk-gate/gated/local-jobs/3f1016-j2/log >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-decimal-vm.txt
grep -E '^#gate|^TREE|^REGISTERED|^DIGEST|^OBSERVE |^DECIMAL' /home/manuel/.cache/ctk-gate/gated/local-jobs/3f1016-j3/log >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-decimal-native.txt
tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/auxiliary/printer-aux.lsp | rg -n -i -A46 'round-ratio-to-n-digits'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md --file-note 'apps/common-lisp/src/world/format.ts:FORMAT control execution and callbacks' --file-note 'apps/common-lisp/src/world/format-plan.ts:Lower implicit fill opportunities into existing layout operations' --file-note 'apps/common-lisp/src/world/format-numbers.ts:Exact decimal coefficient rounding and exponent overflow' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/86-print-effects.mjs:Controlled RT experiments for priority mutations and floating-point output' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/87-fields.lisp:Same finite input fields on CTK and SBCL' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/88-compare.py:Join original ordered outcomes across modes without substituting answers'
python3 - <<'PY'
from pathlib import Path
def observations(label):
    sections = {}
    for line in Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-' + label + '-log.txt').read_text().splitlines():
        if line in ('SBCL', 'CTK'):
            batch = sections[line] = []
        if line.startswith('FIELD '):
            batch.append(line)
    return sections['SBCL'], sections['CTK']
before_s, before_ctk = observations('scale')
after_s, after_ctk = observations('rounded')
print('SBCL', len(after_s), 'changed', sum(a!=b for a,b in zip(before_s,after_s)))
print('CTK', len(after_ctk), 'changed', sum(a!=b for a,b in zip(before_ctk,after_ctk)))
for old,new in zip(before_ctk,after_ctk):
    if old!=new: print(old, '=>', new)
PY
```

## Step 7 — Measure the difference between native function entry and generated execution

The decimal comparison and fixed rounding checks are in `8f55b8d`. While examining the chapter logs, I found ten successful native printer entries with no recorded invocations. I inspected the original forms and executed the same twelve names under the native region observer.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

I read `native-abi.ts`, `native-transfer.ts`, `native.ts` and `machine.ts` alongside the existing native-transfer tests. I extended the ticket driver with the `services` selection. It records the requests and compares the invocation and region counts to the observer events for each registered symbol.

### Why

A release record should distinguish a function linked for native execution from an observation that actually invoked the target. An assertion requiring a generated invocation for a bare global reference would discard a supported service-only path.

### What worked

[All twelve entries passed](../sources/88-services-log.txt). The ten direct variable references each requested global lookup and completion without generated code. The two `NOTNOT` controls each had one generated invocation. The [initial diagnostic VM group](../sources/88-main-vm.txt) also completed. The printer chapter matched 2,393 of 2,398 entries. The four additional stream failures were the previously isolated scratch directory prerequisite.

### What didn't work

`rg -n 'backend|class Native' apps/common-lisp/src/native*.ts |head -33` reported `zsh:1: no matches found: apps/common-lisp/src/native*.ts`. The files are under `apps/common-lisp/src/world/`. I corrected that path and verified the actual implementations before writing the probe.

### What I learned

The program counter can already point at an operation that must be handled by the machine. In that case the transfer plan provides an immediate request without an exchange with generated code. The request record is still observable.

### What was tricky to build

The event names refer to the destination service. The `invoked` flag reports the preceding generated work. The two controls each report a `global` request with a true flag, followed by two immediate requests. This does not make global lookup a generated implementation.

### What warrants a second pair of eyes

Compare `PRINT-ESCAPE.INIT.1` and `PRINT-LEVEL.INIT.1` in the event log and the original test file. Review the distinction between `native.entries`, `native.regions` and `native.invocations` in `Machine.drive`.

### What should be done in the future

Confirm the zero-invocation names on both native printer runs. Keep the joined native counts and original statuses visible.

### Code review instructions

Use the `cl/print-services` probe. It runs the original RT predicate and checks consistency of the current event stream. It does not assert a fixed generated instruction sequence.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/a96e6a-j2/log --save 88-main-vm
tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/printer/print-lines.lsp |rg -n -i -A6 'print-lines\.1'
tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/printer/printer-control-vars.lsp |head -87
sed -n '84,123p' apps/common-lisp/src/world/native-transfer.ts
sed -n '35,53p;86,108p' apps/common-lisp/src/world/native-abi.ts
sed -n '690,716p' apps/common-lisp/src/world/machine.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/86-print-effects.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-services && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-services; npm run -s gate -- unlink 86-print-effects.local.ts
grep -E '^#gate|^TREE|^REGISTERED|^DIGEST|^OBSERVE |^SERVICE' /home/manuel/.cache/ctk-gate/gated/local-jobs/3314a5-j2/log >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/88-services-log.txt
```

## Step 8 — Follow the same rounding boundary through the ordered chapter groups

The immediate-service experiment and first diagnostic ledger are in `4f20612`. I kept the original run trees separate when extracting the corrected VM group and the diagnostic native group. Each supplied new fixed examples of the same decimal midpoint effect.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

I ran `03-ledger.py` after each `END` marker and retained the metadata, names, statuses and full failure packets. I extended `87-fields.lisp` with the exact new values from each packet and executed the same independent comparison on SBCL, VM and native. No further production-source edits were needed.

### Why

A single success for a randomized entry is weak evidence about a previously failing argument. Replaying each logged argument identifies whether the new failure has the same mechanism, while retaining the result of the actual chapter run.

### What worked

The [complete VM run with the prerequisite](../sources/88-qualified-vm.txt) matched 3,282 of 3,288 and passed every file and stream test. The [diagnostic native run](../sources/88-main-native.txt) recorded 3,191 matches in 3,201. The [first additional replay](../sources/88-coeff-vm-log.txt) checked all three inputs then known. The [next replay](../sources/88-coeff-native-log.txt) checked all six from the three failing executions and all rendered the exact nearest digits.

### What didn't work

The VM group returned `"3663588" "3663589" NIL` for the new `FORMAT.E.26` sample. The diagnostic native group reported three pairs differing in the last place, `"554732749069020" "554732749069021"`, `"152856" "152857"` and `"1053698" "1053699"`. It also had the same four scratch pathname failures as the diagnostic VM group. The five reviewable width disputes appeared in both of these runs.

### What I learned

Both returned the same packet type for the randomized test, with different input lists. The direct comparison isolated all six observed cases from the random generator. In these cases the fraction selected by `RATIONALIZE` lies above a decimal midpoint and the exact argument lies below it.

### What was tricky to build

The native diagnostic has exactly 3,191 archive matches and 3,191 observations with a generated invocation. The ten missing from the second count are ten passing printer controls. The two sets with equal counts are different.

### What warrants a second pair of eyes

Follow `88-main-native.json` and `88-qualified-vm.json` to the corresponding argument list in `87-fields.lisp`. Compare the bit decompositions and integer coefficients with `88-coeff-native-log.txt`.

### What should be done in the future

Finish the corrected native selection and the comparison of all six ordered exports. Keep the unseeded observations distinct from the later full release tree.

### Code review instructions

The original observations used the Gate commands in Step 4. The commands below extract their results and launch only the fixed-argument probes.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/d5078f-j2/log --save 88-qualified-vm
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/a96e6a-j3/log --save 88-main-native
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
rg '^RESULT .*","fail",0,' /home/manuel/.cache/ctk-gate/gated/local-jobs/a96e6a-j3/log|wc -l
```

## Step 9 — Join all six ordered exports and separate a subnormal reader difference

Commit `701a18f` retained the first paired groups and six exact samples. The final native collection completed at every original identity. The file and stream prerequisite now has the same status on both engines as on its 890-entry control.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

I derived the final native ledger from its complete raw log. I built [a comparison script](../scripts/88-compare.py) over the six saved exports, the 14 original SBCL statuses, the paired carry observations and the post-change fixed and exponential selection. I added the three samples from the last native failure packet to the exact arithmetic fixture. A comparison between the two literal readers required explicitly constructing one binary input.

### Why

The joined numbers need to distinguish repeated names, changes of registration order, different release trees and responses to random arguments. The subnormal needed a second source representation because a comparison of formatter results requires a common value first.

### What worked

[The joined records](../sources/88-comparison-log.txt) show 3,282 matches in 3,288 on each engine and no status changes between them. Both modes passed every original file and stream entry. The 2,392 printer matches are out of 2,398, including the generated `FORMATTER` names. All 27 observations from [the final fixed-input probe](../sources/88-coeff-exact-log.txt) printed the nearest digits of the exact argument on the same fractions, while the simpler fraction crossed the midpoint in every case. The ticket passed `docmgr doctor` and every local guide link resolved.

### What didn't work

The six original RT disagreements remain in [the native packet export](../sources/88-qualified-native.json) and its VM counterpart. Three additional `FORMAT.E.26` pairs ended with `6615864 / 6615865`, `1680282 / 1680283` and `954256 / 954257`. In the [decimal spelling comparison](../sources/88-coeff-all-log.txt), `9.54256e-40` first gave `COEFFICIENT 6 -39 680979 -149` in SBCL but `COEFFICIENT 6 -39 680980 -149` in CTK. The program completed, but that observation compared different inputs.

### What I learned

The exact decimal literal occupies about 680979.84 single subnormal units. The nearest value uses significand 680980. I kept the original reader output and explicitly constructed the same rounded binary value with `SCALE-FLOAT` before the comparison. Both engines and SBCL then returned `0.954256e-39`.

### What was tricky to build

The same randomized name can differ between the two chapter contexts without any change in the formatter. The comparison preserves both statuses and separates those raw observations from the deterministic reproducer. The post-carry field run has its own counts and never replaces a row of the earlier chapter job.

### What warrants a second pair of eyes

Read the `vm_to_native` and `context_to_qualified` entries of the comparison result. Check that `native_without_invocation` lists the ten original control references. Verify the last few `COEFFICIENT-CHECK` records alongside `READER` and `READER-NEAREST` on the final fixed input.

### What should be done in the future

Record the separate cross-host verdicts for the restoration and precision unit suites. The coordinated whole-registry release run remains the release-wide observation.

### Code review instructions

The input digest, Gate snapshot IDs, run order and comparison constraints are in the final section of the applied guide. The Python helper below only summarizes the already completed fixed-input job.

### Technical details

```sh
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/d5078f-j3/log --save 88-qualified-native
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/88-oracle.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-compare && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-compare; npm run -s gate -- unlink 88-oracle.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
python3 - <<'PY'
n, d = 954256 << 149, 10**45
q, r = divmod(n, d)
print('below', q, 'twice remainder', 2 * r, 'denominator', d, 'nearest', q + (2*r>d))
PY
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
python3 - <<'PY'
from pathlib import Path
import json
rows = [json.loads(row.split(' ', 1)[1]) for row in Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/88-coeff-exact-log.txt').read_text().splitlines() if row.startswith('COEFFICIENT-CHECK ')]
for engine in ('SBCL', 'vm', 'native'):
    samples = [item for item in rows if item['platform']==engine]
    matched = [item for item in samples if item['rendered']=='0.'+item['exact']['nearest'][0]+'e'+item['exponent']]
    split = [item for item in matched if [item[key]['midpoint'] for key in ('exact','rationalized')]==['below','above']]
    print(engine, len(samples), 'match exact', len(matched), 'below/above', len(split))
PY
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/88-compare.py:Join original ordered outcomes across modes without substituting answers' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/88-comparison-log.txt:Observed outcome changes by original identity' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/88-coeff-exact-log.txt:Independent decimal checks with identical binary inputs' --file-note 'apps/common-lisp/src/world/native-transfer.ts:Immediate requests for bare control-variable references'
docmgr doctor --ticket CTK-CL-018 --stale-after 30
python3 - <<'PY'
from pathlib import Path
import re
for document in [Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md'),Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/85-streams-and-printer-qualification-diary.md')]:
    links = [link for link in re.findall(r'\]\(([^)]+)\)',document.read_text()) if not link.startswith(('https://','http://','#'))]
    pending = [link for link in links if not (document.parent / link.split('#')[0]).exists()]
    print(document.name, len(links), pending)
PY
```

## Step 10 — Replay the seeded AArch64 observation on the three x64 paths

The first joined release-group analysis is in `33d4758`. The coordinator's seeded whole-registry AArch64 VM result in r8844 had two additional `FORMAT.E.26` arguments. Neither appeared in the nine earlier examples.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

I transcribed the two positive finite inputs, seven places and exponent −27 into `87-fields.lisp`. I extended the count check and submitted the same Gate diagnostic with the existing integer comparison.

### Why

The earlier random examples did not establish the observed result for the particular seeded release inputs. Replaying each new value avoids extrapolation from an unrelated sample.

### What worked

[The x64 probe](../sources/88-coeff-release.txt) passed. It compared the same fractions on SBCL, CTK VM and CTK native. The exact inputs were `14065371 × 2^-116` and `14357874 × 2^-115`. The [logged results](../sources/88-coeff-release-log.txt) returned nearest exact coefficients `1693057` and `3456532`, while the simpler fractions yielded `1693058` and `3456533`. The first nine examples still gave the same results.

### What didn't work

No failed commands in this step.

### What I learned

All eleven fixed samples cross a decimal midpoint under `RATIONALIZE`. The 33 checked output strings reflect the exact fractions of the stored inputs. This explains the two additional arguments in the original observer's failure without modifying the release runner.

### What was tricky to build

The source of the two arguments was the AArch64 VM result. The independent check runs on x64, where the paired SBCL driver is available. The guide identifies both hosts.

### What warrants a second pair of eyes

Check the last two `COEFFICIENT` rows in each platform block and compare the last two `COEFFICIENT-CHECK` entries per platform. The exponent of the scale multiplier is 34 in each case.

### What should be done in the future

Record the queued architecture-specific tests separately from the x64 field experiment.

### Code review instructions

The same Gate command now covers all eleven examples. No candidate runtime changes were made.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/87-fields.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/print-fields && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 1821c24 --no-supersede --suites cl/print-fields; npm run -s gate -- unlink 87-fields.local.ts
python3 - <<'PY'
from pathlib import Path
import json
rows = [json.loads(row.split(' ', 1)[1]) for row in Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/88-coeff-release-log.txt').read_text().splitlines() if row.startswith('COEFFICIENT-CHECK ')]
for engine in ('SBCL', 'vm', 'native'):
    samples = [item for item in rows if item['platform']==engine]
    matched = [item for item in samples if item['rendered']=='0.'+item['exact']['nearest'][0]+'e'+item['exponent']]
    split = [item for item in matched if [item[key]['midpoint'] for key in ('exact','rationalized')]==['below','above']]
    print(engine, len(samples), 'match exact', len(matched), 'below/above', len(split))
PY
```

## Step 11 — Join both final printer requests across the two target hosts

The final pending AArch64 rows reached terminal verdicts without a replacement request. The preceding eleven-input diagnostic is committed as `d2c9c8d`. Both cross-host requests used their as-submitted field inputs, so the expanded experiment remains independently identified.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

Captured the final verdicts of r8814 and r8818. Appended their scope to the [qualification note](../reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md).

### Why

A typecheck or an x86-64 pass alone cannot establish the second CPU's result. Checking carry behavior in both modes is separate from the later archive interpretation.

### What worked

[r8814](../sources/87-restored-hosts.txt) passed three items on `1984cf3a7c2ed264`, including 62 cases in each mode on both targets. [r8818](../sources/87-precision-hosts.txt) passed four items on `6fe2eb0115616da0` with 63 per mode on each, x86-64 typechecking and the reference probe.

### What didn't work

No failed commands in this step.

### What I learned

A one-worker job can wait for a larger core charge on the target host. Gate observed 3.08 for this request in [the queue explanation](../sources/87-precision-next.txt).

### What was tricky to build

Do not conflate the 102:47 and 103:40 request lifetimes with workload speed. No independent host benchmark was run here.

### What warrants a second pair of eyes

The 11-input replay and the two remote requests have different source identifiers. Keep their counts separate from the 21,828-case global qualification.

### What should be done in the future

The coordinator owns the integrated seeded run. Additional data-file readback cases are now investigated in a separate CL-020 worktree.

### Code review instructions

Inspect each Gate verdict and the tree hash, then the input evidence in step 10.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp; npm run -s gate -- unlink 85-streams.local.ts
npm run -s gate -- plan test --base 1821c24 --suites cl/qual-printing,typecheck/apps/common-lisp,cl/print-fields && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 1821c24 --no-supersede --suites cl/qual-printing,typecheck/apps/common-lisp,cl/print-fields
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r8818 >ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-precision-next.txt 2>&1; tail -26 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/87-precision-next.txt|cut -c1-180
docmgr doctor --ticket CTK-CL-018 --stale-after 30
python3 - <<'PY'
from pathlib import Path
import re
for document in [Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md'),Path('ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/85-streams-and-printer-qualification-diary.md')]:
    links = [link for link in re.findall(r'\]\(([^)]+)\)',document.read_text()) if not link.startswith(('https://','http://','#'))]
    pending = [link for link in links if not (document.parent / link.split('#')[0]).exists()]
    print(document.name, len(links), pending)
PY
```
