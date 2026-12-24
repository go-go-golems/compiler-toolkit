# Computed goto and tail calls: the implementation guide

This guide is for whoever changes these operations or brings them to another backend. Read sections 1 to 3 of
[the user guide](computed-goto.md) first. Section 1 here explains the problem that shapes the design. Sections 2 to 6
follow a program through the parts that handle it. The last two are about testing and extending.

## Contents

1. [Why a function has one goto](#1-why-a-function-has-one-goto)
2. [Mid's part](#2-mids-part)
3. [The machine code](#3-the-machine-code)
4. [Tail calls through a table that never changes](#4-tail-calls-through-a-table-that-never-changes)
5. [Threaded code in Wasm](#5-threaded-code-in-wasm)
6. [The interpreter generator](#6-the-interpreter-generator)
7. [How it is tested](#7-how-it-is-tested)
8. [What to do next, and where each file is](#8-what-to-do-next-and-where-each-file-is)

## 1. Why a function has one goto

In Mid, a block has parameters, and a jump to it passes arguments. After register allocation, each parameter lives in a
register. So the way from a jump to its target, an **edge**, can need moves: they bring the arguments into the
registers where the target expects them.

For an ordinary branch the compiler finds a place for these moves. They go to the end of the block that jumps, if it
has one target. Or they go to the start of the target, if it has one way in. An edge with neither gets a small block of
its own in between.

With several gotos, no such place exists. A goto has many targets, and a handler is the target of many gotos. A block
in between does not help either: an address stands for one place in the code, whichever goto jumps there, and each goto
would need its own.

The solution has two halves:

1. **Join early.** Each goto becomes a jump to one shared block, which ends in the only goto left. Now a handler has one
   way in, and the moves for it go to its start.
2. **Copy late.** When the code is written out, every value has its register. A copy of the shared block then finds
   each value where the block itself does. So the emitter writes the block out again wherever a jump to it stood.

```
1. as written          2. while compiling             3. in the code
   (front end, Mid)       (joinGotos, selection,         (emitter)
                           allocation)

add    goto            add    jump ──┐                add    copy of the goto
mul    goto            mul    jump ──┼──> goto        mul    copy of the goto
loop   goto            loop   jump ──┘                loop   copy of the goto
```

In between, the compiler sees one terminator with many targets, which it can treat like a switch. And in the code every
handler still ends in its own jump, with nothing to go back to. GCC
[does the same](https://gcc.gnu.org/pipermail/gcc-patches/2005-January/161032.html). Its reason is the number of edges,
which slows its analyses down: 50 gotos with 50 targets each make 2,500 edges, and one shared goto needs only 100.

The price is a rule that holds from Mid to the emitter: nothing else may copy the goto, or the function around it. A
second copy with other registers would need a second place for the same address.

## 2. Mid's part

Almost everything that is new in Mid is in [goto.ts](../src/goto.ts). The `computedGoto` fragment defines the four ops
and adds `goto` to the builder.

### On the interpreter

The interpreter runs an op's `eval`. For `goto.label` that is `0x7c000000` plus the number of the case, and for
`tail.label` it is `0x7d000000` plus the index. Such numbers do not turn up by accident, so using a plain number as an
address fails at once. A terminator has a `control` function that says which edge to take. This is the one of `goto`,
slightly shortened:

```ts
control: ([x], _, __, v) => {
  const k = v.attrs.cases.indexOf(x - 0x7c000000);
  if (k < 0) ub(`goto: ${x} is not the label of a case`);
  return k;
}
```

### Joining

`joinGotos(fn)` makes the shared block. Its parameters are the address and the values that the edges pass. A value that
goes to several handlers is passed once, so an interpreter with 50 handlers still has only its address, its `pc` and
whatever else the handlers share. Here is the function `f` of section 1 of the user guide after it:

```js
import { computedGoto, createMid, legalizeMidWith, mid, typedParams } from '@go-go-golems/ctk-mid';

const m = mid.program({ ir: createMid().use(computedGoto) });
const f = m.declare('f', ['i32', 'i32'], ['i32']);
m.define(f, (b, x, again) => {
  const [twice, stop] = ['twice', 'stop'].map(name => b.block(name));
  const [y] = typedParams(b, twice, ['i32']), [z] = typedParams(b, stop, ['i32']);
  const go = (address, v) => b.goto(address, [[0, twice.to(v)], [1, stop.to(v)]]);
  go(b.select(b['goto.label']({ case: 0 }), b['goto.label']({ case: 1 }), again), x);
  b.at(twice);
  go(b['goto.label']({ case: 1 }), b['i32.add'](y, y));
  b.at(stop).ret(z);
});
m.exportFunction('f', f);

const joined = m.finish().ir;
joined.apply(legalizeMidWith({ goto: 'keep' }));
console.log(String(joined.fn('f')));
```

```text
fn f(%0, %1) {
  entry:
    %4 = goto.label 0
    %5 = goto.label 1
    %6 = select %4, %5, %1
    jump goto(%6, %0)
  twice:
    %2 = arg
    %7 = goto.label 1
    %8 = i32.add %2, %2
    jump goto(%7, %8)
  stop:
    %3 = arg
    ret %3
  goto:
    %9 = arg
    %10 = arg
    goto %9 [0 -> twice(%10), 1 -> stop(%10)]
}
```

Two cases need care. When gotos disagree on where a case leads, `joinGotos` throws, because the address would stand for
two places. And when only one case is left, the goto becomes a plain jump. A backend makes the moves of an edge without
alternatives before the jump, and there they could overwrite the register that holds the address.

### Keeping or lowering

`legalizeMid` prepares a function for a backend. Its option `goto` decides what happens next:

| Option | A goto | `tail.label(i)` and `tail.goto` |
| --- | --- | --- |
| `'keep'` | One in the function, as above | Stay |
| `'switch'`, the default | A switch on the address. The label of case k is k, and any other number is unreachable | `i` itself, and `tail.call_indirect` |

The default is the safe one. A backend or tool that has never heard of code addresses gets a program in standard Mid.

### Passes that copy code

Most passes look at a terminator only through its edges, and needed no change. Those that copy blocks or functions had
to learn to leave a goto alone:

| Pass | What it would copy | What stops it |
| --- | --- | --- |
| Inlining | The function | `hasGoto` in [inline.ts](../src/opt/inline.ts) |
| Unrolling, unswitching, a loop's second version without bounds checks | A loop | `endsInGoto` in `canClone`, [clone.ts](../src/opt/clone.ts) |
| Copying small return blocks | A handler that only returns | A test next to the one for switches, [retdup.ts](../src/opt/retdup.ts) |
| The specializer | Any block | It refuses terminators it does not know |
| Whatever copies a block with `copyTerminator`, [util.ts](../src/opt/util.ts) | A block | The same |

A new pass that copies code needs the same test. If it forgets, `joinGotos` usually finds two gotos with different
cases and says so.

## 3. The machine code

The machine IR of both native backends has two new operations. `codeaddr` loads the address of a case into a register,
and `jreg` is the terminator that jumps to one. The register allocator treats `jreg` like a switch: it reads one
register and has many targets.

| | x86-64 | RV32 |
| --- | --- | --- |
| An address is | The distance from the label `__ctkw_text_start`, at the start of the code | The address itself |
| Because | An address is an i32, and the code can be anywhere in a 64-bit space | Addresses have 32 bits |
| `codeaddr` reads it from | A table of differences, which the assembler fills in | A table of words, which the loader adjusts to where it puts the image |
| `jreg` is | `lea r11, [rip + __ctkw_text_start]`, `add r11, rax`, `jmp r11` | `jr a3` |

This is the `add` handler of section 3 of the user guide on x86-64, with comments added:

```asm
mov  rax, rdi
lea  edi, [rax + 8]                   # pc of the next instruction
add  esi, DWORD PTR [r15 + rax + 4]   # a = a + k
mov  eax, DWORD PTR [r15 + rdi]       # the next handler's address
lea  r11, [rip + __ctkw_text_start]
add  r11, rax
jmp  r11
```

It has no bounds checks, because the memory ends in pages that trap on access. The last three lines also show why
addresses gain nothing over a switch here. A switch in the handler takes a compare with its branch, a `lea`, and a jump
through the table, which is as much work.

### The copy

The emitter knows the one block that ends in `jreg`. When another block ends in a jump to it, the emitter writes that
block's instructions again instead of the jump. The moves for its parameters come first, as before any jump with one
target. This happens in `case 'jump'` of [x64/emit.ts](../../backend/src/x64/emit.ts) and
[rv32/emit.ts](../../backend/src/rv32/emit.ts), under these conditions:

- The block has at most 12 values (`COPIED`). That is enough for a fetch and its bounds check, so a front end may write
  the fetch once, in a block that all handlers jump to. The generator does.
- On RV32, both blocks run with a stack frame, or both without. The emitter leaves the frame out on paths that do not
  need it.
- On RV32, the copy makes all of its bounds checks in full. In the block itself, one check may cover a later one, but
  the code for that has labels that can exist only once.

### Cold code near the handlers, on RV32

A bounds check is a branch to a slow path, which tests exactly and traps if it must. All slow paths used to go to the
end of the function. But a conditional branch reaches only 4 KiB. In a longer function, the assembler turns it into a
branch around a jump, and that branch is taken every time the check passes.

An interpreter made of gotos is one long function, so it paid for this at every check. With 53 instructions, a bytecode
instruction took 29 to 37 cycles on the P4 model, no better than with a switch. Now `flushCold` writes the slow paths
out behind a handler, where nothing falls into them, as soon as 800 lines have come together (`ISLAND`). The cost went
down to 23 to 28 cycles.

This is done only in functions with a goto. It would help every long function: the same interpreter with one switch
would take 28 to 32 cycles instead of 30 to 37. It is off there because it changes the code of every large program.

## 4. Tail calls through a table that never changes

`tail.call_indirect` names an element of a table by its index. Before the jump, three things have to be tested: the
index is in range, the element is not null, and it has the type that the call expects. On x86-64 that took 11
instructions with 7 loads, in every handler:

```asm
mov  r11, [context + table]
cmp  eax, [r11 + size]        # is the index in range?
jae  trap
mov  r11, [r11 + elements]
mov  rax, [r11 + rax*8]       # the element
test rax, rax                 # is it null?
je   trap
mov  r11, [context + type]    # the type the call expects
cmp  r11, [rax + type]        # is it the element's?
jne  trap
jmp  [rax + code]
```

Most of this is known when the program is compiled. `constantTables` in
[common/tables.ts](../../backend/src/common/tables.ts) looks for tables that keep their first contents. The module
neither imports nor exports such a table, no code writes it, and all of its elements are function names or nulls at
fixed places.

For each type that tail calls use with such a table, the module gets a **code table**. It has the address to jump to
for every element. Take a table of four elements, and calls of type (i32, i32) → i32:

| Index | The table | The code table |
| --- | --- | --- |
| 0 | `add`, (i32, i32) → i32 | address of `add` |
| 1 | `mul`, (i32, i32) → i32 | address of `mul` |
| 2 | `other`, i32 → i32 | address of the type trap |
| 3 | null | address of the null trap |
| 4 to 255 | | address of the range trap, if the index is known to be below 256 |

An element that must not be called has the address of a few instructions that trap, with the trap the call would have
given. That leaves one thing to test, the index:

```asm
cmp  eax, 4
jae  trap
lea  r11, [rip + __ctkw_code_0_0]
jmp  QWORD PTR [r11 + rax*8]
```

Often that test goes too. An opcode that was read with `load8_u` is below 256. `mostOf` sees such bounds in the op that
made the index. If the bound is below 256, the code table is made that long, with the range trap at its end. The last
two instructions remain.

On x86-64, an interpreter that threads with such calls took 1.17 to 1.35 ns for each bytecode instruction before, and
takes 0.74 to 0.98 ns now. Scheme gained without a change, because its procedure calls are tail calls: a test made of
closures runs 29% faster.

### Addresses of functions

`tail.label(i)` reads an entry of the code table and gives it to the program. An index out of range is first set to the
table's size, where an entry with the range trap stands. So every index has an address, and `tail.goto` has nothing to
test.

In a program whose table can change, x86-64 uses the index itself as the address, and `tail.goto` becomes the checked
call through the runtime. Both operations ask `codes.of(table, sig)`, so they always agree on which it is.

### Tail calls on RV32

RV32 had no tail calls. It took three parts to add them:

- **Legalization** passes them through, and splits 64-bit arguments in two as for other calls.
- **Selection** makes one terminator of the call and the `ret` behind it, `tailjmp` or `tailjmpr`. That keeps the
  argument registers reserved up to the jump. The emitter gives the stack frame back and jumps.
- **The assembler** in `packages/rv32` can now place tables of functions. Before, a table could only hold labels of one
  function.

It refuses two kinds of call. Arguments on the stack would have to go where the caller's own arguments are, and there
may be less room. And a function of another module needs that module's data pointer in `s9`, which somebody has to
restore after the call. A jump leaves nobody to do that. For the same reason, an indirect tail call needs a table that
never changes: any other table may hold such a function.

## 5. Threaded code in Wasm

Wasm has no jump to an address, so both kinds are lowered before the backend sees them (section 2). A goto becomes a
switch in one shared block, and a `tail.goto` becomes `return_call_indirect`. That needed nothing new. What had to
change is how the backend treats a program that does the threading by hand, with a switch at the end of every handler.

### Loops with many entries

A loop in Wasm has one entry, its start. When every handler can switch to every other one, the handlers form a loop
that can be entered at each of them. Such a loop is called **irreducible**. The backend has to change it first, in one
of two ways:

- **Splitting** copies blocks until the loop has one entry. Each handler keeps its own switch.
- **A dispatch** puts one block with one switch in front of all entries. That is a shared switch again.

The backend prefers splitting. It had a limit on what one split may copy, but a copy often has several entries itself
and is split again. So each further handler made the code more than three times larger. These are the sizes of a whole
interpreter in this style:

| Handlers | Limit on each split | Limit on their sum as well |
| --- | --- | --- |
| 7 | 2,713 bytes | 2,713 bytes |
| 8 | 8,439 bytes | 8,439 bytes |
| 9 | 27,747 bytes | 1,187 bytes |
| 10 | 94,999 bytes | 1,429 bytes |
| 11 | Not finished after 100 s | 1,691 bytes |

Now `makeReducible` in [reducible.ts](../../backend/src/wasm/reducible.ts) finds out first what all splits together
would copy. `splittingCost` makes them on a sketch, where a block is only its size and the blocks it leads to. It stops
when the sum passes 4,000 values, and then the loop gets a dispatch.

The dispatch had to become cheaper too. Its block has one parameter for the target, and more for the target's own
parameters. Every target used to have its own, so each jump had to set all the others to zero. Now the targets share
them. An interpreter with 53 handlers went from 843 KB to 43 KB, and a bytecode instruction from about 6 ns to between
1.5 and 2 ns.

### Why tail calls stay slow

For V8, a handler that is reached by a tail call is a function like any other. This is what its optimizing compiler
makes of the `add` handler, counted along the path that is normally taken:

| What for | Instructions |
| --- | --- |
| The handler itself: read the fields, add, store, read the next opcode | 14 |
| Set up a stack frame and take it down | 7 |
| Check for stack overflow | 2 |
| Load where the memory starts | 1 |
| Find the table element, test the index and the type | 9 |
| Load the function's address and data pointer, and jump | 3 |

Only the first row does the program's work. V8 decides on the rest, and nothing in the Wasm file can remove it. So a
bytecode instruction takes about 5 ns this way, and 1.1 ns with one shared switch.

## 6. The interpreter generator

Two files in `packages/meaning/src` make the interpreters of section 5 of the user guide.
[code.ts](../../meaning/src/code.ts) decides how a program looks in memory, and
[machine.ts](../../meaning/src/machine.ts) writes the interpreter for it.

### Two layouts for an instruction

`machineOf` goes through the ops of an IR. Each op with a meaning becomes an instruction with a list of fields: a
register for the result, one for each argument, and the attributes as constants. Moves, jumps, a return and a trap are
always there as well. Both layouts are made from this list of fields:

| | Packed | Decoded |
| --- | --- | --- |
| Opcode | A byte | A word: the opcode, or the handler's address with `'goto'` and `'tailgoto'` |
| Register | A byte, its number | A word, its distance in bytes from the first register |
| Constant | A word, or two for an i64 | The same |
| Jump target | A word, counted from the jump itself | A word, the address in the decoded code |

The bytes come first and are filled up to a whole word, so that one aligned load reads each constant. In the decoded
layout a handler has nothing left to compute: every field is one load. The price is space. The program of section 5 of
the user guide grows from 52 to 100 bytes. This is what `decode` makes of it, with the instructions written next to the
words:

```
2000   7c000000 8 0         const r2, 0
200c   7c000002 c 8 4       lt r3, r2, r1
201c   7c000006 c 205c      jump/z r3, exit
2028   7c000000 c 1         const r3, 1
2034   7c000001 8 8 c       add r2, r2, r3
2044   7c000003 0 0 12b     gain r0, r0, 299
2054   7c000005 200c        jump head
205c   7c000008 0           ret r0
```

### One handler, and what comes after it

The function `handler` in `machine.ts` writes the work of one instruction:

1. It loads the fields, and the registers that they name.
2. It runs the op's meaning with `onMid`, which builds Mid ops. `toMid` uses the same function to compile the op.
3. It stores the result.
4. It calls `on(pc)` with the address of the next instruction.

The styles differ only in `on`:

| `next` | What `on(pc)` writes |
| --- | --- |
| `'shared'` | A jump to the block `step`, which reads the opcode and ends in a switch |
| `'goto'` | The same, but `step` ends in a goto |
| `'own'` | The switch itself, again in each handler |
| `'tail'`, `'tailgoto'` | A tail call to the next handler, which is a function of `pc` and the address of the registers |

So `'goto'` differs from `'shared'` by one terminator. The jump at the end of each handler is the emitter's work
(section 3).

### The decoder

`decode` is a Mid function in the same program, so it runs on the target. It goes over the packed code twice. The first
time, it writes down in `map` where each instruction will be. The second time, it writes the instructions, and looks up
jump targets in `map`. That is why `map` needs as much space as the packed code.

With `'goto'`, the decoder also needs the handlers' addresses, but only `run` can make them. So `run(0, labels)` writes
them to memory first. With `'tailgoto'`, the decoder makes them itself with `tail.label`.

## 7. How it is tested

A code address must never change what a program computes. So a program with addresses can be compared with the same
program after `legalizeMid`, which has a switch instead, and each engine can be compared with the others. The tests do
both, on programs written by hand and on random ones:

| Test file | What it checks |
| --- | --- |
| [packages/mid/test/goto.test.ts](../test/goto.test.ts) | The operations in Mid's interpreter, joining, lowering to a switch, and that inlining and unrolling leave a goto alone |
| [apps/wasm/test/goto.test.ts](../../../apps/wasm/test/goto.test.ts) | Random functions where every switch is a goto: as a switch, after the optimizer, on V8, in the RV32 emulator and as x86-64 code |
| [packages/run/test/tail-goto.test.ts](../../run/test/tail-goto.test.ts) | Tail calls through a table and by address: the same functions, the same traps, and 100,000 calls in a row without using up the stack |
| [packages/backend/test/tables.test.ts](../../backend/test/tables.test.ts) | Which tables never change, and when an index needs no test |
| [packages/meaning/test/machine.test.ts](../../meaning/test/machine.test.ts) | Eight interpreters for each of two machines run random programs: in Mid's interpreter, on V8, in the RV32 emulator and as x86-64 code |
| [packages/rv32/test/encode.test.ts](../../rv32/test/encode.test.ts) | Tables of functions in the RV32 assembler |
| [apps/wasm/test/structurize.test.ts](../../../apps/wasm/test/structurize.test.ts) | The limit on splitting, for 3 to 40 blocks that all lead to each other |

Two variables set how many random programs there are. This runs both random tests with more than usual, in about a
minute and a half:

```sh
CTK_RANDOM_CFGS=2000 CTK_MACHINE_PROGRAMS=200 node --conditions=ctk-source --test \
  apps/wasm/test/goto.test.ts packages/meaning/test/machine.test.ts
```

The random functions found one bug that the other tests had missed. On both native backends, 10 of 982 functions
computed something else, and each of them had a goto with only one target. Section 2 explains why, and what `joinGotos`
does about it now.

The interpreter with one switch was also checked in another way. Mid's specializer can run it on one fixed program, and
what remains is a compiled function. The `compare` function of `packages/meaning` can then prove that function equal to
the original. It did so for the three loops of section 6 of the user guide and for 3,598 of 3,600 random programs, and
gave no answer for two. This is [a script](../../../ttmp/2026/12/23/CTK-GOTO-001--computed-goto-tail-calls-by-address-and-threaded-interpreters/scripts/04-specialized.ts)
of the ticket and not among the tests.

Two things are not covered. AArch64 code is compiled but was never run. And the cycle counts for the P4 come from the
repo's model of the chip, not from a board.

## 8. What to do next, and where each file is

What is left, with the most useful first:

1. **A run on a real ESP32-P4.** All cycle counts in this guide come from the repo's model of the chip.
2. **Fewer bounds checks on RV32.** They take a third of the time. With them, the `'goto'` interpreter needs 23 to 27
   cycles for a bytecode instruction, and without them 16 to 18. The same interpreter in C, compiled with clang and
   without checks, takes 12.5 to 14.3. The decoder could check a program once, but there is no way yet to tell Mid that
   the loads are safe afterwards.
3. **Cold code near its use in every large RV32 function.** An interpreter with 53 instructions and one switch gets 5
   to 13% faster. The change affects every large program, so it needs a run of the repo's benchmarks.
4. **AArch64.** It needs `codeaddr`, `jreg`, a table of labels, the copy in the emitter, and code tables for tail calls.
   The files in `x64/` show each of these.
5. **Code tables for ordinary indirect calls.** They would lose the same tests as the tail calls. The price is one more
   table for each type that is called.
6. **`return_call` in the Wasm front end for RV32.** The backend can do it now, and the front end still refuses it.
7. **The generator as part of the package.** `code.ts` and `machine.ts` are not among the exports of `packages/meaning`
   yet.

| File, under `packages/` | What is in it |
| --- | --- |
| `mid/src/goto.ts` | The four operations, `joinGotos`, and the lowering to a switch |
| `mid/src/legalize.ts` | The option `goto` of `legalizeMid` |
| `mid/src/opt/clone.ts`, `inline.ts`, `retdup.ts` | The passes that leave a goto alone |
| `backend/src/common/tables.ts` | Which tables never change, and the code tables |
| `backend/src/common/entries.ts` | What each kind of call becomes |
| `backend/src/x64/select.ts`, `emit.ts`, `module.ts` | x86-64: `codeaddr`, `jreg`, the copy, and the tables in the output |
| `backend/src/rv32/select.ts`, `emit.ts`, `module.ts` | The same for RV32, with tail calls and near cold code |
| `backend/src/rv32/legal/` | Tail calls with 64-bit arguments |
| `backend/src/wasm/reducible.ts` | Loops with many entries |
| `rv32/src/asm.ts`, `print.ts` | Tables of functions in the assembler |
| `meaning/src/code.ts` | The two layouts, and `assemble` |
| `meaning/src/machine.ts` | The interpreters and the decoder |
| `meaning/src/compare.ts` | The proof of section 7; it can now match loops that carry the same values in another order |
