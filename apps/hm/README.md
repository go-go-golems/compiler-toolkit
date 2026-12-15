# Let polymorphism and specialization

This private workspace infers principal types for a pure functional language. It compiles the typed program to specialized function bodies and a stack machine with explicit lexical environments. The compiler and the inspector share one toolkit stage graph.

[Try it](#try-it) · [Language](#language) · [Inspect the compiler](#inspect-the-compiler) · [Implementation](#implementation) · [Verification](#verification)

## Try it

After `npm ci` at the repository root with Node.js 22.18 or newer, run

```sh
npm run -s example -w apps/hm
printf '%s\n' 'fun f -> fun x -> f x' | npm run -s hm -w apps/hm -- - type
printf '%s\n' 'let id = fun x -> x in (id 21, id true)' | npm run -s hm -w apps/hm -- - run
```

The first command exercises [a reusable function at two types](src/example.ts). The other two print `forall a b. (a -> b) -> a -> b` and `[21,true]`. Replace `-` with a filename relative to `apps/hm`. Use `syntax`, `resolved`, `inferred`, `schemes`, `core`, `instances` or `closures` for JSON stage output. Running a recursive expression can diverge. Only execute trusted programs through the CLI.

## Language

A program is one closed expression. Names may contain letters, underscores, digits and trailing or internal apostrophes. They start with an ASCII letter or underscore. The keywords in this grammar are reserved.

```text
expr = let name = expr in expr
     | let rec name = fun name -> expr in expr
     | fun name -> expr
     | if expr then expr else expr
     | sum [ "==" sum ]
sum  = application { "+" application }
application = atom { atom }
atom = signedInteger | true | false | name
     | "(" expr ")" | "(" expr "," expr ")"
     | fst atom | snd atom
```

Applications and additions associate left. The two primitives require signed 32-bit integer operands. Addition wraps and equality returns a Boolean. A leading minus belongs to a decimal literal, so `n + -1` decrements n. Calls evaluate the function and its argument in that order. Conditionals evaluate only the selected arm.

Let-bound terms can be used at multiple types. A parameter or a recursive reference inside its own definition has one type. For example, `fun f -> (f 1,f true)` is rejected. Replacing the parameter with a let-bound identity function succeeds. A recursive curried function can return a closure.

```text
let rec go = fun n -> fun x ->
  if n == 0 then x else go (n + -1) x
in (go 5 true, go 3 42)
```

## Inspect the compiler

Save the following JavaScript blocks in order as `hm.mjs` in the repository root and run `node --conditions=ctk-source hm.mjs`.

```js
import { hm } from '@go-go-golems/ctk-hm'

const g = hm.compiler('let id = fun x -> x in (id 21, id true)')
console.log(g.stages().describe())          // no stage executed
console.log(hm.display(g.get('schemes').result)) // (Int * Bool)
console.log(hm.run(g.get('closures')))      // [21, true]
```

The compiler caches artifacts. Requesting `schemes` only requires parsing, resolution and inference. A caller can attach a new output without changing the original compiler definition.

```js
const extended = g.node('explanations', ['core'], core =>
  [...hm.occurrences(core).values()].map(use => use.help({ revision: 1 })))
extended.stages().get('explanations')
  .output('Uses').doc({ summary: 'Compare each use with its defining scheme.' })
console.log(extended.get('explanations'))
```

Help reads the solved use and binder types from one Core. Reading help does not rerun inference. Capture fresh occurrence handles after a source edit. Treat all graph results as read-only.

```js
const identity = hm.compiler('fun x -> x')
console.log(hm.display(identity.get('schemes').result)) // forall a. a -> a
for (const [type, value] of [[hm.int, 42], [hm.bool, true]]) {
  identity.set('entry', hm.arrow(type, type))
  console.log(hm.run(identity.get('closures'), { args: [value] }))
}
console.log(identity.runs('core')) // 1
```

Set a concrete entry type for a polymorphic result using `hm.int`, `hm.bool`, `hm.arrow(input, output)` and `hm.pair(left, right)`. Arguments are consumed in order as curried applications. Use ordinary integers, booleans and two-element arrays. Function results are opaque values that can be passed to another HM program expecting that concrete type. The host boundary validates these arguments. `budget` in the second argument to `hm.run` limits VM instructions and throws on exhaustion. It does not bound compilation or prove divergence.

## Implementation

```text
source -> syntax -> resolved -> inferred -> schemes
                                   |
                                  core
                                   |
entry ------------------------> instances
                                   |
                                closures -> run(args)
```

| Layer | Ownership and invariant |
| --- | --- |
| [Parser](src/parse.ts) and [resolver](src/resolve.ts) | Nodes carry postorder identities and zero-based UTF-16 ranges. Binder identities are unique within the tree. |
| [Types](src/types.ts) and [inference](src/infer.ts) | A fresh solver normalizes substitution links and excludes free environment variables from quantification. Inspect `inferred.work` for constraints, normalization calls and fresh variables. |
| [Core](src/core.ts) | Schemes and explicit type applications decorate the syntax tree. `hm.verify(core)` checks scope, quantification and type equations without invoking the solver. |
| [Specialization](src/specialize.ts) | Each lexical function cache reserves a slot before visiting recursive references. Separate enclosing instances own separate caches. |
| [Conversion](src/closures.ts) | Nested functions request their actual free bindings, including captures needed only by a descendant. Each code object contains its own instructions and capture layout. |
| [Runtime](src/execute.ts) | Each run owns its calls, value stack and environments. Calls in tail position reuse the continuation, including both arms of a final conditional and the body of a final let. |
| [Public API](src/index.ts) | Toolkit stage handles declare results and documentation. The public interface exposes the graph, type constructors and runtime. |

The example defines `f y = id (id y)` and applies f to 21, true and 22. The compiler requests seven function instances, reuses three and emits four bodies. This counts code generation work. It does not predict execution time.

The specialized functions are syntactic lambdas. A strict initializer such as `if b then (fun x -> x) else (fun y -> y)` is evaluated once and shared in the VM's uniform value representation. Inspect `instances.uniform` for these generalized bindings. Private unconstrained variables are represented with Int after inference. This is safe here because parametric operations cannot inspect runtime tags or overload behavior by type.

## Reuse local slots with two other compilers

Run `npm run -s slots -w apps/hm`. The [slot allocator](examples/allocate.ts) adds an optional output to the same HM graph. It applies the [pattern compiler](../match/README.md) to the instruction set. A match on each opcode records a read, write, fallthrough or branch. The [Datalog compiler](../datalog/README.md) turns these facts into a recursive analysis. Neither workspace is required by the normal HM CLI.

```text
closures → decode opcodes → edge, reads, writes
                                     ↓
                 reachable reads and conflicts
                                     ↓
                    assign slots → execute on the same VM
```

A slot is needed at a program point if this instruction reads it or a successor needs it. At a bind of X, exclude the locations of earlier locals Y with reads reachable from any successor. A dead write still occupies a location during the store. It must not overwrite another live value. The first free location after the argument and self slots is safe. Each activation owns its frame.

This rule depends on the [emitter](src/closures.ts). It binds each logical local once, emits only forward branches within a function and loads captured values before building a closure. The relation can include the current local and future definitions. The allocator uses only previously assigned locations. Apply the stage to freshly emitted code. Bytecode with reassignment or backward jumps would need a different analysis. The toolkit's SSA liveness utility expects a block IR. Here the recursive relations operate directly on bytecode positions.

The [example](examples/slots.ts) computes a recursive sum and returns `[15,17]`. The table counts distinct bound locations per function, excluding the two reserved slots. A reduction does not predict elapsed time. The [tests](test/slots.test.ts) check both successors of a conditional, shadowing, dead stores, captured values, recursion and graph edits. The generated expression corpus runs before and after allocation.

## Verification

See [inference and negative cases](test/inference.test.ts), [runtime and graph tests](test/runtime.test.ts) and [generated expressions and CLI checks](test/corpus.test.ts). Use [Gate](../../tools/gate/README.md) to request the workspace tests and typecheck.

The generated suite enumerates all ordered pairs of six type-preserving contexts over the two i32 extremes, zero and its immediate neighbors. Each of the 180 expressions has a host arithmetic oracle. This is a bounded comparison. Programs with effects, polymorphic recursion and native execution are outside this workspace. Large trees can exceed the host recursion limit during compilation and principal types can grow exponentially.
