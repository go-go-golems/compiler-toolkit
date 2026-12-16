---
Title: Preserving Common Lisp values across the printer, files and reader
Ticket: CTK-CL-020
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/text.ts
      Note: Generated scalar transformations
    - Path: repo://apps/common-lisp/src/world/pretty-layout.ts
      Note: Whitespace handling at line breaks
    - Path: repo://apps/common-lisp/src/world/printer.ts
      Note: Character and symbol spellings
    - Path: repo://apps/common-lisp/src/world/reader.ts
      Note: Reading tokens under dynamic numeric and case bindings
    - Path: repo://apps/common-lisp/src/world/readtable.ts
      Note: Escaping and token conversion
    - Path: repo://apps/common-lisp/src/world/strings.ts
      Note: Source scalar classification and comparisons
ExternalSources: []
Summary: Preserve character data across conditional pretty breaks and keep symbol lookup consistent across readtable modes and compiler clients.
LastUpdated: 2026-12-16T03:24:38.787058235-05:00
WhatFor: Explain and correct reproducible data loss in readable Lisp file output and lexical case.
WhenToUse: Before changes to the reader, printer, character operations or pretty layout.
---

# Preserving Common Lisp values across the printer, files and reader

## The observable contract

A Lisp application can write one object, close the file and reopen it to read that object. The primary question is what the reader reconstructs. A character with the wrong code is a changed value, even when the resulting list has the correct shape and every stream operation succeeds. A symbol with the wrong package may refer to another variable or function. A numerically equal result in the wrong float format can change subsequent arithmetic.

The first experiment on `8df03f6` exposed three independent problems. Both the bytecode interpreter and the native compiler changed a Space character into a newline during a line break. Both treated the character `ß` as case neutral in `CHAR-UPCASE` while reading its name as `SS`. Both failed to read back some package-qualified names under `:invert` with ordinary printer escaping enabled. The same probes verified that matched radix and float controls worked on the sample values. Those results argue for fixing token emission and case conversion while retaining the arithmetic algorithms.

This is a follow-up to [CL-018 release qualification](../../../15/CTK-CL-018--common-lisp-release-qualification/index.md). Its original registry provided broad coverage of individual Common Lisp facilities. Here we choose the operation **write, close, reopen, read, compare, read EOF**. The difference in coverage matters. A character printer test can verify the correct spelling in isolation while the layout system deletes a character before output.

### Supported inputs

The implementation under examination is `apps/common-lisp` at the commit above. Use the ordinary standard syntax and the supplied printer for the object types below.

- Characters are Unicode scalar values. CTK defines case pairs for the 26 ASCII letters and their uppercase partners. Strings preserve scalar positions. The 96 standard characters include Space and Newline. Additional examples cover combining characters, non-Latin scripts, controls and supplementary code points.
- Symbols can be accessible in the current package, keywords, uninterned or explicitly qualified by a package that exists at read time. Test empty names, numeric-looking names, escapes and case combinations. The standard readtable is the file contract. For ordinary escaped printing under `:upcase`, `:downcase`, `:preserve` or `:invert`, read back under that same readtable case.
- Test integers, reduced ratios and finite binary single and double floats. Vary the base over 2 through 36 in both printer and reader. Preserve the default float format across the pair of operations. Test a plain decimal file with `WITH-STANDARD-IO-SYNTAX` separately.
- Compose those values into proper lists, vectors, quoted strings and shared or circular cons cells. Check the retained identity explicitly wherever `*PRINT-CIRCLE*` or the CTK readable printer emits labels. For multiple references to a fresh symbol, inspect the symbol name, package and sharing within the new object.
- The disk test closes a UTF-8 character stream between operations. It uses the existing path provider in a private directory. Both live execution engines call the same runtime. The closed compiler has a smaller source language with unescaped ASCII identifiers. Its character and string operations apply to non-ASCII scalars too.

An application that supplies its own `PRINT-OBJECT` method or dispatch printer takes responsibility for the syntax it emits. We check that its delegated Lisp writes retain their data and that layout does not replay the method. This ticket does not infer a syntax for arbitrary user methods.

### A minimal file exchange

```lisp
(with-standard-io-syntax
  (with-open-file (out "sample.sexp" :direction :output
                                    :if-exists :supersede
                                    :if-does-not-exist :create)
    (write (list #\Space 123) :stream out
           :readably t :pretty t :right-margin 2))
  (with-open-file (in "sample.sexp")
    (let* ((*read-eval* nil)
           (copy (read in)))
      (values (char-code (first copy))
              (second copy)
              (read in nil :end)))))
```

Expect 32, 123 and `:END` in CTK. At the baseline the first value is 10. The margin of two ensures that even the opening parenthesis and the first printed character token already exceed the requested width. This deterministically forces the following `FILL` decision without depending on the host terminal. `WITH-STANDARD-IO-SYNTAX` establishes a standard readtable, the standard output controls and the CL-USER package. Explicitly bind `*READ-EVAL*` inside that scope for a data file because the standard macro binds it true. This example reads the file it just wrote.

[WITH-STANDARD-IO-SYNTAX](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_std_.htm) and [*PRINT-READABLY*](https://www.lispworks.com/documentation/HyperSpec/Body/v_pr_rda.htm) specify the environment and the requirement that a printable object reconstructs a similar value. [Printing symbols](https://www.lispworks.com/documentation/HyperSpec/Body/22_acc.htm) separately describes the matching input and output bases and the ordinary escaping rule.

## Follow a value through the compiler

The live system initially reads source into occurrences. An occurrence associates a Lisp value with its source position. The compiler resolves calls and variables, lowers to Core and schedules execution. A file operation in that source is an ordinary call into the currently installed world. The bytecode VM and native executor can therefore reproduce the very same runtime defect. Native invocation counts establish that generated code executed. They do not establish that the printer itself was compiled from Lisp.

```text
   Lisp source
       |
   Reader -> occurrences -> resolved forms -> Core
                                             |
                            +----------------+----------------+
                            |                                 |
                       bytecode VM                     native executor
                            |                                 |
                            +--------------+------------------+
                                           |
                              Machine and current World
                                 /                  \
                             WRITE                  READ
                               |                      ^
                           Output                  Reader
                               |                      |
                           Printer              token / macro
                               |                      |
                       optional LayoutTape       readtable case
                               |                      |
                            Streams                Streams
                               |                      ^
                         UTF-8 output            UTF-8 input
                               |                      |
                               +-- close / reopen ----+
```

A `Word` refers to a live Lisp value. The writer retrieves its type and contents from the heap and consults dynamic bindings through the machine. `Printer.emit` uses an explicit work list for composite values. `Printer.labels` discovers visible sharing. An output method may reveal a reference late, so the layout implementation also supports reserved marks. Once a file is closed the reader has only text and its current bindings. The new list need not have the old address. An interned symbol in an existing package can be checked with `EQ`. A copied list is checked structurally, with additional identity checks between its members.

### Entry points and ownership

All paths in this table are relative to `apps/common-lisp/src/`. The API names identify the implementation at the baseline. The public host commands remain unchanged.

| File and operation | What to inspect |
|---|---|
| `world/session.ts`, `Session.files`, `.use`, `.evaluate` | Bind the private file provider, choose native execution or the VM, evaluate the same Lisp source and dispose the session. |
| `node-files.ts`, `nodeFiles(root)` | Put the host directory behind the Lisp pathname provider. |
| `world/output.ts`, `Output.settings`, `.graph`, `.write` | Interpret printer variables, preserve graph state by destination, select a user method or emit the built-in representation. |
| `world/printer.ts`, `literalChar`, `Printer.symbol`, `.emit` | Spell character and symbol tokens, use the actual output base for potential numbers and separate successive list elements. |
| `world/pretty.ts`, `Pretty.collect` | Capture text for one destination. Reuse the outer tape when a Lisp printer recursively calls another writer. |
| `world/pretty-layout.ts`, `LayoutTape.measure` and `.render` | Compute group and section widths, then decide where physical line breaks occur. |
| `world/streams.ts`, `Streams.withOutput` and `.send` | Route intercepted text and update the observed column. Normal output for a file reaches `FileCursor` in `world/stream-file.ts`. |
| `world/read.ts` and `world/reader.ts`, `Reader.atom`, `.dispatch` | Bind the current reader, accumulate a token, remember quoted characters and call the appropriate dispatch operation. |
| `world/readtable.ts`, `Readtable.fold`, `.setDispatch`, `.submacro` | Determine the case of the extended token and the lookup key for a dispatch pair. |
| `world/characters.ts` and `world/strings.ts` | Name characters, classify them, compute case partners and compare strings. |
| `world/format-plan.ts`, `world/format.ts` | Parse FORMAT control syntax once. Read variable bindings and convert text during execution. |
| `world/format-numbers.ts`, `realField` and `shortest` | Select a decimal coefficient after rounding to the source precision. |
| `read.ts`, `text.ts` and `index.ts` | The closed compiler has an ASCII identifier grammar, generated scalar operations and an entry-name option. |

## Evidence from disk

Run [the driver](../scripts/01-round-trip.mjs) with [the same Lisp program](../scripts/01-round-trip.lisp) for each implementation. It creates a distinct temporary directory for each run. CTK receives `new Session().files(nodeFiles(dir))`. Native mode additionally calls `session.use(native(nativeWindow))`. The harness captures output, asserts that only the native run reports positive invocations, and compares the CTK logs. SBCL receives the same source and its own working directory. It provides an independent comparison. Each test uses a fresh output stream and reads one object followed by EOF.

[The complete baseline log](../sources/02-observations.txt) and [Gate verdict](../sources/02-token.txt) identify the tested tree `d2a32d04fa405868`. The run reported 0 native invocations for the VM and 4,627 for native execution. The suite was observational. Its passing exit established completion and equality of the engine observations.

| Probe | CTK before the change | Independent observation and interpretation |
|---|---|---|
| Space before a forced break | First character code changed from 32 to 10 | SBCL retained 32 with a named spelling. CTK can preserve its own graphic spelling. |
| `ß` and `SS` | Both became the same interned symbol | SBCL distinguished the two. A neutral scalar in CTK must stay neutral in token conversion. |
| `:invert`, escaped, package CASE-PORT | Three of eleven symbols failed. Their names were `a`, `MiX` and `A.b`. | SBCL recovered all eleven under ordinary escaping. The package prefix influences the token. |
| Two references to the same list | CTK preserved sharing. The pretty version differed in value and the plain version matched. | SBCL preserved value. Its default did not label the two references. Check these properties separately. |
| 35 bases × radix prefix flag off and on | All 70 matched configurations recovered the sample values | SBCL interpreted the symbol `1E2` as a float in base two on this input. Preserve CTK's quoting. |
| Both default float formats | All matched samples and signs survived, including the minimum positive subnormal and maximum finite value in each format | SBCL agreed. Keep the existing numeric implementation and expand end-to-end tests. |
| Deliberately change one setting | Hexadecimal sixteen without a prefix became decimal ten. A double printed under a double default became a single under a single default. | SBCL agreed. Use matching controls at both ends of a file. |

For the smaller initial experiment see [its transcript](../sources/01-observations.txt). The graph and package examples were added before the second run. Reproducing the current driver will include those observations.

## Decision 1. Preserve character syntax before a conditional break

Consider the list `(#\Space 123)`. [The standard character repertoire](https://www.lispworks.com/documentation/HyperSpec/Body/02_ac.htm) identifies Space as a graphic standard character. [The character printer rules](https://www.lispworks.com/documentation/HyperSpec/Body/22_acb.htm) use the character itself with the dispatch prefix for that group. Printing Space therefore writes three characters with codes 35, 92 and 32. A subsequent list separator adds another code 32.

The pretty printer buffers trailing blanks so a [conditional newline](https://www.lispworks.com/documentation/HyperSpec/Body/f_ppr_nl.htm) can remove separation at a taken break. The current renderer has a single pending counter. Both of the spaces enter that counter. The line break discards them both. `Reader` consumes the next scalar after `#\` as part of the character syntax, which is now a newline. Neither a failed parse nor an I/O error alerts the caller.

```text
                          token       gap     decision     next item
 logical stream           # \ SP       SP       FILL          1 2 3
 current pending blanks       1         2         0
 physical bytes now       23 5c                 0a 20         31 32 33
 required bytes           23 5c 20              0a 20         31 32 33
```

Here the last two rows are hexadecimal. The one blank after the newline is indentation. It cannot recover the missing byte before the newline.

**Choice.** Give the existing layout tape an explicit indication when a blank belongs to a completed token. Keep the real text in `Streams.write` so the destination, interception and observable column are correct. Communicate the boundary from the built-in character printer. A small flag on the captured text or a width-zero mark can complete the token before later layout operations. Preserve the active capture when a nested `WRITE` turns off pretty printing in the middle of an outer logical block.

```text
emit_character(c, escaping)
    if escaping
        output the literal spelling
        if c is Space
            finish the token on this destination's active tape
    else
        output c

render(mark)
    text            -> write non-trailing text and count pending blanks
    token boundary  -> emit pending blanks now and clear their count
    taken break     -> discard pending separator blanks and start next line
    literal newline -> emit pending blanks and the newline as before
```

The width of the token already includes the blank. Finishing it cannot advance the measured column twice. Plain writers and the host string inspector have no pending layout state and keep their existing output. The renderer performs its reverse measurement and forward emission without re-entering Lisp. This matters when a user method increments a counter or mutates the graph on its first invocation.

**Alternatives.** Always spelling `#\Space` is an attractive one-line change and explains why the SBCL sample round-trips. It conflicts with the graphic standard character rule above. Keeping all preceding blanks would also preserve indentation and user padding that a taken conditional break should discard. Matching a trailing `#\` text fragment inside the renderer would make layout reinterpret arbitrary user text. Suppressing all pretty printing in readable mode would discard useful, valid layouts. A token boundary carries just the information that the layout operation lacks.

### Implemented output protocol

[The built-in emitter](../../../../../../apps/common-lisp/src/world/printer.ts) now calls `PrintTarget.text(text, role?)` once for each text fragment. Ordinary text omits the role. Escaped characters supply `'literal'`. The simple host inspector still calls `printer(world).print(value)`. A target interested in layout can inspect the role at emission time, before a separator is appended. This is the relevant part of the protocol in pseudocode.

```text
plain.text(fragment, role)
    append fragment

layout.text(fragment, role)
    if role is literal
        Pretty.literal(destination, fragment)
    else
        Streams.write(destination, fragment)

inspect.text(fragment, role)
    record (role, character codes of fragment)
```

For `#\Space` the observer sees `literal, [35, 92, 32]`. A list separator uses the layout target's `gap` operation. [Pretty.literal](../../../../../../apps/common-lisp/src/world/pretty.ts) sends the fragment through the normal stream, then calls [LayoutTape.keepSpaces](../../../../../../apps/common-lisp/src/world/pretty-layout.ts) only for a final blank captured by that destination. A zero-width `keep` mark flushes pending blanks at render time. Its contribution to measurement is zero because the preceding text has already advanced the column. `FORMAT` and `FORMATTER` use this operation for `~@C`. Nested writes consult the actual enclosing capture even if the inner call disables pretty printing. The regression exercises the callback once, emits extra separator padding and forces a break. This distinguishes preserving the token from retaining all blanks.

## Decision 2. Use the Lisp scalar case policy in lexical operations

A character case partner is itself a character. [CLHS 13.1.4.3](https://www.lispworks.com/documentation/HyperSpec/Body/13_adc.htm) requires reversible pairs. [Implementation-defined characters](https://www.lispworks.com/documentation/HyperSpec/Body/13_adcd.htm) can participate if the same pairing requirement holds. At the baseline CTK already had a coherent policy in `world/strings.ts` and in the instructions generated by `text.ts`. The runtime now defines those mappings in `world/characters.ts`. A lowercase ASCII character maps to its uppercase partner, and a character outside the paired ranges remains itself.

JavaScript's string casing has a different contract. For example the uppercase form of `ß` is the two-character string `SS`. The lowercase form of `İ` can be a two-scalar sequence. A token read under this conversion can silently intern a different symbol. In the pre-change measurement `CHAR-UPCASE` and `STRING-UPCASE` both preserved `ß`, while `READ-FROM-STRING` and `FORMAT` converted it into two characters. Choosing a single output scalar by truncating that conversion would still collide with another name.

**Choice.** Move the existing scalar predicates and transforms into the dependency-light character module. Reuse them from the world operations. A bulk conversion can use a scalar map or an ASCII range substitution with the very same scalar function. Keep `CHAR-UPCASE`, `STRING-UPCASE`, `CHAR-EQUAL`, `EQUALP` and its hash calculation consistent. Reuse the same functions when the reader examines unescaped characters and when a dispatch key is registered or looked up. [SET-DISPATCH-MACRO-CHARACTER](https://www.lispworks.com/documentation/HyperSpec/Body/f_set__1.htm) specifies conversion of lowercase subcharacters. A neutral scalar must not alias a previously registered ASCII subcharacter.

```text
Lisp character policy
    scalar classification and opposite-case mapping
        +-- string predicates, conversion, equality, hashing
        +-- character names and dispatch subcharacters
        +-- readtable token conversion
        +-- symbol display and FORMAT case conversion
        +-- closed source reader and host entry spelling where applicable

Generated scalar operations in text.ts
    compare code point with the two ASCII ranges
    add or subtract 32 only for the corresponding range
    verify the same input/output pairs through the compiled program
```

The generated program manipulates toolkit integer values, while the world operates on scalar strings. The two representations require different instructions. A shared test should compare their observable mappings. Calling host string operations from inside a generated program would introduce a new dependency into the closed compiler. Its source grammar stays the same.

The case directives in [CLHS 22.3.8.1](https://www.lispworks.com/documentation/HyperSpec/Body/22_cha.htm) distinguish downcasing, capitalizing words, capitalizing the first word and upcasing. Determine word boundaries using CTK's alphanumeric predicate. Preserve an uncased scalar, and ensure a digit participates in word tracking. Cover both `FORMAT` and `FORMATTER`. A compiled plan can cache control syntax, but evaluating it must still invoke Lisp arguments and stream operations at the existing time.

**Alternatives.** Replacing neutral characters only in the reader would leave user-facing inconsistencies in FORMAT, dispatch and symbol display. Full Unicode case pairing is a larger language choice because it must also define character predicates, word boundaries, hashing and generated instructions. Retaining today's paired set fixes the inconsistency without changing the set of cased characters. Calls that uppercase known ASCII metadata such as a fixed type enum do not need a new runtime policy.

## Decision 3. Treat a qualified symbol as one extended token

`Readtable.fold(chars, escaped)` sees the extended token before `Reader.atom` separates the package prefix from the name. Under [the reader's `:invert` rule](https://www.lispworks.com/documentation/HyperSpec/Body/23_ab.htm) only unescaped case-bearing letters count. If they are uniformly lower, convert them to upper. If uniformly upper, convert to lower. Otherwise preserve the case. A vertical-bar-delimited part contributes no letters to that decision.

At the baseline, the printer transforms each part separately. Suppose the package name is `CASE-PORT` and the internal symbol name is `a`. The normal display operation inverts the first part to `case-port` and the second to `A`. Each part individually inverts back. Together `case-port::A` contains letters in both cases. The reader preserves all of them, then searches for the package `case-port`. The same failure is possible for a mixed-case local name even though its own spelling did not change.

```text
unquoted input         case-port::A        mixed -> case-port::A
quoted package         |CASE-PORT|::A      upper -> CASE-PORT::a
quoted name            case-port::|a|      lower -> CASE-PORT::a
```

**Choice.** Isolate the package spelling in the ordinary `:invert` qualified path using the existing vertical-bar quoting operation. Escape embedded bars and backslashes. The symbol spelling can then retain its existing potential-number and active readtable checks. For `*PRINT-READABLY*` also require reconstruction with the standard upcasing readtable. Preserve keyword, uninterned, imported and currently accessible names and the single versus double package marker. The [printer case rules](https://www.lispworks.com/documentation/HyperSpec/Body/22_accb.htm) describe the case of unescaped names. Quoted portions remain exact.

An alternative is to fold the entire candidate token and compare both resulting components before deciding whether to reprint it. This saves some bars at the cost of constructing another token model in the writer. Blindly quoting every symbol in every readtable would change ordinary output widely. Quoting the package at the interacting boundary affects only the relevant qualified case. The test should ask whether the reader found the original interned symbol. It should not demand one spelling where several are correct.

### Pseudocode for the shared reader rule

```text
fold(chars, protected, mode)
    if mode is invert
        upper = any unprotected uppercase character
        lower = any unprotected lowercase character
        mode = preserve if upper equals lower
               downcase if upper
               upcase otherwise
    for each scalar and its protection bit
        keep the scalar if protected or mode is preserve
        otherwise apply the matching one-character function
    return the sequence with one scalar per input position
```

Do not call the Lisp reader as a printer-side test. Parsing would consult callbacks, intern symbols and change the package state during output. The existing passive case and token checks are sufficient.

## Decision 4. Verify the numeric file contract before considering arithmetic changes

The printer uses `*PRINT-BASE*` for integer digits and both terms of a ratio. With `*PRINT-RADIX*` true it supplies a radix marker or a trailing point for a decimal integer. An unmarked `10` is ten in decimal and sixteen in hexadecimal. An unmarked `FACE` is a symbol in decimal and can be a number in hexadecimal. A printer has to consider [potential numbers](https://www.lispworks.com/documentation/HyperSpec/Body/02_caa.htm) when it spells a symbol. This remains true even when the numbers in the same file carry explicit prefixes.

A useful extension of the first Lisp example is the following. The package already contains the symbol named `FACE` before the text exchange.

```lisp
(with-standard-io-syntax
  (let ((*read-eval* nil)
        (*read-base* 16)
        (*print-base* 16)
        (*print-radix* t))
    (let* ((x (list 255 -19/255 (intern "FACE") 1.25d0))
           (text (write-to-string x)))
      (values text (equal x (read-from-string text))))))
```

The reader of the source code has parsed the numeric constants before evaluating the `LET`. The dynamic bindings apply to the runtime exchange. See [printing integers](https://www.lispworks.com/documentation/HyperSpec/Body/22_acaa.htm) and [printing ratios](https://www.lispworks.com/documentation/HyperSpec/Body/22_acab.htm).

For a float, the writer chooses fixed or exponential notation by magnitude. The numeric output remains decimal. The exponent marker can express the specific float format. If the format matches `*READ-DEFAULT-FLOAT-FORMAT*`, the writer can emit fixed notation without a marker or use `E` in exponential form. A changed default at the receiving end can therefore change the type or the representable range. The thresholds come from [CLHS 22.1.3.1.3](https://www.lispworks.com/documentation/HyperSpec/Body/22_acac.htm). Choose zero, each side of 10⁻³ and 10⁷, the extrema of each supported format, exact powers of two and adjacent values where the spacing changes.

```text
finite float -> exact rational -> decimal coefficient -> printed decimal
                                   |                           |
                           rounds to source?               decimal reader
                                                               |
readback check <- format + value + sign of zero <- rounded binary value
```

`realField` obtains an exact fraction and `shortest` selects a coefficient that rounds back to the target precision. The `decimal` helper in `world/reader.ts` reconstructs a decimal rational and rounds it at the indicated precision. The JavaScript Number conversion in `test/format-numbers.test.ts` is useful at the field level but cannot exercise CTK's lexical classification. Check the result with Lisp `EQL` or a corresponding exact numeric comparison and an explicit sign check on zero. For a stronger oracle compare `INTEGER-DECODE-FLOAT` tuples on both sides within a given implementation. Never pass the displayed decimal through a host float parser before feeding it to the reader.

**Choice.** Leave numeric algorithms alone while retaining the tests. All sampled paired bases and float settings passed on both CTK engines. Forcing decimal prefixes and explicit float tags globally would change legitimate control behavior. Matching the surrounding bindings solves the unpaired demonstrations at the caller. For a durable interchange format, use `WITH-STANDARD-IO-SYNTAX` on each side and re-establish required packages. Document the distinction between a Lisp data file and a session-specific debugger rendering.

### Resolving previous test expectations

Two earlier CTK tests exposed an inconsistent contract. The original FORMAT expression `(format nil "~:(~A foo-bar~) ~@(word~) ~:@(ß~)" "élève")` expected `"Élève Foo-Bar Word SS"`. The [pre-change comparison](../sources/05-old-format.txt) shows this output alongside `STRING-CAPITALIZE` returning `"éLèVe Foo-Bar"` and `CHAR-UPCASE` returning `#\ß`. In CTK accented letters are uncased and its alphanumeric predicate recognizes ASCII letters and digits. Each following ASCII letter in `élève` starts a new word. The [new comparison](../sources/06-new-format.txt) therefore yields `"éLèVe Foo-Bar Word ß"`. SBCL capitalizes the initial accented letter under its own paired alphabet. It also preserves the sharp s. The implementation now follows the two Lisp character operations in each case.

The [terminal test failure](../sources/07-greek.txt) recorded that its fixture previously expected `"Α"` after supplying Greek `"α"`. Its polling assertions are unchanged. The revised expectation is the original scalar, consistent with the local `CHAR-UPCASE`. The closed compiler's character parser now shares `namedCharacter` with the live reader. An unnamed non-graphic scalar such as `#\U+0000` consequently also works in the closed subset. This removes the duplicate character table without expanding the ASCII identifier grammar.

## Applied case study. Physical pathname components

The same case operation has a second disk-facing client. A program can read a pathname component in `:common` case, transport it to another module and reconstruct a physical pathname using `MAKE-PATHNAME` with `:case :common`. The [local rule](https://www.lispworks.com/documentation/HyperSpec/Body/19_bbaba.htm) keeps the host spelling on a filesystem with both cases. The [common case rule](https://www.lispworks.com/documentation/HyperSpec/Body/19_bbabb.htm) uses uppercase for the customary host case, lowercase for its opposite and preserves mixed case. The round trip from local to common and back must retain the information. CTK's physical filesystem has customary lowercase.

```lisp
(let* ((local (make-pathname :name "aß" :case :local))
       (common (pathname-name local :case :common))
       (copy (make-pathname :name common :case :common)))
  (values common (pathname-name copy :case :local)))
```

The [pre-change comparison](../sources/07-path-before.txt) ran this operation and five controls through the VM, native code and SBCL. These are literal component strings. In the third line the combining dot after `i` is a separate scalar.

| Local | CTK common | CTK restored | SBCL common | SBCL restored |
|---|---|---|---|---|
| `aß` | `ASS` | `ass` | `Aß` | `aß` |
| `aſ` | `AS` | `as` | `Aſ` | `aſ` |
| `Aİ` | `ai̇` | `Aİ` | `aİ` | `Aİ` |
| `aé` | `AÉ` | `aé` | `AÉ` | `aé` |
| `MiXß` | `MiXß` | `MiXß` | `MiXß` | `MiXß` |
| `file` | `FILE` | `file` | `FILE` | `file` |

`world/path-operations.ts` delegates physical conversion in both directions to `common` in `world/path-pattern.ts`. At the baseline that function detected the ASCII case of the component and then used a whole-string Unicode transformation. The correction applies the shared case functions on the two converting branches, leaving the mixed-case and neutral branches unchanged. CTK converts `aé` to `Aé`. SBCL has its own paired alphabet and can legitimately choose `AÉ` if the original name is preserved.

Treating every name containing a non-ASCII scalar as opaque is simpler but ignores ordinary ASCII letters in `aß`. Changing all pathname parsing would exceed the observed defect. Keep host selection, logical pathname syntax, local file access, namestring grammar and wildcard matching unchanged. Reconstruct the directory, name and type from common components. Use the result to reopen the same UTF-8 file and compare its contents, so a changed pathname cannot satisfy the test by resolving to another file.

The [corrected comparison](../sources/09-path-after.txt) reports equality on all six names for the VM, native program and SBCL. CTK preserves the uncased accented character in `Aé`. The corresponding live test constructs each directory, name and type from the same local component, writes a UTF-8 file there, reconstructs the components using common case, compares namestrings and reads the expected contents from the rebuilt pathname.

## Numerical experiment across every binary exponent

The [two-value probe](../sources/10-number-pilot-job.txt) established that a Lisp-defined vector is rooted by its dynamic symbol, that the host can populate its cells with exact heap floats, and that the reader returns a simple vector with the requested precision. Its two cases were negative single zero and the smallest positive double subnormal. The [full matrix](../scripts/02-float-files.mjs) applies that procedure to the entire range of finite binary orders. This deliberately exercises the reader only on the return path. Initializing from decimal literals first would allow a reader defect to alter the reference value.

For precision `p`, least normal exponent `emin` and largest exponent `emax`, the smallest positive value has exponent `emin − p + 1`. At each order `e` from that exponent through `emax`, the spacing is `2^(max(emin, e) − p + 1)`. The test selects the first value, its successor and the final value before the next order. The lowest orders have fewer than three independent positions. A set removes repeats. To avoid overflowing at the top order, compute the final normal sample as `2^e × (2 − 2^(1 − p))`. Include both signs, the two signed zeros and the nearest representable value and its two neighbors around each fixed/scientific transition.

| Format | Precision | Normal exponent range | Binary orders tested | Signed values including zero |
|---|---:|---:|---:|---:|
| single | 24 | −126 through 127 | 277 | 1,670 |
| double | 53 | −1022 through 1023 | 2,098 | 12,596 |

[The full run](../sources/11-number-job.txt) compared 14,266 values in each of the four combinations of execution engine and default reader precision. That is 57,064 exact format-and-value comparisons. The observed input and output signs include negative zero. No value required a tolerance. This covers every exponent order with targeted significands. It does not exhaust the bit patterns of either format.

[Routine tests](../../../../../../apps/common-lisp/test/readability.test.ts) exercise all output bases in the two marker modes, explicitly tagged integers and ratios against a standard decimal reader, and signed float controls on a narrow layout. The [local run](../sources/12-paired.txt) passed 18 tests per checking mode. The larger independent matrix remains a ticket experiment to avoid adding its data generation to every package test.

### Independent architecture checks

Checkpoint `r9492` repeated the experiment on [x86-64](../sources/14-floats-x64.txt) and [AArch64](../sources/14-floats-arm64.txt). Each host completed all 57,064 comparisons. Each VM session reported zero native invocations. The native session reported 25 invocations after its first default-format run and 48 cumulatively after its second. The host comparison covers different instruction sets using the same language-level file protocol.

[The final disk probe on uu](../sources/14-probe.txt) reported character codes 32 and 32 across the break, distinct names for `ß` and `SS`, and identical recovered symbols on both ordinary and readable paths. It exercised both execution engines and the SBCL control. The CTK native execution reported 4,709 invocations with the added pathname cases. Both CTK graph examples now preserve value and sharing. SBCL preserved the value and did not preserve sharing with its own default settings. SBCL also displayed different case mappings for some letters, as expected from its character repertoire. See its `TOKEN` rows for nonstandard readtable cases and its `RADIX` rows for the name `1E2` in base two. These are independent observations. The correctness checks compare each CTK result with the original object.

### Which checks ran and which discrepancies remain

[The complete remote checkpoint](../sources/14-checkpoint.txt) passed all 369 scheduled items on tree `865aa659ac60d654`. The application ran 818 tests with runtime toolkit checks off and 818 with them on, on each architecture. The dependent workbench ran 56 in each mode on x86-64. Both workspace type checks ran there. The remaining three demands are the file experiment and the two numerical profiles above. The scheduler reports Gate revision `b24aba9e4bbc` and the checkout contains `f00d4eacdefd`. The reported verdict applies to the submitted application tree and server executors.

The [VM receipt](../sources/13-vm.gate.txt) and [native receipt](../sources/13-native.gate.txt) compare the same 6,747 registered Common Lisp cases with the archive's original expectations. Both executions matched 6,741. Both retain the same six discrepancies. The five fixed-width cases retain the outcomes documented in the [earlier qualification](../../../15/CTK-CL-018--common-lisp-release-qualification/reference/85-qualifying-composite-streams-and-the-common-lisp-printer.md). `FORMAT.E.26` uses random finite floats. The ten-chapter run selected two new examples. Reusing a seed without executing every earlier random operation cannot reproduce the entire release's sequence.

For [`~,7,,0E`](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm) the requested field contains seven fractional decimal digits with scale zero. If the decimal exponent is `e`, an integer coefficient `c` denotes `c × 10^(e−7)`. The [independent Lisp calculation](../scripts/04-coefficients.lisp) multiplies each fraction by `10^(7−e)` and subtracts the midpoint between the two candidate coefficients. It compares the stored fraction from [`RATIONAL` with the simpler one from `RATIONALIZE`](https://www.lispworks.com/documentation/HyperSpec/Body/f_ration.htm). The simpler fraction converts to the same input at single precision, yet the two scaled values fall on opposite sides of the midpoint.

| Single input | Exponent | Rounded stored value | Rounded simpler fraction | CTK VM and native | SBCL |
|---|---:|---:|---:|---:|---:|
| `2.1405364e-12` | −11 | 2140536 | 2140537 | 2140536 | 2140536 |
| `7.3393574e-31` | −30 | 7339357 | 7339358 | 7339357 | 7339358 |

[The primary observations](../sources/15-coefficients-log.txt) preserve the exact fractions, signed distances from the midpoint and printed digits. The [scoped Gate request](../sources/15-coefficients.txt) completed successfully. In each case CTK rounds the binary number that Lisp supplied. The original regression case compares with the rounded simpler fraction. Both outcomes remain in the evidence. No printer arithmetic or archived expectations changed for this observation.

### Compare the ordered cases and account for native execution

The [local Gate request](../sources/13-registry.txt) selected a single x86-64 host. The [selection](../gate/76-registry.ts) reuses the original CL-018 archive loader and test driver. It starts each run with a SplitMix64 counter of zero and preserves the original order of these chapters. Running the files chapter before the streams chapter sets up the files that those stream tests use. The runner records start and result lines and returns a compressed copy of the complete transcript. Its successful exit establishes completion. Matching the archived expectations is a separate observation.

[The comparison script](../scripts/03-compare.py) delegates unpacking, archive and seed checks, order verification, native entry and invocation counts and the final SHA-256 digest to [the existing verifier](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/03-ledger.py). It joins ordered names, chapters and original dispositions to the full 21,828-case VM profile on AArch64 and to the SBCL reference table. The [comparison output](../sources/13-comparison.txt) shows no status changes from the corresponding release selection. Only `FORMAT.E.26` changed its diagnostic data between full and selected runs. The two local engines agree on every outcome and every failure report.

| Original chapter | Selected | VM matches | Native matches |
|---|---:|---:|---:|
| Symbols | 1,145 | 1,145 | 1,145 |
| Hash tables | 158 | 158 | 158 |
| Packages | 500 | 500 | 500 |
| Strings | 509 | 509 | 509 |
| Characters | 259 | 259 | 259 |
| Pathnames | 214 | 214 | 214 |
| Files | 87 | 87 | 87 |
| Streams | 803 | 803 | 803 |
| Printer | 2,398 | 2,392 | 2,392 |
| Reader | 674 | 674 | 674 |
| Total | 6,747 | 6,741 | 6,741 |

SBCL and CTK matched 6,630 common expectations. A further 107 matched in CTK and differed in SBCL. Four were disabled by the SBCL registration and matched in CTK. The six remaining outcomes differ from the archive on both implementations. A shared outcome alone cannot establish that each implementation printed identical digits, as the separate `7.3393574e-31` probe illustrates.

The native profile recorded 273,176 entry events and 44,514,166 machine-code invocations. [Machine.drive](../../../../../../apps/common-lisp/src/world/machine.ts) records entry at program counter zero in a compiled function. It also records a separate invocation when the returned request reports a call into generated code. [The transfer calculation](../../../../../../apps/common-lisp/src/world/native-transfer.ts) lets the runtime handle an immediate service directly when all the inputs are already available. Every selected test reached a native entry. Ten tests, including `PRINT-BASE.INIT.1`, completed without a machine-code invocation. The correct denominator for cases that invoked generated code is 6,737 of 6,747.

From this ticket directory run `python3 scripts/03-compare.py` after the CL-018 evidence files are present. For a separate worktree, pass its CL-018 `sources/` directory as the sole argument. The inputs are `15-vm-arm64.gate.txt` and `71-reference.tsv` as recorded at `0db6352`. The script uses a temporary directory for its verified tables. The packed receipts remain unchanged. [The focused reproduction](../sources/16-article.txt) also exercised the application tests and all three independent ticket experiments together on local x86-64.

## Implementation and qualification sequence

1. Start with the existing ticket probe on the named base. Inspect the raw file spelling, first character code, symbol identity, shared cell identities and float format. Record the commands and the job transcript together.
2. Add red regression cases near `test/format.test.ts` or a focused readability test. Include a margin that forces a split and a wide case derived from the length of the flat representation. Check the boundary immediately below and at the required width. Include an explicit newline and a conditional newline in user code. Count user calls to rule out repeated output during measurement.
3. Introduce the lexical boundary between literal emission and separator handling. Retain deferred labels, column tracking, late padding and callback timing. Restore plain and pretty round trips on lists, vectors and repeated cells. Check a nested writer that directs its output to the supplied stream.
4. Consolidate the existing case predicates and one-character conversions. Test each ASCII case pair, neutral examples chosen because their host mappings expand, map to ASCII, or change word boundaries, and the 96 standard characters. Verify dispatch registration and retrieval, string comparisons, symbol display and both FORMAT entry points. Keep the closed compiler's supported grammar and run the same applicable scalar checks through its generated text operations.
5. Make the ordinary qualified symbol printing rule safe in `:invert`. Verify each of the four modes, the three `*PRINT-CASE*` values, names with bars or backslashes, potential numbers, an empty name, and package visibility. For readable text use a standard readtable at recovery in addition to testing ordinary escaping on the active one.
6. Keep real files in the regression suite. Compare raw identity properties in Lisp and inspect UTF-8 bytes only to diagnose a failure. Cover all bases with the two prefix options, positive and negative signs, the reduced ratio and both default float formats. Use the instrumented VM and native paths on x86-64 and AArch64. Preserve the original registry's expectations when replaying affected chapters. Report all differences even when SBCL has the same observation.
7. Update the application guide with the chosen character policy and an example of paired file controls. Record the results and commits in the [implementation diary](../log/01-implementation-diary.md). Hand the evidence to the release coordinator after the gate checkpoint.

### Reproduce the diagnostic from a worktree

Use the repository's normal npm install and a local SBCL for the comparative probe. Link the ticket configuration in the isolated worktree. Run Gate in tmux as directed by `AGENTS.md`. This test is a correctness observation. It does not report throughput.

```sh
ticket=ttmp/2026/12/16/CTK-CL-020--common-lisp-readable-external-representations-and-lexical-case
npm run -s gate -- link "$ticket/gate/75-readability.ts"
npm run -s gate -- plan test --base 8df03f6 --suites cl/readability-probe
npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/readability-probe
npm run -s gate -- unlink 75-readability.local.ts
```

For the actual release scope, inspect `npm run -s gate -- plan checkpoint --base 8df03f6` and use the repository's remote Gate launcher for the selected checks. The ticket suite records both checking modes. The application tests and registry checks are complementary. The local probe is only a diagnosis of this specific interaction.

### Review checklist

- Inspect the token spelling in `Printer.emit` before looking at file encoding. Check the case without a line break first.
- Inspect the layout marks and the physical bytes after a break. Confirm that legitimate separator blanks disappear and that all data characters remain. Confirm that a user method ran once.
- For a qualified symbol, test `EQ` and `SYMBOL-PACKAGE`. Comparing only `SYMBOL-NAME` cannot detect a wrong package. Check the ordinary readable and aesthetic modes independently.
- For finite numeric values, compare the format and sign as well as value. A decimal string accepted by JavaScript does not establish the behavior of Lisp `READ`.
- Verify that both engines retain the same results in fresh sessions. Treat an SBCL spelling as an observation and use the relevant HyperSpec constraint when choosing a correction.

## Later

- Broader Unicode case support would require an explicit reversible pair set and corresponding generated comparisons. The current ASCII policy already resolves the demonstrated conflicts.
- User-defined external object formats require application-specific reader and printer definitions. This work verifies delegation and layout for built-in representations.
- A separate release-wide assessment owns soak time, performance and claims beyond these exercised paths. This ticket supplies reproducible file and token evidence.
