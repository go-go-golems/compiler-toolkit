// checks/05-continuations.js — the claims of Chapter 5, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate, Machine } = require('book:lib/machine');
const P = require('book:lib/programs'), P4 = require('book:lib/programs-04'), P5 = require('book:lib/programs-05');
const { os2 } = require('book:lib/os2'), { asyncified, runAsyncify, runSuspend, DATA } = require('book:lib/asyncify-05');
const md = fs.readFileSync(path.join(__dirname, '../chapters/05-continuations.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say: ${s}`);

// §5.1: upper stopped in its first getc
{
  const m = new Machine(decode(wat(P.upper)), { os: { putc() {}, getc: () => Machine.SUSPEND } });
  m.call('_start').run();
  const s = m.snapshot();
  assert.deepStrictEqual([s.status, s.frames.length, s.frames[0].func, s.frames[0].pc, s.frames[0].locals, s.frames[0].labels.map((l) => l.pc), s.stack, s.pending.name], ['suspended', 1, 2, 3, [0], [0, 1], [], 'getc']);
  assert.strictEqual(JSON.stringify(s).length, 263); has('263 bytes as JSON');
  assert.strictEqual(decode(wat(P.upper)).funcs[0].code[2].op, 'call');
}
// §5.3: the two versions of upper, run as printed
const block = md.match(/```js\n(function upperBlocking[\s\S]*?)\n```/)[1];
const { upperBlocking, upperRipped } = new Function(block + '\nreturn { upperBlocking, upperRipped };')();
{
  const input = [...'hi!'].map((c) => c.charCodeAt(0)); let i = 0; const out = [];
  upperBlocking(() => (i < input.length ? input[i++] : -1), (c) => out.push(c));
  assert.strictEqual(String.fromCharCode(...out), 'HI!');
}
const rippedDone = new Promise((resolve) => {
  const input = [...'hi!'].map((c) => c.charCodeAt(0)); let i = 0; const out = [];
  upperRipped((k) => setImmediate(() => k(i < input.length ? input[i++] : -1)), (c) => out.push(c), () => resolve(String.fromCharCode(...out)));
  assert.strictEqual(out.length, 0, 'upperRipped returns before it has read anything');
});
// §5.5: one-shot, and multi-shot by copying
{
  const mod = decode(wat(P.upper)), out = [];
  const m = new Machine(mod, { os: { putc: (c) => out.push(c), getc: () => Machine.SUSPEND } });
  m.call('_start').run(); assert.strictEqual(m.status, 'suspended');
  const snap = m.snapshot();
  m.resume(104);
  assert.throws(() => m.resume(105), (e) => e.message === 'resume: the machine is running, not suspended');
  has('Error: resume: the machine is running, not suspended');
  m.run(); assert.deepStrictEqual([m.status, String.fromCharCode(...out)], ['suspended', 'H']);
  const futures = [104, 120].map((v) => { const o = []; const c = Machine.restore(mod, { os: { putc: (x) => o.push(x), getc: () => Machine.SUSPEND } }, snap); c.resume(v); c.run(); return String.fromCharCode(...o); });
  assert.deepStrictEqual(futures, ['H', 'X']);
  const ms = new Machine(decode(wat(P4.sort)), { os: { putc() {}, getc: () => Machine.SUSPEND } }); ms.call('_start').run();
  assert.strictEqual(JSON.stringify(ms.snapshot()).length, 131340); has('131,340 bytes');
}
// Figure 5.1: deep(3) suspended in its second getc, two representations
{
  const T = require('../figs/05-continuations/frames.js').teaching(), A = require('../figs/05-continuations/savearea.js').asyncify();
  assert.deepStrictEqual(T.snap.frames.map((f) => [f.pc, f.locals]), [[3, [72]], [1, []], [1, []], [1, []]]);
  assert.deepStrictEqual([A.end - DATA - 8, A.header, A.words], [32, [56, 1024], [0, 0, 0, 0, 0, 0, 0, 72]]);   // call site, local; innermost first
  assert.strictEqual(JSON.stringify(T.snap).length, 448);
  // §5.5: a page as JSON is about two characters per byte
  assert.ok(131340 > 2 * 65536 && 131340 < 2 * 65536 + 300);
}
// §5.6: two tickers; the mix under both policies; greedy
{
  const r = os2([{ name: 'a', src: P5.ticker('a', 3) }, { name: 'b', src: P5.ticker('b', 3) }]);
  assert.deepStrictEqual([r.output, r.counters.steps, r.counters.crossings, r.counters.switches], ['ababab', 86, 14, 7]);
  const { MIX, INPUT } = require('../figs/05-continuations/os2run.js');
  const want = { fibers: ['azaaaazHzI!', 619, 173, 446, 0, 9, [619, 80, 505]], blocking: ['HI!aaaaazzz', 1183, 173, 0, 1010, 2, [620, 687, 1183]] };
  for (const [policy, w] of Object.entries(want)) {
    const x = os2(MIX, { input: INPUT, policy }), c = x.counters;
    assert.deepStrictEqual([x.output, c.clock, c.steps, c.idle, c.busy, c.switches, x.procs.map((p) => p.end)], w, policy);
    // every process writes what it writes when run alone
    assert.deepStrictEqual(x.procs.map((p) => p.output), ['HI!', 'aaaaa', 'zzz']);
    assert.strictEqual(c.clock, c.steps + c.idle + c.busy);
  }
  const g = os2([{ name: 'greedy', src: P5.greedy(2000) }, { name: 'upper', src: P.upper }], { input: [[100, 'x']] });
  const echo = g.out.find((o) => o.pid === 2);
  assert.deepStrictEqual([g.procs[0].steps, echo.at, echo.at - 100], [16010, 16029, 15929]);
  has('16,010 steps'); has('tick 16,029'); has('15,929 ticks');
  // Figure 5.4: the events of upper and a ticker with h at tick 200
  const hr = require('../figs/05-continuations/handler.js').run(), L = hr.log;
  assert.deepStrictEqual([L.find((e) => e.kind === 'block').clock, L.find((e) => e.kind === 'wake' && e.pid === 1).clock, hr.out.find((o) => o.pid === 1).at, L.find((e) => e.kind === 'end' && e.pid === 1).clock], [2, 200, 216, 224]);
}
// §5.7: Asyncify's sizes and costs, on both engines
{
  const counts = (b) => decode(b).funcs.reduce((s, f) => s + f.code.length, 0);
  for (const d of [0, 1, 2, 3, 4, 8]) {
    const name = 'deep' + d, src = wat(P5.deep(d)), o1 = asyncified(name, 'o1'), a0 = asyncified(name, 'asy0'), a1 = asyncified(name, 'asy1');
    for (const b of [o1, a0, a1]) assert.ok(validate(decode(b)).ok && WebAssembly.validate(b));
    assert.deepStrictEqual([src.length, o1.length, a0.length, a1.length, counts(o1), counts(a1)], [109 + 6 * d, 104 + 6 * d, 567 + 177 * d, 505 + 159 * d, 22 + 2 * d, 147 + 79 * d], name);
    const base = runAsyncify(a1, { initial: 'hi!' }), one = runAsyncify(a1, { chunks: ['hi!'] }), three = runAsyncify(a1, { chunks: ['h', 'i', '!'] });
    const s0 = runSuspend(P5.deep(d), { initial: 'hi!' }), s1 = runSuspend(P5.deep(d), { chunks: ['hi!'] }), s3 = runSuspend(P5.deep(d), { chunks: ['h', 'i', '!'] });
    assert.deepStrictEqual([one.steps - base.steps, (three.steps - base.steps) / 3, one.saved, one.crossings - base.crossings], [108 + 65 * d, 108 + 65 * d, [8 + 8 * d], 6], name);
    assert.deepStrictEqual([s1.steps - s0.steps, s3.steps - s0.steps, s1.crossings - s0.crossings], [0, 0, 0], name);
    for (const r of [base, one, three, s0, s1, s3]) assert.strictEqual(r.output, 'HI!');
    // the browser's engine with the same driver: same output, crossings and saved bytes
    for (const chunks of [['hi!'], ['h', 'i', '!']]) {
      const n = runAsyncify(a1, { chunks, engine: 'native' }), t = runAsyncify(a1, { chunks });
      assert.deepStrictEqual([n.output, n.crossings, n.saved, n.suspensions], [t.output, t.crossings, t.saved, t.suspensions], `${name} native`);
    }
    if (d === 0) { assert.deepStrictEqual([s0.steps, base.steps], [60, 151]); }
  }
  for (const n of [108, 173, 238, 368, 628]) has(`| ${n} `);
}
rippedDone.then((out) => { assert.strictEqual(out, 'HI!'); console.log('checks/05-continuations.js: ok'); }).catch((e) => { console.error(e); process.exit(1); });
