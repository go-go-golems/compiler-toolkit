# ctk-elixir

Compile a sequential Elixir module into executable Ex IR. Node 22.18+ runs the TypeScript. Source parsing also needs the `elixir` executable. From the repository root after `npm install`, try

```sh
npm run ex -w apps/elixir -- examples/demo.ex sum \
  '["list",[["integer","2"],["atom","skip"],["integer","5"]]]' '["integer","0"]'
# ["integer","7"]
npm run ex -w apps/elixir -- examples/demo.ex keep_fixture
npm run ex -w apps/elixir -- examples/demo.ex  # print Ex
```

## Inspect a program

The main export accepts a normalized module such as [examples/demo.json](examples/demo.json). It works without Node or BEAM. In Node, use `--conditions=ctk-source` and the separate parser entry point to start with source.

```ts
import { compile, list } from '@go-go-golems/ctk-elixir';
import { parse } from '@go-go-golems/ctk-elixir/node';

const source = parse(text, 'demo.ex');
const program = compile(source);
program.run('sum', list(2n, 'skip', 5n), 0n); // 7n
const { decisions, ex } = program.snapshots('sum/2');
```

Both snapshots use the workbench's `IRSnapshot` format. They share the real CFG, with each decision's branch targets in success then failure order. Source locations use `file:line:column`. The `module` property exposes the toolkit module for inspection. Use `run` to resolve local functions and supply the interpreter's call context.

## Run compiled functions

```sh
npm run ex -w apps/elixir -- --engine native --stress-gc --stats examples/demo.ex sum \
  '["list",[["integer","2"],["atom","skip"],["integer","5"]]]' '["integer","0"]'
```

Choose `ex` (default), `mid`, `wasm` or `native`. Omit the function to inspect Ex or the lowered Mid IR. Compiled modes accept `--stats` to print root and heap counts on stderr and `--stress-gc` to collect and overwrite discarded memory before each allocation. Native runs require Linux x86-64 or AArch64 with a C compiler. WebAssembly needs tail calls.

```ts
import { lower, midSession, wasmSession } from '@go-go-golems/ctk-elixir/mid';
import { nativeSession } from '@go-go-golems/ctk-elixir/native';

const lowered = lower(source, { stress: true });
const instance = nativeSession(lowered);
try {
  for (const engine of [midSession(lowered), wasmSession(lowered), instance]) {
    console.log(engine.run('keep_fixture'), engine.statistics());
  }
} finally {
  instance.close();
}
```

Each call starts with an empty heap. Arguments and results can contain integers, atoms, tuples and proper lists. Compiled functions can create and invoke closures internally. Closures cannot cross the compiled session boundary. Local tail calls transfer directly, including between functions. Non-tail recursion still consumes stack.

The first 64 KiB page holds precise roots. Two copying spaces default to one page each. Set `lower(source, { space: bytes })` for larger inputs. The input graph must fit in one space, as must the surviving objects plus the next allocation. Exhaustion traps. Heap statistics count program allocations separately from input loading. The host exchanges individual words, so large inputs can spend significant time in transport.

## Local allocation elimination

[Allocation.walk/2](examples/allocation.ex) builds a tuple, a list cell and a closure on each iteration. The lowered program can use their constituent values directly. Compare `lower(source, { specialize: false })` with `lower(source)`. The `eliminated` field counts static constructors, and `statistics().allocations` counts allocations executed during the last call. Returning the object, testing its equality or passing it to another function retains its representation. A field expression can still raise even when its result is unused.

## Language and values

- A single `defmodule` contains ordered `def` and `defp` clauses grouped by name and arity. Use parentheses for zero-argument calls. Bodies support sequences, bindings, local calls, anonymous functions with lexical capture and invocation via `f.(x)`, integer addition and subtraction, tuples, proper lists and `case`.
- A pattern can bind a variable, ignore a position with `_`, compare a literal, or destructure a tuple or list. Repeated variables in one pattern require structural equality. Guard tests include `is_integer`, `is_atom`, `===` and conjunction with `and`. Clause selection retries the original arguments on a failed test or guard.
- Calls to the same function in tail position jump to the matching header, including through a final `case`. Other calls use the host stack. The interpreter uses the toolkit's default execution fuel per invocation.
- Integers are bigint, atoms are JS strings including `'true'`, `'false'` and `'nil'`. The empty list is `null`. Use `tuple(...items)`, `cons(head, tail)` and `list(...items)` for immutable aggregates. CLI and reference terms use `encode` and `decode` with explicit tags for atoms, decimal integers, tuples and lists.
- The [reference samples](examples/reference.json) include function-clause, case-clause, binding and arithmetic failures. [Demo.keep_fixture/0](examples/demo.ex) retains one list tail through a tuple, allocates a new cons and returns both. A unit check additionally verifies identity of the shared tail.

## Evidence

`src/quote.exs` uses `Code.string_to_quoted!` with source columns and literal metadata. It never loads or evaluates the input module. Only `test/reference.exs` loads the trusted demo. Regenerate the checked-in artifacts from this directory using the recorded Elixir and OTP versions.

```sh
elixir src/quote.exs demo.ex < examples/demo.ex > examples/demo.json
elixir test/reference.exs > examples/reference.json
```

The repository gate runs the saved examples in both toolkit checks modes. The ticket's `live/elixir` suite parses the demo again, runs the reference, checks both fixtures and compares Ex with the running Elixir implementation. It also exercises diagnostics and the CLI.

## Later

- Macros, general guards, binaries, processes and OTP are outside this sequential subset.
- Editing arbitrary source in-browser needs a parser deployment. The normalized module already supports browser inspection.

## Anonymous functions

A closure retains its defining program and the bindings read by its clauses, including guards and nested anonymous functions. A function returned by one program can be passed to another program's `run` method. Invocation uses the original program even when both programs use the same internal function names. Closure equality compares the defining program, function and captured terms. Closures have no portable JSON encoding. See the [scope examples](examples/closures.ex).

## Share an Ex compilation across demands

`compiler(source, options)` from `@go-go-golems/ctk-elixir/mid` accepts normalized clauses, the same input as `compile`. Use the Node parser for text or load a saved parser fixture such as `examples/demo.json`. The graph's `ex` endpoint is executable without building a heap. The `mid` endpoint consumes that exact Ex result, including its public definitions and lifted procedures.

```ts
import { compiler, midSession } from '@go-go-golems/ctk-elixir/mid';
import { midStrategy } from '@go-go-golems/ctk-mid';

const g = compiler(source, { stress: true });
const help = g.stages().get('ex').help({ fn: 'inc/1' });
const direct = g.get('ex');
const session = midSession(g.get('mid'));
console.log(direct.run('inc', 41n), session.run('inc', 41n)); // 42n 42n

const audit = midStrategy('audit').observe(event => console.log(event.slot));
const other = g.set('midStrategy', audit).set('specialize', false).get('mid');
console.log(other.ex === direct, g.runs('ex')); // true 1
```

The `replacements` stage computes the set of local constructors eligible for elimination. Replacing `specialize` changes this set and the next Mid program. Changing `heap` (an object with optional `space` and `stress`) or `midStrategy` rebuilds only the Mid program. Use `'standard'`, `'baseline'` or a configured strategy. Precise roots and verification apply to every choice. The strategy applies to a newly emitted module so earlier sessions remain usable. Replacing `source` changes all language-dependent stages. Treat cached data and policies as immutable and call `set` when replacing them.

`lower(source, options)` demands `mid` on a fresh graph. Each Mid, Wasm or native session owns a heap and a copy of the literal atom IDs. Host input atoms stay in that session. Run calls sequentially and close native sessions after use. A function term can be applied only inside its defining program.
