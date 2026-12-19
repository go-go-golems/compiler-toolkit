// checks/12-verifiers.js — the claims of Chapter 12, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const O = require('book:lib/os6');
const P = require('book:lib/programs-12');
const F = require('book:lib/filter11');
const D = require('book:lib/draw');
const { wat } = require('book:lib/wat');
const md = fs.readFileSync(path.join(__dirname, '..', 'chapters', '12-verifiers.md'), 'utf8');
const V = (src, opts) => O.verify(wat(src), opts);

// §12.5's table: verdict and instructions analysed for each extension, without links, with links, with widening
const TABLE = {
  count: [[true, 8], [true, 8], [true, 8]], sum: [[true, 1580], [true, 1580], [true, 50]], word: [[false, 11], [true, 17], [true, 17]],
  wrap: [[false, 12], [false, 12], [false, 12]], spin: [[false, 2], [false, 2], [true, 2]], long: [[false, 100001], [false, 100001], [true, 25]],
  echo: [[true, 13], [true, 13], [true, 13]], flood: [[false, 5], [false, 5], [false, 5]],
};
const SETTINGS = [{ links: false }, { links: true }, { links: true, loops: 'widen' }];
for (const [name, rows] of Object.entries(TABLE)) rows.forEach(([ok, work], i) => {
  const r = V(P[name], SETTINGS[i]);
  assert.strictEqual(r.ok, ok, `${name}, setting ${i}: ${r.error}`);
  assert.strictEqual(r.work, work, `${name}, setting ${i}: ${r.work} instructions analysed`);
});
// the reasons the chapter quotes
assert.strictEqual(V(P.word, { links: false }).pc, 10);
assert(V(P.word, { links: false }).error.includes('16…274'));
assert(V(P.wrap).error.includes('16…274'));
assert(V(P.spin).error.includes('repeats'));
assert(V(P.long).error.includes('more than 100,000 instructions'));
assert(V(P.flood).error.includes('1024…1919'));
assert.deepStrictEqual(V(P.word).result, { lo: 0, hi: 1 });
// §12.3: count: the load gives ⊤, the and gives [0, 15], the result is 1
const c = V(P.count, { trace: true });
assert.strictEqual(O.show(c.states[2].stack[0].v), '⊤'); assert.strictEqual(O.show(c.states[4].stack[0].v), '[0, 15]');
assert.deepStrictEqual(c.result, { lo: 1, hi: 1 });
// the subtraction of §12.3: [0, 112] − 4 is ⊤
assert.strictEqual(O.binop('i32.sub', O.iv(0, 112), O.K(4)), O.TOP);

// §12.4: sum is followed for 113 iterations; widening needs 3 passes; count-to-n costs 7n + 4, and the budget
// rejects n = 14,286; widening costs 25 for n ≥ 10; spin passes widening, with no result
const su = V(P.sum), sw = V(P.sum, { loops: 'widen' });
assert.deepStrictEqual([su.loops[1].passes, sw.loops[1].passes, sw.loops[1].bounded], [113, 3, false]);
for (const n of [2, 10, 100, 1000, 10000, 14285]) assert.strictEqual(V(P.countTo(n)).work, 7 * n + 4, `n = ${n}`);
assert.strictEqual(V(P.countTo(14286)).ok, false);
for (const n of [3, 4, 9, 10, 100, 14286, 100000]) assert.strictEqual(V(P.countTo(n), { loops: 'widen' }).work, 25);
assert.deepStrictEqual([1, 2].map((n) => V(P.countTo(n), { loops: 'widen' })).map((r) => [r.work, r.loops[0].passes]), [[11, 1], [18, 2]]);
// the count-to-n listing of §12.4 is long's body, and the lines of the links rule are the library's
const longMd = md.match(/```wat\n(loop \$next\n[\s\S]*?)\n```/)[1].split('\n').map((l) => l.trim()).join('\n');
assert.strictEqual(longMd, D.funcLines(P.long, 'run').lines.slice(0, -1).join('\n'));
const os6src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'os6.js'), 'utf8');
for (const line of md.match(/```js\nif \(links[\s\S]*?\n```/)[0].split('\n').slice(1, -1)) assert(os6src.includes(line.trim()), `os6.js has: ${line}`);
for (const row of require('../figs/12-verifiers/loops.js').data()) assert.strictEqual(row.unroll, row.n === 1 ? 11 : 7 * row.n + 4);
assert.strictEqual(V(P.spin, { loops: 'widen' }).result, null);
// Walkthrough 12.1: $i at the head is [0, 1] after the join and ⊤ after widening; [0, 111] at the load in pass 3
const wt = V(P.sum, { loops: 'widen', trace: true }).trace;
assert.strictEqual(O.show(wt.find((t) => t.note === 'join').state.locals[1]), '[0, 1]');
assert.strictEqual(O.show(wt.find((t) => t.note === 'widen').state.locals[1]), '⊤');
assert.strictEqual(O.show(wt.filter((t) => t.pc === 8).pop().state.locals[1]), '[0, 111]');

// §12.5 and Figure 12.4: with links, $off is [0, 108] at the load; the else arm knows [109, 255]
const wl = V(P.word, { trace: true });
assert.strictEqual(O.show(wl.states[10].locals[1]), '[0, 108]');
assert.strictEqual(O.show(wl.states[14].locals[1]), '[109, 255]');
// the Careful: Chapter 11's filter is rejected; compared with $len it is accepted after 26 instructions
const LINES = 'to == console && op == write && byte[len - 1] == 10';
assert.strictEqual(V(P.fromFilter(LINES)).ok, false);
const fp = V(P.fromFilter(LINES, { param: true }));
assert(fp.ok); assert.strictEqual(fp.work, 26);

// §12.8: the four extensions on OS-4's bus
const k = new O.Sieve();
for (const n of ['count', 'sum', 'word', 'echo']) k.load(P[n], { name: n });
const bus = O.onBus(k);
assert.strictEqual(bus.run.status, 'done'); assert.strictEqual(bus.views.length, 32);
const T = Object.fromEntries(bus.taps.map((t) => [t.name, t]));
assert.deepStrictEqual(['count', 'sum', 'word', 'echo'].map((n) => T[n].steps), [256, 5672, 468, 416]);
assert.deepStrictEqual(T.count.map.slice(0, 8), [13, 3, 2, 2, 1, 10, 1, 0]);
assert.strictEqual(T.sum.map[0], 32400); assert.strictEqual(T.word.matches, 0); assert.strictEqual(T.echo.out.length, 256);
const range = (name) => { const kk = new O.Sieve(), e = kk.load(P[name], { name }); const s = bus.views.map((v) => e.match(v).steps); return [Math.min(...s), Math.max(...s)]; };
assert.deepStrictEqual(range('count'), [8, 8]); assert.deepStrictEqual(range('sum'), [67, 487]);
assert.deepStrictEqual(range('word'), [12, 15]); assert.deepStrictEqual(range('echo'), [13, 13]);
// both engines agree on every verdict and on the maps
for (const n of ['count', 'sum', 'word', 'echo']) {
  const kk = new O.Sieve(), e = kk.load(P[n], { name: n });
  for (const v of bus.views) assert.strictEqual(e.match(v).verdict, e.native(v), `${n}: engines disagree`);
  assert.deepStrictEqual(Array.from(e.map), Array.from(e.n.map), `${n}: maps differ`);
}
// §12.6: the audit finds no violation, in 25,368 comparisons
let checked = 0;
for (const n of ['count', 'sum', 'word', 'echo']) { const kk = new O.Sieve(), a = O.audit(kk.load(P[n], { name: n }), F.workload().views); assert.strictEqual(a.violations.length, 0, n); checked += a.checked; }
assert.strictEqual(checked, 25368); assert(md.includes('25,368'));

// §12.5 and §12.6: wrap unchecked, and wrap accepted by the broken subtraction, read "motd" from the ring
const leak = (kernel) => { kernel.load(P.wrap, { name: 'wrap', unchecked: kernel === unchecked }); return O.onBus(kernel, { attacker: true }).taps[0].map[0]; };
const unchecked = new O.Sieve();
assert.strictEqual(leak(unchecked), 1685352301);
const broken = new O.Sieve({ bug: 'sub' });
assert.strictEqual(V(P.wrap, { bug: 'sub' }).work, 16);
assert.strictEqual(leak(broken), 1685352301);
assert.strictEqual(String.fromCharCode(...new Uint8Array(new Int32Array([1685352301]).buffer)), 'motd');
const kb = new O.Sieve({ bug: 'sub' }), wb = kb.load(P.wrap, { name: 'wrap' });
const evil = O.onBus(new O.Sieve(), { attacker: true }).views.find((v) => v.len === 2);
const ab = O.audit(wb, [evil]);
assert(ab.violations.some((x) => x.pc === 7 && x.where === 'stack' && x.value === 4294967294 && x.interval === '[0, 108]'));
assert(ab.violations.some((x) => x.where === 'memory' && x.value === 144));

// §12.6: the transfer functions, sampled in the manner of Agni: every concrete result lies in the abstract one
let seed = 12345; const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
const pick = () => { const r = rnd(); return r < 0.3 ? Math.floor(rnd() * 8) : r < 0.6 ? Math.floor(rnd() * 300) : r < 0.8 ? 0xffffffff - Math.floor(rnd() * 8) : Math.floor(rnd() * 2 ** 32); };
const ival = () => { const a = pick(), b = rnd() < 0.3 ? a : pick(); return O.iv(Math.min(a, b), Math.max(a, b)); };
const inside = (a) => (a.lo === a.hi ? a.lo : a.lo + Math.floor(rnd() * (a.hi - a.lo + 1)));
const CONCRETE = { 'i32.add': (x, y) => (x + y) >>> 0, 'i32.sub': (x, y) => (x - y) >>> 0, 'i32.mul': (x, y) => Math.imul(x, y) >>> 0, 'i32.and': (x, y) => (x & y) >>> 0,
  'i32.or': (x, y) => (x | y) >>> 0, 'i32.xor': (x, y) => (x ^ y) >>> 0, 'i32.shl': (x, y) => (x << (y & 31)) >>> 0, 'i32.shr_u': (x, y) => x >>> (y & 31),
  'i32.eq': (x, y) => +(x === y), 'i32.ne': (x, y) => +(x !== y), 'i32.lt_u': (x, y) => +(x < y), 'i32.le_u': (x, y) => +(x <= y), 'i32.gt_u': (x, y) => +(x > y), 'i32.ge_u': (x, y) => +(x >= y),
  'i32.lt_s': (x, y) => +((x | 0) < (y | 0)), 'i32.ge_s': (x, y) => +((x | 0) >= (y | 0)) };
const sample = (op, bug) => { for (let n = 0; n < 4000; n++) { const a = ival(), b = op === 'i32.shl' || op === 'i32.shr_u' ? (rnd() < 0.7 ? O.K(Math.floor(rnd() * 32)) : ival()) : ival(); const x = inside(a), y = inside(b), r = O.binop(op, a, b, bug), z = CONCRETE[op](x, y); if (z < r.lo || z > r.hi) return { a, b, x, y, z, r }; } return null; };
for (const op of Object.keys(CONCRETE)) assert.strictEqual(sample(op), null, `${op} is unsound`);
assert.notStrictEqual(sample('i32.sub', 'sub'), null, 'the broken subtraction is found');
// refinement at a branch keeps every concrete value that takes the branch
for (let n = 0; n < 3000; n++) {
  const op = ['i32.lt_u', 'i32.le_u', 'i32.gt_u', 'i32.ge_u', 'i32.eq', 'i32.ne'][n % 6], A = ival(), B = rnd() < 0.5 ? O.K(pick()) : ival(), x = inside(A), y = inside(B), truth = !!CONCRETE[op](x, y);
  const S = { locals: [A, B], stack: [] }, e = (v, l) => ({ v, links: [{ l, d: 0 }], cmp: null });
  const cond = { v: O.binop(op, A, B), links: [], cmp: { op, a: e(A, 0), b: e(B, 1) } };
  const R = O.refine(S, cond, truth);
  assert(R && x >= R.locals[0].lo && x <= R.locals[0].hi && y >= R.locals[1].lo && y <= R.locals[1].hi, `refine ${op} loses ${x}, ${y}`);
}

// listings: the chapter's count and sum are the programs that run; the load function is the library's
const listing = (name) => D.funcLines(P[name], 'run').lines.slice(0, -1).join('\n');
assert(md.includes('```wat\n' + listing('count') + '\n```'));
const sumBody = D.funcLines(P.sum, "run").lines.slice(0, 22).join('\n');
const sumMd = md.match(/```wat\n(block \$done[\s\S]*?)\n```/)[1].split('\n').map((l) => l.trim()).join('\n');
assert.strictEqual(sumMd, sumBody);
const src6 = fs.readFileSync(path.join(__dirname, '..', 'lib', 'os6.js'), 'utf8');
for (const line of md.match(/```js\nload\(src[\s\S]*?\n```/)[0].split('\n').slice(1, -1)) assert(src6.includes(line.trim()), `os6.js has: ${line}`);
const n6 = src6.split('\n').length; assert(n6 > 380 && n6 < 440, `lib/os6.js is about 400 lines (${n6})`);

for (const id of ['verifier', 'loader']) require(`../sketches/12-verifiers/${id}.js`);
console.log('checks/12-verifiers.js: ok');
