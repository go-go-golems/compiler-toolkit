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

- Cross-function tail dispatch and native code belong to the runtime and native compiler work.
- Macros, general guards, binaries, processes and OTP are outside this sequential subset.
- Editing arbitrary source in-browser needs a parser deployment. The normalized module already supports browser inspection.

## Anonymous functions

A closure retains its defining program and the bindings read by its clauses, including guards and nested anonymous functions. A function returned by one program can be passed to another program's `run` method. Invocation uses the original program even when both programs use the same internal function names. Closure equality compares the defining program, function and captured terms. Closures have no portable JSON encoding. See the [scope examples](examples/closures.ex).
