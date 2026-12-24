# Meanings: the implementation guide

This guide explains how `@go-go-golems/ctk-meaning` works inside, for whoever changes or extends it. Read sections 1
to 3 of [the user guide](guide.md) first. Sections 1 to 3 here follow one rule from its pattern to its verdict.
Sections 4 to 6 explain the parts that do the work, and sections 7 to 9 are about changing them.

The examples run like those of the user guide. They import some files of `src/` directly, because they show what the
package does not export.

## Contents

1. [How the pieces fit](#1-how-the-pieces-fit)
2. [One function, four interpretations](#2-one-function-four-interpretations)
3. [How a rule is checked](#3-how-a-rule-is-checked)
4. [Formulas and the solver](#4-formulas-and-the-solver)
5. [Whole functions](#5-whole-functions)
6. [Ranges](#6-ranges)
7. [Extending it](#7-extending-it)
8. [Tests, and what the checks found](#8-tests-and-what-the-checks-found)
9. [Decisions and open ends](#9-decisions-and-open-ends)

## 1. How the pieces fit

A **meaning** is a function `(m, args, attrs) => value` on an op's spec. It never looks at its values. It passes them
to the functions of `m`, and `m` decides what they are. Whoever supplies an `m` therefore decides what running the
meaning produces. The package supplies four, and calls each an **interpretation**.

```mermaid
flowchart LR
    S["means(spec, f)<br/>on an op"] --> N["numbers<br/>words.ts"]
    S --> B["Mid builder<br/>lower.ts"]
    S --> R["ranges<br/>ranges.ts"]
    S --> T["formulas<br/>symbolic.ts"]
    N --> E["eval, checkOps"]
    B --> L["toMid"]
    R --> A["the ranges analysis"]
    T --> C["compare.ts"]
    A --> C
    C --> K["checkRules<br/>checkLowering<br/>checkPass"]
```

| File | What is in it |
| --- | --- |
| `words.ts` | the vocabulary `m`, what an interpretation supplies, and meanings on numbers |
| `means.ts` | `means(spec, f)`, and finding an op's meaning again |
| `mid.ts` | the meanings of Mid's own ops, and what Mid's facts (`nsw`, `nuw`, `exact`) promise |
| `flow.ts` | where control goes and what it carries, for phis and for block parameters; the types of a function's values |
| `lower.ts` | meanings on a Mid builder, and `toMid` |
| `range.ts` | ranges of integers, and what each instruction does to them |
| `ranges.ts` | meanings on ranges, and the analysis of a whole function |
| `term.ts` | formulas, with the algebra that always holds |
| `solve.ts` | whether an input makes a condition hold |
| `symbolic.ts` | meanings on formulas, and running a whole function on them |
| `compare.ts` | whether two functions do the same for every input |
| `fill.ts` | the small programs that a rule or a lowering is tried on |
| `check.ts` | the checks of rules, lowerings, passes and ops |
| `report.ts` | what a check found, as data and as text |

Three things come from outside. Mid's tables `UNARY`, `BINARY` and `SIGS` say which number instructions exist, what
each does to numbers and which types it takes. The toolkit's `loops`, `depthFirst` and `dataflow` describe and solve
control flow. An op's spec keeps fields that the toolkit does not know, which is where `means`, `takes`, `gives`,
`valid` and `bounds` live.

## 2. One function, four interpretations

An interpretation is five functions over some type `V` of values:

```ts
interface Interpretation<V> {
  const(type: ValType, n: number | bigint): V;   // a constant
  op(name: Scalar, args: V[]): V;                // a number instruction, such as 'i32.add'
  select(c: V, a: V, b: V): V;                   // a choice
  trapIf(c: V, message: string): void;           // a check
  typeOf(v: V): ValType;                         // i32, i64, f32 or f64
}
```

`words(on)` turns these five into the `m` that meanings use. It adds what is the same for all of them: the 136
instructions under `m.i32`, `m.i64`, `m.f32` and `m.f64`, plain numbers that stand for constants, and `min_s`,
`max_s`, `min_u` and `max_u`, which are a comparison and a choice.

| Way to run it | A value is | An instruction | A choice | A check |
| --- | --- | --- | --- | --- |
| numbers | a number, as Mid carries it | runs the function that Mid's interpreter runs | `c ? a : b` | throws Mid's `Trap` |
| Mid builder | a value of the function being built | adds the op of that name | adds a `select` | ends the block with a branch to a trap |
| ranges | bounds and a step, with what is known of the code | gives bounds for the result | joins both sides, each narrowed by the condition | what holds after it is assumed |
| formulas | a formula over the inputs | makes a formula | makes an if-then-else | adds to the condition for a trap |

Here is one meaning, run in all four ways. On numbers:

```js
// used in the rest of this guide
import { between, numbers, onMid, textRange } from '@go-go-golems/ctk-meaning';
import { mid } from '@go-go-golems/ctk-mid';
import { onRanges } from '../src/ranges.ts';
import { onTerms } from '../src/symbolic.ts';
import { Terms, show } from '../src/term.ts';

const clamp = (m, [x], { lo, hi }) => m.i32.max_s(lo, m.i32.min_s(x, hi));
const limits = { lo: 0, hi: 10 };
```

```js
console.log(clamp(numbers, [25], limits));
```

```text
10
```

On a Mid builder, `x` is a value of the function `f`:

```js
const p = mid.program(), f = p.declare('f', ['i32'], ['i32']);
p.define(f, (b, x) => b.ret(clamp(onMid(b, ['i32']), [x], limits)));
console.log(String(p.finish().ir));
```

```text
fn f(%0) {
  entry:
    %1 = i32.const 10
    %2 = i32.lt_s %0, %1
    %3 = select %0, %1, %2
    %4 = i32.const 0
    %5 = i32.gt_s %4, %3
    %6 = select %4, %3, %5
    ret %6
}
```

On ranges, a number from -100 to 5 becomes one from 0 to 5:

```js
const x = { type: 'i32', range: between(32, -100, 5), root: {}, plus: 0n, fixed: false, yes: [], no: [] };
console.log(textRange(clamp(onRanges(), [x], limits).range));
```

```text
0..5
```

On formulas, `x` is an unknown of 32 bits. In what this prints, `<s` compares signed numbers, and `c ? a : b` is a
choice:

```js
const T = new Terms(), here = { when: T.yes, trapped: T.no };
console.log(show(clamp(onTerms(T, here), [T.input(32, 'x')], limits)));
```

```text
(((x <s 10) & x[31:31]) ? 0 : ((x <s 10) ? x : 10))
```

`x[31:31]` is the top bit of `x`, and stands for `x <s 0`. The algebra of section 4 writes a comparison with zero that
way.

A meaning that looks at a value breaks this scheme. `x > 0` is a comparison of numbers in the first interpretation,
and of two objects in the other three. TypeScript rejects it, since a meaning is declared for every type `V`. In
JavaScript `checkOps` finds it by comparing the interpretations with each other.

## 3. How a rule is checked

This section follows the rule `clamp-clamp` from the user guide. It turns `clamp(clamp(x, 20, 30), 0, 10)` into
`clamp(x, 20, 10)`.

```mermaid
flowchart TD
    P["pattern"] -->|"fill.ts: values for attributes,<br/>something for each variable"| G["a small program"]
    G -->|"check.ts: when, to, replace"| A["the program after the rule"]
    G -->|"symbolic.ts"| D["one condition:<br/>inputs for which the two differ"]
    A -->|"symbolic.ts"| D
    D -->|"it can never hold"| E["equal"]
    D -->|"an input makes it hold"| R["run both on that input"]
    D -->|"at the limit"| O["open"]
    R -->|"different results"| W["wrong, with an example"]
```

**Fill the pattern.** `fillings` in `fill.ts` walks the pattern once and collects what it leaves open: variables and
attributes. Then it goes through ways to fill them. In the first way each variable is a parameter of the program, and
that gets half of the cases. Later ways put one parameter, constants or other ops in place of variables. The generator
is told whether the rule fired on each program. When it did, the constants of that program are used again in the later
ways, since a condition such as `isPowerOf2(c)` rejects most others.

**Apply the rule.** `checkRule` in `check.ts` builds the program twice. In one copy it calls the rule's `when` and
`to` and replaces the root, as the toolkit's own driver does.

**Run both on formulas.** Both functions get the same unknown for the same parameter:

```js
import { Dsp } from '../test/dsp.ts';
import { symbolic } from '../src/symbolic.ts';

const program = build => Dsp.module().fn('f', ['x'], (b, x) => b.ret(build(b, x)));
const before = program((b, x) => b.clamp(b.clamp(x, { lo: 20, hi: 30 }), { lo: 0, hi: 10 }));
const after = program((b, x) => b.clamp(x, { lo: 20, hi: 10 }));

const T = new Terms(), x = T.input(32, 'x');
const [f, g] = [before, after].map(fn => symbolic(T, fn, [x]));
console.log(show(g.values[0]));
```

```text
((((x <s 10) ? x : 10) <s 20) ? 20 : ((x <s 10) ? x : 10))
```

An `Outcome` says what a function does for all inputs at once: its result, and the conditions for returning, for
trapping and for each effect.

**State the difference.** `compare` builds one condition from the two outcomes. It holds for an input when

- one returns and the other does not, or one traps and the other does not;
- both return, and the results differ;
- an effect happens in one and not in the other, or with other arguments;
- the second relies on a fact that is broken (Mid's `nsw`, `nuw` and `exact`).

Inputs that cannot occur are left out: those for which a black box would leave its bounds, and those for which the
first function itself relies on a broken fact.

**Settle it.** Four steps follow, the cheap ones first:

1. The condition may already be the constant "no". The two formulas were the same object, or algebra showed it.
2. 200 inputs are tried on the condition. Most wrong rules end here.
3. The solver searches for an input, or proves that there is none.
4. What a short search does not settle is split into two cases and tried again (section 4).

```js
import { evaluate, under } from '../src/term.ts';

const differ = T.not(T.eq(f.values[0], g.values[0]));
console.log(differ === T.no, evaluate(under([differ]), () => 0n).get(differ));
```

```text
false 1n
```

The condition is not "no", and it holds for `x = 0`.

**Confirm it.** The input is made as small as possible. Then both programs run on it with the toolkit's interpreter,
and the report shows what they gave. If the runs agree although the formulas differ, the result is not "wrong" but
open, with the reason: an op's `eval` and its meaning say different things.

This last step makes the two verdicts unequal. "Wrong" was seen in two ordinary runs, so a mistake in the algebra or
in the solver cannot produce it. The exception is a program that cannot run by itself, such as an expression of an IR
without blocks. There the report shows what the formulas give. "Right" always rests on the algebra, the solver and the
walk through the function. Section 8 is about the tests of those.

## 4. Formulas and the solver

### Terms

A **term** is a formula with a fixed width in bits. A term of width 1 is a condition. `Terms` makes them, and makes
each only once: a constructor first simplifies, then looks up whether a term with these parts exists. Two terms that
were built alike are therefore one object, and comparing them is `===`.

```js
const T = new Terms(), x = T.input(32, 'x'), y = T.input(32, 'y'), k = n => T.const(32, n);
const twice = T.bin('mul', x, k(2)), sum = T.bin('add', x, x), shifted = T.bin('shl', x, k(1));
console.log(twice === sum, sum === shifted, show(twice));
```

```text
true true {x[30:0], 0}
```

`{x[30:0], 0}` says: the low 31 bits of `x`, and a zero below them. Code that packs and unpacks fields is full of
shifts and masks with constants, and this form makes all ways to write one of them the same. These are the main rules:

| Kind | What the algebra does |
| --- | --- |
| constants | computed, and moved to the right: `3 + x` is `x + 3` |
| pieces of a value | shifts by constants and masks of low bits become `extract` and `concat`; neighbouring pieces join again |
| sums and products | one term for all ways to write the same sum of products |
| divisions by a constant | the product with a rounded reciprocal that compilers use is the division |
| choices | a choice between equal things is that thing; the same condition inside an arm is already decided |
| bounds | each term knows its least and greatest value as an unsigned number: `(x & 7) < 8` is "yes" |

**Sums and products** need more than local rules, because `x (y + z)` and `x y + x z` look nothing alike. Next to each
sum or product, `Terms` keeps it multiplied out, as a table from products of other terms to factors, modulo 2 to the
width. It looks a new term up by that table as well, and returns the term that has the same one. The table is only a
name. The circuit of the next section is built from the term as it was first written, which is usually the smaller
one.

```js
const z = T.input(32, 'z'), mul = (a, b) => T.bin('mul', a, b), add = (a, b) => T.bin('add', a, b);
console.log(mul(x, add(y, z)) === add(mul(x, y), mul(x, z)));
```

```text
true
```

**Divisions** by a constant `d` reach the checker as `(x * m) >> s`, with `m` a little more than `2^s / d`. Let `e` be
how much more: `m * d = 2^s + e`. Then the product, shifted, is `x / d` plus `x * e / (d * 2^s)`. The extra part does
not reach the next integer as long as `x * e < 2^s`. `Terms` finds `d`, tests this for the greatest `x`, and makes the
division. For signed numbers and for multipliers of 33 bits there are variants, in `quotient` and `scaled`.

### The solver

`solve` decides whether some input makes a condition hold. It does so in two stages.

First the terms become a circuit of single bits. An addition is a chain of full adders, a product is a row of
additions, a shift by an unknown amount is five or six layers of choices, and a division is written out as long
division. Gates are shared and simplified in the same way as terms. For each gate the solver gets a few **clauses**. A
clause is a list of bits or negated bits, of which at least one must hold. For a gate `g = a & b` the clauses are
`¬g ∨ a`, `¬g ∨ b` and `g ∨ ¬a ∨ ¬b`.

Then `Search` looks for bits that satisfy all clauses, with the method of modern SAT solvers. It guesses a bit and
follows what the clauses force. When that ends in a contradiction, it works out which guesses caused it, adds a clause
that excludes them, and goes back. It ends in one of three ways: with an input, with a contradiction that needs no
guess, which is a proof that no input exists, or at its limit.

| Question | Bits in the circuit | Contradictions | Time | Answer |
| --- | --- | --- | --- | --- |
| is `x + y` ever not `(x ^ y) + 2 (x & y)`, for 32 bits? | 340 | 1,115 | 23 ms | never |
| the same for 64 bits | 692 | 2,273 | 49 ms | never |
| is there a 32-bit `x` below 100 with `x * x = 49`? | 1,803 | 2 | 12 ms | 7 |

### Cases

A search is slow where both sides of a comparison contain large circuits that depend on one condition. Take the
remainder `x % 7` of signed numbers. It depends on the sign of `x` in several places. `decide` gives the solver 1,000
contradictions. If that is not enough, it takes the condition that the most choices depend on, and asks two questions
instead of one: with the condition true, and with it false. In each of them the choices are gone, and often the
algebra settles what is left. For a sign, the known bit is put into `x` itself, so the bounds of `x` and of `-x` get
tighter too.

## 5. Whole functions

`symbolic` runs a function on terms. It has to deal with branches, loops and ops without a meaning.

### Branches

Every block has a condition, `when`: the inputs for which control gets there. A branch on `c` splits it into
`when ∧ c` and `when ∧ ¬c`. Where paths meet again, `when` is their "or", and a value is a choice between what each
path brings. The blocks are walked in an order in which each comes after everything that leads to it, so no path is
followed twice.

### Loops

A loop's **header** is the block where each turn starts. Its parameters are what changes from turn to turn. There are
two ways to walk a loop, and `compare` tries them in this order.

**By matching.** Suppose both functions have the same loops, as they do before and after most passes. Then each loop's
header parameters get one unknown for both functions, and the body is walked once, from there. Two things are
compared: what the functions pass to the header when they enter the loop, and what they pass when they come back to
it. If both are equal, the functions are in step at the first turn, and in step at every next one. So they are equal
for any number of turns. Loops are paired by the names of their headers, and parameters by their origin, since a pass
works on a copy.

The unknowns are not completely free. The ranges of section 6 hold at every turn, so each unknown is limited to the
range of its parameter. That is what makes it possible to prove a pass that removes a clamp inside a loop.

**By turns.** When matching fails, the body is walked up to 8 times. `cut` is the condition for needing more. If the
functions differ within these turns, that is a real difference. If they do not and `cut` can never hold, they are
equal. Otherwise the result is open.

### Black boxes

The result of an op without a meaning is an unknown. Its name is made of the op, its attributes and the terms of its
arguments, so the same box with the same arguments gives the same unknown in both functions. Operations from
different IRs can have the same name. The walk uses the identity of the operation object for unknowns and effects.
Numeric attributes distinguish `-0` from `0` and keep `NaN` and each infinity distinct from one another and from `null`.

An op with `effect: 'read'` also depends on what was written before. The walk keeps a name for the state of memory.
Each write or call changes it, and a read has it in its own name. Other effects are recorded in order, each with its
condition and arguments, and compared one by one.

`bounds` limit the unknown. A result from 0 to 255 becomes an unknown of 8 bits with zeros above, which the algebra
can use. What the number of bits does not say is added as a condition.

### Facts of Mid

An op of Mid can carry a promise, such as `nsw`: this addition does not overflow. When the promise is broken, the
result is **poison**, which is harmless until something depends on it. The walk keeps a condition for each value to be
poison. It matters at a branch, at a return and at an effect. A pass may drop a promise. It may only add one that
holds.

## 6. Ranges

A `Range` has bounds read as unsigned, bounds read as signed, and a step. Both pairs are needed: the numbers from -1
to 1 are 0 to 4294967295 as unsigned, and only the signed pair says anything about them. `range.ts` has one function
for each instruction, which gives the range of the result from the ranges of the arguments. They work for any width,
so the tests can compare them with every single case at 4 bits.

`ranges.ts` runs a function on ranges with the toolkit's `dataflow`. Four things make the results sharp:

- **Conditions remember what they compared.** The value of `x < y` carries the comparison. A branch or a choice on it
  narrows `x` and `y` on each side, and a check that did not trap narrows them for everything after it.
- **Values remember where they come from.** `i + 4` knows that it is `i` plus 4. Whatever is learnt about one holds
  for the other.
- **Edges are steps of their own.** The graph for `dataflow` has a node for each edge between two blocks. There the
  branch teaches something, and there parameters are passed.
- **Loops stop at numbers from the code.** A bound that grows goes to the next constant that the function compares
  with, or one beside it, and only then to the end of the type. Two more rounds over the solution sharpen what went
  too far.

Two mistakes in the second one are worth knowing about. In the first round of a loop, the sum `s` was exactly 0, so
`s + c` was recorded as "`c` plus 0". That is true of the ranges in this round and wrong for the code: in the next
round `s` is something else, and the record stayed.

The other one hid longer. `8 % 7` is made of constants, so it counted as a constant, but its range was still 0 to 6.
So `y - 8 % 7` was recorded as "`y` minus 0". Random programs found both, the second only after more than a thousand
of them.

`Seen` keeps two rules for that. Only `range` is about the state. The other fields (`root`, `plus`, `fixed`, `yes`,
`no`) are about the code, and must come out the same whenever the op is looked at again. And `fixed` means that the
range is one number.

## 7. Extending it

### Another interpretation

Five functions are enough. This one writes a meaning as an expression in C:

```js
import { SCALARS, words } from '@go-go-golems/ctk-meaning';

const SIGN = { add: '+', sub: '-', mul: '*', and: '&', shl: '<<', shr_s: '>>', lt_s: '<', gt_s: '>' };
const inC = words({
  const: (type, n) => ({ type, c: `${n}` }),
  op: (name, args) => {
    const sign = SIGN[name.slice(4)];
    if (!sign) throw new Error(`${name} has no operator here`);
    return { type: SCALARS.get(name).result, c: `(${args.map(a => a.c).join(` ${sign} `)})` };
  },
  select: (c, a, b) => ({ type: a.type, c: `(${c.c} ? ${a.c} : ${b.c})` }),
  trapIf: (c, message) => { throw new Error(`a check inside an expression: ${message}`); },
  typeOf: v => v.type,
});
const abs = (m, [x]) => m.select(m.i32.lt_s(x, 0), m.i32.sub(0, x), x);
console.log(abs(inC, [{ type: 'i32', c: 'x' }], {}).c);
```

```text
((x < 0) ? (0 - x) : x)
```

For real use it would need casts, since signed overflow is undefined in C. The meaning does not change for that. Other
candidates are a cost estimate, a hardware description, and code for a machine whose instructions Mid does not have.

### Another number instruction

An instruction added to Mid's `UNARY` or `BINARY` appears in `SCALARS`, in `m`, on numbers and on the Mid builder by
itself. Two places need a line: `scalar` in `symbolic.ts`, for its formula, and `ONE` or `TWO` in `range.ts`, for its
range. Without them it is a black box to the checks, and its range is everything. That is safe, but proves little. The
test `range.test.ts` fails until every integer instruction has a range and a direct computation to compare it with.

### Another way to end a block

`endOf` in `flow.ts` knows the terminators of `tk.frag.cfg`, `tk.frag.edges` and Mid. A terminator of your own needs a
case there that says where control goes, when, and what is passed. The checker, the ranges and `toMid` all use it.

### More algebra

Rules for terms belong in the constructors in `term.ts`. A rule must hold for every value and every width, and it
should make things smaller or more alike. The first test in `terms.test.ts` builds random formulas of up to 8 bits and
compares every one with a direct computation for every input, so a wrong rule rarely survives a run. When a check
stays open, print both formulas with `show`. What keeps them apart is usually one missing rule.

## 8. Tests, and what the checks found

### How each part is tested

A tool that says "right" must be compared with something that cannot share its mistakes. Where numbers are small
enough, that is every case.

| Part | Compared with | In the test suite |
| --- | --- | --- |
| terms | a direct computation, for every input | 1,500 random formulas of 1 to 8 bits |
| the solver, at once and by cases | trying every input | the conditions of the same formulas |
| divisions as products | the product, for every number | every multiplier and shift for 4-bit numbers |
| ranges | every number in them | every instruction on pairs of ranges at 4 bits |
| ranges of functions | every value of a run | 500 random functions, 6 runs each |
| meanings of Mid's ops | Mid's own `eval`, and the other three interpretations | 500 inputs for each of 152 ops |
| `toMid` | the interpreter, Mid, Wasm and `compare` | 200 random programs, and some with switches, phis and calls |
| "equal" and "different" | runs of both functions | Mid's passes on 60 random functions, and 150 functions with one instruction changed |

The guides are tests as well: `guide.test.ts` runs every example of both.

### What they found in this repository

| Checked | Result | Time |
| --- | --- | --- |
| `apps/typed`, the rules of `simplify` | all 29 right, on 3,363 programs | 1.8 s |
| `apps/typed`, the rules of `fold` | all 44 right, on 7,616 programs | 1.7 s |
| `apps/typed`, the pass `div-to-shift`, which is wrong on purpose | wrong: `-1 / 8` is 0, `-1 >> 3` is -1 | |
| `apps/egraph`, the equations as rules | all 3 right | 0.1 s |
| the rule `clamp-clamp` in the toolkit's guide | **wrong**, corrected since | |
| Mid's passes on 3,000 random functions | 17,976 of 18,000 comparisons right, 24 open, none wrong | 1 to 21 ms each |

A test in `apps/typed` keeps [its rules proven](../../../apps/typed/test/meanings.test.ts). It also shows what it
takes for an IR that existed before: about ten lines of meanings.

`clamp-clamp` was an example in section 7 of the toolkit's guide, and one of the toolkit's tests used it. It was wrong
whenever the inner range lies above the outer one. With limits from a small list, that is 330 of 2,025 choices. Both
places now have the rule from section 6 of the user guide, and the test tries it on ranges in every position.

The passes of Mid were `simplify`, `gvn`, `licm`, `unswitch`, `sr` and the standard plan. All functions had branches.
A third of them had 64-bit values as well, and a third had loops. The times are averages. Of the 24 open results, 20
are functions with loops. In 12 of these the loops before and after the pass carry different values, so they cannot be
matched turn by turn. Wherever the answer was "right", both functions were also run on 20 random inputs: 356,957 runs,
and none disagreed.

The scripts of these experiments and of the next one are in
[the ticket CTK-MEANING-001](../../../ttmp/2026/12/22/CTK-MEANING-001--one-meaning-per-op-and-checks-of-rules-lowerings-and-passes/README.md).

### Is a proof worth more than testing?

It depends on the inputs that a test uses. For 8,000 random functions without loops, one instruction or constant in a
copy was changed at random. Then the original and the copy were compared in three ways:

| Compared with | Finds | Of 2,370 copies that differ |
| --- | --- | --- |
| 1,000 random inputs | 1,922 | 81% |
| 1,000 inputs, with every second value at an edge such as 0, -1 or the largest number | 2,326 | 98% |
| `compare` | 2,370 | all |

The other 5,630 copies do the same as the original, because the change was in a value that nothing uses or makes no
difference. `compare` proved every one of them. It took 1.5 ms on average, and 1.1 seconds for the slowest.

So inputs at the edges are worth having in any test. What a proof adds is the last 2%, and the certainty that a rule
is finished.

## 9. Decisions and open ends

**The meaning is a field of the op.** A separate table from ops to meanings would have to be passed to every function
here and could be out of date. The toolkit keeps every field of a spec and lets `extend` add one later.

**The vocabulary is Wasm's.** Mid has these instructions already, with an interpreter and backends that are tested
against Wasm. A vocabulary of our own would need a second definition of each of them, which is the problem that this
package exists to solve.

**The solver is part of the package.** Z3 is stronger, but it is a large dependency, and the libraries here have none.
The questions that rules lead to are small. All that the rest of the package uses is `decide(T, condition, limits)`,
so another solver can take its place.

**Constants are tried, not proven.** A rule's `when` and `to` are JavaScript, and JavaScript needs numbers. A rule
with its condition written as a formula could be proven for all constants at once. That would be a different way to
write rules, next to the present one.

**Open is not wrong.** A check that reported everything it cannot prove as a failure would soon be switched off. A
report has three verdicts, and `ok` is strict: it needs every result to be right.

What is missing, in the order in which it seems useful:

1. **Vectors.** SIMD ops are black boxes. A meaning per lane, with a word that applies it to all lanes, would cover
   most.
2. **Memory.** Reads and writes are kept in order and never compared by address. A pass that forwards a store to a
   load stays open.
3. **Floats.** Rules about floats need another solver, or testing with inputs chosen near the limits of rounding.
4. **Loops that change shape.** Unrolling and strip-mining stay open beyond 8 turns. A pass that says which turns
   belong together could be checked.
5. **Ranges through width changes.** A comparison of `i64.extend_i32_s(x)` teaches nothing about `x`.
