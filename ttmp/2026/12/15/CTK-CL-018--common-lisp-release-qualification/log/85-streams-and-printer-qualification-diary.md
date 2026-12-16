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
