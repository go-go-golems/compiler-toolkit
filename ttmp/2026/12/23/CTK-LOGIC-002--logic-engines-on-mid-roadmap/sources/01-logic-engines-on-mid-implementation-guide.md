# Logic engines on Mid: an implementation guide

Dec 23, 2026 · @Manuel Odendahl

## Before you start

This repository has two young logic engines, and this guide shows you how to finish them. `apps/datalog` and `apps/prolog` compile rules and clauses to Mid, the intermediate representation that all backends here share. Both give right answers today, and both stop early.

|  | Works today | Still missing |
| --- | --- | --- |
| Datalog | Joins, recursion, updates, questions, and a compiled evaluation that takes 1/36 to 1/66 of the database’s time | Updates in the compiled version, negation, aggregates, cheap removal of rows |
| Prolog | Clauses with cuts, conditions and small integers, on the interpreter, as Wasm and as x86-64 code | A reader of its own, errors, `catch/3`, `call/N`, `findall/3`, `assert/1`, garbage collection, goals that wait, tables of answers |

You need TypeScript, arrays, hash tables and trees. You need no logic programming and no compiler background. Each new idea comes with the problem that makes it necessary, and with a small example that you can run.

*Diagram: Both languages become Mid, and tests compare every way to run them (The two applications, what they share, and how they are tested)*

+ apps/datalog · Rules become joins, one version for each place where a new row can enter. · resolve, components, plan, demand
+ apps/prolog · A clause is cut behind each call. Each piece is a function that ends in a tail transfer. · clauses, compile, machine, cells
+ Database · JavaScript. Takes · updates. · incremental
+ Mid program (highlighted) · Functions over linear memory, in the form that all backends share. · The optimizer of packages/mid works on both languages. · packages/mid
+ Interpreter · slow, strict
+ Wasm · in Node
+ x86-64 · native code
+ RV32 · Section 12
+ The same answers? Prolog is compared with logic/textbook, and Mid with the Datalog database.
+ apps/datalog → Database
+ apps/datalog → Mid program
+ apps/prolog → Mid program
+ Mid program → Interpreter
+ Mid program → Wasm
+ Mid program → x86-64
+ Mid program → RV32
+ Database → The same answers? Prolog is compared with logic/textbook, and Mid with the Datalog database.
+ Interpreter → The same answers? Prolog is compared with logic/textbook, and Mid with the Datalog database.
+ Wasm → The same answers? Prolog is compared with logic/textbook, and Mid with the Datalog database.
+ x86-64 → The same answers? Prolog is compared with logic/textbook, and Mid with the Datalog database.
+ RV32 → The same answers? Prolog is compared with logic/textbook, and Mid with the Datalog database.

### Set up

Use a checkout of `main` after pull request [#137](https://github.com/go-go-golems/compiler-toolkit/pull/137) has been merged. The other work that this guide relies on, [#131](https://github.com/go-go-golems/compiler-toolkit/pull/131) with [#133](https://github.com/go-go-golems/compiler-toolkit/pull/133) inside it, is in `main` already. The folders `packages/meaning`, `apps/prolog` and `logic/textbook` exist if everything is in. Then, with Node 22.18 or newer:

```sh
npm ci
npm run -s example -w apps/datalog    # 6 paths, 16 after closing a cycle, 6 again
npm run -s example -w apps/prolog     # append, run backwards
npm run build -w logic/textbook       # then open logic/textbook/dist/index.html
```

### How to read this guide

- **Sections 1 and 2** give the foundations: what a logic program computes, and how Mid works.
- **Sections 3 to 5** explain the Datalog engine as it is. Sections 6 to 8 build what it lacks.
- **Sections 9 to 11** explain the Prolog engine as it is. Sections 12 to 16 build what it lacks.
- **Section 17** is about testing, and Section 18 cuts the work into packages with a brief for your coding agent.

For Prolog alone, read Sections 1, 2, 9 to 13 and 17 first. Links to code lead to a fixed commit, so their line numbers stay right. A reference such as §15.3 means Chapter 15, Section 3 of the textbook in `logic/textbook`, which treats every topic here at greater length.

Claude wrote this guide. Where it says “I tried” or “my trial”, it means experiments that Claude made in a scratch copy of the repository, on one x86-64 machine with Node 22. They show that a design works and what it is worth. Their code is not in the repository.

## 1. What a logic program computes

A logic program states facts and rules, and it means the smallest set of facts that satisfies them. Everything an engine does serves to find that set, or the part of it that somebody asks about.

### Facts and rules

Take a small graph with four edges, and ask which nodes can be reached from which:

```
edge(a,b). edge(b,c). edge(c,a). edge(c,d).

path(X,Y) :- edge(X,Y).
path(X,Z) :- path(X,Y), edge(Y,Z).
```

`edge(a,b)` is a fact: an edge leads from a to b. `edge` is a *relation*, which is a set of rows, and (a, b) is one of its rows. Names with a capital letter are *variables*. Read `:-` as “if” and the comma as “and”. The last line says: for all X, Y and Z, there is a path from X to Z if there is a path from X to Y and an edge from Y to Z. What stands before the `:-` is the *head* of the rule, and each condition behind it is a *goal*.

The rows of `edge` are given from outside, so `edge` is an *input* relation. `path` is *derived*. Rules of this kind, without structures such as lists inside the rows, are called *Datalog*.

### The smallest set

Many sets satisfy these rules. A `path` with all 16 pairs of the four nodes does, too. The program means the smallest one, because only its rows have a reason: each can be derived from facts in finitely many steps.

That gives a way to compute it. Begin with the facts, apply every rule to what is known, add what is new, and repeat until a round adds nothing. In the table, ab stands for `path(a,b)`.

| Round | New rows of `path` |
| --- | --- |
| 1 | ab, bc, ca, cd |
| 2 | ac, ba, bd, cb |
| 3 | aa, ad, bb, cc |
| 4 | none |

The result has 12 rows. The process has to end, because rules never invent a name: with four nodes there cannot be more than 16 pairs.

### Do not find the same row twice

To compare methods, count *matches*: the ways to satisfy all goals of a rule at once. If each round applies the rules to everything, the four rounds make 4, 8, 12 and 16 matches. That is 40 matches for 12 rows, and most of them only repeat earlier rounds.

A match that uses old rows only was made before. From the second round on, a match can give something new only if at least one of its rows was new in the round before. Those rows are the *delta* of the round. An engine that looks only at matches with a delta row does *semi-naive evaluation*. Here it makes 4 matches in each round, 16 in all.

You can count this yourself. In `logic/textbook`:

```sh
node -e "
require('./harness/load.js')(12);
const text = 'edge(a,b). edge(b,c). edge(c,a). edge(c,d).\npath(X,Y) :- edge(X,Y).\npath(X,Z) :- path(X,Y), edge(Y,Z).';
for (const method of ['naive', 'semi-naive']) console.log(method, Datalog.record(text, { method }).count);
"
```

```text
naive { matches: 40, tests: 136, joins: 8, rounds: 4, facts: 12 }
semi-naive { matches: 16, tests: 64, joins: 5, rounds: 4, facts: 12 }
```

The rule above has one recursive goal, so the engine reads `path` from the delta and is done. A rule such as `path(X,Z) :- path(X,Y), path(Y,Z).` has two. The new row can stand at the first place, at the second, or at both, and a careless engine makes the last kind of match twice. Section 3 shows how the planner avoids that.

### Order does not matter here

You may write the rules in any order, and the goals of a rule too. The result is the same set, and only the amount of work changes. A Datalog planner lives on this freedom. Prolog gives it up, and gets something else in return (Section 9).

**Key points**

- A program means the smallest set of rows that satisfies its facts and rules.
- Rounds find that set, and they end because no rule invents a name.
- Semi-naive evaluation makes only matches that use at least one row of the last delta.

## 2. Mid in one sitting

Mid is a small language for functions over numbers and memory, and every backend of this repository reads it. A front end that produces Mid gets an interpreter, an optimizer, Wasm and native code without writing any of them. Both logic engines are such front ends, so you will spend most of your time producing Mid.

### Values, blocks and loops

A Mid function is made of *blocks*. A block is a list of operations that run one after the other, and its last operation says where to go next. Each operation makes one value, and a value never changes. This form is called SSA, for static single assignment.

If values never change, how does a loop count? The block at the head of the loop has *parameters*. Each jump to that block passes new values for them, as a call does for a function. Here is a complete program. Save it as `count.mjs` in the root of the repository.

```js
import { mid, MidControl } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';

const m = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] });
const access = { offset: 0, align: 2 };            // align 2: the address is a multiple of 2 ** 2

// count(p, n): how many of the n words at address p are not zero
const count = m.declare('count', ['i32', 'i32'], ['i32']);
m.define(count, (b, p, n) => {
  const c = new MidControl(b), i32 = k => b['i32.const'](k);
  const loop = c.label('loop', ['i32', 'i32', 'i32'], true), done = c.label('done');
  c.goto(loop, p, n, i32(0));                      // enter the loop with three values
  const [at, left, found] = c.bind(loop);          // go on building there; these are its parameters
  c.branchOut(b['i32.eqz'](left), done);           // leave if no word is left
  const isSet = b['i32.ne'](b['i32.load'](at, access), i32(0));
  c.goto(loop, b['i32.add'](at, i32(4)), b['i32.sub'](left, i32(1)), b['i32.add'](found, isSet));
  c.seal(loop);                                    // no other jump to it will follow
  c.bind(done);
  b.ret(found);
});
m.exportFunction('count', count);
const program = m.finish();

console.log(String(program.ir.fn('count')));
const vm = instantiate(program);
[7, 0, 9].forEach((x, k) => vm.mems[0].dv.setInt32(1024 + 4 * k, x, true));
console.log(vm.invoke('count', [1024, 3]));
```

`node --conditions=ctk-source count.mjs` prints the function and then the result, 2:

```text
fn count(%0, %1) {
  entry:
    %5 = i32.const 0
    jump loop1(%0, %1, %5)
  loop1:
    %2 = arg
    %3 = arg
    %4 = arg
    %6 = i32.eqz %3
    br %6, done2(), ok3()
  done2:
    ret %4
  ok3:
    %7 = i32.load %2 align=4
    %8 = i32.const 0
    %9 = i32.ne %7, %8
    %10 = i32.const 4
    %11 = i32.add %2, %10
    %12 = i32.const 1
    %13 = i32.sub %3, %12
    %14 = i32.add %4, %9
    jump loop1(%11, %13, %14)
}
[ 2 ]
```

Compare the two texts line by line once. `b` adds operations to the current block. [`MidControl`](https://github.com/go-go-golems/compiler-toolkit/blob/9869dac7/packages/mid/src/control.ts) manages the blocks: `label` makes one, `goto` jumps to it with values, `bind` continues building there, and `branchOut` leaves if a condition holds. The last argument of `label` marks a loop, to which a jump comes from further down. After that jump has been built, `seal` closes the label.

### Memory

*Linear memory* is one array of bytes, and an address is an ordinary i32. Mid has no objects and no garbage collector. If an engine needs a table, a list or a stack, it decides at which address each word lies. A load or store behind the end of memory stops the program. This is called a *trap*, and it cannot damage anything else.

### Calls that do not come back

`b.call` is the call that you know: a frame of the caller waits until the callee returns. A *tail call* is for the case that nothing is left to do in the caller. The caller’s frame goes away first, and the callee returns directly to whoever waits further out.

```js
b['tail.call'](x, { func: other });                       // to a known function
b.ret(b['i32.const'](0));                                 // never reached, but every block needs an end

b['tail.call_indirect'](x, slot, { sig, table: 0 });      // to the function in a slot of the table
```

Two functions that call each other a million times in this way need no more stack than one call. A *slot* is a small number, from `m.tableIndex(name)`, that stands for a function. It can be stored in memory and used later. Section 11 builds all of Prolog’s control on this pair: store a slot, and continue there later.

### Three ways to run it, and one to improve it

| Way | How | Good for |
| --- | --- | --- |
| Interpreter | `instantiate(program)` from `ctk-run` | Finding mistakes. It is slow and checks every step |
| Wasm | `wasmBinary(program)` from `ctk-backend/wasm` | Long tests and most measurements |
| Native | `nativeInstance(program)` from `ctk-run/instance` | The final speed. Needs a C compiler and takes about half a second to build |

`mid.standard.run(program.ir, {})` optimizes in place. Run every test with and without it. If only one of the two is wrong, you know in which half to look.

### Stages

Both the toolkit’s own compilers and `apps/datalog` are described as a graph of *stages*. A stage has a name, the names of the stages that it needs, and a function:

```js
const graph = tk.graph('Datalog')
  .node('source', () => source)
  .node('syntax', ['source'], parse)
  .node('bound', ['syntax', 'inputs'], resolve);
```

`graph.get('bound')` runs what is needed for it and keeps every result. `graph.set('source', text)` forgets only what depends on the source. `node` returns a graph with one more stage, or with another function for an existing one. So a new feature can be put between two stages without touching either (Section 5).

**Key points**

- A loop is a block with parameters, and each jump to it passes the next values.
- Whatever has a structure in memory is laid out by you, word by word.
- A tail transfer through a table slot is a “continue there” that can be stored.

The manual of Mid is [packages/mid/README.md](https://github.com/go-go-golems/compiler-toolkit/blob/9869dac7/packages/mid/README.md). For the toolkit’s graphs, rules and passes read [the toolkit’s guide](https://github.com/go-go-golems/compiler-toolkit/blob/9869dac7/packages/toolkit/docs/guide.md).

## 3. The Datalog compiler today

`apps/datalog` turns rules into a schedule of joins in five stages, and a database runs the schedule and repairs the result when facts change. This section follows the program of Section 1 through all of them.

| Stage | Code | Result for the path program |
| --- | --- | --- |
| `syntax` | [`parse`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/parser.ts#L33) | Clauses, with their positions in the text |
| `bound` | [`resolve`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/resolve.ts#L40) | Two predicates, `edge` (input) and `path`. The second rule is `path(0,2) :- path(0,1), edge(1,2)` |
| `components` | [`components`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/components.ts#L11) | One group {`path`}. It is recursive and reads `edge` |
| `plans` | [`variants`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/plan.ts#L44) | Four variants, shown below |
| `program` | [`assemble`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/plan.ts#L95) | The plans, and for each relation the groups that read it |

In a bound rule, a variable is a JavaScript number, its *slot*. Constants are strings, `bigint`s or quoted strings, so the two cannot be confused. All later stages rely on this.

### Groups in order

A rule may read `path` only when `path` is complete, unless it is itself needed to compute `path`. So relations that need each other form a group, and the groups are put in order: each comes after the ones that it reads. Such a group is a strongly connected component of the graph “head needs goal”. The rounds of Section 1 run inside one group.

### One variant for each way in

Section 1 left a question open. In `path(X,Z) :- path(X,Y), path(Y,Z).` a new row can stand at either place or at both. How do we make each match exactly once? The planner makes one variant of the rule for each recursive goal, and lets the goals read different *views* of the relation:

| Variant | The first goal reads | The second goal reads |
| --- | --- | --- |
| 1 | delta | current |
| 2 | old | delta |

*Old* rows were known before the last round, the *delta* holds the rows that the last round added, and *current* is both together. A match with a new row at both places belongs to variant 1. Variant 2 cannot make it, because there the first goal sees old rows only.

The same trick serves new rows from outside. For our program with one recursive goal, `plans` holds:

```text
seed    path(X,Y) :- edge(X,Y)              edge: current
insert  path(X,Y) :- edge(X,Y)              edge: delta
round   path(X,Z) :- path(X,Y), edge(Y,Z)   path: delta, then edge: current, looked up by column 0
insert  path(X,Z) :- path(X,Y), edge(Y,Z)   path: current, then edge: delta, looked up by column 0
```

`seed` variants run when everything is computed from the start. `insert` variants run when a relation outside the group has new rows, and `round` variants in every round after that. A step of a plan also has a `key`, the columns whose values are known when the step is reached. Rows are found through an index on these columns. Which goal comes first is decided by a [`Strategy`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/plan.ts#L12): the default prefers the goal with the most known columns.

### Running a plan

[`join`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/execute.ts#L24) walks through the steps of one variant. For each row that fits step k it fills the slots and goes on with step k + 1. Behind the last step it builds the row of the head and puts it into `next`, unless it is known. [`evaluate`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/execute.ts#L67) repeats this in rounds: when all variants have run, `next` becomes the delta.

### When facts change

A database stays open and takes updates:

```js
import { datalog } from '@go-go-golems/ctk-datalog';

const db = datalog.open(datalog.compiler(`
  edge(a,b). edge(b,c). edge(c,a). edge(c,d).
  path(X,Y) :- edge(X,Y).
  path(X,Z) :- path(X,Y), edge(Y,Z).
`).get('program'));
const show = () => { const [c] = db.report.components; console.log(c.mode, c.attempts, 'matches'); };

show();                                            // initial 16 matches
db.apply(b => b.insert('edge', 'd', 'e')); show(); // insert 4 matches
db.apply(b => b.remove('edge', 'd', 'e')); show(); // rebuild 16 matches
```

[`#materialize`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/incremental.ts#L96) goes through the groups in order. For an insertion it hands the new rows to the `insert` variants, runs the rounds, and passes what was added on to the groups that read it. Only new matches are made.

A removal is different. If any relation that a group reads has lost a row, the group is emptied and computed from the start. The comment in the code says why nothing may be kept: rows of a cycle can support each other after the last real reason is gone. Section 8 takes this up.

**Key points**

- Variants with old, delta and current views make each match exactly once.
- Insertions cost what they add. Removals cost as much as starting again.
- The language is still small: no negation, no aggregates, and no computed values.

## 4. Plans as Mid functions

[`withMid`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L183) adds one more stage, `mid`. It turns every variant of the plans into a function over relations in linear memory. The plans stay as they are. What changes is where the rows are, and the speed comes from there.

### Why the database is slow

In the database a row is a JavaScript array, and a set of rows is a `Map` whose keys are strings such as `s1:as1:b`. Every question “is this row known?” builds such a string. An experiment separates this cost from the cost of interpreting the plan. All three versions compute the 105,376 paths of a graph with 800 edges:

| Version | Time |
| --- | --: |
| The database | 451 ms |
| The same loops as generated JavaScript, with rows in arrays | 264 ms |
| The same loops as Wasm, with rows in linear memory | 12 ms |

Generating code helps a little. Storing rows as numbers in one array helps by a factor of twenty.

### A relation in memory

The host gives every constant a number, so a row of `path` is two words. A relation then has these parts, laid out at the top of [`lower`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L44):

- **`rows`** is an array to which rows are only ever added. A row is known by its position.
- **`slots`** is a hash table of row numbers, twice as long as `rows`. It answers whether a row is known. Row numbers are stored plus one, so that memory full of zeros is an empty table.
- **`heads` and `next`** form one index for each set of key columns that a plan asks for. `heads` holds the newest row for each hash value, and `next` leads from a row to the next older one with the same hash.
- **`lo`, `hi` and `n`** are three global variables. They mark places in `rows`:

```text
0 ............. lo ............. hi ............. n
|     old       |     delta      | found in this round
|           current              |
```

The views of Section 3 are now ranges of row numbers. The next round begins with `lo = hi` and `hi = n`, and nothing is copied.

### The functions

For the path program `lower` makes these functions, and exports what the host calls:

| Function | What it does |
| --- | --- |
| `insert edge`, `insert path` | Adds a row if it is new, enters it into every index, and says whether it was new |
| `rule 0 seed`, `rule 1 round 0` | One variant each, as nested loops |
| `evaluate` | Runs the groups in order, and the rounds of each |
| `size of edge`, `size of path` | Gives `n`, for reading the result |

The variant `rule 1 round 0` is `path(X,Z) :- path(X,Y), edge(Y,Z)` with `path` read from the delta. Its loops are these:

```text
for r from hi(path) - 1 down to lo(path):          the delta of path
  X, Y = row r of path
  e = heads of edge at hash(Y)
  while there is a row e:                           from the newest to the oldest
    if e < hi(edge) and row e begins with Y:
      insert path(X, second column of e)
    e = next(e)
```

Two details carry the correctness. `insert path` adds rows while the outer loop reads the same relation. That is safe, because rows never move and new ones land above `hi`. And an index chain runs from new rows to old ones, so row numbers fall along it. A loop over the delta can stop at the first number below `lo`, and a loop over old rows only has to skip the numbers above its limit.

### Run it

```js
import { mid } from '@go-go-golems/ctk-mid';
import { datalog } from '@go-go-golems/ctk-datalog';
import { evaluate, withMid } from '@go-go-golems/ctk-datalog/mid';

const graph = withMid(datalog.compiler(text), { rows: 1024 });    // text: the program of Section 1
const run = evaluate(graph.get('mid'), { plan: mid.standard });
console.log(run.rows('path').length);                              // 12
```

To read the generated functions, print one: `String(graph.get('mid').program.ir.fns[3])`.

### What this version cannot do

- It computes everything once, from the start. Updates still belong to the database, because `lower` leaves the `insert` variants out.
- Each relation has room for a fixed number of rows. The run stops with a trap when it is full.
- Constants get their numbers while the program is lowered, so a new constant cannot arrive later.
- A row cannot be removed.

Section 6 removes the first three limits, and Section 8 the last one.

**Key points**

- Views become ranges of row numbers, because rows are only added and never move.
- One variant of a rule becomes one function of nested loops.
- The speed comes from the storage. Generated code alone would save less than half of the time.

## 5. Asking a question

[`withQuestion`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/demand.ts#L78) makes the engine derive only what one question needs. It does so by rewriting the rules, so the planner, the database and the Mid stage work as before.

### The waste

Add two edges to the graph, `edge(x,y)` and `edge(y,z)`, and ask where one can get from a. That is the question `path(a, Y)`. The engine of Section 3 derives 15 paths with 19 matches, and only 4 of them begin at a. The paths from b, c, x and y were of no use.

A programmer who solved this by hand would begin at a. How can the rules say that? By keeping one more relation, which holds *what has been asked*. Every rule then works only for values that somebody asked about.

### The rewritten rules

For `path` with the first column known and the second one wanted, `demand` produces this:

```text
ask path bf(Q0) :- question(Q0).
path bf(X,Y)    :- ask path bf(X), edge(X,Y).
path bf(X,Z)    :- ask path bf(X), path bf(X,Y), edge(Y,Z).
```

The letters stand for the columns: b for *bound*, a known value, and f for *free*. `question` is an input relation with one row, (a). The rewritten program derives 4 paths with 6 matches. This method is known as *magic sets*.

### When a rule asks further

Write the second rule the other way round, `path(X,Z) :- edge(X,Y), path(Y,Z).` To answer for X, paths from Y are needed as well, so the rewriting adds a rule that asks for them:

```text
ask path bf(Y) :- ask path bf(X), edge(X,Y).
```

Now b, c and d are asked about, too. The engine derives 12 paths with 21 matches, which is more work than without the question. So the order of the goals matters to this rewriting, although it never changes the answers. §17.10 of the textbook treats the cases in which asking costs more than it saves.

### How the code works

[`demand`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/demand.ts#L14) keeps a list of pairs, a predicate and a pattern such as `bf`, and starts with the question’s own pair. For each pair it copies the rules of the predicate:

1. The copy begins with a goal `ask p bf(…)` that holds the known columns of the head.
2. It goes through the body from left to right and notes which variables have a value by then.
3. For a goal on a derived relation, that gives the goal’s own pattern. The pair goes on the list, and a rule for its `ask` relation is written: what stands to the left of the goal says for which values it is asked.
4. Input relations stay as they are.

### A stage, and an update

The rewriting takes rules and gives rules, so it fits between two stages:

```js
const asked = graph
  .node('question', () => question)
  .node('asked', ['bound', 'question'], demand)
  .node('components', ['asked'], components)        // the same functions as before,
  .node('program', ['asked', 'plans'], assemble);   // now reading the rewritten rules
```

The constants of the question are rows of an input relation. Another question is therefore an ordinary insertion into an open database:

```js
import { answersOf, withQuestion } from '@go-go-golems/ctk-datalog/demand';

const question = { name: 'path', args: ['a', null] };
const db = datalog.open(withQuestion(datalog.compiler(text), question).get('program'));
console.log(db.relation(answersOf(question)).size);            // 4
db.apply(b => b.insert('question', 'x'));                      // 3 more matches
console.log(db.changes(answersOf(question)).added);            // [['x', 'y'], ['x', 'z']]
```

### What is missing

- The goals are taken in the order of the text. Choosing the order that asks for least is an open task.
- A question does not know negation or aggregates, because the language has none yet. Section 7 says how the two meet.

**Key points**

- What is asked becomes a relation, and each rule starts from it.
- Known columns travel through a rule from left to right.
- A feature that maps rules to rules needs no change anywhere else.

## 6. Build: the database on linear memory

The compiled program computes everything once and stops. This section turns it into a database: facts arrive in batches, and each batch costs what it adds. The marks of Section 4 already say which rows are new, so the change is small.

The Build sections describe changes that I tried on top of #137. Where a part was not tried, the text says so.

### What an update needs

In Section 3, adding `edge(d,e)` cost 4 matches. The insert variants read the new edge as their delta, and the rounds did the rest. In memory a delta is a range of row numbers. For an input relation this is simple: the host appends rows, and everything behind the old end is the delta.

A derived relation needs more care, because the word delta has two meanings for it. During the rounds of its own group, the delta is what the last round has added. For a later group that reads the relation, it is what the whole batch has added. So each relation gets a fourth mark, `start`, which remembers where the batch began. Here are the marks of `path`, which has 12 rows when `edge(d,e)` arrives:

| Moment | lo | hi | n | Delta |
| --- | --- | --- | --- | --- |
| `begin` sets start, lo and hi to n | 12 | 12 | 12 | empty |
| The insert variants have run | 12 | 12 | 16 | not visible yet |
| The marks move on, and a round runs | 12 | 16 | 16 | the 4 new rows |
| It found nothing. The marks move on again | 16 | 16 | 16 | empty |
| End of the group: lo goes back to start | 12 | 16 | 16 | all that the batch has added |

### The steps

All of this happens in [`lower`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L44).

1. Keep the insert variants. [`used`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L52) filters them out today. Without the filter, functions such as `rule 1 insert 1` appear by themselves.
2. Give each relation four globals instead of [three](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L49).
3. Export a function `begin` that sets `start`, `lo` and `hi` to `n` for every relation.
4. Build [`evaluate`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L141) and a new function `update` with the same code. They differ only in the variants that run first.
5. Return [`number`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L64) from `lower`. The generated code contains only the constants of the rules, so the host can number new ones at any time.

Step 4 is the heart of it. Two lines differ from today’s `evaluate`: the call `run(first)`, and the last `for`.

```ts
const passes = (name: string, first: 'seed' | 'insert') => {
  const f = p.declare(name, [], []);
  p.define(f, b => {
    const c = new Emit(b);
    for (const q of inputs) c.set(hi(q.id), c.get(count(q.id)));
    for (const { component: { predicates }, variants } of plans) {
      run(first);                       // 'seed' for evaluate, 'insert' for update
      advance();
      /* the loop over the rounds, unchanged */
      for (const { id } of predicates) c.set(lo(id), c.get(start(id)));      // the delta for later groups
    }
    c.ret();
  });
  p.exportFunction(name, f);
};
passes('evaluate', 'seed');
passes('update', 'insert');
```

The rule functions do not change at all. On the host’s side, a function `open` loads the facts, calls `evaluate` and keeps the instance. Its method `insert` calls `begin`, then `insert edge` for each new row, then `update`. The rows from `start` on are what the batch has added.

### Begin with what is new

The rule `path(X,Z) :- path(X,Y), edge(Y,Z)` has an insert variant with `edge` as the delta. The default strategy looks at the number of known columns only. It begins with `path`, and reads every path to find the few that end where the new edge begins. The delta is nearly always the smaller relation. A strategy that starts there is one line:

```js
const deltaFirst = datalog.strategy('delta first', c => c.view === 'delta' ? Infinity : c.key.length);
graph.set('strategy', deltaFirst);
```

I measured one insertion into a graph with 682,323 paths. It adds 358 paths on average:

| Version | Default strategy | Delta first |
| --- | --- | --- |
| The database | 162.7 ms | 11.1 ms |
| Wasm | 1.69 ms | 0.20 ms |

This helps the database as it is today, so it is a good first task (Section 18).

### When a relation is full

Every relation still has a fixed number of rows, and `insert edge` stops the program when they are used up. A stop in the middle of a batch leaves the marks half moved, so the instance cannot be used any more. The simplest answer keeps the input rows on the host’s side: lower the program again with twice the rows, insert the input rows, and call `evaluate`. Doubling keeps the total cost of all these restarts below a constant factor. The alternative is to keep the base address of each array in a global variable and to call `memory.grow`. I have tried neither.

### Test it

The right answer is always at hand, because the database computes it and so does a fresh start. Write the test before the code: take programs from the [random generator](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/test/random.ts#L12), apply random batches of insertions, and after each batch compare the rows and the reported additions. My trial agreed on 1,600 batches.

One limit is left. If an input row is removed, everything has to be computed again: set all marks and all hash tables to zero, insert the remaining rows, call `evaluate`. Section 8 does better.

**Key points**

- An update is a second way into the same rounds, through the insert variants.
- Inside its group a relation’s delta is the last round. For later groups it is the whole batch, so one more mark remembers where the batch began.
- An insert variant should begin with the delta.

## 7. Build: negation and best values

Two questions cannot be written yet: “between which nodes is there no path?” and “how long is the shortest path?” Both need the groups of Section 3, because both read something that is only right when it is finished.

### Why a negated goal needs an order

Here is the first question as a rule:

```
unreachable(X,Y) :- node(X), node(Y), not path(X,Y).
```

The rounds of Section 1 work because a row, once found, stays true. A negated goal breaks this. In round 1, `path(a,d)` has not been found yet, so `not path(a,d)` holds. In round 2 it does not hold any more, and a row derived from it in round 1 is wrong.

The way out is to finish `path` first and to read `not path(…)` only then. The groups are already in such an order. In one case there is none:

```
win(X) :- move(X,Y), not win(Y).
```

Here `win` would have to be finished before it can be computed. The compiler must refuse this, and the message should name the relation: *win depends on its own negation, through not win*. (§15.4 and §15.5 of the textbook show what such programs could mean.)

A second program to refuse is `p(X) :- not q(X).` It asks for everything that is not in `q`, and nothing says what everything is. So each variable of a negated goal must also occur in a plain goal.

### The steps for negation

| File | Change |
| --- | --- |
| [`parser.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/parser.ts#L72) | Read `not p(X)`. If a bracket follows instead of a name, `not(X)` is an ordinary relation, as before |
| [`resolve.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/resolve.ts#L67) | Number the variables of the plain goals first, wherever they stand. A new variable in a negated goal is then an error |
| [`components.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/components.ts#L11) | Refuse a negated goal on a relation of its own group. List the relations that a group negates |
| [`plan.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/plan.ts#L44) | A negated goal is a test and no loop. Attach it to the first step behind which all of its variables are known. It never supplies the delta |
| [`execute.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/execute.ts#L24) | Behind a step, look its negated rows up, and go on only if none of them is there |
| [`incremental.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/incremental.ts#L128) | If a negated relation has gained or lost a row, compute the group from the start. A new row can now take rows away |
| [`mid.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/mid.ts#L66) | A function `has path`, which searches as `insert path` does and writes nothing |
| [`demand.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/demand.ts#L14) | See below |

Questions need a thought of their own. “Not in path” is only right if all of `path` is there. So the rewriting of Section 5 may not limit a negated relation. It copies the rules of that relation unchanged, together with everything that they read. And a rule for an `ask` relation leaves a negated goal out if some of its variables have no value yet. It then asks for a little too much, which changes the work and never the answers.

My trial took 76 new lines. On 1,500 random programs with 8,925 negated goals it gave the rows of the textbook’s evaluator, in the database and in Mid, with questions, and after 4,500 updates.

### What a best value needs

Now the second question. Edges have a length, and distances add up:

```
dist(X, min(C))     :- source(X, C).
dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).
```

Without `min` this would never end. Section 1 relied on rules that invent no names, and a sum invents one: every trip around a cycle gives a longer distance. With `min`, the relation keeps one row for each node. A row counts as new only if it is better than the one that is there, and then it takes its place. For the edges a→b (7), a→c (1), c→b (2), b→d (1) and the source a:

| Round | New or better rows |
| --- | --- |
| Start | a 0 |
| 1 | b 7, c 1 |
| 2 | d 8, b 3 |
| 3 | d 4 |
| 4 | none |

In round 2 the engine used b’s distance 7, which was wrong, and derived d 8. Why does this do no harm? A better value of C never gives a worse value of C + W. So when b improves to 3, the result for d is derived again and is at least as good, and it replaces the old one.

This argument allows a rule to do one thing only with a value that can still change: pass it on into the same `min`, perhaps with something added. The check belongs into `components`. A rule of the group that uses the value to find another row, or passes a `min` on into a `max`, is refused. Rules of later groups may use the finished value in any way.

### The steps for min and max

1. **Reading.** The last column of a head may be `min(…)` or `max(…)` with a sum inside. `resolve` notes the kind at the predicate. The sum becomes a variable of the rule, which gets its value behind the last goal. All later stages see an ordinary variable.
2. **Storing.** A [`Relation`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/relation.ts#L35) with a kind has a second map, from the other columns to the best row. `has` means “this row or a better one”, and `add` removes the worse row.
3. **Reporting.** For everybody who reads the relation from outside, a replaced row is a lost row. It goes into `removed`, and the better one into `added`.
4. **In Mid.** Rows never move there, so the better row is appended, and one more word for each row marks the old one as dead. Loops skip dead rows. The hash table is searched with the other columns only, and leads to the newest row.
5. **Numbers in Mid.** Constants are numbered in the order of their arrival today, so 5 may get a smaller number than 3. Give an integer n the word 2n + 1, and every other constant an even word. Then comparing words compares integers, and one bit tells the two apart.

For a question, treat such a relation like a negated one at first, and keep it whole. My trial did not cover this combination.

The trial took 116 new lines for the database and 38 for Mid. It found the shortest distances in 300 random graphs through 1,500 updates. For all distances in a graph with 400 nodes and 4,000 edges, the database needs 13.3 seconds and Wasm 0.15.

Columns that combine many rows into one value are called aggregates, and `min` and `max` are the simple ones. With `count` and `sum`, one more row changes the value, and the new value is not a better one. So they may only read finished relations, just like `not`, and each needs a group of its own. I have not tried this. §15.6 to §15.11 derive the rules.

**Key points**

- `not` and `count` read a relation when it is finished, and the order of the groups makes sure that it is.
- `min` and `max` may be read while they still change, by rules that only pass the value on.
- Any change to a negated relation can take rows away, so the readers of that relation start again.

## 8. Build: removing rows by height

Today the removal of one edge computes a whole group again. This section finds out which rows really lose their reason, so that a removal costs about what it changes.

### Why counting does not work

A smaller program shows the difficulty better than `path`. It asks which nodes can be reached from a start:

```
reach(X) :- start(X).
reach(Y) :- reach(X), edge(X,Y).
```

Let the start be a, and let the edges be a→b, b→c and c→b. Then a, b and c are reached. Now remove a→b. Which rows of `reach` have to go?

An obvious plan keeps a counter at each row, for the matches that give it, and removes a row when its counter is 0. Row b has two matches, one from a and one from c. It loses the first and keeps the second. So b stays, and c stays because of b. Both are wrong: nothing leads to them from a any more. The two rows only support each other. This is the reason for the comment in [`#materialize`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/incremental.ts#L129) that a group must be emptied as a whole.

### Heights

Give every derived row a number when it is found, its height: one more than the highest row of the same group in its match. Rows from other groups count as 0. Here a gets 1, b gets 2 and c gets 3.

Each row then has at least one match with lower rows only, because it was found that way. Rows on a cycle cannot provide this for each other, since heights cannot fall all the way around. So there is a safe rule for a row that has lost a match: **it may stay if some match gives it from lower rows**.

In the example, b has lost its match from a. The other one comes from c, and 3 is not lower than 2. So b goes. Then c has no match left, and goes too.

### Taking out, and putting back

The rule is safe, but it is stricter than necessary: a row can also have a longer reason. Take the edges a→b, a→x, x→y, y→b and b→c, with the heights a 1, b 2, x 2, y 3 and c 3, and remove a→b:

| Step | What happens | Out |
| --- | --- | --- |
| Follow the lost edge | It gave b (2). The other match for b comes from y (3), which is not lower | b |
| Follow b | It gave c (3), which has no other match | b, c |
| Look for any match among the rows that are left | b has one, from y. It comes back with height 4 | c |
| Go on as for an insertion | c follows from b, with height 5 | none |

So rows are taken out first, and then some of them come back. At the end nothing has changed, and nothing is reported.

### The steps

1. **A plan that starts from the head.** “Is there a match for this row?” is a join in which the head’s variables are known. In [`variants`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/plan.ts#L44) that is one more plan for each rule, with a phase of its own, `check`. The set `bound` begins with the variables of the head instead of being empty.
2. **One loop for all uses.** Let [`join`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/datalog/src/execute.ts#L24) call a function for each match, with the row and the height, and stop if that function says so. The search needs two more conditions: only rows below a limit, and none of those already taken out.
3. **Heights.** Keep a `Map` from `tupleKey` to a number for each derived relation. `join` writes it when it adds a row.
4. **`retract`.** This new function does the steps of the table. To follow lost rows, run the insert variants with the lost rows as the delta, and then the round variants with the rows that go out.
5. **`#materialize`.** Call `retract` where a group is emptied today. The rows that come back are the first delta of an ordinary insertion, together with the new input rows of the batch.

Three details cost me time. A match can have used two of the lost rows, so they must be back in their tables while they are followed, and leave at the end. A row that goes out and comes back must not be reported. And if the group reads a `min` relation of Section 7, a lost row may be better than the current one. Put it back without comparing, or it drives the right row out.

### What it costs

I removed single edges from random graphs, with twice as many edges as nodes:

| Graph | Paths | Matches, by height | Matches, starting again | Time |
| --- | --- | --- | --- | --- |
| 400 nodes | 100,824 | 3,127 | 205,121 | 36 ms instead of 681 ms |
| 1,000 nodes | 663,258 | 7,442 | 1,332,686 | 0.21 s instead of 6.3 s |

The order of the goals decides here, too. In a check for `path(x,z)` both ends are known. Beginning with the edges that lead to z reads two rows, and beginning with the paths from x reads up to a thousand. With the wrong order the larger graph took 2.7 seconds instead of 0.21. So prefer an input relation when two goals have equally many known columns.

Not every removal is cheap. If the middle edge of a long chain goes, half of all paths go, and following them costs three times as much as computing the rest again (§19.9). Keep the old way as a fallback: count the matches during a repair, and start again when it has made more than the last full computation. I have not tried this limit.

The rows and the reported changes were those of a fresh start in 1,800 batches on graphs with cycles, for three sets of rules.

### The same in Mid

I have not tried this part. Section 7 already marks replaced rows as dead, and a removed row can use the same word. Heights are one more array. The hash table still leads to the dead row, so `insert` must treat a dead row as missing: append a new one and let the slot point to it. Dead rows use up room. When half of a relation is dead, start again as for a full one.

**Key points**

- Rows on a cycle can support each other, so a count of matches does not say whether a row has a reason.
- A row may stay if a match with lower rows only gives it.
- Rows with a longer reason go out and come back, and the outside sees only the difference.

## 9. What Prolog adds: terms, unification, going back

Prolog uses the same kind of rules as Datalog, and changes two things. Its values can have structure, and its goals run in a fixed order. The first makes lists and trees possible. The second makes it a programming language: you can say when something happens.

### Terms

In Datalog a value is a name or a number. This is why the rounds of Section 1 end, and also why no rule can build a list. In Prolog a value is a term:

| Kind | Examples | Meaning |
| --- | --- | --- |
| Atom | `a`, `nil`, `'Tom'` | A name that stands for itself |
| Integer | `7`, `-1` | A number |
| Variable | `X`, `Rest` | A value that is not known yet |
| Structure | `point(X, 7)` | A name with arguments, which are terms again |

A list is a structure with two arguments, its first element and the rest. The atom `[]` is the empty list. `[H|T]` is a list that begins with H and goes on with T, and `[1,2]` is short for `[1|[2|[]]]`.

This program says when one list is two lists put together:

```
append([], L, L).
append([H|T], L, [H|R]) :- append(T, L, R).
```

The empty list in front of L gives L. And a list `[H|T]` in front of L gives `[H|R]`, if T in front of L gives R.

### Unification

Take the goal `append([1,2], [3], X)`. To use the second clause, the goal and the head of the clause must become the same term, and that is done by giving values to variables: H = 1, T = `[2]`, L = `[3]` and X = `[1|R]`.

Look at X. It belongs to the goal, not to the clause, and it receives a list whose end is not known yet, because R has no value. The remaining goal `append([2], [3], R)` will supply it. Destructuring in TypeScript has variables on one side only. Here both sides have them, and values flow in both directions.

Making two terms equal in this way is called unification. It knows four cases:

| The two terms | What happens |
| --- | --- |
| The same atom or the same integer | Nothing has to be done |
| A variable, and anything else | The variable gets the other term as its value |
| Two structures with the same name and the same number of arguments | Their arguments are unified, pair by pair |
| Any other pair | Unification fails |

Every use of a clause has variables of its own. The R of the first step and the R of the second step are two different variables.

### Going back

Now leave the first two arguments open and ask `append(X, Y, [1,2])`: which two lists give `[1,2]`? Both clauses match. Prolog takes the first one and remembers that there is another. When a goal fails later, or when somebody asks for one more answer, the machine goes back. It takes back all values that variables have received since then, and continues with the clause that it has remembered. Such a remembered state is a choice point.

| Step | Clause | Values | Remembered |
| --- | --- | --- | --- |
| 1 | first | X = `[]`, Y = `[1,2]`. **Answer 1** | second clause |
| 2 | second. X and Y have lost their values | X = `[1\|T]`. The next goal is `append(T, Y, [2])` | nothing |
| 3 | first | T = `[]`, Y = `[2]`. **Answer 2**: X = `[1]` | second clause |
| 4 | second. T and Y have lost their values | T = `[2\|U]`. The next goal is `append(U, Y, [])` | nothing |
| 5 | first | U = `[]`, Y = `[]`. **Answer 3**: X = `[1,2]` | second clause |
| 6 | second | `[H\|R]` does not match `[]`. It fails, and nothing is remembered: the end | nothing |

The example in the repository runs this question. `npm run -s example -w apps/prolog` prints the three answers.

To take values back, the machine must know which variables have received one. It keeps a list of them, the trail. §3.7 of the textbook compares this with copying the state.

### Order, and the cut

Goals run from left to right, and clauses are tried from top to bottom. In Datalog the order changes the amount of work. Here it can decide whether an answer comes at all. A program whose first clause is

```
path(X, Z) :- path(X, Y), edge(Y, Z).
```

calls `path` again before it has done anything, and never returns. (Section 16 is about a way out.)

In return, a program can rely on what has already happened. `X is E` computes a number, and expects that the variables in E have their values by then. And `!`, the cut, gives choices up:

```
max(X, Y, X) :- X >= Y, !.
max(_, Y, Y).
```

If `X >= Y` holds, the cut removes every choice point that was made since `max` was called. The second clause will not be tried any more. To do this, the machine needs one thing: the newest choice point at the moment of the call. This is called the barrier, and a cut goes back to it.

The fixed order has one more advantage, and the rest of this guide depends on it. The machine always works at one place. So its memory fits into a few stacks, and going back frees memory by setting a few pointers.

**Key points**

- A term can contain variables, and unification gives values to variables on both sides. So one predicate can compute in several directions.
- To go back, the machine needs the next clause, its state at that time, and the variables to reset.
- The order of clauses and goals is a part of the program.

## 10. The machine in memory: cells, heap, environments, choice points, trail

The Prolog engine keeps everything that must survive a call in four areas of linear memory. Each of them answers one question. This section explains what lies in them, and Section 11 shows the code that uses them. The definitions are in [`cells.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/cells.ts#L12) and [`machine.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/machine.ts#L24).

| Question | Area | Grows | Shrinks |
| --- | --- | --- | --- |
| Which terms are there? | Heap | when a structure or a variable is made | when the machine goes back |
| What comes after this goal, and with which variables? | Environments | when a clause with several calls makes its first one | when it makes its last one |
| What else can be tried? | Choice points | when a call still has clauses left | when the last clause is tried, or at a cut |
| Which variables must be reset? | Trail | when an older variable gets a value | when the machine goes back |

*Diagram: Four areas with a register at each top, and the two kinds of frames (The machine's memory: four areas and two kinds of frames)*

+ Heap
+ terms
+ older cells
+ since the choice
+ HB · H
+ Environments · what comes next · E
+ a clause that waits
  + a clause that waits
+ Choice points · what else can be tried · B
+ a call with clauses left
+ Trail · what must be reset · TR
+ addresses
+ One environment, with three variables · One choice point, for a call with two arguments
+ Y3
+ Y2
+ Y1
+ prev E
+ CP
+ E leads here · B leads here
+ A2
+ A1
+ next clause
+ E
+ CP
+ TR
+ H
+ top of envs

### Cells

Every value is one word of 32 bits, a cell. Addresses are multiples of 4, so their two low bits are always 0. The machine uses these bits to say what the cell is:

| Low bits | The cell is | The other bits |
| --- | --- | --- |
| `00` | a reference | the address of another cell |
| `01` | a structure | the address of its functor cell. The arguments follow behind it |
| `10` | a list | the address of two cells: the first element and the rest |
| `11` | a constant | two more bits say which: `0011` an atom, `0111` an integer, `1011` a functor. The rest is the number |

A functor is a name together with its number of arguments. A variable without a value is a reference to itself. Here is the memory after the query `T = point(X, 7, [a|X])`:

| Address | Word | Meaning |
| --- | --- | --- |
| 65536 | `0x00010009` | T: a structure at 65544 |
| 65540 | `0x00010004` | X: refers to itself, so it has no value |
| 65544 | `0x0000903b` | the functor point with 3 arguments |
| 65548 | `0x00010004` | first argument: a reference to X |
| 65552 | `0x00000077` | second argument: the integer 7 |
| 65556 | `0x0001001a` | third argument: a list at 65560 |
| 65560 | `0x00000083` | the atom a |
| 65564 | `0x00010004` | the rest of the list: a reference to X |

To read a value, follow references until something else comes or a cell that refers to itself. This is [`deref`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/machine.ts#L59). To give a variable a value, write one cell.

### Giving values, and taking them back

When the machine goes back, it sets the top of the heap, H, to where it was when the choice point was made. All cells above that place are gone with one assignment. What remains are older variables that have received a value since. Only these must be reset, so only these need a note on the trail.

The register HB holds the top of the heap at the time of the newest choice point. So the test for a variable at address r is `r < HB`, one comparison. [`assign`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/machine.ts#L67) writes the value, makes this test, and adds the address to the trail if necessary.

### Choice points

A choice point must bring the machine back to the moment of a call. So it holds the arguments of the call, the registers, and the clause to try next. The clause is not stored as an address in the text, but as a table slot (Section 2): the slot of the function that goes on there.

These are the numbers for `append(X, Y, [1,2])`, the question of Section 9. B counts words from the start of its area, and H counts cells:

| About to run | B | Trail | H | Why |
| --- | --- | --- | --- | --- |
| first clause, first call | 0 | 0 | 6 | X, Y and the list `[1,2]` take 6 cells |
| second clause, first call | 9 | 2 | 6 | The choice point has 6 words and 3 arguments. X and Y are on the trail |
| first clause, second call | 0 | 0 | 8 | No clause is left, so the choice point is gone. `[1\|T]` took 2 cells |
| second clause, second call | 9 | 2 | 8 | T and Y are on the trail |

Each further element of the list repeats the last two lines.

### Environments

Consider the clause `nrev([H|T], R) :- nrev(T, S), append(S, [H], R).`, which reverses a list. When its first goal has succeeded, the second one needs S, H and R. In the meantime other clauses have run, and no register has survived. So the clause saves these three variables in an environment, before it makes its first call. Two more words say what comes after the clause itself: CP is the slot of the function to continue with, and prev is the environment that this function needs.

Before its last call, a clause gives its environment up. Nothing in it will be needed again, because the arguments of the call have already been read. This is why a loop that calls itself last runs in constant space.

There is one exception, and the code has a line for it. Take `p :- q, r.` and suppose that q has left a choice point. The last call, r, gives the environment of p up. If r fails, the machine goes back into q, q succeeds again, and then r needs the environment of p once more. So these words must not be overwritten. Each choice point therefore notes how far the area was in use, and a new environment begins above both this place and E. The function [`room`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L236) computes the larger of the two.

### When an area is full

The heap is tested once for each call, at the entry of the predicate. Between two tests a clause may write at most 64 KB ([`MARGIN`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/machine.ts#L37)), and `compile` refuses a clause that could write more. The trail has no test at all. It is the last area, so a store behind its end lies outside the memory and stops the program.

The registers H, HB, TR, E, B and CP are global variables of the Mid program. H is the exception inside a run: it travels from function to function as the first parameter.

**Key points**

- A cell says by its low bits what it is, and a variable without a value refers to itself.
- Going back sets H to an old value and resets the variables on the trail. Younger variables need no note, because they disappear.
- An environment holds what a clause needs after its next call. A choice point holds what is needed to begin a call again with another clause.

## 11. From a clause to functions: the Prolog compiler today

[`compile`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L33) turns clauses into Mid functions that never return to each other. This section follows one clause through it, and then one run through the functions.

### Cut a clause behind each call

The clause is again the one that reverses a list:

```
nrev([], []).
nrev([H|T], R) :- nrev(T, S), append(S, [H], R).
```

An ordinary compiler would make one function of it, and that function would wait on the host’s stack while `nrev(T, S)` runs. This does not work for Prolog. The call may succeed, and later, when something else fails, it may have to succeed once more in another way. By then the waiting function has long returned. So nothing may wait on the host’s stack. The compiler cuts the body behind each call, and each piece becomes a function of its own.

[`analyse`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/clauses.ts#L65) makes these pieces, called chunks, and finds the variables that one chunk leaves for a later one:

|  | Chunk 0 | Chunk 1 |
| --- | --- | --- |
| Goals | the head, then `nrev(T, S)` | `append(S, [H], R)` |
| Becomes a part of | the function `nrev/2` | the function `nrev/2 2.1` |
| Leaves in the environment | H, R and S, in words 1, 2 and 3 |  |
| Reads from the environment |  | H, R and S |

T is not stored, because chunk 1 does not need it.

### Three kinds of functions

| Kind | Example | Parameters | What it does |
| --- | --- | --- | --- |
| Entry of a predicate | `nrev/2` | top of the heap, A1 to An | Tries the clauses in order |
| Continuation | `nrev/2 2.1` | top of the heap | Clause 2, behind its first call |
| Retry | `append/3 or 2 #0` | none | Goes on with clause 2 after going back. All it needs is in the choice point |

Continuations and retries are reached through table slots, because CP and the choice points hold them as numbers. This is the pair from Section 2: store a slot, and continue there later. Every function ends in one of three ways, and each is a tail transfer:

- It calls a predicate directly, as the last thing that it does.
- It succeeds: it continues at the slot in CP.
- It fails: it continues at the slot in the newest choice point.

### One run

These are all functions that `nrev([1,2], R)` enters. E counts words from the start of the environments:

| Function | Arguments | E | CP |
| --- | --- | --- | --- |
| `nrev/2` | `[1,2]`, R | 0 | `$answer` |
| `nrev/2` | `[2]`, S₁ | 5 | `nrev/2 2.1` |
| `nrev/2` | `[]`, S₂ | 10 | `nrev/2 2.1` |
| `nrev/2 2.1` | reads S₂ = `[]` | 10 |  |
| `append/3` | `[]`, `[2]`, S₁ | 5 | `nrev/2 2.1` |
| `nrev/2 2.1` | reads S₁ = `[2]` | 5 |  |
| `append/3` | `[2]`, `[1]`, R | 0 | `$answer` |
| `append/3` | `[]`, `[1]`, rest of R | 0 | `$answer` |

Each environment has 5 words: two of its own and three variables. When a continuation makes its last call, the environment is gone already, as the row below it shows. The final transfer goes to `$answer`, which returns 1 to the host.

### The code of a head

[`match`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L121) compares a part of the head with an argument. For `[H|T]` it generates two branches, because the argument may be a list, or a variable that shall become one:

```
x = deref(A1)
if x is a list:            H = its first cell, T = its second cell        (read mode)
else if x is a variable:   build a list with two new variables H and T,
                           and give it to x                               (write mode)
else:                      fail
```

Both branches go on at the same block. Its parameters are H, T and the new top of the heap (Section 2). [`build`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L91) makes the terms: it counts the cells of a whole term first, and moves the top of the heap once.

### The code of a continuation

Here is `nrev/2 2.1` as `mid.standard` leaves it, shortened and with comments:

```
fn nrev/2 2.1(%0) {              // %0 is the top of the heap
  %1  = global.get 3             // E
  %5  = i32.load %1 - 4          // H
  %8  = i32.load %1 - 8          // R
  %11 = i32.load %1 - 12         // S
  i32.store %0, %5               // the list [H]: its first cell,
  i32.store %0 + 4, 3            // and the atom [] behind it
  global.set 5, i32.load %1 + 4  // CP and E are those of the clause that called this one
  global.set 3, i32.load %1
  tail.call append/3 (%0 + 8, %11, %0 + 2, %8)
}
```

The list `[H]` takes two cells at the top of the heap, and its value is their address plus the tag 2. The code comes from [`continuations`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L280), which loads the variables, and [`body`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L244), which does the rest of a chunk.

### Choosing a clause

A choice point is only needed if a second clause could match. The trace above contains none, although both predicates have two clauses. The reason is the switch in [`entry`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L378). It looks at A1 first. If A1 is a list, only the clauses whose first argument can be a list are left, and here that is one.

For each kind of A1, [`choose`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L316) then emits the remaining clauses in order:

1. If more clauses follow, save a choice point first. Its slot is that of a retry function for the rest.
2. If this is the last one and a choice point exists, give it up.
3. Emit the head, and then the first chunk of the body.

One more case avoids work. A clause such as `tak(X, Y, Z, A) :- X =< Y, !, Z = A.` begins with tests and then cuts. If a test fails, nothing has happened yet that would have to be undone. So [`guards`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L305) finds such clauses, and `choose` runs their tests before it makes a choice point. This is allowed only if the head gives no value to a variable. The clause `max(X, Y, X) :- X >= Y, !.` of Section 9 does not qualify, because its third argument may receive the value of X.

### Goals in line, and the cut

`=`, `is`, the comparisons, `var/1` and similar goals are no calls. [`inline`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L197) emits their code in the middle of a chunk.

The cut is there, too, and it is short: B gets the value of the barrier, and HB the heap top of that choice point. The barrier is the value of B at the entry of the predicate. Behind a call it must come from the environment, so a clause that needs it there keeps it in one more word. In the code it is called `level`.

### Where it stops

| What happens today | Section |
| --- | --- |
| The textbook’s reader must read the program, and RV32 is not among the engines | 12 |
| An error, such as `X is foo + 1`, is refused by the compiler or stops the run | 13 |
| A cut inside `;`, `->` or `\+` is refused. There is no `call/1`, `catch/3` or `findall/3` | 13 |
| Clauses are fixed when the program is compiled | 14 |
| The heap shrinks only when the machine goes back | 15 |
| A goal cannot wait for a value, and `path` with the recursive goal first never ends | 16 |

**Key points**

- Nothing waits on the host’s stack, because a call may have to succeed again after its caller has gone on.
- A clause becomes one function for each piece behind a call. What a piece needs later is in the environment.
- CP says where success goes on, and the newest choice point says where failure goes on. Both are table slots.
- The switch on A1 and the tests in front of a cut avoid most choice points.

## 12. Build: the RV32 engine and a front end

Two pieces are missing at the edges of the compiler: a fourth engine behind it, and a reader in front of it. Neither changes how clauses are compiled, so both are good places to start.

### RV32

When `apps/prolog` was written, the RV32 backend had no tail transfers, and every function here ends in one. #133 added them. Now the compiled programs run on RV32 without any change, and only the engine is missing. An engine is an object with six functions. This one belongs next to the others in [`index.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/index.ts#L22):

```ts
import { compileRv32Mid, EmuRuntime } from '@go-go-golems/ctk-backend/rv32';

engines.rv32 = program => {
  const runtime = new EmuRuntime({ checks: true });
  const { image } = compileRv32Mid(program.module, program.ir.clone());
  const instance = runtime.instantiate(image, () => undefined), { bytes } = instance.mem!.region;
  const call = (name: string, ...xs: number[]) => {
    const [x = 0n] = runtime.call((instance.exports.get(name) as { value: number }).value, xs.map(v => BigInt(v >>> 0)));
    return Number(BigInt.asIntN(32, x));
  };
  return { start: () => call('start'), redo: () => call('redo'), bench: n => call('bench', n), heap: () => call('heap'),
    memory: () => new DataView(bytes.buffer, bytes.byteOffset), close() {} };
};
```

The type check of `apps/prolog` will then complain about two unused names in `packages/backend/src/rv32`, `RETURN_ADDRESS` and `hasCall`, because this app checks more strictly than that package. Remove the two names there.

The emulator is slow, so use small areas in its tests, as [`random.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/test/random.ts) does, and leave `tak` out. In my trial it gave the right answers for the other six programs, for 59 random ones, and for everything that Sections 13 and 15 add.

One measurement would be new. The README says that it makes no difference on x86-64 whether the top of the heap travels as a parameter or lives in a global. The package `packages/rv32` has a cycle model of the ESP32-P4 that can answer this for a machine with a much smaller cache.

### Why Prolog needs a reader of its own

`compile` takes a list of clauses as objects. Today only [`test/reference.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/test/reference.ts) makes such objects, with the textbook’s reader. A program should not need the textbook, so the compiler needs its own.

A grammar for the toolkit’s parser tools does not fit, because Prolog’s grammar is not fixed. This line inside a program declares a new operator, and the lines behind it use the new syntax:

```
:- op(700, xfx, reaches).
X reaches Y :- edge(X, Y).
```

So the operators are a table that changes while the text is read. Each entry has a priority and a type. A high priority binds weakly. In the type, `f` is the operator, `x` stands for an operand of lower priority, and `y` for one of lower or equal priority:

| Operators | Priority | Type | Consequence |
| --- | --- | --- | --- |
| `:-` | 1200 | xfx | The whole clause is one term with the name `:-` |
| `,` | 1000 | xfy | `a, b, c` is `a, (b, c)` |
| `=` `is` `<` | 700 | xfx | `a = b = c` is an error |
| `+` `-` | 500 | yfx | `1 - 2 - 3` is `(1 - 2) - 3` |
| `*` `//` | 400 | yfx | `1 + 2 * 3` is `1 + (2 * 3)` |

The parser needs one idea: read the longest term whose priority is at most `max`.

```
expr(max):
  term, priority = primary(max)          a name, number, variable, list, bracket or prefix operator
  while the next token is an infix operator op
        with op.priority <= max, and priority is allowed on its left:
    take the token
    term = op(term, expr(highest priority allowed on its right))
    priority = op.priority
  return term
```

Compare this with `Reader.expr` in `logic/textbook/lib/05.js`, which is nearly the same text. §5.1 to §5.6 derive the tokenizer, the parser and the writer, with the three meanings of a minus sign.

### The steps

1. **`reader.ts`.** Port `tokenize`, `Operators` and `Reader` from `lib/05.js`, about 130 lines, so that they make the `Term` objects of [`cells.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/cells.ts#L16). Keep the position of each clause for error messages.
2. **`writer.ts`.** Port `Writer`, which prints a term so that it can be read back. `symbols.read` already brings terms out of memory.
3. **From text to clauses.** Split a term `:-` into head and body, and flatten the commas of the body into a list. A variable in the place of a goal becomes `call(X)`. Handle the directives `op/3` and `dynamic/1`, and refuse the others with a message.
4. **Unknown predicates.** Today a call to a predicate without clauses is refused. In Prolog it is an error only when the call is reached. Give such a predicate one clause that throws an existence error (Section 13).
5. **An interface.** `prolog.open(text)` with a method `query(goal)` that returns the answers one by one, and a small command for the terminal.

I have not done this port. In my trials the textbook’s own reader stood in front of the compiler.

A question is compiled together with its program today, as a clause `$query`. This takes 0.05 to 0.3 seconds and is good enough for the start. After Section 13 it can be avoided. A fixed predicate calls its argument with `call/1`, and the host writes the goal onto the heap, the opposite of `symbols.read`.

### Test it

The textbook has a table of 210 small questions with their standard answers, `Prolog.TABLE`, and a function `conform(ask)` that runs an engine through it. `ask` takes a program and a goal, and returns the outcome as one line of text. Write this adapter first. The groups tokens, operators and minus have 51 rows, and they test the reader and the writer.

**Key points**

- An engine is six functions around a compiled program, and tail transfers on RV32 were all that was missing.
- Prolog’s operators are data that a program can change, so the parser is a loop over a table and not a grammar.
- The conformance table turns “is this right?” into a number that grows.

## 13. Build: errors, catch/3, call/N, findall/3

These look like four separate features. They share two needs: a goal must be able to be data, and some terms must survive going back. This section builds six small pieces for that, and writes the rest in Prolog itself.

### A library in Prolog

Most control predicates are short when they are written in Prolog. `once/1`, for example, is this:

```
once(G) :- call(G), !.
```

So the compiler gets a file `library.ts` with clauses, and compiles them in front of every program. A few steps cannot be said in Prolog. Each of them becomes a goal in line whose name begins with `$`, and [`inline`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L197) emits a few lines of Mid for it. Programs cannot use these names, because `compile` already [refuses](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L42) them.

### Piece 1: the barrier as a value

Today the clause `p(X) :- ( q(X), ! ; r(X) ).` is refused. The function [`plain`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/clauses.ts#L44) turns the `;` into a predicate of its own, and a cut in one of its clauses would only end the choices of that predicate. But it should end those of p. So p must pass its barrier on. An address is a multiple of 4, and so it fits into an integer cell without loss:

```
p(X) :- '$barrier'(B), '$or1'(X, B).
'$or1'(X, B) :- q(X), '$cut'(B).
'$or1'(X, _) :- r(X).
```

`$barrier(B)` gives B the barrier of its clause, and `$cut(B)` cuts to a given barrier. There is one exception. A cut in the condition of `->`, or inside `\+`, ends the choices of that condition only. Its barrier is the newest choice point when the condition begins, so a third goal, `$newest(B)`, is needed.

### Piece 2: call/1

`call(G)` receives a term and runs it. If G is a plain goal such as `p(1)`, a table can lead from its functor to a function. If it is `(p(X), X > 1)`, somebody has to take it apart. The library does:

```
call(G) :- '$barrier'(B), '$goal'(G, B).

'$goal'(G, _)        :- var(G), !, throw(error(instantiation_error, _)).
'$goal'(true, _)     :- !.
'$goal'(!, B)        :- !, '$cut'(B).
'$goal'((X, Y), B)   :- !, '$goal'(X, B), '$goal'(Y, B).
'$goal'((X ; Y), B)  :- !, '$or'(X, Y, B).
'$goal'((C -> T), B) :- !, call(C), !, '$goal'(T, B).
'$goal'(\+ G, _)     :- !, '$not'(G).
'$goal'(G, _)        :- '$known'(G), !, '$run'(G).
'$goal'(G, _)        :- '$indicator'(G, I), throw(error(existence_error(procedure, I), _)).
```

The argument B makes cuts right. A cut in `call((p(X), !))` ends all choices since the call began, and no older ones.

`$run(G)` needs two things in memory:

- **A symbol table.** For each functor it holds the slot of its predicate, or 0. The compiler writes it when all clauses are known, as a data segment of the Mid program (`p.datas`). `$known(G)` tests for the 0.
- **One signature for all predicates.** `nrev/2` has three parameters and `p/1` has two, but an indirect call must know the signature. So each predicate gets one more function, for example `nrev/2 *`, whose only parameter is the top of the heap. It takes the goal from a global variable, loads the arguments, and calls `nrev/2`.

`call/2` and its larger relatives add arguments to a goal and continue with `call/1`. A comparison is emitted in line in a clause and has no function, so the library contains clauses such as `X > Y :- X > Y.` The body is the goal in line, and the head makes a predicate of it.

### Piece 3: a copy that survives

Going back frees the heap. The answers of `findall/3` and the term of `throw/1` must outlive this, so they are copied to a new part of memory, the side area. A function `$copy` walks through the term, much as `$unify` walks through two.

The difficulty lies in the variables. In `f(X, Y, X)` the first and the third argument must become the same new variable. When `$copy` meets a variable for the first time, it makes the copy and then gives the old variable the copy as its value, with a note on the trail. The next occurrence leads to the copy by itself. At the end, all these values are taken back.

### Piece 4: catch and throw

`catch(G, C, R)` runs G. If a term is thrown that unifies with C, everything that has happened since is taken back, and R runs. Taking back is what a choice point does, so `catch/3` is a predicate with two clauses:

```
catch(G, C, R) :- '$side'(S), '$catch'(G, C, R, S).

'$catch'(G, _, _, _) :- '$barrier'(Before), '$newest'(Frame),
                        '$goal'(G, Frame), '$leave'(Frame, Before).
'$catch'(_, C, R, S) :- '$ball'(E, S), '$caught'(E, C, R).

'$caught'(E, C, R) :- E = C, !, call(R).
'$caught'(E, _, _) :- '$throw'(E).
```

The first clause runs the goal. The second one is reached only by going back, and there are two reasons for that. Perhaps the goal has no more answers. Then no term is waiting, `$ball` fails, and the search goes on further back. Or something was thrown. Then `$ball` fetches its copy.

So `$throw(E)` does three things: it copies E to the side area, makes the right choice point the newest one, and fails. The ordinary way back does the rest.

Which choice point is the right one? It need not be the newest one of `$catch`. Take `catch(p(X), _, true), X > 1, throw(late)`, where p has several answers. When `throw` runs, the `catch/3` has already been left. Its choice point is still there, because p may be asked for more, but it must not catch this term.

The environments know the difference. A catch that is still running waits for its goal, and so its environment is still in the chain. Start with CP and E, and follow prev outwards, until CP is the slot of `$catch/4 1.1`. This environment holds the variable `Frame`, which is the address of the right choice point.

*Diagram: The environments say which catch is still running (How a thrown term finds its catch)*

+ Environments, innermost first
+ a clause that waits for throw(E)
+ \$catch, first clause (highlighted) · waits for its goal. Frame is an address
+ the clause that called catch/3
+ Choice points, newest first
+ made inside the goal
+ \$catch, second clause (highlighted) · holds the goal, C, R and the old state
+ older choices
+ 3\. B is set to the choice point of \$catch, and the machine fails. Going back restores the state of the call to catch/3.
+ a clause that waits for throw(E) → \$catch, first clause: 1. follow prev outwards
+ \$catch, first clause → the clause that called catch/3
+ \$catch, first clause → \$catch, second clause: 2. Frame
+ made inside the goal → \$catch, second clause
+ \$catch, second clause → older choices

The chain ends when CP is the slot of `$answer`. Then nobody wants the term. B goes to the bottom of its area, `start` returns 2 instead of 1, and the host reads the term from the side area.

`$leave` saves memory. If the goal has left no choice point, the one of `$catch` is not needed either and goes away. Otherwise a loop with a `catch/3` in each step would fill the area.

### Piece 5: errors from arithmetic

The code for `X is Y + 1` handles the normal case, two small integers and a small result. For everything else it jumps to a label `wrong`, where the program stops today.

It would be possible to generate every error at every place, but that is much code for rare cases. There is a shorter way. At `wrong`, nothing has been given a value yet. So build the whole expression as a term, and let one function, `$eval`, look at it from the beginning. It has two possible results:

- It finds a value, because Y was the term `2 * 3` at run time. The goal goes on with that value.
- It finds the first error. Then the library throws the term for it, for example `error(type_error(evaluable, foo/0), _)`.

The normal case keeps its code. The detour is built with [`c.cold`](https://github.com/go-go-golems/compiler-toolkit/blob/9869dac7/packages/mid/src/control.ts), so the backends put it behind everything else. Later the same place can serve larger integers, if `$eval` learns to compute with them.

### Piece 6: findall/3

```
findall(T, G, L) :- '$side'(S), '$findall'(T, G), '$results'(S, L).

'$findall'(T, G) :- call(G), '$push'(T), fail.
'$findall'(_, _).
```

`$side(S)` notes the top of the side area. `$push` copies one answer there, and `fail` asks G for the next one. When there is none, the second clause succeeds, and `$results` builds a list from everything above S and gives the space back. Nested calls work, because each has its own S. If a thrown term leaves a `findall/3` early, its answers remain in the side area. For this reason `catch/3` notes S as well, and `$ball` sets the area back.

One check belongs in front of all this. If L is neither a list nor may still become one, `findall/3` throws a type error.

### What the trial showed

The trial for this section and the next took about 500 new lines: 70 of Prolog, 210 in `compile.ts`, 210 in `machine.ts`. I compared it with the textbook’s machine on more than 4,000 random programs with nested catches, cuts inside control constructs, wrong expressions and changing clauses. The answers were the same, in the same order, and so were the errors. A handful of programs stopped, because they copied a term that contains itself.

Of the conformance table, 83 of 210 rows are right, with the textbook’s reader in front, and 35 of 41 in the group control. Most of the others need built-in predicates that do not exist yet. Three gaps deserve attention first:

- `call(1)` and `call((fail, 1))` must be type errors. Check the whole goal before any part of it runs.
- `functor/3` and `=..` can make functors that the compiler has never seen. Then the symbol table must be able to grow. The hash table of Section 4 is the model: a row is a name and a number of arguments.
- `copy_term/2` is `$copy` with the heap as its target, and `==`, `@<` and `compare/3` are one more function in the style of `$unify`.

**Key points**

- Write in Prolog what can be said in Prolog, and give the compiler a small goal in line for the rest.
- A barrier that is a value can be passed on. This gives cuts inside control constructs, and cuts inside `call/1`.
- A throw is a copy, a search through the environments, and a failure.
- The fast code handles the normal case only. Everything else is looked at again, from the beginning, by one function.

## 14. Build: clauses that change, and an interpreter

A Prolog program may add clauses while it runs, with `assertz/1`, and remove them with `retract/1`. Such clauses cannot be compiled in advance. This section stores them as terms and runs them with the pieces of Section 13. Then it says when a faster way is worth its effort.

### Which clauses does a call see?

Take the fact `n(1)` and the query `n(X), Y is X + 1, assertz(n(Y)), fail`. Every answer adds a clause. If the running call of `n(X)` saw the new clauses, it would never come to an end. The rule in Prolog is therefore: a call sees the clauses that existed when it began.

A copy of the list for each call would be expensive. Two numbers for each clause do the same. A counter grows by one with every change. A clause notes the number at which it was added, `born`, and the one at which it was removed, `died`. A call notes the counter when it begins, and it sees a clause if `born` <= now < `died`:

| Event | Counter | What the running call sees |
| --- | --- | --- |
| `assertz(n(1))` | 2 |  |
| `assertz(n(2))` | 3 |  |
| A call begins and notes 3 | 3 | `n(1)` and `n(2)` |
| `assertz(n(3))`, born at 4 | 4 | The same: 4 is later than 3 |
| `retract(n(2))`, died at 5 | 5 | Still the same: 3 is before 5. A new call sees `n(1)` and `n(3)` |

### The store

Clauses live in one more area, the store. `$copy` writes them there, just as it writes answers into the side area. A clause is a small record: the address of the next one, `born`, `died`, and the term `Head :- Body`. The entry of a predicate in the symbol table leads to its first and its last clause.

Reading them is a loop with a choice point, and it can be written in Prolog. The addresses are integers here, as the barriers were:

```
clause(H, B) :- '$first'(H, Now, R), '$clauses'(R, Now, (H :- B), _).

'$clauses'(0, _, _, _)   :- !, fail.
'$clauses'(R, Now, C, F) :- '$next'(R, Now, N), '$pick'(N, R, Now, C, F).

'$pick'(0, R, _, C, R)   :- !, '$fetch'(R, C).
'$pick'(_, R, _, C, R)   :- '$fetch'(R, C).
'$pick'(N, _, Now, C, F) :- '$clauses'(N, Now, C, F).
```

`$first` gives the counter and the first clause that is visible, `$next` the next visible one, and 0 means none. `$fetch` copies the stored term to the heap and unifies it with C. The loop looks for the next clause before it uses the current one. So the last clause leaves no choice point.

### Running a stored clause

A predicate that may change is declared with `:- dynamic(n/1).` It gets one compiled clause:

```
n(X) :- '$barrier'(B), clause(n(X), Body), '$goal'(Body, B).
```

`$goal` from Section 13 runs the body. The barrier was taken before `clause/2` made its choice point, so a cut in a stored body ends the other clauses of `n/1`, as it should. `retract/1` is the same loop with `$erase` behind it, which sets `died`.

Two things were missing in my trial. The clauses that a program text gives for a dynamic predicate must be put into the store when the program starts. And removed clauses stayed in the list for ever. Every later search walks over them, so a loop that adds and removes a clause becomes slower with each step. A removed clause may leave the list, and its memory may be used again, when no running call has noted a counter below its `died` (§9.11).

### How slow is this?

Reversing a list of 30 elements takes about 3 µs with compiled clauses and about 170 µs with stored ones. The stored version copies a clause for each use, and `$goal` looks at every goal again. One improvement is small and helps most. Keep the kind of the first argument in the record, which is a constant, a functor or a list, and let `$first` and `$next` skip clauses that cannot match. This is the switch of Section 11 again. It saves copies and choice points, and in my trial it brought the time down to 65 µs. For facts and flags that is good enough.

### An interpreter for clauses

If stored clauses still take too much time, translate each one into instructions for a small machine when it is added, and run these with an interpreter. §7.2 to §8.6 develop such an instruction set. It has about 25 instructions: one for each part of a head, one for each argument, and call, last call and return. The state is what this guide has introduced: H, E, B and CP, and the arguments.

This is where #133 comes in. An interpreter spends much of its time on getting from one instruction to the next, and the pull request offers several ways to do that. Its guide, [`computed-goto.md`](https://github.com/go-go-golems/compiler-toolkit/blob/9869dac7/packages/mid/docs/computed-goto.md), measures them on three targets:

| Target | Recommended |
| --- | --- |
| RV32 | Decode once, store the handler’s address in each instruction, and jump there: `goto` or `tail.goto` |
| x86-64 | A switch or a tail call at the end of every handler |
| Wasm | One switch for all. A tail call for each instruction takes four times as long |

That pull request also contains a generator, `packages/meaning`, which makes an interpreter from the meanings of its instructions. A meaning there is a formula over integers. The instructions of a clause read and write memory, so the generator cannot make these handlers as it is. Write them by hand, as in Section 3 of that guide, and call `$deref`, `$unify` and `assign` from them. Keep the choice of dispatch in one place, so that it can differ by target.

I have not tried this part. Do it last, and only if a real program needs it.

**Key points**

- Two numbers for each clause and one for each call give every call a fixed view of a changing predicate.
- Stored clauses need no compiler: `clause/2` finds them, and the library of Section 13 runs them.
- An interpreter for clauses is a speed-up for later. #133 has the building blocks and says which one fits which target.

## 15. Build: garbage collection

Today the heap shrinks only when the machine goes back. A program that keeps succeeding fills it. This one reverses a list again and again:

```
loop(0, _).
loop(N, L) :- N > 0, nrev(L, _), M is N - 1, loop(M, L).
```

With a list of 30 elements and 100,000 steps it stops, although it has 64 MB and never needs more than a few hundred cells. A collector finds the cells that can still be reached and gives the others back. In my trial the same program then ran in 1 MB, in 0.19 seconds.

### What is still needed?

A cell is needed if the program can reach it in the future. The future of a Prolog run has two parts. If the current goal succeeds, the machine goes on with CP and the environments. If it fails, it goes on with the choice points, each of which has arguments and environments of its own. Everything that these lead to is needed, and nothing else is.

An environment contains more than that. In the continuation `nrev/2 2.1` all three variables are read. But a clause with four calls has variables that are only needed for the second one. Behind that call their words are still there, and some words have not been written yet at all. So the collector must know for each continuation which words count. The compiler knows it: a variable counts for chunk k if it occurs before k, and in k or later. It writes a list for each continuation slot into a data segment.

### Save the call as a choice point

The right moment to collect is the entry of a predicate, where the heap is tested anyway. At that moment the machine’s state is small: the arguments, H, E, CP and B. Section 10 has a structure that holds exactly this, the choice point. So the entry can do the following:

```
if h > limit:
    save a choice point for this call, with the slot of `nrev/2 ^`
    continue at $collect
```

`nrev/2 ^` is a small retry function. It loads the arguments, removes the choice point, and enters `nrev/2` again. And `$collect` ends as a failure does: it continues at the slot in the newest choice point.

This is worth a second look, because it makes the rest much simpler. The collector does not have to know where it was called from. The choice points are its only roots, apart from the variables of the query. For each choice point it needs the number of arguments, which the compiler writes into the same table under the retry’s slot.

### Mark

A table with one bit for each word of the heap and of the environments records what has been reached. `$mark` starts from a value and follows it: a reference to its cell, a list to two cells, a structure to its functor and all arguments. Terms still to be visited wait on a stack in an area of its own. The rest of a list needs no entry there, because `$mark` goes on with it in a loop.

For the environments, a function follows CP and prev outwards. Several choice points can lead to the same environment. A bit is needed that says “the environments behind this one are done”, and there is one to spare: prev is an address, so its low bits are 0. The first walk sets the lowest bit and the second walk, which updates the variables, clears it again. The second walk must take exactly the same way.

### Slide, and keep the order

The simplest collectors copy everything that is needed into a fresh area, in the order in which they find it. That would break this machine. The test `r < HB` from Section 10 relies on the fact that older cells have lower addresses, and going back relies on it as well (§10.8). So the marked cells must slide down and keep their order.

The new place of a cell is then easy to say: it is the number of marked cells below it.

| Cell | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Marked | yes |  |  | yes | yes |  | yes |  |
| Marked cells below | 0 | 1 | 1 | 1 | 2 | 3 | 3 | 4 |
| New place | 0 |  |  | 1 | 2 |  | 3 |  |

To compute this fast, store a running count for every 32 cells. Add the bits below the cell inside its word with `i32.popcnt`. That is two loads for each address.

The same number is right for a boundary. Suppose a choice point has noted H = 5. Three marked cells lie below, so its new H is 3. It does not matter that cell 5 itself is gone.

### The steps of $collect

1. Clear the bits.
2. Mark from the variables of the query, and from every choice point: its arguments and its environments.
3. Count the marked cells in front of each word of the table.
4. Shorten the trail, as described below, and correct the trail marks in the choice points.
5. Update the arguments, the environments and the H of every choice point.
6. Slide the cells down, and update each one on the way. The target is never above the source, so one pass from bottom to top is enough.
7. Set HB and the limit for the next time, for example twice what is left, and continue at the newest choice point.

Step 4 needs the old values of H, so it must come before step 5.

### The trail must shrink, too

I had overlooked this at first. A cut removes choice points and leaves their trail entries behind. So a program that cuts in every step fills the trail, although it never goes back. After 1,000 rounds of the loop above, with stored clauses instead of compiled ones, the trail had half a million entries.

An entry is needed if two things are true. Its cell is marked. And the cell is older than the choice point in front of the entry, because otherwise the cell disappears when the machine goes back. So go through the choice points from the newest to the oldest, and look at the entries that lie behind each one. Keep an entry only if its cell is marked and lies below the H of that choice point. With this rule four entries were left.

### Two rules for everybody else

**No cell may wait in a global variable while a predicate is entered.** My first version kept the culprit of an arithmetic error in a global and then called the library, which could collect. Now it is an argument.

**Whatever is not a cell must not be in the lists.** The barrier in the word `level` is an address of another area. The barriers of Section 13 are integers and take care of themselves.

### Test it under stress

A collector that forgets one variable gives wrong answers once in a million calls. So make it run at every call: an option sets the limit to 0, and also overwrites everything that has been given up. Then the first mistake shows in the smallest program. The trial passed this with the seven programs of the benchmark (`tak` alone makes 63,610 collections), with 1,472 random programs of the kind that exists today, and with 596 that throw, catch and change clauses. It also passed on the RV32 emulator.

Without a collection, the test against a global limit made no difference that I could measure. The loop above collects 5,865 times, and each collection takes a few microseconds.

### What the trial does not do

- The stack for marking has a fixed size. A term that is nested deeply in another argument than the last one can fill it, and the program stops.
- `findall/3` and `clause/2` may copy more to the heap than one test leaves free. Let the library ask for the room first, through a predicate whose entry test adds the number of cells.
- If too little is left after a collection, the program stops. It should throw a resource error.
- A choice point can lead to a value that will be undone before the choice point is used. Such values are kept. §10.7 shows how to reset them early.

**Key points**

- What is needed follows from the two ways a run can go on: CP with the environments, and the choice points.
- A call that saves itself as a choice point first leaves the collector with one kind of root.
- Cells must keep their order, so they slide. The new address is the number of marked cells below.
- Collecting at every call turns rare mistakes into immediate ones.

## 16. Build: goals that wait, and tables of answers

Prologs of today can depart from the strict order of goals in two ways. A goal can wait until a variable has a value, and a goal can wait until there are more answers. I have not tried either in this compiler. Both run in the textbook, in `lib/11.js` and `lib/16.js`, and the designs below use pieces that Sections 13 and 15 have built.

### A goal that waits for a value

`X > 3` is an error if X has no value yet. With `freeze(X, X > 3)` the test waits, and runs as soon as X gets a value. Constraints such as “these two terms must stay different” are built on this.

**The variable.** It must carry its goals. Section 10 left one kind of constant free, the low bits `1111`. A variable at address p that carries goals is the word `p << 2 | 15`, and the cell behind it holds the goals. `deref` returns this word, and it still contains the address. So `deref` needs no change, but every place that asks “is this a variable?” does: `match`, `$unify`, `is`, the type tests, the switch on A1, `$copy` and the collector.

**The trail.** Going back turns a cell into a reference to itself. That is wrong for this new kind, so its entries carry a mark in their low bits. And when a second goal is added to a variable, a cell changes that was no variable at all. For such a change the trail must hold the old content as well as the address (§11.3). The collector has to know both kinds of entries, and an old content is one more root.

**The right moment.** Suppose that X receives a value. When should its goals run? Not at once, because the head of a clause may be only half unified. And not at the next call either:

```
step(N, X) :- X is N + 1, !, note(N, X).
step(N, N).
```

If the goal on X says that 5 is not allowed, `step(4, X)` must reach the second clause. After the cut it is too late. So the goals run directly behind the head, and directly behind a goal in line that gives a value, such as `is`.

**The detour.** At these two places the compiler emits one test: has a variable with goals received a value? In the normal case the answer is no, and the clause goes on. Otherwise a cold block does what Section 13 does for arithmetic. It builds the rest of the clause’s body as a term, and hands it to the library:

```
'$wake'(Rest, B) :- '$woken'(Goals), call(Goals), '$goal'(Rest, B).
```

`$goal` runs the rest with the barrier of the clause, so its cuts are right. No second version of the clause has to be compiled. A program that never uses `freeze/2` needs no test at all, and an option can leave it out.

### A goal that waits for answers

The clause `path(X,Z) :- path(X,Y), edge(Y,Z).` calls itself forever. Datalog has no such problem, because it keeps the rows that it has found. Tables bring this to Prolog. The first call of `path(a, Z)` makes a table. If the same goal is called again while the first one is running, its clauses are not tried again. It takes its answers from the table, and when there are no more for the moment, it waits.

What does it mean that a goal waits? What remains to be done behind it must be stored, so that it can be carried out for each new answer. We know where this information is: in CP and in the chain of environments. Two predicates make it available:

- `reset(G, Ball, Rest)` runs G and marks a place in the chain. If G succeeds in the ordinary way, Rest is 0.
- `shift(T)` walks outwards, just as `$throw` does, to the next mark. On its way it copies every environment into a term. Then it goes on behind the `reset/3`, with this term as Rest.

The copy of an environment is its CP slot and the variables that count for this slot. Which ones do count? The table that Section 15 made for the collector says so. `call(Rest)` builds the environments again, the outermost first, and continues at the innermost slot. As with a throw, the ordinary code does everything else.

Tabling itself is then a library of about thirty lines (§16.4). Its central clause runs a goal, and either adds an answer or stores a goal that waits:

```
run(Goal, Row, Table) :-
    reset(Goal, wait(Source, Answer), Rest),
    ( Rest == 0 -> table_add(Table, Row)
    ; table_wait(Source, waiting(Answer, Rest, Row, Table)) ),
    fail.
run(_, _, _).
```

### The steps for tables

1. `reset/3` and `shift/1`, with the six programs of Interactive 16.3 as tests. `price` and `bill` in §16.3 is the smallest one.
2. Tables in the store of Section 14: find a table by its goal, add a row if it is new, note a waiting goal. Two goals share a table if they differ only in the names of their variables.
3. The library from §16.4, first with one table at a time.
4. The directive `:- table path/2.` It gives the clauses a second name, and the old name one clause that asks for the table.
5. Several tables that depend on each other. They can only be finished together, like the groups of Section 3 (§16.5).

For the tests, this repository has a perfect partner. `path` with tables must give the same rows as `path` in the Datalog engine, for every order of the goals and on every graph.

**Key points**

- A variable that carries goals is a new kind of cell, and all code that asks for variables must know it.
- Woken goals run behind the head or behind a goal in line, before the next cut. The rest of the body can be run by the library.
- What a goal still has to do is in the environments. So a waiting goal is a copy of them, and the collector’s table says what to copy.

## 17. How to know that it is right: the reference, random programs, the gate

A logic engine can be wrong in one program out of ten thousand and look perfect in every example. This section says where the right answers come from, how to compare many programs with them, and what to do when one differs. It matters even more if a coding agent writes the code, because then the comparison is what you can trust.

### Where the right answer comes from

Every part of the two engines can be compared with something that was written independently, or that works in a simpler way:

| Tested | Compared with |
| --- | --- |
| Datalog in Mid | The database, with the same plan |
| A database after a batch | A new database with the final facts. The reported changes must be the difference between two new databases |
| Negation and best values | `Strata` in `logic/textbook/lib/15.js`. For distances, a shortest-path loop of ten lines in the test |
| A question | The program without the question, and only the rows that fit |
| Prolog: answers, cuts, errors | The textbook’s machine, all answers in order ([`reference.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/test/reference.ts)). For doubtful cases ask SWI-Prolog, too |
| Prolog: syntax and built-ins | `Prolog.TABLE` in `lib/05.js`, 210 questions with standard answers |
| Collector | The same program without a collection |
| Tables | `path` in the Datalog engine |

### Random programs

Both apps have a generator in `test/random.ts`. When you add a feature, add it to the generator first, so that it appears together with all the others. Five rules have proved themselves:

1. **Every program must end.** The Prolog generator makes predicates in layers, and a predicate calls only those of lower layers.
2. **The seed decides everything.** Print the seed and the program when a comparison fails.
3. **Count what was really compared.** Some programs must be skipped, for example if a term contains itself. A small mistake in this check made my first version skip 27% of the programs without a word. The test now fails if fewer than 90% are compared.
4. **Use a good source of numbers.** The well-known formula `(seed * 1103515245 + 12345) & 0x7fffffff` loses digits in JavaScript and repeats after 10,466 numbers. `numbers(seed)` in both generators does not have this problem.
5. **Vary the options as well.** Every engine, with and without the optimizer, with and without the switch on A1. Under each option the answers are the same.

`npm test -w apps/prolog` compares a few hundred programs. For more, `npm run -s fuzz -w apps/prolog -- wasm 7 2000` takes an engine, a seed and a number.

What random programs do not find are the large cases. So keep separate tests for a loop of a million calls, for an area that is full, for a list of a thousand elements in a head, and for a program that never ends after the last answer that was asked for.

### When a comparison fails

Make the program smaller before you read any code. This function drops one part after the other and keeps every smaller program that still fails:

```ts
export function smaller<T>(parts: readonly T[], fails: (parts: readonly T[]) => boolean): readonly T[] {
  for (let i = 0; i < parts.length;) {
    const rest = parts.filter((_, k) => k !== i);
    if (fails(rest)) parts = rest; else i++;
  }
  return parts;
}
```

Call it with the clauses, and then with the goals of each clause that is left. Usually two or three clauses remain. Then see under which conditions the small program fails:

| It fails | Look at |
| --- | --- |
| on every engine, with and without the optimizer | the front end: `plan.ts`, `mid.ts`, `compile.ts` |
| only after the optimizer | switch off the passes one by one. Either a pass is wrong, or the front end has promised something false |
| on one engine only | that backend |
| only without the switch on A1, or only without early tests | `fits` or `guards` |
| only when every call collects | the lists of live variables, or a cell that is kept where the collector does not look |

For Prolog, a trace of the calls says most. It is worth building before anything else. In [`define`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/apps/prolog/src/compile.ts#L73), every function can note itself and the registers in a free part of memory, if an option asks for it:

```ts
if (options.trace) {
  const at = c.get(G.log);                       // one more global, set by `start`
  [c.i(func), c.get(G.e), c.get(G.cp), c.get(G.b), c.get(G.tr)].forEach((x, k) => c.store(at, x, 4 * k));
  c.set(G.log, c.add(at, 20));
}
```

The host reads the numbers and prints the names. The tables in Sections 10 and 11 come from such a trace.

### Speed

A change that makes the normal case slower should be a decision and not an accident. `npm run -s speed -w apps/prolog` measures seven programs, and the same command for `apps/datalog` compares the database with Wasm. Times here vary by about a fifth from run to run. So run the old and the new version alternately in one process, compare the middle values, and do not believe a difference of a few percent.

### Before you merge

[`AGENTS.md`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/AGENTS.md) describes how this repository checks a change. In short: ask for `npm run gate -- test --base <commit>` while you work, and for a `checkpoint` when a part is done. With `--here` the same runs on your own machine. The gate expects a certain number of tests from each app. When you add one, raise the number in [`.gate.d/10-suites-packages.ts`](https://github.com/go-go-golems/compiler-toolkit/blob/996918b9/.gate.d/10-suites-packages.ts#L52). The RV32 emulator runs only on request, so do not make it a part of the ordinary tests.

**Key points**

- Every feature here has an independent source of right answers. Set up the comparison before you write the feature.
- A random test needs a seed, programs that end, and a count of what was compared.
- Make a failing program small first. Then the conditions under which it fails say where to look.

## 18. Work packages for you and your coding agent: order, briefs, done when

The Build sections explain what to do and why. This section cuts the work into packages that can be done, tested and merged one at a time. Each has a brief that you can paste into your coding agent.

*Diagram: Seventeen packages, and what each one needs first (The order of the work)*

+ Datalog
  + D1 Delta first · Section 6, small (blue)
  + D2 Updates in Mid · Section 6, medium
  + D6 Removal in Mid · Section 8, large (dashed)
  + D5 Removal · Section 8, medium
  + D3 Negation · Section 7, medium
  + D7 count and sum · Section 7, medium (dashed)
  + D4 Best values · Section 7, medium
+ Prolog
  + P2 Reader, writer · Section 12, medium (dashed)
  + P5 Built-ins · Section 13, large (dashed)
  + P3 Library, call/N · Section 13, medium
  + P4 catch, findall · Section 13, large
  + P6 Clause store · Section 14, medium
  + P10 Interpreter · Section 14, large (dashed)
  + P8 Waiting goals · Section 16, large (dashed)
  + P7 Collector · Section 15, large
  + P9 Tables · Section 16, large (dashed)
  + P1 RV32 engine · Section 12, small (blue)
+ Blue: a good first task. Dashed: not tried yet. An arrow leads from a package to one that needs it.
+ D1 Delta first → D2 Updates in Mid
+ D2 Updates in Mid → D6 Removal in Mid
+ D5 Removal → D6 Removal in Mid
+ D3 Negation → D7 count and sum
+ P2 Reader, writer → P5 Built-ins
+ P3 Library, call/N → P5 Built-ins
+ P3 Library, call/N → P4 catch, findall
+ P4 catch, findall → P6 Clause store
+ P6 Clause store → P10 Interpreter
+ P4 catch, findall → P8 Waiting goals
+ P4 catch, findall → P9 Tables
+ P7 Collector → P9 Tables

The two halves touch different files, so two people or two agents can work at the same time. Within Prolog, P3 and P7 both change `compile.ts`. Do them one after the other, in either order. After P7, run its stress test for every later package as well.

### Rules for every brief

Paste this in front of a brief:

```
Repository: compiler-toolkit. Read AGENTS.md, and then the sections of the guide "Logic engines on Mid"
that the brief names.
- Set up the comparison with the reference first and see it fail. Then write the feature.
- Add the feature to the random generator of the app, so that it occurs together with the others.
- When a comparison fails, make the program smaller before you read code. Keep the small program as a test.
- Programs that do not use the feature keep their answers and their speed. Measure both versions alternately.
- Follow the style of the code around you. Add no dependency. Never weaken a test.
- Keep a diary in a ticket under ttmp/. Raise the expected number of tests in .gate.d/10-suites-packages.ts.
- If a step is wrong or impossible, stop and say so. Do not push or merge unless you are asked to.
```

### Datalog

```
D1. Begin insert variants with the delta
Goal    After an insertion, a rule starts with the new rows and not with the whole relation.
Read    Sections 3 and 6. apps/datalog/src/plan.ts: Strategy, strategies, variants.
Do      In insert variants, take the goal with view 'delta' first. Measure whether this also helps round
        variants. If two goals have equally many known columns, prefer the input relation.
Test    The existing tests. Rows and changes must not depend on the strategy.
Done    One new edge in a graph with 400 nodes and 800 edges visits a few hundred rows, not 100,000
        (db.report.components, field visited).
```

```
D2. Updates in the Mid version
Goal    An open program in Mid takes batches of new facts, and each batch costs what it adds.
Read    Sections 4 and 6. apps/datalog/src/mid.ts: lower, evaluate. test/mid.test.ts.
Do      1. Keep the insert variants. 2. Add a fourth mark, start, to each relation. 3. Export begin and update.
        4. Return number from lower. 5. Write open(lowered) with insert(facts), rows(name), added(name).
        6. When a relation is full, lower again with twice the rows and insert the input rows again.
Test    After each of 1,000 random batches: the rows and the additions of a new database, on the interpreter
        and as Wasm, with and without mid.standard. One test that makes a relation grow three times.
Done    30 single insertions into the graph with 1,000 nodes and 2,000 edges take less than 10 ms together.
Not now Removing rows.
```

```
D3. Negation
Goal    not p(X) works in the database, in Mid and with questions.
Read    Section 7, first half. logic/textbook/lib/15.js for the reference.
Do      The table of Section 7, file by file: parser, resolve, components, plan, execute, incremental, mid, demand.
Test    1,000 random programs with several negated goals each: the database = Strata.evaluate, Mid = the database,
        a question = the matching rows, and after updates the rows and changes of a new database.
        Error messages for a relation that negates itself, and for a variable that occurs only under not.
Done    All of this passes, and programs without not make exactly the same number of matches as before.
```

```
D4. Best values: min and max as the last column of a head
Goal    dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W). keeps the shortest distance of each node.
Read    Section 7, second half. apps/datalog/src/relation.ts, execute.ts, incremental.ts, mid.ts.
Do      The five steps of Section 7. Refuse a rule that uses a value of its own group for anything but min or max.
        A question keeps such a relation whole.
Test    Random weighted graphs against a shortest-path loop in the test, through updates that add and remove
        edges. Rows and changes as from a new database. The refusals.
Done    All distances in a graph with 400 nodes and 4,000 edges take less than a second as Wasm.
Not now count and sum. Removal inside a merging group may start again.
```

```
D5. Removal by height in the database
Goal    A removed row costs about what it changes.
Read    Section 8. apps/datalog/src/incremental.ts: #materialize. logic/textbook/lib/19.js: deleteByHeight.
Do      The five steps of Section 8, and the three details below them. Then the fallback: count matches during a
        repair, and start again if there are more than in the last full computation.
Test    Random batches of additions and removals on graphs with cycles, for path with one and with two recursive
        goals and for two relations that call each other. Rows, changes and the number of rows as from a new
        database. The middle edge of a long chain must not take longer than starting again by more than half.
Done    One edge less in the graph with 1,000 nodes and 2,000 edges is at least ten times faster than before.
```

```
D6. Removal in the Mid version
Goal    The program of D2 also takes rows away.
Read    Section 8, "The same in Mid". Needs D2 and D5. The word for dead rows is the one of D4.
Do      A height for each derived row. A function for each check plan. Dead rows are skipped by loops and treated as
        missing by insert. Start again when half of a relation is dead.
Test    As D5, with Mid against the database.
Done    One edge less costs less than a tenth of evaluate in the graph of D5.
Note    Nobody has tried this. Write a one-page design in the ticket first and have it read.
```

```
D7. count and sum
Goal    degree(X, count(Y)) :- edge(X, Y). and total(X, sum(W)) :- edge(X, Y, W).
Read    Section 7, last paragraph. Textbook 15.6 to 15.11. Needs D3 for the order of the groups.
Do      Such a rule gets a group of its own and reads finished relations only. Compute a key again if one of its
        rows has changed.
Test    Against a loop over all rows in the test, through updates.
Done    One new edge changes one key and does not touch the others.
Note    Nobody has tried this. Decide first whether two equal values count once or twice, and write it down.
```

### Prolog

```
P1. RV32 engine
Goal    engines.rv32 runs every compiled program on the emulator.
Read    Section 12. apps/prolog/src/index.ts. The ticket CTK-LOGIC-001, scripts/01-rv32-emulator.ts.
Do      Add the engine of Section 12. Add it to bench/targets.mjs. Measure heapTop 'argument' against 'global' with
        the cycle model of packages/rv32.
Test    The six programs without tak, and 100 random ones, as a command of its own. AGENTS.md says that the
        emulator runs only on request.
Done    The same answers as Wasm, and a table of cycles in the README.
```

```
P2. Reader, writer, programs as text
Goal    prolog.open(text).query(goal) without the textbook.
Read    Section 12. logic/textbook/lib/05.js: tokenize, Operators, Reader, Writer. apps/prolog/src/cells.ts: Term.
Do      The five steps of Section 12. Port the code to TypeScript and keep the names.
Test    The groups tokens, operators and minus of Prolog.TABLE through conform(ask). Random terms, written and read
        again. The answers of test/programs.test.ts with the new reader.
Done    51 of 51 rows of these groups, or a list of the rows that need something else, with the reason.
```

```
P3. A library in Prolog, cuts inside control constructs, call/N
Goal    p :- ( q, ! ; r ). compiles, and call/1 to call/8 run any goal.
Read    Section 13, pieces 1 and 2. apps/prolog/src/clauses.ts: plain. compile.ts: inline, body.
Do      1. library.ts, compiled in front of every program. 2. $barrier, $newest and $cut. 3. A symbol table in a data
        segment. 4. A function p/n * for each predicate, and $run. 5. $goal and its helpers in Prolog. 6. The whole
        goal is checked before it runs: call((fail, 1)) is a type error.
Test    Random programs with cuts in every position of ; -> \+ and call, against the textbook's machine.
        The group control of Prolog.TABLE as far as it needs no other built-in.
Done    The comparison passes on Wasm, the interpreter and x86-64, and the seven programs are not slower.
```

```
P4. throw, catch/3, arithmetic errors, findall/3
Goal    Errors are terms that a program can catch, and findall/3 collects answers.
Read    Section 13, pieces 3 to 6. Needs P3.
Do      1. The side area, and $copy with a limit. 2. $throw, $ball, $leave and catch/3. 3. $eval and the detour in
        inline. 4. $push and $results. 5. A term that contains itself must not fill the memory without a message.
Test    Random programs with throw, nested catch/3, findall/3 inside findall/3, a throw out of a findall/3, and
        wrong expressions. Answers and errors in order, against the textbook's machine.
Done    2,000 programs agree. A loop of a million steps with a catch/3 in each step runs in constant memory.
```

```
P5. Built-in predicates
Goal    functor/3, arg/3, =../2, copy_term/2, ==, @<, compare/3, sort/2, atom_codes/2 and write/1 with their relatives.
Read    Section 13, "What the trial showed". Textbook 5.8 and 5.9. Needs P2 and P3.
Do      In this order: comparison, taking terms apart, a symbol table that can grow, text, output. Write in the library
        what can be written there. Output goes to a buffer that the host reads.
Test    Prolog.TABLE, all groups. Each new predicate also enters the random generator.
Done    180 of 210 rows, and a list of the others with the reason (floats, modules, large integers).
```

```
P6. Clauses that change
Goal    dynamic/1, assertz/1, asserta/1, retract/1, clause/2.
Read    Section 14 up to "An interpreter for clauses". Needs P4.
Do      1. The store, born, died and the counter. 2. $first, $next, $fetch, $erase. 3. The clause for a dynamic
        predicate. 4. The program's own clauses of such a predicate go into the store at the start. 5. The kind of the
        first argument in each record. 6. Removed clauses leave the list, and their memory is used again.
Test    Random programs that add and remove clauses while they run, against the textbook's machine. A loop that adds
        and removes a clause a million times, with the same time for each step.
Done    Both pass, and step 5 halves the time for reversing 30 elements with stored clauses.
```

```
P7. Garbage collection
Goal    A program that needs little memory at a time can run forever.
Read    Section 15, all of it. Textbook, Chapter 10.
Do      1. The table with arities and live variables, from analyse. 2. p/n ^ and the slow path in entry. 3. Mark.
        4. Count and forward. 5. Shorten the trail. 6. Update choice points and environments. 7. Slide. 8. The limit.
Test    An option that collects at every call and overwrites what is given up. All tests of the app with it.
        A long loop in 1 MB. A long loop with a cut in each step, and a look at the length of the trail.
Done    All of this passes, and without a collection the seven programs are not slower than before.
Note    Build a trace of the calls first (Section 17). Test marking alone before you write steps 5 to 7: nothing moves
        yet, and the marked cells can be compared with a simple walk on the host's side.
```

```
P8. Goals that wait for a value
Goal    freeze/2, dif/2 and when/2.
Read    Section 16, first half. Textbook, Chapter 11, and lib/11.js. Needs P4. With P7, the collector must know the new
        cell and the new trail entries.
Do      1. The new kind of cell in every place that asks for variables. 2. The two new kinds of trail entries. 3. The test
        and the cold block behind heads and goals in line. 4. The library.
Test    Random programs with freeze/2 before unifications and cuts, against the machine of lib/11.js.
Done    The comparison passes, and a program without freeze/2 has the same code as before.
Note    Nobody has tried this here. Begin with step/2 from Section 16 as a test.
```

```
P9. Tables
Goal    :- table path/2. makes path end, in every order of its goals.
Read    Section 16, second half. Textbook, Chapter 16, and lib/16.js. Needs P4 and the table of P7.
Do      The five steps of Section 16.
Test    reset/3 and shift/1 with the programs of Interactive 16.3. path on random graphs, in four forms, against the
        Datalog engine. Two tabled predicates that call each other.
Done    All of this passes, also with a collection at every call.
Note    Nobody has tried this here.
```

```
P10. An interpreter for stored clauses
Goal    Stored clauses run at least five times faster than after P6.
Read    Section 14, last part. packages/mid/docs/computed-goto.md. Textbook, Chapters 7 and 8. Needs P6.
Do      Measure first where the time goes. Then: an instruction set, a translator from a stored clause, handlers
        written by hand, and one place that chooses the dispatch for each target.
Test    All tests of P6 with the interpreter switched on and off.
Done    The factor is reached on Wasm and on x86-64, and the RV32 emulator gives the same answers.
Note    Only if a real program needs it.
```

### What this plan leaves out

Floats and integers of more than 28 bits need a cell that leads to a number on the heap, and changes in arithmetic, unification and the collector. Modules, files and streams, and finite-domain constraints are further projects. The textbook treats them in §5.10, §6.4 and Chapter 11.

## Where everything is, and the words used

### The two apps

| `apps/datalog/src` | What is in it |
| --- | --- |
| `parser.ts` | Text to clauses, with positions |
| `resolve.ts` | Variables become slots, names become relations |
| `components.ts` | Groups and their order |
| `plan.ts` | Variants, views, the order of the goals |
| `relation.ts` | Rows and indexes of the database |
| `execute.ts` | Running one variant, and the rounds of a group |
| `incremental.ts` | The open database: batches, changes, reports |
| `demand.ts` | Questions |
| `mid.ts` | The compiled version |

| `apps/prolog/src` | What is in it |
| --- | --- |
| `cells.ts` | Tags, symbols, terms read from memory |
| `clauses.ts` | Chunks, variables that outlive a call, control constructs |
| `machine.ts` | Areas, registers, `Emit`, and the functions `$deref`, `$unify`, `$undo` |
| `compile.ts` | Heads, bodies, the choice of clauses, entries and exports |
| `index.ts` | Engines, the optimizer, `answers` |

### What they stand on

| Folder | What you will need from it |
| --- | --- |
| `packages/mid` | The language, `MidControl`, the optimizer. The README is the manual. `docs/computed-goto.md` is for Section 14 |
| `packages/toolkit` | Graphs of stages: `docs/guide.md` |
| `packages/backend` | Wasm, RV32, x86-64 and AArch64 |
| `packages/run` | The interpreter, and running Wasm or native code |
| `packages/rv32` | The emulator and the cycle model |
| `packages/meaning` | Operations with a meaning, and the generator for interpreters |
| `ttmp/2026/12/23/CTK-LOGIC-001-…` | The design document, diary and measurements of #137 |

### The textbook

`npm run build -w logic/textbook` makes `logic/textbook/dist/index.html`, which you can open in a browser. Each engine has a file of notes beside it, for example `lib/10.md` beside `lib/10.js`. It names the data, the invariants, and what was left out on purpose.

| Topic | Chapter | Code |
| --- | --- | --- |
| Terms, search, cut, errors | 2 to 4 | `lib/logic.js`, `lib/04.js` |
| Reader, writer, conformance table | 5 | `lib/05.js` |
| Cells, compiled clauses | 6 to 8 | `lib/06.js` to `lib/08.js` |
| Choosing clauses, changing programs | 9 | `lib/09.js` |
| Garbage collection | 10 | `lib/10.js` |
| Goals that wait, constraints | 11 | `lib/11.js` |
| Datalog, joins, storage | 12 to 14 | `lib/12.js` to `lib/14.js` |
| Negation, best values | 15 | `lib/15.js` |
| Tables | 16 | `lib/16.js` |
| Questions | 17 | `lib/17.js` |
| Interpreters and compilers | 18 | `lib/18.js` |
| Updates | 19 | `lib/19.js` |

### Words

| Word | Meaning | Section |
| --- | --- | --- |
| area | A part of linear memory with one purpose, such as the heap | 10 |
| barrier | The newest choice point when a predicate was called. A cut goes back to it | 9, 13 |
| cell | One word of 32 bits that holds a value and says by its low bits what it is | 10 |
| choice point | A remembered state, with the clause to try next | 9, 10 |
| chunk | A piece of a clause that ends with a call | 11 |
| continuation | The function for the rest of a clause behind a call. CP holds its slot | 11 |
| delta | The rows that the last round, or the last batch, has added | 1, 6 |
| environment | The variables that a clause needs after its next call, with CP and prev | 10 |
| functor | A name together with its number of arguments | 10 |
| goal | A condition in the body of a rule or clause | 1 |
| goal in line | A goal whose code is emitted inside a clause instead of a call | 11 |
| group | Relations that need each other and are computed together | 3 |
| head | What stands in front of `:-` | 1 |
| heap | The area for terms | 10 |
| height | One more than the highest row of the same group in the match that gave a row | 8 |
| mark | A row number in a global variable: lo, hi, n, start | 4, 6 |
| match | One way to satisfy all goals of a rule at once | 1 |
| retry | The function that goes on with the next clause after going back | 11 |
| round | One application of the rules to the last delta | 1 |
| side area, store | Areas for copies of terms that must survive going back | 13, 14 |
| slot | The number of a function in the table, or the number of a variable in a Datalog rule | 2, 3 |
| tail transfer | A call that does not come back to its caller | 2 |
| term | An atom, integer, variable or structure | 9 |
| trail | The addresses of older variables that have received a value | 9, 10 |
| trap | A stop of the program, for example by an access outside the memory | 2 |
| unification | Making two terms equal by giving values to variables | 9 |
| variant | One version of a rule, with one goal that reads the new rows | 3 |
| view | Which rows a goal may read: old, delta or current | 3 |
