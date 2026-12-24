# Computed goto and tail calls: the user guide

A Mid program can hold a code address and jump to it: inside a function with `goto`, or from one function to another
with `tail.goto`. That is what a **direct threaded** interpreter is made of. Each decoded instruction starts with the
address of the code that runs it, and that code ends by jumping to the next one's. On the cycle model of the ESP32-P4,
such an interpreter takes 14 to 24% fewer cycles than the best one that uses a switch.

The [implementation guide](computed-goto-implementation.md) explains how it works, for changing these operations or
bringing them to another backend. The interpreter generator in section 5 builds on
[packages/meaning](../../meaning/docs/guide.md).

Save an example as an `.mjs` file at the root of the repository and run it with
`node --conditions=ctk-source example.mjs`. The examples of a section belong in one file. They are tests, in
[guide.test.ts](../../meaning/test/guide.test.ts).

## Contents

1. [A first program](#1-a-first-program)
2. [The four operations](#2-the-four-operations)
3. [Write a direct threaded interpreter](#3-write-a-direct-threaded-interpreter)
4. [One function per handler](#4-one-function-per-handler)
5. [Let packages/meaning write the interpreter](#5-let-packagesmeaning-write-the-interpreter)
6. [Choose a dispatch for your target](#6-choose-a-dispatch-for-your-target)
7. [Rules, limits and errors](#7-rules-limits-and-errors)

## 1. A first program

Standard Mid has no computed goto. A program that wants one uses a Mid of its own, made with the `computedGoto`
fragment. This function doubles a number or leaves it alone, and it keeps the address of the block to go to in a value:

```js
import { computedGoto, createMid, mid, typedParams } from '@go-go-golems/ctk-mid';

const m = mid.program({ ir: createMid().use(computedGoto) });
const f = m.declare('f', ['i32', 'i32'], ['i32']);
m.define(f, (b, x, again) => {
  const [twice, stop] = ['twice', 'stop'].map(name => b.block(name));
  const [y] = typedParams(b, twice, ['i32']), [z] = typedParams(b, stop, ['i32']);
  // go to the block that has this address, and pass it v
  const go = (address, v) => b.goto(address, [[0, twice.to(v)], [1, stop.to(v)]]);

  go(b.select(b['goto.label']({ case: 0 }), b['goto.label']({ case: 1 }), again), x);
  b.at(twice);
  go(b['goto.label']({ case: 1 }), b['i32.add'](y, y));
  b.at(stop).ret(z);
});
m.exportFunction('f', f);
const program = m.finish();

console.log(program.ir.run('f', [21, 1]), program.ir.run('f', [21, 0]));
```

```text
[ 42 ] [ 21 ]
```

`goto.label` makes an address, which is an ordinary i32. `b.goto` takes an address and the list of places it may stand
for. Each case has a number, a block, and the values for that block's parameters. The goto continues at the case whose
address it was given.

Both gotos of `f` list the same two cases with the same two blocks. That is a rule: an address has to mean one place
for the whole function. Each goto passes its own arguments. Printed, the function shows it:

```js
console.log(String(program.ir.fn('f')));
```

```text
fn f(%0, %1) {
  entry:
    %4 = goto.label 0
    %5 = goto.label 1
    %6 = select %4, %5, %1
    goto %6 [0 -> twice(%0), 1 -> stop(%0)]
  twice:
    %2 = arg
    %7 = goto.label 1
    %8 = i32.add %2, %2
    goto %7 [0 -> twice(%8), 1 -> stop(%8)]
  stop:
    %3 = arg
    ret %3
}
```

The finished program runs wherever a Mid program runs. In x86-64 and RV32 code the goto is a jump to the address in a
register. Wasm has no such jump, so there it becomes a switch that does the same:

```js
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';

const wasm = new WebAssembly.Instance(new WebAssembly.Module(wasmBinary(program))).exports;
const native = nativeInstance(program), type = { params: ['i32', 'i32'], results: ['i32'] };
console.log(wasm.f(21, 1), native.invoke('f', [21, 1], type));
native.close();
```

```text
42 [ 42 ]
```

## 2. The four operations

Two operations make addresses, and two jump to them. One pair works inside a function, the other between functions.

| Operation | In a builder | What it does |
| --- | --- | --- |
| `goto.label` | `b['goto.label']({ case: 1 })` | The address of a case of this function's goto, an i32 |
| `goto` | `b.goto(address, [[0, one.to(x)], [1, two.to(x)]])` | Ends the block and continues at the case with that address |
| `tail.label` | `b['tail.label'](i, { sig, table: 0 })` | The address of the function at index `i` of a table, an i32 |
| `tail.goto` | `b['tail.goto'](x, y, address, { sig, table: 0 })` | Calls that function with `x` and `y` as a tail call: what it returns is what this function returns |

`sig` is the called function's type, from `m.typeIndex(params, results)`. `m.tableIndex(name)` puts a declared function
into the table and gives its index. As after every tail call in Mid, a `ret` has to follow `tail.goto`; its value is
never used.

`tail.goto(x, y, tail.label(i))` does exactly what `tail.call_indirect(x, y, i)` does, traps included. An index out of
range, a null element and a function of another type have an address too, and the trap comes when the program jumps
there. What differs is the cost: `tail.label` does the lookup and the checks, so the jump has nothing left to test.

What an address is depends on where the program runs:

| Where | An address is | A jump is |
| --- | --- | --- |
| Mid's interpreter | A number such as `7c000001` (hex), chosen so that mix-ups are found | A lookup of the case; any other number is a `UBError` |
| x86-64 | An offset from the start of the program's code | A jump to a register |
| RV32 | The address itself | A jump to a register |
| Wasm and AArch64 | The number of the case, or the index in the table | A switch, or `tail.call_indirect` |

So an address is only good for the compiled program it came from. Do not save one in a file, and make them again after
every compile.

## 3. Write a direct threaded interpreter

This section builds a small one by hand. (Section 5 has a generator for larger ones.) The machine has an accumulator
`a` and a counter `n`. An instruction is two words in memory: the address of its handler, and an operand.

| Instruction | Does |
| --- | --- |
| `add k` | a = a + k |
| `mul k` | a = a × k |
| `loop p` | n = n − 1, then goes to the instruction at `p` unless n is 0 |
| `ret` | Returns a |

The interpreter is one function. Every handler is a block, and it ends in a goto to the address in the next
instruction:

```js
import { computedGoto, createMid, mid, typedParams } from '@go-go-golems/ctk-mid';

const m = mid.program({
  ir: createMid().use(computedGoto),
  mems: [{ limits: { min: 1, max: 1 } }],
});
const NAMES = ['add', 'mul', 'loop', 'ret'];
const run = m.declare('run', ['i32', 'i32', 'i32'], ['i32']);
m.define(run, (b, start, a0, n0) => {
  const c = k => b['i32.const'](k), word = (p, offset) => b['i32.load'](p, { offset, align: 2 });
  const blocks = NAMES.map(name => b.block(name));
  const state = blocks.map(k => typedParams(b, k, ['i32', 'i32', 'i32'])); // pc, a and n

  // the end of every handler: jump to the address in the instruction at pc
  const next = (pc, a, n) => b.goto(word(pc, 0), blocks.map((k, i) => [i, k.to(pc, a, n)]));

  // run(0, at) writes the handlers' addresses to memory at `at`, for the loader
  const [tell, begin] = [b.block('tell'), b.block('begin')];
  b.br(start, begin.to(), tell.to());
  b.at(tell);
  NAMES.forEach((_, i) => b['i32.store'](a0, b['goto.label']({ case: i }), { offset: 4 * i, align: 2 }));
  b.ret(c(0));

  b.at(begin);
  next(start, a0, n0);
  const handler = (name, body) => { const i = NAMES.indexOf(name); b.at(blocks[i]); body(...state[i]); };
  const following = pc => b['i32.add'](pc, c(8));
  handler('add', (pc, a, n) => next(following(pc), b['i32.add'](a, word(pc, 4)), n));
  handler('mul', (pc, a, n) => next(following(pc), b['i32.mul'](a, word(pc, 4)), n));
  handler('loop', (pc, a, n) => {
    const left = b['i32.sub'](n, c(1));
    next(b.select(word(pc, 4), following(pc), left), a, left);
  });
  handler('ret', (pc, a) => b.ret(a));
});
m.exportFunction('run', run);
const program = m.finish();
```

`next` makes a new goto each time it is called, so every handler has one of its own. That is the point of threading:
no handler goes back to a common switch. All of these gotos list all the handlers.

The addresses exist only inside `run`, because `goto.label` names a case of the function it stands in. So `run` has to
hand them out itself. Here it does so when it is called with 0 as the start.

A loader then writes the program into memory, with addresses where the instruction names were:

```js
import { instantiate } from '@go-go-golems/ctk-run';

const LABELS = 0, CODE = 1024;
function load(call, memory, instructions) {
  call('run', 0, LABELS, 0);
  const address = NAMES.map((_, i) => memory.getInt32(LABELS + 4 * i, true));
  instructions.forEach(([name, operand = 0], k) => {
    memory.setInt32(CODE + 8 * k, address[NAMES.indexOf(name)], true);
    memory.setInt32(CODE + 8 * k + 4, operand, true);
  });
  return address;
}
// do a = a * 3 + 1; while (--n);
const code = [['mul', 3], ['add', 1], ['loop', CODE], ['ret']];

const vm = instantiate(program), call = (name, ...args) => vm.invoke(name, args)[0];
console.log(load(call, vm.mems[0].dv, code).map(x => x.toString(16)));
console.log(call('run', CODE, 1, 1), call('run', CODE, 1, 5));
```

```text
[ '7c000000', '7c000001', '7c000002', '7c000003' ]
4 364
```

The same program and loader on RV32, here on the emulator, find real code addresses:

```js
import { EmuRuntime, compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';

const out = compileRv32Mid(program.module, program.ir.clone());
const emu = new EmuRuntime(), chip = emu.instantiate(out.image, () => undefined);
const bytes = chip.mem.region.bytes, memory = new DataView(bytes.buffer, bytes.byteOffset);
const onChip = (name, ...args) =>
  Number(BigInt.asIntN(32, emu.call(chip.exports.get(name).value, args.map(x => BigInt(x >>> 0)))[0]));
const found = load(onChip, memory, code);
console.log(found.every(x => x >>> 24 === 0x42), new Set(found).size);
console.log(onChip('run', CODE, 1, 1), onChip('run', CODE, 1, 5));
```

```text
true 4
4 364
```

This is the whole `add` handler in that image, with comments added. One bounds check covers the operand and the next
instruction:

```asm
mv   a3, a0
addi a0, a3, 8        # pc of the next instruction
addi t6, s10, -4
bgeu a3, t6, mc20     # are both words inside memory?
add  t6, s11, a3
lw   a4, 4(t6)        # the operand
add  t6, s11, a0
lw   a3, 0(t6)        # the next handler's address
add  a1, a1, a4       # a = a + k
jr   a3
```

Once the address is loaded, going to the next handler is one instruction. A switch needs eight there: it tests the
opcode, finds its entry in a table, loads it, and jumps.

## 4. One function per handler

The handlers can also be functions that call each other. The state then travels in their arguments, and `tail.goto`
takes the place of `goto`. Here is the machine of section 3 again:

```js
import { computedGoto, createMid, mid } from '@go-go-golems/ctk-mid';

const NAMES = ['add', 'mul', 'loop', 'ret'];
const m = mid.program({
  ir: createMid().use(computedGoto),
  mems: [{ limits: { min: 1, max: 1 } }],
});
const STATE = ['i32', 'i32', 'i32']; // pc, a and n
const type = { sig: m.typeIndex(STATE, ['i32']), table: 0 };
const handlers = NAMES.map(name => {
  m.tableIndex(name); // its place in the table is the number of the instruction
  return m.declare(name, STATE, ['i32']);
});

const word = (b, p, offset) => b['i32.load'](p, { offset, align: 2 });
const following = (b, pc) => b['i32.add'](pc, b['i32.const'](8));
const next = (b, pc, a, n) => {
  b['tail.goto'](pc, a, n, word(b, pc, 0), type);
  b.ret(b['i32.const'](0)); // never reached
};
const handler = (name, body) => m.define(handlers[NAMES.indexOf(name)], body);
handler('add', (b, pc, a, n) => next(b, following(b, pc), b['i32.add'](a, word(b, pc, 4)), n));
handler('mul', (b, pc, a, n) => next(b, following(b, pc), b['i32.mul'](a, word(b, pc, 4)), n));
handler('loop', (b, pc, a, n) => {
  const left = b['i32.sub'](n, b['i32.const'](1));
  next(b, b.select(word(b, pc, 4), following(b, pc), left), a, left);
});
handler('ret', (b, pc, a) => b.ret(a));

const run = m.declare('run', STATE, ['i32']);
m.define(run, next);
m.exportFunction('run', run);
const address = m.declare('address', ['i32'], ['i32']);
m.define(address, (b, i) => b.ret(b['tail.label'](i, type)));
m.exportFunction('address', address);
const program = m.finish();
```

Any function can make an address with `tail.label`, so a small exported one is enough for the loader. An address of
something that must not be called is allowed, and the jump there traps:

```js
import { instantiate } from '@go-go-golems/ctk-run';

const CODE = 1024;
const code = [['mul', 3], ['add', 1], ['loop', CODE], ['ret']];
const vm = instantiate(program), memory = vm.mems[0].dv, call = (name, ...args) => vm.invoke(name, args)[0];
code.forEach(([name, operand = 0], k) => {
  memory.setInt32(CODE + 8 * k, call('address', NAMES.indexOf(name)), true);
  memory.setInt32(CODE + 8 * k + 4, operand, true);
});
console.log(call('run', CODE, 1, 1), call('run', CODE, 1, 5));

memory.setInt32(CODE, call('address', 99), true);
try { call('run', CODE, 1, 1); } catch (e) { console.log(e.message); }
```

```text
4 364
undefined element 99
```

On RV32, `add` compiles to the same ten instructions as in section 3. The two forms differ in other ways:

| | `goto` | `tail.goto` |
| --- | --- | --- |
| Handlers | Blocks of one function; a handler that needs many registers can cost the others theirs | Functions, each compiled by itself |
| State | Any number of values | The arguments. On RV32 at most 8 i32 and 8 f32, where an i64 or f64 counts as two i32. On x86-64 more can go over the stack |
| Making addresses | Only inside the function | Anywhere in the program |
| In Wasm | As fast as a switch | About four times slower than a switch |

## 5. Let packages/meaning write the interpreter

An interpreter with forty handlers is a lot of code to write and to keep right. When the instructions are ops with a
[meaning](../../meaning/docs/guide.md), `packages/meaning` makes the instruction format, the assembler and the
interpreter from the meanings. These parts are a prototype that the package does not export yet, so the example imports
them by path.

Here is a small set of ops, and a function written in them:

```js
import { tk } from '@go-go-golems/compiler-toolkit';
import { means } from '@go-go-golems/ctk-meaning';
import { instantiate } from '@go-go-golems/ctk-run';
import { assemble, machineOf } from './packages/meaning/src/code.ts';
import { interpreter } from './packages/meaning/src/machine.ts';

const Audio = tk.ir('audio').use(tk.frag.edges)
  .op('const', means({ wordAttrs: true, attrs: { value: 'i32' } }, (_, __, { value }) => value))
  .op('add', means({ args: 2 }, ({ i32 }, [x, y]) => i32.add(x, y)))
  .op('lt', means({ args: 2 }, ({ i32 }, [x, y]) => i32.lt_s(x, y)))
  // a sample times g / 256, kept to 16 bits
  .op('gain', means({ args: 1, wordAttrs: true, attrs: { g: 'i32' } }, ({ i32 }, [x], { g }) =>
    i32.max_s(-32768, i32.min_s(i32.shr_s(i32.mul(x, g), 8), 32767))));

// f(x, n): n times louder by a sixth
const mod = Audio.module();
mod.fn('f', ['x', 'n'], (b, x, n) => {
  const [head, body, exit] = ['head', 'body', 'exit'].map(name => b.block(name));
  const [i, s] = b.params(head, 2);
  b.jump(head.to(b.const(0), x));
  b.at(head).br(b.lt(i, n), body.to(), exit.to());
  b.at(body).jump(head.to(b.add(i, b.const(1)), b.gain(s, { g: 299 })));
  b.at(exit).ret(s);
});
console.log(mod.run('f', [100, 10]));
```

```text
459
```

The interpreter reads attributes from the instruction at runtime. For a `bool` such as `signed`, it branches on the
field and generates the meaning once with `true` and once with `false`. This lets the meaning choose a comparison
with JavaScript's `signed ? i32.lt_s(x, y) : i32.lt_u(x, y)`. Each additional flag doubles the paths in that handler.

For numeric attributes, `wordAttrs: true` promises that the meaning only returns them directly or passes them as
word operands, as in `i32.mul(x, g)`. Use word operations for tests and arithmetic on these values. JavaScript
expressions such as `g === 0` would run while building the handler, before the instruction supplies `g`.
`machineOf` rejects numeric attributes without this promise and optional fields whose absence the layouts cannot
represent. The promise applies only to the meaning. A validator still receives ordinary numbers.

`machineOf` adds instructions to move values, jump and return alongside the ops of the IR.
`assemble` writes a function in those instructions:

```js
const machine = machineOf(Audio);
const code = assemble(machine, mod.fn('f'));
console.log(code.listing.join('\n'));
console.log(code.bytes.length, 'bytes,', code.registers, 'registers, parameters in', code.params);
```

```text
entry:
     0  const     r2, 0
head:
     8  lt        r3, r2, r1
    12  jump/z    r3, exit
body:
    20  const     r3, 1
    28  add       r2, r2, r3
    32  gain      r0, r0, 299
    40  jump      head
exit:
    48  ret       r0
52 bytes, 5 registers, parameters in [ 0, 1 ]
```

`interpreter` makes a Mid program that runs such code. This one decodes ahead of time and threads with `goto`:

```js
// where things are in the interpreter's memory
const AT = { labels: 0, code: 1024, map: 4096, wide: 8192, registers: 16384 };
const vm = instantiate(interpreter(machine, { decode: 'ahead', next: 'goto' }));
const call = (name, ...args) => vm.invoke(name, args)[0];
const { u8, dv } = vm.mems[0];

call('run', 0, AT.labels);
u8.set(code.bytes, AT.code);
call('decode', AT.code, code.bytes.length, AT.wide, AT.map, AT.labels);
[100, 10].forEach((x, k) => dv.setInt32(AT.registers + machine.slot * code.params[k], x, true));
console.log(call('run', AT.wide, AT.registers));
```

```text
459
```

| Call | Does |
| --- | --- |
| `run(0, labels)` | With `next: 'goto'`, once: writes the handlers' addresses at `labels`, 4 bytes for each instruction of the machine |
| `decode(code, size, wide, map, labels)` | With `decode: 'ahead'`: writes the wide code at `wide`, at most four times as long. `map` is scratch space as long as the code |
| `run(start, registers)` | Runs the code at `start` and gives what it returns. The parameters are in the registers that `code.params` lists |

Two options choose the kind of interpreter. `decode` is `'each'`, to read the packed code at every step, or `'ahead'`.
`next` says how a handler finds the next one:

| `next` | At the end of a handler | Goes with |
| --- | --- | --- |
| `'shared'` | Back to one switch for all | both |
| `'own'` | A switch in every handler | both |
| `'tail'` | The handlers are functions; a tail call through a table | both |
| `'goto'` | A goto to the address in the code | `'ahead'` |
| `'tailgoto'` | The handlers are functions; `tail.goto` to the address in the code | `'ahead'`; needs no `run(0, labels)` |

`machineOf` can add more forms of each op: with a constant as its second operand, and with a branch on its result. The
interpreter gets longer, and the code gets shorter. A turn of the loop above takes four instructions instead of six:

```js
const more = machineOf(Audio, { immediates: true, branches: true });
console.log(assemble(more, mod.fn('f')).listing.join('\n'));
```

```text
entry:
     0  const     r2, 0
head:
     8  lt/z      r2, r1, exit
body:
    16  add/i     r2, r2, 1
    24  gain      r0, r0, 299
    32  jump      head
exit:
    40  ret       r0
```

A machine can have up to 256 instructions, and a function up to 256 registers. A function has to return one i32, and
all of its ops need a meaning.

## 6. Choose a dispatch for your target

On RV32, decode ahead and thread with `'goto'` or `'tailgoto'`. On x86-64, all interpreters with a jump in every
handler are about equally fast. In Wasm, use one switch.

| Target | `decode`, `next` | Because |
| --- | --- | --- |
| ESP32-P4 and other RV32 | `'ahead'`, `'goto'` or `'tailgoto'` | 14 to 24% fewer cycles than the best switch |
| x86-64 | `'each'`, `'own'` or `'tail'` | About 30% less time than with one switch, and no second copy of the code |
| Wasm | `'each'`, `'shared'` | Going back to one switch takes a quarter of the time of a tail call |

These are the costs of one bytecode instruction, on a machine of 20 instructions. Each number is the middle one of
three small loops:

| `decode`, `next` | ESP32-P4, cycles | x86-64, ns | Wasm on V8, ns |
| --- | --- | --- | --- |
| `'each'`, `'shared'` | 29.6 | 1.04 | 1.04 |
| `'ahead'`, `'shared'` | 33.5 | 1.05 | 1.06 |
| `'each'`, `'own'` | 39.5 | 0.74 | 1.59 |
| `'ahead'`, `'own'` | 32.5 | 0.71 | 1.63 |
| `'each'`, `'tail'` | 32.8 | 0.72 | 4.53 |
| `'ahead'`, `'tail'` | 32.5 | 0.75 | 4.61 |
| `'ahead'`, `'goto'` | 25.5 | 0.76 | 1.07 |
| `'ahead'`, `'tailgoto'` | 25.5 | 0.73 | 4.58 |

The cycles come from the P4 cycle model in `packages/rv32`, with bounds checks. The times are from one run of the
script on an x86-64 cloud machine (Xeon at 2.3 GHz, Node 22.24.0), on 23 December 2026. Another run there was 7% slower
throughout. The ticket
[CTK-GOTO-001](../../../ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/README.md)
has the scripts.

With constant operands and branches added, the same machine has 53 instructions. Addresses then gain more on the P4: 22
to 24% over the best switch.

Decoding ahead pays only together with addresses. With a switch it is no faster on x86-64 and slower on the P4, and the
wide code takes up to four times the memory.

Compiled code is in another class. The same three programs, compiled with `toMid` and Mid's standard passes, take 0.6
to 1.6 cycles for each bytecode instruction on the P4, and 0.1 to 0.3 ns on x86-64.

## 7. Rules, limits and errors

### Rules

- **Jump only to addresses that these operations made.** Mid's interpreter finds any other number. Native code does
  not: it jumps wherever the number says. So keep addresses out of memory that other programs, or data from outside,
  can write.
- **List the same cases in every goto of a function,** each with the same block. The arguments may differ, and the
  numbers need not be consecutive.
- **Use an address of `goto.label` only in the function that made it.** Between functions, use `tail.label`.
- **Put a `ret` right after `tail.goto`.**
- **Make the addresses again after every compile.**

### Limits

- A function with a goto is never inlined or specialized, and a loop that contains a goto is never copied, for example
  to unroll it. A loop inside one handler is optimized as usual.
- On RV32, a tail call needs its arguments in registers. An indirect one also needs a table that holds only functions
  of the module, that no code writes, and that is not exported.
- On x86-64, `tail.goto` works with any table, but it is only cheap with such a table. Otherwise every call looks the
  function up and checks it.
- AArch64 gets a switch and plain tail calls. The tests compile such code but could not run it.
- The Wasm front end still refuses `return_call` when it compiles for RV32. Mid programs can use tail calls there.

### Errors

| Message | Cause |
| --- | --- |
| `b.goto is not a function` | The program was made with standard Mid. Pass `ir: createMid().use(computedGoto)` |
| `goto: 5 is not the label of a case` | The interpreter was given a number that is no address of this function's goto |
| `tail.goto: 5 is not the label of an element` | The same for a tail call; often an index that never went through `tail.label` |
| `f: its gotos have different cases, so a label would stand for two places` | Two gotos list different cases, or another block for the same number. It appears when the program is compiled |
| `f: lower private operation goto.label before consuming standard Mid` | `writeMid` and some other tools take only standard Mid. Apply `legalizeMid` first, which writes a switch |
| `f: a tail call on RV32 passes its arguments in registers, and these do not fit` | More than 8 i32 or 8 f32 values, where an i64 or f64 counts as two i32. Keep part of the state in memory |
| `f: an indirect tail call on RV32 goes through a table of the module's own functions that never changes` | The table is exported, imported, or written by the program |
| `f: a tail call of an imported function on RV32` | Use an ordinary call and return its result |
| `interpreter: a code address needs a word of its own, so 'goto' goes with decode: 'ahead'` | Packed code has one byte for an instruction's number, which cannot hold an address |
