# The toolkit guide

This is the toolkit's manual. It is organised by task: each section explains one part of the
toolkit and shows it in examples that run against the current code, and section 19 lists every public function
and option. For a short introduction, read [the README](../README.md) first. For the reasons behind the design, read
[the design doc](design.md).

For examples that combine these APIs into a compiler, see [API design](api-design.md). To measure the effect of a pass or compare a derived pipeline, see [Optimization studies](optimization-studies.md).

## Contents

1. [Setting up](#1-setting-up)
2. [Defining an IR and its ops](#2-defining-an-ir-and-its-ops)
3. [Fragments](#3-fragments)
4. [Building functions](#4-building-functions)
5. [Values and the mutations](#5-values-and-the-mutations)
6. [Passes](#6-passes)
7. [Rewrite rules](#7-rewrite-rules)
8. [Combining passes](#8-combining-passes)
9. [Analyses and the revision cache](#9-analyses-and-the-revision-cache)
10. [Lowering to a machine IR](#10-lowering-to-a-machine-ir)
11. [The standard library](#11-the-standard-library)
12. [Modules, snapshots, diffs and side tables](#12-modules-snapshots-diffs-and-side-tables)
13. [Provenance and traces](#13-provenance-and-traces)
14. [Instrumentation](#14-instrumentation)
15. [The stage graph](#15-the-stage-graph)
16. [The checks mode](#16-the-checks-mode)
17. [Running under QuickJS](#17-running-under-quickjs)
18. [TypeScript](#18-typescript)
19. [Reference](#19-reference)
20. [Regions, types and text](#20-regions-types-and-text)

## 1. Setting up

The toolkit is written in TypeScript and has no dependencies. Its package holds the JavaScript it compiles to (ES
modules) with type declarations, so it is used the same way from JavaScript and from TypeScript; section 18 is about
what the types add. It runs under node 22 or later, and under QuickJS (section 17). Install it with
`npm install @go-go-golems/compiler-toolkit` and import it:

```js
import { tk } from '@go-go-golems/compiler-toolkit';
```

`tk` is the whole API. The module also exports `TkError`, the class of the toolkit's own errors, the classes `IR`,
`Fragment`, `Module`, `Fn`, `Block`, `Value` and `Builder` (for `instanceof`; they are made through `tk`, never with
`new`), and, for TypeScript, the types of section 18.

To use the examples in a repository checkout, run `npm ci` once at the root with Node.js 22.18 or newer. Save the code in an `.mjs` file at the root and run `node --conditions=ctk-source example.mjs`, replacing `example.mjs` with your filename.

The examples of this guide are JavaScript. In a TypeScript file most of them type-check as they are; section 18 shows
the few places where TypeScript code is written differently.

Each section of this guide is one program: its examples run in order and build on each other. Every section also
starts from the definitions marked `// used in the rest of this guide`, which are given once, where they are
explained. The first of them is the running example: `Mini`, a small IR with control flow and phis, and `sum`, which
builds a loop that adds the numbers below `n`.

```js
// used in the rest of this guide
const Mini = tk.ir('mini')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) })
  .op('shl', { args: 2, eval: ([a, b]) => a << b })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) })
  .op('load', { args: 1, effect: 'read', eval: ([p], _, ctx) => ctx.mem[p] ?? 0 })
  .op('store', { args: 2, effect: 'write', result: false, eval: ([p, x], _, ctx) => void (ctx.mem[p] = x) });

/** sum(n) = 0 + 1 + … + (n - 1), as a loop */
function sum(mod) {
  return mod.fn('sum', ['n'], (b, n) => {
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
}
```

```js
const mod = Mini.module();
sum(mod);
mod.run('sum', [10]); // 45
mod.fn('sum').print();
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

## 2. Defining an IR and its ops

`tk.ir(name)` makes an IR, and `.op(name, spec)` adds an op to it. An op name is an identifier (letters, digits, `_`
and `.`), and an IR defines each name once; `.extend(name, fields)` adds to an op that exists (section 3). The spec's
fields:

| Field | Meaning |
|---|---|
| `args` | the number of arguments, or `'*'` for any number; default 0 |
| `attrs` | `{ name: type }`: the op's attributes and their types; a trailing `?` on the type makes one optional |
| `eval(args, attrs, ctx, v, bodies)` | the op's meaning: its result from its arguments' values, its attributes, and a context the caller passes; `v` is the value itself and `bodies` are its executable regions |
| `effect` | any truthy value (`'read'`, `'write'`, `'call'`): the op has a side effect, so `dce` keeps it and `fold` leaves it |
| `into` | the index of the argument that names the object the effect is on (a register, a local slot): `sweep` keeps the value only while something reads that object (section 11) |
| `regions` | a function returning the parameter types of each nested body ([section 20](#20-regions-types-and-text)) |
| `type` | the result type or a function of the fully built value |
| `ambient` | prevent constant evaluation when the result depends on external data |
| `speculate`, `runs` | restrict code motion or guarantee execution of the bodies |
| `commutative` | `true`, for an op with two arguments that may be exchanged: a rule's pattern matches both orders (section 7), and `cse` takes both as equal (section 11) |
| `terminator` | `true`: the op ends a block |
| `control(args, targets, ctx, value)` | for a terminator: where execution goes (a block, an edge index, or `{ ret: value }`) |
| `result` | whether a value of the op defines a result: `false`, or a function of the attributes, for one that defines none (a store); such values take no id. Default: `true`, except for terminators |
| `constant` | `true`: this is the IR's constant op, which `fold` builds; an op named `const` with no arguments and a value attribute, optionally followed by `type`, is found without it |
| `format(value)` | the text after `%id =` when a value of a function prints |
| `asm` | an assembly template, or an array of them, for `tk.std.asm` (section 10) |

Any other field stays on the op's spec for your own use: `v.spec.cost` reads a `cost` field.

Each attribute also becomes a getter on the op's values (`v.value`), so an attribute may not be named like a value
member: `name`, `args`, `uses`, `block`, `loc`, `kind` and the others listed in section 5 are refused.

The attribute types:

| Type | Values |
|---|---|
| `i32` | integers from -2<sup>31</sup> to 2<sup>32</sup> - 1 (signed or unsigned 32-bit) |
| `i12`, `i8` | signed integers that fit in 12 or 8 bits |
| `u16`, `u8`, `u5` | unsigned integers that fit in 16, 8 or 5 bits |
| `int` | any integer |
| `num` | any number |
| `str` | a string |
| `bool` | a boolean |
| `any` | anything |

An IR without blocks builds free expressions. `IR.builder()` gives a builder whose methods are the IR's ops, and a
builder call takes the argument values first, then the attributes, either in declaration order or as one object.
`IR.eval(v, ctx)` evaluates an expression with the ops' `eval` lambdas.

```js
const Arith = tk.ir('arith')
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) })
  .op('clamp', {
    args: 1,
    attrs: { lo: 'i32', hi: 'i32?' },
    eval: ([x], { lo, hi }) => Math.max(lo, hi === undefined ? x : Math.min(x, hi)),
  });
Arith.complete().map(op => op.name); // ['const', 'add', 'mul', 'clamp']

const b = Arith.builder();
const e = b.add(b.const(2), b.mul(b.const(3), b.const(4)));
String(e); // 'add(const 2, mul(const 3, const 4))'
Arith.eval(e); // 14
String(b.clamp(e, 0, 10)); // 'clamp(add(const 2, mul(const 3, const 4)), 0, 10)'
Arith.eval(b.clamp(e, { lo: 0, hi: 10 })); // 10
Arith.eval(b.clamp(e, { lo: 20 })); // 20
```

The context is whatever the caller passes; an op reads inputs or writes effects through it:

```js
const Calc = tk.ir('calc')
  .op('num', { attrs: { value: 'num' }, eval: (_, { value }) => value })
  .op('input', { attrs: { key: 'str' }, eval: (_, { key }, ctx) => ctx[key] })
  .op('add', { args: 2, eval: ([a, b]) => a + b });
const c = Calc.builder();
Calc.eval(c.add(c.input('x'), c.num(0.5)), { x: 2 }); // 2.5
```

The fourth parameter is the value that is being computed. An op needs it when its meaning depends on what it is connected
to, and not only on the numbers that arrive. Here `next` writes the register that its first argument reads, so the name of
the register is written in one place only. A run of the function is one step of a machine:

```js
const Step = tk.ir('step').use(tk.frag.cfg)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('reg', { attrs: { reg: 'str' }, eval: (_, { reg }, m) => m.now[reg] ?? 0 })
  .op('next', { args: 2, effect: 'write', into: 0, result: false, eval: ([, d], _, m, v) => { m.next[v.arg(0).reg] = d; } })
  .op('add', { args: 2, commutative: true, eval: ([x, y]) => (x + y) | 0 });
const machine = Step.module();
machine.fn('step', [], b => {
  const n = b.reg('n');
  b.next(n, b.add(b.const(3), n));
  b.ret(n);
});
const m = { now: {}, next: {} };
for (let i = 0; i < 4; i++) { machine.run('step', [], m); m.now = { ...m.next }; }
m.now; // { n: 12 }
```

`v.apply(pass)` runs a pass on the expression `v` is the root of, and returns the root afterwards, which may be a new
value:

```js
const f = Arith.builder();
const root = f.add(f.const(2), f.mul(f.const(3), f.const(4)));
const folded = root.apply(tk.seq(tk.std.fold, tk.std.dce));
String(folded); // 'const 14'
root.erased; // true: fold replaced it
```

A builder's values form one graph, and a pass sees all of it. Build each expression you will optimize with its own
builder: `dce` keeps the root it is applied to, but erases every other unused value of the graph.

```js
const g = Arith.builder();
const p = g.add(g.const(1), g.const(2));
const q = g.mul(g.const(3), g.const(4));
p.apply(tk.std.dce);
q.erased; // true: q was an unused value of p's graph
```

Mistakes are reported where they are made. Misuse of the API is a `TypeError`; a request the IR's state does not
allow is a `TkError`:

```js
b.add(e); // TypeError: add takes 2 args, got 1
b.const('7'); // TypeError: const.value is i32, got the string '7'
b.const({ vlaue: 7 }); // TypeError: const has no attr 'vlaue': did you mean 'value'? (attrs: value)
b.clamp(e); // TypeError: clamp needs attr 'lo' (i32)
Arith.builder().add(e, e); // TkError: %4 (add) belongs to another builder
Arith.op('add', { args: 2 }); // TypeError: arith already has op 'add': use .extend('add', { … })
tk.ir('t').op('k', { attrs: { uses: 'int' } }); // TypeError: op k: attr 'uses' would hide the value member 'uses'
tk.ir('t').op('k', { attrs: { v: 'int32' } }); // TypeError: op k: attr 'v' has unknown type 'int32': did you mean 'i32'? (types: i32, i12, i8, u8, u5, u16, int, num, str, bool, any)
```

## 3. Fragments

A fragment adds to an IR: ops (`define`), members of its values (`op`), and methods of its builders (`builder`). The
toolkit's own control flow comes from fragments, and `IR.use(...fragments)` applies them.

### Control flow and SSA: `tk.frag.cfg` and `tk.frag.ssa`

`tk.frag.cfg` gives an IR blocks and three terminators. On a builder they are `b.br(block)`, `b.cbr(cond, then,
else)` and `b.ret(value)`; each returns the builder, so `b.br(head).at(head)` reads in order. Their `control` lambdas
drive `module.run`: `br` goes to its block, `cbr` to the first block when the condition is truthy and to the second
otherwise, and `ret` returns.

`tk.frag.ssa` adds `phi`. `b.phi()` makes a phi after the phis of the current block, and `phi.incoming(block, value)`
adds the value that arrives from a predecessor block; it returns the phi, so the inputs chain. `sum` in section 1 uses
both fragments.

### Block parameters: `tk.frag.edges`

`tk.frag.edges` gives blocks parameters instead of phis, as MLIR, Cranelift and the book's Host IR have them.
`b.params(block, n)` makes `n` parameters of a block (`arg` values), and every terminator passes arguments along each
of its edges. An edge is written `block.to(...args)`. The terminators:

| Builder call | Meaning |
|---|---|
| `b.jump(edge)` | go to the edge's block |
| `b.br(cond, then, otherwise, hint?)` | the first edge when `cond` is truthy, else the second; `hint` is an attribute of any value |
| `b.switch(x, [[k, edge], …], dflt)` | the edge of the first case whose `k` equals `x`, else `dflt` |
| `b.ret(...values)` | return the first value (or nothing) |
| `b.trap()` | stop: running it throws `TkError: trap` |
| `b.branch(kind, own, edges, attrs?)` | a terminator of the IR's own: the op `kind` (a terminator with `args: '*'`), its own operands, an edge per target |

Edge arguments are ordinary uses of the terminator, after its own operands. Use lists, `replaceWith` and the
interpreter therefore need nothing special for them. On a terminator, `t.own` lists its own operands, `t.edges` its
edges as `{ block, args }`, and `t.setEdge(k, edge)` redirects edge `k` (section 5).

```js
// used in the rest of this guide
const H = tk.ir('h')
  .use(tk.frag.edges)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) })
  .op('call', { args: '*', attrs: { f: 'str', void: 'bool?' }, effect: 'call', result: a => !a.void, eval: () => 0 });

/** sum(n) with block parameters instead of phis */
function hsum(mod) {
  return mod.fn('sum', ['n'], (b, n) => {
    const head = b.block('head'), body = b.block('body'), exit = b.block('exit');
    const [i, s] = b.params(head, 2), [r] = b.params(exit, 1);
    const zero = b.const(0);
    b.jump(head.to(zero, zero)).at(head);
    b.br(b.lt(i, n), body.to(), exit.to(s)).at(body);
    b.jump(head.to(b.add(i, b.const(1)), b.add(s, i))).at(exit);
    b.ret(r);
  });
}
```

```js
const hm = H.module();
hsum(hm).print();
hm.run('sum', [10]); // 45
const t = hm.fn('sum').block('head').terminator;
t.own.map(v => v.ref); // ['%5']
t.edges.map(e => `${e.block.name}(${e.args.map(a => a.ref).join(', ')})`); // ['body()', 'exit(%2)']
```

```text
fn sum(%n) {
  entry:
    %4 = const 0
    jump head(%4, %4)
  head:
    %1 = arg
    %2 = arg
    %5 = lt %1, %n
    br %5, body(), exit(%2)
  body:
    %6 = const 1
    %7 = add %1, %6
    %8 = add %2, %1
    jump head(%7, %8)
  exit:
    %3 = arg
    ret %3
}
```

A machine IR often branches on a comparison of two registers (RISC-V's `blt a, b`, x86's `cmp` and `jl`), which
`br`'s single condition cannot say. Define the terminator as an op with `args: '*'`, `terminator: true` and a
`control` that returns the index of the edge taken, and build it with `b.branch(kind, own, edges, attrs?)`. Its own
operands come first, then each edge's arguments; `own`, `edges` and `setEdge` work on it as on the built-in ones:

```js
const C = tk.ir('c')
  .use(tk.frag.edges)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('blt', { args: '*', terminator: true, control: ([a, b]) => (a < b ? 0 : 1) });
const cm = C.module();
const count = cm.fn('count', ['n'], (b, n) => {
  const head = b.block('head'), exit = b.block('exit');
  const [i] = b.params(head, 1);
  b.jump(head.to(b.const(0))).at(head);
  const i1 = b.add(i, b.const(1));
  b.branch('blt', [i1, n], [head.to(i1), exit.to()]).at(exit);
  b.ret(i1);
});
cm.run('count', [5]); // 5
String(count.block('head').terminator); // 'blt %4, %n, head(%4), exit()'
```

`switch` takes its cases as pairs, and the `call` op above has a result only when its `void` attribute is not set:

```js
hm.fn('pick', ['x'], (b, x) => {
  const a = b.block('a'), c = b.block('c'), d = b.block('d');
  b.switch(x, [[0, a.to()], [1, c.to(x)]], d.to()).at(a);
  b.call(x, { f: 'log', void: true });
  b.ret(b.const(7)).at(c);
  const [y] = b.params(c, 1);
  b.ret(y).at(d);
  b.trap();
}).print();
[hm.run('pick', [0]), hm.run('pick', [1])]; // [7, 1]
hm.run('pick', [5]); // TkError: trap
```

```text
fn pick(%x) {
  entry:
    switch %x [0 -> a(), 1 -> c(%x)], d()
  a:
    call %x, f="log", void=true
    %1 = const 7
    ret %1
  c:
    %2 = arg
    ret %2
  d:
    trap
}
```

### Machine IRs: `tk.frag.machine`

`tk.frag.machine` is for IRs whose ops are machine instructions. A value's `reg` is the register it is in: what
`tk.regs` (a `WeakMap` a register allocator fills) says for it, else its virtual name. The fragment also puts
assembly templates for `br`, `cbr` and `ret` in the IR's `machine.asm` table, which `tk.std.asm` uses for ops without
an `asm` of their own (section 10).

```js
const M = tk.ir('m')
  .use(tk.frag.cfg, tk.frag.machine)
  .op('li', { attrs: { imm: 'i32' }, asm: 'li {d}, {imm}', eval: (_, { imm }) => imm })
  .op('add', { args: 2, asm: 'add {d}, {0}, {1}', eval: ([a, b]) => (a + b) | 0 });
const mm = M.module();
const inc = mm.fn('inc', ['x'], (b, x) => b.ret(b.add(x, b.li(1))));
tk.std.asm(mm).print();
tk.regs.set(inc.params[0], 'a0').set(inc.values('add')[0], 'a0').set(inc.values('li')[0], 't0');
tk.std.asm(mm).print();
```

```text
inc:
.entry:
  li %1, 1
  add %2, %x, %1
  mv a0, %2
  ret
inc:
.entry:
  li t0, 1
  add a0, a0, t0
  mv a0, a0
  ret
```

### Your own fragments

`tk.fragment(name)` makes a fragment. `.op({ … })` adds members (methods, getters) to values, with `this` the value;
`.builder({ … })` adds methods to builders, with `this` the builder; `.define(ir => …)` runs once on each IR that uses
the fragment, which is how `cfg` adds its ops. `IR.use(fragment)` applies a fragment to every op of the IR, and
`IR.extend(names, x)` applies a fragment, or plain spec fields, to some ops only. Values that exist already see the
new members.

```js
const commutative = tk.fragment('commutative').op({
  canonicalize() {
    if (this.arg(0).is('const') && !this.arg(1).is('const')) this.swapArgs();
  },
});
const cost = tk.fragment('cost').op({
  get cost() {
    return this.spec.cost ?? 1;
  },
});
Mini.extend(['add', 'mul'], commutative).extend('mul', { cost: 3 }).use(cost);

const forRange = tk.fragment('for-range').builder({
  forRange(n, init, body) {
    const from = this.current, head = this.block(), loop = this.block(), exit = this.block();
    const zero = this.const(0);
    this.br(head).at(head);
    const i = this.phi(), acc = init.map(() => this.phi());
    this.cbr(this.lt(i, n), loop, exit).at(loop);
    const next = body(this, i, acc);
    const i1 = this.add(i, this.const(1));
    this.br(head).at(exit);
    i.incoming(from, zero).incoming(loop, i1);
    acc.forEach((p, k) => p.incoming(from, init[k]).incoming(loop, next[k]));
    return acc;
  },
});
Mini.use(forRange);

const mod = Mini.module();
mod.fn('sum', ['n'], (b, n) => b.ret(b.forRange(n, [b.const(0)], (b, i, [s]) => [b.add(s, i)])[0]));
mod.run('sum', [10]); // 45

const canon = tk.pass('canon').each(v => 'canonicalize' in v && v.canonicalize());
const tf = mod.fn('t', ['a'], (b, a) => b.ret(b.mul(b.const(5), a))).apply(canon);
const m = tf.values('mul')[0];
String(m); // '%2 = mul %a, %1'
m.cost; // 3
m.history(); // ['created by build', 'canon: args swapped']
```

A builder's methods come in three layers. The builder's own (`at`, `block`, `loc`, …) are at the bottom and cannot be
hidden: an op with one of their names gets no builder method. Each op's method is above them, and the fragments'
builder methods are on top, so a fragment's method replaces an op's method of the same name (this is how
`tk.frag.edges` gives `br` its edges).

## 4. Building functions

A module holds functions. `mod.fn(name, params, body, opts)` defines one: `params` names its parameters (`null` for an
unnamed one), and `body(b, ...params)` builds it with a builder placed in the entry block. `mod.fn(name)` finds a
function again. The options are for importers: `entry` names the entry block, and `ids` gives the parameters' ids.

The builder adds each value at the end of its current block. `b.current` is that block and `b.entry` the entry block;
`b.block(name)` makes a new block without moving there, and `b.at(block)` moves to the end of a block. `b.before(v)`
inserts before a value instead. Otherwise a phi goes after the block's phis and a block parameter after its
parameters, wherever the builder is in the block. `mod.run(name, args, ctx)` runs a function, and passes `ctx` to
every `eval` and `control` lambda.

```js
const mod = Mini.module();
const poke = mod.fn('poke', ['p', 'x'], (b, p, x) => {
  b.store(p, b.add(x, b.const(1)));
  b.ret(b.load(p));
});
poke.print();
const ctx = { mem: [] };
mod.run('poke', [4, 41], ctx); // 42
ctx.mem[4]; // 42
```

```text
fn poke(%p, %x) {
  entry:
    %2 = const 1
    %3 = add %x, %2
    store %p, %3
    %4 = load %p
    ret %4
}
```

The `store` has no `%id =`: its op says `result: false`. A value that defines a result takes the next id, in creation
order from 0, parameters first; `v.named(name)` gives it a name, which prints instead of the id.

A block ends at its terminator, and building past one is an error. Blocks are named `b1`, `b2`, … by default, and a
name already taken gets a `'`:

```js
mod.fn('bad', [], b => {
  b.ret(b.const(1));
  b.const(2); // TkError: block entry already ends with ret: b.at(another block) first
});
const order = mod.fn('order', ['x'], (b, x) => {
  const y = b.mul(x, b.const(2));
  b.before(y).const(1).named('one');
  b.at(b.current).ret(y);
});
order.entry.values().map(String); // ['%1 = const 2', '%one = const 1', '%2 = mul %x, %1', 'ret %2']
order.addBlock().name; // 'b1'
order.addBlock('entry').name; // "entry'"
```

An importer that reads another IR keeps its numbering: `b.id(n)` gives the next value the id `n`. Explicit ids do not
move the counter, `f.nextId`, so an importer that numbers some values should number all of them, or set `f.nextId`
past the largest id it read.

```js
const imp = mod.fn(
  'imported',
  [null],
  (b, p) => {
    const k = b.id(10).const(5);
    b.ret(b.id(11).add(p, k));
  },
  { entry: 'start', ids: [7] },
);
imp.print();
imp.nextId; // 0
```

```text
fn imported(%7) {
  start:
    %10 = const 5
    %11 = add %7, %10
    ret %11
}
```

`b.loc(where, text)` sets the source position of the values built next, and `b.loc(null)` forgets it. A position shows
at the end of a value's trace (section 13). `b.origin(...values)` sets what the values built next are made from, and
`b.origin()` forgets it: a pass that rebuilds part of a function with `fn.builder(…)` instead of `replaceWith` names, for
each new value, the old values it stands for, so their traces still reach the source.

```js
const located = mod.fn('located', ['x'], (b, x) => {
  b.loc('f.js:1', 'let y = x + 1');
  const y = b.add(x, b.const(1));
  b.loc(null);
  b.ret(y);
});
located.values('add')[0].loc.where; // 'f.js:1'
located.entry.terminator.loc; // null
```

An op with a `format` prints itself:

```js
const Fmt = tk.ir('fmt')
  .use(tk.frag.cfg)
  .op('ld', { args: 1, attrs: { off: 'int' }, format: v => `ld ${v.off}(${v.arg(0).ref})` });
Fmt.module().fn('f', ['p'], (b, p) => b.ret(b.ld(p, 4))).print();
```

```text
fn f(%p) {
  entry:
    %1 = ld 4(%p)
    ret %1
}
```

`f.meta` and `mod.meta` hold whatever a frontend wants to keep about a function or a module (a return count, flags,
globals). They are plain data, and `mod.clone()` copies them.

## 5. Values and the mutations

A value is an instance of an op. What it has:

| Member | What it is |
|---|---|
| `kind`, `op`, `spec`, `ir` | the op's name, the op, its spec, its IR |
| `args`, `arg(i)` | the argument values; `arg(i)` throws for an index out of range |
| `attrs`, and one getter per attribute | the attributes: `v.attrs.value`, or `v.value` |
| `uses` | the values that use this one, in no particular order (a value used twice by one user is listed twice; since 0.3.0 removing a use moves the last one into its place, so the order is not the order the uses were made in) |
| `block`, `fn` | where it is |
| `next` | the value after it in its block (`null` for the last, or outside a block); a builder at `v.next` inserts right after `v` (0.3.0) |
| `id`, `name`, `ref` | its number (`null` without a result), its name, and how it prints as an argument (`%name`, `%id`, or the op name without a result) |
| `hasResult` | whether it defines a result |
| `pure` | no effect, not a terminator, not a phi or block parameter: removable when unused, movable |
| `erased` | whether it has been erased |
| `is(kind, attrs?)` | its op is `kind` (and its attributes match); an unknown `kind` throws |
| `targets`, `incomingBlocks`, `edgeArgc`, `loc` | a terminator's blocks, a phi's predecessor blocks, the argument count of each edge (`tk.frag.edges`), the source position |

```js
const mod = Mini.module();
const f = sum(mod);
const i1 = f.values().find(v => v.name === 'i1');
[i1.kind, i1.ref, i1.id, i1.block.name]; // ['add', '%i1', 6, 'body']
i1.args.map(a => a.ref); // ['%i', '%5']
i1.arg(1).value; // 1
i1.uses.map(u => u.ref); // ['%i']
i1.arg(1).is('const', { value: 1 }); // true
i1.pure; // true
f.entry.terminator.hasResult; // false
i1.is('mull'); // TypeError: is('mull'): mini has no op 'mull': did you mean 'mul'?
```

A pass changes values in place, through a few mutations. Each one records the actor that made it (the pass running,
section 13) and increments the function's `revision` (section 9). Each one but `phi.incoming` also refuses to change a
read-only snapshot (section 12); `incoming` does not check that yet.

| Mutation | What it does |
|---|---|
| a builder call | creates a value |
| `v.replaceWith(x)` | every use of `v` reads `x` instead, then `v` is erased; `x` is a value, or a function `b => value` whose builder is placed before `v`; returns the replacement |
| `v.replaceUses(x)` | every use of `v` reads `x` instead; `v` stays, unused, for a later `dce` |
| `v.erase()` | removes a value nothing uses; it throws while uses remain |
| `fn.eraseAll(values)` | removes a set of values together: every use of each must be another of them; returns the count |
| `v.moveTo(block)` | moves a value to the end of a block of the same function, before its terminator |
| `v.setArg(i, x)` | argument `i` becomes `x` |
| `v.swapArgs()` | swaps the two arguments of a two-argument value |
| `phi.incoming(block, x)` | adds a phi input (`tk.frag.ssa`) |
| `t.setEdge(k, block.to(...args))` | points edge `k` of a terminator at another block, with new arguments (`tk.frag.edges`) |

`replaceWith` also moves a value's name to an unnamed replacement (a name belongs to what is computed), moves the
entries of side tables made with `{ follows: 'replace' }` (section 12), and keeps an expression's root up to date.
`v.named(name)` is not a mutation: it changes no revision.

`replaceWith` with a builder function, as a pass uses it:

```js
const scale = mod.fn('scale', ['x'], (b, x) => b.ret(b.add(b.mul(x, b.const(2)), b.const(0))));
const double = tk.pass('double').each(v => {
  if (v.is('mul') && v.arg(1).is('const', { value: 2 })) v.replaceWith(b => b.add(v.arg(0), v.arg(0)));
});
scale.apply(double).print();
const add = scale.values('add')[0];
add.history(); // ['created by double']
add.origin()[0].history(); // ['created by build', 'double: replaced by %5']
add.erase(); // TkError: cannot erase %5 (add): 1 use remains (%4 (add) in entry): replaceWith(…) first
```

```text
fn scale(%x) {
  entry:
    %1 = const 2
    %5 = add %x, %x
    %3 = const 0
    %4 = add %5, %3
    ret %4
}
```

`replaceUses` leaves the old value in place, which suits a pass that should not disturb the values it walks; `dce`
removes it later:

```js
const g = mod.fn('g', ['x', 'y'], (b, x, y) => b.ret(b.add(b.mul(x, y), b.mul(x, y))));
const [m1, m2] = g.values('mul');
m2.replaceUses(m1);
g.values('mul').length; // 2
m2.history(); // ['created by build', 'user: uses moved to %2']
g.apply(tk.std.dce).print();
```

```text
fn g(%x, %y) {
  entry:
    %2 = mul %x, %y
    %4 = add %2, %2
    ret %4
}
```

`dce` erases one unused value at a time, so it cannot erase values that only use each other, such as a loop's dead
accumulator: a phi and the add that feeds it back. `eraseAll` erases such a set at once:

```js
const h = sum(Mini.module());
const [i, s] = h.block('head').phis;
h.block('exit').terminator.setArg(0, i); // return i instead of s
h.apply(tk.std.dce);
h.values('phi').length; // 2: s and s1 use each other, so neither is unused
const s1 = h.values().find(v => v.name === 's1');
h.eraseAll([i]); // TkError: eraseAll: %i (phi) is used by %4 (lt), which is not erased with it
h.eraseAll([s, s1]); // 2
h.values('phi').length; // 1
h.module.run('sum', [10]); // 10
```

`setArg`, `swapArgs` and `setEdge`:

```js
const k = mod.fn('k', ['a'], (b, a) => b.ret(b.add(b.const(1), a)));
const plus = k.values('add')[0];
plus.swapArgs();
String(plus); // '%2 = add %a, %1'
plus.setArg(1, k.params[0]);
String(plus); // '%2 = add %a, %a'
plus.history(); // ['created by build', 'user: args swapped', 'user: arg 1 set to %a']

const hm = H.module();
const hf = hsum(hm);
const jump = hf.entry.terminator;
String(jump); // 'jump head(%4, %4)'
jump.setEdge(0, hf.block('exit').to(hf.params[0]));
String(jump); // 'jump exit(%n)'
hm.run('sum', [10]); // 10
jump.history(); // ['created by build', 'user: edge 0 set to exit']
```

## 6. Passes

A pass is a name and one body. The body's kind decides how it runs:

| Body | Runs |
|---|---|
| `.each((value, analyses) => …)` | on every value of each function, in order |
| `.run((fn, analyses) => …)` | once per function |
| `.module(module => …)` | once per module, for work across functions; applied to anything else, it throws |
| `.rules(...ruleSets)` | the rules, driven greedily until none fires (section 7) |

`.needs({ name: analysis })` names the analyses the body receives as its last argument; each is computed when the body
first reads it (section 9). `.doc({ summary: text })` describes the pass. A pass has one body: `.each`, `.run` and `.module`
throw if it has one already (`.rules` replaces it).

`.each` walks the values the function has when the walk starts and skips the ones erased meanwhile, so a value it
creates is not visited in the same walk. Run the pass again, or under `tk.fixpoint` (section 8), to reach those.

A pass applies to a module (`mod.apply(pass)`, each function in turn), to one function (`f.apply(pass)`), or to an
expression (`v.apply(pass)`). The first two return their target; `v.apply` returns the expression's root afterwards.
While a pass runs, every change records its name.

The loop-invariant code motion used in the rest of this guide:

```js
// used in the rest of this guide
const licm = tk.pass('licm')
  .doc({ summary: 'move loop-invariant pure values to the preheader' })
  .needs({ loops: tk.std.loops })
  .run((f, { loops }) => {
    for (const loop of loops.innermostFirst())
      if (loop.preheader)
        for (const v of loop.values())
          if (v.pure && v.args.every(a => !loop.contains(a))) v.moveTo(loop.preheader);
  });
```

```js
const mod = Mini.module();
const f = sum(mod);
f.apply(licm);
f.block('entry').values().map(String); // ['%1 = const 0', '%5 = const 1', 'br head']
mod.run('sum', [10]); // 45
f.values('const')[1].history(); // ['created by build', 'licm: moved to entry']
```

An `.each` pass, and a `.module` pass:

```js
const addZero = tk.pass('add-zero').each(v => {
  if (v.is('add') && v.arg(1).is('const', { value: 0 })) v.replaceWith(v.arg(0));
});
const g = mod.fn('g', ['a'], (b, a) => b.ret(b.add(a, b.const(0))));
g.apply(addZero).apply(tk.std.dce).print();

const dropScratch = tk.pass('drop-scratch').module(m => {
  for (const fn of m.fns) if (fn.name.startsWith('_')) m.remove(fn.name);
});
mod.fn('_tmp', [], b => b.ret(b.const(0)));
mod.apply(dropScratch).fns.map(fn => fn.name); // ['sum', 'g']
g.apply(dropScratch); // TypeError: pass drop-scratch works on a module, not on a Fn
tk.pass('empty').applyTo(mod); // TkError: pass empty has no body: give it .each(…), .run(…), .module(…) or .rules(…)
```

```text
fn g(%a) {
  entry:
    ret %a
}
```

## 7. Rewrite rules

A rule set holds rewrite rules over one IR: `tk.rules(name, IR)`, then for each rule `.rule(name)`,
`.match(pattern)`, optionally `.when(condition)`, and `.to(replacement)`. Rule names are unique within a set.

The pattern language:

- `op(p, …)` matches a value of that op whose arguments match the sub-patterns; the count must be the op's;
- a bare op name matches any value of that op, whatever its arguments;
- a bare other name binds any value; the same name twice must be the same value, and `_` matches anything;
- `op k`, for an op with exactly one attribute, matches a value whose attribute equals the number `k` (decimal or
  `0x` hex, possibly negative), and `op c` binds the attribute to the name `c`;
- `x@p`, an as-pattern, matches what the op pattern `p` matches and also binds the matched value to `x`, so a rule can
  read the attributes of the values it matched: `s@select(j@join(E, F))` binds the selection, the join and both
  inputs.

The arguments of an op declared `commutative: true` match in either order, at every depth of the pattern. The order as
written is tried first. If the rest of the pattern or the condition turns it down, the other order is tried, so one rule
is enough for `x and 1` and `1 and x`:

```js
const Logic = tk.ir('logic')
  .op('const', { attrs: { value: 'u8' }, eval: (_, { value }) => value })
  .op('in', { attrs: { pin: 'str' } })
  .op('and', { args: 2, commutative: true, eval: ([x, y]) => x & y })
  .op('not', { args: 1, eval: ([x]) => x ^ 1 });
const tidy = tk.pass('tidy').rules(tk.rules('tidy', Logic)
  .rule('and-one').match('and(x, const 1)').to(({ x }) => x)
  .rule('and-not').match('and(x, not(x))').to((_, b) => b.const(0)));
const lb = Logic.builder(), x = lb.in('x');
String(lb.and(lb.const(1), x).apply(tidy)); // 'in "x"'
const lc = Logic.builder(), y = lc.in('y');
String(lc.and(lc.not(y), y).apply(tidy)); // 'const 0'
```

The pattern is parsed against the IR when the rule is defined, so a misspelled op fails there. The condition and the
replacement receive the bindings, an object whose properties are the pattern's names; reading another name throws,
in both check modes. `.to((bindings, b, matched) => value)` returns the replacement: a bound value, or a value built
with `b`, a builder placed before the matched value. Returning nothing, `null` or the matched value itself means no
change. Both lambdas also receive the matched value itself, `.when((bindings, matched) => …)` as well: a pattern binds
an attribute only for an op with exactly one, so a rule over an op with several attributes reads them there.

The peephole rules used in the rest of this guide:

```js
// used in the rest of this guide
const isPow2 = c => c > 0 && (c & (c - 1)) === 0;
const peep = tk.rules('peephole', Mini)
  .rule('add-zero').match('add(x, const 0)').to(({ x }) => x)
  .rule('mul-one').match('mul(x, const 1)').to(({ x }) => x)
  .rule('mul-pow2').match('mul(x, const c)').when(({ c }) => isPow2(c))
    .to(({ x, c }, b) => b.shl(x, b.const(Math.log2(c))))
  .rule('const-right').match('add(const c, x)').when(({ x }) => !x.is('const'))
    .to(({ c, x }, b) => b.add(x, b.const(c)));
const peephole = tk.pass('peephole').rules(peep);
```

A rule over an op with two attributes reads them from the matched value. This one merges two clamps: the outer clamp,
applied to the limits of the inner one, gives the limits of the result.

```js
const R = tk.ir('r').use(tk.frag.cfg)
  .op('clamp', { args: 1, attrs: { lo: 'i32', hi: 'i32' }, eval: ([x], { lo, hi }) => Math.max(lo, Math.min(x, hi)) });
const narrow = tk.rules('narrow', R)
  .rule('clamp-clamp').match('clamp(clamp(x))')
  .to(({ x }, b, v) => {
    const outer = n => Math.max(v.lo, Math.min(n, v.hi));
    return b.clamp(x, { lo: outer(v.arg(0).lo), hi: outer(v.arg(0).hi) });
  });
const rm = R.module();
rm.fn('f', ['x'], (b, x) => b.ret(b.clamp(b.clamp(x, { lo: 0, hi: 10 }), { lo: 5, hi: 20 })));
rm.apply(tk.seq(tk.pass('narrow').rules(narrow), tk.std.dce));
String(rm.fn('f').values('clamp')[0]); // '%3 = clamp %x, lo=5, hi=10'
```

Taking the larger `lo` and the smaller `hi` gives the same limits here, but is wrong when the inner range lies above the
outer one: 20..30 inside 0..10 would become `clamp %x, lo=20, hi=10`, which is always 20 where the two clamps give 10.

A rule set is a value: `names` lists its rules, `without(...names)` and `with(...sets)` make new sets.

```js
peep.names; // ['add-zero', 'mul-one', 'mul-pow2', 'const-right']
peep.without('mul-pow2').names; // ['add-zero', 'mul-one', 'const-right']

const mod = Mini.module();
const g = mod.fn('g', ['a'], (b, a) => b.ret(b.add(b.mul(a, b.const(8)), b.const(0))));
g.apply(peephole).apply(tk.std.dce).print();
```

```text
fn g(%a) {
  entry:
    %5 = const 3
    %6 = shl %a, %5
    ret %6
}
```

A repeated name, a hex literal and `_`:

```js
const more = tk.rules('more', Mini)
  .rule('double').match('add(x, x)').to(({ x }, b) => b.shl(x, b.const(1)))
  .rule('times-16').match('mul(x, const 0x10)').to(({ x }, b) => b.shl(x, b.const(4)))
  .rule('times-0').match('mul(_, const 0)').to((_, b) => b.const(0));
peep.with(more).names; // ['add-zero', 'mul-one', 'mul-pow2', 'const-right', 'double', 'times-16', 'times-0']
const h = mod.fn('h', ['a', 'c'], (b, a, c) => b.ret(b.add(b.add(a, a), b.mul(c, b.const(0)))));
h.apply(tk.pass('more').rules(more, peep)).apply(tk.std.dce).print();
```

```text
fn h(%a, %c) {
  entry:
    %6 = const 1
    %7 = shl %a, %6
    ret %7
}
```

The driver, `tk.pass(name).rules(...sets)`, works in rounds. In a round it visits every value in order and fires the
first rule, in the order of the sets and of their rules, that matches it and whose condition holds; the replacement
then replaces the value. It stops after a round in which no rule fired. Rules that never settle, such as
commutativity, would run forever; the driver stops after 10,000 firings in one function (or 20 for each value, in a function of more than 500 values):

```js
const algebra = tk.rules('algebra', Mini).rule('add-comm').match('add(x, y)').to(({ x, y }, b) => b.add(y, x));
sum(Mini.module()).apply(tk.pass('greedy').rules(algebra)); // TkError: greedy: the rules fired 10000 times in sum (the last was add-comm): they may not terminate
```

An as-pattern names the matched value and the values inside it; here the condition reads the inner values, which a
bare `mul(x, y)` would not bind:

```js
const factor = tk.rules('factor', Mini)
  .rule('twice').match('s@add(m@mul(x, y), n@mul(x, y))').when(({ m, n }) => m !== n)
    .to(({ m }, b) => b.shl(m, b.const(1)));
const t = mod.fn('t', ['a', 'b'], (b, a, x) => b.ret(b.add(b.mul(a, x), b.mul(a, x))));
t.apply(tk.pass('factor').rules(factor)).apply(tk.std.dce);
mod.run('t', [3, 5]); // 30
tk.rules('oops', Mini).rule('r').match('add(s@x, y)'); // TkError: pattern 'add(s@x, y)': 's@…' needs an op pattern after the @
```

Mistakes in rules:

```js
tk.rules('oops', Mini).rule('r').match('add(x, cnst 0)'); // TkError: pattern 'add(x, cnst 0)': mini has no op 'cnst': did you mean 'const'?
tk.rules('oops', Mini).rule('r').match('add(x)'); // TkError: pattern 'add(x)': add takes 2 args, the pattern gives 1
tk.rules('oops', Mini).rule('r').match('x'); // TkError: rule r: the pattern 'x' must start with an op
const bad = tk.rules('bad', Mini).rule('r').match('add(x, const 0)').to(({ y }) => y);
const z = mod.fn('z', ['a'], (b, a) => b.ret(b.add(a, b.const(0))));
z.apply(tk.pass('p').rules(bad)); // TkError: rule r: no binding 'y' (the pattern binds: x)
```

## 8. Combining passes

Anything with an `applyTo(target)` method is a pass to the toolkit: passes, the standard passes, and what the
combinators return. The combinators:

| Combinator | Applies |
|---|---|
| `tk.seq(...passes)` | the passes in order |
| `tk.fixpoint(pass, { max })` | the pass again until the target's revision stops changing; after `max` rounds (default 100), it throws. It takes one pass: use `tk.fixpoint(tk.seq(a, b))` for two |
| `tk.when(fn => bool, pass)` | the pass to the functions the predicate accepts |
| `tk.ifChanged(pass, then)` | `then` when `pass` changed the target: by the pass's own answer, or the revision (section 14) |
| `tk.choose(alternatives, cost, { per })` | each alternative to its own clone of a module, then keeps the clone with the lowest `cost(module)`; with `per: 'fn'`, for each function the clone's function with the lowest `cost(fn)` |

A combined pass has a `name` that says what it is made of. A check is a pass like any other, placed where you want it:

```js
const O1 = tk.seq(tk.std.fold, peephole, tk.std.dce);
const O2 = tk.seq(tk.fixpoint(O1), licm, O1);
const Os = tk.seq(tk.when(f => f.size < 40, O2), tk.std.verifySSA);
O2.name; // 'seq(fixpoint(seq(fold, peephole, dce)), licm, seq(fold, peephole, dce))'

const mod = Mini.module();
sum(mod);
mod.fn('k', [], b => b.ret(b.mul(b.add(b.const(2), b.const(3)), b.const(4))));
mod.apply(Os);
mod.fn('k').print();

const flip = tk.pass('flip').each(v => v.is('add') && v.swapArgs());
mod.apply(tk.fixpoint(flip, { max: 5 })); // TkError: fixpoint(flip) still changes the module after 5 rounds
```

```text
fn k() {
  entry:
    %6 = const 20
    ret %6
}
```

`tk.choose` works on a module. Each alternative runs on a clone; the module adopts the functions of the cheapest
clone (the first, on a tie), and `mod.choices` records each choice. Here the cost counts a value inside a loop as 10:

```js
const weighted = m =>
  m.fns.reduce((n, f) => {
    const loops = f.get(tk.std.loops);
    return n + f.values().reduce((c, v) => c + 10 ** loops.depthOf(v.block), 0);
  }, 0);
const m2 = Mini.module();
sum(m2);
m2.apply(tk.choose([O1, O2], weighted));
m2.choices[0].costs.map(c => c.cost); // [83, 74]
m2.choices[0].picked === O2.name; // true
m2.fn('sum').block('entry').values().map(String); // ['%1 = const 0', '%5 = const 1', 'br head']
m2.snapshot().apply(tk.choose([O1, O2], weighted)); // TkError: snapshot r21 is read-only: .clone() gives an editable copy
```

The functions of a module are often independent, and the best alternative may differ from one function to the next.
With `{ per: 'fn' }`, the cost is a function of a function, and the module adopts, function by function, the cheapest
clone's version of it (`mod.adopt(clone, [name])`); `mod.choices` gets one record per function, with its name in
`fn`:

```js
const m4 = Mini.module();
sum(m4);
m4.fn('k', [], b => b.ret(b.mul(b.add(b.const(2), b.const(3)), b.const(4))));
m4.apply(tk.choose([O1, O2], f => f.size, { per: 'fn' }));
m4.choices.map(c => [c.fn, c.costs.map(k => k.cost)]); // [['sum', [11, 11]], ['k', [2, 2]]]: O1, the first, on a tie
```

A combinator of your own is an object with a `name` and an `applyTo(target)` that returns the target:

```js
const sized = p => ({
  name: `sized(${p.name})`,
  applyTo(target) {
    const before = target.size;
    p.applyTo(target);
    console.log(`${p.name}: ${before} -> ${target.size} values`);
    return target;
  },
});
const m3 = Mini.module();
m3.fn('g', ['a'], (b, a) => b.ret(b.add(b.mul(a, b.const(8)), b.const(0))));
m3.apply(tk.seq(sized(peephole), sized(tk.std.dce)));
```

```text
peephole: 5 -> 5 values
dce: 5 -> 3 values
```

### Parameters, derived pipelines and inspection

Use these builders for trusted, synchronous compiler definitions. A parameter describes the value passed to a pass and the control an inspector can offer. Specify a default before calling `params`. The pass stores the resolved values. Its `with` method returns a separate configuration, so an editor can run the original and its variant in either order.

```js
const count = tk.param('count').integer().min(0).default(2)
  .doc({ summary: 'Number of copies.' })
const enabled = tk.param('enabled').boolean().default(true)
const log = []
const emit = tk.pass('emit').params({ count, enabled })
  .module((m, p) => { if (p.enabled) log.push(p.count) })
  .doc(({ params }) => ({ summary: `Emit ${params.count}` }))

const ir = tk.ir('demo')
const original = tk.pipeline('default', ir).step('output', emit).seal()
const changed = original.derive('experiment')
changed.steps().get('output').replace(emit.with({ count: 5 }))
ir.module().apply(original)
ir.module().apply(changed)
ir.module().apply(original)
// log is [2, 5, 2]
```

An integer must be a safe integer within the declared inclusive `min` and `max`, when present. A boolean takes `true` or `false`. A choice takes one of the keys of its help map. For example, `tk.param('mode').choice({ body: { summary: 'Function body' }, script: { summary: 'Script' } }).default('body')` accepts `'body' | 'script'`. Its control carries the same `choices` for displaying labels and per-choice details. A module body receives `(module, params)`. Function and value bodies receive `(fn, analyses, params)` and `(value, analyses, params)`. `controls(selection)` returns plain descriptors keyed by the names in `params`, including the bound values and resolved help.

Pipelines use the same execution order as `tk.seq`. An optional second argument to `tk.pipeline` constrains the IR by identity. `use(...passesOrFragments)` appends passes and applies fragments to this builder. `step(id, pass)` gives a visit an explicit unique ID. An appended pass defaults to its original zero-based append number followed by a colon and its name. Insertion never changes an existing ID. `seal()` freezes a preset's structure. `derive(name)` makes an editable copy including nested pipelines. Treat leaf implementations and captured settings as shared immutable definitions.

`plan.steps()` returns an ordered view with fixed membership and live handles. A handle exposes `id`, `name`, `pass`, `region`, `enabled`, `guard` and any `whenChanged` dependency. Its `describe()` result omits callbacks. `doc(spec)` attaches occurrence-specific help, otherwise `help(selection)` uses the implementation. Use `disable()`, `enable()`, `replace(pass)`, `before(pass)` or `after(pass)` on the selected handle. An insertion defaults to the pass name or takes an explicit `(id, pass)`. It returns the anchor. Query the plan again for the new order.

```ts
const plan = tk.pipeline('policy', ir, { hot: false }).step('output', emit)
plan.use(p => p.steps().get('output').when(ctx => ctx.hot))
plan.run(ir.module(), { hot: true })
```

`when(predicate)` sets a runtime guard. `active(context)` snapshots the order and evaluates each enabled guard once. `run(target, context)` executes that selection, defaulting to the context supplied at construction. `applyTo` uses the default. Custom schedulers can extend `Plan<P, C, R, Settings>`, using `add` for declarations, `copyTo` for derivation and `bind(context)` for enabled and skipped entries. They implement `check` for edits and `passHelp` for fallback documentation. Override `insertionIndex` for domain-specific placement. The Mid implementation in `packages/mid/src/opt/pipeline.ts` shows conditional continuations.

`pipeline.applyTo(module, (pass, changed) => ...)` observes the result after each step. `tk.changes(pass, target)` runs a single pass and reports its change decision. The ordinary instruments remain active in both cases.

```js
ir.op('read', { args: 1, attrs: { index: 'i32' }, rep: 'i32' })
ir.ops().get('read').doc(({ revision }) => ({
  summary: 'Read an element.',
  detail: revision === undefined ? undefined : `Revision ${revision}`,
  examples: ['b.read(x, { index: 0 })'],
}))
ir.complete('rea') // [{ name: 'read', args: 1, attrs: ['index'], rep: 'i32' }]
ir.ops().get('read').help({ revision: 7 }).detail // 'Revision 7'
```

`doc` attaches a help object or a callback to an IR, operation, fragment, analysis, rule set, rule, pass, lowering, parameter, pipeline, graph or stage. Use `ops().get(name)`, `rules().get(name)` and `stages().get(name)` to address individual members. `help(selection)` resolves it when requested. Supply `stage`, `revision`, `fn` or the live `value` where available. Return a `summary` with optional `detail`, `examples`, `links` (label and href) and `highlights` (value IDs). Resolve callbacks next to the live IR and send the result to the renderer. Completion calls `describe()` on matching operations without evaluating docs or graph nodes.

Instantiate a graph per session. Give each independent input its own node. A stage that changes an upstream module must clone it first if another request can reuse the upstream result. The graph records dependency versions, not arbitrary changes to returned objects.

### Replay a prefix and inspect a variant

Use `tk.replay(input, options?)` inside a graph node depending on the inputs of a deterministic pipeline. The owner borrows the input and gives every run an editable private module. A different input or a change in an upstream dependency such as a training profile should create a new owner. Put editing controls on a separate graph node downstream from it.

```js
const session = tk.replay(input, {
  capture(m, pass, index, run) {
    const before = String(m)
    run()
    return { before, after: String(m) }
  }
})
const first = tk.pipeline('first', input.ir).use(fold, simplify, fold)
const a = session.run(first, { keep: 'all' })
const b = session.run(tk.pipeline('edited', input.ir).use(fold, simplify))
console.log(b.reused, b.executed) // 2 0
```

The result has `module`, `reused`, `executed` and ordered `steps` with `slot`, `name`, `changed` and `evidence`. Step evidence is the capture result or undefined. A capture observes the working module, must call `run()` once synchronously (it returns the change flag), and must return immutable observations without live module references. Prefix observations are shared. Compare a pass's before and after evidence directly, or compare corresponding slots of two results. Skipped invocations do not run instrumentation again.

`stop` counts enabled occurrences and defaults to the full pipeline. `keep` selects one boundary from zero through stop, defaulting to stop. Zero retains only the borrowed input. `'all'` retains every executed boundary to support arbitrary edits, at the cost of a module copy per step. Only a matching checkpoint at or before the requested boundary can be used. A new run replaces the old suffix. `session.clear()` discards the retained plan. Origins of clones still point to their sources, so release old result modules when done with them.

The prefix comparison uses the active step IDs and pass object identities. `session.run(plan, { context })` evaluates the same guards as a direct run. Reuse stops at a nested pipeline because its inner steps may have changed. Reuse the same configured leaf pass objects and assign IDs before making edits. A new `.with(...)` object invalidates its suffix. Treat definitions, inputs, options captured by lambdas and pass semantics as fixed for the owner's lifetime. Use a new owner or clear it before changing ambient inputs, including instrument policies that skip work. A composite pass is one occurrence. `copy(input)` defaults to `input.clone()`. Provide a copier that also isolates mutable side data when needed. Attribute payloads and nested operation attributes can be shared by a plain clone.

## 9. Analyses and the revision cache

An analysis is a named function of a function: `tk.analysis(name, fn => result, { on })`. A plain function works too;
its JavaScript name names it. `f.get(analysis)` computes the result on the first call and returns the cached result
until the function changes.

Changes are counted, not declared. Every mutation increments `f.revision`. A change of the control flow also
increments `f.cfgRevision`: adding or removing a block, making, erasing, moving or replacing a terminator, and giving an
edge another target (`setEdge`). Changing a terminator's operands, its edges' arguments or its attributes does not
(before 0.3.0 any change of a terminator did). An analysis made with `{ on: 'cfg' }` (a plain function: with a property
`on = 'cfg'`) depends only on the control flow, so it is recomputed only when `cfgRevision` moves; others are
recomputed when `revision` moves. `tk.std.dominators` and `tk.std.loops` are `on: 'cfg'`. No pass has to say which
analyses it preserves.

Liveness is not in the library; the dataflow solver is (section 11), and liveness is configured from it:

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
const mod = Mini.module();
const f = sum(mod);
const live = f.get(liveness);
f.get(liveness) === live; // true: cached for this revision
[...live.in(f.block('body'))].map(v => v.ref).sort(); // ['%1', '%i', '%n', '%s']

[f.revision, f.cfgRevision]; // [20, 8]
const loops = f.get(tk.std.loops);
f.apply(licm);
[f.revision, f.cfgRevision]; // [21, 8]
f.get(tk.std.loops) === loops; // true: licm did not change the control flow
f.get(liveness) === live; // false: recomputed for revision 21
```

The results of the library's analyses are plain objects; destructure what you need:

```js
const { dominates, idomOf } = f.get(tk.std.dominators);
dominates(f.entry, f.block('exit')); // true
idomOf(f.block('exit')).name; // 'head'
const blockCount = fn => fn.blocks.length;
blockCount.on = 'cfg';
f.get(blockCount); // 4
```

A result read after its function changed answers from stale data, unless checks are on: then reading it, or calling
one of its methods, throws and says to call `get` again (section 16). In a pass, ask for analyses with `.needs` and
read them from the body's last argument, as `licm` does; each is computed on its first read.

## 10. Lowering to a machine IR

A machine IR is an IR like any other, with `tk.frag.machine` and an `asm` template on each op. Its ops have `eval`
lambdas too, so the lowered program runs.

`tk.lower(from, to, name)` makes a lowering: a table with one case per source op, `.op(kind, (v, b, args, blocks) =>
value)`. A case gets the source value, a builder of the target IR placed in the matching block, the source arguments
already lowered, and a `Map` from source blocks to target blocks. It returns the target value that stands for `v`, or
nothing for an op without a result. Blocks (with their names), parameters, phis (when the target IR has phis and the
lowering has no `phi` case) and the `cfg` terminators `br`, `cbr` and `ret` (when the target has them and the lowering
has no case) carry over by themselves. Blocks are lowered in reverse postorder; a value used before it is lowered, in
that order, is an error.

`lowering.run(module)` returns a new module of the target IR. Every value a case builds records the source value as
its origin, and the value a case returns takes the source value's name; the actor of every change is the lowering's
name. A lowering is not a pass:
`mod.apply(lowering)` throws.

The instruction selection used in the rest of this guide:

```js
// used in the rest of this guide
const RV = tk.ir('rv32')
  .use(tk.frag.cfg, tk.frag.ssa, tk.frag.machine)
  .op('li', { attrs: { imm: 'i32' }, asm: 'li {d}, {imm}', eval: (_, { imm }) => imm })
  .op('addi', { args: 1, attrs: { imm: 'i12' }, asm: 'addi {d}, {0}, {imm}', eval: ([a], { imm }) => (a + imm) | 0 })
  .op('add', { args: 2, asm: 'add {d}, {0}, {1}', eval: ([a, b]) => (a + b) | 0 })
  .op('slli', { args: 1, attrs: { imm: 'u5' }, asm: 'slli {d}, {0}, {imm}', eval: ([a], { imm }) => a << imm })
  .op('slt', { args: 2, asm: 'slt {d}, {0}, {1}', eval: ([a, b]) => +(a < b) });

const small = v => v.is('const') && v.value >= -2048 && v.value < 2048;
const select = tk.lower(Mini, RV, 'select')
  .op('const', (v, b) => b.li({ imm: v.value }))
  .op('add', (v, b, [x, y]) => (small(v.arg(1)) ? b.addi(x, { imm: v.arg(1).value }) : b.add(x, y)))
  .op('shl', (v, b, [x]) => b.slli(x, { imm: v.arg(1).value }))
  .op('lt', (v, b, [x, y]) => b.slt(x, y));
```

```js
const mod = Mini.module();
sum(mod);
const rv = select.run(mod).apply(tk.std.dce);
rv.run('sum', [10]); // 45
tk.std.asm(rv).print();
String(rv.fn('sum').values('addi')[0].origin()[0]); // '%i1 = add %i, %5'
```

```text
sum:
.entry:
  li %1, 0
  j .head
.head:
  # %i = phi entry: %1, body: %i1
  # %s = phi entry: %1, body: %s1
  slt %4, %i, %n
  bnez %4, .body
  j .exit
.body:
  addi %i1, %i, 1
  add %s1, %s, %i
  j .head
.exit:
  mv a0, %s
  ret
```

The `li` that stood for `const 1` is gone: `addi` took the constant as an immediate, and `dce` erased the unused
`li`. An op without a case is an error that says how many values need one:

```js
mod.fn('m', ['a'], (b, a) => b.ret(b.mul(a, a)));
select.run(mod); // TkError: select has no case for mini op 'mul' (1 value in m): add .op('mul', …)
mod.apply(select); // TypeError: select makes a new rv32 module: call .run(module), not apply
```

When both IRs have the same op, for example from a fragment they share, `.same(...kinds)` copies it with its attributes
and saves the case. A terminator gets the matching blocks as its targets.

### One value for several: `{ many: true }`

A lowering can break values into smaller ones: a word into its bits, a 32-bit number into two halves, a structure into its
fields. `tk.lower(from, to, name, { many: true })` makes such a lowering. Every source value stands for a list of target
values, so a case gets a list for each argument and returns a list. A single value counts as a list of one. `.params(p =>
n)` says how many parameters a parameter becomes. A `phi` case only makes the phis; the lowering connects their inputs.

```js
const Wide = tk.ir('wide').use(tk.frag.cfg)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('shr', { args: 1, attrs: { by: 'u5' }, eval: ([a], { by }) => a >>> by });
const Half = tk.ir('half').use(tk.frag.cfg)
  .op('const', { attrs: { value: 'u16' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) & 0xffff })
  .op('carry', { args: 2, eval: ([a, b]) => (a + b) >>> 16 });
const halves = tk.lower(Wide, Half, 'halves', { many: true })
  .params(() => 2)
  .op('const', (v, b) => [b.const(v.value & 0xffff), b.const(v.value >>> 16)])
  .op('add', (v, b, [x, y]) => [b.add(x[0], y[0]), b.add(b.add(x[1], y[1]), b.carry(x[0], y[0]))])
  .op('shr', (v, b, [x]) => {
    if (v.by !== 16) throw new Error('only shifts by 16');
    return [x[1], b.const(0)];                         // no op at all: another choice of halves
  })
  .op('ret', (v, b, [x]) => { b.ret(x[0]); });         // the lower half of the result

const wide = Wide.module();
wide.fn('mid', ['a'], (b, a) => b.ret(b.shr(b.add(a, b.const(0x1ffff)), { by: 16 })));
wide.run('mid', [0x12345678]) & 0xffff; // 4662
const half = halves.run(wide).apply(tk.std.sweep);
half.run('mid', [0x5678, 0x1234]); // 4662
half.fn('mid').params.map(p => p.name); // ['a.0', 'a.1']
half.fn('mid').values('carry').length; // 1
```

Every target value has the source value as its origin, so a trace leads from one bit back to the line of the word. The page
[Compiling circuits](circuits.md) lowers a counter to gates in this way.

`tk.std.asm(module)` prints a machine IR's assembly. An op's template is its `asm`, else the IR's `machine.asm` entry
for its kind; an array makes several lines. In a template, `{d}` is the value's register, `{0}`, `{1}`, … its
arguments' registers, `{t0}`, `{t1}`, … its target blocks (as `.name`), and `{name}` an attribute. A phi prints as a
comment. The result's `lines` are `{ text, value }`; `find(regex)` returns the first matching line's number (from 1,
or 0 when none matches), and `line(n)` returns that line with a `trace()` back to the source (section 13).

## 11. The standard library

### Passes: `fold`, `dce`, `sweep`, `cse`, `verifySSA`

`tk.std.fold` evaluates, with its `eval` lambda, each pure value whose arguments are all constants, and replaces it
with a constant. The constant op is the IR's op named `const`, or the one declared `constant: true`; it must take no
arguments and have one value attribute, optionally followed by a `type` attribute. A result the constant's attribute type does not accept is left alone.

```js
const K = tk.ir('k')
  .op('num', { attrs: { n: 'int' }, constant: true, eval: (_, { n }) => n })
  .op('neg', { args: 1, eval: ([x]) => -x })
  .op('half', { args: 1, eval: ([x]) => x / 2 });
const kb = K.builder();
String(kb.neg(kb.neg(kb.num(5))).apply(tk.std.fold)); // 'num 5'
const hb = K.builder();
String(hb.half(hb.num(7)).apply(tk.std.fold)); // 'half(num 7)'
```

`3.5` is not an `int`, so `half(num 7)` stays.

`tk.std.dce` erases pure values and phis that nothing uses, until none is left. An expression's root counts as used.
Values that only use each other stay; `sweep` or `fn.eraseAll` (section 5) removes them.

`tk.std.sweep` works the other way round. It starts from what has an effect (and from terminators and an expression's
root), marks what these need, and erases the rest, with cycles of phis. An op with `into: i` has its effect on the object
that argument `i` names. It is kept only if something that is kept reads this object. So a register that only feeds itself
goes, together with the logic in front of it:

```js
const two = Step.module();
two.fn('step', [], b => {
  const n = b.reg('n'), dead = b.reg('dead');
  b.next(n, b.add(n, b.const(1)));
  b.next(dead, b.add(dead, n));
  b.ret(n);
});
two.apply(tk.std.dce).fn('step').values('reg').length; // 2: next has an effect
two.apply(tk.std.sweep).fn('step').values('reg').length; // 1
```

`tk.std.cse` computes every pure value once. A value with the same op, the same attributes and the same arguments as one
that dominates it is replaced by it. For a `commutative` op the order of the arguments does not matter.

```js
const Bool = tk.ir('bool')
  .op('in', { attrs: { pin: 'str' } })
  .op('and', { args: 2, commutative: true })
  .op('xor', { args: 2, commutative: true });
const bb = Bool.builder(), p1 = bb.in('p'), q1 = bb.in('q');
const e1 = bb.xor(bb.and(p1, q1), bb.and(q1, p1)).apply(tk.std.cse);
e1.arg(0) === e1.arg(1); // true
```

`tk.std.verifySSA` throws unless the function is well-formed SSA: every block ends with a terminator and has no other;
phis come first and have one input per predecessor; use lists agree with arguments; no value uses an erased one; and
every definition dominates its uses. It lists every problem it finds:

```js
const mod = Mini.module();
const f = sum(mod);
f.apply(tk.std.verifySSA); // a well-formed function passes
f.values().find(v => v.name === 'i1').moveTo(f.entry);
try {
  f.apply(tk.std.verifySSA);
} catch (e) {
  console.log(e.message);
}
```

```text
verify-ssa: sum: 2 problems
  %i1 (add) in entry uses %i, which does not dominate it
  %i1 (add) in entry uses %5, which does not dominate it
```

### Construct and repair SSA variables

Use `tk.std.ssaBuilder` with a builder at entry and an IR using `tk.frag.edges`. Number each mutable variable. The policy creates one block parameter for a pending definition and emits the initial value of a variable that reaches entry without a write.

```js
const s = tk.std.ssaBuilder(b, {
  parameter: (b, block, variable) => b.params(block, 1)[0],
  initial: (b, variable) => b.const(0),
})
const end = s.adopt(b.block('end'))
s.writeVar(0, b.current, x)
b.jump(end.to())
s.edgesOut()
b.at(end)
s.seal(end)
b.ret(s.readVar(0, end))
```

Adopt every new target before emitting incoming edges and call `edgesOut()` once after each terminator. Seal a block when all of its incoming edges are known. Reading earlier creates a pending parameter. Sealing completes the incoming arguments and can eliminate a redundant parameter. Use `resolve(value)` to recover the current definition of a saved value after sealing. The builder restores the insertion position after lazy initialization.

For a complete graph, call `adoptExisting()` on a fresh variable builder to index and seal all blocks. Record final definitions with `writeVar`. In an unreachable cycle of single-predecessor blocks with no definition, a read uses the variable’s initial value. For a block with local writes, `readIncoming(variable, block, remember)` computes its value before those writes. The callback records the provisional parameter during recursive queries. The repair pass owns the ordering of local definitions.

### Graph algorithms

The graph algorithms take a function (its blocks), or any graph described as a view: `tk.view.graph({ nodes, succ,
entry })`, where `succ(node)` returns a node's successors and `entry` defaults to the first node. A function's own
view is `f.graph`.

- `tk.std.depthFirst(view)`: `{ postorder, rpo, retreating }`, the orders of a depth-first walk from the entry and
  the edges `{ from, to }` that go back to a node on the walk's stack.
- `tk.std.dominators(view, { root })`: `{ idom, rpo, dominates(a, b), children(n), idomOf(n) }`, by
  Lengauer and Tarjan's algorithm with path compression (before 0.3.0, Cooper, Harvey and Kennedy's iteration, which
  is quadratic when a block has many predecessors far apart). `idom` is a `Map`; the entry is its own immediate dominator there, and `idomOf`
  returns `null` for it. `dominates` takes constant time (the tree's pre- and postorder numbers); `children` returns a
  copy of the node's list, in reverse postorder. A node the entry does not reach dominates only itself.
- `tk.std.loops(view)`: natural loops, one per header: `{ all, innermostFirst(), of(block), depthOf(block) }`. A loop
  has `header`, `latches`, `body`, `exits`, `preheader` (the single outside predecessor, if it has only one successor;
  else `null`), `depth`, `contains(blockOrValue)`, and, for a function, `values()`. Its cost is the graph's size plus
  the loops' bodies; `of` and `depthOf` take constant time.
- `tk.std.scc(view)`: the strongly connected components (Tarjan), each after every component it reaches: callees
  before callers.

```js
const calls = tk.view.graph({
  nodes: ['main', 'a', 'b', 'c'],
  succ: n => ({ main: ['a'], a: ['b'], b: ['a', 'c'], c: [] })[n],
});
tk.std.scc(calls); // [['c'], ['a', 'b'], ['main']]
tk.std.dominators(calls).dominates('a', 'c'); // true
tk.std.depthFirst(calls).rpo; // ['main', 'a', 'b', 'c']
tk.std.depthFirst(calls).retreating.map(e => `${e.from} -> ${e.to}`); // ['b -> a']

const [loop] = f.get(tk.std.loops).all;
[loop.header.name, loop.preheader.name, loop.depth]; // ['head', 'entry', 1]
loop.body.map(b => b.name); // ['head', 'body']
loop.exits.map(b => b.name); // ['exit']
```

### Liveness for block arguments

`tk.std.liveness(fn, options)` solves a finished function with `tk.frag.edges`. Use a fresh solution after a mutation. Terminator operands include the outgoing edge arguments. Each block defines its parameters on entry. The default analysis covers blocks reachable from entry. Set `coverage: 'all'` to include disconnected code. `uses(value)` can supply a stable alternative operand list and `tracked(value)` can omit values a consumer rematerializes.

```js
const live = tk.std.liveness(fn, { coverage: 'all' })
const nonlocal = live.liveIn(block)
const beforeFirst = live.before(block, 0)
const crossing = live.across(new Set(calls))
```

`liveIn` excludes the block's parameter definitions. `before` takes an operation index that skips those definitions, so the first point can contain the parameters. `across` records the values live after each selected operation except the result of that operation. A value used only as an operand of a call need not survive it. The analyzer keeps block facts and scans for the requested points. `iterations` counts worklist visits.

### Dataflow

`tk.std.dataflow(view, problem)` solves a monotone dataflow problem with a worklist, and returns `{ in(node),
out(node), iterations }`. The problem gives:

| Field | Meaning |
|---|---|
| `dir` | `'forward'` (default) or `'backward'` |
| `coverage` | `'reachable'` (default) starts at entry. `'all'` also schedules disconnected nodes. |
| `bottom()`, `join(a, b)`, `equal(a, b)` | the lattice; spread one of `tk.lattice`'s |
| `transfer(node, x)` | a node's effect: from its in-value to its out-value (forward), or out to in (backward) |
| `boundary` | the value at the entry (forward) or at nodes without successors (backward); default `bottom()` |
| `widen(old, new, node)` | applied at loop heads, for lattices with infinite chains |
| `max` | visits before it gives up and throws; default 100,000 |

`tk.lattice.sets` is the lattice of sets under union. `tk.lattice.constants` maps names to constants: a name known to
have two different values maps to `tk.lattice.TOP`.

```js
const facts = { entry: [['x', 1]], left: [['y', 2]], right: [['y', 3]], join: [] };
const diamond = tk.view.graph({
  nodes: Object.keys(facts),
  succ: n => ({ entry: ['left', 'right'], left: ['join'], right: ['join'], join: [] })[n],
});
const cp = tk.std.dataflow(diamond, {
  ...tk.lattice.constants,
  transfer: (n, known) => new Map([...known, ...facts[n]]),
});
cp.in('join').get('x'); // 1
cp.in('join').get('y') === tk.lattice.TOP; // true: 2 on one path, 3 on the other

const reach = tk.std.dataflow(calls, { ...tk.lattice.sets, transfer: (n, seen) => new Set([...seen, n]) });
[...reach.out('c')]; // ['main', 'a', 'b', 'c']
```

### Assembly: `asm`

`tk.std.asm` is described in section 10.

## 12. Modules, snapshots, diffs and side tables

A module holds functions by name: `mod.fn(name)`, `mod.fns`, `mod.remove(name)`, and `mod.size`, the number of values
in all of them. It also keeps a log of every change, `mod.log`, whose entries are `{ fn, by, what, value }`, and a
`revision` that every change increments.

`mod.clone()` makes an editable copy. Each value of the copy has the value it copies as its origin, and traces treat
the two as one (section 13); side tables and `meta` are copied too. `mod.snapshot()` makes a read-only copy, labelled
`r` and the module's revision, and `mod.diff(snapshot)` reports what happened since, by function and by actor:

```js
const mod = Mini.module();
sum(mod);
mod.fn('g', ['a'], (b, a) => b.ret(b.add(b.mul(a, b.const(8)), b.const(0))));
const before = mod.snapshot();
mod.apply(tk.seq(peephole, licm, tk.std.dce));
mod.diff(before).print();
before.label; // 'r27'
before.fn('g').values()[0].erase(); // TkError: snapshot r27 is read-only: .clone() gives an editable copy
mod.log[mod.log.length - 1].what; // 'erase'
```

```text
sum  11 -> 11 values
  licm: move 1
g  5 -> 3 values
  peephole: mul-pow2: create 2, replace 1
  peephole: add-zero: replace 1
  dce: erase 2
```

`diff` returns `{ events, toString(), print() }`; `events` are the log entries since the snapshot. Only a snapshot of
the module itself can be compared against.

A side table attaches data to values or blocks without changing the IR: `tk.attr(name)` makes one, with `set(v, x)`
(which returns the table), `get(v)`, `has(v)` and `delete(v)`. With `{ follows: 'replace' }`, an entry follows its
value to the value that replaces it through `replaceWith`, unless the replacement has an entry of its own. Clones copy
every side table's entries to the copied values and blocks, those of regions included. A lowering (`tk.lower`,
section 10) copies the entries of each block to the block it makes for it, and those of a region that `.same(…)`
copies. It does not copy those of values, since it makes values of another IR. Mid marks rarely run blocks this way
(`mid.cold`), and the mark reaches the machine IR's blocks the backends lay out.

A clone remaps side-table **keys**. The payload reference is shared, including across replay checkpoints.
Use immutable payloads. To edit a branch, set a new payload on the cloned key. Mutating a list obtained
from `get` in place can also change the original and invalidate the evidence for a replayed prefix.
Plain records and arrays in module metadata are recursively copied. An external table write does not
advance a function's revision. Keep data read by a cached analysis stable for that revision.

```js
const home = tk.attr('home', { follows: 'replace' });
const note = tk.attr('note');
const g = mod.fn('g');
const shl = g.values('shl')[0];
home.set(shl, 'stack+8');
note.set(shl, 'from x * 8');
const w = shl.replaceWith(b => b.mul(shl.arg(0), b.const(8)));
home.get(w); // 'stack+8'
note.has(w); // false: note does not follow
home.get(mod.clone().fn('g').values('mul')[0]); // 'stack+8': a clone copies the entries
```

`mod.meta` and `f.meta` are for a frontend's own data; a clone deep-copies them:

```js
mod.meta.target = 'rv32';
const copy = mod.clone();
copy.meta.target; // 'rv32'
copy.fn('g').values('mul')[0].origin()[0] === mod.fn('g').values('mul')[0]; // true
```

## 13. Provenance and traces

Nobody writes provenance: every mutation records the actor running at the time.

| Actor | When |
|---|---|
| `build` | inside the body of `mod.fn(name, params, body)`, called outside any pass, lowering or stage |
| a pass's name | while the pass runs (a function it builds with `mod.fn` included) |
| `pass: rule` | while a rule of a rule set fires, as `peephole: const-right` |
| a lowering's name | while the lowering runs |
| a stage's name | while `tk.stage(name, f)` runs (section 14): a front end's lowering written by hand, a parser |
| `choose` | when `tk.choose` adopts the cheapest clone |
| `user` | anywhere else |

Three records follow from that:

- `v.history()`: what happened to the value, oldest first: `created by build`, `peephole: mul-pow2: replaced by %6`,
  `licm: moved to entry`, `user: arg 1 set to %a`, and so on.
- `v.origin()`: the values it was made from. A replacement built in `replaceWith` or by a rule has the replaced value;
  a lowered value has its source value; a cloned value has the value it copies; a value built after
  `b.origin(...values)` has those values. A value built by a frontend has none, but may have a source position,
  `v.loc`, from `b.loc(where, text)`.
- `v.trace()`: the chain of origins, newest first, one row per value: its IR, how it prints, and who made it. A value
  and its clones are one row, and building or being replaced is not shown, as the row above already says it. The chain
  ends with the source position. It returns `{ rows, toString(), print() }`.

The frontend used in the rest of this guide builds `sum` with source positions, as a parser would:

```js
// used in the rest of this guide
const O2 = tk.seq(tk.fixpoint(tk.seq(tk.std.fold, peephole, tk.std.dce)), licm);

/** a frontend: builder calls with source positions; a parser's tree would be walked the same way */
const frontend = step => {
  const mod = Mini.module();
  mod.fn('sum', ['n'], (b, n) => {
    const entry = b.current, head = b.block('head'), body = b.block('body'), exit = b.block('exit');
    const zero = b.loc('sum.js:2', 'let s = 0, i = 0').const(0);
    b.br(head).at(head);
    const i = b.phi().named('i'), s = b.phi().named('s');
    b.loc('sum.js:3', 'i < n').cbr(b.lt(i, n), body, exit).at(body);
    const s1 = b.loc('sum.js:4', 's = s + i').add(s, i).named('s1');
    const i1 = b.loc('sum.js:5', `i = i + ${step}`).add(b.const(step), i).named('i1');
    b.br(head).at(exit).loc('sum.js:7', 'return s').ret(s);
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
  return mod;
};
```

```js
const mini = frontend(1);
const opt = mini.clone().apply(O2);
const rv = select.run(opt).apply(tk.std.dce);
const i1 = rv.fn('sum').values().find(v => v.name === 'i1');
i1.trace().print();
i1.history(); // ['created by select']
opt.fn('sum').values().find(v => v.name === 'i1').history(); // ['created by peephole: const-right']
```

```text
rv32    %i1 = addi %i, 1   select
mini    %i1 = add %i, %8   peephole: const-right
mini    %i1 = add %6, %i
source  i = i + 1          sum.js:5
```

Read from the bottom up: line 5 of the source became `add %6, %i`, with the constant on the left as written; the rule
`const-right` rebuilt it as `add %i, %8`, and `licm` moved the new constant to the entry block; instruction selection
turned it into `addi`, with the constant as an immediate. The name `i1` followed the value through each replacement.

A line of assembly traces the same way:

```js
const asm = tk.std.asm(rv);
asm.line(asm.find(/addi/)).trace().print();
```

```text
asm      13  addi %i1, %i, 1
rv32    %i1 = addi %i, 1       select
mini    %i1 = add %i, %8       peephole: const-right
mini    %i1 = add %6, %i
source  i = i + 1              sum.js:5
```

## 14. Instrumentation

An instrument is a pair of hooks the toolkit calls around every pass application, rule set, lowering and stage:
`before(event)` and `after(event)`. It observes: it reads the IR, times, counts, verifies. Its one control is to skip a
pass, by returning `false` from `before`. It never changes the IR, so what runs is still the pipeline you read, minus
what was skipped. This is LLVM's pass instrumentation: `-print-after-all`, `-time-passes`, `-verify-each` and
`-opt-bisect-limit` are built on it, and here they are built-in instruments that work in any compiler made of toolkit
passes.

`tk.instrument(inst, f)` installs one instrument, or an array of them, while `f` runs, and returns what `f` returns.
It nests like the actor of section 13: an instrument installed inside another sees the steps of `f` after the outer
one does, and nothing outside `f` is reported, so one compile in a test or a worker can be instrumented alone. With no
instrument installed, a step costs one length check.

```js
const log = [];
const logger = {
  before: e => void log.push(`${'  '.repeat(e.depth)}${e.name} on ${e.target.name ?? 'the module'}`),
  after: e => void (log[log.length - 1] += e.changed ? ': changed' : ''),
};
const O1 = tk.seq(tk.std.fold, peephole, tk.std.dce);
const program = () => {
  const mod = Mini.module();
  sum(mod);
  mod.fn('k', ['a'], (b, a) => b.ret(b.add(b.mul(a, b.const(8)), b.mul(b.const(2), b.const(3)))));
  return mod;
};
tk.instrument(logger, () => program().apply(tk.seq(O1, licm)));
log.join('\n');
```

```text
fold on sum
fold on k: changed
peephole on sum
peephole on k: changed
dce on sum
dce on k: changed
licm on sum: changed
licm on k
```

A step is one of five kinds (`e.kind`):

| Kind | Step | `target` |
|---|---|---|
| `'pass'` | an `.each` or `.run` pass on one function | the function |
| `'rules'` | a `.rules` pass on one function | the function |
| `'module'` | a `.module` pass | the module |
| `'lowering'` | `lowering.run(module)` | the source module; `after` gets the new one as `e.result` |
| `'stage'` | `tk.stage(name, f, target)`, and each node a stage graph computes | the target given, or `null` |

The event `before` receives has `name`, `kind`, `target`, `depth` (how many steps enclose it) and `parent` (the step it
runs inside, or `null`: an inliner's cleanup of each caller runs inside the inliner). `after` receives the same object,
completed: `changed`, `ms` (the time, nested steps included), `self` (the time without the steps nested in it, so the
self times of all steps add up to the whole) and `result`. `after` is not called for a skipped step.

**Changed** is the pass's own answer when its body returns one: a boolean, or a number counted as changes (a rule set:
the rules that fired). Otherwise it is whether the target's revision moved. A lowering always changes something.

**Skipping** applies to passes, rule sets and module passes. A lowering or a stage makes what later steps need, so an
instrument that returns `false` for one throws a `TkError`. Every instrument's `before` is called in order, outermost
first, until one returns `false`.

**The hooks run uninstrumented:** a verifier pass called from `after` is not itself an event.

### Stages: `tk.stage(name, f, target)`

Not every step of a compiler is a toolkit pass: a parser, a linker, a lowering written by hand with builders, a
backend's emitter. `tk.stage(name, f, target)` runs `f` as one: `name` is the actor while it runs, so what it builds and
changes records it (section 13), and instruments see it, with its `target` (a function or module, or none). Its result
is `f`'s. Wrapping such code costs nothing more than the actor when no instrument is installed:

```js
const lowered = tk.stage('lower', () => {
  const m = Mini.module();
  m.fn('one', [], b => b.ret(b.const(1)));
  return m;
});
lowered.fn('one').values()[0].history(); // ['created by lower']
```

The nodes of a stage graph (section 15) are stages too, but no actors: what a node builds is `build`'s, what it runs is
its passes'.

### `tk.ifChanged(pass, then)`

An optimizer often reruns a cleanup only when a pass did something: GVN again after LICM hoisted a value.
`tk.ifChanged(pass, then)` applies `then` to the target when `pass` changed it, by the pass's own answer (a skipped pass
did not), or for a combinator by the target's revision. It is a combinator like those of section 8, so a pipeline of
conditional reruns stays one readable value (here `gvn`, `sr` and `simplify` stand for passes of your own; mid's
optimizer is written this way):

```js
const perFunction = tk.seq(gvn, tk.ifChanged(licm, gvn), tk.ifChanged(sr, tk.seq(simplify, gvn)), simplify);
```

### The built-in instruments: `tk.instruments`

| Instrument | What it does |
|---|---|
| `trace({ fns, print, same })` | the IR of the traced functions after every step that ran on them; `steps`, `of(name)` |
| `time()` | runs, changes, total and self time by name or `groupBy(event => key)`, with `passes`, `report()`, `print()` |
| `verify(check)` | runs `check` (a pass such as `tk.std.verifySSA`, or a function of the target) after every step that changed something; its error names the step |
| `skip(names)` | leaves out the passes, rule sets and module passes of these names |
| `only([lo, hi])`, `only(fn => bool)` | function passes and rule sets only on the module's functions lo..hi-1, or on those the predicate accepts; module passes, lowerings and stages run as usual |
| `fuel(n)` | allows the first `n` pass applications, counted as they start, then skips every pass; `used`, `last` |

**`trace`** keeps, for each traced function (`fns`: names or a predicate; all by default), a step per step that ran on
it: `{ seq, pass, kind, fn, changed }`, with `ir`, the function as `print(fn)` gives it (its text by default), when it
differs from the last step's (`same(a, b)` compares two prints; `===` by default). A function pass is a step of its
function; a module pass, lowering or stage is a step of each traced function of its module (a lowering's: of the new
module's functions), and a function it removed gets a step with `removed: true`. A change an enclosing step made before
a step nested in it is the enclosing step's: the trace of a function an inliner changed shows the inliner, then its
cleanup. A function's IR before the first step on it is the step `input`, and a change made between two steps outside
any is `user`'s, as in provenance.

```js
const tr = tk.instruments.trace({ fns: ['k'] });
tk.instrument(tr, () => program().apply(tk.seq(O1, licm)));
tr.steps.map(s => `${s.pass}${s.changed ? ' (changed)' : ''}`); // ['input (changed)', 'fold (changed)', 'peephole (changed)', 'dce (changed)', 'licm']
tr.steps[3].ir;
```

```text
fn k(%a) {
  entry:
    %8 = const 3
    %9 = shl %a, %8
    %7 = const 6
    %6 = add %9, %7
    ret %6
}
```

**Occurrences.** An instrument's `before` and `after` events and a trace's steps expose an optional
`slot`. Direct execution and replay use the step's ID. An enclosing step supplies the slot for nested pipelines.
For hand-written schedules `tk.changes(pass, target, slot)` supplies an explicit occurrence and returns
the usual change decision. Nested calls inherit their enclosing slot unless they supply an explicit one.
An ordinary pass outside a schedule has no slot. A skipped pass has no completion event.

Configure `tk.instruments.time().groupBy(e => e.slot ?? e.name)` before collecting results to distinguish
two visits to the same pass. The key callback runs on completion and returns the string used by the
`passes` map and the report. The instrument supports `doc` and `help`. See
[Studying a pass across modules](optimization-studies.md) for an executable comparison.

**`time`** sums, per pass name by default, the applications (`runs`), those that changed something (`changed`), and the time with
and without nested steps (`ms`, `self`). `report()` is a table, slowest self time first:

```js
const t = tk.instruments.time();
const once = tk.pass('once').module(m => void m.apply(tk.fixpoint(O1)));
tk.instrument(t, () => program().apply(tk.seq(once, licm)));
[...t.passes.values()].map(p => `${p.name}: ${p.runs} runs, ${p.changed} changed`);
// ['fold: 4 runs, 1 changed', 'peephole: 4 runs, 1 changed', 'dce: 4 runs, 1 changed', 'once: 1 runs, 1 changed', 'licm: 2 runs, 1 changed']
t.print();
```

A fixpoint reports each round's applications as steps of their own: a trace sees every round, and `time` adds them up.

**`verify`** turns a verifier into `-verify-each`. The error names the step that broke the IR, not the verifier's
place in the pipeline:

```js
const breaks = tk.pass('breaks').run(f => {
  const c = f.values().find(v => v.is('lt'));
  if (c) c.moveTo(f.entry, { before: f.entry.values()[0] });
});
tk.instrument(tk.instruments.verify(tk.std.verifySSA), () => program().apply(tk.seq(O1, breaks)));
// TkError: after pass breaks on function sum: verify-ssa: sum: 1 problem
//   %4 (lt) in entry uses %i, which does not dominate it
```

**`skip`, `only` and `fuel`** bisect a miscompile. Leave passes out until the output is right again (`skip`), then
narrow down the functions (`only`). `fuel(n)` lets the first `n` pass applications run and skips every pass after
them, as LLVM's `-opt-bisect-limit` does; the smallest `n` whose output is wrong has, as `last`, the one application
that breaks it. An application counts when it starts, changed or not, so an enclosing pass (an inliner that cleans up
as it goes) counts before the passes it runs: one `n` allows it and none of them, and `last` names the innermost step:

```js
tk.instrument(tk.instruments.skip(['peephole']), () => program().apply(O1)).fn('k').print(); // mul %a, %1 stays
const want = String(program().apply(tk.fixpoint(O1)).fn('k'));
for (let n = 0; ; n++) {
  const f = tk.instruments.fuel(n);
  if (String(tk.instrument(f, () => program().apply(tk.fixpoint(O1))).fn('k')) === want) {
    [n, f.last]; // [6, { name: 'dce', fn: 'k' }]
    break;
  }
}
```

Several instruments are installed together as an array, `tk.instrument([tr, t, tk.instruments.verify(check)], f)`;
the output is the same with all of them as with none.

## 15. The stage graph

`g.stages()`, `ir.ops()`, `set.rules()` and `plan.steps()` are ordered views. Iterate a view, select with `get(key)`,
test membership with `has(key)`, obtain a restricted view with `filter(predicate)` or use `map(fn)`
and `every(predicate)`. `describe()` returns an array of detached descriptions without requesting help
or executing a compiler. A dependency view retains repeated inputs. A filtered view only looks up its
members. Operation descriptions contain the name, argument count, attribute names and static representation.
Operations stay indexed as definitions are added. Stage and step views capture membership at selection time.

Application authors can use the same view with `new Collection(missing, source, item => item.name)`
from `@go-go-golems/compiler-toolkit`. Items implement `describe()`. Supply the start of the missing-key
diagnostic as `missing`, for example `'no package named'`. A `Map` keyed by the selected names exposes
live membership in insertion order. For an array, pass an immutable traversal order with stable keys.
Repeated keys keep their first item for lookup. Filtering selects a new membership list while the
items remain live.


A stage graph names each stage of a compiler and the stages it depends on: `tk.graph(name)`, then
`.node(name, deps, f)`, where `f` receives the values of `deps` in order (`.node(name, f)` for a stage without
dependencies). `get(name)` computes whatever is missing and caches it. A stage is computed again only when a stage it
depends on has a new value: `set(name, value)` gives a stage a value of its own, and `invalidate(name)` forgets a
stage's value, including a set one, so it is computed again when read. `runs(name)` counts how often a stage has been
computed, and `names` lists the stages.

```js
const build = tk.graph('mini -> rv32')
  .node('step', () => 1)
  .node('mini', ['step'], step => frontend(step))
  .node('opt', ['mini'], m => m.clone().apply(O2))
  .node('rv', ['opt'], m => select.run(m).apply(tk.std.dce))
  .node('asm', ['rv'], m => tk.std.asm(m));

build.get('opt').run('sum', [10]); // 45
build.get('rv').run('sum', [10]); // 45
build.get('asm').find(/addi/); // 13
build.get('asm') === build.get('asm'); // true: cached
build.runs('opt'); // 1
build.set('step', 2);
build.get('rv').run('sum', [10]); // 20
build.runs('opt'); // 2
build.runs('asm'); // 1: not read since
build.invalidate('step');
build.get('rv').run('sum', [10]); // 45
build.names; // ['step', 'mini', 'opt', 'rv', 'asm']
```

### A stage that keeps its old value: `{ same }`

A small change of the input often makes no difference a few stages later. A remark in a program changes the syntax tree and
nothing behind it. With `.node(name, deps, f, { same })`, the stage compares: `same(old, now)` returns true when the new
value is as good as the old one. The stage then keeps the old one, and the stages after it have nothing to do.

```js
const words = tk.graph('words')
  .node('text', () => 'a  b')
  .node('tokens', ['text'], t => t.trim().split(/\s+/), { same: (x, y) => x.join() === y.join() })
  .node('count', ['tokens'], t => t.length);
words.get('count'); // 2
words.set('text', ' a b ');
words.get('count'); // 2
words.runs('tokens'); // 2
words.runs('count'); // 1: the tokens are the same
```

Whatever `same` does not compare is lost when it answers true. If values carry line numbers, compare those, too.

### Declare and inspect compiler outputs

The graph and its stage handles inherit `Documented`. Import that class from the toolkit to give your own definitions
the same `doc` and `help` methods. Give the graph and each stage its own help. Mark the stages that a client may want to request independently.
A compiler can expose its own executable representation and a backend output without computing either one during discovery.

```js
build.doc({ summary: 'Build a Mini program for RV32.' });
build.stages().get('opt').output('Optimized program').doc({ summary: 'Run the O2 passes on a private copy.' });
build.stages().get('asm').output('Assembly').doc(({ revision }) => ({
  summary: 'Print the RV32 assembly.', detail: 'Source revision ' + revision,
}));
const choices = build.stages().filter(s => s.label !== undefined);
choices.map(s => s.name); // ['opt', 'asm']
choices.get('opt').dependencies().map(input => input.name); // ['mini']
choices.get('asm').help({ revision: 2 }).detail; // 'Source revision 2'
```

`stages()` lists the same live handles as `stages().get(name)`, in node declaration order. The type `Stages<N>`
retains the association of keys with their result types. A handle from `stages().get('opt')` preserves the literal `'opt'` in its `name`, so
`build.get(handle.name)` retains the precise result type. `handle.get()` gives that same type. `handle.set(value)` and `handle.invalidate()` return the handle. Inspecting them never calls a
producer or a documentation callback. Ask for help explicitly when needed. `assigned` is true from `set` until
`invalidate`, independently of whether a callback has run. `runs` counts completed producer calls. To save a
snapshot for another process, project the fields you need into plain data before the next edit.

Use `get` on the endpoint selected by the caller. A node depending on every target would demand all of them.
Unmarked nodes remain readable by the compiler. When a target mutates IR, make its own copy first. A stage graph
tracks assignments, not edits inside cached objects.

A dependency must exist when a stage names it, and a name read must exist:

```js
build.get('rv2'); // TypeError: stage graph mini -> rv32 has no node 'rv2': did you mean 'rv'?
tk.graph('g').node('a', ['b'], b => b); // TypeError: stage graph g has no node 'b' (a dependency of a)
tk.graph('c').node('a', () => 1).node('b', ['a'], a => a).node('a', ['b'], b => b).get('a'); // TkError: stage graph c: a cycle a -> b -> a
```

## 16. The checks mode

The toolkit can check its own use. With checks on:

- its objects are proxies that turn a misspelled or missing member into an error naming what exists and the closest
  match, instead of `undefined` three calls later;
- an analysis result throws once its function has changed, whether a member is read or a method taken out of it
  earlier is called;
- a pass that reads an analysis it did not ask for in `.needs` gets an error.

Checks never change what a pass computes, only how early a mistake throws. They are off by default, because a proxy
runs on every property read: measured on the toolkit's own benchmark, they make passes that read many properties 3
to 9 times slower under node and 2 to 4 times slower under QuickJS
(`scripts/checks-cost.bench.ts`).

Some validation runs in both modes, because it runs once per creation or definition rather than on every read: the
arguments and attributes of each new value, op and attribute definitions, rule patterns and their bindings, and
lowering cases.

Turn checks on to write or debug passes, and in tests, in one of three ways:

- `TK_CHECKS=1` in the environment (any value but `0`, `false` or empty turns them on);
- `globalThis.TK_CHECKS = true` before the toolkit loads, where there is no environment (QuickJS);
- `tk.checks(true)` in the program, before the objects to be checked are made.

An object keeps the mode it was made in: `tk.checks(true)` covers the IRs, modules, values, builders and passes made
after it. `tk`, `tk.std` and `tk.frag` are made when the toolkit loads, so only the first two ways cover them.
`tk.checks()` says whether checks are on.

```js
tk.checks(true);
const C = tk.ir('c')
  .use(tk.frag.cfg)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });
const mod = C.module();
const f = mod.fn('f', ['x'], (b, x) => {
  b.ad(x, x); // TypeError: c has no op 'ad': did you mean 'add'? (ops: br, cbr, ret, const, add)
  b.ret(b.add(x, b.const(1)));
});
f.values('add')[0].agrs; // TypeError: c value %2 (add) has no 'agrs': did you mean 'args'?
f.blcoks; // TypeError: function f has no 'blcoks': did you mean 'blocks'?

mod.apply(tk.pass('p').run((fn, { loops }) => loops)); // TkError: pass p did not ask for 'loops': add it to .needs({ … }) (it needs: nothing)

const { dominates } = f.get(tk.std.dominators);
f.addBlock('extra');
dominates(f.entry, f.entry); // TkError: dominators of f is from revision 2, and f is now at revision 3: call f.get(dominators) again
tk.checks(false);
```

Without checks, `b.ad(x, x)` is JavaScript's own `TypeError` (`b.ad is not a function`), `.agrs` and `.blcoks` are
`undefined`, an analysis not asked for is `undefined`, and a stale result answers from old data.

Tests should pass in both modes: `npm test` runs the suite twice, with checks off and with `TK_CHECKS=1`. A test that
asserts a check's error branches on `tk.checks()`:

```js
const tb = tk.ir('t').op('add', { args: 2 }).builder();
let message;
try {
  tb.ad();
} catch (e) {
  message = e.message;
}
const expected = tk.checks() ? "t has no op 'ad': did you mean 'add'? (ops: add)" : 'tb.ad is not a function';
console.log(message === expected);
```

```text
true
```

## 17. Running under QuickJS

The toolkit also runs under QuickJS, the JavaScript engine of the ESP32-P4 board that gb-riscv32 compiles for. It
uses nothing beyond what that QuickJS has: in particular, the toolkit and its tests do not use `structuredClone` or
`Array.prototype.at`, which it lacks, and nor should code meant to run there.

`scripts/quickjs-check.mjs` runs the test files under QuickJS (`npm run test:quickjs` runs it on every test file):

```sh
QJS_STACK=57344 QJS=/path/to/qjs-run node scripts/quickjs-check.mjs [test files…]
```

- `QJS` is a host QuickJS runner that evaluates one plain script and prints with `print`: gb-riscv32 builds one
  (`build/qjs/qjs-run`, from its GBRV-004 `scripts/10-qjs-runner.c`) over the QuickJS the P4 firmware embeds.
- `QJS_STACK` is the runner's limit on the JavaScript stack, in bytes (default 1 MiB); 57344 is the P4's 56 KB.
- Without arguments the script runs `test/*.test.ts`; with arguments, the files named.
- The runner evaluates plain scripts only, so the script bundles each file with the toolkit's modules: every module
  becomes a function scope that returns its exports. A `.ts` file has its types stripped first (node's
  `stripTypeScriptTypes`), so QuickJS runs the toolkit's sources themselves, and `@go-go-golems/compiler-toolkit` is
  `src/index.ts`. The bundler understands one-line `import { … } from '…'` and `import x from '…'`, and
  `export const|let|function|class`, `export { … }` and `export { … } from '…'` (type-only imports and exports are
  gone once the types are stripped). `node:test` and `node:assert/strict` are replaced by small shims (`test`;
  `equal`, `deepEqual`, `ok`, `match`, `throws`); any other package import is an error.
- Each file runs twice, with checks off and with `globalThis.TK_CHECKS = true` at the top of the bundle. Each run
  prints a line per test and a summary `passed N, failed M`; the script exits 1 unless every run ends with
  `failed 0`.
- The bundles are written to `$OUT`, or to a new temporary directory, and their paths are printed.

## 18. TypeScript

The toolkit's declarations give a compiler written in TypeScript the IR it defines as a type: a builder with one typed
method per op, values whose attributes are typed fields, and a type error where the run time would throw. JavaScript
code uses the same package and needs none of this.

### An IR's type grows as it is defined

`.op(name, spec)` and `.use(...fragments)` each return the IR with a larger type. The object is the same IR, but its
type is the one the chain returns, so keep the result:

```ts
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, Value, ValueOf, ValueOfBuilder, ValueOfOp } from '@go-go-golems/compiler-toolkit';

const Mini = tk.ir('mini')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) })
  .op('call', { args: '*', attrs: { callee: 'str', tail: 'bool?' }, eval: () => 0 });

const mod = Mini.module();
mod.fn('f', ['x'], (b, x) => {
  const one = b.const(1); // one.value: number
  const c = b.call(x, one, { callee: 'g' }); // c.callee: string; c.tail: boolean | undefined
  b.ret(b.add(x, one));
  b.add(x); // type error: add takes 2 values
  b.const('1'); // type error: value is a number
  b.mull(x, one); // type error: Mini has no op mull
});
```

The types check what the run time checks when a value is made: the argument count (`args`), the attribute types (the
integer types and `num` are numbers, `str` strings, `bool` booleans, `any` anything), optional attributes (`?`), and
the attributes given as an object or, for an op with one attribute, as the value alone. They differ in two places:

- An op with several attributes takes them as an object in TypeScript. The run time also accepts them one by one after
  the arguments; the types do not.
- An attribute named like a member of a value (`name`, `kind`, `args`, `pure`, …: the type `ReservedAttr`) is a type
  error in `.op(…)`. The run time refuses it when the op is defined.

### Types to name

| Type | What it is |
|---|---|
| `ValueOf<typeof IR>` | a value of the IR |
| `ValueOfOp<typeof IR, 'const'>` | a value of one op: its attributes as typed fields, and `attrs` typed |
| `BuilderOfIR<typeof IR>` | a builder of the IR |
| `ModuleOf<typeof IR>`, `FnOf<typeof IR>`, `BlockOf<typeof IR>` | the IR's modules, functions and blocks |
| `ShapeOf<typeof IR>` | the IR's type itself: `{ ops, value, builder }`, what `.op` and `.use` grow |
| `AnyValue`, `AnyBuilder` | a value or builder of an IR whose type is not known: any member, untyped |
| `ValueOfBuilder<T>` | a value of the IR that a builder of type `T` builds (for fragments, below) |
| `Edge` | `{ block, args }`, what `block.to(...)` makes |
| `AttrType`, `OpSpec`, `ReservedAttr` | the attribute types; an op's spec; the names an attribute may not take |

### Narrowing

`v.is('const')` is a type guard: where it holds, `v` is a `ValueOfOp<…, 'const'>` and `v.value` a number, and
`fn.values('const')` gives values of that op. A helper that tests a value is written as a type guard too, and a value
that comes from a call (`v.arg(1)`) narrows once it has a name:

```ts
const small = (v: ValueOf<typeof Mini>): v is ValueOfOp<typeof Mini, 'const'> =>
  v.is('const') && v.value >= -2048 && v.value < 2048;

// a lowering case (section 10)
.op('add', (v, b, [x, y]) => {
  const k = v.arg(1);
  return small(k) ? b.addi(x, k.value) : b.add(x, y);
})
```

Where you know more than the types (a rule leaves a constant there), the `attrs` of a value that is not narrowed is a
record of `any`: `v.arg(1).attrs.value`.

### Passes, rules, lowerings and stage graphs

- `.each(v => …)` of `tk.pass(name)` sees `AnyValue`; `tk.pass<ValueOf<typeof Mini>>(name)` sees Mini's values.
- `.needs({ loops: tk.std.loops })` types the analyses the pass's lambdas receive. Reading one the pass did not ask
  for is a type error (with checks on, a run-time error as well).
- `fn.get(analysis)` has the analysis's result type: `fn.get(tk.analysis('size', fn => fn.size))` is a number.
- Rule bindings are not typed: a pattern is a string, so `({ x, c }) => …` sees `any`. The builder `.to` passes is
  typed, and so is the matched value, a value of the rule set's IR (narrow it with `is` to read its attributes).
- A lowering case `.op('const', (v, b, args) => …)` gets `v` as a value of that op of the source IR and `b` as a
  builder of the target IR. A case for an op the source IR does not have is a type error.
- A stage graph's `get(name)` has the type of that node's value, and each node's function receives its dependencies'
  values typed. A dependency that is not a node yet is a type error.

### Fragments

A fragment's members are typed by the object given to `.op({ … })` or `.builder({ … })`: after `IR.use(cost)`, `v.cost`
has the type the `cost` getter returns, and `IR.extend(names, fragment)` gives the members to those ops' values only.
Inside the object, `this` is a value, or a builder, of any IR (`AnyValue`, `AnyBuilder`), because the fragment does not
know which IR will use it. A builder member that returns a value of that IR names the caller's builder with a `this`
parameter:

```ts
const sugar = tk.fragment('sugar').builder({
  /** x + x */
  twice<T>(this: T, x: Value): ValueOfBuilder<T> {
    return (this as AnyBuilder).add(x, x);
  },
});
const M = Mini.use(sugar);
const e = M.builder();
const two = e.twice(e.const(1)); // a value of M
```

Ops a fragment adds in `.define(ir => …)` are not visible to the types. Name them with its type argument, as the
built-in fragments do: `.define<{ nop: { args: 0; attrs: {} } }>(ir => ir.op('nop'))`.

### The package and the sources

The package's `dist/` holds the JavaScript (ES2022 modules) and the declarations, with maps back to `src/`, which the
package also contains. The JavaScript is what runs: using the package needs no TypeScript tooling. In the toolkit's own
repository, the tests and the applications run the TypeScript sources directly with node's type stripping (node 22.18
or later): the export condition `ctk-source` maps the package to `src/index.ts`, given to node as
`--conditions=ctk-source` and to the type checker as `customConditions`.

## 19. Reference

Every public function, member and option, by object. "Throws" names the errors raised in both check modes.

### `tk`

| Member | Signature | Returns |
|---|---|---|
| `tk.ir` | `(name)` | a new IR, with the built-in op `param` |
| `tk.fragment` | `(name)` | a new fragment |
| `tk.frag` | `{ cfg, ssa, edges, machine, regions }` | the built-in fragments |
| `tk.rules` | `(name, IR)` | a new rule set over the IR's ops; throws unless the second argument is an IR |
| `tk.pass` | `(name)` | a new pass, without a body |
| `tk.analysis` | `(name, compute, { on: 'all' \| 'cfg' })` | an analysis; `on` defaults to `'all'`; throws unless `compute` is a function |
| `tk.seq` | `(...passes)` | a pass that applies them in order |
| `tk.fixpoint` | `(pass, { max: 100 })` | a pass that repeats `pass` until the target's revision stops changing |
| `tk.when` | `(fn => bool, pass)` | a pass that applies `pass` to the functions the predicate accepts |
| `tk.ifChanged` | `(pass, then)` | a pass that applies `then` when `pass` changed the target (its body's boolean or count, else the revision; a skipped pass did not) |
| `tk.choose` | `(alternatives, module => cost)`, `(alternatives, fn => cost, { per: 'fn' })` | a pass, for modules only, that keeps the cheapest alternative, of the module or of each function |
| `tk.emit` | `(from, name?)` | structured text emission with `op`, `inline`, `declaring` and `run` ([section 20](#20-regions-types-and-text)) |
| `tk.lower` | `(from, to, name, { many: false })` | a new lowering between two IRs; `name` defaults to `'<from>-><to>'`; with `many`, a source value stands for a list of target values |
| `tk.instrument` | `(inst \| [inst, …], f)` | `f()`, with the instruments' `before(e)` and `after(e)` called around every step it runs; throws for an object that is no instrument |
| `tk.stage` | `(name, f, target = null)` | `f()`, with `name` as the actor and as a step of kind `'stage'` |
| `tk.instruments` | | `trace({ fns, print, same })`, `time()`, `verify(check)`, `skip(names)`, `only([lo, hi] \| fn => bool)`, `fuel(n)` (section 14) |
| `tk.attr` | `(name, { follows: 'replace' })` | a new side table; `follows` is `'replace'` or absent |
| `tk.graph` | `(name)` | a new stage graph |
| `tk.view.graph` | `({ nodes, succ, entry })` | a graph view for `tk.std`; `entry` defaults to `nodes[0]` |
| `tk.std` | | `fold`, `dce`, `sweep`, `cse`, `hoist`, `verifySSA`, `depthFirst`, `dominators`, `loops`, `scc`, `dataflow`, `asm` |
| `tk.lattice` | | `sets`, `constants`, `TOP` |
| `tk.regs` | `WeakMap` | value to physical register name, read by `v.reg` and `tk.std.asm` |
| `tk.checks` | `(on?)` | whether checks are on; with an argument, sets the mode for objects made from then on |
| `tk.TkError` | class | the toolkit's error class (also exported as `TkError`) |

### IR (`tk.ir(name)`)

| Member | What it does |
|---|---|
| `op(name, spec)` | adds an op (spec fields in section 2); returns the IR. Throws for a name that is not an identifier or that is a method of the builder (`at`, `before`, `block`, `id`, `loc`, `origin`), a name defined already, an `args` that is not a count or `'*'`, an unknown attribute type, an attribute that would hide a value member, an `eval` that is not a function |
| `use(...fragments)` | applies fragments (each once); returns the IR |
| `extend(names, fragmentOrFields)` | applies a fragment, or plain spec fields, to the named ops (a name or an array); returns the IR |
| `builder()` | a builder of free expressions |
| `module()` | a new, empty module |
| `eval(value, ctx = {})` | evaluates an expression with the ops' `eval` lambdas |
| `ops()` | ordered operation handles including the implicit `param`. Completion omits `param` |
| `ops().get(name)` | the op; throws for an unknown name, with a "did you mean" |
| `name`, `ops`, `fragments` | the name, a `Map` of the ops, the fragments used |
| `hasBlocks`, `machine`, `constOp` | set by `cfg` or `edges`; set by `machine` (`{ asm: { kind: template } }`); the op `fold` builds |

An op (`v.op`, `ir.ops().get(name)`) has `name`, `ir`, `spec`, `args` (the count or `'*'`), `attrs`, `attrNames`,
`terminator`, and `hasResult(attrs)`.

### Builder (`IR.builder()`, the `b` of `mod.fn`, of `replaceWith` and of `.to`)

| Member | What it does |
|---|---|
| one method per op | `b.kind(...argValues, ...attrs)` or `b.kind(...argValues, { attr: value })`: creates a value. Throws for a wrong argument count, an unknown, missing or ill-typed attribute, an argument from another IR, function or builder, or an erased argument |
| `current`, `entry` | the block being built; the function's entry block |
| `block(name?)` | a new block (default name `b<n>`; a taken name gets `'`); the builder does not move |
| `at(block)` | continue at the end of a block of the same function; returns the builder |
| `before(value)` | insert before a value; returns the builder |
| `id(n)` | the next value with a result takes the id `n`; returns the builder |
| `loc(where, text = '')`, `loc(null)` | the source position of the values built next, or none; returns the builder |
| `origin(...values)`, `origin()` | the values the values built next (block parameters too) are made from (their `origin()`, followed by `trace()`), or none; returns the builder |
| `fn`, `ir` | the function (an expression graph for `IR.builder()`), the IR |
| `br(block)`, `cbr(cond, then, else)`, `ret(value)` | `tk.frag.cfg`'s terminators; return the builder |
| `phi()` | `tk.frag.ssa`: a phi at the start of the current block |
| `params(block, n, { ids })` | `tk.frag.edges`: `n` new parameters of a block |
| `jump(edge)`, `br(cond, then, else, hint?)`, `switch(x, [[k, edge], …], dflt)`, `ret(...values)`, `trap()` | `tk.frag.edges`'s terminators, with edges `block.to(...args)`; return the builder |
| `branch(kind, own, edges, attrs?)` | `tk.frag.edges`: a terminator of any terminator op of the IR (`args: '*'`), with its own operands, one edge per target and its attributes; returns the builder |

### Module (`IR.module()`)

| Member | What it does |
|---|---|
| `fn(name)` | the function; throws for an unknown name, with a "did you mean" |
| `fn(name, params, body, { entry, ids })` | defines a function (section 4); throws if the IR has no blocks or the name is taken |
| `fns`, `size` | the functions, in definition order; the number of values in all of them |
| `apply(pass)` | applies a pass; returns the module |
| `run(name, args = [], ctx = {})` | runs a function with the ops' `eval` and `control` lambdas and returns its result; `ctx.fuel` (default 10,000,000) bounds the values evaluated |
| `clone()` | an editable copy (section 12) |
| `snapshot()` | a read-only copy, labelled `r<revision>` |
| `diff(snapshot)` | `{ events, toString(), print() }`: the changes since a snapshot of this module |
| `remove(name)` | removes a function; returns the module |
| `adopt(other, names?)` | takes another module's functions, or only the named ones in place of the functions of those names (what `tk.choose` does); throws for an unknown name |
| `ir`, `revision`, `log`, `choices`, `meta` | the IR; a counter every change increments; the change log `{ fn, by, what, value }`; `tk.choose`'s records `{ fn?, picked, costs: [{ name, cost }] }` (`fn` when it chose per function); free data |
| `readOnly`, `label` | whether it is a snapshot; its label |
| `toString()`, `print()` | the text of every function; print it and return the module |

A snapshot's mutations, including `remove` and `adopt`, throw `TkError: snapshot <label> is read-only: .clone() gives
an editable copy`.

### Function (`mod.fn(...)`)

| Member | What it does |
|---|---|
| `blocks`, `entry`, `params` | the blocks in order, the entry block, the parameters (`param` values) |
| `block(name)` | the block; throws for an unknown name, with a "did you mean" |
| `values(kind?)` | the values in block order (an expression graph's in creation order), or those of one op; throws for an unknown op |
| `size` | the number of values |
| `addBlock(name?)` | a new block |
| `eraseAll(values)` | erases a set of values whose uses are all inside the set; returns the count |
| `get(analysis)` | the analysis' result for this revision (section 9) |
| `apply(pass)` | applies a pass; returns the function |
| `graph` | the block graph as a view `{ nodes, entry, succ }` |
| `revision`, `cfgRevision` | change counters (section 9): every change; a change of the control flow |
| `nextId` | the id the next value with a result takes |
| `module`, `name`, `ir`, `expr`, `root`, `meta` | the module (`null` for an expression graph); its name; its IR; whether it is an expression graph; an expression graph's root; free data |
| `toString()`, `print()` | its text; print it and return the function |

### Block (`b.block(name)`, `f.block(name)`)

| Member | What it does |
|---|---|
| `values()` | its values, in order |
| `terminator` | its last value if that is a terminator, else `null` |
| `succs`, `preds` | the blocks its terminator goes to; the blocks whose terminators go to it, each once, in the order their edges were made (a copy; kept as edges are made and unmade, so asking costs no walk over the function; before 0.3.0 in block order) |
| `phis`, `params` | its phis; its parameters (`tk.frag.edges`) |
| `to(...args)` | an edge to this block, passing `args` to its parameters (`tk.frag.edges`) |
| `fn`, `name` | its function, its name |

### Value

Reading: `kind`, `op`, `spec`, `ir`, `args`, `arg(i)`, `attrs` and one getter per attribute, `uses`, `block`, `fn`,
`id`, `name`, `ref`, `hasResult`, `pure`, `erased`, `is(kind, attrs?)`, `targets`, `incomingBlocks`, `edgeArgc`,
`loc` (section 5).

| Member | What it does |
|---|---|
| `named(name)` | names the value; returns it |
| `replaceWith(valueOrBuilderFn)` | section 5; returns the replacement. Throws if the value is erased, the replacement is not a value or belongs to another function |
| `replaceUses(value)` | section 5; returns this value. Throws if the argument is not a value of the same function |
| `erase()` | section 5; throws while uses remain; does nothing to an erased value |
| `moveTo(block)` | section 5; returns the value. Throws for a block of another function |
| `setArg(i, value)`, `swapArgs()` | section 5; return the value. `swapArgs` throws unless the value has two arguments |
| `apply(pass)` | for a value of an expression graph: applies the pass with this value as the root; returns the root afterwards. Throws for a value in a function |
| `history()`, `origin()`, `trace()` | section 13 |
| `toString()`, `print()` | as an expression tree, or as an instruction; print it and return the value |
| `incoming(block, value)` | `tk.frag.ssa`, on a phi: adds an input; returns the phi |
| `own`, `edges`, `setEdge(k, edge)` | `tk.frag.edges`, on a terminator: its own operands; its edges `{ block, args }`; redirects edge `k` and returns the terminator |
| `reg` | `tk.frag.machine`: its register, from `tk.regs`, else its `ref` |

### Fragment (`tk.fragment(name)`)

| Member | What it does |
|---|---|
| `op(members)` | members of every value the fragment is applied to (`this` is the value); getters are kept |
| `builder(members)` | members of the builders of the IRs that use it (`this` is the builder) |
| `define(ir => …)` | setup run once on each IR that uses it |
| `name` | its name |

### Rule set (`tk.rules(name, IR)`)

| Member | What it does |
|---|---|
| `rules()` | view of the rules in order. A combined set can repeat a name. Lookup returns its first rule. Descriptions contain the name and pattern text. |
| `rule(name)` | starts a rule; throws if the set has one of that name |
| `match(pattern)` | the current rule's pattern (section 7), as-patterns `x@op(…)` included; throws for a pattern that does not parse or does not fit the IR |
| `when((bindings, matched) => bool)` | the current rule's condition |
| `to((bindings, b, matched) => value)` | the current rule's replacement; `matched` is the value the pattern matched |
| `names` | the rule names, in order |
| `without(...names)` | a new set without those rules; throws for an unknown name |
| `with(...sets)` | a new set with the other sets' rules after its own |
| `name`, `ir`, `list` | its name, its IR, its rules `{ name, text, pattern, vars, when, to }` |

### Pass (`tk.pass(name)`)

| Member | What it does |
|---|---|
| `each(f)`, `run(f)`, `module(f)`, `rules(...sets)` | the body (section 6); the first three throw if the pass has one already |
| `needs({ name: analysis })` | the analyses the body receives |
| `doc(spec)`, `help(selection)` | attach or resolve documentation (section 8) |
| `params(map)`, `with(values)`, `controls(selection)` | define, bind and inspect parameters |
| `applyTo(target)` | applies the pass to a module, a function or an expression graph, one step per function (a `.module` pass: one step); returns the target. Throws if the pass has no body |
| `name`, `kind` | its name and body kind (`'each'`, `'run'`, `'module'`, `'rules'`) |

A combinator's result has `name` and `applyTo(target)`.

### Analysis (`tk.analysis(name, compute, { on })`)

`analysisName`, `compute(fn)`, `on` (`'all'` or `'cfg'`). A plain function of a function is an analysis too, named by
its JavaScript name and with an optional `on` property.

### Lowering (`tk.lower(from, to, name)`)

| Member | What it does |
|---|---|
| `op(kind, (v, b, args, blocks, inner) => value)` | a case for one or several source ops (section 10); throws for an op the source IR does not have. In a lowering made with `{ many: true }`, each argument is a list, and so is the result |
| `same(...kinds)` | shared operations copied with attributes, target blocks, phi inputs and bodies; throws for an op that one of them does not have |
| `params(p => count)` | with `{ many: true }`: how many parameters a parameter becomes (default 1) |
| `run(module)` | a new module of the target IR; throws for a module of another IR, for a source op without a case, and for a value used before it is lowered |
| `from`, `to`, `name`, `many`, `cases` | the IRs, its name, whether values become lists, a `Map` of its cases |

### Side table (`tk.attr(name, { follows })`)

`set(key, x)` (returns the table), `get(key)`, `has(key)`, `delete(key)`, `name`; a key is a value or a block (any
object). Entries are held weakly. Clones copy the entries of values and blocks; lowerings, those of blocks.

### Stage graph (`tk.graph(name)`)

| Member | What it does |
|---|---|
| `node(name, deps, f, { same })`, `node(name, f, { same })` | defines a stage. If `same(old, now)` is true, the stage keeps its old value and the stages after it keep theirs. Redeclaring the same name with the same result type replaces the computation and dependencies, drops any assigned value, and preserves the live handle and run count. Consumers update on demand. Dependencies must already exist |
| `get(name)` | the stage's value, computed if missing or out of date; throws for an unknown name and for a cycle |
| `set(name, value)` | gives a stage a value of its own; the stages after it are recomputed when read |
| `invalidate(name)` | releases the stage’s own reference to its value, including a value supplied by `set`. Consumers still hold their results until invalidated or recomputed |
| `runs(name)` | how often a stage was computed |
| `names` | the stage names |
| `stages()` | the stage handles in declaration order |
| `stages().get(name)` | the handle for an existing stage |
| `stage.name`, `stage.dependencies()` | stage name and an ordered view of its input handles |
| `stage.get()`, `stage.set(value)`, `stage.invalidate()` | demand, assign or invalidate the selected stage |
| `stage.describe()` | detached name, dependency names, runs, assignment and output label |
| `stage.assigned`, `stage.runs` | current explicit assignment flag and completed computation count |
| `stage.output(label)` | mark a stage as a public output and return the stage. A later label replaces the earlier one |
| `stage.label` | the selected label, or `undefined` for an internal stage |
| `stage.doc(spec)`, `stage.help(selection?)` | attach static or contextual documentation and request it |

### Instruments (`tk.instrument(inst, f)`, `tk.instruments`)

An instrument is `{ before?(e), after?(e) }` (section 14). `before` returns `false` to skip a pass, rule set or module
pass; for a lowering or stage that throws a `TkError`.

| Event member | What it is |
|---|---|
| `name`, `kind` | the step's name; `'pass'`, `'rules'`, `'module'`, `'lowering'` or `'stage'` |
| `slot` | optional occurrence supplied by a pipeline, a replay owner or `tk.changes(pass, target, slot)` |
| `target` | the function or module it runs on, or `null` (a stage without one) |
| `depth`, `parent` | how many steps enclose it; the enclosing step's event, or `null` |
| `changed`, `ms`, `self`, `result` | `after` only: whether it changed something, its time with and without nested steps, what it returned |

| Built-in | Members |
|---|---|
| `trace({ fns, print, same })` | `steps` (`{ seq, pass, slot?, kind, fn, changed, removed?, ir? }`), `of(name)` |
| `time()` | `groupBy(event => key)`, `passes` (by key, default name), `report()`, `print()` |
| `verify(check)` | throws `TkError: after pass <name> on function <fn>: <the check's message>`; throws a `TypeError` for a check that is neither a pass nor a function |
| `skip(names)` | |
| `only([lo, hi])`, `only(fn => bool)` | throws a `TypeError` for anything else |
| `fuel(n)` | `used`, `last` (`{ name, fn }` of the last step that ran) |

### The standard library (`tk.std`, `tk.lattice`)

| Member | Signature | Returns |
|---|---|---|
| `fold`, `dce`, `sweep`, `cse`, `hoist`, `verifySSA` | passes | section 11 |
| `depthFirst` | `(view)` | `{ postorder, rpo, retreating: [{ from, to }] }` |
| `dominators` | `(view, { root })` | `{ idom, rpo, dominates(a, b), children(n), idomOf(n) }`; `on = 'cfg'` |
| `loops` | `(view)` | `{ all, innermostFirst(), of(block), depthOf(block) }`; each loop `{ header, latches, body, exits, preheader, depth, contains(x), values() }`; `on = 'cfg'` |
| `scc` | `(view)` | an array of components, each an array of nodes, callees first |
| `dataflow` | `(view, { dir, bottom, join, equal, transfer, boundary, widen, max })` | `{ in(node), out(node), iterations }` |
| `asm` | `(machineModule)` | `{ lines: [{ text, value }], line(n), find(regex), toString(), print() }`; throws for a module whose IR is not a machine IR, and for an op without a template |
| `tk.lattice.sets` | `{ bottom, join, equal }` | sets under union |
| `tk.lattice.constants` | `{ bottom, join, equal }` | `Map`s from names to values; a conflict joins to `TOP` |
| `tk.lattice.TOP` | symbol | "not a constant" |

A view is a function or `{ nodes, succ, entry }`.

### Errors

The toolkit throws a `TypeError` when the API is used wrongly (a wrong argument count or type, an unknown name) and a
`TkError` when a request is not possible in the IR's current state (erasing a used value, changing a snapshot, a stale
analysis, a rule set that does not terminate). With checks on, an unknown member of a toolkit object is a `TypeError`.

## 20. Regions, types and text

A **region** is a block owned by an operation. It has parameters and ends in `yield`. An operation
can have several such blocks. For example, a conditional chooses one of two bodies. A sum runs the
same body for every index. The body builder runs once during construction. The evaluator decides
how many times the resulting block runs during interpretation.

The examples in this section use functions with a control-flow graph, single-block bodies and
synchronous callbacks. A region can capture values available at its owner. Jumps between regions
are outside this representation. Use ordinary control-flow blocks for jumps.

### Build one body and run it for each index

Run the following JavaScript blocks in order with `node --conditions=ctk-source sums.mjs`
from the repository root. The input of `sum` is a nonnegative integer. The array has at least
that many integer entries.

```js
import { tk } from '@go-go-golems/compiler-toolkit';

const Sums = tk.ir('sums').use(tk.frag.cfg, tk.frag.regions)
  .op('load', { args: 2, type: 'i32', ambient: true, speculate: false,
    eval: ([t, i]) => t[i] })
  .op('sum', {
    args: 1, type: 'i32',
    regions: () => [['i32']],
    eval: ([n], _attrs, _ctx, _v, [body]) => {
      let result = 0;
      for (let i = 0; i < n; ++i) result = (result + body(i)[0]) | 0;
      return result;
    },
  });

const m = Sums.module();
m.fn('prefix', ['n', 't'], (b, n, t) => {
  b.ret(b.sum(n, (sub, i) => sub.load(t, i)));
}, { types: ['i32', 'array'] });

const t = [3, 1, 4, 1];
console.log(m.run('prefix', [0, t]), m.run('prefix', [4, t])); // 0 9
```

`regions(args, attrs)` returns one array of parameter types per body. Here the only parameter is
the index. The array `t` is captured. Returning a value, a list of values or nothing from a builder
inserts the corresponding `yield`. At execution time `body(i)` returns a list of the yielded results.
Even the empty sum builds one body. It performs no loads.

| What to inspect | What it tells you |
|---|---|
| `v.regions`, `block.owner` | Which blocks belong to a value, and which value introduced a block |
| `block.params`, `block.yields` | The local inputs and the operands returned by the body |
| `block.values()`, `block.deep()` | Direct instructions in order, or the same order with each owner's bodies immediately after it |
| `fn.values()`, `block.within(outer)` | The full traversal, or whether a block is inside a particular scope, including itself |
| `v.type`, `v.typed(t)` | Read a result type, or give a parameter that has none its type. A `type` attribute supplies its own value |

An op declares its result with a string or a function `type(v)`. The builder evaluates the
function after constructing the bodies. It may check input types and throw on an invalid
combination. `verifySSA` checks visibility and recomputes declared type functions after edits.

A parameter gets its type when it is made (`opts.types` of `mod.fn`, the op's `regions`), or later through `typed(t)`.
That is a change of the function like any other: the module logs `set-type`, cached analyses are computed again, and a
snapshot refuses it. A type is given once. `typed` with another type throws, because the types of the values that use
the parameter have been computed from the first one.

The type function must return a stable result for the same inputs. Operation-specific widths
and coercions still belong to the IR author.

### Decide which work can move

- `cse` shares a pure computation with dominated blocks and with later uses inside bodies.
  Within a body, earlier computations are visible to its own nested bodies. A sibling cannot
  reuse a value defined inside the first body. The owner itself is excluded from matching.
- `sweep` follows the arguments of a live operation and its enclosing owners. A live owner
  needs the body's parameters and yields. An unobserved store marked `into` can disappear
  together with a body that existed only for that store. An observable store keeps its owners.
- `hoist` moves a pure computation outside a body when neither its arguments nor its own
  captures require that scope. `speculate: false` prevents the move unless the owner guarantees
  execution with `runs(v)`. That promise must hold for **every** body of that operation.
- `ambient: true` prevents `fold` from computing a value using only the arguments. A load
  from a stable input may still be shared. Mark operations that observe mutable state with
  appropriate effects. An owner with an effect in its body is itself impure.

### Copy a body or lower it at a different site

```js
const copy = tk.lower(Sums, Sums, 'copy').same('sum', 'load', 'ret');
const next = copy.run(m).apply(tk.std.cse).apply(tk.std.sweep).apply(tk.std.verifySSA);
console.log(next.run('prefix', [3, t])); // 8
```

`same` copies shared operations, including their bodies, using the target IR's builder. It also
remaps branch targets and edge arguments. Phi inputs are connected after the incoming values
are available. To change a body explicitly, use the fifth argument of a lowering case.

```js
const Plain = tk.ir('plain').use(tk.frag.cfg)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([x, y]) => (x + y) | 0 })
  .op('load', { args: 2, eval: ([xs, i]) => xs[i] });

// Specialize this function for calls whose first argument is exactly four.
const four = tk.lower(Sums, Plain, 'four terms').same('load')
  .op('sum', (v, b, _args, _blocks, inner) => {
    let total = b.const(0);
    for (let i = 0; i < 4; ++i) {
      const [term] = inner.body(v.regions[0], b, [b.const(i)]);
      total = b.add(total, term);
    }
    return total;
  }).run(m);
console.log(four.run('prefix', [4, t])); // 9
```

`inner.body(region, builder, params)` lowers the body afresh at the current insertion point.
The returned list has one entry per yielded operand. `inner.get(source)` reads an existing binding.
`inner.set(source, target)` supplies a binding, for example for an enclosing index when extracting
an inner computation. Bindings belong to the current function lowering.

In a one-to-one lowering a case can pass a record to cooperating cases, for instance an expression
and a bound on its error. Explicit cases must consume such records before an ordinary builder call.
In a `{ many: true }` lowering, each lowered input is a list of target values. A scalar body
parameter becomes a singleton list. A caller may also bind a whole list to one parameter.
Each yield then returns a list for each source operand. `same` requires one target value per
copied operand. Write a case when splitting or joining operands.

### Emit structured text

```js
const js = tk.emit(Sums).doc({ summary: 'Emit the body of prefix.' })
  .op('load', (_, [xs, i]) => xs + '[' + i + ']')
  .op('sum', (v, [n], out) => {
    const acc = out.fresh('sum'), i = out.fresh('i');
    out.line('let ' + acc + ' = 0;');
    out.line('for (let ' + i + ' = 0; ' + i + ' < ' + n + '; ++' + i + ') {');
    out.indented(() => {
      const [term] = out.body(v.regions[0], [i]);
      out.line(acc + ' = (' + acc + ' + ' + term + ') | 0;');
    });
    out.line('}');
    return acc;
  })
  .op('ret', (_, [x], out) => out.line('return ' + x + ';'));
console.log(js.help().summary); // Inspect the declaration without running a case.
console.log(js.run(m.fn('prefix'), ['n', 't']));
```

`tk.emit(ir, name?)` registers cases with `op(kind, callback)` or `op(kinds, callback)`.
A case returns an expression or writes complete lines. `declaring((value, name, text) => line)`
customizes declarations. `inline((value, text) => boolean)` substitutes selected expressions
at each use. Only inline computations safe to repeat at those uses.

`run(fn, parameterNames, indent)` returns the text. The last argument sets the initial indentation.
A writer supplies `line`, `indented`, `fresh`, `ref(value)` and `body(block, parameterNames)`.
The owner chooses the point where the body appears. Its yielded expressions flow back to that
owner. Names and bindings are local to one run. The same operations can emit nested loops for a
second target by changing the callbacks.
