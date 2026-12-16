---
Title: Qualifying composite streams and the Common Lisp printer
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/format-numbers.ts
      Note: Exact decimal coefficient rounding and exponent overflow
    - Path: repo://apps/common-lisp/src/world/format-plan.ts
      Note: Lower implicit fill opportunities into existing layout operations
    - Path: repo://apps/common-lisp/src/world/format.ts
      Note: FORMAT control execution and callbacks
    - Path: repo://apps/common-lisp/src/world/native-transfer.ts
      Note: Immediate requests for bare control-variable references
    - Path: repo://apps/common-lisp/src/world/pretty.ts
      Note: Ownership of the dispatch table entries
    - Path: repo://apps/common-lisp/src/world/printer.ts
      Note: Readtable-sensitive symbol emission
    - Path: repo://apps/common-lisp/src/world/streams.ts
      Note: Direction queries and composite stream construction
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/03-run.mjs
      Note: Original registered tests and chapter observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/86-print-effects.mjs
      Note: Controlled RT experiments for priority mutations and floating-point output
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/87-fields.lisp
      Note: Same finite input fields on CTK and SBCL
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/88-compare.py
      Note: Join original ordered outcomes across modes without substituting answers
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/88-coeff-exact-log.txt
      Note: Independent decimal checks with identical binary inputs
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/88-comparison-log.txt
      Note: Observed outcome changes by original identity
ExternalSources: []
Summary: Preserve constructor contracts, Lisp-visible error fields, readable symbol identity and original RT comparisons.
LastUpdated: 2026-12-16T01:03:20.361886051-05:00
WhatFor: Interpret the archive through the runtime operations it actually exercises.
WhenToUse: Before implementing, testing or reviewing stream and printer qualification changes.
---

# Qualifying composite streams and the Common Lisp printer


## Scope and observations

Read [the release guide](../design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md) for the candidate and supported platforms. This supplement follows the actual calls made in the `streams` and `printer` chapters. The input to these experiments is the pinned `sbcl/ansi-test` suite, revision `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`, in the same synchronous Lisp environment as that guide. The Common Lisp application owns the changes. No new toolkit primitives, runtime dependencies or image layout are needed for these observations.

The registry contains 803 stream tests and 2,398 printer tests. Its printer chapter includes generated `FORMAT` cases. Reading just the literal `DEFTEST` forms would omit much of that chapter. The [first partial capture](../sources/85-initial.txt) from local x64 VM job `7647d9-j3` ends at the start of `PRINT.SYMBOL.RANDOM.4`. It records 800 successful stream tests and three failures. Another four failures were already visible in the printer chapter. These are results for that execution prefix. They do not predict the remaining tests.

| Upstream identity in the prefix | Expected behavior | What the recorded result shows |
|---|---|---|
| `MAKE-BROADCAST-STREAM.ERROR.2` | A caller can distinguish an unsuitable argument with `TYPE-ERROR` | A `STREAM-ERROR` escaped |
| `MAKE-TWO-WAY-STREAM.ERROR.5`, `.7` | The condition identifies the wrong input or output operand | A `STREAM-ERROR` escaped for each direction |
| `COPY-PPRINT-DISPATCH.ERROR.2` | The supplied object fails membership in the reported expected type | `TYPEP` accepted the object because the runtime reported `T` |
| `PRINT.SYMBOL.RANDOM.1` through `.3` | A readable rendering of an interned symbol resolves to the original symbol | A name such as lowercase `a` was read as uppercase `A` |

The first step in reviewing one row is to identify its observer. The archive's `CHECK-TYPE-ERROR` both handles a condition and inspects its slots. Its result is an empty discrepancy list, represented in Common Lisp by `NIL`, on success. A failed test can therefore print a list of examples even when the runtime did signal the correct class of condition. The function `RANDOMLY-CHECK-READABILITY` in `auxiliary/printer-aux.lsp` prints with randomized controls, restores a standard readtable when readability is required, binds the read radix to the print radix and reads the output. Its observer is the identity or structure of the reconstructed object.

## How an operation reaches the runtime

A `Session` owns a live `World` and a `Machine`. The world contains interned symbols, a typed heap, the class and type relations, and the readtables. A `Word` is a Lisp value in this world. It can designate a heap object, so an object's Lisp identity must survive any host operation that allocates or calls a user method. A JS string such as `"STREAM"` names a standard type only after resolution to the corresponding symbol in this world. A Lisp list of symbols can express a more specific condition.

```text
RT:DO-TEST on the registered Lisp symbol
  |
  +-- evaluate the original entry.form in its dynamic context
  |     |
  |     +-- MAKE-...-STREAM ---------> Streams.group or Streams.pair
  |     |                                -> direction query -> port or Gray method
  |     +-- COPY-PPRINT-DISPATCH ----> Pretty.copy -> Pretty.entries -> map by Word
  |     +-- WRITE / FORMAT ----------> Output -> Printer or selected Lisp printer
  |                                        -> logical layout -> stream operations
  |
  +-- check the actual Lisp value packet with RT's predicate
          |
          +-- return the registered symbol on success, NIL on failure
```

When diagnosing a bad value, inspect the decoded `RESULT` row after the `START` record for that exact name. On errors `typeFault(world, datum, expected, message)` in [faults.ts](../../../../../../apps/common-lisp/src/world/faults.ts) supplies the Lisp condition fields. A Lisp handler can call both [`TYPE-ERROR-DATUM` and `TYPE-ERROR-EXPECTED-TYPE`](https://www.lispworks.com/documentation/HyperSpec/Body/e_tp_err.htm). A JavaScript exception with the same message cannot implement that interface.

## Validate the actual stream component

The supported constructors take existing streams that implement the requested direction. They include built-in string and file streams, synonym streams resolved under a dynamic binding, other composite streams, and Common Lisp Object System (CLOS) methods from the Gray extension. The APIs have different shapes.

| Constructor | Roles checked during construction |
|---|---|
| [`MAKE-BROADCAST-STREAM`](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_bro.htm) | All arguments support output. Zero arguments are allowed. |
| [`MAKE-CONCATENATED-STREAM`](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_con.htm) | All arguments support input. Zero arguments are allowed. |
| [`MAKE-TWO-WAY-STREAM`](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_two.htm) | The first supports input and the second supports output. |
| [`MAKE-ECHO-STREAM`](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_ech.htm) | The same two roles apply. Echo uses the same constructors as a CTK implementation choice. |

[stream-ops.ts](../../../../../../apps/common-lisp/src/world/stream-ops.ts) registers these functions and the direction predicates. [streams.ts](../../../../../../apps/common-lisp/src/world/streams.ts) owns the port graph. `Streams.direction` already follows synonyms and invokes a Gray property method when appropriate. Reuse that query. Checking the record tag alone cannot distinguish an input string stream from an output string stream, which share a tag. The port stores the direction.

The simple change of replacing `Streams.require` with a type error everywhere would change operating a stream after construction. That helper also serves `READ-SEQUENCE`, `FRESH-LINE` and other I/O. Keep those checks. Make construction a separate caller of the same direction query. Report an unsuitable component as the original word supplied to the constructor, including when that word denotes a synonym.

```text
checkComponent(component, role)
    if direction(component, role) succeeds, continue
    predicate = INPUT-STREAM-P or OUTPUT-STREAM-P according to role
    expected = (AND STREAM (SATISFIES predicate))
    report "expected an input stream" or "expected an output stream"
            with component and expected

pair(input, output)
    checkComponent(input, input role)
    checkComponent(output, output role)
    allocate the pair using the supplied stream words
```

The order of the clauses in `AND` matters for a useful type specifier. `STREAM` first restricts the domain of the direction predicate. [arrays.ts](../../../../../../apps/common-lisp/src/world/arrays.ts) uses this technique for vectors with fill pointers. [types.ts](../../../../../../apps/common-lisp/src/world/types.ts) already evaluates `SATISFIES` in the live machine. Build the type only when signaling, so the successful path performs one direction query. Do not cache direction on the composite. A synonym target can change through a later special binding.

An authored test should retrieve both fields and check more than the class.

```lisp
(let ((wrong (make-string-input-stream "x"))
      (good (make-string-output-stream)))
  (handler-case (make-broadcast-stream good wrong)
    (type-error (problem)
      (let ((expected (type-error-expected-type problem)))
        (values (eq (type-error-datum problem) wrong)
                (typep wrong expected)
                (typep good expected))))))
```

The ordered results should be `T`, `NIL`, `T`. A test which checked the condition alone would miss the overly broad expected type. A test which checked only rejection of the datum would permit reporting the empty type on every error.

## Reuse the pretty-printer's nominal type

A pretty-print dispatch table maps Lisp type specifiers to printing functions with priorities. `Pretty.select` picks an entry in priority order. Calling a type predicate can execute Lisp, mutate the table and cause collection, so the existing implementation takes a snapshot of the entries and protects their values. Keep that lifetime rule. The problem in the failing case occurs before printing, during table lookup.

[`COPY-PPRINT-DISPATCH`](https://www.lispworks.com/documentation/HyperSpec/Body/f_cp_ppr.htm) creates a fresh table from an existing one. `NIL` selects the original dispatch defaults. [`PPRINT-DISPATCH`](https://www.lispworks.com/documentation/HyperSpec/Body/f_ppr_di.htm) also accepts `NIL`. [`SET-PPRINT-DISPATCH`](https://www.lispworks.com/documentation/HyperSpec/Body/f_set_pp.htm) updates a table. These operations default an omitted table to the special binding of `*PRINT-PPRINT-DISPATCH*`. A caller can distinguish an omitted table from explicitly selecting the original defaults.

[pretty.ts](../../../../../../apps/common-lisp/src/world/pretty.ts) already labels the heap record with `CTK::PPRINT-DISPATCH-TABLE`. `Types.of` returns the first symbol of a tagged record, and `NominalTypes.derives` accepts identity of the actual and requested symbol. Resolve that tag from the current world for allocation and for the expected type on a failed lookup. Include `NULL` in the expected type of the two operations that accept it. Do not capture heap words in a process-global constant. A restored session has its own package and record identities.

The alternative of adding a predicate as a new kernel primitive would repeat the existing tag check and change the startup manifest. A broad `T` type also loses the information that an actual dispatch table must satisfy the reported type. Exercise all three operations with a table, `NIL` where supported, and a non-table. Verify that the copied table has independent entries and that an error handler can distinguish it from an unrelated record such as a readtable.

## Print a symbol for the reader that will consume it

The case of the characters in a symbol name is part of its identity. The [effect of readtable case on the printer](https://www.lispworks.com/documentation/HyperSpec/Body/22_accb.htm) governs display. The separate [`*PRINT-READABLY*` rule](https://www.lispworks.com/documentation/HyperSpec/Body/v_pr_rda.htm) requires output that can be read using a standard readtable. This second rule is observable when the writer has a nonstandard case mode.

```lisp
(let* ((symbol (intern "a"))
       (*readtable* (copy-readtable nil)))
  (setf (readtable-case *readtable*) :invert)
  (let ((text (write-to-string symbol :readably t)))
    (let ((*readtable* (copy-readtable nil)))
      (values text (eq symbol (read-from-string text))))))
```

The unescaped rendering `A` appears to work if tested using `:INVERT` both times. A standard reader upcases that spelling to `A` and interns the wrong name. The quoted spelling `|a|` preserves the lowercase name. The same issue can occur in a package prefix. The prefix and symbol must both survive a standard read.

[output.ts](../../../../../../apps/common-lisp/src/world/output.ts) resolves dynamic controls and [printer.ts](../../../../../../apps/common-lisp/src/world/printer.ts) emits symbols, including prefixes and escaping. Its current ordinary token check already rejects potential numbers, dot-only tokens, syntax characters and spellings that change under the active case rule. Extend that one check with the standard-fold condition for readable output. For the existing bare token grammar all letters are ASCII and the standard fold is uppercase. Non-ASCII names and punctuation outside that grammar already take the quoted path. Reuse the escaping code for vertical bars and backslashes. Keep ordinary display under the current case rules. Running the Lisp reader on candidate output would intern symbols or execute reader macros during printing and is therefore unsuitable.

```text
token(name)
    candidate = display according to readtable and print case
    if ordinary bare token checks pass and
       (readability was not requested or standard fold(candidate) equals name)
        use candidate
    else
        use multiple-escape syntax with embedded escapes
```

Test all four readtable case settings and the three print case choices. Include upper, lower, mixed and numeric-looking spellings, package qualification, escapes and strings with punctuation. Confirm that ordinary non-readable output still follows the active case mode. The matrix dimensions come from the language controls. Compare symbol identity after reading rather than freezing a particular valid spelling.

## Replay and review

Use a ticket-local Gate declaration that imports `registryInputs` and `registryArgs` from [50-bootstrap.ts](../gate/50-bootstrap.ts). Use the original [03-run.mjs](../scripts/03-run.mjs) invocation with selection `files,streams,printer` for a complete qualification run. The [ticket definition](../gate/85-streams.ts) also registers `files,streams` as a control. The earlier definition in commit `26117b1` ran the diagnostic selection `streams,printer`, which omits a directory created by the file chapter. It installs all 906 inputs, runs both registry drivers in order, checks registration against the historical inventory and executes the selected tests through the original RT code. Using a smaller hand-written driver for the measurement would discard generated cases. Run unit regressions in both `TK_CHECKS` modes. Exercise the VM and native profiles separately. The runner switches the evaluator after registry construction. Native invocation counts measure actual calls into generated code during a test. A nonzero count does not establish that all helper code ran natively.

For each replay, run [03-ledger.py](../scripts/03-ledger.py) against the Gate job log. Require 3,288 original identities in the same order, check the group counts and row digest, and inspect each failure packet. For comparison, expect 890 identities from the control and 3,201 from the diagnostic run. The Gate exit status of a collection job shows only that it collected the results. Retain all additional printer and `FORMAT` failures and extend this design before each additional change. Local regression examples belong in application tests and must never inflate the archived count.

## Follow the effects of an earlier printer test

The first replay reached dozens of similar errors soon after the first symbol cases. The [next diagnostic selection](../sources/86-observations.txt) retains the exact forms and packets for ten representative cases. A simple `PPRINT-FILL` of a list containing a single symbol can fail in the full registry even when the same call succeeds in a fresh session.

In the archived `auxiliary` sources, `*INITIAL-PRINT-PPRINT-DISPATCH*` captures the live default table. The helper `MY-WITH-STANDARD-IO-SYNTAX` binds `*PRINT-PPRINT-DISPATCH*` to that original table. A change made to its entries therefore outlives a particular call. `SET-PPRINT-DISPATCH.ERROR.4` creates a local table, but the inner call omits the optional table argument. Consequently the destination of that call is the dynamic default.

```text
earlier                                  later
  *PRINT-PPRINT-DISPATCH*                  MY-WITH-STANDARD-IO-SYNTAX
            |                                       |
            v                                       v
       mutable table  <-------------- *INITIAL-PRINT-PPRINT-DISPATCH*
            |
            +-- entry with type T and function IDENTITY
                       |
                  invocation with two arguments when printing any value
```

This is a hypothesis about the observed `PROGRAM-ERROR`, and can be tested. Use [02-registry.mjs](../scripts/02-registry.mjs) to load all forms. In the same session run `PPRINT-FILL.4` before and after `SET-PPRINT-DISPATCH.ERROR.4` and inspect the two values of `PPRINT-DISPATCH` on a symbol. The alternative of skipping the earlier test or reinstating defaults between all examples would discard the observable problem. Report the targeted sequence separately from the full chapter. Both invocations of the repeated case belong only to the diagnostic.

The [priority parameter](https://www.lispworks.com/documentation/HyperSpec/Body/f_set_pp.htm) is real. Currently comparing against an existing entry happens to inspect the value. The first insertion and replacement of the sole existing entry can avoid that comparison. Use the same real-number predicate as the numerical primitives at the point of accepting a priority, independent of the size of the table. Preserve ordering of integers, ratios and floats using `compareReal`. Exercise an empty table and a table with an existing entry of the same key. This makes a valid user-specified function independent of the order in which a table was populated.

[`PPRINT-NEWLINE`](https://www.lispworks.com/documentation/HyperSpec/Body/f_ppr_nl.htm) admits four named kinds. [`PPRINT-INDENT`](https://www.lispworks.com/documentation/HyperSpec/Body/f_ppr_in.htm) and [`PPRINT-TAB`](https://www.lispworks.com/documentation/HyperSpec/Body/f_ppr_ta.htm) share the name-selection code but have their own sets of keywords. Reuse the exact lists passed to `Pretty.mode` when reporting a Lisp `MEMBER` type. The simpler generic program diagnostic loses the accepted choices and prevents the upstream type observer from asking whether `:FILL` is an acceptable newline parameter.

### Structure names and unreadable-object separators

The structure class and slot keys in [the default structure syntax](https://www.lispworks.com/documentation/HyperSpec/Body/22_acl.htm) carry identity in their packages. A caller may use `PRINC` or request `:ESCAPE NIL` for the values of the slots while still relying on those identifiers. The printer already emits a slot keyword using a local escape override. Extend the same treatment to the structure name. Turning escaping on for every part of the structure would also add quotes around its string data. Use a structure in another package and a string field to verify both observations at once.

[`PRINT-UNREADABLE-OBJECT`](https://www.lispworks.com/documentation/HyperSpec/Body/m_pr_unr.htm) places a space after an included type and before an included identity. The two delimiters coincide when both fields are included and the macro body is absent. An explicitly supplied body with no output is a different case. Look at the presence of the body thunk, independent of its result and independent of stream position. Buffering the body just to test its length would alter stream effects.

| Type requested | Body supplied | Identity requested | Fields between the brackets |
|---|---|---|---|
| yes | no | no | type then one space |
| no | no | yes | one space then identity |
| yes | no | yes | type, one space, identity |
| yes | yes | yes | type, space, body output, space, identity |

The identity spelling is implementation-defined. Compare it across writes of the same object without depending on an address value. The macro evaluates each of its body forms once, returns one `NIL` and preserves the existing `PRINT-NOT-READABLE` behavior when readable output is mandatory.

### Omitted and negative FORMAT parameters

The [parameter rules](https://www.lispworks.com/documentation/HyperSpec/Body/22_c.htm) make `V` consume an argument. If that argument is `NIL` the parameter is omitted. This distinction matters in [the radix directive](https://www.lispworks.com/documentation/HyperSpec/Body/22_cba.htm) because a completely unspecified radix selects cardinal, ordinal or Roman notation. The existing `Formatter.params` already converts that argument to `undefined`. Inspect the effective parameter values when selecting the integer rendering rule. Inspecting the length of the parameter array alone would treat `~vR` with a `NIL` argument as a supplied decimal radix. Do not filter elements from the array because all later parameter positions would then shift.

An integer directive has a [minimum field width](https://www.lispworks.com/documentation/HyperSpec/Body/22_cbb.htm). Negative minima can never require left padding because the rendered width is a nonnegative character count. The upstream `FORMAT.D.28` uses a negative value well outside the host's exact integer domain, and `FORMAT.D.29` supplies a negative bignum as a runtime variable. Preserve the parameter as a `bigint` until checking its sign. For an integer minimum, normalize any negative minimum to zero. Positive counts still go through the bounded `count` helper. Do not permit negative sizes in every directive or drop the existing allocation bounds. The same integer field code is used for arbitrary radix, decimal, binary, octal and hexadecimal. Apply the rule there once and exercise both `FORMAT` and a compiled `FORMATTER` closure.

```text
arguments -> Formatter.params -> bigint, character or omitted
                                  |
                                  +-- integerField
                                        no effective radix arguments -> English or Roman
                                        supplied radix -> digits, sign and grouping
                                        width minimum -> bounded nonnegative padding
```

The simplest alternative would coerce all parameters to JS numbers and test their sign during string construction. That loses exactness before the implementation decides whether a value actually requires storage. Keeping the change at the width consumer preserves signed exponent parameters, iteration counts and the rest of the `FORMAT` grammar.

### The first interrupted directive

The original job stopped during `FORMAT.A.58`. Its literal control is `~-100000000000000000000a`. The active width check attempted to budget the magnitude of a negative constraint as allocated string space. This is the second caller for the minimum-bound calculation above. In [`~A`](https://www.lispworks.com/documentation/HyperSpec/Body/22_caa.htm) and [`~S`](https://www.lispworks.com/documentation/HyperSpec/Body/22_cab.htm), the presented object and any requested padding already occupy a nonnegative number of positions. Normalize their minimum width and minimum padding in the same helper used by the integer field. The increment still controls the spacing between possible output widths. Keep the distinct [justification rule](https://www.lispworks.com/documentation/HyperSpec/Body/22_cfb.htm) separate because its chosen width is measured from a specified origin. The existing guard on positive counts remains necessary even when the input is trusted.

Record the interruption as a missing completion. A successful later invocation of the same expression is a new observation with its own tree identity. It cannot complete the earlier process retrospectively.

## Differential probes for finite real values

The original `FORMAT.E.1`, `.2` and `.26` diagnostics say `FLOATING-POINT-UNDERFLOW`. Before changing rendering, isolate the expression that generated the argument. In `printer/format/format-e.lsp` the test draws an exponent between the logarithms of the least and greatest finite positive float of a selected format. The subsequent computation may never reach the formatter. A fixed input at the least positive value and another between that value and the next representable number exercise the smallest endpoint. Include the normalized boundary as a control and run the equivalent checks for both physical float formats. Record each stage separately. Comparing the same small Lisp program with SBCL identifies a difference but does not by itself establish the standard's choice.

For `~F` and `~E`, the treatment of a missing digit count is separate from an explicit zero. Probe controls on either side of the shortest integral mantissa, controls with an explicit sign, a magnitude below one and a rounding carry. Collect both `FORMAT` and `FORMATTER` outputs in the application. Check the original upstream case after any rule changes. The [fixed-point rules](https://www.lispworks.com/documentation/HyperSpec/Body/22_cca.htm) and [exponential rules](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm) set different constraints on omitted precision. Keep the existing exact numerator and denominator calculations, including the handling of ties. A JS decimal conversion would introduce a different rounding policy and erase the distinction between the two Lisp float formats.

### Inspecting the suffix after an interrupted execution

Use the same registered symbols in a fresh registry to diagnose the remaining forms after `FORMAT.A.58` while the full replay runs. The order experiment in [86-print-effects.mjs](../scripts/86-print-effects.mjs) deliberately repeats one name, which makes it a suitable place for an optional diagnostic suffix. Use the independent chapter metadata from `withRegistry`. Start with the interrupted symbol, stop at the end of the printer chapter and emit an observation before advancing. Check that the anchor is found so an empty suffix cannot look useful. This avoids another handwritten loader. The suffix has no standing as release evidence because it excludes earlier program effects. A full `03-run.mjs` and `03-ledger.py` run is still required.

## Compile implicit fill opportunities into the existing layout operation

The [diagnostic suffix](../sources/86-suffix-sample.txt) reached its final entry. Of 1,164 observations, five lost an opportunity for a newline, one passed a missing tab size, and one inserted unexpected padding. The first group has a common syntactic cause.

```lisp
(let ((*print-pretty* t) (*print-right-margin* 2))
  (format nil "~:@<~@{~A~^ ~}~:@>" 1 2 3))
```

The [logical-block terminator `~:@>`](https://www.lispworks.com/documentation/HyperSpec/Body/22_ceb.htm) requests fill breaks following groups of blanks in the body. The nested iteration in this example consumes the arguments of the same logical block. `~^` leaves the iteration when no arguments remain. For the first two elements, the blank belongs to the body. After the third element, `~^` suppresses that blank as well as its implicit break. The expected string is `"(1\n 2\n 3)"` with actual line breaks at those positions.

The current implementation splits literal strings during execution of each logical block. Its boolean `fill` argument is reset when execution enters `Formatter.iterate`. Passing the flag manually through more methods would preserve the same split on every iteration and risk forwarding it to a separate indirect format control. Instead, use a local transformation of the already matched block in [format-plan.ts](../../../../../../apps/common-lisp/src/world/format-plan.ts). At this point the compiler knows where the body ends and which literal regions supply the prefix and suffix.

```text
formatCompiler(control)                         execution in a Session
  control text
      | scan
      v
  tokens with UTF-16 source positions
      | match delimiters
      | lower implicit fill to the existing ~:_ directive
      v
  plan --------------------------------------> Formatter.run
                                                 |
                                      implicit or explicit ~:_
                                                 |
                                                 v
                                      Pretty.line(stream, FILL)
                                                 |
                                                 v
                                      LayoutTape.measure and render
```

Traverse the new clause arrays with an explicit work list. Visit an iteration body and alternatives that write to the current block. Respect independent logical blocks and separately formatted fields. Do not modify the original source tokens. For each run of spaces emit its literal text followed by a `~:_` operation with a zero-width source span at the end of the run. This preserves positions around a non-BMP character. Blank indentation following an [ignored newline](https://www.lispworks.com/documentation/HyperSpec/Body/22_cic.htm) has its own syntax and is excluded. The existing [layout algorithm](../../../../../../apps/common-lisp/src/world/pretty-layout.ts) will decide whether the following section fits, using the dynamic margin at the time of printing.

```ts
const g = formatCompiler('~:@<~@{~A~^ ~}~:@>')
const plan = g.get('plan')
const controls = g.node('explicit', ['tokens'],
  tokens => tokens.filter(t => t.kind === 'directive'))
const stages = controls.stages().describe()
```

The minimal caller needs only `get('plan')`. An extension can count explicitly authored controls from `tokens` while the renderer executes the expanded plan. Inspection is passive. Source strings survive across `FORMATTER` calls and image restoration, and the existing `Formatter.restore` recompiles the plan from the stored string. There is no new durable representation.

### Preserve the callback interface and field geometry

- [`~/name/`](https://www.lispworks.com/documentation/HyperSpec/Body/22_ced.htm) passes optional parameter positions to a user function. A `NIL` argument to `~v:/pprint-tabular/` therefore reaches the standard function as `NIL`. The [`PPRINT-TABULAR` example](https://www.lispworks.com/documentation/HyperSpec/Body/f_ppr_fi.htm) resolves the missing tab size to the standard default of 16. Apply this default in the function that owns it. Removing null parameters globally would shift the positions observed by other callbacks.
- In [justification](https://www.lispworks.com/documentation/HyperSpec/Body/22_cfb.htm) the only text segment of a plain field is right aligned. The implicit left padding occupies spare space. It does not create an additional gap between text segments for the minimum padding calculation. Preserve the separate explicit modifiers and the stepped width rule. Test an object wider than the requested minimum, a smaller object that needs alignment and two segments with one intervening gap.
- Numeric output must contain a digit. A narrow fixed-point field can round a small argument to zero. For omitted precision the zero fraction may supply the single digit after the point. For explicitly zero precision the whole part must supply the digit. Avoid reducing either representation to a bare decimal point. The existing overflow marker, sign, rounding and width calculations still control the outer field.

The [first SBCL comparison](../sources/87-before-log.txt) shows that both implementations print `1.` for `~2f` on `1` and `1.0e+0` for `~6e` on `1.0`. Those differ from individual expectations in the archive. The [fixed-point rule](https://www.lispworks.com/documentation/HyperSpec/Body/22_cca.htm) permits one zero fractional digit when it fits the stated width. The [exponential rule](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm) calls for a zero digit when the fraction is zero. Retain these distinct choices, test them explicitly, and report the exact upstream mismatches without changing the registry.

## Preserve the original filesystem prerequisite

The first two `streams,printer` runs after merging the arithmetic work exposed a concrete order dependency. `INPUT-STREAM-P.4`, `OUTPUT-STREAM-P.4`, `OPEN-STREAM-P.3` and `OPEN-STREAM-P.5` each open `scratch/foo.txt` for output. In a newly loaded registry that directory does not yet exist. They signal `FILE-ERROR` before reaching the predicates. The predecessor `ENSURE-DIRECTORIES-EXIST.8` in `files/ensure-directories-exist.lsp` intentionally starts without the scratch subdirectory and creates it. The subsequent tests depend on that effect.

The simplest alternative of creating the missing directory in the driver would make `ENSURE-DIRECTORIES-EXIST.8` see a different precondition. Use `files,streams` to confirm the dependency, then preserve the file chapter at the start of `files,streams,printer` in combined replays. Preserve the first runs with their actual selections, outcomes and hashes. Replacing four rows within a prior export would invalidate the digest and misrepresent which tests ran in one session. The supported set remains 803 stream identities and 2,398 printer identities. The file prerequisite has its own 87 rows which are counted separately.

A second comparison concerns the narrow field cases. Direct formatting calls showed a difference from the registry expectation in both SBCL and CTK. To verify this observation with original inputs, load the same two pinned drivers into SBCL in a private directory, select the reviewed small numeric entries including the generated `FORMATTER` forms, and call the original `RT:DO-TEST` once per selected name. Reuse the archive checksum, extraction and cleanup policy of [01-archive.mjs](../scripts/01-archive.mjs). The older literal-expression driver rejects some generated registrations by design, so it is insufficient for this comparison. Check each returned symbol, preserve RT's reported packet and label this as x64 reference evidence. A reference disagreement remains visible in the CTK ledger.

## What the controlled runs establish

The early disagreement about dispatch had a direct observable cause. [Before validating priorities](../sources/86-before-log.txt), `PPRINT-DISPATCH` first reported no selected method. After the non-real priority case it returned the symbol `IDENTITY` as the selected function. `PPRINT-FILL.4` changed from a pass to a failure. [After validation](../sources/86-effects-log.txt), both selector calls reported no selected method and all three calls returned their test symbols. These results explain why isolated reruns of only the failing print call could miss the defect.

For the seven disputed suffix cases, compare [the initial observations](../sources/86-suffix-sample.txt) and [the subsequent ones](../sources/86-suffix-fixed-sample.txt). The input is the same sequence beginning at `FORMAT.A.58`, compiled from the same reviewed registry in a fresh process. Both jobs reached the end of 1,164 entries. The discrepancy count for that diagnostic fell from seven to zero. The direct compiler test in [format-plan.test.ts](../../../../../../apps/common-lisp/test/format-plan.test.ts) checks that automatic breaks inside an iteration and a conditional share the ordinary directive shape, retain zero-width source positions and do not appear in `tokens`.

The [paired context run](../sources/88-context.txt) ran the 87 original file cases, then all 803 stream cases. Both [VM](../sources/88-context-vm.tsv) and [native](../sources/88-context-native.tsv) returned 890 matching results. In the native [chapter record](../sources/88-context-native.txt) all 890 test executions entered generated code. The file and stream chapters account for 7,311 and 273,203 invocations respectively. These counts describe generated calls, not a fraction of the runtime compiled ahead of time. The RT library was installed before the backend switch.

### How to interpret a disagreement with the numeric archive

The [SBCL log](../sources/88-oracle-log.txt) reports 5 successes and 9 discrepancies among 14 deliberately selected examples. They are a diagnostic selection, so the percentage would be uninformative. The wider field and exponential controls passed. The archive includes generated `FORMATTER` tests. Their function and argument checks are separate entries even if an underlying operation is identical. The [real-value comparison on uu](../sources/87-uu-fields.txt) also checks the two exponent-input offsets. All eight CTK evaluations finished and the sampled rational reconstructions compared equal at the original precision. The two printed strings need not use identical counts of significant digits to do so.

| Literal control and input | Upstream expectation | SBCL observation | CTK policy |
|---|---|---|---|
| `~2f` on 1 | `1.0` | `1.` | Retain width two when the fractional zero cannot fit. |
| `~3@f` on 1 | `+1.0` | `+1.` | The sign takes one of the three positions. |
| `~2f` on 1.1 | `1.0` | `1.` | With no fractional positions, round the number to units. |
| `~0f` on 0.01 | `.0` | `.01` | Preserve a fractional zero after rounding and omitting the leading zero. |
| `~0,0f` on 0.01 | `0.` | `.` | Preserve a digit in the whole part when precision is explicitly zero. |
| `~6e` on 1.0 | `" 1.e+0"` | `1.0e+0` | Six positions permit the zero digit in a zero fraction. |

A successful local test for a documented choice does not turn a failed archive identity into a pass. A useful release table retains both records. The [focused Gate verdict](../sources/87-hosts.txt) also distinguishes the x64 and AArch64 unit checks, each with the toolkit checks enabled and disabled, from the x64-only SBCL probe.

### Audit the grouped records

Use [03-ledger.py](../scripts/03-ledger.py) independently on each finished job. For a pair of runs, require identical ordered reference names and dispositions in both outputs. A separate join should compare each identifier in the complete group with the same identifier in the contextual control. Use the paired `files,streams` run to check stream outcomes, and the `streams,printer` run to check the effect of the missing file prerequisite. Preserve each archive failure packet. Join the 14 selected SBCL outcomes by their exact names and show which implementation disagrees with the archive. Do not substitute one implementation's answer for another's.

```text
for each completed Gate log:
    derive the name order from the historical inventory
    verify START, RESULT, chapter totals and final digest
    save the compact observations and failed RT packets
for each execution mode:
    compare the same 803 streams before and after loading files
    compare the same 2398 printer cases in the two selections
    compare the 890 file and stream controls to the longer run
compare VM and native status by exact identifier
report each selected SBCL outcome next to the same CTK identifier
```

## Verify the boundary between a saved plan and live Lisp state

The existing [image test](../../../../../../apps/common-lisp/test/image.test.ts) saves a flat `FORMATTER`, the default dispatch table and a custom method. The case added here asks a distinct question. Can one saved formatter that contains an implicit break inside an iteration observe two different margins and use a separately saved dispatch table after the original session has closed?

Construct a custom table with a Lisp function for a single symbol. Each call increments a special variable and outputs one character. Save a formatter containing `~W` in a loop inside `~:@<...~:@>`. Save an image with both objects reachable, close the original world, restore and collect. A wide margin permits a single line. A margin of two positions requires a break between the two printed objects, since the block has an opening parenthesis and each printed character consumes one column. The same two values must produce the same total of two user-printer calls on each formatting pass. Check the table's nominal membership in a type reported after restoration and verify ordinary output without the custom binding.

This check uses the current image machinery. Persisting a separate layout tree would couple the wire format to the local optimizer and could preserve a stale choice of margin or callback. Storing source and reconstructing the inspectable plan while resolving dynamic settings at execution already supplies the required behavior.

The [restoration test](../../../../../../apps/common-lisp/test/format.test.ts) produced `(x x)`, two calls, `(x\n x)` and four calls in that order. The calls are cumulative. [Both local checking modes](../sources/87-restored-log.txt) passed all 62 tests. The second execution of the saved formatter uses the same compiled control and the new right margin. The default binding still renders `:TICK` after the dynamic extent ends.

## Probe carries at a width boundary

The explicit precision test in [format-numbers.test.ts](../../../../../../apps/common-lisp/test/format-numbers.test.ts) already exercises `~,2E` on `99999/10000`. A field with an omitted precision follows a different path through `realField`. When `~6E` leaves room for the decimal point and one fractional digit, rounding `9.9999` can increase the integral digit count. [Section 22.3.3.2](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm) constrains the number of digits before the decimal point through `k` and requires the exponent to describe the rounded fraction. A candidate like `10.e+0` has the correct magnitude but two digits before the point at the default `k = 1`.

Use the existing [Lisp diagnostic](../scripts/87-fields.lisp) with its [paired driver](../scripts/87-fields.mjs) to examine values below a carry, above it, and at a boundary where the exponent changes length. Include negative input, scaled output and explicit precision. Values near `9.9999` are intentionally away from the midpoint at one decimal place so the implementation's rounding-tie choice cannot explain the observation. Test the width just sufficient for one fractional digit and the adjacent narrower and wider widths. An isolated free-width sample cannot exercise the path that derives the precision from a width.

### Normalize the rounded coefficient before deciding field overflow

The [first run](../sources/87-carry-log.txt) and [scale extension](../sources/87-scale-log.txt) confirm the discrepancy. Both the SBCL reference and CTK render `~6E` on `9.9999` as `10.e+0`. The same two implementations differ on `~6,1E`. CTK already normalizes the explicit precision and returns `1.0e+1`. SBCL returns `10.0e+0`. For `~6,,1,1,'*E` on `9.9999e9` the omitted-precision path of each implementation misses the two-digit exponent required by the carry. The pre-change CTK result `10.e+9` conceals the supplied overflow rule.

The supported inputs for this correction are the existing finite real arguments of `~E`, or `~G` when it selects exponential output, with an explicit or inferred decimal precision. The [exponential-format rule](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm) fixes the location of the significant digits relative to the point through `k`, the fourth parameter. Positive `k` specifies that many significant digits in the whole part. When `k = 0` they begin directly after the point. Negative `k` requires `-k` zeros between the point and the first significant digit. The exponent must describe the rounded result. The format may use more than the requested width if the required representation does not fit and the caller omitted the overflow character. Preserve the existing choice of ties to even.

Let `p` be the number of places after the point. For a nonzero argument the scaled magnitude before rounding lies below `10^k`. Multiplying it by `10^p` before the integer rounding step yields a coefficient at most `10^(p+k)`. The required condition `p+k >= 1` leaves at least one significant position even at zero and negative scales. If the rounded coefficient has one more digit than the allowed `p+k`, it must equal the power of ten at the bound. Removing one trailing zero divides it by ten exactly. Increment the exponent by one to compensate. This preserves the real value of the rounded result, including a possible change in the number of exponent digits.

```text
p = explicit fractional places, or places permitted by width
if precision was inferred for an exponential field:
    p = max(p, 1 - k)
digits = decimal digits of round-even(abs(x) × 10^(p - exponent))
if exponential and x is nonzero and length(digits) > p + k:
    remove one trailing zero from digits
    exponent = exponent + 1
place the point p positions from the right
apply the omitted-precision rules for trailing zeros
check exponent width, overflow, optional leading zero and padding
```

The simplest literal fix would copy the carry branch from the explicit-precision path. It would duplicate the exact division to detect the carry and perform another division after increasing the exponent. Reuse the string of decimal digits that [`realField`](../../../../../../apps/common-lisp/src/world/format-numbers.ts) needs in either case. Its length detects overflow at the scale boundary, so one exact rounding serves both uses. This decision also prevents the fixed-point path from interpreting `~3F` on `9.9999` as an exponential field. Its expected output remains `10.`.

Add tests at the initial `9.91` control, at the carry, at the transitions `9 → 10` and `−10 → −9` in the exponent, and at scales `−1, 0, 1, 2`. Those four scales test a fractional prefix, the first fractional position, the default integral position and an additional integral position. Include an explicit precision and an omitted one for each. Check both the compact overflow marker and a narrow field where no overflow marker was supplied.

### Check the affected registry without changing the archive

The existing [inventory](../../../13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv) contains 56 fixed-point names and 26 exponential names in the printer chapter, including generated `FORMATTER` names. It has no corresponding `FORMAT.G.` group. Exercise `~G`'s exponential branch in the application unit tests. For the two archived groups, reuse the registered symbols from [02-registry.mjs](../scripts/02-registry.mjs), select the names by directive and use the same `DO-TEST` calls as the earlier controlled experiment. Run once on the VM and once after `s.use(native(nativeWindow))`. Count the invocations of generated code separately from RT successes. Include both sides of a failure in the captured Lisp text.

The complete chapter runs preceding this correction still describe the tree on which they were started. A focused post-change exercise avoids repeating the unrelated randomized printer tests and establishes the effect on all 82 historical `~F` and `~E` cases before the integrated release run. Its rows must never be spliced into a pre-change ordered run.

### Measured effects of normalization

Compare the paired runs [before](../sources/87-scale-log.txt) and [after](../sources/87-rounded-log.txt). Both sampled 32 control and argument pairs and eight subnormal or near-normal argument calculations per implementation. All 32 SBCL field observations were identical across the two runs. CTK changed 13 field observations. Each change involved an omitted precision and a carry. The other 19, which include explicit precision and fixed-point controls, stayed the same. These counts measure the selected examples only.

| Control | Argument | SBCL | CTK before | CTK after |
|---|---|---|---|---|
| `~6e` | `9.9999` | `10.e+0` | `10.e+0` | `1.0e+1` |
| `~6,1e` | `9.9999` | `10.0e+0` | `1.0e+1` | `1.0e+1` |
| `~6,,1,1,'*e` | `9.9999e9` | `10.e+9` | `10.e+9` | `******` |
| `~6,,,0e` | `9.9999` | `1.0e+1` | `1.0e+1` | `0.1e+2` |
| `~6,,,-1e` | `9.9999` | `0.1e+2` | `0.1e+2` | `.01e+3` |
| `~7,,,2e` | `9.9999` | `100.e-1` | `100.e-1` | `10.0e+0` |

For the overflow row the final exponent needs two digits, but the call specifies one. Using the earlier exponent would also evade the requested scale. For the negative-scale row the first nonzero digit is now at the second fractional position. An additional whole-part zero cannot fit in this field. The [unit tests](../../../../../../apps/common-lisp/test/format-numbers.test.ts) cover both this narrow field and the adjacent width with room for a leading zero.

## Diagnose a random rounding disagreement without changing the oracle

The original fixed-point and exponential selection returned [76 matches on the VM](../sources/87-decimal-vm.txt) and [77 in the native run](../sources/87-decimal-native.txt) among the same 82 names. All 82 native observations entered generated code. The extra VM disagreement is `FORMAT.E.26`. Its arguments come from the live random state in each run. A passed entry does not emit its argument list. The engine comparison alone therefore cannot establish that the choice of backend caused the result. Preserve the exact two values from the VM failure packet, `4.207796375563765d-35` and `6.902395e-32`, together with their precisions of 15 and 7 fractional digits.

The [exponential directive](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm) prints a rounded fraction, and the archived `printer/format/format-e.lsp` calls `ROUND-RATIO-TO-N-DIGITS` from `auxiliary/printer-aux.lsp` on `(rationalize x)`. The Common Lisp definitions of [`RATIONAL` and `RATIONALIZE`](https://www.lispworks.com/documentation/HyperSpec/Body/f_ration.htm) make a useful distinction. `RATIONAL` expresses the value of the float exactly. `RATIONALIZE` may choose a simpler nearby fraction whose conversion to the original float type gives the same value. [floats.ts](../../../../../../apps/common-lisp/src/world/floats.ts) chooses such a fraction in the rounding interval. A decimal rounding midpoint can lie inside that interval.

The simplest experiment would call `FORMAT` again. That would reproduce only the observed output. Instead, send the two original finite inputs through the paired driver, recording the significand, binary exponent, exact fraction, simpler fraction, round-trip equality and actual text. Use the known output exponents −34 and −31 from the original packet. The check for these positive finite samples uses integer arithmetic independent of both rendering routines.

```text
for each fraction n / denominator:
    scale = 10 ^ (requested places - output exponent)
    q, r = divmod(n × scale, denominator)
    compare 2 × r with denominator
    choose q below midpoint or q + 1 above midpoint
```

A tie permits either last digit. For the two selected samples compare the two midpoint signs before drawing a conclusion. If they differ, observe and document how each implementation rounded. If the observed output disagrees with the exact argument, inspect `scaled` in [format-numbers.ts](../../../../../../apps/common-lisp/src/world/format-numbers.ts). Changing the original randomized RT test to compare against a different fraction would lose its reference result.

### Results on the same arguments

In the [first paired observations](../sources/87-coefficient-log.txt), SBCL and the VM returned the same `INTEGER-DECODE-FLOAT` significand and exponent, the same `RATIONAL` and `RATIONALIZE` fractions and the same rendered field on each fixed argument. [The second check](../sources/87-frozen-log.txt) also selected the native backend before evaluation. It recorded 820 generated invocations for the whole script, compared with zero for the VM. Each runtime agreed on both printed coefficients.

| Input | Exact binary representation | Places | Output exponent | Exact nearest | Nearest using `RATIONALIZE` |
|---|---|---|---|---|---|
| `4.207796375563765d-35` | `7871617654325096 × 2^-167` | 15 | −34 | `420779637556376` | `420779637556377` |
| `6.902395e-32` | `11743817 × 2^-127` | 7 | −31 | `6902395` | `6902396` |

For instance, the single-precision argument has the exact fraction `11743817 / 2^127`. Multiplying by `10^38` gives the integer part `6902395` with a remainder smaller than half the denominator. The simpler fraction is `1 / 14487723728716767927608488782791`. It returns to the same single-precision argument under `FLOAT`, yet multiplying by the same power of ten gives a remainder larger than half its denominator. The difference therefore cannot be explained by a choice of rounding direction at a tie.

Run the [`cl/print-fields` suite](../gate/87-fields.ts) to reproduce this result without relying on any random sequence. [The driver](../scripts/87-fields.mjs) checks the exact rational against the decoded bits, verifies the reported round trip, derives both sets of nearest coefficients by integer division and checks the CTK text against the exact coefficient. The [original controls](../scripts/87-fields.lisp) are shared by SBCL and both CTK engines. Retain `FORMAT.E.26` as a discrepancy in every run where RT reported it. No change to the printer or to `RATIONALIZE` follows from these two observations.

## Explain printer records with zero native invocations

The [registry driver](../scripts/03-run.mjs) snapshots `s.describe().native.invocations` around each call to `RT:DO-TEST`. A change in this counter proves that the generated target was invoked during the observation. A zero change has several possible explanations. Look at what the selected backend was asked to do before deciding that it was not selected.

In a native session the [machine](../../../../../../apps/common-lisp/src/world/machine.ts) calls `executable.resume` for each region of a compiled function. [native-abi.ts](../../../../../../apps/common-lisp/src/world/native-abi.ts) marks the lookup of a global variable and the publication of the final result as services of the machine. [native-transfer.ts](../../../../../../apps/common-lisp/src/world/native-transfer.ts) can return the service request directly when there is no generated work to perform first. [native.ts](../../../../../../apps/common-lisp/src/world/native.ts) still exposes the event through the observer. The `entries` and `regions` counters therefore answer different questions from `invocations`.

```ts
const events = []
const engine = native(nativeWindow).observe(({op, invoked}) => events.push({op, invoked}))
s.use(engine)
const before = s.describe().native
s.call(rtDoTest, originalTestSymbol)
const after = s.describe().native
const generatedCalls = after.invocations - before.invocations
```

Run the ten bare variable accesses in `printer/print-lines.lsp` and `printer/printer-control-vars.lsp` together with the latter file's two `NOTNOT` controls under [the same registry installation](../scripts/02-registry.mjs). The simpler alternative of measuring a recreated Lisp variable reference would not cover the interaction with the original test library. Compare the observer's invocation flags with the counters while retaining RT's own answer. Report the operations observed on this implementation. Requiring the same instruction sequence in future would prevent an optimizer from changing a correct code path.

[All 12 original entries passed](../sources/88-services.txt). The [captured events](../sources/88-services-log.txt) agree with the counters around each call.

| Original test body | Cases | Function entries per test | Observed requests per test | Physical invocations per test |
|---|---|---|---|---|
| A single special variable such as `*PRINT-BASE*` | 10 | 1 | `global`, `done` | 0 |
| `(notnot *print-escape*)` or `(notnot *print-gensym*)` | 2 | 1 | `global`, `call`, `done` | 1 |

A `global` event identifies the operation that needs the service. Its `invoked` flag says whether generated code ran on the way to that request. In both `NOTNOT` cases the flag is true for the first request. In the ten bare reads the two flags are both false. That distinction matters when reporting native coverage. These ten calls entered compiled functions, returned the expected values and required no execution of generated instructions. The VM still owns the dynamic lookup and publication of the returned value.

### Extend the fixed input set from each ordered run

The complete, unseeded [VM group](../sources/88-qualified-vm.txt) completed 3,288 tests with 3,282 matches. The [six packets](../sources/88-qualified-vm.json) include one more recorded `FORMAT.E.26` example, `3.6635884e-22` at seven fractional places and output exponent −21. Include this case in the same paired integer calculation. Preserve its source and precision as literals in the driver. The reported result remains part of the original printer chapter. The fixed-input experiment is a separate observation. These particular code paths take their random input from the initial runtime state of this run, which did not specify a deterministic counter.

For the third sample [all three executions](../sources/88-coeff-vm-log.txt) printed `0.3663588e-21`. The decoded value is `14512969 × 2^-95`. This exact value rounds to coefficient `3663588`. The simpler fraction `1 / 2729564149992334015225` rounds to `3663589`. Both convert back to the identical single float.

The native diagnostic [without the preceding file chapter](../sources/88-main-native.json) recorded three further inputs for the same original RT name. The [extended independent probe](../sources/88-coeff-native-log.txt) confirmed exact nearest digits on SBCL, CTK VM and CTK native. Its native session made 940 generated invocations across the full script, which also contains the ordinary field controls and small-argument probes.

| Recorded float | Decoded significand × power | Exact coefficient | Coefficient from the simpler fraction |
|---|---|---|---|
| `5.547327490690205d-85` | `4853358429848351 × 2^-332` | `554732749069020` | `554732749069021` |
| `1.528565e-27` | `15873526 × 2^-113` | `152856` | `152857` |
| `1.0536985e-9` | `9490872 × 2^-53` | `1053698` | `1053699` |

The two counts of 3,191 in [the native diagnostic ledger](../sources/88-main-native.txt) refer to different sets of cases. In the first, 3,191 of 3,201 matched the archive. In the second, 3,191 invoked generated code. Ten printer controls needed no generated invocation and all ten passed. The ten failures were four tests missing the directory created by the file chapter and six printer tests, all with generated invocations. The matching totals are therefore coincidental.

### Compare one subnormal by its bits

The [corrected native execution](../sources/88-qualified-native.json) supplied three more inputs. Two of them replayed exactly as decimal literals across all three execution paths. The third exposed a problem with that experiment. In the [decimal-literal log](../sources/88-coeff-all-log.txt), the significand returned by `INTEGER-DECODE-FLOAT` for `9.54256e-40` is 680979 on SBCL and 680980 on CTK. Both return exponent −149. An experiment using those different floats cannot separate reader conversion from formatting.

The decimal argument is the fraction `954256 / 10^45`. In units of the single-precision subnormal spacing, it is `954256 × 2^149 / 10^45`. Its integer quotient is 680979 and the doubled remainder is greater than the denominator. The nearest significand is 680980. Keep the input-reader observation visible. Construct the fixed positive argument explicitly as `(scale-float 680980.0 -149)` for the formatting comparison. This uses an exact integer as a single float and scales by the binary radix. Compare the exact rational returned for each replayed input across the three paths before interpreting the printed digits. The simpler choice of relying on a common literal spelling does not work for this case.

In [the repeated comparison](../sources/88-coeff-exact-log.txt) the independently constructed last argument has significand 680980 and exponent −149 in each implementation. The driver still records each reader's interpretation of the decimal spelling. The three additional native cases produced the following digits.

| Sample | Binary value | Exact coefficient | Coefficient from the simpler fraction |
|---|---|---|---|
| `6.615864e-20` | `10237554 × 2^-87` | `6615864` | `6615865` |
| `1.6802824e-17` | `10156684 × 2^-79` | `1680282` | `1680283` |
| `9.54256e-40` | `680980 × 2^-149` | `954256` | `954257` |

The same nine exact input fractions were checked across SBCL, CTK VM and CTK native. In all 27 observations the printed digits are those of the exact nearest coefficient. In all nine cases the exact float and the simpler fraction lie on opposite sides of a midpoint. The final probe's native session made 1,043 invocations across its full set of controls.

## Qualification results and limits

[The comparison program](../scripts/88-compare.py) rejoins six previously verified exports on the original identifiers, retaining chapter order and historical dispositions. Each ledger draws on one complete job. The [result](../sources/88-comparison-log.txt) also includes the fixed and exponential recheck after the carry change and all fourteen selected SBCL statuses. The code reads the saved data, so a reviewer can run `cl/print-compare` with [the ticket configuration](../gate/88-oracle.ts) without executing the randomized suite again.

| Ordered chapters | Gate tree | VM matches | Native matches | Native tests with invocations |
|---|---|---|---|---|
| [streams, printer](../sources/88-main.txt) | `6bc56f67576ea5d4` | [3,192 / 3,201](../sources/88-main-vm.tsv) | [3,191 / 3,201](../sources/88-main-native.tsv) | 3,191 |
| [files, streams](../sources/88-context.txt) | `a6ac26ccfac300d9` | [890 / 890](../sources/88-context-vm.tsv) | [890 / 890](../sources/88-context-native.tsv) | 890 |
| [files, streams, printer](../sources/88-qualified.txt) | `278db3af04d7bb4f` | [3,282 / 3,288](../sources/88-qualified-vm.tsv) | [3,282 / 3,288](../sources/88-qualified-native.tsv) | 3,278 |

Use the third row as the local x64 chapter result. The first row is a diagnostic for missing test setup. The second confirms the prerequisite's effect. The third includes all 890 earlier entries in the right order, with identical statuses to the control in both modes. The joint run has 87 file matches, 803 stream matches and 2,392 printer matches in each profile. Every original name has the same status on both engines. The printer chapter's 2,388 observations with generated invocations exclude the ten bare variable references measured above. [The native chapter counters](../sources/88-qualified-native.txt) show 31,339,652 generated invocations during the printer tests, including the unsuccessful observations. All tests were collected on Node v24.18.0, x64, from the same pinned source archive.

The [VM](../sources/88-qualified-vm.json) and [native](../sources/88-qualified-native.json) discrepancies consist of five stable width examples and one randomized case.

- `FORMAT.F.5`, `FORMAT.F.8`, `FORMAT.F.45` and `FORMATTER.F.45` expect a trailing zero that would exceed the stated field width. Both CTK and the SBCL control drop this zero.
- `FORMAT.E.6` expects an additional space where the implementations put a zero fractional digit. The field has room for that digit.
- `FORMAT.E.26` compared against a nearby rational in both runs. Its argument lists differed. The paired experiment above explains the observed inputs without overriding the original RT status.

The [82-case post-change selection](../sources/87-decimal.txt) confirmed the same fixed width outcomes after commit `78c1745`. It observed a different random result for `FORMAT.E.26` in one engine. This comparison cannot isolate an effect of the carry change on that entry because the runs did not pin the default random state. The fixed-argument probe provides the direct comparison for the recorded inputs. Preserve the three ordered groups as measurements of their own trees. The coordinated whole-registry result uses a separate tree and initial random state.

### Replay the first seeded release observations

The first seeded release profile (`r8844` VM on AArch64) returned different `FORMAT.E.26` arguments from those in the unseeded selections. Add the two reported single-precision inputs `1.6930574e-28` and `3.4565324e-28` to [the same deterministic fixture](../scripts/87-fields.lisp), requesting seven fractional places at output exponent −27. Confirm that the three readers produced identical exact fractions before comparing the independently rounded digits. Keep this additional source of examples outside the six earlier ledgers and label the host used by the fixed-argument probe.

The [x64 replay](../sources/88-coeff-release-log.txt) made 1,105 native invocations over all of its controls. The script checked 11 equal input fractions on each execution path, covering the two new cases and all nine earlier ones. In every one of the 33 observations the exact coefficient was the one printed.

| Seeded argument | Exact binary input | Rendered output in all three executions | Coefficient computed with `RATIONALIZE` |
|---|---|---|---|
| `1.6930574e-28` | `14065371 × 2^-116` | `0.1693057e-27` | `1693058` |
| `3.4565324e-28` | `14357874 × 2^-115` | `0.3456532e-27` | `3456533` |

For both inputs the positive scale multiplier in the coefficient check is `10^(7 - (-27)) = 10^34`. After multiplying each exact rational by this integer, the remainder is less than half of the denominator. The nearby fractions instead give remainders larger than half their denominators. The original seeded statuses remain in the release evidence. The controlled checks are cross-implementation evidence about the two values emitted by that profile.

## Final cross-host scope

The [restored-printer request](../sources/87-restored-hosts.txt), r8814, passed 62 tests per checking mode on both x86-64 and AArch64 with x86-64 typechecking. The [carry-corrected request](../sources/87-precision-hosts.txt), r8818, passed 63 per mode on both, typechecking and the x86-64 differential field experiment as submitted. The extended eleven-input comparison above followed separately. A [scheduler observation](../sources/87-precision-next.txt) records a 3.08-core charge on bling for a queued single-worker suite. The wait in the client logs is queueing evidence, unsuitable for reporting Lisp execution speed.

## Later

- The combined release run must check the effect of upstream chapters preceding these two. An isolated chapter replay cannot reproduce prior mutations.
- The release matrix must distinguish an observed result from complete review of a language requirement. A chapter count alone cannot establish conformance.
