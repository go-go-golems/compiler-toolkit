# Common Lisp calls on CTK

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

## Domain

- Declare an entry name, fixed-arity definitions with distinct lexical parameters, and integer initializers for every special. Names are resolved identities represented by strings. Parameters and specials must be disjoint. A tag is a keyword such as `:done`.
- A scalar is an integer, a parameter or special reference, or binary `+` or `-` on scalars. Use safe integer literals or `bigint` and pass arguments as `bigint`. All intermediates must fit signed 64 bits.
- Forms support `values`, direct `call`, `if` with an integer `=` test, single-special `let` and `setq`, `catch` and `throw`, and the two-form variants of `progn`, `multiple-value-prog1` and `unwind-protect`. Calls and assignments take scalar operands. Every transfer must target a live binding.
- Execution is single-threaded. Frames, argument arrays, special and tag state, and result areas share one 64 KiB page. Programs must fit the shadow stack and host call depth. The reader, packages, closures, heap allocation, collector and other Common Lisp data types are outside this milestone.

Each call to `run` starts with the declared initial bindings. The decoder reports all returned integers, including a possible empty sequence, plus the final values of the specials. The host vector contains a count, a payload padded to the largest producer in the program and the final specials in declaration order. Internal functions use a caller-owned area and return a single active destination token. A cleanup that completes normally leaves the pending area alone.

See [the shared fixture](test/transfer.ts) and [tests](test/transfer.test.ts) for nested exits, recursive activations and observable cleanup effects. [The implementation report](../../ttmp/2026/12/13/CTK-CL-002--cross-function-common-lisp-values-and-exits/design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md) gives gate commands for the regular workspace and the SBCL differential experiment.

The [ANSI coverage notes](test/ANSI.md) identify 24 additional upstream cases translated to the typed ABI, the semantic substitutions made in each group, and the independent SBCL source audit.
