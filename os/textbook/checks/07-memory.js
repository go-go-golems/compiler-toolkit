// checks/07-memory.js — the claims of Chapter 7, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate, Machine } = require('book:lib/machine');
const P = require('book:lib/programs'), Q = require('book:lib/programs-07');
const M = require('book:lib/mem7'), { workload } = require('book:lib/heap-07'), T = require('book:lib/mmu-07');
const md = fs.readFileSync(path.join(__dirname, '../chapters/07-memory.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say: ${s}`);
const f = (x) => x.toLocaleString('en-US');

require('wabt')().then((wabt) => {
  // every program, and its version after the MMU pass with and without the TLB, assembles as wabt does and validates
  const progs = { sparse: Q.sparse, forker: Q.forker, touch: Q.touch(8, 2), list: Q.list(100), hello: P.hello, total: P.total };
  for (const [k, src] of Object.entries(progs)) for (const v of [src, M.mmu(src).text, M.mmu(src, { tlb: true }).text]) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', v).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(v)), ref, `${k}: lib/wat.js and wabt disagree`);
    assert.ok(validate(decode(wat(v))).ok && WebAssembly.validate(wat(v)), `${k} validates`);
  }
  // the listing of §7.7 is the body of the one-byte load's translation function, as the pass writes it
  const body = M.mmu(P.hello).text.split('\n'), at = body.findIndex((L) => L.includes('(func $mmu_r1'));
  const listing = body.slice(at + 1).map((L) => L.replace(/^ {4}/, '')).join('\n').replace(/\)\)$/, '');
  assert.strictEqual([...md.matchAll(/```wat\n([\s\S]*?)\n```/g)][0][1], listing, 'the §7.7 listing differs from the pass');
  assert.strictEqual(listing.split('\n').length, 27); has('27 instructions');

  // §7.3: the workload
  const tr = workload(), allocs = tr.filter((e) => e.op === 'a');
  assert.strictEqual(tr.length, 862); assert.strictEqual(allocs.length, 431);
  assert.strictEqual(new Set(allocs.map((e) => e.size)).size, 11);
  const kinds = {}; for (const e of allocs) kinds[e.tag] = (kinds[e.tag] || 0) + 1;
  assert.deepStrictEqual(kinds, { node: 120, record: 220, buffer: 31, late: 60 });
  assert.strictEqual(tr.filter((e) => e.op === 'a' && e.tag === 'record' && allocs.indexOf(e) > 179).length, 160, 'the plateau has 160 records');
  // the table of six allocators
  const want = { bump: [144920, '137%', '0.2%', '0', 3], firstfit: [62976, '2.8%', '0.2%', '15.9', 1], bestfit: [62680, '2.4%', '0.2%', '16.6', 1],
    sizeclass: [104096, '70%', '40%', '1.0', 2], buddy: [90112, '47%', '40%', '1.7', 2], slab: [94208, '54%', '40%', '1.0', 2] };
  const names = { bump: 'bump', firstfit: 'first fit', bestfit: 'best fit', sizeclass: 'size classes', buddy: 'buddy system', slab: 'slabs' };
  for (const [k, [ext, over, round, per, pages]] of Object.entries(want)) {
    const r = M.replay(tr, k);
    assert.strictEqual(r.peakLive, 61232);
    assert.strictEqual(r.peakExtent, ext, `${k} extent`);
    const pct = (x) => (x * 100 < 10 ? (x * 100).toFixed(1) : Math.round(x * 100)) + '%';
    assert.strictEqual(pct(r.fragmentation), over, `${k} over the peak`); assert.strictEqual(pct(r.internal), round, `${k} rounding`);
    assert.strictEqual(k === 'bump' ? String(r.probes) : (r.probes / r.allocs).toFixed(1), per, `${k} blocks examined`);
    assert.strictEqual(Math.ceil(ext / 65536), pages, `${k} pages`);
    has(`| ${names[k]} | ${f(ext)} | ${over} | ${round} | ${per} | ${pages} |`);
    // no two live blocks overlap, at any time, and every block lies inside the extent
    const live = [];
    for (const b of r.blocks) assert.ok(b.addr + b.given <= r.peakExtent && b.given >= b.size, `${k}: block inside the extent`);
    const events = r.blocks.flatMap((b) => [[b.from, 1, b], [b.to, 0, b]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    for (const [, open, b] of events) {
      if (!open) { live.splice(live.indexOf(b), 1); continue; }
      for (const o of live) assert.ok(b.addr + b.given <= o.addr || o.addr + o.given <= b.addr, `${k}: blocks ${b.id} and ${o.id} overlap`);
      live.push(b);
    }
  }
  has('61,232');
  // the buddy system: every block's address is a multiple of its size, and a block and its buddy differ in one bit
  // the example of §7.4: the 32-byte buddies at 64 and 96 merge into the 64-byte block at 64
  { const b = new M.Buddy(128), x = [b.alloc(32), b.alloc(32), b.alloc(32)];
    assert.deepStrictEqual(x, [0, 32, 64]); const y = b.alloc(32); assert.strictEqual(y, 96);
    assert.deepStrictEqual([64 ^ 32, 96 ^ 32], [96, 64]); b.free(64); b.free(96);
    assert.ok(b.free_.get(64).has(64), 'the buddies at 64 and 96 merged into the block of 64 at 64'); has('$64 \\oplus 32 = 96$'); }
  { const b = new M.Buddy(1 << 16), got = [];
    for (const n of [16, 100, 16, 700, 33, 4000, 16, 9000]) got.push([b.alloc(n), M.pow2(Math.max(16, n))]);
    for (const [a, s] of got) assert.strictEqual(a % s, 0);
    for (const [a] of got) b.free(a);
    assert.deepStrictEqual([...b.free_.get(1 << 16)], [0], 'everything merged back into one block'); }
  // slabs: a slab of 4,096 bytes holds n objects of one size, and wastes at most 1/n of itself
  for (const c of [16, 32, 64, 128, 256, 512, 1024, 2048]) { const n = Math.floor(4096 / c); assert.ok((4096 - n * c) / 4096 <= 1 / n); }
  { const s = new M.Slab(), a = s.alloc(24), b = s.alloc(24); s.free(a); s.free(b); assert.strictEqual(s.units.list.length, 0, 'an empty slab goes back'); }

  // §7.6: sparse needs 256 pages without the MMU
  { const m = new Machine(decode(wat(Q.sparse)), { os: { putc: () => {} } }); assert.strictEqual(m.memory.length, 16777216); has('16,777,216 bytes'); }

  // §7.7: per-access costs, measured as the steps between two accesses of the same kind to the same page
  const one = (op, kind) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (memory 1)
  (func $start (export "_start")
    i32.const 64
    i32.const 7
    i32.store
${[1, 2].map(() => (kind === 'r' ? `    i32.const 64\n    ${op}\n    drop` : `    i32.const 64\n    i32.const 9\n    ${op}`)).join('\n')}))`;
  // (the gap between two accesses' returns holds the three plain instructions between them and the second access's extra steps)
  const cost = { 'i32.load8_u': [24, 14], 'i32.load16_u': [30, 20], 'i32.load': [30, 20], 'i32.store8': [27, 16], 'i32.store16': [33, 22], 'i32.store': [33, 22] };
  for (const [op, [plain, hit]] of Object.entries(cost)) {
    const kind = op.includes('store') ? 'w' : 'r', src = one(op, kind), a = T.trace(src), b = T.trace(src, { tlb: true });
    assert.strictEqual(a.accesses[2].step - a.accesses[1].step - 3, plain, `${op} under the MMU`);
    assert.ok(b.accesses[2].hit); assert.strictEqual(b.accesses[2].step - b.accesses[1].step - 3, hit, `${op} TLB hit`);
  }
  // a TLB miss costs 14 more than no TLB: hello is one miss and six hits
  assert.strictEqual(202 - 80, 24 + 14 + 6 * 14);
  // the relation of the table: before + the cost of each access (+ 2 for a static offset) + 5 per page fault
  assert.strictEqual(80 + 7 * 24, 248); assert.strictEqual(58 + 3 * 30, 148); assert.strictEqual(15 + 2 * 27 + 2 * 24 + 2 * 5, 127);
  assert.strictEqual(3213 + 100 * 33 + 100 * (33 + 2) + 100 * 30 + 100 * (30 + 2) + 5, 16218);
  // the table: programs before the pass, after it, and with the TLB
  const plainRun = (src, entry = '_start', args = [], os = {}) => { const out = []; const m = new Machine(decode(wat(src)), { os: { putc: (c) => out.push(c), ...os } }); m.call(entry, args); m.run(); return { steps: m.counters.steps, result: m.result, out: String.fromCharCode(...out) }; };
  const ff = new M.FirstFit(), listOs = { alloc: (n) => 1024 + ff.alloc(n), free: (p) => ff.free(p - 1024) };
  const rows = [['hello', P.hello, {}, {}, 7, 80, 248, 202, 6], ['total(16, 3)', P.total, { entry: 'total', args: [16, 3] }, {}, 3, 58, 148, 142, 2],
    ['sparse', Q.sparse, {}, {}, 4, 15, 127, 183, 0], ['list(100)', Q.list(100), { entry: 'walk' }, listOs, 400, 3213, 16218, 12067, 398]];
  for (const [name, src, o, os, n, steps, mmu, tlb, hits] of rows) {
    const base = plainRun(src, o.entry, o.args, os), a = T.trace(src, o), b = T.trace(src, { ...o, tlb: true });
    assert.deepStrictEqual([a.accesses.length, base.steps, a.result.procs[0].steps, b.result.procs[0].steps, b.accesses.filter((x) => x.hit).length], [n, steps, mmu, tlb, hits], name);
    for (const r of [a, b]) { assert.strictEqual(r.result.procs[0].output, base.out, `${name} output`); assert.strictEqual(r.result.procs[0].result, base.result, `${name} result`); }
    has(`| ${name} | ${n} | ${f(steps)} | ${f(mmu)} | ${f(tlb)} | ${hits} |`);
  }
  assert.strictEqual(Math.round(16218 / 3213), 5); has('five times slower');
  // Figure 7.4: the translation of 0xFF0010
  { const r = T.trace(Q.sparse), a = r.accesses.find((x) => x.kind === 'r' && x.va === 0xff0010);
    assert.strictEqual(r.k.pte(r.k.procs[0], 255) || 0, 0, 'the table is cleared when the process ends');
    assert.strictEqual(a.pa, 0x020010); assert.strictEqual(r.result.stats.peakFrames, 2);
    const k = new M.Paging(); k.spawn(Q.sparse); k.queue[0].m.run(); assert.strictEqual(k.pte(k.procs[0], 255), 0x00020003); has('0x00020003'); }
  // Figure 7.5 draws the table as it was at the access: entry 255 is 0x00020003, and the result is 0x020000 | 0x0010
  { const svg = require('../figs/07-memory/translate.js')();
    for (const t of ['0x00020003', 'frame 2, writable', '0x020000 | 0x0010 = 0x020010', '251 entries', 'fault: 0x00000000']) assert.ok(svg.includes(t), `Figure 7.5 should show ${t}`);
    assert.ok(!svg.includes('0x000000 | 0x0010'), 'Figure 7.5 must not read the table after the process ended'); }
  // Figure 7.3: Sv39 for two pages far apart needs 5 tables of 4,096 bytes, 20 KiB; a flat table would be 1 GiB
  { const F = require('../figs/07-memory/tables.js'), t = F.sv39(F.VAS);
    assert.deepStrictEqual([t.tables, t.bytes, t.flat], [5, 20480, 2 ** 30]); has('five tables of 4,096 bytes, 20 KiB'); has('would take 1 GiB'); }
  // the protections: numeric references are refused; an access that would cross into the next frame ends the process
  assert.throws(() => M.mmu('(module\n  (memory 1)\n  (func $f (export "f")\n    i32.const 0\n    i32.load\n    global.set 0))'), /needs \$names/);
  { const k = new M.Paging(); k.spawn('(module\n  (memory 1)\n  (func $start (export "_start")\n    i32.const 65534\n    i32.load\n    drop))'); const r = k.run();
    assert.strictEqual(r.procs[0].status, 'trapped'); assert.match(r.procs[0].error, /crosses a page boundary/); }

  // §7.8, Walkthrough 7.1 and the table of §7.9: forker, with copy-on-write and with an eager copy
  const fork = (o) => { const k = new M.Paging(o); k.spawn(Q.forker); return k.run(); };
  const cow = fork({ cow: true }), eager = fork({ cow: false });
  for (const r of [cow, eager]) assert.deepStrictEqual(r.procs.map((p) => p.output), ['ABCy\n', 'ABxD\n']);
  assert.deepStrictEqual([cow.stats.zeroFaults, cow.stats.cowFaults, cow.stats.bytesCopied, cow.stats.peakFrames], [4, 2, 65536, 5]);
  assert.deepStrictEqual([eager.stats.zeroFaults, eager.stats.cowFaults, eager.stats.bytesCopied, eager.stats.peakFrames], [4, 0, 262144, 8]);
  has('| forker, copy-on-write | `ABCy\\n`, `ABxD\\n` | 4 | 2 | 65,536 | 5 |'); has('| forker, eager copy | `ABCy\\n`, `ABxD\\n` | 4 | 0 | 262,144 | 8 |');
  // the same with the software TLB, flushed and not flushed: without the flush, the child sees the parent's write
  assert.deepStrictEqual(fork({ tlb: true }).procs.map((p) => p.output), ['ABCy\n', 'ABxD\n']);
  const stale = fork({ tlb: true, flush: false });
  assert.deepStrictEqual(stale.procs.map((p) => p.output), ['ABCy\n', 'ABxy\n']); assert.strictEqual(stale.stats.bytesCopied, 0); has('`ABxy`');
  // the walkthrough: one copy, of frame 4 to frame 5, and the child's write to page 2 needs no copy
  { const w = require('../figs/07-memory/cow.js')(); assert.strictEqual(w.frames.length, 6); assert.match(w.frames[2].caption, /new frame, 5/);
    assert.match(w.frames[3].caption, /prints `ABCy` and ends/); has('in six steps');
    // the parent's exit: its entries cleared, frame 5 free, frames 1 to 4 at one reference each
    const r = T.trace(Q.forker, { snapshots: true }), ex = r.exits[0];
    assert.strictEqual(ex.pid, 1); assert.ok(ex.after.procs[0].ptes.every((e) => e === 0));
    assert.deepStrictEqual(ex.after.refs.slice(1, 6), [1, 1, 1, 1, 0]); }
  // Figure 7.5: touch(8, k) copies 65,536 k bytes with copy-on-write, 524,288 eagerly; frames 8 + k and 16
  for (let kk = 0; kk <= 8; kk++) {
    const run = (c) => { const k = new M.Paging({ cow: c }); k.spawn(Q.touch(8, kk)); return k.run().stats; };
    const c = run(true), e = run(false);
    assert.deepStrictEqual([c.bytesCopied, c.peakFrames, e.bytesCopied, e.peakFrames], [65536 * kk, 8 + kk, 524288, 16], `touch(8, ${kk})`);
    if (kk === 2) { assert.deepStrictEqual([c.zeroFaults, c.cowFaults], [8, 2]); has('| touch(8, 2), copy-on-write | | 8 | 2 | 131,072 | 10 |'); }
  }
  // §7.9: the other rows of the table
  const one7 = (src, o = {}) => { const k = new M.Paging(); k.spawn(src, o); return k.run(); };
  const hello = one7(P.hello), sparse = one7(Q.sparse), list = one7(Q.list(100), { entry: 'walk' });
  assert.deepStrictEqual([hello.procs[0].output, hello.stats.zeroFaults, hello.stats.peakFrames], ['hello\n', 1, 1]);
  assert.deepStrictEqual([sparse.procs[0].output, sparse.stats.zeroFaults, sparse.stats.peakFrames], ['hi\n', 2, 2]);
  assert.deepStrictEqual([list.procs[0].result, list.stats.zeroFaults, list.stats.peakFrames, list.procs[0].crossings], [5050, 1, 1, 202]);
  has('| list(100), first fit | 5050 | 1 | 0 | 0 | 1 |');
  // the Try it callouts: the peak starts after operation 692; list(20) with the TLB hits all but its first store and load;
  // in forker, access 5 is the parent's copying fault and access 10 the child's fault without a copy
  { const i = tr.findIndex((e, j) => e.op === 'a' && e.tag === 'buffer' && tr.slice(j, j + 5).every((x) => x.tag === 'buffer')); assert.ok(i > 692 && i < 700); }
  { const r = T.trace(Q.list(20), { entry: 'walk', tlb: true }); assert.strictEqual(r.accesses.filter((a) => !a.hit).length, 2); }
  { const r = T.trace(Q.forker), a5 = r.accesses[4], a10 = r.accesses[9];
    assert.deepStrictEqual([a5.pid, a5.va, a5.fault, a5.pa >>> 16, a5.stats.bytesCopied], [1, 0x30000, true, 5, 65536]);
    assert.deepStrictEqual([a10.pid, a10.va, a10.fault, a10.pa >>> 16, a10.stats.bytesCopied], [2, 0x20000, true, 3, 65536]); }
  // the bump allocator's extent never falls, and first fit's barely moves on the plateau
  { const b = M.replay(tr, 'bump').series, ffs = M.replay(tr, 'firstfit').series; for (let i = 1; i < b.length; i++) assert.ok(b[i].extent >= b[i - 1].extent);
    assert.deepStrictEqual([ffs[599].extent, b[599].extent], [16040, 85656]); has('16,040 bytes, where the bump allocator\'s was 85,656'); }
  console.log('checks/07-memory.js: ok');
});
