# Meanings: the user guide

This is the manual of `@go-go-golems/ctk-meaning`. Read sections 1 to 3 first: they explain what a meaning is and how
to write one. Sections 4 to 7 each cover one task, and sections 8 and 9 are for looking things up. How the package
works inside is in [the implementation guide](implementation.md).

Each section is one program: its examples run in order and build on each other. Every section also starts from the
definitions marked `// used in the rest of this guide`. What an example prints is shown below it, and [a
test](../test/guide.test.ts) compares the two.

## Contents

1. [What it is for](#1-what-it-is-for)
2. [A first operation](#2-a-first-operation)
3. [Writing meanings](#3-writing-meanings)
4. [Adding meanings to an IR you already have](#4-adding-meanings-to-an-ir-you-already-have)
5. [Lowering to Mid and to machine code](#5-lowering-to-mid-and-to-machine-code)
6. [Checking rules, lowerings and passes](#6-checking-rules-lowerings-and-passes)
7. [What every value can be](#7-what-every-value-can-be)
8. [Limits and common errors](#8-limits-and-common-errors)
9. [Reference](#9-reference)

## 1. What it is for

An op of a task-specific IR does something that no machine instruction does: it clamps a sample, multiplies two
fractions, or checks an index. What such an op computes is usually written down several times:

- in its `eval`, which the interpreter and constant folding run;
- in a lowering, as the code to generate for it;
- in rewrite rules, each of which is right only if it fits what the op computes;
- in passes that rely on its results, such as "this is never more than 255".

Nothing compares these. When two of them disagree, each still runs, and what the program gives depends on which one
was used.

Here is such a disagreement. A rule merges two clamps into one: `clamp(clamp(x, 20, 30), 0, 10)` becomes
`clamp(x, 20, 10)`, with the larger of the lower limits and the smaller of the upper ones. For most limits that is
right. For these it is not: with `x = 0` the two clamps give 10, and the one that replaces them gives 20. The rule
reads well, and a test of it with overlapping limits passes.

With this package an op has one definition, its **meaning**: a function that builds the op's result from its arguments
with Wasm's number instructions, which are also Mid's. Everything else is made from the meaning or checked against it.

| You have | You call | You get |
| --- | --- | --- |
| an op | `means(spec, f)` | its spec, with an `eval`: `mod.run` and `tk.std.fold` work |
| a module | `toMid(mod)` | a Mid program, for Mid's optimizer and the backends |
| a rule set | `checkRules(rules)` | for each rule: right, wrong with an example, or open |
| a lowering | `checkLowering(lowering)` | the same for each of its cases |
| a pass and a module | `checkPass(pass, mod)` | the same for each function |
| two functions | `compare(f, g)` | whether they do the same for every input |
| a function | `fn.get(ranges)` | the least and the greatest value of everything in it |
| an IR | `checkOps(IR)` | whether each op's own `eval` agrees with its meaning |

**Every input** is meant literally. The checks work on formulas that stand for all values of an argument at once, so a
rule that is right is right for all 2^64 pairs of two `i32`s. A rule that is wrong comes with an input that shows it.

The package is made for ops on integers of up to 64 bits. Ops that read memory, call something or calculate with
floats can be in the same IR: section 4 says what the checks know about those, and section 8 lists what they do not
do.

## 2. A first operation

In a checkout of the repository, run `npm ci` once at the root with Node.js 22.18 or newer. Save an example as an
`.mjs` file at the root and run it with `node --conditions=ctk-source example.mjs`.

The running example of this guide is an IR for integer audio samples. `means` makes the spec that the toolkit's
`.op(name, spec)` takes:

```js
// used in the rest of this guide
import { tk } from '@go-go-golems/compiler-toolkit';
import { means } from '@go-go-golems/ctk-meaning';

const Dsp = tk.ir('dsp').use(tk.frag.edges)
  .op('const', means({ attrs: { value: 'i32' } }, (m, args, { value }) => value))
  .op('add', means({ args: 2 }, (m, [x, y]) => m.i32.add(x, y)))
  .op('mul', means({ args: 2 }, (m, [x, y]) => m.i32.mul(x, y)))
  .op('shl', means({ args: 2 }, (m, [x, y]) => m.i32.shl(x, y)))
  .op('shr', means({ args: 2 }, (m, [x, y]) => m.i32.shr_s(x, y)))
  .op('lt', means({ args: 2 }, (m, [x, y]) => m.i32.lt_s(x, y)))
  .op('clamp', means(
    { args: 1, attrs: { lo: 'i32', hi: 'i32' }, valid: ({ lo, hi }) => lo <= hi },
    (m, [x], { lo, hi }) => m.i32.max_s(lo, m.i32.min_s(x, hi)),
  ));
```

The first argument of `means` is an ordinary op spec. The second is the meaning. It is called with three things:

- `m` holds the instructions a meaning may use. `m.i32.add(x, y)` is the Wasm instruction `i32.add`.
- The op's arguments come as a list, `[x, y]`.
- The op's attributes come as an object, `{ lo, hi }`. They are plain JavaScript values.

`valid` says which attributes can occur. A clamp whose lower limit is above its upper one is a mistake, so nothing has
to be right for it.

Now a function that scales a sample by `g / 256` and keeps the result in 16 bits:

```js
// used in the rest of this guide
const mod = Dsp.module();
mod.fn('gain', ['x', 'g'], (b, x, g) => {
  b.ret(b.clamp(b.shr(b.mul(x, g), b.const(8)), { lo: -32768, hi: 32767 }));
});
```

It runs, although no `eval` was written:

```js
console.log(mod.run('gain', [1000, 512]));
console.log(mod.run('gain', [30000, 512]));
```

```text
2000
32767
```

`mod.run` is the toolkit's interpreter. It calls each op's `eval`, and `means` made those by running the meanings on
numbers. Constant folding uses the same `eval`:

```js
const folded = Dsp.module();
folded.fn('f', [], b => b.ret(b.clamp(b.mul(b.const(300), b.const(200)), { lo: 0, hi: 1000 })));
console.log(String(folded.fn('f').apply(tk.std.fold).apply(tk.std.dce)));
```

```text
fn f() {
  entry:
    %5 = const 1000
    ret %5
}
```

## 3. Writing meanings

A meaning is written once and run in several ways. On numbers it gives a number. On a Mid builder it builds code. On
ranges it gives a range, and on formulas a formula. So a meaning must not depend on what its values are: it only
passes them to the functions of `m`. This is the one rule to keep in mind, and the rest of this section follows from
it.

### The words

| Words | What they are |
| --- | --- |
| `m.i32.*`, `m.i64.*` | the integer instructions, under their Wasm names: `add`, `mul`, `shr_u`, `lt_s`, `clz`, `wrap_i64` |
| `m.f32.*`, `m.f64.*` | the float instructions: `add`, `sqrt`, `min`, `convert_i32_s`, `reinterpret_i32` |
| `min_s`, `max_s`, `min_u`, `max_u` | the smaller or larger of two integers; on `m.i32` and `m.i64` |
| `m.select(c, a, b)` | `a` when `c` is not zero, else `b` |
| `m.trapIf(c, message)` | stops the program when `c` is not zero |
| `m.i32.const(n)` and so on | a constant |

They do exactly what Wasm says. Sums and products wrap around. A comparison gives an `i32` that is 0 or 1. A shift
amount counts modulo the width, so `shl(x, 32)` is `x`. A division by zero traps.

An integer constant can be written as a plain number: `m.i32.add(x, 1)`. A float constant is written out,
`m.f32.const(0.5)`, because `0.5` alone would not say which of the two float types it has.

```js
const Ops = tk.ir('more')
  .op('abs', means({ args: 1 }, (m, [x]) => m.select(m.i32.lt_s(x, 0), m.i32.sub(0, x), x)))
  // the mean of two numbers, without the overflow of (x + y) >> 1
  .op('mean', means({ args: 2 }, ({ i32 }, [x, y]) => i32.add(i32.and(x, y), i32.shr_s(i32.xor(x, y), 1))));
const abs = Ops.ops().get('abs'), mean = Ops.ops().get('mean');
console.log(abs.spec.eval([-7], {}), mean.spec.eval([0x7fffffff, 0x7ffffffd], {}));
```

```text
7 2147483646
```

`({ i32 }, [x, y]) =>` takes the family it needs out of `m`, which keeps a meaning short.

### Types

Every argument and the result are `i32` unless the spec says otherwise. `takes` lists the types of the arguments, and
its last entry holds for all further ones. `gives` is the type of the result. Inside, a meaning can use any type. The
product of two Q31 fractions, for example, needs 64 bits on the way:

```js
Ops
  .op('q31', means({ args: 2 }, ({ i32, i64 }, [x, y]) => {
    const product = i64.mul(i64.extend_i32_s(x), i64.extend_i32_s(y));
    return i32.wrap_i64(i64.shr_s(i64.add(product, 1 << 30), 31)); // rounded to the nearest
  }))
  .op('widen', means({ args: 1, gives: 'i64' }, ({ i64 }, [x]) => i64.extend_i32_s(x)))
  .op('half', means({ args: 1, takes: ['f32'], gives: 'f32' }, ({ f32 }, [x]) => f32.mul(x, f32.const(0.5))));
console.log(Ops.ops().get('q31').spec.eval([1 << 30, 1 << 30], {}), 1 << 29);
console.log(Ops.ops().get('widen').spec.eval([-5], {}));
```

```text
536870912 536870912
-5n
```

When a program runs, values are carried as Mid carries them:

| Type | A value in `mod.run` and in an `eval` |
| --- | --- |
| `i32` | a signed number, from -2147483648 to 2147483647 |
| `i64` | a signed BigInt |
| `f32` | its IEEE bits, as an unsigned number |
| `f64` | its IEEE bits, as an unsigned BigInt |

### JavaScript around the words

Attributes are ordinary values when a meaning runs, so ordinary JavaScript may look at them. A meaning can loop over a
list of coefficients, or choose by a flag, and it can call helper functions:

```js
const saturate = ({ i32 }, x) => i32.max_s(-32768, i32.min_s(x, 32767));
Ops
  .op('fir', means({ args: '*', attrs: { taps: 'any' } }, (m, xs, { taps }) =>
    saturate(m, m.i32.shr_s(taps.reduce((sum, t, k) => m.i32.add(sum, m.i32.mul(xs[k], t)), 0), 15))))
  .op('compare', means({ args: 2, attrs: { signed: 'bool' } }, ({ i32 }, [x, y], { signed }) =>
    signed ? i32.lt_s(x, y) : i32.lt_u(x, y)));
console.log(Ops.ops().get('fir').spec.eval([100, 200, 100], { taps: [8192, 16384, 8192] }));
```

```text
150
```

The loop over `taps` runs while the meaning is being read. What is left is a sum of three products, with no loop in
it.

Arguments are different. On a builder, `x` is a value of the program under construction, not a number. So `if (x > 0)`
or `x === 0` cannot work, and neither can `x + 1` or `Math.max(x, y)`. Write `m.select` for a choice:

| Not | But |
| --- | --- |
| `x > 0 ? x : 0` | `m.select(i32.gt_s(x, 0), x, 0)` or `i32.max_s(x, 0)` |
| `x * 3 + 1` | `i32.add(i32.mul(x, 3), 1)` |
| `if (y === 0) throw …` | `m.trapIf(i32.eqz(y), 'division by zero')` |

`checkOps` finds a meaning that looks at an argument, because it then gives something else on formulas than on
numbers. Section 4 shows it.

### Traps

A division traps by itself, as in Wasm. `m.trapIf` adds a check of your own. An op that can trap needs the toolkit's
`effect: 'trap'`, or dead-code elimination may erase it together with its trap:

```js
Ops
  .op('div', means({ args: 2, effect: 'trap' }, ({ i32 }, [x, y]) => i32.div_s(x, y)))
  .op('index', means({ args: 1, attrs: { length: 'i32' }, effect: 'trap' }, (m, [i], { length }) => {
    m.trapIf(m.i32.ge_u(i, length), 'index out of range');
    return i;
  }));
for (const i of [3, 8]) {
  try {
    console.log(Ops.ops().get('index').spec.eval([i], { length: 8 }));
  } catch (e) {
    console.log(`${e.constructor.name}: ${e.message}`);
  }
}
```

```text
3
Trap: index out of range
```

One comparison is enough here. Read as unsigned, a negative index is a very large number, so `ge_u` finds it too.

## 4. Adding meanings to an IR you already have

An op's meaning is a field of its spec, called `means`. `IR.extend(name, fields)` adds fields to an op that exists, so
an IR can get its meanings from another file, one op at a time, with no change to where it is defined:

```js
import { checkOps } from '@go-go-golems/ctk-meaning';

const Old = tk.ir('old').use(tk.frag.edges)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('neg', { args: 1, eval: ([x]) => -x | 0 })
  .op('half', { args: 1, eval: ([x]) => Math.trunc(x / 2) })
  .op('mean', { args: 2, eval: ([x, y]) => Math.floor((x + y) / 2) });

Old.extend('const', { means: (m, _, { value }) => value });
Old.extend('neg', { means: ({ i32 }, [x]) => i32.sub(0, x) });
Old.extend('half', { means: ({ i32 }, [x]) => i32.shr_s(x, 1) });
Old.extend('mean', { means: ({ i32 }, [x, y]) => i32.shr_s(i32.add(x, y), 1) });
console.log(String(checkOps(Old)));
```

```text
old: 2 right, 2 WRONG
  half: WRONG for 115 of 500 inputs, its meaning on numbers and its eval disagree
    half(x) for x = -1: -1 by its meaning, 0 by its eval
  mean: WRONG for 47 of 500 inputs, its meaning on numbers and its eval disagree
    mean(x, y) for x = 2, y = 2147483647: -1073741824 by its meaning, 1073741824 by its eval
```

The ops keep their `eval`, and `checkOps` runs both on numbers: 500 inputs for each op, many of them at the edges,
such as 0, -1 and the largest number. It shows the smallest of those inputs for which they differ. `half` rounds down
in its meaning and towards zero in its `eval`. `mean` overflows in its meaning and not in its `eval`. The package
cannot say which of the two was intended, only that they differ.

`checkOps` also runs each meaning in the other ways, as a formula, as a range and as Mid code, and compares those with
the number. A meaning that looks at an argument gives itself away there:

```js
Old.op('positive', means({ args: 1 }, (m, [x]) => (x > 0 ? x : 0)));
console.log(String(checkOps(Old).results.find(r => r.name === 'positive').reason));
```

```text
its meaning on numbers and its term disagree
```

### Ops without a meaning

An op that reads memory, calls something, or does what nobody wants to write down needs no meaning. The checks treat
it as a **black box**: they know which op it is, with which attributes and which arguments, and nothing about its
result except what the spec says.

```js
// used in the rest of this guide
Dsp
  .op('sample', { args: 1, effect: 'read', bounds: [-32768, 32767] })
  .op('play', { args: 1, effect: 'call', result: false });
```

What follows from the spec:

- With no `effect`, the same op with the same attributes and arguments gives the same result, whatever that is.
- With `effect: 'read'`, that holds only as long as nothing was written in between, and the read may trap.
- With any other effect, such as `'write'` or `'call'`, the order of these ops counts. Two programs are equal only if
  they do the same ones, under the same conditions, with the same arguments, in the same order.
- `bounds` states the least and the greatest result. The checks and the ranges both rely on it. It can also be a
  function of the attributes.
- `takes` and `gives` state the types, as they do for an op with a meaning. The default is `i32`.

## 5. Lowering to Mid and to machine code

`toMid` makes a Mid program out of a module. Each op becomes what its meaning builds on a Mid builder:

```js
import { toMid } from '@go-go-golems/ctk-meaning';

const program = toMid(mod);
console.log(String(program.ir));
```

```text
fn gain(%0, %1) {
  entry:
    %2 = i32.mul %0, %1
    %3 = i32.const 8
    %4 = i32.shr_s %2, %3
    %5 = i32.const 32767
    %6 = i32.lt_s %4, %5
    %7 = select %4, %5, %6
    %8 = i32.const -32768
    %9 = i32.gt_s %8, %7
    %10 = select %8, %7, %9
    ret %10
}
```

Every function is exported under its own name. Blocks keep their names and their parameters. Phis become block
parameters. The result is an ordinary Mid program, so Mid's optimizer and every backend take it:

```js
import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

mid.standard.run(program.ir, {});
const { gain } = new WebAssembly.Instance(new WebAssembly.Module(wasmBinary(program))).exports;
console.log(gain(30000, 512), mod.run('gain', [30000, 512]));
```

```text
32767 32767
```

Each value of the Mid program knows which op it came from. `v.origin()` gives it, as for any lowering of the toolkit:

```js
const [last] = program.ir.fn('gain').values('select').slice(-1);
console.log(String(last), '<-', String(last.origin()[0]));
```

```text
%10 = select %8, %7, %11 <- %5 = clamp %4, lo=-32768, hi=32767
```

### Cases written by hand

A black box needs a case that says how to build it. Such cases go into a `tk.lower` from the IR to `Mid`, and `toMid`
takes them as an option:

```js
import { Mid } from '@go-go-golems/ctk-mid';

const loud = Dsp.module();
loud.fn('loud', ['i'], (b, i) => b.ret(b.clamp(b.mul(b.sample(i), b.const(2)), { lo: -32768, hi: 32767 })));

const memory = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] });
const lowering = tk.lower(Dsp, Mid, 'by hand')
  .op('sample', (v, b, [i]) => b['i32.load16_s'](b['i32.shl'](i, b['i32.const'](1)), { offset: 0, align: 1 }))
  .op('mul', (v, b, [x, y]) => {
    const c = v.arg(1);
    return c.is('const', { value: 2 }) ? b['i32.shl'](x, b['i32.const'](1)) : b['i32.mul'](x, y);
  });
console.log(String(toMid(loud, { lowering, into: memory }).ir));
```

```text
fn loud(%0) {
  entry:
    %1 = i32.const 1
    %2 = i32.shl %0, %1
    %3 = i32.load16_s %2 align=2
    %4 = i32.const 2
    %5 = i32.const 1
    %6 = i32.shl %3, %5
    %7 = i32.const 32767
    %8 = i32.lt_s %6, %7
    %9 = select %6, %7, %8
    %10 = i32.const -32768
    %11 = i32.gt_s %10, %9
    %12 = select %10, %9, %11
    ret %12
}
```

`into` names the program to add the functions to. Here it is one with a memory, which `sample` reads.

A case can also be written for an op that has a meaning, when it builds better code than the meaning does. `mul` has
one above: a product with the constant 2 becomes a shift. From then on the op is described twice again, so the case
should be checked. `checkLowering` does that, as the next section explains.

## 6. Checking rules, lowerings and passes

### Rules

Here is the rule from section 1, in a rule set with two others:

```js
import { checkRules } from '@go-go-golems/ctk-meaning';

const isPowerOf2 = n => n > 0 && (n & (n - 1)) === 0;
const rules = tk.rules('narrow', Dsp)
  .rule('add-zero').match('add(x, const 0)').to(({ x }) => x)
  .rule('mul-power').match('mul(x, const c)').when(({ c }) => isPowerOf2(c))
  .to(({ x, c }, b) => b.shl(x, b.const(Math.log2(c))))
  .rule('clamp-clamp').match('v@clamp(clamp(x))')
  .to(({ v, x }, b) => {
    const inner = v.arg(0);
    return b.clamp(x, { lo: Math.max(v.lo, inner.lo), hi: Math.min(v.hi, inner.hi) });
  });
console.log(String(checkRules(rules)));
```

```text
narrow: 2 right, 1 WRONG
  clamp-clamp: WRONG in 39 of 288 cases
    before  clamp(clamp(x, lo=1, hi=16), lo=0, hi=0)
    after   clamp(x, lo=1, hi=0)
    for x = 0: 0 before, 1 after
```

The report has one line for all rules that are right. For the wrong one it shows:

- how many of the programs that were tried it breaks;
- the program with the smallest constants among those, **before** and **after** the rule;
- an input, with what each of the two programs gives for it. Both were run to get these numbers.

The correct rule moves the inner limits into the outer range:

```js
const right = tk.rules('narrow', Dsp)
  .rule('clamp-clamp').match('v@clamp(clamp(x))')
  .to(({ v, x }, b) => {
    const into = n => Math.max(v.lo, Math.min(n, v.hi)), inner = v.arg(0);
    return b.clamp(x, { lo: into(inner.lo), hi: into(inner.hi) });
  });
console.log(String(checkRules(right)));
```

```text
narrow: 1 right
```

### What was tried

A rule consists of a pattern and of JavaScript functions. For the variables of the pattern the check is complete: each
is an unknown, so one comparison covers all of its values. The functions are different. They get the constants as
numbers, and they may ask what a variable is, as in `x.is('const')`. They can only be run. So a rule is tried on many
small programs, and each of them is compared for every input.

A program is the pattern with a value for each attribute and something for each variable:

| What stands for the variables | Why |
| --- | --- |
| a parameter for each | the general case |
| one parameter for all | rules that ask whether two values are the same |
| a constant for one, or for all | rules that ask for constants |
| another op for one, with parameters below it | rules that ask what a value was made by |

Integer attributes go through a list of about 50 numbers: small ones, the powers of two, and the ends of the range.
For several attributes there are more combinations than that, and a part of them is chosen, the same one on every run.
`cases` limits how many programs are compared for one rule. The default is 400.

This is how far "right" goes. A rule with a mistake for `c === 12345` alone would pass. A condition that no program
satisfies makes the rule **open**, with the reason that it never applied.

An attribute that is not a number or a flag needs values to try:

```js
const Cmp = tk.ir('cmp').use(tk.frag.edges)
  .op('cmp', means({ args: 2, attrs: { how: 'str' } }, ({ i32 }, [x, y], { how }) =>
    how === 'lt' ? i32.lt_s(x, y) : how === 'le' ? i32.le_s(x, y) : i32.eq(x, y)))
  .op('not', means({ args: 1 }, ({ i32 }, [x]) => i32.eqz(x)));
const flip = tk.rules('flip', Cmp)
  .rule('not-cmp').match('not(c@cmp(x, y))').when(({ c }) => c.how !== 'eq')
  .to(({ c, x, y }, b) => b.cmp(y, x, { how: c.how === 'lt' ? 'le' : 'lt' }));
console.log(String(checkRules(flip)));
console.log(String(checkRules(flip, { values: { 'cmp.how': ['lt', 'le', 'eq'] } })));
```

```text
flip: 1 open
  not-cmp: open, no values to try for cmp.how (str): give some in options.values['cmp.how']
flip: 1 right
```

### In a test

A report is `ok` when everything in it is right, so one line in a test keeps a rule set right:

```js
import assert from 'node:assert/strict';

const report = checkRules(right);
assert.ok(report.ok, String(report));
```

`report.wrong` and `report.open` list the results that are not. Each result has the rule's `name`, its `verdict`
(`'equal'`, `'different'` or `'unknown'`), and an `example` or a `reason`.

### Lowerings

`checkLowering` compares what each case of a `tk.lower` to Mid builds with what the op means. This lowering has a
mistake: it treats the clamp's limits as unsigned.

```js
import { checkLowering } from '@go-go-golems/ctk-meaning';
import { Mid } from '@go-go-golems/ctk-mid';

const byHand = tk.lower(Dsp, Mid, 'by hand')
  .op('const', (v, b) => b['i32.const'](v.value))
  .op('mul', (v, b, [x, y]) => {
    const c = v.arg(1);
    if (!c.is('const') || !isPowerOf2(c.value)) return b['i32.mul'](x, y);
    return b['i32.shl'](x, b['i32.const'](Math.log2(c.value)));
  })
  .op('clamp', (v, b, [x]) => {
    const lo = b['i32.const'](v.lo), hi = b['i32.const'](v.hi);
    const low = b.select(lo, x, b['i32.lt_u'](x, lo));
    return b.select(hi, low, b['i32.gt_u'](low, hi));
  });
console.log(String(checkLowering(byHand)));
```

```text
by hand: 2 right, 1 WRONG
  clamp: WRONG in 46 of 50 cases
    before  clamp(a, lo=0, hi=7)
    after   select(7, select(0, a, i32.lt_u(a, 0)), i32.gt_u(select(0, a, i32.lt_u(a, 0)), 7))
    for a = -1: 0 before, 7 after
```

The case of `mul` looks at its argument to find a constant. To cover that, other ops stand for the arguments too, but
only ops whose own cases are right. So a wrong case is reported where it is, and not again at every op that uses it.

The target can also be another IR whose ops have meanings, such as a machine IR.

### Passes

A pass is a function from programs to programs, so there is no pattern to make programs from. `checkPass` applies it
to a copy of a module that you have, and compares each function with what it was:

```js
import { checkPass } from '@go-go-golems/ctk-meaning';

const programs = Dsp.module();
programs.fn('softer', ['x'], (b, x) => b.ret(b.shr(b.mul(x, b.const(3)), b.const(2))));
programs.fn('louder', ['x', 'n'], (b, x, n) => {
  const head = b.block('head'), body = b.block('body'), exit = b.block('exit'), [i, y] = b.params(head, 2);
  b.jump(head.to(b.const(0), x));
  b.at(head).br(b.lt(i, n), body.to(), exit.to());
  b.at(body).jump(head.to(b.add(i, b.const(1)), b.clamp(b.mul(y, b.const(2)), { lo: -32768, hi: 32767 })));
  b.at(exit).ret(y);
});
const cheaper = tk.pass('cheaper').rules(tk.rules('cheaper', Dsp)
  .rule('double').match('mul(x, const 2)').to(({ x }, b) => b.add(x, x))
  .rule('three-quarters').match('shr(mul(x, const 3), const 2)')
  .to(({ x }, b) => b.add(b.shr(x, b.const(1)), b.shr(x, b.const(2)))));
console.log(String(checkPass(cheaper, programs)));
```

```text
cheaper: 1 right, 1 WRONG
  softer: WRONG
    before  shr(mul(x, 3), 2)
    after   add(shr(x, 1), shr(x, 2))
    for x = -1: -1 before, -2 after
```

`3x / 4` is `x / 2 + x / 4` only without rounding: for `x = 3`, the pass turns 2 into 1. `louder` changed as well,
inside its loop, and is right for any number of turns. The check needs no limit there. It shows that the two functions
pass equal values around the loop when they got equal values from the turn before. What section 7 says about the
ranges of loop variables is used there, so a pass that relies on those ranges can be checked too.

`compare(f, g)` is what all of these use. It takes two functions, of the same IR or of two different ones, as long as
their parameters have the same types:

```js
import { compare, toMid } from '@go-go-golems/ctk-meaning';

console.log(compare(programs.fn('louder'), toMid(programs).ir.fn('louder')));
```

```text
{ verdict: 'equal', by: 'algebra' }
```

`by` says what settled it: `'algebra'` when both functions came out as the same formula, `'solver'` when a proof was
needed.

### When a result is open

An open result is not a mistake in the rule. It says that the check could not settle it, and why:

| The reason says | What it means | What to do |
| --- | --- | --- |
| no program was found that it applies to | no program satisfied the rule's conditions | give `values`, or look for a condition that is never true |
| no values to try for `op.attr` | an attribute has a type without a list | give `values: { 'op.attr': […] }` |
| no difference found, but no proof after 20000 steps | the solver gave up, usually at two different ways to compute one product | raise `conflicts` and `ms`, or keep it as an assumption with a test |
| it depends on `op`, which has none | equal only if a black box has some property | give the op a meaning, or accept the rule as an assumption |
| no difference in runs of at most 8 turns | the two loops do not go in step | raise `turns`; longer runs stay open |
| their effects differ | writes or calls were added, removed or exchanged | check by hand whether that is allowed |

`conflicts` and `ms` limit each comparison: 20,000 steps and 2 seconds in the checks, 100,000 steps and 10 seconds in
`compare`.

## 7. What every value can be

`ranges` is an analysis like the toolkit's own: `fn.get(ranges)`. For each value of a function it knows bounds that
hold in every run:

```js
import { ranges, textRange } from '@go-go-golems/ctk-meaning';

const sum = Dsp.module();
sum.fn('sum', ['n'], (b, n) => {
  const head = b.block('head'), body = b.block('body'), exit = b.block('exit'), [i, s] = b.params(head, 2);
  b.jump(head.to(b.const(0), b.const(0)));
  b.at(head).br(b.lt(i, b.const(64)), body.to(), exit.to());
  b.at(body).jump(head.to(b.add(i, b.const(4)), b.clamp(b.add(s, b.sample(i)), { lo: -1000, hi: 1000 })));
  b.at(exit).ret(s);
});
const fn = sum.fn('sum'), r = fn.get(ranges);
for (const v of fn.values()) if (v.hasResult) console.log('%s', `${textRange(r.of(v)).padEnd(24)} ${v}`);
```

```text
0                        %3 = const 0
0                        %4 = const 0
0..64 step 4             %1 = arg
-1000..1000              %2 = arg
64                       %5 = const 64
0..1                     %6 = lt %1, %5
4                        %7 = const 4
4..64 step 4             %8 = add %1, %7
-32768..32767            %9 = sample %1
-33768..33767            %10 = add %2, %9
-1000..1000              %11 = clamp %10, lo=-1000, hi=1000
```

In this listing `%1` is `i` and `%2` is `s`. The loop counter goes from 0 to 64 in steps of 4. Inside the loop it is
below 64, since the branch on `lt` says so. A sample is in the `bounds` its op states, and a clamped sum is between
the limits.

`r.of(v)` is what a value can be over the whole function. `r.of(v, at)` is what it can be at one place, just before
the op `at`. That is often less, because a comparison came before it:

```js
const [i] = fn.block('head').params, sample = fn.values('sample')[0];
console.log(textRange(r.of(i)), 'in general,', textRange(r.of(i, sample)), 'where the sample is read');
```

```text
0..64 step 4 in general, 0..60 step 4 where the sample is read
```

A pass asks for the analysis with `.needs`. This one removes every clamp that cannot change its argument:

```js
import { between, checkPass, rangesOf, within } from '@go-go-golems/ctk-meaning';

const dropClamps = tk.pass('drop-clamps').needs({ r: ranges }).each((v, { r }) => {
  if (v.is('clamp') && within(r.of(v.arg(0), v), v.lo, v.hi)) v.replaceWith(v.arg(0));
});
const m = Dsp.module();
m.fn('quarter', ['i'], (b, i) => b.ret(b.clamp(b.shr(b.sample(i), b.const(2)), { lo: -8192, hi: 8191 })));
console.log(String(checkPass(dropClamps, m)));
console.log(String(m.clone().apply(dropClamps).fn('quarter')));
```

```text
drop-clamps: 1 right
fn quarter(%i) {
  entry:
    %1 = sample %i
    %2 = const 2
    %3 = shr %1, %2
    ret %3
}
```

What is known about the parameters of a function can be given by name. `rangesOf` is the same analysis as a plain
function:

```js
const known = rangesOf(mod.fn('gain'), { x: between(32, -32768, 32767), g: between(32, 0, 256) });
console.log(textRange(known.of(mod.fn('gain').values('shr')[0])));
```

```text
-32768..32767
```

With a gain of at most 1, the result fits in 16 bits by itself, and the clamp in `gain` could go.

A range has bounds read as unsigned (`umin`, `umax`), bounds read as signed (`smin`, `smax`) and a `step`. Use these
functions instead of the fields where you can:

| Call | What it says |
| --- | --- |
| `within(r, lo, hi)` | every value, read as signed, is from `lo` to `hi` |
| `below(r, n)` | every value, read as unsigned, is less than `n`: an index into `n` elements is inside |
| `constantOf(r)` | the value, when there is only one, else `undefined` |
| `has(r, n)` | `n` may be a value |
| `textRange(r)` | the range as text, such as `0..60 step 4` |

## 8. Limits and common errors

### What the checks do not do

- **Floats.** An op may calculate with floats: it runs, and it lowers. The checks treat float arithmetic as black
  boxes, so `f32.add(x, y)` equals only `f32.add(x, y)`, and a rule such as `x * 2 → x + x` stays open. Moving bits is
  exact: `neg`, `abs`, `copysign` and the reinterpretations.
- **Widths.** Values have 32 or 64 bits. Write a narrower number as an `i32` in the right range, and a vector op as a
  black box.
- **Hard arithmetic.** The checks can rearrange sums and products, and they know a division by a constant when it is
  written as a product. Other ways to compute a product can be too much for them, such as the high half of `x * y`
  from four smaller products. The result is then open, never wrong.
- **Loops of different shape.** Two functions are equal for any number of turns when their loops go in step. When they
  do not, as after unrolling, only runs of up to 8 turns are compared.
- **Trap messages.** Two programs that trap are equal, whatever their messages say. Mid has no messages, so `toMid`
  drops them.
- **Constants and conditions.** They are tried from lists (section 6), so a rule is right for every value of its
  variables and for the constants that were tried.

### Errors

| Message | Cause |
| --- | --- |
| `the number 0.5 stands for an integer: write f32.const(0.5) for a float` | a plain number where a float is expected |
| `f: sample has no meaning and no case in a lowering: it needs one of them` | `toMid` met a black box; section 5 |
| `f: %x is an i64, and add takes an i32` | an op gets a value of another type; look at `takes` and `gives` |
| `f returns (i32) and (i64)` | two `ret`s of a function return different types |
| `no 32-bit number is from 5 to 4` | `between` was given an empty range |
| `its meaning on numbers and its term disagree` | the meaning looks at an argument; section 3 |
| `an op's eval and its meaning disagree` | a comparison ran both programs and got what the meanings do not say; run `checkOps` |

## 9. Reference

In TypeScript, `means` reads the types of the attributes off the spec, so `lo` and `hi` are numbers in the meaning,
and the builder method `b.clamp` takes both. A helper function is written for any kind of value:
`<V>({ i32 }: Words<V>, x: V) => i32.max_s(-32768, i32.min_s(x, 32767))`. A meaning that goes into `extend` has the
type `Meaning`.

### Meanings

| Call | What it gives |
| --- | --- |
| `means(spec, f)` | the spec of an op. `spec` has the toolkit's fields and those below; `f` is `(m, args, attrs) => value`. An `eval` in the spec is kept |
| `meaningOf(op)` | an op's `{ means, takes, gives, valid }`, or `undefined` for a black box |
| `words(interpretation)` | the `m` for a new way to run meanings ([how](implementation.md#7-extending-it)) |
| `numbers` | the `m` on numbers: `numbers.i32.add(2, 3)` is 5 |
| `SCALARS` | the 136 number instructions, each with the types it takes and gives |

| Field of a spec | Default | What it says |
| --- | --- | --- |
| `means` | none | the meaning, for `IR.extend` |
| `takes` | every argument `i32` | the types of the arguments; the last one repeats |
| `gives` | `'i32'` | the type of the result |
| `wordAttrs` | false | Set to true when numeric attributes are only returned or used as word operands. Required for numeric fields in [generated interpreters](../../mid/docs/computed-goto.md). |
| `valid` | everything | `attrs => boolean`: the attribute values that can occur |
| `bounds` | none | `[least, greatest]`, or a function of the attributes: what a black box gives |

### Lowering

| Call | What it gives |
| --- | --- |
| `toMid(mod, { lowering, into })` | the module as a Mid program. `lowering`: a `tk.lower(IR, Mid)` whose cases go first. `into`: the `mid.program(…)` to add to |
| `onMid(b, params)` | the `m` on a Mid builder, for using a meaning in a lowering of your own. `params`: the types of the function's parameters |

### Checks

| Call | What it gives |
| --- | --- |
| `checkRules(rules, options)` | a report with one result for each rule |
| `checkLowering(lowering, options)` | one for each case |
| `checkPass(pass, mod, options)` | one for each function of the module |
| `checkOps(IR, options)` | one for each op with a meaning |
| `compare(f, g, options)` | `{ verdict: 'equal', by }`, `{ verdict: 'different', inputs, before, after }` or `{ verdict: 'unknown', reason }` |

| Option | Default | What it limits or adds |
| --- | --- | --- |
| `cases` | 400 | programs to compare for each rule or case; for `checkOps`, inputs for each op (500) |
| `values` | none | `{ 'op.attr': […] }`: the values to try for an attribute |
| `conflicts` | 20,000; `compare` and `checkPass` 100,000 | how many contradictions the solver may meet in one comparison |
| `ms` | 2,000; `compare` and `checkPass` 10,000 | how long it may search |
| `turns` | 8 | how many turns of a loop to follow, for loops that differ |
| `steps` | 2,000 | how many blocks to walk, counting every turn |

A `Report` has `name`, `results`, `ok`, `wrong`, `open` and `toString()`. A result has `name`, `verdict`, `cases`,
`different`, and `example` (`{ before, after, input, gives }`) or `reason`.

### Ranges

| Call | What it gives |
| --- | --- |
| `ranges` | the analysis: `fn.get(ranges)`, or `.needs({ r: ranges })` in a pass |
| `rangesOf(fn, params)` | the same as a function; `params` maps a parameter's name to its range |
| `r.of(v, at)` | the range of a value; with `at`, an op or a block, the range there |
| `r.reaches(block)` | whether any run gets to a block |
| `between(width, lo, hi)`, `exactly(width, n)` | make a range |
| `within`, `below`, `constantOf`, `has`, `textRange` | ask one; section 7 |
