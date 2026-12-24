# Compiler Toolkit

[Quick start](#quick-start) · [Concepts](#concepts) · [Circuit example](#which-gates-and-writes-survive) · [Loops](#who-runs-the-loop-body) · [API overview](#api-overview) · [Manual](docs/guide.md) · [Reference](docs/guide.md#19-reference) · [Version notes](#status)

`@go-go-golems/compiler-toolkit` is a dependency-free library for writing compilers in TypeScript and JavaScript. Define an intermediate representation (IR) by declaring its operations. Each declaration adds a typed builder method. Supply an `eval` function to interpret the operation, then compare the results of a program before and after a pass.

Start with the example below to turn multiplication by eight into a shift and trace the shift back to its source. For larger compilers, see how to [connect stages](#the-stage-graph), [compose editable pipelines](docs/guide.md#8-combining-passes) and [compare optimizations](docs/optimization-studies.md).

## Install

```sh
npm install @go-go-golems/compiler-toolkit
```

The published package supports Node.js 22 or newer. It ships as ES modules with TypeScript declarations. Save the example below as `scale.mjs` and run `node scale.mjs`.

**Working in the repository?** Use Node.js 22.18 or newer, run `npm ci` once at the repository root, save `scale.mjs` there and run `node --conditions=ctk-source scale.mjs`. This loads the workspace sources, including [unreleased API changes](#status).

## Quick start

The same code works in a TypeScript file with type checking on every builder call.

```js
import { tk } from '@go-go-golems/compiler-toolkit';

// An IR is a set of ops. `eval` gives an op its meaning; the fragments add blocks, terminators and phis.
const Mini = tk.ir('mini')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) })
  .op('shl', { args: 2, eval: ([a, b]) => a << b })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) });

// A function, built with the IR's builder: the builder's methods are the IR's ops.
const mod = Mini.module();
mod.fn('scale', ['x'], (b, x) => {
  b.loc('scale.js:1', 'return x * 8 + 0'); // the source position of the values built next
  b.ret(b.add(b.mul(x, b.const(8)), b.const(0)));
});
mod.run('scale', [5]); // 40: the eval lambdas interpret the function

// Rewrite rules, a pass that drives them, and a pipeline with two passes from the standard library.
const peephole = tk.rules('peephole', Mini)
  .rule('add-zero').match('add(x, const 0)').to(({ x }) => x)
  .rule('mul-pow2').match('mul(x, const c)').when(({ c }) => c > 0 && (c & (c - 1)) === 0)
    .to(({ x, c }, b) => b.shl(x, b.const(Math.log2(c))));
const O1 = tk.seq(tk.pass('peephole').rules(peephole), tk.std.fold, tk.std.dce);

mod.apply(O1).print();
mod.run('scale', [5]); // 40

// Every value knows where it came from.
mod.fn('scale').values('shl')[0].trace().print();
```

```text
fn scale(%x) {
  entry:
    %5 = const 3
    %6 = shl %x, %5
    ret %6
}
mini    %6 = shl %x, %5    peephole: mul-pow2
mini    %2 = mul %x, %1
source  return x * 8 + 0   scale.js:1
```

The rule `mul-pow2` replaced `x * 8` by `x << 3`; `add-zero` replaced the `add` of 0 by its first argument; `dce`
erased the two constants nobody used. The trace reads from the top: the `shl` was built by the rule `mul-pow2` of the
pass `peephole`, in place of `%2 = mul %x, %1`, which came from line 1 of `scale.js`. Nobody wrote that record: each
change notes the pass that made it.

## Concepts

Append the JavaScript blocks to `scale.mjs` in order. Each one builds on the previous examples. Lines that deliberately trigger an error are commented out. Uncomment one at a time to see the diagnostic.

### IRs and ops

`tk.ir(name)` makes an IR and `.op(name, spec)` adds an op to it. The spec's fields:

| Field | Meaning |
|---|---|
| `args` | the number of arguments, or `'*'` for any number (default 0) |
| `attrs` | `{ name: type }`, with the types `i32`, `i12`, `i8`, `u8`, `u5`, `u16`, `int`, `num`, `str`, `bool` and `any`; a trailing `?` makes an attribute optional |
| `eval(args, attrs, ctx, value, bodies)` | the operation’s meaning. The fourth argument is the value being executed |
| `regions`, `type` | declare nested bodies and a result type ([guide](docs/guide.md#20-regions-types-and-text)) |
| `commutative` | allow rules and common subexpression elimination to exchange the two arguments |
| `into` | argument index naming the destination of a write, for `sweep` |
| `effect` | any truthy value: the op has a side effect, so it is not pure (`dce` keeps it, `fold` leaves it) |
| `terminator`, `control` | a block terminator, and `control(args, targets, ctx, value)`, which says where execution goes |
| `result` | `false`, or a function of the attributes, for an op that defines no value; such values take no id |
| `constant` | marks the IR's constant op (an op named `const` with no arguments and one attribute needs no mark) |
| `asm`, `format` | an assembly template (for machine IRs); a function that prints the value |

Any other field stays on the op's spec for your own use (`v.spec.cost`).

An IR without blocks builds free expressions: `IR.builder()` gives a builder, `IR.eval(v)` evaluates, and
`v.apply(pass)` runs a pass on the expression `v` is the root of and returns the new root.

```js
const Arith = tk.ir('arith')
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) });
const e = Arith.builder();
const x = e.add(e.const(2), e.mul(e.const(3), e.const(4)));
String(x); // 'add(const 2, mul(const 3, const 4))'
Arith.eval(x); // 14
String(x.apply(tk.std.fold)); // 'const 14'
```

### Fragments

A fragment adds ops, value members or builder members to an IR. Control flow is not built in: an IR takes it from a
fragment with `.use(...)`.

- `tk.frag.cfg`: blocks, and the terminators `br block`, `cbr cond, then, else` and `ret value`.
- `tk.frag.ssa`: `phi`. A phi gets one input per incoming edge with `phi.incoming(block, value)`.
- `tk.frag.edges`: blocks with parameters instead of phis, as in MLIR or Cranelift. `b.params(block, n)` makes a
  block's parameters, and the terminators `jump`, `br`, `switch`, `ret` and `trap` take edges, written
  `block.to(...args)`. A terminator's `edges` lists its edges, and `setEdge(k, block.to(...))` redirects one.
- `tk.frag.machine`: for machine IRs. `v.reg` is the register a value is in (what `tk.regs` says, else its virtual
  name), and the cfg terminators get assembly templates.

A loop written with block parameters:

```js
const H = tk.ir('h')
  .use(tk.frag.edges)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) });
const hm = H.module();
hm.fn('sum', ['n'], (b, n) => {
  const head = b.block('head'), body = b.block('body'), exit = b.block('exit');
  const [i, s] = b.params(head, 2), [r] = b.params(exit, 1);
  const zero = b.const(0);
  b.jump(head.to(zero, zero)).at(head);
  b.br(b.lt(i, n), body.to(), exit.to(s)).at(body);
  b.jump(head.to(b.add(i, b.const(1)), b.add(s, i))).at(exit);
  b.ret(r);
});
hm.run('sum', [10]); // 45
String(hm.fn('sum').block('head').terminator); // 'br %5, body(), exit(%2)'
```

Your own fragments are made with `tk.fragment(name)`: `.op({...})` adds members to values, `.builder({...})` adds
methods to builders, and `.define(ir => ...)` runs once on each IR that uses it. `IR.extend(names, x)` applies a
fragment, or plain spec fields, to some ops only.

```js
const cost = tk.fragment('cost').op({
  get cost() {
    return this.spec.cost ?? 1;
  },
});
Mini.use(cost).extend('shl', { cost: 2 });
mod.fn('scale').values('shl')[0].cost; // 2
```

### Values, and the mutations that record provenance

A value is an instance of an op. It has `kind`, `args` (`arg(i)` checks the index), `attrs` (and a getter per
attribute, such as `v.value`), `uses`, `block`, `fn`, `ref` (`%name` or `%id`), `is(kind, attrs?)` and `pure`. Passes
change values in place, through a few mutations:

| Mutation | What it does |
|---|---|
| a builder call | creates a value |
| `v.replaceWith(x)` | every use of `v` reads `x`, then `v` is erased; `x` is a value, or `b => value` built where `v` was |
| `v.replaceUses(x)` | every use of `v` reads `x`; `v` stays, unused, for a later `dce` |
| `v.erase()`, `fn.eraseAll(values)` | removes a value nothing uses; removes a set of values used only by each other |
| `v.moveTo(block)` | moves `v` to the end of a block, before its terminator |
| `v.setArg(i, x)`, `v.swapArgs()` | changes an argument; swaps two |
| `phi.incoming(block, x)`, `t.setEdge(k, edge)` | the fragments' own: adds a phi input; redirects an edge |

Each mutation records who made it: the running pass (`dce`), the rule inside a pass (`peephole: mul-pow2`), the
lowering, `build` inside `mod.fn`'s body, or `user` outside any of them. That record is the provenance.
`v.history()` lists what happened to a value, `v.origin()` gives the values it was made from, and `v.trace()` follows
the origins back to the source position given with `b.loc(where, text)`. A pass that rebuilds values with a builder
names what each stands for with `b.origin(...values)`.

```js
const f = mod.fn('twice', ['x'], (b, x) => b.ret(b.mul(x, b.const(2))));
const double = tk.pass('double').each(v => {
  if (v.is('mul') && v.arg(1).is('const', { value: 2 })) v.replaceWith(b => b.add(v.arg(0), v.arg(0)));
});
f.apply(double);
const add = f.values('add')[0];
String(add); // '%3 = add %x, %x'
add.history(); // ['created by double']
add.origin()[0].history(); // ['created by build', 'double: replaced by %3']
// add.erase(); // TkError: cannot erase %3 (add): 1 use remains (ret in entry): replaceWith(…) first
```

### Functions, blocks and modules

A module holds functions. `mod.fn(name, params, body)` defines one and calls `body(b, ...params)` with a builder
placed in the entry block; `mod.fn(name)` finds it again. In the body, `b.block(name)` makes a block, `b.at(block)`
continues at its end, `b.before(v)` inserts before a value, and `b.current` is the block being built. A terminator
returns the builder, so `b.br(head).at(head)` reads in order.

```js
const sum = mod.fn('sum', ['n'], (b, n) => {
  const entry = b.current, head = b.block('head'), body = b.block('body'), exit = b.block('exit');
  const zero = b.const(0);
  b.br(head).at(head);
  const i = b.phi().named('i'), s = b.phi().named('s');
  b.cbr(b.lt(i, n), body, exit).at(body);
  const i1 = b.add(i, b.const(1)).named('i1'), s1 = b.add(s, i).named('s1');
  b.br(head).at(exit).ret(s);
  i.incoming(entry, zero).incoming(body, i1);
  s.incoming(entry, zero).incoming(body, s1);
});
mod.run('sum', [10]); // 45
sum.print();
```

```text
fn sum(%n) {
  entry:
    %1 = const 0
    br head
  head:
    %i = phi [entry: %1, body: %i1]
    %s = phi [entry: %1, body: %s1]
    %4 = lt %i, %n
    cbr %4, body, exit
  body:
    %5 = const 1
    %i1 = add %i, %5
    %s1 = add %s, %i
    br head
  exit:
    ret %s
}
```

A function has `blocks`, `entry`, `params`, `block(name)`, `values(kind?)` and `size`; a block has `values()`,
`terminator`, `succs`, `preds`, `phis` and `params`. `mod.clone()` makes an editable copy whose values remember the
values they copy, and `mod.snapshot()` a read-only one that `mod.diff(snapshot)` compares against:

```js
mod.fn('g', ['a'], (b, a) => b.ret(b.add(b.mul(a, b.const(8)), b.const(0))));
const before = mod.snapshot();
mod.apply(O1);
mod.diff(before).print();
// before.fn('g').values()[0].erase(); // A snapshot is read-only. Use .clone() to edit a copy.
```

```text
twice  3 -> 2 values
  dce: erase 1
g  5 -> 3 values
  peephole: mul-pow2: create 2, replace 1
  peephole: add-zero: replace 1
  dce: erase 2
```

`twice` lost the `const 2` that `double` left unused; `scale` and `sum` did not change, so they are not listed.

`tk.attr(name)` makes a side table, which attaches data to values without changing the IR; with
`{ follows: 'replace' }`, an entry moves to the value that replaces its value.

### Passes

A pass is a name and one body:

- `.each(f)`: `f(value, analyses)` on every value, in order;
- `.run(f)`: `f(fn, analyses)` once per function;
- `.module(f)`: `f(module)` once, for work across functions;
- `.rules(...sets)`: rule sets, driven greedily until no rule fires.

`.needs({ name: analysis })` names the analyses the body receives, and `.doc({ summary: text })` describes the pass. A pass
applies to a module (each function), to one function, or, with `v.apply(pass)`, to an expression.

```js
const licm = tk.pass('licm')
  .doc({ summary: 'move loop-invariant pure values to the preheader' })
  .needs({ loops: tk.std.loops })
  .run((f, { loops }) => {
    for (const loop of loops.innermostFirst())
      if (loop.preheader)
        for (const v of loop.values())
          if (v.pure && v.args.every(a => !loop.contains(a))) v.moveTo(loop.preheader);
  });
sum.apply(licm);
sum.block('entry').values().map(String); // ['%1 = const 0', '%5 = const 1', 'br head']
mod.run('sum', [10]); // 45
```

### Rule sets and combinators

A rule is a pattern, an optional condition and a replacement. In a pattern, `op(p, ...)` matches an op and its
arguments; a bare name binds any value (the same name twice must be the same value; `_` matches anything); `const 0`
matches an op whose one attribute is 0, and `const c` binds that attribute to `c`; `x@p` binds the value the op pattern
`p` matches to `x`. Patterns are checked against the IR
when the rule is defined. `.when(bindings => bool)` is the condition, and `.to((bindings, b) => value)` builds the
replacement with a builder placed before the matched value. A rule set is a value: `set.names` lists its rules,
`set.without(...names)` and `set.with(...sets)` make new sets.

Anything with an `applyTo(target)` method composes, and the combinators make new passes:

- `tk.seq(...passes)`: in order;
- `tk.fixpoint(pass, { max: 100 })`: repeated until the target stops changing;
- `tk.when(fn => bool, pass)`: on the functions the predicate accepts;
- `tk.choose(alternatives, cost)`: each alternative on a clone of the module; the cheapest one is kept, and
  `mod.choices` records the costs. With `{ per: 'fn' }`, the cheapest is chosen for each function.

```js
const O2 = tk.seq(tk.fixpoint(O1), licm, O1, tk.std.verifySSA);
mod.fn('k', [], b => b.ret(b.mul(b.add(b.const(2), b.const(3)), b.const(4))));
mod.apply(tk.when(f => f.size < 40, O2));
mod.fn('k').print();
```

```text
fn k() {
  entry:
    %8 = const 20
    ret %8
}
```

### Analyses and their caching

An analysis is a named function of a function, made with `tk.analysis(name, fn => result, { on })`; a plain
function works too. `f.get(analysis)` computes it once and returns the cached result until the function changes.
Every change increments `f.revision`, and a change to blocks or terminators also increments `f.cfgRevision`. An
analysis made with `{ on: 'cfg' }`, such as `tk.std.dominators` and `tk.std.loops`, is recomputed only when the
control flow changes. With checks on (below), a result read after a change throws instead of answering from stale
data.

```js
const liveness = tk.analysis('liveness', fn =>
  tk.std.dataflow(fn, {
    dir: 'backward',
    ...tk.lattice.sets,
    transfer: (block, live) => {
      const out = new Set(live);
      for (const v of block.values().reverse()) {
        out.delete(v);
        v.args.forEach(a => out.add(a));
      }
      return out;
    },
  }),
);
const live = sum.get(liveness);
sum.get(liveness) === live; // true: cached for this revision
[...live.in(sum.block('body'))].map(v => v.ref).sort(); // ['%1', '%5', '%i', '%n', '%s']
```

This transfer function counts a phi's inputs as uses in the phi's own block, so the entry's `%1` is live through the
loop; `%5` is live because `licm` moved it to the entry block.

### Lowerings

`tk.lower(from, to, name)` makes a lowering, a table with one case per source op: `.op(kind, (v, b, args) =>
value)`. A case gets the source value, a builder of the target IR placed in the matching block, and the source
arguments already lowered. Blocks, phis and the `cfg` terminators carry over by themselves when both IRs have them.
`lowering.run(module)` returns a new module of the target IR, whose values record the source values as their origins.
`tk.std.asm(module)` prints a machine IR's assembly from the ops' `asm` templates (`{d}` is the value's register, `{0}`
an argument's, `{imm}` an attribute).

```js
const RV = tk.ir('rv32')
  .use(tk.frag.cfg, tk.frag.ssa, tk.frag.machine)
  .op('li', { attrs: { imm: 'i32' }, asm: 'li {d}, {imm}', eval: (_, { imm }) => imm })
  .op('addi', { args: 1, attrs: { imm: 'i12' }, asm: 'addi {d}, {0}, {imm}', eval: ([a], { imm }) => (a + imm) | 0 })
  .op('add', { args: 2, asm: 'add {d}, {0}, {1}', eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, asm: 'mul {d}, {0}, {1}', eval: ([a, b]) => Math.imul(a, b) })
  .op('slli', { args: 1, attrs: { imm: 'u5' }, asm: 'slli {d}, {0}, {imm}', eval: ([a], { imm }) => a << imm })
  .op('slt', { args: 2, asm: 'slt {d}, {0}, {1}', eval: ([a, b]) => +(a < b) });

const small = v => v.is('const') && v.value >= -2048 && v.value < 2048;
const select = tk.lower(Mini, RV, 'select')
  .op('const', (v, b) => b.li(v.value))
  .op('add', (v, b, [x, y]) => (small(v.arg(1)) ? b.addi(x, v.arg(1).value) : b.add(x, y)))
  .op('mul', (v, b, [x, y]) => b.mul(x, y))
  .op('shl', (v, b, [x]) => b.slli(x, v.arg(1).value))
  .op('lt', (v, b, [x, y]) => b.slt(x, y));

const rv = select.run(mod).apply(tk.std.dce);
rv.run('sum', [10]); // 45: the rv32 ops' eval lambdas run the lowered code
const asm = tk.std.asm(rv);
asm.line(asm.find(/slli/)).trace().print();
```

```text
asm       3  slli %2, %x, 3
rv32    %2 = slli %x, 3       select
mini    %6 = shl %x, %5       peephole: mul-pow2
mini    %2 = mul %x, %1
source  return x * 8 + 0      scale.js:1
```

Each function numbers its own values, so the `slli` is `%2` in rv32 while the `shl` it came from is `%6` in mini;
names (`%x`, `%i1`) carry over.

### The standard library

`tk.std` holds:

- passes: `fold` (evaluates pure ops whose arguments are constants, with their `eval` lambdas), `dce` (erases unused
  pure values and phis), [`cse` and `sweep`](#which-gates-and-writes-survive) (share computations and remove unobserved state), `verifySSA` (throws unless the function is well-formed SSA);
- graph algorithms: `depthFirst` (orders and retreating edges), `dominators`, `loops` (natural loops, with
  preheaders), `scc` (Tarjan);
- `dataflow`, a worklist solver, forward or backward, with lattices in `tk.lattice` (`sets`, `constants`);
- `asm`, assembly text whose lines trace back to their values.

The graph algorithms take a function, or any graph described with `tk.view.graph({ nodes, succ, entry? })`:

```js
const calls = tk.view.graph({
  nodes: ['main', 'a', 'b', 'c'],
  succ: n => ({ main: ['a'], a: ['b'], b: ['a', 'c'], c: [] })[n],
});
tk.std.scc(calls); // [['c'], ['a', 'b'], ['main']]: callees first
tk.std.dominators(calls).dominates('a', 'c'); // true
```

### The stage graph

`tk.graph(name)` connects a compiler's stages. `.node(name, deps, f)` computes a stage from the values of the stages
it depends on; `get(name)` computes what is missing and caches it; `set(name, value)` replaces a stage's value, and
only the stages after it are computed again.

```js
const build = tk.graph('scale')
  .node('k', () => 8)
  .node('mini', ['k'], k => {
    const m = Mini.module();
    m.fn('scale', ['x'], (b, x) => b.ret(b.mul(x, b.const(k))));
    return m;
  })
  .node('opt', ['mini'], m => m.clone().apply(O1))
  .node('rv', ['opt'], m => select.run(m));
build.get('rv').run('scale', [5]); // 40
build.set('k', 3);
build.get('rv').run('scale', [5]); // 15
build.runs('opt'); // 2

// Inspect stages without computing a new output.
const stage = build.stages().get('opt');
stage.dependencies().map(dep => dep.name); // ['mini']
stage.describe().runs; // 2
```

### Instrumentation

`tk.instrument(inst, f)` calls an instrument's `before(e)` and `after(e)` around every pass application, rule set,
lowering and stage while `f` runs. Instruments observe and may skip a pass; they never change the IR. The built-ins
(`tk.instruments`) are `trace` (the IR after each pass), `time`, `verify` (a verifier after each pass), `skip`, `only`
and `fuel` (bisection), so every compiler made of toolkit passes gets `-print-after-all`, `-time-passes`, `-verify-each`
and `-opt-bisect-limit`. `tk.stage(name, f)` makes code that is no pass (a parser, a hand-written lowering) a step and
an actor:

```js
const t = tk.instruments.time();
const measured = tk.instrument([t, tk.instruments.verify(tk.std.verifySSA)], () => select.run(mod.clone().apply(O1)));
t.print(); // peephole, fold, dce and select: runs, changes, time
```

### The checks mode

The toolkit can check its own use: with checks on, its objects are proxies that turn a misspelled or missing member
into an error naming what exists and the closest match, analysis results throw once their function has changed, and a
pass that reads an analysis it did not ask for in `.needs` gets an error. Checks never change what a pass computes,
only how early a mistake throws. They are off by default, because a proxy runs on every property read: in passes that
read many properties they cost several times the run time.

Turn them on to write or debug passes, and in tests:

- `TK_CHECKS=1` in the environment, or `globalThis.TK_CHECKS = true` before the toolkit loads; these two also cover
  `tk`, `tk.std` and `tk.frag`, which are made when the toolkit loads;
- `tk.checks(true)`, before the IRs, modules and passes to be checked are made: an object keeps the mode it was made
  in.

```js
tk.checks(true);
const Checked = tk.ir('checked').op('const', { attrs: { value: 'i32' } }).op('add', { args: 2 });
const cb = Checked.builder();
const one = cb.const(1);
// cb.ad(one, one); // TypeError: checked has no op 'ad': did you mean 'add'? (ops: const, add)
// one.vlaue; // TypeError: checked value %0 (const) has no 'vlaue': did you mean 'value'?
tk.checks(false);
```

Without checks, `cb.ad(one, one)` is JavaScript's own `TypeError` (not a function) and `one.vlaue` is `undefined`.
Some validation runs in both modes, once per creation or definition: a value's arguments and attributes, op and
attribute definitions, rule patterns, lowering cases.

### TypeScript

In TypeScript the IR is a type, grown by each `.op(…)` and `.use(…)`: keep the result of the chain
(`const Mini = tk.ir('mini')…`), and its builders and values are typed from it. A builder call with the wrong number
of arguments, an attribute of the wrong type or an op the IR does not have is a type error, `v.is('const')` narrows
`v` so that `v.value` is a number, and a pass, an analysis, a lowering or a stage graph carries the types of what it
works on. `ValueOf<typeof Mini>`, `ValueOfOp<typeof Mini, 'const'>`, `BuilderOfIR<typeof Mini>` and
`ModuleOf<typeof Mini>` name the IR's types:

```ts
import type { ValueOf, ValueOfOp } from '@go-go-golems/compiler-toolkit';

// a type guard: where it holds, v is a const and v.value a number
const isConst = (v: ValueOf<typeof Mini>): v is ValueOfOp<typeof Mini, 'const'> => v.is('const');
mod.fn('scale').values().filter(isConst).map(v => v.value); // [3]
// mod.fn('triple', ['x'], (b, x) => b.ret(b.mul(x, b.const('3')))); // type error: const's value is a number
```

[Section 18 of the guide](docs/guide.md#18-typescript) covers the rest: narrowing, fragments, and the types to name.

## Which gates and writes survive?

Two outputs of a circuit both need the same bit. One computes `a & b` and the other computes `b & a`.
A register also saves the bit for the next cycle, but nothing reads it. We want one AND gate, two
outputs and no register. How can a compiler tell which operations to keep?

This example uses the **workspace sources**. Save it separately as `gates.mjs` at the repository root
and run `node --conditions=ctk-source gates.mjs`. One call to `run` models one clock cycle.

```js
import { tk } from '@go-go-golems/compiler-toolkit';

const Circuit = tk.ir('circuit').use(tk.frag.cfg)
  .op('and', { args: 2, commutative: true, eval: ([a, b]) => a & b })
  .op('reg', { attrs: { key: 'str' }, eval: (_, { key }, m) => m.now[key] })
  .op('next', { args: 2, effect: 'write', into: 0, result: false,
    eval: ([, bit], _, m, v) => { m.next[v.arg(0).key] = bit } })
  .op('out', { args: 1, attrs: { pin: 'str' }, effect: 'write', result: false,
    eval: ([bit], { pin }, m) => { m.pins[pin] = bit } });

const mod = Circuit.module();
const step = mod.fn('step', ['a', 'b'], (b, x, y) => {
  const bit = b.and(x, y);
  b.out(bit, 'left');
  b.out(b.and(y, x), 'right');
  b.next(b.reg('unused'), bit);
  b.ret(bit);
});

function checkPins() {
  for (const x of [0, 1]) for (const y of [0, 1]) {
    const m = { now: { unused: 0 }, next: {}, pins: {} };
    mod.run('step', [x, y], m);
    if (m.pins.left !== (x & y) || m.pins.right !== (x & y)) throw Error('wrong pin');
  }
  console.log(['and', 'out', 'reg', 'next'].map(op => step.values(op).length));
}

checkPins();                         // [2, 2, 1, 1]
step.apply(tk.std.cse);
checkPins();                         // [1, 2, 1, 1]
step.apply(tk.std.sweep);
checkPins();                         // [1, 2, 0, 0]
```

The check compares the two visible pins with their specification on every possible input pair.
The four counts show how the implementation changes.

- **Share a value.** Common subexpression elimination (`cse`) can reuse the first AND because it
  executes before both uses and the operation declares that exchanging its inputs preserves its
  result. Neither write to an output pin can be shared.
- **Remove unobserved state.** The first argument of `next` identifies the register it writes.
  The declaration `into: 0` lets `sweep` discard that write if nothing live observes the register.
  An ordinary write such as `out` remains observable. Only declare `into` when the destination
  value identifies all reads that can observe the write.
- **Try a change.** Give `b.reg('unused')` a variable and pass that same value to both `next` and
  `b.ret` instead of returning `bit`. The return now observes the register. Both the register and
  its update survive the sweep, and the pin check still passes.

[Compile a four-bit counter](docs/circuits.md) to see how a single word becomes a list of wires
and how to compare the outputs over many cycles.

## Who runs the loop body?

Consider the sum of the first `n` entries of an array. The compiler constructs a load once.
The interpreter must execute it `n` times, including zero times when the array is empty.
A **region** gives an operation a body with local parameters. The operation decides when to
execute that body.

```text
prefix(n, t)                 visible in the function
  sum n
    body(i)                  i belongs to this body
      item = load t, i       t comes from the enclosing function
      yield item
  return the sum
```

The [runnable example](docs/guide.md#20-regions-types-and-text) builds this program, copies it
with `.same()`, specializes it for four entries and emits a JavaScript loop. The circuit example
and the sum use the same lowering and optimization passes. Sharing a gate and sharing an
array index both require the first result to be available wherever the second one is used.

## API overview

| Call | Makes | Its main members |
|---|---|---|
| `tk.ir(name)` | an IR | `op`, `use`, `extend`, `builder`, `module`, `eval`, `ops().get`, `ops().describe` |
| `IR.module()` | a module | `fn`, `fns`, `run`, `apply`, `clone`, `snapshot`, `diff`, `remove`, `size`, `meta` |
| `mod.fn(name, params, body, opts?)` | a function | `blocks`, `entry`, `params`, `block`, `values`, `size`, `addBlock`, `eraseAll`, `get`, `apply`, `graph`, `meta` |
| a builder (`body`'s `b`, `IR.builder()`) | values | one method per op, `block`, `at`, `before`, `current`, `loc`, `id` |
| a builder call | a value | `kind`, `args`, `arg`, `attrs`, `uses`, `is`, `pure`, `ref`, `named`, the mutations, `history`, `origin`, `trace` |
| `tk.fragment(name)` | a fragment | `op`, `builder`, `define` |
| `tk.frag` | the built-in fragments | `cfg`, `ssa`, `edges`, `machine`, `regions` |
| `tk.rules(name, IR)` | a rule set | `rule`, `match`, `when`, `to`, `rules().get`, `names`, `without`, `with` |
| `tk.pass(name)` | a pass | `each`, `run`, `module`, `rules`, `needs`, `params`, `with`, `controls`, `doc`, `help` |
| `tk.pipeline(name)` | an editable sequence of passes | `use`, `step`, `steps().get`, `derive`, `seal` |
| `tk.replay(input)` | checkpoints for a module and its pipeline | `run`, `clear` |
| `tk.analysis(name, f, { on })` | an analysis | used with `fn.get(analysis)` |
| `tk.seq`, `tk.fixpoint`, `tk.when`, `tk.choose`, `tk.ifChanged` | a combined pass | `applyTo` |
| `tk.emit(IR, name?)` | a structured text emitter | `op`, `declaring`, `inline`, `run` |
| `tk.lower(from, to, name?, options?)` | a lowering, optionally to several values per input | `op`, `same`, `params`, `run` |
| `tk.instrument(inst, f)`, `tk.stage(name, f)` | `f()`, instrumented; `f()` as a named step | |
| `tk.instruments` | the built-in instruments | `trace`, `time`, `verify`, `skip`, `only`, `fuel` |
| `tk.attr(name, { follows })` | a side table | `set`, `get`, `has`, `delete` |
| `tk.graph(name)` | a stage graph | `node`, `stages().get`, `stages().describe`, `get`, `set`, `invalidate`, `runs`, `names` |
| `tk.view.graph({ nodes, succ, entry })` | a graph view for `tk.std` | |
| `tk.std` | the standard library | `fold`, `dce`, `verifySSA`, `ssaBuilder`, `liveness`, `depthFirst`, `dominators`, `loops`, `scc`, `dataflow`, `asm` |
| `tk.lattice` | lattices for `dataflow` | `sets`, `constants`, `TOP` |
| `tk.regs` | a `WeakMap` from values to physical registers, read by `v.reg` | |
| `tk.checks(on?)` | the checks mode | |
| `tk.TkError` | the toolkit's error class | |

## Source layout

| File | What it holds |
|---|---|
| [`src/index.ts`](src/index.ts) | the `tk` namespace, and the exported classes and types |
| `src/types.ts` | the types an IR carries: its shape, typed builders and values, op specs (nothing at run time) |
| [`src/ir.ts`](src/ir.ts) | IRs, operations and fragments |
| [`src/builder.ts`](src/builder.ts), [`src/cursor.ts`](src/cursor.ts) | operand checking and insertion positions |
| [`src/value.ts`](src/value.ts), [`src/function.ts`](src/function.ts) | values, mutations, provenance, blocks, functions, modules and cached analyses |
| [`src/collection.ts`](src/collection.ts), [`src/docs.ts`](src/docs.ts) | ordered views, documentation and typed parameter controls |
| `src/frag.ts` | the fragments `cfg`, `ssa`, `edges` and `machine` |
| `src/rules.ts` | patterns, rule sets, the greedy driver |
| `src/pass.ts` | passes, analyses, `seq`, `fixpoint`, `when`, `choose`, `ifChanged` |
| `src/instrument.ts` | `tk.instrument`, `tk.stage`, the step every pass, lowering and stage runs through, and `tk.instruments` |
| `src/lower.ts` | lowering between IRs |
| [`src/stages.ts`](src/stages.ts) | stage handles, lazy evaluation and invalidation |
| [`src/plan.ts`](src/plan.ts), [`src/replay.ts`](src/replay.ts) | editable pass occurrences and checkpoint reuse |
| [`src/std/ssa.ts`](src/std/ssa.ts), [`src/std/liveness.ts`](src/std/liveness.ts) | SSA construction and repair, live values at block boundaries |
| `src/data.ts` | `tk.attr` |
| `src/context.ts` | the current actor (the pass, rule or lowering running), which every mutation records |
| `src/diag.ts` | errors, "did you mean", the checks switch (`tk.checks`, `TK_CHECKS`) and the strict proxy |
| `src/std/graph.ts` | `depthFirst`, `dominators`, `loops`, `scc` |
| `src/std/dataflow.ts` | the worklist solver |
| `src/std/lattice.ts` | `sets`, `constants` |
| `src/std/passes.ts` | `fold`, `dce`, `sweep`, `cse`, `hoist`, `verifySSA` |
| `src/std/asm.ts` | assembly text from a machine IR, with traceable lines |
| `dist/` | built by `npm run build` (and before packing): the JavaScript and the declarations; not in git |
| `test/examples.test.ts` | the design doc's examples, as tests |
| `test/more.test.ts` | errors a pass author meets, regressions, and 300 random programs through optimization and lowering |
| `test/blocks.test.ts` | editing existing functions: builders on them, adding, removing and ordering blocks, `moveTo`, `setAttr` |
| `test/instrument.test.ts` | instruments: the events, skipping, `ifChanged`, and each built-in |
| `test/circuits.test.ts` | a small hardware compiler: commutative patterns, `sweep`, `cse`, lowerings from words to bits |
| `test/types.test.ts` | what the types say: typed builders and values, narrowing, fragments, passes, lowerings, stage graphs |
| `scripts/quickjs-check.mjs` | the tests under QuickJS |
| `scripts/checks-cost.bench.ts` | what the checks mode costs |
| `scripts/doc-outputs.ts` | the design doc's example 14 listings |
| `tsconfig.json`, `tsconfig.build.json`, `tsconfig.dist.json` | the type check of everything; the build; the tests checked against `dist/` |
| `docs/guide.md` | the manual |
| `docs/circuits.md` | how to build a hardware compiler with the toolkit |
| `docs/design.md` | the design document |

## Testing

The commands below describe the package scripts, run from `packages/toolkit`. For a repository change, use Gate at the root. See which checks apply with `npm run -s gate -- plan test --base origin/main`.

- **node:** `npm test`, with node 22.18 or later (the tests run the TypeScript sources with node's type stripping).
  It type-checks the sources, tests and scripts (`npm run check`), then runs every test twice on the sources: with
  checks off, then with `TK_CHECKS=1`. Both runs must end with `fail 0`. One file in one mode:
  `TK_CHECKS=1 node --conditions=ctk-source --test test/more.test.ts`.
- **the built package:** `npm run test:dist` builds `dist/`, type-checks the tests against its declarations (as a user
  of the package sees them), and runs the tests on its JavaScript, checks off and on.
- **QuickJS**, the JavaScript engine the toolkit also runs under on an ESP32-P4:

  ```sh
  QJS_STACK=57344 QJS=/path/to/qjs-run npm run test:quickjs
  ```

  `QJS` is a host QuickJS runner that evaluates one plain script; gb-riscv32 builds one (`build/qjs/qjs-run`) over
  the QuickJS its P4 firmware embeds. `QJS_STACK=57344` limits the JavaScript stack to the P4's 56 KB. The script bundles each test file with the toolkit and runs it with checks off
  and on; every run must print `failed 0`, and the script exits 1 otherwise. This QuickJS has no `structuredClone`
  and no `Array.prototype.at`: the toolkit and its tests do not use them.

## Status

The API can change between 0.x minor versions. The [manual](docs/guide.md) describes the sources in this checkout.

**Unreleased changes.** Shared operations copy nested bodies through `.same()`. A lowering case receives an `inner` argument for lowering bodies. The [guide](docs/guide.md#20-regions-types-and-text) covers result types, hoisting and structured text emission.

`eval` receives the value as its fourth argument. Ops can be `commutative` (rules match both orders) and can name the object of their effect (`into`). `tk.std.cse` and `tk.std.sweep` are new. A lowering made with `{ many: true }` turns a value into a list of values, and `.same(...)` copies ops that both IRs have. A stage with `{ same }` can keep its old value. See [Compiling circuits](docs/circuits.md).

Two mistakes are errors now. An op cannot be called like a method of the builder (`at`, `before`, `block`, `id`, `loc`,
`origin`), because `b.before(…)` would not make it: rename the op. And `tk.fixpoint(a, b)`, which never ran `b`, asks for
`tk.fixpoint(tk.seq(a, b))`.

Replace `pass.about(text)` with `pass.doc({ summary: text })` and read `pass.help().summary` in place of `pass.text`. Pipeline builders mutate. Derive a preset before editing it, assign IDs with `step(id, pass)` and select the occurrence to edit with `plan.steps().get(id)`. Replay uses those IDs. See [pipeline editing](docs/guide.md#8-combining-passes) and [API design](docs/api-design.md).

**Version 0.3.** `Value.uses` can appear in any creation order and `Block.preds` can appear in any block order. Changing only a terminator's operands or attributes leaves `cfgRevision` unchanged. See [analysis caching](docs/guide.md#9-analyses-and-the-revision-cache).

The standard library includes [SSA construction and repair](docs/guide.md#construct-and-repair-ssa-variables). Register allocation lives in individual backends. The equality saturation example is a separate application in the repository.

The toolkit started in [compiler-workbench](https://github.com/wesen/2026-11-24--compiler-workbench). One of its first applications was the [Game Boy to RV32 compiler](https://github.com/wesen/2026-12-04--gb-riscv32), now in `apps/gb` in this repository.

## Releasing

1. Bump `version` in `package.json` and commit; tag it `vX.Y.Z` and push the tag.
2. Run the workflow **publish-npm** (Actions, `workflow_dispatch`) with `dry_run` on, read what it would publish,
   then again with `dry_run` off. It runs the tests first (on the sources and on `dist/`), builds the package
   (`prepack`), and publishes with npm provenance through trusted publishing, so no npm token is stored in the
   repository.

## License

[MIT license](LICENSE)

## Further reading

- [The guide](docs/guide.md), the toolkit's manual: each part of the toolkit by task, with runnable examples, and a
  reference of every public function and option.
- [Compiling circuits](docs/circuits.md) builds a small hardware compiler: words, a pass for clock enables, a lowering to
  gates, and a check after every pass.
- [The design doc](docs/design.md) presents the API in fourteen examples, from simple to complex, with the reasons for each decision.
- [API design](docs/api-design.md) demonstrates composing, documenting and inspecting a compiler.
- [Optimization studies](docs/optimization-studies.md) explains how to compare pass activity and replay across modules.
