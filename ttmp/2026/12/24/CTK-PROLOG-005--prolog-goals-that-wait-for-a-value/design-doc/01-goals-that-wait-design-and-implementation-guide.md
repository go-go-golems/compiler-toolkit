---
Title: 'Goals that wait for a value: design and implementation guide'
Ticket: CTK-PROLOG-005
Status: active
Topics:
    - prolog
    - compiler
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/wait.ts
      Note: Variables with goals, new in this ticket
    - Path: repo://apps/prolog/src/compile.ts
      Note: The test behind heads and goals in line, and the functions that go on behind woken goals
    - Path: repo://apps/prolog/src/collect.ts
      Note: The collector, which has to know the new cell and the new entries of the trail
    - Path: repo://apps/prolog/src/library.ts
      Note: freeze/2, dif/2, when/2 and frozen/2 as clauses
    - Path: repo://logic/textbook/lib/11.js
      Note: The reference
ExternalSources: []
Summary: 'The design of package P8: a variable with goals is a record in the heap, the trail notes its value and its new goals in one word each, and a clause whose binding wakes goals stops in front of its next goal like at a call.'
LastUpdated: 2026-12-24T16:00:00-05:00
WhatFor: To understand and build freeze/2, dif/2, when/2 and frozen/2 in apps/prolog.
WhenToUse: Before changing wait.ts, the trail, or any function of the machine that gives a value to a variable.
---

# Goals that wait for a value

Analysis, design and implementation guide for ticket CTK-PROLOG-005 (package P8 of the roadmap CTK-LOGIC-002).

This guide is for somebody who knows TypeScript and has not worked on `apps/prolog`. Section 1 says what is to be built. Section 2 repeats what is needed of the compiled program. Section 3 follows one query with all addresses. Sections 4 to 9 are the design: the variable, the trail, the moment, the way out of a clause and back, the collector, and the library. Section 10 lists every word that is kept in memory. The rest is for reference: what is seen from outside, costs, what stays out, alternatives, interfaces, invariants, steps and tests.

## 1. The task

`X =\= 5` is an error as long as X has no value. With `freeze(X, X =\= 5)` the test waits, and runs as soon as X gets a value. Four predicates are to be built:

| Predicate | What it does |
| --- | --- |
| `freeze(X, G)` | Runs `G` now if X has a value, and otherwise when it gets one. |
| `dif(X, Y)` | The two terms never become equal. A step that would make them equal fails. |
| `when(C, G)` | Runs `G` when the condition holds: `nonvar(X)`, `ground(T)`, `?=(X, Y)`, and these with `,` and `;`. |
| `frozen(T, G)` | `G` is the conjunction of the goals that wait for variables of `T`, or `true`. |

The difficult part is the moment at which a goal runs. Take this program:

```prolog
step(N, X) :- X is N + 1, !, note(N, X).
step(N, N).
?- freeze(X, X =\= 5), step(4, X).
```

The first clause gives X the value 5. The goal that waits says that 5 is not allowed, so the run has to go on in the second clause, and the answer is `X = 4`. That works only if the goal runs **before the cut**. Behind the cut the second clause is gone. The next call, `note(N, X)`, is too late. Directly at the binding is too early: in a head such as `p(X, f(Y))` the second argument has not been compared yet, and the machine is in the middle of an instruction sequence that a goal cannot interrupt. So the rule is that woken goals run **behind the head, and behind each goal in line that has given a value**.

A program that names none of the four predicates has to be compiled without any test for them, and to be as fast as before.

## 2. What you need to know of the compiled program

`apps/prolog` compiles the clauses and one query to a program in Mid, the intermediate language of this repository. The guides of CTK-PROLOG-001 (goals that are terms) and 002 (memory that is taken back) explain it in full. This section has what the design uses.

**Values.** A value is a word of 32 bits, a *cell*. The low two bits say what it is: `00` a reference to another cell, `01` a structure (the address of its functor, the arguments follow), `10` a list (the address of two cells), `11` a constant. A constant has two more bits for its kind: atom, integer or functor. The fourth kind, `1111`, is free. A variable without a value is a cell that refers to itself. All variables live in the **heap**, never in an environment, and the heap grows upwards from `H`. A variable with a lower address is older.

**Control.** Each predicate, and the rest of each clause behind each of its calls, is a function. All of them end in a jump, so nothing waits in the host's stack. An **environment** holds the variables of one clause that are needed behind a call. `E` is the address of the newest one, and `CP` is the number of the function that goes on with it, a *slot* of the function table. Each environment also has the `E` and the `CP` of the one around it. So the rest of the whole run is a chain that begins at `(CP, E)`.

A **choice point** holds what is needed to try the next clause: the arguments of the call, `E`, `CP`, and the tops of the heap and the trail. `B` is the newest one. To fail means to jump to the function in `B.alt`. That function, a *retry*, calls `$undo`, which resets all variables that got a value since. The **trail** says which ones: it is a list of addresses. A variable that is younger than the newest choice point needs no entry, because its cell is given up as a whole. The register `HB` is the top of the heap at the newest choice point, so the test is `address < HB`.

**A clause.** The goals between two calls are a *chunk*. Unifications, arithmetic, tests and cuts are **goals in line**: code within the function of the chunk. Only the last goal of a chunk can be a call. The values of the clause's variables are SSA values of Mid during a chunk, not registers of a machine with a fixed number. `match` in `compile.ts` emits the code for a head's argument and for `=/2`. Every place that gives a value to a variable is `Emit.assign` or the function `$unify`.

**The collector.** Each call begins with one test of the heap's top. If there is no room, `$collect` marks what the run can still read, slides it together and corrects all addresses. It needs to know which words of an environment are cells. A table has a record for each slot: the distances of the words that the function behind the slot reads. The collector visits the choice points from the newest to the oldest, and for each one first its part of the trail. An entry whose cell nobody younger has reached is carried out at once: the cell is reset, and the entry is dropped.

**The library.** The built-in predicates are Prolog clauses in `library.ts`. A name that begins with `$` is a goal in line or a predicate that no program can name. Only what the program can reach is compiled.

## 3. One query with all addresses

The query is `freeze(X, X =\= 5), step(4, X)`. All addresses are bytes from the beginning of the heap.

**The goal waits.** X is a variable of the query, at 0. The argument `X =\= 5` stands at 4. `freeze/2` finds that X has no value. It writes the goal that has to run later, `'$freeze'(X, X =\= 5)`, and then a **record** of four cells. X becomes a reference to the second cell of the record. That cell is the variable from now on.

```text
   0   ref 32                      X, the variable of the query
   4   =\=/2   ref 0   5           the goal of the program
  16   '$freeze'/2   ref 0   str 4 the goal that waits
  28   '$woken'/3                  the record: its functor
  32   var 32                      the variable. `var 32` is the word 32 << 2 | 15
  36   str 16                      its goals
  40   []                          the next record of variables that were woken together
  44   <- H
```

**The first clause.** `step/2` has two clauses, so a choice point is made. HB is 44. N is 4, and `X is N + 1` computes 5. To follow X from 0 leads to 32, and this cell says that it has no value, so it gets 5. Because it was a variable with goals, `assign` notes `32 | 1` on the trail. It would do so without a choice point, too (Section 5.2). The register `woken` now holds the address of this entry.

**The test.** Behind the `is`, the code reads `woken`. It is not 0. The cold block writes an environment with what the clause still needs: N, X, and the choice point to which its cut goes back.

```text
     CP = slot of "step/2 1.0@1"      goes on with:  !, note(N, X)
     E ----> [ N = 4 | X = ref 0 | cut to B0 | prev | cp of the caller ]
```

Then it sets `woken` to 0 and calls `'$wake'(str 28)`. The library takes the record apart, finds the goal `'$freeze'(X, X =\= 5)`, sees that X has a value, and calls `5 =\= 5`. It fails.

**Back.** To fail means to jump to the retry of `step/2`. `$undo` finds the entry `32 | 1`. The mark 1 says that the cell at 32 has to become `var 32` again and the cell at 40 `[]`. The new environment is above everything that the choice point protects, so it is gone. Nothing had to be done for that.

**The second clause.** `step(N, N)` gives X the value 4 through `$unify`. `woken` is set again. Nothing is left of this clause, so no environment is needed. The code calls `'$wake'` with the `CP` of the caller. `4 =\= 5` holds, and the run goes on behind `step(4, X)`. The answer is `X = 4`.

Without the test in front of the cut the first clause would have cut the choice point away, and the query would fail.

## 4. The variable

### 4.1 The record

A variable with goals is the second cell of a block of four:

```text
   p - 4    '$woken'/3      a functor cell, so the block is an ordinary structure
   p        var p           p << 2 | 15 while it has no value, then the value
   p + 4    goals           a goal, or '$and'(Goals, Goal)
   p + 8    next            [] while it has no value
```

The word `var p` stands **only in the cell at p**. Everywhere else the variable is a plain reference to p. That is the main decision of this design. The guide of CTK-LOGIC-002 proposes another one, in which `deref` returns the word `p << 2 | 15`. Section 13 says why that does not work.

So whoever asks "is this a variable?" goes on as before. A reference is followed to its end, and an unbound variable is a cell with the tag `00` whose content leads nowhere. Only the end of the chain has two forms now:

```text
   deref(x):   y = load x
               y == x              -> x      a plain variable
               y == x << 2 | 15    -> x      a variable with goals
               tag(y) != 00        -> y      a value
               otherwise go on with y
```

The comparison is with the whole word. That makes it independent of the other uses of the kind `1111`. In CTK-PROLOG-004 such a word is a barrier in the frame of a goal that has been taken out of the stacks, or the number of a variable in a table. Neither is ever its own address shifted by two. For somebody who has only the word, such as the collector, the address in it says what it is, as the comment at `isBarrier` in `machine.ts` describes: an address inside of the heap belongs to a variable with goals.

The block begins with a functor, and that has two uses. The record can be handed to a library clause, `'$wake'('$woken'(_, G, R))`, so nothing has to be copied or built when goals wake. And the collector marks and moves the block like any other structure.

### 4.2 The first goal and the next ones

`$wait(x, goal)` is the only function that adds a goal. x is the address of an unbound variable.

```text
   wait(x, goal):
     v = deref x
     if load v == v:                         a plain variable gets a record
       write '$woken'(var, goal, []) at H;   p = H + 4;   H += 16
       assign(v, p)                          v now refers to p
     else:                                   it has a record already
       write '$and'(load (v + 4), goal) at H
       store (v + 4) := that structure;      H += 12
       if v < HB: note (v + 4) | 2 on the trail
```

The goals of a variable are in the order in which they came. An older plain variable refers here to a younger cell. That is allowed, because `assign` notes the older one on the trail if a choice point could give the younger one up.

### 4.3 Every place that asks for a variable

The table is the result of going through `src/`. "Nothing" means that the place gets its cell from `deref`.

| Place | What changes |
| --- | --- |
| `Emit.deref`, `$deref` | knows both forms, as above |
| `Emit.assign` | reads the old content: a variable with goals is noted always, and sets `woken` |
| `match`, `is/2`, comparisons, `$eval`, `$body`, `$add`, type tests | nothing |
| the switch on A1 | nothing: it looks at the tag of `deref` |
| `$unify`, `unify_with_occurs_check/2` | two variables: which one is bound (Section 4.4) |
| `==/2`, `compare/3`, `$occurs`, `ground/1` | nothing. A variable is ordered by its address |
| `$note` (behind `term_variables/2` and `$free`) | it writes a constant into each variable that it has seen and notes it. For a variable with goals the note is `p \| 1` |
| `$variables` | reads these notes as a list, so it removes the mark |
| `$undo` | three kinds of entries (Section 5) |
| `$copy` (`findall/3`, `copy_term/2`, `throw/1`, `assertz/1`) | the test "is it free" knows both forms. The copy is a plain variable |
| `$mark`, `$moved`, the trail in `$collect` | Section 8 |
| `Symbols.read`, with which the host reads terms | knows both forms |
| `test/collector.ts`, the collector of the tests | the same as `collect.ts` |

Two consequences can be seen by a program. When a plain variable gets its first goal, its address changes, and with it its place in the standard order among other variables. The standard leaves this order open and asks only that it does not change while a list is sorted. And `copy_term/2` gives a term without the goals, as the textbook does. `frozen/2` can be asked for them.

### 4.4 Two variables become equal

| x | y | What is bound | What wakes |
| --- | --- | --- | --- |
| plain | plain | the younger one refers to the older one | nothing |
| plain | with goals | the plain one refers to the other, whatever its age | nothing |
| with goals | with goals | the younger one refers to the older one | the goals of the younger one |

In the last case the goals of the older variable stay where they are, and those of the younger one run. Each goal that waits is written so that it can simply be run again. `'$freeze'(X, G)` finds that X still has no value and waits again, now for the other variable, behind the goals that are there. `'$dif'` compares its two terms again and finds that they are equal, that they can never be equal, or what else has to happen first. `'$when'` evaluates its condition again. So no code that merges two lists of goals is needed, and a goal such as `dif(X, Y)` is asked at the only moment at which its answer can change.

## 5. The trail

### 5.1 Three kinds of entries

An entry is one word. An address is a multiple of 4, so its low bits are free.

| Entry | When it is written | What `$undo` does |
| --- | --- | --- |
| `r` | a plain variable at r got a value, if `r < HB` | the cell refers to itself |
| `p \| 1` | the variable with goals at p got a value, **always** | cell p becomes `var p`, cell p + 8 becomes `[]` |
| `q \| 2` | a goal was added at q = p + 4, if `p < HB` | cell q gets the first argument of the `'$and'` that it leads to |

The brief expected that the second new kind needs the old content on the trail, and that this content is a root for the collector. It is not needed. The content of a goals cell is changed in one way only: by putting it into the first argument of a new `'$and'`. So the old content is still in memory, and the present content leads to it. Whoever takes the step back reads it there. This keeps an entry at one word. All loops over the trail stay as they are, and there is no root that is only on the trail.

The price is that a program cannot change what a variable carries in any other way. Section 12 says what that means for attributed variables.

### 5.2 Why the second kind is always written

An entry for a variable with goals is written even if its cell is younger than the newest choice point. The reason is `woken`, the register that says that goals have to run. It has the address of the first entry of this kind since goals ran last, or 0. The entries from there up to the top of the trail say **which** variables were woken, in the order in which they got their values. `$woken` reads them once and links the records:

```text
   $woken():
     list = [];  t = TR
     while t > woken:                        from the last entry to the first
       t -= 4;  e = load t
       if e & 3 == 1:
         p = e - 1;  store (p + 8) := list;  list = structure at p - 4
     woken = 0
     return list
```

So the list of woken goals takes no heap. At a binding, the compiled code writes two words and the register, and it needs no loop.

### 5.3 The register `woken`

It is 0 or the address of an entry. `assign` sets it if it is 0. Three functions set it back to 0: `$woken`, which has taken the list; `$undo`, because the bindings are gone; and `start`.

Between the binding and the test there is no call and no collection, because the test comes directly behind the goal that has given the value. If this goal fails after it has bound something, the run goes to a retry, and `$undo` clears the register. If it throws, the run goes to the retry of `catch/3`, with the same effect. So whenever a function of the program is entered, `woken` is 0. The collector relies on this and does not look at it.

## 6. The moment

### 6.1 Where a variable can get a value

Every binding in compiled code goes through `Emit.assign`, `$unify` or a function that `direct.ts` calls an `act`. `Emit` counts them while code is emitted. `compile.ts` compares the counter in front of a head or a goal with the one behind it, and emits the test if it is different. So there is no list of goals that somebody has to keep complete. The goals of today that have the test:

- a head with a constant, a structure, or a variable that is there twice. `p(X, Y) :- …` has none.
- `=/2`, unless one side is a variable that occurs here for the first time;
- `is/2` with a variable that has been seen before. `N1 is N - 1` with a new N1 has none;
- `unify_with_occurs_check/2`;
- all goals that end in `match`: `$answers`, `$ball` and the goals with a result, if this result is compared with something that is known.

Control constructs need no rule of their own. `( X = 1 -> A ; B )` is compiled to a predicate with the clauses `h :- X = 1, !, A.` and `h :- B.`, so the woken goals run in front of its cut. They belong to the condition, and if they fail, B runs. `\+ G` has the clause `h :- G, !, fail.` with the same effect. A clause that the compiler tries without a choice point (tests, then a cut) has a head that binds nothing, so it never has the test there.

### 6.2 The order

The goals of one variable run in the order in which they were added. Those of several variables run in the order in which the variables got their values: `p(1, 2)` runs first what waits for the first argument. All of them see all bindings of the head. While they run, they can wake others, which run inside of them, at the same places as in every clause.

The textbook has the same order for several variables, and for several `freeze/2` on one variable. It differs for `freeze/2` and `dif/2` on one variable, because it keeps the goals of each kind together: there all goals of one kind run before those of the other. A program sees this only if one of the goals fails and another one writes, throws or does not end. The random programs avoid errors for this reason. The manual of SWI-Prolog leaves both orders open. About `[X,Y]=[0,1]` it says only that such unifications "should be processed sequentially by the Prolog engine, or a more general hook should be provided in the future" (section "Attributed variables", read on 2026-12-24).

## 7. Out of the clause and back

### 7.1 A call that the clause does not contain

The guide proposes to write the rest of the body as a term and to give it to `$goal`. That is not possible for every clause. The rest can contain goals of the library such as `'$push'(T, S)`, which have no predicate, predicates such as `$or12` that the compiler has made for a control construct, and barriers. It would also need the symbol table in every program that uses `freeze/2`, and the rest would be interpreted.

This design does what the machine does at every call. The compiler knows how to stop a clause there: the variables that are still needed go into an environment, CP gets the slot of a function that goes on, and the code jumps. The place behind goal j of a chunk is treated as such a call. The function that goes on there is called `p/n c.k@j`: clause c, chunk k, goal j.

```text
   behind goal j, if a variable could have got a value:

       if woken == 0 ------------------> go on with goal j + 1
          |
          |  cold block
          v
       e = first free word of the environments + 4 * words
       store the variables that the rest needs, and the barrier if it has a cut
       store E and CP as in every environment
       E = e;   CP = slot of "p/n c.k@j"
       jump '$wake'(H, $woken())

   function "p/n c.k@j"(H):
       load the variables and the barrier from E
       CP = E.cp;  E = E.prev            as if nothing had happened
       goals j + 1 ... of chunk k
```

The function `p/n c.k@j` is entered like any continuation, when `'$wake'` has succeeded. All the rest follows from that, without any code:

- A woken goal **fails**: the run goes to the newest choice point, and all bindings are undone.
- It **leaves choices**: its choice points protect the environment, and to go back into them enters `p/n c.k@j` again. A cut of the clause removes them, because the barrier is older.
- It **throws**: `$throw` walks along the chain of continuations. The clause's environment is in it, so a `catch/3` around the clause gets the error.
- It **needs memory**: `'$wake'` begins with the test of the heap, like every predicate. All that the clause needs is in an environment with a record in the slot table.

### 7.2 What goes into the environment

Let *before* be the variables in the head, in the chunks before k, and in the goals 1 to j of chunk k. Let *rest* be those in the goals behind j and in the later chunks. The environment gets `before ∩ rest`. In a chunk behind a call (k > 0) the clause has an environment already, with the variables of the chunks before. Those are not stored again. The function `@j` reads them from there, after it has made that environment the newest one again.

The barrier is stored for k = 0 if a cut is left in the chunk or if the clause keeps the barrier for later chunks. For k > 0 it is in the clause's own environment.

If nothing is left of the clause, there is no environment and no function. The code gives up the clause's own environment, if it has one, and jumps to `'$wake'` with the `CP` of the caller. A fact such as `p(1).` is this case.

### 7.3 How much code

The rest of a chunk is compiled once more for each place in it that can wake goals. With all of the rest in each function, a chunk with n unifications would have code of the order n². So the function `p/n c.k@j` has only the goals up to the next such place. There it writes the next environment without a condition and goes on to `'$wake'` or directly to the next function. The code is of the order n. The speed of this path hardly matters: a run takes it only after goals have run, and to run a goal costs far more than a few stores.

### 7.4 Room

The heap test at a call guarantees room for what one clause can write, 60 KB, and some more (`MARGIN`). The function `@j` begins without a test, like every continuation. If it ends in a call, the test of this call follows. If the clause ends there, it needs no test of its own. `'$wake'` has tested when it began, for its last record, too, and since then only this clause has written. That is the situation of a clause without calls, which does not test at its end either. Only a chunk behind a call does, as before: many of them can end one after the other.

`$ask` and `$room` make the call directly behind them collect. They bind nothing, so no test comes between them and the call.

## 8. The collector

The record is a structure, and most of the work is done by what is there. Four places change, only in programs in which goals can wait.

**Marking.** A reference leads to the cell p. Its content `var p` has the tag of a constant, and a constant is not followed. But the goals behind p are needed. So `$mark` tests for the kind `1111` with an address inside of the heap, and goes on with the structure at p - 4. The block is marked, and its cells are looked at like those of any structure.

If the variable has a value, a reference to p leads to the value only. The functor, the goals and the next record are not marked then, and are given up if nothing else needs them. The cell p stays alone. So a goal that has run takes no memory.

**The trail.** The collector visits a choice point X with the heap top `X.h`, and the entries that were written since. Everything that is younger than X is marked by then.

| Entry | Address not below `X.h` | Cell not marked | Cell marked |
| --- | --- | --- | --- |
| `r` | dropped | reset now, dropped | stays |
| `p \| 1` | dropped | reset now to `var p` and `[]`, dropped | stays, **and the record is marked** |
| `q \| 2` | dropped | one step back now, dropped | stays |

The record has to be marked for an entry `p | 1` that stays, because `$undo` will write into p + 8 and turn p into a variable whose goals are read. If only the cell p was marked, there would be no cells for these. The goals that are marked then are those that the variable had when it was bound, and that is what X has to find.

An entry `q | 2` whose cell is marked stays, and the present content leads to the old one, so it is marked, too. If the cell is not marked, nobody younger than X needs the newest goal. The step back is done at once, and the marks of X, which come next, reach only the goals that X knew. The entries are visited from the last to the first, so several steps back are done in the right order.

**Moving.** `$moved` corrects a word `var p` like an address. A trail entry is corrected with its two low bits kept.

**Sliding** keeps the order of the cells, so the block stays a block if it is marked as a whole.

## 9. The library

### 9.1 `freeze/2`

```prolog
freeze(X, G) :- '$freeze'(X, G).
'$freeze'(X, G) :- var(X), !, '$wait'(X, '$freeze'(X, G)).
'$freeze'(_, G) :- call(G).

'$wake'([]).
'$wake'('$woken'(_, G, R)) :- '$due'(G), '$wake'(R).
'$due'('$and'(F, G)) :- '$due'(F), '$due'(G).
'$due'('$freeze'(X, G)) :- '$freeze'(X, G).
```

`freeze/2` and the others can be defined again by a program, like all predicates that are not in the standard. So the goal that waits has a name with `$`. Each goal is called for itself, and a cut in it ends there.

### 9.2 `dif/2`

`$unifier(x, y)` answers the question of what would have to happen for two terms to become equal. It unifies them with `HB = H`, so that every binding is noted, reads the first note, and undoes everything. The result is `different` if they can never be equal, `[]` if they are equal, and otherwise `[V|T]`: the first variable that would get a value, and this value.

```prolog
'$dif'(X, Y) :- '$unifier'(E, X, Y), '$differ'(E, X, Y).
'$differ'(different, _, _).
'$differ'([V|T], X, Y) :- G = '$dif'(_, X, Y), '$wait'(V, G), '$also'(T, G).
'$also'(T, G) :- var(T), !, '$wait'(T, G).
'$also'(_, _).
'$due'('$dif'(D, _, _)) :- nonvar(D), !.
'$due'('$dif'(D, X, Y)) :- D = done, '$dif'(X, Y).
```

It is enough to wait for the first equation `V = T`. As long as neither V nor T gets a value, V and T can still become different, so the terms are not equal. If T is a variable, the goal waits for both, because each of them can be the one that is bound. If the result is `[]`, no clause of `$differ` fits, and `dif/2` fails.

The first argument D says whether this goal has run. The goal is on two variables, and the first one that wakes it sets D. It then waits again for the next equation as a new goal with a new D. The other copy does nothing when it is woken. Without D, each time that two variables become equal could double the number of copies.

When a variable gets a value that makes the terms different for ever, the goal runs once more, finds `different` and waits no longer. It can also happen that the terms can never be equal any more and nobody has asked: `dif(f(X, Y), f(1, 2)), Y = 3` waits for X only. The goal stays with X and does no harm. `frozen/2` and the answer leave it out, because they ask again.

### 9.3 `when/2`

`'$until'(C, Vs)` gives the variables of which at least one has to get a value before C can hold, and `[]` if it holds. All conditions stay true once they are, because a variable that has a value keeps it until the run goes back.

| Condition | Vs |
| --- | --- |
| `nonvar(X)` | X |
| `ground(T)` | the first variable of T |
| `?=(X, Y)`: they are equal or can never be | all variables of both terms, while `$unifier` gives an equation |
| `(A, B)` | those of A, or if A holds those of B |
| `(A ; B)` | those of A and those of B, or `[]` if one of them holds |

For `?=` the first equation is not enough. `?=(f(A, B), f(1, 2))` is decided when B becomes 3, although A has no value. All variables of the terms are more than needed, and only cost some calls that find nothing new.

The goal `'$when'(D, C, G)` waits for all variables in Vs, with one D for all, and evaluates C again when it is woken. The condition is checked first: a variable in its place throws `instantiation_error`, and any other term `domain_error(when_condition, C)`.

### 9.4 Clauses that change

`retract/1` finds a clause, unifies its copy with the argument (`$fetch`), and then removes it (`$erase`). A woken goal runs between the two. As long as other clauses can follow, a choice point protects the clause: the store keeps what this call can still read. For the last clause that fits there is none, because nothing could run at this place before. Then this can happen:

```prolog
p(1).
?- freeze(X, ( retract(p(1)), assertz(q(1)) )), retract(p(X)).
```

The outer `retract/1` holds the address of `p(1)`. The goal removes the clause, its block is given back, and `q(1)` gets the same block. `$erase` would remove `q(1)`.

An address alone does not say which clause it was. The number of changes does, because the store counts each `assertz/1` and `retract/1` and never uses a number twice. So `retract/1` notes this number when it begins (`$now`). `$erase` compares: if the number is still the same, nothing has changed. Otherwise it looks for the address in the list of the predicate. The clause is the right one if it stands there and was added before the noted number. If not, somebody else has removed it, and there is nothing to do. In a program in which no goal can wait, `$now` gives a constant and `$erase` compares nothing.

A reader for the last clause, too, would protect it as well. But it needs a choice point, and `retract/1` would leave one behind each time.

The other goals that hold an address were looked at in the same way. `clause/2` and a call of a stored clause do not use the address after `$fetch`. The barriers and choice points in `$run_clause`, `$once` and `catch/3` are addresses in the stack of choice points, which does not move, and a woken goal cannot remove what is older than itself. `findall/3` and `catch/3` take their terms out of the side area before they unify anything.

**The clause goes when the match has succeeded together with its goals.** `dif(X, 1), retract(p(X))` does not remove `p(1)`. By its manual, SWI-Prolog runs such goals behind the "successful completion of a foreign language (built-in) predicate". If `retract/1` is one there, the clause is gone when the goal fails. This was not tried: SWI-Prolog is not installed on the machine on which this was built.

### 9.5 Which programs pay

Goals can wait if the compiled program contains `$wait`, and this is so if it can reach `freeze/2`, `dif/2` or `when/2`. There is one more way to reach them. A program that makes names while it runs, for example with `atom_codes/2`, and that calls terms as goals can call every predicate, so all predicates of the library are compiled for it today. Such a program would pay for goals that wait although it names none. Therefore these four predicates are left out in this case: a call finds them only if their name occurs in the program or the query. Otherwise it throws `existence_error`, as for every name without a predicate. The README says so.

## 10. The words in memory

| Word | What it states | When that becomes false | Who reads it |
| --- | --- | --- | --- |
| cell p of a record, `var p` | the variable has no value | when it gets one: the cell is overwritten | `deref`, `assign`, `$unify`, `$copy`, `$mark`, the host |
| cell p + 4 | the goals to run when p gets a value, all that were added on the way to the present state | when a goal is added. After p is bound nobody adds any | `$wait`, `$woken`'s readers, `frozen/2`, the host |
| cell p + 8 | p is bound: the record that was woken behind it at the same test. Otherwise `[]` | set by `$woken`, back to `[]` by `$undo` | `'$wake'` |
| trail entry `p \| 1` | p had no value at the choice points in front of the entry | when the run goes back over it | `$undo`, the collector, `$woken` |
| trail entry `q \| 2` | at those choice points the goals were the first argument of what the cell has after all later entries are undone | the same | `$undo`, the collector |
| `woken` | the first entry of a variable whose goals have not run, or 0 | at the test, or when the run goes back | the test behind a goal, `assign`, `$woken` |
| the environment of `p/n c.k@j` | the variables that the rest of the clause reads, as they were at goal j | never: nobody writes into it | `p/n c.k@j`, the collector |
| D in `'$dif'(D, …)`, `'$when'(D, …)` | unbound: this goal has not run | when it runs. Undone like any binding | `'$due'`, `frozen/2`, the host |

## 11. What is seen from outside

**Answers.** A goal that still waits at the end is a condition under which the answer holds, so it belongs to the answer. `Answer` gets a field `goals`, and its text shows them behind the bindings: `X = f(Y), dif(Y, 1)`. The host reads the records of all variables that it can reach from the values of the query, and from the goals that it finds there. A goal on two variables is shown once. A `dif` whose terms can never be equal any more is left out, and so is a goal whose D has a value. `waiting(compiled, engine)` gives the same goals as terms to a caller who uses `solutions` or `answers` directly.

**Copies.** The answers of `findall/3`, `bagof/3` and `setof/3`, the result of `copy_term/2`, a term that is thrown, a clause that is stored, and rows of tables hold a plain variable in place of one with goals.

**Errors.** A goal that waits is checked when it runs. An error in it has the place in the run at which it was woken: a `catch/3` around `freeze/2` that has been left does not get it, one around the goal that gives the value does.

### Together with tables

Tables of answers (CTK-PROLOG-004) are built at the same time and know nothing of goals that wait. Whoever puts the two together has to settle this:

- **The question.** `'$enter'(G)` runs the clauses of a table with the variables of the caller. If one of them has goals, they would run inside of the evaluation and reject rows. The table would be complete without these rows, and the next caller would miss them. So a table has to be evaluated for a copy of the question, with plain variables, and the caller's goals run when it takes a row. The unification of the row with the question is an ordinary place where a goal can wake.
- **The words.** `$number` writes numbers into the variables of a question, and `$suspend` takes a goal out of the stacks. Both look at variables with their own code, so both need the test for `var p`: `$number` has to note such a variable as `p | 1` (compare `$note`), and `$suspend` has to say what becomes of the goals. A plain variable in the copy is enough if the question is copied first.
- **The frames.** A suspended goal keeps its environments, and a record in the slot table describes each of them. Those of the functions `@j` need such a record: their words, and the barrier as the only raw one.
- **`$shift` and `$measure`** unify with `HB` set to the top of the heap, as `$unifier` does. If a variable with goals gets a value there, `woken` is set and somebody has to look at it.

## 12. Costs, and what stays out

A program without the names has no test, no new register that is read, and the same functions `$deref`, `$undo`, `$unify`, `$copy` and `$collect` as before: each of them asks while it is built whether goals can wait. `scripts/01-programs-without-waiting.ts` compares nine programs with the commit before. The code of the seven programs of the benchmark, and of one that calls terms as goals, is the same byte for byte. Each has one more global variable. A program that changes clauses has a few instructions more, because `retract/1` hands on a constant (Section 9.4).

A program with the names pays, in clauses that never wake a goal: a load and a comparison in each `assign`, and a load of `woken` and a branch behind each head and each goal in line that can bind. These are the times for the seven programs of the benchmark, on a reserved CPU of the machine for timing (`scripts/02-speed.ts time`, `sources/prolog-005-waiting.md`). The second number is for the same program with one more clause that contains `freeze/2`, so the tests are there, but no variable has goals:

| Program | native, µs | with the tests | | WebAssembly, µs | with the tests | |
|---|---:|---:|---:|---:|---:|---:|
| nrev | 1.69 | 1.89 | 1.12 | 2.05 | 2.41 | 1.17 |
| tak | 602 | 581 | 0.97 | 994 | 1070 | 1.08 |
| qsort | 3.30 | 3.42 | 1.03 | 4.19 | 4.83 | 1.15 |
| queens | 381 | 398 | 1.05 | 556 | 586 | 1.05 |
| deriv | 0.651 | 0.663 | 1.02 | 0.889 | 0.989 | 1.11 |
| zebra | 516 | 495 | 0.96 | 594 | 633 | 1.06 |
| primes | 5.85 | 6.31 | 1.08 | 9.24 | 9.52 | 1.03 |

A difference of a few percent can come from the place of a function in memory alone (CTK-PROLOG-002), so the two ratios below 1 say nothing. What goals that wait can save is seen with eight queens: the tests behind all places take 6.2 ms natively and 9.1 ms as WebAssembly, the same tests in front of them with `freeze/2` 1.7 and 2.3 ms. What it costs to wait is seen with a list of 10,000 elements. If each element is made when somebody reads it, one takes 0.11 µs natively and 0.14 µs as WebAssembly, instead of 0.02.

**`dif/2` on long terms is quadratic.** `$unifier` begins at the front each time. For two lists of N variables that become equal one pair after the other, the goal is woken N times, and each time all N pairs are looked at. In millions of instructions, as WebAssembly (`scripts/03-many-dif.ts`):

| | N = 500 | N = 1000 | N = 2000 |
|---|---:|---:|---:|
| `dif/2`, and each pair becomes 1, from the front | 45 | 137 | 506 |
| each pair becomes equal | 12 | 149 | 517 |
| the second list has one variable N times | 39 | 173 | 561 |
| the same without `dif/2` | 0 | 0 | 1 |

The first column has an error of about 30, from the work of the JavaScript engine around the program. From the back it costs nothing that can be measured, because the goal waits only for the first pair. A `dif/2` that goes on where it stopped would need the list of pairs that are still open. That was not built.

**Goals that have run stay in the lists of other variables.** `dif(X, Y)` waits for both variables, and `when/2` for several. When one of them wakes the goal, a new goal is made with a new D, and the old one stays with the other variables until those get a value. It takes four cells, three more in the list of each variable, and what its terms keep. When it is woken it is passed over. So a variable that lives long and takes part in many comparisons collects them, one for each time that a goal was woken. They are given up when the variable gets a value.

Two savings are possible and not done. The tests behind several unifications in a row could be one, because nothing between them can cut. And if a call follows directly, its test of the heap could find the woken goals, too: `assign` would set the limit of the heap to 0. That would need a second way to stop a clause, in front of a call with its arguments. With at most 17% on a program without any goal that waits, neither was built.

**Attributed variables for programs** (`put_attr/3`, `get_attr/3`) stay out. A program that can replace the value of an attribute needs an entry of two words with the old content, which is a root, and hooks that are called by name. The design leaves room: the fourth kind of entry, `| 3`, is free, the cell for the goals can hold a list of attributes, and the test, the way out of the clause and the collector's marking stay as they are. **Finite domains** are a library on top of attributes that change all the time, so they wait for those.

## 13. Alternatives

- **`deref` returns the word `p << 2 | 15`** (the guide's proposal). The word would be copied into arguments, environments and structures. When p gets a value, the copies still say that it has none, because a constant is not followed. Every reader would have to load the cell p each time, also for terms that have nothing to do with it, and "is this a variable?" would change in more than ten places. With a plain reference to p, as in the textbook, only the end of a chain has two forms.
- **The value and the address on the trail** (the textbook). Two words for each entry, old contents that are roots, and an entry of another length in every loop over the trail. It would be needed for attributes that are replaced. For goals that are only added it is not.
- **The rest of the clause as a term.** Section 7.1.
- **One function for each place with all of the rest.** Faster behind woken goals, but code of the order n². Section 7.3.
- **To run the goals at the next call**, together with the test of the heap. Too late for a cut, as the example shows.
- **A list of woken goals in the heap, built at the test.** It needs room at a place where no collection can run. The records link themselves.
- **To forbid `freeze/2` in programs that make names.** A visible error for a rare case is better than a slower program in a common one.

## 14. Interfaces

```ts
// machine.ts
export const G: { …; woken: 8 };                         // a register more. Programs without goals that wait never use it
export interface Runtime { deref: number; unify: number; undo: number; readonly waits: boolean }
export class Emit { binds: number }                      // how often code that can give a value was emitted
export const own: (c: Emit, p: V) => V;                  // p << 2 | 15: what the cell of a variable with goals at p contains

// wait.ts
export interface Wait {
  /** (variable, goal) -> 1. The goal runs when the variable gets a value. Takes cells from G.h */
  wait: number;
  /** (variable) -> its goals, or [] */
  waiting: number;
  /** (term, term) -> [] if they are equal, `different` if they cannot become so, or [V|T], the first equation. 0 after an error */
  unifier: number;
  /** () -> the records of the variables with goals that have got a value since the last call, linked, as a term */
  woken: number;
}
/** what the collector does for variables with goals: is it `var p`, the record, an entry that stays, one that is undone now */
export interface Waiting { isOwn(c, x): V; record(c, p): V; stays(c, entry, r, mark): void; back(c, entry): void }
/** also defines $deref and $undo for programs in which goals can wait */
export function wait(p, rt, at, symbols): { f: Wait; waiting: Waiting };
/** the variables that the function behind goal j of chunk k has to find, and whether it needs the barrier */
export function rest(r: Rule, k: number, j: number): { words: Var[]; barrier: boolean; ends: boolean };
/** the goals that are left over at an answer. The variables have the names that `solutions` gives them */
export function waiting(c: Compiled, e: Engine): Term[];

// compile.ts
export interface Compiled { …; readonly waits: boolean }
// library.ts: names that a program finds only if it contains them (Section 9.5)
export const LATE: ReadonlySet<string>;
// prolog.ts
export interface Answer { …; readonly goals: readonly Term[] }
// store.ts: `[L, H|P]` for the number of changes so far and a predicate, and whether a clause is still the one of that moment
export function moment(c, at, h, proc): V;
export interface Store { …; still: number }
```

Goals in line for the library: `$wait/2`, `$waiting/2`, `$unifier/3`, and `$now/2` for `retract/1`, whose `$erase/2` takes its result.

## 15. Invariants

1. The word `var p` stands only in the cell at p, and p - 4 has the functor `'$woken'/3`. *So a copy of it never says something that is no longer true.*
2. The cell p + 8 is `[]` whenever p has no value. *`$woken` writes it only for bound variables, and `$undo` resets both.*
3. The cell p + 4 changes only by one more `'$and'` around its old content, and only while p has no value. *So one step back can be read from memory.*
4. `woken` is 0 at each jump from one function to another, except to a retry. *So no collection and no test of another clause sees it.*
5. Behind each piece of code that can bind, and in front of the next goal, stands the test. *`Emit` counts, not a list.*
6. No goal between `$ask` or `$room` and its call has the test. *They bind nothing.*
7. If a trail entry `p | 1` survives a collection, all four cells of the record are marked.
8. An environment of `@j` has only words that are cells, and at most one raw word, the barrier, which its record names as such.

9. No goal of the library uses an address of a clause behind a goal that can bind, except `$erase`, which asks first whether the clause is still there.

## 16. Steps

1. The record, `$deref`, `assign`, `$undo`, `$unify`, `$wait`, `$woken`; the test and the functions `@j`; `freeze/2`. The test is `step/2`, on one engine, without collections.
2. The collector and the collector of the tests. Then everything with a collection at every call.
3. `$copy`, `$note`, the host, `frozen/2`, answers with goals.
4. `dif/2` and `when/2`.
5. Random programs beside the textbook, planted mistakes, sizes and times.
6. README, test counts, report.

## 17. Tests

- **`step/2`** and one small program for each place in Section 6.1, each with a cut behind it: with the test missing there, the wrong clause is chosen.
- **The table of Section 4.4**, and goals added on both sides of a choice point, with an answer on each side.
- **Control**: a woken goal that fails, leaves choices, throws, writes; in a condition, inside of `\+`, `findall/3` and `catch/3`; one that wakes others.
- **Random programs** with `freeze/2` and `dif/2` in front of unifications and cuts, beside the textbook's machine of chapter 11: the same answers in the same order.
- **`dif/2` beside a test at the end**: a program with `dif(X, Y)` in front has the same answers as with `X \== Y` behind all other goals, if the answers have no variables.
- **The collector**: all of these with a collection at every call, and compared with the simple collector in `test/collector.ts`. A long run of a producer and a consumer that wait for each other has to stay small.
- **Programs without the names**: their Mid has no function of `wait.ts`.

`sources/04-planted-mistakes.txt` says which tests notice which mistake. The order of the goals of `freeze/2` and `dif/2` on one variable is not compared with the textbook, which keeps them in two lists. The whole suite has run once with this code, with `TK_CHECKS` off: 14 of 145 tests failed, because two loads of the textbook in one process replaced each other's globals. After the correction only the tests that had failed were run again, in the same mode. With `TK_CHECKS=1` the whole suite has not run on this code. RV32 has not run at all.

## 18. References

- `logic/textbook/lib/11.js` and chapter 11: `deref`, `bind`, `wake`, `unifiable`, and the library.
- `ttmp/2026/12/23/CTK-LOGIC-002--…/sources/01-logic-engines-on-mid-implementation-guide.md`, Section 16.
- CTK-PROLOG-002, design guide: the collector, the trail, the slot table. CTK-PROLOG-004, design guide, Section 4.4: the other words of the kind `1111`.
- `apps/prolog/src/compile.ts`: `match`, `inline`, `body`, `continuations`. `collect.ts`: `$mark`, the loop `trail`. `walk.ts`: `$unify`, `$note`. `side.ts`: `$copy`.
