// checks/11-extensible.js — the claims of Chapter 11, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const F = require('book:lib/filter11');
const { wat } = require('book:lib/wat');
const { decode } = require('book:lib/machine');
const md = fs.readFileSync(path.join(__dirname, '..', 'chapters', '11-extensible.md'), 'utf8');

const SRC = {
  errors: ['to == files && op == error', {}],
  lines: ['to == console && op == write && byte[len - 1] == 10', {}],
  template: ['($from == ANY || from == $from) && ($to == ANY || to == $to) && ($op == ANY || op == $op)', { from: -1, to: 0, op: 1 }],
  names: ['to == files && op == get && byte[0] == 110 && byte[1] == 111', {}],
};

// the workload: one OS-4 run, 32 messages; message 7 is the error reply, message 10 cat motd's console write
const w = F.workload();
assert.strictEqual(w.run.status, 'done');
assert.strictEqual(w.views.length, 32);
assert.deepStrictEqual([w.views[7].from, w.views[7].to, w.views[7].op], [1, 1, 3]);
assert.deepStrictEqual([w.views[10].from, w.views[10].to, w.views[10].op], [3, 0, 1]);
assert.deepStrictEqual([w.views[2].from, w.views[2].len], [5, 7]);

// the table of §11.4: steps per message, the same on every message, and every mode, engine and the reference agree
const TABLE = { errors: [8, 317, 10, 10, 1], lines: [15, 653, 25, 25, 13], template: [24, 1024, 33, 10, 13], names: [18, 763, 34, 34, 2] };
for (const [name, [src, values]] of Object.entries(SRC)) {
  const f = F.parse(src), want = TABLE[name];
  assert.strictEqual(F.bytecode(f.root, f.params).length, want[0], `${name}: bytecode length`);
  const runs = ['interpreted', 'compiled', 'specialised'].map((mode) => F.filter(f, { mode, values }));
  let hits = 0;
  w.views.forEach((view, i) => {
    const ref = F.reference(f, view, values);
    runs.forEach((r, j) => {
      const x = r.match(view);
      assert.strictEqual(x.steps, want[1 + j], `${name} ${r.mode} on message ${i}: ${x.steps} steps`);
      assert.strictEqual(x.verdict, ref, `${name} ${r.mode} disagrees with the reference on message ${i}`);
      assert.strictEqual(r.native(view), ref, `${name} ${r.mode}: the browser's engine disagrees on message ${i}`);
    });
    hits += ref;
  });
  assert.strictEqual(hits, want[4], `${name}: messages accepted`);
}

// §11.3: the listing of the console-write filter's bytecode, the interpreter's size and the breakdown of Figure 11.1
const lines = F.parse(SRC.lines[0]);
const listing = F.bytecode(lines.root).map((c) => c.text).join('  ');
assert(md.includes(listing), 'the bytecode listing in §11.3 matches the compiler');
assert.strictEqual(decode(wat(F.INTERP)).funcs[0].code.length, 221);
assert(md.includes('one function of 221 instructions'));
const fig = require('../figs/11-extensible/interp.js').data();
const sum = (role) => fig.per.reduce((s, p) => s + p[role], 0);
assert.deepStrictEqual([fig.setup, sum('fetch'), sum('dispatch'), sum('stack'), sum('work'), fig.total], [5, 164, 250, 182, 52, 653]);
const per = fig.per.map((p) => p.fetch + p.dispatch + p.stack + p.work);
assert.deepStrictEqual(per, [32, 35, 45, 32, 35, 45, 49, 32, 35, 81, 59, 35, 45, 49, 39]);
assert.strictEqual(fig.per[0].fetch, 11, 'fetching an instruction costs eleven steps');
assert.strictEqual(fig.comp.reduce((a, b) => a + b, 0), 25);

// the BYTE sequence quoted in §11.4 is what the compiler emits
const byteSeq = F.compileBody(Object.assign(Object.create(F.parse('byte[0] == 0').root.arg(0)), { args: [] })).join('\n');
assert(md.includes('```wat\n' + byteSeq + '\n```'), 'the BYTE listing matches compileBody');

// Figure 11.3: interpreted = 161k − 5 and compiled = 5k, exactly, for k = 1…8
for (const r of require('../figs/11-extensible/cost.js').data()) {
  assert.strictEqual(r.interpreted, 161 * r.k - 5, `k = ${r.k}`);
  assert.strictEqual(r.compiled, 5 * r.k, `k = ${r.k}`);
  assert.strictEqual(r.n, 4 * r.k);
}

// Walkthrough 11.1 and §11.4: the template specialises from 23 nodes to 7, to == 0 && op == 1; its bytecode is 8
// instructions, interpreted in 317 steps; all-ANY specialises to the constant 1, which runs in 2 steps
const tpl = F.parse(SRC.template[0]), sp = F.specialise(tpl, SRC.template[1]);
assert.deepStrictEqual([sp.before, sp.after, sp.src], [23, 7, 'to == 0 && op == 1']);
assert.strictEqual(F.filter({ root: sp.root, params: [] }, { mode: 'interpreted' }).match(w.views[10]).steps, 317);
const any = F.specialise(tpl, { from: -1, to: -1, op: -1 });
assert.strictEqual(any.src, '1');
assert.strictEqual(F.filter(tpl, { mode: 'specialised', values: { from: -1, to: -1, op: -1 } }).match(w.views[0]).steps, 2);
const motd = F.filter(tpl, { mode: 'specialised', values: { from: 3, to: 0, op: 1 } });
assert.strictEqual(motd.match(w.views[0]).steps, 15, 'from = cat motd: 15 steps');

// §11.8: the three runs of the table, from OS-4's own counters
const errors = F.parse(SRC.errors[0]);
const base = F.bus({ mode: 'record' }), user = F.bus({ mode: 'user', f: errors }), kern = F.bus({ mode: 'kernel', f: errors });
const row = (r) => { const c = r.run.counters, mon = r.kernel.procs.find((p) => p.name === 'monitor'); return [mon.stats.received, c.bytes, c.switches, c.crossings + (r.tap.filter ? r.tap.runs : 0), c.steps + r.tap.steps]; };
assert.deepStrictEqual(row(base), [0, 1016, 34, 300, 8135]);
assert.deepStrictEqual(row(user), [32, 1908, 54, 332, 8775]);
assert.deepStrictEqual(row(kern), [1, 1036, 35, 333, 8465]);
for (const r of [base, user, kern]) assert.strictEqual(r.output, base.output, 'the watcher does not change what the system prints');
assert.strictEqual(user.count, 1); assert.strictEqual(kern.count, 1);
assert.strictEqual(kern.tap.runs, 32); assert.strictEqual(kern.tap.steps, 320);
const cw = F.parse('to == console && op == write');
const u2 = F.bus({ mode: 'user', f: cw }), k2 = F.bus({ mode: 'kernel', f: cw });
assert.deepStrictEqual([u2.count, k2.count, u2.run.counters.bytes - k2.run.counters.bytes, u2.run.counters.switches - k2.run.counters.switches], [13, 13, 427, 10]);
for (const n of ['1,016', '1,908', '1,036', '8,135', '8,775', '8,465', '872 of 892', '19 of 20', 'Steps fall by 310', '427 bytes and 10 switches']) assert(md.includes(n), `the chapter states ${n}`);

// the sketch parameters the chapter links exist
for (const id of ['filter', 'specialise']) require(`../sketches/11-extensible/${id}.js`);
console.log('checks/11-extensible.js: ok');
