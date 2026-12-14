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

## Edit the optimizer

A strategy operates on an owned Mid module. The shared toolkit supplies pass definitions, parameters, documentation, provenance, instrumentation and checkpoint storage. Mid supplies the order of its transforms, call graph cleanup, the point where a linker fact is usable, and names for each occurrence of a pass. A frontend can choose `'baseline'` (no optional Mid passes), `'standard'` or a named strategy.

```ts
import { tk } from '@go-go-golems/compiler-toolkit';
import { midOptimizer, midStrategy } from '@go-go-golems/ctk-mid';
import type { MidStrategyBuilder } from '@go-go-golems/ctk-mid';

const names: string[] = [];
const audit = tk.pass('audit').run(fn => { names.push(fn.name); })
  .doc(({ fn }) => ({ summary: `Inspect ${fn ?? 'one function'} before loop motion` }));
const inspect = (s: MidStrategyBuilder) => s.before('function/licm', audit);
const plan = midStrategy('inspect loops')
  .use(inspect)
  .disable('function/after-licm/gvn')
  .after('function/initial-gvn', 'extra-cleanup', 'simplify')
  .configure({ maxCallee: 0 })
  .doc(({ params }) => ({ summary: `Inline limit ${params.maxCallee}` }))
  .observe(e => { if (e.changed) console.log(e.fn, e.slot); });

for (const step of plan.steps()) console.log(step.slot, step.help({ fn: 'twice' }));
console.table(plan.steps().describe());
const edit = midOptimizer(program.ir);
const a = edit.run(plan);
const b = edit.run(plan.replace('extra-cleanup', 'gvn'));
console.log(b.reused, b.steps[1].evidence);
```

`use` runs a fragment immediately. Editing a builder affects future runs. `steps()` traverses a stable view and `steps().get(slot)` retrieves one occurrence. `describeMidStrategy(choice)` produces a passive description for any choice. Calling `help(selection)` evaluates dynamic documentation. `controls()` exposes the typed inline limit. Setting this limit to zero still honors forced inline rules. Disable `module/inline` to suppress inlining altogether. Cleanup then visits functions in declaration order.

`before` and `after` accept a toolkit function pass, or an explicit slot name and a built-in function pass name or object. `replace(slot, pass)` preserves slot identity and the original conditional structure. An insertion after a predicate follows its entire continuation. An insertion beside a conditional child shares its predicate. Trusted custom passes must preserve Mid validity, declaration indices and linker assumptions. Module transformations and target preparation stay outside the function sequence.

`plan.run(ir, facts)` and `optimizeMid(ir, facts, choice, observe)` mutate their input. A trace records a completed pass with `changed`, or a reason it did not run. `unchanged` means the predicate ran without a change. `parent-disabled` means the predicate did not run. `disabled` and `instrument-skipped` identify the two ways to suppress the slot itself. Enclosing inline finishes after its cleanup events.

`midOptimizer(input, facts, copy?)` borrows one stable input and returns private copies. The owner keeps the boundary after inline plus cleanup, always deriving whole-program escapes on the actual working copy. Late edits can reuse that boundary. The `steps` of a replay result hold immutable scalar evidence. Observers run only for freshly executed regions. Use a new owner for a different source, metadata, heap, instrumentation policy or assumptions, and `clear()` if a custom pass changes captured state. The default copy is `Module.clone` for ordinary Mid metadata. Supply a copy function if the frontend uses additional mutable data. Pass separate copies to mutating backends, and edit the module descriptor together with the IR for operations that renumber declarations.
