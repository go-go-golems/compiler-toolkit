// checks/20-persistence.js — the claims of Chapter 20, asserted against OS-11 (lib/os11.js) and its programs.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate } = require('book:lib/machine'), { os0 } = require('book:lib/os0');
const O = require('book:lib/os11'), P = require('book:lib/programs-20'), D = require('book:lib/draw');
const md = fs.readFileSync(path.join(__dirname, '../chapters/20-persistence.md'), 'utf8');
const steps = (w) => w.procs().reduce((s, p) => s + p.machine.counters.steps, 0);
const near = (a, b, tol) => Math.abs(a - b) <= tol;

require('wabt')().then((wabt) => {
  // every guest program assembles to wabt's bytes and validates on both engines
  const progs = { count: P.count, producer: P.producer, consumer: P.consumer, bank80: P.bank(80), bank20: P.bank(20), rot13: P.rot13, rot13io: P.rot13io };
  for (const [k, s] of Object.entries(progs)) {
    assert.deepStrictEqual(Buffer.from(wat(s)), Buffer.from(wabt.parseWat(k + '.wat', s).toBinary({}).buffer), `${k}: lib/wat.js and wabt disagree`);
    assert.ok(validate(decode(wat(s))).ok && WebAssembly.validate(wat(s)), `${k} does not validate`);
  }
  // §20.1: the numbered listing is count, and its pc numbers are the teaching machine's
  {
    const block = md.match(/```text\n(    \(module\n[\s\S]*?)\n```/)[1].split('\n');
    const body = block.filter((l) => /^[ \d]\d  /.test(l));
    assert.strictEqual(block.map((l) => l.slice(4)).join('\n'), P.count);
    assert.deepStrictEqual(body.map((l) => +l.slice(0, 2)), [...Array(body.length).keys()]);
    assert.deepStrictEqual(body.map((l) => l.slice(4).trim().replace(/\)+$/, '')), D.funcLines(P.count).lines.slice(0, -1));
  }
  // §20.4: the listing is account A's program
  assert.strictEqual(md.match(/```wat\n([\s\S]*?)\n```/)[1], P.bank(80).replace(/\\\\/g, '\\'));
  // §20.1: the snapshot of count at tick 10, as the store holds it
  {
    const w = O.office().run({ until: 11 }), R = w.nodes.A.store.records();
    const snap = R.find((r) => r.type === 'proc' && r.epoch === 1 && r.name === 'count').snap, mem = w.nodes.A.store.epoch(1).memory.count;
    assert.deepStrictEqual([snap.status, snap.counters, snap.stack, snap.globals], ['running', { steps: 550, crossings: 2 }, [35], []]);
    assert.deepStrictEqual(snap.frames.map((f) => [f.func, f.pc, f.locals, f.labels.map((l) => l.pc)]), [[1, 5, [35], [0, 3]]]);
    assert.deepStrictEqual([mem.length, mem[0], [...mem].filter((x) => x).length], [65536, 1, 1]);
    assert.strictEqual(D.funcLines(P.count).lines[5], 'i32.const 1');
    // Figure 20.1: epoch 0 writes no block, epoch 1 the blocks of count and consumer
    assert.deepStrictEqual(R.filter((r) => r.type === 'block').map((r) => [r.epoch, r.proc, r.i]), [[1, 'count', 0], [1, 'consumer', 0]]);
  }
  // §20.3: the office run
  const base = O.office({ every: 0 }).run(), BASE = 'aAbcBdCefDgEhFijGkHlmInJopKqLrsMtNuvOwPxQyzRST';
  assert.deepStrictEqual([base.screen.join(''), base.tick, steps(base)], [BASE, 175, 16831]);
  assert.ok(md.includes('```text\n' + BASE + '\n```'));
  const sum = (w) => O.balance(w.nodes.A.proc('consumer').machine.memory);
  const direct = O.crashAndRestart({ crash: 28, every: 10 }), commit = O.crashAndRestart({ crash: 28, every: 10, output: 'commit' });
  assert.strictEqual(direct.at.tick - 1, 20);
  assert.strictEqual(Object.keys(direct.before.steps).reduce((s, k) => s + direct.before.steps[k] - direct.at.steps[k], 0), 717);
  assert.strictEqual(direct.screen, 'aAbcBdCdC' + BASE.slice(7)); assert.strictEqual(direct.screen.length - BASE.length, 2);
  assert.strictEqual(commit.screen, BASE);
  assert.deepStrictEqual([sum(direct.world), sum(commit.world), sum(O.office().run())], [1490, 1490, 1490]);
  const at = (w, c) => w.screenAt[w.screen.indexOf(c)];
  assert.deepStrictEqual([at(base, 'd'), at(base, 'C')], [23, 26]);
  // the restart preserves everything else too: every crash time gives the reference screen with output commit
  for (const t of [5, 13, 28, 61, 99, 140, 170]) assert.strictEqual(O.crashAndRestart({ crash: t, every: 10, output: 'commit' }).screen, BASE, `crash at ${t}`);
  // a torn checkpoint is ignored
  {
    const t = O.office().run({ until: 51 }), S = t.nodes.A.store;
    S.tear(S.recs.findIndex((r) => r.epoch === 5) + 2);
    assert.ok(!S.commits().includes(5)); assert.strictEqual(O.World.restart(t, { downtime: 3 }).epoch, 4);
  }
  // §20.3: wall time and the logical tick: the restart from tick 20 at wall time 33 runs logical tick 21, and the
  // repeated d and C reach the screen at wall times 35 and 38
  assert.deepStrictEqual([direct.at.tick, direct.world.screenAt[7], direct.world.screenAt[8]], [21, 35, 38]);
  // Figure 20.1 reads the run at the end of tick 10: count has done 550 steps
  assert.strictEqual(O.office().run({ until: 11 }).nodes.A.proc('count').machine.counters.steps, 550);
  // Figure 20.3: cost against the checkpoint interval
  const cost = require('../figs/20-persistence/cost.js').measure();
  const row = (I) => cost.rows.find((r) => r.I === I);
  assert.strictEqual(cost.rate.toFixed(1), '96.2');
  assert.deepStrictEqual([row(10).full, row(10).inc, row(10).inc / O.BLOCK, row(10).commits], [2359296, 33792, 33, 18]);
  assert.strictEqual(row(10).full / row(10).commits, 131072);
  assert.deepStrictEqual([Math.round(row(10).lost), Math.round(row(40).lost)], [438, 1868]);
  for (const r of cost.rows) { assert.ok(near(r.lost, cost.rate * (r.I - 1) / 2, 0.02 * r.lost + 2), `lost at I = ${r.I}`); assert.ok(r.inc <= r.full); }
  // the averaged curve agrees with real crashes
  { const w = O.office({ every: 10 }).run(), L = require('../figs/20-persistence/cost.js').lostCurve(w);
    for (const t of [5, 28, 57, 101]) { const r = O.crashAndRestart({ crash: t + 1, every: 10 }); assert.strictEqual(Object.keys(r.before.steps).reduce((s, k) => s + r.before.steps[k] - r.at.steps[k], 0), L[t]); } }
  // Try it (§20.3): interval 2 and 40, crash at 58
  assert.strictEqual(O.crashAndRestart({ crash: 58, every: 2 }).at.tick - 1, 56); assert.strictEqual(O.crashAndRestart({ crash: 58, every: 40 }).at.tick - 1, 40);
  // §20.4: the two accounts
  for (let t = 1; t <= 40; t++) assert.strictEqual(O.money(O.banks().run({ until: t })), 100, `money at ${t}`);
  const totals = new Set();
  for (let a = 0; a <= 25; a++) for (let b = 0; b <= 25; b++) { const w = O.banks(); w.at(a, 'A', 'independent'); w.at(b, 'B', 'independent'); w.run({ until: 30 }); totals.add(O.recorded(w).total); }
  assert.ok(!totals.has(100)); assert.deepStrictEqual([Math.min(...totals), Math.max(...totals)], [49, 91]);
  { const w = O.banks(); w.at(7, 'A', 'independent'); w.at(7, 'B', 'independent'); w.run({ until: 30 }); assert.strictEqual(O.recorded(w).total, 71);
    const v = O.banks().run({ until: 8 }); assert.strictEqual(v.flight.reduce((s, m) => s + m.v, 0), 29); }
  for (const n of ['A', 'B']) for (let t = 0; t <= 25; t++) { const w = O.banks(); w.at(t, n, 'markers'); w.run({ until: 45 }); assert.strictEqual(O.recorded(w).total, 100, `markers from ${n} at ${t}`); }
  {
    const wi = O.banks(); wi.at(12, 'A', 'independent'); wi.at(3, 'B', 'independent'); wi.run({ until: 40 });
    const ri = O.recorded(wi); assert.deepStrictEqual([ri.total, ri.parts.A.balance, ri.parts.B.balance], [53, 39, 14]);
    const wm = O.banks(); wm.at(12, 'A', 'markers'); wm.run({ until: 40 });
    const rm = O.recorded(wm); assert.deepStrictEqual([rm.total, rm.parts.A.balance, rm.parts.B.balance, rm.parts.B.tick, rm.parts.A.inTransit], [100, 39, 34, 17, [13, 14]]);
    const after = (w) => { const r = O.World.restart(w); r.run({ until: 80 }); return { money: O.money(r), paid: r.log.filter((m) => m.marker === null).length, waiting: r.procs().every((p) => p.machine.status === 'suspended') }; };
    const ai = after(wi), am = after(wm);
    assert.deepStrictEqual([ai.money, ai.paid, ai.waiting], [53, 0, true], 'restarted from the independent checkpoint, both wait for ever');
    assert.strictEqual(am.money, 100); assert.ok(am.paid > 20, 'restarted from the consistent checkpoint, the accounts go on paying');
  }
  // §20.6: pre-initialization
  const pre = O.preinit(P.rot13), A = wat.withMap(P.rot13), B = wat.withMap(pre.src);
  assert.deepStrictEqual([pre.ok, pre.steps, A.bytes.length, B.bytes.length], [true, 6618, 224, 496]);
  assert.deepStrictEqual(pre.runs, [[0, 1], [257, 512]]);
  const dataSec = B.map.sections.find((s) => s.name === 'data'); assert.strictEqual(dataSec.end - dataSec.start, 272);
  for (const engine of ['machine', 'native']) for (const bytes of [A.bytes, B.bytes]) {
    const r = os0(bytes, { input: 'Hello, Amber', engine }); assert.deepStrictEqual([r.status, r.output, r.counters.crossings], ['done', 'Uryyb, Nzore', 26]);
  }
  assert.deepStrictEqual([os0(A.bytes, { input: 'Hello, Amber' }).counters.steps, os0(B.bytes, { input: 'Hello, Amber' }).counters.steps], [6740, 120]);
  const io = O.preinit(P.rot13io); assert.strictEqual(io.ok, false); assert.strictEqual(io.error, 'the initializer called os.putc'); assert.ok(md.includes('`' + io.error + '`'));
  // §20.7 and §20.8: the checkpoint of tick 50 restored on another machine prints the rest of the run
  {
    const w = O.office().run({ until: 51 }), S = w.nodes.A.store, e = Math.max(...S.commits());
    assert.strictEqual(e, 5); assert.deepStrictEqual(S.image(5), { bytes: 6260, blocks: 2 });
    const there = O.World.restart(w, { elsewhere: true }); w.run(); there.run();
    assert.strictEqual(there.screen.join(''), 'FijGkHlmInJopKqLrsMtNuvOwPxQyzRST'); assert.ok(BASE.endsWith(there.screen.join(''))); assert.strictEqual(w.screen.join(''), BASE);
    assert.ok(md.includes('`FijGkHlmInJopKqLrsMtNuvOwPxQyzRST`'));
  }
  console.log('checks/20-persistence.js: ok');
});
