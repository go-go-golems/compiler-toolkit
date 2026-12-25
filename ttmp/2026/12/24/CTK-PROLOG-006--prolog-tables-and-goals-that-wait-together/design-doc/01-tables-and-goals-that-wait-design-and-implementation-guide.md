---
Title: 'Tables and goals that wait: design and implementation guide'
Ticket: CTK-PROLOG-006
Status: active
Topics:
    - prolog
    - compilers
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/tables.ts
      Note: Tables, rows and waiting goals in the store
    - Path: repo://apps/prolog/src/wait.ts
      Note: Variables with goals
    - Path: repo://apps/prolog/src/side.ts
      Note: "`gather`, which copies a term out of the heap"
    - Path: repo://apps/prolog/src/capture.ts
      Note: Frames, the rest of a goal as a term
    - Path: repo://apps/prolog/src/compile.ts
      Note: The functions that go on behind woken goals, and shift/1
ExternalSources: []
Summary: 'What tables of answers and goals that wait have to know of each other: a goal that waits for a table takes the goals of its variables along, the way back into it is a call of its own, and an answer that holds only under a condition is refused.'
LastUpdated: 2026-12-24T14:10:00-05:00
WhatFor: To understand and build programs that use both `:- table` and freeze/2, dif/2 or when/2 in apps/prolog.
WhenToUse: Before changing how terms go into the store of a table, or where a goal can be woken.
---

# Tables and goals that wait, together

Analysis, design and implementation guide for ticket CTK-PROLOG-006, the last part of phase 4 of the roadmap CTK-LOGIC-002.

`apps/prolog` got two features at the same time, on two branches: tables of answers (CTK-PROLOG-004) and goals that wait for a value (CTK-PROLOG-005). Each branch passed its tests. The merged compiler passes the type check, and 12 of 15 small programs that use both features gave wrong answers or crashed (`scripts/01-cases.mjs`, `sources/01-cases-on-the-merge.txt`). This guide explains why, and what has to change. Sections 1 and 2 repeat what you need of the two features. Section 3 lists the places where they meet. Sections 4 to 8 settle one place each. The end is reference: words in memory, invariants, alternatives, steps and tests.

## 1. A table, as far as it matters here

```prolog
:- table path/2.
path(X, Y) :- path(X, Z), edge(Z, Y).
path(X, Y) :- edge(X, Y).
```

A goal such as `path(a, Q)` asks a **question**. The first goal with a question makes a **table** for it and runs the clauses. Each answer becomes a **row**. If the same question is asked again while the clauses still run, the goal **waits**: what is left to do behind it is stored, and it runs once for each row. When no goal is behind, the table is complete, and the callers get its rows.

The work is written in Prolog, in `src/library.ts`:

```prolog
path(X, Y) :- '$table'(S, T, V, path(X, Y)), '$asked'(S, T, V).

'$asked'(new, T, _) :- '$question'(G, V, T), '$enter'(G), '$answer'(T, V), fail.
'$asked'(new, T, V) :- '$close'(T, V).
'$asked'(open, T, V) :- '$await'(T, V).
'$asked'(complete, T, V) :- '$rows'(T, V).
'$bring'(W) :- '$waiting'(A, F, R, I, W), '$hand'(W, A, F, R, I).
'$hand'(W, A, F, R, I) :- '$give'(W, A), '$resume'(F), '$answer'(I, R), fail.
'$hand'(W, A, F, R, I) :- '$left'(W), !, '$hand'(W, A, F, R, I).
```

Four things to remember:

- **The question is found by its form.** `$number` gives each variable of the goal a constant #0, #1, … as its value for a moment. Then the goal is a term without variables, and equal questions are equal terms.
- **The clauses run with a copy of the question** (`'$question'(G, V, T)`), not with the caller's goal. V is the list of the copy's variables.
- **A goal that waits is three terms**: A, the variables that a row gives values to; F, the **frames**, one for each environment between the goal and the evaluation it belongs to; and R, the variables whose values make a new row of the table I. The function `$gather` copies them into a block of the store.
- **An evaluation is found by its environment.** Behind `'$enter'(G)` and behind `'$resume'(F)` the clause still needs T and V, or I and R. The environment with these words is the end of the walk that collects the frames (`$evaluation` in `src/capture.ts`).

## 2. A variable with goals, as far as it matters here

`freeze(X, G)` turns X into the second cell of a **record** in the heap:

```text
p - 4   '$woken'/3
p       own(p) = p << 2 | 15        X, as long as it has no value
p + 4   the goals, as a term        '$freeze'(X, G), or '$and'(Old, New)
p + 8   []
```

- The word `own(p)` stands only in its own cell. Everywhere else, X is a reference to p.
- When X gets a value, `assign` writes one entry on the trail and sets the register `woken`. The code of the clause tests `woken` behind the head and behind each goal in line that can give a value. If it is set, the clause stops as if it called a predicate: what it still needs goes into an environment, `'$wake'(Records)` runs the goals, and a second function, named like `p/1 1.0@1`, goes on.
- The compiler knows where the tests belong from a counter, `binds`. It grows with each piece of code that can give a value.
- **A goal that waits can be run again at any time.** It looks at its variables and waits again if it has to.
- All copies so far drop the goals: the copy has a plain variable.

## 3. Where the two meet

| Place | What tables assume | What is true with goals | What went wrong |
|---|---|---|---|
| `$table` reads the variables of the question from the trail | An entry is the address of a cell | An entry can have a mark in its lowest bit | The list V has addresses that are not cells |
| `$take` and `$give` give values to variables | Nothing has to happen then | Goals have to run now | The counter `binds` does not see it, so no test follows |
| `$gather` copies a goal that waits for a table | A variable is only a variable | Its goals belong to what is left to do | The goals are dropped, and rows come out that they would have rejected |
| `'$give'(W, A), '$resume'(F)` in one clause | No program code runs between the two | Woken goals do | These goals can ask for tables, and the walk for the frames misses its end |
| The functions `…@j` have environments | Each environment has a record that says how to make a frame of it | These have none | A goal that asks for an open table there cannot be taken out |
| `$answer` stores a row | The row says everything about the answer | `dif(X, Y)` can still wait | The condition is lost without a message |
| `$shift` unifies the ball with the pattern of `reset/3` | Nothing has to happen then | Goals have to run now | They run late, behind the next cut |

The caller's own goals are not in this table. Since the clauses run with a copy of the question, a goal on the caller's variable never runs inside of the evaluation. It runs when the caller takes a row.

The names were a problem of their own: both halves had a goal `'$wait'/2` and a function `$waiting`. In the merged code the tables have `'$await'/2` and `$waiting_goal`.

## 4. Going into a table and coming out

**The question.** `$table` takes the mark off each entry when it makes the list V. Nothing else changes: `$number` treats a variable with goals like any other, so `freeze(Q, …), path(a, Q)` asks the question `path(a, #0)` and shares its table with everybody else.

**Taking a row.** `$take` and `$give` assign with `c.assign`, which already writes the entry and sets `woken`. The compiler has to be told: both goals increase `binds`. Behind `'$take'(R, V)` nothing is left of the clause, so the goals run with the caller's continuation, and a goal that fails leads to the next row.

```prolog
?- freeze(Q, Q \== b), path(a, Q).
```

The table for `path(a, #0)` gets all its rows. The caller takes b, the goal fails, and it takes the next one.

## 5. A goal that waits takes its goals along

```prolog
:- table late/1.
late(X) :- freeze(X, X \== c), late(Y), edge(Y, X).
late(a).
```

The first clause asks its own question. What is left to do is `edge(Y, X)`, **and** the goal on X. So the block in the store must have both.

`$gather` copies breadth first. It has a pointer `scan` to the first copied cell that has not been corrected yet, and a pointer to the end of the copy. A variable gets a new home: the first cell of the copy that refers to it. For a variable with goals this changes: its whole record is copied to the end, and the cell refers to the new record.

```text
free variable x, seen at the cell `scan`:
    plain:         the variable lives in `scan` from now on
    with goals:    already copied?   scan := its new place
                   otherwise         copy the four words of the record to `top`
                                     top + 4 := own(top + 4)
                                     note where it went, in the word of the functor
                                     scan := top + 4;  top := top + 16
```

The rest follows from the way the copy works. `scan` reaches the goals of the record later, like any other cell, and copies what they lead to. So goals on variables that only occur in other goals come along, records that lead to each other are copied once, and the time is that of any copy.

**Moving a block.** A copy is moved by adding one number d to each address in it: from the side area to the store, and from there to the heap. `own(p)` has the address two bits further up, and its tag is that of a constant. So it has to become `own(p + d)`, which is `own(p) + (d << 2)`. Which words of the kind `1111` are records follows from the address in them, as before:

| Word | Address in it |
|---|---|
| `CUT`, a cut that is still to come | 0 |
| the variable #n of a question or a row | 1 to the beginning of the heap |
| `own(p)`, a variable with goals | from the beginning of the heap on: heap, side area or store |
| a barrier | in the area of the choice points; never in a block of the store |

When the goal comes back into the heap, its variables have their goals again without running anything.

**Questions and rows** are copied by the same function, but all their variables have numbers at that moment. So no record can be there.

## 6. The way back is a call of its own

`'$hand'` gives values to the variables in A and then puts the frames F back on the stack. In between, woken goals run now. Suppose one of them asks for an open table. The walk through the environments then looks for the evaluation that this goal belongs to. It should find I and R of this `'$hand'`. But the clause has not reached the call behind which I and R are in the environment, and what is still missing is the whole of F. The walk would go on to an evaluation further out and take pieces of the leader's own loop into the frames.

The order has to be: first the environment with I and R, then the values. A predicate of its own does that:

```prolog
'$hand'(W, A, F, R, I) :- '$go_on'(W, A, F), '$answer'(I, R), fail.
'$go_on'(W, A, F) :- '$give'(W, A), '$resume'(F).
```

If `'$give'` wakes goals, `'$go_on'/3` stops in front of `'$resume'(F)` with F in its environment, as any clause does. A woken goal that has to wait for a table gets this environment as an ordinary frame. F is a term, so the frames in it are copied with it. When the goal comes back, it finishes, `'$go_on'/3` goes on with `'$resume'(F)`, and the answer goes to I.

This costs one more call for each row that is handed to a goal, also in programs without goals that wait. A program where these exist could have its own version of the clause. Two versions of the most delicate loop are worse than one jump; the time is measured at the end.

**The functions `…@j`** get a record for frames like every other continuation. Their environment consists of the words that the rest of the clause needs, and the choice point for a cut if there is one. So the frame is an ordinary one: `kind` plain, `size` the number of these words, and `level` the place of the choice point if a cut is still to come. None of the environments behind the goal of `catch/3`, `findall/3`, `reset/3`, or of an evaluation belongs to such a function, because each of them begins behind a call.

One special environment does. `'$run_clause'/5` runs a stored clause: it makes the head equal to the goal and then runs the body, which is a term. If the head wakes goals, the body waits in the environment, and the cuts in it are not visible to the compiler. So this frame is of the kind `goal`, whose term says whether a barrier is needed, as behind the first goal of a conjunction that is a term. This case needs a predicate that the program really changes: with `:- dynamic` alone, its clauses are compiled like any others.

## 7. An answer that holds only under a condition

```prolog
:- table open/2.
open(X, Y) :- dif(X, Y).
?- open(X, Y).
```

The answer is "X and Y, as long as they are different". A row has values and no conditions. If the row (#0, #1) were stored, `open(1, 1)` would later be read from it.

So such an answer is refused, with an error that names the question and the goals:

```text
uncaught error: conditional_answer(open(X, Y), dif(X, Y))
```

It has the form of `incomplete_table(Asked, Needed)`, the other thing that these tables cannot do. The check stands in front of `'$answer'`:

```prolog
'$settled'(V, _) :- ground(V), !.
'$settled'(V, T) :- '$frozen'(V, G), '$unconditional'(G, V, T).
'$unconditional'(true, _, _) :- !.
'$unconditional'(G, V, T) :- '$question'(Q, V, T), throw(error(conditional_answer(Q, G), _)).
```

`'$frozen'/2` is the body of `frozen/2`. It leaves out goals that have run and `dif/2` goals that are decided, so `dif(f(X), f(1)), X = 2` leaves nothing. A row with a variable for which nobody waits is an ordinary row.

A program with `dif/2` in a table therefore works if each answer decides its conditions. This is the usual case: `path(X, Y) :- dif(X, Y), …` ends with constants for both.

**Only programs with both features have this goal.** `link` drops `'$settled'/2` from the bodies unless the program can reach `'$wait'/2`. It finds that out in the same way as it does for clauses that change: it links, looks, and links once more if the answer is yes.

## 8. `shift/1`

`$shift` makes the ball equal to the pattern of a `reset/3`, and the third argument equal to the rest. Both can wake goals. The run then goes on behind the `reset/3`, whose continuation expects that no goal is due.

So behind a successful `$shift` the code tests `woken`, and if it is set, it jumps to `'$wake'` instead. E and CP already are those behind the `reset/3`, so the goals run there, before the program sees the result.

If the rest does not fit into the heap, `shift/1` is called again behind a collection. The ball has been unified by then. The values have to be taken back first, because a collection may only begin when no goal is due.

## 9. Words in memory

No new word is stored. One word gets a new place:

| Word | States | False when | Who reads it |
|---|---|---|---|
| `own(p)` in a block of a waiting goal | the variable has the goals at p + 4 | the block moves; both moves correct it | `$bring_cells`, which makes a record of the heap from it |

## 10. Invariants

- No goal is due when a collection begins, when a goal is taken out of the stacks, and when a continuation is entered.
- In a block of a goal that waits, a cell of the kind `1111` with an address from the heap on is `own` of its own address. `test/tables.ts` checks this for each word after each answer.
- Between `'$enter'` or `'$go_on'` and the end of an evaluation, the environment behind it has the table and the list for the row.
- A row never has a variable for which a goal still waits.

## 11. Alternatives

- **Run the goals again when the waiting goal comes back.** Each goal can be run again, so the block could have them as a list, and plain variables. But the list has to contain the goals of the variables in these goals, and so on. In Prolog this needs a list of what has been seen. The copy function does it without any.
- **Rows with conditions.** A row could have one more cell with the goals, and whoever takes the row runs them. This accepts more programs. The difficulty is equality: `p(X) :- p(X), dif(X, a)` would find a new row with one more condition in each round and not end. The goals would have to be brought into one normal form first. A program that needs this can still get it later; the error is the place.
- **Refuse any variable with goals in a goal that waits.** Simple, but it excludes `same(X, Y) :- dif(X, Y), same(X, Z), …`, the most natural use of both.

## 12. Steps

1. Names; the mark in `$table`; `binds` for `$take` and `$give`.
2. `$gather` with records, and the two moves of a block.
3. `'$go_on'/3`; frames for the functions `…@j`.
4. `'$settled'/2`, and `link` with one more question.
5. `shift/1`.
6. The checker of all words; tests; random programs; README.

## 13. Tests

- `test/tables-wait.test.ts` has 18 questions, each aimed at one place of Section 3, on all engines and with a collection at every call. It has the refused answers, a look at the words of waiting goals while their table is open, and 24 random graphs. There a condition stands in front of the goals of a tabled clause, as `freeze/2`, `dif/2` or `when/2`, and in a second table behind them, as a test. Both have the same rows.
- `scripts/02-planted-mistakes.py` breaks eleven places, one at a time, in copies of the app. The tests notice all of them. Three needed questions of their own (`on/1`, `via/1`, `body/1`): a goal that a row wakes has to wait for a table that is **still open**. Only then is something copied out of the stacks that no other program copies.
- `WAITS=1 scripts/17-tables-beside-a-fixpoint.mjs` of CTK-LOGIC-002 writes random programs whose tests and goals wait, and compares their rows with sets that grow in JavaScript. It found the stored clause of Section 6, which this guide did not have at first.

## 14. Names of the runtime's functions

Each part of the runtime declares its functions with `library` (`src/machine.ts`). `ProgramBuilder.declare` returns the function that is there if the name is known. So two parts with a function `$hash` got one of the two, and each program with a table and `atom_codes/2` was refused by the verifier. `library` now throws if another part has the name.
