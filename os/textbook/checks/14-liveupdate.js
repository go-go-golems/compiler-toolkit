// checks/14-liveupdate.js — the claims of Chapter 14, asserted against OS-8 (lib/os8.js) and the runs that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine');
const { Patchwork, METER, mismatches } = require('book:lib/os8');
const { runMeter, meterKernel, hotLoading, expected, BYTES } = require('book:lib/liveupdate14');
const P = require('book:lib/programs-14');
const inflight = require('../figs/14-liveupdate/inflight.js').inflight;
const md = fs.readFileSync(path.join(__dirname, '../chapters/14-liveupdate.md'), 'utf8');

require('wabt')().then((wabt) => {
  // listings: the WAT of meter version 1, the transfer function and the interface table are the code that runs
  const fences = (lang) => [...md.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```', 'g'))].map((m) => m[1]);
  assert.strictEqual(fences('wat')[0], P.meter1, 'the §14.1 listing differs from lib/programs-14.js');
  const js = fences('js'), find = (start) => js.find((x) => x.startsWith(start));
  assert.strictEqual(find('function meter1to2'), P.meter1to2.toString(), 'the §14.4 listing differs from meter1to2');
  assert.deepStrictEqual(new Function(find('const METER') + '\nreturn METER;')(), METER, 'the §14.5 table differs from lib/os8.js');
  // the §14.1 and §14.6 condensed code names functions and fields lib/os8.js has
  const os8src = fs.readFileSync(path.join(__dirname, '../lib/os8.js'), 'utf8');
  for (const name of ['request(', 'begin(svc)', 'finish(svc)', 'Machine.SUSPEND', 'due(u)', 'swap(svc, u)', 'transferState(u.transfer, snap, m)', 'svc.held = true', 'const svc = this.services.get(u.svc)']) assert.ok(os8src.includes(name), `lib/os8.js lacks ${name}`);
  // Figure 14.1: at tick 20 call 1 (A) is inside the meter and call 2 (B) waits in the queue
  const k20 = require('../figs/14-liveupdate/arch.js').at(20), m20 = k20.services.get('meter');
  assert.deepStrictEqual([m20.current.id, m20.current.from, m20.queue.map((c) => c.id), k20.byName('B').waiting.id], [1, 'A', [2], 2]);
  // lib/wat.js and wabt agree on every program of the chapter
  for (const k of ['meter1', 'meter2', 'meter3', 'clientA', 'clientB', 'clientC']) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', P[k]).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(BYTES[k]), ref, `${k}: lib/wat.js and wabt disagree`);
  }
  // the teaching machine and the browser's engine agree on both versions of the meter; add costs 15 and 25 steps
  for (const [k, steps] of [['meter1', 15], ['meter2', 25]]) {
    const m = new Machine(decode(BYTES[k]), {}), n = new WebAssembly.Instance(new WebAssembly.Module(BYTES[k]), {}).exports;
    for (const x of [5, 3, 8, 2]) { const s0 = m.counters.steps; m.call('add', [x]).run(); assert.strictEqual(m.counters.steps - s0, steps, `${k} add steps`); assert.strictEqual(m.result, n.add(x)); m.stack.length = 0; }
    m.call('total').run(); assert.strictEqual(m.result, n.total()); assert.strictEqual(n.total(), 18);
  }
  // §14.5: which interface versions each version provides; the refusal of version 3 and C's link error, verbatim
  const k0 = new Patchwork();
  assert.deepStrictEqual(k0.provided(decode(BYTES.meter1)), ['meter@1']);
  assert.deepStrictEqual(k0.provided(decode(BYTES.meter2)), ['meter@1', 'meter@2']);
  const refused = runMeter({ to: 'meter3' });
  assert.strictEqual(refused.updates[0].state, 'refused');
  assert.strictEqual(refused.updates[0].error, 'meter@1.total is not exported; meter@1.count is not exported');
  assert.ok(md.includes('`' + refused.updates[0].error + '`'));
  assert.deepStrictEqual(refused.calls.map((c) => c.reply), runMeter({ update: false }).calls.map((c) => c.reply), 'a refused update changes nothing');
  const none = runMeter({ update: false });
  assert.strictEqual(none.byName('C').error, 'no service provides meter@2'); assert.ok(md.includes('`no service provides meter@2`'));

  // §14.6: the table of five runs
  const rows = { none: { update: false }, 'fresh state': { state: 'fresh' }, 'old bytes': { state: 'raw' }, 'no quiescence': { quiesce: false }, 'quiescence and transfer': {} };
  for (const [name, opts] of Object.entries(rows)) {
    const k = runMeter(opts), want = expected(k), u = k.updates[0];
    const lost = k.calls.filter((c) => c.status === 'lost').length, wrong = k.calls.filter((c) => c.reply !== want.get(c.id)).length;
    const [count, total] = k.words('meter', 3).filter((_, i) => i !== (k.services.get('meter').version === 2 ? 1 : 9)).slice(0, 2);
    const peak = k.calls.find((c) => c.fn === 'peak');
    const cells = [name, u ? String(u.swapped) : '—', null, String(lost), String(wrong), `${count}, ${total}`, peak ? String(peak.reply) : 'C cannot link', u ? u.copied.toLocaleString('en-US') : '0'];
    const row = md.split('\n').find((l) => l.startsWith(`| ${name} |`));
    assert.ok(row, `no table row for ${name}`);
    const got = row.split('|').slice(1, -1).map((x) => x.trim());
    cells.forEach((c, i) => { if (c !== null) assert.strictEqual(got[i], c, `${name}, column ${i}: ${got[i]} ≠ ${c}`); });
  }
  // the correct update: every reply right except C's peak, which is 6 where an un-updated meter would say 9
  const good = runMeter({}), gw = expected(good), gu = good.updates[0];
  assert.deepStrictEqual(good.calls.filter((c) => c.reply !== gw.get(c.id)).map((c) => [c.from, c.fn, c.reply, gw.get(c.id)]), [['C', 'peak', 6, 9]]);
  // the tick convention: the snapshot at tick 190 and the walkthrough's first frame both show next instruction 8
  const wk = meterKernel({}); wk.runUntil(190); wk.housekeeping(); assert.strictEqual(wk.services.get('meter').machine.frames[0].pc, 8);
  // §14.3: call 7 had 7 instructions left at tick 190 (8 to 14)
  assert.strictEqual(decode(BYTES.meter1).funcs[0].code.length - 8, 7);
  // §14.3 and Walkthrough 14.1: due 190, call 7 returns 7 at 201, B's add(2) is call 8, issued at 197, held, started 204
  assert.deepStrictEqual([gu.requested, gu.swapped, gu.drain, gu.held, gu.copied], [190, 201, 11, 1, 20]);
  const c7 = good.calls[6], c8 = good.calls[7];
  assert.deepStrictEqual([c7.from, c7.args[0], c7.reply, c7.replied, c7.version], ['A', 2, 7, 201, 1]);
  assert.deepStrictEqual([c8.from, c8.args[0], c8.issued, c8.held, c8.started, c8.version, c8.reply], ['B', 2, 197, true, 204, 2, 8]);
  assert.strictEqual(good.byName('C').started, 300);
  // no quiescence: call 7 lost with −4 (EINTR), and the torn state counts 13 samples but holds 12 of them in the total
  const imm = runMeter({ quiesce: false });
  assert.deepStrictEqual([imm.updates[0].lost, imm.calls[6].reply], [7, -4]);
  assert.deepStrictEqual(imm.words('meter', 3), [13, 6, 57]);
  // Figure 14.2: the snapshot at tick 190, and the frame resumed in version 2
  const f = inflight();
  assert.deepStrictEqual([f.at, f.frame.pc, f.snap.stack, f.frame.locals, f.oldWords.slice(0, 2)], [190, 8, [4, 4], [2], [7, 33]]);
  assert.deepStrictEqual([f.v2Before[1], f.v2After[1], f.v2After[2], f.result], [0, 2, 33, 7]);
  // Figure 14.3: the snapshot at 201 holds 7 and 35; after meter1to2, 7, 0, 35; a raw copy reads a peak of 35
  assert.deepStrictEqual(Array.from(new Int32Array(Uint8Array.from(gu.snapshot.memory.slice(0, 8)).buffer)), [7, 35]);
  assert.deepStrictEqual(Array.from(new Int32Array(Uint8Array.from(gu.after.slice(0, 12)).buffer)), [7, 0, 35]);
  const raw = runMeter({ state: 'raw' });
  assert.deepStrictEqual(Array.from(new Int32Array(Uint8Array.from(raw.updates[0].after.slice(0, 12)).buffer)), [7, 35, 0]);
  // a transfer function that throws leaves version 1 running, and no reply changes
  const k1 = meterKernel({}); k1.updates[0].transfer = () => { throw new Error('bad transfer'); }; k1.run();
  assert.strictEqual(k1.updates[0].state, 'rolled back'); assert.strictEqual(k1.services.get('meter').version, 1);
  const w1 = expected(k1); assert.ok(k1.calls.every((c) => c.reply === w1.get(c.id)));
  // the Try it callouts: without quiescence the count becomes 7 at tick 185; with at = 170 call 6 is lost after both stores
  const sk = require('../sketches/14-liveupdate/swap.js'), base = { quiesce: 'off', state: 'transfer', at: 190, quantum: 3 };
  const s1 = sk.setup({ params: base });
  assert.deepStrictEqual([s1.frames[184].words[0], s1.frames[185].words[0], s1.frames[190].version], [6, 7, 2]);
  const s2 = sk.setup({ params: { ...base, at: 170 } }).k;
  assert.strictEqual(s2.updates[0].lost, 6); assert.strictEqual(s2.updates[0].snapshot.frames[0].pc, 12);
  assert.deepStrictEqual(s2.words('meter', 3), [13, 6, 59], 'the lost call was counted in full');
  const s3 = sk.setup({ params: { ...base, quiesce: 'on' } });
  assert.deepStrictEqual([s3.frames[200].version, s3.frames[200].queue, s3.frames[201].version], [1, [8], 2]);
  // §14.2: hot code loading
  const h = hotLoading();
  assert.deepStrictEqual(h.procs.slice(1).map((p) => [p.name, p.gen, p.status, p.ended ?? p.killed]), [['P', 1, 'killed', 120], ['Q', 2, 'done', 440], ['R', 3, 'done', 453]]);
  assert.ok(h.calls.some((c) => c.from === 'P' && c.status === 'dropped' && c.svc === 'meter'), "P's queued call to the meter is dropped");
  // mismatches reports a changed type, too
  assert.deepStrictEqual(mismatches(decode(wat('(module (func (export "add") (param i32 i32) (result i32) i32.const 0) (func (export "total") (result i32) i32.const 0) (func (export "count") (result i32) i32.const 0))')), 'meter@1', METER['meter@1']), ['meter@1.add has type (i32,i32) → (i32), not (i32) → (i32)']);
  console.log('checks/14-liveupdate.js: ok');
});
