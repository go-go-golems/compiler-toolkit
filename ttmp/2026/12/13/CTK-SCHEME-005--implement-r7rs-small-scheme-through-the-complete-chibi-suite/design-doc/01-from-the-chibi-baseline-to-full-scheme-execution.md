---
Title: From the Chibi baseline to full Scheme execution
Ticket: CTK-SCHEME-005
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/expand.ts
      Note: Name resolution and derived procedures
    - Path: repo://apps/scheme/src/lower.ts
      Note: Mid procedure dispatch and heap
    - Path: repo://apps/scheme/test/chibi/cases.ts
      Note: Reference events and source scope
    - Path: repo://apps/scheme/test/chibi/survey.ts
      Note: Current observation boundary
ExternalSources: []
Summary: "An implementation guide to Scheme expansion, Mid execution and Chibi validation."
LastUpdated: 2026-12-13T19:25:47.963179041-05:00
WhatFor: ""
WhenToUse: ""
---

# From the Chibi baseline to full Scheme execution

**CTK-SCHEME-005 · Implementation guide · 13 December 2026**

## 1. What you are building

Your first change will let a Scheme program ask whether several Boolean arguments have the same value. By the end of the project, the compiler should execute all 1,240 assertions in a particular edition of the Chibi Scheme test suite. These are two versions of the same engineering question. Given a piece of source text, which parts of its meaning must survive compilation, and how can we tell whether they did?

Scheme is a programming language. R7RS-small is its seventh revised small-language report. Chibi is a separate Scheme implementation that distributes an executable test suite. Compiler Toolkit (CTK) is the TypeScript repository in which you will implement Scheme. A compiler frontend reads a source language and assigns meaning to it. A backend turns an intermediate program into instructions for a particular machine or execution environment. The shared intermediate representation used here is called **Mid**. It has typed operations, basic blocks, calls and linear memory. Linear memory is a byte array addressed by offsets. The frontend must choose how a Scheme object occupies those bytes and which operations have to be emitted to use it. For a worked change, read chapters 1–4 and reproduce chapter 8. Chapters 5–7 explain the larger changes.

Consider a complete Scheme expression.

```scheme
(let ((x 40)) ((lambda (y) (+ x y)) 2))
```

The outer `let` binds the name `x` to 40. The `lambda` creates a procedure with a parameter named `y`. Its body adds the value of `x` from the surrounding scope to its argument. The extra parentheses around the procedure and 2 call the procedure. A correct evaluation yields the number 42.

In a measured run, the generated function returned **168**. That observation was correct. The function returns a machine word with bits assigned to indicate its Scheme type. Decoding the word yields 42. You will see why the distinction matters again when exact rational arithmetic and multiple return values enter the design.

### Read the tree in execution order

All paths below start at the repository root unless a shorter directory is explicitly named. The observations refer to commit `3963806`. The reproducible teaching probe is in `055999e`. Proposed interfaces and algorithms are labeled as such.

```text
Scheme source                         apps/scheme/src
     |
     v
read               reader.ts     nested data + locations
     |
     v
expand             expand.ts     names become bindings
     |             core.ts       procedures + expressions
     v
lower              lower.ts      Mid program + initial data
     |                    |
     |                    +--> wasm() --> WebAssembly bytes
     v
instantiate        packages/run   memory + callable exports
     |
     v
invoke main        tagged word    168
     |
     v
decode             values.ts      42
```

A single call to `compile` executes the first three operations. You can inspect its products before you run anything. An error about an unbound name therefore arises before a Mid instance exists. A wrong decoded answer merits a different investigation. Inspect the returned word and its memory first, then determine where that representation was produced.

## 2. Follow one call through the compiler

### Reading source into data

Start in `apps/scheme/src/index.ts` and step into `reader.ts`. A **datum** is one object read from Scheme text. An atom carries its text, a key for resolving names and an `at` string giving file, line and column. A form contains ordered child data. The reader uses a stack of forms to represent nesting. It expands shorthand quotation into explicit forms. The reader has enough information to locate `x`. It cannot yet tell which definition of `x` a reference uses.

Here is an abbreviated tree for the opening example. The actual elements are TypeScript objects. Indentation shows containment.

```text
form
  let
  form
    form   x   40
  form
    form
      lambda
      form   y
      form   +   x   y
    2
```

The list containing `x` and 40 is a binding specification. The list containing `+`, `x` and `y` is a call. The difference follows from the surrounding syntax. A change to how names are bound belongs in expansion. An unterminated quoted string or a character token that swallows a parenthesis belongs in the reader.

### Expansion and lexical identity

Open `expand.ts` at `bind`, `use` and `expression`. A scope maps identifier keys to entries. An entry might name a keyword, a variable, a procedure supplied by the library, a primitive operation or a macro. A **binding** represents one specific definition. Two unrelated bindings can both have the spelling `x`. The distinction matters when a procedure is defined in one scope and called in another.

The teaching probe records the following actual fields from `Core`, the Scheme-specific representation declared in `core.ts`. Here `owner` identifies the procedure that defines a binding. The outer program uses −1. The named parameter belongs to procedure 0.

| Name | Binding ID | Owner | Cell | Source |
|---|---:|---:|---|---|
| x | 0 | −1 | false | 1:8 |
| y | 1 | 0 | false | 1:25 |

Procedure 0 has parameter 1 and free binding 0. A **free binding** is a dependency supplied by a surrounding scope. A closure combines the compiled procedure with the values or locations it must retain. The expander walks outward through active procedures when it records a use. A procedure that only constructs an inner closure may still need to carry a binding so that the inner closure can receive it.

```text
Core.main
  let  binding 0 <- literal 40
    call
      operator   lambda code 0
      argument   literal 2

Core.procedures[0]
  parameters    binding 1
  free          binding 0
  body          primitive +
                  get binding 0
                  get binding 1
```

Now imagine adding a second procedure that assigns to `x`. Copying 40 into each closure would let them disagree about the current value. A binding that needs a shared, mutable location uses a **cell**, a word in memory holding the current value. The closures retain the location. In `lower.ts`, read `install` and the `get` and `set` branches together. Recursive definitions also need locations available before every initializer has run.

### Lowering to Mid

Lowering translates a representation into a more explicit one. In `lower.ts`, `mid.program` creates the module, `declare` reserves function identities, `define` fills in bodies, and `finish` returns a Mid program. The compiler applies `tk.std.verifySSA` and `verifyMid`. Static single assignment (SSA) requires each computed value to have one definition. A basic block is a sequence of operations ending in a jump, return or other control transfer. Incoming edges can supply different values to the same block parameter.

For an `if` used as the argument to another operation, each branch can produce a value for a common successor. In tail position the branch can instead return directly. The distinction is encoded by the destination argument to `emit`.

```text
                  test
                 /    \
            then        else
             |            |
          send a       send b
              \          /
               join(v)
                  |
            use v once
```

The actual transfer of a Scheme call deserves a second diagram. The compiler generates an internal function called `apply`. Its job is to select compiled procedures. The Scheme procedure also named `apply` is a language operation that spreads a list into arguments. Check which meaning a reference has before editing either.

```text
main
  allocate closure [code 0 | captured x]
  call dispatcher with closure, count, tail, slots
      |
      v
  dispatch loop <------------------------+
      |                                  |
      +-- select code 0                  |
      |   restore x, install y           |
      |   compute (+ x y)                |
      |                                  |
      +-- another procedure in tail call-+
      |
      v
  return one tagged word
```

The number of fixed slots is the largest fixed parameter count in the closed program. The dispatcher receives a closure word, the number of occupied prefix slots, a tail list and the slots. A rest parameter collects excess arguments in order. A call in return position inside the dispatcher can jump directly to its loop. An ordinary call has pending work and calls the dispatcher, then resumes that work. Deleting the pending work would silently change `(+ 1 (f x))` into `(f x)`.

### Values and their lifetimes

A Mid `i64` is a 64-bit integer word. The Scheme implementation reserves low bits to classify that word. The allocator returns eight-byte-aligned addresses. The low three bits of such an address are zero before tagging. The following descriptions refer to the initial implementation.

| Value | Representation |
|---|---|
| Exact small integer | Shift signed value left two bits |
| False, true, empty list | Immediate words 2, 6, 10 |
| Closure | Address plus 1, code then captures |
| Pair | Address plus 3, two words for car and cdr |
| String | Text address plus 5 |
| Symbol | Interned text address plus 2 |
| Inexact real | Address plus 7, one binary64 payload |

Some immediate values share a low tag with symbols. Check the complete value before interpreting an address. A pair's first field, called its car, contains one Scheme word. Its second field, called its cdr, contains another. A proper list ends in the empty list. A dotted pair can have any second value. Mutating that field can produce a cycle.

For the example, 40 becomes 160 and 2 becomes 8. The result is `42 << 2`, or 168. This calculation explains the encoding. Arithmetic in `numbers.ts` must also distinguish boxed reals and check exact integer limits. Adding arbitrary encoded words would be incorrect.

The initial text image is constructed by `text.ts`. The arena allocates memory for the duration of a call to `main` and grows in WebAssembly pages. The next invocation resets the allocation and intern heads. Decode the result before reentry. A raw address from a previous invocation cannot serve as a persistent Scheme object. Tail-call elimination limits stack use on the corresponding path. It does not reclaim the pairs allocated on each iteration.

### Callable API reference

Import compiler functionality through the Scheme workspace. The following TypeScript is equivalent to the measured trace in the ticket's `scripts/01-trace.mjs`. Run the ticket job described in chapter 8 to reproduce it.

```typescript
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { instantiate } from '@go-go-golems/ctk-run';

const src = '(let ((x 40)) ((lambda (y) (+ x y)) 2))';
const app = compile(src, 'capture.scm');
const vm = instantiate(app.program);
const raw = vm.invoke('main', [])[0] as bigint;
const answer = decode(raw, vm.mem0().dv);
```

- `read(source, file)` returns the top-level data. `expand(forms)` resolves them to a `Core` object. `lower(core)` builds the Mid program.
- `compile(source, file)` exposes `forms`, `core` and `program`. Its `snapshots()` method formats Mid functions for inspection. Its `wasm()` method emits a binary. Its `run()` method creates an instance and returns a decoded answer.
- `instantiate(program, resolve?)` in `packages/run/src/runtime.ts` accepts an optional import resolver. The current Scheme path uses the default. A proposed host operation needs a declared import and a matching implementation in the intended execution environment.
- `decode(word, memory?)` returns a JavaScript number, Boolean or display string. Heap-backed values require the memory view. Reading the same printed string for two numeric values can conceal an exactness difference.
- `apps/scheme/src/cli.ts` implements the `run`, `core`, `mid` and `wasm` views. The last writes binary bytes. Use the structured API in tests so terminal formatting cannot become an accidental assertion.

## 3. How 1,240 observations become a baseline

A test suite is a program. The pinned Chibi file imports libraries, defines helpers, mutates objects, expands macros and sometimes evaluates several assertions from one expression. A line count cannot tell us how often an assertion actually ran.

CTK-SCHEME-004 measured **1,106 enclosing forms** producing **1,240 events** across 18 numbered sections. The [pinned source](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm) and its license are in `apps/scheme/test/chibi`. The independent reference implementation passed every event. For the rest of this chapter paths are relative to that directory unless otherwise stated.

### Two runs with different responsibilities

An **oracle** supplies an expected observation independently of the implementation under test. The reference job verifies the source archive digest, compares the upstream test file to the vendored copy and runs the original suite on Chibi. A second run attaches a reporter to record each successful expectation. It supplies synthetic process variables and runs in a fresh temporary directory. The recorded values in `reference.txt` drive offline comparisons.

```text
Pinned R7RS source
   |                                  |
   v                                  v
Chibi reference job             cases.ts
   |                            form + dependencies
   |                                  |
   v                                  v
reference.txt                    survey.ts
expected value                   CTK compile and invoke
   |                                  |
   +---------------+------------------+
                   v
            compare observation
                   |
                   v
          coverage.tsv by event ID
                   |
                   v
         chibi.test.ts checks changes
```

The reference job is separate from normal workspace tests. Those tests read the committed expectations. They have no reason to execute a second Scheme implementation. For reference generation inspect the earlier ticket's `scripts/reference.sh`, `scripts/reporter.scm` and `gate/74-chibi.ts`.

An ID such as `1099.3` means the third dynamic observation in the outer form starting on source line 1099. IDs identify events in this revision. Editing the vendored file invalidates the digest and can move later IDs. Keep the source fixed during implementation.

### Why the context of an assertion matters

At line 1099 two names refer to one list. An assertion observes the original list. Another observes the same pair after its tail is changed to 4. A later mutation makes it cyclic. A test driver that retained the first pointer and inspected it after the last mutation would observe the wrong state.

```text
Initial             x,y --> [a | *] --> (b c)
After first write   x,y --> [a | 4]
After second write  x,y --> [a | *] --+
                              ^       |
                              +-------+
```

`cases()` reconstructs a prefix that stops at the requested observation. This is a practical instrument while the compiler cannot load the whole file. A prerequisite can also distort the first diagnostic. An earlier index included a numeric helper in the standalone call at 2465. Removing the helper changed the reason from an identifier diagnostic to an unbound `string->number`. It changed zero statuses. A review of the reason column found a problem that aggregate totals could not detect.

The harness in `survey.ts` supplies simplified Scheme testing forms. It discards the expected expression and executes the actual expression, so the same compiler bug cannot compute both sides of the comparison. Scalar exactness comes from the raw tag. Inexact expectations use the [Chibi comparison rule](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/lib/chibi/test.scm#L394). The threshold is Chibi's `1e-5`. The denominator is the larger magnitude, except that comparison to zero uses absolute error. The direct equality experiment misclassified the square root of two. Applying the reference rule corrected that one outcome.

### Reading the initial ledger

| Classification | Count | What happened |
|---|---:|---|
| Pass | 263 | The observed value matched. |
| Fail | 10 | A wrong value or unexpected trap occurred. |
| Unsupported | 964 | Compilation stopped with a source diagnostic. |
| Untested | 3 | A trap supplied no Scheme condition evidence. |

The 964 rejected events cover 837 source forms. There are 700 unbound-identifier diagnostics covering 152 spellings, 234 expected-identifier diagnostics and 30 other diagnostics. An unknown name can denote an absent procedure, a syntactic form or an unsupported literal. Reading the first diagnostic is the beginning of the investigation.

Section 6.13 accounts for 378 rejections. Its two variadic helper macros, `test-numeric-syntax` and `test-precision`, account for 220 events blocked during expansion. Supporting repetition in syntax patterns would let those bodies progress to reading, writing and numeric operations. It would be unjustified to credit them all as passes. The survey currently has an explicit untested path for those helpers if they begin compiling. Replace that path with individual event capture before claiming any of the results.

The ten executable discrepancies are particularly useful because each has a small reproduction. Use the ID to locate the actual inputs.

- At 500 a wildcard in a macro pattern is treated as a variable.
- At 916, 917 and 1044 a floating result appears where Chibi expects an exact fraction.
- At 956 and 959 mixed remainder and the empty `gcd` invocation trap. At 1043 and 1045 exponentiation traps.
- At 1180 `assoc` receives an explicit comparison procedure. At 1695 `map` receives a cyclic first list and finite second list. Both trap in this baseline.

## 4. Your first implementation

### Decide which layer owns the behavior

An ordinary procedure can usually be added in `apps/scheme/src/library.ts` if every operation it needs already exists. A primitive is appropriate when the operation needs the runtime representation, as `car` does when loading a pair field. Syntax belongs in expansion when it controls which subexpressions are evaluated or introduces bindings. Putting a conditional in a normal procedure evaluates its arguments too early.

Take `boolean=?` from R7RS section 6.3. Its inputs are at least two Booleans. A true result means that every argument agrees with the first. The runtime already gives Boolean values distinct words, so `eq?` suffices on this domain. The rest-argument mechanism provides a list of additional arguments. No new Mid instruction or general-purpose extension API is needed.

The ticket probe used the following complete source definition.

```scheme
(define (boolean=? a b . rest)
  (and (eq? a b)
       (let loop ((xs rest))
         (or (null? xs)
             (and (eq? a (car xs))
                  (loop (cdr xs)))))))
```

The named `let` defines a recursive procedure called `loop` and immediately calls it with `rest`. On a two-argument call the list is empty. On a longer call each successful comparison removes one pair. The final recursive call is in tail position. Trace `(boolean=? #t #t #f)`. The first comparison succeeds. The rest list contains one false value, so the next comparison returns false.

The probe supplied this definition as a prelude to each original test, without changing the compiler. Events 1089.1 through 1093.1 moved from five unbound names to five matches. Replacing the first expectation with false produced `expected #f, got #t`. That negative control establishes that the comparison can reject a wrong result. The exact records are in `sources/trace.jsonl`.

### Turn the experiment into a change

1. Add the corresponding lambda string to the `library` map. The expander supplies the binding. Do not include the enclosing `define` in that map entry.
2. Follow `derived` in `expand.ts`. It records a requested binding. The final expansion loop reads the lambda in base scope and discovers any further dependencies. The resulting initializers surround the main expression in a recursive binding group.
3. Exercise the procedure directly and as a value passed to `apply`. Test two arguments, more arguments, an early difference and a difference in the final argument. Keep the original negative control independent.
4. Apply the same equality algorithm to interned symbols under `symbol=?`. Procedure identity can be kept separate by compiling the lambda under each name. If the runtime later separates symbol representation from text storage, revisit that assumption.
5. Run the survey and inspect the individual changes. The five Boolean and four symbol cases are candidate gains. Only the measured ledger can establish the new total.

### Find the right failure in the logs

Run `scheme/chibi` using chapter 8. In its log, locate `CASE 1093.1`. The original row has section `6.3`, status `unsupported` and the diagnostic `unbound identifier boolean=?`. That result means lookup failed. Once the library recognizes the name, a failing case that instead says `expected #f, got #t` means expansion and execution succeeded, and the value is wrong. Check whether the loop inspected the last argument. A passing survey job only says that the report was produced. The separate workspace test checks it against the reviewed ledger.

### A second exercise with a real trap

Read `map` and `for-each` in `library.ts`. The initial definitions inspect the first list for termination. If the first list cycles and a second list runs out, the next iteration takes the car of an empty list. The failure is downstream from the missing termination check. A change to `car` would obscure the cause.

The following pseudocode operates on a finite sequence of argument lists. Check all cursors before reading any head. A finite shortest input is sufficient. This algorithm never computes the length of a cyclic list.

```text
map_rows(procedure, cursors):
    if any cursor is empty:
        return empty_list
    arguments = heads_of_all(cursors)
    next = tails_of_all(cursors)
    value = call(procedure, arguments)
    return cons(value, map_rows(procedure, next))
```

Preserve the single-list base case if the implementation uses `map` itself to collect heads or tails. Otherwise the helper recursively invokes itself to construct its own arguments. For `for-each` discard the result and preserve effect order. Verify a finite first list, a finite second list, an initially empty list and the cyclic example at 1695. Reading a tail early can be observable if a permitted callback mutates data, so use the report's procedure-specific restrictions when designing additional tests.

## 5. Design the remaining compiler changes

This chapter describes proposed work. The acceptance target is the exact pinned suite, including the helpers, imports, negative cases and host operations it exercises. Use the [corrected R7RS-small report](https://standards.scheme.org/unofficial/errata-corrected-r7rs.pdf) to decide semantics within that domain. Keep the existing SICP examples executable. A claim covering other programs needs additional evidence.

### Separate observations from program results

The current `main` returns one word. A test program can emit many observations and still have one final result. An ordinary program can also produce several return values in one continuation. These are independent quantities. Represent them separately.

The proposed runner supplies a testing library under the imported testing name. Its macros preserve the upstream source expressions and evaluation order. An operation emitted at each assertion records the value immediately, with its enclosing source identity. The library can supply ordinary testing operations without outsourcing Scheme execution to Chibi. Chibi remains the offline producer of expectations.

```text
Source location + dynamic ordinal
                 |
    evaluate actual expression
                 |
        +--------+---------+
        |                  |
  returned values     raised condition
        |                  |
  snapshot objects     snapshot condition
        |                  |
        +---------+--------+
                  |
           emit one event
                  |
       continue the Scheme program
```

The simplest current alternative, rerunning each prefix and reading its final value, served the initial survey. It cannot establish that both checks inside a single macro actually ran, or that hidden state survived across top-level forms. Retain the source index as a diagnostic tool during migration. Once the complete program runs, use one event-producing execution for acceptance and retire the prefix reconstruction from that path.

Preserve type information recursively. An exact integer, a real that prints as an integer, a string and a symbol are distinct. A graph snapshot can assign a local ID when first visiting a pair or vector and emit references on revisits. That makes shared structure and cycles finite to record. Snapshotting a raw pointer would let subsequent mutation alter previous observations. Apply the corresponding typed capture on the reference side where the existing printed expectation cannot distinguish the alternatives. Prove the new capture agrees with the existing record on their common domain.

```text
observe(site, actual):
    ordinal[site] += 1
    id = (site, ordinal[site])
    result = snapshot_now(actual)
    append(id, result)

compare(reference, observed):
    check identities, multiplicity and order
    for each matched event:
        compare types and values under its test rule
    report missing and extra observations separately
```

The identifier table belongs to the runner. A Scheme continuation can reenter a dynamic context. Rewinding the host's observation counter along with the Scheme continuation would erase evidence of repeated execution.

### Reader and expander

The current reader recognizes a compact token grammar with one regular expression. Extending that expression can accommodate a single token. Nested block comments, datum comments, escaped identifiers, character names, multiline strings, vectors, bytevectors and datum labels require state. Replace the token-scanning portion with a cursor over source text. Keep locations and original spelling on syntax objects. Separate scanning from constructing the datum graph so that `#;` can consume exactly one complete datum.

Reading source and the Scheme procedure `read` require compatible external representations. A source reader runs during compilation. A port reader runs within the compiled program. Define one grammar and a shared corpus of input and decoded data. For the Mid execution target, use one reader implementation through a narrow imported operation if the runtime can exchange data with it. Validate offsets, byte lengths and object tags whenever the host reads linear memory. Reacquire views after memory growth.

The current transformer accepts one positional rule with no literal identifiers. The proposed expander matches rules in order and records captures by pattern variable and repetition depth. A wildcard matches without introducing a variable. A literal identifier compares lexical bindings. Introduced identifiers resolve in their definition context. The variable supplied by a macro user retains its use-site identity. This distinction is called hygiene.

```text
expand_call(transformer, call, use_scope):
    for rule in transformer.rules:
        captures = match(rule.pattern, call, use_scope)
        if matched(captures):
            result = instantiate_template(
                rule.template, captures,
                transformer.definition_scope, fresh_mark())
            return expand_in_context(result, use_scope)
```

Use a distinct capture sequence for every repeated subpattern, including an empty one. Match the fixed suffix following a repetition before accepting a split. Repetition in a template consumes one dimension of the captures. The suite exercises nested macros, custom ellipsis identifiers, escaped ellipses, vectors and dotted lists. A substitution based on spelling alone fails when a use-site variable has the same name as an introduced binder.

Implement `let-syntax` and `letrec-syntax` with their distinct visibility rules. For derived forms such as `case` and `do`, expand into the existing control forms where that preserves evaluation count and tail position. Bind the key of `case` once. Compute all step expressions of `do` against the preceding iteration's bindings. An ordinary function would evaluate unselected alternatives or destroy binding structure.

The initial import handler accepts one `(scheme base)`. The full test program imports several libraries. Resolve each imported library against a table of exported bindings and construct the lexical environment before expanding dependent forms. The testing library uses that same mechanism. Avoid recognizing a test by filename, line number or expected answer inside the compiler.

### More representations and arithmetic

All low-bit patterns already have interpretations. Before adding object classes, write out the decoder cases for the proposed layout. One solution is an extended object header behind a reserved reference representation, with a kind, payload length and fields. Changing the existing layout directly is acceptable. Update allocation, predicates, equality, printing and host decoding in the same step. Verify the layout on nested data as well as top-level scalars.

- **Integers and rationals.** Keep the existing immediate path where representable. Promote operations that exceed it to arbitrary precision. Reduce a rational by the greatest common divisor, move the sign to the numerator and represent a denominator of one as an integer. `(/ 3 4 5)` is exactly 3/20. Floating division followed by rounding cannot recover that obligation.
- **Reals and complex numbers.** Track exactness independently of mathematical integrality. Handle signed zeros, infinities, NaNs, rectangular and polar syntax, and conversion in both directions. Share the conversion policy between `string->number` and the numeric reader. Check the accepted spellings in the upstream helper.
- **Characters and strings.** Address characters by Unicode scalar value. A byte offset in the current UTF-8 image is insufficient for `string-ref`. Mutable string storage must be distinct from interned symbol names. Full string case conversion may change the number of characters. Check copying, mutation, slicing and round trips across bytevectors.
- **Vectors, bytevectors and records.** A vector stores Scheme words. A bytevector stores bytes. A record has a type identity and fields selected by its definition. Check bounds before computing a memory address, including size arithmetic. When source and destination overlap, preserve the original source elements required by the operation.

For the first complete Mid execution, host-backed facilities for arbitrary precision, Unicode and operating-system services are an implementable option. Expose data operations with documented imports through the existing Mid resolver. Keep evaluation, procedure calls and control in generated code. A second general evaluator wrapped around the entire source would bypass the compiler behavior the suite is intended to measure. A pure Mid library is preferable for procedures already expressible in Scheme. Every imported operation needs an explicit backend support decision, and native and Wasm examples must keep working.

## 6. Calling conventions, exceptions and state

### Returning several values

A **continuation** describes what happens with the result of an expression. In `(+ 1 (f x))` the pending continuation adds one. When the producer of `call-with-values` returns two values, its continuation instead invokes the consumer with two arguments. A list containing two objects is a single value. An empty list is also one value. Neither represents zero returned values.

A possible internal calling convention uses an explicit count, a first word for the common one-value case and storage for remaining words. The count controls interpretation. Specify who owns the extra words and how long they live. A nested producer cannot overwrite an earlier result waiting to be consumed. For a first implementation an immutable packet for zero or many values is simpler to reason about than a globally shared buffer. Consume it at the receiving continuation and keep ordinary one-value returns inexpensive.

Implement `values`, `call-with-values`, `let-values`, `let*-values` and `define-values` together. Bind producers in the correct lexical environments. Match fixed and rest formals. Extend procedure dispatch for `case-lambda` by selecting the first applicable argument clause. Test a procedural value passed through `apply` as well as a direct call.

### Capturing and reentering control

The current tail-call dispatcher handles iteration. It cannot restore an ordinary return that has already happened. The `dynamic-wind` example around line 1789 captures a continuation, exits the protected computation, and invokes the continuation again. A single escape implemented by throwing out of the current call would lose the second entry.

Represent resumable work as explicit frames containing a return location, live words, a parent and the dynamic context. The dynamic context contains active wind actions, parameters and exception handlers. At a capture, retain the continuation frames. Preserve the identity of mutable lexical cells across invocations. Copying every cell would undo mutations which the test expects to retain.

```text
first entry     before -> body -> after
                           |
                       save return
                           |
later transfer  before -> resume -> after

observed order
  connect  talk1  disconnect
  connect  talk2  disconnect
```

To transfer between two dynamic contexts, find their shared outer extent. Run the leaving actions from the inside outward. Run entering actions from the outside inward. Install the destination continuation and deliver the supplied values. Wind actions are themselves Scheme procedures. Record progress in the control state before invoking each action so a nested transfer observes the correct extent.

A dispatcher using explicit continuation frames is more work than the current call convention. It directly supports reentry, multiple values and handlers. Prototype it with a pending addition, a repeatedly invoked saved return and the wind example before converting every lowering path. Measure allocation and stack use. Retained frames can keep a large object graph alive. The current arena reclaims data only on the next call of `main`. If the full execution needs reclamation, enumerate live dispatcher words, cells, captures, continuation chains and temporary values at allocation points before adding collection.

### Conditions, ports and host services

An invalid `apply` can currently reach Mid's `unreachable` instruction. The runtime reports a trap. A Scheme test expecting a raised exception needs evidence of the language operation. Represent the raised object and handler transition explicitly. Implement `guard`, `raise`, `raise-continuable` and handler scope. Observe a raised condition at the testing boundary. A compiler crash, storage trap or missing name must never satisfy an expected exception.

A port is a stateful source or destination. Keep its direction, textual or binary kind, current position and open state. Peeking leaves the next read unchanged. Reading a partial byte range must preserve the distinction between some bytes and end of file. String and bytevector ports can run in memory. The file and system operations require a host context. Give the test instance synthetic command-line and environment data, clocks and an isolated scratch directory. Restrict file operations to that directory and avoid access to user variables and credentials.

For writing cyclic data, assign labels to revisited objects when the specified writer requires them. The ordinary writer and the shared writer can produce different results for repeated acyclic structure. Inspect the separate assertions beginning at 2147. Keep allowed alternative spellings in the original membership test.

The four environment and evaluation checks include an evaluated procedure that accepts a function from its caller. Reusing `compile` on an isolated string and returning its raw word would point into a different memory. Instead resolve the requested library environment, reuse the compiler for dynamic data and arrange shared object and procedure identity across the call boundary. For the literal, quoted inputs present in this suite, compiling the supplied datum into a procedure in the enclosing module is a simpler starting point. Preserve the lexical restrictions of the requested environment and ordinary argument evaluation. General runtime-generated source needs a separate dynamic linking design.

## 7. Plan the implementation around evidence

### Work packages and dependencies

A good first patch changes something you can observe with a small input. A good larger patch replaces one representation and updates all its consumers. Use the following dependency sketch to schedule the work. The numeric and text lines can advance independently once their object representations agree.

```text
existing compiler and pinned events
   |
   +-- library fixes and focused tests
   |
   +-- syntax objects --> macro rules --> imports
   |
   +-- typed observations --> event-producing tests
   |
   +-- object layout --+--> numbers ------+
   |                   +--> text, vectors +--> ports
   |                                      |
   +-- return packets --> frames --> conditions
                                          |
     imports + ports + control + events --+
                                          v
                               complete program
```

1. **Library and local defects.** Complete the Boolean exercise, symbol predicates, list procedures and shortest-list iteration. Repair the wildcard and arithmetic failures that fit the current representation. Record the remaining exactness obligations explicitly.
2. **Syntax and observations.** Preserve locations through expansion, implement pattern repetition and capture individual nested events. Prove that each numeric helper emits both observations independently. Deliberately change a second expected value in a test-only copy and check that the first remains unchanged.
3. **Data and control.** Convert calling and object conventions with all consumers in view. Add structured tests that distinguish zero values, a single empty list, multiple values and a pair containing an inexact number. Exercise record mutation, text indexing and numeric conversion through procedure calls.
4. **External behavior.** Connect ports, reader, writer, conditions, evaluation and system bindings. Run the original imports. Preserve the upstream helper definitions. Confirm the negative assertions were observed as language-level conditions.
5. **Integration.** Run the whole file in order. Reconcile all 1,240 events, including sequence and multiplicity. Compare the final table with the independent Chibi reference. Retire temporary prefix execution once the complete runner owns the results.

Keep the compiler, regression cases, refreshed evidence and diary together when committing a completed feature. A refactor may temporarily break intermediate steps on a branch. The tree submitted for integration needs behavioral verification for everything it reaches.

### An investigation procedure

Suppose the row for 1695 changes from a trap to a wrong list. Read the original source at line 1695 and reproduce its minimal pair mutation. Examine the first iteration where the observed and expected outputs differ. If the last element disappears, inspect cursor advancement before changing the allocator. If the list contains the right elements in reverse order, inspect how the accumulator is returned.

For any event, ask these questions in order.

- Does the extracted program have the prerequisite definitions and the intended test? Inspect `cases.ts` and the original line. A reader diagnostic in an unused helper may have nothing to do with the expression.
- Did `read` construct the intended datum, and did `expand` select the right binding? Compare source locations, lexical owners and macro substitutions.
- Are the Mid branch arguments and captures correct? Examine `app.snapshots()`. Check which operands were evaluated and whether a required continuation survived.
- Does the raw result agree with the decoded observation? Check its type tag and memory lifetime before changing compiler semantics.
- Did the harness compare the correct event? Inspect the ordinal, expected type, numeric rule and whether a preceding mutation changed the object.

## 8. Reproduce and review a change

Use Node 22.18 or newer and the root npm workspace. Follow `AGENTS.md`. The test scheduler is named gated. Read chapters 1 and 8 of `tools/gate/docs/user-guide.md` and the feature-testing playbook beside it. The scheduler plans suites from changed paths and submits them to workers. `--here` requests local execution through the same scheduler. A local x64 run cannot establish an arm64 result.

The following commands start at the repository root. Use a dedicated worktree with no other local gate links. Run long requests in tmux. In a new checkout, run `npm install` once at the root to link the private workspaces. The application resolves sibling TypeScript sources under the `ctk-source` condition. The ticket job uses the gate's shared Node command to supply it. The exact base below reproduces the teaching experiment. Use the real branch start for subsequent feature work.

```sh
ticket=$(find ttmp/2026/12/13 -maxdepth 1 \
  -name 'CTK-SCHEME-005--*' -type d)
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --here --base 3963806 \
  --suites scheme/guide
npm run -s gate -- unlink
```

Inspect the job output against `sources/trace.jsonl`. The original run returned 168 and 42, five matches with the definition and one failed negative control. When the built-in library gains the procedure, the baseline side of the experiment should improve as well.

For the full survey, the existing ticket provides two different jobs. The first prints CTK's status rows. The second rebuilds Chibi and verifies the independent reference. Run the second when changing the reference or its collection method.

```sh
survey=$(find ttmp/2026/12/13 -maxdepth 1 \
  -name 'CTK-SCHEME-004--*' -type d)
npm run -s gate -- link "$survey/gate"
npm run -s gate -- test --here --base 3963806 \
  --suites scheme/chibi,scheme/chibi-reference
npm run -s gate -- unlink
```

The report prefixes rows with `CASE ` and the table with `TABLE `. Extract both to candidate files in the current ticket's `sources` directory from the survey job log. Review the diff against `apps/scheme/test/chibi/coverage.tsv`. Confirm identities, counts, expected improvements and newly exposed failures before replacing anything. The comparison in `apps/scheme/test/chibi.test.ts` intentionally flags a status change in either direction. Do not weaken it to a minimum total.

```sh
npm run -s gate -- plan test --base 3963806
npm run -s gate -- test --base 3963806
npm run -s gate -- plan checkpoint --base 3963806
```

For application-only integration request the checkpoint for every reached suite on the planned hosts. Shared changes can reach many more programs. Follow the planner and the repository instructions. Recheck the SICP chapter computations through the existing `CTK-SICP-001` ticket. That suite compares 55 programs to Guile. A textbook evaluator and compiler exercise long computations that a short Boolean example cannot cover.

### Definition of done

Demand all of the following evidence for the pinned revision.

- The reference job passes and its expectation identities match the reviewed corpus. The original Chibi file and its helper definitions remain intact.
- CTK runs the complete source through its own compiler and Mid execution path. All 1,240 expected events match in order. There are zero absent, extra, failed, unsupported, skipped or unverifiable observations.
- Both normal and checked executions produce those results. Existing engine comparisons and the SICP programs preserve their behavior on the targets they exercise.
- The review includes regression controls for incorrect answers, lost observations, wrong exactness and untyped traps. Replacing a result with an unimplemented operation must be detected.
- The dashboard, gate receipts and diary identify the tested commit, scope and remaining language limitations. The program report distinguishes a passed corpus from proof of the complete standard.

### Where to look next

The following paths are stable entry points. Read the caller and the receiving function together.

| Question | Repository path |
|---|---|
| What does the frontend export? | `apps/scheme/src/index.ts` |
| What syntax can be read? | `apps/scheme/src/reader.ts` |
| How are constants quoted? | `apps/scheme/src/data.ts` |
| What is a binding or procedure? | `apps/scheme/src/core.ts` |
| How are names resolved? | `apps/scheme/src/expand.ts` |
| Which procedures use Scheme? | `apps/scheme/src/library.ts` |
| How are closures invoked? | `apps/scheme/src/lower.ts` |
| How are numbers lowered? | `apps/scheme/src/numbers.ts` |
| Where is UTF-8 stored? | `apps/scheme/src/text.ts` |
| How is a result decoded? | `apps/scheme/src/values.ts` |
| How do engines agree? | `apps/scheme/test/engines.test.ts` |
| What gets tested? | `apps/scheme/test/chibi/cases.ts` |
| What counts as a match? | `apps/scheme/test/chibi/survey.ts` |
| What protects the baseline? | `apps/scheme/test/chibi.test.ts` |

Consult the [Scheme standards index](https://standards.scheme.org/) and the corrected report. Read sections 2 and 3 for syntax and evaluation, 4 for forms and macros, 5 for program structure and 6 for the procedures. The local reference manifest in `CTK-SCHEME-001/sources/SPECS.md` links the PDFs. They are restored separately in fresh worktrees. The [upstream test library](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/lib/chibi/test.scm) defines what the reporter observes. Its implementation details and the standard answer different questions.

## Later

- A clause-by-clause audit of R7RS-small extends beyond what this single suite can establish.
- General dynamic compilation and linking for computed source require lifetime and module rules beyond the suite's evaluated literal inputs.
- Running every host-dependent assertion on native and Wasm needs matching host facilities. Record backend coverage separately while preserving all existing cross-engine tests.
