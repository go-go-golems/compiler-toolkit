// checks/15-replay.js — the claims of Chapter 15, asserted against lib/replay15.js and the runs that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, Machine } = require('book:lib/machine');
const R = require('book:lib/replay15'), P = require('book:lib/programs-15'), P0 = require('book:lib/programs');
const md = fs.readFileSync(path.join(__dirname, '../chapters/15-replay.md'), 'utf8');
const libsrc = fs.readFileSync(path.join(__dirname, '../lib/replay15.js'), 'utf8');
const fences = (lang) => [...md.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```', 'g'))].map((m) => m[1]);
const row = (first, table = '') => { const L = md.split('\n'), from = table ? L.findIndex((x) => x.startsWith(`| ${table} |`)) : 0; const l = L.slice(from).find((x) => x.startsWith(`| ${first} |`)); assert.ok(l, `no table row "${first}"`); return l.split('|').slice(1, -1).map((x) => x.trim()); };
const num = (s) => +String(s).replace(/,/g, '');

require('wabt')().then((wabt) => {
  // listings: race in §15.2 is the program that runs, up to its call of $print; the recorder's wrapper is lib code
  const race = fences('wat')[0];
  assert.ok(race.endsWith('call $print)') && P.race(5).startsWith(race), 'the §15.2 listing differs from lib/programs-15.js');
  for (const line of fences('js')[0].split('\n')) { const code = line.replace(/\s+\/\/.*$/, '').trim(); if (code) assert.ok(libsrc.includes(code), `not in lib/replay15.js: ${code}`); }
  // lib/wat.js and wabt agree on every program of the chapter, probed ones included
  const srcs = { race5: P.race(5), race40: P.race(40), echo: P.echo, deep: P.deep, probed: R.probe(P.race(5), { after: 'loop $work' }), guarded: R.probe(P.race(5), { after: 'loop $work', guard: true }) };
  for (const [k, src] of Object.entries(srcs)) assert.deepStrictEqual(Buffer.from(wat(src)), Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer), `${k}: lib/wat.js and wabt disagree`);

  // §15.2: the probe-effect table
  const effect = require('../figs/15-replay/effect.js').count;
  const rows = { none: ['none', 9], 'the host keeps every step event': ['host', 9], 'a probe at the top of the loop': ['unguarded', 11], 'a guarded probe, disabled': ['guarded off', 11], 'a guarded probe, enabled': ['guarded on', 14] };
  for (const [name, [mode, per]] of Object.entries(rows)) {
    const r = effect(5, mode), got = row(name);
    assert.strictEqual(num(got[1]), per); assert.strictEqual(num(got[2]), r.n, `${name} prints`);
    if (mode !== 'host') { assert.strictEqual(num(got[3]), r.steps); assert.strictEqual(num(got[4]), r.crossings); assert.strictEqual(num(got[5]), r.hits); }
    else { const t = R.traceRun(wat(P.race(5)), R.consoleClock().imports); assert.strictEqual(got[5], `${t.events.length} events`); assert.strictEqual(num(got[3]), t.machine.counters.steps); }
  }
  // steps per iteration, measured: the loop's head instruction recurs every 9, 11 and 14 steps
  for (const [mode, per] of [['none', 9], ['guarded off', 11], ['guarded on', 14]]) {
    const src = mode === 'none' ? P.race(5) : R.probe(P.race(5), { after: 'loop $work', guard: true });
    const host = R.consoleClock(), m = new Machine(decode(wat(src)), { ...host.imports, trace: { hit() {} } }); if (mode === 'guarded on') m.globals[0] = 1;
    m.call('_start'); const at = []; let k = 0; while (m.running) { const e = m.step(); if (e.op === 'br' && e.func === m.exportIndex('_start')) at.push(k); k++; }
    assert.ok(at.slice(1).every((x, i) => x - at[i] === per), `${mode}: ${per} steps per iteration`);
  }
  // Figure 15.2: the host's trace changes nothing, for every budget
  for (let b = 1; b <= 10; b++) assert.strictEqual(effect(b, 'host').n, effect(b, 'none').n);

  // §15.3 and Figure 15.3: sampling race (40 ms)
  const S = require('../figs/15-replay/sampling.js').data();
  assert.strictEqual(S.steps, 4103);
  assert.deepStrictEqual([S.exact, S.n100, S.s100, S.n99, S.s99], [[445, 445, 445, 445, 444, 444, 444, 444, 444], 42, [4, 4, 4, 4, 5, 5, 5, 5, 4], 42, [0, 0, 0, 40, 0, 0, 0, 0, 0]]);
  const ev40 = R.traceRun(wat(P.race(40)), R.consoleClock().imports).events, s9 = R.sample(ev40, 9);
  assert.strictEqual(s9.length, 456); assert.strictEqual(s9.filter((e) => e.op === 'br_if' && e.pc === 9 && e.func === 2).length, 445);
  // samples every p steps of a loop of L steps reach L / gcd(p, L) of its instructions: L = 9 and 14, p = 1…120
  const gcd = (a, b) => (b ? gcd(b, a % b) : a), sk = require('../sketches/15-replay/probe.js');
  for (const mode of ['none', 'guarded on']) {
    const st = sk.setup({ params: { mode, budget: 40, period: 1 } }), L = st.body.length;
    for (let p = 1; p <= 120; p++) { const seen = new Set(R.sample(st.a.ev, p).filter((e) => e.func === st.start && st.body.includes(e.pc)).map((e) => e.pc)); assert.strictEqual(seen.size, L / gcd(p, L), `L = ${L}, p = ${p}`); }
    assert.strictEqual(st.a.out, mode === 'none' ? '444' : '285');
  }

  // §15.4: deep traps at depth 255 on the teaching machine and far deeper on the browser's engine
  const dm = new Machine(decode(wat(P.deep)), {}); dm.call('_start'); dm.run();
  assert.deepStrictEqual([dm.status, dm.view().getInt32(0, true)], ['trapped', 255]);
  const di = new WebAssembly.Instance(new WebAssembly.Module(wat(P.deep)), {}); let depth = 0;
  try { di.exports._start(); } catch (e) { depth = new DataView(di.exports.memory.buffer).getInt32(0, true); }
  assert.ok(depth > 10000 && depth < 30000, `native depth ${depth}`);

  // §15.5: the table of logs, and replay on both engines
  const runs = { hello: [P0.hello, ''], upper: [P0.upper, 'Hi, os-0!'], echo: [P.echo, 'echo me'], 'race, 5 ms': [P.race(5), ''], 'race, 40 ms': [P.race(40), ''] };
  for (const [name, [src, input]] of Object.entries(runs)) {
    const bytes = wat(src), host = R.consoleClock({ input }), rec = R.record(bytes, host.imports), log = rec.log, got = row(name);
    const results = log.entries.filter((e) => e.r !== undefined).length;
    assert.deepStrictEqual([num(got[2]), num(got[3]), num(got[4]), num(got[6])], [log.header.steps, log.header.crossings, log.entries.length, R.logSize(log)], name);
    if (results) assert.ok(got[5].startsWith(`${results} result`) || got[5].startsWith(`one result`), `${name}: ${got[5]}`);
    const a = R.replay(bytes, log);
    assert.deepStrictEqual([a.status, a.steps, a.crossings, a.consumed], [rec.machine.status, rec.machine.counters.steps, rec.machine.counters.crossings, log.entries.length]);
    assert.deepStrictEqual(Buffer.from(a.machine.memory), Buffer.from(rec.machine.memory), `${name}: final memory`);
    assert.deepStrictEqual(a.calls.map((c) => c.args), log.entries.map((e) => e.args));
    assert.strictEqual(R.outputOf(a.calls), host.con.text());
    { const n = R.replay(bytes, log, { engine: 'native' }); assert.deepStrictEqual([n.status, n.crossings, R.outputOf(n.calls)], ['done', log.header.crossings, host.con.text()], `${name} native`); }
  }
  // OS-1: cat recorded through os1Imports agrees with OS1.spawn, and its replay finds the file in its buffer
  const { OS1, TREE } = require('book:lib/os1'), P3 = require('book:lib/programs-03'), catB = wat(P3.cat());
  const k1 = R.os1Imports(), crec = R.record(catB, k1.imports), clog = crec.log, sp = new OS1().spawn(catB, { personality: 'posix' });
  assert.deepStrictEqual([crec.machine.counters.steps, crec.machine.counters.crossings, k1.text()], [sp.counters.steps, sp.counters.crossings, sp.output]);
  const cr = row('cat, on OS-1'), runsN = clog.entries.reduce((n, e) => n + (e.w || []).length, 0), wbytes = clog.entries.reduce((n, e) => n + (e.w || []).reduce((m, x) => m + x[1].length, 0), 0);
  assert.deepStrictEqual([num(cr[2]), num(cr[3]), num(cr[4]), num(cr[6])], [63, 10, clog.entries.length, R.logSize(clog)]);
  assert.strictEqual(cr[5], `${clog.entries.filter((e) => e.r !== undefined).length} results, ${wbytes} bytes written in ${runsN} ranges`);
  assert.strictEqual(TREE['/home/ada/notes.txt'].length - wbytes, 10);
  { const mod = decode(catB), imp = R.replayImports(mod, clog), seen = []; const w0 = imp.posix.write;
    imp.posix.write = (fd, ptr, len, m) => { seen.push(String.fromCharCode(...m.memory.slice(ptr, ptr + len))); return w0(fd, ptr, len, m); };
    const m = new Machine(mod, imp); m.call('_start'); m.run();
    assert.strictEqual(seen.join(''), TREE['/home/ada/notes.txt'], 'the replayed buffer holds the file'); assert.strictEqual(seen.length, 3); }
  assert.strictEqual(R.replay(catB, clog, { engine: 'native' }).crossings, 10);
  // Figure 15.4: upper's log, its ten results and their 40 bytes
  const up = R.record(wat(P0.upper), R.consoleClock({ input: 'Hi, os-0!' }).imports).log;
  assert.deepStrictEqual(up.entries.filter((e) => e.r !== undefined).map((e) => e.r), [72, 105, 44, 32, 111, 115, 45, 48, 33, -1]);
  assert.deepStrictEqual([up.entries[0].r, up.entries[2].r, up.entries[3].args[0]], [72, 105, 73]);
  // echo: the entry holds 7 and the bytes at 64; without the bytes, the replay prints seven zero bytes
  const el = R.record(wat(P.echo), R.consoleClock({ input: 'echo me' }).imports).log, e0 = el.entries[0];
  assert.deepStrictEqual([e0.r, e0.w], [7, [[64, [...Buffer.from('echo me')]]]]);
  const noBytes = { ...el, entries: el.entries.map((e, k) => (k ? e : { ...e, w: undefined })) };
  assert.throws(() => R.replay(wat(P.echo), noBytes), /os\.putc\(0\)/, 'without the bytes the guest sends zeros');
  // divergence: a changed upper fails at its second putc
  const changed = P0.upper.replace('i32.const 32\n          i32.sub', 'i32.const 0\n          i32.sub');
  assert.throws(() => R.replay(wat(changed), up), (e) => e instanceof R.Divergence && md.includes('`' + e.message + '`'));
  // the real clock: recordings differ, and each replays to its own count
  const outs = [];
  for (let i = 0; i < 5; i++) { const h = R.consoleClock({ clock: 'real' }), r = R.record(wat(P.race(5)), h.imports); assert.strictEqual(R.outputOf(R.replay(wat(P.race(5)), r.log).calls), h.con.text()); outs.push(h.con.text()); }
  assert.ok(new Set(outs).size > 1, 'five recordings with the real clock all printed the same count');

  // §15.6: the checkpoint table, and seek equals a straight replay at every interval
  const B40 = wat(P.race(40)), log40 = R.record(B40, R.consoleClock().imports).log;
  for (const every of [0, 2000, 1000, 500, 250, 100]) {
    const t = new R.Tape(B40, log40, { every }), N = t.end, got = row(every ? every.toLocaleString('en-US') : 'none', 'checkpoints every');
    const costs = []; for (let k = 0; k <= N; k++) costs.push(every ? k % every : k);
    assert.deepStrictEqual([num(got[1]), num(got[2]), num(got[3]), num(got[4])], [t.checkpoints.length, t.bytesStored, Math.round(10 * costs.reduce((a, b) => a + b, 0) / costs.length) / 10, Math.max(...costs)], `every ${every}`);
    for (const k of [0, 1, 99, 100, 101, 777, 2600, N]) {
      const s = t.seek(k); assert.strictEqual(s.cost.steps, costs[k]);
      const ref = new Machine(decode(B40), R.replayImports(decode(B40), log40)); ref.call('_start'); while (ref.running && ref.counters.steps < k) ref.step();
      assert.deepStrictEqual(s.machine.snapshot(), ref.snapshot(), `seek(${k}) with checkpoints every ${every}`);
    }
  }
  // the Try it: race, every 500, step 2600 is reached from 2500 with 100 steps
  const t500 = new R.Tape(B40, log40, { every: 500 }).seek(2600); assert.deepStrictEqual([t500.from, t500.cost.steps], [2500, 100]);
  // §15.7: the header keeps the stack limit; replay keeps deep's depth
  const dl = R.record(wat(P.deep), {}).log; assert.strictEqual(dl.header.maxDepth, 256);
  const dr = R.replay(wat(P.deep), dl); assert.deepStrictEqual([dr.status, dr.machine.view().getInt32(0, true)], ['trapped', 255]);
  console.log('checks/15-replay.js: ok');
});
