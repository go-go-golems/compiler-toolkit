# Common Lisp source on CTK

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

The source reader accepts trusted single-package input, semicolon comments, parentheses, unescaped ASCII names, keywords, decimal integers and quoted atoms and nested or dotted lists. Names fold to uppercase. A module contains fixed-arity `defun` definitions and `defparameter` declarations with literal initial values. Use `compileSource(text, { file, entry })` for a named file and entry point. The default entry is `main`. A final expression becomes a zero-argument entry, so `compileSource("(values 1 :ok)")` works directly.

| Area | Supported source |
|---|---|
| Values | Integers, `nil`, `()`, `t`, quoted symbols and keywords, `values`, `multiple-value-bind` and `multiple-value-prog1` |
| Integer operations | `+`, `-`, `1+`, `1-`, binary `=` on integers and predicates `numberp` and `integerp` |
| Lists | `cons`, `list`, `list*`, `car`, `cdr`, the composed selectors through four levels, `first` through `tenth`, `rest`, `append`, `copy-list`, `length`, `reverse`, `push` and `pop` on variable places, and `multiple-value-list` |
| Predicates | `atom`, `consp`, `listp`, `endp`, `symbolp`, `eq`, `eql`, `equal`, `equalp` and `tree-equal` with the default comparison |
| Control | `if`, `cond`, `when`, `unless`, `and`, `or`, `not`, `null`, `progn`, `prog1` and `prog2` |
| Variables | `let`, `let*`, `setq`, `setf`, `incf` and `decf` on ordinary variable places. A declared special uses its dynamic binding. Other variables are lexical. |
| Transfers | Direct calls, `block`, `return`, `return-from`, `catch` and `throw` with literal symbol tags, and `unwind-protect` |

Arguments supplied by the host are integers. Every integer and arithmetic intermediate must fit signed 63 bits. Even source words denote integers. Odd words distinguish interned symbols and cons cells using the second low bit. The decoder returns integers as bigint and symbols as uppercase strings, including `'NIL'` and `':OK'`. Only NIL is false. Ordinary operands take a primary value, substituting NIL if the producer returned no values. The final form of a sequence can return any supported count. Every transfer must have a live destination. Use distinct parameters that are disjoint from declared specials. Reader macros, package qualifiers, declarations, general macros, strings and destructive changes to cells are outside this subset.

## Observing list results

Pass the memory view after invocation if a result or special contains a pair. The decoder copies the cells, preserving sharing across one observation. Decode before the next invocation resets the allocation pointer.

```ts
const lists = compileSource("(let ((x '(a . b))) (values x (cons 1 x)))");
const vm = instantiate(lists.program);
const raw = vm.invoke('run', []);
const { values } = lists.decode(raw, vm.mem0().dv);
// [{ car: 'A', cdr: 'B' }, { car: 1n, cdr: { car: 'A', cdr: 'B' } }]
// The second cell's cdr is the first cell.
```

Quoted lists live beyond the first memory page. New cells occupy two words each after the literal image. Calls may return shared tails, and every execution of `cons` allocates a distinct pair. In this subset `eq` and `eql` compare identity, while `equal`, `equalp` and default `tree-equal` compare recursively. `car` and `cdr` accept pairs and NIL. `length`, `reverse`, `endp` and all but the final argument to `append` require proper lists. A final `append` argument can be any supported value. `copy-list` preserves a dotted tail. Recursion, including list traversals, must fit the shadow stack. The [pairs example](examples/pairs.lisp) projects results into scalars for native hosts.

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
