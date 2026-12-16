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
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/format-numbers.ts
      Note: Exact decimal scaling and padding
    - Path: repo://apps/common-lisp/src/world/format-plan.ts
      Note: Inspectable graph and structure validation
    - Path: repo://apps/common-lisp/src/world/format.ts
      Note: Execution and field scopes
    - Path: repo://apps/common-lisp/src/world/output.ts
      Note: Printer bindings and stream integration
    - Path: repo://apps/common-lisp/src/world/pretty-layout.ts
      Note: Width and line breaking
    - Path: repo://apps/common-lisp/src/world/pretty.ts
      Note: Logical blocks and callback state
    - Path: repo://apps/common-lisp/src/world/printer.ts
      Note: Readtable and graph syntax
    - Path: repo://apps/common-lisp/test/format.test.ts
      Note: Focused stress tests
ExternalSources: []
Summary: Investigate, implement and qualify FORMAT and the pretty-printer.
LastUpdated: 2026-12-15T13:55:03.324912111-05:00
WhatFor: Record the control grammar and runtime decisions.
WhenToUse: When extending printer controls or adjusting layout.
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

## Step 4 — Test nested printers, graph identity and numerical precision

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Audit callback lifetimes, shared output identity and the printed precision of narrow fields.

**Inferred user intent** Exercise independent programs against an established implementation, preserve the evidence and distinguish correctness from rendering choices.

**Commits** `79a69a2` shared graph labels across logical blocks. `99daef0` corrected field rendering and added the exact precision check.

### What I did

Kept labels and graph traversal state with the active print on each destination. Added cases for nested dispatch, PRINT-OBJECT, circular tails, repeated structures, fresh lines, garbage collection and a throw during output. Added `scripts/30-fields.mjs` with the Cartesian product of 17 signed, exact, fractional, small, large and zero inputs and 19 fixed, exponential, general and monetary controls. Compared each field with SBCL, then checked the value of the VM output independently.

### Why

Printing a sublist via a callback can reference an object already visible in the outer list. An independently created label map would declare the same object twice. A numerical comparison must also distinguish the precision requested by the directive from a reference implementation's spelling choice.

### What worked

All focused requests here and below used `npm run -s gate -- test --here --base a428eb0 --no-supersede --suites cl/format` in tmux. Tree `8620ead03e852cac` job `178ffb-j2` passed the cycle cases. Tree `038356ec0c82f66b` job `cb87b5-j2` passed 11 tests and compared 37 SBCL controls. Thirty-six strings matched exactly. Both systems read their own globe character literal and returned character code 127757. The spelling remained different in the callback output.

The first numeric request at `b033149d7012660a`, job `1f0a31-j2`, had 261 exact spellings. At `d2879449f2796ec4`, job `43d232-j2`, 281 of 323 matched. All 303 numeric fields satisfied the precision bound and the remaining 20 were overflow fields. I made matching overflow fields a hard assertion in the next run. The check found 44 midpoint ties among the numeric fields. The 42 spelling differences include how ties round and how much text free-width fields emit.

### What didn't work

Tree `592539c18769d636`, job `0a2ea0-j2`, reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal`. Actual output was `"(#1=[tag 33\nOK]\n #1#)"` and expected was `"(#1=[tag 33\nOK] #1#)"`. The expectation violated the rule for a [fill break after a multiline section](https://www.lispworks.com/documentation/HyperSpec/Body/f_ppr_nl.htm). I corrected the expected string. The numerical probe, though it had a passing verdict, showed that `~4F` emitted `0.12` on 0.125, where `.125` preserves another digit. I changed the width selection and added a hard regression for that case.

### What I learned

A reference agreeing with an error bound does not imply maximum retained precision. Keep both checks. SBCL can return `0.13` for a field where half-even selection returns `0.12` from 0.125. Both are at the same exact distance.

### What was tricky to build

The matrix first adjusts the input fraction for a fixed-field scale parameter. It then reconstructs the printed coefficient and exponent, accounting for sign, padding and decimal places. The entire comparison uses integer arithmetic.

### What warrants a second pair of eyes

Check width carry at powers of ten and the decision to elide a leading zero. Inspect the 42 spellings in `sources/30-fields-fixed.txt` before drawing conclusions about other implementations.

### What should be done in the future

Test combinations of the shared program paths under the larger ANSI selection.

### Code review instructions

Compare `sources/30-fields.txt` and `sources/30-fields-fixed.txt`. Follow the fields in `world/format-numbers.ts`. Review the graph and callback tests in `test/format.test.ts` alongside `sources/30-nested-fixed.txt`.

### Technical details

For a printed integer coefficient k with decimal scale e, express the scaled input as n/d in units of 10^e. The check is `2 * abs(k * d - n) <= d`. This is half the last printed place, including equality for either nearest choice at a tie. The [fixed-format rule](https://www.lispworks.com/documentation/HyperSpec/Body/22_cca.htm) determines the significance of width and decimal digits.

## Step 5 — Integrate ANSI printer cases and stress combinations of directives

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Review actual ANSI differences with the coordinator, test directive composition beyond the archive and remove the temporary Gate link.

**Inferred user intent** A printer that works across interacting controls, callable functions, stream column state and nested Lisp output.

**Commits** `3dcdabe` corrected readtable case, token escaping, print limits and incompatible FORMAT combinations. `f4471b7` made fields own their nested layout and made prefixes and suffixes visible to stream operations.

### What I did

The coordinator's ANSI runs exposed incorrect behavior in several groups. I checked the original forms in the registry catalog and added direct tests.

- `PPRINT-POP` advances the count of requested items even on NIL. The linear, fill and tabular convenience printers inspect the tail only when there is an actual tail to consume.
- The FORMAT structure stage tracks the offset of the last layout directive. A normal justification cannot enclose such a directive. An overflow-prefix justification excludes one anywhere in the control string.
- PRINC with `:capitalize` changes only letters subject to the readtable case. A potential number needs the full token test. For example `123!` may contain an embedded nonterminating macro character and does not require quoting. A printed literal space uses the graphic character. The named character form still emits `Space`.
- Large empty arrays bound the generated shape by both level and length before expansion. PRINT-UNREADABLE-OBJECT now evaluates supplied options in source order.
- After the archive run, I added six SBCL controls for ~A, ~W, ~T, ~&, case conversion and justification in logical blocks. I changed nested field scope and the representation of block affixes. The 72-column justification fallback now has a boundary test for streams without a known width.

### Why

A field can capture writes from arbitrarily nested Lisp callbacks. If ordinary text is captured but pretty markers are still being appended to the parent block, their order is corrupted. Also, Lisp can observe a column in the middle of a logical block. Its prefix must advance that column at the time the block begins.

### What worked

The Step 4 focused command passed 15 tests at `36333632dd03a385`, job `f93b6b-j2`. The coordinator reported all 1,184 selected ANSI programs, including 341 printer programs, passing at `969da5f395e890df` via `cl/ansi-io`. See `sources/c14-ansi4.txt`. This was before the extra combination probe.

The same six programs that exposed the interaction then matched on tree `a61f371189b96787` job `aa8af9-j2`. The final focused request `c03d6e09d495fec6` job `019085-j2` passed all 16 tests. There were 42 exact strings and one equivalent character spelling among 43 independent SBCL controls. Of 323 numeric rows, 281 matched exactly including all 20 overflow fields. The 303 numeric values satisfied the exact error bound. Removed only `57-format.local.ts` with `npm run -s gate -- unlink 57-format.local.ts`.

### What didn't work

The coordinator's earlier `cl/ansi-io` runs (jobs `52ffc8-j2` and `b33f9f-j2`) exposed the NIL pop bound, invalid justification controls, escaped space, macro-character token and symbol case issues above. The independent focused probe at `a62007eb2a6b5cfe` job `62b916-j2`, using the Step 4 command, reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: 5 !== 0` even though 15 individual node tests passed. The driver also compares independent SBCL results and five of six new programs differed. For example `(format nil "~:<~(~A~)~:>" '((HELLO WORLD)))` produced `(()hello world)` instead of `((hello world))` with pretty printing enabled. A 4-column tab following an opening parenthesis had one extra space. The other differences are retained verbatim in `sources/30-case.txt`.

### What I learned

Keeping a single stream word lets named functions observe stream identity. Field ownership is a separate decision. Isolating the layout collector for the duration of the existing output interception restores the execution order without dispatching any callback twice.

### What was tricky to build

`Pretty.field` suspends and reinstates the previous layout tape in a finally block. The nested field can therefore run the same renderer as an outer block. Affixes enter through Streams.write like all other output. The block metadata retains the suffix for line truncation and the prefix for repeated indentation. The normal renderer does not emit them a second time.

### What warrants a second pair of eyes

Inspect the dynamic column behavior when a tab or fresh line follows a conditional break whose final layout is still unknown. The focused tests cover prefix columns, explicit newlines, and independent conditional breaks. No claim of exhaustive layout equivalence is implied.

### What should be done in the future

The coordinator owns the rerun of integrated ANSI selection, consumers and checks after the last change. Additional checks can compare more nested dynamic margins and user dispatch methods.

### Code review instructions

Read `world/format-plan.ts` for static constraints, `world/printer.ts` for token and character rules and `world/pretty.ts` plus `world/pretty-layout.ts` for the effectful collection and passive width calculation. Diff `sources/30-case.txt` with `sources/30-field-scope.txt`. The scripts and local suite are `scripts/30-format.mjs`, `scripts/30-fields.mjs` and `gate/57-format.ts`.

### Technical details

Relevant references are the [readtable-case rules](https://www.lispworks.com/documentation/HyperSpec/Body/22_accb.htm), [potential number grammar](https://www.lispworks.com/documentation/HyperSpec/Body/02_caa.htm), [printing characters](https://www.lispworks.com/documentation/HyperSpec/Body/22_acb.htm), [PPRINT-POP](https://www.lispworks.com/documentation/HyperSpec/Body/m_ppr_po.htm), [logical blocks](https://www.lispworks.com/documentation/HyperSpec/Body/22_ceb.htm) and [justification](https://www.lispworks.com/documentation/HyperSpec/Body/22_cfb.htm).
