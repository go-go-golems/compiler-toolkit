# Prolog clauses to Mid (an experiment)

Can the shared backends run Prolog? This workspace compiles a Prolog text to one [Mid](../../packages/mid/README.md) program and runs it on Mid's interpreter, as WebAssembly, as x86-64 code and as RISC-V code on an emulator. All four give the answers of the [logic textbook](../../logic/textbook/README.md)'s own machine, in the same order.

`npm run -s example -w apps/prolog` runs `append` backwards. It prints the two functions that its two clauses become, and every way to split a list:

```text
app/3
app/3 or 2 #0
X = [], Y = [1,2]
X = [1], Y = [2]
X = [1,2], Y = []
```

It is the start of a compiler. A Prolog system also has large integers, floats, modules and files, and these are missing here.

- A number outside the subset is refused when the text is read. Integers have 28 bits, and an intermediate result may have 32.
- A mistake at run time is an error of the standard, which [`catch/3` takes](#errors).
- No function calls itself for a part of a term, so a term may be nested as deeply as the heap has room for it.
- Unification makes no test for a variable inside its own value. With terms that contain themselves a later goal need not end, as in `X = f(X), Y = f(Y), X = Y`. `unify_with_occurs_check/2` fails instead of making such a term.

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
- `prolog.library` lists what a program can call without defining it, each with a sentence: `prolog.library.get('call/2')`.
- `open(text, { write })` gets [what the program writes](#output). The default is the standard output of the process.
- `open(text, { engine, plan, compile })` replaces the parts: another engine or a function that makes one, one of Mid's plans or `false`, and the sizes of the areas. `program.compile(goal)`, `optimize`, `engines` and `solutions` are the steps of `query` one by one.

The reader follows the standard's syntax, except for what the engine has no values for: floats, strings and integers beyond 28 bits are refused. A text in double quotes is a list of characters. `op/3`, `dynamic/1`, `table/1` and `set_prolog_flag(double_quotes, chars | codes | atom)` are the directives. `write`, `writeq` and `writeCanonical` give the text of a term, `readProgram` and `readGoal` read.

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
- **One test at each predicate's entry** compares the heap's top with its limit. The collector starts there, and an interrupt can share it. A continuation that has written cells tests before it returns.
- **Tests in front of a cut** run before a choice point is made, if the head binds nothing.

[reader.ts](src/reader.ts) makes clauses from a text, [link.ts](src/link.ts) takes the predicates that the query can reach, [clauses.ts](src/clauses.ts) turns control constructs into predicates and finds the calls of a clause and the variables that outlive one, [compile.ts](src/compile.ts) emits Mid, [machine.ts](src/machine.ts) has the areas of memory and the functions `$deref` and `$undo`, [collect.ts](src/collect.ts) and [side.ts](src/side.ts) are the collector and the copies outside of the heap, [store.ts](src/store.ts) has the clauses that change, [tables.ts](src/tables.ts) the tables of answers, [capture.ts](src/capture.ts) takes the rest of a goal out of the stacks, and [wait.ts](src/wait.ts) has the variables with goals. The functions behind the built-in predicates are in [walk.ts](src/walk.ts) (unification, order, and what else walks through terms), [names.ts](src/names.ts), [terms.ts](src/terms.ts) and [arithmetic.ts](src/arithmetic.ts), and [direct.ts](src/direct.ts) says which goal calls which function.

## Goals as terms

A goal can arrive in a variable: `map(G, [X|Xs], [Y|Ys]) :- call(G, X, Y), map(G, Xs, Ys)`. `call/1` to `call/8`, `once/1`, `\+/1` and a variable in the place of a goal run it. A cut in it stays inside, an unknown predicate or a number in it is an error, and it may contain any control construct.

- **A cut is a value.** `;`, `->` and `\+` are predicates of their own, and a cut inside one has to reach the choice points of the clause around it. That clause passes the address of its choice point along, boxed as an integer. So all areas of memory together stay below 1 GB (`areas` checks it).
- **A goal is checked and converted as a whole** before any part of it runs, by the Mid function `$body` in [goals.ts](src/goals.ts). A variable in it becomes `call(X)`. The walk through its control constructs is Prolog, in [library.ts](src/library.ts).
- **A name leads to its predicate through a table.** Each name with each number of arguments has a row in memory, whose number is in the cell of the atom or functor. The row holds the table slot of a function that loads the arguments out of the term and enters the predicate. For a name without a predicate, that function raises the error, so nothing has to be asked first.
- **Only what can be called is compiled.** If a goal can be a term, those are the predicates whose names occur in some term of the program. If the program can also make names, as with `atom_codes/2`, they are all predicates, those of the library included: 140 KB of Wasm, and about a second to compile. A program without such goals contains none of this.

A call to a predicate that does not exist raises `existence_error` when it runs, and `Compiled.unknown` lists these predicates. A program cannot define control constructs or the predicates of the standard, and names that begin with `$` belong to the compiler.

When an answer is wrong, compile with `trace: 1000` and look at the first calls. Each entry has the function, its continuation, and E, B, the trail and the heap in words:

```ts
const c = prolog.open(text, { compile: { trace: 1000 } }).compile('first(p, X)'), e = engines.mid(c.program, c.at.end);
e.start();
console.table(trace(c, e));
```

## Built-in predicates

`prolog.library` has them all, with a sentence about each. Most are clauses in [library.ts](src/library.ts), and a program contains only those that it can reach.

| For | Predicates |
| --- | --- |
| control | `call/1` to `call/8`, `once/1`, `\+/1`, `catch/3`, `throw/1`, `true/0`, `fail/0`, `false/0`, `forall/2`, `between/3`, `reset/3`, `shift/1`, `call_continuation/1` |
| all answers | `findall/3`, `bagof/3`, `setof/3`, and `abolish_all_tables/0` for [tables](#tables-of-answers) |
| [goals that wait](#goals-that-wait-for-a-value) | `freeze/2`, `dif/2`, `when/2`, `frozen/2` |
| [clauses that change](#clauses-that-change) | `assertz/1`, `asserta/1`, `retract/1`, `retractall/1`, `abolish/1`, `clause/2`, `dynamic/1` |
| kinds of terms | `var/1`, `nonvar/1`, `atom/1`, `number/1`, `integer/1`, `float/1`, `atomic/1`, `compound/1`, `callable/1`, `ground/1` |
| terms | `=/2`, `\=/2`, `unify_with_occurs_check/2`, `functor/3`, `arg/3`, `=../2`, `copy_term/2`, `term_variables/2` |
| order | `==/2`, `\==/2`, `@</2`, `@>/2`, `@=</2`, `@>=/2`, `compare/3`, `sort/2`, `msort/2`, `keysort/2` |
| text | `atom_length/2`, `atom_chars/2`, `atom_codes/2`, `char_code/2`, `number_chars/2`, `number_codes/2`, `atom_concat/3`, `sub_atom/5` |
| arithmetic | `is/2`, `=:=/2`, `=\=/2`, `</2`, `>/2`, `=</2`, `>=/2`, with `+ - * // div rem mod abs sign min max ^ ** >> << /\ \/ xor \` |
| output | `write/1`, `print/1`, `writeq/1`, `write_canonical/1`, `nl/0`, `put_char/1` |
| lists | `append/3`, `member/2`, `memberchk/2`, `length/2`, `reverse/2`, `nth0/3`, `nth1/3`, `last/2`, `select/3`, `delete/3`, `include/3`, `exclude/3`, `foldl/4`, `maplist/2` to `maplist/5`, `sum_list/2`, `max_list/2`, `min_list/2` |

**A program can define itself what is not in the standard.** These are all predicates on lists, `between/3`, `forall/2`, `msort/2`, `print/1`, `freeze/2`, `dif/2`, `when/2`, `frozen/2`, `reset/3`, `shift/1`, `call_continuation/1` and `abolish_all_tables/0`. The program's definition then takes the place of the one here, without a message, and the other predicates of the library keep working. All others are refused with "is built in and cannot be defined again".

- **Names that a program makes** get a row in the symbol table while it runs, and their characters stand in an area of their own (`symbolBytes`, `textBytes`). A name has one row, so two atoms are the same exactly if their cells are. Rows are never given back.
- **The order of variables is their age**, which the collector keeps.
- **`bagof/3` and `setof/3`** give the lists in the order of the values of the free variables.
- `/`, floats, `read/1`, `current_op/3` and `op/3` as a goal are missing. `set_prolog_flag/2` as a goal checks its arguments and changes nothing, because the program has been read by then.

### Output

```ts
let text = '';
prolog.open("hello(X) :- write('Hello '), writeq(X), nl.", { write: piece => { text += piece; } }).query("hello('World')").first();     // Hello 'World'
```

The run pauses for each goal that writes. `start`, `redo` or `resume` of the engine then returns 3, the term is in memory, the host makes its text, and `resume` goes on behind the goal. So text, answers and errors come in their order, nothing is buffered, and it works the same way on every engine. `solutions(compiled, engine, tell)` is the level below: `tell` gets the name of the predicate and the term, and ends the run if it returns `false`.

## Errors

`catch/3`, `throw/1` and `findall/3` follow the standard, and so do the errors of the system:

| Goal | Error |
| --- | --- |
| `X is Y + 1`, `call(G)`, `throw(E)` | `instantiation_error` |
| `X is foo + 1` | `type_error(evaluable, foo/0)` |
| `atom_length(1, N)` | `type_error(atom, 1)` |
| `functor(T, f, -1)` | `domain_error(not_less_than_zero, -1)` |
| `X is 1 // 0` | `evaluation_error(zero_divisor)` |
| `X is 99999 * 99999` | `evaluation_error(int_overflow)` |
| `call((true, 1))` | `type_error(callable, (true, 1))` |
| `nosuch(1)` | `existence_error(procedure, nosuch/1)` |
| an area of memory is full | `resource_error(memory)` |

Each of them is the first argument of `error/2`, whose second one is a variable. If no `catch/3` takes a term that is thrown, `answers` and `solutions` throw `Uncaught` with it.

- **What has to stay while the program goes back is copied out of the heap**, into the side area ([side.ts](src/side.ts)). The way back to the heap is one addition for each address in the copy.
- **An error keeps the answers of the `findall/3` around its `catch/3`**, and removes those of each one inside. The `catch/3` notes in which `findall/3` it runs.
- **The machine finds the `catch/3` that is still running along the chain of continuations.** There is no list of catchers, so a goal that has been left needs no clean-up.
- **Arithmetic is compiled to the fast case.** When an operand is no integer, or a result has no room, the expression is computed again as a term by `$eval` in [goals.ts](src/goals.ts), which knows all errors and their order.

## Clauses that change

`assertz/1`, `asserta/1`, `retract/1`, `retractall/1`, `abolish/1`, `clause/2` and `dynamic/1` follow the standard. **Each run has a database of its own.** It begins with the clauses of the text, and what it changes is gone when the query is closed. In other systems `assertz/1` changes the program for all later queries, here it does not: two queries of one program never see each other's changes, a query that is asked again gives the same answers, and in the terminal each line begins with the clauses of the file. The next answer of the same query does see the changes, because going back does not undo them.

```prolog
:- dynamic(count/1).
count(0).
next(N) :- retract(count(M)), !, N is M + 1, assertz(count(N)).
```

- **A call sees the clauses that were there when it began.** `p(X), assertz(p(9))` ends, and a clause that is removed while a call reads its predicate is still tried by that call.
- **A clause is a copy in the store**, an area outside of the heap ([store.ts](src/store.ts)). The collector never looks at it. Nothing is compiled for a predicate that can change: a call of it unifies the copies of its clauses one by one and runs their bodies as goals.
- **The memory of a removed clause is used again** when no call can read it any more. A second stack has the calls that can come back for more clauses, and a removed clause waits for the oldest of them that can still see it. The next call of a predicate that can change, or the next `retract/1`, finds out that such a call is over. So `next/1` in a loop of a million steps has one clause in the store at any time.
- **The kind of the first argument** is noted with each clause. Clauses that it rules out are passed over, so a call whose other clauses cannot match leaves no choice point.
- `dynamic/1` makes a predicate that can change, in the text or as a goal, and so do `assertz/1`, `asserta/1` and `retractall/1` for a predicate that does not exist. Any other predicate is fixed, also `append/3` and the others that a program can define itself: `assertz/1` and `retract/1` throw `permission_error(modify, static_procedure, Name/Arity)`, and `clause/2` throws `permission_error(access, private_procedure, Name/Arity)`.
- The option `storeBytes` (64 MB) is the size of the store. A full store is a `resource_error(memory)` that a program can catch, and nothing is half added.
- A program that calls none of these predicates has no store and no code for it. One that makes names and also runs terms as goals can put together the name of `assertz/1`, so it has both.

A step of `next/1` takes 0.16 µs as machine code and 0.19 as Wasm on the timing machine, the last of a million like the first. Stored clauses are slower than compiled ones: reversing 30 elements takes 30 µs instead of 1.9.

## Tables of answers

```prolog
:- table path/2.
path(X, Y) :- path(X, Z), edge(Z, Y).
path(X, Y) :- edge(X, Y).
```

Without the first line `path(a, Q)` never ends, because it asks itself the same question. With it each question is evaluated once, and its answers are the rows of a table: each one is there once, however many ways lead to it. The order of the clauses and goals does not matter for the end, and a second call with the same question reads the table.

- **Two goals ask the same question** if they are equal but for the names of their variables. A row can be any term, also one with variables.
- **A goal that asks for a table that is not complete waits.** What is left to do behind it is copied out of the stacks, and runs again for each row. Tables that need each other are completed together, by the oldest one of them.
- **A caller gets answers only when the table is complete.** So `path(a, Q), !` finds all of them first.
- **`\+`, `->`, `once/1`, a cut behind the call and `findall/3` need a complete table.** If the table is still waiting for the goal that asks, as in `win(X) :- move(X, Y), \+ win(Y)` with moves in a circle, the error is `incomplete_table(win(a), win(b))`: the first question is not complete, and the second one asks for it. The logic textbook's machine has the same limit. A `catch(Goal, _, Recovery)` takes this error like any other, and then what it answers depends on which tables are complete already. Name the errors that you expect instead of `_`.
- **A row holds without conditions.** `freeze/2`, `dif/2` and `when/2` can be used in tabled predicates and around them. If one of their goals still waits for a variable of an answer, the answer holds only under a condition, and a row has no place for it. The error is `conditional_answer(p(X), dif(X, 1))`, with the question and the goals. `p(X, Y) :- dif(X, Y), q(X, Z), r(Z, Y)` has no such answer if q/2 and r/2 give X and Y values.
- **An error gives up the tables that were not complete**, and the memory of them. After `catch/3` the same question is evaluated again.
- **Each run has tables of its own**, in the store (`storeBytes`). They stay until its end or until `abolish_all_tables/0`. They do not follow clauses that change: call it after an `assertz/1` that matters. A table that a call still reads when it is forgotten keeps its memory until the next `abolish_all_tables/0`. A predicate cannot be both `dynamic` and `table`.
- It ends if there are finitely many different questions and answers. `n(X) :- n(Y), X is Y + 1` still runs until the store is full.
- `:- table path(_, _)` says the same as `path/2`. Modes such as `min` are refused. For best values and for data that changes see [apps/datalog](../datalog/README.md).

`:- table edge/2` for a predicate with many facts is also an index: a call with a new first argument tries the facts one after the other, and each later one finds its table by a hash.

The mechanism behind it can be used by programs. `reset(Goal, Ball, Rest)` runs a goal. If it calls `shift(Term)`, the run goes on behind the `reset/3`, and Rest is a term that stands for everything that was left of Goal. `call(Rest)` does it, as often as you like:

```prolog
price(Y) :- shift(number(X)), Y is X * 3.
bill(T) :- price(Y), T is Y + 1.
?- reset(bill(T), number(N), Rest), ( N = 2 ; N = 5 ), call(Rest).      % T = 7, then T = 16
```

A cut that is still to come in Rest removes only choices that Rest itself has left open. A `shift/1` inside of `findall/3` or of the evaluation of a table is a `permission_error`.

## Goals that wait for a value

`freeze(X, G)` runs `G` when `X` gets a value, `dif(X, Y)` fails as soon as the two terms are equal, and `when(C, G)` waits for a condition made of `nonvar(X)`, `ground(T)`, `?=(X, Y)`, `,` and `;`. `frozen(T, G)` gives the goals that wait for variables of `T`.

```prolog
step(N, X) :- X is N + 1, !.
step(N, N).
?- freeze(X, X =\= 5), step(4, X).        % X = 4
```

- **A woken goal runs in front of the next goal, and so in front of the next cut.** In the example the first clause gives X the value 5, the goal fails, and the second clause is tried. This holds behind each head and each `=/2`, `is/2` or other goal that gives a value. In `( X = 1 -> A ; B )` the woken goals belong to the condition.
- **The goals of one variable run in the order in which they were added**, and those of several variables in the order in which the variables got their values. If two variables with goals become equal, the goals of the younger one run, and what still has to wait is added to the older one.
- **What still waits belongs to the answer**, which holds only if these goals do. `dif(X, 1), X = f(Y)` has nothing left, `X = f(Y), dif(X, f(1))` has the answer `X = f(Y), dif(f(Y),f(1))`. They are in `answer.goals`. `waiting(compiled, engine)` gives them to a caller of `solutions` or `answers`.
- **A copy has plain variables**: the results of `findall/3` and `copy_term/2`, a term that is thrown, a clause that is stored, the question of a table. So a goal that waits for `Q` in `freeze(Q, Q \== b), path(a, Q)` runs for each row that the caller takes, and the table has all rows. What a goal still has to do while it waits for a table keeps its goals.
- **`retract/1` removes a clause when its match has succeeded together with all goals that it wakes.** `dif(X, 1), retract(p(X))` leaves `p(1)` where it is.
- **Only a program that names one of these predicates pays for them.** All others have the same code as without this part of the compiler. So a name that a program makes while it runs, as with `atom_codes/2`, does not find `freeze/2`, `dif/2`, `when/2` and `frozen/2` if no term of the program has it: calling it is an `existence_error`.
- `dif/2` compares its terms from the beginning each time that one of the two variables it waits for gets a value. For two lists of N variables that become equal one pair after the other, the work grows with N².
- Attributes that a program can define itself (`put_attr/3`) and finite domains are missing.

[wait.ts](src/wait.ts) has the variables with goals and explains their form in memory. When a clause gives such a variable a value, it stops in front of its next goal like at a call: what it still needs goes into an environment, the goals run, and a function of its own goes on with the rest.

## Memory

[collect.ts](src/collect.ts) collects the heap when it is full. It marks the cells that the run can still read, and slides them together. The cells keep their order, because an address says how old a variable is, and where the heap ended when a choice point was made.

- The registers of a call, the query's variables, the environments and the choice points are the roots. For each table slot the program has a list of the words that the code behind it still reads. A variable that no goal needs any more keeps nothing.
- A variable that got its value after a choice point, and that only this value would keep, loses it, and its entry on the trail goes. So a loop with a cut in every step has a short trail.
- `prolog.open(text, { compile: options })` sets the sizes: `heapBytes` (64 MB), `envBytes`, `choiceBytes`, `sideBytes`, `storeBytes`, `symbolBytes` and `textBytes`. `first` is how many cells a program may write before its first collection. `collect: false` leaves the collector out, which saves 3 KB of Wasm.
- `collect: 'stress'` is for tests: it collects at every call, and overwrites everything that is given up. A mistake shows at once then. With `watch: true` the import `prolog.watch` is called around each collection, and [collector.ts](test/collector.ts) compares what is left with a simple walk in JavaScript.

## Evidence

`npm test -w apps/prolog` compares all answers with the book's machine for seven classic programs and 90 random ones. Another 30 random programs have goals that are terms, cuts in them, built-in predicates, output, missing predicates, arithmetic with errors, `catch/3`, `throw/1` and `findall/3`, and are compared with the book's complete system. In 30 more, a collection runs at every call or after a few cells, and each one is compared with the simple walk of [collector.ts](test/collector.ts). 140 programs that add, remove and read their own clauses are compared with the machine of the book's Chapter 9, and after each answer [store.ts](test/store.ts) checks the memory of the store. Of the 210 questions in the book's conformance table 187 have the right outcome. 40 random programs have `freeze/2` and `dif/2` in front of heads, unifications and cuts, and are compared with the machine of Chapter 11, with the goals that are left over ([waiting.ts](test/waiting.ts)). Tables are compared with `apps/datalog` on random graphs and with the machine of Chapter 16 on random programs, and [tables.ts](test/tables.ts) checks each word of all tables after each answer. [conform.test.ts](test/conform.test.ts) lists the others by what they need: floats (14) and modules (9). [builtins.test.ts](test/builtins.test.ts) has more than 300 goals for the built-in predicates, also on terms that are nested a million deep and with tables that are full. `npm run -s fuzz -w apps/prolog -- wasm 7 2000` compares as many random programs as one likes, and makes a program that fails small before it prints it.

The tests run twice, with the checks of the toolkit off and on, and each question has one engine in each run. Those about clauses that change run on Wasm and natively in the first one. Compiling a program takes much longer than running it, so the tests put many questions into one compiled program ([together.ts](test/together.ts)): `ask(program, goals)` gives the outcomes of all goals, and `questions(program)` joins those of several tests. Each question is still a run of its own, from an empty heap.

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

The table is older than the collector and the errors of arithmetic. On the reserved CPU of another x86-64 machine these added up to 8% to the time of the native code, and up to 8% as Wasm, except for queens (14%) and nrev (21%): V8 inlines a function only up to 500 bytes, and `app/3` has 513 now.

All paths in random graphs, in milliseconds as Wasm on the reserved CPU of that other machine. [apps/datalog](../datalog/README.md) computes the relation at once, for the same rules and edges. The two columns of Prolog ask one question for all pairs, or one for each node:

| Recursive rule | Nodes | Paths | apps/datalog | `path(_, _)` | `node(X), path(X, _)` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `path(X, Y), edge(Y, Z)` | 400 | 105,376 | 20.6 | 31.2 | 26.3 |
| `path(X, Y), edge(Y, Z)` | 1,000 | 671,577 | 62.9 | 485 | 360 |
| `edge(X, Y), path(Y, Z)` | 1,000 | 671,577 | 53.4 | 215 | 92.8 |
| `path(X, Y), path(Y, Z)` | 200 | 23,417 | 23.8 | 233 | 130 |

With `:- table edge/2` the 360 in the second row become 149: the switch on A1 compares one constant after the other, and there are 1,000 of them. The seven programs above, which have no tables, took between 3% less and 3% more time than before there were tables.

`speed` also turns the design decisions off one at a time. The switch on A1 makes the derivatives five times, nrev three times and qsort one and a half times faster. Tests in front of a cut take a quarter off tak's time. Whether the heap's top travels as an argument or lives in a global makes no difference that this machine can show.

`npm run -s targets -w apps/prolog` prints sizes and build times: less than a second for each program and target, 7 to 26 KB of Wasm and 15 to 62 KB of RISC-V code. The collector is 3 KB of the Wasm. AArch64 assembly is generated by the same command. The tests run it on an AArch64 machine, where the native engine is AArch64 code.

## Engines

An engine is a function from a compiled program to an object with `start()`, `redo()` and the program's memory. `answers` and `solutions` work with every one of them.

| Engine | Runs the program as | Good for |
| --- | --- | --- |
| `engines.mid` | Mid, in its interpreter | finding out whether a backend or the program is wrong |
| `engines.wasm` | WebAssembly in Node | most uses: it starts fast and needs no tools |
| `engines.native` | machine code in a shared library, which needs a C compiler | speed |
| `rv32` from `@go-go-golems/ctk-prolog/rv32` | RISC-V code on an emulator | testing the code for the ESP32-P4 |

`rv32` is a module of its own, so that nobody loads the backend and the emulator without asking for them. `rv32Model` from the same module runs the code on a model of the ESP32-P4's processor and also has `cycles()`. The model has 48 MB for the areas of a program, so the options have to make them smaller than they are by default.

`npm run -s rv32 -w apps/prolog` compares the emulator with Wasm on six of the seven programs, and with the book on 150 random ones. It takes about two minutes and is not a part of `npm test`. It also prints the cycles of one run with full caches:

| Program | Cycles | Code |
| --- | ---: | ---: |
| nrev, 30 elements | 32,395 | 15,156 B |
| qsort, 50 elements | 71,547 | 23,608 B |
| four derivatives | 17,808 | 62,124 B |
| primes to 98 | 133,107 | 21,912 B |
