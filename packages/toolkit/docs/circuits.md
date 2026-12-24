# Compiling circuits

A hardware compiler is a compiler like any other: it reads a text, and it moves the program through several languages,
each one closer to the machine. This page shows how to build one with the toolkit. The example is a counter. It starts as
a program of words, a pass finds the enable input of its flip-flops, a lowering breaks the words into bits, and every step
is checked by running both versions.

The [guide](guide.md) explains the parts one by one. The textbook "From HDL to bitstream" uses the same conventions for a
complete flow from Verilog to the configuration bits of an iCE40 chip.

To run the example, use Node.js 22.18 or later. Run `npm ci` at the repository root, then copy
the JavaScript blocks below in order into `counter.mjs` there. Run `node --conditions=ctk-source counter.mjs`.
The example checks an intentionally incorrect rewrite near the end. The final block shows how to
reuse earlier results when an edit leaves the circuit unchanged.

## One run of a function is one clock cycle

A circuit has no order in time. Everything in it happens in every clock cycle. This fits a function with a single block:
its values are the wires, and one run of it is one cycle.

- `input` and `output` read and write the pins.
- `reg` gives the value of a register at the beginning of the cycle.
- `next` says what the register holds at the beginning of the following one. It has an effect, and `into: 0` says on what:
  on the register that its first argument reads.
- `end` ends the block. The outputs are effects, so there is nothing to return.

Every level of the compiler needs these ops, so they are a fragment. The state lives in the context of the run.

```js
import { tk } from '@go-go-golems/compiler-toolkit';

const clocked = tk.fragment('clocked').define(ir => ir
  .op('input', { attrs: { pin: 'str', w: 'int?' }, eval: (_, { pin }, m) => m.in[pin] })
  .op('reg', { attrs: { reg: 'str', w: 'int?' }, eval: (_, { reg }, m) => m.now[reg] ?? 0 })
  .op('next', { args: '*', effect: 'write', into: 0, result: false,
    eval: ([q, d, enable = 1], _, m, v) => { m.next[v.arg(0).reg] = enable ? d : q; } })
  .op('output', { args: 1, attrs: { pin: 'str' }, effect: 'write', result: false, eval: ([x], { pin }, m) => { m.out[pin] = x; } })
  .op('end', { terminator: true, control: () => ({ ret: 0 }) }));

// run a circuit for some cycles; `drive(t)` gives the inputs, and the result is what the outputs showed
const simulate = (mod, cycles, drive) => {
  const m = { in: {}, now: {}, next: {}, out: {} }, seen = [];
  for (let t = 0; t < cycles; t++) { m.in = drive(t); mod.run('top', [], m); m.now = { ...m.now, ...m.next }; seen.push({ ...m.out }); }
  return seen;
};
```

A register is read and written in the same function, and the two are not connected by an argument from `next` back to
`reg`. So the values stay in an order in which every value comes after what it reads, although the circuit has a loop.

## Two languages

The first one computes with words. Each op knows its width `w`. The second one has only gates. Both use the fragment.

```js
const cut = (x, w) => (x & (2 ** w - 1)) >>> 0;
const Words = tk.ir('words').use(tk.frag.cfg, clocked)
  .op('const', { attrs: { value: 'int' }, eval: (_, { value }) => value })
  .op('add', { args: 2, attrs: { w: 'int' }, commutative: true, eval: ([a, b], { w }) => cut(a + b, w) })
  .op('eq', { args: 2, attrs: { w: 'int' }, commutative: true, eval: ([a, b]) => +(a === b) })
  .op('mux', { args: 3, attrs: { w: 'int' }, eval: ([s, a, b]) => (s ? a : b) });
const Gates = tk.ir('gates').use(tk.frag.cfg, clocked)
  .op('const', { attrs: { value: 'int' }, eval: (_, { value }) => value })
  .op('and', { args: 2, commutative: true, eval: ([a, b]) => a & b })
  .op('xor', { args: 2, commutative: true, eval: ([a, b]) => a ^ b })
  .op('not', { args: 1, eval: ([a]) => a ^ 1 });

// if (on) n <= n == 9 ? 0 : n + 1;
const text = ['module top(input clk, input on, output [3:0] digit);', '  reg [3:0] n = 0;', '  assign digit = n;', '  always @(posedge clk) if (on) n <= n == 9 ? 0 : n + 1;', 'endmodule'];
const words = Words.module();
words.fn('top', [], b => {
  const on = b.input({ pin: 'on', w: 1 }), n = b.reg({ reg: 'n', w: 4 }).named('n');
  b.loc('top.v:4', text[3].trim());
  const up = b.mux(b.eq(n, b.const(9), { w: 4 }), b.const(0), b.add(n, b.const(1), { w: 4 }), { w: 4 });
  b.next(n, b.mux(on, up, n, { w: 4 }));
  b.loc(null).output(n, { pin: 'digit' });
  b.end();
});
const drive = t => ({ on: +(t % 3 !== 1) });
simulate(words, 8, drive).map(o => o.digit).join(); // '0,1,1,2,3,3,4,5'
```

`b.loc` gives the values the line of the text that they come from. Everything that is made from them later remembers it.

## A pass of your own

`on ? up : n` is a choice for every bit. But a flip-flop can keep its value by itself: it has an enable input. The pass
looks for a register whose next value is a choice between something and the register itself.

```js
const enables = tk.pass('enables').each((v, b) => {
  if (!v.is('next') || v.args.length > 2) return;
  const [q, d] = v.args;
  if (d.is('mux') && d.arg(2) === q) v.replaceWith(b => b.next(q, d.arg(1), d.arg(0)));
});
const before = simulate(words, 40, drive);
words.apply(tk.seq(enables, tk.std.sweep));
words.fn('top').values('mux').length; // 1
JSON.stringify(simulate(words, 40, drive)) === JSON.stringify(before); // true
```

`tk.std.sweep` removes the choice that nobody reads any more. `dce` would do it here, too. But only `sweep` removes a
register that merely feeds itself, because it knows from `into` that a `next` matters only while its register does.

Local rewriting is better written as rules. Two things help in circuits. An op with `commutative: true` matches in both
orders, so one rule for `and(x, const 1)` is enough. And `tk.std.cse` finds equal gates in either order.

## From words to bits

A lowering with `{ many: true }` lets one value stand for a list of values. So a word becomes the list of its bits, and an
op that only moves bits around needs no gate at all.

```js
const bits = tk.lower(Words, Gates, 'bits', { many: true })
  .op('const', (v, b) => [0, 1, 2, 3].map(k => b.const(v.value >> k & 1)))
  .op('input', (v, b) => b.input({ pin: v.pin }))
  .op('reg', (v, b) => Array.from({ length: v.w }, (_, k) => b.reg({ reg: `${v.reg}[${k}]` })))
  .op('add', (v, b, [x, y]) => {
    let carry = b.const(0);
    return x.map((p, k) => {
      const half = b.xor(p, y[k]), sum = b.xor(half, carry);
      carry = b.not(b.and(b.not(b.and(p, y[k])), b.not(b.and(half, carry))));
      return sum;
    });
  })
  .op('eq', (v, b, [x, y]) => x.map((p, k) => b.not(b.xor(p, y[k]))).reduce((p, q) => b.and(p, q)))
  .op('mux', (v, b, [[s], x, y]) => x.map((p, k) => b.xor(y[k], b.and(s, b.xor(p, y[k])))))
  .op('next', (v, b, [q, d, enable]) => { q.forEach((r, k) => b.next(r, d[k], ...(enable || []))); })
  .op('output', (v, b, [x]) => { x.forEach((p, k) => b.output(p, { pin: `${v.pin}[${k}]` })); })
  .same('end');
const gates = bits.run(words);

const tidy = tk.pass('tidy').rules(tk.rules('tidy', Gates)
  .rule('and-0').match('and(x, const 0)').to((_, b) => b.const(0))
  .rule('and-1').match('and(x, const 1)').to(({ x }) => x)
  .rule('xor-0').match('xor(x, const 0)').to(({ x }) => x)
  .rule('xor-1').match('xor(x, const 1)').to(({ x }, b) => b.not(x))
  .rule('not-not').match('not(not(x))').to(({ x }) => x));
const count = () => gates.fn('top').values().filter(v => ['and', 'xor', 'not'].includes(v.kind)).length;
console.log(count()); // 55
gates.apply(tk.fixpoint(tk.seq(tk.std.fold, tidy, tk.std.cse, tk.std.sweep)));
console.log(count()); // 19
```

## Is it still the same circuit?

A pass over a circuit can be tested by running the circuit before and after it. `tk.instruments.verify` does this after
every pass, without a change to the passes:

```js
const digit = o => (o.digit !== undefined ? o.digit : [0, 1, 2, 3].reduce((n, k) => n | o[`digit[${k}]`] << k, 0));
const random = Array.from({ length: 200 }, (_, t) => ({ on: (t * 7919 >> 3) & 1 }));
const wanted = simulate(words, 200, t => random[t]).map(digit).join();
const same = f => {
  if (simulate(f.module, 200, t => random[t]).map(digit).join() !== wanted) throw new Error('another circuit');
};
const again = bits.run(words);
tk.instrument(tk.instruments.verify(same), () => again.apply(tk.seq(tk.std.fold, tidy, tk.std.cse, tk.std.sweep)));

const wrong = tk.pass('wrong').rules(tk.rules('wrong', Gates).rule('oops').match('and(x, not(y))').to(({ x }) => x));
let detected = false;
try {
  tk.instrument(tk.instruments.verify(same), () => again.apply(wrong));
} catch (err) {
  if (!String(err).includes('another circuit')) throw err;
  detected = true;
}
if (!detected) throw Error('the incorrect rewrite passed verification');
```

Random inputs find most mistakes, but not all. For a proof, compare the logic in front of every register and every output:
two circuits with the same registers are equal if these functions are equal. Decision diagrams or a SAT solver can do it.

And every bit knows the line that it comes from:

```js
String(gates.fn('top').values('next')[0].arg(1).trace()).includes('top.v:4'); // true
```

## The whole compiler as a graph

`tk.graph` runs only the stages that a change reaches. For a hardware compiler this matters, because placement and routing
take much longer than the front end. Let a stage keep its old value if the new one says the same (`{ same }`). Then a
remark in the text stops at the program of words, and the placement stays valid:

```js
const parse = src => src.split('\n').map(l => l.replace(/\/\/.*/, '').trim()).filter(Boolean).join('\n');
const flow = tk.graph('chip')
  .node('text', () => text.join('\n'))
  .node('tree', ['text'], parse, { same: (x, y) => x === y })
  .node('gates', ['tree'], () => bits.run(words))
  .node('chip', ['gates'], g => `${g.fn('top').values('reg').length} flip-flops placed`);
flow.get('chip'); // '4 flip-flops placed'
flow.set('text', text.join('\n') + ' // a remark');
flow.get('chip'); // '4 flip-flops placed'
[flow.runs('tree'), flow.runs('gates'), flow.runs('chip')].join(); // '2,1,1'
```

## What to know before you start

These points came up while a complete flow was built on the toolkit.

- **Widths are attributes.** The toolkit does not check that the two arguments of an `add` have fitting widths. A
  verifying pass of your own is worth having. The op that `fold` builds may have one attribute only, so a constant has no
  width, and whoever reads it cuts it.
- **One result per value.** A full adder has a sum and a carry. Make them two ops with the same arguments, and `cse` and
  the mapper keep them together. A block RAM with 16 output bits needs one op for the memory and one for each bit.
- **Reserved names.** An attribute cannot be called `name`, `args`, `uses` or `id`. The examples use `reg` and `pin`. An op
  cannot be called like a method of the builder: `at`, `before`, `block`, `id`, `loc` or `origin`. A delay by one cycle is
  better called `delay`.
- **Rules can take turns.** Two rules that are both right can undo each other for ever. The driver stops after 10,000
  steps (20 for each value, in a large function) and names the last rule. Random programs find such pairs. The remedy is a number that every rule makes smaller.
- **Tables that a pass keeps between runs must not depend on the order of the questions.** If a memo table stores one of
  several equal answers, always store the same one. Otherwise the result of a pass depends on what ran before it.
- **Compile the simulation.** `mod.run` is fine for tests. For millions of cycles, write the function out as one
  JavaScript function: walk the values once and print an expression for each. For a serial receiver with 78
  cells, this took 70 ns a cycle in place of 60 µs.
