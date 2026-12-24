# Construct a Mid program

[Library map](../README.md) · [Edit the optimizer](#edit-the-optimizer) · [Generate code](../backend/README.md) · [Run an export](../run/README.md)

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

## Assign stable slots

Use `assignSlots<T>(groups: Iterable<readonly T[]>): Map<T, number>` for equal-sized storage shared by values that occupy disjoint program points. Supply all simultaneous requirements, including the ones specific to your calling convention. The function consumes the groups immediately and returns a fresh map. It uses JavaScript map keys, so distinct SSA objects keep distinct identities even when they have the same printed name.

```ts
import { assignSlots } from '@go-go-golems/ctk-mid';

const groups = [['a', 'b'], ['b', 'c']];
const home = assignSlots(groups);
home.get('c'); // 0, shared with a
const more = assignSlots([...groups, ['a', 'c']]);
[...more]; // [['a', 0], ['b', 1], ['c', 2]]
[...home]; // The original assignment is unchanged.
```

Each identity takes the lowest slot free at **all** its sites in order of first appearance. This greedy rule can require more slots than the largest individual group, as in the second example. Inspect the resulting map to get the actual width. Use zero for an empty map and one plus the largest slot otherwise.

Mid's precise collector uses `assignSlots(plans.values())` for roots saved across calls. Common Lisp's native activation layout uses one pair of lanes per slot and supplies the active lexical bindings at each instruction. Both owners choose their own groups, widths and lifetimes. The assignment never reads either runtime's state.

## Emit a moving collector

`keepGcRoots(ir, { mode: 'precise', collectors, rootStack })` saves each live tagged value in a `ROOT_SLOT_BYTES` slot and repairs uses after a collecting call. The runtime must update those slots. For an aligned memory32 range with fixed exclusive end, use

```ts
const forward = x => control.b.call(x, { func: forwardHandle, ty: 'i32' });
emitTraceRange(control, firstRoot, stackTop, { slots: 'roots', type: 'i32', forward });
emitTraceRange(control, firstField, end, { slots: 'fields', type: 'i32', forward });
```

`forward` is a callback emitting the update of one word of the selected type. Here it calls the language's declared forwarding function. Each call emits an ordinary Mid loop. Root slots occupy eight bytes for both i32 and i64. Fields advance by their word width. The caller selects only traced words, ensures the last increment cannot wrap, and reloads the growing copy queue's end after each object. See the Scheme and Elixir heap emitters for i64 compaction and i32 semispace collection.

## Calls and function indices

Mid distinguishes `call` and `call_indirect` from `tail.call` and `tail.call_indirect`.
The tail forms transfer control to the callee, whose results must match the
enclosing function. They have no result attribute. Supply a block terminator
after the transfer, as in [Scheme lowering](../../apps/scheme/src/lower.ts).

`removeDeadFunctions(module, ir)` follows direct calls, tail calls, function
addresses and references, exports, table entries and the start function.
It shares [function renumbering](src/functions.ts) with `addFunctionImport`.
Both change the module and its IR together. A function's table position and
an indirect signature index are independent of this renumbering. See the
[tail transfer tests](test/tail-references.test.ts) for executable examples.

## Extend a finished module

A pass that needs a new function after `finish()` adds it with `appendFunction`, which moves no index. `continueAt` makes one from existing code. The new function computes what the original computes from the start of a block on. Its parameters are the values to keep, then the block's own parameters.

```ts
import { tk } from '@go-go-golems/compiler-toolkit';
import { continueAt, remade } from '@go-go-golems/ctk-mid';

const fn = program.ir.fn('sum');
const block = fn.blocks[2];
const keep = tk.std.liveness(fn, { coverage: 'all' }).liveIn(block)
  .filter(v => !block.params.includes(v) && !remade(v));
continueAt(program.module, program.ir, block, keep, 'sum.rest');
```

`keep` must hold the values live into the block. Numeric constants are the exception (`remade`), because the new function makes them again. A missing value is an error that names it. A kept value that the copied code also defines, such as a loop counter, gets both definitions, and `repairUses(fn, others)` connects each use to the one that reaches it. The precise collector uses the same repair for its reloads.

`removeUnusedImports(module, ir)` drops the function imports nothing names any more and renumbers the rest. `removeDeadFunctions` keeps imports. [Courier](../../os/courier/README.md) uses all of these to stop a compiled program and continue it on another machine. See the [tests](test/continue.test.ts).

## Edit the optimizer

A plan operates on an owned Mid module. The shared toolkit supplies pass definitions, parameters, documentation, provenance, instrumentation and checkpoint storage. Mid supplies the order of its transforms, call graph cleanup, the point where a linker fact is usable, and names for each occurrence of a pass. A frontend can choose `mid.baseline` (no optional Mid passes), `mid.standard` or a derived `MidPlan`. Each preset is sealed. Supply the plan directly in the `midPlan` option of C, JavaScript, Elixir and Wasm.

```ts
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import type { MidPlan } from '@go-go-golems/ctk-mid';

const names: string[] = [];
const audit = tk.pass('audit').run(fn => { names.push(fn.name); })
  .doc(({ fn }) => ({ summary: `Inspect ${fn ?? 'one function'} before loop motion` }));
const inspect = (s: MidPlan) => s.steps().get('function/licm').before(audit);
const plan = mid.standard.derive('inspect loops')
  .use(inspect)
  .configure({ maxCallee: 0 })
  .doc(({ params }) => ({ summary: `Inline limit ${params.maxCallee}` }))
  .observe(e => { if (e.changed) console.log(e.fn, e.slot); });

plan.steps().get('function/after-licm/gvn').disable();
plan.steps().get('function/initial-gvn').after('extra-cleanup', 'simplify');
for (const step of plan.steps()) console.log(step.id, step.help({ fn: 'twice' }));
console.table(plan.steps().describe());
const edit = mid.replay(program.ir);
const a = edit.run(plan);
plan.steps().get('extra-cleanup').replace('gvn');
const b = edit.run(plan);
console.log(b.reused, b.steps[1].evidence);
```

`use` runs a fragment immediately. Editing a builder affects future runs. `steps()` traverses a stable view and `steps().get(slot)` retrieves one occurrence. `plan.steps().describe()` produces a passive description for any choice. Calling `help(selection)` evaluates dynamic documentation. `controls()` exposes the typed inline limit. Setting this limit to zero still honors forced inline rules. Disable `module/inline` to suppress inlining altogether. Cleanup then visits functions in declaration order.

`before` and `after` accept a toolkit function pass, or an explicit slot name and a built-in function pass name or object. `step.replace(pass)` preserves slot identity and the original conditional structure. An insertion after a predicate follows its entire continuation. An insertion beside a conditional child shares its predicate. Trusted custom passes must preserve Mid validity, declaration indices and linker assumptions. Module transformations and target preparation stay outside the function sequence.

`plan.run(ir, facts)` mutates its input. A `step.when(facts => ...)` guard runs once for the module before any visit. Per-function conditions such as the continuation of LICM still depend on the head's actual change decision. Register observations with `plan.observe(callback)`. The event's `slot` is the step's `id`. A trace records a completed pass with `changed`, or a reason it did not run. `unchanged` means the predicate ran without a change. `parent-disabled` means the predicate did not run. `disabled` and `instrument-skipped` identify the two ways to suppress the slot itself. Enclosing inline finishes after its cleanup events.

Executed observations expose `selfMs`, elapsed milliseconds excluding nested instrumented steps. For a comparison across compilers, wrap a fresh build in `tk.instrument(tk.instruments.time().groupBy(e => e.slot ?? e.name), build)` and keep a reference to the timer to read its `passes` map. Mid supplies occurrence names to the same instruments as Typed and ordinary toolkit pipelines. Choose a key including the pass name if nested passes share a slot. See [Studying a pass across modules](../toolkit/docs/optimization-studies.md) for the full comparison and the role of an independent correctness check.

`mid.replay(input, facts, copy?)` borrows one stable input and returns private copies. The owner keeps the boundary after inline plus cleanup, always deriving whole-program escapes on the actual working copy. Late edits can reuse that boundary. The `steps` of a replay result hold immutable scalar evidence. Observers run only for freshly executed regions. Use a new owner for a different source, metadata, heap, instrumentation policy or assumptions, and `clear()` if a custom pass changes captured state. The default copy is `Module.clone` for ordinary Mid metadata. Supply a copy function if the frontend uses additional mutable data. Pass separate copies to mutating backends, and edit the module descriptor together with the IR for operations that renumber declarations.

## Jump to a code address

Standard Mid has no computed goto. A program that wants one, such as a direct threaded interpreter, uses a Mid of its own with the `computedGoto` fragment. An address is an i32, which the program can keep in memory:

```ts
import { computedGoto, createMid, mid, typedParams } from '@go-go-golems/ctk-mid';

const m = mid.program({ ir: createMid().use(computedGoto) });
const run = m.declare('run', ['i32'], ['i32']);
m.define(run, (b, x) => {
  const [twice, stop] = [b.block('twice'), b.block('stop')];
  const [y] = typedParams(b, twice, ['i32']), [z] = typedParams(b, stop, ['i32']);
  const next = (address, v) => b.goto(address, [[0, twice.to(v)], [1, stop.to(v)]]);
  next(b.select(b['goto.label']({ case: 0 }), b['goto.label']({ case: 1 }), x), x);
  b.at(twice);
  next(b['goto.label']({ case: 1 }), b['i32.add'](y, y));
  b.at(stop).ret(z);
});
m.finish().ir.run('run', [21]); // [42]
```

`tail.label` and `tail.goto` do the same between functions. `b['tail.label'](i, { sig, table })` is the address of element `i` of a table, and `b['tail.goto'](...args, address, { sig, table })` does what `tail.call_indirect` does for `i`, traps included, with nothing left to test at the call.

x86-64 and RV32 code jumps to the address. For Wasm and AArch64, `legalizeMid` writes a switch and plain `tail.call_indirect`, and an address is the number of the case or element. Three rules follow from what an address is:

- Nothing checks one. An address that was not made by these operations is undefined behavior: a `UBError` on the interpreter, and a jump to anywhere in native code. Keep addresses out of memory that others can write.
- It stands for one place. All gotos of a function list the same cases with the same target blocks, though each passes its own arguments. The function is never inlined, and a loop that contains a goto is never copied.
- On RV32, indirect tail calls need a table of the module's own functions that nothing writes or exports, and arguments that fit in registers.

The [user guide](docs/computed-goto.md) builds interpreters with both forms and says which one to choose for a target. The [implementation guide](docs/computed-goto-implementation.md) explains how it works. [goto.ts](src/goto.ts) has the operations.
