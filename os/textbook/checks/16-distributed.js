// checks/16-distributed.js — the claims of Chapter 16, asserted against lib/net16.js and lib/programs-16.js.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine');
const N = require('book:lib/net16'), P = require('book:lib/programs-16');
const md = fs.readFileSync(path.join(__dirname, '../chapters/16-distributed.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say ${JSON.stringify(s)}`);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const journalLines = (w) => (String.fromCharCode(...w.beta.files.get('/home/ada/journal.txt')).match(/entry\n/g) || []).length;

require('wabt')().then((wabt) => {
  // every guest program assembles to the same bytes as wabt
  for (const [k, src] of Object.entries({ cat: P.cat(), catT: P.cat('/home/ada/thesis.txt', 4096), wc: P.wc(), journal: P.journal(100) }))
    assert.deepStrictEqual(Buffer.from(wat(src)), Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer), `${k}: lib/wat.js and wabt disagree`);
  // the §16.2 listing is the program the chapter runs
  const listing = md.match(/```wat\n([\s\S]*?)\n```/)[1];
  assert.strictEqual(listing, P.cat('/home/ada/notes.txt', 64));

  // §16.1 and §16.3: the link and the wire format
  assert.strictEqual(N.CALL_HEADER, 15); assert.strictEqual(N.REPLY_HEADER, 13);
  { const w = N.world(); const r = w.alpha.request('beta', N.PROC.CLOSE, [99]); assert.strictEqual(r.result, -9); assert.strictEqual(w.net.clock, 1032); has('1{,}032'); }
  // the trace of the first calls of cat on alpha
  { const w = N.world(), p = w.alpha.spawn(P.cat('/home/ada/notes.txt', 64)); w.run(p);
    const sys = w.net.log.filter((e) => e.kind === 'sys'), msg = w.net.log.filter((e) => e.kind === 'msg');
    assert.deepStrictEqual(sys.slice(0, 4).map((e) => [e.step, e.name, e.result, e.t, e.t1]), [[3, 'open', 3, 0, 1047], [10, 'read', 64, 1047, 2147], [18, 'write', 64, 2147, 2147], [24, 'read', 64, 2147, 3247]]);
    assert.deepStrictEqual(msg.slice(0, 4).map((m) => m.bytes), [34, 13, 23, 77]);
    has('step   3  os.open("/home/ada/notes.txt") → 3    alpha → beta  OPEN  call 34 B, reply 13 B    0 → 1,047 µs'); }

  // §16.4: transparency — four runs of cat
  const cat = (node, file, k = 64, opts = {}) => { const w = N.world(opts), p = w[node].spawn(P.cat(file, k)); w.run(p); return { out: w[node].con.text(), c: p.machine.counters, copied: p.stats.bytesCopied, n: w.net.stats() }; };
  const rows = [['alpha', '/etc/motd', 18, 32, 6, 45, 0, 0, 0], ['beta', '/etc/motd', 18, 32, 6, 45, 4, 159, 4159], ['alpha', '/home/ada/notes.txt', 438, 116, 18, 895, 10, 805, 10805], ['beta', '/home/ada/notes.txt', 438, 116, 18, 895, 0, 0, 0]];
  for (const [node, file, out, steps, cr, copied, rt, bytes, time] of rows) {
    const r = cat(node, file);
    assert.deepStrictEqual([r.out.length, r.c.steps, r.c.crossings, r.copied, r.n.roundTrips, r.n.bytes, r.n.time], [out, steps, cr, copied, rt, bytes, time], `${node} ${file}`);
    has(`| ${node} | \`${file}\` (${file.startsWith('/etc') ? 'alpha' : 'beta'}) | ${out} | ${steps} | ${cr} | ${copied} | ${rt} | ${fmt(bytes)} | ${fmt(time)} µs |`);
  }
  // results do not depend on where the program runs (and the output is the file)
  for (const f of ['/etc/motd', '/home/ada/notes.txt', '/home/ada/log.txt', '/home/ada/thesis.txt']) {
    const a = cat('alpha', f), b = cat('beta', f);
    assert.deepStrictEqual([a.out, a.c, a.copied], [b.out, b.c, b.copied], f);
  }
  assert.strictEqual(cat('alpha', '/home/ada/notes.txt').out, N.NOTES);
  // R = ⌈n/k⌉ + 3 and T(k) for the thesis file, k = 16 … 4,096, at two latencies; the knee at k = 2L + 36
  const T = (L, n, k) => 2 * L * (Math.ceil(n / k) + 3) + n + 36 * Math.ceil(n / k) + 116;
  for (const L of [500, 50]) for (let k = 16; k <= 4096; k *= 2) {
    const r = cat('alpha', '/home/ada/thesis.txt', k, { latency: L });
    assert.strictEqual(r.n.roundTrips, Math.ceil(4096 / k) + 3); assert.strictEqual(r.n.time, T(L, 4096, k), `T(${k}) at L = ${L}`);
  }
  for (const k of [16, 48, 96, 100, 400, 438, 1024]) assert.strictEqual(cat('alpha', '/home/ada/notes.txt', k).n.roundTrips, Math.ceil(438 / k) + 3);
  has('1,036 bytes on the default link and 136 bytes'); has('48 + 36 + 32 = 116');
  // the Try it: 259 and 7 round trips, a clock about 24 times smaller
  { const a = cat('alpha', '/home/ada/thesis.txt', 16), b = cat('alpha', '/home/ada/thesis.txt', 1024); assert.deepStrictEqual([a.n.roundTrips, b.n.roundTrips, Math.round(a.n.time / b.n.time)], [259, 7, 24]); has('259 round trips'); has('about 24 times smaller'); }
  // the exercise: k = 100 and k = 96 give the same round trips and bytes for notes.txt
  assert.deepStrictEqual(cat('alpha', '/home/ada/notes.txt', 100).n, cat('alpha', '/home/ada/notes.txt', 96).n);
  // V, Birrell and Nelson numbers quoted
  has('1,097 µs'); has('2.54 ms');

  // §16.5: the loss table, seed 2, loss 0.1
  const lossRows = { maybe: [78, 22, 91, 101, 0], 'at-least-once': [100, 0, 118, 131, 0], 'at-most-once': [100, 0, 100, 131, 18] };
  for (const [protocol, want] of Object.entries(lossRows)) {
    const w = N.world({ loss: 0.1, seed: 2, protocol }), p = w.alpha.spawn(P.journal(100)); w.run(p);
    const o = w.alpha.con.text();
    const got = [(o.match(/\./g) || []).length, (o.match(/!/g) || []).length, journalLines(w), w.net.counters.roundTrips, w.net.log.filter((e) => e.kind === 'duplicate').length];
    assert.deepStrictEqual(got, want, protocol);
    has(`| ${protocol.replace(/-/g, ' ')} | ${want.join(' | ')} |`);
  }
  // at most once never runs a call twice while the server is up: every call id executes at most once
  for (let seed = 1; seed <= 30; seed++) {
    const w = N.world({ loss: 0.25, seed, protocol: 'at-most-once' }), p = w.alpha.spawn(P.journal(30)); w.run(p);
    const ids = w.net.log.filter((e) => e.kind === 'exec').map((e) => e.id);
    assert.strictEqual(new Set(ids).size, ids.length, `seed ${seed}`);
  }
  // the crash: beta fails after executing the 50th write, for 10 ms
  { const w = N.world({ protocol: 'at-most-once' }); w.net.crash = { node: 'beta', after: 51, downFor: 10000 };
    const p = w.alpha.spawn(P.journal(100)); w.run(p);
    assert.strictEqual(w.alpha.con.text(), '.'.repeat(49) + '!'.repeat(51)); assert.strictEqual(journalLines(w), 50);
    const writes = w.net.log.filter((e) => e.kind === 'sys' && e.name === 'write');
    assert.strictEqual(writes[49].result, N.ERR.ETIMEDOUT); assert.ok(writes.slice(50).every((e) => e.result === N.ERR.ESTALE));
    has('.'.repeat(49) + '!'.repeat(51)); }
  // Figure 16.4's four scenarios
  const L4 = require('../figs/16-distributed/loss.js');
  assert.deepStrictEqual(['a', 'b', 'c', 'd'].map((k) => { const s = L4.scenario(k); return [s.result, s.lines]; }), [[6, 1], [6, 2], [6, 1], [-116, 1]]);

  // §16.6: wc, its state at step 1,000, and its image
  const base = N.world(), w0 = base.alpha.spawn(P.wc()); base.run(w0);
  assert.strictEqual(base.alpha.con.text(), '........\n12 244\n'); assert.deepStrictEqual(w0.machine.counters, { steps: 4761, crossings: 28 });
  assert.strictEqual(N.LOG.length, 244); assert.strictEqual(N.LOG.split('\n').length - 1, 12); assert.strictEqual(wat(P.wc()).length, 317); has('317 bytes for the `wc` program');
  { const w = N.world(), p = w.alpha.spawn(P.wc()); while (p.machine.counters.steps < 1000) p.machine.step();
    const fr = p.machine.frames; assert.strictEqual(fr.length, 1); assert.deepStrictEqual(fr[0].locals, [3, 32, 21, 2, 64]); assert.strictEqual(fr[0].labels.length, 4);
    assert.strictEqual(w.alpha.con.text(), '.'); }
  const sizes = {};
  for (const memory of ['all', 'changed']) {
    const w = N.world(), p = w.alpha.spawn(P.wc()); const q = w.run(p, { migrate: { at: 1000, to: 'beta', policy: 'transfer', memory } });
    const mg = w.net.log.find((e) => e.kind === 'migrate'); sizes[memory] = { ...mg.sizes, total: mg.bytes, time: mg.t1 - mg.t };
    assert.strictEqual(w.alpha.con.text(), '........\n12 244\n'); assert.deepStrictEqual(q.machine.counters, { steps: 4761, crossings: 28 });
  }
  assert.deepStrictEqual(sizes.all, { header: 36, code: 321, memory: 65540, registers: 120, kernel: 84, total: 66101, time: 67129 });
  assert.deepStrictEqual(sizes.changed, { header: 36, code: 321, memory: 48, registers: 120, kernel: 84, total: 609, time: 1637 });
  has('| total bytes | 66,101 | 609 |'); has('| link time of the `MIGRATE` call | 67,129 µs | 1,637 µs |');

  // §16.7: the policy table
  const pol = (policy, memory) => { const w = N.world(), p = w.alpha.spawn(P.wc()); const q = w.run(p, { migrate: { at: 1000, to: 'beta', policy, memory } }); const log = w.net.log, i = log.findIndex((e) => e.kind === 'migrate');
    return { out: w.alpha.con.text(), c: q.machine.counters, bytes: log[i].bytes, after: log.slice(i + 1).filter((e) => e.kind === 'sys').length, rtAfter: log.slice(i + 1).filter((e) => e.kind === 'msg' && e.type === 'call').length, rt: w.net.counters.roundTrips, time: w.net.clock, readRt: log.slice(i + 1).filter((e) => e.kind === 'sys' && e.name === 'read').map((e) => e.roundTrips) }; };
  assert.strictEqual(base.net.counters.roundTrips, 11); assert.strictEqual(base.net.clock, 11645);
  const H = { c: pol('home', 'changed'), a: pol('home', 'all') }, X = { c: pol('transfer', 'changed'), a: pol('transfer', 'all') };
  for (const r of [H.c, H.a, X.c, X.a]) { assert.strictEqual(r.out, '........\n12 244\n'); assert.deepStrictEqual(r.c, { steps: 4761, crossings: 28 }); assert.strictEqual(r.after, 23); }
  assert.deepStrictEqual([H.c.bytes, H.a.bytes, H.c.rtAfter, H.c.rt, H.c.time, H.a.time], [525, 66017, 31, 35, 37326, 102818]);
  assert.deepStrictEqual([X.c.bytes, X.a.bytes, X.c.rtAfter, X.c.rt, X.c.time, X.a.time], [609, 66101, 15, 19, 20253, 85745]);
  assert.ok(H.c.readRt.every((n) => n === 2)); assert.ok(X.c.readRt.every((n) => n === 0));
  has('| `home` | 525 or 66,017 | 23 | 31 | 35 | 37,326 µs | 102,818 µs |'); has('| `transfer` | 609 or 66,101 | 23 | 15 | 19 | 20,253 µs | 85,745 µs |');
  // alpha crashes right after the move
  const crashed = (policy) => { const w = N.world(); let p = w.alpha.spawn(P.wc()); while (p.machine.counters.steps < 1000) p.machine.step(); p = N.migrate(p, 'beta', policy, { memory: 'changed' }); w.alpha.crashNow(1e9); w.run(p); return { p, out: w.alpha.con.text(), w }; };
  { const r = crashed('home'); assert.strictEqual(r.p.machine.status, 'done'); assert.strictEqual(r.p.machine.counters.steps, 1329); assert.strictEqual(r.out, '.');
    assert.strictEqual(r.w.net.log.find((e) => e.kind === 'sys' && e.name === 'read' && e.forwarded).result, N.ERR.ETIMEDOUT); has('stops at step 1,329'); }
  { const r = crashed('transfer'); assert.strictEqual(r.p.machine.status, 'done'); assert.deepStrictEqual(r.p.machine.counters, { steps: 4761, crossings: 28 });
    const loc = r.p.machine.memory; assert.strictEqual(r.out, '.');
    // it computed the right answer: the digits it built for 244 are in its memory, below address 128
    assert.strictEqual(String.fromCharCode(...loc.slice(125, 128)), '244'); }

  // a migrated process finishes like one that never moved, wherever it is frozen
  for (let at = 0; at <= 4760; at += 17) for (const policy of ['home', 'transfer']) {
    const memory = at % 2 ? 'all' : 'changed';
    const w = N.world(), p = w.alpha.spawn(P.wc()), q = w.run(p, { migrate: { at, to: 'beta', policy, memory } });
    assert.strictEqual(w.alpha.con.text(), '........\n12 244\n', `at ${at} ${policy}`); assert.deepStrictEqual(q.machine.counters, { steps: 4761, crossings: 28 });
  }
  // §16.8: the image names no processor: a snapshot sent as JSON and the image bytes rebuild the same machine
  { const w = N.world(); const p = w.alpha.spawn(P.wc()); while (p.machine.counters.steps < 2222) p.machine.step();
    const snap = JSON.parse(JSON.stringify(p.machine.snapshot()));
    const img = N.decodeImage(N.encodeImage({ pid: 1, home: 'alpha', policy: 'transfer', code: p.code, snap: p.machine.snapshot(), handles: p.rec.handles }, { memory: 'changed' }).bytes);
    assert.deepStrictEqual(img.snap.frames, snap.frames); assert.deepStrictEqual(img.snap.stack, snap.stack); assert.deepStrictEqual(img.snap.memory, snap.memory);
    // rebuild from JSON in a fresh world and finish there
    const w2 = N.world(), q = { pid: 9, home: 'alpha', kernel: w2.alpha, code: p.code, policy: null, rec: { handles: p.rec.handles.map((h) => ({ ...h })) }, stats: { bytesCopied: 0 } };
    w2.beta.openFiles.set(1, { ...w.beta.openFiles.get(1) }); w2.alpha.con.out.push(...w.alpha.con.out);
    q.machine = Machine.restore(decode(p.code), w2.alpha.imports(q), snap); w2.run(q);
    assert.strictEqual(w2.alpha.con.text(), '........\n12 244\n'); assert.deepStrictEqual(q.machine.counters, { steps: 4761, crossings: 28 }); }
  console.log('checks/16-distributed.js: ok');
});
