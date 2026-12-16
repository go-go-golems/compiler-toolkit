# CTK Scheme

Compile a closed Scheme program to [Mid](../../packages/mid/README.md). Run it with the Mid interpreter, inspect its resolved bindings or emit WebAssembly.

[Small example](#start-with-a-small-example) · [SICP compiler](#run-the-sicp-compiler) · [Checked passes](#checked-nanopass-experiment) · [Supported input](#input) · [Upstream tests](#upstream-coverage)

## Start with a small example

Run `npm ci` once at the repository root. The command below evaluates a macro whose caller shadows both a local temporary and the template's addition operator. It prints `42`.

```sh
cd apps/scheme
npm run -s scheme -- examples/03-hygiene.scm
npm run -s scheme -- examples/03-hygiene.scm core
npm run -s scheme -- examples/03-hygiene.scm mid
npm run -s scheme -- examples/03-hygiene.scm wasm > /tmp/hygiene.wasm
```

Use `core` to inspect binding IDs, free variables and storage decisions. Use `mid` to follow direct calls, table calls and self-recursive loop edges. The default mode executes the verified Mid program through `@go-go-golems/ctk-run`. The `wasm` mode emits binary bytes on stdout. [Validate the resulting file with the Wasm frontend](../wasm/README.md#running-it). A Node caller can inspect the same program through the public API with `node --conditions=ctk-source`.

```js
import { compile } from '@go-go-golems/ctk-scheme';

const app = compile('(let ((n 40)) ((lambda (x) (+ n x)) 2))', 'example.scm');
console.log(app.run());       // 42
console.log(app.core);        // resolved procedures and captures
console.log(app.snapshots()); // workbench IR lines, source locations and edges
const program = app.program; // MidProgram for the toolkit backends
const bytes = app.wasm();
```

## Run the SICP compiler

[The SICP programs](../../ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/index.md) include both evaluators, the register machine and the compiler from Chapter 5. From the repository root after installing the workspaces, run the following commands.

```sh
ticket=ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme
node "$ticket/scripts/programs.mjs" compile-factorial > /tmp/sicp-compiler.scm
npm run -s scheme -w apps/scheme -- /tmp/sicp-compiler.scm
```

The result is `720`. CTK compiles the Scheme implementation of the compiler and machine into Mid. That program compiles a factorial procedure, assembles its instruction sequence, starts the register machine and reads the result register. Run `node "$ticket/scripts/programs.mjs"` to list the other selections.

## Checked Nanopass experiment

For independent demands, keep the graph from `compiler(text, { file, modules, heap })`. Reading the output labels or stage help runs no compiler code. A direct demand reads and expands once, leaving L0 through L3 unevaluated. A checked demand reuses that expansion, verifies each language and produces its own Mid program. Every `run()` creates a fresh instance.

```js
import { compiler } from '@go-go-golems/ctk-scheme';

const g = compiler('(let ((x 40)) (+ x 2))', { file: 'sum.scm' });
const outputs = g.stages().filter(s => s.label);
g.stages().get('checked').doc(selection => ({
  summary: 'Checked Core lowered to Mid', detail: selection.fn ?? 'All procedures'
}));
const direct = g.get('direct');
const checked = g.get('checked');
console.log(direct.run(), checked.run(), g.runs('expanded')); // 42 42 1
g.set('heap', { stress: true }).get('checked').run();
```

Change an input by calling `set` with its replacement. Changing `file` or `source` invalidates the reader. Replacing `modules` (a map of library name to source text) invalidates expansion. Replacing `heap` only requires the next requested lowering. A bundle already returned retains its program. Treat cached inputs and results as read-only.

Use `compileNanopass(source, file?, modules?, heap?)` to run the same expansion, Mid lowering and host with three extra transformations. The default `compile` still lowers expanded Core directly. Both routes support the same closed input programs and pass the same optional `HeapOptions` to the lowerer. To inspect the intermediate languages before lowering, use `experiment(source, file?, modules?)` and request a stage by name.

```js
import { compileNanopass } from '@go-go-golems/ctk-scheme';

const app = compileNanopass('(import (scheme base)) (let ((x 40)) ((lambda (y) (+ x y)) 2))');
for (const name of ['L0', 'L1', 'L2', 'L3']) {
  const { core, expressions } = app.stages.get(name);
  console.log(name, expressions, core.bindings.length);
}
console.log(app.run()); // 42
```

| Stage | Property checked on top of the previous language |
|---|---|
| L0 | Resolved lexical references, closure captures and binding identity |
| L1 | No singleton or directly nested sequences |
| L2 | Each predicate is a literal, constant or binding read |
| L3 | Call operators and all arguments are atomic |

The stage graph caches a Core and its expression count at each boundary. Treat retrieved trees as read-only. They share original binding objects and closure layouts. Passes visit the main expression and every procedure body. L3 puts the operator and arguments in one group of fresh, nonrecursive bindings, evaluated from left to right before the call. It leaves an operator read in place when `planCalls` proves the binding always refers to the same lambda. This keeps direct calls and self-loop lowering available. In `(let ((x 1)) (cons x (begin (set! x 2) x)))`, the first read observes 1. Delaying that read until after the second argument would change the result from `(1 . 2)` to `(2 . 2)`.

The [Nanopass tests](test/nanopass.test.ts) reject malformed intermediate forms and run the complete [pinned Chibi program](test/chibi/README.md) against the same ordered observations used by the direct route. Core expression counts include newly introduced names and binding reads. The tests report Mid values separately because those names need not generate instructions.

## Input

Use an optional leading `import` followed by definitions and expressions. The last value is the result. Mid and Wasm expose a zero-argument `main` returning a tagged i64. `compile(...).run()` decodes numbers and Booleans directly, and returns Scheme display text for lists, symbols, strings and procedures. For a Wasm instance, use `decode(raw, new DataView(instance.exports.memory.buffer))` after invoking `main`. Small integers and Booleans need only the word. Larger integers require memory and decode as decimal text outside the JavaScript safe integer range.

`compile(source).instantiate()` resolves the program's Mid imports. The transcendental functions `exp`, `log`, `sin`, `cos`, `tan`, `asin`, `acos` and `atan` use typed imports only when referenced. Supply `{ math: Math }` to the Wasm host for such modules. The native spec host does not supply these imports.

String parsing and floating-point printing use Scheme host services in `compile(source).instantiate()`. The host allocates values through the module's allocator and interns spellings through the same text routine as compiled expressions. Integer-only formatting in freestanding programs needs no host services. At the conversion boundary, CTK follows the pinned 64-bit Chibi reader in rejecting nondecimal alphabetic denominator digits after a numerator overflows Chibi's signed fixnum. Source literals retain their explicit radix. See `sexp_read_number` in Chibi `sexp.c` and `sexp_read_bignum` in `bignum.c` at the [pinned revision](test/chibi/README.md).

- Definitions support variables, fixed arguments, dotted rest lists and rest-only lambdas. Internal definitions initialize left to right. The operator and its operands evaluate from left to right. `apply` accepts a fixed prefix and a final list.
- `lambda`, `let`, named `let`, `let*`, `letrec`, `letrec*`, `begin`, `if`, `cond`, `and`, `or` and `set!` preserve lexical bindings. Only `#f` is false. A known self-tail call jumps to the procedure entry with fresh arguments. Other tail calls use Mid direct or indirect tail transfers, including when the arguments come from a list.
- Read Booleans, decimal numbers, ordinary identifiers, multiline strings, hexadecimal escapes, escaped identifiers, line, nested block and datum comments, lists, dotted pairs, quotation and quasiquotation. Nested templates, unquote and splicing work in instruction sequences.
- Use `cons`, `car`, `cdr`, composed selectors through four levels, pair mutation, `list`, `append`, `reverse`, `length`, `list-ref`, `list-tail`, `map`, `for-each`, membership and association searches. Use `make-list` to allocate a list, `list-set!` to update it, and an optional comparator with `member` and `assoc`. List traversals assume finite lists except that `map` and `for-each` stop at the shortest input, which may be paired with a cyclic list. `list?` checks cycles. `equal?` compares finite trees. `eq?` compares identity, including interned symbols. Compare two or more Booleans or interned symbols with `boolean=?` and `symbol=?`. Use `number->string` or `string->number` with an optional radix of 2, 8, 10 or 16.
- Convert strings to and from symbols, lists, vectors and UTF-8 bytevectors. Use `string-copy` to make a mutable copy of a literal. Edits preserve aliases and index Unicode scalars. Slices use an inclusive start and an exclusive end. Indexing decodes the text on each call. String comparisons support full Unicode case folding.
- Characters are Unicode scalars. Use `char?`, `integer->char`, `char->integer`, character predicates, comparisons, simple case conversion and `digit-value`. The compiler embeds the needed character ranges in Mid data. The [generated tables](src/unicode-data.ts) are derived from the Unicode 15.1.0 character database with `node tools/unicode.mjs /path/to/ucd` in this workspace. See the [Unicode license](UNICODE-LICENSE.txt).
- Read vectors and bytevectors as literals. Create, index, mutate, compare, append and copy both kinds, including overlapping ranges. Use `vector-map`, `vector-for-each`, `vector-fill!`, `vector->list` and `list->vector`. Bytevector elements are packed unsigned bytes in linear memory.
- Exact integer arithmetic promotes signed 32-bit immediates to signed magnitudes with 15-bit digits. Small results return to immediates. Division of exact numbers returns an integer or a reduced rational. Decimals and `sqrt` use double precision. Rectangular numbers retain the exactness of each component. Use `make-rectangular`, `make-polar`, `real-part`, `imag-part`, `magnitude` and `angle`. Use `exact`, `inexact`, `numerator`, `denominator` and `rationalize` for conversions. Use arithmetic and comparison operators, signed quotient, remainder, modulo, `floor/`, `truncate/`, rounding, `gcd`, `lcm`, absolute value, `exact-integer-sqrt`, and `expt` with integer exponents. See [the primitives](src/core.ts) and [Scheme procedures](src/library.ts).
- Use `case`, `do` and `case-lambda` for selection, iteration and ordered arity dispatch. Exchange multiple results with `values`, `call-with-values`, `define-values`, `let-values` and `let*-values`. Define generative records with `define-record-type`.
- `delay-force` follows a promise in tail position. Use `make-promise` and `promise?` for completed promises and identification. `delay` produces a memoized computation, `force` invokes it and `cons-stream` delays the tail. `define-syntax`, `let-syntax` and `letrec-syntax` support ordered `syntax-rules` clauses with lexical literals, wildcards, dotted patterns, nested repeated groups, custom ellipses and definition-site references.

String and bytevector ports use the Scheme host. `read` preserves datum labels and sharing. `write` prints cycle labels, `write-shared` also labels repeated structure, and `display` prints unquoted text. Import `(ctk observe)` alongside `(scheme base)` to use `observe!`. Pass a callback to `compile(source).instantiate((word, memory) => ...)` and decode in that callback before execution resumes.

Each procedure has a Mid function. After continuation conversion, `src/calls.ts` finds immutable lambda bindings by lexical identity. Fixed-arity procedures used only as operators receive captured words and arguments directly. If a procedure escapes, its closure retains a table slot and its own captures. Known calls can still name that function directly. A computed operator uses the table after a procedure-tag check. A `set!` to the binding makes every call through it dynamic.

Ordinary non-tail recursion consumes stack. Programs using `call/cc` reify continuations as closures. `dynamic-wind` restores dynamic bindings on transfer. Use `parameterize`, `guard`, `with-exception-handler`, `raise` and `raise-continuable` for dynamic state and conditions. Primitive traps can still terminate execution without raising a Scheme condition.

`compile(source, file, modules)` accepts a map from space-separated library names to source preludes. The recognized Scheme libraries share a scope. The compiler handles quoted `eval` operands in a new lexical scope for the supported literal environments. General computed evaluation, library export isolation and interactive redefinition remain open.

Pass a `System` to `run(system)` or `instantiate(observer, system)` to supply a virtual file map, environment, command line and clocks. No process environment or filesystem access is needed. The default seconds clock uses Unix time without a leap-second correction.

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

Both workspace test modes check the [full Chibi R7RS-small baseline](test/chibi/README.md) offline. All 1,240 observations must match the independent reference on Mid. The 1,240 reference assertions include the former 27-case selection.

## Memory and collection

Each `main` invocation resets the heap and intern table. Scheme procedure entries, including jumps back to a self-tail loop, can trigger a compiled copying collector. It follows suspended callers, procedure arguments, continuation cells and the reachable object graph. Only surviving spellings stay interned. Keep raw results only until the next invocation and decode observer arguments inside the callback.

```ts
const source = "(let loop ((n 4096) (last #f)) (if (= n 0) (car last) (loop (- n 1) (cons n '()))))";
const app = compile(source, 'pressure.scm', undefined, { heapBytes: 512, rootBytes: 1024 });
const vm = app.instantiate();
const [result] = vm.invoke('main', []);
console.log(decode(result as bigint), vm.invoke('__reclaimed', [])[0]);
```

Pass heap options as the fourth argument to `compile` or the second argument to `lower`. Sizes are positive multiples of eight bytes. The root stack defaults to one 64 KiB page. The active heap grows as needed up to `heapBytes`, which defaults to the largest aligned capacity leaving room for a copy of the entire heap in 32-bit linear memory. The copy buffer starts just after the occupied heap. A bounded heap must fit each live graph and the allocations until the next poll. Straight-line allocation and host calls finish without collection. A large retained list, a deep non-tail call chain or a burst larger than the available space can still trap.

Use `stress: true` to collect on every procedure entry with a nonempty heap and poison discarded bytes. The zero-argument exports `__collections` and `__reclaimed` count collections and reclaimed bytes modulo 2³² since entering `main`. `__copied` reports the last live byte count including headers. Host port state and host input buffers are outside the linear-memory bound.

### Read a native heap result

A Scheme pair result is a tagged address in the current instance. Use [Run's native instance](../../packages/run/README.md) on a supported Linux host for trusted modules with no host services. Read a **prefix beginning at zero** so the decoder can use absolute addresses. In this example the active heap, its copy area, the root stack and the fixed data all fit in the initial memory. Arbitrary programs may grow memory beyond the initial size.

```ts
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { PAGE } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';

const g = compiler("(let ((p (list 42))) (list p p))", {
  heap: { heapBytes: 4096, rootBytes: 1024 },
});
const app = g.get('checked'); // or g.get('direct')
const vm = nativeInstance(app.program);
try {
  const [raw] = vm.invoke('main', [], { params: [], results: ['i64'] });
  const memory = vm.snapshot(0, app.program.module.mems[0]!.limits.min * PAGE);
  console.log(decode(raw, memory)); // ((42) (42))
} finally {
  vm.close();
}
```

A snapshot owns its copy. Capture it after the call and before invoking `main` again. Printing a list loses sharing information. The [native re-entry test](test/publication.test.ts) also compares the two references within each result after collection.
