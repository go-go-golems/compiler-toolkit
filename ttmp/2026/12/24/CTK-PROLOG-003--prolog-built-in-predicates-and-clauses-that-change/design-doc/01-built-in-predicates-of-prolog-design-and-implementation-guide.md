---
Title: "Built-in predicates of Prolog: design and implementation guide"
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
      Note: Goals in line, the end of a chunk, the exports
    - Path: repo://apps/prolog/src/arithmetic.ts
      Note: The functions of arithmetic, each in one place
    - Path: repo://apps/prolog/src/direct.ts
      Note: Which goal calls which function of the machine
    - Path: repo://apps/prolog/src/goals.ts
      Note: Goals as terms, and the errors of arithmetic
    - Path: repo://apps/prolog/src/names.ts
      Note: The rows and texts of names, and how a name is made
    - Path: repo://apps/prolog/src/walk.ts
      Note: The work stack, and every walk through terms
    - Path: repo://apps/prolog/src/library.ts
      Note: The library, where most of the new predicates are clauses
    - Path: repo://apps/prolog/src/machine.ts
      Note: Areas of memory, the words of the first page
    - Path: repo://apps/prolog/src/writer.ts
      Note: The writer of the host, which formats all output
    - Path: repo://logic/textbook/lib/05.js
      Note: The reference system and its conformance table
ExternalSources: []
Summary: The design of package P5. Which built-in predicates are clauses and which are functions of the machine, one work stack for all walks through terms, a symbol table that grows, lists of any length under the collector, the order of terms, and output by a pause of the run.
LastUpdated: 2026-12-24T10:25:00-05:00
WhatFor: To understand and extend the built-in predicates of apps/prolog.
WhenToUse: Before adding a built-in predicate, and before P6 (clauses that change).
---

# Built-in predicates of Prolog

Analysis, design and implementation guide for part A of ticket CTK-PROLOG-003 (package P5 of the roadmap CTK-LOGIC-002).

This guide is written for somebody who knows TypeScript and has seen neither Prolog nor this repository. Section 2 repeats what is needed from the guides of CTK-PROLOG-001 (goals as terms) and CTK-PROLOG-002 (garbage collection and errors). Sections 3 to 9 are the design, one question in each. Sections 10 to 15 are for the person who builds it.

## 1. The task

### 1.1 What the system is

`apps/prolog` compiles a Prolog program and a query to one program in **Mid**, the intermediate language that all compilers of this repository share. Mid becomes WebAssembly, machine code, or RISC-V code (RV32), and an interpreter runs it directly. All four are called **engines**. The program runs without its compiler: what it needs at run time is either compiled into it or done by the **host**, the JavaScript program that started it.

Today such a program can call its own predicates, compute with integers, catch errors and collect answers. It cannot ask how many arguments a term has, compare two terms, sort a list, look at the letters of a name, or write anything. A predicate that the system offers for this is called **built in**. This ticket adds about 45 of them.

### 1.2 What a user sees at the end

```prolog
word(tea).  word(bob).  word(ann).
show :- findall(W, word(W), Ws), sort(Ws, [F|_]), atom_chars(F, Cs), write(Cs), nl.

?- show.
[a,n,n]
yes
```

This small program is the example of the guide. It needs all the new parts. `sort/2` compares names by their letters. `atom_chars/2` makes the names `a` and `n`, which stand nowhere in the program. `write/1` turns a term into text while the program runs, and the host has to know what the new names are.

### 1.3 What counts as done

The textbook in `logic/textbook` contains a complete, slow Prolog system and a table of 210 questions with their outcomes, `Prolog.TABLE`. The table follows the ISO standard. Today 132 outcomes are right. Of the other 78, 14 need floating-point numbers, 9 need modules, and 55 belong to this package. So the goal is 187.

## 2. The machine, as far as it is needed here

### 2.1 Cells

A term is stored in 32-bit words called **cells**. The two lowest bits say what a cell is.

| Bits | Name | The rest of the cell |
|---|---|---|
| `00` | REF | The address of another cell. A variable without a value contains its own address. |
| `01` | STR | The address of a functor cell, which is followed by the arguments. |
| `10` | LIS | The address of two cells: the first element of a list and the rest. |
| `11` | constant | Bits 2 and 3: `00` an atom, `01` an integer of 28 bits, `10` a functor cell. |

An **atom** is a name used as data, such as `bob`. A **functor** is a name with a number of arguments, such as `word/1`. The cell of an atom contains the number of its row in the **symbol table**, and a functor cell contains a row number of 20 bits and the number of arguments. Two atoms are equal exactly if their cells are equal. This is only true if each name has one row, and Section 4 has to keep it true for names that are made while the program runs.

### 2.2 Areas of memory

```text
 0        64 KB
 | words  | symbols | texts | heap | environments | choice points | log | side |
 | 1 page | 1 MB    | 4 MB  | 64 MB| 16 MB        | 16 MB         |     | 16 MB|
                      ^ new
 | tables of the collector | trail                          | live words |
                             G.tr grows ->      <- work stack
                                                   ^ new
```

The **heap** contains terms. An **environment** has the variables of a clause that are needed after a call, and a **choice point** has the state to go back to when a goal fails. The **trail** lists the variables that have to be reset then. The **side area** has terms that must survive going back: the answers of `findall/3` and a term that was thrown. The address of the heap is a constant in the compiled code, so all sizes have to be known before the first instruction is made.

### 2.3 Calls, goals in line, and the collector

A clause is compiled to one function for the part up to its first call, and one for each part behind a call. Such a part is a **chunk**. Every call, return and failure is a transfer that leaves nothing on the stack of WebAssembly or C. The state of a run is completely in linear memory. This matters for output (Section 8).

Some goals are not calls. They are compiled **in line**, into the chunk: `X = Y`, `X < Y`, `atom(X)`. A goal whose name begins with `$` is an in-line goal, or a predicate, for the library only. A program cannot write one.

The **library** is a text of Prolog clauses in `library.ts`. It is compiled together with the program, but only the predicates that the query can reach. `call/N` is defined there. When a goal can be a term, such as in `call(G)`, all predicates have to be compiled whose names occur in some term.

The **collector** runs only at the entry of a predicate, when the heap's top has reached a limit. It keeps the cells that the arguments, the environments and the choice points lead to, and slides them together. For the code between two entries there are two rules.

1. **What stands in a local variable of a Mid function is lost at a call.** Only arguments, environment words and choice points are corrected. An in-line goal cannot cause a collection, so within one goal an address stays valid.
2. **One clause may write 60 KB** (`CLAUSE`). The limit is far enough below the end of the heap for two clauses and for what the machine's functions add. Whoever needs more must ask for it first, and the next call then collects (`$ask`).

An error is thrown by a Mid function as well: `$throw` copies the term into the side area, makes the choice point of the right `catch/3` the newest one, and comes back. The caller then has to fail, and the ordinary way back leads to the catcher.

## 3. Clauses or functions?

A built-in predicate can be written as clauses in the library or as a function in Mid. The rule of this design:

> A predicate is a clause of the library. The library uses a small number of Mid functions, and each of them does one thing that clauses cannot do, or a loop that is run very often.

Three reasons. Clauses need no new thoughts about the collector: their variables are in its tables already, and the test at each entry makes room. An error is one line, `throw(error(type_error(atom, A), _))`, and the order in which errors are found is the order of the clauses. And a clause costs nothing in a program that does not reach it.

`atom_length/2` shows the form of most of them.

```prolog
atom_length(A, N) :- atom(A), var(N), !, '$length'(N, A).
atom_length(A, N) :- '$must'(atom, A), '$may'(integer, N), '$natural'(N), '$length'(L, A), N = L.

'$must'(_, X) :- var(X), !, throw(error(instantiation_error, _)).
'$must'(T, X) :- '$may'(T, X).
'$may'(_, X) :- var(X), !.
...
```

The first clause is the common case. Its head has different variables only, and in front of the cut there are tests. The compiler makes no choice point for such a clause. The second clause finds the errors, in the order of the standard: first unknown arguments, then types, then values.

### 3.1 Goals that call a function

`'$length'(N, A)` is an in-line goal. There are 25 of them, and writing a case for each in the code generator would be 25 pieces of similar code. So they are described by a table in `direct.ts`:

```ts
/** A goal in line that is a call of one function of the machine. */
export interface Direct {
  /** test: it holds if the result is 1. act: the same, but it changes something. value: the result is a cell, which is made equal to the first argument */
  readonly kind: 'test' | 'act' | 'value';
  /** the function that is called */
  readonly func: Func;
  /** does the function write on the heap? */
  readonly writes?: true;
  /** what it reads: the rows of the symbol table, or the texts of the names, too */
  readonly needs?: 'rows' | 'texts';
  …
}
export const DIRECT: Readonly<Record<string, Direct>> = {
  '$length/2': { kind: 'value', func: 'length', needs: 'texts' }, …
};
```

Only a `test` can stand in front of a cut without a choice point, because an `act` leaves something behind when a later test fails.

The code for a goal `'$f'(R, A, B)` of the kind `value` is:

```text
build the cells a, b                      # as for the arguments of a call
if writes: G.h := h
r := $f(a, b)
if r = 0: go to `thrown`                  # there is no value: the goal fails, or an error was thrown
if writes: h := G.h
match(R, r)
```

A result of 0 is never a cell of a term here: 0 would be the address of the first word of memory. After an error the newest choice point is the one of the catcher, so failing is right in both cases. A test has three results: 1 it holds, 0 it does not, 2 an error was thrown. The difference between 0 and 2 matters for a test in front of a cut, where 0 means "try the next clause" and 2 must not.

`needs` tells the compiler which tables a program must have in memory. Today a program has the symbol table if a goal can be a term or if it computes. The new second table, the texts of the names, is there only if a reachable clause has a goal with `needs: 'texts'`. This is known after linking and before the first instruction.

### 3.2 Comparisons in line

`X == Y`, `X \== Y`, `X @< Y`, `X @=< Y`, `X @> Y`, `X @>= Y` are tests. A program uses them in front of a cut, and then a clause needs no choice point. So they are goals in line for programs too, as `X < Y` is. The library has a clause for each, for `call/N`: `X == Y :- X == Y.` The same is true of `compound/1`, `callable/1`, `number/1` and `float/1` (which is never true).

### 3.3 Predicates that a program can define itself

The standard has no `append/3`, `member/2`, `length/2` or `maplist/3`, and nearly every program uses them. Many programs therefore contain their own definition. So the library has two groups. A predicate of the standard cannot be defined again. The others are in the table `EXTRAS` of `library.ts`, and a definition in the program takes the place of the one in the library, for the whole program and without a message.

This has one consequence for the library's own clauses. `bagof/3` must not call `append/3`, because the program's `append/3` may do something else. A clause of the library calls only goals in line, predicates whose names begin with `$`, and predicates of the standard. The clauses of `append/3` call `append/3`, which is right, since they are replaced together. A test checks this for all clauses.

`EXTRAS` are `append/3`, `member/2`, `memberchk/2`, `length/2`, `reverse/2`, `nth0/3`, `nth1/3`, `last/2`, `select/3`, `delete/3`, `include/3`, `exclude/3`, `foldl/4`, `maplist/2` to `maplist/5`, `sum_list/2`, `max_list/2`, `min_list/2`, `between/3`, `forall/2`, `msort/2` and `print/1`.

### 3.4 `bagof/3` and `setof/3`

`bagof(X, word(X, N), L)` collects the values of `X` for each value of `N` separately. `N` is a **free variable** of the goal: it occurs neither in the first argument nor in front of a `^`.

```text
bagof(T, V^G, L):
    B := variables of T and V;  W := the list of the other variables of G
    if W = []:  findall(T, G, L), and fail if L = []
    otherwise:  findall(W-T, G, S);  keysort(S, P)
    for each group of P whose W are the same except for the names of variables:
        make these W equal, and equal to the program's W;  L := the T of the group
```

`term_variables/2` gives the free variables without a new function: the variables of `B-G` begin with those of `B`, so as many are dropped as `B` has. If the first `W` of a group is ground, its group is what follows it in the sorted list. If it has variables, the order says little, and the whole rest is searched. Two `W` are the same except for names if they are equal after the variables of both have been replaced by `'$v'(0)`, `'$v'(1)`, …, inside of `\+ \+`, which takes the change back.

The groups come in the order of the values of `W`, as in most systems. `setof/3` sorts each list with `sort/2` at the end.

## 4. Names that are made while the program runs

### 4.1 The rows today

The compiler gives every name and every functor of the program a row of 16 bytes. Row *n* belongs to symbol *n*.

| Word | In the row of an atom `bob` | In the row of a functor `word/1` |
|---|---|---|
| 0 | the function that runs a goal with this name | the same |
| 4 | the atom's cell | the cell of the atom `word` |
| 8 | the row of a functor with this name, or 0 | the row of the next functor with the same name, or 0 |
| 12 | the atom's cell again | the functor cell |

The functors of one name form a chain that begins at the atom's row. `call/N` uses it to find `word/2` from `word/1`.

**Who writes word 0.** The compiler writes it for the names of the program: the slot of the function `word/2 *` if the program can call `word/2` as a term, and otherwise the slot of `$none/1 *`, which throws the error for a missing predicate. A row that is made at run time gets the slot of `$none/1 *` as well (`take` in `names.ts`). Nobody changes the word afterwards in this part. Only `'$run'` reads it. It enters the function with the heap's top as its one parameter and the goal in the global `G.goal`, so one function can serve many rows. Part B, clauses that change, may put the slot of such a function there when a predicate gets its first clause. It must know two things. A call that the compiler has seen goes to the predicate directly and does not read the row. And a second `start` of the same engine keeps all rows, so it keeps this word, too.

### 4.2 Two ways to a new row

**A functor is found along the chain.** `functor(T, word, 3)` and `T =.. [word, a, b, c]` need the functor `word/3`. The function `$symbol(name row, arity)` walks the chain. If there is no `word/3`, it takes the next free row, links it into the chain and returns its functor cell. A name has few different arities, so the walk is short.

**An atom is found by its letters.** `atom_codes(X, [98,111,98])` must give the same cell as `bob` in the program. So there has to be a table from texts to rows, a hash table, and the letters of all names have to be in memory.

### 4.3 The texts

The new area `texts` begins with an array of buckets. Behind it stand the records, one for each atom:

```text
 record:  | next | cell | n | c1 | c2 | … | cn |        one word for each character
```

`next` leads to the next record in the same bucket. `cell` is the atom's cell. The characters are code points, one in a word. That takes four times the memory of bytes, but the third character of a name is one load away, `atom_length/2` is one load, and two names are compared without decoding.

The way from an atom to its text goes through its row. Word 12 of an atom's row repeats word 4 today. It now holds the address of the record. An address ends with the bits `00` and a functor cell with `11`, so the code that asks "is this the row of a functor?" still gets the right answer.

```text
 cell of `ann`  --row number-->  row | slot | ann | next | text --+
                                                                  v
 bucket[hash(97,110,110)] ------------------------------> | next | ann | 3 | 97 | 110 | 110 |
```

The compiler writes rows and records of the program's names as data. It does not fill the buckets, because then the hash function would exist twice, in TypeScript and in Mid. The first call of `$atom` links the records into the buckets, and a word of the first page says that this is done.

### 4.4 Making an atom

Text arrives one character at a time, from a list. It is written directly behind the last record, where a new record would stand.

```text
'$text'            n of the free record := 0
'$put'(C)          C is an atom of one character: append its code. Otherwise the test fails
'$put_code'(N)     the same with an integer from 0 to 0x10FFFF
'$atom'(A)         h := hash of the characters
                   for each record r in bucket[h]: if n and the characters are equal: A = cell of r
                   otherwise: take a row, link the free record into the bucket, move the end of the texts
```

If the name exists, the free record is simply used again. So a loop that makes the same atom a million times needs no memory.

The state between two of these goals is in the text area and not on the heap, so a collection in between changes nothing. No goal of the program can run in between, because the library's clauses that do this call only themselves.

### 4.5 When the tables are full

Rows and texts are never given back. A name that nobody needs any more keeps its row until the engine is closed. When an area is full, the error is `resource_error(memory)`, like everywhere else, and a program can catch it. The sizes are options: `symbolBytes` (1 MB, 65,536 rows) and `textBytes` (4 MB). A row number has 20 bits, so `symbolBytes` cannot be more than 16 MB. A new text must leave 4 KB of its area free. So when the area is full, an old name of up to 1000 characters can still be written there and found.

Collecting names would need a mark for each row, and the compiled code contains atoms as constants. No program of the table or the benchmark makes many names, so this stays out.

### 4.6 The host

The host prints answers and turns cells into names. For the program's own names it has a list. For a row behind the last of them, `Symbols.read` loads the row and the record from the memory of the engine. It remembers nothing, since two engines of one compiled program give the same number to different names.

### 4.7 Which predicates must be compiled

A program with `call(G)` contains every predicate whose name occurs in one of its terms. The argument in CTK-PROLOG-001 was: nothing makes a new name while the program runs. This is no longer true. `atom_codes(P, "word"), call(P, X)` calls `word/1`.

Functors are harmless. `functor/3` and `=..` put a number of arguments behind a name that exists already, and the linker offers a name with all numbers of arguments. So only a program that contains both `'$run'` (a goal that is a term) and `'$atom'` or `'$char'` (a new name) is different. There, every predicate of the program and every public predicate of the library is compiled.

What that costs, for a program of two facts (`scripts/03-sizes.mjs`, medians of five on a laptop that did other work):

| Query | Functions | Wasm bytes, optimized | Until the first answer |
|---|---:|---:|---:|
| `G = word(X, 2), G` | 49 | 11,479 | 0.2 s |
| `atom_codes(A, [0'a])` | 61 | 13,672 | 0.2 s |
| `atom_codes(A, …), call(A, X, 2)`, steps 1 to 5 | 406 | 93,846 | 0.9 s |
| the same with step 6 | 570 | 139,617 | 1.3 s |

The time is spent once for each query, and a run is not slower afterwards. A second is acceptable for a program that runs, and too much for somebody who asks many small questions. The remedy would be to compile the library once and link it, which the compiler cannot do today. Leaving predicates out is no remedy: `call(P, X)` with a name that was just made has to find all of them.

## 5. Terms that are nested deeply

### 5.1 The problem

`$unify` calls itself for each argument but the last. A term that is nested in its first argument, such as `f(f(f(…, g), g), g)`, needs one activation on the host's stack for each level. The guide of CTK-PROLOG-002 has measured it: WebAssembly stops at a depth between 30,000 and 100,000 with an error that no `catch/3` can take. Machine code ends with a segmentation fault. The same is true of `$eval` (arithmetic) and `$body` (a goal that is a term). The new walks for `==`, `compare/3`, `term_variables/2` and `ground/1` have the same shape.

### 5.2 One answer for all of them

All walks keep what is left to do on one **work stack** in linear memory. It starts at the end of the trail's area and grows down, towards the trail.

```text
 at.trail                 G.tr                      sp                 at.end
 | entries of the trail   | free                    | work stack       |
                          grows ->               <- grows
```

It needs no area of its own. The area of the trail has 4/3 of the heap's size, because it must have an entry for each heap cell and the collector's mark stack. A real trail is short. The collector and `$copy` use the space behind the trail as well, but never at the same time as a walk: a walk calls no function that collects or copies, except as its very last act, when it throws an error.

Each push tests that at least 64 bytes stay free between `sp` and `G.tr`. If not, the function throws `resource_error(memory)`. So a term that is too deep is an error that a program can catch. How deep a term may be follows from the sizes: an entry has 12 bytes, and a heap of 64 MB comes with 85 MB for trail and work stack, about 7 million levels. A structure with two arguments takes 12 bytes, so two different terms can be nested as deep as the heap has room for them.

A term that contains itself is another matter. A walk through it ends with this error only if each turn leaves an entry on the work stack. The last argument of a structure leaves none, so a walk whose cycle goes through last arguments never ends. Examples are `X = f(X), Y = f(Y), X = Y`, the same with `X == Y`, and `X = [a|X], ground(X)`. The standard leaves the result of such a unification open. A program that must not make such terms uses `unify_with_occurs_check/2`, which fails instead.

### 5.3 The walk through two terms

`$unify`, `$same` (for `==`) and `$compare` are the same walk with different ends. It is written once, as a function that emits Mid.

```text
walk(l, r):                                     # sp = at.end
pair(l, r, sp):
    x := deref l; y := deref r
    if x = y: go to next(sp)                    # also: the same term
    leaf(x, y) decides, or finds two structures with the same functor
    args(address of the first arguments, n - 1, sp)
args(p, q, k, sp):                              # k arguments follow behind this one
    if k > 0: push (p + 4, q + 4, k - 1)        # the last argument leaves nothing to do
    pair(load p, load q)
next(sp):
    if sp = at.end: the walk is done
    pop (p, q, k); args(p, q, k, sp)
```

The last argument pushes nothing, so a list of a million elements needs one entry at a time. An argument pair whose two cells are identical is skipped before anything is pushed. That is the case for equal constants.

What `leaf` does:

| | `$unify` | `$same` | `$compare` |
|---|---|---|---|
| one is a variable | bind it | no | the variable is less |
| two variables | the younger one gets the older one as value | no | by address |
| different constants | no | no | by the order of Section 7 |
| different functors | no | no | by number of arguments, then by name |

`$unify` puts entries on the trail during the walk, so the trail grows towards the work stack. A binding needs no test of its own. For each entry of 12 bytes that the walk takes from the work stack it writes at most one entry of 4 bytes, and one more for the argument that it has in hand, and the last push has left 64 bytes free. With an empty work stack the whole area belongs to the trail, and it is larger than the heap.

### 5.4 The walk through one term

`ground/1`, `term_variables/2` and the test of `unify_with_occurs_check/2` look at one term. An entry of the stack is (address of the next argument, number of arguments behind it).

`$eval` needs what it has computed so far. An entry is (address of the expression, value of the left operand), with a mark in the address that says whether the left operand is done. The arguments are still computed from left to right, so the first error is the same as before.

`$body` copies control constructs. For `(A , B)` it copies the pair, puts the right side with its destination on the stack and continues with the left side. It needs no test: every push goes with 12 bytes that are taken from the free part of the heap, an entry has 8 bytes, and the trail has at most one entry of 4 bytes for each used cell. Together that is less than the area has.

### 5.5 The host

The writer in `writer.ts` calls itself, too, and says today "a term is nested too deeply to be written". It gets a stack of its own in an array. Then every term that fits into the heap can be written.

## 6. Room on the heap

Three kinds of built-in predicates need room, and each has one rule.

**A goal of limited size** writes at most one structure: 255 arguments, about 1 KB. `functor(T, f, 3)` writes four cells. This fits into the allowance of the clause (Section 2.3) and asks for nothing.

**A list of unknown length** is made by a recursive predicate, one element for each call. The entry of the predicate tests the heap as always. A list that is longer than the heap has no special case at all: when the heap is full, a collection runs, and if that is no help, the error is thrown. The part of the list that exists by then is reachable only from the arguments of the call that was given up, so the next collection removes it.

```prolog
'$spell'(I, N, _, L) :- I >= N, !, L = [].
'$spell'(I, N, A, [C|L]) :- '$char'(C, A, I), J is I + 1, '$spell'(J, N, A, L).
```

The clause binds the rest of the list, `L`, before the recursive call. So the call is the last goal, the environment is given up, and the loop needs constant room besides its list.

**A copy** knows its size before it needs the heap. `copy_term/2` is the same as `findall/3` with one answer: `$push` copies the term to the side area, `$ask` compares the size of the copy with the free room, and the next call collects if there is too little. `term_variables/2` counts the variables in one walk, asks for two cells for each, and writes the list in a second walk.

| Predicate | Kind | What happens when memory is full |
|---|---|---|
| `functor/3`, `arg/3`, `=..` | limited | the test at the next entry finds it |
| `atom_chars/2`, `sort/2`, `number_codes/2`, … | element by element | the error from the entry of the loop |
| `copy_term/2`, `term_variables/2` | asks first | the collection in front of the last step throws |
| `==`, `compare/3`, `ground/1` | none | only the work stack can be full |

## 7. The order of terms

`compare/3`, `@<` and `sort/2` need a total order of all terms. The standard and the textbook agree:

1. A variable is less than an integer, an integer less than an atom, an atom less than a structure.
2. Two variables: the older one is less.
3. Two integers by value, two atoms by their characters from left to right.
4. Two structures: first by the number of arguments, then by the name, then by the arguments from left to right.

**Variables.** The age of a variable is its address. That works because the collector slides cells and never changes their order. This was decided in CTK-PROLOG-002 for the trail, and here it has a second use: a list of variables that was sorted before a collection is still sorted after it. A copying collector would break this. Two new variables of the same clause can have another order than in the textbook, which numbers them as it meets them. The standard leaves the order open. So the random tests compare only terms without variables.

**Atoms.** The characters stand in the text records. `$compare` compares two records word by word. A shorter name that is a prefix of the other one is less.

**`sort/2`** is a merge sort in Prolog. `'$count'(N, L)` gives the number of elements, or finds that the list has no proper end, which is an error. Then `N` elements are split into two halves by counting, without building lists for the halves. The merge step asks `'$order'(O, A, B)` and drops `B` if `O` is `=`. `msort/2` keeps equal elements, and `keysort/2` compares only the keys. A merge sort never moves an element past an equal one, which the standard requires of `keysort/2`.

## 8. Output

### 8.1 The questions

Who turns a term into text? Where does the text wait? What happens when there is a lot of it? In which order does the user see text and answers?

The host has a complete writer already, with operators, quotes and brackets. A second one in Prolog or Mid would be more than a hundred lines, would have to know the operators, and would have to agree with the first in every detail. So the host formats.

### 8.2 The run pauses

A goal that writes ends the function in which it stands, and the run returns to the host:

```text
 host                                    engine
 start() ------------------------------> … show :- …, write(Cs), …
      <----- 3 --------------------------  the term and the way to write it are in memory,
 read the term, make the text,             the continuation is in CP, the heap's top in G.h
 give it to the user
 resume() -----------------------------> … nl …
      <----- 3 --------------------------
 resume() -----------------------------> … the end of show
      <----- 1 --------------------------  an answer
```

`start` and `redo` return 0 (no more answers), 1 (an answer), 2 (an error) today. The new result is 3: the program wants to write. `resume` is a new export. It enters the function whose number is in CP.

This is possible because every call is a transfer: at any call, the whole state is in memory, and nothing is on the engine's stack. An answer is returned in the same way. The pause is the same mechanism with another number.

The consequences:

- **There is no buffer.** The text of each goal is given away before the next goal runs. A program can write without end, and the user sees text, answers and errors in their exact order.
- **It works on every engine.** WebAssembly could call a function of the host instead, but the native engine runs in another process and answers only when a call returns. An import would need another protocol there and on the RISC-V emulator.
- **The collector is not concerned.** It cannot run during the pause. In the engine the goal is the end of a chunk, so its live words are in the table like those of a call.

A pause costs one return and one call, some nanoseconds. Reading the term and formatting it costs much more. On the native engine, reading memory needs messages between two processes. Its view of the memory allocates a new buffer for each answer today. That is too slow for a program that writes 10,000 times, so the view gets one buffer for the whole run and pages of 4 KB. A piece of output then takes 81 µs on the native engine and 7 µs on WebAssembly.

### 8.3 In the compiler

`'$tell'(How, Term)` is a call for the analysis of a clause, as `'$run'(G)` is. The end of its chunk is:

```text
store How and Term at at.args; G.h := h        # CP is set, as for every call
return 3
```

The library: `write(T) :- '$tell'(write, T).` and the same for `writeq/1`, `print/1` and `write_canonical/1`. `nl :- '$tell'(write, '\n').` `put_char/1` checks its argument first.

`resume` is exported only if the program contains `'$tell'`. `bench(n)`, the export for measurements, then goes on after each 3 by itself.

### 8.4 The interface

```ts
prolog.open(text, {
  /** what a program writes, one piece for each goal that writes. Default: process.stdout.write */
  write?: (text: string) => void,
});
solutions(compiled, engine, tell?: (how: string, term: Term) => boolean | void)
```

The default is what a user of a Prolog system expects. `solutions` is the lower level: it gives the term and the name of the predicate, and has no writer. Without `tell`, a program that writes is an error there, so that no text is lost in silence. If `tell` returns `false`, the run ends.

An unbound variable is written as `_G` and its address in cells. The same variable has the same name in two goals that write, unless a collection was in between.

### 8.5 A run that is given up during a pause

The function `write` can throw an error, or it can close the answers for which the program runs. Then nobody calls `resume`. That is no special case. The state of the run stays in memory until the engine is closed, and nothing of it is on a stack. With `prolog.open(…).query(…)` every question has its own compiled program and its own engine, so the next question knows nothing of the old one. An error in `write` goes to the caller who asked for the answer, and the engine is closed.

Whoever uses `compile` and an engine directly can call `start` again on the same engine. `start` sets all registers and all words of the first page that belong to a run, as it does after an answer. Three things stay: the rows, the texts, and the word that says whether the texts are in their buckets. They belong together, and a name that exists is found again.

## 9. Arithmetic

Before this ticket four places knew the functions of arithmetic: a set of names, a `switch` with their ranges, a `switch` for fast code, and a chain of tests in `$eval`. New functions would have been added four times. They are one table in `arithmetic.ts` now:

```ts
interface Fn {
  /** the value. `on` has the labels for results that are too large and for a division by 0 */
  code(c: Emit, on: Problems, x: V, y: V): V;
  /** the smallest and the greatest result for these operands. Default: 32 bits */
  range?(x: Range, y: Range): Range;
  /** Can it go wrong, although its range has 32 bits? `n`: the second operand, if it is a number in the program */
  partial?(n?: number): boolean;
  /** Is there code for it in line? Otherwise only $eval has it: a loop, or many cases */
  inline?(n?: number): boolean;
}
const FUNCTIONS: Readonly<Record<string, Fn>> = { '+/2': …, 'max/2': …, … };
```

New are `+/1`, `abs/1`, `sign/1`, `min/2`, `max/2`, `div/2`, `>>/2`, `<</2`, `/\/2`, `\//2`, `xor/2`, `\/1`, `^/2` and `**/2`. `$eval` contains only the functions that occur in the program, or all of them if the program can make functors.

A power with a negative exponent is an integer only for the bases 1 and -1. For all others the standard wants `type_error(float, Base)`. `/` stays out: the standard's result is a float if the division is not exact.

## 10. What each program pays

- A program that uses none of the new predicates contains none of their code. Its `$unify` changes from a recursive function to the walk of Section 5.3.
- The texts are in memory only if something needs them.
- A program that makes atoms and calls goals that are terms gets the whole library (Section 4.7).

The seven programs of the benchmark, now against before this ticket. Times on a timing CPU of uu (`sources/prolog-003-speed.md`), instructions counted by the processor (`sources/05-instructions.txt`), both from `scripts/05-speed.ts`:

| Program | Time, native | Time, Wasm | Instructions, native | Instructions, Wasm |
|---|---:|---:|---:|---:|
| nrev | 1.010 | 0.985 | 0.993 | 0.877 |
| tak | 1.079 | 1.203 | 0.970 | 0.985 |
| qsort | 1.013 | 1.013 | 0.993 | 0.990 |
| queens | 1.023 | 1.008 | 0.994 | 1.019 |
| deriv | 0.968 | 1.134 | 0.969 | 0.954 |
| zebra | 1.002 | 0.922 | 1.017 | 0.970 |
| primes | 0.995 | 0.974 | 1.000 | 0.979 |

`tak` and `deriv` take longer and execute fewer instructions. The Mid code of their predicates is the same as before, except for the number of another function. What is different is the order of the functions in the module, and so their place in memory. That is the best explanation, and it was not tested.

## 11. What stays out, and why

| What | Reason |
|---|---|
| Floats, and with them `/`, `float/1` as a function, `truncate/1`, … | The user decides about them after phase 3. 14 rows |
| Escapes in a character as a number: `number_chars(X, ['0', '\'', '\\', n])` | It gives a syntax error instead of 10. The text of a program can have them |
| Modules, and the directive `use_module/1` | No package has them. 9 rows. The predicates of `library(lists)` are there without it (Section 3.3) |
| `op/3` while a program runs | The program has been read by then. It would only change how later goals write. As a directive it works |
| Files, streams, `read/1` | They need the reader in the running system and a design for handles |
| `current_op/3`, `current_prolog_flag/2` | They need values that survive going back, which is P6 |
| `set_prolog_flag(unknown, fail)` | Calls of missing predicates are compiled to the error. The flag has only the value `error` here, and another one is a `domain_error` |
| Giving rows of names back | Section 4.5 |

## 12. Invariants

1. **A name has one row.** Every way to a new row looks for the name first. If this is broken, two equal atoms are different.
2. **No in-line goal holds an address over a call.** A Mid function returns before the chunk ends.
3. **The work stack is empty between two functions.** `sp` is a value of one activation and is stored nowhere.
4. **Between `G.tr` and `sp` there are always 64 bytes behind a push.** The test is made before each push. An entry of the trail during a walk needs none, for the reason in Section 5.3. The same holds for `$note`, whose entries on the work stack have 8 bytes.
5. **A function that has thrown an error writes nothing on the heap afterwards and returns 0 or 2.** The newest choice point is the catcher's by then.
6. **A cell that the host reads during a pause is not moved before `resume`.**
7. **The free text record is only used between `'$text'` and `'$atom'`,** and no goal of a program runs in between.

## 13. Failure behaviour

| Situation | What a user sees |
|---|---|
| wrong type, unknown argument, wrong value | the error of the standard, in the order of the standard |
| the rows, the texts, the heap or the work stack are full | `resource_error(memory)`, which can be caught |
| a unification, a comparison or `ground/1` with terms that contain themselves | it may go on without end, or `resource_error(memory)` (Section 5.2). The standard does not define such terms |
| `write/1` of a term that contains itself | the host's error "a term that contains itself cannot be printed" ends the run |
| a user's `write` function throws | its error leaves the query, and the engine is closed |

## 14. Decisions and alternatives

| Decision | Alternative | Why not |
|---|---|---|
| Clauses of the library | Mid functions for whole predicates | Each would need its own reasoning about room and errors |
| Work stack behind the trail | an area of its own | One more size to choose, and the trail's area is nearly empty |
| | the heap's free end | A walk would need room there, and a collection cannot help a walk that is under way |
| | mark bits or pointer reversal in the terms | A walk that stops with an error would have to repair the term |
| Characters as words | bytes in UTF-8 | Loops to find the n-th character, for names that have 5 letters |
| Hash table filled at run time | filled by the compiler | The hash function would exist twice |
| The run pauses for output | an import that the engine calls | The native engine is another process |
| | a buffer in memory that the host reads at the next answer | It must be emptied when it is full, which is the pause again. And text would come after a trap or not at all |
| Whole library for programs that make names and call terms | an error for a predicate that was not compiled | `write/1` exists, so `existence_error` would be wrong |
| A program's definition replaces what is not in the standard | an error, as for the standard's predicates | Programs that define their own `append/3` would have to be changed |
| | the program's definition and a warning | There is nothing that the author should do about it |

## 15. Steps

Each step ends with a commit, the entry in the diary, and tests on one engine. The number of rows is what should be right afterwards.

| Step | What | Files | Rows |
|---|---|---|---:|
| 1 | The work stack; `$unify`, `$same`, `$compare`; the table `DIRECT`; comparisons; texts of the names as data; type tests; `$eval` and `$body` without recursion | `walk.ts`, `direct.ts`, `goals.ts`, `compile.ts` | 146 |
| 2 | Rows that grow: `functor/3`, `arg/3`, `=..`, `copy_term/2`, `term_variables/2`; `sort/2`, `msort/2`, `keysort/2` | `names.ts`, `terms.ts`, `library.ts` | 167 |
| 3 | Atoms: `atom_length/2`, `atom_chars/2`, `atom_codes/2`, `char_code/2`, `number_chars/2`, `number_codes/2`, `atom_concat/3`, `sub_atom/5` | `names.ts`, `cells.ts` | 180 |
| 4 | Output: the pause, `resume`, the writer without recursion, the interface | `run.ts`, `engines.ts`, `writer.ts` | 183 |
| 5 | Arithmetic from one table; `set_prolog_flag/2` | `arithmetic.ts` | 187 |
| 6 | `bagof/3`, `setof/3`, `forall/2`, `between/3`, and the predicates on lists; a program's definition replaces what is not in the standard | `library.ts`, `clauses.ts` | 187 |

Step 6 was added by the coordinator after the first version of this guide. Steps 1, 2, 3 and the arithmetic of step 5 were built together, because the first clauses worth testing need all of them.

### 15.1 Tests

- **The conformance table.** `test/conform.test.ts` lists the rows that are not right yet. Each step takes its rows off the list.
- **Agreement with the reference.** `agree(program, goals)` runs goals on the textbook's system and on ours and compares answers, errors and output.
- **One program for many questions.** A program that makes names and calls terms takes seconds to compile and milliseconds to run. So the goals of a test become clauses of one program (`test/together.ts`). The query is a tree of `( write(host) -> Left ; Right )`. In each pause the host chooses a side: `resume` goes on behind `write/1`, and `redo` makes it fail. Each question is a run of its own from `start` on, so errors, endless answers and clauses that change do not disturb the next one. `start` leaves the names that a run has made in the tables, so the host puts the tables back first. It can do that on Wasm and on the interpreter, but not in the process of machine code. Goals that fill a table therefore run on Wasm.
- **Random programs.** `test/random.ts` makes programs with goals of all kinds. Every predicate that the reference has goes into it. Terms that are compared are ground, for the reason in Section 7.
- **A collection at every call.** With `collect: 'stress'` each entry collects and overwrites what it gives up. Each new predicate runs in this mode.
- **Room.** Lists and terms that are longer than the heap, tables that are full, terms nested a million levels deep, on WebAssembly and native code.
- **Planted mistakes** at the end (`scripts/04-planted-mistakes.mjs`): one at a time. The tests saw five of eleven at first. One more did not compile, because Mid's verifier refused it, and it is planted in another form now. For four of the other five a case was missing: two functors made from the same new name, a goal that is a new name without arguments, a list that is greater than a structure, and `term_variables/2` in a heap that is nearly full. The fifth was a test at each binding, which turned out to be superfluous (invariant 4) and is gone. Two mistakes at the pushes of the walks took its place.

### 15.2 References

- `logic/textbook/lib/05.js`: `BUILTINS`, `compare`, `evaluate`, `Prolog.TABLE`, `Prolog.System`.
- The guide of CTK-PROLOG-002, Sections 5 to 8 (roots, live words, memory that is full) and 9 (the side area).
- `packages/mid`: `MidControl` with labels and block parameters, `ProgramBuilder` with `declare`, `define`, `tableIndex`.
- ISO/IEC 13211-1, Sections 7.2 (order of terms), 8.2 to 8.5, 8.16 (atoms), 9 (arithmetic), and Corrigendum 2.
