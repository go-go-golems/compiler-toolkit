// checks/04-processes.js — the claims of Chapter 4, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { Worker } = require('worker_threads');
const { wat } = require('book:lib/wat'), { decode, validate, Machine } = require('book:lib/machine'), { os0, makeConsole } = require('book:lib/os0');
const P = require('book:lib/programs'), P4 = require('book:lib/programs-04');
const { sfi, midBoundsChecks } = require('book:lib/sfi'), { Proc4 } = require('book:lib/proc4');
const ctk = require('book:lib/ctk');
const md = fs.readFileSync(path.join(__dirname, '../chapters/04-processes.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say: ${s}`);

// §4.1: two instances of one module are two domains that share code
{
  const io = (s) => { const c = makeConsole(s); return { os: { getc: () => c.getc(), putc: (x) => c.putc(x) } }; };
  const mod = decode(wat(P4.sort)), a = new Machine(mod, io('sandbox')), b = new Machine(mod, io('process'));
  a.call('_start').run(); b.call('_start').run();
  assert.strictEqual(String.fromCharCode(...a.memory.subarray(0, 7)), 'abdnosx');
  assert.strictEqual(String.fromCharCode(...b.memory.subarray(0, 7)), 'ceoprss');
  assert.ok(a.mod === b.mod && a.memory !== b.memory);
}

// §4.4: the pass on Part I's programs. Every output validates on both validators; outputs and statuses are kept for
// programs that stay in bounds; the step relation holds exactly; both engines agree.
const variant = (src, mode) => (mode === 'none' ? src : sfi(src, { mode }).src);
const dyn = (src, input) => { const r = os0(wat(src), { input, trace: true, fuel: 1e7 }); let L = 0, S = 0; for (const e of r.events) if (e.mem) e.mem.kind === 'load' ? L++ : S++; return { L, S, r }; };
const table = { hello: ['', 7, 0, 80, 115, 94], upper: ['Hi, os-0!', 0, 0, 149, 149, 149], sort: ['sandbox', 34, 21, 534, 851, 686] };
for (const [k, [input, L, S, none, check, mask]] of Object.entries(table)) {
  const src = k === 'sort' ? P4.sort : P[k], d = dyn(src, input);
  assert.deepStrictEqual([d.L, d.S, d.r.counters.steps], [L, S, none], k);
  for (const [mode, steps, per] of [['check', check, [5, 7]], ['mask', mask, [2, 4]]]) {
    const b = wat(variant(src, mode));
    assert.ok(validate(decode(b)).ok && WebAssembly.validate(b), `${k} ${mode} validates`);
    const r = os0(b, { input, fuel: 1e7 }), n = os0(b, { input, engine: 'native' });
    assert.deepStrictEqual([r.status, r.output, r.counters.steps], ['done', d.r.output, steps], `${k} ${mode}`);
    assert.strictEqual(steps, none + per[0] * L + per[1] * S, `${k} ${mode}: the step relation`);
    assert.deepStrictEqual([n.status, n.output, n.counters.crossings], [r.status, r.output, r.counters.crossings], `${k} ${mode} native`);
  }
}
{ // total(16, 3): 3 loads
  const steps = (mode) => { const m = new Machine(decode(wat(variant(P.total, mode))), {}); m.call('total', [16, 3]); m.run(); assert.strictEqual(m.result, 21); return m.counters.steps; };
  assert.deepStrictEqual([steps('none'), steps('check'), steps('mask')], [58, 73, 64]);
}
{ // oob: unchecked traps at step 4, checked at step 8 (unreachable), masked reads address 0 and ends normally
  const [u, c, m] = ['none', 'check', 'mask'].map((mode) => os0(wat(variant(P.oob, mode))));
  assert.deepStrictEqual([u.status, u.counters.steps, c.status, c.counters.steps, c.error, m.status, m.counters.steps, m.output], ['trapped', 4, 'trapped', 8, 'unreachable executed', 'done', 8, 'H\0']);
  // checked: 3 steps before the load, the check's 4 and unreachable; masked: 3, the mask's 2, the load, putc and end
  assert.deepStrictEqual([3 + 4 + 1, 3 + 2 + 1 + 1 + 1], [8, 8]);
  // the worked address of §4.2: the region 0x2000_0000 to 0x2FFF_FFFF, a wild store to 0x3ABC_1234
  assert.ok((0x3abc1234 >>> 28) !== 2 && (((0x3abc1234 & 0x0fffffff) | 0x20000000) >>> 0) === 0x2abc1234); has('0x2ABC_1234');
  for (const mode of ['check', 'mask']) { const n = os0(wat(variant(P.oob, mode)), { engine: 'native' }); assert.strictEqual(n.status, mode === 'check' ? 'trapped' : 'done'); }
}
// hello: 17n + 13 checked, 14n + 10 masked, 12n + 8 unchecked
for (let n = 0; n <= 12; n++) {
  const src = P.hello.replace('"hello\\n"', `"${'x'.repeat(n)}"`);
  assert.deepStrictEqual(['none', 'mask', 'check'].map((mode) => os0(wat(variant(src, mode))).counters.steps), [12 * n + 8, 14 * n + 10, 17 * n + 13], `n = ${n}`);
}
{ // Figure 4.2: 7 inserted lines, 24 lines out of 17, the limit 65,535
  const r = sfi(P.hello, { mode: 'check' });
  assert.strictEqual(r.origin.filter((o) => o === -1).length, 7 + 1);           // seven in _start, one global
  assert.match(r.src, /\(global \$sfi_lim1 \(mut i32\) \(i32\.const 65535\)\)/);
}
// the Mid pass: one mem.check per access; the toolkit's interpreter agrees; strict mode catches a missing check
{
  const host = (params, results, f) => ({ kind: 'func', value: { type: { params, results }, instance: null, fnName: '', host: (args) => { const r = f(...args); return results.length ? [r] : []; }, facts: null } });
  const runMid = (src, input, drop = false) => {
    const c = ctk.lift(wat(src)); c.ir.apply(midBoundsChecks(ctk.tk));
    let n = 0; for (const fn of c.ir.fns) for (const v of [...fn.values()]) if (v.kind === 'mem.check') { n++; if (drop) v.erase(); }
    const out = []; let i = 0, status = 'done', error = null;
    try { ctk.instantiate(c, (m, name) => (name === 'putc' ? host(['i32'], [], (x) => out.push(x)) : name === 'getc' ? host([], ['i32'], () => (i < input.length ? input.charCodeAt(i++) : -1)) : undefined)).invoke('_start', []); }
    catch (e) { status = e.name === 'Error' ? 'error' : 'trapped'; error = e.message; }
    return { n, out: String.fromCharCode(...out), status, error };
  };
  for (const [src, input, n] of [[P.hello, '', 1], [P4.sort, 'sandbox', 7], [P.oob, '', 1]]) {
    const r = runMid(src, input), t = os0(wat(sfi(src, { mode: 'check' }).src), { input });
    assert.deepStrictEqual([r.n, r.out, r.status], [n, t.output, t.status]);
  }
  const strict = runMid(P.oob, '', true);
  assert.strictEqual(strict.status, 'error'); has('`' + strict.error + '`');
}
// §4.3 and Figure 4.1: an 8 GiB reservation covers every effective address; 2^47 / 2^33 reservations
{
  const { RESERVE, MAXEA } = require('../figs/04-processes/guard.js').constants;
  assert.ok(MAXEA < RESERVE && RESERVE === 8 * 2 ** 30 && 2 ** 47 / RESERVE === 16384 && RESERVE / 65536 === 131072);
  has('16,384 reservations'); has('131,072th');
}
// §4.3: report the host's guarded capacity up to the chapter's comparison workload.
// The reservation size and available virtual address space depend on V8 and the host.
{
  const mod = new WebAssembly.Module(wat(P.hello)), keep = [];
  try {
    while (keep.length < 30000) keep.push(new WebAssembly.Instance(mod, { os: { putc() {} } }));
  } catch (e) {
    assert.ok(e instanceof RangeError);
  }
  assert.ok(keep.length > 0);
  console.log(process.version, process.arch, 'guarded instances (capped at 30000)', keep.length);
  keep.length = 0;
  const script = `const m = new WebAssembly.Module(Buffer.from('${Buffer.from(wat(P.hello)).toString('base64')}', 'base64')); const k = []; for (let i = 0; i < 30000; i++) k.push(new WebAssembly.Instance(m, { os: { putc() {} } })); console.log(k.length);`;
  assert.strictEqual(execFileSync(process.execPath, ['--disable-wasm-trap-handler', '-e', script]).toString().trim(), '30000');
  has('13,053 instances'); has('30,000 instances');
}
// §4.6: three processes in one memory, under each mode, and an instance each
{
  const progs = { ...P4, hello: P.hello };
  const want = { base: ['!', 0], check: ['hello\n', 255], mask: ['!hello\n', 0] };
  for (const [mode, [out, st]] of Object.entries(want)) {
    const k = new Proc4({ programs: progs, layout: 'region', sfi: mode }), r = k.run('neighbors');
    assert.strictEqual(r.output, out, mode);
    const s = r.table.find((p) => p.name === 'stray'), h = r.table.find((p) => p.name === 'hello');
    assert.deepStrictEqual([s.status, s.base, h.base, k.stride], [st, 272, 544, 272], mode);
  }
  assert.strictEqual(new Proc4({ programs: progs }).run('neighbors').output, '!hello\n');
  const fig = require('../figs/04-processes/regions.js').run;
  const outside = (R) => [...R.stores].filter((a) => a < R.strayBase || a >= R.strayBase + R.region).length;
  assert.deepStrictEqual([fig('base').nstores, outside(fig('base')), fig('check').stores.size, outside(fig('check')), fig('mask').nstores, fig('mask').stores.size], [512, 256, 256, 0, 512, 256]);
  // how many fit in 16 pages, and in one page of regions
  const count = (opts) => new Proc4({ programs: progs, ...opts }).run('spawner').table.length;
  assert.deepStrictEqual([count({ pages: 16 }), count({ pages: 16, layout: 'region' }), count({ pages: 1, layout: 'region' })], [16, 3855, 240]);
  assert.strictEqual(Math.floor(2 ** 20 / 272), 3855); assert.ok(2 ** 32 / 272 > 15e6);
  // the extra steps per access in region mode
  for (const [mode, cost] of [['check', [7, 9]], ['mask', [4, 6]], ['base', [2, 4]]]) assert.deepStrictEqual(Object.values(sfi(P4.sort, { mode, region: 256 }).cost), cost);
}
// §4.7: the run of parent, on both engines
{
  const r = new Proc4({ programs: P4 }).run('parent'), n = new Proc4({ programs: P4, engine: 'native' }).run('parent');
  assert.strictEqual(r.output, 'child 3\nchild 2\n32\n');
  assert.deepStrictEqual(r.log.filter((e) => e.kind !== 'run').map((e) => [e.clock, e.kind]),
    [[0, 'spawn'], [2, 'spawn'], [6, 'spawn'], [9, 'wait'], [96, 'exit'], [96, 'reap'], [99, 'wait'], [186, 'exit'], [186, 'reap'], [199, 'exit'], [199, 'end']]);
  assert.deepStrictEqual([r.counters.steps, r.counters.crossings, r.counters.bytesCopied, r.counters.dataBytes], [199, 32, 10, 17]);
  has('copies 10 bytes, the two names, and writes 17 bytes of data segments');
  assert.deepStrictEqual(r.table.map((p) => [p.status, p.crossings]), [[0, 8], [2, 12], [3, 12]]);
  assert.deepStrictEqual([n.output, n.table.map((p) => [p.status, p.crossings])], [r.output, r.table.map((p) => [p.status, p.crossings])]);
  // the listing of parent's _start is the program the kernel runs
  const body = P4.parent.slice(P4.parent.indexOf('  (func $start'));
  assert.ok(md.includes('```wat\n' + body + '\n```'), 'the §4.7 listing differs from lib/programs-04.js');
  // the cost of one spawn: 4 guest steps, a 5-byte name copied in, a 6-byte data segment written, 65,536 or 272 bytes of memory
  const k = new Proc4({ programs: P4 }); const c = k.spawn('child', 0);
  assert.deepStrictEqual([k.counters.bytesCopied, k.counters.dataBytes, c.prog.size, new Proc4({ programs: P4, layout: 'region' }).program('child').size], [0, 6, 65536, 272]);
  const steps = P4.parent.split('\n'); assert.deepStrictEqual(steps.slice(steps.findIndex((l) => l.includes('(func $start')) + 1).slice(0, 4).map((l) => l.trim()), ['i32.const 0', 'i32.const 5', 'call $spawn', 'local.set $a']);
  // each child's 12 crossings: _start, 6 putc for 'child ', getpid, 2 putc, getpid, exit
  assert.strictEqual(1 + 6 + 1 + 2 + 1 + 1, 12);
}
// the system calls' errors
{
  const caller = (body) => `(module
  (import "os" "putc" (func $putc (param i32)))
  (import "proc" "spawn" (func $spawn (param i32 i32) (result i32)))
  (import "proc" "wait" (func $wait (param i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 0) "nope")
  (func $start (export "_start")
    ${body}
    i32.const 48
    i32.add
    call $putc))`;
  const errs = { 'i32.const 65534\n    i32.const 5\n    call $spawn': -14, 'i32.const 0\n    i32.const 4\n    call $spawn': -2, 'i32.const 7\n    call $wait': -22 };
  for (const [body, e] of Object.entries(errs)) assert.strictEqual(new Proc4({ programs: { c: caller(body) } }).run('c').output.charCodeAt(0), 48 + e, body);
  assert.strictEqual(new Proc4({ programs: { ...P4 }, pages: 1 }).run('spawner').table.length, 1);   // ENOMEM at once
}
// §4.8: the Worker listing, run as printed
const block = md.match(/```js\n(const src = `[\s\S]*?)\n```/)[1];
const run = new Function('Worker', 'wat', 'P', block + '\nreturn run;')(Worker, wat, P);
(async () => {
  assert.strictEqual(await run(P.hello, 2000), 'hello\n');
  const t0 = Date.now(); assert.strictEqual(await run(P.spin, 200), 'terminated'); assert.ok(Date.now() - t0 >= 200);
  console.log('checks/04-processes.js: ok');
})().catch((e) => { console.error(e); process.exit(1); });
