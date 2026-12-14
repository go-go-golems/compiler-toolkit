# CTK Scheme

## Run the SICP compiler

[The SICP programs](../../ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/index.md) include both evaluators, the register machine and the compiler from Chapter 5. From the repository root after `npm install`, run

```sh
ticket=ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme
node "$ticket/scripts/programs.mjs" compile-factorial > /tmp/sicp-compiler.scm
npm run -s scheme -w apps/scheme -- /tmp/sicp-compiler.scm
```

The result is `720`. CTK compiles the Scheme implementation of the compiler and machine into Mid. That program compiles a factorial procedure, assembles its instruction sequence, starts the register machine and reads the result register. Run `node "$ticket/scripts/programs.mjs"` to list the other selections.

## Start with a small example

This private workspace compiles a closed Scheme program to CTK Mid. The command below evaluates a macro whose caller shadows both a local temporary and the template's addition operator. It prints `42`.

```sh
cd apps/scheme
npm run -s scheme -- examples/03-hygiene.scm
npm run -s scheme -- examples/03-hygiene.scm core
npm run -s scheme -- examples/03-hygiene.scm mid
npm run -s scheme -- examples/03-hygiene.scm wasm > /tmp/hygiene.wasm
```

Use `core` to inspect binding IDs, free variables and storage decisions. Use `mid` to follow return edges and jumps to the dispatch block. The default mode executes the verified Mid program through `@go-go-golems/ctk-run`. The `wasm` mode emits binary bytes on stdout. A Node caller can inspect the same program through the public API with `node --conditions=ctk-source`.

```js
import { compile } from '@go-go-golems/ctk-scheme';

const app = compile('(let ((n 40)) ((lambda (x) (+ n x)) 2))', 'example.scm');
console.log(app.run());       // 42
console.log(app.core);        // resolved procedures and captures
console.log(app.snapshots()); // workbench IR lines, source locations and edges
const program = app.program; // MidProgram for the toolkit backends
const bytes = app.wasm();
```

## Input

Use an optional `(import (scheme base))`, leading definitions and one or more expressions. The last value is the result. Mid and Wasm expose a zero-argument `main` returning a tagged i64. `compile(...).run()` decodes numbers and Booleans directly, and returns Scheme display text for lists, symbols, strings and procedures. For a Wasm instance, use `decode(raw, new DataView(instance.exports.memory.buffer))` after invoking `main`. Decoding an integer or Boolean requires only the word.

- Definitions support variables, fixed arguments, dotted rest lists and rest-only lambdas. Internal definitions initialize left to right. The operator and its operands evaluate from left to right. `apply` accepts a fixed prefix and a final list.
- `lambda`, `let`, named `let`, `let*`, `letrec`, `letrec*`, `begin`, `if`, `cond`, `and`, `or` and `set!` preserve lexical bindings. Only `#f` is false. A tail call jumps to the dispatcher, including when the arguments come from a list.
- Read Booleans, decimal numbers, ordinary identifiers, one-line strings with JSON escapes, line comments, lists, dotted pairs, quotation and quasiquotation. Nested templates, unquote and splicing work in instruction sequences.
- Use `cons`, `car`, `cdr`, composed selectors through four levels, pair mutation, `list`, `append`, `reverse`, `length`, `list-ref`, `list-tail`, `map`, `for-each`, membership and association searches. The list procedures operate on finite lists. `list?` checks cycles. `equal?` compares finite trees. `eq?` compares identity, including interned symbols. Convert between symbols and immutable strings, combine strings with `string-append` and print signed decimal integers with `number->string`.
- Exact integer arithmetic uses signed 32-bit inputs and results. Non-integral division, decimals and `sqrt` use double precision. The supported domain excludes calculations that depend on exact rational arithmetic. Use arithmetic and comparison operators, signed quotient, remainder, modulo, rounding, `gcd`, absolute value, and `expt` with integer exponents. See [the primitives](src/core.ts) and [Scheme procedures](src/library.ts).
- `delay` produces a memoized computation, `force` invokes it and `cons-stream` delays the tail. `define-syntax` accepts one `syntax-rules` clause with an empty literal set and flat distinct positional variables. Its template can introduce lexical bindings and refer to names visible at definition time.

The generated program uses a growable arena. Each invocation of `main` resets the arena and intern list. Ordinary non-tail recursion consumes stack. Even a tail-recursive computation can exhaust memory by allocating many objects. General collection, the full numeric tower, library loading, general macros, continuations, ports and interactive redefinition remain outside this compiler. A call to `error` traps without a Scheme condition object.

## Examples

| Program | Expected result | Behavior to inspect |
|---|---:|---|
| [Mutual recursion](examples/01-mutual.scm) | −32664 | A non-tail caller adds 100 after 65,537 tail transfers. |
| [Shadowing](examples/02-shadow.scm) | 42 | A local binding selects subtraction for the inner call. |
| [Hygiene](examples/03-hygiene.scm) | 42 | Template and input references retain distinct lexical origins. |
| [Shared locations](examples/04-shared.scm) | 2 | Two sibling closures share a counter. Separate factory calls remain independent. |
| [Higher-order calls](examples/05-higher-order.scm) | 42 | A closure passed to a loop retains its captured argument. |
| [Memory growth](examples/06-growth.scm) | 1 | A new closure per iteration crosses a Wasm page boundary. |
| [Branch](examples/07-branch.scm) | `#t` | An integer zero selects the true branch and the selected procedure's arity. |
| [Symbolic differentiation](examples/08-derivative.scm) | `#t` | A product rule builds and checks a symbolic expression. |
| [Queue](examples/09-queue.scm) | 42 | A front and a rear reference share mutable cells. |
| [Newton iteration](examples/10-newton.scm) | `#t` | Mixed numeric operations converge to a square root. |
| [Rest lists](examples/11-apply.scm) | 42 | A procedure table selects arithmetic using `apply`. |
| [Streams](examples/12-stream.scm) | 42 | Only the requested stream prefix is forced. |
| [Compiler labels](examples/13-compiler.scm) | `#t` | A template splices instructions and generates symbols. |

The [SICP implementation ticket](../../ttmp/2026/12/13/CTK-SCHEME-003--compile-sicp-procedures-and-symbolic-data/index.md) explains compiled library procedures, the calling convention and the representation of generated labels. The [lexical core ticket](../../ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/index.md) contains the design, diary and a separate differential suite against Guile. It runs the trusted examples through Mid, Wasm and the native CTK host.

## Upstream coverage

The workspace tests also run [27 assertion sites](test/chibi/r7rs.scm) from Chibi Scheme's [R7RS suite](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm), under the [upstream license](test/chibi/COPYING). Each case retains the original setup and expected value. The harness compiles the selected expression and compares its Mid result against that literal. The pinned file has 986 lines starting with a plain `(test ` form after indentation. The five reviewed sections contain 347 of those sites and the fixture selects 27. Specialized test macros and dynamic execution counts are separate. These figures measure selection and do not imply a percentage of the R7RS language implemented. The [selection and reproduction notes](../../ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/design-doc/01-scheme-lexical-core-and-runtime-lowering.md#upstream-r7rs-coverage) explain exclusions. The tests run offline and have no Chibi runtime dependency.
