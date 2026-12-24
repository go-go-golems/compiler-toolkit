---
Title: 'Prolog from text, with call/N, on every engine: analysis, design and implementation guide'
Ticket: CTK-PROLOG-001
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/clauses.ts
      Note: plain and analyse
    - Path: repo://apps/prolog/src/compile.ts
      Note: The compiler that part B extends
    - Path: repo://apps/prolog/src/machine.ts
      Note: Areas, registers and helper functions
    - Path: repo://logic/textbook/lib/05.js
      Note: Reader and writer to port, and the reference system
    - Path: repo://packages/backend/src/rv32/emu.ts
      Note: The emulator behind the rv32 engine
    - Path: repo://ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/sources/02-prototype.patch
      Note: Prototype of P3
    - Path: repo://ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/sources/03-shared-start.patch
      Note: First commit for both parts
ExternalSources: []
Summary: The design of packages P1 (RV32 engine), P2 (reader, writer, prolog.open) and P3 (call/N, cuts as values, errors without catch/3), with interfaces, pseudocode, memory layouts, measurements, and the split into two parts.
LastUpdated: 2026-12-24T00:32:48.64045699-05:00
WhatFor: To understand apps/prolog and to build this ticket.
WhenToUse: Before changing apps/prolog in this ticket or in P4 to P7.
---

# Prolog from text, with `call/N`, on every engine

Analysis, design and implementation guide for ticket CTK-PROLOG-001 (packages P1, P2 and P3 of the roadmap CTK-LOGIC-002).

This guide is written for somebody who knows TypeScript and has seen neither Prolog, nor Mid, nor this repository. It introduces each idea where it is first needed. Sections 1 to 7 explain what exists. Sections 8 to 13 design what is new. Sections 14 to 20 say who builds which part, in which order, and how it is tested.

One program is followed all the way through. Every value shown for it was printed by a script of this ticket (`scripts/10-walkthrough.ts`), which runs a prototype of the design. The prototype is a patch in `sources/02-prototype.patch`. It exists to answer design questions, and Section 17 says how it differs from what is to be built.

## 1. The task

### 1.1 What the system is

`apps/prolog` is a compiler. It takes a Prolog program as a list of clauses and produces one program in **Mid**, the intermediate language that all compilers in this repository share. The backends of Mid turn that into WebAssembly, into native x86-64 or AArch64 code, or into RISC-V code. An interpreter for Mid runs it directly.

The compiler is about 800 lines long and correct: seven classic programs and hundreds of random ones give the same answers, in the same order, as a slow reference machine. It is also closed. Its input is a data structure, not a text, and a goal has to be known when the program is compiled. This ticket opens it in three places.

| Package | Today | After this ticket |
|---|---|---|
| P1, RV32 engine | The RISC-V backend accepts the program, and nothing in `apps/prolog` runs the result. The README says that the backend refuses it, which is no longer true. | An engine `rv32`, in a module of its own, runs it on the emulator. A script checks it and prints cycles, on request. |
| P2, reader and writer | Clauses come from the reader of a textbook, which only the tests may import. Answers are data. | `prolog.open(text).query(goal)` reads text, runs the goal and prints answers as text. |
| P3, goals as data | `call/1` is refused. A cut inside `;` or `->` is refused. A call to a predicate that does not exist is refused. There are no errors. | `call/1` to `call/8`, `once/1`, `\+/1`, `throw/1`. Cuts work in every position. Errors end the run and reach the host as terms. |

### 1.2 What a user sees at the end

```ts
import { prolog } from '@go-go-golems/ctk-prolog';

const program = prolog.open(`
  :- op(700, xfx, likes).
  ann likes tea.
  bob likes milk.
  bob likes tea.
  first(G, X) :- ( call(G, X), ! ; X = none ).
`);
for (const answer of program.query('Who likes tea')) console.log(String(answer));
// Who = ann
// Who = bob
console.log(String(program.query('first(likes(bob), X)').first()));
// X = milk
```

This is the program that the guide follows. It is small, and every new part of the system is needed to run it: an operator that the program declares itself, a goal that is passed as an argument and gets another argument before it runs, and a cut inside a disjunction.

### 1.3 Names of other work

- **The roadmap** is the parent ticket CTK-LOGIC-002. Its packages are named P1 to P10 for Prolog. P4 adds `catch/3`, `findall/3` and arithmetic errors, P5 the built-in predicates, P6 clauses that change at run time, P7 garbage collection.
- **The implementation guide** is the document that the roadmap was made from.
- **The trial** is code that the author of that guide wrote to test the ideas. It has a library and `call/N`. This design learns from it and corrects it.
- **The textbook** is `logic/textbook` in this repository: a course on logic engines whose slow and plain engines serve as the reference in tests.

## 2. Prolog, as far as it is needed here

### 2.1 Terms

Prolog has one kind of data, the **term**. A term is one of three things.

- A **constant** is a number such as `7` or a name such as `bob`. A name used as data is called an **atom**.
- A **variable** starts with a capital letter or `_`. It stands for a term that is not known yet. A variable that gets a value during a run is **bound**.
- A **compound term** or **structure** has a name and arguments: `likes(bob, tea)`. Its name together with the number of its arguments, the **arity**, is its **functor**, written `likes/2`.

Everything else is another way to write these three. `bob likes tea` is the structure `likes(bob, tea)`, because the program declares `likes` as an operator. The list `[1,2]` is `'.'(1, '.'(2, []))`, where `'.'/2` holds a first element and the rest, and `[]` is an atom.

In TypeScript (`src/cells.ts`) a term is a plain object:

```ts
interface Var { type: 'var'; name: string; ref: Term | null }
interface Con { type: 'con'; value: string | number }
interface Cmp { type: 'cmp'; name: string; args: Term[] }
type Term = Var | Con | Cmp;
interface Clause { head: Term; body: Term[] }
```

### 2.2 Clauses, predicates and queries

A program is a sequence of **clauses**. `ann likes tea.` states a fact. `first(G, X) :- Body.` is a rule: the **head** `first(G, X)` holds if the **body** holds. A body is one or more **goals** joined by commas. All clauses whose heads have the same functor form a **predicate**, and the program above has two: `likes/2` with three clauses and `first/2` with one.

A **query** is a body without a head. To run a goal such as `Who likes tea` means to find a clause whose head can be made equal to it. Making two terms equal by binding variables is **unification**, and the goal `X = Y` does exactly that. The head `likes(ann, tea)` unifies with `likes(Who, tea)` by binding `Who` to `ann`. A clause has its own variables, new for every use.

### 2.3 Backtracking

More than one clause can match. The machine takes the first one and remembers the rest in a **choice point**. When a later goal **fails**, because no clause matches, the machine returns to the newest choice point, undoes all bindings that were made since, and takes the next clause. This is called **backtracking**. Asking for another answer is the same operation: the host makes the run fail after an answer. So `Who likes tea` first binds `Who` to `ann`. Failing back, it skips `likes(bob, milk)`, because `milk` and `tea` differ, and finds `bob`.

### 2.4 Control constructs and the cut

Some goals control the search instead of naming a predicate.

| Goal | Meaning |
|---|---|
| `A , B` | Run `A`, then `B`. |
| `A ; B` | Run `A`. On backtracking, run `B`. |
| `C -> T ; E` | If `C` has an answer, keep only its first one and run `T`. Otherwise run `E`. |
| `\+ G` | Succeed, without binding anything, if `G` has no answer. |
| `!` | The **cut**. Remove every choice point that was made since the clause around it was entered. |

The cut needs care, and much of this ticket is about it. In `( call(G, X), ! ; X = none )` it removes three things: the choice points left by `call(G, X)`, the one for the alternative `X = none`, and the one for further clauses of `first/2`. The choice points that were there before `first/2` was called stay. The newest of these older choice points is the **barrier** of the clause. A cut makes the barrier the newest choice point again.

### 2.5 Goals as data

Goals and data have the same form, so a goal can be stored in a variable, passed around, and run later with `call/1`. `call/2` to `call/8` first add arguments: `call(likes(bob), X)` runs `likes(bob, X)`. Three rules of the standard (ISO 13211-1) decide the design in Section 9.

- **The whole goal is checked before any of it runs.** `call((fail, 1))` is an error, because `1` cannot be a goal, although `fail` would have stopped the run before it.
- **A cut inside a called goal is local to it.** `call((likes(X, tea), !))` cuts the choices of `likes/2` and nothing outside.
- **What stands in a variable counts at the moment of the call.** With `X = !`, the goal `call((likes(Y, tea), X))` runs `likes(Y, tea), !` and gives one answer. A variable that is still unbound at that moment is treated as `call` of the variable. So in `call((X = !, X))` the second goal is `call(X)`, and the cut that `X` receives later is local to that inner call.

`once/1` and `\+/1` treat their argument like `call/1`. In the body of a clause, by contrast, the check happens when the program is read. In `p(X) :- likes(Y, tea), X.` the last goal is `call(X)` forever, whatever `X` holds.

### 2.6 Errors

An **error** is a term as well: `error(type_error(callable, (fail, 1)), _)`. Three kinds occur in this ticket.

| Error | Example that raises it |
|---|---|
| `instantiation_error` | `call(X)`: a value is needed, and the variable has none. |
| `type_error(callable, T)` | `call((fail, 1))`: `T` cannot be a goal. |
| `existence_error(procedure, N/A)` | `call(hates(bob), X)`: no predicate `hates/2`. |

`throw/1` raises any term as an error. `catch/3` handles errors inside a program. It belongs to the next ticket, package P4. Until then an error ends the run and the host receives the term.

## 3. The path of a program

```text
  text of the program                    text of a goal
        |                                      |
        |  reader.ts                           |  reader.ts, with the program's operators
        v                                      v
  clauses, dynamic predicates, operators     one term
        |                                      |
        +------------------+-------------------+      library.ts: call/N, once/1 ...
                           |                                    |
                           |  link.ts: what can the goal reach? <-+
                           v
              predicates without control constructs           clauses.ts: plain, analyse
                           |
                           |  compile.ts, machine.ts, goals.ts
                           v
              one Mid program  +  symbols  +  addresses of the areas      = Compiled
                           |
                           |  engines.ts: mid | wasm | native | rv32
                           v
              start() / redo()  ->  1 answer, 0 end, 2 error
                           |
                           |  run.ts: terms back from memory;  writer.ts: terms as text
                           v
                  Who = ann ; Who = bob
```

A goal is compiled together with its program. This looks wasteful, but it is what lets the linker drop everything that the goal cannot reach, and a build takes 20 to 250 ms for the programs of the benchmark. Section 12.4 says how a later version can keep a program and compile only goals.

## 4. From text to terms (P2)

### 4.1 Tokens

The reader first splits the text into **tokens**: names, variables, numbers, quoted texts, brackets, and the full stop that ends a clause. White space and comments separate tokens and are dropped. The last clause of the program becomes 22 tokens and an end mark. Each is shown as text, kind and position in the line:

```text
first  name  @0  open     (  @5     G  var @6     ,  @7     X  var @9     )  @10
:-     name  @12          (  @15
call   name  @17 open     (  @21    G  var @22    ,  @23    X  var @25    )  @26
,      @27                !  name @29
;      name  @31          X  var @33     =  name @35     none  name @37
)      @42                .  end  @43
```

Two details matter later. A name records whether a bracket is the **very next** character (`open`). `call(G, X)` is a structure with two arguments, while `- (1)` is the operator `-` applied to the bracketed term `(1)`. And a full stop ends a clause only if white space, a comment or the end of the text follows, so the `.` in `a.b` is something else.

Each kind of token is one regular expression, tried in a fixed order at the current position:

```text
tokenize(text):
  pos = 0
  while pos < length:
    find the first kind whose expression matches at pos
       layout   white space, % to the end of the line, /* ... */
       end      a dot in front of white space, % or the end of the text
       number   0'c, 0x1F, 0o17, 0b101, then 12
       var      [A-Z_] and word characters
       name     [a-z] and word characters | a run of - + * / \ ^ < > = ~ : . ? @ # & $
                | ! | ; | a text in single quotes
       string   a text in double quotes
       mark     ( ) [ ] { } | ,
    none matches  -> SourceError at pos
    if it is not layout: add { kind, text, pos, open: text[after] == '(' }
    pos = after
  add an end mark
```

The order carries meaning: `0'a` has to be tried before `0`, and `end` before `name`, because `.` is also a symbol character. A number with a fraction (`1.5e3`) is recognised and refused with its position, because the engine has no floats yet.

**As built.** The parser takes the tokens one at a time, so the first mistake of the text is the one that is reported. `tokenize` returns all of them, for tests. Two texts are read differently from the textbook, whose reader is wrong about them: `'\x41\'` is the name `A`, and a comment without an end is an error.

### 4.2 Operators

An operator has a name, a **priority** from 1 to 1200, and a **type** that says where its arguments stand. In the type, `f` is the operator. `x` is an argument whose priority must be lower than the operator's, and `y` is an argument whose priority may be equal.

| Declaration | Meaning | Effect |
|---|---|---|
| `op(700, xfx, likes)` | infix, both sides below 700 | `a likes b likes c` is a syntax error |
| `op(500, yfx, -)` | infix, left side up to 500 | `7 - 2 - 1` is `(7 - 2) - 1` |
| `op(1000, xfy, ',')` | infix, right side up to 1000 | `a, b, c` is `a, (b, c)` |
| `op(900, fy, \+)` | prefix, argument up to 900 | `\+ \+ a` is allowed |

The priority of a term is the priority of its outermost operator. A term in brackets, a constant, a variable and an ordinary structure have priority 0. A low priority binds tightly.

`:- op(700, xfx, likes).` is a **directive**: a goal that is carried out while the text is read. It changes the table of operators for the clauses behind it. Three directives are supported in this ticket: `op/3`, `dynamic/1`, and `set_prolog_flag(double_quotes, chars | codes | atom)`. Any other one is refused with its position, because running it would need built-in predicates that do not exist yet.

**As built.** `:- dynamic p/1, q/2.` is read without brackets. `dynamic` is an operator at this one place only, because the standard's table does not have it, and `writeq(dynamic(a))` would change otherwise. A `SourceError` for a directive has the position of the clause.

### 4.3 The parser

The parser reads "the longest term of priority at most `max`". It reads a first term, then as long as an infix or postfix operator follows that fits, it makes the term so far the operator's left argument.

```text
expr(max):
  (term, priority) = primary(max)
  loop:
    op = the infix or postfix operator that the next token names, if any
    if there is none, or op.priority > max, or priority > op.left: return term
    take the token
    term     = op is postfix ? op(term) : op(term, expr(op.right))
    priority = op.priority

primary(max):
  t = take a token
  number, variable         -> the term, priority 0
  "text"                   -> a list of characters, of codes, or an atom: the flag decides
  (                        -> expr(1200), then ")"; priority 0
  [ and not ]              -> items with expr(999), "|" and a tail, then "]"
  { and not }              -> {}(expr(1200)), then "}"
  a name with ( behind it  -> arguments, each expr(999), then ")"
  - in front of a number   -> the negative number
  a prefix operator, if the next token can begin a term
                           -> op(expr(op.right)), priority op.priority
                              an error if op.priority > max
  any other name           -> an atom, priority 0
  anything else            -> SourceError at the token
```

Here `op.left` and `op.right` are the highest priorities allowed for the arguments: `op.priority` for `y`, `op.priority - 1` for `x`. Arguments and list items use 999, because the comma that separates them has priority 1000 as an operator.

For the body of `first/2` the calls are nested like this. The left column is the priority that was asked for.

```text
1200   ( call(G,X), ! ; X = none )          a bracket: ask for 1200 again
1200     call(G,X)                          then "," 1000: left at most 999, fits
1000       !                                then ";" 1100: more than 1000, so return
1200     ','(call(G,X),!)                   priority 1000; ";" allows 1099 on its left
1100       X                                then "=" 700: left at most 699, fits
 699         none
1100       =(X,none)                        priority 700
1200     ;(','(call(G,X),!),=(X,none))      priority 1100, then ")"
```

The clauses, written without any operator:

```text
likes(ann,tea).
likes(bob,milk).
likes(bob,tea).
first(G,X) :- ;(','(call(G,X),!),=(X,none)).
```

Reading ends with a list of `Clause` objects. The commas at the top of a body are split into the array `body`. All occurrences of `X` in one clause are the same `Var` object, and each `_` is an object of its own. Later stages compare variables by identity and never by name.

### 4.4 The writer

The writer is the inverse: for a term `t`, reading `writeq(t)` must give `t` again. Three rules are enough for it.

- **Names get quotes** unless they are a word that begins with a small letter, a run of symbol characters, or one of `[]`, `{}`, `!` and `;`. A quote inside is written `\'`.
- **Brackets come from priorities.** A term whose operator has a priority above what its place allows is written in brackets. An operator as a plain atom gets brackets as an argument of another operator: `- (-)`.
- **Tokens must not merge.** A blank is written between two texts whose touching characters would form one token: `a- -1`, not `a--1`. The operand of a prefix operator that begins with a bracket also gets one: `- (1)` is the structure `-(1)`, while `-1` is a number.

```text
write(t, max):
  variable                    -> its name, or _A, _B ... in the order of appearance
  constant                    -> number, or name with quotes if needed
  list                        -> [a,b|T]
  {}(x)                       -> { x }
  t.functor is an operator    -> s = join(operand(left), name, operand(right))
                                 op.priority > max ? "(" s ")" : s
  otherwise                   -> name(arg, ...) with write(arg, 999)

join(a, b): a blank between them if both ends are word characters, or both are symbol
            characters, or a ends in a word character and b begins with "("
```

An answer is written with `writeq` for each variable of the query: `Who = ann`. The right side is the right argument of `=`, so 699 is its highest priority: `G = (a,b)`, but `G = a+b`.

### 4.5 Where the code comes from

`logic/textbook/lib/05.js` has a reader and a writer that follow all these rules, and the conformance table tests them. P2 is a port to TypeScript with three changes: positions in lines and columns on each clause and each error, no value kinds that the engine lacks (floats, strings, integers above 28 bits), and no dependency on the textbook. The app must not import the textbook outside its tests.

## 5. Mid and the engines (P1)

### 5.1 What Mid is

A Mid program is a set of functions over 32-bit and 64-bit numbers, with one linear memory, global variables, and a table of functions. It has what WebAssembly has. A function is written in **static single assignment** form: each intermediate result is a value that is computed once and has a name, and code is a graph of blocks that end in a jump. Where two paths meet with different values, the block they jump to has parameters.

The compiler builds functions with `MidControl` (`packages/mid/src/control.ts`), which `Emit` in `machine.ts` extends:

| Call | Meaning |
|---|---|
| `c.label(name, types?, loop?)` | A place to jump to, with parameters of these types. |
| `c.goto(l, ...xs)` | Jump to `l` and pass the values. |
| `c.branch(cond, yes, no)` | Jump to one of two labels. |
| `c.branchOut(cond, l, ...xs)` | Jump to `l` if `cond` is not 0, and go on behind it otherwise. |
| `c.bind(l)` | The code that follows belongs to `l`. Returns the label's parameters. |
| `c.cold(() => l)` | A label for code that hardly ever runs. |
| `c.load(p, offset)`, `c.store(p, v, offset)` | A 32-bit word of memory. |
| `c.get(G.h)`, `c.set(G.h, v)` | A global variable. |
| `c.call(f, ...xs)`, `c.ret(v)` | An ordinary call and a return. |

### 5.2 Tail transfers

One property of Mid carries the whole design. A **tail call** jumps to another function and gives up the frame of the current one, so no memory is used for the caller. In the code of a Prolog program, every call, every return and every failure is a tail call. The host's stack therefore never holds an unfinished Prolog goal. All that a later step needs is in linear memory, where backtracking can find it. A loop of a million calls needs no stack.

Two consequences follow. When the program executes an ordinary `return`, control goes straight back to the host, wherever in the program that happens. An answer is reported in this way, and Section 10 uses it for errors. And a predicate cannot return a value to the goal that called it, so results are passed in memory. The few helpers that are not predicates, such as `$unify`, are ordinary functions with ordinary calls.

### 5.3 The engines

An engine makes a compiled program runnable. All have the same interface:

```ts
export interface Engine {
  start(): number;           // begin the query: 1 an answer, 0 the end, 2 an error
  redo(): number;            // the next answer, with the same results
  bench(n: number): number;  // n times start(), for measurements
  heap(): number;            // bytes of the heap in use
  memory(): DataView;        // linear memory, to read answers from
  close(): void;
}
```

| Engine | How it runs the program | Good for |
|---|---|---|
| `mid` | An interpreter for Mid | finding out whether a backend or the program is wrong |
| `wasm` | WebAssembly in Node | the default: starts fast, runs everywhere |
| `native` | x86-64 or AArch64 machine code in a shared library | speed |
| `rv32` (new) | RISC-V code on an emulator | testing the code for the ESP32-P4, counting cycles |

**As built.** `memory()` of the `native` engine copies a page of 64 KB when something in it is read. Before, an answer copied all areas, which took 1.1 seconds with the default sizes, and takes 2 ms now.

### 5.4 The RV32 engine

The backend and the emulator exist. An engine needs four steps:

```ts
export const rv32: EngineFactory = program => {
  const { image } = compileRv32Mid(program.module, program.ir.clone());   // 1
  const rt = new EmuRuntime({ checks: true });                            // 2
  const inst = rt.instantiate(image, () => undefined);                    // 3: no imports
  const bytes = inst.mem!.region.bytes;
  const call = (name: string, ...xs: number[]) => Number(BigInt.asIntN(32,
    rt.call(inst.exports.get(name)!.value, xs.map(x => BigInt(x >>> 0)))[0]!));   // 4
  ...                                          // start, redo, bench, heap, memory
};
```

1. `compileRv32Mid` changes the functions that it gets, so it gets a copy. Without `clone()`, a second engine made from the same program fails.
2. `checks: true` makes the emulator test the calling convention at every call and return.
3. The result has the exports and the memory of the program.
4. Values cross the border as unsigned bits in a `bigint`.

One thing stands in the way today. `apps/prolog/tsconfig.json` forbids unused names, and it type-checks the sources of the packages that it imports. Importing the RV32 backend therefore reports two errors in `packages/backend`:

```text
src/rv32/emu.ts(22,19): error TS6133:
    'RETURN_ADDRESS' is declared but its value is never read.
src/rv32/wrapsplit.ts(44,9): error TS6133:
    'hasCall' is declared but its value is never read.
```

Both names are dead code. With both removed, the app and the backend type-check.

**Cycles.** `packages/rv32` has a model of the ESP32-P4's processor. It replaces the emulator's main loop: `const model = new CycleModel(rt.m, P4_V1); rt.exec = limit => model.run(limit)`. The memory map must then be the board's, whose region for memories has 48 MB, so the areas of Section 6 must be small. The prototype measured the second run of `start`, when the caches are filled:

| Program | Cycles, `heapTop: 'argument'` | Cycles, `heapTop: 'global'` | Code |
|---|---:|---:|---:|
| nrev, 30 elements | 31,860 | 31,890 | 7,612 B |
| four derivatives | 17,681 | 17,784 | 49,592 B |
| qsort, 50 elements | 66,032 | 66,186 | 12,104 B |
| primes to 98 | 115,810 | 116,083 | 9,732 B |

`heapTop` is an option of the compiler that says where the top of the heap travels between functions. The roadmap asks which choice is better on RV32: it makes less than one percent.

**As built.** The engine of part A gives the same cycles. Its code is 12 to 36 bytes smaller than in the table, which was made with the prototype.

**Predicates with more than seven arguments** (added when both parts were merged). A tail call on RV32 has its arguments in eight registers, and the backend refuses one that needs more. With `heapTop: 'argument'` the top of the heap takes one of them, so a predicate can have seven arguments. `call/8` has eight, and it is compiled whenever a goal can be a term and the name `call` occurs in a term. Such a program did not compile for RV32. Three ways were open:

- `heapTop: 'global'` on RV32. `call/8` then fits exactly, but a program's own predicate with nine arguments does not, and the engine gets the program after the choice was made.
- Tail calls with arguments on the stack, in the backend. The caller's frame has room only for as many arguments as the caller itself got there, so this needs a new calling convention.
- **Hand the rest over in memory.** The caller stores the arguments behind the seventh in fixed words of the first page (`at.args`), and the entry of the predicate loads them before it does anything else.

The third is built, for all engines, because one shape of code is easier to test than two. Three places enter a predicate (a call in a body, a starred function, and `start`) and one place is entered, so it is one function in `compile.ts`. Invariant 1 of Section 14 holds: the arguments are values again before the entry's test, where a collection will run.

**Keeping it out of `npm test`.** The repository runs the emulator only on request. The engine is therefore a module of its own, `src/rv32.ts`, with its own entry in `package.json` (`@go-go-golems/ctk-prolog/rv32`). It is not in the record `engines`, so nobody loads the backend and the emulator, which takes 0.6 seconds, without asking for them. A caller passes the function as the engine (Section 12.1). Its checks are a script, `test/rv32.ts`, whose name does not end in `.test.ts`, so the pattern of `npm test` does not match it. `npm run rv32 -w apps/prolog` runs it. The gate's configuration does not mention it.

## 6. The machine in memory

### 6.1 Cells

Every Prolog value is one 32-bit **cell**. The two lowest bits are the **tag** and say what it is (`src/cells.ts`).

```text
 bit  31                 4  3 2   1 0
 REF  | address of a cell      | 0 0 |   a variable; unbound if it refers to itself
 STR  | address of a functor   | 0 1 |   a structure; its arguments follow the functor
 LIS  | address of two cells   | 1 0 |   a list element: first element, rest
 ATOM | symbol number   | 0 0  | 1 1 |   a name
 INT  | 28-bit integer  | 0 1  | 1 1 |   a number
 FUN  | symbol | arity  | 1 0  | 1 1 |   the first word of a structure (20 + 8 bits)
```

Addresses are multiples of 4, so their lowest two bits are free for the tag. Names are numbered by a `Symbols` object while the program is compiled. `bob` has number 13, so its atom cell is `13 * 16 + 3 = 211`. The functor `likes/1` has number 12 and the cell `(12 * 256 + 1) * 16 + 11 = 49179`.

The symbol number is easy to get from both kinds of cell. The symbol table of Section 9 uses that.

### 6.2 Areas

Linear memory is divided into areas at fixed addresses, which `areas()` in `machine.ts` computes from the options. The sizes on the right are defaults.

```text
 0          first page: a few fixed words            64 KB
            (at 16: the term of an uncaught error; from 32: arguments
             behind the seventh, Section 5.4)
 symbols    the symbol table (new, Section 9.5)       1 MB, only if a goal can be a term
 heap       terms                                    64 MB
 env        environments: variables that outlive a call
                                                     16 MB
 choice     choice points                            16 MB
 log        notes for the trace (new, Section 9.8)    0, unless the option trace is set
 trail      addresses of variables to reset           8 MB
 end
```

Each function that starts a predicate tests once whether 64 KB are left in the heap. This is the constant `MARGIN`, and no clause may write more. Environments and choice points are tested in the same way. The trail lies at the very end, so an overflow is a store outside of memory, which stops the run without a test.

### 6.3 Registers

Six words are needed by almost every function and live in Mid globals. This ticket adds a seventh.

| Global | Contents |
|---|---|
| `h` | Top of the heap. Inside a function it is a value, and it travels as the first argument. |
| `hb` | Top of the heap when the newest choice point was made. |
| `tr` | Top of the trail. |
| `e` | The newest environment. |
| `b` | The newest choice point. |
| `cp` | The continuation: the table slot of the function to run when the current predicate is done. |
| `goal` (new) | The goal that `$run` is about to start (Section 9.4). |

### 6.4 Environments, choice points and the trail

An **environment** holds what a clause needs after a call. A **choice point** holds what is needed to go on with the next clause.

```text
 environment, at E                      choice point, at B
 E + 0   the environment before it      B - 4n ..  the arguments A1 .. An
 E + 4   CP, for when the clause ends   B + 0      slot: function for the other clauses
 E + 8   Y0, Y1, ...                    B + 4      E
                                        B + 8      CP
                                        B + 12     TR
                                        B + 16     H
                                        B + 20     top of the environments
```

When a variable is bound that is older than the newest choice point (its address is below `hb`), its address is written to the **trail**. To fail means: take the newest choice point, reset every variable noted on the trail since then, and jump to the function in its first word. Younger variables need no note, because the heap above the choice point's `H` is given up as a whole.

### 6.5 The memory of the example

After the query `first(likes(bob), X)` has its answer, the heap holds nine words. The left number is the index of the word in the heap.

```text
 0       403   atom milk           X, the query's variable, now bound
 1     49179   functor likes/1     the argument likes(bob) of the query
 2       211   atom bob
 3    114731   functor likes/2     made by call/2: likes(bob, X)
 4       211   atom bob
 5    131072   REF 0               its second argument is X
 6    131085   STR 3               the checked goal
 7         0   not written         room for the case that the goal is wrong
 8         0   not written
```

The host reads the answer from word 0: `symbols.read(memory, at.heap)` follows references and builds a `Term`. The words 7 and 8 were taken from the heap and never written. Section 14 names the rule that this must respect.

**As built.** The addresses and symbol numbers here and in Section 9.5 are those of the prototype. In the finished code the heap begins at 1,114,112 and the symbols have other numbers. `sources/07-report-values.txt` has all values of the example, printed by `scripts/15-report-values.ts`.

## 7. From clauses to functions

### 7.1 Three kinds of functions

`compile.ts` turns a predicate into Mid functions of three kinds.

| Kind | Name | Parameters | When it runs |
|---|---|---|---|
| entry | `likes/2` | `h, A1 ... An` | The predicate is called. |
| continuation | `$or1/3 1.1` | `h` | Clause 1 goes on behind its call number 1. |
| retry | `likes/2 or 2,3 #0` | none | The machine has failed back to clauses 2 and 3. |

An entry looks at the first argument before it makes a choice point. For `likes(bob, X)` only clauses 2 and 3 can match, so clause 1 is never tried. If only one clause can match, no choice point is made at all. This is called first-argument indexing.

### 7.2 Chunks

A **chunk** is a stretch of goals that ends with a call. Goals such as `X = none` or `X > 1` are not calls: the compiler has code for them, and they run **in line**. `analyse` in `clauses.ts` splits a body into chunks. A variable that occurs in more than one chunk must survive a call, so it gets a word in the environment. A clause with at most one chunk needs none.

### 7.3 Bodies without control constructs

`plain` in `clauses.ts` removes `;`, `->`, `\+` and `once` before that. Each becomes a predicate of its own, whose arguments are the variables inside it. This **auxiliary predicate** has one clause per alternative. The rule of the example becomes three clauses:

```prolog
first(G, X)      :- '$barrier'(B), '$or1'(G, X, B).
'$or1'(G, X, B)  :- call(G, X), '$cut'(B).
'$or1'(G, X, B)  :- X = none.
```

```text
first/2   chunk 1: $barrier(B), $or1(G,X,B)                     no environment
$or1/3    clause 1   chunk 1: call(G,X)    chunk 2: $cut(B)     Y0 = B
$or1/3    clause 2   chunk 1: X = none                          no environment
```

The conditions of `->` become ordinary cuts: `( C -> T ; E )` is `$or(..) :- C, !, T.` and `$or(..) :- E.` The two goals `$barrier` and `$cut` are new, and Section 8 is about them.

### 7.4 The calls of the example

The prototype notes each function that it enters. E, B and H are counted in words from the start of their areas.

```text
$query/1      E 0   CP $answer      B 0    trail 0   H 1
first/2       E 0   CP $answer      B 0    trail 0   H 3
$or1/3        E 0   CP $answer      B 0    trail 0   H 3
call/2        E 3   CP $or1/3 1.1   B 9    trail 0   H 3
call/1        E 3   CP $or1/3 1.1   B 9    trail 0   H 6
$goal/2       E 3   CP $or1/3 1.1   B 9    trail 0   H 9
likes/2       E 3   CP $or1/3 1.1   B 9    trail 0   H 9
$or1/3 1.1    E 3   CP $or1/3 1.1   B 17   trail 1   H 9
```

`$or1/3` makes a choice point for its second clause, so B goes from 0 to 9: three arguments and six words. It also makes an environment and sets CP to its own continuation. `call/2`, `call/1` and `$goal/2` are pure tail calls and leave E, CP and B alone. `likes/2` makes a choice point for its third clause (B 17) and binds `X`, which is older, so the trail grows by one. The continuation then runs `$cut(B)` and B returns to 0. Both choice points are gone, and the predicate continues with `$answer`, which returns 1 to the host.

## 8. Cuts as values (P3)

### 8.1 The problem

A clause without control constructs keeps its barrier in a local value: `B` at entry. The code for `!` sets the register `b` to it. In `( call(G, X), ! ; X = none )` the cut now stands in a different predicate, `$or1/3`, and has to reach the barrier of `first/2`. Today's `plain` refuses such a program. For a goal that arrives as a term, the compiler never sees the cut at all.

### 8.2 The design

A barrier becomes an ordinary Prolog value that can be passed as an argument. Three goals in line work with it. No program can write them, because names that begin with `$` are refused.

| Goal | Meaning |
|---|---|
| `'$barrier'(B)` | `B` is the barrier of the clause around it: the choice point that was the newest when the predicate was entered. |
| `'$newest'(B)` | `B` is the choice point that is the newest now. |
| `'$cut'(B)` | Cut back to `B`. |

A barrier is an address: below 2^30 and a multiple of 4. Divided by 4 it fits into the 28 bits of an integer cell:

```text
 boxed(a)   = a << 2 | INT           INT = 0111
 unboxed(x) = (x >> 2) & ~3
```

To the rest of the machine it is an integer. It can be stored in environments and choice points, and a later garbage collector will not follow it. The areas together may therefore not exceed 1 GB, and `areas()` tests that.

### 8.3 The conversion

```text
plain(body):                                     body: a list of goals
  flatten the commas at the top
  g = the first goal that is a control construct with a cut that reaches the clause
  if there is one:
    put '$barrier'(B) directly in front of g
    in g and all goals behind it: replace the cuts in control constructs by '$cut'(B)
  for each goal:
    a variable X                 -> call(X)
    a number                     -> refused
    ( C -> T ; Rest )            -> aux :- alone(C), !, T.       aux :- Rest ...
    ( A ; Rest )                 -> aux :- A.                    aux :- Rest ...
    \+ G                         -> aux :- argument(G), !, fail. aux.
    once(G), if G is closed      -> aux :- alone(G), !.
    call(G), if G is closed      -> G itself if it has no cut, otherwise aux :- G.
    anything else                -> stays
  the clauses of aux go through plain as well

alone(G):                                        a condition: its cuts are local
  if G has a cut:  '$newest'(B), G with its cuts replaced by '$cut'(B)
  otherwise:       G

argument(G):                                     what \+, once and call run
  if G is closed:  alone(G)
  otherwise:       call(G)

closed(G):  G is not a variable or a number, and neither is any part of G that is reached
            through , ; and ->
```

The difference between `alone` and `argument` is the rule from Section 2.5. The parts of `->` are read with the clause, so a variable among them is `call(X)` for good. The argument of `\+`, `once` and `call` is read when the goal runs. If it contains a variable in the place of a goal, the compiler does not know what will stand there, and the goal has to stay a term that `call/1` converts. The first prototype expanded such goals as well. It passed more than 2,000 random programs before one of them showed the mistake: `call((likes(Y, tea), X))` with `X = !` gave all answers instead of one.

`$barrier` stands in front of the first goal that needs it and not at the start of the clause. The function `guards` runs tests such as `N < 10` in front of a cut before it makes a choice point, and it stops at the first goal that is not such a test. The trial puts the barrier first and loses this optimization for every clause with an inner cut.

### 8.4 Why `$cut` never makes `b` larger

`$cut(B)` stores `B` into the register `b` without a test. That is correct only if `B` is still in place and no newer than the current `b`. The argument has three parts.

1. While a clause runs, choice points older than its barrier are removed only by failing back past them. Then the clause is over, and with it every value `B` that it made.
2. A cut inside the clause, or inside anything that it calls, goes to a barrier that was taken later or at the same moment. It is at the same address or higher.
3. So between `$barrier(B)` or `$newest(B)` and `$cut(B)`, the choice point at `B` stays and `b >= B`.

After the cut, `hb` is loaded from the choice point at `B`. It decides which bindings go on the trail.

## 9. Goals as terms (P3)

### 9.1 The parts

`call(G)` for an unknown `G` takes four steps: check and convert `G`, note the barrier, walk through the control constructs, and jump to the predicate. The walk is written in Prolog, in a library that is compiled with the program. The others are small Mid functions and goals in line.

```text
 call(likes(bob), X)                                                   library, call/2
   '$add'(G, likes(bob), X)      G = likes(bob, X)                     $extend
   call(G)                                                             library, call/1
     '$barrier'(B)               the cuts of G go back to here
     '$body'(H, G)               H = G, checked and converted          $body
     '$goal'(H, B)               no control construct:                 library, $goal/2
       '$run'(H)                 row of likes/2 -> slot -> jump        $row, likes/2 *
         likes(bob, X)
```

### 9.2 `call/1` and the check of the whole goal

```prolog
call(G) :- nonvar(G), !, '$barrier'(B), '$body'(H, G), '$goal'(H, B).
call(_) :- throw(error(instantiation_error, _)).
```

`'$body'(H, G)` walks through `G` once. It looks into `,`, `;` and `->` and nowhere else, because the standard says that these three are transparent. The argument of `\+` is checked when `\+` runs.

```text
$body(x, dest):                        result 1: the converted goal is in the cell at dest
  x = deref(x)                                0: there is a number in the place of a goal
  variable              -> a new structure call(x) at dest; 1
  integer               -> 0
  , ; ->                -> a new structure with the same functor at dest
                           $body(first argument, its first argument) or return 0
                           go on with the second argument (a loop, not a call)
  any other structure or atom -> x itself at dest; 1
```

In a list of goals `(a, b, c, ...)` the long side is the second argument, so the loop handles long bodies in constant stack.

If the result is 0, the goal in line makes `H = '$wrong'(G)` with the **whole** original goal, and `$goal` raises `type_error(callable, G)`. The conversion therefore happens in one place, and `$goal` can rely on its result: its first argument is never a variable and never a number. The set `BOUND` in `library.ts` tells the compiler so, and the entry of `$goal/2` leaves out the case of an unbound first argument.

New cells are taken from the global `h`, not from a value, because the function calls itself. Each time it takes some, it tests for the end of the heap.

**As built.** `BOUND` has a second member, `$or/3`. Its first argument is also a part of a converted goal.

### 9.3 `$goal`: control constructs at run time

```prolog
'$goal'(!, B)               :- !, '$cut'(B).
'$goal'((X , Y), B)         :- !, '$goal'(X, B), '$goal'(Y, B).
'$goal'((X ; Y), B)         :- !, '$or'(X, Y, B).
'$goal'((C -> T), B)        :- !, '$once'(C), '$goal'(T, B).
'$goal'('$unknown'(I), _)   :- !, throw(error(existence_error(procedure, I), _)).
'$goal'('$wrong'(G), _)     :- !, throw(error(type_error(callable, G), _)).
'$goal'(G, _)               :- '$run'(G).

'$once'(C)                  :- '$barrier'(B), '$goal'(C, B), !.
'$or'((C -> T), E, B)       :- !, '$ite'(C, T, E, B).
'$or'(X, _, B)              :- '$goal'(X, B).
'$or'(_, Y, B)              :- '$goal'(Y, B).
'$ite'(C, T, _, B)          :- '$once'(C), !, '$goal'(T, B).
'$ite'(_, _, E, B)          :- '$goal'(E, B).
```

The barrier `B` is handed down unchanged, except into a condition: `$once` takes a new one, because a cut in a condition is local to it. First-argument indexing picks the clause of `$goal` by the functor of the goal, so an ordinary goal reaches `$run` with no choice point. The last call in each clause is a tail call, and a loop that calls itself through `call/1` a million times runs in 64 KB of environments.

### 9.4 `$run`: from a goal to its predicate

A compiled call passes arguments as parameters. `$run(G)` finds them in a structure, and it knows the predicate only at run time. Each predicate that a term can name therefore gets a second entry, named with a star. It takes only the top of the heap and loads the arguments:

```text
$run(G):                                     likes/2 *  (h):
  g = deref(G)                                 g = goal
  goal = g                 (the global)        tail call likes/2(h, g[1], g[2])
  slot = load($row(g) + 0)
  tail call the table's function at slot, with h
```

All starred functions have the same parameters, so one indirect call reaches any of them.

`$row(g)` is the address of a row in the symbol table. The number of the symbol is in the cell, so this is a shift and an addition, without a search. The row of a name that is not a predicate has the slot of `$none/1 *`, whose predicate raises the existence error:

```prolog
'$none'(G) :- '$indicator'(I, G), throw(error(existence_error(procedure, I), _)).
```

So `$run` needs no test whether a predicate exists. The trial asks first, with an extra goal in front of a cut, and pays a choice point for every call.

### 9.5 The symbol table

```text
 row of symbol n, at symbols + 16 n
 +0   slot    table slot of the starred function, or of $none/1 *
 +4   name    atom cell of the name
 +8   next    address of the next row with the same name and at least one argument, or 0
 +12  cell    the symbol's own cell: an atom cell or a functor cell
```

Rows of the example. `likes/1` occurs in the query, `likes/2` is the predicate, and `likes/0` was added because the chain of a name begins in the row of the plain name.

```text
  n            address   slot               name   next                cell
 13  bob/0     65744     5  $none/1 *       211    0                   211
 40  likes/0   66176     5  $none/1 *       643    65728  (likes/1)    643
 12  likes/1   65728     5  $none/1 *       643    65984  (likes/2)    49179
 28  likes/2   65984     7  likes/2 *       643    0                   114731
```

The compiler writes the table as a data segment at the end, when all symbols are known.

**Growing.** Package P5 adds predicates such as `atom_codes/2`, which make new names at run time. The layout allows it: a new row goes behind the last one, its slot is that of `$none/1 *`, and it is linked into the chain of its name. No row moves, so no cell changes. P5 must add a count of rows in the first page, an index from the text of a name to its row, and the text itself. The host's `Symbols.read` must then get unknown numbers from memory. A predicate that is created at run time (P6) needs a different slot in its row and nothing else here.

The area has a fixed size, `symbolBytes`, because the addresses of the areas behind it are constants in the code. The compiler reports an error if the symbols do not fit. If no goal can arrive as a term, the area is left out.

**As built.** The error about too many symbols is a plain `Error` that names `symbolBytes`, because it belongs to no clause.

### 9.6 Adding arguments: `call/2` to `call/8`

```prolog
call(F, A) :- '$add'(G, F, A), call(G).          % and so on up to call/8
```

`'$add'(G, F, A, ...)` is one goal in line for all numbers of arguments. It adds all of them at once:

```text
$add(G, F, A1 .. Ak):
  f = deref(F)
  a variable or an integer    -> G = f              call/1 then finds the right error
  otherwise, cell = $extend(f, k, h)
     looks in the chain of f's name for the row with arity(f) + k arguments
     found:   copies f's arguments to h + 4, writes the functor cell at h, returns it
              the caller stores A1 .. Ak behind them
              G = STR h, or LIS h + 4 if the functor is '.'/2
     0:       G = '$unknown'(Name / (arity(f) + k))     $goal raises the existence error
```

A functor without a row is a name with that number of arguments that occurs nowhere in the program. Then no predicate can have it either, and the existence error is right. For the list functor `'.'/2` the result must be a `LIS` cell, because lists have no functor cell and would not unify with a `STR`.

The trial adds one argument at a time and fails when a functor in between has no symbol. `map(size, [7, 50], L)` has the answer `L = [small,large]` and fails there, because `size/1` occurs nowhere. Adding all at once needs no functor in between.

### 9.7 The other library predicates

```prolog
once(G) :- call(G), !.
\+ G    :- call(G), !, fail.
\+ _.

throw(E) :- nonvar(E), !, '$throw'(E).
throw(_) :- '$throw'(error(instantiation_error, _)).

X = X.      true.      fail :- fail.      var(X) :- var(X).      % and the other tests
X is E  :- X is '$eval'(E).
X < Y   :- '$eval'(X) < '$eval'(Y).                    % and the other comparisons
```

`\+/1`, `once/1` and `call/1` of a goal that is closed (Section 8.3) are expanded by `plain` and never reach the library. The clauses in the second half make goals in line callable: `G = (X > 1), G` needs a predicate `>/2`. In `X = X` the head does the work, and in `var(X) :- var(X)` the body is the goal in line.

`'$eval'(E)` is a function for arithmetic on terms, in Mid. The compiler has code for `X is Y + 1` with a number in `Y`, and none for an expression that arrives as a term, as in `G = (X is 1 + 2), G`. What has no value stops the run with a trap, exactly as in compiled arithmetic. Arithmetic errors as Prolog errors come with P4, for both.

### 9.8 The trace

The option `trace: n` makes every function note itself and the registers in the log area, for the first `n` calls. Each note is six words: function, E, CP, B, TR and H. `trace(compiled, engine)` in `trace.ts` reads them back with names. Without the option no code is generated. The table in Section 7.4 is such a trace, and it is the first tool to reach for when an answer is wrong.

**As built.** `Compiled.names` has the names of the functions and of the table's slots. `trace` and the type `Call` are exported from `index.ts`. The log area lies between the choice points and the trail and exists only with the option. The test for a full area of choice points therefore compares with `at.log`. The prototype compared with `at.trail`, so with the option choice points could have overwritten the notes.

## 10. Errors before `catch/3`

### 10.1 The design

`throw(E)` ends the run. `$throw` is a goal in line that the compiler puts at the end of a chunk:

```text
$throw(E):
  store the cell of E at the fixed word at.error
  h = the top of the heap;   b = the bottom choice point
  return 2
```

Every call in the program is a tail call, so this `return` goes to the host, from any depth. The host sees 2, reads the term from `at.error` and throws a JavaScript error:

```ts
export class Uncaught extends Error { readonly term: Term; readonly found: Term[][] }
```

`found` are the answers in front of the error, because the standard's answer to `X = 1 ; throw(a)` is "`X = 1`, then an error". Setting `b` to the bottom choice point makes a later `redo()` return 0. On all engines, a run of `p(X), ( X > 1 -> throw(X) ; true )` with two facts for `p` returns 1, 2, 0, 0, and `start()` begins again with 1.

The interface of `Engine` stays as it is. Only the meaning of the number is wider.

### 10.2 How P4 extends it

P4 adds `catch/3`. A `catch` leaves a marked choice point. `$throw` then copies the term, walks from the newest choice point to older ones, and continues at the first marked one whose catcher unifies. Only if there is none does it do what is described above. So P4 puts code in front of these three lines and changes neither them, nor the number 2, nor the host.

### 10.3 Which errors come from where

| Situation | Handled by |
|---|---|
| A goal that arrives as a term: unbound, a number inside, an unknown predicate | `call/1`, `$goal/2`, `$none/1` |
| `p :- nosuch(X).`, a call in the program to a predicate that does not exist | The linker replaces the goal by `throw(error(existence_error(procedure, nosuch/1), _))`. |
| A call to a predicate that is declared `dynamic` and has no clauses | It fails, as the standard says. |
| `p :- q, 1.` | Refused when the program is read, with its position. |
| Arithmetic without a value, or a full area | A trap: the engine throws. P4 changes the first. |

The third row is why `dynamic` has to reach the compiler. A predicate without clauses is still a predicate: its entry fails at once.

**As built.** The linker replaces an unknown call by the goal in line `'$throw'(error(...))`, not by `throw/1`. A program with an unknown call therefore needs nothing from the library.

## 11. What a program may define, and what is compiled

### 11.1 Names

| A program defines | What happens | Why |
|---|---|---|
| `,/2`, `;/2`, `->/2`, `:-/2`, `!/0` | Refused with its position | They are syntax. The compiler never looks for clauses of them. |
| A goal in line: `=/2`, `is/2`, `true/0`, `fail/0`, `var/1`, `</2` and the others | Refused | The compiler puts its own code in the place of such a goal, so the program's clauses would never run. |
| `call/1` to `call/8`, `once/1`, `\+/1`, `throw/1` | Refused | The same reason: `plain` expands some of them, and the library relies on the rest. |
| `$name/N`, as a head or as a goal | Refused | These names belong to the compiler. `'$cut'(5)` in a program would set a register to any value. |
| `append/3`, `member/2`, `findall/3`, any other name | Allowed | The library of this ticket has no such predicate. |

A name that begins with `$` is allowed as data, as in `X = '$cut'(1)`. To call that term is an existence error, because the starred functions exist only for names without `$`. Two names are special: `'$unknown'(I)` and `'$wrong'(G)` have clauses in `$goal`, so a program that calls such a term itself gets an error that names `I` or `G` instead. It is still an error.

The standard calls these refusals a `permission_error(modify, static_procedure, N/A)`. Here they are found while the program is read, so they are a `SourceError` with line and column.

Later packages add library predicates of two kinds, and the rule for them is fixed now:

- **Control and errors** (`findall/3`, `catch/3` in P4) become reserved. The compiler and the library depend on them.
- **Ordinary predicates** such as `append/3` or `length/2` stay free. A program's definition replaces the library's as a whole. This is safe because a library clause calls only reserved names, goals in line and names with `$`, so no program can change what the library does.

### 11.2 Linking

`link.ts` decides what is compiled. It starts at the query and follows calls. It is a function from clauses to clauses and knows nothing about Mid, so it can be tested alone.

```text
link(clauses, goals, { library, dynamic }):
  sources = clauses by functor: the program's, then the library's. dynamic: may be empty
  work    = [ $query ]
  named   = the names that occur in terms of compiled program clauses
  while work is not empty:
    take a predicate; for each of its clauses:
      plain(body)                              auxiliary predicates join the clause's own
      for each call g in it:
        g is $run        -> goals can be terms from now on (once):
                            add $none/1 and every predicate with a name in `named`
        g has clauses, or is dynamic -> add it to work
        otherwise        -> replace g by throw(error(existence_error(procedure, N/A), _))
                            and remember it in `unknown`
      add the names in the clause's terms to `named`; if goals can be terms, add the
      predicates with these names to work
  result: predicates with their rules, the callable ones, the unknown ones
```

The middle part needs an argument. When `$run` is reachable, a goal can come from anywhere, so it seems that every predicate has to be compiled. But the name of such a goal is an atom or a functor that the running program has. Nothing in this ticket makes a new name at run time, so the name occurs in some term of the compiled clauses. All predicates with that name are compiled, whatever their arity, because `call/N` can add arguments. When P5 adds predicates that make names from text, reaching one of them must add all predicates of the program.

**As built.** `Linked` also has `query`, the variables of the query. The names in terms of library clauses count as well, not only those of the program. That is needed for correctness only if a library clause builds a goal itself, and it makes the rule simpler to state: a name in any compiled clause. Terms are walked without recursion (`parts` in `clauses.ts`), so a long list in a clause does not overflow the host's stack.

### 11.3 What the library costs

`scripts/05-library-cost.ts` compiles, optimizes and encodes to WebAssembly. Times are medians on a shared laptop and vary by a fifth or more between runs.

| Program | Before this ticket | Linked | With `$run` reachable |
|---|---:|---:|---:|
| nrev | 3,543 B, 44 ms | 3,563 B, 38 ms | 8,869 B, 88 ms |
| tak | 1,980 B, 26 ms | 2,000 B, 21 ms | 7,280 B, 71 ms |
| deriv | 19,740 B, 268 ms | 19,778 B, 254 ms | 25,249 B, 311 ms |
| zebra | 6,280 B, 81 ms | 6,307 B, 80 ms | 12,106 B, 137 ms |
| all seven in one text, query `nrev(...)` | 39,557 B, 523 ms | 3,027 B, 37 ms | 8,334 B, 94 ms |
| the same, query `G = nrev(...), G` | refused | 9,063 B, 112 ms | |

- A program that does not use the library does not contain any of it. The 20 to 38 bytes that are left come from the larger constants and the additional global variable.
- A program that calls goals as terms grows by 5.3 to 5.8 KB and about 24 functions.
- Large programs get smaller: only what a query reaches is compiled.

An earlier version compiled every predicate as soon as `$run` was reachable. For the seven programs in one text that gave 215 functions and 59,813 bytes. With the names as the criterion and no other change it was 51 functions and 15,961 bytes. Moving the check of a goal from Prolog into a Mid function (Section 11.4) then gave the numbers of the table.

`scripts/07-seven-programs.ts` runs the app before this ticket and the prototype in turns. On the busy laptop the best times differ by up to 11 percent in both directions, and for most programs the sign changes between runs of the script. One case stands out: qsort on Wasm was slower in all three runs, by 1, 7 and 11 percent, although its code differs by 20 bytes. The laptop could therefore not answer whether the seven programs keep their speed. The timing machine did, with the finished code (below).

**As built.** The seven programs keep their code. `scripts/14-same-code.ts` compares both versions: the sections with the code have the same size in six programs, and zebra has 7 bytes more. The functions stand in another order, because the linker lists them as it reaches them. With the old order the code of nrev, tak, qsort, queens and deriv is identical byte for byte. Any difference in speed can only come from where the functions are placed. Sizes of the finished code (`scripts/13-before-and-after.ts size`):

| Program | Before | Now | With `$run` reachable |
|---|---:|---:|---:|
| nrev | 3,543 B | 3,548 B | 8,852 B |
| tak | 1,980 B | 1,985 B | 7,265 B |
| qsort | 5,550 B | 5,555 B | 10,857 B |
| queens | 5,779 B | 5,784 B | 11,075 B |
| deriv | 19,740 B | 19,745 B | 25,081 B |
| zebra | 6,280 B | 6,292 B | 12,065 B |
| primes | 4,713 B | 4,718 B | 10,016 B |
| all seven in one text, query `nrev(...)` | 39,557 B | 3,012 B | 8,317 B |
| the same, query `G = nrev(...), G` | refused | 9,039 B | |

Speed on the timing machine uu (AMD Ryzen 9 3950X, Node 24.18.0, one CPU alone, 54 seconds). Each number is the middle of three builds, in microseconds for one run of the query. The source is `sources/prolog-001-speed.md`, made with `scripts/13-before-and-after.ts`.

| Program | Wasm, before | Now | Now / before | Native, before | Now | Now / before |
|---|---:|---:|---:|---:|---:|---:|
| nrev | 1.72 | 1.72 | 0.997 | 1.61 | 1.59 | 0.988 |
| tak | 705 | 702 | 0.996 | 513 | 532 | 1.036 |
| qsort | 3.93 | 3.94 | 1.002 | 3.02 | 3.04 | 1.006 |
| queens | 474 | 473 | 1.000 | 357 | 362 | 1.012 |
| deriv | 0.780 | 0.777 | 0.996 | 0.652 | 0.655 | 1.004 |
| zebra | 620 | 625 | 1.009 | 516 | 516 | 0.999 |
| primes | 8.57 | 8.54 | 0.996 | 5.55 | 5.56 | 1.002 |

qsort on Wasm is not slower: what the laptop showed was noise. All differences are at most 1.2 percent except one. tak in machine code is 3.6 percent slower, and all three builds agree (513, 513 and 522 before, 531, 532 and 533 now). Its cause is not known.

### 11.4 What a call through a term costs

Nanoseconds for one step of a loop, with the loop itself (about 5.5 ns) included (`scripts/06-call-speed.ts`):

| Goal in the loop | Wasm | Native |
|---|---:|---:|
| `p(N)` | 10.3 | 13.3 |
| `call(p(N))`, known when compiled | 10.3 | 12.9 |
| `G = p(N), call(G)` | 45.0 | 24.3 |
| `G = p, call(G, N)` | 60.5 | 42.2 |
| `G = (p(N), p(N)), call(G)` | 78.4 | 35.6 |
| `G = (p(N) -> true ; fail), call(G)` | 91.8 | 36.9 |

The time includes building the goal on the heap. The machine was busy, and other runs were up to a quarter faster in all rows. Differences of two or three nanoseconds are noise. A prototype that checks and converts the goal in Prolog instead of a Mid function needed 120.8 ns (Wasm) and 64.6 ns (native) for the conjunction, and 159.5 and 61.8 ns for the condition. It added 12.2 KB to nrev instead of 5.3 KB.

**As built.** The finished code on the same laptop when it was less busy (`scripts/17-costs-of-a-call.ts`, `sources/09-costs-of-a-call.txt`). The loop itself takes 2.4 ns (Wasm) and 2.3 ns (native):

| Goal in the loop | Wasm | Native |
|---|---:|---:|
| `p(N)` | 4.7 | 6.2 |
| `call(p(N))`, known when compiled | 4.5 | 6.1 |
| `G = p(N), call(G)` | 20.9 | 11.5 |
| `G = p, call(G, N)` | 28.7 | 20.2 |
| `G = (p(N), p(N)), call(G)` | 38.6 | 21.1 |
| `G = (p(N) -> true ; fail), call(G)` | 44.9 | 31.4 |

## 12. The public interface (P2)

### 12.1 The three callers

The repository's rules for interfaces (`packages/toolkit/docs/api-design.md`) ask for three callers: one that does the minimum, one that extends the parts, and one that looks at a program without running it.

**Minimal.**

```ts
const program = prolog.open(text);
for (const answer of program.query('Who likes tea')) console.log(String(answer));
```

**Extended.** Every part can be replaced by a value of the caller. An engine is a function from a program to an `Engine`, a plan is one of Mid's or a derived one, and the compiler's options pass through. The steps below `open` stay public, and `query` does nothing that a caller could not do with them.

```ts
import { rv32 } from '@go-go-golems/ctk-prolog/rv32';

const program = prolog.open(text, {
  engine: rv32, plan: myPlan, compile: { heapBytes: 1 << 20 },
});

const compiled = program.compile('first(likes(bob), X)');
optimize(compiled);
const engine = engines.native(compiled.program, compiled.at.end);
for (const values of solutions(compiled, engine)) ...          // Term[] per answer
engine.close();
```

**Inspecting.** Nothing here compiles or runs.

```ts
program.predicates.get('likes/2');
// { key: 'likes/2', clauses: 3, dynamic: false, at: { line: 3, column: 3 } }
program.operators;                   // [{ priority: 700, type: 'xfx', name: 'likes' }]
prolog.library.get('call/2');        // { summary: 'Run a goal with one more argument.' }
```

### 12.2 The interface in full

```ts
// src/engines.ts
export type EngineFactory = (program: MidProgram, bytes: number) => Engine;

// src/prolog.ts

export interface OpenOptions {
  /** a name in `engines`, or a function that makes an engine. Default: 'wasm' */
  engine?: 'mid' | 'wasm' | 'native' | EngineFactory;
  /** the plan that optimizes the program, or false for none. Default: mid.standard */
  plan?: MidPlan | false;
  /** sizes of the areas and switches of the compiler */
  compile?: Omit<Options, 'dynamic' | 'library'>;
}
export interface PredicateInfo {
  readonly key: string;
  readonly clauses: number;
  readonly dynamic: boolean;
  /** the first clause, or the dynamic directive */
  readonly at: Position;
}
export interface Program {
  readonly predicates: ReadonlyMap<string, PredicateInfo>;
  /** the operators that the text has added or changed */
  readonly operators: readonly Operator[];
  readonly clauses: readonly Clause[];
  /** Compile a goal with the program. Not optimized, not run. */
  compile(goal: string): Compiled;
  /** The answers of a goal. Compiled when the first one is asked for. */
  query(goal: string): Answers;
}
export interface Answer {
  /** the values of the goal's variables, in the order of their first occurrence */
  readonly bindings: ReadonlyMap<string, Term>;
  /** `X = 1, Y = f(_A)`, or `yes` if the goal has no variables */
  toString(): string;
}
export interface Answers extends IterableIterator<Answer> {
  /** the next answer, or undefined; then the run is closed */
  first(): Answer | undefined;
  /** up to `limit` answers, default 1000; then the run is closed */
  all(limit?: number): Answer[];
  close(): void;
}
export interface LibraryInfo { readonly summary: string }
export const prolog: {
  open(text: string, options?: OpenOptions): Program;
  readonly library: ReadonlyMap<string, LibraryInfo>;
};
```

### 12.3 When things happen

| Moment | What happens | What can be thrown |
|---|---|---|
| `open(text)` | The text is read, directives are applied, `check` looks at every clause. | `SourceError` with a position in the text |
| `query(goal)`, `compile(goal)` | The goal is read with the program's operators. `compile` also compiles. | `SourceError` with a position in the goal |
| the first `next()` | The program is compiled and optimized, and the engine is made and started. | `SourceError` if a clause is outside the subset |
| every `next()` | The search goes on until there is an answer. | `Uncaught` with the term; an error of the engine if a trap stops the run |
| the end, an error, `close()`, `break` in a `for` loop | The engine is closed. Later `next()` calls return `done`. | nothing |

- **Answers are read when they are found.** An `Answer` holds terms and does not refer to the engine's memory, so it stays valid after `close()`.
- **Two queries of one program are independent.** Each has an engine and a memory of its own. A `Program` has no state that a query changes.
- **An infinite search blocks.** A run cannot be interrupted between two answers in this ticket.
- **`Uncaught` gets a readable message** here: `uncaught error: type_error(callable, (fail,1))`, written with the program's operators.

**As built.**

- The text of an answer leaves out a variable of the goal that has no value, and of several that were made equal the first name counts: `X = Y` has the answer `Y = X`. The conformance table asks for these texts. `bindings` has all variables of the goal.
- `all()` fills `Uncaught.found`. `next()` leaves it empty: its caller has these answers already, and a search without an end would keep all of them.
- An error of the engine is wrapped in an `Error` with the sentence of Section 15, and the original is its `cause`.
- `query` and `compile` pass the goal to `check` as the body of a clause, so the message for `p, 1` comes from there, with line 1, column 1.

### 12.4 Compiling a program once

Each query compiles its program again. If that becomes a cost, the program can be compiled once with every predicate callable, and a query then becomes a term that the host writes into memory and runs with `call/1`. The interface above allows this change: `query` already takes text and gives answers, and nobody can observe when the compiler runs. It is not part of this ticket, because it would give up the linking of Section 11.2 and the inline code for the query's own goals.

### 12.5 The terminal command

```text
node --conditions=ctk-source --stack-size=4000 bin/prolog.mjs FILE [GOAL]
     [--engine mid|wasm|native|rv32] [--limit N] [--plan none]
```

With a goal it prints one answer per line, then `no` if there was none, and exits with 1 for an error in the text or an uncaught error. It prints `...` when the limit has stopped it. Without a goal it reads goals from the terminal, one per line. It uses only the public interface.

## 13. Existing limits that stay

- **The trail grows with every cut that removes a choice point.** Entries that belonged to it stay. A loop of the form `loop(N) :- q(_), M is N - 1, loop(M)` with a cut in `q` leaves one word per step and fills 64 KB of trail in 16,384 steps (`scripts/17-costs-of-a-call.ts`). The app before this ticket behaves in the same way (`scripts/08-long-loops.ts`). P7 shortens the trail during a collection.
- **The heap only grows** until P7.
- **Integers have 28 bits**, and there are no floats, no strings and no big integers.
- **Arithmetic errors are traps** until P4. This includes a variable that holds an expression: `E = 1 + 2, X is E` stops the run, while `G = (X is 1 + 2), G` works. P4 can let the compiled code fall back to `$eval`.
- **A term that contains itself cannot be read back.** `X = f(X)` succeeds, because unification does not look for this case. `Symbols.read` reports `a term that contains itself cannot be printed`.
- **`$body` and `$unify` use the host's stack** for terms that are nested in first arguments, such as `(((a, b), c), d)`. Very deep nesting ends the run with an error of the engine.

**As built.** `Symbols.read` no longer calls itself. Before, it had a limit of 100,000 levels that a list with more elements would have reached, and with Node's default stack it failed between 1,000 and 3,000 elements. A list of 200,000 elements can be read back and written now. A goal or a clause in a text can still have only 16,384 cells, about 8,000 elements of a list, because the entry of a predicate tests once for the room that all its terms need.

## 14. Invariants

These statements have to hold at all times. Each is a place where a small change can break the engine without a test noticing at once.

1. **A cell is always valid when a predicate is entered.** No cell of the running program may be only in a global or in the host at that moment, because P7 will move terms there. The global `goal` holds a cell only between `$run` and the starred function behind it. That function loads the arguments and enters the predicate, and does not test the heap itself.
2. **A `$` name never reaches `$run` as a predicate.** Starred functions exist for names without `$` only. Otherwise a program could build `'$cut'(5)` and set the register `b` to garbage.
3. **The first argument of `$goal` comes from `$body`,** directly or as a part of a converted goal. It is never unbound and never a number. A new clause in the library that calls `$goal` with anything else breaks the entry of `$goal/2`, which has no code for these cases.
4. **A goal is converted once, before any part of it runs.** A variable that was unbound then is run as `call(X)`, whatever it is bound to later, so its cuts stay local.
5. **`b >= B` for every barrier that is in scope** (Section 8.4).
6. **Barriers are integers.** Whoever stores a raw address where cells are expected breaks the collector of P7.
7. **Words that were taken from the heap and never written are unreachable.** `$body` leaves two of them. No cell may point there.
8. **A clause of the library calls only reserved names, goals in line and `$` names.** Otherwise a program can change the library.
9. **Row n of the symbol table belongs to symbol n, and rows never move.** Cells contain the number.
10. **The chain of a name contains every arity above zero that has a row.** `$extend` finds nothing else.
11. **The auxiliary predicates of a clause get the variable objects of that clause as arguments.** Variables are compared by identity.
12. **After a result of 2, `b` is the bottom choice point.** So `redo()` gives 0.

## 15. Failure behaviour

| What goes wrong | Who notices | What the user gets | The engine afterwards |
|---|---|---|---|
| A mistake in the text of the program, a float, an integer above 28 bits | `open` | `SourceError`: `line 5, column 12: ...` | none was made |
| A reserved or `$` name is defined, a number is a goal | `open`, through `check` | the same | none was made |
| An unknown directive | `open` | the same | none was made |
| A mistake in the text of a goal | `query`, `compile` | `SourceError` with the position in the goal | none was made |
| An unknown function in compiled arithmetic, a clause that is too large | first `next` | `SourceError` with the position of the clause | none was made |
| More symbols than `symbolBytes` has room for | first `next` | an `Error` that names the option | none was made |
| An uncaught error of the program | `next` | `Uncaught`: the term, and the answers before it | closed |
| A full area, arithmetic without a value | `next` | the error of the engine, with a sentence that says what it can mean | closed |
| The engine is asked after its end | `next` | `done` | closed |

**As built.** `compile` checks everything that can be wrong with a clause before it makes code: its size, its numbers, its numbers of arguments and its functions in arithmetic (`prepare` in `compile.ts`, `checkArithmetic` in `clauses.ts`). There the clause and its position are at hand. The plan was to wrap the generation of code, but the code for one clause is made in five places.

## 16. Decisions and alternatives

| Decision | Alternative | Why not |
|---|---|---|
| Barriers are boxed as integers and passed as arguments. | A stack of barriers in memory | It would have to be saved in choice points and restored on failure. Arguments already are. |
| `$barrier` stands in front of the first goal that needs it. | At the start of the clause, as in the trial | `guards` stops at it, and clauses such as `size(N, S) :- N < 10, !, ...` with an inner cut later would make a choice point for nothing. |
| A Mid function checks and converts the goal. | The same in Prolog (tried) | 50 to 80 percent slower on control constructs, 6.9 KB more code. |
| | Decide on variables while the goal runs, as the implementation guide does | Wrong answers: `call((p(Y), X = !, X))` loses solutions, and `call((X = (fail,1), X))` fails instead of raising an error. |
| `$goal` is written in Prolog. | A walk in Mid that pushes continuations | It would build environments by hand. In Prolog the compiler does it, and P4 can add clauses. |
| The row of a name without a predicate leads to a handler. | A test in front of `$run`, as in the trial | A choice point and a second lookup for each call. |
| `$add` adds all arguments at once. | One at a time, as in the trial | Fails when an intermediate functor has no symbol. |
| `throw/1` returns 2 through the ordinary result. | A trap, or a new exported function | A trap cannot be told from a full area and carries no term. A new export would change every engine for something that the result can say. |
| Only what the query can reach is compiled, by name. | Everything, or the library always | 3.7 times the code for a text with many programs, or 5.3 KB in every program. |
| `\+`, `once` and `call` are expanded only if their goal is closed. | Always, as in the trial and in the first prototype | Wrong answers if a variable in the goal holds a cut or a number (Section 8.3). |
| Library names in use are reserved. | A program's own `once/1` replaces the library's | `plain` expands `once` in line, so half of the calls would ignore the definition. |
| The symbol table is an area of fixed size with one row per symbol number. | A hash table in memory | Every call would search. The number is already in the cell. |
| | Behind the heap, growing towards it | The heap's limit would change at run time, and P7 moves it as well. |
| Arguments behind the seventh go through memory. | As parameters, on every engine | RV32 has eight registers for a tail call, and `call/8` needs nine (Section 5.4). |
| `rv32` is a separate module. | An entry in `engines`, as the roadmap says | Every user of the package would load the RV32 backend, the emulator and its helper library. |
| `query` compiles the program each time. | Compile once and call the goal as a term | Section 12.4. |
| Text errors are JavaScript exceptions with a position. | Terms such as `syntax_error(...)` | There is no Prolog program that could catch them. `read/1` in P5 can turn them into terms. |

## 17. Who builds what

### 17.1 The shared start

Two agents work at the same time, each in a worktree of its own. They would both change `index.ts`, `cells.ts` and the head of `compile.ts`. So one small commit comes first that separates these files and fixes the types that both sides use. It is written and tested: `sources/03-shared-start.patch`. Both apply it before anything else, or start from the commit that has it:

```text
git apply ttmp/2026/12/23/CTK-PROLOG-001--.../sources/03-shared-start.patch
```

With it all 19 tests pass in both modes (16 before, 3 new in `test/run.test.ts`), and the compiled programs are the same. It contains:

| File | Contents | Who may change it afterwards |
|---|---|---|
| `src/cells.ts` | new: `Position`, `Clause.at`, `con`, `cmp`, `variable` | P3 |
| `src/errors.ts` | `SourceError(message, at?)`, `Uncaught(term)` with `found` | nobody without telling the other |
| `src/engines.ts` | `Engine`, `engines`, `optimize`, moved | P1 |
| `src/run.ts` | `solutions(c, e)`, `answers(c, e, limit)`, moved; they understand the result 2 | nobody without telling the other |
| `src/clauses.ts` | `check(clauses)` | P3 |
| `src/compile.ts` | the type `Compiled` | P3 |
| `src/machine.ts` | `Options.dynamic`, `Options.library`, `at.error` | P3 |
| `src/index.ts` | only exports | both: each adds lines of its own |

The signatures that both sides may rely on:

```ts
interface Position { line: number; column: number }                       // from 1
interface Clause { head: Term; body: Term[]; at?: Position }
class SourceError extends Error { readonly at?: Position }
class Uncaught extends Error { readonly term: Term; readonly found: Term[][] }

function check(clauses: readonly Clause[]): void;                    // throws SourceError
function compile(clauses: readonly Clause[], goals: Term[], options?: Options): Compiled;
interface Options { ...; dynamic?: readonly string[]; library?: readonly Clause[] }
interface Compiled {
  readonly program: MidProgram;
  readonly symbols: Symbols;
  readonly query: readonly Var[];       // without variables whose name begins with _
  readonly at: { error: number; heap: number; end: number; ... };
}                                         // P3 adds: readonly unknown: readonly string[]
function optimize(c: Compiled, plan?: MidPlan): MidProgram;
function* solutions(c: Compiled, e: Engine): Generator<Term[], void, void>;
function answers(c: Compiled, e: Engine, limit?: number): Term[][];
```

Two agreements are not visible in the types.

- **What P2 hands to `compile`.** Bodies have their commas at the top split into the array. Everything else stays a term, including `;`, `->` and variables as goals. Unknown predicates are not P2's business.
- **The library's text.** `library.ts` exports `LIBRARY`, a text that P2's reader must be able to read, with quoted `$` names and all control operators. `check` is not applied to it.

### 17.2 Part A: P1 and P2

Files: `packages/backend/src/rv32/emu.ts` and `wrapsplit.ts`; `src/engines.ts`, `src/rv32.ts`, `src/reader.ts`, `src/writer.ts`, `src/prolog.ts`; `bin/prolog.mjs`; `test/{reader,writer,prolog,conform}.test.ts`, `test/conform.ts`, `test/rv32.ts`; `bench/targets.mjs`; `package.json`; the README sections "From text" and "Engines".

- [ ] **A1. RV32 engine.** Remove the two unused names. Add `src/rv32.ts` with `rv32` and `rv32Model`, which also gives `cycles()`. Add the export `./rv32` and the script `rv32`. `test/rv32.ts` compares six programs (without `tak`) and 100 random ones with Wasm, with areas of about 1 MB, and prints the table of Section 5.4. Correct the last paragraph of the README.
- [ ] **A2. Reader.** Port `KINDS`, `tokenize`, `Operators`, `Reader`. Add positions and refuse floats and large integers. `readProgram(text)` returns `{ clauses, dynamic, operators, flags }`, `readGoal(text, source?)` a term.
- [ ] **A3. Writer.** Port `join`, `Writer`, `writeq`, `writeCanonical`, and `naming` for `_A`, `_B`.
- [ ] **A4. `prolog.open`** as in Section 12, and `bin/prolog.mjs`.
- [ ] **A5. Conformance.** `test/conform.ts` has `ask(program, goal)` for the textbook's table (Section 18.3). Tests of the round trip, and of the reader against the textbook's on the programs of the benchmark, with the same answers. `test/programs.test.ts` belongs to part B, because its test of what is refused changes there.

Until both parts meet, programs with `call/N` do not compile on this branch. Its tests use programs without it, and `X = f(Y)`-like goals for the reader rows.

### 17.3 Part B: P3

Files: `src/clauses.ts`, `src/link.ts`, `src/library.ts`, `src/goals.ts`, `src/machine.ts`, `src/compile.ts`, `src/trace.ts`; `test/{control,link,trace,programs,random}.test.ts`, `test/smaller.ts`, `test/random.ts`; `bench/fuzz.mjs`; the README section "Goals as terms".

- [ ] **B1. Linking.** `link.ts` without `$run`: reachable predicates, unknown predicates, `dynamic`. `check` refuses reserved names and numbers as goals. `compile` adds positions to errors.
- [ ] **B2. Cuts.** The new `plain`. In `compile.ts`, the goals in line `$barrier`, `$newest` and `$cut`. `analyse` keeps the word for the barrier if a `$barrier` stands behind a call. Random programs with cuts in all positions, without `call/N`.
- [ ] **B3. Errors.** `$throw` in `body`, `throw/1` in the library, `Uncaught` through all engines. `Symbols.read` reports a term that is too deep or contains itself (Section 13).
- [ ] **B4. Goals as terms.** `goals.ts` with `$body`, `$row`, `$extend`, `$indicator`, `$eval`; the area of symbols and the table; `$run`, the starred functions, `$add`; the rest of the library; `$run` in `link.ts`.
- [ ] **B5. Tools.** `trace.ts`, `test/smaller.ts` (Section 18.4), the generator of `scripts/03-random.ts` in `test/random.ts` and `bench/fuzz.mjs`.
- [ ] **B6. Measure** size, build time and speed with the scripts of this ticket, on the finished code. The speed of the seven programs needs the timing machine (`tools/bench/uu.sh`), qsort on Wasm first. (Done: Section 11.3.)

The prototype is a starting point for B2 to B4, and the design differs from it in five points: `link.ts` and `goals.ts` are files of their own; the area of symbols is left out if no goal can be a term; `check` works with positions; the unknown predicates are listed in `Compiled.unknown`; and the prototype was written before the shared start, so its patch does not apply on top of it.

**As built.** Other files came in addition: `test/errors.test.ts` (B3), `test/goals.test.ts` (B4) and `test/random-goals.test.ts` (B5). `clauses.ts` also exports `refusal(key)`, which says why a program cannot define a predicate, and `checkGoals`, which `compile` uses for the goal of a query. The diary has the results of each step.

### 17.4 Together

- [ ] **C1.** Merge. `library.ts` gets `library()`, which reads `LIBRARY` once with `reader.ts`. It becomes the default of `Options.library`, and the tests of part B stop passing it.
- [ ] **C2.** `prolog.library` from the summaries that `library.ts` exports (`SUMMARIES`, one line for each public predicate). `Program.compile` passes `dynamic`.
- [ ] **C3.** The conformance table on the whole system, with the expected rows of Section 18.3.
- [ ] **C4.** The README. The number of tests in `.gate.d/10-suites-packages.ts` (line 54: 16 today). `npm test -w apps/prolog` in both modes, then the coordinator's checkpoint.

**As built.** `library()` is in `link.ts`, not in `library.ts`: `library.ts` has only data, and `clauses.ts` reads its summaries, so an import of the reader there would go in a circle. `prolog.library` is a map from functors to `{ summary }` and lists the goals in line and the control constructs too.

## 18. Tests

### 18.1 What is compared with what

The textbook in `logic/textbook` has slow and plain engines that were compared with two real Prolog systems. The tests use them as the reference. For goals as terms and errors it has to be the complete system of Chapter 5, `new Prolog.System().ask(goal)`. The faster machine that today's tests use (`Index.load`, Chapter 9) does not check the argument of `once/1` and `\+/1` and does not see a cut that a variable brings there, so it gives wrong answers for `X = 1, once((fail, X))`. It stays the reference for programs without goals as terms. A test compares **all answers in order** and then the error, if there is one. Every test runs on `mid`, `wasm` and `native`, with and without the optimizer.

### 18.2 Test files

| File | Checks |
|---|---|
| `reader.test.ts` | Tokens with positions. Every error message with its position. The textbook's clauses for all programs of the table and the benchmark. Directives. |
| `writer.test.ts` | 2,000 random terms with random operators: reading what was written gives the same term, and the text is that of the textbook's writer. |
| `prolog.test.ts` | The callers of Section 12.1. When errors come. Closing by `close`, `break`, `first`, the end and an error, counted with an engine of the test. Two queries at the same time. Inspection does not compile. |
| `conform.test.ts` | The table of Section 18.3. |
| `link.test.ts` | Only what is reachable, by name; dynamic and unknown predicates; what a program may not define. |
| `control.test.ts` | Cuts in every position. Loops of a million steps through `call/1`, `\+` and `once/1` in small areas. Which clauses make a choice point |
| `goals.test.ts` | 75 goals that are terms, on three engines. Arithmetic without a value in such goals |
| `errors.test.ts` | `throw/1` from any depth, an engine after an error, reading back long and circular terms |
| `random.test.ts` | Random programs without goals as terms, against the machine of Chapter 9 |
| `random-goals.test.ts` | Random programs with cuts in every position, goals as terms, missing predicates and `throw/1`, against the complete system. The function that makes a failing program small |
| `trace.test.ts` | The eight calls of Section 7.4. No change of the code without the option. |
| `rv32.ts` (on request) | Six programs, 100 random ones, cycles. |

### 18.3 The conformance table

`Prolog.TABLE` has 210 goals with the outcome that the standard asks for. `ask(program, goal)` returns the outcome as a text such as `X = 1 ; no`. Many rows of the reader's groups only write a term: `writeq(- (1*2))`. Output predicates belong to P5, so `ask` handles a goal by itself, with the new writer, if it is only `writeq(T)` or `write_canonical(T)`, and with the new `Operators` if it is only `op(P, T, N)`. These rows are counted apart, because the engine did not run them.

The prototype, with the textbook's reader in the place of P2's, gives the first two columns:

| Group | On the engine | By the host | Expected at the end | The rest |
|---|---:|---:|---:|---|
| tokens | 5 | 5 | 10 of 11 | `X = 1.5e3`: no floats |
| operators | 7 | 12 | 25 of 26 | `X is 2 ^ 3 ^ 2`: no `^` (P5). Six `op/3` errors are still to do |
| minus | 8 | 5 | 13 of 14 | `compound(+1)`: P5 |
| writing | 0 | 20 | 20 of 21 | one row uses `write/1` and `nl/0`: P5 |
| control | 26 | 0 | 26 of 41 | `findall/3` 5, `catch/3` 8 (P4), `write/1` 2 (P5) |
| types, errors, arithmetic | 16 | 0 | 16 of 63 | P4 and P5 |
| quoted text, order, modules | 0 | 0 | 0 of 34 | P5; modules are not planned |
| all | 62 | 42 | 110 of 210 | |

The test names each row that is expected to fail with the package that will fix it. A row that starts to pass must be taken off the list, so the list stays true.

The comparison of the prototype with the complete system: 998 of 1,000 random programs on Wasm, 199 of 200 on x86-64 and 300 of 300 on the interpreter, with no difference. The three others were left out, because they had no end or a term that contains itself.

**As built.** Part A alone answers 90 rows, 42 of them on the engine. The group "quoted text" gives 4 rows that the table above does not have, because P2's reader carries out `set_prolog_flag(double_quotes, ...)`. Part B adds 24, so 114 of 210 pass at the end. `test/conform.test.ts` lists the other 96 rows by package: 17 for P4, 56 for P5, 14 that need floats and 9 that need modules.

### 18.4 When a random program fails

`test/smaller.ts` makes a failing program small. It knows nothing about the failure except a function that says whether a program still fails:

```text
smaller(program, fails):
  repeat until nothing can be removed any more:
    try, in this order, and keep the first change after which it still fails:
      leave out a clause
      leave out a goal, or replace a control construct by one of its parts
      replace an argument by a constant or by a new variable
```

It must reject candidates that the reference refuses or cannot finish. The trace (Section 9.8) of the small program on `mid` then shows the first call that differs from what one expects.

**What random programs do not show.** The design once expanded `call(G)`, `once(G)` and `\+ G` when the program was compiled, even if `G` contained a variable in the place of a goal (diary, Step 5). More than 2,000 random programs agreed with the reference before one did not. `scripts/16-what-a-generator-shows.ts` plants this mistake in a copy of the app and counts. With today's generator 49 of 1,986 programs show it, the first at number 31 or 84. Without the alternatives that were added after the mistake was found, none of 1,988 programs does (`sources/08-what-a-generator-shows.txt`). A new construct therefore needs its own goals in the generator, and a planted mistake shows whether they reach it.

### 18.5 While working

`npm run check -w apps/prolog` takes a few seconds. `node --conditions=ctk-source --stack-size=4000 --test test/control.test.ts` runs one file. The whole suite takes 2 to 5 minutes in both modes and runs when a step is finished. Heavy commands go through `batch`.

## 19. Reference

### 19.1 New functions of the reader and the writer

```ts
// src/reader.ts
export interface Token { kind: TokenKind; text: string; pos: number; open: boolean }
export function tokenize(text: string): Token[];
export interface Operator {
  readonly priority: number; readonly type: OperatorType; readonly name: string;
}
export type OperatorType = 'xfx' | 'xfy' | 'yfx' | 'fy' | 'fx' | 'xf' | 'yf';
export class Operators {
  add(priority: number, type: OperatorType, name: string): void;  // 0 removes it
  prefix(name: string): Fixity | undefined;
  other(name: string): Fixity | undefined;                        // infix or postfix
  changed(): Operator[];                                // against the standard ones
}
export interface Flags { double_quotes: 'chars' | 'codes' | 'atom' }   // default: chars
export interface Source {
  readonly clauses: Clause[];
  readonly dynamic: { key: string; at: Position }[];
  readonly operators: Operators;
  readonly flags: Flags;
}
export function readProgram(text: string): Source;
export function readGoal(
  text: string, source?: Pick<Source, 'operators' | 'flags'>): Term;

// src/writer.ts
export interface WriteOptions { operators?: Operators; name?: (v: Var) => string }
export function writeq(t: Term, options?: WriteOptions): string;
export function writeCanonical(t: Term, options?: WriteOptions): string;
export function naming(): (v: Var) => string;                      // _A, _B, ...
```

**As built.** These came in addition:

```ts
class Operators {
  // carries out op/3, or returns what is wrong: in words, and as the error term of the standard
  declare(args: readonly Term[]): Mistake | undefined;
}
interface Fixity extends Operator { readonly left?: number; readonly right?: number }
interface Mistake { readonly message: string; readonly error: Term }
export function conjuncts(t: Term): Term[];                        // the goals of a body
export function writeBinding(x: string, t: Term, options?: WriteOptions): string;  // X = t
```

`writeCanonical` has only the option `name`.

### 19.2 New functions of the compiler

```ts
// src/link.ts
export interface Linked {
  /** in the order in which they were reached, with bodies that plain has converted */
  readonly predicates: ReadonlyMap<string, readonly Clause[]>;
  /** the ones that a term can name; empty if no goal can be a term */
  readonly callable: ReadonlySet<string>;
  /** calls that throw an existence error, by functor */
  readonly unknown: ReadonlySet<string>;
  /** the variables of the query */
  readonly query: readonly Var[];
}
export function library(): readonly Clause[];                      // the clauses of LIBRARY, read once
export function link(clauses: readonly Clause[], goals: readonly Term[], options:
  Pick<Options, 'library' | 'dynamic'>): Linked;

// src/library.ts
export const LIBRARY: string;
export const SUMMARIES: Readonly<Record<string, string>>;
export const BOUND: ReadonlySet<string>;

// src/goals.ts: functions of the compiled program
export interface Goals {
  body: number;        // (x, dest)     -> 1, or 0 for a number in the place of a goal
  row: number;         // (goal)        -> address of its row
  extend: number;      // (goal, k, h)  -> functor cell with k more arguments, or 0
  indicator: number;   // (goal, k, h)  -> the term Name / Arity, written at h
  eval: number;        // (term)        -> its value, or a trap
}

// src/trace.ts
export interface Call {
  name: string; cp: string; e: number; b: number; tr: number; h: number;    // words from the start of an area
}
export function trace(c: Compiled, e: Engine): Call[];    // compiled with { trace: n }

// src/machine.ts, new options
interface Options { symbolBytes?: number; trace?: number; ... }     // 1 << 20 and 0
```

### 19.3 Goals in line of the library

| Goal | Result |
|---|---|
| `'$barrier'(B)`, `'$newest'(B)`, `'$cut'(B)` | Section 8.2 |
| `'$body'(H, G)` | `H` is the converted goal, or `'$wrong'(G)` |
| `'$run'(G)` | Continues with the predicate of `G`; the last goal of its clause |
| `'$add'(G, F, A, ...)` | `G` is `F` with more arguments, or `'$unknown'(Name/Arity)` |
| `'$indicator'(I, G)` | `I` is `Name/Arity` |
| `'$throw'(E)` | Ends the run with 2; the last goal of its clause |
| `'$eval'(E)` in arithmetic | The value of the term `E` |

### 19.4 Files to read

| File | Why |
|---|---|
| `apps/prolog/src/compile.ts` | Terms, entries, choice points, bodies. Read `inline`, `body`, `define` and `start` first. |
| `apps/prolog/src/machine.ts` | `areas`, `Emit`, `$deref`, `$unify`, `$undo` |
| `apps/prolog/src/clauses.ts` | `plain`, `analyse` |
| `apps/prolog/test/reference.ts`, `random.ts` | The reference, and the generator of programs |
| `logic/textbook/lib/05.js`, `05.md` | Reader, writer, `asBody`, `System`, `TABLE` |
| `packages/mid/src/control.ts`, `packages/mid/README.md` | `MidControl`; the language |
| `packages/backend/src/rv32/emu.ts` | `EmuRuntime`, `P4_LAYOUT` |
| `apps/c/src/run/rv32emu.ts`, `tools/bench/kernels.ts` | Two uses of the emulator and the cycle model to copy from |
| `apps/datalog/src/index.ts` | The interface of the sister app |
| `packages/toolkit/docs/api-design.md` | Rules for interfaces, and the checklist |

All paths are relative to the repository. The scripts and patches named in this guide are in the ticket's folders `scripts/` and `sources/`. `scripts/00-prototype.sh DIR` makes a copy of the repository with the prototype and the scripts in it, and `sources/05-outputs.txt` has what they printed.

## 20. Risks and open questions

**Risks**

- **The two parts meet late.** The reader sees the library's text only in step C1. To find problems early, part A should read `LIBRARY` from the prototype patch in a test from the beginning.
- **`compile.ts` grows.** It has about 450 lines, and part B adds to the hardest functions. `link.ts` and `goals.ts` take out what does not need its local state. If it still becomes hard to read, terms (`build`, `match`) can move out next.
- **Names decide what is linked.** Anything new that makes a name at run time must switch this off (Section 11.2). The test for it is a goal whose name is nowhere in the program.
- **`noUnusedLocals`** in the app also checks the packages it imports. A new unused name in `packages/backend` breaks the app's check, and the other way round nobody notices.

**Open questions for the review**

1. Should a cut to the bottom choice point also reset the trail? No older variable exists then, so the whole trail can go, at the cost of one comparison. It would remove the limit of Section 13 for deterministic loops at the top level before P7. The design leaves it out, because it does not help under any other choice point.
2. `query('p, 1')` throws a `SourceError`, while the standard speaks of a type error at run time. The design prefers the early message with a position. A program that runs the same goal through `call/1` gets the type error.
3. Should `prolog.library` list the goals in line as well (`is/2`, `var/1`)? The design says yes, because a user cannot see the difference.
