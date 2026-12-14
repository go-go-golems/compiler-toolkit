# Strict Yul to Cancun EVM bytecode

This private workspace compiles a standalone [Yul](https://docs.soliditylang.org/en/latest/yul.html)
block or object to conventional [EVM instructions](https://ethereum.org/developers/docs/evm/opcodes/).
The compiler imports only the toolkit. It can consume Yul exported by Solidity, including deployable
objects with nested runtime code.

## Run it

Use Node 22.18 or later. Run `npm install` once at the repository root. For a direct calculation,
feed the CLI a Yul block on standard input.

```sh
printf '%s\n' '{ mstore(0, add(40, 2)) return(0, 32) }' |
  node --conditions=ctk-source apps/evm/src/cli.ts -
```

The CLI prints hex. Executing those bytes returns the 32-byte word 42. Supply a filename in place
of `-` to read a Yul file. Use `--baseline` to disable the optional passes.

To see the instructions and the source positions for that same expression, add `--listing`.

```sh
printf '%s\n' '{ mstore(0, add(40, 2)) return(0, 32) }' |
  node --conditions=ctk-source apps/evm/src/cli.ts --listing -
```

The first instruction pushes `0x2a`, the folded sum. Run again with `--baseline --listing` to see where the addition takes place without the optional passes. Follow the [compiler graph](src/index.ts) from [word operations](src/ir.ts) through [stack scheduling](src/stack.ts) and [bytecode layout](src/layout.ts).

## Drive the compiler

Run TypeScript callers with the same `--conditions=ctk-source` condition.

```ts
import { evm } from '@go-go-golems/ctk-evm'

const source = '{ mstore(0, add(40, 2)) return(0, 32) }'
const g = evm.compiler(source)
const bytes: Uint8Array = g.get('bytecode')
const listing: string = g.get('listing')
```

The sealed presets are `evm.baseline` and `evm.standard`, the default. The second argument to
`compiler` is a toolkit pipeline. Derive a preset to edit it, or replace the plan on an existing
graph. This example keeps two independently editable occurrences of the same pass.

```ts
import { tk } from '@go-go-golems/compiler-toolkit'

const trial = evm.standard.derive('late fold').use(p => {
  p.steps().get('fold').disable()
  p.steps().get('dce').after('late', tk.std.fold)
})
g.set('plan', trial)
console.log(g.get('listing'))
console.log(g.runs('ir')) // 1
```

The editing callback runs immediately. Step guards run when the pipeline executes for each
object. After any further edits, set the plan again to invalidate downstream stages. Treat
cached results as read-only. The optimizer clones the original module for each variant.
Custom passes are trusted code. Keep block signatures, internal call signatures, result
projections and the order of effectful operations intact.

Inspect a graph and its definitions without parsing or running the compiler.

```ts
const idle = evm.compiler(source)
const outputs = idle.stages().filter(s => !!s.label).describe()
const help = idle.stages().get('stack').help()
const add = evm.ir.ops().get('evm.add').help()
console.log(outputs, help, add, idle.runs('source')) // zero source runs
```

| Stage | Result |
| --- | --- |
| `source`, `plan` | Independent inputs |
| `syntax`, `checked` | Parsed object, then declarations and resolved references keyed by source token |
| `ir`, `optimized` | Object tree with one toolkit module in each object's `code` field |
| `stack` | Same object tree with symbolic machine instructions in `code` |
| `layout` | Resolved bytes, symbols, and source positions for each instruction and section |
| `listing`, `bytecode` | Formatted listing or the root object's executable bytes |

For instance, `g.get('ir').code.fn('main').values('evm.add')` returns arithmetic sites in
the outer code. The `evm.` prefix avoids collisions with toolkit methods such as `Builder.origin`.
The builtin catalogue supplies TypeScript arities, runtime checks, opcode selection and pure
word evaluators. `standard` folds constant arithmetic with BigInt, then removes unused pure
values. The compiler preserves loads, calls, logs and writes, including reads that can expand
memory. Verification, stack scheduling and layout are mandatory for every preset.

## Code and deployment

```text
object "Create" {
  code {
    datacopy(0, dataoffset("Runtime"), datasize("Runtime"))
    return(0, datasize("Runtime"))
  }
  object "Runtime" {
    code {
      mstore(0, add(calldataload(0), 2))
      return(0, 32)
    }
  }
}
```

Execute the outer code for initialization. Its returned bytes are the runtime. Pass the
runtime a single big-endian word with value 40 to obtain 42. Each object's data references
start at its own byte zero. Qualified paths such as `"Runtime.payload"` locate nested parts.
The listing uses absolute offsets in the assembled image. Data named `.metadata` is appended
last. Names containing dots cannot be referenced as individual child names.

## Scope and limits

- Strict untyped Yul with 256-bit words, booleans, byte strings, lexical scopes, assignments,
  functions with multiple results, `if`, `switch`, `for`, `break`, `continue` and `leave`.
  Expressions evaluate call arguments right to left. A switch evaluates its selector once.
  Function results start at zero. Functions may call outer functions but cannot capture variables.
- The frontend accepts up to 256 nested blocks, child objects and nonempty call argument lists
  combined. Lists of operands or bindings are bounded by the VM's 1,024 stack slots.
- Internal calls use jump continuations. The backend accounts for live caller words on static
  call paths. Recursive depth is input-dependent and the complete runtime stack must fit in
  1,024 words. If a shuffle needs more than DUP16 or SWAP16 the compiler reports the source
  position and depth. It reserves no private memory, so `memoryguard(size)` returns its literal size.
- Fixed-width PUSH2 relocations limit a complete assembled image to 65,535 bytes. A standalone
  compilation does not establish deployability. Check the actual deployed code against
  [EIP-170](https://eips.ethereum.org/EIPS/eip-170)'s 24,576 bytes and initialization code
  against [EIP-3860](https://eips.ethereum.org/EIPS/eip-3860)'s 49,152 bytes.
- Programs inspecting gas, forwarded gas, code bytes or code size can observe compiler decisions.
  Evaluate each artifact under the intended execution budget. This workspace provides no
  Solidity frontend, ABI generation, linker, immutable patching, verbatim bytecode, or runtime host.

## Test

Use the repository's Gate workflow with your branch base. The workspace typechecks and
runs its tests with toolkit checks off and on. Unit tests cover frontend rejection, word
boundaries, control flow, plan edits and stack bounds. Execution tests check selected emitted
instructions against independent expected answers. A full VM is needed for fork behavior,
gas, host context, deployment and consensus semantics.
