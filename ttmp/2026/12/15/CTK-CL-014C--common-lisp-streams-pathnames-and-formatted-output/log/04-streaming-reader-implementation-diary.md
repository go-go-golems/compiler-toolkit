---
Title: Streaming reader implementation diary
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/read.ts
      Note: Session read operations, authority and callback frames
    - Path: repo://apps/common-lisp/src/world/reader.ts
      Note: Incremental object parsing, graph labels, suppression and source positions
    - Path: repo://apps/common-lisp/src/world/readtable.ts
      Note: Ordinary and dispatch syntax with deep table copies
    - Path: repo://apps/common-lisp/src/world/readtables.ts
      Note: Heap attachment for Lisp callbacks
    - Path: repo://apps/common-lisp/test/reader-stream.test.ts
      Note: Integrated VM streaming and lifecycle regression tests
    - Path: repo://ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/scripts/10-reader.mjs
      Note: SBCL comparisons and focused suite runner
    - Path: repo://ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/10-results.txt
      Note: VM packets and test names for the final local Gate comparison
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T13:55:10.003292544-05:00
WhatFor: ""
WhenToUse: ""
---

# Streaming reader implementation diary

## Step 1 — Separate input transport from object parsing

The input determines which character comes next. The reader determines how many characters an object requires and how the current readtable interprets each one. Separating these responsibilities lets the same implementation read a complete source file and one form on a live stream.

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

**Assistant interpretation** Implement the reader component of the revised CTK-CL-014C design. The coordinator owns stream mechanics, Session wiring, the ANSI archive replay, checkpoint, report and upload. A parallel agent implements pathnames.

**Inferred user intent** Keep the compiler's source evidence and Lisp's dynamic reading semantics consistent across real streaming input, strings and compiler files.

### What I did

- Reviewed the uploaded guide at `5b8b69d`, the current reader, environment, macro evaluation, heap attachments and machine calls. Consulted [READ](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_rd.htm), [READ-FROM-STRING](https://www.lispworks.com/documentation/HyperSpec/Body/f_rd_fro.htm), [read suppression](https://www.lispworks.com/documentation/HyperSpec/Body/v_rd_sup.htm) and [syntax copying](https://www.lispworks.com/documentation/HyperSpec/Body/f_set_sy.htm).
- Established 22 SBCL observations before relying on whitespace, syntax-copy and dispatch details. Converted the parser from slices to scalar input, retained the existing label resolver and decimal rounding, and added explicit dynamic base, feature, suppression, pathname and evaluation hooks.
- Extended syntax tables with character classes, independent per-character dispatch maps and live Lisp function references. Reused the readtable record's existing heap attachment. Coordinated nonblocking trailing whitespace and host UTF-16 position lookup with Streams.

### Why

A host macro can consume additional characters directly via READ-CHAR. Counting only token bytes in the parser would misplace the next source form. The host source stream owns that offset. A copy of a dispatch table must preserve function identity while permitting independent edits.

### What worked

In tmux, `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/reader` passed on tree `8d98a75c9f17f738` for the reference probe (`652501-j2`). The same command on `d55f97ba587c6b32` passed all 13 existing reader tests and the reference probe (`df2293-j2`). See [10-reference.json](../sources/10-reference.json) and [10-cursor.txt](../sources/10-cursor.txt).

### What didn't work

- My initial command using the same Gate arguments failed with `gate: 59-reader.local.ts: suite cl/reader: reader/toolkit is not a workspace`. A broad text substitution in the ticket script changed both workspace paths. I restored `packages/toolkit` and `packages/mid` and reran the request.
- Two edit commands failed with `SyntaxError: missing ) after argument list` before changing any file. I split the long text replacements into shorter sections with explicit quoting.
- During inspection `cat ../../test/repl.test.ts` and `rg ... streams.ts` reported `No such file or directory`. The existing REPL is in `src/world/repl.ts` and the Streams implementation was still being written. The parser tests use the host cursor until integration.

### What I learned

SBCL consumes a trailing whitespace character even after a closing parenthesis in READ-FROM-STRING. The reference position for `"(a)  b"` is 4. A character stream can have a complete list without another input chunk, so checking for that optional whitespace must not ask an interactive source to block.

### What was tricky to build

READ suppression must consume spelling without interning a name or evaluating a read-time expression. A comment macro can return zero values, requiring another lookup for a delimiter before parsing the next object. The per-form label and padding budget survive such callbacks.

### What warrants a second pair of eyes

The first pass only establishes host-cursor and reference behavior. Recursive Lisp callbacks must preserve nonlocal transfers and retain copied functions across moving collection.

### What should be done in the future

Wire live source and Lisp stream readers through Reading and compare the full observations with SBCL. Check the recursive macro frame, the stream in a reader condition and copied callback liveness explicitly.

### Code review instructions

Start in `reader.ts` with `ReaderInput`, `object`, `atom` and `dispatch`. Then inspect the readtable's syntax copy and reference iterator, including its attachment in `readtables.ts`.

### Technical details

Each request uses `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/59-reader.ts` and `npm run -s gate -- unlink 59-reader.local.ts`. Only that link is removed. The reference forms are in [10-reader.mjs](../scripts/10-reader.mjs).

## Step 2 — Install Lisp calls on the active reader frame

**Commit** `9eca67b` establishes the incremental core, syntax entries and SBCL baseline. The next increment connects these pieces to the evaluator.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Implement stream-based READ, READ-PRESERVING-WHITESPACE, READ-FROM-STRING, READ-DELIMITED-LIST, macro and dispatch operations, and the host authorization switch.

**Inferred user intent** Real macro functions must work with the caller's stream, variables, control transfers and live Lisp objects.

### What I did

- Added Reading with a map of active reader frames keyed by stream identity only during Lisp callbacks. An explicitly recursive operation borrows the active frame. A different stream or an independent read gets a fresh frame.
- Used Machine.binder to expose host readers returned by GET-MACRO-CHARACTER as callable Lisp functions. Each function's retirement removes its lookup entries. User-provided functions remain direct Lisp references in their readtables.
- Added a demand-sensitive cursor test that throws on an early request for another chunk. Verified exact UTF-16 positions and scalar consumption. Tested copied syntax classes, independent dispatch maps and semantic suppression.
- Reused the compiler's lazy occurrence builder for lists returned by Lisp code. Kept explicit nonlocal transfers outside syntax error translation. Restricted read-time evaluation through the host switch in addition to the Lisp binding.
- Selected arbitrary-precision numeric arguments for Lisp dispatch callbacks. The existing host callback API accepts JavaScript numbers. The local limit for implicit vector and array growth remains in the standard dispatch parser.

### Why

A second Reader for a recursive call would discard the current label table. A single global current reader would confuse nested reads from different streams. The active map is scoped to the operation that invokes Lisp and restores the previous frame in a finally block. Direct entry calls use the same parser.

### What worked

The Step 1 tmux command passed on tree `cec4308b18230030`, job `191e91-j2`. The new cursor tests and the original 13 host tests all passed alongside the SBCL baseline. In the first new test the provider has no EOF indication after its first chunk. A complete list returns without consulting it again.

### What didn't work

A test source initially contained one JavaScript escape slash before a literal vertical bar. File inspection caught this before submission. I changed it to a doubled slash and retained the exact spelling assertion. Runtime integration still needs the coordinator's Streams module. The new constructor uses a type-only import while that file is in progress.

### What I learned

An occurrence from a Lisp macro result needs syntax children when it appears in expression position. An eager recursive split could reject cyclic data before a surrounding QUOTE could handle it. The existing lazy compiler operation handles both uses.

### What was tricky to build

When a callback returns zero values, the lexical scanner must keep looking for a real object, including the possibility of a closing delimiter. When a callback returns NIL, it has produced an object. When it throws through the enclosing body, unwinding must drop the active map entry before control resumes.

### What warrants a second pair of eyes

The optional whitespace step depends on the stream's nonblocking lookahead contract. Testing with a host string alone cannot demonstrate it. In addition, an independent saved reader function needs a live temporary frame when invoked outside any read.

### What should be done in the future

Compare the 22 reference observations with actual Lisp READ calls using the integrated Streams implementation, then exercise transfer, collection and authority boundaries.

### Code review instructions

Read `read.ts` in constructor, source, input, read and syntax order. Look at `Reader.frame`, `Reader.macro`, `Reader.computed` and `Reader.finishLabels` together. Review [10-pull.txt](../sources/10-pull.txt) for the preintegration verdict.

### Technical details

A standalone World creates no Lisp stream object for a host string. A Session source retains its record from the first character through the last processed form, ending at close. A Lisp READ borrows its input. READ-FROM-STRING owns a temporary stream and uses its absolute character position before closing it.

## Step 3 — Exercise real stream operations and audit the upstream reader population

**Commit** `243ba8e` installed the Lisp reading procedures and cursor tests. The integrated run now includes live streams, Lisp reader callbacks, the 22 SBCL packets and deterministic tests for each standard syntax character.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Demonstrate the combined implementation on realistic operations. Give the coordinator a concrete coverage plan for the reader chapter, classified by executable source and remaining helper needs.

**Inferred user intent** Establish which observations come from another implementation, which from independent properties, and which still need a broader library.

### What I did

- Exercised direct and dispatch functions, saved standard readers, copy and mutation, zero values, dynamic package and feature selection, independent reads, recursive reads on the same stream, a second stream, graph cycles and nonlocal exits. Forced collection between source construction and reading, and after releasing an explicitly selected readtable.
- Compared SBCL and the VM on the same 22 source forms. Pinned the raw reference packets. Normalized only the space character token and the default single-float suffix before comparing. The actual output remains visible in [10-results.txt](../sources/10-results.txt).
- Tested all 96 standard characters (newline and the 95 graphic ASCII characters, including space) in four copied syntax roles each. Checked seven distinct invalid character codes after copying constituent syntax. Confirmed that a terminal can pause after a closed list. Four supplied chunks required four blocking reads, then one nonblocking poll. The next call returned the next form.
- Extended the standard dispatch grammar to consume the operand of #S. This allows EOF before a complete description to signal END-OF-FILE. A well-formed description for an unknown structure signals READER-ERROR. Actual structure construction awaits the CL-014D descriptor work.
- Allowed a retained host override to trace its copied Lisp handlers before the first read and across subsequent reads. After close and collection the test observes that the captured function is gone. Captured the final source position before releasing its backing stream.

### Why

A macro's return packet can be empty, can contain NIL or can cause a nonlocal transfer. Those are three different outcomes. The tests distinguish them by reading the next object on the original stream. The syntax matrix changes exactly one character at a time. It detects accidental hard-coding of punctuation and accidental sharing between copies without depending on hash order.

### What worked

Every request used `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/reader` via the tmux procedure in Step 1. Intermediate failures remain in the ticket.

| Tree | Job | Result |
| --- | --- | --- |
| `4b6658ab78a6f7c1` | `9b9510-j2` | 21 of 26, pending stream registrations |
| `2e964469f9aa772d` | `69605c-j2` | 24 of 29, including terminal and nested stream tests |
| `e5684e7c3976a92d` | `63b03c-j2` | 29 of 29 with the integrated stream operations |
| `277e63171a2e593d` | `57793e-j2` | 31 of 31 including the syntax matrix and initial malformed-input cases |
| `7822b68953add3a2` | `7987e5-j2` | Malformed-array extension exposed a type error through the reader |
| `872f4b4acb50a4e8` | `996b9e-j2` | 32 of 32, including all 22 SBCL observations as one comparison test |

The coordinator reported a separate integrated typecheck on tree `cb808487d8fc6c2e`. The 32 tests are the local focused verdict on the last tree above. The full application and chapter verdicts belong in the coordinator log.

### What didn't work

- The first two runs reported `reader-call.lisp:1: unbound function WITH-INPUT-FROM-STRING`, `reader-call.lisp:0: unbound function STREAMP` and `reader-call.lisp:61: unbound function READ-CHAR`. Eighteen of 22 packets matched. The other four had those missing dependencies. All 22 matched after the stream registrations landed, without editing the cases.
- The malformed-array test failed with `Error: reader-call.lisp:14: expected a proper list`. The operand had already been read, but the array dimension walker called the ordinary list helper outside the reader's error boundary. I moved the two local array construction operations into that boundary. Reading the operand still occurs outside it, preserving transfers from its reader macros.
- While inspecting a shortened inventory, the shell reported `cut: write error: Broken pipe` after the requested rows. I used the exact chapter field in the subsequent awk query.

### What I learned

A Lisp program can retain a callback through a readtable copy even after the source record dies. The JavaScript side of the API also permits a copied syntax table to be selected on an individual reader. Its root lifetime begins at selection. Waiting until the next object is requested could already be too late.

### What was tricky to build

The callback receives the active stream and can consume characters itself. The source test reads an emoji from a macro and then an identifier. The first span ends at UTF-16 offset 3 and the next starts at 4. READ-FROM-STRING has a separate scalar index, which the bounded emoji test verifies. A repeated stream object does not by itself imply recursion. The caller's recursive flag controls label sharing.

### What warrants a second pair of eyes

The CTK-CL-006 inventory lists **674** reader registrations. Filtering its second field to reader and fourth field to original leaves **165**. I inspected the relevant chapter files from the pinned local archive `ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz` using `tar -xOzf` with explicit member patterns. This was a static selection review. It did not execute the archive.

| Original files | Original | Initial candidates | Dependency |
| --- | ---: | ---: | --- |
| READ and READ-PRESERVING-WHITESPACE | 54 | 54 | Streams, ordinary signal helpers and the #S truncation case |
| READ-DELIMITED-LIST | 8 | 8 | Stream designators and NOTNOT |
| READ-FROM-STRING | 30 | 30 | 17 use DO-SPECIAL-STRINGS via MAKE-SPECIAL-STRING as in CL-014A. The rest use SIGNALS-ERROR. |
| COPY-READTABLE and GET-MACRO-CHARACTER | 10 | 10 | Standard result helpers and arity errors |
| READTABLE-CASE and READTABLEP | 20 | 16 | Defer READTABLE-CASE.ERROR.3–5 and READTABLEP.2 pending the type universe helpers |
| Dispatch macro characters | 7 | 5 | MAKE-DISPATCH-MACRO-CHARACTER.3 and GET-DISPATCH-MACRO-CHARACTER.1 require LOOP |
| SET-SYNTAX-FROM-CHAR | 12 | 0 | Each original form uses LOOP over the standard characters |
| WITH-STANDARD-IO-SYNTAX | 23 | 23 | Includes pretty printing dispatch in .23 |
| READER-TEST | 1 | 1 | Signed zero via EQLT |

These rows total **147 candidate originals**, subject to fixture and reference verification. The 509 generated or unlocated IDs require separate source reconstruction. The local standard-character matrix adds no ANSI registrations. Review any SBCL-specific outcomes separately from VM mismatches.

### What should be done in the future

CL-014D supplies LOOP and structure descriptors. Follow up with the original syntax loops and readable structure literals. The next archive step should compare per-identity result packets and preserve any unavailable fixture as an explicit gap.

### Code review instructions

Read the reference script and [reader-stream.test.ts](../../../../../../apps/common-lisp/test/reader-stream.test.ts) together. Follow the final two tests through `Reader.literal`, `Reader.protect`, `Readtable.references` and `Reading.source`. Cross-check [10-verified.txt](../sources/10-verified.txt) and [10-results.txt](../sources/10-results.txt).

### Technical details

The copied results omit the job preamble, individual test durations and aggregate duration. No timing comparison was made on this machine. READ-EVAL starts true as a Lisp special while the host permission starts disabled. The caller must grant authority with `session.readEval(true)`. A local NIL still blocks evaluation when the host has allowed it.
