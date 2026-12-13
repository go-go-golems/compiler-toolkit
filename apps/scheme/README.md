# Scheme lexical core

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

Use an optional `(import (scheme base))`, a sequence of leading definitions and one or more expressions. The final result must be an integer or Boolean. Files use proper lists, decimal integers, Booleans, ordinary identifiers and semicolon line comments. Exact operands and arithmetic results must fit signed 32 bits.

- `define` supports a variable or procedure signature. Internal definitions have `letrec*` initialization order. Procedures take a fixed number of arguments.
- `lambda`, `let`, named `let`, `let*`, `letrec*`, `begin`, three-operand `if` and `set!` work with lexical bindings. Use `set!` for its effect. Only `#f` is false.
- `+ - * = < <= > >=` take two integers. `zero?` and `not` take one value, with `zero?` requiring an integer. Primitives can be passed as values and shadowed. Applications evaluate the operator and arguments from left to right.
- `define-syntax` accepts one `syntax-rules` clause with an empty literal set and flat distinct positional variables. The template can introduce lexical bindings and refer to names visible at definition time. Recursive transformers, ellipses and generated definitions are outside this subset.

The runtime uses tagged words, lexical cells and closures in a growable linear-memory arena. An ordinary call preserves pending work. A tail call in a procedure reuses the current dispatcher activation. Memory used by newly allocated closures and cells is reclaimed at the end of a run. Allocating loops can still exhaust available memory. There is no general collector, numeric tower, library loader or first-class continuation support yet.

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

The [implementation ticket](../../ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/index.md) contains the design, diary and a separate differential suite against Guile. It runs the trusted examples through Mid, Wasm and the native CTK host.

## Upstream coverage

The workspace tests also run [27 assertion sites](test/chibi/r7rs.scm) from Chibi Scheme's [R7RS suite](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm), under the [upstream license](test/chibi/COPYING). Each case retains the original setup and expected value. The harness compiles the selected expression and compares its Mid result against that literal. These are 27 selected sites out of 347 plain `test` sites in the five reviewed sections. The [selection and reproduction notes](../../ttmp/2026/12/13/CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/design-doc/01-scheme-lexical-core-and-runtime-lowering.md#upstream-r7rs-coverage) explain exclusions. The tests run offline and have no Chibi runtime dependency.
