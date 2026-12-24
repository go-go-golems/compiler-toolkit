---
Title: 'Prolog clauses that change: design and implementation guide'
Ticket: CTK-PROLOG-003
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
      Note: The goals of the store in line, and the start of a run
    - Path: repo://apps/prolog/src/library.ts
      Note: assertz/1, retract/1, clause/2 and the others as clauses
    - Path: repo://apps/prolog/src/link.ts
      Note: Which predicates are compiled and which are stored
    - Path: repo://apps/prolog/src/side.ts
      Note: $copy, with which a clause gets out of the heap
    - Path: repo://apps/prolog/src/store.ts
      Note: The store, new in this ticket
    - Path: repo://logic/textbook/lib/09.js
      Note: The reference, a machine with clauses that change
ExternalSources: []
Summary: 'The design of package P6: a store for clauses outside of the heap, two time stamps for each clause, a stack of the calls that are still reading, by which a removed clause is given back as soon as nobody can read it, and memory that is joined again.'
LastUpdated: 2026-12-24T14:00:00-05:00
WhatFor: To understand and build assertz/1, retract/1, clause/2, abolish/1 and dynamic/1 in apps/prolog.
WhenToUse: Before changing the store, and before P9 (tables), which will use it.
---

# Clauses that change

Analysis, design and implementation guide for part B of ticket CTK-PROLOG-003 (package P6 of the roadmap CTK-LOGIC-002).

This guide is written for somebody who knows TypeScript and has seen neither Prolog nor this repository. Sections 1 to 3 say what is to be built and repeat what is needed from the earlier guides. Sections 4 to 9 are the design. Sections 10 to 16 are for the person who builds it: how it fits together with part A, invariants, failures, decisions, interfaces, steps and tests.

## 1. The task

`apps/prolog` compiles a Prolog program and a query to one program in **Mid**, the intermediate language of this repository, and the backends turn that into WebAssembly, machine code or RISC-V code. Until now the clauses of a program are fixed when it is compiled. A Prolog program may also change them while it runs:

```prolog
:- dynamic(count/1).
count(0).
next(N) :- retract(count(M)), N is M + 1, assertz(count(N)).
```

`next(N)` removes the clause `count(0)`, adds `count(1)` and answers `N = 1`. This is how a Prolog program keeps a value that has to survive going back to an earlier choice.

| Predicate | What it does |
| --- | --- |
| `dynamic(p/1)` | From now on `p/1` may change. As a directive in the text, or as a goal |
| `assertz(C)`, `asserta(C)` | Add a copy of the clause C behind or in front of the others of its predicate |
| `retract(C)` | Remove the first clause that can be made equal to C. On going back, remove the next one |
| `retractall(H)` | Remove all clauses whose head can be made equal to H |
| `abolish(p/1)` | Remove all clauses, and the predicate itself |
| `clause(H, B)` | Read the clauses whose head and body can be made equal to H and B |

Today the directive `dynamic` means only that a predicate may have no clauses. None of the other names exists.

**Done when** (from the work package):

- Random programs that change themselves agree with the textbook's machine.
- A million additions and removals take the same time per step throughout.
- The kind of the first argument in each record halves the time for reversing 30 elements with stored clauses (in the trial from 170 to 65 µs).

## 2. Three rules of the language

**A call sees the clauses that existed when it began.** Take `p(X), Y is X + 1, assertz(p(Y)), fail`. Every answer of `p(X)` adds a clause. If the call that is still running saw the new clauses, it would never end. The standard calls this the logical view of an update. It holds for removals, too: a call goes on to a clause that has been removed since the call began.

**A predicate is static or dynamic.** A static predicate is one that the program text defines without declaring it, or one that is built in. Only dynamic ones can be changed or read by `clause/2`. Otherwise the error is `permission_error(modify, static_procedure, p/1)` or `permission_error(access, private_procedure, p/1)`. `assertz/1` with a name that nobody has declared makes a new dynamic predicate. A call of a predicate that does not exist is `existence_error(procedure, p/1)`, while a call of a dynamic predicate without clauses only fails.

**A body is a term first and a goal later.** `assertz((p(X) :- X))` turns the variable in the place of a goal into `call(X)`, and `clause(p(A), B)` answers `B = call(A)`. A number in the place of a goal is `type_error(callable, …)` at once, not when the clause runs. A cut in a stored body ends the clauses of its own predicate.

The textbook's machine of Chapter 9 (`logic/textbook/lib/09.js`) has all of these predicates except `abolish/1`, and it is the reference. `scripts/31-reference.ts` prints its outcome for 50 goals, and Section 12 says where this design differs from it.

## 3. The machine, as far as it is needed

| What | Where it stands |
| --- | --- |
| **Cells.** A term is a 32-bit word. The two lowest bits say what it is: 00 an address (a variable), 01 a structure, 10 a list cell, 11 a constant. A variable without a value contains its own address | `src/cells.ts` |
| **The heap** holds all terms. A garbage collector slides them together, so an address in the heap can change at every call | `src/collect.ts` |
| **A choice point** is a frame on its own stack: what is needed to try the next clause. The register `B` points to the newest one. Its word `alt` is the table slot of the code that goes on | `CHOICE` in `src/machine.ts` |
| **A cut** sets `B` to an older choice point. The frames above are gone, and nobody is told. An error that is caught does the same | `cut` in `src/compile.ts`, `unwind` in `src/side.ts` |
| **The side area** holds what must survive going back: the answers of `findall/3` and a term that is thrown. `$copy(term)` writes a term there such that all addresses in the copy lead into the copy. It comes back into the heap by adding one number to every address | `src/side.ts` |
| **A goal that is a term** is run by the library: `$body` checks it and turns variables into `call(X)`, `$goal(G, B)` walks through the control constructs with the cut barrier B, and `$run(G)` jumps through the symbol table | `src/library.ts`, `src/goals.ts` |
| **The symbol table** has a row of 16 bytes for each name with each number of arguments. The number of the row is in every cell that names it. The first word of a row is the table slot of the function that runs a goal of this name | `SYM` in `src/goals.ts` |
| **Goals in line.** The library's clauses contain goals such as `'$body'(H, G)` that are no calls: the compiler puts code of its own there | `inline` in `src/compile.ts` |

Two facts matter for the design below. First, the choice stack is in the order of time: a frame that lies deeper began earlier. Second, each word of the choice stack below `B` belongs to exactly one frame, because the frames stand one behind the other and each writes all its words.

## 4. What is compiled, and what is stored

### 4.1 Nothing is compiled for a dynamic predicate

The implementation guide of the roadmap (its Section 14) gives each dynamic predicate a compiled clause, `n(X) :- '$barrier'(B), clause(n(X), Body), '$goal'(Body, B)`. This design does without it. The linker replaces the call `n(X)` in a compiled clause by `'$stored'(n(X))`, and one library predicate serves all of them:

```prolog
'$stored'(G) :- '$first'(G, R, T), !, '$barrier'(B), '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).
'$stored'(G) :- '$changes'(G), !, fail.                           % it can change, and has no clause for this goal
'$stored'(G) :- '$none'(G).                                       % throws the existence_error
```

The compiled clause would build the term `n(X)` as well, so nothing is lost. The gain is that a predicate which appears at run time is no special case. `$run(G)` finds the slot of `$stored/1` in the row of every name that is not static, and the goal is there already.

| The predicate of a goal | In a compiled clause | `$run(G)` |
| --- | --- | --- |
| is static | a jump to its function | the slot of its function |
| is dynamic, or is not defined | `'$stored'(G)` | the slot of `$stored/1` |

### 4.2 When does a program have a store?

The linker knows which goals a program can reach. If none of them reads or changes the store, dynamic predicates are compiled like all others, as today, and the program has no store, no code for it and no areas. Otherwise the linker runs a second time and leaves the dynamic predicates out. Their clauses become the first contents of the store.

```
link(clauses, goals):
    first = reach(everything is compiled)
    if first reaches no goal of the store: return first
    return reach(dynamic and unknown predicates are stored)
```

**A program that makes names.** Part A compiles every predicate, the library's included, if a program makes names and also runs terms as goals, because it can put together the name of any of them. `assertz/1` is one of them, so such a program has a store, and its dynamic predicates are stored.

The second pass reaches everything that the first one reaches. A stored body can call whatever its names say, so all names in the clauses of dynamic predicates count as mentioned, and `$run` is there. A program without these goals has no store, no areas for it and no function of it. `scripts/33-programs-without-changes.ts` compared the seven programs of the last ticket once, byte for byte, as a check while building; it is no test of the suite. Two are the same, and five have seven bytes more, because `$copy` has a second parameter now, and errors of arithmetic use it.

### 4.3 A predicate that no compiled clause mentions

CTK-PROLOG-001 compiles the static predicates whose names occur in some term of the compiled clauses, because a goal can only be made of such names. A stored body is such a term. So if its predicate exists, it is compiled. The names in the store's first clauses are counted, too. With goals that make new names, every predicate of the program is compiled, and this covers stored bodies as well.

**Functions, too.** `$eval` contains only the arithmetic functions whose names occur in the program. `f(max(1, 2)).` in a dynamic predicate can be the only place with `max`. So the compiler writes the image of the store before it makes any code, and the symbols of stored clauses are known then.

`assertz(new(1))`, where nobody has declared `new/1`, finds the row of `new/1`, because the functor is in the term. It makes the predicate dynamic. A compiled clause that calls `new(X)` contains `'$stored'(new(X))`, so it finds the clause. Before the `assertz/1` the same call throws `existence_error`.

### 4.4 A row for each predicate: `PROC`

The store needs four words for each predicate. They stand in an area of their own, with one entry for each row of the symbol table, at the same distance from its beginning. So the address of an entry is the address of the row plus a constant, and the symbol table keeps its form.

```
PROC   0 kind     0: unknown, 1: dynamic, 2: static
       4 first    the first clause that has not been removed, or 0
       8 last     the last record of the list, removed or not, or 0
      12 reader   the newest call that can still come back for more clauses, or 0
```

An entry of zeros is a predicate that nobody knows, so a new row needs no work. The rows that a run has made stay in the symbol table when the same engine begins again, because names are never given back. What the store knows about them must go: `start` copies the first entries back, and writes zeros over all behind them. The compiler writes `kind` 2 for every predicate that the program defines without `dynamic`, and for every one of the library. Each of them gets a row for this, also if no term of the program has its name: `dynamic(atom/1)` has to find out that it may not do that.

## 5. The store

### 5.1 Records

```
REC    0 size     bytes of the block, + 1 if it is used
       4 left     the block in front of this one in memory, or 0
       8 next     the next record of the predicate, or 0
      12 prev     the one before, or 0
      16 born     64 bits
      24 died     64 bits, all ones: the clause is there
      32 key      the kind of the first argument, or 0
      36 proc     the address of its PROC
      40 wait     the next record that waits for the same call
      44 bytes    the size of the copy
      48 head     a cell
      52 body     a cell
      56 …        the blocks of the two terms
```

From word 48 on the record is what `$copy` makes: every address in it leads into it. For `count(5)` the copy has four words, the two cells and the block `count/1, 5`, and the record has 64 bytes.

**No reference into the heap.** `$copy` follows every address and writes the copy of what it finds. A variable without a value becomes a cell of the copy. So a record contains constants and addresses inside itself. The collector does not know the store, and it does not have to: no root leads there, and nothing there leads into the heap. The other direction, from the heap into the store, exists only as numbers. The library keeps the address of a record as an integer, as it does with barriers. Records do not move.

### 5.2 Adding a clause

```
$insert(head, body, atEnd):                     // head is callable, body has been through $body
    s = $copy([head | body])                    // at the end of the side area; full: resource_error
    n = its size; the side area ends at s again
    r = $allocate(48 + n)
    if there is no room: settle(), and once more; still none: resource_error
    move the copy to r + 48 and add the distance to each address
    proc = the PROC of the head's row;  proc.kind = 1
    now += 1;  r.born = now;  r.died = never;  r.key = key(head)
    link r into the list
```

The copy goes through the side area because its size is not known before. Moving it costs one addition for each cell. Everything that can fail comes before the first change of the predicate, so a clause is there completely or not at all. After an error the side area ends where it ended before, and the answers of a `findall/3` that is running are not touched.

The library asks before it whether the predicate is static.

`asserta/1` puts the record directly in front of `proc.first`. `assertz/1` puts it behind `proc.last`. Section 6.3 says why these two places are right.

### 5.3 Memory for records

Sizes differ from clause to clause, and a program can remove what it wants. If a program first fills the store with small clauses, removes them and then adds large ones, the memory of the small ones has to be joined again. Therefore the store is a sequence of **blocks** without gaps. Each knows its size and the block to its left, so both neighbours of a block are found at once:

- `$release(block)` joins the block with its free neighbours. Two free blocks never stand side by side.
- A free block is in a list with the others of its size class. Class k has the sizes from 2^k to 2^(k+1) - 1. A word has a bit for each class that is not empty.
- `$allocate(n)` looks at the first block of its own class, and then takes the first block of the next larger class that is not empty, where every block is large enough. What is left over becomes a free block. Only if there is no larger one does it look at all blocks of its own class.

Each of the two functions takes a fixed number of steps, except for that last search. It runs when the store is almost full, before the error is thrown. If it finds nothing, there is no free block of that size.

At the start there is the image of the program's own clauses, and one free block behind it.

### 5.4 The beginning of a run

The compiler writes the image of the store and of the entries `PROC` as data behind all areas. `start` copies both to their places. It cannot use them in place, because a run changes them and `bench` begins the same query again and again. The first clauses have `born` 0, and the counter begins at 0.

## 6. Which clauses a call sees

### 6.1 Two stamps and a counter

A counter `now` grows by one with each change. A clause notes the change that added it (`born`) and the one that removed it (`died`). A call notes the counter when it begins, and it sees a clause if `born <= now < died`:

| Event | Counter | What the call sees |
| --- | --- | --- |
| `assertz(n(1))`, born 1 | 1 | |
| `assertz(n(2))`, born 2 | 2 | |
| a call begins and notes 2 | 2 | `n(1)`, `n(2)` |
| `assertz(n(3))`, born 3 | 3 | the same: 3 is later than 2 |
| `retract(n(2))`, died 4 | 4 | the same: 2 is before 4. A new call sees `n(1)`, `n(3)` |

**The last value of the counter.** A cell has 28 bits for a number. At ten million changes in a second it would be used up after 27 seconds, and a program that runs for a long time is what the collector was built for. So the stamps have 64 bits, and the last value is never reached: at that speed it takes 58,000 years. The call's number is not a cell. It stands in the reader's entry, which comes next.

### 6.2 The library's loop

```prolog
'$run_clause'(0, R, _, G, B) :- !, '$fetch'(R, G, Body), '$goal'(Body, B).
'$run_clause'(_, R, T, G, B) :- '$open'(T), '$fetch'(R, G, Body), '$goal'(Body, B).
'$run_clause'(R, _, T, G, B) :- '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).
```

The arguments are the next record that the call can use, or 0; the record that is used now, R; the entry of the reader, T; the goal; and the barrier for a cut in the body. The loop looks for the next record before it uses R. So behind the last clause there is no choice point: the first argument 0 chooses the first clause of the loop. `clause/2` and `retract/1` have the same loop with the name `$read_clause`. It gives the body and the record to its caller and runs nothing.

`$next` also asks for room in the heap for the copy of R. The call of the loop that follows is where the collection runs, if one is needed (Section 8.3 of the guide of CTK-PROLOG-002). `$fetch(R, H, B)` then moves the copy into the heap and unifies its two cells with H and B.

### 6.3 Which calls are still reading?

A removed clause must stay as long as a call can come back for it. The hard part is to know when that has ended, because a choice point can vanish without a word: by a cut, by an error, or because the host stops asking. Walking through all choice points finds the calls, but it costs time for each frame of the stack.

This design keeps a second stack, the **readers**. Each entry is a call that has left a choice point in the library's loop:

```
READER  0 now      64 bits: the counter when the call began
        8 choice   the address of its choice point
       12 alt      what the word `alt` of that choice point is
       16 proc     the predicate that it reads
       20 before   the next older reader of the same predicate, or 0
       24 jump     an even older one, for searching (Section 6.4)
       28 depth    how many readers of the predicate there are up to this one
       32 waiting  removed clauses that are given back when this call is gone
```

**An entry is over** if its choice point is gone, and that can be seen: either `choice` is above `B`, or the word at `choice` is not `alt` any more. A call that is still reading always passes both tests, because its choice point is where it was. That is the direction which has to be exact: what a call can still read is never given back. In the other direction there is one accident. Another frame can stand at this place now, and an argument in it can be an atom or a number whose cell is by chance the same number as the slot. Then the entry stays until `B` goes below it, and the clauses that wait for it go later than they could.

**The entries that are over stand at the top.** Choice points vanish from the top, and entries are made in the same order. So this loop finds all of them, and each entry is removed once:

```
settle():
    while the top entry e is over:
        remove e;  e.proc.reader = e.before
        for each record r in e.waiting: take r out of its list; $release(r)
```

`$first` and `$erase` call `settle`, and so does `$insert` when it finds no room. The other goals of the loop:

```
$first(goal) -> record, T:
    proc = the PROC of the goal; fail if the goal is no atom or structure, or the predicate is not dynamic
    settle()
    T = the first free entry;  T.now = now;  T.proc = proc            // not yet a reader
    record = the first one from proc.first on that T.now sees and whose key can match; or fail

$next(R, T, goal) -> N:
    N = the first one behind R that T.now sees and whose key can match; or 0

$open(T):                                       // the newest choice point is the one of this call
    if T is the first free entry: push T, with before = proc.reader
    // else the same call goes on with its next clause and keeps its entry. The entries above it are over, and the next settle() finds them
    T.choice = B;  T.alt = the word alt of that choice point
```

If the call goes on with its next clause, it keeps its entry. This is not only faster. The record that it reads next may be in the list `waiting` of this very entry. `settle` would give it back just before `$fetch` reads it. Between the moment when the loop leaves its choice point and the `$fetch` behind it, nothing calls `settle`.

### 6.4 Removing a clause

```
$erase(r):
    if r.died is not "never": return             // somebody else was faster
    now += 1;  r.died = now
    if proc.first = r: proc.first = the next record that has not been removed, or 0
    settle()
    x = proc.reader
    if x = 0 or x.now < r.born: take r out of its list; $release(r); return
    while there is an older reader of the predicate with now >= r.born: x = that one
    put r into x.waiting
```

**Why this is right.** All calls that run now have noted a number below `r.died`, because `r.died` is the newest number there is. So a call can read `r` exactly if its number is at least `r.born`. The numbers grow towards the top of the stack. Therefore the calls that can read `r` are the newest ones of the predicate, up to some oldest one, x. Entries go away from the top, so x is the last of them to go, and then `r` can go, too. Later calls have larger numbers and never see it.

**No reader, no waiting.** In the loop of a million changes, `retract(count(M))` finds one clause and leaves no choice point. There is no reader, the record is given back at once, and the next `assertz/1` takes the same block. The list never has more than one record.

**The search for x** walks along `before`. If a thousand calls of the predicate are open, that is a thousand steps, and a program that empties a list of clauses with `loop :- retract(p(X)), use(X), loop.` leaves one call open for each clause. So each entry has a second link, `jump`, that skips many readers. It is chosen when the entry is made:

```
e.before = b = proc.reader
j = b.jump
e.jump = j.jump  if  b.depth - j.depth = j.depth - j.jump.depth,  else  b
```

With it the search takes a number of steps that grows with the logarithm: from x go to `jump` if it still has `now >= r.born`, otherwise to `before` if that one has, otherwise stop. The method is from E. W. Myers, "An applicative random-access stack" (1983). `scripts/30-reader-stack.mjs` counts at most 55 steps for a million open calls.

**What stands in front of `first`.** In the same program all removed clauses stand at the beginning of the list, and each new call would walk over them. So `first` leads to the first clause that has not been removed. The records in front of it stay linked, because calls that stand there have to find their way on. A new call never needs them. `asserta/1` puts its record directly in front of `first`. For the calls that stand further in front it is not visible, and they pass over it.

Removed clauses in the middle stay in the way of new calls until they are given back. Each of them was there when a call began that is still open.

**The model.** `scripts/30-reader-stack.mjs` has this design in JavaScript, next to a model in which each call simply has a list of what it has to read. 2,000 random runs with 120,000 calls, 11,000 cuts and 144,000 removals agree: the calls read the same clauses, no record is read after it was given back, and at every step each record that no call can read has been given back.

### 6.5 What a removal costs

| Work | When | Cost |
| --- | --- | --- |
| Stamps, list, `$release` | each removal | fixed |
| `settle` | each removal and each call | an entry is removed once, so it is paid by the call that made it |
| The search for x | only if a call is open that sees the clause | the logarithm of the open calls of this predicate |
| A clause that waits | when x goes | fixed |

Memory: the store has the clauses that exist now, and those that existed when a call began that is still open.

## 7. The kind of the first argument

A call `app([1,2], L, R)` can use only clauses whose first argument is a list or a variable. `key` in the record says what it is: the cell itself for a constant, the functor for a structure, the number 2 for a list, and 0 for a variable or for a predicate without arguments. `$first` and `$next` compute the same number for the goal and pass over a record if both numbers are not 0 and differ.

This saves the copy and the unification of a clause that cannot match. More important, a call whose other clauses cannot match leaves no choice point, so the memory of the goals before it can be collected, and removed clauses do not wait for it.

It does not save the walk. A predicate with 10,000 facts and a call with a known first argument looks at 10,000 records. A hash table over `key` would be the next step (the textbook's Chapter 9 makes one when a call needs it). No package needs it yet; P9 will. It is on the list of open points.

## 8. The predicates

```prolog
clause(H, B) :- integer(B), !, '$head'(H), '$may'(callable, B).
clause(H, B) :- '$first'(H, R, T), !, '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, _).
clause(H, _) :- '$head'(H), '$static'(H), '$fixed'(access, private_procedure, H).

asserta(C) :- '$clause'(C, H, B), '$add_clause'(B, H, 0).
assertz(C) :- '$clause'(C, H, B), '$add_clause'(B, H, 1).
'$add_clause'(B, H, Z) :- '$body'(G, B), '$put_clause'(G, H, Z).
'$put_clause'('$wrong'(G), _, _) :- !, throw(error(type_error(callable, G), _)).
'$put_clause'(_, H, _) :- '$static'(H), !, '$fixed'(modify, static_procedure, H).
'$put_clause'(G, H, Z) :- '$insert'(H, G, Z).

retract(C) :- '$clause'(C, H, B), '$retract'(H, B).
'$retract'(H, B) :- '$first'(H, R, T), !, '$next'(R, T, H, N), '$read_clause'(N, R, T, H, B, F), '$erase'(F).
'$retract'(H, _) :- '$static'(H), '$fixed'(modify, static_procedure, H).

retractall(H) :- '$head'(H), '$retractall'(H).
'$retractall'(H) :- '$retract'(H, _), fail.
'$retractall'(H) :- '$declare'(H).
```

`'$clause'(C, H, B)` takes a clause apart, gives the body `true` to a fact, and throws the errors of a head that is a variable or a number. `'$fixed'(Action, Type, H)` throws the `permission_error`.

**When is a body converted?** Once, in `$add_clause`, by the same `$body` that `call/1` uses. It copies the control constructs, writes `call(X)` for a variable, and finds a number in the place of a goal. The store has the converted body. So a call of a stored clause goes directly to `$goal`, and `clause/2` gives back the converted body. The standard asks for the same. The bodies of the program text are converted by the compiler when it writes the image. There is one difference: the reader of the text makes a list of the goals of a clause, so for `p :- (a, b), c.` in the text `clause(p, B)` gives `(a, (b, c))`. A clause that `assertz/1` adds keeps the form of its body.

**A cut** in a stored body arrives at `$goal(!, B)` with the barrier that `$stored` took at its beginning. That is the choice point in front of the call, so the cut removes the choice point of the loop, and with it the other clauses of this predicate and nothing else.

**`abolish(p/1)`** removes each clause with `$erase` and sets `kind` to 0. Calls that are still reading keep what they see.

**`dynamic/1` as a goal** and `abolish/1` take `Name/Arity`; `dynamic/1` also takes a conjunction or a list of them. `functor/3` of part A makes a goal with this name and new variables from them, and a row if there is none. It also throws the errors for the number.

## 9. Questions from outside

**Between two queries.** Each query of `prolog.open(…)` is compiled for itself and has an engine with a memory of its own. So each run begins with the clauses of the text, and what it changes is gone when it is closed. Two queries that are open at the same time do not see each other's changes. This keeps the interface as it is: a program is a value, and asking the same question twice gives the same answers.

**The next answer of the same run** (`redo`) goes on in the same memory and sees all changes, because changes are not taken back when a program goes back. **A query that is given up** is closed, and its engine and memory go.

A user who wants to keep a database from one query to the next asks one query that does everything, or reads the clauses out at the end with `findall(H-B, clause(H, B), L)`. A Prolog prompt, in which `assertz(p(1)).` works on the next line, needs one compiled program that takes goals as terms from the host. That is possible with the pieces of this ticket and part A (`call/1` on a term that the host writes into the heap), and it is not part of the ticket.

## 10. How this part fits together with part A

The two halves of this ticket were built at the same time, and then merged. These are the places where they touch. The tests are in `test/store.test.ts`.

| Place | What holds | Test |
| --- | --- | --- |
| The slot in a new row | `$symbol` and `$atom` write one slot into every new row. `compile.ts` chooses it: that of `$stored/1` in a program with a store, otherwise that of `$none/1` | a run forgets … |
| The entry `PROC` of a new row | Zero means "unknown", and the memory is zero when a run begins for the first time. A second `start` finds the rows of the first one, and writes zeros over their entries (Section 4.4). It finds them by `nextRow`. So a host that puts the symbol table and `nextRow` back must put the entries back, too: the areas from `symbols` to `heap` and from `procs` to `store`. Only `test/together.ts` does this | a run forgets … |
| `dynamic/1` and `abolish/1` with a name that is computed | They use `functor/3` | a clause with names … |
| A stored clause with a name that the run has made | An atom is the number of its row, and rows do not move. So a copy needs no change when texts are added | a clause with names … |
| Names at run time and permission errors | `kind` 2 is written for each static predicate, and each has a row, so `$symbol` finds it and makes no second one | a stored clause and … |
| A predicate that a program can define itself, such as `append/3` | With `:- dynamic(append/3)` it belongs to the program, and the library's clauses are left out. Otherwise it is static like all others | a stored clause and … |
| Goals that are code in line, `DIRECT` | A stored body has the goal as it was written, because the image is made from the clauses of the text and not from what the linker makes of them. `$run` calls the library's predicate of the same name | a stored clause and … |
| Arithmetic functions | The image is made first (Section 4.3) | a stored clause and … |
| `$body` | It uses the work stack. If the heap has no room, the predicate that is being compiled is called again, whatever it is | a large clause … |

**The goals of the store are not rows of `DIRECT`.** `$first`, `$next` and `$fetch` give several results or ask for room, so they need code of their own in any case. For the others a row each and two more functions would take the place of five lines.

`current_op/3` and `current_prolog_flag/2`, which part A leaves to this one, can be written with `$first` and `$read_clause` over a table that the compiler puts into the store. They are not built here.

## 11. Invariants

1. Every address in the copy of a record leads into the same record. No word of the store or of the readers leads into the heap.
2. The blocks of the store stand one behind the other without gaps, `left` is right in each, two free blocks are never neighbours, and the lists of the size classes contain exactly the free blocks.
3. The list of a predicate contains each of its records that is not free, in the order of the clauses. `first` is the first one with `died` = never.
4. Entries of the readers that are over stand only at the top, and `settle` removes them (with the one accident of Section 6.3).
5. For each predicate, `reader` and the links `before` lead through exactly its entries, from new to old, and `now` never grows on the way.
6. A record with `died` is in exactly one list `waiting`, or it is being given back.
7. Between the choice point of the loop and the `$fetch` behind it, nothing calls `settle`.
8. The area of the readers cannot run over: an entry has 40 bytes, and the frame of the loop's choice point has 44 or 48.
9. `$erase` looks at `died` before it calls `settle`. In `retract(p(X)), retract(p(3)), fail` the first goal comes back and arrives at `p(3)`, which the second one has removed. The record waits only for the reader of this very call, and that has just ended. `settle` gives it back, and `died` would then be read in a free block.
10. The loop finds N before anything of R is used, and `$open` runs before the body of R. What protects N while the body runs is the entry of this call. The code runs `$open` before `$fetch`, too, but nothing depends on that: between the two nothing is given back, and if `$fetch` fails, no goal has run when the call comes back.

11. When a run begins, the entry `PROC` of a row that is not in the image is zero.

A function of the tests, `test/store.ts`, reads the memory of an engine and checks 1 to 6.

**A mistake for each of the last three.** `scripts/34-planted-mistakes.ts` changes one thing at a time in a copy of the app. Its output is `sources/34-planted-mistakes.txt`, with the commit for each result. All of these commits are from before the second merge, in which the tests got their present form.

| Mistake | First random program of 200 that shows it | Tests that fail |
| --- | --- | --- |
| 9: `$erase` begins with `settle` | none; with a collection at every call the sixth one | a call sees … |
| 10: `$next` runs when the call comes back | 47 | a call sees …, no clause is kept …, a large clause … |
| 10: `$open` runs when the call comes back | 34 | a call sees …, no clause is kept …, a loop that changes … |
| 11: `start` leaves the entries of names that the last run has made | none, because these programs make no names | a run forgets … |
| `$open` runs after `$fetch` | none | none, and it is no mistake |

The mistake of 9 passed all tests at first. The memory of a block keeps its contents after it was given back, so `died` was right by accident. With `collect: 'stress'`, `$release` and `$pop` overwrite what they give back with -1, which means "never removed" in the place of `died`. Then the mistake destroys the lists of the store.

## 12. Errors

In the order in which they are tested. `PI` stands for Name/Arity.

| Goal | Error |
| --- | --- |
| `assertz(C)`, `asserta(C)`: the head is a variable, a number | `instantiation_error`, `type_error(callable, Head)` |
| … the body cannot be a goal | `type_error(callable, Body)` |
| … the predicate is static | `permission_error(modify, static_procedure, PI)` |
| `retract(C)`, `retractall(H)` | the same without the body |
| `clause(H, B)`: H is a variable, a number | `instantiation_error`, `type_error(callable, H)` |
| … B is a number | `type_error(callable, B)` |
| … the predicate is static | `permission_error(access, private_procedure, PI)` |
| `abolish(PI)`, `dynamic(PI)`: PI, its name or its number is a variable | `instantiation_error` |
| … PI is not `_ / _` | `type_error(predicate_indicator, PI)` |
| … the number, the name | `type_error(integer, A)`, `type_error(atom, N)`; `domain_error(not_less_than_zero, A)` |
| … the predicate is static | `permission_error(modify, static_procedure, PI)` |
| the store, the side area or the heap is full | `resource_error(memory)` |
| the call of a predicate that does not exist, or that `abolish/1` has removed | `existence_error(procedure, PI)` |

**Where the reference differs.** `clause(4, 5)` tests the body first there. `dynamic(p/1)` for a static predicate of the program and `dynamic(p/(-1))` succeed there. `abolish/1` does not exist there. For these the text of the standard decides, and the tests have the outcome written out.

## 13. Decisions and alternatives

| Decision | Instead of | Why |
| --- | --- | --- |
| One library predicate `$stored/1` for all dynamic predicates | A compiled clause for each | Predicates that appear at run time are no special case, and there is less code |
| A stack of readers with lists of waiting clauses | Walking through the choice points when enough clauses have been removed (textbook, §9.11) | No threshold, no walk that grows with the stack, and a clause goes at the first moment at which it can. A call of another predicate that stays open does not matter, and neither does an older call that never saw the clause |
| The same | Counting the calls of each predicate | A cut would have to count down |
| 64-bit stamps outside of cells | 28 bits in a cell, and an error or new numbers at the end | The end would come after seconds of a busy loop. New numbers would need a pass over all clauses and all calls that no ordinary program ever tests |
| Blocks with neighbours, joined when they become free | Size classes that are never joined | A program whose clauses change their size would run out of memory while most of it is free |
| | A second pass that slides the records together | Records would move, and calls hold their addresses |
| Two copies when a clause is added | One copy directly into the store | The size is not known before, and the side area gives "nothing half added" for nothing |
| A second pass of the linker | One pass that changes its mind | The first pass has no cases for the store at all |
| Each run has its own database | A database that belongs to the program | Two open queries would have to share it, and a query would have an effect on the next. A user can still ask for it later without a change of what is built here |
| `retractall/1` is included, `assert/1` is not | | The second corrigendum of the standard has `retractall/1`. `assert/1` is in no standard |

## 14. For tables (P9)

A table of P9 keeps the answers of a goal and has to add an answer, to find whether it is there, and to read all answers while new ones arrive. It can use these functions. None of them knows about `Head :- Body`; it is two cells.

| Function | Meaning |
| --- | --- |
| `insert(proc, x, y, atEnd)` | copies `[x \| y]` into a record and links it into the list at `proc`. `proc` is any 16 bytes of the form `PROC`, also a block of the store |
| `first(proc, key)`, `next(record, entry, key)` | the visible records in order |
| `fetch(record)` | the two cells in the heap |
| `erase(record)` | as above |
| `allocate(bytes)`, `release(block)` | memory that is no record |

Two things are missing for tables: finding a record by a whole term, which needs a hash table, and a call that does see what is added behind it. The latter is `next` with a counter of "always".

The hash table belongs to P9, and it should then serve the calls of dynamic predicates, too. Today a call with a known first argument walks over all records of its predicate (Section 7), 10,000 of them if there are 10,000 facts. Whoever builds the table for P9 should choose its key such that `$first` and `$next` can use it with the kind of the first argument: a chain of the records with the same `key`, in the order of the clauses, and one for the records whose `key` is 0.

## 15. Files, steps and tests

| File | What changes |
| --- | --- |
| `src/store.ts` (new) | `PROC`, `REC`, `READER`; the functions `$first_clause`, `$next_clause`, `$open`, `$bring`, `$insert`, `$erase`, `$settle`, `$allocate`, `$release` and their helpers; the image |
| `src/link.ts` | the second pass; which predicates are stored |
| `src/library.ts` | the clauses of Section 8 |
| `src/compile.ts` | the goals in line, one group; `start`; the slot for names without a compiled predicate |
| `src/machine.ts` | three areas and the option `storeBytes` |
| `src/side.ts` | `$copy` takes the second cell of its list as an argument |
| `test/store.ts`, `test/store.test.ts` (new) | the check of the memory, and the directed tests |
| `test/random.ts` | programs that change themselves, ten in one compiled program |
| `test/together.ts` | what the store knows about each name goes back between two questions |

Steps, each with a commit:

1. **Reading.** The linker's second pass, the image, the readers, `$stored` and `clause/2`. Dynamic predicates of a text run from the store.
2. **Adding.** `$insert`, blocks, `asserta/1`, `assertz/1`, a full store.
3. **Removing.** `$erase`, `retract/1`, `retractall/1`, `abolish/1`, `dynamic/1` as a goal, all errors.
4. **Random programs** against the textbook's machine of Chapter 9.
5. **Speed.** The kind of the first argument, and what the measurements show.

**Tests.** The directed tests ask the same goals of this system and of the reference. They put one feature into the other: `retract/1` in `findall/3`, `assertz/1` in a `catch/3` that throws after some answers, a call that is still running while its clauses go, and a cut in between. The random programs contain the same mixture. After each run the memory is checked (Section 11). Each test compiles one program that answers all of its goals (`test/together.ts`). The first run of `npm test` uses Wasm and native code, with a collection at every call, and then the store also overwrites what it gives back. The second run uses the interpreter without the optimizer, and Wasm for long loops. Planted mistakes at the end show that the tests see an entry that is given up too early, a stamp that is compared wrongly, and a clause that is half added.

## 16. Open points

- A call with a known first argument walks over all records of its predicate (Sections 7 and 14).
- Unlike `call/N` in compiled code, a goal of a stored body is looked at by `$goal` each time it runs. P10, an interpreter for clauses, would change that.
- A stored clause runs about 15 times slower than a compiled one (Section 17). P10 is the package for that.

## 17. Measurements

`scripts/32-speed.ts` on a reserved CPU of uu (request r12459, output `sources/prolog-003-clauses.md`).

**A million changes.** One step is `retract/1` and `assertz/1` of a counter. The first 100,000 steps as Wasm contain V8's compilation.

| ns for one step | Native, steps 1 to 100,000 | the last 100,000 | Wasm, steps 100,001 to 200,000 | the last 100,000 |
| --- | ---: | ---: | ---: | ---: |
| no call is open | 162 | 157 | 187 | 187 |
| a call of another predicate is open | 149 | 145 | 196 | 196 |
| a call of the same predicate is open | 160 | 156 | 215 | 216 |

**A call left open for each removed clause.** Adding and removing one clause takes 202 ns for 1,000 clauses, 292 for 10,000 and 371 for 100,000 as machine code, and 389 to 457 ns as Wasm. The number of steps for each clause is the same. The memory that is touched grows with the number, so caches are the likely reason. This was not examined.

**Reversing 30 elements**, 496 calls:

| µs | Native | Wasm |
| --- | ---: | ---: |
| compiled clauses | 1.9 | 2.2 |
| stored clauses | 30.2 | 32.2 |
| stored clauses, and the list is the second argument, so the kind of the first one says nothing | 82.6 | 93.5 |
| stored clauses, run by an interpreter of three clauses with `clause/2` | 45.1 | 39.8 |

The kind of the first argument makes this program 2.7 and 2.9 times faster. In the trial it was 2.6 times (170 to 65 µs, on another machine).

**The seven programs** contain no goal of the store. They take the same time as at the end of CTK-PROLOG-002, within 4%: tak as Wasm 779 µs against 741 to 768 then, and the others closer.

**After the merge with part A** (request r12470, output `sources/prolog-003-merged.md`), one run on the same CPU:

| | Native, before | Native, merged | Wasm, before | Wasm, merged |
| --- | ---: | ---: | ---: | ---: |
| one change, no call open, ns | 157 | 155 | 187 | 197 |
| … a call of another predicate open | 145 | 173 | 196 | 193 |
| … a call of the same predicate open | 156 | 167 | 216 | 207 |
| 30 elements reversed, compiled, µs | 1.9 | 1.9 | 2.2 | 2.1 |
| … stored clauses | 30.2 | 31.3 | 32.2 | 31.0 |

The differences are between -5% and +7%, except for one row, which is 19% slower. It was not examined. The seven programs take the times that part A measured for its own code.
