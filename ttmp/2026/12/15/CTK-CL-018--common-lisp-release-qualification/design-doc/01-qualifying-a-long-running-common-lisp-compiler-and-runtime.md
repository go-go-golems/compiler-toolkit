---
Title: Qualifying a long running Common Lisp compiler and runtime
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/test/ANSI.md
      Note: Historical translation domain
    - Path: repo://tools/gate/records.ts
      Note: Item records and outcomes
    - Path: repo://tools/gate/verdict.ts
      Note: Verdict aggregation
    - Path: repo://ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/summary.json
      Note: Pinned ANSI registration counts
    - Path: repo://ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/04-differential.mjs
      Note: Reviewed identity baseline
    - Path: repo://ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/vm-fixed-set.tsv
      Note: Latest design-time outcomes
ExternalSources: []
Summary: Auditable Common Lisp release qualification
LastUpdated: 2026-12-15T10:05:54.753688503-05:00
WhatFor: Relate language obligations to platform, endurance, upgrade and workload observations.
WhenToUse: Read before revising the design and starting implementation.
---

# Qualifying a long running Common Lisp compiler and runtime

## What would justify shipping this implementation?

Qualification asks whether a particular revision can perform the work promised to its users on each supported platform. A compiler release needs a statement about the language it accepts, the systems users can load, the results of running those systems and how failures affect a live session. Each statement needs evidence that another engineer can reproduce.

Consider `SETF-AREF.4`. This is the name of a test in the pinned Common Lisp registry. A registry records the tests defined by the upstream suite. A test's presence says nothing about whether this implementation has run it. At CL-011 the compiler for the bytecode virtual machine (VM) rejected the expression with `unsupported place`. At CL-012 the same identity matched a reference result. Neither record establishes native execution, the behavior of displaced arrays or survival of an allocation failure. These are separate claims.

The release procedure will preserve this distinction. A **candidate** is a fixed source tree and its declared dependencies, toolchains and configuration. A **profile** is a supported combination of platform and execution settings. A **requirement** states an observable obligation of the product. Each accepted requirement must point to observations for every profile where it applies. A missing profile is a gap in the decision.

**Supported domain.** Qualify the trusted, synchronous Common Lisp implementation formed by the roadmap through CL-017. Cover the VM, native execution on Linux x86-64 and AArch64, compilation and loading in separate sessions, the declared application and library set, the image and foreign interfaces actually supported at entry, and debugger use in interactive and batch modes. Include the full standard in the requirements inventory even when evidence is missing. Name every restriction in the public support statement. An explicitly limited preview can be evaluated against a narrower product commitment. It cannot claim ANSI conformance by reducing the standard's scope.

## Candidate review after the system loader

The initial document used `ca43b40`. The revision used to refresh the design is `1cc4a2c`, on the integration branch for CL-017. Freeze the actual release candidate after the last application fix and repeat the qualification on that tree. Keep the preliminary results with their own tree identifiers. No package is published by this procedure.

Here are the four different questions a maintainer will encounter. A feature may have a positive answer in one row and an unknown answer in the next.

| Question | Unit of observation | Evidence available at entry |
|---|---|---|
| Does the language package expose the expected names? | symbol and kind of binding | The environment work checks the standard package and the original `DOCUMENTATION.FUNCTION.T.9` program. |
| Has an archived test ever produced the expected result? | name at one fixed upstream revision | The [CL-017 ledger](../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/51-coverage.tsv) contains 15,270 names out of 21,829. |
| Does this source revision produce the result on this host with this backend? | name, tree, platform, execution policy | The 87 construction and date programs have one x64 record for each of two backends under two checking modes. Those results describe their own tree. |
| Is every required behavior specified, implemented, documented and tested? | normative requirement in a language or deployment profile | The archive has no mapping that can establish that claim on its own. Audit the relevant choices and report unresolved requirements. |

### What changed the feasibility of this experiment

CL-012 had to select expressions whose fixtures could run with a small helper set. CL-015 ran the original regression-test library, called RT, inside the live Session. CL-017 can now read source by pathname, compile a file, reload its top-level actions with a new set of heap handles and preserve loader bindings during nested calls. Those capabilities are needed by the test suite itself. For example, `gclload1.lsp` loads `compile-and-load.lsp`. Its `compile-and-load` function checks source and target timestamps, conditionally calls `COMPILE-FILE` and finally `LOAD`. It uses this protocol to install the definitions against which the chapter tests are read.

The simple alternative is to add more file selections and line ranges to the CL-015 fixture. Keep that selection as a regression test. For coverage use the pinned chapter drivers as the source of order, generators and expected packets. Otherwise a missing helper can silently remove whole classes of tests. The CL-006 registry has only 17,015 literal expressions verified against their original source. Another 4,792 registrations are generated or lack a literal location and 22 literal candidates did not verify. A text search for `DEFTEST` cannot reconstruct that set.

An independent count of the known locations gives 721 distinct paths. In the printer chapter alone 1,597 original registrations have no literal file in the old table. Track registrations at the point of execution. A source path and a generated identity are independent fields. If a chapter depends on definitions in a previous one, the prescribed order supplies them. A per-chapter worker can be used only after checking its registration and fixture assumptions against that reference.

### Inputs and initial work order

At entry there are 6,559 names outside the historical union. The following grouping is an allocation of investigation effort. It does not change membership.

| Area | No previous observation | First diagnostic |
|---|---:|---|
| Printer, reader | 1,825 and 513 | Capture generator inputs, readtable bindings and the printer controls in the failed form. |
| Numbers, miscellaneous | 780 and 738 | Distinguish a precision disagreement from a failure to read, expand or compile the source. Retain the exact expression. |
| Sequences, arrays, strings | 639, 325 and 47 | Check specialized element type, displacement and fill pointer before looking at the loop algorithm. |
| Conditions, conses, streams | 414, 297 and 291 | Check helper installation, condition class and stream ownership. |
| Packages, characters, types and classes | 196, 160 and 141 | Confirm package access and symbol identity before interpreting the expected names. |
| Flow, hash tables, symbols, evaluation, pathnames and iteration | 62, 41, 33, 26, 21 and 10 | Check dependencies first, then reduce a mismatch to the smallest failing source. |
| Environment, files, objects, structures and system construction | 0 | Run again on the candidate. The zero is historical. |

The first new experiment should answer whether the unmodified bootstrap and chapter loaders can replace hand-selected fixtures for discovery. Measure how far the first run gets, the registered identity sets per chapter and its first failing form, even if it never executes a test. Preserve each original failure, add a focused source test for each change in `apps/common-lisp/src` and run the original input again. A host substitution for a failing Lisp definition would obscure what the compiler can actually do.

## Load the archived suite as a Lisp system

The supported input to this runner is the reviewed archive at `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b` and the corresponding historical inventory. I verified the archive SHA-256 as `751860c5cc616b4868b94fd8288cbb168347e061cff747504355d03fe36635c9`. Obtain it with the existing `ctk-ansi-registry` fetch. Check the digest before use. The reviewed driver and application tests are trusted programs. A supplied archive, file or image from an arbitrary caller falls outside this domain. Keep the size and consistency checks in the product loaders.

The input is a complete private filesystem per execution. A physical copy of the suite is simple for SBCL. For CTK, a memory filesystem supplied by `@go-go-golems/ctk-run/wasi` keeps writes, directory enumeration and deletion local. It also prevents the current directory of the Gate worker from supplying a missing input. Use the real runtime's `memoryFiles`, `Session.files` and `readEval`. The last operation grants read-time evaluation for this pinned fixture only. Do not install a resident editor, shell or arbitrary foreign provider. Prepare the logical host and sandbox the same way as the upstream driver for the file tests. Retain raw file bytes so a test of a binary stream does not pass through a text decoder.

```text
pinned source tree                     independent expected ledger
        |                                         |
        v                                         v
session file provider                       (name, state, chapter)
        |
        +-- gclload1.lsp
        |        +-- compile-and-load.lsp
        |        +-- rt.lsp, CL-TEST, universe and auxiliary definitions
        |
        +-- gclload2.lsp in its specified order
                 +-- chapter load forms --------> registration comparison
                 +-- RT entry.form and .vals
                         |
                         +-- EVAL once
                                  +-- ordered values and original RT predicate
                                  +-- condition or unfinished execution
                                  +-- native entries and resource counters
```

The two driver names matter. `doit.lsp` performs cleanup and invokes all tests. `gclload1.lsp` and `gclload2.lsp` separate loading from execution. The existing [registry driver](../../../13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/registry.lisp) under SBCL already uses this distinction. Observe the tail of `rt::*entries*` before and after each chapter. Retain the quoted name from each real entry. Treat symbol case, package and escape syntax as data. Use a reference to a registered entry or its name instead of reading an interpolated test name as Lisp source.

```text
expected = read the independent inventory indexed by name
open a private world for the profile
install the original RT and CL-TEST definitions
for each load in the original chapter order:
    save the current registry tail
    load the source and record the first error with the active pathname
    for entry in the new suffix:
        record name, chapter and which rules enabled the entry
compare the entire observed registry with expected
for each approved entry in its driver order:
    bind the test name and test context used by RT
    evaluate the form once and keep all of its values live
    compare the packet with the original expectation in this same world
    export an independent observation and release the packet
compare completed identities against the manifest outside the worker
```

The four disabled names are `OPEN.OUTPUT.21`, `OPEN.OUTPUT.30`, `OPEN.IO.21` and `OPEN.IO.30`. The two omissions are `LOAD-PATHNAME.1` and `LOAD-TRUENAME.1`. Keep them visible even if a separate idle-session probe succeeds, since the upstream driver changes the loader context. The reference disposition remains part of the record. Do not silently remove candidate-specific registrations that have no matching SBCL name.

The simplest outcome check is the truth value returned by `RT:DO-TESTS`. That answer discards the identity of a test interrupted by a resource limit. Record progress before an expensive test, and commit the completed row only after gathering its actual packet. Preserve run identifiers so a retry can fill a gap without pretending that a single process ran uninterrupted. When comparing with SBCL use the existing safe registration and packet logic for reviewed inputs. For outcomes that depend on world identity, prefer a comparison in the producing world. When two implementations can legitimately differ, point to the documented choice and keep the observations separate.

For an ordinary value the CL-011 `observe` function already distinguishes signs of floating zero and encodes exact integers, ratios, complex numbers, characters, strings, arrays and lists. Use it where representable. The CL-015 `compare` function deliberately expects a particular ordered set. Factor shared packet evaluation out if another caller needs it. Do not add a generic testing framework to the compiler toolkit. The workload-specific logic here is RT's test context and a relation over Lisp values.

### A reproducible registration check

In the first run `FILE-WRITE-DATE` returned `NIL` for an input file. The compiler in `compile-and-load.lsp` used `>` on that value. The archived file had been installed directly in the WASI tree, bypassing the Lisp provider's timestamp bookkeeping. The fix is in [01-archive.mjs](../scripts/01-archive.mjs). Write all 906 input files through the same provider that will receive generated files. Fabricating a recent date in the Lisp function would affect ordinary callers and could reverse the loader's decision about recompilation.

A second failure came from `objects/defgeneric.lsp`. The loader asks which representations are open to subclassing. The runtime had advertised `STANDARD-CLASS` for its callable generic functions, then rejected a class that used one as its direct superclass. Read [the rules for class relationships](https://www.lispworks.com/documentation/HyperSpec/Body/04_caa.htm) and [integration with existing types](https://www.lispworks.com/documentation/HyperSpec/Body/04_cg.htm) before changing this policy. A generic function here is a machine closure, a method is a record and neither has a user-definable slot layout. They now answer `BUILT-IN-CLASS`. Specialization still works. A stream has a different requirement. Direct subclasses need a standard instance layout and the initialization methods inherited from `STANDARD-OBJECT`. `STREAM` therefore supplies an empty standard layout. The rejected alternative was an exception in the loader. It would have left the public reflection and construction protocols inconsistent. See [object type tests](../../../../../../apps/common-lisp/test/object-types.test.ts) and [class tests](../../../../../../apps/common-lisp/test/classes.test.ts).

The first successful load registered 21,822 names. Compare the ordered symbol names, including all letters and punctuation, before attributing the difference of seven to any one defect.

| Observation | Count | Resolution |
|---|---:|---|
| Same printed symbol name in both first loads | 21,739 | Compare exact symbol names. |
| Reader cases generated from the same character | 82 | Recompute the name templates with each implementation's `CHAR-NAME` and the original input character. Require uniqueness and the same position. |
| `DECLARATION.4` through `DECLARATION.11` | 8 | The upstream generator uses a warning handler to decide whether to register the forms. Fix declaration processing and load again. |
| `DISASSEMBLE.ERROR.3` | 1 | Retain as a CTK-only entry. The source explicitly excludes SBCL. |

[3.3.3 Declaration identifiers](https://www.lispworks.com/documentation/HyperSpec/Body/03_cc.htm) permits a warning for unrecognized identifiers. The compiler now uses `WARN` with a condition inheriting from `SIMPLE-WARNING` and `STYLE-WARNING`. This lets Lisp inspect the name, muffle the warning or leave through an active handler. It avoids recording a compilation failure for style alone. [Declaration specifiers](https://www.lispworks.com/documentation/HyperSpec/Body/03_ca.htm) explains the interaction with type names. For a live custom name the compiler checks the proclamation bit and the same type-name query used to reject conflicting proclamations. Running a type expander just to discover its existence could execute arbitrary Lisp or require arguments. Detached syntax inspection has no live condition context.

[02-names.lisp](../scripts/02-names.lisp) checks that each SBCL name round-trips to its input. [02-registry.mjs](../scripts/02-registry.mjs) computes the local spelling from the same character code. The join retains the real Lisp symbol for `RT:DO-TEST`. Re-reading an uppercased string here could conflate letter case or misread reader syntax.

After this work the [first verified execution](../sources/02-first.txt) registered **21,830** names. The common projection has **21,829** names in the exact reference order. The SHA-256 of that ordered projection, joined by newlines without a final newline, is `1e110b2456d8ba908584697170d5a2c5143355fd4a23fe0977963d09360200d3`. The unmodified registration names have a separate digest in the same log. The first case, `SYMBOL-&ALLOW-OTHER-KEYS`, returned its own name from `RT:DO-TEST`.

### Audit the execution log independently

The [review index](../scripts/03-review.py) locates possible host calls, file changes, reads and resource-intensive forms in the pinned source. Use `tar -xOzf` with the recorded revision and path for the surrounding definition. This index assists a human review. It does not grant permissions. Excluded driver branches have host exit and process operations. The CTK worker loads only the two chapter drivers, has its own memory filesystem, supplies no terminal input, foreign library, interactive editor or system runner, and exits at the end of its observation job. The host-only SBCL branch of the reference comparison never evaluates `DISASSEMBLE.ERROR.3`.

The [runner](../scripts/03-run.mjs) reproduces `doit.lsp` removal of the two loader-context tests. It sets the default directory to the fixture's `sandbox/`, enumerates the symbols returned by `RT:PENDING-TESTS` and checks all expected names. The four `OPEN` cases use the note `:OPEN-IF-EXISTS-NEW-VERSION-NO-ERROR`. That note disables them on the reference configuration. CTK enables them, yielding 21,828 active cases including the single CTK-only name. Reports preserve these separate states.

For native measurements, `Session.use(native(nativeWindow))` is called after registry construction. RT and its helper library remain VM code. Each nested `EVAL` or `COMPILE` uses the selected backend for new code. A successful RT answer with zero generated invocations is visible as such. An observation with at least one invocation establishes entry into generated code during that test. It says nothing about how much of the work ran there. Neither case alone certifies a fully native system. The application test lanes that also compile the library are a separate experiment.

The [independent parser](../scripts/03-ledger.py) reads the old 21,829-name inventory. It inserts the additional name immediately after `DISASSEMBLE.ERROR.2` by source order. It rejects a missing, repeated or reordered completion, a changed disposition or an inaccurate chapter total. It checks every chapter's invocation sum and the SHA-256 of the completed JSON rows. The driver also compares the number of successful results against the remaining pending set. Use `--partial` to inspect progress during execution. Only complete logs can produce evidence files. A successful collection job means that it obtained results. Read the ledger for the Lisp verdicts.

### Recover an entire ordered ledger across the Gate log boundary

The Gate worker writes the entire log to its job directory. Its ordinary remote log service, `tools/gate/src/hostd.ts` in `tail()`, returns at most 5,000 lines and at most the last MiB. The interrupted VM run already occupied 1,182,938 bytes before the characters chapter finished. Compressing that log and then base64 encoding it took 140,880 bytes. An arbitrary larger `--tail` argument cannot retrieve a complete original run. The harness therefore streams diagnostic progress as it runs, then gzip-compresses the same markers and emits a single line with a SHA-256 of the uncompressed bytes. The candidate does not need a second storage service. CTK-CL-017 used the same transport for cross-host images.

```text
ordinary progress  → START, optional NATIVE, RESULT for each original symbol
                   → CHAPTER after collection and heap verification
                   → END only after comparing the RT pending set
same marker bytes  → SHA-256, gzip, base64 → final LEDGER-GZIP line
independent check  → verify digest, decode fields, rejoin inventory
                   → check every count and order, hash the RESULT payloads again
```

Retrieve one host and engine per call. For example, capture `gate log REQUEST cl/rt-native@arm64` in a file in this ticket. Run `python3 scripts/03-ledger.py --packed --save candidate-native-arm64 LOG` from the ticket root. The TSV includes an explicit omitted row for each LOAD context case. The JSON preserves the original diagnostic strings. A truncated report cannot pass the whole-ledger check. For a local worker log one may run the same parser with `--partial` to identify an interrupted call. Do not count that prefix as a completed profile.

For the integrated profiles the runner sets `*RANDOM-STATE*` once before `gclload1.lsp`. The zero counter is the existing SplitMix64 known-answer vector from `apps/common-lisp/test/random-state.test.ts`. It was chosen before comparing any complete profile. It makes default draws reproducible without changing the source, the random algorithm or explicit fresh states requested by `(make-random-state t)`. Keeping each process's independently initialized state would make a difference in the random FORMAT inputs hard to distinguish from a backend discrepancy. The randomized exploratory runs remain useful evidence.

Each `NATIVE` marker counts selections at function entry. The invocation count in `RESULT` records requests that actually invoked generated machine instructions. Some selected entries need only a host operation and a return. Exact accounting for both counters is essential in those cases. The early diagnostics used the TSV label `native_entries` for the invocation count alone. The complete candidate tables distinguish `native_invocations` and `native_entries`. In chapter summaries `entered` counts cases with at least one invocation. The `entries` field counts individual selections. A chapter also reports the number of retained programs, cumulative linked and released code units, live native bytes, live Lisp heap words and the process peak RSS, in KiB on Linux. A peak RSS value cannot demonstrate a leak on its own.

### Debugger design exposed by the first chapters

The first ordered execution found `STEP` missing from `MACRO-FUNCTION` and ten unbound variables in a session created without a REPL. A fresh `World` should create the special variables, leaving `Repl.submit` responsible for advancing their values. The [history of input forms](https://www.lispworks.com/documentation/HyperSpec/Body/v_pl_plp.htm) and the [history of result packets](https://www.lispworks.com/documentation/HyperSpec/Body/v_sl_sls.htm) are independent of the function bindings on the same symbols. A user may also attach a REPL to an image that already has history.

[STEP](https://www.lispworks.com/documentation/HyperSpec/Body/m_step.htm) permits normal evaluation alone. That is the simplest policy for a host without an attached debugger. With a debugger, expose dynamic call entry in the existing invocation service. A zero-argument function created in the caller's environment preserves lexical scope, nonlocal exits and arbitrary result packets. A macro that walks lists and inserts breaks in arguments could inadvertently evaluate quoted data or change an operator's treatment of its arguments.

```text
STEP macro expands once to a call on a lexical thunk
    no debugger -> evaluate thunk
    debugger active -> install dynamic stepping for this call
        choose a callable without firing the debugger
        when actually called, protect its live arguments
        create a SIMPLE-CONDITION and offer CONTINUE
        let the debugger inspect the suspended caller
        resume the original call and preserve any TRACE reports
    restore stepping policy on every exit
```

The suspension must use `Conditions.pause` and `Restarts.offer`. An opaque exception into the host would unwind the stack before the user could inspect it. Native specialization uses the same passive observer query to determine whether an operator call must remain visible. Never signal or execute user code from that query. Test reentrant debugger evaluation under collection, a traced callee, multiple values and an abrupt exit followed by another ordinary call.

### Classify divergences before changing a language rule

The [six-chapter replay](../sources/04-language.txt) after implementing STEP and binding the history variables visited 5,213 cases. All 1,145 symbol and 326 evaluation cases matched. All 1,423 control-flow and 805 object cases also matched. The five remaining differences are informative.

- `LOOP.1.40` through `LOOP.1.43` inspect the index in `FINALLY`. The archive expects `(5 4 0 1)`. Both CTK and the [independent SBCL probe](../sources/05-sbcl.txt) produce `(6 5 -1 0)`. The [arithmetic iteration rule](https://www.lispworks.com/documentation/HyperSpec/Body/06_abaa.htm) describes advancing the index to the termination point. Retain the implementation and record four differences. Undoing the last increment would change parallel driver groups and contradict existing tests.
- `MAKE-CONDITION.4` requests `(and simple-error type-error)`. The archive marks the test with both `:make-condition-with-compound-name` and `:ansi-spec-problem`. [MAKE-CONDITION](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_cnd.htm) accepts a condition type specifier. SBCL 2.2.9 rejects the compound type. The CTK constructor can already choose a declared class satisfying the entire request. The two specified parent names alone give no such class. Replacing the result by an unrelated built-in type would violate the observable membership requirement. In particular [SIMPLE-TYPE-ERROR](https://www.lispworks.com/documentation/HyperSpec/Body/e_smp_tp.htm) does not require `SIMPLE-ERROR` in its precedence list.
- `MAKE-ARRAY.28` revealed a genuine off-by-one error. The largest supported rank is `ARRAY-RANK-LIMIT - 1`. The dispatching macro, one list per axis and a terminal read require `1 + (limit - 1) + 1` simultaneously active reads. The previous budget had no room for the last element. The revised budget accepts a complete rank-255 literal and still rejects the next recursive depth. Run [the maximum-rank integration test](../../../../../../apps/common-lisp/test/array-integration.test.ts) together with [the hostile nesting tests](../../../../../../apps/common-lisp/test/reader.test.ts). The reference run uses its own exclusive limit, 129. Using the CTK limit for SBCL produced the wrong experiment.

## Relate observed values to their representations

Start with `(type-of 7)`. The machine tag tells the garbage collector and the dispatcher that the value is a fixnum. A program can ask an additional question. Does the reported type preserve the information that the number is an unsigned byte? A signed fixnum class alone cannot establish that fact. The original `TYPE-OF.1` checks membership and computable subtype relationships throughout its universe. The archived relaxed variant tests a weaker set of relationships. Keep the stronger observation. The [TYPE-OF contract](https://www.lispworks.com/documentation/HyperSpec/Body/f_tp_of.htm) explains the containment and recognition requirements.

```text
integer word ─── nominal classifier ─── class ─── applicable methods
            └── TYPE-OF
                  0 or 1           → BIT
                  positive fixnum  → (INTEGER 0 most-positive-fixnum)
                  positive bignum  → (INTEGER (most-positive-fixnum))
                  negative         → nominal integer subtype
```

The diagram uses constant names for their values. Parentheses around a lower endpoint exclude that endpoint. Returning an integer singleton for every negative number would allocate extra lists without establishing another built-in class relationship here. Look in `src/world/types.ts` for the specifier builder and `test/types.test.ts` for the tests with collection during allocation. Check both values returned by `SUBTYPEP`. The second value establishes whether the answer is known.

`src/world/nominal-types.ts` defines the superclass graph. In this implementation `CONDITION` and `METHOD` both lead to `STANDARD-OBJECT`. That graph determines method order and type relations. The representation of a method remains fixed even though a generic function can select a `STANDARD-OBJECT` method for it. Adding a special case in `TYPEP` would leave generic dispatch and class precedence inconsistent. Compare the descriptions of [STANDARD-OBJECT](https://www.lispworks.com/documentation/HyperSpec/Body/t_std_ob.htm), [STANDARD-METHOD](https://www.lispworks.com/documentation/HyperSpec/Body/t_std_me.htm) and the [metaclass rules](https://www.lispworks.com/documentation/HyperSpec/Body/04_caa.htm).

A hash code and a key identity also serve separate operations. The [SXHASH contract](https://www.lispworks.com/documentation/HyperSpec/Body/f_sxhash.htm) covers similarity across images. `src/world/hashing.ts` uses the same zero contribution for both signs, including components of complex numbers and nested lists. Two colliding zero keys can still occupy separate entries in an `EQL` table. Test the lookups and the count, since comparing only the hashes cannot show this.

An uncaught host exception ended a run in `CHARACTER.2`. The name supplied to `CHARACTER` contained several characters. The Lisp handler could not inspect the failing object. The corrected path uses the string designator view and its active length, then sends the original datum to `typeFault` on a length mismatch. The other character operations share array element checks. The substring and comparison operators use the existing sequence range function, whose only input requirement on the view is its length. This avoids another copy of integer and index checks. See `src/world/strings.ts`, `src/world/sequences.ts` and `test/world-strings.test.ts`.

`sources/06-types-escape.txt` preserves eight mismatches and the interruption. `sources/06-types.tsv` records all 3,446 names in the new six-chapter run with zero mismatches. The run used an x64 VM and a fresh registry. It covers hash tables, packages, structures, types and classes, strings and characters. The targeted tests ran separately with checks off and on. These receipts make no assertion about the native backend or the state inherited by a chapter in a complete run.

### Distinguish number generation from field rendering

The archived `FORMAT.E` tests generate inputs by sampling exponents from a logarithmic interval. An error while computing the number can look like a formatting failure in the harness. Evaluate each producer before counting field mismatches. The [EXP and EXPT definitions](https://www.lispworks.com/documentation/HyperSpec/Body/f_exp_e.htm) and the [underflow condition](https://www.lispworks.com/documentation/HyperSpec/Body/e_floa_3.htm) provide the language context. The trapping policy here is an implementation choice.

```lisp
(let* ((small least-positive-single-float)
       (candidate (exp (+ 1/4 (log small)))))
  (values (float-precision candidate)
          (= small candidate)
          (= candidate (float (rationalize candidate) candidate))))
```

The reference and the corrected implementation produce a positive result with one significant bit. The mathematical factor exp(1/4) is strictly between 1 and 1.5. Rounding to nearest at the bottom of the format still gives one unit. The old tiny-result check for a function such as sine asked whether the **input** was zero. That test is unsuitable for a real exponential, which has no finite zero. Check for a host result of zero, then use the existing explicit conversion policy in `src/world/real.ts` for narrowing. The same rule applies to approximate real `EXPT` after handling zero, integer exponent and complex cases. Globally relaxing the arithmetic rule would also affect `SCALE-FLOAT` and rational arithmetic.

`scripts/87-fields.lisp` observes the logarithm, sum, exponential, print and rationalization in sequence. Compare `sources/87-before-log.txt` with `sources/08-exp.txt`. Five of the eight CTK samples originally failed in `EXP`. All eight now complete and round-trip. SBCL and CTK can print different decimal strings that recover the same value. `test/complex.test.ts` separately checks rounded zero at half the least subnormal and below, both formats, exact subnormal units and the lower side of the normal range. `sources/08-numbers.txt` records the 663 historical numeric comparisons.

### Treat the saved world and compiled file as distinct artifacts

A fresh session constructs primitive definitions and the nominal class graph. A saved image stores the resulting bindings and graph, including mutable state. Restore installs them without replaying user code or running library initializers. A compiled file, by contrast, installs definitions **into** the current world. Source digests alone cannot detect a changed primitive definition in TypeScript.

The clean installation experiment built a compiled file and an image on `8a0833b`. On `f6fc049` the compiled file produced 17 and all the expected runtime predicates held. The saved counter resumed at 22 and 23, yet the retrieved world lacked the `STEP` macro and REPL history bindings, and two nominal relationships had reverted. Both images advertised version 2. A counter alone would have produced a false release decision.

Use `CTK-IMAGE/3` for the world with those bindings, class and metaclass relationships. Keep the compiled-file revision when the encoded Core and literal contract are unchanged. Reject earlier images at the envelope in `src/world/image.ts`. The earlier runtime is necessary to export application state that only exists in an older image. Rebuild from sources on the current runtime. Replaying initialization on restore could duplicate effects, so the current reader has no such fallback.

```text
old Core file ─── decode + verify ─── initialize on fresh world ── observe bindings
old image     ─── read frame ──────── reject old revision
new image     ─── read frame ──────── reconstruct words and owners
                                       compare ordered built-in direct parents
                                       relink closure pools on receiving backend
                                       explicitly start entry
```

The parent check in `NominalTypes.restoreTypes` uses the newly bootstrapped graph, so adding a built-in edge does not require maintaining another list. Compare each ordered parent list by relocated symbol identity before replacing the map. Accept additional user-defined entries. Comparing the entire graph to a fresh one would reject legitimate user conditions and structures. Checking the frame alone would miss an incompatible graph in an envelope with the current revision. This check covers nominal edges. It cannot establish that a program stored in an image is trustworthy. The receiving host still needs a trusted producer and an explicit set of platform capabilities.

### Read graph identity and suppressed input

An unsigned decimal prefix has two distinct uses in the [sharpsign syntax](https://www.lispworks.com/documentation/HyperSpec/Body/02_dh.htm). A vector length can control allocation, whereas a [label](https://www.lispworks.com/documentation/HyperSpec/Body/02_dho.htm) names an object within the outermost read. The previous code converted both to JavaScript Number. Rejecting every large prefix prevented two adjacent graph identifiers from becoming indistinguishable, but also rejected valid identifiers that required no proportional allocation.

In `src/world/reader.ts` keep the parsed `bigint` through label lookup. The table grows with the number of labels. It never allocates space proportional to the highest number. An unresolved back reference receives a temporary cell. After the outer form is complete, `finishLabels` replaces these cells while tracking visited words to terminate on cycles. Preserve the existing checks on sizes, padding and nesting. The new test uses 2^53 and 2^53 + 1 because these are adjacent distinct integers with the same binary64 encoding. Decimal leading zeros still denote one label. The analysis applies to the reader's standard operations. The TypeScript readtable callback still takes a host number and the Lisp dispatch function takes an exact integer.

`*READ-SUPPRESS*` affects how much input is consumed. CTK follows the observed SBCL treatment of an undefined dispatch prefix while skipping input. Resume the normal token reader so it consumes any following escaped text. A prefix alone, such as `#g`, does not manufacture a result at end of file. Retain errors on the structural cases including `#<`, `#)` and sharpsign followed by a space. The [suppression rules](https://www.lispworks.com/documentation/HyperSpec/Body/v_rd_sup.htm) distinguish those cases from suppressed interpretation. Outside suppression the same unknown dispatch remains an error. See `sources/09-sbcl.txt` and `test/reader-stream.test.ts`.

The first dedicated reader group recorded 957 matches in 959 calls. `sources/09-reader.tsv` has all 959 after the changes, including 674 reader cases, 75 system construction cases and 210 environment cases. The separate `misc` run matched 740 cases. `03-ledger.py --partial --save NAME` emits only files marked `incomplete` with the count and digest of the ordered prefix. A missing result cannot enter the full result matrix as an omission or a pass.

### Allocate a sequence from a type constraint

The archived `MAP.48` requests `(or (vector t 10) (vector t 5))` on five input elements. `MAP.ERROR.11` asks for six elements using the same two lengths in the opposite order. `SUBTYPEP` already understands both unions. The result constructor looked only at a single array specifier, so one call signaled on a feasible size and the other reported the type specifier itself as a non-sequence even though it was a list.

For these operations support the existing list, cons, null and rank-one array types and their aliases, plus unions and intersections for which the normalized type determines a list or a simple vector representation at the requested length. Use the array storage types already present in the world. The [MAP requirements](https://www.lispworks.com/documentation/HyperSpec/Body/f_map.htm), [MAKE-SEQUENCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_seq.htm), [CONCATENATE](https://www.lispworks.com/documentation/HyperSpec/Body/f_concat.htm) and [COERCE](https://www.lispworks.com/documentation/HyperSpec/Body/f_coerce.htm) require a recognizable list or vector subtype and a determinable array element type. A wildcard element defaults to T. A string normally uses CHARACTER storage. Report a type error when no supported representation can satisfy the request.

```text
resolve requested type once inside the heap's root scope
if the type is a list subtype
    build one list, then check element restrictions against that same type
if it is a vector subtype
    select a compatible storage at the exact requested length
    allocate one vector and fill it in evaluation order
otherwise report an unsupported sequence result type
```

Trying each branch by running the mapping function is unsound. The function can change a global, signal or collect. A separate parser for compound type syntax would duplicate the compiler's type algebra. Use the existing normalized type, containment and subtype proof in `src/world/types.ts` and `src/world/type-proof.ts`. Keep its borrowed words rooted during callbacks. Keep the choice of how to build a result in `src/world/sequences.ts`. Preserve the direct array path for concrete requests. Check both orders of the alternatives, fixed dimensions, upgraded element types, GC during a call, and application counts. Leave general constraint solving for arbitrary Lisp predicates to later work. Calling a predicate to infer an array representation from speculative data would introduce extra effects.

In commit-level verification `Types.withType` supplies a normalized node and a membership operation scoped to its heap roots. `resultKind` uses the direct array case or proves coverage of a candidate with `subset`. For a compound vector constraint the candidates are exactly the storage representations defined in `arrays.ts`, each with the requested length and simple storage. The mapper runs only after selection. The two new tests failed on the previous constructor. `sources/10-sequences.tsv` records the rerun through all 3,287 original sequence cases. Every case matched. This is a VM observation. The targeted type and sequence group passed 51 per checking mode.

### Construct conditions from positive nominal constraints

The archived `MAKE-CONDITION.4` asks for `(and simple-error type-error)`. The original name is marked as a specification question. SBCL rejects that request in the independent comparison. The [constructor](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_cnd.htm) accepts a type specifier for a subtype of condition. CTK can support a useful class of compound requests without changing any relationship between the standard classes. In particular, making [SIMPLE-TYPE-ERROR](https://www.lispworks.com/documentation/HyperSpec/Body/e_smp_tp.htm) a subtype of SIMPLE-ERROR would add an edge between two standard condition types. The [condition hierarchy rules](https://www.lispworks.com/documentation/HyperSpec/Body/e_cnd.htm) allow an implementation to introduce further common subtypes while reserving relationships between the specified ones.

Continue accepting class and symbol designators, aliases, existing witnesses in alternatives, and a constraint whose predicate inspects initialized slots. For a positive conjunction of nominal condition classes, flatten nested conjunctions, remove duplicates and discard a class when another parent already implies it. Preserve the first occurrence order among the remaining parents. If a named term satisfies the whole request, use it. Otherwise choose a private subclass with precisely those parents and no declarations of its own. Use the regular precedence algorithm, inherited fields, initforms and generic dispatch. A conflicting local precedence order is checked by the existing graph builder.

```text
normalize once inside the rooted type scope
look for a named term proved to satisfy the constraint
if a predicate needs a record, postpone it until after initialization
if a positive intersection still needs a common subclass
    use the same private identity for the same ordered parents
    define it in the existing nominal graph on first use
initialize exactly one condition using the ordinary creation path
evaluate a remaining predicate on that record
```

The simplest alternative of choosing an arbitrary user-defined descendant can introduce unrelated initializers or default arguments. The implementation instead uses a private uninterned name and the existing nominal graph. The graph and the class records already persist in the image. A separate unbounded object cache would duplicate that owner. Like explicit condition definitions, distinct synthesized class identities live in the current world. The test needs to distinguish reuse of one shape from allocating a class for every call. Leave arbitrary Boolean constraint solving and searching for values satisfying Lisp predicates to later work.

## Read the current evidence correctly

The [upstream ANSI tests](https://github.com/sbcl/ansi-test) are a source of executable examples. Registration identifies named tests and their expected values. The local harness supplies any helper definitions needed to execute an expression. A differential run executes a chosen input under another implementation, such as SBCL, and compares the observations. A semantic obligation can require many such cases, and a single case can exercise many obligations.

| Historical source under `ttmp/2026/12/` | What it actually records |
|---|---|
| `13/CTK-CL-006*/sources/summary.json` and `inventory.tsv` | 21,829 names at `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`. Registration states include 21,823 pending, four disabled and two omitted by the upstream driver. |
| `14/CTK-CL-011*/sources/vm-fixed-set.tsv` | A reviewed selection of 800 original expressions. The first run matched 766. |
| `15/CTK-CL-012*/sources/vm-fixed-set.tsv` and `oracle-summary.txt` | The same 800 names matched. The summary groups contain 408 verified, 27 verified with helper, 357 additional and eight additional with helper. |
| `15/CTK-CL-012*/sources/cl012-first-oracle.txt` | Local x64 Gate tree `556504ede2f1f5dd`. Its one successful wrapper process ran the reviewed differential set. |

I compared the two saved ledgers by name while preparing this guide. All 766 prior matches remained matches. Ten cases previously blocked by a missing function and 24 compiler refusals became matches. The additional 21,029 registry names are outside that comparison. The subtraction is a coverage boundary, not a failure count. `apps/common-lisp/test/ANSI.md` also describes 24 translated calling-convention fixtures. They test the independent representation of the same behavior and must never increase the original-source count.

The historical selection demonstrates a risk in simple count checks. Suppose one new identity begins to work but `SETF-AREF.4` fails again. The count could remain unchanged. Compare identity sets and retain the specific reason as well as totals. The current `CTK-CL-011*/scripts/04-differential.mjs` checks approved membership and now requires every selected expression to match. The permanent release runner needs to generalize that check to more cohorts and configurations.

## Establish the language obligations

Use the [HyperSpec's conformance section](https://www.lispworks.com/documentation/HyperSpec/Body/01_ea.htm) as a navigation aid for a clause-by-clause review. The [required language features](https://www.lispworks.com/documentation/HyperSpec/Body/01_eaa.htm) include deprecated features. The implementation must describe [implementation-defined choices](https://www.lispworks.com/documentation/HyperSpec/Body/01_eab.htm) and separately identify [extensions](https://www.lispworks.com/documentation/HyperSpec/Body/01_eac.htm). Agreement with one SBCL version cannot settle the behavior of every implementation.

Build a checked requirements catalog in the application using stable clause identifiers. Include reader syntax, special operators, functions, macros, dynamic variables, types, conditions, generic functions, file phases and interaction rules. The symbol inventory in `apps/common-lisp/src/world/names.ts` helps locate omissions. Exporting a symbol proves name availability only. Add requirements that have no unique symbol, such as lexical shadowing or a cleanup superseding a pending transfer.

For each entry record the applicable profiles, normative reference, allowed observations, implementation choice where relevant, supporting cases and remaining defect links. Track the distinctions in the [glossary](https://www.lispworks.com/documentation/HyperSpec/Body/26_glo_i.htm).

- For a specified result compare the ordered values, effects and relevant identities or conditions. A mismatch needs investigation even if the current reference implementation agrees with the candidate.
- For an implementation-defined choice compare behavior with this release's documentation. Probe the reference's different documented choice independently.
- For deliberately unspecified behavior check the permitted properties only. Exclude undefined programs from conformance claims with a reason and keep any robustness test separately.
- For extensions such as image restoration compare the explicit product contract. Do not count extension tests as language clauses.

For SETF of an array element, relate the generalized place requirement to the [subform evaluation rules](https://www.lispworks.com/documentation/HyperSpec/Body/05_aaa.htm) and the array access requirement. Add an authored companion that makes duplicate evaluation observable.

```lisp
(let ((v (vector 3 5)) (n -1))
  (values (incf (aref v (incf n)) 7) n (aref v 0)))
```

The VM groups a computation’s returned values into an ordered packet. A successful execution returns the packet `[10, 0, 10]`. Record this under a new local test identity. Never substitute it for the upstream source. Also test an index with a wrong type and an index outside the array's dimensions, checking the conditions the standard and documented safety policy require.

## Build the qualification runner

A test description identifies what must run. An observation identifies what did run. Keep the expected manifest independent of the process that produces results. Otherwise a failing process that stops halfway could appear to have passed its own shortened list.

```text
pinned registry + reviewed sources     language catalog + platform policy
                 |                                  |
                 +-------- expected manifest -------+
                                   |
                Gate schedules each profile and shard
                                   |
            VM / native / file / system / endurance runs
                                   |
               observations + raw logs + tool identities
                                   |
                 join by requirement, case and profile
                                   |
           uncovered obligations, regressions, decision
```

A shard is a separately scheduled subset of cases. Preserve dependencies between cases when they intentionally share a package or change the language environment. A fresh Session per isolated expression is appropriate for the current reviewed selection. It would hide cross-form behavior in an application or an ordered upstream suite. Run both the complete reviewed upstream harness and focused isolated replays. Reuse the original test definitions, helper bodies, package declarations and reader settings. Keep registration and test execution separate so a source form need not be evaluated merely to count it.

Inspect these files before implementing the runner.

1. `ttmp/2026/12/13/CTK-CL-004*/scripts/02-register.lisp` registers pinned forms with SBCL. The CTK-CL-006 inventory records origins including generated and unlocated definitions. Recover names through the original upstream generator where applicable. Retain unresolved origins in the denominator.
2. `ttmp/2026/12/13/CTK-COVERAGE-001*/gate/74-inventory.ts` defines the archive pin and Gate fetch job. Verify the archive digest and source revision before registration. Pin the host reference version and its startup options.
3. `ttmp/2026/12/14/CTK-CL-011*/scripts/04-differential.mjs` selects reviewed inputs and encodes observations. Its current packet encoder rejects circular pairs. Replace that limitation with a graph representation when the selected tests require it.
4. `tools/gate/records.ts` defines `ctk-records/2` and `ItemRecord`. Gate consumes completed item lines and computes counts in `tools/gate/verdict.ts`. Reuse the reporter contract and add a separate durable observation stream for Lisp-specific detail. Gate's outcome vocabulary already includes `not-run`, `skip`, `timeout` and `error`.
5. `.gate.d/10-suites-packages.ts` and `.gate.d/90-events.ts` govern suite registration and selection. Move durable qualification runners into the application and permanent configuration once proven. The release must not depend on a private worktree link.

### Store observations that can distinguish outcomes

The proposed internal record below supplements a Gate item. The runner should expose a typed data schema for saved evidence. Its author-facing planner can use the existing toolkit collections and stage inspection.

```ts
type Observation = {
  candidate: Digest
  profile: ProfileId
  caseId: CaseId
  sourceDigest: Digest
  requirements: RequirementId[]
  mode: ExecutionMode
  harness: HarnessIdentity
  outcome: GateOutcome
  evidence: ArtifactRef[]
  actual: ObservedBehavior
  nativeEntries: FunctionIdentity[]
}
```

The case ID includes registry revision, chapter and name or the namespace of a local fixture. Record the helper revision independently. A changed upstream expression with the same name needs an explicit review. Stable comparison within one revision uses the source digest as well. A reference observation records its own executable and host identity. A native profile must prove the named functions were compiled and entered. Bytecode fallback is a valid product behavior where declared, but a VM-only execution cannot qualify a native compilation requirement.

Encode an observation as an ordered result packet plus a graph of objects and ordered effects. Zero values differ from one NIL. Store characters by scalar value, numbers by exact representation where required and floats with their declared format. Define numeric tolerances from the operation's target precision or the reference's documented error bound. Publish the reasoning for each approximate comparison. Preserve aliases and cycles with per-observation node IDs. Normalize implementation-specific handles without erasing identity comparisons the test is meant to exercise.

Record conditions by class, pertinent slots, dynamic handler order, restart selection and the final values or termination. An unrelated host exception cannot satisfy SIGNALS-ERROR. Check type-error datum and expected type where required. File tests must distinguish compile-time effects, load-time effects and execution. Compare application-level outputs as well as intermediate checksums. Store the smallest reproducible input and first divergent observation for each disagreement.

```text
for expected in manifest:
    observed = finalizedResults.lookup(expected.identity)
    if no completed observation:
        report missing execution with job identity
    else:
        check source, harness, candidate and profile
        compare according to requirement and expected behavior
        record regression if a previously proven identity is lost

for requirement in catalog:
    join all applicable profiles, tests and documentation
    record proof or the particular missing obligation

publish disjoint per-case outcomes and separate requirement coverage
```

The following example shows how a reviewer should project the historical record onto a proposed matrix. It is not a new candidate verdict.

| Case | Profile | Evidence at CL-012 | Remaining proof |
|---|---|---|---|
| SETF-AREF.4 | x64 VM in a fresh Session | Matched in the reviewed x64 replay | Rerun the candidate and check the source digest |
| SETF-AREF.4 | AArch64 native | No proof from that replay | Run the same identity with native entry and result evidence |
| Local index-effect fixture | Both hosts, VM and native | Proposed above | Verify the ordered packet independently on every profile |

A case may support several clauses. Count its outcome once within a cohort and profile. A clause can have multiple required cases. Do not sum clause counts to obtain a total number of executed programs. Preserve failed attempts alongside reruns and distinguish infrastructure incidents from corrected compiler defects. Carry forward exclusions with owner, justification and a condition for reconsidering them.

## Qualify sustained execution

A compiler that runs a program once may still retain every previous version of its code. Exercise a persistent session with a controlled sequence of retained and released objects. `world/machine.ts` owns compiled metadata keyed by pool handles. `world/heap.ts` owns the traced heap. `Session.describe()` exposes machine and heap summaries. A process can leak native mappings or descriptors even if the Lisp heap looks stable.

| Workload | Intervention | Required observation |
|---|---|---|
| Interactive redefinition | Hold a closure, replace its function, collect, release the old closure and collect again | Both definitions behave correctly during overlap. The retired pool and native resource become reclaimable afterward. |
| Conditions and debugger | Signal inside nested handlers and protected code, inspect lexical state, invoke a restart and later abort a separate request | The selected restart sees live bindings. Cleanup runs once. The next request succeeds. |
| Resource pressure | Exercise configured heap limits, allocation during cleanup, interrupted file reads and a foreign callback that exits early | Observe the documented condition or termination and verify the documented recovery path. Preserve resource counts and the first failure. |
| Systems and upgrades | Build pinned real systems, edit a macro provider, reload a client and restore a saved image | Compare cold, warm, edited and restored histories with the project's expected outputs. |
| Native boundary | Force collection at every supported suspension site and invalidate a guard after a visible store | Match the VM history with no repeated mutation. Prove native entry and resume. |

Define the endurance interval from a stated service objective or a measured deployment history. Use the longest supported session and its observed definition churn, maximum live set and callback nesting to derive exposure. If no history exists, gather baseline traces under Gate and publish exactly how long and how much work was exercised. Do not extrapolate a short run into a long-term reliability promise.

At known quiescent points force a full collection, prune dead programs and record live object and pool ownership, open files, mappings, subprocesses, resident bytes and cumulative operations. Alternate fixed-live-set periods with explicit growth and release. Compare the repeated periods after initialization. Check exact invariants such as zero outstanding references to a released resource. Investigate retained memory by owner and separate allocator reservation from reachable data. Preserve the raw time series and a replayable event seed. A memory slope by itself cannot identify the leaking component.

## Build, install, upgrade and recover

Create two clean builds of the same candidate with pinned dependency archives, documented tools and deliberately different checkout roots. Record source, build instructions, generated-file provenance and resulting artifact digests. Determine which distributions promise [bit-for-bit reproducibility](https://reproducible-builds.org/docs/definition/). Compare their bytes for that specific same-build claim and investigate nondeterminism. Compiler correctness across revisions, languages or targets depends on observable behavior. Never require identical machine instructions from different optimizing plans.

Test an installed distribution outside the source checkout with its documented launcher and dependencies. Use the previous supported release and the candidate as producers and consumers. Run the matrix separately for portable compiled files, machine-specific caches and saved images. An intentionally incompatible schema should produce the documented incompatibility diagnostic, followed by a rebuild from trusted source when supported. If there is no prior release, generate a versioned fixture and describe it as a simulated migration. Document rollback using the previous application artifact and its own compatible state. Do not promise backwards compatibility that CL-017 never implemented.

Require a reviewed trust model for every entry point. Load trusted system definitions only, identify allowed foreign libraries and separate executable code from externally supplied data. Use disposable execution environments with explicit resource and file access policies for reviewed tests that need destructive operations. Keep the registry and original dispositions visible for tests that cannot safely run under the available isolation. Do not turn unreviewed source into an automatically executed workload.

## Candidate profiles and execution evidence

Use a Linux process for each host and report its actual Node version. The application is `@go-go-golems/ctk-common-lisp`, a private workspace. The documented module condition is `ctk-source`. The default Session runs verified bytecode. In the native profile `native(nativeWindow)` lowers selected program bodies through Mid and machine code. A generated program can request a service from the host runtime. Native entry counts prove that a native call took place. They cannot prove that all instructions executed without a runtime call.

The smaller alternative is to test only the default Session. That covers the shared reader and compiler but would miss the code retention bug diagnosed during CL-017. Exercise VM and native separately on uu (x64) and bling (arm64). Use the workspace checks-on and checks-off tests and the high-cost application and archive cohorts as separate observations. Count and name the actual profiles on which each cohort ran. A missing profile blocks a claim for it. SBCL is a separate reference program on uu. It does not validate a native backend by implication.

```ts
import { Session, native, printer, restore } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const active = new Session()
try {
  const show = printer(active.world)
  const values = active.evaluate('(values 17 nil)')
  console.log(values.map(word => show.print(word)))
  active.use(native(nativeWindow))
  active.evaluate('(defun next (n) (1+ n))')
  const before = active.describe().native.invocations
  const answer = active.evaluate('(next 41)')
  console.log(show.print(answer[0]), active.describe().native.invocations - before)

  const data = active.image().entry('COMMON-LISP-USER', 'NEXT').save()
  const resumed = restore(data)
  try {
    const [word] = resumed.start(resumed.world.heap.integer(41n))
    console.log(printer(resumed.world).print(word))
  } finally {
    resumed.close()
  }
} finally {
  active.close()
}
```

This is a minimal exercise of the public interfaces. Repeat it in a clean installation before using it as a documented example. `Session.describe()` is passive inspection. To extend the exercise install the real `systems(session.readEval(), files)` manager from `@go-go-golems/ctk-common-lisp/systems` with a local registry and output location. Set the same filesystem and configure the services inside the `restore` callback. Use `resume()` on that manager. Calling `boot()` instead can repeat initialization effects and defeat the point of the image test.

### An authored requirement with observable evaluation order

The first companion to `SETF-AREF.4` above uses one side effect, the increment of `n`. A repeated index computation would change both the array and the final value of `n`. Use this packet and one original name as separate records connected to [the generalized place rules](https://www.lispworks.com/documentation/HyperSpec/Body/05_aaa.htm). Add similarly specific probes for lexical captures, a released closure, multiple-value return during unwind, a class redefinition during an effective method and the readtable visible on returning from a load. A check that the last form returned 42 exercises none of these orderings on its own.

The primary release table should relate the archived chapter to a normative topic, a code owner, the set of recorded identities, implementation-defined choices and an explicit coverage limitation. Include the requirements cross-cutting chapter boundaries, such as dynamic context, restart selection and load-time identity. A complete table of symbol names cannot establish these obligations. Link the [implementation documentation rule](https://www.lispworks.com/documentation/HyperSpec/Body/01_eab.htm) and [conformance requirements](https://www.lispworks.com/documentation/HyperSpec/Body/01_ea.htm) to the release decision. Keep unsupported or incompletely reviewed material visible, including historical tests that were not run again.

### Cross-check a requirement at a subsystem boundary

The second unit of evidence is an authored, named observation. Use the private memory filesystem and a fresh Session per engine. Set the backend before evaluating the first definition. Keep the application tests independent of the archived RT names. For each observation capture its ordered values, any side effect needed to distinguish incorrect behavior, the engine, the host and the native invocation delta. Repeat under both toolkit checking settings and on both hosts. The machine also exposes lifetime observations that would be meaningless on a different implementation.

| Local observation | Observable requirement | Source of the requirement |
|---|---|---|
| `place-once` | Count an index increment and preserve the value stored by `INCF`. | [Subforms of places](https://www.lispworks.com/documentation/HyperSpec/Body/05_aaa.htm), [INCF](https://www.lispworks.com/documentation/HyperSpec/Body/m_incf_.htm) |
| `index-policy` | Inspect the datum of a wrong-type and a past-the-end index through a handler. | CTK safety policy in `world/bounds.ts`. The successful [AREF](https://www.lispworks.com/documentation/HyperSpec/Body/f_aref.htm) case is separate. |
| `held-closure` | Invoke a captured mutable binding after collection. Then remove its owner and observe reclamation. | [FUNCTION](https://www.lispworks.com/documentation/HyperSpec/Body/s_fn.htm) and the CTK heap contract. |
| `values-after-cleanup` | Transfer more than one value through a cleanup. Check both the current dynamic binding in the cleanup and its removal after exit. | [UNWIND-PROTECT](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm) |
| `live-redefinition` | Change the class layout during an effective method, then use its existing object in the next method. Inspect both preserved state and a new field. | [Class redefinition](https://www.lispworks.com/documentation/HyperSpec/Body/04_cc.htm), [CALL-NEXT-METHOD](https://www.lispworks.com/documentation/HyperSpec/Body/f_call_n.htm) |
| `load-extent` | Observe changed package and readtable bindings inside a loaded file. Check binding identity after the load. | [LOAD](https://www.lispworks.com/documentation/HyperSpec/Body/f_load.htm) |
| `init-once` | Call one function twice in a loaded file. Confirm that its object is shared and that initialization occurred exactly once. | [LOAD-TIME-VALUE](https://www.lispworks.com/documentation/HyperSpec/Body/s_ld_tim.htm) |
| `live-restart` | Invoke an applicable restart while both handlers and cleanups are still active. Inspect the resulting packet. | CTK recovery integration and the [condition system](https://www.lispworks.com/documentation/HyperSpec/Body/09_.htm) |

The simplest alternative is to search for familiar test names in the registry. The printed return value alone cannot establish that a dropped closure died, that a subform ran once, or that the right dynamic binding was visible. These cases are witnesses for the individual requirements above. They are neither a substitute for the larger register nor a claim about every form in the relevant chapter.

## An endurance experiment with known owners

The native loader bug illustrates why a pressure run needs several measurements. During the CL-017 rebuild a session compiled 43 Lisp sources, recompiled all 43 after a feature change, then loaded again without recompilation. After explicit collection both hosts still owned 1,709 programs, while the executable sizes differed. More memory could be retained by JavaScript objects than by the actual code mappings. A simple upper bound on RSS alone cannot diagnose which reference kept a previous compilation alive.

Use the real 43-source change count as one edit workload. Compare it to a single-name series matched to the observed 4,534 links in the earlier native experiment. The 4,097 calls in the Run package exercise a separate loader capacity boundary. Alternate retained and released definitions. Compare the same point in each cycle after initialization and collection. Choose a sustained repetition count from the recorded deployment or test exposures and include it in the final report. Do not define a promised server uptime from a measurement on the build hosts.

```text
install program generation A and hold a closure on A
replace the global binding with B
force Lisp collection and check that both A and B still execute
drop the last external owner of A
collect and verify the Lisp heap
measure live words, compiled programs, native resources and open streams
repeat with a fixed number of retained definitions
introduce and remove a deliberately growing set
compare the final fixed set with the initial fixed set
```

`world/heap.ts` owns the moving arena. `Heap.roots` registers an explicit producer of live words. `Heap.scope` protects temporaries while another allocation may collect. `World.retain` keeps an individual result past the next submit. Use `Heap.collect` and `Heap.verify` at quiescent points. `world/machine.ts` attaches each executable pool to its Lisp owner. Read program, live executable and stream counts with `Session.describe`. Use the Node process measurements in a separate column. The test watcher must not keep program bodies, worlds or handles in its log. Store primitive counters and printed packets only.

### Fault sites and their observations

| Site and input | How to exercise it | What to inspect |
|---|---|---|
| Debugger before unwind | Adapt `test/recovery.test.ts`. Stop in an inner lexical scope, enumerate frames, evaluate the dynamic binding, collect, then invoke a selected restart. | Verify the inner binding before transfer, ordered result after transfer and the count of cleanup writes. Abort a separate request, then evaluate a new form. |
| Heap word budget | Record the initialized live size and allocation demand of the fixture. Use `new World(new Heap({maxWords, verify: true}))` with a budget that fits the fixture and a deliberate request larger than the remaining capacity. | Record the refusal at reservation in `world/heap.ts` and what the harness observed on a subsequent ordinary request. Distinguish a host limit from a signaled Lisp storage condition. |
| File operations | Use the existing `FileSystem` interface. Cause a read interruption in a nested load and track opens and closes. | Observe the Lisp condition, loader bindings and count of still-open handles after leaving the dynamic extent. |
| Foreign and native control | Use the CL-017 scoped SQLite callback and the CL-016 observer interruption case, including collection with a pending cleanup. | Check program values, count the visible mutation, close handles and exercise the next request. |
| Image and compiled-file input | Supply the previous discriminator and a truncated copy to the bounded existing decoder. Retain a good specimen and source. | Note which decoder detects the mismatch and its message. Reload the good input in a fresh world and rebuild from source. |

A mock restart handler would test only the callback. Use `Session.debug`, `DebugStop.frames().describe()`, `stop.restarts().describe()`, `stop.evaluate(...)` and `stop.restarts().get(id).invoke(...)`. The debugger is synchronous. It observes a live dynamic context. A test that waits until after an exception reaches the JavaScript caller misses local state, the applicable restarts and the effect of [invoking an abort restart](https://www.lispworks.com/documentation/HyperSpec/Body/f_abortc.htm).

## Install and reopen the exact artifact

The release subject is a source workspace with the private Lisp package, its runtime dependencies, the native backend and supporting C sources. There is no previously published Lisp npm package. An npm registry smoke test would exercise a different distribution. Build two clean staging directories from the same declared inputs using the repository layout. Ensure the consumer runs from a separate directory and resolve its modules within each stage. Verify that the generated embedded library matches its Lisp sources. Record the input labels, platform, compiler toolchain, content digests and the answers across processes. Do not compare emitted assembly between targets.

| Boundary | Current format and owner | Proof needed |
|---|---|---|
| Lisp compiled files | `CTK-FASL/1` framing plus `ctk-cl-core/2` in `world/unit-wire.ts` | Relocate Core and its indexed literals in another session. Test the octet specialization, array displacement, cyclic sharing and load-time actions. |
| Session snapshots | `CTK-IMAGE/2` in `world/image.ts` | Save after the entry function has changed state. Restore with freshly installed runtime services and call the entry. Compare the next state and initialization count. |
| ASDF products | System manager, `system-facts.ts` and its artifact location | Cold, warm, repeated and same-stamp provider edits must give the expected rebuild action sequence. Verify a missing or inconsistent artifact by rebuilding. |
| Native mappings and FFI resources | `@go-go-golems/ctk-run/window` and the process-local foreign provider | Generate code for the current host and reattach explicit external services. Never transport a mapping address, descriptor or callback from the writer. |

The simplest version policy is to build from trusted source after any incompatible change. Use that policy. The old octet-free image and wire sample can supply historical discriminators. If a real earlier specimen is unavailable, keep a deliberately modified specimen labelled as a simulation. The workflow has no compatibility adapter. Rollback requires the earlier application, its dependencies, and its matching source or saved state in a separate location. A successful import into the same process cannot prove portability, so test both directions between hosts using the CL-017 transport procedure.

### Where the evidence belongs

Use `scripts/` for the pinned runner, mode selection, summaries and any prototype. Use `gate/` for the numbered suites with declared source paths and fetch requirements. Keep `sources/` for machine-readable observations, host logs, original failed attempts, the candidate identity manifest and the decision inputs. Store the final conclusion under this ticket and link the product documentation. A stable small fixture belongs in the application tests, where a normal workspace change selects it. The external corpus belongs in an explicitly pinned workload. A test that needs an external source cannot silently depend on the developer's home directory or the machine that first ran it.

A simple ledger union can answer which names have been seen. For qualification keep an additional table keyed by candidate, profile, cohort and name. Join it to the expected identities from outside the worker, detect gaps and duplicates, and keep the reference status adjacent to the CTK result. Require exact identity preservation for each successful regression set and a fresh Gate verdict for the proposed revision. Running speed is reported independently. If a design alternative cannot finish within the available test budget, publish the completed counts and the point of failure. A missing row cannot stand for successful evaluation.

## Gate procedure and release decision

1. Freeze a candidate and an expected manifest. Start with `npm run -s gate -- plan test --base <branch-base>`. Read Gate's user guide chapters 1 and 8 and its feature-test playbook. Keep temporary suites, inspection scripts and run artifacts under this ticket's `gate/`, `scripts/` and `sources/`. Promote the permanent suites and remove temporary links before a release verdict.
2. Submit the test event, then a reached-suites checkpoint on both hosts. Verify checks-off and checks-on, type checking, relevant language and backend suites, registry identities, fresh installations and application checksums. Keep an x64-only SBCL oracle distinct from both hosts' candidate execution. Do not silently infer AArch64 results from x64.
3. Have the coordinator obtain the repository's final verdict on the exact candidate. A shared compiler change needs the full PR event. Apply the documented narrowed checkpoint rule only for changes outside shared compiler code. Record request IDs, configuration digest, input tree, tool versions, required items, retries and unresolved or missing outcomes.
4. Register workloads with the timing family and submit `tools/bench/uu.sh LABEL …` for isolated measurements on uu. Separate startup, compilation, linking, steady calls, collection pauses and restoration. Retain distributions, system state and equivalent results. Report speed and size separately from correctness and explain regressions.
5. Publish a support matrix with one row per profile and links to the detailed records. Include a separate language choices and extensions document, a known-issues list, install and rollback instructions, an endurance report and an explicit decision for each intended claim.

A required failure, an unexecuted required profile, an unreviewed discrepancy or an unverified recovery guarantee prevents acceptance of the corresponding claim. An unsupported optional extension may be excluded only with a visible scope change and matching documentation. Missing required language behavior blocks an ANSI claim regardless of how many other cases pass. The release report must name the responsible reviewer and preserve enough evidence to reproduce each decision. Qualification itself does not authorize publication.

## Later

- New operating systems or architecture combinations require their own toolchain, application and recovery evidence.
- Concurrent evaluation needs an independent synchronization and reliability qualification once implemented.
- Hosted execution of arbitrary third-party code requires an isolation project outside this trusted runtime.
