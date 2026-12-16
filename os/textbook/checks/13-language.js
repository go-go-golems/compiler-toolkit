// checks/13-language.js — the claims of Chapter 13, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const O = require('book:lib/os7');
const P = require('book:lib/programs-13');
const { wat } = require('book:lib/wat');
const md = fs.readFileSync(path.join(__dirname, '..', 'chapters', '13-language.md'), 'utf8');
const run = (src, opts, sched) => new O.Monolingual(src, opts).run(sched);

// §13.7's table: the pipeline with 20 messages, in three configurations and on both engines
const T = [[{ arrangement: 'many' }, 1444, 47], [{ arrangement: 'many', checks: true }, 1844, 47], [{ arrangement: 'one' }, 2964, 7]];
for (const [opts, steps, crossings] of T) {
  const r = run(P.pipeline(20), opts), n = run(P.pipeline(20), { ...opts, engine: 'native' });
  assert.strictEqual(r.output, '2470\n'); assert.strictEqual(n.output, '2470\n');
  assert.deepStrictEqual([r.counters.steps, r.counters.crossings], [steps, crossings], JSON.stringify(opts));
  assert.strictEqual(n.counters.crossings, crossings, 'the browser’s engine makes the same crossings');
}
for (const s of ['1,444', '1,844', '2,964', '1,520']) assert(md.includes(s), `the chapter states ${s}`);
// the decomposition: 400 steps of checks (5 for each of 80 accesses), 580 in k_send and 520 in k_recv
const k = new O.Monolingual(P.pipeline(20)), m = k.instances[0].m, per = {};
for (const name of ['gen', 'sum']) { m.call(name); while (m.running) { const e = m.step(); const f = m.mod.funcName(e.func); per[f] = (per[f] || 0) + 1; } }
const fidx = (name) => { const t = k.instances[0].text.split('\n').filter((l) => l.trim().startsWith('(func')); return `f${t.findIndex((l) => l.includes(`$${name} `) || l.includes(`$${name})`)) + 1}`; };
assert.strictEqual(per[fidx('k_send')], 580); assert.strictEqual(per[fidx('k_recv')], 520);
assert.strictEqual(1844 - 1444, 5 * 80);
assert.strictEqual(2964 - 1444, 400 + 580 + 520 + 20);
// Figure 13.3: an instance per process makes exactly 2n more crossings, for every n measured
for (const r of require('../figs/13-language/cost.js').data()) {
  assert.strictEqual(r.many.crossings - r.one.crossings, 2 * r.n, `n = ${r.n}`);
  assert.strictEqual(r.checked.steps - r.many.steps, 5 * 4 * r.n, `n = ${r.n}: five steps per checked access`);
}

// Figure 13.4: the trusted lines of code, counted from the sources, are the numbers the chapter states
const files = require('../figs/13-language/tcb.js').files();
const many = O.tcb('many', files), one = O.tcb('one', files), sum = (t) => t.reduce((s, x) => s + x.lines, 0);
assert.deepStrictEqual(one.map((x) => x.lines), [307, 47, 71, 138, 203]);
assert.deepStrictEqual(many.map((x) => x.lines), [307, 47]);
assert.deepStrictEqual([sum(many), sum(one)], [354, 766]);
for (const s of ['(307 lines)', '(47)', '(71)', '(138)', '(203)', '766 lines against 354', 'from 354 to 766']) assert(md.includes(s), `the chapter states ${s}`);

// §13.8: snoop, three ways; the buggy module is valid WebAssembly
const ok = run(P.snoop, { arrangement: 'one' });
assert.strictEqual(ok.output, ''); assert.strictEqual(ok.failures[0].name, 'snoop'); assert.strictEqual(ok.failures[0].error, 'unreachable executed');
assert.strictEqual(run(P.snoop, { arrangement: 'one', bug: 'signed' }).output, '4242\n');
assert.strictEqual(run(P.snoop, { arrangement: 'many', bug: 'signed', checks: true }).output, '0\n');
assert.strictEqual(run(P.snoop, { arrangement: 'many' }).output, '0\n');
const buggy = O.compile(P.snoop, { arrangement: 'one', bug: 'signed' }).modules[0].text;
assert(WebAssembly.validate(wat(buggy)), 'validation accepts the buggy module');
assert.strictEqual(O.regionOf(1) - O.regionOf(0), 1024 * 4);
assert.strictEqual(-1024 >>> 0, 4294966272); assert(md.includes('4,294,966,272'));
assert.deepStrictEqual(require('../figs/13-language/bug.js').runs().map((x) => x.load && x.load.mem.at), [undefined, 8192, 8192]);

// §13.5 and Figure 13.1: state spill: 8 bytes held for the clients, and the numbers start again
const spill = require('../figs/13-language/spill.js');
const a = spill.run(P.spill), b = spill.run(P.nospill);
assert.deepStrictEqual(a.first, ['1.1 11', '1.2 12', '2.1 21']); assert.deepStrictEqual(a.second, a.first); assert.strictEqual(a.bytes, 8);
assert.deepStrictEqual(b.second, ['1.3 11', '1.4 12', '2.2 21']); assert.strictEqual(b.bytes, 0);

// the listings are the programs that run, and the got[i] code is the compiler's
const fence = (lang, start) => { const re = new RegExp('```' + lang + '\\n(' + start + '[\\s\\S]*?)\\n```'); return md.match(re)[1]; };
assert.strictEqual(fence('text', 'process gen'), P.pipeline(20));
assert.strictEqual(fence('text', 'process vault'), P.snoop);
const text = O.compile(P.pipeline(20)).modules[0].text.split('\n').map((l) => l.trim());
const got = fence('wat', 'local.get \\$i').split('\n').map((l) => l.replace(/;;.*$/, '').trim());
assert.strictEqual(fence('wat', 'local.get \\$i').split('\n').filter((l) => /;; check$/.test(l)).length, 5, 'five instructions are marked as the check');
const unchecked = O.compile(P.pipeline(20), { arrangement: 'many', checks: false }).modules[1].text.split('\n').map((l) => l.trim());
const plain = got.filter((g, i) => !/;; check$/.test(fence('wat', 'local.get \\$i').split('\n')[i]) && g !== 'unreachable' && g !== 'if' && g !== 'end');
assert(unchecked.some((l, i) => plain.every((g, j) => unchecked[i + j] === g)), 'the unchecked read is the checked one minus the marked lines');
const at = text.findIndex((l, i) => got.every((g, j) => text[i + j] === g));
assert(at >= 0, 'the got[i] listing appears in the compiled module');

// every system gives the same output on both engines
for (const src of [P.pipeline(5), P.snoop]) for (const arrangement of ['one', 'many']) assert.strictEqual(run(src, { arrangement }).output, run(src, { arrangement, engine: 'native' }).output);

require('../sketches/13-language/memory.js');
console.log('checks/13-language.js: ok');
