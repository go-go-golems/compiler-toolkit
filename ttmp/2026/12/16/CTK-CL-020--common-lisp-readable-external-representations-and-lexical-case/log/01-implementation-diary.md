---
Title: Implementation diary
Ticket: CTK-CL-020
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md
      Note: Guide and implementation contracts
    - Path: repo://ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/02-observations.txt
      Note: Unmodified baseline with char, package, graph and numeric observations
ExternalSources: []
Summary: "Baseline experiments, decisions and changes for readable Lisp output and scalar case."
LastUpdated: 2026-12-16T03:24:39.410488532-05:00
WhatFor: "Record evidence, failed commands and revisions."
WhenToUse: "When verifying the guide and each checkpoint."
---

# Implementation diary

## Step 1 — Observe the active Lisp file and reader path before changing code

The ticket starts from `8df03f66d4d36ea97b7f9d08d462e579b155c647`. A broad ANSI regression run exercises many individual stream and printer operations. It cannot establish that a character survives a real pretty-printed file, so the first experiment checks the value after closing and reopening a file. Both CTK engines lost a space and agreed on two independent symbol problems. No product code changed in this step.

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

**Assistant interpretation.** Take responsibility for the readable external representations and lexical case follow-up. The coordinator owns the review, reMarkable publication and final vault post.

**Inferred user intent.** Use defects exposed by composition to improve the compiler and its implementation discipline. Keep interoperating paths coherent and publish enough evidence to reproduce the decision.

### What I did

- Created `ctk-cl/020-readability` in its own worktree and generated the ticket with docmgr. The toolkit guide, API, design and Gate instructions reviewed in the preceding ticket were unchanged on this base.
- Inspected the closed compiler, live world, printer, reader and layout implementation. Reused the CL-018 launch pattern with a fresh host directory per run. Added a probe under [scripts](../scripts/01-round-trip.lisp) and an independent [runner](../scripts/01-round-trip.mjs).
- Extended the first test with package-qualified names in all four readtable modes and a shared list whose first element is Space.

### Why

Inspecting the characters sent to a stream separately from the value seen by READ distinguishes a layout bug from character decoding. Complementary tests hold numeric bindings constant and then deliberately change one.

### What worked

The offline install added the 40 packages. Its warning about an existing esbuild postinstall policy did not block Gate. [First observations](../sources/01-observations.txt) use the smaller original list. [Extended observations](../sources/02-observations.txt) come from the version in the ticket. The second x64 Gate test ran the VM and 4,627 generated function calls in the native mode. The result matched between engines. The disk experiment evaluated 35 radices times two radix flags and two matched float defaults without CTK numeric differences.

### What didn't work

`mkdir -p ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/ && tmux new-session -d -s 'ctk20-install' -c '/tmp/ctk-cl-020-readability' 'npm install --offline --no-audit --no-fund >ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/00-install.txt 2>&1'` reported `error connecting to /tmp/tmux-1000/default (Operation not permitted)`. The same command with tmux permission succeeded. An initial helper adaptation failed in the orchestration process with `Unable to store "o". Only plain serializable objects can be stored.` I initialized the missing per-worktree path variables before using it. An inspection of test files also reported `rg: ../../test/pretty.test.ts: No such file or directory (os error 2)`. The printing and format tests live in separate files. Piping the directory inventory through `head` ended with `ls: write error: Broken pipe` after the requested rows. For evidence I used confirmed absolute job paths.

The Gate jobs were observational. `LAYOUT 32 10`, `COLLISION T` and `TOKEN invert nil bad ("a" "MiX" "A.b")` are pre-change failures of the language behavior despite the process exiting successfully.

### What I learned

The format field tests validated a conversion through JavaScript numbers. The complete Lisp route retained signed zero and the chosen finite extremes under matched settings. Unpaired controls changed the result on SBCL as well. Other SBCL divergences include reading the symbol 1E2 as a float at base two and reporting a loss of sharing with circle printing disabled. SBCL is useful independent evidence without dictating our exact bytes.

### What was tricky to build

Use a pathname relative to a private file provider in CTK and the matching working directory in SBCL. Read exactly one value and then EOF before destructuring it. Observe syntax in a dedicated file so subsequent tests cannot overwrite the evidence.

### What warrants a second pair of eyes

Confirm that the :INVERT example involves the complete package-qualified token. Distinguish ordinary escaping under the same readtable from the standard readtable requirement on readable output.

### What should be done in the future

Submit the design for review and reMarkable upload before edits to the compiler.

### Code review instructions

Read [the second log](../sources/02-observations.txt) alongside `char-trial`, `token-trial` and `graph-trial`. Repeat the linked command to obtain independent evidence. Gate names the local request r1 for each invocation, so the source tree identifiers in the client logs distinguish the runs.

### Technical details

```sh
git worktree add -b ctk-cl/020-readability /tmp/ctk-cl-020-readability 8df03f6
docmgr status --summary-only
docmgr ticket create --ticket CTK-CL-020 --title 'Common Lisp readable external representations and lexical case' --topics frontend,testing && docmgr doc add --ticket CTK-CL-020 --doc-type design-doc --title 'Preserving Common Lisp values across the printer, files and reader' && docmgr doc add --ticket CTK-CL-020 --doc-type log --title 'Implementation diary'
mkdir -p ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/ && tmux new-session -d -s 'ctk20-install' -c '/tmp/ctk-cl-020-readability' 'npm install --offline --no-audit --no-fund >ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/00-install.txt 2>&1'
docmgr task add --ticket CTK-CL-020 --text 'Capture a shared VM, native and SBCL disk experiment using Gate and identify minimal counterexamples' && docmgr task add --ticket CTK-CL-020 --text 'Complete the HyperSpec assessment and intern guide for review and reMarkable' && docmgr task add --ticket CTK-CL-020 --text 'Keep escaped tokens intact across layout breaks without replaying Lisp writers' && docmgr task add --ticket CTK-CL-020 --text 'Adopt one scalar case policy for reader, printer, FORMAT and compiler clients' && docmgr task add --ticket CTK-CL-020 --text 'Exercise paired radix and float settings, escaped and mixed package symbols, arrays and shared objects on disk' && docmgr task add --ticket CTK-CL-020 --text 'Record both checking modes, both target hosts and chapter qualification results for the coordinator'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-probe && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-probe; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/d49dbd-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/01-observations.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-probe && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-probe; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/c80c7b-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/02-observations.txt
docmgr task check --ticket CTK-CL-020 --id qlsf && docmgr changelog update --ticket CTK-CL-020 --entry 'Confirmed lost literal Space, case collisions and incorrectly qualified symbols in the pre-change VM and native compiler. Both matched numeric profiles passed.'
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/log/01-implementation-diary.md --file-note 'ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md:Guide and implementation contracts' --file-note 'ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/02-observations.txt:Unmodified baseline with char, package, graph and numeric observations'
```

## Step 2 — Specify the boundary between syntax and formatting

The [intern guide](../design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md) now records the complete input domain, algorithms and alternatives before any product edits. Its three concrete failures are pinned to `f922ac3`, the disk observation commit. The ticket is ready for review by the coordinator.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

Read the HyperSpec rules for character pairs, readtable case, printing numbers and symbols, conditional newlines, FORMAT case, readable objects and standard I/O controls. Related the relevant implementation files to the design document. Added full implementation and verification instructions with runtime and data diagrams.

### Why

Cross-implementation output alone is insufficient. SBCL uses a named Space but the character printer rule specifies the graphic spelling. An explicit token boundary addresses that difference without changing emitted data when a line fits.

### What worked

The document doctor returned `All checks passed` and the local link check found all 22 references in the guide, index and initial diary entry.

### What didn't work

No failed commands in this step.

### What I learned

The case decision for an extended token includes its package, whereas an escaped package prefix contributes no letters. A quoted prefix is enough to isolate the existing local name policy under `:invert`.

### What was tricky to build

Keep a distinction between an escaped print under the same readtable and a readable output for the standard reader. Distinguish layout padding from blanks inside syntax while respecting ordinary PPRINT-NEWLINE behavior.

### What warrants a second pair of eyes

Review use of the existing capture when a nested Lisp method writes with *PRINT-PRETTY* temporarily disabled. Review the documented paired read-base and default-float controls.

### What should be done in the future

Wait for the coordinator to publish the design to reMarkable before starting product changes. Develop the regression tests against the original observations.

### Code review instructions

Read the baseline table followed by each decision. Start at `Printer.emit` for the literal path and `Readtable.fold` for the symbol path.

### Technical details

```sh
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md --file-note '/tmp/ctk-cl-020-readability/apps/common-lisp/src/world/printer.ts:Character and symbol spellings' --file-note '/tmp/ctk-cl-020-readability/apps/common-lisp/src/world/pretty-layout.ts:Whitespace handling at line breaks' --file-note '/tmp/ctk-cl-020-readability/apps/common-lisp/src/world/readtable.ts:Escaping and token conversion' --file-note '/tmp/ctk-cl-020-readability/apps/common-lisp/src/world/strings.ts:Source scalar classification and comparisons' --file-note '/tmp/ctk-cl-020-readability/apps/common-lisp/src/world/reader.ts:Reading tokens under dynamic numeric and case bindings' --file-note '/tmp/ctk-cl-020-readability/apps/common-lisp/src/text.ts:Generated scalar transformations' && docmgr doc relate --ticket CTK-CL-020 --file-note 'ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md:Intern implementation guide' --file-note 'ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/scripts/01-round-trip.lisp:Shared file test'
docmgr task check --ticket CTK-CL-020 --id go51 && docmgr changelog update --ticket CTK-CL-020 --entry 'Completed the design guide from the observations committed in f922ac3 and the applicable HyperSpec clauses. Ready for coordinator review and publication.'
docmgr doctor --ticket CTK-CL-020 --stale-after 30
python3 - <<'PY'
from pathlib import Path
import re
for document in [Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/index.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/log/01-implementation-diary.md')]:
    links = [link for link in re.findall(r'\]\(([^)]+)\)',document.read_text()) if not link.startswith(('https://','http://','#'))]
    pending = [link for link in links if not (document.parent / link.split('#')[0]).exists()]
    print(document.name, len(links), pending)
PY
```

## Step 3 — Keep Space when a pretty-printed character precedes a break

The coordinator reviewed `2dc46b1`, uploaded the guide and verified its name on reMarkable from the main worktree. I then added failing file and logical block tests, kept the literal token intact through the existing layout pass, and repeated the tests in both checking modes. No stream was re-opened or replayed during layout.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

- Added `apps/common-lisp/test/readability.test.ts` and the corresponding ticket Gate suite. Made the diagnostic explicitly close its caller-owned file provider as well as the session.
- Marked escaped character text in `Printer.emit`. `Pretty.literal` writes on the existing stream and adds a width-zero `keep` mark after a literal ending in Space. Both `WRITE` and `FORMAT ~@C` use the same operation.
- Changed the renderer to emit pending blanks at that boundary. Subsequent layout padding remains pending until the next decision.
- Documented the file example and custom sink contract in the application README.

### Why

The current output path already updates the intercepted column and measures actual text. A zero-width mark expresses where token data ends. Nested `:pretty nil` writes inside a logical block still see their destination's outer capture.

### What worked

[The green verdict](../sources/04-layout.txt) reports typecheck, the diagnostic and 6 cases per checking mode on local x64. [Its job transcript](../sources/04-layout-job.txt) has `LAYOUT 32 32` and `GRAPH T same T shared T` in both engines. The three qualification failures under `:invert` remain for the next step.

### What didn't work

[The red run](../sources/03-red-layout.txt) reported `checks-off 0 (6 failed)`. [Its detailed log](../sources/03-red-job.txt) shows actual NIL `[ 1n ]` against expected true `[ 5n ]` for both engines. Bash exited after the first failing mode. No second-mode result was claimed for that run.

Inspection slips were unrelated to Lisp. `head -n 55 strings.test.ts` and `head -n 43 native.test.ts` were pointed at absent files. Actual tests are `text.test.ts` and `native-machine.test.ts`. The first log filter `rg -n '✖|error:|Error:|error at|failed|actual|expected|pass [0-9]|not ok|^[|unknown'` failed with `error: unclosed character class`. A simpler search matched the assertion fields. One malformed orchestration call to read the README failed with `SyntaxError: missing ) after argument list` and succeeded when the stray semicolon was removed.

### What I learned

`~@C` calls the character spelling helper directly, so fixing only `Printer.emit` would leave the same bug in explicit FORMAT controls.

### What was tricky to build

The tape used by an outer logical block can exist even when a nested writer disables pretty layout. Preserve literal blanks through the destination's active tape independently of the nested writer's setting.

### What warrants a second pair of eyes

Check that ordinary spaces are still dropped at a mandatory break, explicit newlines preserve their preceding blanks and a nested writer runs once. Inspect the retained labels for cycles, shared lists and uninterned symbols.

### What should be done in the future

Unify scalar case handling and qualify package symbols in inversion mode.

### Code review instructions

Inspect the renderer mark in `pretty-layout.ts`, `Pretty.literal` and its two producers. The linked suite includes both VM and native clients.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-020-readability/ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md --name "CTK-CL-020 Reading back printed Lisp data and preserving symbol identity" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep 020
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/7e9149-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/03-red-job.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability,typecheck/apps/common-lisp,cl/readability-probe && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability,typecheck/apps/common-lisp,cl/readability-probe; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/29242d-j3/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/04-layout-job.txt
docmgr task check --ticket CTK-CL-020 --id eh0k && docmgr changelog update --ticket CTK-CL-020 --entry 'Protected completed character literals from conditional whitespace removal. Both engines and both checking modes passed the six regression cases on local x86-64.'
```

## Step 4 — Make scalar identity and package case agree across compiler clients

With `c2dd669` protecting literal data, the next test matrix covered the reader, ordinary printer escaping, standard readback, custom dispatch and FORMAT case conversion in both execution engines. Each new example failed before the change. The lexical fixes made all twelve cases green. The existing client suite identified a separate host-case expectation for Greek alpha.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

- Moved the original ASCII predicates and conversion functions into `world/characters.ts`. The string, readtable, equality, hashing, APROPOS, printer, FORMAT and closed compiler clients now use that module. The closed reader dropped its second character-name table.
- Added cases covering uppercase and lowercase letters, expansion into multiple scalars, accidental aliasing of an ASCII letter and a dispatch key, neutral characters around ASCII words, and lexical FORMAT callbacks.
- Isolated a qualified package under `:invert` using the existing escaping rule. Compared 3 package spellings × 2 visibilities × 4 readtable cases × 3 print cases with 14 local symbol names per observation. The test distinguishes ordinary active readtable reading from the standard readtable used for `:readably t`.
- Kept the earlier FORMAT expression and its reference behavior in the diagnostic. Updated the expectations for that expression and for the Greek alpha terminal fixture. Expanded the guide with both findings and a pathname case study.

### Why

[CLHS 22.3.8.1](https://www.lispworks.com/documentation/HyperSpec/Body/22_cha.htm) links the case directives directly to Lisp case conversion. The existing string API treats non-ASCII letters as uncased. [Readtable case](https://www.lispworks.com/documentation/HyperSpec/Body/23_ab.htm) treats all unprotected letters in an extended token together. Protecting the package lets the local name apply its own existing case and escape checks.

### What worked

[Both modes](../sources/06-case.txt) passed the 12 focused cases, the independent disk comparison and typecheck. [The client rerun](../sources/08-clients.txt) passed 114 cases per checking mode. [Old FORMAT](../sources/05-old-format.txt) gave `Élève Foo-Bar Word SS` for the expression whose [corrected result](../sources/06-new-format.txt) is `éLèVe Foo-Bar Word ß`. Both engines now agree with the actual Lisp case operations and resolve all qualified names in the diagnostic.

### What didn't work

[First regression](../sources/05-red-case.txt) had `checks-off 6 (6 failed)`. The [job](../sources/05-red-job.txt) included `Error: readability.lisp:899: <stream>:26: unknown package case-port` and two false predicates per engine. The [existing clients](../sources/07-clients.txt) subsequently had `113 passed, expected at least 114; 1 failed`. [Its job](../sources/07-greek.txt) recorded actual `[ '"α"', '2' ]` and expected `[ '"Α"', '2' ]`. The fixture now expects `α`, retaining the precise stream request sequence. Both first-mode failures stopped their respective second-mode invocation.

Two exploratory `head` commands also found that the historical test names `strings.test.ts` and `native.test.ts` do not exist. Inspected the actual `text.test.ts`, `world-strings.test.ts` and `native-machine.test.ts` instead.

### What I learned

[The physical pathname experiment](../sources/07-path-before.txt) converted `aß` through `ASS` to `ass`, `aſ` through `AS` to `as`, and `Aİ` through a combining dot. SBCL retained all three. This isolates another physical user-data conversion with the same cause.

### What was tricky to build

A dispatch table containing `#S` must survive registering a neutral long s. The closed reader and selected entry function must equally reject unintended aliasing. An explicit pair of cases checks that generated text operations match the local rules.

### What warrants a second pair of eyes

Review the two recorded fixture changes against the matching reader and FORMAT clauses. No original registry expectation changed. Review the newly shared unnamed non-graphic spelling `#\U+0000` in the closed compiler.

### What should be done in the future

Use the guide's physical pathname extension, then assert the larger numeric and graph corpus.

### Code review instructions

Begin at `world/characters.ts`, then `Readtable.fold` and `Printer.symbol`. Use the ticket’s focused suite and client suite. The Gate configuration changed when the diagnostic gained observations, keeping its ticket inputs distinguishable.

### Technical details

```sh
head -n 55 strings.test.ts
head -n 43 native.test.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability,cl/readability-probe && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability,cl/readability-probe; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/c98057-j3/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/05-red-job.txt
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/c98057-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/05-old-format.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability,cl/readability-probe,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability,cl/readability-probe,typecheck/apps/common-lisp; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/07b658-j3/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/06-new-format.txt
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/07b658-j4/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/06-case-job.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-clients,cl/readability-probe && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-clients,cl/readability-probe; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/dbd2ee-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/07-path-before.txt
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/dbd2ee-j3/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/07-greek.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-clients && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-clients; npm run -s gate -- unlink 75-readability.local.ts
docmgr task check --ticket CTK-CL-020 --id agpd && docmgr changelog update --ticket CTK-CL-020 --entry 'Adopted one-to-one case conversion and protected the package prefix in inversion mode. Rechecked both runtime and generated clients. Recorded physical pathname losses as a new independent counterexample.'
```

## Step 5 — Preserve physical filename components during a common-case exchange

The lexical policy landed in `74f5448` together with a design extension justified by the previous pathname experiment. The implementation changes only the mapping for physical common-case components. It now agrees with the case classification that selects its branch.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

- Replaced the two host case conversions in `world/path-pattern.ts:common` with the scalar-preserving bulk operations from `world/characters.ts`.
- Added a real file test for directory, name and type in both execution modes. Strengthened the package list assertions to compare lengths as well as individual symbol identity.
- Included the pathname tests in the ticket's targeted client suite.

### Why

The common-case protocol in [CLHS 19.2.2.1.2.2](https://www.lispworks.com/documentation/HyperSpec/Body/19_bbabb.htm) preserves the path through a local, common and local sequence. The original `aß` became `ass`. Using this result as a filename would risk reading a different regular file.

### What worked

[Gate passed](../sources/09-paths.txt) typecheck, 14 focused tests, 117 clients per checking mode and the differential probe. [The raw observations](../sources/09-path-after.txt) preserve the original names through all six CTK and SBCL comparisons.

### What didn't work

No failed commands in this step.

### What I learned

SBCL's common-case `AÉ` for `aé` and CTK's `Aé` are different valid choices for their paired alphabets. Each reconstructs the original pathname.

### What was tricky to build

Target only `common`. Physical local names remain exact and the separate logical pathname grammar, glob matching and host lookup have no changes.

### What warrants a second pair of eyes

Verify the file is opened first by original name, then by a pathname rebuilt from three common-case components, not by reusing the original path.

### What should be done in the future

Measure binary floating-point readback at exponent boundaries in a separate ticket probe. Use real Lisp files in the routine radix and float tests.

### Code review instructions

Inspect `common` and the test named `physical :common components reopen the original Unicode file`. Compare the pre-change observation linked in step 4 with the new one.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability,cl/readability-clients,cl/readability-probe,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability,cl/readability-clients,cl/readability-probe,typecheck/apps/common-lisp; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/3d1295-j3/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/09-path-after.txt
```

## Step 6 — Verify integer syntax and both floating precisions independently of source parsing

The physical filename fix in `eea7aa7` closes the demonstrable pathname loss. I added regular tests for all output bases and the finite float controls, then injected exact binary floats into a live Lisp vector to remove the initial decimal parser from the experiment.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

The small probe put single negative zero and the minimum double subnormal into a globally rooted vector using `Heap.float` and `Heap.set`. Each execution mode wrote it, closed the file and read it twice under matching defaults. The full version in [02-float-files.mjs](../scripts/02-float-files.mjs) spans every representable nonzero binary exponent, both signs, signed zeros and neighbors at the CLHS fixed/scientific transitions. Added separate executable Gate definitions for the expanded comparison and for observation of selected original RT chapters. Scheduled the latter in both engines.

### Why

An initial parse through CTK could hide the same error on both sides. The heap injection probe supplies already-binary values. The reader's only opportunity to reconstruct those values is the output file itself. A list with potential numbers as symbols tests both escaping and recognition at each base.

### What worked

[The pilot](../sources/10-number-pilot-job.txt) verified a two-value live vector and signed-zero preservation before scaling it up. [The complete observation](../sources/11-number-job.txt) includes 1,670 singles and 12,596 doubles per profile. With two execution engines and two matching default formats this is 57,064 strict format and value comparisons. [The focused tests](../sources/12-paired.txt) passed typechecking and 18 tests in each mode on local x86-64. [The checkpoint plan](../sources/14-plan.txt) selected 8 items including dependent workbench tests and the independent file experiments.

### What didn't work

No failed commands in this step.

### What I learned

The subnormal spacing is constant below the least normal exponent. Some first, next and last positions in the smallest orders coincide, so set-based deduplication keeps the report count accurate. Both signed zeros are inserted outside the set.

### What was tricky to build

Multiplying the largest power of two by two before subtracting an ulp overflows. For the last value in each normal order the actual computation first forms the coefficient `2 − 2^(1-p)` and then scales it by the order's leading power.

### What warrants a second pair of eyes

The experiment spans all exponent orders and boundary significands, not every possible float. It deliberately does not alter the CL-018 reference reader, original fixture statuses or production arithmetic.

### What should be done in the future

Follow the remote checkpoint and both original chapter runs through completion and verify their per-name evidence using the CL-018 ledger checker.

### Code review instructions

Check the formula in the [guide](../design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md) against the script and read the mode and precision fields in the JSON output.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-floats && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-floats; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/754b85-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/10-number-pilot-job.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-floats && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-floats; npm run -s gate -- unlink 75-readability.local.ts
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/031618-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/11-number-job.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability,typecheck/apps/common-lisp && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability,typecheck/apps/common-lisp; npm run -s gate -- unlink 75-readability.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/76-registry.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-rt-vm,cl/readability-rt-native && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-rt-vm,cl/readability-rt-native; npm run -s gate -- unlink 76-registry.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/75-readability.ts && npm run -s gate -- plan checkpoint --base 8df03f6
docmgr task check --ticket CTK-CL-020 --id uu2i && docmgr changelog update --ticket CTK-CL-020 --entry 'Reopened physical Unicode files in eea7aa7, checked all 35 bases and compared 14,266 exact floats per execution engine and reader default. Both local checking modes passed.'
```

## Step 7 — Observe file exchanges from the unchanged candidate on both hosts

The product and independent test scripts at `5a1aa5f` entered checkpoint `r9492`. Its submitted tree was `865aa659ac60d654`. The independent probes have completed. The full checkpoint and local ordered chapter runs are tracked separately below.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

Submitted the eight planner demands without superseding the long jobs already in the queue. Collected the scheduler explanation and the three independent probe logs. Added the text target contract for `PrintTarget.text` to the guide.

### Why

Generated Lisp code can reach the same runtime by distinct instruction sequences. A scalar test that passes on the development host is useful but does not establish the native boundary on a second instruction set.

### What worked

[ARM64](../sources/14-floats-arm64.txt) and [x86-64](../sources/14-floats-x64.txt) each returned 57,064 exact comparisons and 48 cumulative native invocations. [The x86-64 file experiment](../sources/14-probe.txt) reports no CTK token, graph, pathname or paired numeric mismatch. Its final native invocation count is 4,709.

### What didn't work

The first link check below appended shell syntax to the heredoc terminator and produced `SyntaxError: invalid syntax` at `PY; git diff --check; git diff --stat; date -u`. Rerunning with the terminator on its own line reported no missing local links. [Gate explain](../sources/14-explain.txt) confirmed that jobs were waiting on charged cores. I left them in place.

### What I learned

The service running this checkpoint reports Gate revision `b24aba9e4bbc`. The checkout contains `f00d4eacdefd`. These are scheduler and executor versions, separate from the application sources uploaded for this request.

### What was tricky to build

The log's native counter is cumulative inside a session. The second value 48 already includes the initial 25. The numerical denominator comes from the per-format compared counts.

### What warrants a second pair of eyes

The SBCL control printed a different result for the numeric-looking symbol `1E2` when reading base two. The ticket retains the original report and the local CTK test keeps its stronger identity check.

### What should be done in the future

Wait for the remaining application, dependent-workspace and typechecking verdicts. Compare the local ordered RT receipts with the release evidence using the same ledger verifier.

### Code review instructions

Read the implementation protocol after Decision 1 and the two architecture logs. The highlighted blank has a measured width already. Flushing it must not add to that width.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede; npm run -s gate -- unlink 75-readability.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r9492 >ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-explain.txt 2>&1; tail -26 ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-explain.txt|cut -c1-180
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9492 cl/readability-floats@arm64 --tail 18 >ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-floats-arm64.txt 2>&1; tail -26 ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-floats-arm64.txt|cut -c1-180
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9492 cl/readability-floats@x64 --tail 18 >ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-floats-x64.txt 2>&1; tail -26 ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-floats-x64.txt|cut -c1-180
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r9492 cl/readability-probe@x64 --tail 132 >ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-probe.txt 2>&1; tail -26 ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/14-probe.txt|cut -c1-180
python3 - <<'PY'
from pathlib import Path
import re
for document in [Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/index.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/log/01-implementation-diary.md')]:
    links = [link for link in re.findall(r'\]\(([^)]+)\)',document.read_text()) if not link.startswith(('https://','http://','#'))]
    pending = [link for link in links if not (document.parent / link.split('#')[0]).exists()]
    print(document.name, len(links), pending)
PY; git diff --check; git diff --stat; date -u
python3 - <<'PY'
from pathlib import Path
import re
for document in [Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/index.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/log/01-implementation-diary.md')]:
    links = [link for link in re.findall(r'\]\(([^)]+)\)',document.read_text()) if not link.startswith(('https://','http://','#'))]
    pending = [link for link in links if not (document.parent / link.split('#')[0]).exists()]
    print(document.name, len(links), pending)
PY
git diff --check; git diff --stat; date -u
```

## Step 8 — Separate the remote checkpoint from the historical regression observations

The remote probes committed in `a6ac0b3` were part of the [completed checkpoint](../sources/14-checkpoint.txt). The separate VM run reached the original end marker. Its six historical disagreements require inspection even when Gate returns a successful observational verdict.

### Prompt Context

Continuing the request quoted in Step 1.

### What I did

Collected the complete `r9492` summary and the compressed [VM receipt](../sources/13-vm.gate.txt). Rechecked the historical ledger from both the streamed log and its packed transcript. Extracted the two new decimal samples. Wrote a scoped [Lisp study](../scripts/04-coefficients.lisp) and [host driver](../scripts/04-coefficients.mjs) using the proof from CL-018 with the current observations. The earlier fixed-data driver asserted its original sample count. This independent calculation retains that evidence and examines these two inputs explicitly.

### Why

The full 21,828-case release and a ten-chapter selection consume different numbers of random values before `FORMAT.E.26`. Some failure names may agree without sharing a diagnostic. Comparing the actual fraction with the archive's fraction tests the hypothesis directly.

### What worked

All 369 scheduled checkpoint items ran and passed, including 818 Common Lisp tests per checking mode per architecture, 56 workbench tests per mode on x86-64 and both type checks. The VM matched 6,741 of 6,747 archive results. Both the plain and packed ledger checks reported the same totals. The [independent Gate run](../sources/15-coefficients.txt) passed for the VM, native path and SBCL. Read the fractions and midpoint distances in [the log](../sources/15-coefficients-log.txt). The native sample run entered machine code 111 times.

### What didn't work

The exploratory `git show` below returned `fatal: path 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-verify.py' does not exist in '0db6352'`. The tree lists `15-receipt.py` and `15-matrix.py`. The appropriate single-transcript checker is `03-ledger.py`. The first local link check on the extended design found a guessed filename ending `85-printing-and-stream-protocols.md`. I replaced it with the actual earlier review and checked all links again.

### What I learned

The `--partial` probe reported 2,424 VM and 1,619 native results in progress, with no claim of completion. The absolute `--save` destination probe placed the evidence in a temporary directory and verified the full reference's 21,828 observations and 21,818 matches. Both the parent receipt and the SBCL table had the same digests as their copies in `0db6352`. There are four disabled SBCL rows in this group.

### What was tricky to build

Both exact fractions fall below the respective seven-digit midpoints. Both simpler fractions fall above. On `7.3393574e-31` SBCL printed 7339358, where CTK printed the exact nearest coefficient 7339357. The diagnostic is retained even though all three implementations agree on the input fractions.

### What warrants a second pair of eyes

The original archive is still the source of its own assertions. A difference remains counted even if another implementation makes the same choice. The packed log contains the SHA-256 of the original row stream and its field-level diagnostics.

### What should be done in the future

Wait for the native chapter run, compare statuses and exact failure reports with the VM and release evidence, and hand off the article separately from the compiler commits.

### Code review instructions

Read the coefficient table in the guide and reproduce the [scoped check](../gate/77-coefficients.ts). Look for the sign of each midpoint distance before comparing strings.

### Technical details

```sh
git show 0db6352:ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/15-verify.py | head -n 120
git ls-tree -r --name-only 0db6352 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/ | cut -d/ -f7- | grep '^15-'
python3 -c "from pathlib import Path; print(Path('source-ticket')/'sources'/Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/13-vm').resolve())"
for index in 2 3; do python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/685111-j$index/log --partial; done
python3 - <<'PY'
from pathlib import Path
import csv, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='cl-reference-') as folder:
    path=Path(folder)/'profile'
    with path.open('wb') as f:
        subprocess.run(['git','show','0db6352:ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/15-vm-arm64.gate.txt'],check=True,stdout=f)
    subprocess.run([sys.executable,'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py','--packed','--save',str(path),str(path)],check=True)
    with path.with_suffix('.tsv').open() as f:
        r=csv.DictReader(f,delimiter='\t')
        print(next(r))
PY
for name in 15-vm-arm64.gate.txt 71-reference.tsv; do git show "0db6352:ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/$name" | sha256sum; sha256sum "/tmp/ctk-cl-018-qualify/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/$name"; done
awk -F'\t' '$2~/^(symbols|hash-tables|packages|strings|characters|pathnames|files|streams|printer|reader)$/ && $6=="unrun" {print}' /tmp/ctk-cl-018-qualify/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/71-reference.tsv
python3 - <<'PY'
from pathlib import Path
import json
f = Path('/home/manuel/.cache/ctk-gate/gated/local-jobs/685111-j2/log')
for line in f.open():
    if line.startswith('RESULT ') and '","fail",' in line:
        row = json.loads(line.split(' ',1)[1])
        print(row[0],row[4].split('Expected value:')[-1].strip().replace('\n',' '))
PY
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/gate/77-coefficients.ts && npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-coefficients && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-coefficients; npm run -s gate -- unlink 77-coefficients.local.ts
find /home/manuel/.cache/ctk-gate/gated/local-jobs -maxdepth 2 -name log -newer ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/scripts/04-coefficients.mjs -print | xargs -r grep -l '^#gate cl/readability-coefficients:' | tail -n 2
cp /home/manuel/.cache/ctk-gate/gated/local-jobs/1e682f-j2/log ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/15-coefficients-log.txt
grep -E '^#gate |^LEDGER-GZIP ' /home/manuel/.cache/ctk-gate/gated/local-jobs/685111-j2/log > ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/13-vm.gate.txt
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/685111-j2/log
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --packed ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/13-vm.gate.txt
python3 - <<'PY'
from pathlib import Path
import re
for document in [Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/index.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/log/01-implementation-diary.md')]:
    links = [link for link in re.findall(r'\]\(([^)]+)\)',document.read_text()) if not link.startswith(('https://','http://','#'))]
    pending = [link for link in links if not (document.parent / link.split('#')[0]).exists()]
    print(document.name, len(links), pending)
PY
git diff --check; git diff --stat; date -u
```

## Step 9 — Reconcile complete native and VM receipts and prepare the technical report

The remote checkpoint and the VM coefficient experiment are preserved in `d21fcaf`. The [ordered local request](../sources/13-registry.txt) has now finished both original-driver observations on tree `d489da8313779a0b`. No production code changed after the checkpoint candidate `5a1aa5f`.

### Prompt Context

Continuing Step 1. The coordinator requested an untracked draft for the go-go-parc report, with final vault review, transfer, push and ticket closure assigned to the coordinator.

### What I did

Preserved the [native receipt](../sources/13-native.gate.txt) including its original compressed transcript. Passed both the raw and packed logs through CL-018's `03-ledger.py`. Added [a comparison](../scripts/03-compare.py) that uses those verified rows, the complete release VM receipt and the ordered and stock SBCL table. Read the existing CTK-CL-016 and RET5 vault reports and the Obsidian and textbook authoring guidance. Prepared the article under `sources/article.md` for transfer, deliberately excluding it from the compiler Git commits. Reviewed the whole explanation, corrected how dynamic bindings, logical blocks, character representation and generated invocations are introduced, and verified the archived case names and all cited relative paths. Ran the article's complete local request in tmux.

### Why

A registry count could look stable even if individual cases broke and unrelated ones recovered. Ordered names and the original disposition are the comparison keys. A generated entry can request a runtime service without a machine-code invocation. Recording both counters avoids attributing machine-code execution to those ten isolated examples.

### What worked

[The joined rows](../sources/13-comparison.txt) agree on 6,741 matches and the same six differences for the VM, native code and the corresponding selection from the full CL-018 run. The VM and native failure reports are identical. Compared with the full release, only `FORMAT.E.26` has different diagnostic contents. In the local native profile 6,747 cases reached a compiled entry and 6,737 invoked generated code. The [article request](../sources/16-article.txt) passed all four suites. A minimal YAML probe parsed the article type and alias. The final frontmatter, 20 local source references and three vault aliases resolved. The docmgr doctor check passed.

### What didn't work

The guessed source path in the `rg` command below produced `rg: apps/common-lisp/src/world/native-machine.ts: IO error for operation on apps/common-lisp/src/world/native-machine.ts: No such file or directory (os error 2)`. The implementation is in `world/machine.ts` and `world/native-transfer.ts`. The test file uses the longer name.

### What I learned

The local ten-chapter run has 273,176 native entry events and 44,514,166 invocations. The earlier SBCL recording has 6,630 matching results, 113 differing results and four disabled tests among these names. The six CTK disagreements all occur among those 113. This says nothing about how quickly either implementation runs.

### What was tricky to build

The archived registry records the historical state `pending` for some tests that subsequently passed. Current execution status is a distinct result column. The last native chapter snapshot reports 14,420 linked and 14,419 released units with 44,008 live bytes before the session closes. It is a snapshot of the running Lisp world. No post-close resource claim is derived from it.

### What warrants a second pair of eyes

The comparison command takes a separate directory because CL-020 branched before the archive evidence in `0db6352`. Both referenced input hashes were checked during Step 8. Keep the four disabled SBCL cases distinct from any language failures. The article reread is an author check and the coordinator will review the draft.

### What should be done in the future

The coordinator owns ticket closure and publication of the go-go-parc article, including the vault commit and push. All six ticket tasks are checked. A future change to the alphabet should revisit the Greek terminal and FORMAT examples in Step 4.

### Code review instructions

Inspect [the design and results](../design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md), then run `03-compare.py` with a CL-018 `sources` directory. Follow the native entry example into `Machine.drive`. The article handoff is separate from this repository's evidence files.

### Technical details

```sh
ticket=ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case
npm run -s gate -- link "$ticket/gate/75-readability.ts"
npm run -s gate -- link "$ticket/gate/77-coefficients.ts"
npm run -s gate -- test --here --base 8df03f6 --no-supersede \
  --suites cl/readability,cl/readability-probe,cl/readability-floats,cl/readability-coefficients
npm run -s gate -- unlink 75-readability.local.ts
npm run -s gate -- unlink 77-coefficients.local.ts
python3 -c 'import yaml; print(yaml.safe_load("type: article\naliases: [CTK-CL-020]"))'
rg -n 'entry|entries|resume|invocation' apps/common-lisp/src/world/native-machine.ts |head -n 28
sed -n '691,711p' apps/common-lisp/src/world/machine.ts
sed -n '87,105p' apps/common-lisp/src/world/native-transfer.ts
rg -B1 -A2 '^START PRINT-BASE.INIT.1' /home/manuel/.cache/ctk-gate/gated/local-jobs/685111-j3/log
grep -E '^#gate |^LEDGER-GZIP ' /home/manuel/.cache/ctk-gate/gated/local-jobs/685111-j3/log > ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/13-native.gate.txt
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py /home/manuel/.cache/ctk-gate/gated/local-jobs/685111-j3/log
python3 ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py --packed ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/13-native.gate.txt
python3 ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/scripts/03-compare.py /tmp/ctk-cl-018-qualify/ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/ > ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/13-comparison.txt && cat ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/13-comparison.txt
python3 - <<'PY'
import re
from pathlib import Path
import yaml
article = Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/sources/article.md')
body = article.read_text()
_, metadata, chapter = body.split('---', 2)
fields = yaml.safe_load(metadata)
assert fields['type'] == 'article' and fields['aliases'] == ['CTK-CL-020']
assert chapter.strip().startswith('# ' + fields['title'] + '\n')
assert chapter.count('```') % 2 == 0
assert not [line for line in body.splitlines() if line.rstrip() != line]
paths = re.findall(r'`((?:src/|test/|scripts/|sources/)[\w./-]+)`', chapter)
for path in paths:
    root = Path('apps/common-lisp') if path.startswith(('src/', 'test/')) else article.parents[1]
    assert (root / path).is_file(), (root, path)
aliases = re.findall(r'\[\[(CTK-CL-[0-9A-Z]+)\]\]', chapter)
for alias in aliases:
    f, = Path('/home/manuel/code/wesen/go-go-golems/go-go-parc/Projects/2026/12').glob('*/PROJECT REPORT - '+alias+' - *.md')
    assert 'aliases: ['+alias+']' in f.read_text()
print(fields['title'], len(body.split()), 'words,', len(paths), 'local paths,', aliases, 'vault aliases')
PY
docmgr task check --ticket CTK-CL-020 --id 768s && docmgr changelog update --ticket CTK-CL-020 --entry 'Recorded checkpoint r9492, both architecture and checking modes, and original chapter receipts. The five narrow fields and separate exact decimal calculations are retained as archive differences.'
git diff --check 8df03f6
git diff --name-only 5a1aa5f HEAD -- apps/common-lisp
git status --porcelain
docmgr doctor --ticket CTK-CL-020 --stale-after 30
python3 - <<'PY'
from pathlib import Path
import re
for document in [Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/design-doc/01-preserving-common-lisp-values-across-the-printer-files-and-reader.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/index.md'),Path('ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case/log/01-implementation-diary.md')]:
    links = [link for link in re.findall(r'\]\(([^)]+)\)',document.read_text()) if not link.startswith(('https://','http://','#'))]
    pending = [link for link in links if not (document.parent / link.split('#')[0]).exists()]
    print(document.name, len(links), pending)
PY
```
