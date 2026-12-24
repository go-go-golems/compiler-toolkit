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

It is the start of a compiler, and what a Prolog system needs around it is missing: `catch/3`, `findall/3`, `assert/1`, large integers, floats, garbage collection and woken goals.

- A number or an arithmetic function outside the subset is refused when the program is compiled. Integers have 28 bits.
- Arithmetic without a value, and an area of memory that is full, stop the run with a trap.
- A cut that removes choice points leaves their entries on the trail, so a very long loop with such a cut fills it.
- `$unify` calls itself for every argument but the last. Two terms that are nested very deeply in another argument can use up the host's stack.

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

[link.ts](src/link.ts) takes the predicates that the query can reach, [clauses.ts](src/clauses.ts) turns control constructs into predicates and finds the calls of a clause and the variables that outlive one, [compile.ts](src/compile.ts) emits Mid, and [machine.ts](src/machine.ts) has the areas of memory and the functions `$deref`, `$unify` and `$undo`.

## Goals as terms

A goal can arrive in a variable: `map(G, [X|Xs], [Y|Ys]) :- call(G, X, Y), map(G, Xs, Ys)`. `call/1` to `call/8`, `once/1`, `\+/1` and a variable in the place of a goal run it. A cut in it stays inside, an unknown predicate or a number in it is an error, and it may contain any control construct.

- **A cut is a value.** `;`, `->` and `\+` are predicates of their own, and a cut inside one has to reach the choice points of the clause around it. That clause passes the address of its choice point along, boxed as an integer. So all areas of memory together stay below 1 GB (`areas` checks it).
- **A goal is checked and converted as a whole** before any part of it runs, by the Mid function `$body` in [goals.ts](src/goals.ts). A variable in it becomes `call(X)`. The walk through its control constructs is Prolog, in [library.ts](src/library.ts).
- **A name leads to its predicate through a table.** Each name with each number of arguments has a row in memory, whose number is in the cell of the atom or functor. The row holds the table slot of a function that loads the arguments out of the term and enters the predicate. For a name without a predicate, that function raises the error, so nothing has to be asked first.
- **Only what can be called is compiled.** If a goal can be a term, those are the predicates whose names occur in some term of the program, because nothing makes a new name at run time. A program without such goals contains none of this.

`throw/1` ends the run: `answers` and `solutions` throw `Uncaught` with the term. A call to a predicate that does not exist raises `existence_error` when it runs, and `Compiled.unknown` lists these predicates. A program cannot define control constructs or the predicates of the library, and names that begin with `$` belong to the compiler.

When an answer is wrong, compile with `trace: 1000` and look at the first calls. Each entry has the function, its continuation, and E, B, the trail and the heap in words:

```ts
const c = compile(clauses, goals, { trace: 1000 }), e = engines.mid(c.program, c.at.end);
e.start();
console.table(trace(c, e));
```

## Evidence

`npm test -w apps/prolog` compares all answers with the book's machine for seven classic programs and 240 random ones, on the three engines, with and without the optimizer. Another 220 random programs have goals that are terms, cuts in them, missing predicates and `throw/1`, and are compared with the book's complete system. `npm run -s fuzz -w apps/prolog -- wasm 7 2000` compares more, and makes a program that fails small before it prints it.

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

`npm run -s targets -w apps/prolog` prints sizes and build times: 0.05 to 0.3 seconds for each program, and 2 to 20 KB of Wasm. AArch64 assembly is generated but was not run. The RV32 backend refuses the program, because its legalized IR has no tail transfers yet.
