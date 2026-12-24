# Datalog inside SQLite: a handout for new developers

[SQLite application](../README.md) · [The IR](../src/vdbe.ts) · [One question at every level](../examples/reach.ts)

## What you will be able to explain

`apps/sqlite` is the part of compiler-toolkit that takes a question written as logical rules, or a query written in SQL, and has SQLite run it in a form that SQLite did not write itself. After this handout you should be able to explain three things to a colleague: how a question that needs repetition turns into loops over stored rows, how such loops become a program for the machine inside SQLite, and why compiling the same loops to WebAssembly makes some of them dozens of times faster.

You need to be able to read JavaScript and to know roughly what a database table is. Datalog, SQLite's internals, intermediate representations, WebAssembly and the toolkit itself are each introduced at the point where the chapter before has made them necessary. The chapters are meant to be read in order.

One small example runs through all of them. It is a table with four rows that says which function of some program contains a call to which other function:

```
link(a, b)     a contains a call to b
link(b, c)     b contains a call to c
link(c, a)     c contains a call to a
link(c, d)     c contains a call to d
```

The question is: **which function can end up running which other one?** If `a` calls `b` and `b` calls `c`, then running `a` can run `c`, although `a` never mentions it. The complete answer has twelve pairs. We will find them by hand, then with rules, then in SQLite's bytecode and finally in WebAssembly, and the answer has to be the same twelve every time.

You can follow every step yourself. In the repository, `npm run -s example -w apps/sqlite` prints this example at every level described here. Most chapters end with something to try. If you want to do that, follow *Getting started* in chapter 13 first.

This is the whole way in one picture, with the chapter that explains each part.

```mermaid
flowchart TD
  rules["<b>Rules</b><br/>a question in Datalog<br/>chapters 1 to 3"] -->|"apps/datalog"| plans["<b>Join plans</b><br/>what is joined, in which order<br/>chapter 7"]
  sql["<b>SQL</b><br/>a query<br/>chapter 2"] -->|"SQLite's planner"| own["<b>SQLite's own bytecode</b><br/>what its planner decided<br/>chapters 4 and 9"]
  plans -->|"src/lower.ts"| ir["<b>The vdbe IR</b><br/>loops over cursors, with values and blocks in place of numbers<br/>chapter 6"]
  own -->|"src/lift.ts"| ir
  ir -->|"src/assemble.ts"| bytecode["<b>Bytecode</b><br/>registers and addresses again<br/>chapters 5 and 8"]
  ir -->|"src/compile.ts"| wasm["<b>WebAssembly</b><br/>made while a statement runs<br/>chapters 10 and 11"]
  bytecode -->|"a prepared statement"| sqlite["<b>SQLite</b><br/>reads the tables, runs the statement, hands out the rows<br/>chapter 4"]
  wasm -->|"called by one operation in it"| sqlite
```

Read it from the top. A question arrives as rules or as SQL. Both are turned into the same form, the `vdbe` IR. It is a list of loops over stored rows that can still be changed and improved. From there the question reaches SQLite in one of two ways: as bytecode, the language of the machine inside SQLite, or as WebAssembly, which SQLite calls while it runs the statement. The way in on the left gives SQLite questions that SQL cannot express. The way out on the right makes some of them much faster.

## 1. A question no fixed number of joins can answer

This chapter shows why the question cannot be answered by one ordinary query, and what has to happen instead. Everything later in the handout is machinery for doing that one thing well.

A **relation** is a set of rows with the same columns. `link` is a relation with two columns and four rows. That it is a set matters: a row is either in it or not, it is never in it twice, and the rows have no order.

The rows of `link` already belong to the answer, because a direct call is the simplest way for one function to run another. To find pairs that are two calls apart, we combine rows of `link` with each other. Take a row (x, y) and a row (y, z) that agree on the middle value, and keep (x, z). This operation is a **join**, and the column that has to agree is its **key**.

| Row taken | Rows of `link` that start where it ends | Pairs this gives |
| --- | --- | --- |
| (a, b) | (b, c) | (a, c) |
| (b, c) | (c, a) and (c, d) | (b, a) and (b, d) |
| (c, a) | (a, b) | (c, b) |
| (c, d) | none | none |

Joining these four new pairs with `link` once more gives the pairs that are three calls apart, and so on. Each round starts from the pairs that the round before found:

| Round | Pairs this gives | Not seen before |
| --- | --- | --- |
| 1: the rows of `link` | ab, bc, ca, cd | 4 |
| 2 | ac, ba, bd, cb | 4 |
| 3 | aa, ad, bb, cc | 4 |
| 4 | ab, bc, ca, cd | 0 |

In round 4 every pair is an old one. A fifth round would start from nothing new, so it could find nothing new either. The answer is complete, with 4 + 4 + 4 = 12 pairs.

**How many rounds it takes depends on the data.** For this table a query with two joins happens to be enough, because every pair is at most three calls apart. The same query gives a wrong answer for a program with longer chains of calls. For the calls inside SQLite itself, 6,029 of them, it takes 22 rounds to find all 244,407 pairs. No query with a fixed number of joins is right for every table, so the number of rounds has to be decided while the query runs.

**It always stops, although the program it describes may not.** Because `a` calls `b`, `b` calls `c` and `c` calls `a`, there are endless chains of calls. We collect pairs, though, not chains. Four names can form at most 4 × 4 = 16 pairs, and every round except the last adds at least one. The set at which this ends is called a **fixpoint**: joining once more leaves it as it is.

The points to keep:

- A join combines rows of two relations that agree on a key.
- Our question needs a join that is repeated until a round adds nothing, and the number of rounds depends on the data.
- The repetition ends because the answer is a set of pairs of known names, and there are only finitely many of those.

## 2. Saying it as rules

Chapter 1 described a procedure: join, compare, repeat. If every question of this kind had to be written as a procedure, each would need its own loop, its own bookkeeping and its own mistakes. This chapter introduces a notation that states only what belongs to the answer, so that one compiler can work out the procedure for all of them.

The notation is **Datalog**. Our question takes two rules:

```
reach(X, Y) :- link(X, Y).
reach(X, Z) :- reach(X, Y), link(Y, Z).
```

Read `:-` as "if" and the comma as "and". The first rule says that X can reach Y if X links to Y. The second says that X can reach Z if X can reach some Y and that Y links to Z. A name that begins with a capital letter is a **variable**: it stands for any value, and it stands for the same value everywhere in one rule. A name in lower case, such as `a`, is a **constant**.

Four more words are used throughout the code. `reach` and `link` are **predicates**, which is Datalog's word for relations. The part before `:-` is the **head** of a rule, the part after it is the **body**, and each `name(...)` in it is an **atom**. A row that is simply given, such as `link(a, b)`, is a **fact**.

### What a program means

The meaning of a program is the smallest set of rows that contains the facts and satisfies every rule. A rule is satisfied if the head is in the set whenever the whole body is. "Smallest" says that nothing is in the set without a reason.

Notice what this leaves out. It gives no order for the rules, no order for the atoms in a body, and no rounds. All of that is for the compiler to choose, and most of its work consists of choosing well.

One consequence is worth remembering. A rule can only move values around: every value in an answer already occurs in a fact or in the text of the program. That is the general reason why Datalog programs always stop, and chapter 10 uses the same property a second time, to make them fast.

### The same question in SQL

SQL can express this question too, with a recursive table expression:

```sql
WITH RECURSIVE reach(x, y) AS (
  SELECT a, b FROM link
  UNION
  SELECT reach.x, link.b FROM reach JOIN link ON link.a = reach.y
)
SELECT * FROM reach;
```

The two halves of the `UNION` are the two rules. `UNION`, unlike `UNION ALL`, drops rows that are already there, and that is what makes it stop.

### Where SQL ends

If SQL can say it, why not turn the rules into SQL and be done? `apps/sqlite` can do that, and for this program it works. But look at a second way to write the recursive rule, which says that two stretches can be put together:

```
reach(X, Z) :- reach(X, Y), reach(Y, Z).
```

The body now uses `reach` twice. SQLite rejects the matching SQL with the message `multiple references to recursive table: reach`. For this question we can go back to the first form. Other questions have no such form. An analysis that asks which object a variable can point to needs these two rules, among others:

```
field(A, F, B)  :- store(X, F, Y), points(X, A), points(Y, B).
points(D, B)    :- load(D, X, F), points(X, A), field(A, F, B).
```

The two predicates need each other, and `field` needs `points` twice. SQLite has no single SQL statement for that. In our random tests this was true of about 40% of the questions. The machine underneath SQL has no such limit, and that is the first reason to go below SQL.

The comparison also goes the other way. SQL has negation, comparisons and arithmetic, and these rules have none of them yet.

The points to keep:

- A Datalog rule says that its head holds whenever its body does, and the program means the smallest set of rows for which that is true.
- The program says nothing about order, so the compiler is free to choose it.
- SQLite's SQL allows a recursive table once per rule, and useful programs need it more often.

**Try it.** Take a program of five statements: `p = new P; q = new Q; r = p; r.next = q; s = p.next`. Which objects can `s` point to? Answer it by hand first. Then save the rules as `points.dl` at the root of the repository:

```
points(X, A)   :- new(X, A).
points(X, A)   :- copy(X, Y), points(Y, A).
field(A, F, B) :- store(X, F, Y), points(X, A), points(Y, B).
points(D, B)   :- load(D, X, F), points(X, A), field(A, F, B).
```

and the five statements as `points.sql`:

```sql
CREATE TABLE new(x, a);       INSERT INTO new   VALUES ('p', 'P'), ('q', 'Q');
CREATE TABLE copy(x, y);      INSERT INTO copy  VALUES ('r', 'p');
CREATE TABLE store(x, f, y);  INSERT INTO store VALUES ('r', 'next', 'q');
CREATE TABLE load(d, x, f);   INSERT INTO load  VALUES ('s', 'p', 'next');
```

`npm run -s sqlite -w apps/sqlite -- run points.dl --data points.sql` answers the question in every way that is possible, and says why SQL is not one of them.

## 3. Joining each row only once

We know what the answer is and that repeated joins find it. This chapter turns the repetition into a loop that does no work twice. The result tells us exactly which data structures we need, and that will decide what we use inside SQLite.

The obvious procedure joins everything found so far with `link`, adds what is new, and starts again. In round 4 of our example it would join all twelve pairs, although eight of them were joined with `link` before and gave the same results then. The waste grows with the number of rounds. For the calls inside SQLite, this procedure makes 11,974,493 combined rows, while 755,249 are enough.

The way to save the rest is one observation. A row that was already joined with `link` has given everything it can give, because `link` does not change. **Only rows that are new can lead to something new.** So each row has to be joined once, soon after it is found, and never again. Procedures built on this observation are called **semi-naive evaluation**, and the set of new rows is often called the **delta**.

### One list, one loop

The simplest form handles one new row at a time. We keep a list. Every row that is found for the first time goes to its end, and we work through the list from the front until there is nothing left to read:

```
for each (x, y) in link:
    add (x, y)
while the list has a row that was not taken yet:
    take the next one, (x, y)
    for each row (y, z) of link that starts with this y:
        add (x, z)

add (x, z):
    if (x, z) is not in the set:
        put it in the set and at the end of the list
```

The list grows while we read it. In the code it is called the **agenda**. Here is the whole run for our example. The first four rows come from `link`, and each row taken shows what it led to:

| Taken | Row | Rows of `link` that match | Added at the end |
| --- | --- | --- | --- |
| 1 | ab | bc | ac |
| 2 | bc | ca, cd | ba, bd |
| 3 | ca | ab | cb |
| 4 | cd | none |  |
| 5 | ac | ca, cd | aa, ad |
| 6 | ba | ab | bb |
| 7 | bd | none |  |
| 8 | cb | bc | cc |
| 9 | aa | ab | ab is known |
| 10 | ad | none |  |
| 11 | bb | bc | bc is known |
| 12 | cc | ca, cd | both are known |

Twelve rows were taken, each once, and the list ran out. The rounds of chapter 1 are still there, as rows 1 to 4, 5 to 8 and 9 to 12, but nothing in the program has to know about them.

### When a rule uses the recursion twice

The same loop works for `reach(X, Z) :- reach(X, Y), reach(Y, Z)`. A new row can now play either part, so it is joined twice: once as `reach(X, Y)` and once as `reach(Y, Z)`, each time with all the rows taken so far. To see that no combination is lost, pick any two rows. One of them is taken later than the other, and at that moment the earlier one is already there to be joined with.

### What the loop needs

Reading the procedure again, it asks three different things of the data. They are the reason for almost every decision that follows:

| The loop asks | Name for it | Needed for |
| --- | --- | --- |
| Is this row in the set already? | membership test | `reach` |
| Which rows start with this value? | lookup by key | `link` |
| What is the next row, while rows are still being added? | growing list | the agenda |

The points to keep:

- Only a new row can lead to new rows, so every row is joined once.
- A list that grows while it is read is enough to organize the work, and it ends by itself.
- The loop needs a membership test, a lookup by key and a growing list. Any system that offers these three can run Datalog.

SQLite offers all three. The next chapter shows how.

## 4. What SQLite does with a query

The loop of chapter 3 needs a membership test, a lookup by key and a growing list. SQLite has all three, but SQL has no words for them. This chapter follows a query from its text to its rows, because somewhere on that way is the point where our own loop can enter.

SQLite does not work through the text of a query while it reads rows. It first translates the query into a small program, and then a part of SQLite runs that program. The translated query is called a **prepared statement**, and it can be run as often as you like. If you write `EXPLAIN` in front of a query, SQLite shows the program instead of running it. This is the one for `SELECT b FROM link WHERE a = 'c'`:

```
addr  opcode        p1   p2   p3   p4
0     Init          0    9    0
1     OpenRead      1    2    0    k(2,,)
2     String8       0    1    0    c
3     SeekGE        1    8    1    1
4     IdxGT         1    8    1    1
5     Column        1    1    2
6     ResultRow     2    1    0
7     Next          1    4    0
8     Halt          0    0    0
9     Transaction   0    0    1
10    Goto          0    1    0
```

Four ideas are enough to read it.

### Rows are kept in B-trees

A database file is divided into pages, normally of 4,096 bytes. SQLite keeps the rows of a table sorted by a key and spreads them over pages. Above them it keeps further pages that say which page holds which range of keys, and above those, if needed, another level. This structure is a **B-tree**. To find a key, SQLite reads one page on each level. A page has room for many keys, so a few levels are enough for millions of rows.

Two properties of the B-tree matter for us. A key is found quickly. And because the rows are sorted, all rows that begin with the same value stand next to each other.

Our table was created like this:

```sql
CREATE TABLE link(a, b, PRIMARY KEY(a, b)) WITHOUT ROWID;
```

The last two words make the table one single B-tree, sorted by (a, b), so its rows stand in the order ab, bc, ca, cd. Without them, SQLite gives every row a hidden number, the **rowid**, and sorts the table by that. An **index** is a further B-tree. It repeats some of the columns, sorted by those columns, together with the rowid of the row they came from.

### A cursor is a place in a B-tree

A **cursor** stands on one row of one B-tree. Some operations move it: to the first row, to the next row, or to the first row that does not come before a given key. Other operations read columns of the row it stands on. A program can use several cursors, even on the same B-tree, and each has its own place. Cursors have numbers. The program above uses cursor 1.

### Registers hold the values

A **register** is a numbered place that holds one value: a number, a text, NULL, or a whole row packed into one piece. Operations take their input from registers and leave their results in registers.

### Operations run one after another

An **operation** has a name and up to five operands, called P1 to P5. What an operand means depends on the operation. It can be the number of a cursor or a register, or an address to jump to. The machine starts at address 0 and goes from one operation to the next, except where an operation jumps. This list of operations is called **bytecode**, and the part of SQLite that runs it is the **virtual database engine**, or VDBE.

### The program, line by line

| Address | What it does |
| --- | --- |
| 0, 9, 10 | `Init` jumps to 9. There the program starts a transaction, so that it sees one state of the database until it ends. It also checks that the schema, the description of all tables and indexes, is still the one it was made for. Then it jumps back to 1. |
| 1 | `OpenRead`: put cursor 1 on the B-tree that begins on page 2. That is `link`. |
| 2 | `String8`: put the text c into register 1. |
| 3 | `SeekGE`: move cursor 1 to the first row whose first column is greater than or equal to register 1. If there is none, jump to 8. |
| 4 | `IdxGT`: if the row under cursor 1 comes after all rows that begin with register 1, jump to 8. |
| 5 | `Column`: copy column 1 of the row, which is b, into register 2. |
| 6 | `ResultRow`: hand out one row, made of register 2. The program waits here until the caller asks for the next row. |
| 7 | `Next`: move cursor 1 to the next row. If there is one, jump to 4. |
| 8 | `Halt`: the end. |

With our data, `SeekGE` lands on (c, a), and the program hands out a. `Next` moves to (c, d), and it hands out d. Then there is no further row, so `Next` does not jump, and the program ends.

### Our three needs, in SQLite's operations

Addresses 3, 4 and 7 together are the lookup by key. SQLite goes to the first row of the key and continues until the key changes. The other two needs are met by temporary B-trees, which exist only while a statement runs. SQLite uses them for its own purposes, for example to find duplicates for `DISTINCT`.

| What the loop needs | Operations | How it works |
| --- | --- | --- |
| Which rows start with this value? | `SeekGE`, `IdxGT`, `Next` | Equal keys stand next to each other. |
| Is this row in the set already? | `NotFound`, `IdxInsert` | A temporary B-tree whose key is the whole row. `NotFound` jumps if the row is missing, and `IdxInsert` adds it. |
| What is the next row, while rows are still being added? | `NewRowid`, `Insert`, `Next` | A temporary table. New rows get the next higher rowid, so they land at the end. |

The last line hides a detail that everything depends on. `Next` looks for the following row at the moment it is asked. If rows were added at the end since then, it finds them. Two cursors on the same temporary table therefore make an agenda: one adds rows at the end, and the other reads from the front.

So the machine can do all we need, and nothing has to be added to it for that. What is missing is a way to give it a program. SQLite writes all of its programs itself, and none of its functions accepts one. Chapter 8 adds such a function. Before that, we have to write the program.

The points to keep:

- SQLite compiles each query to bytecode and then runs it, and `EXPLAIN` shows the bytecode.
- A cursor stands on a row of a sorted B-tree, a register holds one value, and an operation works on both.
- Lookup, membership test and growing list are all there, as short sequences of operations.

**Try it.** Any `sqlite3` command line can show the program of a query. Create `link` with the four rows, put `EXPLAIN` in front of a join of `link` with itself, and find the lookup inside the loop over the first table.

## 5. The same question as bytecode, line by line

This chapter writes the loop of chapter 3 as a program for SQLite's machine. Reading it closely is worth the time: every later chapter is about how to produce this listing, how to improve it, or what to put in its place.

The program uses five cursors on three B-trees:

| Cursor | Stands on | Used for |
| --- | --- | --- |
| 0 | `reach`, a temporary B-tree whose key is the whole row | the membership test, and the answer at the end |
| 1 | the agenda, a temporary table | reading rows from the front |
| 2 | the same agenda | adding rows at the end |
| 3 | `link` | reading all rows once |
| 4 | `link` | the lookup by first column |

Here is the whole program, as `apps/sqlite` prints it. The last column says what the operation works on.

```
   1  OpenEphemeral    0    2    0  key 2          reach
   2  OpenEphemeral    1    2    0                 agenda
   3  OpenDup          2    1    0                 agenda
   4  OpenRead         3    0    0  table link     link
   5  OpenRead         4    0    0  table link     link
   6  Rewind           3   11    0                 link
   7  Column           3    0    4                 link.0
   8  Column           3    1    5                 link.1
   9  NotFound         0   31    4  2              reach
  10  Next             3    7    0                 link
  11  Rewind           1   20    0                 agenda
  12  Column           1    0    1                 agenda.0
  13  Column           1    1    3                 agenda.1
  14  SeekGE           4   19    3  1              link
  15  IdxGT            4   19    3  1              link
  16  Column           4    1    2                 link.1
  17  NotFound         0   26    1  2              reach
  18  Next             4   15    0                 link
  19  Next             1   12    0                 agenda
  20  Rewind           0   25    0                 reach
  21  Column           0    0    6                 reach.0
  22  Column           0    1    7                 reach.1
  23  ResultRow        6    2    0
  24  Next             0   21    0                 reach
  25  Halt             0    0    0
  26  MakeRecord       1    2    8
  27  IdxInsert        0    8    1  2              reach
  28  NewRowid         2    9    0
  29  Insert           2    8    9                 agenda
  30  Goto             0   18    0
  31  MakeRecord       4    2   10
  32  IdxInsert        0   10    4  2              reach
  33  NewRowid         2   11    0
  34  Insert           2   10   11                 agenda
  35  Goto             0   10    0
```

Address 0 is missing because SQLite adds the `Init` operation itself.

### Opening, lines 1 to 5

`OpenEphemeral` makes an empty temporary B-tree. With `key 2` it is a sorted set of rows of two columns. Without a key it is a table in the order of its rowids. `OpenDup` puts a second cursor on the storage of the first, and this is how cursors 1 and 2 share the agenda.

### The first rule, lines 6 to 10

```
for each (x, y) in link:
    add (x, y)
```

`Rewind` moves cursor 3 to the first row of `link`, or jumps to 11 if the table is empty. Lines 7 and 8 read x into register 4 and y into register 5. `NotFound` at line 9 asks cursor 0 for the row made of two registers, starting with register 4. If the set does not have it, the program jumps to 31. Otherwise it continues with `Next`, which goes back to 7 as long as there are rows.

Lines 31 to 35 add the row. `MakeRecord` packs registers 4 and 5 into one row, `IdxInsert` puts it into the set, and `NewRowid` and `Insert` append it to the agenda. `Goto` leads back into the loop. The part stands at the end of the listing so that the ordinary way through the loop has no jump in it.

### The second rule, lines 11 to 19

```
while the list has a row that was not taken yet:
    take the next one, (x, y)
    for each row (y, z) of link that starts with this y:
        add (x, z)
```

`Rewind` at 11 and `Next` at 19 are the outer loop over the agenda. For each row, x goes into register 1 and y into register 3. Lines 14, 15 and 18 are the lookup from chapter 4, now inside another loop: go to the first row of `link` that starts with y, stop when the key changes, continue with the next row. Line 16 reads z into register 2. Line 17 asks whether (x, z) is known, and lines 26 to 30 add it if not.

The registers are not numbered in the order x, y, z, and there is a reason. `NotFound` and `MakeRecord` want the columns of a row side by side. The row to add is (x, z), so x and z got registers 1 and 2, and y had to take the next free one. With x in register 1 and z in register 3, every round of the inner loop would have to copy a value first.

Follow one row to see it work. The first row of the agenda is ab, so register 1 holds a and register 3 holds b. `SeekGE` lands on (b, c), and register 2 receives c. The row (a, c) is not in the set, so it is added there and at the end of the agenda. `Next` at 18 moves cursor 4 to (c, a) and jumps to 15. There `IdxGT` sees a row that begins with c, which comes after all rows that begin with b, and leaves the inner loop. `Next` at 19 then takes the second row of the agenda.

### The answer, lines 20 to 25

When the agenda has no more rows, the set is complete. The last loop reads it from the beginning and hands out each row with `ResultRow`. Since a B-tree is sorted, the twelve pairs come out in order: aa ab ac ad ba bb bc bd ca cb cc cd.

### Why nobody should write this by hand

The program is short, and it is correct. But look at what its numbers do. The 4 in line 9 is a register, the 4 in line 14 is a cursor, and the 15 in line 18 is an address. If we insert one operation at line 8, every jump behind it has to be corrected. If we decide that z should live elsewhere, x has to move with it, and five lines change. The program also does not say that register 3 means y only between lines 13 and 19.

A compiler could keep track of all that. It would have to do it again in every step that changes the program, though, and each step would be a new chance for a mistake. The next chapter introduces a form of the program in which the numbers do not exist yet.

The points to keep:

- The Datalog loop becomes three plain loops over cursors: over `link`, over the agenda with a lookup inside, and over the answer.
- New rows go into the set and to the end of the agenda, and `Next` finds them there.
- Registers are chosen so that the columns of a row stand side by side where an operation needs them.
- Bytecode is easy to run and hard to change, because meaning is hidden in register numbers and addresses.

**Try it.** Follow the second row of the agenda, bc, through lines 12 to 19 on paper, and write down registers 1, 2 and 3 after each line. You should add two rows, ba and bd, as the table in chapter 3 says.

## 6. A form of the program without numbers

Chapter 5 ended with a program that is easy to run and hard to change. Compilers solve this with a form of the program that is made for being changed. It is called an **intermediate representation**, or IR, because it stands between the source and the machine. This chapter introduces the IR of `apps/sqlite`. It is called `vdbe`, like the machine it describes, and it has nearly the same operations. What changes is how a program refers to things.

### Values instead of registers

In bytecode, line 13 writes register 3, and line 14 reads register 3. To know what line 14 works on, you have to find out which write came last. In the IR, every operation that produces something gives it a name, and nothing else ever gets that name:

```
%4 = column agenda.1
seek link[%4] ? while11(), more7()
```

`%4` is a **value**. It is defined in exactly one place, so the question of what it holds has exactly one answer. This rule is known as **static single assignment**, or SSA, and nearly every modern compiler uses it. The IR also keeps, for every value, the list of operations that use it. A step that wants to remove an operation only has to look whether that list is empty.

### Blocks instead of addresses

A **block** is a run of operations that always execute together, from the first to the last. Only its last operation can go somewhere else, and it names the blocks it can go to. In `seek link[%4] ? while11(), more7()`, the program continues at block `while11` if there is a row, and at `more7` if there is none. In this IR every question about a cursor has that form: what is asked, then where to go on yes, then where to go on no.

### Cursors keep their names

A cursor is different from a value. It moves, so it cannot be defined once and stay the same. The IR keeps cursors as they are but describes each one: whether it reads a table, a set (a temporary B-tree that holds each row once) or a list (a temporary table that grows at its end), and in which order the columns stand in its rows.

Here is the whole program of chapter 5 in this form. It has no register and no address, and the part that adds a row stands where it belongs.

```
  open reach
  open agenda
  open agenda
  open link
  open link
  rewind link ? link3(), then2()
link3:
  %0 = column link.0
  %1 = column link.1
  has reach[%0, %1] ? next4(), new5()
new5:
  %2 = record[%0, %1]
  insert reach, %2
  insert agenda, %2
  jump next4()
next4:
  next link ? link3(), then2()
then2:
  rewind agenda ? take6(), then8()
take6:
  %3 = column agenda.0
  %4 = column agenda.1
  seek link[%4] ? while11(), more7()
while11:
  match link[%4] ? link9(), more7()
link9:
  %5 = column link.1
  has reach[%3, %5] ? next10(), new12()
new12:
  %6 = record[%3, %5]
  insert reach, %6
  insert agenda, %6
  jump next10()
next10:
  next link ? while11(), more7()
more7:
  next agenda ? take6(), then8()
then8:
  rewind reach ? answer13(), end14()
answer13:
  %7 = column reach.0
  %8 = column reach.1
  row[%7, %8]
  next reach ? answer13(), end14()
end14:
  ret
```

### What about a value that changes?

A value is defined once, but some things do change while a program runs, such as a counter. The IR handles this with **block parameters**. Whoever goes to a block passes values for its parameters, much as a caller passes arguments to a function. This piece comes from a query that counts the pairs:

```
  next link ? at7(), at15(%0)
at15[%7]:
  take list4 ? at16(), at42()
at16:
  ...
  %8 = const 1
  %9 = add %7, %8
  ...
  jump at15(%9)
at42:
  row[%7]
  ret
```

`take` goes to the next row of a list that was not read yet. `%0` is the constant 0. The first time, block `at15` receives it as `%7`. Every time round the loop it receives `%9`, which is one more. Each name still has one definition: `%7` is defined as "what the block was given".

### How the toolkit helps

`compiler-toolkit`, or ctk for short, is a library for defining such IRs and working with them. An IR is a list of operations, each with what it takes and what it means. This is a part of the definition in `src/vdbe.ts`:

```ts
export const vdbe = tk.ir('vdbe')
  .use(tk.frag.edges)
  .op('column', {
    attrs: { on: 'any', at: 'int' }, effect: 'read',
    eval: (_, { on, at }, m: Machine) => m.at(on).row[at],
    format: v => 'column ' + v.attrs.on.name + '.' + v.attrs.at,
  })
  .op('add', { args: 2, eval: ([a, b]: bigint[]) => a + b })
```

`args` says how many values an operation takes. `attrs` are the parts that are fixed when the program is written, here the cursor and the position of the column. `effect: 'read'` tells the toolkit that a column cannot be moved past an operation that moves the cursor. `eval` is the meaning in JavaScript, and `format` is how the operation is printed. `tk.frag.edges` adds blocks with parameters.

From this definition the toolkit makes a **builder**, an object with one method for each operation. The following program reads one column of a table. It is small enough to write by hand, and you can run it at the root of the repository:

```js
import { assemble, listing, mainOf, metaOf, run, vdbe } from '@go-go-golems/ctk-sqlite';

const link = { id: 0, name: 'link', kind: 'table', table: 'link', order: [0, 1], sorted: true };
const m = vdbe.module();
m.fn('main', [], b => {
  const each = b.block('each'), end = b.block('end');
  b.open({ on: link });
  b.branch('rewind', [], [each.to(), end.to()], { on: link }).at(each);
  b.row(b.column({ on: link, at: 1 }));
  b.branch('next', [], [each.to(), end.to()], { on: link }).at(end);
  b.ret();
});
metaOf(mainOf(m)).columns = ['b'];

m.print();
console.log(run(m, { link: [['a', 'b'], ['b', 'c']] })); // [ [ 'b' ], [ 'c' ] ]
console.log(listing(assemble(m)));
```

The last line prints the program as bytecode, and chapter 8 explains how `assemble` gets there.

### Passes

A **pass** is a function that takes a program in the IR and changes it. This one removes columns that are read and never used:

```ts
export const dropColumns = tk.pass('drop unused columns')
  .run(f => { for (const v of [...f.values()]) if (v.is('column') && !v.uses.length) v.erase(); });
```

In bytecode the same change would mean proving that nobody reads the register, and then correcting every address behind the line. Here it is one line.

### Two things we get along the way

Because every operation has an `eval`, a program in the IR runs in JavaScript, without SQLite. `run` in `src/model.ts` does that, with sorted arrays in place of B-trees. Most mistakes show up there, where they can be stepped through.

The second is a checker. SQLite trusts its bytecode completely, since it wrote all of it. A program that reads a column before its cursor stands on a row does not cause an error message. It crashes the process or returns nonsense. `verify` in `src/vdbe.ts` follows every way through the blocks and refuses such programs before SQLite sees them.

The points to keep:

- The IR has the operations of SQLite's machine, but values are named and defined once, and jumps go to named blocks.
- Block parameters carry values that change from one round of a loop to the next.
- An IR in ctk is a list of operations with their meaning, so programs can be built, printed, run and checked with little extra code.

**Try it.** Save the small program as `hand.mjs` and run it with `node --conditions=ctk-source hand.mjs`. Then leave out the line with `rewind` and jump to `each` directly, with `b.jump(each.to()).at(each)`. `run` returns wrong rows, and `assemble` tells you why.

## 7. From rules to loops

We have the rules on one side and a form for programs on the other. This chapter connects them. The question it answers is where the loops of chapter 6 come from, for any set of rules and not only for our example. The code is in `src/lower.ts`. *Lowering* is the usual word for translating a program into a form that is closer to the machine.

### Planning is already done

Two decisions have to be made before any loop can be written: which predicates have to be computed together, and in which order the atoms of a rule are joined. The repository has a compiler that makes both, `apps/datalog`. We use its result and add only one preference of our own.

The first decision groups predicates into **components**. If two predicates need each other, like `points` and `field` in chapter 2, neither can be finished before the other, so they form one component and share one agenda. A predicate that needs only finished predicates is a component of its own. The components are put into an order in which each finds everything it needs already complete.

The second decision produces **plans**. For our two rules they look like this:

```
reach  (recursive)
  seed    rule 0:  current link
  round   rule 1:  delta reach, then current link by column 0
```

A `seed` plan runs once, before the loop over the agenda. A `round` plan runs for every row that is taken from the agenda. Each **step** of a plan names an atom and says three things about it. The *view* says which rows are meant: `delta` is the one new row, `current` means all rows known so far. The *key* lists the columns whose values are already known at this point, here column 0 of `link`, because `reach(X, Y)` has given a value to Y. And the step records which variables get their value here.

Our preference is called `agendaFirst`: the new row always leads, and after it comes the atom with the most known columns. The first half is what chapter 3 demands. The second half keeps the inner loops short, because a known column turns a loop over the whole table into a lookup.

### One step, one of three shapes

What a step becomes depends only on how much of the row is known already:

| Known columns | In the IR | In words |
| --- | --- | --- |
| none | `rewind`, and `next` at the end of the loop | Go through all rows. |
| some | `seek`, `match`, and `next` at the end | Go through the rows that begin with the key. |
| all | `has` | Ask whether the row is there. There is no loop. |

A rule with several atoms becomes one step inside the other. The function `visit` in `src/lower.ts` writes them, and it calls itself for the next step. In outline:

```
visit(step k, back):
    if there is no step k:
        add the head's row if it is new, then go to back
    write the shape for step k, and continue inside its loop
    note which values this row gives to which variables
    visit(step k + 1, the `next` of this loop)
```

`back` is the place to continue when a row turns out not to fit or is finished: the `next` of the innermost loop around it. For the `round` plan above, the first step is the row from the agenda, the second is the lookup in `link`, and then the head (x, z) is added. If you look at the listing in chapter 6 again, blocks `take6` to `more7` are exactly this.

The part that adds a row is always the same: `has` on the set, and if the row is not there, `insert` into the set and `insert` into the agenda. The set is what makes the answer free of duplicates, and the agenda is what makes sure that the new row gets its turn.

### Finding a way into a table

A lookup needs rows that are sorted by the key. Whether the database has such an order depends on its tables and indexes. `lower` therefore asks for it through a function called `access`: given a table and a key, how can it be read? If the primary key or an index begins with the key's columns, the cursor goes there. If not, the program first copies the table into a temporary set that is sorted the right way, and looks the rows up in the copy. SQLite does the same in this situation and calls it an automatic index.

### The recursion used twice

The second form of our rule shows why the agenda was worth the trouble:

```
reach(X, Z) :- reach(X, Y), reach(Y, Z).

  round   rule 1:  delta reach, then current reach by column 0
  round   rule 1:  delta reach, then old reach by column 1
```

There are two plans for one rule, because the new row can stand in either place. In the first, it is `reach(X, Y)`, and we look for known rows that begin with y. In the second, it is `reach(Y, Z)`, and we look for known rows that *end* with y. That needs `reach` sorted by its second column, so the program keeps a second set for that, `reach_by_1`, and adds each row to it.

When a row is added there matters. It is added when it is taken from the agenda, not when it is found. The sets for the lookups then hold exactly the rows that were taken so far, and that was the condition in chapter 3 for meeting each pair of rows once. One small case is left: the new row can fit together with itself. The first plan already covers that, so the second one, whose view is called `old`, passes over it.

### Remembering where a line came from

While it writes operations, `lower` tells the builder which atom it is working on, with `b.loc('r1.0')` for atom 0 of rule 1. Every operation keeps this note through all later stages. It costs almost nothing, and it makes it possible to click a line of bytecode and see the rule behind it.

The points to keep:

- `apps/datalog` decides which predicates belong together and in which order atoms are joined. A plan has one variant for each place where a new row can enter.
- Each step becomes a full loop, a lookup loop or a single question, depending on how many of its columns are known.
- A row enters the lookup sets when it is taken from the agenda, so two rows that fit together meet exactly once.

**Try it.** Save this as `try.mjs` at the root of the repository and run it with `node --conditions=ctk-source --stack-size=4000 try.mjs`. The next chapters add to it.

```js
import { lines, mainOf, prepareCompiled, query, rules } from '@go-go-golems/ctk-sqlite';
import { openDatabase } from '@go-go-golems/ctk-sqlite/build';

const db = openDatabase().exec(`
  CREATE TABLE link(a, b, PRIMARY KEY(a, b)) WITHOUT ROWID;
  INSERT INTO link VALUES ('a', 'b'), ('b', 'c'), ('c', 'a'), ('c', 'd');
`);
const g = rules(db, `
  reach(X, Y) :- link(X, Y).
  reach(X, Z) :- reach(X, Y), link(Y, Z).
`);

for (const { phase, rule, steps } of g.get('plans').flatMap(p => p.variants))
  console.log(phase, rule.id, steps.map(s => `${s.view} ${s.atom.predicate.name} by [${s.key}]`).join(', then '));
for (const { text, from } of lines(mainOf(g.get('vdbe')))) console.log(text.padEnd(44), from ?? '');
```

It prints the plans, and the loops with the atom that each line came from. The plans marked `insert` are not used here. `apps/datalog` needs them to keep an answer up to date when facts are added. Now write a rule with three atoms, and predict the shapes before you print them.

## 8. Back to numbers, and into SQLite

The IR has no registers and no addresses, but SQLite's machine needs both. This chapter puts them back, once and at the very end, and then hands the result to SQLite. The first half happens in `src/assemble.ts`, the second in `c/ctk-sqlite.c`.

### The order of the blocks

Bytecode is a single list, so the blocks have to be put into a row. The order matters, because an operation that does not jump simply continues with the next one. If a block is followed by the block it goes to anyway, no jump is needed.

Most of SQLite's operations jump on only one of two outcomes, and it is not always the same one. `Rewind` jumps if there is *no* row. `Next` jumps if there *is* one. For a membership test SQLite offers both forms, and `assemble` takes the one that lets the ordinary way through the loop fall through:

| Question in the IR | Operation | Jumps when |
| --- | --- | --- |
| `rewind` | `Rewind` | there is no row |
| `next` | `Next` | there is a row |
| `seek` | `SeekGE` | there is no row from the key on |
| `match` | `IdxGT` | the row comes after the key |
| `has` | `Found` or `NotFound` | the row is there, or is not |

The blocks that add a row are only needed when something new was found, so they go to the end. You saw them there in chapter 5.

### Registers

The simplest solution would be a register for every value. Two things need more thought.

First, some operations read several registers that have to stand side by side. `assemble` collects all these groups and gives each a run of neighbouring registers, starting with the groups in the innermost loops. A value gets its home in the first group that wants it. If a second group wants it too, it is copied there. This is how x and z got registers 1 and 2 in chapter 5, and why the inner loop contains no copy.

Second, block parameters. When a block passes a value to the parameter of another, the value has to move from one register to another on the way. For a counter that goes round a loop this would mean a copy in every round. If the two values are never needed at the same time, they can share one register, and the copy disappears. `assemble` checks this with the toolkit's *liveness* analysis, which says for each point in a program which values will still be used later.

### Addresses

This is the easy part. When all operations are written down, the position of each block is known, and every jump gets its address. Until then it only remembers the block.

### Not searching twice

One detail shows what a compiler can see and a single operation cannot. When `NotFound` finds nothing, the cursor stands exactly where the missing row would belong. If the next thing the program does is to insert that very row, `IdxInsert` can skip its own search through the B-tree. SQLite has a flag for this. `assemble` sets it only if the failed search is the one and only way to the insert. Otherwise the cursor could be standing somewhere else, and the row would land in the wrong place.

### How SQLite accepts a program

When SQLite's own compiler has written the operations for a query, it calls a function named `sqlite3FinishCoding`. That function adds `Init`, `Halt` and the start of the transaction, notes how many registers and cursors are needed, and turns the list into a finished statement. We let SQLite do the same with our list. The heart of `ctk_prepare` is this loop, here a little shortened:

```c
v = sqlite3GetVdbe(&s);
for (i = 0; i < n; i++) {
  const CtkOp *o = &a[i];
  int addr = sqlite3VdbeAddOp3(v, o->op, o->p1, o->p2 + jump, o->p3);
  /* fill in the fourth operand: a number, a key, a text, a table or index by name */
}
s.nMem = nMem;
s.nTab = nTab;
sqlite3FinishCoding(&s);
```

These functions are private to SQLite, so no program outside can call them. But SQLite is distributed as one large C file, and `c/ctk-sqlite.c` begins with `#include "sqlite3.c"`. That puts our function into the same file, where everything is visible.

Three things are left to the C side, because only it can know them. It finds the page on which a table or index begins. It describes the index's key. And for a column that was added to a table later, it provides the default value that older rows do not contain.

What comes back is an ordinary prepared statement. Reading its rows, running it again and closing it work as for any other, and so does the transaction around it:

```js
const statement = db.prepare(g.get('bytecode'));
statement.rows();
statement.finalize();
```

The statement also has SQLite's protection against changes of the schema. If someone drops an index that our program uses, the next run ends with the message `database schema has changed`, before the program does anything.

### Where this SQLite comes from

A stock SQLite does not have `ctk_prepare`, so we build our own. `src/build.ts` takes the original source, adds `c/ctk-sqlite.c`, and compiles both to WebAssembly with ctk-c, the C compiler in the same repository. The result runs in Node and in a browser. Its databases live in memory.

### Two warnings

SQLite does not check what it gets. That is why `assemble` always runs `verify` from chapter 6 before it writes a single operation. And bytecode is not a public interface. The operations and even their numbers can change with every release of SQLite. `ctk-sqlite.c` reads the numbers from the build it is compiled with, but the meaning was tested with version 3.54.1 only.

The points to keep:

- Registers and addresses are chosen once, at the end, from the finished IR.
- The order of blocks and the choice between two forms of an operation keep jumps out of the inner loops.
- `ctk_prepare` adds our operations with SQLite's own functions, so transactions, schema checks and result rows work as they always do.

**Try it.** Add `const statement = db.prepare(g.get('bytecode'));` to `try.mjs`. Then `db.decode(statement).ops` lists the operations of the finished statement. Compare it with `g.get('bytecode').ops` and find the ones that SQLite added.

## 9. The other direction: reading SQLite's plans

So far programs went from us to SQLite. This chapter goes the other way and turns a program that SQLite wrote into our IR. The reason is SQL. SQLite has a planner that reads statistics about the tables, chooses which index to use and decides which table comes first in a join. We do not want to write that again. Its result, though, exists only as bytecode. If we can read that, we can improve it, send it back, or compile it like our own programs.

The example is the recursive query from chapter 2. SQLite's program for it has 46 operations. These are some of them:

```
  15  Rewind           4  36   0          is there a row in the queue?
  17  RowData          4   2   0          put it into register 2
  18  Delete           4   0   0          and remove it from the queue
  19  Column           1   0   7
  20  Column           1   1   8
  21  Yield            1   0   0          hand the row to whoever asked for it
  22  OpenRead         7   2   0          open link
  24  IsNull           9  35   0
  25  SeekGE           7  35   9          look up y in link
```

Much of this looks familiar: a queue, a lookup, a set. Three things stand in the way.

### Registers become values

For every register we have to know which value it holds at each point. `src/lift.ts` goes through the operations in order and keeps a note for each register: the value that was last written to it. When an operation reads a register, the note says which value is meant.

It gets interesting where two ways meet and brought different values for the same register. There, no single value is the right one. The block gets a parameter, and each of the two ways passes its own value. This is where the block parameters of chapter 6 come from when they are not written by hand. The toolkit has a helper for this, `tk.std.ssaBuilder`, so `lift.ts` only has to say "this register now holds that value" and "what does this register hold here?".

### Addresses in registers

The operation `Yield` at 21 does not jump to a fixed address. It jumps to an address that stands in register 1, and leaves its own address there. SQLite uses this to let two parts of a program take turns: one finds rows, the other does something with each of them. Such a part is called a **coroutine**. A flow of control that depends on the contents of a register does not fit into an IR where every jump names its block.

The way out is that these addresses are not data. They are written by operations like `Yield` itself, so whoever reads the program always knows them. `lift.ts` therefore works through pairs: an address, together with what is known about the registers that hold addresses. From such a pair it is always clear where the program goes next. If the same operation can be reached with two different states, it is simply written twice. In the end the coroutine is gone, and the part that finds rows continues directly with the part that uses them.

### What it does not know

The reader knows about 60 of SQLite's 190 operations. When it meets another one, such as the ones for sorting, it stops with an `Unread` error that names the operation. Nothing is lost then. The statement is still there and runs as SQLite planned it. This is an important property of the whole design: every step may give up, as long as the step before it still works.

### Improving what was read

SQLite writes bytecode in one go, from the first operation to the last, and never goes back to change one. That makes it small and fast, but it leaves traces. Our IR has the whole program in view, so a few passes in `src/passes.ts` can remove them:

| Pass | What it finds | What it does |
| --- | --- | --- |
| `openOnce` | A table that is opened inside a loop, every time round | Opens it once, before the loops |
| `dropChecks` | Tests for NULL and conversions of types | Removes those that the schema already answers. A column declared `NOT NULL` needs no test. |
| `readInPlace` | A queue whose first row is read, then deleted | Leaves the rows there, and reads on with one cursor while another one adds rows |
| `packLate` | A row that is packed before the question whether it is new | Packs it only if it is |
| `joinBlocks` | Blocks that do nothing but jump on | Makes one block of two that always run together |

Together they are called `improve`. The program from above shrinks from 46 operations to 37, and it looks very much like the one we made from the rules. In one of our measurements, on a table with 6,029 rows, it took 1,090 milliseconds instead of 1,450.

Do not expect that from every query. SQLite's programs for ordinary joins are good, and there `improve` makes no real difference. Its main use is another one. It turns SQLite's plan into the plain loops that the compiler of the next chapters needs.

The points to keep:

- The bytecode of a prepared statement is the planner's result, and it can be read out.
- Registers become values by remembering the last write, and block parameters where two ways meet.
- Coroutines disappear because the addresses in registers are known while reading.
- Anything unknown is refused, and then SQLite runs its own program.

**Try it.** `const q = query(db, sql)` makes a graph with the stages `decoded`, `lifted` and `vdbe`. Do this in `try.mjs` with the recursive query from chapter 2. Print the lines of `lifted` and of `vdbe` as in chapter 7, and find out which pass removed which line. Here `from` is the address in SQLite's program.

## 10. Where the time goes

We can now run any rules inside SQLite, and we can take SQLite's own plans apart. Both run on SQLite's machine. For the 6,029 calls inside SQLite, our program needs 1.1 seconds to find all 244,407 pairs. This chapter asks what the machine does in that time, because the answer decides what a compiler has to change.

The obvious suspect is the interpreter, the loop in SQLite that takes one operation after the other and does what it says. For each of them it has to fetch the operation, find out what it is, and jump to the right piece of code. A compiler that turns bytecode into machine code would remove that. So we measure first, with a profiler that notes every fifth of a millisecond which function is running:

| Part of SQLite | Share of the running time |
| --- | ---: |
| B-trees: searching, stepping, inserting | 44.9% |
| Comparing rows | 33.5% |
| The interpreter itself | 9.6% |
| Memory | 6.4% |
| Everything else | 5.5% |

*The bytecode for `reach` over the 6,029 calls inside SQLite, 6 seconds, Node 22.24, x86-64.*

If the interpreter took no time at all, the program would still need nine tenths of its time. **Translating the operations one by one would gain almost nothing.** The time is spent inside them: searching B-trees and comparing rows.

### Why a search costs so much

Take the question `has reach[%3, %5]`, which the program asks 755,249 times. The set holds up to 244,407 rows. To find one of them among sorted rows, a search halves the rest again and again, and that takes about 18 comparisons. Each comparison unpacks a row and compares texts such as `sqlite3VdbeExec`.

A B-tree is a good choice for a database. It can live on disk, it keeps rows in order, and it can be changed at any place. Our loop needs none of that. It only wants to know whether a row is there.

### Every value gets a number

Chapter 2 mentioned a property that now becomes useful: a rule can only move values around. Every value that will ever appear in the answer is already in a table or in the text of the program. Once the tables have been read, all of them are known. In our example there are 1,574 different names.

So we give each different value a number, from 0 to 1,573, while the tables are read. From then on the program works with the numbers only. Two values are equal exactly if their numbers are equal, so comparing two names becomes comparing two integers. At the very end the numbers are turned back into names.

### Each cursor gets what it needs

With small numbers in place of values, the three needs of chapter 3 have much simpler answers:

| The loop asks | SQLite | Compiled code |
| --- | --- | --- |
| Is (x, z) in the set? | A search with about 18 comparisons of rows | One bit. Row (x, z) has bit number x × 1,574 + z. |
| Which rows of `link` start with y? | A search, then one step for each row | The rows are grouped by their first column. An array says where the group of y begins and where it ends. |
| What is the next row of the agenda? | A step in a B-tree | The next place in an array |

One bit for each possible pair sounds wasteful, but it is 1,574 × 1,574 bits, about 300 kilobytes. This is less than SQLite needs for the B-tree.

It does not always work out so well. With 100,000 different values, the bits would take more than a gigabyte. Beyond a limit of 32 megabytes, a **hash table** takes over. It computes a place in an array from the numbers of a row and looks there. That is slower than a single bit, but still far quicker than a search.

How does the compiler know what a cursor is used for? The IR says so. All operations on a cursor are listed there, and `choose` in `src/storage.ts` goes through them:

| How the program uses a cursor | What it gets |
| --- | --- |
| Reads a table from end to end | An array |
| Looks up rows of a table by a key | Rows grouped by the key's first column |
| Asks whether a row is in a set | Bits, or a hash table |
| Looks up rows of a set that is still growing | Rows that are linked: each one names the previous row with the same first column |
| Adds to a list and takes from its front | An array that grows |

If a program needs something that these do not offer, `choose` refuses it with a reason, and the program runs as bytecode.

### What we give up

Three differences are worth knowing. The rows come out in the order in which they were found, not sorted. That is allowed, since neither Datalog nor a SQL query without `ORDER BY` promises an order.

A set of numbers can also not be stored for later. It exists only while the statement runs, and the next run starts again from the tables.

The third is subtle. To SQLite, the integer 1 and the real number 1.0 are equal, so they must get the same number. Then the compiled program can no longer tell which of the two a row contained. As long as only one of them occurs, that does not matter. If both do, and one has to be shown, the statement ends with an error instead of guessing.

### Which storage is right depends on the data

Whether the bits fit depends on how many different values there are. Nobody knows that when the program is written, and not when the statement is prepared either. It is known after the tables have been read, which means in the middle of running the statement. The next chapter turns that into an advantage.

The points to keep:

- Measure before you compile. Here the interpreter was a tenth of the time, and the data structures were nearly all the rest.
- Rules and joins only move values, so values can be replaced by small numbers.
- The IR shows what each cursor is really used for, and most uses need less than a B-tree.
- The best choice depends on the number of different values, which is known only while the statement runs.

## 11. Compiling while the statement runs

Chapter 10 left us with a plan and a problem. The plan is to replace B-trees by bits and arrays. The problem is that the right choice depends on a number that is only known in the middle of the run. This chapter solves it by moving the compiler there. It is called by SQLite itself, while SQLite runs our statement. A compiler that works at such a late moment is called a **just-in-time compiler**, or JIT.

### SQLite keeps the outer part

Reading tables, handling transactions and handing out rows are things SQLite does well, and we want to keep them. So the statement stays bytecode at both ends, and only the loops in the middle are compiled. This is the statement for `reach`, read back from SQLite:

```
   1  OpenRead     open link
   2  Native       ctk_begin: make an empty state
   3  Rewind
   4  Column       a
   5  Column       b
   6  Native       ctk_take: give both values their numbers, and keep the row
   7  Next         back to 4
   8  Native       the compiled part
   9  Native       ctk_give: put the next row of the answer into registers, or go to 12
  10  ResultRow
  11  Goto         back to 9
  12  Halt
```

Lines 1 to 7 read the table once and number its values. Line 8 does the whole recursion. Lines 9 to 11 hand out the answer.

### One new operation

`Native` does not exist in SQLite. We add it with a patch of a few lines to the interpreter, and it is the only change to SQLite's own code:

```c
case OP_Abortable: {   /* OP_Native */
  int pc = ((int(*)(Vdbe*,int))pOp->p4.p)(p, (int)(pOp - aOp));
  if( pc<0 ){ rc = p->rc ? p->rc : SQLITE_ERROR; goto abort_due_to_error; }
  pOp = &aOp[pc-1];
  break;
}
```

The fourth operand of the operation is a function. The interpreter calls it with the virtual machine and the address of the operation, and the function returns the address at which to continue. That is all. Everything else in this chapter follows from the fact that this function can be any function, including one that did not exist when the statement was prepared.

### A few words about WebAssembly

**WebAssembly** is a machine language that does not belong to a real processor. Browsers and Node translate it into the instructions of the processor they run on when they load it. A program in it is called a module. A module has functions and a **memory**, which is one long array of bytes, and it can import functions and memory from another module.

SQLite is such a module here, and the code we generate will be a second one that imports SQLite's memory. Both then see the same bytes, so rows do not have to be copied from one to the other.

How does C code call a function in another module? In C, a function pointer is an address. In WebAssembly it is a place in a **function table**. A new function can be put into this table at any time, and from then on C code can call it by its number. So `p4` holds such a number.

### From the IR to WebAssembly

`src/compile.ts` walks through the blocks of our IR and writes code for each operation. It does not write WebAssembly directly but **Mid**, the IR that all machine-level compilers in this repository share. Mid has 32-bit numbers, loads and stores in memory, blocks and calls. It comes with optimizations, and from it the toolkit can make WebAssembly as well as machine code for several processors.

The blocks stay the same. Only the questions change. Here is the inner loop of our program, after optimization and slightly shortened. It does the work of lines 15 to 18 in the bytecode of chapter 5:

```
while:
    z    = i32.load row offset=4            the second column of this row of link
    bit  = i32.add x_times_1574, z          the number of the pair (x, z)
    byte = i32.load8_u (set + bit / 8)      the byte in which its bit is
    br byte & (1 << bit % 8), next, new     known already? then go on to the next row
next:
    row = i32.add row, 8                    a row has two numbers of four bytes
    br row != end, while, more
```

There is no search in it, no comparison of texts and no call. The processor needs a few dozen steps for a round, where SQLite needs thousands.

### The operation that replaces itself

When the statement is prepared, the function at line 8 is not the compiled program. It is the compiler. The first time SQLite gets there, this happens:

1. The compiler reads from the state how many different values the tables contained.
2. It chooses the storage for each cursor, writes the code, and lets WebAssembly load it. That takes between 10 and 70 milliseconds.
3. It puts the new function into the function table and writes its number into the operation, in its own place.
4. It returns the address of the operation it was called from. SQLite runs line 8 again, and this time it calls the compiled program.

When the statement runs a second time, line 8 calls the compiled program at once. The compiler is no longer involved.

There is one more case. Code that uses bits is made for a certain number of different values, here for up to 16,384. The tables could contain more the next time. Therefore the compiled program checks this first. If it was not made for so many values, it puts the compiler back into the operation and returns the same address again. SQLite runs the operation once more, and the compiler makes new code.

### When something goes wrong in the middle

The compiler is JavaScript, and JavaScript can throw an error. This error must not simply pass through SQLite's C code, because SQLite would never get to release its locks and its memory. `src/database.ts` therefore catches it, remembers it, and returns a negative address. SQLite treats that as an error of the statement and cleans up. Then `rows()` throws the original error to the caller.

### What it brings

`npm run -s example:calls -w apps/sqlite` asks several questions about the calls inside SQLite. All times include handing out the rows:

| Question | Rows | SQLite's SQL | Bytecode | Compiled |
| --- | --- | --- | --- | --- |
| Which function can end up running which other one? | 244,407 | 1,580 ms | 1,105 ms | 40 ms |
| The same, joining what was found with itself | 244,407 | not possible | 32,656 ms | 284 ms |
| Which two functions call the same one? | 190,434 | 260 ms | 234 ms | 29 ms |
| How many chains of four calls are there? | 1 | 45 ms | 46 ms | 2 ms |

Of the 40 milliseconds in the first line, about 33 are spent handing out the rows. If the statement only counts them, it needs 7 milliseconds.

The numbers also show when all this is not worth it. Another question in the same example takes 4 milliseconds as bytecode and 2 when compiled, but compiling took 21. For small tables and for statements that run once, the bytecode is the better choice. The code does not decide this for you yet.

The points to keep:

- SQLite reads the tables and hands out the rows. One operation in between calls a function that we choose.
- WebAssembly modules can share memory, and a function table lets C code call functions that were made later.
- At first the operation calls the compiler, which puts its result in its own place and has the operation run again.
- If a later run brings more values than the code was made for, the code puts the compiler back.

**Try it.** Add this to `try.mjs`:

```js
prepareCompiled(db, g.get('kept'), { onCompile: c => c.program.ir.print() }).rows();
```

The stage `kept` is the program without its last loop, because lines 9 to 11 hand out the answer. Compare the inner loop of what is printed with the listing above. Then add `bits: 0` to the options, and look at what takes the place of the bit.

## 12. How we know that it is right

A compiler that is wrong rarely crashes. It returns 244,406 rows instead of 244,407, and nobody notices. We cannot check such an answer by looking at it, and we have no second source that tells us the right one. This chapter shows how the project deals with that, and which mistakes were found on the way. They are worth reading, because each one shows something about SQLite that is easy to miss.

### Many ways to the same answer

We do have something better than one source. The same question can be answered in ways that share very little code:

- `apps/datalog` evaluates the rules in JavaScript, with its own data structures.
- `src/model.ts` runs our IR in JavaScript.
- SQLite runs the bytecode.
- The compiled program runs, once with bits and once with hash tables, with Mid's optimizations and without.
- SQLite answers the question from SQL, where SQL can express it.

If one of them is wrong, it is very unlikely that the others are wrong in the same way. So we compare them all. A difference does not say who is right, but it always means that something is wrong. This is called **differential testing**.

### Questions nobody would ask

Hand-written examples only cover what their author thought of. `test/random.ts` therefore makes up programs. This is one of them:

```
p(Y,Z) :- h(Y,1,Z).
q(Y,X,W) :- h(Y,Z,Z), i(X,5), h(Y,W,6).
q(X,Y,Y) :- e(X,Z), p(Z,Y), p(Y,k3).
r(X,X) :- h(4,Y,X).
r(X,4) :- h(W,6,X).
```

It means nothing, and that is its strength. It has constants in odd places, variables that occur twice in one atom, and a head that repeats a variable. The tables are random too: with and without a primary key, with columns that were added later, and with indexes that a program must not use because they leave out rows. Half of the programs run on tables whose columns have types and hold NULL, blobs and texts that look like numbers. For SQL the generator writes joins, `DISTINCT`, `IN`, `count(*)` and recursive queries.

Everything depends on one number, the seed, so a failing case can be repeated exactly. In the last long run, 3,000 programs with 9,000 questions and 6,000 SQL queries gave the same rows in every way that was possible for them. Of the SQL queries, SQLite's plan could be read back for 76%, and compiled for 50%.

### Do the tests notice anything?

Tests that never fail prove little. So we did the opposite and broke the code on purpose, in 27 places, one at a time. A few hundred random programs noticed 14 of the changes. They missed, for example, a wrong use of the flag from chapter 8 and a 1.0 that comes back as 1, because such cases are rare in random programs. Small tests written by hand notice 11 more. Most of those tests were only written because this experiment asked for them. The last two changes make the program slower, not wrong.

### What random programs cannot find

They only find mistakes in what they contain. The first review of this code found two wrong answers that no test had seen. A blob written into a query came back as NULL, and a key declared as `INTEGER PRIMARY KEY DESC` came back as 1, 2, 3. No random query had contained a blob, and no random table had such a key. Looking for more of the same kind found two others, in columns of type `ANY` and in the SQL that is made from rules.

The generators make all of this now. The old code fails on what they make within the first thirty programs. So if you find a mistake that the random tests missed, change the generator until it finds the mistake too, and then correct the code.

### Mistakes that were found

| What went wrong | Why | What to remember |
| --- | --- | --- |
| SQLite's planner returned nonsense for a join of three tables. | Its functions use more stack than the 64 kilobytes our build gave them. In WebAssembly, a stack that is too small runs into other data without any error. | The build now has a stack of one megabyte. |
| Compiled queries with `IN (SELECT ...)` returned rows twice. | The program adds rows without asking whether they are there. A B-tree drops duplicates silently, and an array does not. | List everything a data structure does for you before you replace it. |
| `DISTINCT` returned rows twice. | SQLite sometimes compares each row only with the one before it. That works if equal rows stand next to each other, so the order of the index mattered. | If a program reads a set in order, assume that the order matters. |
| The first row with NULL was missing. | Before the first row there is no previous one. SQLite marks this with a special NULL that is equal to nothing, not even to NULL. | The IR has a constant of its own for it, `NOTHING`. |
| A predicate's rows contained a number that nobody had stored. | Two predicates of different width shared one agenda, and the array was as wide as the narrower one. | A shared structure needs the size of its largest user. |
| Old rows had NULL in a column that has a default. | `ALTER TABLE` does not change the rows that are already there. SQLite adds the default when it reads them. | What is stored and what is read are not always the same. |
| 1.0 came back as 1. | To save space, SQLite stores whole numbers in a column of type `REAL` as integers and turns them back when it reads them. | The same lesson again. |
| The checker accepted a lookup that starts at one key and stops at another. | The question in the IR is whether a row begins with the key. SQLite only asks whether it comes after the key. The two agree only if no row before the key can be there. | When you use an operation for less than it does, check that the difference cannot matter. |
| A blob in a query came back as NULL. | The reader skipped every `Blob` operation, because Bloom filters start with one. Here it was the value, and its register stayed empty. | Skip an operation only if nothing reads what it leaves behind. |
| A key came back as 1, 2, 3. | An `INTEGER PRIMARY KEY` is the rowid. With `DESC` behind it, it is not. | Do not work out again what SQLite already knows. The function `ctk_column` asks it. |

### Checks that come before the comparisons

The comparisons come last. Before them, simpler checks find simpler mistakes. The type checker knows which operations exist. With `TK_CHECKS=1` the toolkit checks after each pass that the IR is still well formed. It also refuses results of an analysis that were computed before the program changed, and that found a real mistake in one of our passes. `verify` knows the rules of SQLite's cursors. And `Unread` and `NotCompiled` make sure that whatever is not understood is not guessed.

The points to keep:

- Several independent ways to the same answer are the best evidence there is for a compiler.
- Random programs find what nobody thought of, but only among the things that the generator makes. Small tests by hand cover what is too rare for them.
- Breaking the code on purpose shows whether the tests are worth anything.
- When you replace a data structure, write down everything it did, including what nobody asked for.

**Try it.** `npm run -s fuzz -w apps/sqlite -- sql 500 7` compares 500 random queries, starting from seed 7. Open `src/storage.ts`, set `guarded` to `false`, and run it again. Then run `npm test -w apps/sqlite`. Only one of the two notices.

## 13. Working on the code

You now know every part of `apps/sqlite`. This chapter is for the day you want to change something.

### Getting started

You need Node.js 22.18 or newer. In the root of the repository:

```sh
npm ci                                      # once
npm run -s sqlite:fetch -w apps/sqlite      # SQLite's source, checked by its hash
npm run libc:fetch -w apps/c                # the C library that ctk-c links with
npm run -s example -w apps/sqlite           # the question of this handout, at every level
npm test -w apps/sqlite                     # type check, then all tests twice
```

The first run builds SQLite, which takes about half a minute. The result is kept in `apps/sqlite/out` and built again only if something it depends on has changed.

To try a program of your own, put the tables into one file and the rules or the query into another:

```sh
npm run -s sqlite -w apps/sqlite -- run my.dl --data tables.sql --show
```

It runs the program every way that is possible, compares the rows, and with `--show` prints the IR and the bytecode.

### Which file is which

The files follow the chapters:

| Chapter | File | Main function |
| --- | --- | --- |
| 6 | [`src/vdbe.ts`](../src/vdbe.ts) | `vdbe`, the definition of the IR, and `verify` |
| 6 | [`src/model.ts`](../src/model.ts) | `run`: the IR in JavaScript |
| 7 | [`src/lower.ts`](../src/lower.ts) | `lower`: rules to IR |
| 8 | [`src/assemble.ts`](../src/assemble.ts) | `assemble`: IR to bytecode |
| 8, 11 | [`c/ctk-sqlite.c`](../c/ctk-sqlite.c) | `ctk_prepare`, and the functions that compiled code calls |
| 8 | [`src/database.ts`](../src/database.ts) | `Database` and `Statement`: SQLite from JavaScript |
| 9 | [`src/lift.ts`](../src/lift.ts), [`src/passes.ts`](../src/passes.ts) | `lift` and `improve`: SQLite's plan to IR |
| 10 | [`src/storage.ts`](../src/storage.ts), [`src/lookup.ts`](../src/lookup.ts) | `choose`: what each cursor gets |
| 11 | [`src/compile.ts`](../src/compile.ts) | `compile`: IR to WebAssembly |
| 11 | [`src/native.ts`](../src/native.ts) | `prepareCompiled`: a statement with a compiled middle |
| 12 | [`test/random.ts`](../test/random.ts), [`test/fuzz.ts`](../test/fuzz.ts) | Random programs, and how to run many of them |

`src/index.ts` ties them together. `rules(db, text)` and `query(db, sql)` return a **stage graph**: a list of steps with names, where each step is computed when somebody asks for it. You can look at any stage with `get`, and replace one with `set`. Everything that depends on it is then computed again, and nothing else.

```js
const g = rules(db, text);
g.get('plans');                             // chapter 7
g.get('vdbe').print();                      // the IR
g.set('goal', 'field');                     // ask for another predicate
db.prepare(g.get('bytecode')).rows();
```

### Finding out what went wrong

Go through the levels from the top, and stop at the first one that is wrong. Print the plan. Print the IR and run it with `run` from `src/model.ts`. If the rows are already wrong there, SQLite has nothing to do with it. Then look at the bytecode, and only at the end at the compiled program. Pass `passes: null` to `prepareCompiled` to see whether an optimization is to blame, and `bits: 0` to leave out the bits.

Every operation carries the place it came from. `lines(mainOf(program))` prints it: `r1.0` is atom 0 of rule 1, and a plain number is an address in SQLite's program.

### Some first tasks

They are ordered by difficulty. Each touches only a few files, and for each the tests tell you whether you are done.

1. **Read `Count`.** For `SELECT count(*) FROM link`, SQLite uses an operation that counts a whole B-tree at once. `lift.ts` does not know it. Add an operation `count` to the IR, with its meaning in `model.ts`, and carry it through to `assemble.ts`. The random queries stop at it about once in fifty times, so you will see the number go to zero.
2. **Choose for the user.** Small tables are faster as bytecode. Give `prepareCompiled` a limit: if the tables have fewer rows, do not compile. You have to decide what runs instead.
3. **Comparisons in rules.** Datalog programs often need `X < Y`. That is a new kind of atom in `apps/datalog`, a new question in the IR, and an operation that SQLite already has. In compiled code numbers no longer say which value is smaller. Think about what that means before you start.
4. **Sets that start again.** A set that is emptied inside a loop is not compiled today. Find out what `ctk_zero` and `ctk_set` would have to do for it.

### Before you hand in a change

Run `npm test -w apps/sqlite`, and for a change in how programs are translated also a long random run with a seed of your own. `npm run -s gate -- plan test --base origin/main` shows which other checks your change calls for. Keep correctness and speed apart: the tests check the first, and measurements are reported, not required.

## Reference

### The operations of the IR

| In the IR | Meaning | In bytecode |
| --- | --- | --- |
| `open` | Open a cursor. A set or a list starts empty. | `OpenRead`, `OpenEphemeral`, `OpenDup` |
| `rewind` | Go to the first row. Is there one? | `Rewind` |
| `next` | Go to the next row. Is there one? | `Next` |
| `take` | Go to the first row of a list that was not taken yet. Is there one? | `Rewind` the first time, then `Next` |
| `seek` | Go to the first row that does not come before the key. Is there one? | `SeekGE` |
| `match` | Does the row under the cursor begin with the key? | `IdxGT` |
| `has` | Is there a row that begins with the key? | `Found`, `NotFound` |
| `find` | Go to the row with this rowid. Is there one? | `SeekRowid` |
| `follow` | Put a table's cursor on the row that an index's cursor stands on. | `DeferredSeek` |
| `column` | Read a column of the row under the cursor. | `Column`, `Rowid` |
| `record` | Pack values into a row. | `MakeRecord` |
| `insert` | Add a row to a set or a list. | `IdxInsert`, or `NewRowid` and `Insert` |
| `drop` | Remove the row under the cursor from a list. | `Delete` |
| `const` | A constant. | `Integer`, `String8`, `Null` |
| `add` | Add two numbers. | `Add`, `AddImm` |
| `convert` | Convert to the type that a column prefers. | `Affinity` |
| `same` | Are two values equal? Here NULL equals NULL. | `Eq`, `Ne` |
| `row` | Hand out a row. | `ResultRow` |
| `jump`, `ret` | Go to a block. End the program. | `Goto`, `Halt` |

### Terms

| Term | Meaning | Chapter |
| --- | --- | --- |
| Relation | A set of rows with the same columns | 1 |
| Join, key | Combining rows of two relations that agree on some columns, and those columns | 1 |
| Fixpoint | A set of rows to which the rules add nothing more | 1 |
| Predicate, atom, head, body | A relation in a rule, one use of it, and the two sides of the rule | 2 |
| Semi-naive evaluation | Joining only what is new | 3 |
| Agenda | The list of rows that were found and not yet joined | 3 |
| B-tree | Rows sorted by a key and spread over pages | 4 |
| Cursor, register | A place in a B-tree, and a place for one value | 4 |
| Bytecode, VDBE | SQLite's programs, and the machine that runs them | 4 |
| IR | A form of a program that is made for being changed | 6 |
| SSA | Every value is defined in exactly one place | 6 |
| Block, block parameter | Operations that run together, and a value that the block is given | 6 |
| Pass | A function that changes a program in the IR | 6 |
| Component | Predicates that need each other | 7 |
| Lowering | Translating to a form closer to the machine | 7 |
| Liveness | Which values are still needed at a point in the program | 8 |
| Coroutine | A part of a program that takes turns with another one | 9 |
| Hash table | Finds a row by a place computed from its values | 10 |
| JIT | A compiler that works while the program runs | 11 |
| Mid | The IR that the repository's machine-level compilers share | 11 |
| Function table | The numbered functions that C code in WebAssembly can call through pointers | 11 |
| Differential testing | Comparing several ways to the same answer | 12 |

### Further reading

- [The SQLite Bytecode Engine](https://sqlite.org/opcode.html) explains registers, cursors and coroutines, and lists every operation.
- [Architecture of SQLite](https://sqlite.org/arch.html) shows how the parser, the code generator, the bytecode engine and the B-trees fit together.
- [The WITH clause](https://sqlite.org/lang_with.html) describes how SQLite fills a recursive table from a queue. It is the agenda of chapter 3 under another name.
- [Berkeley's lecture notes on Datalog](https://inst.eecs.berkeley.edu/~cs294-260/sp24/2024-02-05-datalog) cover semi-naive evaluation and its background.
- [Simple and Efficient Construction of SSA Form](https://compilers.cs.uni-saarland.de/projects/ssaconstr/) is the method that `lift.ts` uses to turn registers into values.
- In the repository: the [toolkit's guide](../../../packages/toolkit/docs/guide.md) for everything about IRs, passes and stage graphs, and the README of `apps/datalog` for the rules it accepts.
