---
Title: Reading and printing live Common Lisp objects
Ticket: CTK-CL-009
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/read.ts
      Note: Existing whole-file reader
    - Path: repo://apps/common-lisp/src/resolve.ts
      Note: Existing resolver and literal handoff
    - Path: repo://apps/common-lisp/src/world/printer.ts
      Note: Iterative graph printer
    - Path: repo://apps/common-lisp/src/world/reader.ts
      Note: Live cursor, source evidence and graph construction
    - Path: repo://apps/common-lisp/src/world/readtable.ts
      Note: Trusted macro callbacks
    - Path: repo://apps/common-lisp/test/reader.test.ts
      Note: Stress and graph fixtures
    - Path: repo://apps/scheme/src/write.ts
      Note: Two-pass rendering precedent
    - Path: repo://ttmp/2026/12/14/CTK-CL-009--common-lisp-reader-and-printer/scripts/02-replay.mjs
      Note: Data-only registry replay
ExternalSources: []
Summary: Live object construction, programmable syntax, source evidence and readable graph printing.
LastUpdated: 2026-12-14T23:21:00.004764363-05:00
WhatFor: ""
WhenToUse: ""
---

# Reading and printing live Common Lisp objects

## Reading a file whose meaning changes as it loads

A Common Lisp loader reads an object, processes it and only then asks for the next object. On the first call it might receive a request to change the current package. On the second call a name such as `X` must resolve in that new package. A package stores symbol identities under names. Resolving the name in advance could bind a later definition to a different symbol.

This guide explains the reader, programmable syntax and printer for the persistent world in CTK-CL-008. CTK-CL-010 consumes the result during compilation. Processing a package declaration is a loader operation. We can test the boundary today by setting the current package between two reads. In this guide, interfaces under `src/world` describe the implementation through commit `7a0ad4d`. References to the earlier compiler describe commit `6c90fb0`.

### What a read produces

Imagine that the source is `(x x)`. Each `x` is a use of the same symbol, so comparing the two Lisp values should succeed. Yet a compiler diagnostic about the second use must highlight the second character occurrence. We need both an object and evidence about the syntax that produced it.

```text
source      ( x   x )
offset      0 1 2 3 4         UTF-16, end excluded

occurrence  [0,5)
             +-- [1,2) ----+
             +-- [3,4) ----+----> symbol X
                                    ^    ^
object       pair(car, cdr) --------+    |
                         +-- pair(car, NIL)
```

A **word** is the runtime's signed 64-bit representation of a Lisp value, carried in TypeScript as a bigint. Some words represent values directly, for example small integers. Others identify a symbol owned by a world or an object managed by the world's heap. A **root** tells the heap that an object must survive garbage collection. Holding a bigint in JavaScript alone does not register a root. A pair is a heap object with two fields named car and cdr. A proper list is a chain of pairs ending in the symbol NIL. A dotted list has an explicit final cdr. The object graph can contain cycles. An **occurrence** records one source use and the words and ranges of its written components. It is always a finite tree.

### What the existing compiler establishes

Follow `apps/common-lisp/src/resolve.ts` to `read(text, file)` in `read.ts`. It scans the whole file into tokens, constructs nested arrays of datums, uppercases symbol spellings and stores line and column strings. In `'(x . x)` the reader inserts a QUOTE head, and the array for the argument contains a marker for the dot. During resolution, `Atoms.literal` in `atoms.ts` interns the spelling and writes the pair into the literal image. `emit` in `index.ts` places that image into a Mid program. This is a sensible representation for a closed compilation unit. It lacks the live package lookup, collection roots and reader callbacks needed between forms. The existing source entry point continues to serve the closed compiler while the persistent compiler consumes occurrences directly.

The pinned inventory in CTK-CL-006 records the **first** observed blocker per registered expression. [The counting script](../scripts/01-blockers.sh) produced [this baseline](../sources/baseline.txt).

| Historical blocker | Rows | What to test independently |
| --- | ---: | --- |
| Dispatch or function handling | 3,720 | Read function quote, then separately resolve the function |
| Dispatch | 2,194 | Distinguish vector, character, label and other dispatch syntax |
| Number or symbol | 804 | Preserve escaping before classifying a token |
| Backquote | 564 | Keep nested comma depth distinct from evaluation |
| Package | 74 | Check internal and external identities |
| Radix | 28 | Check exact integers and ratios |
| Other reader classifications | 45 | Inspect each residual diagnostic |

These 7,429 rows out of 21,829 are a priority signal. A successful read says nothing about the corresponding compiler, standard library, test harness or expected values. See [ANSI coverage notes](../../../../../../apps/common-lisp/test/ANSI.md) for the difference between translated examples and original expressions.

## Supported input and responsibilities

The input is a finite Unicode string containing zero or more forms in an existing world. Offsets refer to the original JavaScript string, including both units of a surrogate pair and both characters of CRLF. The scanner advances a character at a time. Readers accept these constructs.

- Whitespace, semicolon comments, nested block comments, strings with backslash quoting and character names.
- Symbols with single-character and multiple-character escapes, package qualification, keywords and fresh uninterned names. Case modes are upcase, downcase, preserve and invert.
- Proper and dotted lists, quote, function quote and nested backquote with comma, comma-at and comma-dot. Backquote yields CTK::QUASIQUOTE and the corresponding CTK::UNQUOTE, CTK::UNQUOTE-SPLICING or CTK::UNQUOTE-NSPLICING marker for the expander.
- Exact decimal integers, ratios, radix rational syntax, finite single and double floats and complex numbers. Short and long markers use the available single and double representations respectively.
- Vectors, bit vectors, numeric length prefixes, object labels and circular references within one form.
- Feature selection by keyword and by AND, OR and NOT expressions. A skipped form must be consumed without package lookup or label publication.
- Trusted host macro characters and dispatch callbacks. Read-time evaluation via `#.` is disabled. The default reader does not execute code supplied as text.

The printer accepts the corresponding world objects. Readable output targets the standard readtable and the current package with the same package definitions. Fresh uninterned names acquire new identity on a second read, while repeated uses within the result must remain shared. Closures and runtime cells have no readable source representation here. A custom macro may consume arbitrary text, so the printer reproduces the object, not that macro's spelling.

Source is a resource boundary. A short decimal prefix can request a vector much larger than the input and every nested macro call can consume host stack. Check numeric dispatch lengths **before** allocating padded vectors or strings. Reject unbounded expansion, malformed delimiters and excessive nesting at the reader. A host importing untrusted files must also bound the input before building the JavaScript string, use a fresh world to limit retained names and refrain from installing untrusted callbacks. The reader exposes no evaluator.

The host implementation budgets a total of 8,192 implicit padding fields per form, or a smaller explicit heap word budget. This limits unrequested payload expansion to one 65,536-byte linear-memory page at eight bytes per word. A written element needs no padding budget. This limit bounds extra payload, excluding headers, host metadata and the ordinary cost of the written source.

The host cursor uses recursive calls for nested forms and macros. The depth limit is 256 simultaneous object reads, including the outer read. The [boundary test](../sources/reader-cases.txt) exercised a chain of 255 callbacks plus a leaf in both Gate modes and observed an ordinary nesting refusal when adding one more callback. The largest delivered occurrence depth in the pinned replay was 33. The budget leaves room for parser work that does not appear in the final occurrence tree. It is a tested host policy, not a language limit or a guarantee for arbitrary host callbacks.

## The public contract

The following TypeScript examples use the application entry point. The field names also define what the compiler can consume. The spelling of a symbol remains a world lookup. No string key substitutes for its identity.

```ts
import { World, printer, reader } from '@go-go-golems/ctk-common-lisp'

const w = new World()
const input = reader(w, '(x x) x', 'session.lisp')
try {
  const first = input.read()!
  const [a, b] = first.children
  console.log(a.value === b.value, a.start, b.start)  // true 1 3
  console.log(printer(w).print(first.value))          // (X X)
  w.current = w.makePackage('SECOND')
  console.log(input.read()!.value === a.value)       // false
} finally {
  input.close()
}
```

The object `a` above refers to an interned symbol. For heap objects protect the old form with `w.heap.scope(keep => ...)` before the next read when retaining it. A compiler retaining only the value registers it in its own root set. A compiler retaining the entire source tree also protects words mentioned only in child occurrences. For example, canonicalizing a complex with zero imaginary part can discard the input pair from the runtime value.

```ts
interface Occurrence {
  readonly value: Word
  readonly file: string
  readonly start: number
  readonly end: number
  readonly children: readonly Occurrence[]
  readonly tail?: Occurrence
}
```

The top-level `read()` returns one occurrence or `undefined` at end of input. A padded vector such as `#4(A B)` has two written children and four runtime elements A, B, B, B. List children contain the written elements and `tail` records an explicit dotted tail. For `'x` the generated head spans the quote and the second child spans `x`. A definition `#n=` includes its label in the range and keeps its body's children. A reference `#n#` is a leaf. Do not traverse the heap to reconstruct source locations.

### Extending syntax and inspecting it

A readtable is the mutable definition of character behavior. The world owns its default. A reader can select an independent copy. Configuration only installs trusted functions. Reading calls them synchronously after consuming their prefix. An ordinary macro receives the reader and its character. A dispatch macro also receives an optional decimal prefix. The callback may consume another object in the same read, return a word, return an occurrence or decline to produce an object by returning `undefined`.

```ts
const table = w.readtable.copy()
  .macro('@', r => r.next())
  .dispatch('!', (r, _ch, count) => r.world.heap.integer(BigInt(count ?? 0)))
  .doc(({params}) => ({summary: 'Local syntax in ' + params.caseMode + ' mode'}))

const local = reader(w, '@#7!').using(table)
const description = table.describe()
const help = table.help()
try {
  console.log(printer(w).print(local.read()!.value)) // 7
} finally {
  local.close()
}
```

The reader consumes @ at offset zero. Its callback calls `next()` at the sharpsign. Dispatch consumes the digit 7 and subcharacter ! and invokes the registered callback with 7. The resulting integer spans the whole macro invocation at the outer level.

Inspection reads metadata and the optional documentation callback. It never runs macro functions. `next()` reads recursively with the enclosing labels and roots. Calling the top-level operation from a callback would reset the state of that form. The application uses `Documented` from `@go-go-golems/compiler-toolkit` for `doc` and `help`, as defined in `packages/toolkit/src/docs.ts`.

| Owner and file under `apps/common-lisp/src/world/` | Key API | Responsibility |
| --- | --- | --- |
| `world.ts` | `current`, `readtable`, `package`, `intern`, `keyword`, `uninterned`, `symbol`, `cl` | Name lookup and identity |
| `heap.ts` | `roots`, `scope`, `allocate`, `cons`, `set`, `get`, `kind`, `length` | Protected, stable runtime words |
| `readtable.ts` | `copy`, `macro`, `dispatch`, `case`, `describe` | Reader definitions |
| `reader.ts` | `reader`, `using`, `features`, `read`, `next`, `peek`, `take`, `close` | Cursor and lifetime of one form |
| `printer.ts` | `printer`, `print` | Graph discovery, names and rendering |

## Constructing a form

Use one cursor. At a token boundary a macro character selects behavior. During token accumulation only terminating macro characters stop the token. In particular, `#` can introduce a dispatch at the beginning and still occur inside a symbol. The [reader algorithm](https://www.lispworks.com/documentation/HyperSpec/Body/02_b.htm) and [dispatch syntax](https://www.lispworks.com/documentation/HyperSpec/Body/02_dh.htm) explain the distinction.

```text
reader.read()
   |
   +-- initialize per-form labels and protected words
   +-- consume whitespace and comments
   +-- select syntax from the active table
   |     +-- prefix        -> recursively read operand
   |     +-- opening paren -> read elements, allocate pairs from right to left
   |     +-- dispatch      -> optional decimal prefix, then subcharacter
   |     +-- token         -> number or package lookup
   +-- finish object links and occurrence values
   +-- retain result until next read or close
```

### Escapes, numbers and packages

Keep the escaped status of characters until after case conversion and package splitting. In `p:|a:b|` the first colon is a separator and the second is a literal character. In `|123|` the bars force a symbol even though the name is numeric. An empty escaped component is meaningful. In invert mode inspect just the unescaped letters. Uniform uppercase changes to lowercase, uniform lowercase changes to uppercase and mixed case stays unchanged.

For unescaped numbers use an exact bigint accumulator for radix digits. An integer such as `#16r10000000000000001` exceeds exact JavaScript Number precision. Pass numerator and denominator to `heap.ratio` so reduction and integer canonicalization remain heap responsibilities. Normalize float exponent letters only after recognizing a complete numeric token. `1+` is a symbol. Ask `heap.complex` to promote or reduce the two real components.

| Source | Action |
| --- | --- |
| `a` | Find or intern A in the current package, including inherited names |
| `:a` | Intern A in KEYWORD |
| `p:a` | Require that P exports A and return that symbol |
| `p::a` | Find or intern A in P |
| `#:a` | Allocate an uninterned A for this occurrence |

An inaccessible single-colon reference reports that the name is not external at its source location. It must never be implemented as an unconditional intern. Escape delimiters in the printer when a literal symbol name could be read as syntax or a number.

### Labels, roots and references

Consider `#1=(X . #1#)`. Reading the cdr encounters the label before the pair exists. Reserve the label while reading its definition. An unfinished reference can carry a protected temporary word. When the object is known, patch the fields and occurrence values that used the temporary. No temporary may appear in the delivered object.

```text
definition   #1=     reserve label 1
body         (X .    read interned X
reference    #1#     record a use of label 1
close        )       allocate P = pair(X, pending)
finish               replace pending with P
result               P.car = X, P.cdr = P
source               root.children[0] = X, root.tail = leaf(P)
```

Pseudocode for the handoff, omitting ordinary punctuation checks

```
read one form:
    release previous result roots
    establish fresh label map
    protect every allocation made during this form
    result = recursively consume one object
    resolve pending references in fields and occurrence leaves
    keep all delivered occurrence words live
    return result
```

A reference to a label outside the form fails at the reference. A definition consisting solely of a reference to itself has no object and fails when the definition closes. Reading [label definitions](https://www.lispworks.com/documentation/HyperSpec/Body/02_dho.htm) and [references](https://www.lispworks.com/documentation/HyperSpec/Body/02_dhp.htm) does not require an evaluator.

### Feature choices and callbacks

Default feature names are COMMON-LISP and CTK. Let `features(...names)` replace the set. Read a feature expression as keyword names and evaluate its boolean tree. For `#+ctk A #-ctk B` the first read returns A and the next consumes B without publishing a result. The false branch still consumes a whole syntactic object. It must not attempt to resolve a package that exists only on a different implementation. For example, `#+missing no-package:foo 42` returns 42 in one read and leaves the cursor just after the digits. A skipped label definition cannot leak into a real form. Track suppression on the reader so a trusted extension can obey the same discipline.

## Printing an object graph

A straightforward recursive list printer never finishes on a circular cdr. A visited set alone can detect repetition but cannot emit a label on the first use after it has already printed it. Discover repeated identities before rendering. The Scheme application uses this division in `apps/scheme/src/write.ts`. Its object layout and spelling rules are different. Reuse the algorithm locally with the world heap API.

```
scan(root):
    visit each reachable compound once
    mark any repeated compound, string or fresh symbol
render(x):
    if x already has an emitted label, write its reference and stop
    if x repeats, assign and write its definition label
    for a pair, continue through unmarked pair tails
    render any marked tail using dotted syntax
    for a vector, render its elements in order
    for a symbol, select a package prefix by identity and escape its name
```

The list `(A . #1=(B . #1#))` requires a dot before the shared tail. Flattening that pair into the preceding list would give the label no place to attach. For symbols, emit an unqualified name only when the current package finds the same word. Otherwise qualify with the home package and its export status. Use `#:` for fresh names and a leading colon for keywords. For floats write a format marker so a subsequent read preserves precision. The [printer's circle control](https://www.lispworks.com/documentation/HyperSpec/Body/v_pr_cir.htm) describes the shared-data syntax.

## Decisions and tradeoffs

| Decision | Simplest alternative | Why this design |
| --- | --- | --- |
| Read one form using a live world | Parse the whole file first | Package and readtable changes between forms are observable |
| Keep a parallel occurrence tree | Store one range per word | A repeated symbol has more than one location and a cycle cannot be traversed as source |
| Use a mutable cursor and callbacks | Add a new compiler graph stage per macro | A character consumer must observe exactly the current stream position. Stages remain appropriate for later compiler transformations |
| Use world constructors and field patching | Build a second datum language and convert later | Macro results can already be heap words. A second representation would have to preserve their identity and collection lifetime |
| Discover repeats before printing | Label every heap object | Labeling everything is correct for many graphs but obscures ordinary lists. Measure how many labels this choice avoids |
| Keep syntax local to the CL app | Generalize Scheme's reader | The two languages disagree on token classification, packages, syntax extensions and runtime object layout. Reconsider a shared traversal only after a second consumer needs the same ownership contract |

## Implementation and verification sequence

1. Install the readtable and cursor. Check that copying a table isolates extensions, passive help runs no reader callback and a package change affects the next form.
2. Build real objects and source ranges. Verify that equal symbols have separate locations and the active occurrence remains valid across a collection.
3. Add dispatch, labels and suppression. Exercise self-reference in a pair and vector, shared strings, missing labels, skipped unknown packages and rejection of read-time evaluation.
4. Print and reread the same objects. Compare topology and values by following fields. A text comparison alone could miss two equal but distinct objects.
5. Run the application through Gate and keep the verdict in this ticket. Measure the number of rendered labels and output size on an ordinary chain and a shared graph. Report the case where pre-scanning yields no label savings as well.

From the checkout root the targeted request is

```sh
npm run -s gate -- test --here --no-supersede --base 6c90fb0 \
  --suites test/apps/common-lisp,typecheck/apps/common-lisp
```

Failures in a sibling implementation can affect this shared request. Keep diagnostics with the exact command and rerun on the integrated tree. A local verdict provides evidence for the tested host and revision only.

## What the implementation verified

The [application request](../sources/reader-final.txt) passed on tree `57109e6f58c31931` with 163 tests in each mode and a successful typecheck. The [thirteen reader tests](../sources/reader-cases.txt) included collection before each allocation, explicit inspection of graph fields, macro extension and hostile length prefixes. A deliberately broken test callback returned encoded zero for the numeric dispatch. In [both modes](../sources/planted.txt) the assertion caught an actual word of 0 instead of 16, the encoded integer 8.

The printer experiment counted definitions in the output. A simple alternative labels every pair. The comparison column counts reachable pairs in the fixture, so no second printer is required.

| Object | Every pair labeled | Actual labels | Output characters |
| --- | ---: | ---: | ---: |
| `(A B C D)` | 4 | 0 | 9 |
| `((A . #1=(B C)) #1#)` | 5 | 1 | 20 |
| `#1=(A . #1#)` | 1 | 1 | 12 |

The self loop requires a label with either approach. The first traversal costs a visited set and a walk of the reachable graph. No speed claim follows from this size experiment.

### Replaying the pinned registry

The [reader replay script](../scripts/02-replay.mjs) asks the CTK-CL-004 registration helper to load the pinned test registry with an empty list of approved body evaluations. Each row uses the matching source that earlier work validated, or the registered SBCL-printed form when original evidence was insufficient. The script reads exactly one form and requires end-of-input. It then prints the graph, reads again and compares both directions of the identity mapping. This catches merging distinct values as well as accidentally copying a shared value. Fresh symbols must be uninterned with the corresponding name. Numeric components are checked by representation and value. After the last read, the heap must reclaim all unretained objects.

On [tree 56ce4fee41dd9086](../sources/registry-confirm.txt) the second read matched the first graph on all 21,181 accepted expressions out of 21,829 registered names. Of the 7,429 historical reader-related blockers, 6,781 now read successfully. The [machine-readable summary](../sources/registry.json) distinguishes evidence quality and gives a representative name for each refusal.

| Input origin | Accepted | Pathname | Array | Unreadable representation | Missing package |
| --- | ---: | ---: | ---: | ---: | ---: |
| Verified literal source | 16,795 | 84 | 130 | 0 | 6 |
| Generated or unlocated | 4,370 | 159 | 0 | 225 | 38 |
| Unverified literal | 16 | 0 | 0 | 6 | 0 |

The graph check can pass when the first reader misinterpreted the source and the printer reproduced that interpretation. This experiment measures acceptance and internal consistency only. The 231 refusals of `#<...` all came from fallback text. They are evidence that the fallback lacks a readable representation. Accepting that syntax as a fabricated object would conceal missing data.

For a local replay, use an idle worktree without existing ticket links. The linked fetch definition checks the pinned archive. The local path below is the cache used for this run. SBCL, Node, tar and the workspace dependencies must be available.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001*/gate
npm run -s gate -- unlink 76-test262.local.ts
npm run -s gate -- link ttmp/2026/12/14/CTK-CL-009*/gate
CTK_THIRD_PARTY=/tmp/_third_party npm run -s gate -- test --here --no-supersede --base 6c90fb0 --suites cl/reader
npm run -s gate -- unlink 77-reader.local.ts
npm run -s gate -- unlink 74-inventory.local.ts
```

The local job log under `~/.cache/ctk-gate/gated/local-jobs/` contains a line starting with `READER ` followed by the JSON summary. Keep only the aggregate results and test names in the ticket.

## Later

- Lisp-callable stream and readtable operations require function invocation and dynamic bindings in the runtime.
- Backquote expansion and compile-time execution require the macro expander and loader.
- Multidimensional arrays, structures and pathnames need their corresponding world object types.
- Pretty-print layout and the full printer control variables need streams and dynamic binding.
- Direct ANSI reader conformance requires running the original tests with the supporting package and test harness.
