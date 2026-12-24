---
Title: 'Prolog garbage collection and catchable errors: design and implementation guide'
Ticket: CTK-PROLOG-002
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/compile.ts
      Note: The compiler; entry, body and inline change
    - Path: repo://apps/prolog/src/goals.ts
      Note: Goals as terms; $eval gets errors
    - Path: repo://apps/prolog/src/library.ts
      Note: catch/3 and findall/3 as clauses
    - Path: repo://apps/prolog/src/machine.ts
      Note: Areas, registers and options
    - Path: repo://logic/textbook/lib/05.js
      Note: The reference system, with three mistakes
    - Path: repo://ttmp/2026/12/24/CTK-PROLOG-002--prolog-garbage-collection-and-errors-that-a-program-can-catch/sources/01-prototype.patch
      Note: Prototype of the whole design
ExternalSources: []
Summary: The design of packages P7 (mark and slide collection with exact tables of live words) and P4 (catch/3, findall/3, errors of arithmetic as terms), with memory layouts, pseudocode, invariants, measurements on all engines, and a defect of main that it found.
LastUpdated: 2026-12-24T05:00:00-05:00
WhatFor: To understand the memory of apps/prolog and to build this ticket.
WhenToUse: Before changing apps/prolog in this ticket, and before P5, P6 and P9.
---

# Garbage collection, and errors that a program can catch

Analysis, design and implementation guide for ticket CTK-PROLOG-002 (packages P7 and P4 of the roadmap CTK-LOGIC-002).

This guide is written for somebody who knows TypeScript and has seen neither Prolog nor this repository. It stands alone: Sections 2 and 3 repeat what is needed from the guide of CTK-PROLOG-001. Sections 4 to 8 design the collector (P7). Sections 9 to 12 design `throw/1`, `catch/3`, `findall/3` and errors of arithmetic (P4). Sections 13 to 15 say what differs between the engines and what everything costs. Sections 16 to 22 are for the person who builds it: invariants, failures, decisions, interfaces, steps and tests.

The design was tried on a **prototype** first, the patch `sources/01-prototype.patch`. After the code was finished, the addresses and cells of the example and most tables were produced again with it, by the script that is named beside each of them. Four things are still **the prototype's**: the times for the option `first` (Section 4.3), the milliseconds in Section 8.2, the patch in Section 15.2, and the first table of Section 21.3. Section 20.1 lists what the finished code does differently.

## 1. The task

### 1.1 What the system is

`apps/prolog` is a compiler. It takes a Prolog program and a query as text and produces one program in **Mid**, the intermediate language that all compilers of this repository share. The backends of Mid turn it into WebAssembly, into machine code for x86-64 or AArch64, or into RISC-V code (RV32). An interpreter runs Mid directly.

```ts
import { prolog } from '@go-go-golems/ctk-prolog';
const program = prolog.open('bob likes milk.', …);
for (const answer of program.query('Who likes milk')) console.log(String(answer));
// Who = bob
```

A compiled program keeps its terms in one block of memory, the heap. Today three things are missing:

1. **Memory is given back only when the program goes back to an earlier choice.** A program that runs forward for a long time fills the heap, although it needs almost none of its terms any more. Then the engine stops with `unreachable`.
2. **An error ends the run.** `throw/1` exists, `catch/3` does not. Wrong arithmetic such as `X is a + 1` stops the engine without saying why.
3. **There is no way to collect all answers of a goal in a list**, which `findall/3` does.

### 1.2 What a user sees at the end

```prolog
% the program also defines member/2, use/1 and grow/1
count(0) :- !.
count(N) :- findall(X, member(X, [a, b]), Xs), use(Xs), M is N - 1, count(M).

?- count(1000000).                                      % runs in a heap of 1 MB
?- catch(X is a + 1, error(E, _), true).                % E = type_error(evaluable, a / 0)
?- catch(grow([]), error(resource_error(R), _), true).  % R = memory: the run goes on
?- findall(X-Y, (member(X, [1, 2]), Y is X * X), L).    % L = [1-1, 2-4]
```

### 1.3 Names of other work

| Name | What it is |
|---|---|
| P1 to P10 | Work packages of the roadmap CTK-LOGIC-002. P1, P2, P3 (RV32, reader, goals as terms) are done. P5 (more predicates), P6 (clauses that change), P9 (tables) and P10 come later and build on this ticket. |
| The trial | The author of the roadmap's guide built P7 and P4 once. It is a set of patches, `logic-trials` in a checkout of its own. Section 17.3 lists its defects. |
| The textbook | `logic/textbook/lib/05.js` is a small, slow, complete Prolog. It is the **reference**: compiled programs must give the same answers and errors in the same order. |

## 2. Prolog, as far as it is needed here

### 2.1 Terms, clauses, backtracking

A **term** is an atom (`tea`), an integer, a variable (`X`, begins with a capital letter), or a structure: a name with arguments, `p(1, X)`. The list `[a, b]` is short for `'.'(a, '.'(b, []))`; it has cells of its own kind here. The name with the number of arguments is the **functor**, written `p/2`.

A program is a list of **clauses** `Head :- Goal, Goal.` All clauses for one functor are a **predicate**. A call makes the arguments equal to those of a clause's head by giving values to variables (**unification**), and then runs the goals of the body from left to right.

If a goal fails, the run goes back to the last call that has another clause left, a **choice point**. All variables that got a value since then lose it. This is **backtracking**. The cut `!` removes the choice points that were made since the clause's predicate was called.

`_` in a clause is a variable that occurs once, so its value is never read.

### 2.2 `throw/1` and `catch/3`

`catch(Goal, Catcher, Recovery)` runs `Goal`. Every answer of `Goal` is an answer of `catch/3`. If something inside throws a term, by `throw(Term)` or by an error of the system, then

1. the term is copied, because its variables are about to lose their values;
2. the run goes back to the state at the start of the innermost `catch/3` **whose goal is still running**;
3. the copy is unified with `Catcher`. If they are equal, `Recovery` runs. If not, the copy is thrown again from there, to the next `catch/3` outside.

"Still running" matters. In `catch(member(X, [1, 2]), _, true), throw(late)` the first goal has ended with `X = 1` when `throw(late)` runs. That `catch/3` does not catch `late`, although its goal could give another answer.

### 2.3 `findall/3`

`findall(Template, Goal, List)` runs `Goal` to its end, keeps a copy of `Template` for each answer, and unifies `List` with the list of the copies. The variables of `Goal` have no values afterwards. A copy has new variables, so it shares nothing with the original.

### 2.4 Errors as terms

The ISO standard gives errors of the system the form `error(Formal, Context)`. `Formal` is prescribed, `Context` is left to the system. Here it is always a new variable.

| Situation | `Formal` | Example |
|---|---|---|
| A variable without a value where one is needed | `instantiation_error` | `X is Y + 1`, `call(G)`, `throw(E)` |
| Something that is no function, in arithmetic | `type_error(evaluable, Name / Arity)` | `X is foo + 1`: `foo / 0` |
| Something that is no goal | `type_error(callable, Goal)` | `call((true, 1))`: the whole goal |
| Something that is no list | `type_error(list, Term)` | `findall(X, p(X), [a \| b])` |
| Division or remainder by 0 | `evaluation_error(zero_divisor)` | `X is 1 // 0` |
| A result that has no room | `evaluation_error(int_overflow)` | `X is 99999 * 99999` |
| A predicate that does not exist | `existence_error(procedure, Name / Arity)` | `nosuch(1)`: `nosuch / 1` |
| Memory is full | `resource_error(memory)` | Section 8 |

An integer has 28 bits, so results from −134,217,728 to 134,217,727 have room. Within an expression, an intermediate result may have 32 bits.

## 3. The machine in memory

### 3.1 Tail transfers

The compiler makes three kinds of functions in Mid:

- **a predicate** `p/n`: `(h, A1, …, An) -> i32`. Its entry chooses clauses by the first argument.
- **a continuation** `p/n c.k`: `(h) -> i32`. The rest of clause `c` behind its `k`-th call.
- **a retry** `p/n or c, d`: `() -> i32`. The clauses that are left for one choice point.

`h` is the top of the heap. (With the option `heapTop: 'global'` it is a global instead. All code here works with both.) Every call, every return and every failure is a **tail transfer**: a jump to another function that leaves nothing on the host's stack. So everything that is needed later stands in linear memory, where a collector can find it. This is the property that makes the collector of this ticket possible without help from the backends.

A clause body is cut into **chunks**. A chunk is a series of goals that ends with a call. `=`, `is`, `<`, `!` and the like are **in-line goals**: they are compiled in place and are no calls.

```text
pick(Y, K, Z) :- K = tried(Y), Z = r(V), step,    end(Y, V).
                 └────────── chunk 0 ───────┘     └ chunk 1 ┘
                 function pick/3 (its entry)      function pick/3 1.1
```

A result of 1 means an answer, 0 no more answers, 2 an error that nobody caught.

### 3.2 Cells

A word of 32 bits is a **cell**. Its low bits say what it is.

| Cell | Low bits | Meaning |
|---|---|---|
| REF | `00` | The address of another cell. **A variable without a value is a cell that holds its own address.** |
| STR | `01` | The address of a structure: a functor cell, then its arguments, one word each |
| LIS | `10` | The address of a list cell: two words, first element and rest |
| atom | `0011` | Its number in the symbol table |
| integer | `0111` | 28 bits |
| functor | `1011` | Number of the name, and the number of arguments in bits 4 to 11 |

The last three have the low bits `11` in common (`IMM` in the code): they hold no address. Below, the functor cell and its arguments, or the two words of a list cell, are called a **block**.

### 3.3 Areas and registers

```text
 0        first page: single words, and the arguments of a call that is interrupted
 symbols  names of atoms and functors
 heap     terms. Grows up; the top is h
 env      environments, one behind the other
 choice   choice points, one behind the other
 log      only with the option trace
 sides    NEW: terms that stay when the program goes back (Section 9)
 bits     NEW: one bit for each word of the heap and of the environments
 counts   NEW: one word for each 32 bits of the heap
 trail    MOVED: the variables that got a value. The marking stack stands above its top
 info     NEW: what each function that waits in memory still reads (Section 6)
```

The machine's registers are Mid globals:

| Global | Meaning |
|---|---|
| `h` | Top of the heap, when it is not passed as an argument |
| `hb` | The heap top when the newest choice point was made |
| `tr` | Top of the trail |
| `e` | The newest environment |
| `b` | The newest choice point |
| `cp` | The function that goes on after the next return, as a slot of the function table |
| `goal` | The goal that a call through a term is about to enter |
| `max` | NEW: the heap top at which the next call collects |

An **environment** holds the variables of a clause that are needed behind a call. A **choice point** holds everything that a failure must restore.

```text
 environment at E                         choice point at B, for a call with n arguments
   E - 4(k+1)  the k-th variable            B - 4k   the k-th argument (k = 1 … n)
   E           E of the clause outside      B        slot of the retry
   E + 4       CP of this clause            B + 4    E        B + 8    CP
                                            B + 12   TR       B + 16   H
                                            B + 20   first free word of the environments
```

A clause gives its environment up before its last call. The words stay in use if a choice point protects them.

The **trail** is needed because a variable can be older than the newest choice point. When a variable at address `r` gets a value and `r < hb`, its address is noted on the trail. Going back pops the entries down to the choice point's `TR`, makes each of these cells a variable again, and sets the heap top to the choice point's `H`. A variable with `r >= hb` needs no entry, because its cell disappears with the heap above `H`. **So the order of addresses carries meaning**, and the collector must not change it.

When two variables without values become equal, the younger one (the higher address) refers to the older one. An older cell must never refer to a cell that can disappear before it.

### 3.4 The example

This program is followed through the first half of the guide.

```prolog
go(Z) :- swap(p(1, 2), X), swap(X, Y), pick(Y, _, Z).
swap(p(A, B), p(B, A)).
pick(Y, K, Z) :- K = tried(Y), Z = r(V), step, end(Y, V).
pick(_, K, Z) :- K = none, Z = K.
step.
end(Y, Y).

?- go(Z).        % Z = r(p(1, 2)) ; Z = none
```

It is run with areas of a few pages. The heap begins at 65536, the environments at 262144, the choice points at 393216, the trail at 720896. "heap 12" means the word at 65536 + 4 · 12. This is the memory when `step` is called in the first clause of `pick`, before any collection (`scripts/08-example.ts`, output `sources/04-example.txt`):

```text
 heap            holds                      | environments
   0      65597  STR heap 15   Z            |  0, 1  the outermost one, never read
   1         43  p/2                        |  2      65600  REF heap 16   V of pick
   2         23  1                          |  3      65568  REF heap 8    Y of pick
   3         39  2                          |  4  E: 262144  the outermost environment
   4      65557  STR heap 5    X            |  5     slot 11 $answer
   5         43  p/2                        |
   6         39  2                          | choice points
   7         23  1                          |  0 … 5   the outermost one
   8      65573  STR heap 9    Y            |  6      65536  REF heap 0    Z
   9         43  p/2                        |  7      65584  REF heap 12   K
  10         23  1                          |  8      65568  REF heap 8    Y
  11         39  2                          |  9  B: slot 6  pick/3 or 2
  12      65589  STR heap 13   K            | 10     E    environment 0
  13       4123  tried/1                    | 11     CP   slot 11, $answer
  14      65568  REF heap 8                 | 12     TR   trail 0
  15       8219  r/1                        | 13     H    heap 13
  16      65600  REF heap 16   V            | 14     free environments from word 2 on
                                            |
 h = heap 17   hb = heap 13                 | trail
 cp = slot 2, pick/3 1.1                    |  0     REF heap 12   K
 e = environment 4   b = choice 9           |  1     REF heap 0    Z
```

What can the run still read?

- The first clause goes on with `end(Y, V)`. It reads `Y` and `V`.
- The second clause may run later. It reads `K` and `Z`, as they were before the first clause. It does not read `Y`, which is `_` there.
- The host reads `Z` when there is an answer.

Cells 1 to 7 are garbage: the first pair and the first result of `swap`. Cells 13 and 14, `tried(Y)`, are garbage too, although `K` leads to them and the second clause reads `K`. If the second clause runs, `K` has lost this value.

## 4. When a collection runs

### 4.1 One test for each call

The entry of every predicate compares the heap top with a limit. Today the limit is a constant, and exceeding it stops the engine. Now it is the global `max`, and exceeding it leads to a slow path.

```text
p/n(h, A1 … An):
    if h > max  goto collect                       one load, one comparison, one branch
    … choose a clause …

collect:                                           a cold block at the end of the function
    tail call $collect/n(h, A1 … An, slot of p/n)

$collect/n(h, A1 … An, slot):                      one function for all predicates with n arguments
    args[1 … n] := A1 … An                         WORDS.args in the first page
    H := h
    if $collect(n) = 0  goto fail                  the error is already thrown (Section 8)
    tail call slot(H, args[1 … n])                 the same call again, from its beginning
```

The slow path does not go on behind the test. It calls the predicate again, with arguments that the collector has corrected. So no SSA value of the function that holds an address lives across the collection, and the function needs no table that says where its values are.

The predicate itself contains only the transfer. In the first version of the code each predicate stored its arguments, called `$collect` and jumped to itself. That made the predicates larger, and V8 inlines only functions of up to 500 bytes. With one function for each number of arguments, `tak` on WebAssembly executes 2.8% more instructions than before the ticket instead of 12.8%. The arguments behind the seventh stand in memory already (RV32 passes only eight arguments in registers). The entry loads them before the test and stores them again at their place among all arguments.

The trial saved the call as a choice point and added a function `p/n ^` for each predicate that calls it again. That works too. It needs a choice point's worth of code in every predicate, and the collector has to know that the newest choice point is not a real one.

### 4.2 Returns need the test as well

The limit is a promise: between two tests, no more than `MARGIN` bytes are written. The compiler refuses a clause that can write more than that. But a call is not the only way from one clause to another:

```prolog
f(0, a) :- !.
f(N, X) :- M is N - 1, f(M, Y), X = g(Y, N, N, N, N, N).
```

After `f(0, a)` all clauses end one after the other. Each writes a `g/6`, and none calls anything. **Before this ticket, this overran the heap.** With a heap of 1 MB (`scripts/11-returns.ts`, `sources/05-returns.txt`):

| `N` | Before this ticket | Now |
|---:|---|---|
| 28,000 | yes | yes |
| 31,000 | `unreachable` | `resource_error(memory)` |
| 40,000 | **no**, a wrong answer: terms overwrite environments | `resource_error(memory)` |
| 60,000 | `memory access out of bounds` | `resource_error(memory)` |

The rule for the fix: a **continuation** whose last chunk ends without a call, and that has written cells, tests the heap before it returns. At this point `cp` and `e` already belong to the clause outside, so the state is that of a call without arguments:

```text
    if h > max  goto collect'
    tail call slot[cp](h)

collect':
    tail call $collect/0(h, cp)
```

A fact or a first chunk needs no such test, because its own entry has just tested. The most that can be written between two tests is then one clause and the rest of another one. So `MARGIN` becomes 128 KB, and one clause may write 60 KB (`CLAUSE`); the 8 KB in between are for what `$add` and the errors build. None of the seven benchmark programs contains such a return in its inner loop.

### 4.3 The limit after a collection

```text
 hard = env - MARGIN                                   the greatest heap top at a test
 max  = min(hard, top + max(top - heap, first, want))  after a collection
```

A collection takes time for what stays, not for what goes. If the heap may double before the next one, the time per written cell has an upper bound. `first` (option, 16,384 cells) avoids collections for a few cells. `want` is what a goal has asked for (Section 8.3).

`sources/06-first.txt` has the time for 32 MB of garbage. The number of collections hardly matters when little stays: 981 collections take 19 ms, 3 collections 17 ms.

## 5. Roots: every place that can hold a cell

A **root** is a place outside of the heap from which the run can reach a cell. If a root is missing, a cell that is still needed is overwritten. If a place that holds something else is treated as a root, the collector follows a number that is no address. The table names every place that can hold a cell while a collection runs.

| Place | Root? | Why |
|---|---|---|
| The query's variables, the first cells of the heap | **Yes, always** | The host reads them after an answer at `at.heap + 4 i`. No environment refers to them. They are marked first and are the lowest cells, so they never move. |
| The arguments of the call, in `WORDS.args` | **Yes**, the first `n` | The slow path has just stored them there and loads them again. |
| Arguments behind the seventh, in `WORDS.args` | As part of the row above | Outside of the slow path, `WORDS.args` holds them only from the caller's transfer to the first instructions of the entry. The entry loads them **before** its test. What stands there later is old and never read. |
| Environments, from `e` outwards | **Only the live words** | Section 6. Which words those are is decided by `cp`: the function that waits, not the environment. |
| Arguments in a choice point | **Only the live ones** | Section 6. Its slot decides. |
| Environments that a choice point refers to | **Only the live words** | From the choice point's `E`, with its `CP`. |
| The outermost choice point, at `choice` | No | It has no arguments. Its slot is `$no_more`. |
| The trail | No. It is corrected | An entry says "make this cell a variable again". That is only of interest if somebody can still read the cell. |
| `H` in choice points, `hb` | No. They are corrected | They are boundaries between cells. `H` can be the address of a cell that does not exist. |
| The level of a clause with a cut | No. It is not in any list | A word of an environment with the address of a choice point, without a tag. Choice points do not move. |
| Barriers (the cut of a goal that is a term, `$newest`, `$in_findall`) | They look like integers | `boxed(a)` stores an address of the choice points or of the side area as an integer cell. Those areas do not move, so the collector can copy it like any other integer. |
| The global `goal` | No | `$run` sets it and jumps to `p/n *`, which loads the arguments from it and jumps to `p/n`. There is no test between the two. |
| The word for a thrown term, `WORDS.error`, and the side area | No | Copies there lead to nothing outside of themselves (Section 9). |
| Words that `$body` has reserved and not written | No | `$body` reserves three words for its result and uses the second and third only for a goal that is wrong. If it finds a number deep inside a goal, the pairs it has made so far stay half written. No cell leads to such words, so they are never marked. This is one reason to mark from the roots, and not to read the heap from one end to the other. |
| SSA values of the running function | None | The slow path stores the arguments and loads them again. |

The stress mode of Section 21.2 overwrites every word that this table calls dead, `goal` included. If the table is wrong, a test fails.

## 6. Liveness: which words of a frame are still read

### 6.1 The rule

An environment has one word for each variable that occurs in more than one chunk. When the `k`-th continuation runs, a word is **live** if its variable

- has a value by then: it occurs in the head or in a chunk before `k`, **and**
- is read later: it occurs in chunk `k` or in one behind it.

The first condition is about correctness. The word of a variable that has not occurred yet holds what an earlier environment left there, and that may look like an address. The second is about correctness **and** memory: a cell to which only a dead word leads can go. After it has gone, the dead word refers to a place that now holds something else.

For a choice point, the `k`-th argument is live if at least one of the clauses that are left uses it. A clause does not use an argument that is a variable occurring once.

In the example, `pick/3 1.1` has the live words `E - 4` (`Y`) and `E - 8` (`V`). `pick/3 or 2` has the live arguments `B - 8` (`K`) and `B - 12` (`Z`), and not `B - 4` (`Y`).

The compiler knows both at compile time:

```ts
// a continuation
const before = variables of the head and of chunks 0 … k-1;
const later = variables of the chunks from k on;
live = slots.filter(v => before.has(v) && later.has(v)).map(slot => 4 * (slot + 1));
// a retry
live = arguments.filter(k => clauses.some(r => !unused(r, args(r.head)[k])))
  .map(k => 4 * (k + 1));
```

### 6.2 The table in memory

A function that waits in memory is known by its slot in the function table. The table of live words begins with one word for each slot: the address of its **record**. A record has the size of the arguments in bytes (0 for a continuation), the distances of the live words below `E` or `B`, and a 0. Equal records are stored once. This is the complete table for the example, at 1048576:

```text
 slot                    record      its words
  0  go/1 1.1            1048640     0, 4, 8, 0          Z and X
  1  go/1 1.2            1048656     0, 4, 12, 0         Z and Y, not X at E - 8
  2  pick/3 1.1          1048640     0, 4, 8, 0          the same record as slot 0
  6  pick/3 or 2         1048624     12, 8, 12, 0        three arguments; K and Z
 11  $answer             1048672     0, 0                no live words
  the others             0                               entries of predicates, and $no_more
```

In a stress build a record also lists the words that are read and are no cells (the level of a cut), as their distance plus 1. The collector does not follow them, and the poison spares them.

### 6.3 Its size

`scripts/03-size.ts` on the seven benchmark programs:

| Program | Slots | Live words | Bytes of the table | Bytes of the program before |
|---|---:|---:|---:|---:|
| `nrev` | 8 | 8 | 96 | 3,548 |
| `tak` | 7 | 17 | 128 | 1,985 |
| `qsort` | 11 | 24 | 148 | 5,555 |
| `queens` | 16 | 25 | 132 | 5,784 |
| `deriv` | 42 | 77 | 256 | 19,745 |
| `zebra` | 22 | 32 | 148 | 6,292 |
| `primes` | 13 | 13 | 124 | 4,718 |

The table is loaded as a data segment behind all areas. The code size does not depend on it.

## 7. The collection, phase by phase

The method is called **mark and slide**. It marks the cells that are needed, counts how many of them lie below each one, and moves them down without changing their order. Nothing is copied to a second heap. Each live word is read and written once per phase.

### 7.1 Overview

```text
 $collect(n)                     n arguments stand in WORDS.args, the heap top in H
   1 clear    the bits up to H and up to the newest environment
   2 mark     what the call can read: query variables, arguments, frames from (CP, E)
   3 for each choice point, from the newest to the oldest:
        a  its part of the trail: drop entries, reset cells that nobody younger reads
        b  mark its live arguments, and frames from (CP, E) of the choice point
   4 count    how many marked words lie in front of each 32 bits
   5 correct  trail, arguments, frames, choice points: every address outside of the heap
   6 slide    each marked word moves down, and an address in it is corrected on the way
   7 finish   H, TR, HB; is there enough room now?  the next limit
```

New functions of the machine, all in a new file `src/collect.ts`:

| Function | What it does |
|---|---|
| `$collect(n) -> 0 \| 1` | The phases. 0: memory is full and the error is thrown |
| `$set(a) -> old` | Set the bit of the word at `a`. The result says whether it was set before |
| `$mark(v)` | Mark everything that the cell value `v` leads to |
| `$mark_frames(cp, e)`, `$move_frames(cp, e)` | Visit the live words of the environments from `e` outwards |
| `$forward(a) -> a'` | The new address of a cell, or of a boundary between cells |
| `$moved(v) -> v'` | The same for a cell value: constants stay, others keep their tag |

### 7.2 Marks

The bit of the word at `a` is bit `k mod 32` of the word `bits + 4 · (k div 32)`, with `k = (a - heap) / 4`. Heap and environments stand next to each other, so one table serves both. A mark beside the heap costs 1/32 of its size and leaves all 32 bits of a cell free.

### 7.3 Marking without recursion

A term can be a list of a million elements, or be nested a million deep in its first argument. So `$mark` must not call itself, and its stack must have a size that is known to be enough.

```text
 $mark(v):                                   sp begins at TR, a and end at 0
  value:  case tag(v)
            constant   → next
            REF        → if $set(v) was 0: v := [v], go to value    (a variable: v itself)
            LIS, STR   → set the bits of all words of the block
                         if they were all set before → next
                         push v on the stack                              only here
  next:   if a < end   → v := [a], a := a + 4, go to value
          if the stack is empty → return
          pop a block; a, end := its first cell behind a functor, its end; go to next
```

The cells of a block are marked **before** the block is pushed. So a block is pushed at most once.

**The stack never holds more than a third of the cells in use.** The blocks on it are marked, no two of them share a cell, and each has at least 2 cells. An entry comes from an address in a block that was popped before. A popped block with `m` addresses has at least `m` cells of its own and takes one entry away while it adds at most `m`. The stack is fullest, compared with the cells, when one structure leads to `s` list cells. Then `s` entries stand for `s + 1` cells of the structure and `2 s` of the lists. The only smaller case is a single block of 2 cells. So `s` entries need at least `3 s - 1` marked cells, and `N` cells give at most `(N + 1) / 3` entries.

This is why the trail area has 4/3 of the size of the heap. The trail grows from its bottom, the marking stack begins at its top.

- The trail holds at most one entry for each heap cell. A cell is noted when it gets a value, and it gets another one only after it was reset, which removes the entry. So the trail never needs a test. (The trial had a separate small trail area without a test. A program that cuts in every step ran out of it.)
- During a collection the stack adds at most a third of that.

The trial's stack had room for a quarter of the heap's cells and pushed single cells. A list of 100,000 elements in a heap of 1 MB overran it.

### 7.4 Choice points and the trail

Everything that was reached so far is what the run needs if it goes **forward**. Phase 3 adds what it needs if it goes **back**, one choice point at a time from the newest to the oldest.

Take a choice point `x`. The trail entries between `x.TR` and the end (or the next younger choice point's `TR`) are variables that got a value after `x` was made. Going back to `x` takes these values away. So for each entry with address `r`:

```text
   r >= x.H               the cell disappears when the run goes back to x: drop the entry
   r is marked            somebody younger than x reads the cell: keep the entry
   r is not marked        nobody younger than x reads it, and for x and older ones the
                          value is gone anyway: reset the cell NOW, drop the entry
```

The last case is called **early reset**. In the example, `K` (heap 12) refers to `tried(Y)`. The first clause does not read `K` any more, so heap 12 is not marked when the choice point is visited. It becomes a variable again at once, and `tried(Y)` is garbage. Then the choice point's arguments are marked, `K` among them.

A dropped entry becomes 0 for the moment. The choice point's `TR` temporarily holds how many entries stay **behind** it, because the number in front of it is not known yet.

Many choice points can refer to the same environments. The bit of the word at `E` says that the environments further out are done. The first environment of a chain is visited in any case, because its live words depend on the `CP` with which it was reached. Everything further out is always reached with the same `CP`, which stands in the environment before it.

### 7.5 New addresses

```text
 counts[w] = number of marked words in front of bits[w]                    phase 4
 $forward(a) = heap + 4 * (counts[k div 32]
                           + popcnt(bits[k div 32] & ((1 << k mod 32) - 1)))
```

`$forward` also works for an address without a marked cell: it gives the place where the next marked one goes. That is what a boundary such as `H` needs.

This is the example after phases 2 and 3. A star means marked:

```text
 heap            holds                         new place
   0 *    65597  STR heap 15   Z                 0
   1 … 7                       garbage
   8 *    65573  STR heap 9    Y                 1
   9 *       43  p/2                             2       bits   = 11001111100000001
  10 *       23  1                               3       counts[0] = 0
  11 *       39  2                               4
  12 *    65584  REF heap 12   K, reset          5       $forward(heap 12): 5 bits below
  13       4123  tried/1       garbage                   $forward(heap 13), the choice
  14      65568  REF heap 8    garbage                   point's H: 6 bits below
  15 *     8219  r/1                             6
  16 *    65600  REF heap 16   V                 7

 trail    0  entry of K: dropped, now 0          choice point: 1 entry stays behind its TR
          1  REF heap 0    Z: stays
```

### 7.6 Correcting and sliding

Phase 5 corrects every address outside of the heap: the trail (and closes its gaps), the arguments, the live words of environments and choice points, and `H` and `TR` of each choice point: `TR = end of the trail - 4 · (entries behind it)`. Two frames can share an environment, and correcting a word twice would be wrong. So the first visit clears the bit of the word, and later visits skip words without a bit.

Phase 6 goes through the bits from the bottom. Each marked word is loaded, corrected with `$moved` and stored at the next free place. The target is never above the source, so no word is overwritten before it has moved. `$forward` reads `bits` and `counts` only, which do not change.

This is the memory after the collection. Everything outside of the table is as before:

```text
 heap            holds                      | environments
   0      65561  STR heap 6    Z            |  2      65564  REF heap 7    V
   1      65545  STR heap 2    Y            |  3      65540  REF heap 1    Y
   2         43  p/2                        |
   3         23  1                          | choice points
   4         39  2                          |  6      65536  REF heap 0    Z
   5      65556  REF heap 5    K            |  7      65556  REF heap 5    K
   6       8219  r/1                        |  8      65568  dead: the old address of Y
   7      65564  REF heap 7    V            | 12     TR   trail 0
                                            | 13     H    heap 6
 h = heap 8   hb = heap 6                   |
                                            | trail
                                            |  0     REF heap 0    Z
```

17 cells became 8. When the first clause has given its answer and the run goes back, it resets heap 0 (`Z`), sets the heap top to 6 and enters `pick/3 or 2` with `K` = heap 5, a variable without a value. The second answer is `Z = none`.

The word at choice 8 is worth a look. It still says "heap 8", which is now free space. That is right as long as the table of live words is right: the second clause never reads its first argument.

### 7.7 Why the cells must keep their order

A collector that copies live cells to a new heap in the order in which it meets them would be shorter. It is wrong here, for four reasons:

- `H` of a choice point divides the heap into cells that stay and cells that disappear when the run goes back. After a copy in another order there is no such line.
- `r < hb` decides whether a new value has to be noted on the trail. If an old variable ends up above `hb`, its value is not taken away again: a wrong answer.
- An entry with `r >= H` is dropped in phase 3. That needs the same order.
- When two variables become equal, the younger one refers to the older one. In another order, an old cell can refer to one above `H` that disappears.

### 7.8 Which order of the phases is needed

| Steps | If they are swapped |
|---|---|
| 2 marks of the call, then 3a the trail | **Wrong.** The trail phase resets a variable whose value the running clause still reads. |
| 3 the newest choice point, then older ones | **Wrong.** An entry would be judged before it is known what younger choice points read. |
| 3a the trail of `x`, then 3b the marks of `x` | Correct, but wasteful. `K` counts as read, so its value `tried(Y)` and the entry stay. |
| 3a the trail, then 5 the new `H` | **Wrong.** `r < x.H` would compare an old address with a new one, and entries that are needed are dropped. |
| 3 all marks, then 4 count | **Wrong.** A cell that is marked later has no place. |
| 5 correct, then 6 slide | Both orders give the same result, because `$forward` reads only `bits` and `counts`. Correcting first keeps all writes to one area together. |

`HB` is not in the table. If it keeps its old, too large value, more variables count as old and are noted on the trail. That costs memory and gives no wrong answer.

`scripts/07-planted-mistakes.ts` and `15-planted-in-the-app.ts` make these mistakes on purpose, together with the omission of each kind of root. Section 21.3 has the results.

## 8. When memory is full

### 8.1 After a collection

```text
 $collect, at its end:
    room = env - top
    if room < max(want, heap size / 16)  or  top + want > hard:   $full(), result 0
```

If less than a sixteenth of the heap is free after a collection, the program would collect every few cells and get almost nowhere. That counts as full. `$full` throws `error(resource_error(memory), _)`, which `catch/3` can catch like any other error. The run goes back to the start of the `catch/3`, which frees everything that its goal has built. Without `catch/3` the host gets the error as an exception `Uncaught`, as with any other error since CTK-PROLOG-001.

A function whose test fails does not call `$full` itself. It ends with a transfer to `$no_room`, which calls `$full` and goes to the newest choice point. In the same way a result beyond 28 bits ends with a transfer to `$too_large`. A call in these places would have been in every predicate.

The same error is thrown when the environments, the choice points or the side area have no room. Those three tests exist or are new; before the ticket they ended with `unreachable`. The areas are not extended while a program runs.

The error needs room itself. `$full` writes its 28 bytes behind the side area, of which 64 bytes are always kept free. A `catch/3` may have no room to take the error either. Then its call fails, and `$full` runs again for the next `catch/3` outside. The new error is written **in place of** the one that is being thrown, which nobody will read any more. So a thousand such levels need 28 bytes and not 28,000. The prototype wrote them one behind the other.

### 8.2 Large and deep terms

`scripts/04-limits.ts wasm`. Outcomes and collections are the same for the finished code and for the prototype, also in machine code. The milliseconds are the prototype's.

| Program | Outcome | Collections | ms |
|---|---|---:|---:|
| a list of a million elements | yes | 9 | 79 |
| a million pairs with variables | yes | 10 | 129 |
| a term nested a million deep in its last argument | yes | 10 | 161 |
| a term nested a million deep in its first argument | yes | 10 | 141 |
| a copy of a list of a million elements | yes | 8 | 97 |
| a copy of the term nested a million deep in its first argument | yes | 10 | 208 |
| a list of 100,000 elements in a heap of 1 MB | yes | 10 | 16 |
| a list that does not fit | E = resource_error(memory) | 5 | 16 |
| the same without catch/3 | error error(resource_error(memory),_) | 5 | 6 |
| environments without an end | E = resource_error(memory) | 0 | 25 |
| choice points without an end | E = resource_error(memory) | 0 | 18 |
| garbage before a large findall/3 | yes | 1 | 5 |
| findall/3 of 10,000 times 1 KB in a heap of 1 MB | E = resource_error(memory) | 1 | 28 |
| answers beyond the side area | A = _, B = _, C = _, D = _, E = _, F = _, X = resource_error(memory) | 0 | 2 |
| findall/3 with a term that contains itself | yes | 0 | 1 |
| throw/1 with a term that contains itself | E = a-a | 0 | 2 |
| findall/3 whose result is a list that contains itself | E = list | 0 | 1 |
| a term that is shared 40 times over | yes | 0 | 1 |
| a goal with a million parts | yes | 9 | 109 |
| a goal that needs a collection | yes | 1 | 7 |
| a million steps with a cut | yes | 122 | 46 |
| a million steps with catch/3 | yes | 244 | 73 |
| 300,000 steps with throw/1 | yes | 128 | 65 |
| 300,000 steps with findall/3 | yes | 164 | 45 |
| 300,000 errors of arithmetic | yes | 347 | 77 |

Three functions of the machine still call themselves on the host's stack: `$unify` for all arguments but the last, `$eval` for the operands, and `$body` for the left side of a control construct. The compiled code before this ticket has this limit too. How deep they get (`scripts/09-depth.ts`):

| Function | Engine | Works for a depth of | Does not for | What happens then |
|---|---|---:|---:|---|
| $unify, first argument | wasm | 10000 | 30000 | Maximum call stack size exceeded |
| $unify, first argument | native | 100000 | 300000 | call stack exhausted |
| $unify, last argument | wasm | 1000000 | - | - |
| $unify, last argument | native | 1000000 | - | - |
| $eval, left operand | wasm | 10000 | 30000 | Maximum call stack size exceeded |
| $eval, left operand | native | 100000 | 300000 | call stack exhausted |
| $eval, right operand | wasm | 10000 | 30000 | Maximum call stack size exceeded |
| $eval, right operand | native | 100000 | 300000 | call stack exhausted |
| $body, left of a comma | wasm | 10000 | 30000 | Maximum call stack size exceeded |
| $body, left of a comma | native | 100000 | 300000 | call stack exhausted |
| $body, right of a comma | wasm | 1000000 | - | - |
| $body, right of a comma | native | 1000000 | - | - |
| $copy, first argument | wasm | 1000000 | - | - |
| $copy, first argument | native | 1000000 | - | - |
| the collector, first argument | wasm | 1000000 | - | - |
| the collector, first argument | native | 1000000 | - | - |

These limits stay in this ticket. Section 22 has a proposal.

### 8.3 Goals that need much room at once

One test leaves `MARGIN` bytes free. Three things can need more: the list that `findall/3` brings back, a thrown term, and the converted goal of `call/1`. The trial wrote them without asking, and stopped with `unreachable` even when a collection would have made room.

A goal that knows how much it needs asks **before the next call**:

```text
 $ask(bytes):                                                 in line, no call
    if h + bytes > hard:  want := bytes;  max := 0        collectNext(bytes) in the code
```

`max = 0` makes the test of the next call fail, whatever the heap top is. That call collects, and `$collect` compares the room with `want`: either there is enough afterwards, or it throws the memory error. So the predicate behind `$ask` can write that many bytes. This is why the library has predicates that do nothing but the second half of a job:

```prolog
'$findall'(_, _, L, S) :- '$ask'(S), '$collected'(L, S).
'$collected'(L, S)     :- '$answers'(R, S), L = R.
```

The size is known exactly, because the copy already stands in the side area.

`$body` cannot know the size before it is done. It tests while it writes. If there is no room it gives up with the result 2, and `call/1` starts again from its beginning with `want` set to one word more than there was. After that collection there is more room than in the first attempt or the error is thrown. So it ends.

## 9. Terms outside of the heap

### 9.1 Why

Going back to a choice point empties the heap above its `H`. Two kinds of terms have to survive that: the term that is thrown, and the answers of a `findall/3` that is still running. They are copied to the **side area**, and copied back when the run has arrived where they are needed.

A copy in the side area leads to nothing outside of itself, and nothing in the heap leads to it. So the collector neither looks at it nor moves it, and it can be brought back by adding one number to each address (`$fetch`).

### 9.2 `$copy`

`$copy(term) -> address` writes a list cell `[Copy]` at the end of the side area, and everything that belongs to it behind it. It answers 0 if there is no room.

The trial called itself for each argument. That overflows the host's stack for deep terms, writes a shared term once for each way that leads to it, and never ends for a term that contains itself (`X = f(X)`, which unification without an occurs check can make). `$copy` avoids all three by copying **breadth first with forwarding addresses**:

```text
 $copy(x):
   write [x, []] at the end of the side area;  scan := its start;  top := its end
   while scan < top:
      v := [scan], followed through references until it is one of these:
        constant                         keep it
        variable without a value         it moves here:  [scan] := scan;  source := scan
        a block without a copy           copy its words to top;  [scan] := its new address
                                         first word of the source := its new address
        a block or variable that has one [scan] := the address of the copy
      scan := scan + 4
   put back the changed words of the source, the last one first
```

- The part between `scan` and `top` is the list of work, so there is no stack.
- Every changed word of the source is noted as a pair (address, old value) above the top of the trail. That area is large enough for the marking stack, which is not in use now. If the pairs reach its end, memory counts as full.
- "Has a copy" is recognized by an address in the side area. For a structure, the word is where its functor was: a functor never looks like an address. For a list cell it is the first element, and a reference to a variable that stands in this first element finds the same word. The function knows the difference by its way: if it came through a list address it wants the list cell, if it came through a reference it wants the first element of the copy.

A shared term is copied once. A term that contains itself gives a copy that contains itself, of the same size. So **nothing fills up**, and the package's step "give a term that contains itself a clear error" is not needed for `throw/1` and `findall/3`: they work. The host still refuses to print such a term, as today.

This is `L = [V, S, S], S = f(V, T), T = g(T)` as an answer of `findall/3` (`scripts/08-example.ts`). "side 0" is the start of the side area. Words 2 to 5 are explained in Section 11:

```text
 side                                      side
   2  side 0    the findall/3 around it     11  LIS side 15
   3  side 19   the end of its answers      12  f/2
   4  side 7    where the list ends         13  REF side 8    V, the same variable
   5  LIS side 6   the answers              14  STR side 17   T
   6  LIS side 8   the first one            15  REF side 10   the second S: that of side 10
   7  []           the list's end           16  []
   8  REF side 8   V, new variable          17  g/1
   9  LIS side 10                           18  STR side 17   T contains itself, as the original
  10  STR side 12  S
```

### 9.3 Functions of the side area

All stand in a new file `src/side.ts`. None of them is in a program that does not need it.

| Function | What it does |
|---|---|
| `$copy(x) -> a` | Section 9.2. 0: no room |
| `$fetch(from, end) -> h` | Bring everything from `from` on back to the heap top, and let the area end at `end` |
| `$push(x, s) -> 0 \| 1` | Append a copy of `x` to the answers of the `findall/3` at `s`. 0: no room, the error is thrown |
| `$throw(x)` | Copy `x` and find the catcher (Section 10) |
| `$error(formal)` | Throw `error(formal, _)` |
| `$full()` | Throw `error(resource_error(memory), _)` in the reserved words |
| `$partial(x) -> 0 \| 1` | Is `x` a list, or could it become one? For the third argument of `findall/3` |

`WORDS.side` is the end of the side area. `WORDS.error` is the address of the thrown copy, or 0. `WORDS.findall` is the `findall/3` that runs and began last.

## 10. `throw/1` and `catch/3`

### 10.1 The library clauses

```prolog
catch(G, C, R) :- '$in_findall'(S), '$catch'(G, C, R, S).
'$catch'(G, _, _, _) :-
    '$barrier'(Before), '$newest'(Frame), call(G), '$leave'(Frame, Before).
'$catch'(_, C, R, S) :- '$thrown', '$ask', '$caught'(C, R, S).
'$caught'(C, R, S) :- '$ball'(E, S), '$handle'(E, C, R).
'$handle'(E, E, R) :- !, call(R).
'$handle'(E, _, _) :- '$throw'(E).
throw(E) :- nonvar(E), !, '$throw'(E).
throw(_) :- '$throw'(error(instantiation_error, _)).
```

| Goal in line | Meaning |
|---|---|
| `'$in_findall'(S)` | `S` is the `findall/3` that runs and began last (Section 11), as an integer |
| `'$barrier'(B)` | `B` is the choice point that was the newest when the clause was called |
| `'$newest'(F)` | `F` is the newest choice point now. In `'$catch'` that is its own, made for its second clause |
| `'$leave'(F, B)` | If `F` is still the newest choice point, the goal has no other answer: remove `F`. Otherwise do nothing |
| `'$thrown'` | Fail if no term is thrown: the goal has simply failed |
| `'$ask'` | Section 8.3, for the thrown term |
| `'$ball'(E, S)` | `E` is the thrown term, back in the heap. The side area ends behind the answers of `S` again, which removes every `findall/3` that the error has ended. `S` is the one that runs. `WORDS.error := 0` |

### 10.2 Which `catch/3` is still running

`'$catch'/4` makes a choice point for its second clause and an environment for the goals behind `call(G)`. These two have different lives, and that answers the question:

```text
                                            choice point F     continuation '$catch/4 1.1'
 state                                      of '$catch'/4      in the chain (cp, e), …
 1  G is running                            present            yes
 2  G has given an answer and has others    present            no    ← must not catch
 3  G has given its last answer             removed ($leave)   no
 4  a cut behind the catch/3 ran            removed            no
 5  after 2, the run went back into G       present            yes, again
```

The choice point can outlive the `catch/3` (state 2). The chain cannot: a function is in the chain of continuations exactly as long as the run will return to it. So `throw/1` walks along the **chain**:

```text
 $throw(x):
    copy := $copy(x);  if 0: $full()
    WORDS.error := copy
    (f, e) := (cp, e)
    loop:
       if e is the outermost environment:   b := the outermost choice point; stop
       if f is the slot of '$catch/4 1.1':  b := the word Frame of e; stop
       (f, e) := (word 1 of e, word 0 of e)
    hb := b.H
 and its caller goes to fail
```

`fail` enters the retry of the newest choice point, which is now the second clause of the right `'$catch'/4`. It restores everything, as after any failure. The outermost choice point is `$no_more`, which answers 2 if a term is thrown. So an error that nobody catches needs no case of its own.

Is the choice point `F` always there when its continuation is in the chain? It is in state 1 and 5: `F` was made before `call(G)`, and a cut inside `G` ends at `call/1`. So nothing that runs inside `G` can remove `F`. If `'$handle'` throws again, the retry has removed `F`, and the last goal has replaced the continuation in the chain.

This is state 2 in a trace of `?- catch(m(X), E, true), late(X)` with `m(1). m(2).` and `late(X) :- X > 1, throw(late).` The columns are the registers at each call:

```text
 function          E   CP              B    state
 $catch/4          3   $query/2 1.1    0
 m/1               7   $catch/4 1.1   10    1   F = choice 10. The chain has $catch/4 1.1
 $catch/4 1.1      7   $catch/4 1.1   17        m has a choice point: $leave does nothing
 late/1            0   $answer        17    2   X = 1. F is still there, not in the chain
 m/1 or 2                                   5   X > 1 failed, back into m
 $catch/4 1.1      7   $catch/4 1.1   10        the last answer: $leave removes F
 late/1            0   $answer         0    3   X = 2
 throw/1           0   $answer         0        no catcher: the host gets the error late
```

### 10.3 Constant memory

`$leave` makes a loop with a `catch/3` in every step possible: without it, each step leaves a choice point behind, and with it all its cells. A million such steps run in 1 MB of heap (Section 8.2). The walk along the chain costs time in proportion to the depth of the recursion inside of the `catch/3`, and only when something is thrown.

## 11. `findall/3`

```prolog
findall(_, _, L) :- '$no_list'(L), !, throw(error(type_error(list, L), _)).
findall(T, G, L) :- '$side'(S), '$findall'(T, G, L, S).
'$findall'(T, G, _, S) :- call(G), '$push'(T, S), fail.
'$findall'(_, _, L, S) :- '$ask'(S), '$collected'(L, S).
'$collected'(L, S) :- '$answers'(R, S), L = R.
```

`'$side'(S)` writes four words at the end of the side area (`FINDALL` in `src/machine.ts`):

| Word at `S` | Name | What it is |
|---:|---|---|
| 0 | `around` | The `findall/3` in whose goal this one runs |
| 1 | `end` | The end of the answers of this one. Behind it stands the next `findall/3` inside its goal, or a term that is thrown |
| 2 | `last` | Where the end of the list has to be written |
| 3 | `list` | The list of the answers, at first `[]` |

`'$push'` appends one copy. When `G` has no more answers, the second clause brings the whole list back at once, and the `findall/3` around it is the one that runs again.

A `findall/3` inside of the goal of another one writes behind the answers that the outer one has so far, and takes its part away before the outer one goes on. So those that run form a stack. Only an error can end one of them early. The side area begins with two words of the same form for the program itself: outside of every `findall/3` nothing belongs into the area.

**An error must keep some answers and remove others.** In `findall(X, catch((X = 1 ; X = 2 ; throw(a)), a, X = 3), L)` the goal of the `catch/3` has given two answers, and they wait in the side area when it throws. They belong to a `findall/3` around the `catch/3`, which goes on, so `L` is `[1,2,3]`. In `catch(findall(X, (q(X) ; throw(a)), _), a, true)` the answers belong to one inside, which is over. `catch/3` cannot note where the area ends when it begins, because in the first example the answers came later. It notes **which** `findall/3` it runs in. That one is the same for as long as the `catch/3` can be entered again, and word 1 says where its answers end now.

```text
 '$push'(x, S):     cell := $copy(x);   S.last^ := LIS cell;   S.last := cell + 4;   S.end := WORDS.side
 '$ball'(E, S):     E := $fetch(WORDS.error, S.end);   WORDS.findall := S;   WORDS.error := 0
 '$answers'(R, S):  R := $fetch(S.list, S);            WORDS.findall := S.around
```

My design noted the end, and gave `[3]` for the first example. The review found it, after 2,100 random programs had not (Section 21.3).

`'$no_list'` tests the third argument first, as the standard asks. It stops after as many steps as the heap has list cells, because a longer list contains itself.

## 12. Errors of arithmetic and of calls

### 12.1 Fast code, and one cold block for each expression

`X is Y * 2 - Z` is compiled to code that expects integers. Before this ticket everything else was a jump to `unreachable`. Now the same jumps lead to a cold block, one for each expression:

```text
   y := value of Y;   if it is no integer             goto slow
   n := y * 2;        if it needs more than 32 bits   goto slow
   z := value of Z;   if it is no integer             goto slow
   n := n - z;        if it needs more than 32 bits   goto slow
 have(n):
   if n needs more than 28 bits                       goto too_large
   …
 slow:                                                             cold
   t := the term Y * 2 - Z, built at the heap top
   n := $eval(t);     if WORDS.error ≠ 0              goto thrown
   goto have(n)
 too_large:                                                        cold
   tail call $too_large()                          it throws the error and goes to the catcher
```

`$eval` computes the value of a term. It also handles what is not an error: with `E = 2 * 3, X is E + 1` the variable `E` has a structure as its value. It evaluates from left to right, so that the first error counts, and throws the errors of Section 2.4.

- The new variables of an expression are made **before** the fast code. Both ways then leave the same variables behind.
- `thrown` is the function's real `fail`, not the next clause. A test in front of a cut, such as `p(X) :- X > 0, !, …`, tries the next clause when it is false, and must not when it throws.
- The parts of an expression are known, so its bounds are too. `X - 1` cannot leave 32 bits when `X` has 28, and gets no test. `bounds(term)` computes this. For `queens` this halves the additional instructions of the arithmetic (from 4.9% to 2.6%).
- An expression with a part that is no function, `X is foo + 1`, is compiled to `$eval` alone. Before, the compiler refused such a program; the standard wants an error at run time.
- An error of arithmetic can name any atom or functor of the program: `type_error(evaluable, foo / 0)`. So a program that computes has the symbol table, as a program in which a goal can be a term.
- `rem` was missing before this ticket. It stands beside `mod`: `-7 rem 3` is -1, `-7 mod 3` is 2.
- `-2147483648 // -1` is the one quotient that has no room in 32 bits. WebAssembly stops there. The fast code tests for it only if the bounds of the dividend allow it.

### 12.2 Errors of calls

`call/1` throws `instantiation_error` and `type_error(callable, G)`, and an unknown predicate throws `existence_error(procedure, N / A)`. These exist since CTK-PROLOG-001 and now can be caught. Only `call(1)` changes, for which the trial gave the wrong error.

## 13. The engines

The collector, the copies and the errors are functions in Mid. WebAssembly, x86-64, AArch64, RV32 and the interpreter run the same ones. No backend changes. Three differences:

| Engine | What is different |
|---|---|
| RV32 | `popcnt` is a call of `__popcountsi2`, because the ESP32-P4 has no such instruction: one call for each address that is corrected. The default areas have 213 MB (110 MB before) and do not fit into the 48 MB of the model. A caller sets smaller ones, as before. |
| WebAssembly, native | The areas are address space. Pages that are never touched need no memory. |
| All | A clause keeps its values in registers across the call in the cold block of an expression. The backends save registers at the entry of a function, also when only a cold block needs them. Section 15.2 has the cost. |

`scripts/10-rv32.ts` ran 80 random programs on the RV32 emulator with a collection at every call: all agree with the reference. It is run by hand and is not part of `npm test`.

## 14. Why native `tak` became slower in the last ticket

`tak` in machine code was measured 3.6% slower after CTK-PROLOG-001, for an unknown reason. The reason is **where the code stands, not what it does**.

- `scripts/01-native-tak.ts` compares the assembly of both versions, function by function. Every function that `tak` runs has the same instructions. Only `redo` differs, and it does not run.
- Both execute 8,060 thousand instructions for one answer.
- The new version has its functions in another order. `tak/4` begins at an address that is 48 modulo 64, before it was 0.
- With the code of both versions moved to the same place, the cycles differ by at most 0.4%:

| `tak/4` begins at (mod 64) | Before: thousand cycles | After |
|---:|---:|---:|
| 0 | 1,753 | 1,748 |
| 16 | 1,741 | 1,747 |
| 32 | 1,778 | 1,778 |
| 48 | 1,794 | 1,801 |

This was measured on the laptop (Tiger Lake). The timing machine has another processor, so there the same cause is likely but not shown. For this ticket it has a consequence: **a difference of 3% between two versions says nothing if each was built once.** The request on uu for this ticket builds each version once, because the user asked for no more measurements than needed. So Section 15.2 takes a difference in machine code seriously only from about 5% on, and looks at the instructions as well.

## 15. What it costs

### 15.1 Size

Bytes of optimized WebAssembly (`scripts/03-size.ts`). "Predicates" are the program's own functions.

| Program | Before | Now | Without the collector | Predicates before | Now |
|---|---:|---:|---:|---:|---:|
| `nrev` | 3,548 | 7,103 | 4,014 | 3,207 | 3,335 |
| `tak` | 1,985 | 8,038 | 4,989 | 1,676 | 1,973 |
| `qsort` | 5,555 | 11,575 | 8,418 | 5,129 | 5,374 |
| `queens` | 5,784 | 12,040 | 8,868 | 5,300 | 5,736 |
| `deriv` | 19,745 | 25,997 | 22,726 | 18,726 | 18,799 |
| `zebra` | 6,292 | 9,739 | 6,651 | 5,717 | 5,711 |
| `primes` | 4,718 | 10,839 | 7,686 | 4,280 | 4,593 |

- The collector and what belongs to it are 2.9 to 3.1 KB. The option `collect: false` leaves it out, for programs that are known to be short.
- `$copy`, `$throw`, `$eval` and the error functions are 1.7 KB, and are there only if the program has arithmetic, `throw/1` or `findall/3`.
- The predicates hardly grow. In a cold block they have a transfer and no code of their own, except for `$eval`.
- Building an engine takes longer, because every program contains the collector: 1.5 ms more to compile and 8 ms more to make the WebAssembly of a small program.

### 15.2 Speed

`scripts/16-before-and-after.ts` compares five versions: the app before the ticket (`0fcee33`), with the collector alone (`4a5192a`), and now, the last two also with the option `collect: false`. So the columns show the collector and the errors separately. These programs never collect; `first` is larger than what they write. They pay for the tests and not for collections.

Native x86-64, instructions for one run. They repeat to 0.03%:

| Program | Before | Collector alone, `collect: false` | Collector alone | Now, `collect: false` | Now |
|---|---:|---:|---:|---:|---:|
| `nrev` | 28,994 | +0.0% | +2.0% | +0.0% | +3.0% |
| `tak` | 8,059,796 | +0.0% | +1.3% | +4.5% | +5.9% |
| `qsort` | 48,556 | +0.0% | +0.8% | +2.3% | +3.1% |
| `queens` | 5,430,526 | +0.0% | +0.5% | +2.6% | +2.9% |
| `deriv` | 8,948 | +0.2% | +1.1% | +0.2% | +0.9% |
| `zebra` | 5,839,451 | +0.0% | +0.3% | +0.0% | +0.3% |
| `primes` | 93,056 | 0.0% | +0.6% | +5.2% | +5.8% |

RV32, cycles on the model of the ESP32-P4. These numbers are exact and repeat:

| Program | Cycles before | Collector alone, `collect: false` | Collector alone | Now, `collect: false` | Now |
|---|---:|---:|---:|---:|---:|
| `nrev` | 31,860 | +0.1% | +2.2% | +0.1% | +1.6% |
| `qsort` | 66,032 | -0.2% | +0.4% | +7.8% | +8.3% |
| `deriv` | 17,681 | +0.1% | +0.7% | +0.2% | +0.7% |
| `primes` | 115,810 | 0.0% | +2.5% | +14.4% | +14.9% |

WebAssembly, instructions of V8's optimized code, without its first tier (`--no-liftoff`). The first tier counts calls, and V8 inlines more with these counts, so in normal use `nrev` needed only 25,703 before the ticket:

| Program | Before | Collector alone, `collect: false` | Collector alone | Now, `collect: false` | Now |
|---|---:|---:|---:|---:|---:|
| `nrev` | 29,672 | +0.1% | +2.0% | +0.1% | +11.3% |
| `tak` | 9,353,115 | +0.4% | +5.1% | +6.1% | +6.2% |
| `qsort` | 52,246 | -0.1% | +2.8% | +1.8% | +1.9% |
| `queens` | 5,925,958 | +0.1% | +4.2% | +2.2% | +2.7% |
| `deriv` | 9,972 | +0.2% | +0.7% | +0.1% | +0.6% |
| `zebra` | 6,741,402 | +4.4% | +1.8% | +4.3% | -0.3% |
| `primes` | 102,409 | +0.7% | +3.3% | +3.9% | +5.7% |

**Time**, on a reserved CPU of uu (request r12444, commit 4609b34, `gate/75-speed.ts`, `sources/prolog-002-speed.md`). The change after it only touches `findall/3`, which none of these programs calls:

| Program | Machine code before, µs | Now | | WebAssembly before, µs | Now | |
|---|---:|---:|---:|---:|---:|---:|
| `nrev` | 1.59 | 1.66 | +4.4% | 1.72 | 2.08 | +21.1% |
| `tak` | 536 | 544 | +1.5% | 706 | 750 | +6.2% |
| `qsort` | 3.00 | 3.24 | +8.1% | 3.92 | 4.11 | +4.7% |
| `queens` | 361 | 368 | +1.8% | 473 | 540 | +14.3% |
| `deriv` | 0.653 | 0.652 | -0.1% | 0.78 | 0.784 | +0.5% |
| `zebra` | 521 | 532 | +2.2% | 624 | 632 | +1.2% |
| `primes` | 5.57 | 5.89 | +5.8% | 8.58 | 9.25 | +7.8% |

Six numbers are above 5%. My explanations, of which only the one for `nrev` was tested:

- **`nrev` on WebAssembly, +21%**: V8 does not inline `app/3` any more. See below.
- **`queens` on WebAssembly, +14%**: it executes only 2.7% more instructions if V8 leaves out its first tier. In normal use V8 inlines by the counts of the first tier, so the likely cause is the one of `nrev`: one function less is inlined. Not examined.
- **`primes`, +7.8% and +5.8%, and `tak` on WebAssembly, +6.2%**: this is what the counts of instructions say, 5.7%, 5.8% and 6.2%. The cause is the frame for the cold calls of arithmetic, described below.
- **`qsort` as machine code, +8.1%**: 3.1% are instructions. The rest may be the place of a function in memory, which alone made 3% in Section 14. Each version was built only once here.

**The collector costs little on x86-64**: from 0.3% (`zebra`) to 3.0% (`nrev`). Its part in the hot code is one load and one comparison with a global instead of a constant for each call.

**On WebAssembly `nrev` pays for V8's limits, not for new instructions.** V8 inlines a function into another one only if it has at most 500 bytes, and only while a budget lasts that depends on the whole module. Before the ticket, `app/3` had 499 bytes. V8 inlined it, and its most frequent caller is `app/3` itself. Now `app/3` has 513 bytes, and V8 does not. This can be shown with V8's options (one run of `nrev`, called as `bench`):

| V8's options | Before | Collector alone, `collect: false` | Collector alone | Now, `collect: false` | Now |
|---|---:|---:|---:|---:|---:|
| none | 25,703 | 31,778 | 30,233 | 31,773 | 32,210 |
| `--wasm-inlining-max-size=400` | 31,850 | 31,858 | 30,312 | 31,851 | 32,297 |
| `--wasm-inlining-max-size=2000`, and a budget ten times as large | 24,092 | 24,034 | 23,417 | 24,069 | 23,697 |

If V8 inlines `app/3` in every version, or in none, no version needs more than 1.4% above the first column. So nothing in the generated code of `nrev` can be made cheaper to get the difference back. What would help is a loop in Mid: a clause whose last goal calls its own predicate could jump to the first block of the same function. Then no engine has to inline anything. That is an optimization for a ticket of its own.

A second effect is smaller and has no fixed sign. V8 also unrolls and peels loops, and it decides by the size of whole functions. While I built this, two modules of `nrev` that differed only in `$full`, which never ran, and in the numbers of some symbols gave +2% and +12%. With `--no-wasm-loop-unrolling` both gave +3%.

**Errors of arithmetic cost more than their tests.** The tests existed before; they led to `unreachable`. Now a function goes on behind a cold call, so the values that live there must survive it. The register allocator puts them into registers that every function must save for its caller, and the function saves these at its entry, on the hot path. On RV32 many predicates had no frame at all before. For `remove/3` of `primes`, x86-64 code saved one register at the entry before, and saves four now.

On the prototype I tried to keep these values in memory around the cold call, and to move the collector's call out of the entry (`sources/02-frames-aside.patch`). The second half is in the finished code now, as `$collect/n`. All numbers of this table are the prototype's:

| Program | RV32 cycles, the design | With the patch | x86-64 instructions, the design | With the patch |
|---|---:|---:|---:|---:|
| `nrev` | 1.022 | 1.016 | 29,584 | - |
| `tak` | - | - | 8,535,024 | 8,520,744 |
| `qsort` | 1.081 | 1.027 | 50,087 | 50,539 |
| `queens` | - | - | 5,602,617 | 5,652,568 |
| `deriv` | 1.008 | 1.005 | 9,056 | - |
| `primes` | 1.169 | 1.110 | 98,426 | 98,134 |

This helps on RV32. On x86-64 the instructions change by at most 1%, in both directions. It treats a symptom in one app. The right place is the backends: values that are live only across calls in cold blocks should be stored in those blocks, and the frame should be made there. Every compiler in this repository would gain. The guide proposes a ticket for that (Section 22) and leaves the app as it is.

## 16. Invariants

1. **Between two tests of the heap, at most `MARGIN` bytes are written.** Every entry of a predicate tests, and so does every return of a continuation that has written cells. `$ask` replaces the promise by one for a known size. Without it, terms overwrite environments, and answers are wrong.
2. **No SSA value holds an address across a collection.** The slow path passes the arguments to `$collect/n`, which stores them and enters the function again. A value that survives in a register would refer to the old place of a cell.
3. **The live words of every slot are exact.** One missing: a cell that is needed is overwritten. One too many without a value: the collector follows a number.
4. **Cells keep their order** (Section 7.7).
5. **A bit in the table means: this word exists after the collection, and it has been or will be corrected exactly once.**
6. **The blocks on the marking stack are marked before they are pushed.** This bounds the stack and makes marking end.
7. **Nothing in the side area leads to the heap, and nothing in the heap to the side area.** Only `$copy` breaks this for a moment, and puts everything back.
8. **`WORDS.error` is 0 exactly when no term is being thrown.** `'$thrown'` and `$no_more` read it.
9. **A `catch/3` catches if and only if its continuation is in the chain.**
10. **The query's variables are the first cells of the heap, in their order.** The host relies on it.
11. **`WORDS.findall` is the innermost `findall/3` in the chain of continuations**, except while a term is thrown. Everything in the side area belongs to one that runs, or is the term that is thrown.

## 17. Failure behaviour and defects

### 17.1 What a user sees

| What happens | Before | After |
|---|---|---|
| The heap is full of garbage | `unreachable` | The run goes on |
| The heap, the environments, the choice points or the side area are full | `unreachable`, or a wrong answer (Section 4.2) | `error(resource_error(memory), _)`, which `catch/3` takes |
| `X is a + 1`, `1 // 0`, 29 bits | `unreachable` | An error of Section 2.4 |
| `X is foo(1)` in a program | The compiler refuses it | An error when it runs |
| `catch/3`, `findall/3` | Unknown predicates | They work |
| A term nested 30,000 deep in its first argument is unified, on WebAssembly | `the run was stopped: Maximum call stack size exceeded` | The same (Section 8.2) |
| The areas together are larger than 1 GB | The compiler refuses | The same. The heap counts for more now: with its trail 7/3 of its size, plus 1/16 for bits and counts |

### 17.2 Three mistakes of the reference

The random comparison found three mistakes in the textbook's system, `logic/textbook/lib/05.js`:

- `findall/3` runs its goal in a goal list of its own that ends with `next: null`. The search for a catcher goes along `next`. So an error inside of `findall/3` passes by every `catch/3` around it: `catch(findall(X, throw(a), _), E, true)` ends with the error `a` instead of `E = a`.
- `throw/1` copies its term, errors of built-in predicates are not copied. They lose the values of their variables when the run goes back: `catch((G = 1, \+ (X, G)), 1, true)` ends with `type_error(callable, (X, _))` instead of `(X, 1)`.
- `findall/3` follows its third argument to the end of the list, and has no end if the list contains itself: `L = [a|L], findall(_, true, L)` runs forever (`scripts/13-reference-endless-list.ts`). One of about 1,150 random programs did this and blocked the whole run. The machine of this ticket answers `type_error(list, L)`.

All three are corrected in this ticket, in a commit of its own (`eca2379`), with tests in `logic/textbook/test`. The prototype had corrected the first two in its adapter `apps/prolog/test/reference.ts`; the adapter has no corrections any more. A term that contains itself is still nothing that the reference can copy, so such programs are not compared.

### 17.3 Defects of the trial

`scripts/02-trial-defects.ts` runs 18 programs on the trial (`sources/03-trial-defects.txt`):

| Defect | Seen as | Here |
|---|---|---|
| The marking stack has room for a quarter of the heap's cells, and cells are pushed one by one | A list of 100,000 elements in a heap of 1 MB: `unreachable` | Section 7.3 |
| The trail has an area of its own and no test | A loop with a cut in each step: `memory access out of bounds` | Section 7.3 |
| Full memory is not an error | `unreachable` for the heap and the side area | Section 8.1 |
| No collection before large requests | Garbage before a large `findall/3`: `unreachable` | Section 8.3 |
| `$copy` calls itself | A term nested 100,000 deep: `Maximum call stack size exceeded` | Section 9.2 |
| Terms that contain themselves | `findall/3` and `throw/1`: `unreachable` | Section 9.2 |
| Results between 28 and 32 bits | `unreachable` | Section 12.1 |
| `call(1)` | `existence_error(procedure, (-) / 0)` | `type_error(callable, 1)` |
| The stress test overwrites only freed cells of the heap | A wrong table of live words is not found | Section 21.2 |
| The heap is tested only at calls | Terms written while a recursion of 40,000 steps ends: the answer `no`, which is wrong. `main` has the same defect | Section 4.2 |

## 18. Decisions and alternatives

| Decision | Alternative | Why not |
|---|---|---|
| Mark and slide in place | Copy live cells to a second heap | Loses the order (Section 7.7), needs twice the memory |
| The slow path calls the predicate again | Save the call as a choice point (trial) | More code in every predicate, and a choice point that is not one |
| | `p/n ^`, a function for each predicate that collects and calls it | One more function for each predicate. `$collect/n` with the slot as a parameter needs one for each number of arguments |
| | The code of `$collect/n` in each predicate | Built first. Larger predicates, which V8 does not inline (Section 15.2) |
| Precise tables of live words | Treat every word of a frame as a root if it looks like an address | Words without a value look like addresses, and dead words keep garbage: a loop with a large dead list would fill the memory |
| | Write a constant to every word of an environment when it is made | Costs a store for each word in each call. Dead words still keep garbage |
| Marks beside the heap | A mark in each cell | No bit is free in 32 |
| | One word for each cell with its new address | Doubles the memory. `popcnt` finds the address from 1/16 of it |
| A stack for marking in the trail's area | Reverse the addresses on the way (Deutsch, Schorr, Waite) | Needs no stack, but writes every cell several times and is harder to test. A third of the heap as address space is cheap here. On a small machine it may be worth it later |
| One generation | Collect only young cells | Needs to know which old cells refer to young ones. The trail knows only those older than `hb`. Worth a ticket when a program spends its time in collections |
| Breadth-first copies | Recursion with a limit (step 5 of P4) | The limit would refuse terms that fit into memory |
| Copies relative to a base, brought back by adding a number | Copy again on the way back | Twice the work, and `$copy` would need to know two areas |
| `catch/3` notes the `findall/3` that it runs in | It notes the end of the side area | Loses answers that came later (Section 11) |
| | Look for a `findall/3` along the chain, between the error and the `catch/3` | The chain has it only while its goal runs. When the heap has no room for the answers, it does not |
| Find the catcher along the chain | Mark the choice point when the `catch/3` is left | The mark would have to be undone when the run goes back into the goal |
| | A register for the newest running `catch/3` | Every environment and choice point would have to save it |
| `$eval` gets the expression as a term | A table from places in the code to expressions | A second description of each expression. Building the term is code that exists |
| Full memory is an error of the program | Extend the area | The areas stand next to each other, and all addresses above would move. The option sets the size |
| Errors of arithmetic at run time only | The compiler refuses `X is foo + 1` | The standard says that it is an error only if it runs |

## 19. Interfaces

### 19.1 Options

```ts
export interface Options {
  heapBytes?: number;                    // 64 MB. Trail and marking stack get 4/3 of it
  envBytes?: number;                     // 16 MB
  choiceBytes?: number;                  // 16 MB
  sideBytes?: number;                    // NEW, 16 MB: answers of findall/3, thrown term
  collect?: boolean | 'stress';          // NEW, true. 'stress': Section 21.2
  first?: number;                        // NEW, 16384: cells before the first collection
  watch?: boolean;                       // NEW, for tests: call the import prolog.watch
  // trailBytes is gone: the trail cannot be larger than the heap
  heapTop, index, shallow, symbolBytes, dynamic, trace, library    // as before
}
```

`trailBytes` is removed without a replacement. A caller that sets it gets an error of the type checker. The public functions `prolog.open`, `query`, `compile`, `optimize`, `answers` and `trace` do not change. `Compiled.at` has the new areas and `collections`, the address of the number of collections, which tests and scripts read.

### 19.2 Inside

```ts
// machine.ts
export const G = { h: 0, hb: 1, tr: 2, e: 3, b: 4, cp: 5, goal: 6, max: 7 };
export const WORDS = { error: 16, noted: 20, side: 24, want: 28, collections: 32,
                       args: 64 };
export const CLAUSE = 60 << 10;          // the most bytes that one clause may write
export const MARGIN = 128 << 10;         // the most between two tests of the heap
/** Functions of the machine that a program has only if it calls them. */
export function library<T>(p: ProgramBuilder, rt: Runtime, functions):
  { f: T; define(key, body): void };

// collect.ts
export interface Slot { arity: number; live: number[]; raw: number[] }
export function slotTable(slots: ReadonlyMap<number, Slot>, count: number, base: number,
                          stress: boolean): Uint8Array;
/** collect: the function to define. query: number of the query's variables. full: $full */
export interface CollectorOptions { collect; query; full; first; stress; watch? }
export function collector(p, rt, at, options: CollectorOptions): void;

// side.ts
export interface Side { copy; throw; full; error; push; fetch; partial }   // functions
export function side(p, rt, at, symbols, catcher?: { slot: number; word: number }): Side;

// goals.ts gets  eval: (term) -> number, or WORDS.error is set     overflow: () -> 0
// clauses.ts gets  bounds(t): [least, greatest]  within(t)  has32(bounds)  isFunction(t)
```

The import for tests has seven numbers: `prolog.watch(phase, n, e, cp, b, tr, hb)`. Phase 0 is before the collection, 1 after marking, 2 after everything.

### 19.3 Files

| File | Lines before | What changes |
|---|---:|---|
| `src/collect.ts` | new, 265 | The collector and the table |
| `src/side.ts` | new, 185 | Copies, `$throw`, `$full` |
| `src/machine.ts` | 209 | Areas, options, `library` |
| `src/compile.ts` | 539 | `entry`, returns, live words, new goals in line, arithmetic |
| `src/goals.ts` | 154 | `$eval` with errors, `$body` asks for room |
| `src/clauses.ts` | 163 | Names of the new goals in line, bounds. `checkArithmetic` goes |
| `src/library.ts` | 83 | `catch/3`, `findall/3` |
| `src/trace.ts` | 24 | The place of the log |
| `test/collector.ts` | new, 83 | The collector once more, on the host's side |
| `test/random.ts`, `test/reference.ts` | | The generator makes the new predicates, and every program that is left out is counted with its reason; three corrections of the reference |

## 20. Steps

Each step ends with tests and a commit. P7 comes first, so that everything of P4 is tested with a collection at every call.

**P7**

1. **The heap at returns.** `CLAUSE`, `MARGIN` and the test before a return (Section 4.2). The test of Section 4.2 as a regression test. This is a correction of `main` and stands alone.
2. **Room for errors.** The side area, `$full` and `$error` with a `$throw` that always goes to the outermost choice point, as `throw/1` does today. Full areas give `resource_error(memory)`.
3. **The table.** `Slot`, `slotTable`, `info`. A test prints the table of the example and compares it with Section 6.2.
4. **Marking alone.** `max`, the slow path, phases 1 to 3 without early reset and without moving anything. `test/collector.ts` compares the marked cells after every call. This is the step in which mistakes in the table are found, and nothing else is in the way.
5. **Moving.** Early reset, counting, correcting, sliding, stress mode. `test/collector.ts` compares every address. The generator makes deeper recursions, and variables that only a later clause reads.
6. **Limits.** The next limit, `want`, `$body` with 2. The programs of `scripts/04-limits.ts` that belong to P7 become tests.
7. **Measure** size and speed, write the README and the diary.

**P4**

8. **`$copy`, `$fetch`, `throw/1`** on the side area, with terms that are deep, shared and contain themselves.
9. **`catch/3`**, with the states of Section 10.2 as tests.
10. **Arithmetic**: `$eval`, the cold blocks, `bounds`.
11. **`findall/3`**.
12. **The generator** gets `catch/3`, `throw/1` with terms, `findall/3` and arithmetic with errors. The conformance table: 17 rows of P4, from 114 to 131 of 210.
13. **Measure**, plant the mistakes of Section 21.3 again on the finished code, README, the count in `.gate.d/10-suites-packages.ts`, the packages P7 and P4 in the parent ticket.

### 20.1 What the finished code does differently

The steps were built in this order, with one commit each for steps 1 to 4, one for 5 and 6, and one for 8 to 11. These things differ from the prototype and from the design as it was reviewed:

| Part | Design | Finished code |
|---|---|---|
| Slow path of the heap test | In each predicate | `$collect/n`, one function for each number of arguments (Section 4.1) |
| Full memory, results beyond 28 bits | A call in a cold block, then `fail` | A transfer to `$no_room` or `$too_large` (Sections 8.1 and 12.1) |
| Symbol table | Always there | Only if a goal can be a term or the program computes. The test for it stayed as it was |
| `redo` after an error | Gives 2 again | `redo` and `start` clear the error first. After an error there are no more answers, as before the ticket |
| `trailBytes` | An option | Gone. The trail and the marking stack have room for the worst case |
| `rem` | Not in the design | One line in the fast code, one in `$eval`. It came up in the review |
| Conformance table | 131 of 210 | 132: the 17 rows of P4, and `X is -7 rem 2` |
| A `findall/3` in the side area | Two words; `catch/3` notes the end of the area | Four words; `catch/3` notes the `findall/3` (Section 11) |
| Parameters of `collector` | Eight, one after the other | One object, `CollectorOptions` |

## 21. Tests

### 21.1 What is compared with what

| Test | What it finds |
|---|---|
| Conformance table and goals with a stated answer | Meaning of the new predicates |
| Random programs against the textbook's system: answers, order, errors | Everything that the table did not think of |
| The same with `collect: 'stress'` | Missing roots, wrong live words, wrong order of phases |
| `test/collector.ts`: every collection against a second collector | Garbage that stays, and mistakes that have not yet led to a wrong answer |
| Programs at the limits, in 1 MB | Section 8 |
| Machine code and the interpreter | Differences between the engines |

### 21.2 Stress mode

`collect: 'stress'` collects at every call and at every return that has written cells. It also overwrites everything that the collector calls dead with `0x7ffffffc`, an address far outside of the memory: freed cells, dead words of environments, dead arguments of choice points, the free part of the trail, and the global `goal`. A program that reads such a word stops at once. Without this, a wrong table often stays unnoticed, because the old cell is still in its old place.

`test/collector.ts` is 83 lines of TypeScript that do the same work with sets and maps on a copy of the memory: a cell is needed if it can be reached, the order is `sort`, the new address is the index. It shares only the table of live words with the collector, and that is what the stress mode tests.

**No program may be left out in silence.** Until now `test/random.ts` skipped a program without a word when the engine ended with `out of bounds`. In the stress mode this is exactly what a missing root leads to. The new comparison accepts one reason on the side of the engine, a term that contains itself, and counts every program that it leaves out with the reason.

The finished code agrees with the reference on 2,087 of 2,100 random programs, and 4,954 collections agree with the host's collector (`scripts/06-random.ts`, `sources/12-random.txt`). The other 13 programs were left out, each with a reason in the file: the reference gives up, a term contains itself, or a run has no end.

| Mode | Engine | Seed | Programs without goals as terms | With them | Collections compared |
|---|---|---:|---:|---:|---:|
| watch | wasm | 302 | 195 of 200 | 199 of 200 | 4,678 |
| normal | wasm | 301 | 345 of 350 | 350 of 350 | - |
| few | wasm | 303 | 197 of 200 | 199 of 200 | 276 |
| stress | native | 304 | 159 of 160 | 160 of 160 | - |
| normal | native | 305 | 99 of 100 | 100 of 100 | - |
| stress | mid | 306 | 39 of 40 | 40 of 40 | - |

### 21.3 Do the tests find the mistakes?

**On the prototype**, `scripts/07-planted-mistakes.ts` left out one thing at a time and counted which tests noticed. There were 20 random programs of each kind, and 26 fixed programs that were written for these mistakes. "11 of 16" means that the comparison was ended after 16 programs, because three of them ran without an end and had to be stopped.

| Left out or changed | Random programs of 20 without goals as terms | of 20 with them | the same, each collection compared with the host's | Fixed programs |
|---|---:|---:|---:|---|
| nothing is wrong | 0 | 0 | 0 | none |
| root: the variables of the query | 2 | 11 | 12 | query, early reset, a copied term |
| root: the arguments of the call | 10 | 10 | 11 of 16 | arguments, choice point, ten arguments, second clause, third clause, late variable, reset, seen only from the choice point, early reset, an entry dropped in front of a choice point, an error in a test in front of a cut, left catch/3, catch/3 with two answers, two catch/3, a copied term |
| root: the environments of the call | 10 | 19 | 19 of 19 | query, environment, environment of a choice point, two chunks, late variable, bound since, reset, seen only from the choice point, early reset, an entry whose choice point is cut, a deep recursion that writes terms while it ends, left catch/3, catch/3 with two answers, two catch/3, a copied term |
| root: the arguments in choice points | 2 | 1 | 3 | choice point, second clause, third clause, reset, seen only from the choice point, early reset, a deep recursion that writes terms while it ends, left catch/3, catch/3 with two answers, two catch/3, a copied term |
| root: the environments of choice points | 6 | 6 | 4 of 19 | bound since, left catch/3 |
| root: arguments from the eighth on | 0 | 0 | 0 | ten arguments |
| live: a variable of the k-th chunk is missing if a later chunk has it too | 2 | 1 | 0 | two chunks, an entry whose choice point is cut |
| live: only the first clause that is left counts | 2 | 1 | 0 | third clause |
| live: words without a value are listed | 3 | 5 | 3 of 19 | two chunks, late variable, early reset, an entry whose choice point is cut |
| order: the trail before the call is marked | 0 | 0 | 1 | bound since |
| order: a choice point is marked before its part of the trail | 0 | 0 | 0 | reset, seen only from the choice point, early reset |
| order: H is replaced before the trail is looked at | 3 | 6 | 5 of 8 | bound since, reset, reset, seen only from the choice point, early reset, an entry dropped in front of a choice point, left catch/3 |
| an entry stays although its variable is younger than the choice point | 0 | 0 | 0 | an entry whose choice point is cut |
| a dropped entry does not reset its variable | 0 | 0 | 1 | bound since, reset, seen only from the choice point, early reset |
| H of the choice points stays | 0 | 0 | 3 | an entry dropped in front of a choice point, left catch/3, catch/3 with two answers, two catch/3 |
| HB stays | 0 | 0 | 3 | an entry dropped in front of a choice point, left catch/3, catch/3 with two answers, two catch/3 |
| TR of the choice points stays | 0 | 0 | 0 | an entry dropped in front of a choice point |
| a word of an environment is moved once for each way to it | 0 | 1 | 2 | left catch/3 |
| the heap is tested only where a predicate is called | 0 | 0 | 0 | a deep recursion that writes terms while it ends |
| catch/3: the newest choice point of a catch/3 counts, even if it has been left | 0 | 10 | 13 | a deep recursion that writes terms while it ends, left catch/3, catch/3 with two answers, catch/3 in a loop, two catch/3 |
| catch/3: its choice point stays when the goal has no other answer | 0 | 0 | 0 | catch/3 in a loop |
| catch/3: its choice point goes although the goal has other answers | 0 | 0 | 0 | left catch/3, catch/3 with two answers |
| catch/3: the term stays thrown | 0 | 0 | 1 | a deep recursion that writes terms while it ends, left catch/3, two catch/3 |
| the side area is not given back | 0 | 0 | 0 | findall/3 in a loop |
| a copy leaves its marks in the term | 0 | 0 | 0 | a copied term |
| arithmetic: an error in a test tries the next clause | 0 | 0 | 0 | an error in a test in front of a cut, error in a test |

Two things follow for the tests of this ticket:

- **Random programs are not enough.** Several mistakes are noticed by none of the 60. Random programs are small, they seldom make a deep recursion, and they seldom leave a variable that only a choice point can still read. For each row of the table there has to be a fixed program.
- **Answers are not enough.** Some mistakes only waste memory: a choice point that is marked before its trail, an entry that stays, `HB`. They show only when the memory is compared.

**On the finished code** this was repeated for 22 of now 34 mistakes with the app's own tests (`scripts/15-planted-in-the-app.ts`, `sources/17-planted-in-the-app.txt`). The run was ended before the others; for these the table above is all there is. Two things were wrong with the tests, and one with the design:

- A goal that finds no room for its body: no test failed when it gave up instead of beginning again. The program for it collected too early, so the goal had room.
- `'$ask'` in front of a thrown term: no test failed without it, because in all of them the heap had room. The term has to be older than the `catch/3`.
- While I looked for these programs I found that errors for full memory pile up (Section 8.1).

All three have a fixed program now, and each fails when the mistake is planted.

**One mistake was in the design, and no test or random program found it**: an error that is caught inside of a `findall/3` removed its answers (Section 11). The coordinator found it by reading the code. The random programs had 0 differences in 400 even after I put the shape into the places where a `findall/3` already stood, because such a list seldom reaches an answer of the program. Now every program has a predicate `s/1` with this shape, and its answer is always one of the program: with the mistake, each of 10 runs of 40 programs finds a difference.

 For each of the 22, at least one of the app's fixed tests fails.

### 21.4 Tests that change

On the prototype, 11 of the app's tests failed. I looked at each failure: all of them expected behaviour that this ticket changes on purpose. They have the new expectation now, and none was removed. The app had 82 tests before the ticket and has 99.

| Test | What it expected before |
|---|---|
| `conform`: the outcome of every question | The 17 rows of P4 are listed as missing |
| `programs`: arithmetic; full areas. `goals`: arithmetic in terms. `prolog`: the engine is closed | `unreachable` for wrong arithmetic and full memory |
| `link`: what the compiler has no code for. `programs`: what is refused | `foo/1 is not a function here` when the program is compiled |
| `control`: the symbols need their room only if a goal can be a term | The symbol table is left out in some programs. It still is, but no longer in a program that computes, because an error of arithmetic can name any functor |
| `reader`: the clauses of the textbook's reader | 43 clauses in the library, now 54 |
| `random-goals`: 20 programs on native | More answers than programs. The new generator makes more errors, so there are fewer answers. The test now asks for 0.6 answers and 0.05 errors for each program |

`trailBytes` was an option in six test files and in the message of `src/prolog.ts` for a run that was stopped.

## 22. Risks and open questions

**Risks**

- The table of live words is the most fragile part. Each later change to chunks or environments (P5, P6, P9) has to keep it right. The stress mode is the protection, so new predicates have to go into the random generator.
- `$copy` changes the source while it runs. An engine that is stopped in the middle, by a signal or by `close`, leaves it changed. Today nothing interrupts a run.

**Decided in the review, 2026-12-24.** (1) The app gets no special code for frames. A ticket for the backends is proposed to the user, and its author starts from `packages/backend/src/rv32/wrapsplit.ts`, which already keeps some paths free of a frame. (2) The textbook is corrected in a commit of its own, with tests. (3) Together with P5. (4) First in this ticket: `main` has had the defect since before phase 1, with the default sizes, too (`sources/07-heap-overrun-by-returns.txt` of CTK-LOGIC-002).

**Questions that were open for the review**

1. **The frame for cold blocks.** On RV32, `primes` is 15% slower. Proposal: a ticket for the backends (Section 15.2), and no special code in `apps/prolog`.
2. **The three mistakes of the textbook** (Section 17.2). Proposal: correct `logic/textbook/lib/05.js` in a commit of its own.
3. **`$unify`, `$eval` and `$body` call themselves.** With the marking stack's area there is now a place for a stack of their own, but a collection never runs at that time, so it is free. It would remove the limit of Section 8.2. Proposal: together with P5, which adds `copy_term/2`, `compare/3` and others with the same question.
4. **The heap test at returns is a defect on `main`.** Proposal: step 1 goes into the pull request of phase 1, or first into this one.

## 23. Reference

### 23.1 Mid, as far as it is used here

| What | Where |
|---|---|
| `mid.program({ mems, exports, globals })`, `declare`, `define`, `tableIndex`, `datas.push({ at, bytes })`, `importFunction` | `packages/mid/src/program.ts` |
| `MidControl`: `label(name, types, loop?)`, `goto`, `branch`, `branchOut`, `bind`, `seal`, `cold(body)` | `packages/mid/src/control.ts` |
| `'tail.call'`, `'tail.call_indirect'`, `'i32.popcnt'`, `'i32.add_overflow'` | `packages/mid/src/ir.ts`, `docs/` of `packages/mid` |
| `verifyMid`, `tk.std.verifySSA` | Run on every compiled program |

A label marked `cold` is laid out behind the other blocks. A loop's head has to be bound before the values of its next round are built, and sealed after the last jump to it.

### 23.2 Files

| File | What to read it for |
|---|---|
| `apps/prolog/src/machine.ts` | Areas, registers, `Emit` |
| `apps/prolog/src/compile.ts` | `entry`, `test`, `collecting`, `body`, `choose`, `save`, `retry`, `inline`, `number` |
| `apps/prolog/src/collect.ts` | Sections 6 and 7 |
| `apps/prolog/src/side.ts` | Sections 9 and 10 |
| `apps/prolog/src/goals.ts` | `$body`, `$row`, the symbol table |
| `apps/prolog/src/library.ts` | The predicates that are written in Prolog |
| `apps/prolog/test/collect.test.ts`, `errors.test.ts` | One fixed program for each root and each rule of this guide |
| `apps/prolog/test/collector.ts` | The collector once more, with sets and maps |
| `apps/prolog/test/random.ts` | The generator of programs, and the comparison |
| `logic/textbook/lib/05.js`, `10.js` | The reference; the book's own collector (Chapter 10) |
| `sources/01-prototype.patch` | The whole design as running code |

### 23.3 Commands

```sh
cd ttmp/2026/12/24/CTK-PROLOG-002--prolog-garbage-collection-and-errors-that-a-program-can-catch
run() { node --conditions=ctk-source --stack-size=4000 "$@"; }
run scripts/08-example.ts                  # every value of the examples
run scripts/06-random.ts watch 1 100       # random programs, every collection compared
run scripts/04-limits.ts native            # Section 8.2
run scripts/16-before-and-after.ts native  # Section 15.2; also size, wasm, rv32, time
npm test -w apps/prolog                    # in the root of the repository

# Section 21.3, about 40 minutes for each third
BASE=HEAD PATCH=none scripts/00-prototype.sh /some/new/dir && cd /some/new/dir
run p7/15-planted-in-the-app.ts 25 0/3
```

### 23.4 Outputs

| File | What it is |
|---|---|
| [01-brief.md](../sources/01-brief.md) | The coordinator's brief |
| [01-prototype.patch](../sources/01-prototype.patch) | The prototype of the whole design, against `0fcee33` |
| [02-frames-aside.patch](../sources/02-frames-aside.patch) | On top of it: values of cold calls in memory, and the collection of an entry in its own function. Measured and left out |
| [02-native-tak.txt](../sources/02-native-tak.txt) | `tak` in machine code before and after CTK-PROLOG-001 |
| [03-trial-defects.txt](../sources/03-trial-defects.txt) | 18 programs on the trial |
| [04-example.txt](../sources/04-example.txt) | Memory of the examples |
| [05-returns.txt](../sources/05-returns.txt) | The heap at returns, before and after |
| [06-first.txt](../sources/06-first.txt) | The option `first` |
| [07-limits-wasm.txt](../sources/07-limits-wasm.txt) | 25 programs at the limits, WebAssembly |
| [08-limits-native.txt](../sources/08-limits-native.txt) | The same as machine code |
| [09-depth.txt](../sources/09-depth.txt) | Depth of terms for the functions that call themselves |
| [10-size.txt](../sources/10-size.txt) | Bytes of the seven programs |
| [11-rv32.txt](../sources/11-rv32.txt) | RV32: random programs and cycles |
| [12-random.txt](../sources/12-random.txt) | Random programs against the reference |
| [13-planted-mistakes.txt](../sources/13-planted-mistakes.txt) | Which tests noticed which mistake in the prototype |
| [14-cost-native.txt](../sources/14-cost-native.txt) | The prototype: cycles of the seven programs as machine code, for the design and for the patch |
| [15-cost-wasm.txt](../sources/15-cost-wasm.txt) | The prototype: instructions of the seven programs as WebAssembly |
| [16-cost.txt](../sources/16-cost.txt) | The finished code: size, instructions and RV32 cycles of five versions |
| [17-planted-in-the-app.txt](../sources/17-planted-in-the-app.txt) | Which of the app's tests notice which mistake |
| [prolog-002-speed.md](../sources/prolog-002-speed.md) | Times on uu, before and now (r12444) |
| [18-iso-errors-and-long-runs.txt](../sources/18-iso-errors-and-long-runs.txt) | The coordinator's check of the finished code |
| [versions](../sources/versions) | The app before the ticket (`0fcee33`) and with the collector alone (`4a5192a`), for `16-before-and-after.ts` |
