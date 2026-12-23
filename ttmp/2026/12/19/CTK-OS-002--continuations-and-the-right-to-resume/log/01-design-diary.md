---
Title: Design diary
Ticket: CTK-OS-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Source investigation, worked arithmetic, chapter review and reMarkable delivery evidence."
LastUpdated: 2026-12-19T17:05:39.822969427-05:00
WhatFor: "Trace the design decisions and distinguish source evidence from proposed experiments."
WhenToUse: "When checking the handoff or the chapter sources."
---

# Design diary

## Step 1: Read the running systems before proposing one

The assignment is a handoff to a colleague. A reader needs to distinguish saving a caller from owning the right to run that caller. I traced the book's migration path, the compiler's liveness machinery, and the point where an OS could enforce a handoff. The two kinds of evidence belong in the same example.

### Prompt Context

**User prompt (verbatim)**

> Ok, create a ticket + new design document (Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
> )
>
> for Continuations and add a deteailed write up of all the stuff above as well in there, in a pedagogical textbook authoring style and progerssion (so we can basically turn it into a textbook chapter later on)

**Follow-up (verbatim)**

> don't impement it, we'll let our colleague do that and see how well they do.

**Assistant interpretation** Write a chapter-shaped design, reviewer criteria and a sequence of future experiments. Include alternatives and leave implementation to the colleague.

**Inferred user intent** Let the colleague exercise independent judgment about the design and make the result possible to evaluate.

### What I did

- Confirmed HEAD b09a630, checked docmgr status --summary-only and created CTK-OS-002, a design-doc and this log.
- Traced Machine.snapshot and restore, OS-9b's migration path, checks in Chapters 18 and 23, and the state boundaries for live update, replay and restart.
- Followed tk.std.liveness into gcroots, inspected common register allocation, JS resume blocks, Scheme conversion and the Common Lisp native activation layout. Read the native instance interface and the textbook's authoring conventions.

### Why

The intern's first question should be what needs to be remembered across a call. A second question follows once two copies of that memory exist. The arithmetic example and duplicate output let the reader answer each question independently.

### What worked

The existing chapter checks specify accepted and rejected examples. The Common Lisp client already transfers active bindings to and from native code. The native instance API accepts scalar inputs and returns scalar packets. A proposal can use both facts without first requiring every backend to recover an arbitrary native stack.

### What didn't work

- `ls -d ttmp/*/*/*/*{CONTIN,CTK-OS}*` produced `zsh:1: no matches found: ttmp/*/*/*/*CONTIN*`. Used find with quoted patterns instead. Found CTK-OS-001.
- Direct web text lookup of the Chubby and MVVM PDFs returned "URL ... is not accessible via this tool". The indexed passages on Chubby p. 5 and MVVM p. 8 were available. Checked the project pages separately.

### What I learned

An old process object remains reachable even after the world's process table changes. A check on that object alone would leave other ways to restore the same bytes.

### What was tricky to build

The example needs an exact instruction boundary and a missing result in the parent. A before-call list would incorrectly save an argument that the parent never reads again.

### What warrants a second pair of eyes

Look for any place where a valid frame is equated with a valid execution grant, and any place where receiving a message is equated with completing a durable effect.

### What should be done in the future

The colleague will implement the selected experiment. No application changes belong to this writing pass.

### Code review instructions

Start with the design document and compare its example to the named files at b09a630. Read the checkpoint and authority diagrams independently.

### Technical details

This is a source reading. Existing checks describe the repository's expectations. No test request, compiler transformation, executable model or benchmark is part of this assignment.

## Step 2: Work through the call by hand

I wrote the first six sections around one program and one precise stop. The most useful teaching correction was to draw the unfilled result slot before introducing compiler terminology. Without it the example looks like saving locals in the currently running routine would be enough.

### Prompt Context

**User prompt** See Step 1, including the follow-up reserving implementation for the colleague.

**Assistant interpretation** Give the colleague an example with checkable intermediate values and room to choose the implementation.

**Inferred user intent** Make the design teachable and allow a reviewer to distinguish a working continuation from restarting the example.

### What I did

- Compared saving all assigned source bindings with saving live values. Counted 5 × 4 = 20 and 4 × 4 = 16 bytes of logical payload. Evaluated the arithmetic for the correct, repeated and skipped additions, yielding 495, 550 and 429. No compiler or process model was run.
- Checked the published assertions in checks/18-migration.js and checks/23-frontiers.js and matched the lab to the actual controls.
- Checked the Mid builder, the compiler's backwards scan, Common Lisp's pack and publish, and the scalar native host example. Distinguished documented methods from proposed plan and driver calls.
- Used the installed help for docmgr task check and remarquee upload bundle to verify position lists and ordered Markdown inputs.

### Why

Saving explicit values before allocation is a plausible first experiment. It moves the problem of exposing suspended callers out of the platform-specific backends. Normal calls can become more expensive, which the guide asks the implementer to measure.

### What worked

The loop enters the same advance block from either continuation, and a hand calculation exposes an off-by-one error even when every field has the right type. The source-level count has an explicit denominator and makes no claim about transfer size.

### What didn't work

- `head -30 .docmgr.yaml` reported `head: cannot open '.docmgr.yaml' for reading: No such file or directory`. A follow-up `cat .docmgr.yaml | head` reported `cat: .docmgr.yaml: No such file or directory`. Use the configuration resolved by `docmgr status --summary-only`. Ticket creation had already succeeded.

### What I learned

Liveness is relative to the consumer. The Common Lisp debugger and the collector need different sets. The driver needs the pending return type in addition to the live words.

### What was tricky to build

The native runner has fixed export signatures. A variable-shaped packet in the first sketch would leave a gap. A discriminator and lanes for the widest alternative fit the existing API.

### What warrants a second pair of eyes

Check that the marker survives planning and that the inner loop can resume at the increment even when the source instance has gone away.

### What should be done in the future

Derive the second half of the design from the duplicate-snapshot case and record the obligations that cannot be inferred from a numerical result.

### Code review instructions

Read §§1 and 4 together. Follow the missing child result into the physical call interface in §6.

### Technical details

Source assertions, arithmetic on paper and future acceptance criteria have different evidentiary weight. The chapter labels each. No implementation or commit in this step.

## Step 3: Review the handoff as a chapter

The first complete draft followed the compiler as far as a valid set of frames. The second half uses two copies of an image to show why a kernel needs an admission record, then a lost reply to show why a service needs an operation record. The four OS projects ask different questions of the same saved computation.

### Prompt Context

**User prompt** See Step 1. The user explicitly reserved implementation for the colleague.

**Assistant interpretation** Set out an independently reviewable proposal, with no feature branch, prototype, tests or gate submission.

**Inferred user intent** Equip a new contributor to make tradeoffs and enable later review of their solution.

### What I did

- Worked through cancellation, acceptance, lost notification, simultaneous admission, a previous worker and delayed output. Used the Chubby sequencer discussion and RIFL's completion records as comparisons.
- Added reading paths to the index, related the source files with docmgr and marked future implementation tasks separately.
- Revisited the chapter from the opening sum through the closing review. Checked the existing API names and corrected examples and captions.
- Confirmed Node v24.18.0 could resolve a repository-relative path with `fs.existsSync`. Used that for Markdown link inspection. All 25 guide paths and 4 index paths resolve locally. The guide has 16 paired fenced blocks. Ran `docmgr doctor --ticket CTK-OS-002 --stale-after 30` with “All checks passed”.

### Why

The reviewer needs both a numerical counterexample and an execution history. Seeing the expected result alone establishes neither the saved return path nor exclusive authority.

### What worked

The exercise about a request that arrives before the resource sees a new generation exposes the difference between checking a remembered counter and checking current ownership at commit. The final review separates successful admission from progress after a crash.

### What didn't work

- `sed -n '18,60p' os/textbook/checks/18-migration.js | head -22` printed `sed: couldn't flush stdout: Broken pipe` when head closed. The row of interest was visible and was also checked directly in the file.
- A repeat of the read-only `node - "$g" "$t/index.md" <<'NODE'` link check concatenated its terminator and the next command as `NODEhead -48 "$g"`. Node reported `SyntaxError: Unexpected string`. Putting the terminator on its own line gave the counts above.

### What I learned

A stable operation identity must survive a change of runner. A generation number alone neither prevents two fresh workers on the same node nor identifies a duplicate logical operation after a move.

### What was tricky to build

**Teaching gaps.** The first diagram assumed familiarity with i32, the driver and the stack boundary. The revision introduces them before relying on them. The return diagram now traces the loop back to the increment and explains why the driver must retain the multiplier.

**Technical corrections.** The effect example requires a different suspension point from the sum. It now explicitly parks the driver after sending an append. The terminal return path checks for an empty chain before invoking any caller. The image example and decoder use the same SSA field name.

### What warrants a second pair of eyes

This is an author's review. Ask a new reader to explain why a repeated snapshot is valid in Glass but cannot itself authorize a second live worker. Ask the implementer to identify the actual handoff between architectures.

### What should be done in the future

Keep the four colleague tasks open. When there is implementation evidence, compare the recorded entry sequence, coordinator transitions and committed requests against §10 before adapting the draft to the book.

### Code review instructions

Use the ticket index to follow the compiler and OS reading paths separately. The guide covers existing behavior, the proposed design and the conditions under which the proposal would work. There is no patch to the compiler or runtime to review.

### Technical details

The source snapshot is `b09a630`. The workspace also contains local `os/IDEAS.md`. The guide points to that working note separately from its references to tracked code. No commit was made for this handoff.

## Step 4: Deliver the design to reMarkable

The chapter went to the requested reMarkable account as one PDF with a table of contents. The diary and implementation checklist stay in the repository.

### Prompt Context

**User prompt** See Step 1 for the original upload request.

**Assistant interpretation** Send the design guide to the dated ticket folder.

**Inferred user intent** Read the chapter away from the development machine while the colleague works.

### What I did

Ran the following command once after the guide and source links were finalized.

```sh
remarquee upload bundle ttmp/2026/12/19/CTK-OS-002--continuations-and-the-right-to-resume/design-doc/01-moving-a-running-computation-and-deciding-who-may-resume-it.md --name "CTK-OS-002 Continuations and the Right to Resume" --remote-dir /ai/2026/12/19/CTK-OS-002 --toc-depth 2 --non-interactive
```

### Why

One chapter can be annotated as a unit on the tablet. Keeping the administrative material separate makes the table of contents useful to a reader.

### What worked

The upload command exited with code 0 and returned this receipt.

```text
OK: uploaded CTK-OS-002 Continuations and the Right to Resume.pdf -> /ai/2026/12/19/CTK-OS-002
```

### What didn't work

No delivery failure. The upload needed no overwrite or reauthentication.

### What I learned

The receipt confirms the cloud destination. It does not report the synchronization state of a physical tablet.

### What was tricky to build

The source paths and the reMarkable folder use the same ticket number. The PDF title is shorter than the guide's descriptive source filename.

### What warrants a second pair of eyes

The PDF was delivered using the standard upload workflow. Physical tablet sync and the on-device layout have not been independently inspected.

### What should be done in the future

Use the colleague's observations when producing the eventual textbook chapter.

### Code review instructions

Read the chapter linked from the ticket index. The future implementation tasks remain unchecked.

### Technical details

The deliverable is documentation only. The upload used the guide as its sole input and a table of contents depth of two to include sections and subsections. There is no implementation commit.
