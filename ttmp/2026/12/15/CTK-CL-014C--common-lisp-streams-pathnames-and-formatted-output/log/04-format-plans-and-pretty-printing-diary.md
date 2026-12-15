---
Title: Format plans and pretty printing diary
Ticket: CTK-CL-014C
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Investigate, implement and qualify FORMAT and the pretty-printer."
LastUpdated: 2026-12-15T13:55:03.324912111-05:00
WhatFor: "Record the control grammar and runtime decisions."
WhenToUse: "When extending printer controls or adjusting layout."
---

# Format plans and pretty printing diary

## Step 1 — Establish the control language and independent expectations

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


**Assistant interpretation** Implement the formatter, printer and pretty-printing part of CTK-CL-014C, using the shared Streams service.

**Inferred user intent** Treat FORMAT as a nontrivial compiler client and preserve the observable behavior of the running Lisp system.

### What I did

Read the revised guide at `5b8b69d`, inspected Output and Printer, and traced their entry points through Conditions, Machine and Session. Reviewed the Gate playbook, installed a temporary 57-format link, and used a tmux session for `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/format`. I collected expected outputs for 32 reviewed Lisp expressions as Unicode code points and removed the link.

### Why

Reading a reference string through its displayed representation would conflate string syntax with the characters emitted by the directive. The source uses a real SBCL program writing the codes in decimal. The comparison will decode each line to a JavaScript string.

### What worked

`b78b5068153a2dfe` passed with job `7cca7e-j2`. The control `~:@{~A~^ and ~A~:^; ~}` returned `A and B; CD and E` on the three sublists. The first escape on the singleton sublist skips the separator. The colon escape tests the outer sublist cursor. Linear breaks produced three lines for AA, BB, CC at a margin of eight. Fill breaks used two.

### What didn't work

First submission `3c711f36026fe7de`, `90cbf5-j2`, with the same command reported `no dispatch function defined for #\\!`. The driver had consumed the backslash before invoking SBCL. I used raw JavaScript string literals and fixed the comma after the comma character parameter. The evidence-copy helper initially targeted the preceding ticket, so `head -10 ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/sources/30-reference.txt` reported `No such file or directory`. Moved the new file to this ticket and changed the helper.

### What I learned

Symbol ABC is a potential numeric token in base 16 and SBCL protects it with vertical bars. A globe named by SBCL's implementation-specific character name should be compared by character identity, with an independent test of the literal callback value. Arithmetic padding and Roman notation have direct string controls.

### What was tricky to build

The runtime must let arbitrary functions write on the destination while delaying layout. The coordinator added a dynamically scoped Streams.withOutput contract that can intercept output from any writer. It enables one effectful execution per logical block.

### What warrants a second pair of eyes

Check whitespace after an escaped newline, the distinction between character and UTF-16 offsets, omitted parameters and nested escapes. Verify the binding of the printer flags in callback functions.

### What should be done in the future

Create the pure plan graph, exercise its source spans, then connect execution to the live streams, printer and callbacks.

### Code review instructions

Read `scripts/30-format.mjs` and `sources/30-reference.txt`. Install `gate/57-format.ts` by file for the command above and unlink just `57-format.local.ts` after each focused request.

### Technical details

The directive grammar comes from [CLHS formatted output](https://www.lispworks.com/documentation/HyperSpec/Body/22_c.htm). [Iteration](https://www.lispworks.com/documentation/HyperSpec/Body/22_cgd.htm) defines the four sources of arguments. [Escape upward](https://www.lispworks.com/documentation/HyperSpec/Body/22_cib.htm) defines the scope of each exit. [Named callbacks](https://www.lispworks.com/documentation/HyperSpec/Body/22_ced.htm) receive the stream, object, colon flag, at sign flag and parameters.

## Step 2 — Compile the plan and implement numeric fields

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Preserve every control parameter and test field rendering independently of stream construction.

**Inferred user intent** Give a contributor an inspectable plan with deterministic tests before adding I/O.

**Commits** `6a28aea` recorded the reference. `a8f31cc` introduced the plan, graph and grammar tests.

### What I did

Built `formatCompiler(control)` over the toolkit's existing graph. The control, tokens and plan stages separate source, parameter scanning and matched clauses. Added exact rational scaling for fixed-width fields and candidate rounding with `real.ts::roundTo` for free output. Added cardinal, ordinal, Roman and grouped integer text.

### Why

An explicit stack matches delimiters once and keeps nested iteration bodies reusable. Input offsets follow the reader's UTF-16 convention. Character parameters consume a Unicode scalar. Decimal rounding on the exact numerator and denominator avoids additional binary rounding from multiplying a Number by a decimal power.

### What worked

`npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/format` passed on `9c16ec66501fd83f`, job `c3ab88-j2`, for the plan. The extended request passed at `00126fb0ab50e6d8`, job `b73cc5-j2`. All four tests passed, including a graph extension that counts directives, diagnostics at mismatched delimiters, half-even rounding, subnormals, signed zero and the largest finite single and double floats.

### What didn't work

Automatic permission review of the first tmux launch for the numeric request timed out before submission. It reported `The automatic permission approval review did not finish before its deadline.` The permitted retry ran successfully. No verdict was counted for the unsubmitted request.

### What I learned

An omitted parameter differs from a supplied parameter with value zero. Directive V also has to consume an argument before a later # parameter observes the number remaining. Both are instructions in the plan. Graph inspection consumes none.

### What was tricky to build

Shortest decimal output tests increasing numbers of significant digits, up to the round-trip bound ceil(1 + p log10 2) for p binary digits. At each step it compares the rounded decimal fraction with the initial source precision. Signed zero is handled separately. Explicitly rounded fields retain exact rational input.

### What warrants a second pair of eyes

Check exponent carry at powers of ten, grouped radix notation on negative bignums, and logical blocks containing literal prefixes.

### What should be done in the future

Bind plan execution to argument cursors and live streams. Run the comparison on the integrated runtime and record every discrepancy.

### Code review instructions

Start at `format-plan.ts::formatCompiler` and `format-numbers.ts::realField`, then inspect `test/format-plan.test.ts` and `test/format-numbers.test.ts`.

### Technical details

For `~,2F` the implementation computes the quotient and remainder of the magnitude times 100 divided by its exact denominator. Twice the remainder determines direction and ties select the even candidate. See [CLHS fixed fields](https://www.lispworks.com/documentation/HyperSpec/Body/22_cca.htm), [exponential fields](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm) and [general fields](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccc.htm).

## Step 3 — Connect dynamic controls, printers, formatting and layout

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Execute the structured plan in an active machine, with nonlocal control transfers and the shared destination stream.

**Inferred user intent** Give FORMAT, printer callbacks, debugging and ordinary stream writes one ownership model.

**Commits** `18e37cd` added numeric formatting. `26db2a4` replaced the previous Output dispatcher and added the renderer, logical blocks and printer tests.

### What I did

Added `format.ts` with argument cursors, clause and iteration execution, named functions, dynamic parameters and nested control strings. Registered FORMATTER using a captured token traced by the heap. Its plan belongs to the closure's lifetime. Updated Printer for iterative streaming, dynamic symbol and radix rules, level and length control and pathname recognition. Replaced Output's stream implementations with calls to the coordinator's Streams. Added `pretty.ts` and `pretty-layout.ts` for logical block scope, local PPRINT-POP calls, dispatch table ownership, delayed measurement, line limits and indentation.

### Why

FORMAT and pretty layout share effects. For example, a callback can write through ordinary PRINC, explicitly force collection and then throw to its caller. A reverse traversal of events can measure text already written by the callback. Reinvoking the callback to measure it could write twice, signal a second condition or consume more arguments.

### What worked

`npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/format` passed on `00cd210dc90ddcee`, job `2394f5-j2`. Nine tests passed, including fresh-world compiled FORMATTER use, nonlocal exit from a control function, Unicode strings with fill pointers, nested iteration, dynamic dispatch priorities and graph labels. Thirty-one of 32 reference strings matched exactly. The character literal 🌍 appears in the VM as a single character. SBCL uses EARTH_GLOBE_EUROPE-AFRICA. The check admits just that explicit spelling difference on the named callback case, with the actual outputs retained separately.

### What didn't work

All requests used the same command above.

- `26150f5ef8179ed3`, `44818b-j2`, reported `<string>:1: unbound function WITH-OUTPUT-TO-STRING` while that stream macro was in progress. The first comparison also exposed the Unicode spelling difference. The final check uses the installed macro.
- `2b1df6040819ba5f`, `0011f5-j2`, reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal` because the test expected `(# d ...)`. Under print base 16 the D symbol needs escaping, giving `(# |D| ...)`.
- `103ef4980bd67b2d`, `728f2d-j2`, and the following `bd336e-j2` both retained a doubled quote in the test form. It returned `(quote #1=(x . #1#))`. The attempted sed substitution `sed -i '80s/\.replace.*/),/),/' apps/common-lisp/test/format.test.ts` reported `sed: -e expression #1, char 20: unknown option to `s'`. I removed the redundant string replacement in a patch and reran.

### What I learned

A named function with dynamic parameters must see the real destination and the current cursor after parameter consumption. The probe records its stream identity, parameter values and call count under justification. The code that appends to a fill-pointer string must release the temporary stream without closing the caller's destination.

### What was tricky to build

A logical block needs two distinct actions on exhaustion. Its local macro can end the body normally. A nonlocal transfer from elsewhere must propagate unchanged. The implementation uses Machine.withEscape for the first case and relies on the existing control machine for the second. The pretty dispatch table traces each type, function and priority. Dispatch protects a snapshot if a SATISFIES predicate edits the table during lookup.

### What warrants a second pair of eyes

Check custom printer recursion, partial output around an exit, graph labels across logical blocks and width choices for omitted floating parameters.

### What should be done in the future

Audit nested printing and graph ownership. Review the integrated typecheck and archive evidence with the coordinator.

### Code review instructions

Start at `Output.write` and `Formatter.run`. Follow `Pretty.collect` and `LayoutTape.render`, then check the stress assertions in `test/format.test.ts`. See `sources/30-engine-fixed.txt` for the actual gate output.

### Technical details

[Logical block notation](https://www.lispworks.com/documentation/HyperSpec/Body/22_ceb.htm) uses a closing colon to select logical blocks. [Justification](https://www.lispworks.com/documentation/HyperSpec/Body/22_cfb.htm) applies to the ordinary closing delimiter. Both constructs preserve nested clauses in the plan.
