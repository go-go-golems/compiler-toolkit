// checks/23-frontiers.js — the claims of Chapter 23, asserted against the example operating systems that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate } = require('book:lib/machine');
const A = require('book:lib/atlas23'), Q = require('book:lib/programs-23');
const md = fs.readFileSync(path.join(__dirname, '../chapters/23-frontiers.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say: ${s}`);
const f = (n) => n.toLocaleString('en-US');

require('wabt')().then((wabt) => {
  // the workload's versions assemble as wabt assembles them and validate on both engines
  for (const [k, src] of Object.entries(Q)) {
    if (typeof src !== 'string' || !src.startsWith('(module')) continue;   // hello7 is OS-7's own language
    const ref = Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(src)), ref, `${k}: lib/wat.js and wabt disagree`);
    assert.ok(validate(decode(wat(src))).ok && WebAssembly.validate(wat(src)), `${k} validates`);
  }
  // §23.1: the first table, against the Preface's list and the modules' sizes (lines, within 15%, while others edit)
  const preface = fs.readFileSync(path.join(__dirname, '../chapters/00-preface.md'), 'utf8');
  for (const a of A.ATLAS) {
    assert.ok(new RegExp(`\\| ${a.os} \\| ${a.name} \\|`).test(preface), `${a.os} ${a.name} is in the Preface's table`);
    const row = md.split('\n').find((l) => l.startsWith(`| ${a.os} | ${a.name} |`));
    assert.ok(row, `${a.os} has a row`);
    const file = path.join(__dirname, `../lib/${a.file}.js`), cell = row.split('|').slice(-2, -1)[0].trim();
    if (fs.existsSync(file)) {
      const lines = (fs.readFileSync(file, 'utf8').match(/\n/g) || []).length, stated = +cell.replace(/,/g, '');
      assert.ok(Math.abs(lines - stated) <= 0.15 * stated, `${a.os}: the chapter says ${stated} lines, the module has ${lines}`);
    } else assert.strictEqual(cell, 'not measured', `${a.os} has no module, so its size is not measured`);
  }
  // the second table: every system's run, with its own module
  const want = {
    'OS-0': [80, 7, 0], 'OS-1': [6, 2, 6], 'OS-2': [80, 7, 0], 'OS-3': [80, 7, 0], 'OS-4': [108, 11, 36], 'OS-5': [6, 2, 6], 'OS-6': [23, 2, 6], 'OS-7': [146, 7, 0],
    'OS-8': [128, 13, 0], 'OS-9': [80, 7, 0], 'OS-10': [80, 7, 0], 'OS-11': [80, 7, 0], 'OS-12': [80, 7, 0],
  };
  const rows = A.measureAll();
  for (const r of rows) {
    if (want[r.os]) {
      assert.ok(r.ok, `${r.os} ran the workload: ${r.error || JSON.stringify(r.output)}`);
      assert.deepStrictEqual([r.steps, r.crossings, r.bytes], want[r.os], r.os);
      const line = md.split('\n').find((l) => l.startsWith(`| ${r.os} | `) && l.split('|').length === 8);
      assert.ok(line && line.includes(`| ${f(r.steps)} | ${r.crossings} | ${r.bytes} |`), `${r.os}'s row in the workload table`);
    } else assert.ok(!r.ok, `${r.os} is now measurable: add it to the chapter`);
  }
  const by = Object.fromEntries(rows.map((r) => [r.os, r]));
  assert.strictEqual(by['OS-2'].extra.switches, 0); assert.strictEqual(by['OS-3'].extra.slices, 2);
  assert.deepStrictEqual([by['OS-4'].extra.messages, by['OS-4'].extra.switches], [2, 3]); assert.strictEqual(by['OS-8'].extra.calls, 6);
  assert.strictEqual(by['OS-6'].extra['verifier work'], 23); has('23 instructions verified'); assert.strictEqual(by['OS-5'].extra['rights checks'], 1);
  // Chapter 3's rule for every system: OS-12's per-request copy of its data segment is reported apart
  assert.strictEqual(by['OS-12'].extra['bytes instantiated'], 6); has('| OS-12 | `os.putc`, from a cold start | 80 | 7 | 0 | 6 bytes instantiated |');
  assert.ok(!/copying them out|copies the buffer out/.test(md), 'copy-in is not called copying out');
  { const { OS12 } = require('book:lib/os12'); const os = new OS12({ start: 'cold', keepAlive: 0 }); os.deploy('t', { src: Q.hello12 }); os.submit({ at: 0, tenant: 't', input: '' }); assert.strictEqual(os.run().requests[0].bytes, 6, 'Chapter 21 counts the instantiation'); }
  // OS-7: hello in its own language, one module
  { const { Monolingual } = require('book:lib/os7'); const r = new Monolingual(Q.hello7, { arrangement: 'one' }).run(['hello']); assert.deepStrictEqual([r.output, r.counters.steps, r.counters.crossings], ['hello\n', 146, 7]); }
  // OS-8's crossings are the client's 7 and one per call into the service
  assert.strictEqual(by['OS-8'].crossings, 7 + 6);
  // exercised mechanisms: OS-9 moves a 249-byte image and ends on beta; OS-11 writes 2,784 bytes in five records
  const m9 = A.exercise('OS-9'), m11 = A.exercise('OS-11');
  assert.ok(m9.ok && m11.ok);
  assert.deepStrictEqual([m9.steps, m9.bytes, m9.moved, m9.extra.moves, m9.extra.node], [112, 0, 249, 1, 'beta']); has('after 112 steps, and the image sent across the link is 249 bytes');
  assert.deepStrictEqual([m11.bytes, m11.moved, m11.extra.commits, m11.extra.blocks], [0, 2784, 1, 1]); has('2,784 bytes in five records');
  { const { World } = require('book:lib/os11'), P = require('book:lib/programs'); const w = new World({ output: 'direct' }); const a = w.node('A'); a.spawn('hello', wat(P.hello)); w.every(10, 'A'); w.run();
    assert.deepStrictEqual(a.store.recs.map((r) => r.type).sort(), ['block', 'code', 'commit', 'kernel', 'proc']); assert.strictEqual(a.store.log[a.store.recs.findIndex((r) => r.type === 'block')].length, 2104);
    // "a tick gives each process up to 50 steps, so the run spans two ticks; the one checkpoint is taken before the first"
    assert.strictEqual(w.quantum, 50); assert.strictEqual(w.tick, 2);
    const cps = w.trace.filter((t) => t.checkpoint); assert.strictEqual(cps.length, 1); assert.ok(cps[0].tick < 0 && cps[0].steps === 0); }
  // §23.2: one snapshot of hello after "he", restored twice: the console gets "llo\n" twice
  { const { decode, Machine } = require('book:lib/machine'), P = require('book:lib/programs'); let out = '';
    const io = { os: { putc: (c) => { out += String.fromCharCode(c); }, getc: () => -1 } }, mod = decode(wat(P.hello));
    const m = new Machine(mod, io); m.call('_start'); while (m.running && out.length < 2) m.step();
    assert.strictEqual(out, 'he'); const snap = JSON.parse(JSON.stringify(m.snapshot())); out = '';
    for (let i = 0; i < 2; i++) { const c = Machine.restore(mod, io, snap); while (c.running) c.step(); }
    assert.strictEqual(out, 'llo\nllo\n'); has('the console receives `llo\\n` twice'); }
  // Figure 23.2's items
  const items = require('../figs/23-frontiers/costs.js').items();
  assert.deepStrictEqual(items.map(([os, , r]) => [os, r.bytes]), [['OS-1', 6], ['OS-6', 6], ['OS-12', 6], ['OS-4', 36], ['OS-9', 249], ['OS-11', 2784]]);
  has('a tick of OS-11 gives each process up to 50 steps');
  // the key point: everything that does not use its mechanism costs what OS-0 costs
  for (const os of ['OS-2', 'OS-3', 'OS-9', 'OS-10', 'OS-11']) assert.deepStrictEqual([by[os].steps, by[os].crossings], [by['OS-0'].steps, by['OS-0'].crossings]);
  console.log('checks/23-frontiers.js: ok');
});
