---
Title: Compiling Scheme procedures and symbolic instructions for SICP
Ticket: CTK-SCHEME-003
Status: active
Topics:
    - tooling
    - testing
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/examples/13-compiler.scm
      Note: Generated branch template
    - Path: repo://apps/scheme/test/engines.test.ts
      Note: Cross-engine repeat invocation
    - Path: repo://ttmp/2026/12/13/CTK-SCHEME-003--compile-sicp-procedures-and-symbolic-data/sources/engines.txt
      Note: Final local gate
ExternalSources: []
Summary: How CTK Scheme generates symbolic code and runs the textbook compiler and simulator through Mid.
LastUpdated: 2026-12-13T19:00:35.608578027-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling Scheme procedures and symbolic instructions for SICP

Factorial of six is 720. The interesting part of this result is which program computed it. The Scheme frontend for Compiler Toolkit compiled a program containing the compiler and register-machine simulator from *Structure and Interpretation of Computer Programs*. Running that program caused a second compilation. The textbook compiler took a quoted factorial procedure and its invocation as input, generated an instruction sequence, and handed it to the simulator. The simulator assembled the instructions, executed them and returned the contents of its `val` register.

This experiment tests several properties at once. A quoted expression must remain data until its consumer processes it. A closure must refer to the locations selected by lexical scope. Two references to a register must observe the same mutation. A generated label must compare equal every time the program looks it up. The result of the outer computation depends on each of those properties.

## Two compilations with distinct inputs and outputs

The first compilation starts with a closed Scheme file. The [frontend](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/src/index.ts) reads the file, assigns lexical bindings and translates the program into Mid, the toolkit’s typed intermediate representation. A Mid function contains basic blocks and typed parameters. A branch passes its values to the destination block. The toolkit can execute that representation, translate it into WebAssembly or produce native code for the host.

The second compilation starts during execution. Its input is a Scheme value made from pairs, symbols and integers. Its output is another Scheme value describing instructions, labels and register operands. The simulator converts the description into executable procedures. An instruction that changes a register invokes one of those procedures.

```text
Scheme file containing the textbook compiler, simulator and driver
  → resolved Scheme expressions
  → verified Mid program
  → execution on Mid, WebAssembly or native x86-64
      → quoted factorial definition and invocation
      → symbolic register-machine instructions
      → assembled instruction procedures
      → simulator register val = 720
```

The [driver](https://github.com/go-go-golems/compiler-toolkit/tree/main/ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/scripts/programs.mjs) supplies the instruction operators and the initial environment. It installs equality, multiplication and subtraction in the environment used by the factorial procedure. These bindings are part of the experiment. Running the driver does not require an interactive read-eval-print loop or a Scheme procedure that evaluates arbitrary text through the host.

To reproduce the run in a checkout with workspace dependencies installed, start at the repository root.

```sh
ticket=ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme
node "$ticket/scripts/programs.mjs" compile-factorial > /tmp/sicp-compiler.scm
npm run -s scheme -w apps/scheme -- /tmp/sicp-compiler.scm
```

The program extractor verifies the source digests before selecting the reviewed ranges. It combines sections that have a common meaning in this experiment. The published chapter files also contain alternative definitions, exercises and examples intended for different evaluators. Loading all the files in order would assign competing meanings to some of the same names.

## How a generated name becomes an instruction operand

The smaller [branch example](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/examples/13-compiler.scm) isolates one part of the compiler. The following procedure increments a private counter each time it assigns a label.

```scheme
(define next
  (let ((counter 0))
    (lambda (base)
      (set! counter (+ 1 counter))
      (string->symbol
       (string-append (symbol->string base)
                      (number->string counter))))))
```

The procedure `(next 'else)` returns the symbol `else1` on its first call. The counter is a location shared across invocations. A closure containing a copy of its initial value would repeat the suffix 1. The [expander](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/src/expand.ts) gives every binding an identity and marks those assigned by `set!`. The [lowering](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/src/lower.ts) allocates a cell for such a binding. A closure captures the address of that cell. Reads and assignments access the same memory through the captured address.

The example generates two labels in a `let*` so their order is explicit. It then constructs this template.

```scheme
`((branch ,alt) ,@left (goto ,done) ,alt ,@right ,done)
```

Here the initial backtick introduces a template. A comma evaluates one expression and inserts its value. A comma followed by an at sign evaluates a list and inserts each of its elements. With the two one-instruction sequences from the example, the resulting list is

```scheme
((branch else1) (load 1) (goto done2) else1 (load 2) done2)
```

The [template expander](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/src/data.ts) tracks nesting depth. Entering another template increases depth. An unquote decreases it. Only a transition to depth zero takes the operand back to expression expansion. Ordinary list elements produce calls to the pair constructor. A splice uses the library binding of `append`, even if the caller has a local variable with the same name.

## Why a runtime symbol table matters

Literal symbols alone could be represented by their position in a compile-time table. A procedure that generates names during execution needs a way to add new spellings and find previously interned ones. Interning means that all uses of a particular spelling share a single representation. For example, converting the computed string `"else1"` to a symbol must agree with the literal `'else1`.

The [text representation](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/src/text.ts) uses immutable UTF-8 records in the module’s memory. The first four bytes contain the address of the preceding record. The next four contain the byte length. The encoded text follows, padded to a whole number of eight-byte words. A static data segment initializes the records known at compile time.

To concatenate two strings, the program allocates a candidate record and copies the input bytes into it. It compares the length and bytes against the records reachable from the current head. When a match exists, the allocator can release the candidate by resetting its next address because no other allocation intervened. Otherwise the program installs the candidate at the head. A linear search keeps the implementation small and makes the number of distinct spellings a cost to measure for larger programs.

The representation of each Scheme value is a 64-bit word. The low bits identify how to read the remaining bits. The pointer rules exploit the eight-byte alignment of objects.

| Value | Encoding | Interpretation |
|---|---|---|
| Exact integer | Low two bits zero | Arithmetic shift right by two, within signed 32-bit bounds |
| False, true, empty list | 2, 6, 10 | Distinct immediate constants |
| Closure | Address plus 1 | Code index and captured values |
| Symbol | Text address plus 2 | Canonical spelling |
| Pair | Address plus 3 | First and second Scheme values |
| String | Text address plus 5 | Same spelling as the corresponding symbol |
| Inexact real | Address plus 7 | One double-precision value |

Text addresses start at 16. This leaves the first two words unused and prevents the tagged form of a text record from colliding with false or the empty list. Converting a string to a symbol changes the tag, preserving the record address. An identity comparison of the resulting symbols then requires a word comparison. The identity test remains valid when a generated symbol refers to a record present in the original data segment.

## Calls assembled at runtime

An instruction in the textbook simulator can name an operation and supply a list of operand procedures. The simulator invokes the operands, collects the results and calls `apply`. The number of arguments need not be present as a literal at that call site.

Let `W` be the largest fixed parameter count of any procedure in the closed program. The dispatcher receives the closure, the actual count of arguments supplied in the first `W` positions, a list of surplus arguments and the `W` argument slots. The count prevents a missing argument from being mistaken for zero. A fixed-arity procedure checks both its count and the absence of surplus arguments. A rest procedure requires its fixed prefix, then reconstructs the remainder in source order. The program copies the list passed through `apply` so mutation of a rest argument cannot change the caller’s list structure.

A call in tail position can pass these values directly to the dispatcher’s loop header. When computation remains after the call, the dispatcher is invoked as an ordinary Mid function. For example, in `(+ 1 (length xs))` the caller must preserve the pending addition. In a tail-recursive list traversal the next iteration needs only the new argument values. In the [Scheme reference](https://standards.scheme.org/official/r7rs.pdf), section 3.5 specifies proper tail recursion. Here the loop removes growth in the number of dispatcher activations for successive tail transfers. An allocating loop still consumes arena memory.

Derived procedures such as `map`, `length` and `member` are [written in Scheme](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/src/library.ts). Their names resolve in the library’s own scope. A user-defined `map` is visible in its lexical scope, while a local binding of `car` cannot change the meaning of a reference inside the library’s `map`. Expanding a requested definition can request additional definitions. The compiler gives these bindings one outer recursive group so references remain valid regardless of discovery order.

## Arithmetic and delayed computation

The [numerical helpers](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/src/numbers.ts) perform exact operations on signed 32-bit integer operands using a 64-bit intermediate. The product of any two such operands fits before the compiler checks whether the result can be represented as a signed 32-bit integer. Exact division with zero remainder preserves the integer result. Non-integral division and mixed calculations use double precision. This permits numerical iteration in Chapter 1. It also sets a limit on what this experiment establishes about Scheme arithmetic. A computation that depends on exact rational division requires a different numeric representation.

Delayed streams test a different property. A promise contains a thunk, a procedure that computes its value when invoked. The compiled Scheme implementation stores a readiness bit separately from the cached result. A delayed expression returning false must still execute only once on repeated calls to `force`. The [stream test](https://github.com/go-go-golems/compiler-toolkit/tree/main/apps/scheme/test/data.test.ts) counts how many times a delayed expression changes a binding, then compares that count after two requests for its value.

## What the experiments establish

The evaluator programs returned 42 after a recursive list copy and an assignment. The register machine returned 2 for the greatest common divisor of 206 and 40. These checks separate evaluating expressions from assembling instructions before testing both in the compiler example.

The [recorded comparison](https://github.com/go-go-golems/compiler-toolkit/tree/main/ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/sources/compiler.jsonl) contains 55 selected programs. Each one produced the same scalar result on Guile, CTK Mid, WebAssembly and native Linux x86-64. The compiler-and-machine program occupied 58,891 bytes as WebAssembly in that run. This is a size observation for one input and build. No execution-speed measurement was made.

| Chapter | Selected programs | Included definition sites | Column-one definition sites in the source |
|---|---:|---:|---:|
| Procedural abstraction | 19 | 37 | 107 |
| Data abstraction | 14 | 40 | 233 |
| Modularity and state | 8 | 23 | 184 |
| Evaluators | 6 | 84 | 268 |
| Register machines and compilers | 8 | 88 | 125 |
| Total | 55 | 272 | 917 |

The denominator counts lines beginning with a top-level `define` form at column one. An included definition can contain unexecuted branches. Several definitions recur across programs, so the count of sites uses the union of their source locations. The remaining 645 sites, the exercises and general Scheme conformance remain distinct questions.

The [workspace suite](https://github.com/go-go-golems/compiler-toolkit/tree/main/ttmp/2026/12/13/CTK-SCHEME-003--compile-sicp-procedures-and-symbolic-data/sources/engines.txt) passed 47 tests with toolkit checks disabled and enabled. Those tests include 27 pinned Chibi assertions. The native and Wasm regression executes the label example twice per module to check that resetting the arena also resets the text table and private counter. A deliberate faulty selector that read a pair’s first field for its second caused three failures per mode. A separate capture bug surfaced after the faulty selector was restored. A library procedure discovered inside a user procedure had inherited the requester’s owner. Assigning its true outer owner ensured the closure acquired the required binding.

The first limit to consider when increasing the input size is lifetime. The compiler resets the arena at each entry. Live and dead objects share that arena throughout a run. Sustained workloads require collection or an analysis that proves which allocations can be reclaimed earlier. Other missing facilities include arbitrary precision, general library imports and first-class continuations. The current result establishes that a substantial, self-contained Scheme compiler and simulator can themselves be compiled and executed through CTK.
