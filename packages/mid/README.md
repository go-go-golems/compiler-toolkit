# Construct a Mid program

`@go-go-golems/ctk-mid` describes a program in two parts. The `module` describes how to link it, including signatures, imports, globals, memory, tables and exports. The functions in `ir` contain executable SSA. `features` records the Wasm feature set. An optional `profile` describes instrumentation counters in memory. Language-specific information stays with the frontend. For example, a JS whole program stores its image builder in `runtime` and the outcome of matching its training data in `feedback`.

```ts
import { mid, verifyMid } from '@go-go-golems/ctk-mid';

const m = mid.program();
const twice = m.declare('twice', ['i32'], ['i32']);
m.define(twice, (b, x) => b.ret(b['i32.add'](x, x)));
m.exportFunction('twice', twice);
const program = m.finish();
program.ir.apply(verifyMid);
program.ir.run('twice', [21]); // [42]
```

Use a distinct local function name for each import and definition. Add imports before declaring local functions. Handles count imports first, so a function after one import has handle 1 and occupies slot 0 in `module.funcs`. Declare a function before referring to its handle in a call. A table slot from `m.tableIndex(name)` belongs to a separate index space. Use `MidControl` for labels with typed parameters when lowering branches, and the ordinary toolkit builder for operations.

`m.describe()` supplies the interface for streaming emission. `m.finish()` checks that each declared function has a body or was already emitted. Pass the finished pair to `removeDeadFunctions(program.module, program.ir)` together. This operation renumbers functions. Resolve names in `program.ir.meta.fnNames` after it. Use `writeMid(module, ir)` and `readMid(text)` for the pair, keeping features and any profile layout with the caller.

C resolves external symbols and relocations before calling `describeModule`. The C function table reserves index zero for a null pointer. JS keeps its own tags, memory initializers and GC choices. Both use `FunctionTypes` to intern external signatures, where a Mid pointer occupies an i32.
