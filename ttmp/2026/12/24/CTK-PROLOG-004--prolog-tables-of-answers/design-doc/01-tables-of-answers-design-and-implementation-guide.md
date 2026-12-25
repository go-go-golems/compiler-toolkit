---
Title: 'Tables of answers: design and implementation guide'
Ticket: CTK-PROLOG-004
Status: active
Topics:
    - prolog
    - compiler
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/capture.ts
      Note: Environments to terms and back, new in this ticket
    - Path: repo://apps/prolog/src/tables.ts
      Note: The tables, new in this ticket
    - Path: repo://apps/prolog/src/library.ts
      Note: The evaluation of a table as clauses
    - Path: repo://apps/prolog/src/link.ts
      Note: What a tabled predicate is compiled to
    - Path: repo://apps/prolog/src/store.ts
      Note: The memory that tables take their blocks from (CTK-PROLOG-003)
    - Path: repo://logic/textbook/lib/16.js
      Note: The reference
ExternalSources: []
Summary: 'The design of package P9: a goal that asks for a table that is not complete is taken out of the stacks as a term, stored, and run once for every row; groups of tables that ask each other are completed together.'
LastUpdated: 2026-12-24T15:00:00-05:00
WhatFor: To understand and build the directive table/1, reset/3 and shift/1 in apps/prolog.
WhenToUse: Before changing capture.ts or tables.ts, or anything that puts an address into a variable of a library clause.
---

# Tables of answers

Analysis, design and implementation guide for ticket CTK-PROLOG-004 (package P9 of the roadmap CTK-LOGIC-002).

This guide is for somebody who knows TypeScript and has not worked on `apps/prolog`. Section 1 says what is to be built. Section 2 repeats what is needed of the compiled program. Section 3 follows one query from its first call to its last answer. Sections 4 to 9 are the design: goals that are taken out of the stacks, tables in memory, one table, several tables that ask each other, errors, and negation. Sections 10 to 16 are for reference: memory, what stays out, alternatives, interfaces, invariants, steps and tests.

## 1. The task

```prolog
edge(a, b).  edge(b, c).  edge(c, a).
path(X, Y) :- edge(X, Y).
path(X, Y) :- path(X, Z), edge(Z, Y).
```

The query `path(a, Q)` has three answers, but Prolog does not find an end. The second clause calls `path(a, Z)`, which is the same question again, and its second clause asks it once more. With the goals in the other order, `edge(X, Z), path(Z, Y)`, the run goes round the circle a, b, c for ever and gives each answer again and again.

With the directive `:- table path/2.` in front, the program has to end in both orders, on every graph, and give each answer once. The idea is to write down every question that has been asked, together with its answers. If a question is asked again while it is still being answered, the goal that asks does not begin the same work once more. It **waits**, and gets every answer that is found from then on, including those that it helps to find.

Three things are to be built:

- `reset/3` and `shift/1`, with which a program takes the rest of a running goal out of the machine as a term. They are useful alone, and tables rest on the same functions.
- The directive `table`, for predicates that call themselves and for several that call each other.
- `abolish_all_tables/0`, which forgets the answers.

A program without the directive and without these names has to be compiled to the same code as before.

## 2. What you need to know of the compiled program

`apps/prolog` compiles the clauses and one query to a program in Mid, the intermediate language of this repository. The guides of CTK-PROLOG-001 (goals that are terms), 002 (memory that is taken back) and 003 (clauses that change) explain it in full. This section has what the design below uses.

**Values.** A value is a word of 32 bits, a *cell*. The low two bits say what it is: a reference to another cell, a structure, a list, or a constant. A constant has two more bits for its kind: atom, integer, or functor. The fourth kind, `1111`, is not used so far. A variable without a value is a cell that refers to itself. Terms live in the **heap**.

**Control.** Each predicate, and the rest of each clause behind each of its calls, is a function. All of them end in a jump, so nothing waits in the host's stack. What has to wait is in two areas:

- An **environment** has the variables of one clause that are needed behind a call. `E` is the address of the newest one and `CP` the number of the function that goes on. Each environment has the `E` and the `CP` of the one around it. So the rest of the whole run is a chain: the function `CP` with the variables at `E`, then the function in `E.cp` with the variables at `E.prev`, and so on.
- A **choice point** has what is needed to try the next clause: the arguments of the call, the tops of the areas, `E` and `CP`. `B` is the newest one. To fail means to jump to the function in `B.alt`, after all variables that got a value since are reset. The *trail* says which ones those are.

```text
     CP = 41 ("path 2.1", goes on with edge(Z, Y))
     E  ----> +--------------------+
              | Z   Y              |  the variables of the second clause of path
              | prev    cp = 17    |
              +--|-----------------+
                 v
              +--------------------+
              | ...                |  the variables of the function 17
              | prev    cp = ...   |
              +--------------------+
```

**Words that are no values.** Two kinds of words in an environment are addresses. A clause with a cut behind a call keeps the choice point that was the newest when it began, because the cut goes back to it; this **level** is a raw address. And clauses of the library pass such addresses on as variables: `'$barrier'(B)` gives B the level, dressed as an integer. The collector passes over both.

**The collector** finds out what an environment holds from a table. For each number of a function (its *slot*) there is a record with the distances of the words that this function and those behind it still read, the **live** words. All other words of an environment may have any content.

**Copies outside of the heap.** `$copy` copies a term to the end of the *side area*. A copy leads to nothing outside of itself, so it comes back into the heap by adding one number to each address in it. `findall/3` and `throw/1` use it, and so does the store of CTK-PROLOG-003, which keeps clauses. The store also has general functions for memory: `$allocate(bytes)` and `$release(block)`.

**Goals in line and leaves.** A library clause can contain goals whose names begin with `$`. Most are compiled to a few instructions or a call of a machine function; no program can name them. A *leaf* is one at the end of a chunk that ends in a jump of its own.

## 3. One query from the first call to the last answer

The program of Section 1 with `:- table path/2.` and the query `path(a, Q)`.

| Step | What happens | Rows of the table | Waiting |
| --- | --- | --- | --- |
| 1 | `path(a, Q)` is called. No table has the question `path(a, _)`. Table 1 is made for it, and the clauses begin | | |
| 2 | The first clause: `edge(a, Q)` gives Q = b. The row is new. Then the run fails, to look for the next answer | b | |
| 3 | The second clause calls `path(a, Z)`. Table 1 has this question and is not complete. The rest of the clause, `edge(Z, Y)`, is taken out of the stacks and stored as goal W. Then the run fails | b | W |
| 4 | There are no more clauses. Table 1 looks for goals that have not seen all rows. W is brought back into the heap | b | W |
| 5 | W gets Z = b. `edge(b, Y)` gives Y = c, a new row. Fail | b c | W |
| 6 | W gets Z = c. `edge(c, Y)` gives Y = a, a new row. Fail | b c a | W |
| 7 | W gets Z = a. `edge(a, Y)` gives Y = b. The row is known, so nothing changes. Fail | b c a | W |
| 8 | W has seen all rows, and nothing else waits. Table 1 is complete. W is given back | b c a | |
| 9 | Only now does the call of step 1 get its answers: Q = b, then Q = c, then Q = a | b c a | |

What the table held in memory after step 5, with invented addresses:

```text
  table 1 (address 9000)                       row b (9200)       row c (9240)
  +--------------------------------+           +-----------+      +-----------+
  | question  path(a, #0)          |   first   | next -----|----->| next = 0  |
  | state     open                 |---------->| b         |      | c         |
  | first, end, count = 2          |           +-----------+      +-----------+
  | waiting --.                    |                  ^
  +-----------|--------------------+                  |
              v                                       | cursor: the word that holds
  waiting goal W (9300)                               | the next row, here row b's `next`
  +--------------------------------------------+      |
  | cursor --------------------------------------------'
  | into = 9000 (rows of W go into table 1)    |
  | A = [Z]     what a row gives a value to    |
  | F = ['$frame'(41, Z, Y)]    what is left   |
  | R = [Y]     what is a row of the table     |
  +--------------------------------------------+
```

Three things in this run are typical:

- **An answer never leaves a table that is not complete.** The caller of step 1 waits until step 9. So a cut behind the call cannot leave a table half done, and nobody sees a table whose rows are still being found, except goals that wait for it.
- **Every step ends in a failure.** The evaluation of a table is a loop that goes back to the same choice point. The heap and the stacks are as they were after each round, and what has to stay is in the table.
- **Each row is handed once to each goal that waits.** W saw 3 rows, and that made 3 calls of `edge/2`.

## 4. Taking the rest of a goal out of the stacks

### 4.1 What the program sees

`reset(Goal, Ball, Rest)` runs Goal. If Goal calls `shift(T)`, and T can be made equal to Ball, the run goes on behind the `reset/3`. Rest is then a term that stands for everything that was left to do between the `shift/1` and the end of Goal. `call(Rest)` does it. If Goal has an answer without a `shift/1`, Rest is 0.

```prolog
price(Y) :- shift(number(X)), Y is X * 3.
bill(T) :- price(Y), T is Y + 1.

?- reset(bill(T), number(N), Rest), ( N = 2 ; N = 5 ), call(Rest).
T = 7 ... ;  T = 16 ...
```

Rest is a term like any other. It can be copied, stored and run more than once, and it shares its variables with the program: N is the X of the clause of `price/1`. The order of the arguments is that of SWI-Prolog and of the textbook.

### 4.2 A frame

Between the `shift/1` and the `reset/3` there is a piece of the chain of environments. For each environment in it, Rest has a **frame**: the slot of the function that goes on, and the live words of the environment, in the order of its record.

```text
  call_continuation([ '$frame'(23, T, Y),  '$frame'(20, X, Y1) ])
                       |                    `- "price/1 1.1": Y is X * 3
                       `- "bill/1 1.1": T is Y + 1
```

The outermost frame comes first. The walk through the chain goes from the inside to the outside and puts each new frame in front of the list, and the way back needs the outermost one first, because each environment has to lead to the one around it. So neither direction has to turn the list round.

To put a frame back means to make an environment on top of the stack: `prev` and `cp` are the present `E` and `CP`, then `E` is the new one and `CP` the slot of the frame. After the last frame the run jumps to `CP`.

The live words are not enough for the way back. The new environment must be as large as the old one, since later parts of the clause store variables in words that are not live yet. So in a program that can take goals out of the stacks, the record of a slot has more words, in front of those that the collector reads:

```text
  record:   kind  size  level  a  b  count | bytes of arguments, live ..., 0
            -24   -20   -16   -12 -8  -4      0                  <- the address in the slot table
```

`size` is the bytes of the variables. `level` is the distance of the level if a cut is still to come behind this slot, and 0 otherwise. `kind`, `a` and `b` are for the special cases below. Programs that do not reach `shift/1` or a table have the same records as before.

### 4.3 Words that count only for the place where they were made

A copy of a frame runs later, at another place in the stacks, and maybe more than once. A term in it means the same there. An address of a choice point does not: by then something else stands at this address, or nothing.

**A cut.** Take `p :- q, !, r` with a `shift/1` in q. Its frame has the level: the choice point that was the newest when p began. In the copy the cut gets a new meaning: it goes back to the choice point that is the newest when `call(Rest)` begins. So it removes the choices that the rest itself has made, and leaves those that were there before. The textbook and SWI-Prolog have the same rule. For the level that is one store when the frame is put back.

The level also travels in variables: the library passes it as the second argument of `'$goal'(G, B)`, and a clause with a cut inside a disjunction passes it to an auxiliary predicate. In a frame such a word must be found, or the copy would cut to a dead address. If it looked like an integer, that would need an analysis of every clause. Instead, in programs that can take goals out of the stacks, `'$barrier'(B)` and `'$newest'(B)` use the fourth kind of constant, `1111`, which exists nowhere else. When a frame is made, a word of this kind becomes the constant **CUT** (kind `1111`, address 0), and when it is put back, CUT becomes the present choice point. Other programs use the integer as before, so their code stays the same.

**`catch/3`.** The environment behind the goal of a `catch/3` has the address of the choice point that stands for its recovery (`kind` CATCH). What is left to do there is only to remove this choice point if it is the newest. In a copy that runs later, that choice point is gone. But the rest of the goal is still inside of the `catch/3` for whoever reads the program, and an error in it should be caught. So the frame of a `catch/3` is not stored as a frame. The choice point still stands there when the goal is taken out, with the second and third argument of the `catch/3` in it, and the list gets `'$catch'(Catcher, Recovery)`. On the way back, the frames in front of it are put back first; then `catch(Rest of the list, Catcher, Recovery)` is run. The machinery of `catch/3` itself makes the new choice point.

**`findall/3`.** The environment behind the goal of a `findall/3` (`kind` FIXED) has the address where its answers are collected. If the rest ran later, there would be no list to put the answer into, and the list is one result made of all answers, so it cannot be made of the answers of several runs. A `shift/1` that would leave a `findall/3` throws `permission_error(capture, goal, findall/3)`. `bagof/3`, `setof/3`, and everything built on them are the same case.

**The evaluation of a table** (`kind` TABLE) cannot be left with `shift/1` either, for the same reason: `permission_error(capture, goal, path(a, _))` with the question of the table.

**`reset/3`** (`kind` RESET). A `shift/1` looks from the inside to the outside for a `reset/3` whose Ball can be made equal to T. One that does not fit is passed, and its environment is an ordinary frame of Rest. If none fits: `existence_error('reset/3', T)`.

**`$goal/2`** (`kind` GOAL). A called conjunction `call((p, q))` runs through `'$goal'((X, Y), B)`, whose frame holds Y and B, also if Y has no cut at all. For `shift/1` that makes no difference. For tables it does (Section 8): there a cut that is still to come is an error, and an idle B must not count. So for this kind the goal Y is searched for a cut, and without one the word becomes 0.

### 4.4 The functions

```text
$measure(T):                         walks from (CP, E) to the outside
  bytes = 0
  for each (cp, e) in the chain:
    if e is the bottom:     throw existence_error('reset/3', T)
    r = record of cp
    if r.kind is FIXED or TABLE: throw permission_error(capture, goal, ...)
    if r.kind is RESET and unify(T, the Ball at e): return e
    bytes += bytes of the frame
$frames(stop):                       the list, built at the top of the heap
  list = []
  for each (cp, e) from (CP, E) until e = stop:
    list = [frame(cp, e) | list]
$resume(list):                       the way back
  while the list is not empty:
    if its head is '$catch'(C, R): go on with the predicate '$guarded'(list)
    take room for r.size bytes on top of the environments; prev = E, cp = CP
    store the words, CUT as the newest choice point; if r.level, store that, too
    E = the new one, CP = the slot
  jump to CP
```

The unification with a Ball that does not fit may have given values to some variables before it fails. The trail notes only variables that are older than the newest choice point. So for the time of this test `HB`, the border, is set to the top of the heap: then all of them are noted and can be reset.

`$measure` knows how many bytes the list needs. If the heap has no room for them, the machine does what `call/1` does in this case: it asks for so many bytes, makes the call of `shift/1` again, and the heap test at its entry collects.

**What a word of the kind `1111` is.** Its other 28 bits are an address `p` divided by 4. The range of `p` says which of its uses it is. `isBarrier` and `isNumbered` in `machine.ts` test for a range, and nobody else tests for this kind alone:

| `p` | Meaning | Where such a word can stand |
| --- | --- | --- |
| 0 | CUT, a barrier in a frame | in Rest, and so in every term that has it: in questions, rows and waiting goals, too |
| 4 to the beginning of the heap | #n, the variable number n in a question or a row: `p = 4 (n + 1)` | in the store, and in the heap during one machine function |
| in the heap | free for CTK-PROLOG-005: a variable with goals that wait for its value | |
| in the choice area | a barrier | in environments and arguments |

CUT and the numbers can stand side by side in one row, for example in `t(R) :- reset(q, b, R)`, where Rest has a cut and variables. So whoever brings a row into the heap has to tell them apart. For the built-in predicates CUT is a constant that is no name: `atomic(C)` is true, `atom(C)` is not, and `call(C)` is `type_error(callable, C)`. A frame is meant to be called as it was made. A program can take one apart with `=../2` and build another one with a different word in the place of CUT. `$resume` checks the functor, the slot and the number of words, and not what each word is, so the cut in this frame then goes to a wrong address, and the run ends with a trap. A check would need the positions of the barriers in the record.

The heap begins at 64 KB or higher, so a question or a row can have 16,383 different variables. One with more throws `representation_error(table_variables)`.

`call_continuation/1` is a predicate that programs can see, as in SWI-Prolog. `$resume` checks the form of each frame: the functor, a slot that belongs to a continuation, and the number of words. Anything else is `type_error(continuation, X)`.

## 5. Tables in memory

### 5.1 Where they live

Three places were compared.

| | Records in the store of P6 | An area of their own | Relations of `apps/datalog` |
| --- | --- | --- | --- |
| Rows with any term, also with variables | yes, copies as for clauses | yes | no: columns are numbers of constants |
| Give back waiting goals while tables stay | `$release` | needs a second allocator | rows only grow |
| Speed of a new row | a block for each row | could be denser | dense rows, indexes for each join |
| What has to change elsewhere | nothing | nothing | the hash index moves to `packages/` |

Relations of the Datalog engine fit badly. Their memory is laid out for a fixed set of relations when the program is compiled, while a Prolog program makes a table for each question, a thousand for a chain of a thousand nodes. And their columns are constants. What both engines could share is a hash table of rows, about forty lines, which is too little for a package.

An area of its own would need an allocator with the same abilities as the one of the store, because waiting goals are given back in another order than they are made. So the tables take **blocks of the store**. They use `$allocate` and `$release` and nothing else of it: no clause record, no reader. The area of the store exists if a program can reach a goal that changes clauses, or a table. Its size is the option `storeBytes`.

The words that say where the tables are (`TABLES` below) stand in the first page of the memory.

### 5.2 Records

All addresses in these records are addresses of blocks in the store, or 0. **No word in them leads into the heap.** Every term in them is a copy that leads to nothing outside of its own block.

A row, 24 bytes for one constant:

| Word | What it states | When that ends | Who reads it |
| --- | --- | --- | --- |
| `chain` | the next row in the same bucket | when the table is complete | the search for an equal row |
| `hash` | the hash of the row | never | the same, and the growth of the buckets |
| `next` | the row that was added after this one, or 0 so far | never | goals that wait; calls that read a complete table |
| cells | the values of the variables of the question, and behind them the blocks of these terms | never | as `next` |

A waiting goal:

| Word | What it states | When that ends | Who reads it |
| --- | --- | --- | --- |
| `next` | another goal that waits for the same table | when the group is complete or given up | `$behind`, `$complete`, `$abandon` |
| `cursor` | the address of the word that holds the next row for this goal. If that word is 0, the goal has seen all rows | it moves with each row that is handed over | `$behind`, `$give`, `'$left'` |
| `into` | the table that gets the rows which this goal finds | when that table is given up: then this record goes first | `$waiting`, `$abandon` |
| cells | A, F and R of Section 3 | never | `$waiting` |

A table:

| Word | What it states | When that ends | Who reads it |
| --- | --- | --- | --- |
| `chain`, `hash` | its place among the questions | when it is forgotten | `$table` |
| `state` | `open`: rows may still come. `complete`: none will come. `old`: complete and forgotten, but somebody reads its rows | open to complete to old, never back | `$table`, `$forget` |
| `vars` | how many variables the question has: the cells of a row | never | every reader of rows |
| `rows` | four words: how many rows there are, where the buckets of their hash table begin, the number of buckets - 1, and the only bucket as long as there are at most 8 rows | with each new row; when the table is complete, buckets in a block of their own are given back | the search for an equal row |
| `first`, `end` | the first row, and the address of the word where the next one will be linked | with each new row; `end` counts only while the table is open | everyone who reads rows; `$answer` |
| `waiting` | the goals that wait for it, the newest first | when it is complete they are given back | `$behind` |
| `turn` | from here on, goals may not have seen all rows. True only while the table is on the agenda | a new row or a new goal sets it back to `waiting` | `$behind` |
| `agenda` | 0 if it is not on the agenda; otherwise the table behind it there, or 1 at the end | with `$behind` | `$behind`, `'$more'` |
| `below`, `order` | the open table that was made before it, and how many there are up to this one | when it is complete or given up | `$suspend`, `$behind`, `$abandon` |
| `outer` | if it leads a group: the leader of the next older group. A table leads if and only if it is on this list | when it leads no more. That can happen in every call that a goal makes which it has put back (8.1) | `$suspend`, `'$leads'`, `$behind`, `'$more'`, `$complete` |
| `base`, `around` | the newest choice point when its question was asked, and the evaluation around its own. True as long as its clauses run or it hands out rows, also after it has stopped leading | with `'$join'` or `'$complete'`, whichever comes | `$abandon` |
| question | the goal, with constants in the place of its variables (Section 6.1) | never | `$table`, messages |

The word `waiting` of a table that is complete is 0, and so is `turn` if the table is not on the agenda or nobody waits. Rows of 8 and less are compared one after the other.

`TABLES`, a few words in the first page: `goals`, four words like `rows`, for the questions; `agenda`, the first table on it; `open`, the youngest open table; `leader`, that of the youngest group; `running`, the innermost evaluation; `old`; `need`, `rest`, `table` and `list`, with which machine functions give more than one result; and the four counters of Section 7. `start` sets all of them to their first values and the store to its first state, so nothing of one run is left in the next.

## 6. One table

### 6.1 To find the question

Two goals ask the same question if they are equal up to the names of their variables: `path(a, Q)` and `path(a, Z)` do, `path(a, a)` does not. The first call that asks gives every variable of its goal a number, in the order in which they appear from left to right:

```text
$number(t):    for each variable of t that has no value yet, from left to right:
                   note it on the trail and give it the constant #0, #1, ...
```

The constants are of the kind `1111` again (Section 4.4 says how its uses are kept apart). While the variables have these values the goal is an ordinary term without variables, `path(a, #0)`. So hash, comparison and copy need no rule for variables at all: the hash is computed over the cells, `$same` (which `==/2` uses) compares, and `$copy` makes the question that is stored. Then the trail is taken back and the variables are free again. The trail also has the list of the variables, which is the list V of the call: a row has one cell for each of them.

`$hash(term, seed)` walks through a term from left to right and mixes each constant and each functor into the number. A list counts as a functor. It has nothing to do with tables: a later index on the first argument of stored clauses can call it.

### 6.2 To add a row

`$answer(T, V)` gets the list V, whose elements have values now. In most programs all of them are constants. Then the hash is computed in one loop, the bucket is searched, and a new row is one block. If an element is something else, the elements are numbered as above, `$hash` and `$same` do the rest, and the copy goes through the side area. Up to 8 rows are compared one by one without a hash table, because most tables of a program like `fib/2` have one row.

A row that is there already changes nothing. That is why the run ends: a graph has finitely many different answers.

### 6.3 The evaluation

The compiler gives the clauses of a tabled predicate another name, and the predicate gets one clause:

```prolog
path(X, Y) :- '$table'(S, T, V, path(X, Y)), '$asked'(S, T, V).
'$enter'(path(X, Y)) :- '$clauses path/2'(X, Y).
'$clauses path/2'(X, Y) :- edge(X, Y).
'$clauses path/2'(X, Y) :- path(X, Z), edge(Z, Y).
```

`'$table'` finds the table of the question or makes one. S is the state, T the address dressed as an integer. A new table is open from this moment on and leads a group of its own. Everything that can fail (no room for V, no block) comes before that, so there is never a table that was made and is not on the list of open ones.

The rest is in the library, once for all predicates:

```prolog
'$asked'(new, T, _) :- '$question'(G, V, T), '$enter'(G), '$answer'(T, V), fail.
'$asked'(new, T, V) :- '$close'(T, V).
'$asked'(open, T, V) :- '$wait'(T, V).
'$asked'(complete, T, V) :- '$rows'(T, V).

'$close'(T, _) :- '$behind'(W, T), '$bring'(W).            % has no answers
'$close'(T, V) :- '$more'(T), !, '$close'(T, V).
'$close'(T, V) :- '$leads'(T), !, '$complete'(T), '$rows'(T, V).
'$close'(T, V) :- '$join'(T), '$wait'(T, V).               % T has not led, or leads no more

'$bring'(W) :- '$waiting'(A, F, R, I, W), '$hand'(W, A, F, R, I).
'$hand'(W, A, F, R, I) :- '$give'(W, A), '$resume'(F), '$answer'(I, R), fail.
'$hand'(W, A, F, R, I) :- '$left'(W), !, '$hand'(W, A, F, R, I).

'$wait'(T, V) :- '$suspend'(T, V), fail.
```

**The evaluation has terms of its own.** `'$question'(G, V, T)` in the first clause copies the question from the table into the heap, with new variables, and makes the list of them. The caller's goal is not used for that, and only `'$table'` ever sees it. So nothing of the caller can take part in the evaluation. Two things follow. A goal that hangs on a variable of the caller (CTK-PROLOG-005) cannot reject rows of the table. And everything that a waiting goal holds was built above the heap top of its leader, which is used in Section 10.

`'$behind'(W, T)` gives a goal that has not seen all rows of its table, as long as T leads. `'$waiting'` brings it into the heap. `'$give'(W, A)` makes the elements of A equal to the next row and moves the cursor. `'$resume'` puts the frames back and jumps into them, and when they are done the run comes to `'$answer'(I, R)`, which adds a row to the table that the goal works for.

The first clause of `'$hand'` leaves its choice point, so after the `fail` the second clause asks whether there are more rows. A goal that waits for the very table that it adds rows to sees them in this same loop. In the example of Section 3 the goal W is brought into the heap once, and gets all three rows.

A question that is complete costs one search and no choice point for its last row:

```prolog
'$rows'(T, V) :- '$first_row'(R, T), '$row'(R, V, T).
'$row'(R, V, _) :- '$last_row'(R), !, '$take'(R, V).
'$row'(R, V, _) :- '$take'(R, V).
'$row'(R, V, T) :- '$row_after'(N, R), '$row'(N, V, T).
```

### 6.4 To wait

`$suspend(T, V)` walks through the chain from the goal that asks to the nearest environment of the kind TABLE. That is the one behind `'$enter'(G)` or behind `'$resume'(F)` above. Both hold a table and the list for its row, and the record says in which words. The frames up to there are F, its list is R, its table is `into`, and A is V, the variables of the question that was asked.

This is `reset/3` and `shift/1` without the detour. In the textbook `run` calls `reset/3` and stores what it gets. Here nothing of the evaluation would do anything between the `shift/1` and the store except pass the terms on, so the leaf that takes the goal out also stores it. Both use `$frames` and `$resume`.

## 7. What it costs

### 7.1 Copies

The frames from the goal that asks up to its evaluation are copied once when the goal begins to wait: from the stack to the heap, to the side area, and to the store. They are copied back into the heap once for each time that `'$behind'` finds the goal, and are put on the stack once for each row.

How much that is depends on the program and not on the number of nodes:

| The recursion of `path`, one start node, a circle of n nodes | Tables | Waiting goals | Rows handed over |
| --- | --- | --- | --- |
| `path(X, Z), edge(Z, Y)` | 1 | 1 | n |
| `edge(X, Z), path(Z, Y)` | n | n | n² |
| `path(X, Z), path(Z, Y)` | n | n² + n | n²(n + 1) |

A waiting goal of `path/2` has one frame with two variables and takes 72 bytes. For a **chain** of 1,000 nodes with `edge(X, Z), path(Z, Y)` nothing is copied at all: the table of node 1,000 is complete before node 999 goes on, so no goal ever waits. There are 1,000 tables with 500,500 rows together, which is the size of the result.

The case that costs is another one: ordinary recursion between the evaluation and the goal that waits. If `p :- walk(1000)` and the 1,000th call of `walk` asks for an open table, 1,000 frames are copied, and each round of `'$resume'` puts 1,000 environments on the stack. This is known for this method. The alternative, to leave the environments where they are and to forbid the stack to shrink below them, is compared in Section 12.

The order in which goals are picked matters for the number of copies back into the heap. The agenda gives the table that got a row last. On a circle the new rows then travel round it in growing groups: each goal is brought back a few times and not once for each row. The machine counts them.

A third number is the search in `$behind`. `turn` goes back to the first goal with each new row, and goals that have seen everything are passed one by one. With n² waiting goals this could cost more than the rows themselves. It does not on the circle: the search grows a little more slowly than the rows. For `path(X, Z), path(Z, Y)`:

| n | Rows handed over | Goals brought back | Goals looked at | For each row |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 80 | 30 | 84 | 1.05 |
| 8 | 576 | 108 | 454 | 0.79 |
| 16 | 4,352 | 408 | 2,826 | 0.65 |
| 32 | 33,792 | 1,584 | 19,474 | 0.58 |
| 64 | 266,240 | 6,240 | 143,394 | 0.54 |

A test compares the first and the last but one of these columns: at most two goals looked at for each row.

### 7.2 Times

All paths in random graphs with twice as many edges as nodes, on the CPU for timing of the machine uu (`scripts/04-speed.ts paths`, results in `sources/prolog-004-speed.md`). Milliseconds, the best of 7 runs. "Each" asks `node(X), path(X, _)`, so there is one table for each node.

| Recursive rule | Nodes | Rows | Datalog, Wasm | `path(_, _)`, Wasm | Each, Wasm | Each, machine code | Each, with a table for `edge` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `path(X, Y), edge(Y, Z)` | 400 | 105,376 | 20.6 | 31.2 | 26.3 | 24.0 | 25.5 |
| `edge(X, Y), path(Y, Z)` | 400 | 105,376 | 15.4 | 26.3 | 14.2 | 10.1 | 14.6 |
| `path(X, Y), edge(Y, Z)` | 1,000 | 671,577 | 62.9 | 485 | 360 | 226 | 149 |
| `edge(X, Y), path(Y, Z)` | 1,000 | 671,577 | 53.4 | 215 | 92.8 | 66.7 | 99.4 |
| `path(X, Y), path(Y, Z)` | 200 | 23,417 | 23.8 | 233 | 130 | 96.1 | 142 |

- One question for all pairs has one hash table with all rows, and takes longer than one question for each node in every line.
- In the third line more than half of the time is in `edge(Y, Z)`. It is called once for each row, and the switch on the first argument compares it with up to 1,000 constants, one after the other. As a table, `edge` is found by its hash. A better switch in `compile.ts` would help every program with many facts. It is not part of this ticket.
- The seven programs without tables need between 0.970 and 1.029 of the time that they needed before this ticket.

## 8. Several tables that ask each other

### 8.1 Groups

With `edge(X, Z), path(Z, Y)` on the circle, table a asks b, b asks c, and c asks a. None of them can be complete before the others, because each may get a row from the next. They have to be completed together.

All open tables stand on a list in the order in which they were made. This list is divided into **groups** of neighbours. The oldest table of a group is its *leader*.

- A new table is a group of its own.
- If a goal asks for an open table T, all groups that are younger than T become one with the group of T. The youngest table is the one whose evaluation asks, or it was asked by it. Everything younger than T was made while T's group was at work and may wait for T now.
- When the clauses of a table are done and it does **not** lead its group, it is not finished: a row may still come. The goal that asked for it waits, like any other. The evaluation of the table is over.
- When the clauses of a leader are done, it hands rows to the goals of its group, `'$close'`, until no goal is behind. If it still leads then, all tables of the group are complete.
- **A table can stop leading at any time while it hands out rows.** A goal that is put back runs program code, and that can ask for a table which is older than the leader. The groups become one, and the rest is the work of the older leader. So `'$behind'` and `'$more'` look at every step whether T still leads, and the end of `'$close'` has two cases. If T does not lead any more, it is in the same position as a table whose clauses are done and that never led: its evaluation is over (`'$join'`), and the goal that asked for it waits.

This program needs the last rule. It is a test with this name, `leader`:

```prolog
:- table a/1, b/1.
a(X) :- b(X).
a(1).
b(X) :- b(_), a(X).
b(2).
```

The question `a(_)` makes table a, and its first clause makes table b. The first clause of b waits for b itself. The second one gives the row 2. Now b leads and hands 2 to its waiting goal, which asks for a. That table is open and older, so a leads the group of both from then on. No goal of b is behind at this moment. To complete b here would leave it with the row 2 alone, but `b(1)` follows from `a(1)`, which is found later.

```text
  open tables, youngest first          c asks for a:

  c  leads                             c
  b  leads            ---------->      b
  a  leads                             a  leads
```

Uniting is a loop that takes leaders off their list as long as they are younger than T. A table stops being a leader once, so all of these loops together take no more steps than there are tables.

### 8.2 The agenda

A table stands on the agenda if one of the goals that wait for it may not have seen all rows. A new row puts its table there if some goal waits for it, and a goal that begins to wait puts the table there if it has rows. `$behind(L)` takes the first table and looks for a goal whose cursor stands at a row, beginning at `turn`. If there is none, the table leaves the agenda.

The agenda belongs to all groups at once, and the newest entry is first. A table that does not lead takes nothing from it. A leader L takes only tables that are not older than itself. *If L still leads, everything that was put on the agenda since L was made is at least as young as L*: a row goes into a table that is being evaluated, which is L or younger, and a goal that waits for an older table unites the groups, after which L does not lead.

### 8.3 Why the tables are complete then

When the agenda has no table of the group left, three things hold. All clauses of every table in the group have been run up to their ends or up to a goal that waits. Every goal that waits for a table of the group has been run with every row of it. And no goal of the group waits for a table outside: one that is older would belong to the group, and one that is younger is complete. So no clause can give a row that is not there. All rows were found by running clauses, so none is there without a reason.

### 8.4 The same circle

`path(a, Q)` with `edge(X, Z), path(Z, Y)`; tables a, b, c.

```text
  a: row b.   asks b
    b: row c.   asks c
      c: row a.   asks a, which is open: goal 1 waits for a, for c.   a, b, c are one group
      c: clauses done, does not lead: goal 2 waits for c, for b
    b: clauses done, does not lead: goal 3 waits for b, for a
  a: clauses done, leads
     goal 3 gets c        a: b c
     goal 2 gets a        b: c a
     goal 3 gets a        a: b c a
     goal 1 gets b c a    c: a b c
     goal 2 gets b c      b: c a b
     goal 3 gets b        known
  complete: a, b, c.  9 rows handed over
```

## 9. Negation, conditions, and errors

### 9.1 Goals that need all answers

`\+ path(X, Y)` is right if the table is complete, and by Section 8.1 it nearly always is: the call of a new question comes back when it is complete. The exception is a question of the same group. Take `win(X) :- move(X, Y), \+ win(Y)` with moves in a circle. Then `win(a)` needs to know that `win(b)` has *no* answer, which needs `win(a)`.

The goal cannot wait here. `\+ G` is compiled to a clause `aux :- G, !, fail.` and one behind it. A waiting goal would come back with a cut that is meant for the choice point of the second clause, which has been tried long before. The same holds for the condition of `->`, for `once/1`, for a cut behind the call in the same clause, and for `findall/3`. So `$suspend` looks for a frame with a cut that is still to come (`level`, or a word that is a barrier) and for the kind FIXED, and throws

```text
error(incomplete_table(win(b), win(a)), _)
```

with the question that is not complete and the one that needs it. The textbook throws `incomplete_table(win(b))`. A program with such a circle has no meaning in ordinary logic with two truth values; well-founded semantics gives it a third one, and it stays out (Section 11).

The refusal can come although a cleverer order would find an answer: the groups are larger than the true circles of questions if tables between them have not been completed yet. It never gives a wrong answer.

A program can still get one if it catches the error itself. `catch(Goal, _, fail)` turns "this cannot be known yet" into "no", and the rows that this misses depend on which tables were complete before. The random programs contained such a goal until the long round of phase 4 compared one with full and with empty tables.

### 9.2 What an error does to open tables

An error goes to the `catch/3` that began last, which stands at a choice point C. The evaluations that began after it will never be finished, so their tables must go: a table that stayed open would make every later goal wait for ever, and one marked as complete would lack rows.

`running` leads to the innermost evaluation, and `around` from each to the next outer one. The evaluation of a table began inside of the `catch/3` if C is not older than `base`, the newest choice point at its beginning. Let m be the oldest table for which that holds.

```text
$abandon(C):
  m = 0;  while running and running.base >= C: m = running; running = m.around
  if m = 0: return
  take leaders with order >= m.order off their list
  take tables with order >= m.order off the agenda
  for each open table older than m: drop the goals that wait for it and work for m or a younger table
      (they are at the front of the list, because they came last); turn = waiting
  for each open table with order >= m.order: forget its question; give back rows, goals, buckets, table
```

Why *all* tables with a higher order go, also those whose clauses are done: they were made during m's evaluation and belong to a group whose leader is m or older, so their rows would have been completed by work that is lost. Tables that are complete stay, whatever happened later.

An evaluation whose clauses are done and that does not lead takes itself off `running` (`'$join'`). From then on its `base` says nothing. The work that is left belongs to the leader, whose evaluation still runs. A leader leaves `running` when it is complete, or with `'$join'` if it has stopped leading. Between the moment when it stops and its `'$join'` it stays on `running`, because it may be in the middle of handing rows to a goal: an error that ends this has moved the cursor of that goal, and the row would be lost if the table stayed.

An error in a goal that has been put back is caught by a `catch/3` that has been put back with it. That one began after the evaluation of the leader, so nothing is given up.

A cut cannot end an evaluation. A cut inside of it goes back to a choice point that is younger than its beginning, and a cut outside runs only after the call has given an answer, and then the table is complete.

## 10. Memory

**The collector does not change.** It finds what is live in the stacks, and tables are in none of them. While `'$hand'` runs, the terms of its waiting goal are ordinary terms in the heap that the choice point of `'$hand'` holds. The numbers T, W, I and R in library clauses are integers for the collector. No word in the store leads into the heap, so there are no roots there.

**Who gives back what:**

- `$complete` gives back the waiting goals of all tables of the group and their buckets. The rows and the question stay.
- `$abandon` gives back everything of the tables that are given up.
- `abolish_all_tables/0` gives back complete tables. Open ones stay, since an evaluation is at work. A call may still be reading a complete one: then its choice point is one of `'$row'/3`, and the third argument is the table. The function walks through the choice points and marks these tables. A marked one is forgotten, so the next question is evaluated anew, but its memory is given back only by a later `abolish_all_tables/0` that finds nobody reading. That is on purpose: the end of the last call that reads it is not announced to anybody, and a program that forgets tables once and never again keeps one set of them too long at most.
- `start` sets the store back at the beginning of a run.

If the store is full, `$allocate` gives 0. Removed clauses may still wait there for calls that are over, so the slow path is that of `$insert`: `$settle`, and once more. Then the machine throws `resource_error(memory)`. A caught error gives the tables back that it ended, so the program can go on.

**Terms of any size.** A question, a row and a waiting goal can be as large as the heap allows. The goal in front of the one that brings a term into the heap knows its block, and so its size. If the heap has no room for it, the entry of the next call collects first. A waiting goal alone always has room: its terms and frames stood above the heap top of its leader once, and that is where it comes back. But the goal and its next row together can be too much, so `'$behind'` asks for both at once, and `'$left'` for each further row. For a question that is asked, and for frames, the size is known only in the machine function. It answers that there is no room, and the call is made again after a collection that is asked to free so many bytes. What must hold for that is in the invariants (Section 14): until the room is there, nothing has changed.

## 11. What stays out

- **Best answers**, `:- table path(_, _, min)`. A better row takes the place of another one, so goals that wait must see the change, and the rows need an index on the other columns. The textbook has it (16.7) and `apps/datalog` does it. The reader refuses the form with its place in the text. It is the most useful next step.
- **Tables that follow changed clauses.** A table made before an `assertz/1` keeps its rows. `abolish_all_tables/0` is the way out. A predicate cannot be both `dynamic` and `table`.
- **Well-founded semantics**: a third truth value for circles through negation.
- **A more general question answers a special one.** `path(a, b)` gets a table of its own although `path(a, _)` is complete. To find a more general question needs another index than a hash.
- **The first answer before the table is complete.** It would save work if only one answer is wanted, and it would bring back tables that a cut leaves half done.
- **Goals that wait for a value** (CTK-PROLOG-005) together with tables. If a variable of a question carries such a goal, two calls that differ only in this goal should share one table: the table has all rows, and each caller rejects those that its goal does not accept. The evaluation is ready for that, since it never sees the caller's variables. What is missing: `$number` has to accept a variable that carries a goal and must not store the goal, and the values that `'$take'` gives to the caller's variables have to wake the goals. A row with a variable that got such a goal *during* the evaluation has no meaning yet, because a row keeps terms only. It should be refused until there is a rule for it.
- **An index in stored clauses.** `$hash` is built such that it can be used there.
- **More than 254 variables in a frame.** A structure has at most 255 arguments. The compiler refuses such a clause in a program that can take goals out of the stacks.

## 12. Alternatives

**Leave the environments in place** (SLG-WAM, as in XSB). A goal that waits keeps its environments and choice point on the stacks, and the stacks may not shrink below them. Nothing is copied. But the registers for the frozen tops, a trail that can be run forwards, and a collector that knows several living branches touch every part of the machine, and programs without tables pay for a part of it. The cost of copying that it avoids is small in the usual programs (Section 7).

**Copy the stacks as bytes** (CAT). A copy of the raw stack segments needs that they come back to the same addresses. With a collector that moves terms the addresses in it would have to be corrected.

**Evaluate again until nothing changes** (linear tabling, as in B-Prolog). No goal waits. A goal that asks for an open table gets the rows that are there, and the leader runs all its clauses again until a round adds nothing. It needs none of Section 4. But each round does all the work of the earlier ones: on a circle of n nodes that can be n rounds.

**Compile tabled predicates with `apps/datalog`.** For programs that are Datalog this is faster in nearly all cases of Section 7.2, since rows are dense and joins are planned. It does not cover terms, arithmetic with unbounded results, calls of other predicates, or one question at a time.

**Rest as a closed block of memory instead of a term.** A frame could stay outside of the heap. As a term it is collected, copied and stored by what exists, and a program can use it.

**A copy of the waiting goal for each row.** The textbook stores and copies it for each row. The loop `'$hand'` copies it once for all rows that are there.

## 13. Interfaces

**For programs**

| | |
| --- | --- |
| `:- table path/2, edge/2.` | Directive. Also `[p/1, q/2]` and `path(_, _)`. Refused with its place: other arguments, `dynamic` predicates, built-in ones |
| `reset(Goal, Ball, Rest)` | Section 4.1 |
| `shift(Term)` | Section 4.1 |
| `call_continuation(List)` | What Rest is a goal of |
| `abolish_all_tables` | Section 10 |

The four predicates are in `EXTRAS`: a program that defines one of them keeps its own definition, and the library does not notice, because it calls only names with `$`.

**For TypeScript**

```ts
interface Options {
  /** predicates such as `path/2` whose answers are kept in tables */
  tabled?: readonly string[];
  /** room for clauses that can change and for tables */
  storeBytes?: number;
}
interface Source { tabled: { key: string; at: Position }[] }      // reader.ts, as `dynamic`
```

**Machine functions.** All give an i32. If the heap has no room, `TABLES.need` says how much is needed.

```ts
// walk.ts
number(term): number;             // the length that the trail had; 0 after an error
hash(term, seed): number;         // the variables have numbers. After an error the word `error` of the run says so
// capture.ts
measure(ball): number;            // E of the reset/3; 0 after an error
frames(stop): number;             // the list, at the top of the heap
resume(list): number;             // 0: go on at CP. Otherwise what is left of the list, with '$catch' in front; 2 after an error
// tables.ts
table(goal): number;              // the atom new, open or complete, with TABLES.table and .list; 0 after an error; 1: no room
answer(table, list): number;      // 1; 0 after an error
suspend(table, list): number;     // 1; 0 after an error; 3: no room
behind(leader): number;           // a goal that has not seen all rows, or 0
more(leader): number;             // 1 if it leads and `behind` may find more
waiting(goal): number;            // the address of A, F and R in the heap
give(goal, list): number;         // 0
take(row, list): number;          // 0
complete(leader): number;
abandon(choice): number;          // called by $throw and $full
abolish(): number;
```

**Files.** `src/capture.ts` (Section 4) and `src/tables.ts` (5 to 10) are new. `walk.ts` gets `$number` and `$hash`. `library.ts` gets the clauses, `link.ts` makes the clauses of 6.3, `reader.ts` reads the directive, `collect.ts` writes the longer records, `side.ts` calls `$abandon` and copies several cells at once, and `compile.ts` has the goals in line.

## 14. Invariants

1. **A row is given only by a complete table or to a waiting goal.** Everything about cuts rests on it. Only `'$rows'` and `'$give'` read rows, and `'$rows'` is called only for `complete` and behind `'$complete'`.
2. **An open table is on the list of open tables, and its evaluation, or that of its leader, is on the stacks.** So a goal that asks for an open table always finds an environment of the kind TABLE. `'$table'` makes a table and puts it on the list in one step, `$abandon` takes away what an error leaves, `$complete` the rest.
3. **`running` has the evaluations whose end is still to come, the innermost first, and their `base` grows from the outside to the inside.** `$abandon` stops at the first one that stays.
4. **No frame has an address in a word that is taken for a term.** Addresses are made by `'$barrier'`, `'$newest'`, `'$side'`, `'$in_findall'`, `'$first'`, `'$next'` and the goals of tables. A clause of the library that keeps one behind a call must have a kind of its own. A test walks through the whole library and checks that.
5. **Before a function answers that there is no room, it has changed nothing** that the repeated call would see: no table is made, no cursor moved. The call begins again from its arguments.
6. **`$number` is taken back before anything else can happen**: no collection, no error and no other walk sees a variable with a number. A function that throws takes the trail back first.
7. **`turn` = `waiting` whenever a row or a goal is added.** Otherwise a goal in front of `turn` would miss the row, and the table would be complete without it.
8. **Only the leader completes, and it asks whether it leads directly before it does.** Every goal that is put back can end that.
9. **The uses of the kind `1111` have separate ranges** (Section 4.4). Whoever adds one adds its range there, and whoever tests for one tests for the range and not for the kind.
10. **Memory is given back only by the owner at the end of its life**: goals and buckets by `$complete`, tables by `$abandon` and `abolish_all_tables/0`. In the stress mode of the tests a block that is given back is overwritten, so a later use shows.

## 15. Steps

1. `reset/3` and `shift/1`: kinds and sizes in the records, `$measure`, `$frames`, `$resume`; cuts, `catch/3`, `findall/3`. The six programs of Interactive 16.3.
2. `$number`, `$hash`, the search for questions and rows, the directive, one table. Left recursion ends.
3. Groups, the agenda, errors, negation.
4. `abolish_all_tables/0`, large terms, memory.
5. Random graphs beside `apps/datalog`, random programs beside the textbook, planted mistakes, times.

Steps 2 to 4 need the store of CTK-PROLOG-003 for its blocks.

## 16. Tests

- **The six programs of Interactive 16.3**, with and without optimizing, and their answers from the textbook's machine.
- **A goal that shifts, with a handler that calls the facts, is the goal that calls the facts itself**: the textbook's random programs for `reset/3`, on both machines.
- **`path` in four forms** (left, right, both, and two predicates that call each other) on random graphs, beside `apps/datalog`: the same set of rows, none twice. One compiled program answers for many graphs: the edges are clauses that can change, or a term in the query.
- **The numbers of Section 7**: tables, waiting goals and rows handed over on circles.
- **Random programs with tables, negation, cuts, errors and terms** beside the textbook's machine: the same set of answers. Where one of the two refuses because of 9.1, the program does not count, and how many these are is reported.
- **Everything with a collection at every call**, where released blocks and dead cells are overwritten.
- **Errors**: caught in every place between two evaluations; after it the same questions have the right answers, and the memory of the store is the same after 1,000 rounds.
- **The library has no unmarked address in a frame** (invariant 4).
- **The rest of a goal with a cut** in a row, in a question and in a waiting goal: it does what it does without a table (Section 4.4).
- **A table that stops leading while it hands out rows** (`leader`, Section 8.1), with both first questions, and both tables afterwards.
- **Planted mistakes** for the invariants, by a script in `scripts/`.

That programs without tables have the same code as before is checked once, by a script that compares the WebAssembly of a set of programs with the commit in front of this ticket. It is a report and not a test: a later improvement of the compiler may change all of them.

## 17. References

- Work package P9: `ttmp/2026/12/23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/`, the guide's Section 16 and the package's text.
- Textbook: `logic/textbook/chapters/16.md`, `logic/textbook/lib/16.js`.
- Guides of CTK-PROLOG-001, 002 and 003 under `ttmp/2026/12/23` and `ttmp/2026/12/24`.
- B. Desouter, M. van Dooren, T. Schrijvers, *Tabling as a Library with Delimited Control*, TPLP 15 (2015). The method of Sections 4 and 6.
- T. Schrijvers et al., *Delimited continuations for Prolog*, TPLP 13 (2013). `reset/3` and `shift/1`.
- W. Chen, D. S. Warren, *Tabled evaluation with delaying for general logic programs*, JACM 43 (1996). Groups that are completed together.
- K. Sagonas, T. Swift, *An abstract machine for tabled execution of fixed-order stratified logic programs*, TOPLAS 20 (1998). The alternative with frozen stacks.
