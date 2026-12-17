# Common Lisp on CTK

[Install the private source workspace offline](docs/install.md) for a separate runtime with its own dependency lock and native tools.

New sessions use verified bytecode. For a compiled application, start with
[choosing an execution policy](#choosing-an-execution-policy). The
[performance roadmap](../../ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/index.md)
links the benchmarks, implementation guides and deployment decisions.

## Interactive bytecode

From the repository root, start a persistent session or send it the [counter example](examples/counter.lisp).

```sh
npm run -s repl -w apps/common-lisp
npm run -s repl -w apps/common-lisp < apps/common-lisp/examples/counter.lisp
```

The first closure increments its captured variable to 11. Redefining MAKE-COUNTER changes
the behavior of newly created functions. The saved closure still increments, so the last
form returns **16** and **5** on separate lines. The REPL accepts multiple forms and
multiline input. It keeps input and result history in `+`, `*`, `/` and their repeated
forms. End the input stream to exit.

In a Node ES module with `--conditions=ctk-source`, evaluate strings or inspect an individual form.

```ts
import { Session, bytecodeCompiler, printer, reader } from '@go-go-golems/ctk-common-lisp';

const session = new Session();
const input = reader(session.world, '(defun twice (n) (+ n n))');
try {
  const form = input.read()!;
  const graph = bytecodeCompiler(session.world, form);
  console.log(graph.stages().describe());
  console.log(graph.get('bytecode').functions[1].instructions);
  session.evaluate(form);
} finally {
  input.close();
}
const result = session.evaluate('(values (twice 21) (twice 1/3))');
const output = printer(session.world);
console.log(result.map(word => output.print(word))); // ['42', '2/3']
console.log(session.describe());
session.close();
```

A graph describes one live form and its current declarations. Inspection does not install
definitions. Keep the reader open while using occurrences or compiler artifacts that refer
to heap literals. A session holds its result until the next evaluation, compilation or load. Use
`session.world.retain(word)` for values needed longer. Run trusted code only.

[Declaration processing](src/world/environment.ts) uses the live type and declaration
namespaces. Use `(declaim (declaration audit))` before `(declare (audit))` to mark
a custom declaration. The compiler signals a mufflable `STYLE-WARNING` for an
unrecognized extension name. A separate, detached resolver has no dynamic
condition handlers. See [compiler interface tests](test/compiler-interface.test.ts)
for the return values reported by `COMPILE`.

`COMPILE` and `COMPILE-FILE` report two flags after the function, name or
output pathname. A warning or error reaching the current compiler sets
`warnings-p`. An ordinary warning or error also sets `failure-p`. A
`STYLE-WARNING` alone leaves `failure-p` false. Each nested compilation
tracks its own pair. A macro can handle an error or muffle a warning locally
without flagging its successful expansion. Once a warning reaches the
compiler, a caller can still muffle the display. CTK keeps the flags set in
that case, unlike the SBCL run documented in the
[diagnostic guide](../../ttmp/2026/12/16/CTK-CL-021--common-lisp-compiler-diagnostics-and-phase-effects/design-doc/01-compile-time-diagnostics-recovery-and-phase-effects-in-a-real-asdf-system.md).

A malformed expansion such as `(if t)` or an invalid `SPECIAL` variable
name signals `PROGRAM-ERROR` to a Lisp caller at the corresponding resolver
or declaration check. `HANDLER-CASE` around the compiler can recover, then
compile corrected source in the same session. Host callback exceptions stay
on their existing JavaScript error path.

`session.world.describe()` counts packages, symbol records and symbols without a home
package. This last count includes imported symbols whose original home no longer
contains them. Use `session.describe()` for code and arena counters.

- [Reader](src/world/reader.ts), [readtable](src/world/readtable.ts) and [printer](src/world/printer.ts) support package syntax, source ranges, host callbacks, sharing and cycles. Read-time evaluation defaults to disabled. Enable it with `session.readEval()` only for trusted source.
- [Resolution](src/world/resolve.ts) and [analysis](src/world/analyze.ts) handle lexical and special bindings, ordinary lambda lists, local functions, captures, values and nonlocal exits. [Bytecode](src/world/bytecode.ts) verifies operand and control flow. [Execution](src/world/machine.ts) uses explicit frames, including during cleanup.
- The [bootstrap procedures](src/world/primitives.ts) and [text operations](src/world/strings.ts) include predicates, lists, sequences, Unicode scalar indexing and ASCII case handling. The live machine supports [integer operations](src/world/integers.ts), [real arithmetic](src/world/real.ts) and [complex arithmetic](src/world/complex.ts). See [classes and generic functions](#classes-and-generic-functions) for CLOS. [System loading](#loading-systems-with-asdf) uses a pinned ASDF distribution and an explicit filesystem.
- At [the CL-018 candidate](../../ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/92-release-decision-candidate-matrix-and-reproducible-evidence.md), the complete ordered RT run matched **21,818 of 21,828 active cases** in each of the VM and native configurations on Linux x86-64 and AArch64. The same ten cases disagreed in all four runs. The [coverage notes](test/ANSI.md) explain the omitted cases, comparisons with SBCL and limits of this claim.
- The earlier [cumulative registry matrix](../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/51-coverage.tsv) records 15,270 distinct names with observations through CL-017. It counts a name once across revisions. Some programs have only an archived expectation or a documented SBCL disagreement. The [coverage notes](test/ANSI.md) describe the selection and remaining gaps.
- The [initial execution ledger](../../ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/sources/vm-fixed-set.tsv) records **800 of 800 selected expressions** matching SBCL, including 35 matches in the two specialized helper groups. The [roadmap](../../ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md) separates this evidence from full conformance.

## The standard library

A [manifest](lib/manifest.json) orders the Lisp sources. A private compiler session prepares each file once per process. Every public session links the compiled units into its own world before the first call. Changes to a function cell or a quoted object are local to that world. Use `session.describe().library` to see each module's dependencies, public names, source digest and unit counts. After editing the Lisp files run `npm run -s embed-library -w apps/common-lisp` from the repository root. [The source test](test/library.test.ts) checks that the embedded copy matches.

```lisp
(defstruct sample name (count 0 :type integer))
(defun busy (samples)
  (loop for s in samples
        when (plusp (sample-count s))
          collect (sample-name s)))
(busy (list (make-sample :name 'x)
            (make-sample :name 'y :count 3)))
; (Y)
```

- [List operations](lib/lists.lisp) and [tree traversal](lib/trees.lisp) are ordinary Lisp definitions. The latter use explicit traversal state for deep trees. [Place operations](src/world/places.ts) preserve multiple values and evaluate address forms once.
- [LOOP](src/world/loop.ts) parses clauses, plans iteration groups and emits ordinary control forms. The [plan](src/world/loop-plan.ts) distinguishes parallel stepping from sequential clauses. [Tests](test/loop.test.ts) exercise order and early exits.
- [Structures](src/world/structures.ts) support nominal records, typed list and vector representations, inclusion, constructors, accessors and copying. [Definition expansion](src/world/structure-macros.ts) installs ordinary function bindings. The reader accepts `#S` with a known constructor. A compiled record checks its layout at load time.
- [Compiler operations](src/world/compiler-symbols.ts) include `(compile nil '(lambda (n) (1+ n)))` and named definitions. `COMPILE` preserves live literals. `FUNCTION-LAMBDA-EXPRESSION` returns NIL for released source, a closure indicator and a debugging name when available. Use `DOCUMENTATION` on a function object to examine an old definition after rebinding the name.

## Classes and generic functions

Dispatch uses every required argument, including EQL specializers. The following definitions let an application choose a display scale for each measurement. A corrected reading adds its offset to the primary value without losing the unit returned by the next method.

```lisp
(defclass reading ()
  ((amount :initarg :amount :accessor amount)
   (unit :initform :ms :allocation :class :reader unit)))
(defclass corrected (reading)
  ((offset :initform 1 :accessor offset)))
(defgeneric measure (sample scale))
(defmethod measure ((sample reading) (scale number))
  (values (* (amount sample) scale) (unit sample)))
(defmethod measure ((sample corrected) (scale number))
  (multiple-value-bind (n u) (call-next-method)
    (values (+ n (offset sample)) u)))
(defmethod measure ((sample corrected) (scale (eql :raw)))
  (values (amount sample) :raw))
(defparameter *sample* (make-instance 'corrected :amount 8))
(measure *sample* 3)     ; 25 and :MS
(measure *sample* :raw)  ; 8 and :RAW
```

A class and its current name are distinct. Removing a FIND-CLASS binding leaves existing objects and methods attached to the original class. Redefining a still-named class updates its instances on access. The [layout tests](test/classes.test.ts) cover unbound and shared slots, multiple inheritance, lexical initforms, CHANGE-CLASS and the update hooks. The [generic call tests](test/generics.test.ts) cover qualifier ordering, escaped next functions, custom method combinations and replacement. Condition accessors, DOCUMENTATION, PRINT-OBJECT and DESCRIBE-OBJECT also participate in dispatch. Custom metaclasses and a full Metaobject Protocol are outside the current implementation.

The metaclass of `GENERIC-FUNCTION`, `STANDARD-GENERIC-FUNCTION`, `METHOD`, `STANDARD-METHOD` and `METHOD-COMBINATION` is `BUILT-IN-CLASS`. Their representations are private to the runtime. They are valid method specializers. `STREAM` has metaclass `STANDARD-CLASS` and contributes an empty layout to user-defined [Gray streams](#gray-streams).

Use `CLASS-OF` for dispatch and `TYPE-OF` for a type specifier. The latter can describe a narrower set of values. For example, `(type-of 1)` returns `BIT` and `(type-of 7)` returns a bounded integer specifier. Use `TYPEP` and `SUBTYPEP` to test the result. Conditions and methods are instances of `STANDARD-OBJECT` here, even when their representations have fixed layouts. See the [membership, dispatch and identity tests](test/types.test.ts).

A slot initializer or a `SATISFIES` check can run Lisp and change the receiver's layout. An assignment resolves its destination again after such a change. `SHARED-INITIALIZE` retains its original names and keyword associations, then looks up the current initializer, allocation and constraints for each chosen name. The [condition tests](test/condition-classes.test.ts) cover a separate case. A condition retains the names of its allocated fields, so a later inherited slot reorder cannot swap stored values. The condition and standard class protocols share [effective field construction](src/world/class-forms.ts).

[`MAKE-CONDITION`](src/world/condition-classes.ts) also accepts positive intersections of nominal condition types. For `(and simple-error type-error)` the result has both sets of fields. When no term already supplies the requested type, the world defines a private subclass with the distinct most specific parents in first occurrence order. Repeating a request with the same ordered parents reuses that class, including after image restore. A `SATISFIES` constraint inspects the initialized object. This supports multiple inheritance without changing any relationship between standard condition classes.

For a literal instance produced by a macro, supply a MAKE-LOAD-FORM method. This example saves the local slots while leaving class slots under control of the receiving world's definitions.

```lisp
(defmethod make-load-form ((obj reading) &optional environment)
  (make-load-form-saving-slots obj :environment environment))
```

The method must be available during compilation. Use EVAL-WHEN when the file itself establishes the compile-time definitions. A [compiled file](test/object-load.test.ts) gives each object a destination and orders creation and initialization programs by their dependencies. A cycle through initialization forms is permitted. Each reload constructs a fresh graph.

For profiling use `session.dispatch().describe()` or `session.describe().dispatch`. `session.dispatch().policy('direct')` searches every method on each call. `policy('last')` retains the most recent selection for each generic. The default `policy('two')` retains its two most recently used selections. A key includes required argument classes and matching EQL specializers. Method replacement, changes to a receiver's precedence list and edits to the method combination invalidate selections. Changing only a standard class's slots still runs its instance updates. An unchanged precedence list can keep an applicable method plan across that edit. Name rebinding and nominal ancestry changes conservatively clear all saved orders. Changing policy or calling `clear()` resets the counters and entries. The [selection tests](test/generic-cache.test.ts) exercise changes to method sets, class precedence, EQL matches and combination definitions. The counts include internal generic calls, such as MAKE-INSTANCES-OBSOLETE during redefinition.

The handle belongs to the session. Choosing a policy applies immediately to existing and future functions. Reading counters and resolving help leave the cache untouched.

```ts
const dispatch = session.dispatch()
dispatch.policy('last').doc(({ params }) => ({ summary: `Policy is ${params.mode}` }))
const evidence = { help: dispatch.help(), counts: dispatch.describe() }
```

## Evaluating numbers

In the live REPL, try the following expressions.

```lisp
(values (= 1/10 0.1d0) (+ 1/10 0.1d0) (/ #c(1 2) #c(1 -2)))
(round -7 2)
(integer-decode-float double-float-negative-epsilon)
```

The first packet contains `NIL`, `0.2d0` and `#C(-3/5 4/5)`. Equality compares the exact stored values. Addition converts the ratio to double before adding. The complex quotient retains exact components. The next two packets are `-4, 1` and `4503599627370497, -106, 1`. Handle the returned words before submitting another operation.

Each [arithmetic primitive](src/world/arithmetic.ts) checks its arguments and returns an ordered packet. On an arithmetic condition the operator and the original operands remain available to Lisp handlers. The [reader](src/world/reader.ts) rounds decimal input directly to the destination and checks `*READ-DEFAULT-FLOAT-FORMAT*` at each use. `Reader.bindings(lookup)` supplies the runtime lookup. The printer writes explicit `f` and `d` markers. SHORT and SINGLE use binary32. LONG and DOUBLE use binary64. The public floating domain is finite.

For real `EXP` and approximate real powers of nonzero bases, the runtime keeps representable subnormal answers and signals `FLOATING-POINT-UNDERFLOW` when the result rounds to zero. Arithmetic such as `SCALE-FLOAT` retains its separate inexact tiny-result checks. See the [exponential boundary tests](test/complex.test.ts).

The [numeric reference review](../../ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/reference/01-exact-numeric-observations-and-reviewed-ansi-matrix.md) records 663 selected matches, including 509 additions to the two earlier batches. Through the numeric work, the union reached 2,175 distinct matches. Some expressions use reviewed helper definitions. Supplemental generated tests and elementary function comparisons are separate. See the [implementation guide](../../ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/design-doc/01-computing-with-exact-real-and-complex-numbers-in-a-live-lisp-runtime.md) for limits on transcendental precision, underflow and exact argument range.

## Sharing array storage and transforming sequences

Try this in a live session. A displacement is measured in elements. This vector sees slots one through four of the adjustable owner and starts with two active elements.

```lisp
(let* ((base (make-array 6 :initial-contents '(10 20 30 40 50 60) :adjustable t))
       (v (make-array 4 :displaced-to base :displaced-index-offset 1 :fill-pointer 2)))
  (setf (aref v 3) 90)
  (values (length v) (array-total-size v) (elt v 1)
          (aref base 4) (vector-push 70 v) (length v)))
```

The results are `2`, `4`, `30`, `90`, `2` and `3`. AREF and CHAR see capacity. ELT, string comparisons and ordinary sequence iteration see the active prefix. MAP-INTO can fill a destination to capacity. In the next example, the input limits the number of writes to three. The results are `#(2 3 4)`, `9` and `3`.

```lisp
(let ((out (make-array 4 :fill-pointer 0)))
  (map-into out #'1+ #(1 2 3))
  (values out (reduce #'+ out) (aref #2A((1 2) (3 4)) 1 0)))
```

A reader accepts 257 simultaneously active reads. A top-level literal with
rank 255 and a nonempty innermost dimension needs one dispatch, 255 list
levels and a read for the innermost element. The same recursion budget
applies to user reader macros. `ARRAY-RANK-LIMIT` is the exclusive bound 256.

- [Sequence constructors](src/world/sequences.ts) use the normalized result type at the required length. For example, `(map '(or (vector t 10) (vector t 5)) #'identity '(1 2 3 4 5))` constructs a five-element vector. CTK rejects an ambiguous specialization before trying a mapping function on speculative data. [Tests](test/sequences.test.ts) cover unions, intersections, aliases and specialized storage.
- [Array operations](src/world/arrays.ts) support rank zero, empty axes, adjustment, chained views, fill pointers and generalized assignment. The actual element types are T, CHARACTER, BIT, `(unsigned-byte 8)` and the empty type NIL. Characters occupy scalar positions. Bits and octets occupy tagged words. An octet array accepts only integers from 0 through 255. Its specialized element type lets a bivalent stream distinguish a byte buffer from a character buffer.
- [Sequences](src/world/sequences.ts) support finite proper lists and vectors, directional search and filtering, overlap-safe replacement, callbacks, sorting and merging. [Type checks](src/world/types.ts) use physical dimensions, including the spare capacity of a vector.
- [Compiled literals](src/world/unit.ts) retain inactive slots and backing relationships across loading. Printed forms show visible data. Use the compiled file API to preserve shared storage.
- The [reference review](../../ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/reference/01-reviewing-and-replaying-registered-array-and-sequence-expressions.md) records 3,679 matches with 98 earlier identities. The reviewed union reached **5,756 distinct matches out of 21,829 registrations**. Three selected forms still require pathname syntax. The [implementation guide](../../ttmp/2026/12/15/CTK-CL-014A--common-lisp-arrays-and-sequences/design-doc/01-sharing-array-storage-across-displaced-views-and-sequence-operations.md) explains the covered domain, helper specializations, timings and reproduction commands.

## Packages, type predicates and hash tables

Run these forms in order. The first two establish the package for reading the type name and function. Loading a compiled file establishes the package before relocating the units that use its symbols.

```lisp
(defpackage "MEASURES" (:use "COMMON-LISP") (:export "LOOKUP"))
(in-package "MEASURES")
(deftype positive-sample () '(integer 1 *))
(defun lookup ()
  (let ((tab (make-hash-table :test 'equalp)))
    (setf (gethash (list 'sample 1) tab) nil)
    (multiple-value-bind (v present)
        (gethash (list 'sample 1.0d0) tab :missing)
      (values v present (typep tab 'hash-table)
              (eq 'sample (intern "SAMPLE"))))))
(in-package "COMMON-LISP-USER")
(measures:lookup)
(let ((*package* (find-package "MEASURES"))) (measures:lookup))
(typep 1 'measures::positive-sample)
```

The two calls return `NIL T T NIL` and `NIL T T T`. The last form returns `T`. GETHASH distinguishes a stored NIL from a missing key with its second value. The reader resolved the quoted symbol when it read the function. INTERN consults the current dynamic package each time the function runs.

- [Packages](src/world/packages.ts) share symbol identity with the reader, printer and file loader. Host callbacks passed to `Reader.bindings` must resolve the variable requested. The reader asks separately for the package, readtable and default float format.
- [Hash tables](src/world/hash-tables.ts) support EQ, EQL, EQUAL and EQUALP. Keep keys stable under the chosen test. Tables retain entries strongly. The [hash implementation](src/world/hashing.ts) permits collisions, including a common result for cyclic structures.
- [Types](src/world/types.ts) include expanded DEFTYPE definitions, compound specifiers, numeric ranges and array shapes. SUBTYPEP returns a decision and a certainty flag. `NIL NIL` means the [proof](src/world/type-proof.ts) was inconclusive. SATISFIES executes a predicate during membership testing.
- [The reference audit](../../ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/reference/01-auditing-symbol-package-hash-and-type-observations.md) records 1,947 paired observations and seven checked against the archive alone. Through this stage the distinct SBCL comparison includes **7,652 of 21,829 registrations**. Of the selected cases, 978 check standard symbol visibility and properties. The count does not measure library completeness. See the [implementation guide](../../ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/design-doc/01-implementing-package-identity-hashing-and-type-relations.md) for examples, test scopes and the hash-table sizing experiment.

## Reading forms, writing reports and using files

A [Session](src/world/session.ts) starts without filesystem access. Install a provider when a program needs files. This example uses the in-memory filesystem from the toolkit's WASI runner. The first character occupies four UTF-8 bytes.

```ts
import { Session, memoryFiles, printer, formatCompiler } from '@go-go-golems/ctk-common-lisp';
import { memFS } from '@go-go-golems/ctk-run/wasi';

const mem = memFS();
mem.write('words', new TextEncoder().encode('😀αZ'));
const files = memoryFiles(mem);
const session = new Session().files(files);
try {
  const result = session.evaluate(`
    (with-open-file (in "words")
      (values (char-code (read-char in)) (file-position in)
              (format nil "~A" (read-line in))))`);
  const show = printer(session.world);
  console.log(result.map(x => show.print(x))); // ['128512', '4', '"αZ"']
  console.log(formatCompiler('~{~A~^, ~}').get('plan').body);
} finally {
  session.close();
  files.close();
}
```

- `session.input(read)` accepts a synchronous function of `wait: boolean`. Return a nonempty string, `undefined` at EOF, or `null` when polling would block. `session.output(write)` receives text and the channel `output` or `error`.
- `session.source(text, filename)` creates a [Reader](src/world/reader.ts) with Lisp macro characters and the session's dynamic bindings. Close a reader if you stop early. Source ranges use UTF-16 offsets. Lisp string positions count Unicode scalars. Character file positions count UTF-8 bytes and binary file positions count elements.
- Read-time evaluation with `#.` requires both `session.readEval()` and a true `*READ-EVAL*`. Keep host permission disabled for input that must never execute `#.`. Custom reader macros can themselves execute code. A session is intended for trusted programs.
- `session.files()` detaches the provider. The host owns the provider. Close individual files with `WITH-OPEN-FILE` or `CLOSE`. `session.describe().streams` reports live file handles and pending cleanup. Closing the session aborts remaining handles. An in-place overwrite or append can already have changed the file.
- On Linux, import `nodeFiles` from `@go-go-golems/ctk-common-lisp/node-files`. Pass an absolute trusted root. The [provider](src/node-files.ts) uses procfs, directory descriptors and regular files. The host controls the root's ancestors, mounts and alias creation.
- The [FORMAT compiler](src/world/format-plan.ts) exposes control text, tokens and a nested plan. In `formatCompiler(control).get('plan')`, `~:@>` lowers implicit fill breaks to `~:_` directives with zero-width source spans after the spaces. Inspect `get('tokens')` for the original spelling. Lisp execution consumes arguments and writes to actual streams. [Tests](test/streams.test.ts) cover shared children, nonlocal exits, repeated read callbacks, binary elements and cleanup.

The [guide](../../ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/design-doc/01-building-lisp-stream-protocols-and-portable-file-operations.md) covers the component interfaces. The [evidence](../../ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/reference/01-reviewing-input-and-output-conformance-and-reader-measurements.md) accounts for 1,184 I/O programs and measures five ways of supplying the same input.

### Reading printed data back

Use `WITH-STANDARD-IO-SYNTAX` for both sides of a data file. In an existing
session with a file provider, this expression returns `32` and `123` even when
the pretty printer breaks immediately after the Space character.

```lisp
(with-standard-io-syntax
  (with-open-file (out "data.sexp" :direction :output
                                   :if-exists :supersede
                                   :if-does-not-exist :create)
    (write (list #\Space 123) :stream out :readably t :pretty t :right-margin 2))
  (let ((*read-eval* nil))
    (with-open-file (in "data.sexp")
      (let ((copy (read in))) (values (char-code (first copy)) (second copy))))))
```

The reader, symbol printer, `FORMAT`, character predicates, and generated text
operations use one-to-one ASCII case pairs. Other Unicode scalars retain their
case. For example, reading `ß` and `SS` interns distinct symbols. Non-ASCII
letters are uncased in CTK, so `STRING-CAPITALIZE` and `~:(...~)` both start
a new word at the next ASCII alphanumeric character. With readtable case
`:invert`, the escaped printer quotes a package prefix to keep its letters
out of the following symbol's case decision. Physical pathname components
also use this rule. Reading `aß` with `:case :common` yields `Aß`, and
reconstructing the pathname with `:case :common` recovers `aß`.

When choosing other numeric settings, match `*READ-BASE*` to `*PRINT-BASE*`
and keep `*READ-DEFAULT-FLOAT-FORMAT*` the same at both ends. Printer radix
markers make exact numbers explicit. The default float format also determines
whether a printed float needs an explicit format marker. Test numeric-looking
symbol names in the same file as those numbers.

The [layout tape](src/world/pretty-layout.ts) preserves a literal blank in
character syntax before removing separator blanks at a conditional line break.
Custom `Printer.emit` text targets receive `'literal'` as the second argument
for escaped characters. Plain text sinks may ignore it. The [file tests](test/readability.test.ts)
exercise the VM and native executor.

## Selecting host services

Each session has its own platform. The default implementation reports CTK 0.1.0.
Unknown site, host instance and release information return NIL. A host can supply
these details explicitly. No environment variables or local configuration files
are consulted.

```ts
const session = new Session()
session.evaluate('(lisp-implementation-type)')

const host = session.platform()
  .identify('SHORT-SITE-NAME', 'build')
  .install(session.world.intern('BUILD-ID'), 0, () => [session.world.heap.string('local')])
  .modules(name => name === 'DEMO' ? ['package.lisp', 'demo.lisp'] : undefined)
  .doc(({ params }) => ({ summary: params.moduleLookup ? 'Module lookup enabled' : 'Explicit paths only' }))

const description = host.describe()
const summary = host.help().summary
session.close()
```

Inspection returns detached facts and leaves the resolver untouched. Trusted
hosts can install a synchronous function on an interned symbol or its SETF name
in the same World. Its arity is a count or `[minimum, maximum?]`. The machine checks argument count and
retains the argument words during the call. Use `heap.scope` to retain new words
across further allocations. Return one packet of zero or more words.
`(provide :demo)` adds `"DEMO"` to the dynamic `*modules*` list once. `(require :demo)`
consults the list with case-sensitive string equality. For an absent name it
resolves paths once and calls LOAD on each in order using the current session.
Passing paths directly to REQUIRE replaces the lookup. The loaded module calls
PROVIDE when ready. Install a filesystem provider for actual loads.

### Lisp home directory and resident editor

The local home directory begins at the virtual filesystem root `/`. Calling
`home` changes the pathname returned by USER-HOMEDIR-PATHNAME. It grants no
file access. Reads and writes use the session's existing file provider.
The local directory is also used for `:UNSPECIFIC`. Unknown hosts return NIL.

```ts
const s = new Session()
const display = printer(s.world)
const buffers: string[] = []
const host = s.platform().home('/user/sources/')
  .editor(target => buffers.push(display.print(target)))
const { home, editor } = host.describe()
s.evaluate('(ed "account.lisp")')
s.evaluate("(ed '(setf account-id))")
host.editor() // revoke the grant
s.close()
```

ED passes a borrowed Lisp word to the installed synchronous editor. NIL selects
the current buffer. A string or pathname selects a file. A symbol or SETF
name selects a function definition. The host decides how to open that source.
A missing editor signals an error. The evaluator never starts an external
program. Image restore can grant a fresh editor and directory through its
setup callback.

### Synchronous host calls

A host function can accept a second parameter, the active `HostCall`. A call
can retain a Lisp function, convert arguments in a temporary root scope and
accept a synchronous stop decision.

```ts
const w = session.world
session.platform().install(w.intern('VISIT'), 1, ([fn], call) => {
  const visit = call.callback(fn, ([text]: [string], keep) => [keep(w.heap.string(text))])
  for (const line of ['first', 'second']) if (visit(line)) break
  return []
})
session.evaluate('(visit (lambda (text) (write-line text) nil))')
const { activeCalls, openHandles, retainedCallbacks } = session.platform().describe()
```

The callback returns zero for NIL and one for any true value. An escaping
condition or nonlocal transfer also requests cancellation. The suspended
caller receives that transfer after the host function returns and releases
its borrows. Never save the callback beyond the synchronous invocation.

`call.own(dispose, value)` creates an opaque Lisp record. Use the same
disposer identity for `call.borrow(dispose, word)` and `call.close(dispose, word)`.
A borrow lasts until the call returns, including through recursive callbacks.
Closing a borrowed handle is an error. Lisp should close resources explicitly
in UNWIND-PROTECT. Collection queues forgotten handles for disposal outside
the collector on the next host call or submission boundary. After a direct
host-side collection, `platform.reap()` drains that queue. Session close
releases every remaining handle. Active calls and live handles prevent
image creation.

### Gray streams

Load the bundled [CTK.GRAY module](lib/gray.lisp) with `(require :ctk-gray)`.
REQUIRE checks this name before asking the host to locate a module. A Gray
stream is an ordinary CLOS instance whose slots hold the cursor, open flag
and other application state. Define methods to specialize its operations.

```lisp
(require :ctk-gray)
(defclass input (ctk.gray:fundamental-character-input-stream)
  ((remaining :initarg :remaining :accessor remaining)))
(defmethod ctk.gray:stream-read-char ((s input))
  (or (pop (remaining s)) :eof))
(defmethod ctk.gray:stream-unread-char ((s input) c)
  (push c (remaining s))
  nil)
(defun source (text)
  (make-instance 'input :remaining (coerce text 'list)))

(let ((s (source "Aβ")))
  (values (streamp s) (peek-char nil s) (read-line s) (read-char s nil :done)))
;; T, #\A, "Aβ", :DONE

(let* ((out (make-string-output-stream))
       (in (make-concatenated-stream (make-string-input-stream "") (source "42")))
       (echo (make-echo-stream in out)))
  (values (read echo) (get-output-stream-string out)))
;; 42, "42"

(let ((s (source "")))
  (values (typep s 'stream) (stream-element-type s) (open-stream-p s)))
;; T, CHARACTER, T
```

| Base class or operation | Method contract |
| --- | --- |
| `fundamental-character-input-stream` | `stream-read-char` returns a character or `:EOF`. Provide `stream-unread-char` for default peeking and listening. `stream-read-char-no-hang` may also return NIL when input would block. |
| `fundamental-character-output-stream` | Implement `stream-write-char`. Override `stream-line-column` to report a nonnegative column for FORMAT tabulation. Its default is NIL. |
| `fundamental-binary-input-stream` and `fundamental-binary-output-stream` | Implement `stream-read-byte` or `stream-write-byte`. The default element type is `(unsigned-byte 8)`. A read may return `:EOF`. |
| `stream-read-sequence` and `stream-write-sequence` | Receive the stream, original sequence, inclusive start and exclusive end. The default methods transfer individual elements. A read returns the first unwritten index. |
| `stream-file-position` and its SETF function | Report or set the position. The default NIL means positioning is unavailable. |

The [stream walker](src/world/streams.ts) follows native compositions and
dispatches to the [Gray methods](src/world/gray.ts) in the current dynamic
environment. Closing a composite leaves its constituent streams open.
[Tests](test/gray.test.ts) exercise nested LOAD, partial input across image
restore, callback collection, closed streams and nonblocking input.

The [Trivial Gray Streams port](../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/12-gray-port.mjs)
adds a `#+ctk` import from CTK.GRAY and forwards sequence and positioning
methods in the fixture's private copy. It checks the two source file hashes
before editing. [The ASDF exercise](../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/12-gray-systems.mjs)
then builds the pinned TGS and Flexi Streams test systems. Flexi Streams
supplies the encoding logic and uses ordinary Common Lisp I/O on its
underlying streams.

### Compiling a C binding

Use [node-foreign](src/node-foreign.ts) only for trusted, reviewed C code on
Linux x86-64 or AArch64 with a C compiler and Node headers. The addon runs
in the Node process. Host code supplies the declarations, C text and any
extra compiler arguments. Lisp receives only named functions and opaque
handles. The declaration builder runs immediately. Inspecting it or its
stages never loads native code.

```ts
import { bindings, callback } from '@go-go-golems/ctk-common-lisp/node-foreign'

const ops = bindings('EXAMPLE')
  .source('static int64_t echo(int64_t n) { return n; }')
  .bind('ECHO', 'echo', f => f.takes('i64').returns('i64'))

ops.source(`
  static uint64_t scan(const uint8_t *p, size_t n,
                       int (*visit)(void *, uint8_t), void *ctx) {
    for (size_t i = 0; i < n; i++) if (visit(ctx, p[i])) return i + 1;
    return n;
  }`)
  .bind('SCAN', 'scan', f => f.takes('bytes', callback('u8')).returns('u64')
    .doc(({ params }) => ({ summary: 'Stop ' + params.name + ' at the first true result.' })))

const description = ops.functions().describe()
const help = ops.functions().get('SCAN').help()
const plan = ops.plan()
const stages = plan.stages().describe()
const generated = plan.get('c') // inspect prototype checks and C entry points
const addon = plan.get('module') // compile and load once, then reuse
addon.install(session)
session.evaluate('(example:echo -17)')
session.evaluate('(example:scan #(1 7 10) (lambda (x) (> x 5)))') // 2
```

A plan snapshots the declaration sequence. The `abi` stage indexes resources,
`c` generates the C source and `module` loads a private addon. The C11 compiler
checks the complete prototype, including callback argument order. Each
`.takes(...)` appends inputs. Omitting `.returns(...)` means C `void` and
zero Lisp values. `.errors()` adds a final `const char **`. Leave it null on
success or store a message valid until the wrapper copies it.

| Declaration | C representation | Lifetime and use |
|---|---|---|
| `i8`, `u8`, `i16`, `u16`, `i32`, `u32`, `i64`, `u64` | Exact signed or unsigned fixed-width integer | Lisp integer input or result, range checked before narrowing |
| `bytes` | `const uint8_t *, size_t` | A private copy of a vector of octets, respecting displacement and fill pointer |
| `text` | `const char *` | NUL-free Lisp string copied into owned UTF-8 storage |
| `handle('item', 'CLOSE-ITEM', 'destroy')` | `item *` | Return a fresh owned pointer, borrow it as an argument and release it through `void destroy(item *)` |
| `callback(...fields)` | `int (*)(void *, ...fields), void *` | Synchronous only. Return zero to continue and nonzero to stop. Honor cancellation before the next callback. |

Callback fields can be fixed-width integers, `text` or `strings`. The last
uses `ctk_strings` from [bridge.h](src/foreign/bridge.h), a count and an array
of nullable C strings. A callback receives fresh Lisp vectors and strings.
NULL maps to NIL. All callback pointers, buffer addresses and contexts
expire at return. A resource disposer is synchronous and must not reenter
Lisp. The [binding tests](test/foreign.test.ts) include nested calls, image
restoration and a C constructor interrupted by a Lisp exit.

### SQLite callbacks

The [SQLite binding](src/node-sqlite.ts) takes the path to the reviewed
SQLite 3.54.1 amalgamation containing `sqlite3.c` and `sqlite3.h`. Gate
fetches and verifies that revision for the [integration tests](test/sqlite.ts).
The host chooses the sources and compiles them once. Each invocation of
`WITH-DATABASE` opens a separate private in-memory database.

```ts
import { Session, restore } from '@go-go-golems/ctk-common-lisp'
import { sqlite, sqliteSource } from '@go-go-golems/ctk-common-lisp/node-sqlite'

const addon = sqlite(directory).get('module')
const s = new Session()
addon.install(s)
s.evaluate(sqliteSource, 'sqlite.lisp')
const rows = s.evaluate(`
  (ctk-sqlite:with-database (db)
    (let ((seen nil))
      (ctk-sqlite:exec db "select 1 as n union all select null"
        (lambda (fields names) (push (list fields names) seen) nil))
      (nreverse seen)))`)
const image = s.image().save()
s.close()

const fresh = restore(image, session => addon.install(session))
fresh.close()
```

`EXEC` visits each row in order with two copied vectors. SQL NULL becomes NIL,
an empty string stays empty, and numbers arrive as text. A true primary return
value stops the current batch and returns `:STOPPED`. Normal completion returns
`:COMPLETE`. A Lisp nonlocal exit resumes after SQLite releases the statement.
`WITH-DATABASE` uses `UNWIND-PROTECT` to close on both ordinary and nonlocal exits.
The image preserves the Lisp functions and macros. A new process must register
the same native declarations on restore. Open databases prevent a save.

Use trusted SQL with NUL-free UTF-8 text. The `sqlite3_exec` interface returns
NUL-terminated strings. Use `hex(blob)` for binary data. The binding disables
extension loading and denies attachments, PRAGMA and file export via
`VACUUM INTO`. The tests use rollback, nested queries during collection and
cancellation, including a callback that transfers control across two native calls.

### Time

The session uses UTC, with no daylight adjustment. DECODE-UNIVERSAL-TIME returns
all nine components. A supplied zone counts rational hours west of Greenwich
in whole seconds. The calendar uses integer arithmetic across Gregorian cycles,
including years beyond the host date range. Two-digit years occupy the century
starting 50 years before the session's current year. FILE-WRITE-DATE uses the
same epoch, January 1, 1900.

The three clock callbacks and delay use integer microseconds. The Unix clock
drives civil time. The elapsed and process CPU clocks drive the corresponding
internal time functions, with `INTERNAL-TIME-UNITS-PER-SECOND` set to 1,000,000.
The Node defaults use Date.now(), process.hrtime.bigint(), process.cpuUsage()
and a synchronous Atomics.wait(). Hosts without a CPU clock or a blocking
wait primitive must supply the corresponding callback before use.

```ts
let micros = 0n
session.platform()
  .clock('unix', () => micros)
  .clock('elapsed', () => micros)
  .clock('cpu', () => 0n)
  .delay(us => { micros += us })
session.evaluate('(sleep 1/3) (get-internal-real-time)') // 333334
```

### Timing and tracing a form

TIME evaluates its argument once in the current lexical environment and
reports elapsed and CPU microseconds to `*TRACE-OUTPUT*`. Its ordinary cleanup
preserves all values and reports on a nonlocal exit.

```lisp
(defun next-score (score)
  (values (1+ score) :updated))

(trace next-score)
(time (next-score 7))    ; returns 8 and :UPDATED
(trace)                  ; a fresh list of selected names
(untrace next-score)
```

TRACE observes calls to the current global definition of each selected name,
including SETF writers and generic functions. It reports the arguments at
entry and the complete packet on a normal return. A nonlocal exit has no
return packet. UNTRACE accepts names or clears every selection when called
without arguments.

[The observer](src/world/tracing.ts) uses the shared invocation service and
leaves function identity intact. A selected primitive fails the native
inlining guard so the call becomes visible. Lisp can bind `*TRACE-OUTPUT*`
to a string or Gray stream. The reporter suppresses its own recursive
output and roots the result during Lisp stream callbacks. Saved images
retain the selected names.

### Interactive inspection

A fresh world binds the REPL history variables to `NIL`. Only `Repl.submit`
advances history. Attaching another REPL to the same session preserves it.
Use `+` for the last form, `*` for its primary value and `/` for the complete
value list. The doubled and tripled spellings give the preceding two entries.
The variable `-` holds the form being evaluated. Their function definitions
remain independent.

`STEP` evaluates a single form in its lexical environment. With a debugger
attached, it pauses before the entry thunk and each dynamically executed
call, including calls inside the callee. The observer uses the selected
function even when the debugger changes its global binding. Here the
debugger records a report and resumes immediately.

```ts
const session = new Session();
const calls: string[] = [];
try {
  session.debug(stop => {
    calls.push(stop.report());
    const resume = stop.restarts().describe().find(action => action.name === 'CONTINUE');
    if (resume) stop.restarts().get(resume.id).invoke();
  });
  session.evaluate('(let ((n 3)) (step (values (1+ n) n)))');
} finally {
  session.close();
}
```

Both engines use [the same observer](src/world/tracing.ts). Nested debugger
evaluation is outside the observation scope. Without a debugger, `STEP`
evaluates the form normally. This is call-level stepping. Operators such as
`IF` and `LET` have no function entry and generate no separate stop.

- `(apropos-list "read" :cl-user)` searches accessible symbols by the same
  case rules as CTK strings. Omitting the package or passing NIL searches all
  packages, preserving distinct namesakes and deduplicating inherited identities.
  APROPOS writes matches and binding kinds to dynamic standard output.
- `(room nil)` displays occupied and available heap capacity. ROOM adds
  collection statistics. `(room t)` includes package and code counts.
- `(disassemble 'f)` prints verified instruction offsets, operands, literals
  and source spans. It accepts a function, symbol, SETF name or lambda expression.
  A lambda expression is compiled anonymously. A host function is identified
  by its registered name when available. The listing shows the common bytecode
  representation, including for code that has a native executable.
- `(inspect object)` runs a command loop on `*query-io*`. Enter `:car`,
  `:cdr`, `:value`, `:function`, a row-major array index or `(:slot name)` to
  descend. Enter `:up` to return to the parent. `(:set field datum)` uses
  the ordinary SETF function. Enter `?` for help or `:quit` to leave. The
  command reader disables `*read-eval*` and values are literal data.

### Terminal recording

`(dribble "session.log")` opens a transcript through the session's filesystem
provider, appending to an existing file. A second path closes the previous file
first. `(dribble)` and session close finish recording. The file receives consumed
terminal input and writes to terminal output and error channels, including
through aliases. Peeks, UNREAD-CHAR replay and private string streams do not
duplicate characters. The bundled Repl adds input lines and printed results
through `session.platform().record(text)`. Other interactive hosts can record
their own out-of-band text the same way. `platform.describe().dribble` reports
whether a transcript is open. `platform.assertIdle()` rejects an active transcript.

## Recovering before unwind

A condition carries data. A handler runs while the signaling function's dynamic
bindings and restart choices are still active. A `RESTART-CASE` clause executes
after the selected transfer has run intervening cleanups. Try this in the REPL.

```lisp
(handler-bind ((division-by-zero
                 (lambda (c)
                   (invoke-restart 'supply (first (arithmetic-error-operands c))))))
  (restart-case (/ 12 0)
    (supply (value) (values value :recovered))))
```

The two results are `12` and `:RECOVERED`. Define a condition with
`DEFINE-CONDITION`, inspect it with `TYPEP` and readers, and use `SIGNAL`,
`WARN`, `ERROR` or `CERROR` to choose the behavior after handlers decline.
`RESTART-BIND` allows an ordinary returning function. `CHECK-TYPE` and
`ASSERT` can retry with a corrected value. The [control macros](src/world/recovery-macros.ts)
compile to ordinary Lisp scopes and functions. The [signaling service](src/world/conditions.ts)
and [restart search](src/world/restarts.ts) share the VM's dynamic stack.

An embedder can choose what happens on an unhandled error. The synchronous
callback below inspects the stack and selects one live restart by identity.

```ts
import { Session, printer } from '@go-go-golems/ctk-common-lisp';

const s = new Session()
  .output((text, channel) => console.log(channel, text))
  .debug(stop => {
    console.log(stop.report(), stop.frames().describe());
    for (const action of stop.restarts().filter(x => x.name === 'SUPPLY')) {
      console.log(action.report());
      action.invoke(...stop.evaluate('(values 10 2)'));
    }
  });
try {
  const values = s.evaluate('(restart-case (error "input") (supply (x y) (+ x y)))');
  const out = printer(s.world);
  console.log(values.map(x => out.print(x))); // ['12']
} finally {
  s.close();
}
```

- `stop.describe()`, `frames().describe()` and `restarts().describe()` return detached data. Restart IDs are local to a stop. Only an explicit `report()` requests Lisp report text. `interactive()` asks the action for arguments. `Session.prompt(fn)` supplies text for interactive correction.
- `stop.evaluate(text)` sees active dynamic bindings and starts a fresh lexical environment. Evaluation results and restart handles are borrowed until the callback exits. A nonlocal transfer leaves the callback immediately. Returning without a transfer propagates the diagnostic and runs cleanup.
- [Output](src/world/output.ts) executes FORMAT and pretty-printing operations on the current stream. `Printer.print(word)` requires readable syntax. Select `'escape'` for debugging values including functions and records, or `'aesthetic'` for unquoted text. Neither printer mode calls user code. Lisp `PRINC` can call a custom report.
- This implementation is synchronous. The [debugger](src/world/debugger.ts) inspects live frames at bytecode and native service locations. See the [recovery tests](test/recovery.test.ts) for exact results, hook behavior, forced collection and cleanup.

With a terminal attached, an unhandled error displays the condition and available
restarts. Use `:stack`, `:locals 0` and `:eval FORM` to inspect a stop. Use
`:invoke 0 (+ 1 2)` to supply an argument to restart 0, `:interactive 0`
to run its argument function or `:abort` to abandon the submission. A redirected
input stream defaults to batch evaluation. Use `npm run -s repl -w apps/common-lisp -- --interactive`
to exercise the command protocol from a script.

The [reviewed recovery set](../../ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/reference/01-reviewed-ansi-condition-cases-and-differential-evidence.md)
adds **866** original expressions to the original 800. The sets share no identities.
The [terminal and storage probe](../../ttmp/2026/12/15/CTK-CL-013--common-lisp-conditions-restarts-and-debugger/scripts/02-probe.mjs)
measures allocations separately from retained words. Both sets cover selected
behaviors in the bytecode engine. Full conformance and the native backend require
additional evidence.

## Macros and in-memory file compilation

Use a live session when the source can run macro functions. `Session.compile`
processes top-level forms in order. It saves verified Core and bytecode with a shared graph of
relocatable literals in a `CompiledFile`. Loading the same file into two new
worlds creates independent objects and runs the load-time forms in each world.
The reader must be able to resolve the packages it encounters. File compilation
can run trusted Lisp with side effects. Use separate sessions for independent
compile-time definitions.

```ts
import { readFileSync } from 'node:fs';
import { CompiledFile, printer, Session } from '@go-go-golems/ctk-common-lisp';

const source = readFileSync('apps/common-lisp/examples/macro-counter.lisp', 'utf8');
const compiler = new Session().observe(event => console.log(event.operator, event.start));
const target = new Session();
try {
  const file = compiler.compile(source, 'counter.lisp');
  console.log(file.describe());
  const output = printer(target.world);
  const decoded = CompiledFile.decode(file.encode());
  console.log(target.load(decoded).map(word => output.print(word))); // ['11', '16']
  console.log(target.evaluate('(funcall *counter*)').map(word => output.print(word))); // ['17']
} finally {
  compiler.close();
  target.close();
}
```

- Follow [the example](examples/macro-counter.lisp) into [expansion](src/world/expand.ts), [destructuring](src/world/pattern.ts), [place expansion](src/world/places.ts), [top-level processing](src/world/session.ts) and [relocation](src/world/unit.ts).
- `Session.files(provider)` enables Lisp `(load "/src/example.lisp")` and `(load (compile-file "/src/example.lisp"))` for the installed root. `COMPILE-FILE-PATHNAME` predicts the output path, normally `/src/example.ctkfasl`. Compilation writes an exclusive temporary and publishes it by rename. LOAD accepts source text in UTF-8, compiled files, character input streams and streams of `(unsigned-byte 8)`. A borrowed octet stream supplies exactly one complete artifact. A user-defined [Gray stream](#gray-streams) can specialize `STREAM-READ-SEQUENCE` for block transfer. The caller retains ownership of supplied streams.
- `const stop = session.onCompile(({ input, output, compileOnly }) => …)` observes each published Lisp compilation synchronously. The event contains pathnames as strings. `compileOnly` records a top-level EVAL-WHEN branch executed only during compilation. An observer can use this information when deciding whether to rebuild a dependency. Call `stop()` to detach.
- `Session.observe(fn)` sees the operator, kind, before and after text, filename and source offsets for each accepted expansion. `Session.observe()` disables the observer. A graph description and `file.describe()` are passive.
- `bytecodeCompiler(world, form)` is the lower-level graph for ordinary Core constructs and bootstrap syntax. It cannot call user-defined macros without the session's expansion environment. A backend can extend either graph. Its `FormStages` contract requires `core` and `bytecode`.
- `file.instantiate(world, graph => …)` visits a fresh [stage graph](src/world/backend.ts) for each linked unit. Read `graph.get('core')` for the resolved program and `graph.get('bytecode')` for its relocated instructions. The visitor must return the actual result packet for an initializer. `Session.load` supplies that visitor and the appropriate dynamic bindings for ordinary use. Code that previously received a Core object directly must use the graph. If a tool changes Core, invalidate the supplied bytecode stage before reading it again.
- `LOAD-TIME-VALUE` compiles its expression in an empty lexical environment. A compiled file computes the primary result once per site per load. A closure can reuse the resulting object across calls. A second load evaluates the site again.
- `file.encode()` produces a versioned `Uint8Array` containing Core, literal slots and ordered initializer actions. `CompiledFile.decode(bytes, { maxBytes, maxDepth, maxItems })` checks framing, schema, graph references, action dependencies and Core before any initializer runs. All three limits are optional. The receiving world resolves packages as needed and lowers Core after relocation. In-process files retain their verified bytecode. The checksum detects corruption. Only load artifacts from trusted sources with a matching runtime revision. See the [implementation guide](../../ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/design-doc/01-compiling-common-lisp-macros-and-top-level-forms-in-a-live-environment.md) for phase rules and lifetimes.

## Loading systems with ASDF

[How CTK runs ASDF and validates a Lisp build](../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/reference/01-how-ctk-runs-asdf-and-validates-a-lisp-build.md)
traces a same-timestamp macro edit through the planner and explains the
cache policy with a reproducible counterexample.

[Systems](src/systems.ts) is the Node entry for a trusted Linux build root.
It boots UIOP and ASDF 3.3.7.3 from the source tree under `/cl-asdf/` in
the supplied [filesystem](src/world/file-system.ts). It checks the SHA-256
of the bootstrap assembled in upstream order and applies the
[CTK implementation branches](src/asdf.ts). The caller stages the source
trees and authorizes read-time evaluation. Loading an ASD, expanding a
macro and running a test operation all execute Lisp.

```ts
import { Session } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { systems } from '@go-go-golems/ctk-common-lisp/systems';

const files = nodeFiles('/srv/my-private-build');
const session = new Session().readEval();
try {
  const app = systems(session, files).sources('/sample');
  app.load('sample');
  console.log(app.actions().describe());
} finally {
  session.close();
  files.close();
}
```

The default artifact directory is `/cache/` in that provider. Without a
revision, only the originating World and its restored images may reuse the
records. Supply an explicit build revision to share artifacts across new
sessions. Change it whenever the compiler, expansion policy, custom
readtable or other host-provided compile inputs change.

```ts
const app = systems(session, files)
  .sources('/cl-alexandria', '/cl-rt', '/cl-ppcre', '/event-report')
  .artifacts('/objects', buildRevision)
  .observe(e => journal.record(e))
  .doc(({ params }) => ({ summary: params.sources.join(', ') }));

const history = app.actions();
console.log(history.describe());        // [] before the first operation
app.load('event-report');
app.perform('test-op', 'alexandria');
const built = history.filter(a => {
  const e = a.describe();
  return e.operation === 'compile-op' && e.outcome === 'done';
}).describe();
```

Configure a single installation per session. `boot()` installs the
registry and output translations, binds the filesystem and selects the
provider root as the default directory. `load` and `perform` call it
automatically. The registry contains only the supplied directories and
ignores inherited configuration. UIOP receives explicit directory settings
for the provider. Process launch and host environment lookup are outside
this port. The supplied session owns live definitions. The caller retains
the provider and closes it after use.

`actions()` is a live, ordered collection. `describe()` returns detached
data and never discovers systems. Each synchronous event records a
component and operation, input and output when present, the outcome,
the current and previous keys when available, and the evidence used.
`current` and `stale` report freshness checks that can occur more than
once. Count `done` events to count completed operations. ASDF itself
resolves dependent systems, conditional components, test methods and
action order. Loading a test system installs its definitions. A test
verdict also requires the upstream assertions and result summary.

### Dependencies, cache integrity and concurrent publication

[SystemFacts](src/system-facts.ts) checks the ordered transitive files
that ASDF reports for each standard Lisp compilation. The record next
to a translated `.ctkfasl` binds the registry, host revision, compiled
file runtime version, port digest, reader settings, implementation
features, input hashes, producer
objects and output hash. An edit in the same filesystem timestamp
interval can still invalidate the expansion in a consumer. An
EVAL-WHEN branch that runs only during compilation restricts reuse to
that World. An observed undeclared read prevents publication of reusable
evidence. Supply any additional file dependencies to ASDF and encode
external policy in the build revision. Arbitrary Lisp can inspect other
state, so reserve reuse for systems with reproducible declared inputs.

Use a private root and trusted writers. The SHA-256 comparison checks
consistency. A writer that controls both the record and the object can
forge matching bytes. The provider publishes each file by rename.
The compiler records the hash of its own output before UIOP moves it,
checks the selected inputs and destination on completion, and checks
the actual open file against the planned bytes before use. If a
competing writer replaces an object, a digest mismatch stops that
operation. A later plan can rebuild a stale object or incomplete pair.
Keep sources fixed for each operation, use independent output roots
for concurrent builds with differing policy, and avoid in-place edits
of open files. These checks do not provide a filesystem transaction.

A first follow-up operation can legitimately rebuild inputs after a
library such as CL-PPCRE adds a symbol to `*FEATURES*`. The
[dependency experiment](../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/22-edges.mjs)
also demonstrates why a key containing only the directly expanded
macro can miss a changed function invoked through SYMBOL-FUNCTION.

### A report using two libraries

[EVENT-REPORT](examples/event-report/event-report.asd) reads timestamped
request lines, captures service, status and milliseconds with a
CL-PPCRE scanner, then computes per-service counts, mean and median
latency with Alexandria. The second return value lists rejected line
numbers. Stage the [example directory](examples/event-report) as
`/event-report/` alongside the two library trees above.

```lisp
(with-open-file (input "/event-report/events.txt")
  (event-report:summarize input))
;; (("api" 3 1 1 300 249) ("ledger" 2 1 1 510 510) ("worker" 1 0 0 12 12))
;; (3)
```

The columns are service, request count, server errors, slow responses,
mean and median. Editing the threshold in [rules.lisp](examples/event-report/rules.lisp)
from 400 to 200 changes the slow response count for `api` to two.
The [application check](../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/26-application.mjs) exercises that edit
and compares the packet to a forced SBCL rebuild.

### Reattaching ASDF services to an image

The image preserves Lisp definitions, registry configuration and
installed input keys. The receiving process supplies the filesystem
and reinstalls the named host operations inside the restore callback.

```ts
import { restore } from '@go-go-golems/ctk-common-lisp';
import type { Systems } from '@go-go-golems/ctk-common-lisp/systems';

let app!: Systems;
const resumed = restore(bytes, fresh => {
  app = systems(fresh.readEval(), files)
    .sources('/sample').artifacts('/cache/', buildRevision).resume();
});
try {
  app.load('sample');
} finally {
  resumed.close();
}
```

Use the same source and artifact roots that produced the image.
`resume()` installs capabilities without reading the ASDF tree or
evaluating Lisp. The first subsequent action checks the saved registry
identity. The [restoration check](../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/24-resume.mjs) removes
the bootstrap tree, preserves a live counter and recompiles an edited
macro and its consumer after restoration.

## Saving a running Lisp session

Use a compiled file when loading definitions should execute their top-level
forms. A session image instead preserves their current values, including
mutable closure cells, old functions, package identities and class revisions.

```ts
import { Session, restore } from '@go-go-golems/ctk-common-lisp';

const session = new Session();
session.evaluate('(defvar *n* 40) (defun next () (incf *n*)) (next) (next)');
const exportPlan = session.image().entry('COMMON-LISP-USER', 'NEXT')
  .doc(({ params }) => ({ summary: 'Save the counter for ' + params.entry?.name }));
const plan = exportPlan.describe();  // configuration only, no heap traversal
const bytes = exportPlan.save();
session.close();

const fresh = restore(bytes);
try {
  const [x] = fresh.start();   // explicit call of NEXT in the restored world
  console.log(fresh.world.heap.integerValue(x));  // 43n
} finally {
  fresh.close();
}
```

The current image format is `CTK-IMAGE/3`. Its revision includes the
initial kernel bindings and class relationships. Rebuild older images from
source, exporting any live application data with the original runtime.
Compiled files have a separate revision. See the [restore checks](test/image.test.ts).

The entry is optional. Each save visits the world at the time of that
call. A restored session supports `evaluate`, `compile`, `load` and further
images. The entry is a package and function name, so later rebinding applies.
Use exact package and symbol spellings. Each session has independent storage.
For a different entry use `session.call(fn, ...args)`. The function designator
and arguments are live words of this session. A symbol observes its current
function binding. A closure keeps the particular function that was captured.
Both calls return the full packet of multiple values without compiling an
extra wrapper. Retain values that must outlive the next submission.

The host chooses IO, registered functions and an execution backend for the
new session. For example, `restore(bytes, s => s.files(files).use(native(nativeWindow)))`
rebuilds the saved Core programs as native regions. Omit `use` for the VM.
The callback runs once while the fresh kernel is idle, before reconnecting
saved names. Install platform operations there with matching package, symbol, setter
status and argument range. A fixed arity of `2` and `[2, 2]` agree. A fourth
argument to `platform.install` can specify a stable ABI identifier. Generated
C bindings supply their full signature automatically, so restoring an image
with a different scalar type fails even when the arity is unchanged. Evaluation
and nested saves during setup are unavailable. The optional third argument
sets the same `ArtifactLimits` as a compiled file.

Only accept images from a trusted producer using the matching runtime and
library. Images contain executable programs. The version and checksum catch
format changes and accidental damage. Authenticate the bytes separately.
Close file streams, readers, foreign resources and DRIBBLE first. An opaque
reader callback or retained host continuation with no image representation
prevents a save. Temporary host roots, dispatch caches, descriptors for
native code, host pointers and host callbacks never become saved capabilities.
String and composed streams retain their logical positions. Standard IO
attaches to the new host.

## Selecting a second backend

A new session runs verified bytecode. To compile new code to Linux x86-64 or AArch64,
pass a [native backend](src/world/native.ts) to `session.use`. Install a C compiler and
the development headers for the running Node version. The [Run window](../../packages/run/README.md)
loads trusted, compiler-generated code in the Node process. See the
[design and worked example](../../ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md) for the supported execution model.

```ts
import { native, printer, Session } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const s = new Session().use(native(nativeWindow));
try {
  s.evaluate('(defun square (n) (* n n))');
  s.use(); // New forms run as bytecode. SQUARE keeps its native code.
  const result = s.evaluate('(values (square 7) (square 1/2))');
  console.log(result.map(x => printer(s.world).print(x))); // ['49', '1/4']
  console.log(s.describe().native); // one kernel hit, one kernel miss
} finally {
  s.close();
}
```

Every reachable function and the top level get a generated entry. The compiler lowers
verified control flow, argument binding, direct lexical updates, packet construction,
branches and guarded primitive calls into [Mid](src/world/native-mid.ts).
Allocations, shared cell access, calls that cannot be inlined, condition handling and
nonlocal control use the [machine](src/world/machine.ts). A linked unit keeps its
chosen policy until its code pool dies or the session closes. Loading a compiled file
links its functions in the receiving world. Keep one session per live world.

### Choosing an execution policy

Measure the time to the first useful answer separately from steady execution.
An application can load a large system and call only a few of its functions.
In the [six-policy ASDF study](../../ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-system.tsv)
on x86-64, the VM reached the first answer in 1.99 s. Eager native installation
opened 1,052 libraries and took 58.12 s. Selecting application functions at
first entry opened one and took 2.11 s. Each measurement includes startup.

| Workload | Where to start | What to measure |
|---|---|---|
| Interactive edits or a single request | `new Session()` or `restore(bytes)` | Total time through the answer, including initialization |
| A few hot functions in a large image | [`onEntry`](#choosing-when-to-compile) with a source predicate | First call, later requests and new links after an edit |
| A training workload for a saved image | [`feedback`](#training-on-a-saved-image) and a deployment predicate | Work per program, marginal cost and held-out requests |
| Many related definitions used together | [`onInstall`](#selecting-and-grouping-at-installation) with `groupBy` | Total preparation time and bytes kept alive by old closures |
| Repeated numeric or recursive work | [Native specialization](#inspecting-a-backend) and optionally [`stack`](#bounded-native-calls) | Calls per invocation, guard misses, published frames and load cost |
| Frequent restarts of the same trusted build | [`windowStore`](#reusing-compiled-code-across-launches) | Time through first answer including misses, disk budget and peak process memory |

These choices compose at different points. `onEntry` and `onInstall` select
when to compile a program. `native` selects sites, lowers the program and
applies the chosen Mid plan. Its linker can reuse machine code. A saved
Lisp image contains neither policy callbacks nor mapped machine code.

### Choosing when to compile

The ordinary backend compiles at installation. Use `onEntry(backend)` to delay
compilation of each installed program until it is first entered. This is
especially useful when restoring an image. Saving a world retains reachable
definitions, including those the next invocation may never use.

```ts
import { Session, native, onEntry, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const builder = new Session();
builder.evaluate('(defparameter *n* 40) (defun next () (incf *n*))');
const bytes = builder.image().entry('COMMON-LISP-USER', 'NEXT').save();
builder.close();

const plan = onEntry(native(nativeWindow));
const app = restore(bytes, s => s.use(plan));
try {
  console.log(app.describe().native.linked); // 0
  console.log(app.world.heap.integerValue(app.start()[0])); // 41n
  console.log(app.world.heap.integerValue(app.start()[0])); // 42n
  console.log(app.describe().native.linked); // 1
} finally {
  app.close();
}
```

A fresh source or file load runs the initializer, which is itself entry zero.
A predicate can let the VM execute that body and wait for an application
function. It receives a detached `ProgramEntry` with `file`, `start`, `end`,
the function index `id` and the count `calls` of offers to this program pool
across all its functions, starting at one. It runs before the compiler, once
per eligible call. Service resumptions do not count as calls.

```ts
const selected = onEntry(native(nativeWindow).specialize(site => site.kind === 'call'))
  .when(e => e.id !== 0 && e.file.startsWith('/sample/'))
  .doc(({ params }) => ({ summary: params.filtered ? 'Application functions' : 'First use' }));
console.log(selected.describe(), selected.help()); // no evaluation or compilation
const s = new Session().use(selected);
try {
  s.evaluate('(defun add-one (x) (1+ x))', '/sample/math.lisp');
  console.log(s.describe().native.linked); // 0
  s.use(); // future forms use the VM, ADD-ONE keeps its entry policy
  s.evaluate('(add-one 41)');
  console.log(s.describe().native.linked); // 1
} finally {
  s.close();
}
```

The first accepted entry compiles the complete pool. The current call and
future calls use the returned executable. Suspended callers keep their
original mode, including calls made recursively during selection or linking.
A selector can decline a call and reconsider a later one. A `Backend.compile`
that returns `undefined` chooses bytecode for the whole installation.
A hook that throws unwinds through the ordinary machine. A later call may
try again. An invocation is never replayed by the scheduler.

Each installation captures the plan's current predicate. `when` replaces it
for future installations. The backend reads its own settings at compilation.
It receives the installed `core` and verified `bytecode` stages, without the
original reader or expansion state. Saving an image stores neither compiled
targets nor callbacks. Restore always validates the saved state and applies
the receiving session's deployment.

### Training on a saved image

The Node entry point `@go-go-golems/ctk-common-lisp/node-feedback` prepares
an owned copy of one image. Its `restore` method uses the usual checks and
adds a `program` key to each restored program's installation and entry
events. That key combines the SHA-256 of the private bytes with the pool's
position in the saved image. Two forms with the same file and source span
remain distinct. Source loads, compiled files and ordinary raw-byte
`restore` have no such key.

```ts
import { native, onEntry, onInstall } from '@go-go-golems/ctk-common-lisp';
import { feedback } from '@go-go-golems/ctk-common-lisp/node-feedback';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

// Train on an image with a no-argument entry point.
const training = feedback(bytes);
const observe = onEntry(native(nativeWindow)).when(entry => {
  training.record(entry);
  return false; // keep receiving offers and execute this call as bytecode
});
const trial = training.restore(s => s.use(observe));
try { trial.start(); } finally { trial.close(); }
const samples = training.save();

// A separate process can read these two artifacts.
const image = feedback(bytes, samples);
const observed = image.programs();
console.log(image.describe(), observed.describe());
const plan = onInstall(native(nativeWindow))
  .when(unit => unit.program !== undefined && observed.has(unit.program))
  .groupBy(unit => unit.file);
const service = image.restore(s => s.use(plan));
try { service.start(); } finally { service.close(); }
```

`record` adds one observation for the called lambda and ignores offers
outside the image. The pool's `entry.calls` is cumulative across lambdas.
Keep the selector passive and decline each offer to count an entire
training interval. `programs().get(key).functions().get(String(id))`
returns a live handle with the call count and body coordinates. A
collection's `filter` chooses membership immediately. `describe` returns
detached data. `feedback(bytes, samples, limits)` accepts the existing
artifact limits and checks the saved digest before using the observations.
`image.restore(configure, world)` can supply the same services and world
as ordinary image restoration.

This example compiles every observed program. Measure it against bytecode
and restrict selection to programs that reduce total time on new inputs.
An entry count alone cannot establish that benefit. The feedback record
contains no code, proof, linker or Lisp reference. The compiler still
checks current bindings and the [native window store](#reusing-compiled-code-across-launches)
identifies products from the actual lowered program and deployment.

Both plans also accept a function returning a backend. It runs only after
the admission predicate accepts the program. `onEntry` passes the accepted
entry to the function once per program. `onInstall` passes the root span
and optional program key before computing a group label. Both callbacks
receive the same event as `when`. The `dynamic` field of `describe()`
reports whether a plan resolves a backend from a function. Inspection does
not call the resolver.

```ts
// Supply a cost model or a set of measured decisions from the application.
const hot = image.programs().filter(program => profitable(program));
const targets = new Map(hot.map(program => [program.key,
  native(nativeWindow).specialize(site =>
    site.kind !== 'call' || program.functions().has(String(site.id)))
] as const));
const selected = onEntry(entry => targets.get(entry.program!)!)
  .when(entry => entry.program !== undefined && targets.has(entry.program));
const skipped = image.programs().filter(p => !hot.has(p.key)).describe();
console.log(selected.describe(), skipped);
```

The example allows guarded call specialization only in observed lambdas of
each admitted program. The call still needs a proof and the runtime guards
still apply. Backend objects are deliberately separate because each
selector closes over a program's local function ids. A policy that treats
many programs alike can instead return a shared backend.

### Selecting and grouping at installation

A saved application already owns all its checked program pools before linking.
Select which pools receive native code with `onInstall`. Grouping uses one
library for each backend instance and key. A pool keeps its own frame layout.
Resolving two different backends with the same group label produces separate
libraries, even when their descriptions look identical.

```ts
import { native, onInstall, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const plan = onInstall(native(nativeWindow))
  .when(unit => unit.file.startsWith('/application/'))
  .groupBy(unit => unit.file);
const options = plan.describe();
const help = plan.help();
const app = restore(bytes, s => s.use(plan));
try {
  app.start();
} finally {
  app.close();
}
```

Both callbacks receive a copy of the top-level source span with `file`,
`start` and `end`. An unfiltered plan accepts every program. A declined
program stays on bytecode. Without `groupBy`, each selected program is a
separate preparation. Inspection runs neither callback. Restore captures
the selectors once, visits programs in saved order and prepares groups in
order of first accepted member. Keys can be strings or numbers. Source
compilation and compiled-file loading still install one program at a time,
checking `when` before compilation and never grouping across initializers.

A `GroupBackend` implements `compileGroup(graphs, world, linkage)` for an
ordered, nonempty set of checked programs. It returns one independently
closable executable per graph, each describing the full image's byte size.
The native implementation checks each program's sites, lowers all selected
functions together and runs one Mid plan on the resulting module. It
translates each pool's local entry index into its range of exports. New
definitions can supersede individual members while saved closures still
use their original code. `describe().native` counts each linked image and
its bytes once. Any surviving member keeps the entire library resident.
Use separate compilation for programs with independent edit lifetimes.

### Reusing compiled code across launches

Supply a [Run window store](../../packages/run/README.md#reusing-a-native-window-between-processes)
as the linker. This example restores a trusted image with a saved entry and
application definitions under `/application/`. The example needs no external
services. A system that uses ASDF must also [reattach its services](#reattaching-asdf-services-to-an-image).

```ts
import { native, onInstall, restore } from '@go-go-golems/ctk-common-lisp';
import { windowStore } from '@go-go-golems/ctk-run/window';

function start(bytes: Uint8Array, directory: string, buildId: string, budgetBytes: number) {
  const products = windowStore(directory, buildId, budgetBytes);
  const compiler = native(products.link).stack(65536 / BigInt64Array.BYTES_PER_ELEMENT);
  const policy = onInstall(compiler)
    .when(unit => unit.file.startsWith('/application/'))
    .groupBy(unit => unit.file);
  console.log(policy.describe(), compiler.help(), products.describe());
  const app = restore(bytes, s => s.use(policy));
  try {
    app.start();
    console.log(app.describe().native, products.describe());
  } finally {
    app.close();
  }
}
```

The stack budget here is one 64 KiB Mid memory page in 64-bit words. It is
independent of the on-disk budget. Calling `describe()` runs no selector and
opens no native code. A product hit still requires image validation, lowering,
Mid optimization and linking a private mapping. `app.close()` releases that
mapping. A later process can reuse the published product.

Use this option on Linux with procfs and a private directory controlled by
the deployment owner. Every writer must be trusted to publish executable
code. Keep it outside the Lisp filesystem. The deployment must change
`buildId` when the compiler, toolchain, calling convention or runtime layout
changes. Use `nativeWindow` when a private store is unavailable. The
[combined receiver](../../ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/21-combined.mjs)
exercises reuse, a changed build, debugging, collection and redefinition.

### Inspecting a backend

To inspect a compilation without installing a definition, extend the form's graph.
Here only call-site specialization is enabled. `specialize(() => false)` selects
general native lowering throughout.

```ts
import { bytecodeCompiler, native, reader, Session } from '@go-go-golems/ctk-common-lisp';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const plan = mid.standard.derive('inspect').observe(e => console.log(e.name));
const target = native(nativeWindow).plan(plan)
  .specialize(c => c.kind === 'call')
  .doc(c => ({ summary: 'Use the ' + c.params.plan + ' plan.' }))
  .observe(e => console.log(e.id, e.entry, e.pc, e.op));
const s = new Session();
const input = reader(s.world, '(defun next (x) (values (1+ x) x))');
try {
  const form = input.read()!;
  const g = target.extend(bytecodeCompiler(s.world, form), s.world);
  console.log(g.stages().describe()); // passive
  console.log(g.get('sites').functions[1].layout); // selects guards
  console.log(g.get('mid').module.exports); // runs the plan, no linking
  s.use(target).evaluate(form); // executes a fresh linked unit
} finally {
  input.close();
  s.close();
}
```

- `flow` records ordinary and nonlocal edges, packet depths and active and live bindings.
  `kernel` optionally proves an integer interval for a pure arithmetic definition.
  `sites` assigns a [frame layout](src/world/native-frame.ts) and selects eligible guards.
  `transfers` identifies the resume positions that request a service immediately.
  Other entries list the arguments, lexical slots, function cells and packet primaries
  the native code can read before the next request. The [input analysis](src/world/native-transfer.ts)
  stops at unconditional services. The machine retains the full activation for GC and debugging.
  A failed kernel guard enters the ordinary generated body. A failed call guard invokes
  the already evaluated callable with the original operands.
- Case-sensitive character predicates compare Unicode scalar values in ordinary generated code,
  restartable loops and packed calls. The [guard](src/world/native-arithmetic.ts) checks every
  argument, even after a false relation. Case folding and all-pairs `CHAR/=` with three or
  more operands use the ordinary primitive.
- On ordinary entry, `SCHAR` and `SVREF` can use a [checked element](src/world/native-reads.ts)
  copied from a simple string or general vector. The transfer plan follows straight-line
  arguments, lexical values, literals and incoming primary values. It can use a vector
  element as the receiver of another read. Each invocation rechecks storage and the
  fixnum index. The generated guard compares both operands at the actual call. Unsupported
  storage, unpredicted branches, changed function cells and invalid indices retain the
  ordinary call. Inspect `g.get('sites').functions[i].layout.reads` for the map of PCs
  to frame offsets. A root with projected reads stays on the ordinary frame protocol.
- `specialize` receives a `Specialization` once per candidate at build time. A `'call'`
  describes the original operator at a single PC. A `'kernel'` has an interval
  proof. A `'loop'` describes a complete [private loop](src/world/native-loop.ts)
  by its function index, number of reachable `points`, guarded `calls`,
  distinct Lisp `helpers` and `backEdges`. The decisions are independent. For example,
  `native(nativeWindow).specialize(c => c.kind !== 'loop')` retains ordinary
  call specialization while disabling the whole-loop optimization.
  Inspect `g.get('sites').functions[i].loop` to see a selected summary.
- A selected loop carries direct lexical values and fixed-width result packets
  in Mid until completion. It can implement local `GO` and `RETURN-FROM`,
  including nested loops. It declines heap writes, escaping locals, cleanup
  and calls without a proof. Calls can use the checked [primitive set](src/world/native-arithmetic.ts)
  or the [integer kernel](src/world/kernel.ts) of an already installed fixed-arity
  Lisp definition. The latter checks its actual closure, original operators,
  pending activation, observers and input interval. An eager forward call
  with no definition stays ordinary. New bindings apply even to old callers.
  Use `native(nativeWindow).specialize(c => c.kind !== 'loop' || !c.helpers)`
  to keep local loops while excluding loops that require helper proofs.
  Pass the current backend's `linkage` as the third argument to `extend`
  to inspect these candidates. A standalone graph has no live definitions.
  A successful invocation publishes the final locals and result once at `done`.
  Failed callee, tracing, numeric or iteration guards continue with the original
  arguments at PC zero. The speculation budget covers one full character range
  (1,114,112 backward transfers). Ordinary execution has no such limit.
  Both whole-function optimizations report `event.kernel` as 1 on completion
  or −1 on rejection. `fast` and `steps` count ordinary generated operations.
- `NativeLink(program, words)` produces a synchronous target with `bytes`,
  `invoke(index, frame)` and `close()`. It may borrow only the indicated prefix of the
  signed 64-bit array during that call. The [test linker](test/native-web.ts) runs
  the same Mid on WebAssembly for independent comparisons.
- A trusted [Backend](src/world/backend.ts) implements `compile(graph, world, linkage)`.
  The third argument is a `Linkage` replacing the earlier primitive-only callback.
  `linkage.resolve(name)` borrows the currently installed Lisp definition (closure
  identity, lambda index, verified Core and bytecode) for analysis. It performs no activation.
  `linkage.matches(name, current)` checks the original primitive and tracing state.
  Supply an expected closure as the third argument to check that target instead.
  A pending entry plan, tracing or an executable with observable effects rules out
  substitution. A backend can set `substitutable: true` only if replacing a call
  by its proved result preserves all effects. A native request observer prevents
  this. Image restoration registers all pools before any eager linker runs.
  The backend returns an executable for the unit or leaves it on the VM. `resume(id, activation)` publishes the changed slots and
  packet prefix, then reports the operation to perform. `observe` runs after publication
  and before that service. Exceptions use the current cleanup stack.
- `session.describe().instructions` counts VM instructions. `native` counts entries,
  logical regions, physical `invocations`, direct steps, successful guarded calls, misses, kernel outcomes, requests
  by operation, Lisp words transferred, linked and released units and image bytes.
  Each region issues one request. If the first instruction must enter the machine,
  the observer still runs and `event.invoked` is false. No scratch data moves.
  The timing of a workload depends on the cost and frequency of its machine operations.
  Wrap compilation or loading in `tk.instrument` to see `cl.read`, `cl.expand-head`,
  `cl.verify-bytecode`, `cl.verify-sites`, graph stages, Mid passes and link stages.
  Use a separate uninstrumented run for elapsed times.
  See [mixed calls](test/native-machine.test.ts) and [guard tests](test/numeric.test.ts).

### Bounded native calls

The opt-in native stack keeps an activation's live values in a checked word array.
It supports local recursion, calls to independently linked Lisp closures and
short runtime operations. A [continuation](src/world/native-continuation.ts) identifies
the verified successor of a waiting call, the packet that receives its results
and the caller's live prefix. A packet carries its count, including zero.

```ts
const page = 65536 / BigInt64Array.BYTES_PER_ELEMENT
const backend = native(nativeWindow).stack(page)
const session = new Session().use(backend)
session.evaluate('(defun head (pair) (car pair))')
session.evaluate('(defun adjust (f pair) (1+ (funcall f pair)))')
session.evaluate("(adjust #'head '(41))") // 42
const counters = session.describe().native
session.close()

// Select plans with local push capacity. This also excludes single-record peers.
const localCalls = native(nativeWindow).stack(page)
  .specialize(site => site.kind !== 'stack' || site.capacity > 1)
const help = localCalls.help()
```

`stack(words)` limits the occupied frame space across a chain in 64-bit words.
The default is zero. Ordinary transfer fields, guards and control metadata take
additional space. The [planner](src/world/native-stack.ts) offers one `'stack'` site per
eligible function with the member count, capacity in frames and total window words.
A function must have required parameters only. A segment root may be anonymous and
carry captures. Local pushes require a capture-free named member. Loop, kernel
and projected element plans keep their existing entry protocols. A region observer
disables the stack.

A local push stays in one invocation. Once the generated program stops at a call,
the [machine](src/world/machine.ts) supplies three optional capabilities through
[Linkage](src/world/backend.ts). `binding` reads a resident dynamic or global value
without forcing a deferred initializer. `entry` resolves the evaluated closure to
its live unobserved executable. `service` admits a specific installed procedure.
A direct call or the original `FUNCALL` can enter a separately bound function
with its actual captures. Each callee borrows its own scratch array. This also
works for distinct programs in one linked group. A local group may include an
uncompiled, capture-free callee only when `resolve` proves it is `bytecodeOnly`.

The current trusted services are `CAR`, `CDR`, `NTH`, `CONS` and `CTK:STRUCTURE-REF`.
An allocating service publishes a lazy root provider for the duration of that call.
If collection runs, the same walker supplies the exact live words and the machine
takes over after the call. A failed service delivers its fault once. Unsupported
operations, exhausted space, unavailable callees, tracing and other failed guards
also return control to the machine. It restores the complete live chain before
arbitrary effects or inspection. See the [native and WebAssembly tests](test/native-stack.test.ts)
and [storage-pressure cases](test/storage-pressure.test.ts).

Read `session.describe().native` before and after a workload. The counters accumulate
for the lifetime of the session.

- `stackRuns` counts chains and `stackCalls` counts successful Lisp pushes in them.
  `stackPeers` counts pushes to other bindings and `stackRedirects` counts admitted
  `FUNCALL` redirections.
- `stackServices` counts trusted runtime calls attempted, `stackFaults` their faults
  and `stackResumes` generated reentries after receiving a peer or service result.
  `invocations` counts all physical window invocations, including these reentries.
- `stackPeak` measures maximum chain depth. `stackPublished` counts all frames
  materialized at handoff, including the root. `stackFull` counts capacity, borrow
  and work-limit exits. `stackScans` counts demands on private root providers.

Measure the result on the intended workload. A service inside deep recursion may
avoid rebuilding many frames. An immediate handoff can add planning, packing and
publication costs without eliminating any machine work.

## Closed Mid compilation

Compile [a source file](examples/bindings.lisp) or an expression with `compileSource`. Run the following from a Node ES module with `--conditions=ctk-source`. The compiler uses the same Mid calling convention for both entry points.

```ts
import { compileSource } from '@go-go-golems/ctk-common-lisp';
import { instantiate } from '@go-go-golems/ctk-run';

const compiled = compileSource(`
  (defun main (x)
    (multiple-value-bind (a b c)
        (values x (incf x))
      (values a b c x)))`);
const machine = instantiate(compiled.program);
compiled.decode(machine.invoke('run', compiled.encode(9n)));
// { values: [9n, 10n, 'NIL', 10n], specials: {} }
```

The source reader accepts trusted single-package input, semicolon comments, parentheses, unescaped ASCII names, keywords, decimal integers, quoted atoms, nested or dotted lists, characters and string literals. Names and entry points fold ASCII letters to uppercase. The closed compiler
and live reader share [character names](src/world/characters.ts), including
the `U+` spelling for unnamed non-graphic characters. A module contains fixed-arity `defun` definitions and `defparameter` declarations with literal initial values. Use `compileSource(text, { file, entry })` for a named file and entry point. The default entry is `main`. A final expression becomes a zero-argument entry, so `compileSource("(values 1 :ok)")` works directly.

| Area | Supported source |
|---|---|
| Values | Integers, `nil`, `()`, `t`, quoted symbols and keywords, `values`, `multiple-value-bind` and `multiple-value-prog1` |
| Integer operations | `+`, `-`, `1+`, `1-`, binary `=` on integers and predicates `numberp` and `integerp` |
| Lists | `cons`, `list`, `list*`, `car`, `cdr`, the composed selectors through four levels, `first` through `tenth`, `rest`, `append`, `copy-list`, `length`, `reverse`, `push` and `pop` on variable places, and `multiple-value-list` |
| Predicates | `atom`, `consp`, `listp`, `endp`, `symbolp`, `eq`, `eql`, `equal`, `equalp` and `tree-equal` with the default comparison |
| Control | `if`, `cond`, `when`, `unless`, `and`, `or`, `not`, `null`, `progn`, `prog1` and `prog2` |
| Variables | `let`, `let*`, `setq`, `setf`, `incf` and `decf` on ordinary variable places. A declared special uses its dynamic binding. Other variables are lexical. |
| Transfers | Direct calls, `block`, `return`, `return-from`, `catch` and `throw` with literal symbol tags, and `unwind-protect` |

Arguments supplied by the host are integers. Every integer and arithmetic intermediate must fit signed 63 bits. Even source words denote integers. Odd words distinguish interned symbols, cons cells, characters and strings by tag. The decoder returns integers as bigint and symbols as uppercase strings, including `'NIL'` and `':OK'`. Only NIL is false. Ordinary operands take a primary value, substituting NIL if the producer returned no values. The final form of a sequence can return any supported count. Every transfer must have a live destination. Use distinct parameters that are disjoint from declared specials. User-defined reader macros, package qualifiers, declarations, general macros and destructive changes to cons cells are outside this subset.

## Characters and strings

The [text example](examples/text.lisp) constructs a fresh string, changes a character, then compares the result with a copy. Character syntax includes single scalar values such as `#\x`, `#\;` and `#\🦉` and the names Space, Newline, Linefeed, Tab, Return, Page, Backspace and Rubout. In string literals a backslash quotes the next character literally. Newlines may occur inside the quotes. String indices count Unicode scalars.

```ts
const text = compileSource(String.raw`(values 'a #\a "a" (string/= "aBc" "abc"))`);
const instance = instantiate(text.program);
const output = instance.invoke('run', []);
text.decode(output, instance.mem0().dv).values;
// ['A', { character: 'a' }, { string: 'a' }, 1n]
```

| Operation | Supported domain |
| --- | --- |
| Character predicates and conversions | `characterp`, `character` on character designators, `code-char`, `char-code`, `char-int`, `digit-char` and `digit-char-p` with radix 2 through 36 |
| ASCII classification and case | `alpha-char-p`, `alphanumericp`, `graphic-char-p`, `standard-char-p`, `upper-case-p`, `lower-case-p`, `both-case-p`, `char-upcase`, `char-downcase` |
| Strings | `stringp`, `simple-string-p`, `string` on strings, symbols and characters, `symbol-name`, `make-string` with `:initial-element` and character `:element-type` declarations, `char` and `schar`, including `setf` on fresh strings |
| Sequences | `length`, `reverse`, `copy-seq` and `subseq` on strings and proper lists |
| ASCII transformations | `string-upcase`, `string-downcase`, `string-capitalize` with optional `:start` and `:end` |
| Relations | Both `char` and `string` support the suffixes `=`, `/=`, `<`, `<=`, `>`, `>=` and the ASCII case-insensitive variants `-equal`, `-not-equal`, `-lessp`, `-not-greaterp`, `-greaterp` and `-not-lessp` |

Character comparisons take one or more arguments. String comparisons take two string designators and optional `:start1`, `:end1`, `:start2` and `:end2`. End bounds are exclusive and NIL means the length. A successful string ordering or inequality predicate returns the index in the first string. `equal` compares string contents, `equalp` ignores ASCII case and default `tree-equal` uses `eql` on leaves. Use valid scalar codes, argument types and index ranges. Initialize character positions before reading them. This profile provides simple strings with a fixed length. Literal and symbol-name storage is read-only. The host supplies integer arguments and observes strings as objects with a `string` field and characters as objects with a `character` field.

## Observing list results

Pass the memory view after invocation if a result or special contains a pair or string. The decoder copies the cells, preserving sharing across one observation. Decode before the next invocation resets the allocation pointer.

```ts
const lists = compileSource("(let ((x '(a . b))) (values x (cons 1 x)))");
const vm = instantiate(lists.program);
const raw = vm.invoke('run', []);
const { values } = lists.decode(raw, vm.mem0().dv);
// [{ car: 'A', cdr: 'B' }, { car: 1n, cdr: { car: 'A', cdr: 'B' } }]
// The second cell's cdr is the first cell.
```

Quoted lists live beyond the first memory page. New cells occupy two words each after the literal image. Calls may return shared tails, and every execution of `cons` allocates a distinct pair. In this subset `eq` and `eql` compare identity, while `equal`, `equalp` and default `tree-equal` compare recursively. `car` and `cdr` accept pairs and NIL. For list arguments, `length`, `reverse`, `endp` and all but the final argument to `append` require proper lists. A final `append` argument can be any supported value. `copy-list` preserves a dotted tail. Recursion, including list traversals, must fit the shadow stack. The [pairs example](examples/pairs.lisp) projects results into scalars for native hosts.

The [source ticket](../../ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/index.md) documents the representation, control tests and evidence. The regular workspace tests require a Linux x86-64 or AArch64 host with a C compiler for the native check.

## Working with resolved forms

This private workspace implements the integer and control subset from [CTK-CL-002](../../ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits/index.md). The input is a trusted, resolved program represented by [TypeScript forms](src/forms.ts). Each definition becomes a separate Mid function. The compiler returns its verified Mid program and a decoder for the exported observation vector.

```ts
import { compile } from '@go-go-golems/ctk-common-lisp';
import { instantiate } from '@go-go-golems/ctk-run';

const { program, decode } = compile({
  entry: 'outer',
  specials: { '*seen*': 0 },
  functions: [
    { name: 'outer', params: ['x'], body:
      ['catch', ':done',
        ['unwind-protect', ['call', 'leave', 'x'], ['setq', '*seen*', 'x']]] },
    { name: 'leave', params: ['y'], body:
      ['throw', ':done', ['values', 'y', ['+', 'y', 1]]] },
  ],
});
const instance = instantiate(program);
decode(instance.invoke('run', [41n]));
// { values: [41n, 42n], specials: { '*seen*': 41n } }
```

## Resolved ABI domain

- Declare an entry name, fixed-arity definitions with distinct lexical parameters, and integer initializers for every special. Names are resolved identities represented by strings. Parameters and specials must be disjoint. A tag is a keyword such as `:done`.
- A scalar is an integer, a parameter or special reference, or binary `+` or `-` on scalars. Use safe integer literals or `bigint` and pass arguments as `bigint`. All intermediates must fit signed 64 bits.
- Forms support `values`, direct `call`, `if` with an integer `=` test, single-variable `let`, `setq`, `bind` with an explicit missing-word default, `catch` and `throw`, and the two-form variants of `progn`, `multiple-value-prog1` and `unwind-protect`. Calls and assignments take scalar operands. Every transfer must target a live binding.
- Execution is single-threaded. Frames, argument arrays, special and tag state, and result areas share one 64 KiB page. Programs must fit the shadow stack and host call depth. List-enabled programs allocate pairs above that page. Packages, closures and a collector are outside this milestone.

Each call to `run` starts with the declared initial bindings. The decoder reports all returned integers, including a possible empty sequence, plus the final values of the specials. The host vector contains a count, a payload padded to the largest producer in the program and the final specials in declaration order. Internal functions use a caller-owned area and return a single active destination token. A cleanup that completes normally leaves the pending area alone.

See [the shared fixture](test/transfer.ts) and [tests](test/transfer.test.ts) for nested exits, recursive activations and observable cleanup effects. [The implementation report](../../ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits/design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md) gives gate commands for the regular workspace and the SBCL differential experiment.

The [ANSI coverage notes](test/ANSI.md) explain how the full inventory distinguishes original source checks, specialized helper comparisons and the historic translated cases.

## Inspect resolution and layout

`compiler(text, { file, entry })` builds a demand graph for the source domain. `resolvedCompiler(forms)` accepts trusted resolved forms and produces a raw i64 decoder. Each uses the same layout calculation and verified emitter. The batch functions `compileSource` and `compile` demand the respective `mid` endpoints.

```ts
import { compiler } from '@go-go-golems/ctk-common-lisp';
import { instantiate } from '@go-go-golems/ctk-run';

const g = compiler('(defun main (x) (values x (list x)))');
const plan = g.get('layout'); // capacity 2. No code has been emitted.
const app = g.get('mid');
const vm = instantiate(app.program);
const raw = vm.invoke('run', app.encode(9n));
const observed = app.decode(raw, vm.mem0().dv);
```

The `resolved` stage keeps each literal with its atom table. The source graph's `raw` stage returns the verified program and the decoder of its count, raw values and special cells. The `mid` stage adds the host codec. Retrieve the current memory view **after** invocation because allocation can grow memory. Decode before the next invocation reuses the arena. A single decoder preserves sharing across returned values and special cells.

Use `g.set('entry', 'other')` to select another definition. Replacing `source`, `file` or `entry` triggers fresh resolution on the next demand. Keep cached values read-only. Rebuilding a literal image with symbol names leaves the cached literals unchanged.

## Persistent worlds

Use [World](src/world/world.ts) for successive forms in the same process. Each world owns a
[Heap](src/world/heap.ts), a readtable, packages and distinct value and function cells. The
closed Mid entry points above keep their original per-invocation representation. Never pass
an encoded word between them or between worlds.

```ts
import { Heap, World } from './src/index.ts';

const w = new World(new Heap({ stress: true, verify: true }));
const shop = w.makePackage('SHOP', 'S');
const rate = shop.intern('RATE');
shop.export(rate);
w.current.use(shop);
const cell = w.symbol(w.intern('RATE')).value;
cell.set(w.heap.string('standard'));
const old = w.retain(cell.get());
cell.set(w.heap.string('discount'));
w.heap.collect();
console.log(w.heap.text(old.get()), w.heap.text(cell.get())); // standard discount
old.release();
```

`packages().describe()` lists canonical packages and their relationships. `package(name)`
also accepts nicknames. Strings passed to package operations preserve case. The 978 standard
external names in [names.ts](src/world/names.ts) establish symbol identities independently
of available definitions. Use `cell.bound` to distinguish the unbound state from NIL and
`cell.version` to track redefinition. Every present package entry owns its symbol, even after
removal from the home package. Uninterned names, their definitions and their property lists
are collectible, including cycles. Use `world.retain(word)` across allocation when a host
variable is the only owner of a symbol or heap object. Release it when finished. A low-level
compiler graph borrows the reader's occurrence and generated values. Keep its reader open
on that form until the last stage is consumed. The next `read()` releases the previous form.
Construct symbols through `World` and cells through their symbols. See the
[collector review](../../ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/design-doc/01-reviewing-the-compiler-and-runtime-after-recovery-became-programmable.md) and the [world guide](../../ttmp/2026/12/14/CTK-CL-007--persistent-common-lisp-world-and-definition-cells/design-doc/01-object-identity-and-definition-lookup-in-a-live-lisp-world.md).

Heap handles are stable across compaction. Dense slot numbers and word offsets
are private to the collector. `w.heap.describe()` reports object counts and
arena words. Side tables, tracing scratch and native code also occupy memory.

A Node host can opt into the [native field scanner](src/node-heap.ts) when
it repeatedly collects substantial live data. It builds a Node addon on
first use with Run's C toolchain. The standard `Heap` stays portable. Both
collectors use the same metadata callbacks, weak references, compaction and
recovery protocol. Either can run with the VM or the native executor.

```ts
import { Session, World } from '@go-go-golems/ctk-common-lisp';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';

const session = new Session(new World(new NativeHeap()));
try {
  session.evaluate('(defparameter *data* (list 10 20 30))');
  console.log(session.world.heap.collect().objects);
  console.log(session.world.heap.describe().usedWords);
} finally { session.close(); }
```

Include the first-use cost when choosing a collector. See the
[matched measurements](../../ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/reference/01-storage-experiment-controls-and-adoption-decision.md)
for the measured tradeoff and scope.

### Recovering from a bounded Lisp heap

Pass `maxWords` to `Heap` to cap the Lisp arena. Each object costs one header word
plus its payload. A pair costs three words. The limit includes library code and live
data. Pick a budget that accommodates the loaded program and its recovery space.

```ts
import { Heap, Session, World } from './src/index.ts';

function allocate(budget: number, length: number) {
  const w = new World(new Heap({ maxWords: budget }));
  const s = new Session(w);
  try {
    s.evaluate(`(defun attempt (n)
                   (handler-case (progn (make-array n) :ok)
                     (storage-condition (c) (type-of c))))`);
    const { heap, recoveryWords } = s.describe();
    const [result] = s.call(w.intern('ATTEMPT'), w.heap.integer(BigInt(length)));
    return { outcome: w.symbol(result).name, ordinaryWords: heap.maxWords - recoveryWords };
  } finally {
    s.close();
  }
}
```

An initialized bounded `Session` prepares one reservation. Each outer Lisp call
activates it until control returns to the host. Between calls the host can use
the full heap. The allowance reported by `session.describe().recoveryWords` is
44 words, measured across handler, restart, debugger and native callback paths.
An additional two-word condition record is part of the ordinary live set.
The session's temporary roots keep this record alive across calls until host
disposers have run, including when a disposer throws during shutdown.
An unlimited session reports zero protected words. The
[measurement guide](../../ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md)
explains the measurements and ownership.

If a request still exceeds ordinary capacity after collection, handlers can see a
`STORAGE-CONDITION` while their dynamic bindings are active. It is a subtype of
`SERIOUS-CONDITION` and a sibling of `ERROR`. A handler can transfer to a caller
or choose a restart. An earlier store remains visible. The allocator never retries
the operation. The condition object can be shared by successive refusals in one
session. Saving it in user state preserves that value. Restoring an image derives
the new allowance and service record from the destination world.

Keep recovery small. Nested calls and protected cleanup share the remaining words.
A second allocation that exceeds the hard cap during delivery produces the host
diagnostic `heap word limit exceeded`. Once the selected exit reaches its destination,
the session can protect the next allowance when there is space for both the current
continuation and the next recovery. A new outer call starts with the ordinary limit.
A bare heap, bootstrap, top-level reading before execution and host memory exhaustion
have no such live recovery service. This option does not constrain process RSS.
