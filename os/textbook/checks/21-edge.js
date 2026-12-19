// checks/21-edge.js — the claims of Chapter 21, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const { wat } = require('book:lib/wat'), { decode, validate, Machine } = require('book:lib/machine');
const P = require('book:lib/programs-21');
const { OS12, preinit, demo, workload } = require('book:lib/os12');
const md = fs.readFileSync(path.join(__dirname, '../chapters/21-edge.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say: ${s}`);

require('wabt')().then((wabt) => {
  // every guest function assembles to the same bytes with lib/wat.js and wabt, and both validators accept it
  for (const [k, src] of Object.entries(P)) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(src)), ref, `${k}: lib/wat.js and wabt disagree`);
    assert.ok(validate(decode(wat(src))).ok && WebAssembly.validate(wat(src)), `${k} validates`);
  }
  // every wat listing in the chapter is a piece of a program the book runs
  for (const m of md.matchAll(/```wat\n([\s\S]*?)\n```/g)) assert.ok(Object.values(P).some((src) => src.includes(m[1])), `a listing is not in lib/programs-21.js:\n${m[1].slice(0, 80)}`);

  // one request served by an OS-12 configured for it
  const one = (fn, inputs, opts = {}) => {
    const os = new OS12({ start: 'snapshot', keepAlive: 1e9, reset: true, ...opts });
    os.deploy('t', { src: P[fn], burst: 1e9, cap: 1e8 });
    inputs.forEach((input, i) => os.submit({ at: i * 1e6, tenant: 't', input }));
    return os.run().requests;
  };
  // §21.2: init costs 39,427 steps; handle costs 19n + 132 steps and n + 11 crossings; the checksum is CRC-32
  assert.strictEqual(preinit(P.crc).steps, 39427); has('39,427 steps');
  for (let n = 0; n <= 12; n++) {
    const body = 'abcdefghijklmnop'.slice(0, n), [r] = one('crc', [body]);
    assert.strictEqual(r.steps, 19 * n + 132, `crc steps, n = ${n}`); assert.strictEqual(r.crossings, n + 11, `crc crossings, n = ${n}`);
    assert.strictEqual(r.output, zlib.crc32(body).toString(16).padStart(8, '0') + '\n', `crc of ${body}`);
    const [g] = one('greet', ['x'.repeat(n)]);
    assert.strictEqual(g.steps, 25 * n + 93); assert.strictEqual(g.crossings, 2 * n + 10);
  }
  has('$19n + 132$'); has('`3610a686`');
  // Figure 21.1 and its table: one request for "hello", served cold, from the snapshot, and warm
  const fig1 = require('../figs/21-edge/starts.js').measure();
  assert.deepStrictEqual([fig1.cold.steps, fig1.cold.initSteps, fig1.cold.crossings, fig1.cold.bytes], [39654, 39427, 17, 16]);
  assert.deepStrictEqual([fig1.snapshot.steps, fig1.snapshot.crossings, fig1.snapshot.bytes, fig1.snapshot.start], [227, 16, 1036, 'snapshot']);
  assert.deepStrictEqual([fig1.warm.steps, fig1.warm.crossings, fig1.warm.bytes, fig1.warm.start], [227, 16, 0, 'warm']);
  for (const r of Object.values(fig1)) assert.strictEqual(r.output, '3610a686\n');
  has('| cold | instantiate the module (copy its 16-byte data segment), call `init` | 39,654 | 17 | 16 |');
  has('| snapshot | instantiate the pre-initialized module (§21.3) | 227 | 16 | 1,036 |');
  has('| warm | nothing: reuse an idle instance | 227 | 16 | 0 |');
  assert.strictEqual((39427 / 39654 * 100).toFixed(1), '99.4'); has('99.4%');
  // §21.3: the snapshot's two data segments
  const pre = preinit(P.crc);
  assert.deepStrictEqual(pre.segments.map((s) => [s.at, s.bytes.length]), [[0, 16], [1028, 1020]]);
  const snapMod = decode(wat(pre.src));
  assert.ok(!snapMod.exports.some((e) => e.name === 'init'), 'the snapshot module has no init export');
  assert.strictEqual(snapMod.datas.reduce((n, d) => n + d.bytes.length, 0), 1036);
  // the snapshot module on the browser's engine: same response and crossings, init never run
  const native = (src, body, withInit) => {
    let i = 0, n = 0; const out = [];
    const inst = new WebAssembly.Instance(new WebAssembly.Module(wat(src)), { os: { getc: () => { n++; return i < body.length ? body.charCodeAt(i++) : -1; }, putc: (c) => { n++; out.push(c); } } });
    if (withInit) { n++; inst.exports.init(); }
    n++; inst.exports.handle();
    return { output: String.fromCharCode(...out), crossings: n };
  };
  assert.deepStrictEqual(native(pre.src, 'hello', false), { output: '3610a686\n', crossings: 16 });
  // every function agrees with the teaching machine on both engines, cold (init then handle) and pre-initialized
  for (const fn of Object.keys(P)) for (const body of fn === 'work' ? ['', '7', '1234'] : ['', 'hello', 'alice@example.com']) {
    const tm = one(fn, [body], { start: 'cold', keepAlive: 0 })[0];
    const hasInit = decode(wat(P[fn])).exports.some((e) => e.name === 'init');
    const nc = native(P[fn], body, hasInit), np = native(preinit(P[fn]).src, body, false);
    assert.strictEqual(nc.output, tm.output, `${fn}(${body}) cold`); assert.strictEqual(np.output, tm.output, `${fn}(${body}) snapshot`);
    assert.strictEqual(nc.crossings, tm.crossings, `${fn}(${body}) crossings`); assert.strictEqual(np.crossings, tm.crossings - (hasInit ? 1 : 0), `${fn}(${body}) snapshot crossings`);
  }
  // Figure 21.2: the fresh instance has 16 non-zero bytes
  const mems = require('../figs/21-edge/snapshot.js').memories();
  assert.strictEqual(mems.fresh.reduce((n, v) => n + (v ? 1 : 0), 0), 16);
  has('16 bytes at 0 and 1,020 bytes at 1,028');
  // §21.4: the leak, and the reset that prevents it
  const leak = require('../figs/21-edge/leak.js');
  const off = leak.run(false), on = leak.run(true);
  assert.strictEqual(off.seen[1].output, 'hello, bobce@example.com\n'); has('`hello, bobce@example.com`');
  assert.strictEqual(on.seen[1].output, 'hello, bob\n');
  assert.strictEqual(on.seen[0].dirty, 17); assert.strictEqual(on.rep.requests[0].bytes, 7 + 17);
  assert.strictEqual([...off.seen[1].mem].filter((v, i) => i >= 3 && v).length, 14); has('leaves the other fourteen');
  assert.strictEqual(one('crc', ['hello', 'hello'])[1].bytes, 0, 'a reset of the checksum function costs nothing');

  // §21.6: the workload
  const W = workload();
  assert.strictEqual(W.length, 69); assert.deepStrictEqual(['ada', 'bob', 'eve'].map((t) => W.filter((r) => r.tenant === t).length), [30, 20, 19]);
  has('69 requests over 400,000 steps');
  const lens = W.filter((r) => r.tenant === 'ada').map((r) => r.input.length); assert.ok(Math.min(...lens) >= 8 && Math.max(...lens) <= 47);
  const stat = (rep) => {
    const q = (t, s) => rep.requests.filter((r) => r.tenant === t && (!s || r.status === s));
    const L = q('ada', 'ok').map((r) => r.latency);
    return { adaOk: L.length, adaRej: q('ada', 'rejected').length, adaMean: Math.round(L.reduce((a, b) => a + b, 0) / L.length), adaMax: Math.max(...L),
      leaks: q('bob', 'ok').filter((r) => r.output !== 'hello, ' + r.input + '\n').length, fresh: rep.requests.filter((r) => r.start && r.start !== 'warm').length,
      warm: rep.requests.filter((r) => r.start === 'warm').length, init: rep.requests.reduce((a, r) => a + r.initSteps, 0), bytes: rep.counters.bytes,
      most: Math.max(...rep.series.map((s) => s.busy + s.idle)) };
  };
  const f = (n) => n.toLocaleString('en-US');
  const CFG = { A: { start: 'cold', keepAlive: 0 }, B: { start: 'snapshot', keepAlive: 0 }, C: { start: 'cold', keepAlive: 20000, reset: false }, D: { start: 'snapshot', keepAlive: 20000, reset: true } };
  const reps = {}, rows = {};
  for (const [k, o] of Object.entries(CFG)) { reps[k] = demo(o).run(); rows[k] = stat(reps[k]); }
  const want = { A: [6, 24, 138680, 0, 39, 0, 236562, 236, 6], B: [30, 0, 923, 0, 63, 0, 0, 31220, 2], C: [6, 24, 138952, 8, 24, 15, 236562, 166, 6], D: [30, 0, 923, 0, 20, 43, 0, 4361, 5] };
  for (const [k, v] of Object.entries(want)) {
    const s = rows[k];
    assert.deepStrictEqual([s.adaOk, s.adaRej, s.adaMean, s.leaks, s.fresh, s.warm, s.init, s.bytes, s.most], v, `configuration ${k}`);
    assert.ok(md.includes(`| ${v.map((x) => f(x)).join(' | ')} |`), `the row of configuration ${k} is in the chapter`);
  }
  assert.strictEqual(236562, 6 * 39427);
  // row A: every rejection of ada happened while another of her requests held a reservation
  for (const r of reps.A.requests.filter((q) => q.tenant === 'ada' && q.status === 'rejected'))
    assert.ok(reps.A.requests.some((q) => q.tenant === 'ada' && q.status === 'ok' && q.at <= r.at && q.end > r.at), 'a rejection without a request in flight');
  assert.ok(reps.A.requests.filter((q) => q.tenant === 'ada' && q.status === 'ok').every((q) => q.latency > 100000), 'each served request held its reservation over 100,000 steps');
  // row D: 4,144 of the bytes copied are ada's four snapshot starts
  const adaNew = reps.D.requests.filter((r) => r.tenant === 'ada' && r.start === 'snapshot');
  assert.strictEqual(adaNew.length, 4); assert.strictEqual(adaNew.reduce((n, r) => n + r.bytes, 0), 4144); has('4,144 for the four new instances');
  // §21.5: eve's requests, and ada with eve absent, limited and unlimited
  const seq = (rep) => rep.requests.filter((r) => r.tenant === 'eve').map((r) => (r.status === 'ok' ? '.' : r.status === 'rejected' ? 'R' : 'F')).join('');
  assert.strictEqual(seq(reps.D), '......FFFRRRR.R...R'); has('eve   ......FFFRRRR.R...R');
  // Figure 21.5 and the Try it: of the three stopped jobs, two ran at the same time
  const stopped = reps.D.requests.filter((r) => r.tenant === 'eve' && r.status === 'out of fuel').sort((p, q) => p.dispatched - q.dispatched);
  assert.strictEqual(stopped.length, 3);
  assert.strictEqual(stopped.filter((r, i) => stopped.some((q, j) => j !== i && q.dispatched < r.end && r.dispatched < q.end)).length, 2, 'exactly two of the stopped jobs overlap');
  has('$n + 11$ crossings');
  assert.deepStrictEqual(W.filter((r) => r.tenant === 'eve').map((r) => r.input).slice(6, 9), ['20000', '20000', '20000']);
  const eveOk = reps.D.requests.filter((r) => r.tenant === 'eve' && r.status === 'ok').map((r) => r.steps);
  assert.ok(Math.min(...eveOk) >= 1600 && Math.max(...eveOk) <= 14000, `eve's served jobs: ${Math.min(...eveOk)} to ${Math.max(...eveOk)}`);
  assert.ok(W.filter((r) => r.tenant === 'eve').every((r, i) => (i >= 6 && i < 9) || (+r.input >= 200 && +r.input < 1700)), 'the other jobs need about 1,600 to 14,000 steps');
  const ne = demo(CFG.D); ne.arrivals = ne.arrivals.filter((a) => a.tenant !== 'eve'); const sNe = stat(ne.run());
  const un = demo(CFG.D); Object.assign(un.tenants.eve, { rate: 1e9, burst: 1e12, tokens: 1e12, cap: 1e9 }); const sUn = stat(un.run());
  assert.deepStrictEqual([sNe.adaOk, sNe.adaRej, sNe.adaMean, sNe.adaMax], [30, 0, 735, 1289]);
  assert.deepStrictEqual([rows.D.adaOk, rows.D.adaRej, rows.D.adaMean, rows.D.adaMax], [30, 0, 923, 3578]);
  assert.deepStrictEqual([sUn.adaOk, sUn.adaRej, sUn.adaMean, sUn.adaMax], [23, 7, 4286, 25639]);
  has('| no requests from `eve` | 30 | 0 | 735 | 1,289 |'); has('| a quarter of the processor, cap 20,000 | 30 | 0 | 923 | 3,578 |'); has('| unlimited | 23 | 7 | 4,286 | 25,639 |');
  // Figure 21.6 and §21.6: the keep-alive sweep and the per-tenant explanation
  const sweep = require('../figs/21-edge/keepalive.js').sweep(), at = (T) => sweep.find((d) => d.T === T);
  assert.deepStrictEqual([at(0).fresh, at(0).served, at(20000).fresh, at(20000).idle, at(160000).fresh, at(160000).idle], [63, 63, 20, 632260, 7, 1463168]);
  assert.ok(at(160000).idle > 2 * at(20000).idle && (63 - 20) / 63 > 0.66);
  const newBy = (T) => { const o = {}; for (const r of demo({ start: 'snapshot', keepAlive: T, reset: true }).run().requests) if (r.start && r.start !== 'warm') o[r.tenant] = (o[r.tenant] || 0) + 1; return o; };
  assert.strictEqual(newBy(5000).ada, 4); assert.strictEqual(newBy(20000).bob, 9); assert.strictEqual(newBy(40000).bob, 1); assert.strictEqual(newBy(160000).ada, 2); assert.strictEqual(newBy(0).ada, 30);
  const gaps = (t) => { const a = W.filter((r) => r.tenant === t).map((r) => r.at); return a.slice(1).map((x, i) => x - a[i]).sort((x, y) => x - y); };
  assert.strictEqual(gaps('ada')[Math.floor(gaps('ada').length / 2)], 1604); assert.strictEqual(Math.max(...gaps('ada')), 136567);
  assert.ok(Math.min(...gaps('bob')) >= 15000 && Math.max(...gaps('bob')) <= 25000);
  has('median of 1,604 steps'); has('136,567 steps apart');
  // OS-12 is about 220 lines
  const lines = fs.readFileSync(path.join(__dirname, '../lib/os12.js'), 'utf8').split('\n').length;
  assert.ok(lines > 190 && lines < 240, `lib/os12.js has ${lines} lines`);
  console.log('checks/21-edge.js: ok');
});
