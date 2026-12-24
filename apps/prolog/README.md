# Prolog clauses to Mid (an experiment)

Can the shared backends run Prolog? This workspace compiles the clauses that the [logic textbook](../../logic/textbook/README.md) reads into one [Mid](../../packages/mid/README.md) program and runs it on Mid's interpreter, as WebAssembly and as x86-64 code. All three give the answers of the book's own machine, in the same order. No shared package had to change.

`npm run -s example -w apps/prolog` runs `append` backwards. It prints the two functions that its two clauses become, and every way to split a list:

```text
app/3
app/3 or 2 #0
X = [], Y = [1,2]
X = [1], Y = [2]
X = [1,2], Y = []
```

It is the start of a compiler, and what a Prolog system needs around it is missing: errors, `catch/3`, `findall/3`, `call/1`, `assert/1`, large integers, floats, garbage collection and woken goals.

- A goal or number outside the subset is refused when the program is compiled. Integers have 28 bits.
- A run that would raise an error, or that fills an area of memory, stops with a trap.
- `$unify` calls itself for every argument but the last. Two terms that are nested very deeply in another argument can use up the host's stack.

## From text

```ts
import { prolog } from '@go-go-golems/ctk-prolog';

const program = prolog.open(`
  :- op(700, xfx, likes).
  ann likes tea.
  bob likes milk.
  bob likes tea.
`);
for (const answer of program.query('Who likes tea')) console.log(String(answer));     // Who = ann, then Who = bob
```

- `open` reads the text. A mistake is a `SourceError` with its line and column. `program.predicates`, `program.operators` and `program.clauses` show what was read, and nothing is compiled for that.
- `query` reads the goal. The program is compiled and the engine is made when the first answer is asked for, and each further answer is searched when it is asked for. A query has an engine of its own, which is closed at the end, by an error, by leaving the loop, and by `first()`, `all(limit)` and `close()`.
- An answer has `bindings`, a map from names to terms, and its text can be read as a goal again.
- `open(text, { engine, plan, compile })` replaces the parts: another engine or a function that makes one, one of Mid's plans or `false`, and the sizes of the areas. `program.compile(goal)`, `optimize`, `engines` and `solutions` are the steps of `query` one by one.

The reader follows the standard's syntax, except for what the engine has no values for: floats, strings and integers beyond 28 bits are refused. A text in double quotes is a list of characters. `op/3`, `dynamic/1` and `set_prolog_flag(double_quotes, chars | codes | atom)` are the directives. `writeq` and `writeCanonical` write a term, `readProgram` and `readGoal` read.

In the terminal, from this directory:

```sh
node --conditions=ctk-source --stack-size=4000 bin/prolog.mjs FILE [GOAL] [--engine mid|wasm|native|rv32] [--limit N] [--plan none]
```

It prints an answer on each line, `...` if the limit has stopped it, and `no` if there is no answer. The exit status is 1 after an error. Without a goal it reads goals from the terminal, one on each line.

## The shape of the code

| Function | Parameters | What it is |
| --- | --- | --- |
| a predicate `p/n` | heap top, A1 … An | The switch on A1, then the first clause that can match. |
| a continuation | heap top | The rest of a clause behind its k-th call. CP holds its table slot. |
| a retry | none | The clauses that are left for one choice point, which holds its table slot. |

- **Registers are SSA values.** An argument register is a parameter and a temporary is a value, so the backend's allocator places them. The book's `get_` and `unify_` instructions do not exist here. Read mode and write mode are two branches, and where they meet the variables are block parameters.
- **Every call, return and failure is a tail transfer.** No activation of the host waits for a call, so environments, choice points and the trail are all there is to save, scan or copy, and a loop of a million calls needs no stack.
- **One test at each predicate's entry** compares the heap's top with its limit. A collection, woken goals and an interrupt can share it.
- **Tests in front of a cut** run before a choice point is made, if the head binds nothing.

[clauses.ts](src/clauses.ts) finds the calls of a clause and the variables that outlive one, [compile.ts](src/compile.ts) emits Mid, and [machine.ts](src/machine.ts) has the areas of memory and the functions `$deref`, `$unify` and `$undo`.

## Evidence

`npm test -w apps/prolog` compares all answers with the book's machine for seven classic programs and 240 random ones, on the three engines, with and without the optimizer. `npm run -s fuzz -w apps/prolog -- wasm 7 2000` compares more.

`npm run -s speed -w apps/prolog` measures. Microseconds for one run, on one shared x86-64 machine with Node 22:

| Program | Calls | SWI-Prolog 10.1.21 as Wasm | Wasm | Native |
| --- | ---: | ---: | ---: | ---: |
| nrev, 30 elements | 497 | 18 | 1.7 | 1.7 |
| tak(18,12,6) | 63,610 | 3,692 | 603 | 466 |
| qsort, 50 elements | 377 | 28 | 3.5 | 3.0 |
| queens(8), all 92 answers | 28,892 | 2,678 | 487 | 343 |
| four derivatives | 71 | 6.1 | 0.70 | 0.55 |
| zebra | 15,239 | 1,752 | 687 | 506 |
| primes to 98 | 559 | 52 | 7.9 | 5.1 |

SWI-Prolog does everything that the first section lists as missing, and this program does not, so read the comparison as room to spare. For its column set `SWIPL` to the path of `swipl-wasm/dist/swipl-node.js`. The times vary by about a fifth from run to run.

The same script turns the design decisions off one at a time. The switch on A1 makes the derivatives five times, nrev three times and qsort one and a half times faster. Tests in front of a cut take a quarter off tak's time. Whether the heap's top travels as an argument or lives in a global makes no difference that this machine can show.

`npm run -s targets -w apps/prolog` prints sizes and build times: 0.05 to 0.3 seconds for each program, 2 to 20 KB of Wasm and 3 to 50 KB of RISC-V code. AArch64 assembly is generated but was not run.

## Engines

An engine is a function from a compiled program to an object with `start()`, `redo()` and the program's memory. `answers` and `solutions` work with every one of them.

| Engine | Runs the program as | Good for |
| --- | --- | --- |
| `engines.mid` | Mid, in its interpreter | finding out whether a backend or the program is wrong |
| `engines.wasm` | WebAssembly in Node | most uses: it starts fast and needs no tools |
| `engines.native` | machine code in a shared library, which needs a C compiler | speed |
| `rv32` from `@go-go-golems/ctk-prolog/rv32` | RISC-V code on an emulator | testing the code for the ESP32-P4 |

`rv32` is a module of its own, so that nobody loads the backend and the emulator without asking for them. `rv32Model` from the same module runs the code on a model of the ESP32-P4's processor and also has `cycles()`. The model has 48 MB for the areas of a program, so the options have to make them smaller than they are by default.

`npm run -s rv32 -w apps/prolog` compares the emulator with Wasm on six of the seven programs, and with the book's machine on 100 random ones. It takes about a minute and is not a part of `npm test`. It also prints the cycles of one run with full caches:

| Program | Cycles, `heapTop: 'argument'` | Cycles, `heapTop: 'global'` | Code |
| --- | ---: | ---: | ---: |
| nrev, 30 elements | 31,860 | 31,890 | 7,600 B |
| qsort, 50 elements | 66,032 | 66,185 | 12,088 B |
| four derivatives | 17,681 | 17,784 | 49,556 B |
| primes to 98 | 115,810 | 116,083 | 9,720 B |
