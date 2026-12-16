---
Title: Reader and printer implementation diary
Ticket: CTK-CL-009
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:21:00.702515535-05:00
WhatFor: ""
WhenToUse: ""
---

# Reader and printer implementation diary

## Step 1 — Trace symbol identity from source to a persistent world

The earlier compiler delays interning until resolution. I traced how that works, counted historical blockers and negotiated a read result that both the compiler and the heap can use. This diary covers CTK-CL-009 only.

### Prompt Context

User request verbatim

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

### What I did

- Probed `docmgr status --summary-only` and `node --version`. docmgr resolved the repository ttmp root, Node reported v24.18.0.
- Read the two readers and the Scheme writer, followed the current compiler through `resolve.ts` into `Atoms.literal`, checked the inventory format and created the design and diary through docmgr.
- Agreed with the coordinator, compiler and heap owners on reader lifetimes, exact-case package APIs, character and numeric constructors and the location of the default readtable.

### Why

The compiler needs the exact use site even when multiple name occurrences refer to the same symbol. Reading a package declaration can affect the next read. This determines where token interpretation must happen.

### What worked

`sh ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer/scripts/01-blockers.sh` counted 7,429 of 21,829 rows, including 3,720 with a mixed dispatch/function blocker. The historical counts are in `sources/baseline.txt`.

### What didn't work

`ls apps/common-lisp/scripts` reported `ls: cannot access 'apps/common-lisp/scripts': No such file or directory`. Earlier measurement tooling lives in tickets. The web lookup for `https://www.lispworks.com/documentation/HyperSpec/Body/f_rdtable.htm` returned `Internal Error`. The linked reader algorithm and macro character pages were available.

### What I learned

Scheme already splits scanning and rendering into passes. Its memory tags, case rules, escapes and lexical keys differ from this world. The CTK documentation base class supports dynamic help without new infrastructure.

### What was tricky to build

The read result has two shapes. A source reference must end at a token even if the heap object it references points back to itself. A heap cycle cannot justify a cycle in a compiler source walk.

### What warrants a second pair of eyes

Check occurrences after collection and after numeric canonicalization. A retained occurrence may mention an input number no longer reachable from the canonical result.

### What should be done in the future

Measure actual topology after a read and a second read of the printed text. Distinguish this evidence from executing any ANSI test body.

### Code review instructions

Start at `apps/common-lisp/src/read.ts` and `resolve.ts`, then review the two diagrams and the root contract in the guide. Replay the blocker summary directly against CTK-CL-006.

### Technical details

Base `6c90fb0`. New application tests must use Gate. The coordinator owns the upload, final integrated checkpoint and vault publication.

The initial `docmgr doctor --ticket CTK-CL-009 --stale-after 30` reported `frontmatter delimiters '---' not found` for `various/design-review.md`. I moved the plain review evidence to `sources/design-review.txt`. The initial `ls apps/common-lisp/src/world` returned `ls: cannot access 'apps/common-lisp/src/world': No such file or directory`. Runtime files are still in preparation.

## Step 2 — Establish reader ownership and recursive syntax

The coordinator uploaded the guide and authorized implementation. Once the neighboring heap and compiler contracts were written, I checked the actual `Word` type, heap statistics and origin consumption in `resolve.ts` against the proposal.

### Prompt Context

The original request for substantive implementation and toolkit reuse continues. The coordinator asked me to own the reader, printer and tests, to coordinate the handoff before coding and to leave the index and vault to the coordinator.

### What I did

- Implemented `Readtable` as a documented definition with copy, case modes, host callbacks and passive inspection.
- Added the scanner and one-form API, live package resolution, occurrence ranges, root registration, exact radix and float syntax, quotation, feature suppression, vector padding checks and label patching.
- Coordinated CTK package markers with the world and compiler owners. Inspected `Heap.describe` for a hard arena size limit. The default may be much larger than the desired source expansion limit.
- Read Gate user guide chapters 1 and 8 and the feature-test playbook.

### Why

The compiler asks for an actual occurrence with stable identities. Duplicate reader objects or a name-based conversion layer would lose some of the information needed by callers.

### What worked

The initial design commit was `1428a27`. The coordinator confirmed the PDF reached `/ai/2026/12/14/Compiler-Toolkit/Common-Lisp/CTK-CL-009 Reader and printer.pdf`. The runtime supplies the CTK package for internal syntax and the heap exposes the predicted root provider API.

### What didn't work

- `git add -- ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer` failed with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/index.lock': Read-only file system`. Repeating under the workspace approval mechanism succeeded.
- `sed -n '1,100p' apps/common-lisp/src/world/world.ts` reported `sed: can't read apps/common-lisp/src/world/world.ts: No such file or directory` while the neighboring code was still in progress. I checked the actual definitions after they appeared.
- My first file-writing tool call stopped at `SyntaxError: missing ) after argument list` because a backquote inside a template string terminated it. I corrected the escaping before writing the file.

### What I learned

The runtime exposes an explicit maximum word count, so the reader can cap a short decimal prefix independently of the available host memory. Numeric and vector payloads are handled by real heap constructors.

### What was tricky to build

An unfinished reference inside its own definition needs a temporary identity. The reader allocates a temporary only at the first early use. A separate fixup traverses both syntax and pair/vector fields with a visited set for heap identities. During a skipped conditional the parser still consumes the complete form but avoids resolving unknown package names.

### What warrants a second pair of eyes

Review implicit vector padding and nesting budgets during testing. Check suppression across nested conditionals, repeated uninterned symbols and the lifetime of discarded numeric operands.

### What should be done in the future

Run the printer round-trip and deliberately break a reader property to verify detection with Gate once the numeric constructors are present.

### Code review instructions

Inspect `Readtable.describe`, then `Reader.read`, `object` and `finishLabels`. Follow `#1=(x . #1#)` through the reserved label and both fixup walks.

### Technical details

Scope is local to Common Lisp. `Documented` is the shared toolkit API. A one-form reader and the existing Scheme reader both own a cursor. They use different case, package, suppression, callback and runtime conventions. No new toolkit abstraction was added.

## Step 3 — Exercise the printer, roots and corpus replay

I completed the graph printer and tested the reader on both synthetic graphs and the existing pinned registry. The original closure and Mid tests share this Gate request, so the counts below are application totals. I used a separate suite to measure the reader on every registry entry.

### Prompt Context

The original implementation request continues. The coordinator requested a separate reader-only replay of the ANSI source inventory with reasons for each refusal.

### What I did

- Reader implementation commit `2bc46c5`. Added two iterative printer walks for discovering graph sharing and rendering standard syntax. Reused the CTK-CL-004 registration code and CTK-COVERAGE-001 archive fetcher in the ticket Gate suite.
- Ran `npm run -s gate -- test --here --no-supersede --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp` in tmux on this host with local Gate. The first run passed on `fc5c96680684e6d0` with 145 checks off and 145 checks on. The final run passed on `57109e6f58c31931` with 163 checks off and 163 checks on. Typechecking passed both times. Each local temporary scheduler assigned `r1`.
- Temporarily inserted `table.dispatch('z', r => r.world.heap.integer(0n))` into the readtable test, repeated the same Gate command, then immediately removed the fault once Gate had copied its inputs. The fixture deliberately violated the expected prefix behavior.
- Ran `CTK_THIRD_PARTY=/tmp/_third_party npm run -s gate -- test --here --no-supersede --base 6c90fb0 --suites cl/reader` using ticket links as described in the guide. The first pass on `c0a8cae96a2a8e77` established observed minima. The second on `b0fd7d6cb296477f` resolved the numeric dispatch subtype. The final pass on `56ce4fee41dd9086` confirmed the reported numbers after the final code changes. The reader-only request completed in ten seconds and all links were removed.
- Compared the final log record using `grep '^READER ' /home/manuel/.cache/ctk-gate/gated/local-jobs/2cc7bb-j2/log | cut -c8- | python3 -m json.tool | diff -u ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer/sources/registry.json -`. No differences.

### Why

A reader can produce superficially plausible strings while destroying sharing. A round trip therefore compares each value and both directions of the object correspondence. Expression execution is outside this measurement.

### What worked

- [The final cases](../sources/reader-cases.txt) include thirteen reader tests per mode. The test file measured 495.204914 ms and 493.62914 ms respectively in the enforced local jobs. These are runner diagnostics, not speed benchmarks.
- The proper list needed zero label definitions for four pairs, the shared tail one for five pairs, and the self loop one for its one pair. The self loop gains no labels over unconditional labeling.
- Every accepted body survived the topology check. Of 21,829 names, 21,181 read and printed successfully. The maximum observed source depth was 33.

### What didn't work

- `npm run -s gate -- plan test --base 6c90fb0 --suites test/apps/common-lisp,typecheck/apps/common-lisp` initially reported `error: unable to create temporary file: Read-only file system`. The approved invocation succeeded. The plan includes toolkit tests for a sibling change, which the coordinator owns.
- The planted fault on `7fcbb93dbc452f6f` produced `Expected values to be strictly deep-equal:` in both modes. Actual `[0, 4, 0n]`, expected `[0, 4, 16n]`. See [the failure record](../sources/planted.txt).
- `ls -lh /home/manuel/.cache/ctk-gate/_third_party/archives` reported `No such file or directory`. The pinned archive was available in `/tmp/_third_party/archives`. Gate rechecked its SHA-256 before extraction. The registration helper emitted `WARNING: Redefining test |SET-SYNTAX-FROM-CHAR-TRAIT-X-NEWLINE|` and `caught 1 fatal ERROR condition` in an internal compilation unit while the SBCL process completed successfully. The script independently checked all registered identities.
- The 648 first refusals were 243 pathnames, 231 unreadable printer representations, 130 numeric array dispatches and 44 unknown packages. Of these only 220 arose from verified literal expression sources.

### What I learned

The old mixed dispatch/function category contained 3,720 rows. Reading and reprinting succeeded for 3,713. The result says nothing about resolving or calling those functions. All 231 unreadable printed representations came from rows without verified original text.

### What was tricky to build

Recursive syntax callbacks may themselves produce an occurrence containing a pending label. The final fixup creates replacement occurrences without mutating callback-provided values, then patches the heap and drops temporary roots. The printer also visits the actual components of complex values so an external reference to a shared floating component stays shared.

### What warrants a second pair of eyes

Registration recovers original text only when the older source audit validated the name, chapter and expression. Coverage of printed fallbacks is reported independently. The numerical replay minima are the first measured counts. They do not assert that the same subset always succeeds.

### What should be done in the future

Build actual array and pathname representations before accepting these dispatches in active forms. Recheck source coverage once the package loader exists. Add a differential object comparison against an independent reader for a portable subset.

### Code review instructions

Examine `apps/common-lisp/test/reader.test.ts` for graph invariants, then read `scripts/02-replay.mjs` and [the summary](../sources/registry.json). Check that the approved evaluation list is empty and that the `original` and fallback paths use distinct input selection.

### Technical details

The suite inherits the architecture, job size and timeout used by the older registry suite. It runs only on x64 with local Gate. No AArch64 or compiler conformance claim follows from these requests. The coordinator handles the final integrated checkpoint.

## Step 4 — Publish reproducible evidence and hand off the ticket

The reader and printer changes are committed in `2bc46c5` and `7a0ad4d`. I updated the implementation guide with the concrete budget, fixture measurements, typecheck and replay instructions.

### Prompt Context

The original request calls for a detailed report after each ticket. The coordinator owns the integrated checkpoint, reMarkable publication and Obsidian commit.

### Evidence and commits

The guide started at `1428a27`. The [application request](../sources/reader-final.txt), [confirmed registry replay](../sources/registry-confirm.txt), [summary](../sources/registry.json) and [negative test](../sources/planted.txt) cover the ticket scope. The final rerun reproduced the previous summary exactly. Summing the seven historical reader categories gives 6,781 accepted rows out of 7,429.

### Noteworthy decisions or failures

The replay deliberately distinguishes printed fallback text from verified source. A fabricated parse of the 231 unreadable fallback objects would invalidate the measurement. The grade of evidence is separate from the raw accepted count.

### Remaining requirements and next action

The coordinator will publish the vault article and evaluate the combined branch. Follow-on work requires native array and pathname representations, package loading, macro expansion and an independent object oracle.
