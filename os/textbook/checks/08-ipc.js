// checks/08-ipc.js — the claims of Chapter 8, asserted against OS-4 (lib/os4.js) and its programs.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat');
const { Postbox, ERR } = require('book:lib/os4');
const P = require('book:lib/programs-08');
const md = fs.readFileSync(path.join(__dirname, '../chapters/08-ipc.md'), 'utf8');
const progSrc = fs.readFileSync(path.join(__dirname, '../lib/programs-08.js'), 'utf8');
const counts = (r) => [r.status, r.output, r.counters.steps, r.counters.crossings, r.counters.bytes, r.counters.switches];

// §8.6: the console server listing is the program OS-4 runs; the §8.4 contracts are the ones in lib/programs-08.js
const wats = [...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]);
assert.strictEqual(wats[0], P.consoleServer, 'the console server listing differs from lib/programs-08.js');
const js = [...md.matchAll(/```js\n([\s\S]*?)\n```/g)].map((m) => m[1]);
assert.ok(progSrc.includes(js[0]), 'the contract listing differs from lib/programs-08.js');
// §8.5: the spawn lines of the ring system are those of P.boot
for (const line of js[1].split('\n')) assert.ok(progSrc.includes(line.trim()), `not in lib/programs-08.js: ${line}`);
// §8.1: hello4's message is tag 1, then "hello\n"
const helloData = require('book:lib/machine').decode(wat(P.hello4)).datas[0].bytes;
assert.deepStrictEqual([...helloData], [1, 0, 0, 0, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x0a]);

// §8.6: the table of systems
const T = {
  hello: [['hello'], ['done', 'hello\n', 108, 11, 36, 3]],
  cat: [['cat'], ['done', 'Welcome to OS-4.\n', 739, 26, 116, 6]],
  nope: [['cat', { file: 'nope' }], ['done', '', 121, 7, 32, 4]],
  rogue: [['rogue'], ['done', 'ok\n', 104, 12, 46, 3]],
};
for (const [k, [args, want]] of Object.entries(T)) assert.deepStrictEqual(counts(P.boot(...args).run()), want, k);
const dl = P.bootDeadlock().run();
assert.deepStrictEqual(counts(dl), ['deadlock', '', 12, 4, 8, 1]);
assert.ok(dl.procs.every((p) => p.status === 'blocked' && p.wait.kind === 'reply'));
assert.throws(() => { const k = new Postbox(); k.endpoint('console', P.CONSOLE); k.spawn('direct', P.direct, { handles: ['console'] }); }, /unknown import dev\.putc/);
assert.ok(md.includes('`unknown import dev.putc`'));
// hello: 11 crossings, 3 of them IPC; cat: the file server runs from step 14 to step 494
const hello = P.boot('hello', { trace: true }).run();
assert.strictEqual(hello.counters.ipc, 3); assert.strictEqual(hello.counters.messages, 2);
const cat = P.boot('cat', { trace: true }).run();
const getAt = cat.log.find((e) => e.kind === 'deliver' && e.tag === 'get'), dataAt = cat.log.find((e) => e.kind === 'reply' && e.tag === 'data');
assert.deepStrictEqual([getAt.steps, dataAt.steps, getAt.len, dataAt.len], [14, 494, 8, 21]);
assert.deepStrictEqual(cat.log.filter((e) => e.desc).map((e) => `${e.desc}:${e.len}`), ['get("motd"):8', 'data(17 bytes):21', 'write(17 bytes):21', 'done(17):8']);
const missing = P.boot('cat', { file: 'nope' }).run(), mc = missing.procs.find((p) => p.name === 'client');
assert.deepStrictEqual([0, 4].map((o) => new DataView(mc.m.memory.buffer).getInt32(1024 + o, true)), [3, -2]);

// §8.4: rogue's four refusals, their reasons, and the good write's reply length
const rg = P.boot('rogue').run(), rc = rg.procs.find((p) => p.name === 'client'), dv = new DataView(rc.m.memory.buffer);
assert.deepStrictEqual([512, 516, 520, 524].map((a) => dv.getInt32(a, true)), [ERR.EINVAL, ERR.EINVAL, ERR.EFAULT, ERR.EINVAL]);
for (const f of rg.refusals) assert.ok(md.includes('`' + f.why + '`'), `reason missing: ${f.why}`);
assert.strictEqual(rg.procs.find((p) => p.name === 'console').stats.received, 1, 'a refused message reached the server');
// bytes copied: accepted messages twice, refused ones as far as they were copied (the first two: 8 bytes each)
assert.strictEqual(rg.counters.bytes, 2 * (7 + 8) + 8 + 8);

// §8.2: with a queue of 8, each turn of the client carries 10 lines (one handed over, eight queued, one waiting),
// so 64 lines are six turns of 10 and one of 4, and 1 + 2·6 + 1 = 14 switches
{
  const r = P.boot('lines', { mode: 'post', n: 64, len: 16, trace: true }).run(), turns = []; let cur = null;
  for (const e of r.log) {
    if (e.kind === 'switch') cur = e.proc === 'client' ? (turns.push(0), turns.length - 1) : null;
    else if (cur !== null && e.proc === 'client' && (e.kind === 'queue' || (e.kind === 'deliver' && !e.queued) || (e.kind === 'block' && e.on === 'full queue'))) turns[cur]++;
  }
  assert.deepStrictEqual(turns, [10, 10, 10, 10, 10, 10, 4]);
  assert.strictEqual(r.counters.switches, 1 + 2 * 6 + 1);
}
// Walkthrough 8.1: the call is step 10 of the system; 36 bytes copied in all
const W = require('../figs/08-ipc/call.js')();
assert.ok(W.frames[2].caption.includes('step 10 of the whole system'));
assert.ok(W.frames[0].svg.includes('crossings 3') && W.frames[1].svg.includes('crossings 4') && W.frames[4].svg.includes('crossings 11'));
// §8.2: reply_recv saves one crossing per request; post saves context switches
assert.strictEqual(P.boot('lines', { n: 4, combined: false }).run().counters.ipc, 13);
assert.strictEqual(P.boot('lines', { n: 4 }).run().counters.ipc, 9);

// §8.5: the 64-line table, and the rules behind it
const table = { call: [129, 3584, 129, 30535], post: [129, 2560, 14, 29768], ring: [17, 0, 8, 38413] };
const out = (n, len) => ('abcdefghijklmnopqrstuvwxyz'.repeat(10).slice(0, len - 1) + '\n').repeat(n);
for (const [mode, want] of Object.entries(table)) {
  const r = P.boot('lines', { mode, n: 64, len: 16 }).run();
  assert.deepStrictEqual([r.counters.ipc, r.counters.bytes, r.counters.switches, r.counters.steps], want, mode);
  assert.strictEqual(r.counters.crossings - r.counters.ipc - 2, 1024, `${mode}: putc crossings`);
}
const rule = (n, len) => {
  const c = P.boot('lines', { mode: 'call', n, len }).run(), q = P.boot('lines', { mode: 'post', n, len }).run(), g = P.boot('lines', { mode: 'ring', n, len }).run();
  for (const r of [c, q, g]) assert.strictEqual(r.output, out(n, len), `output n=${n} len=${len}`);
  assert.deepStrictEqual([c.counters.ipc, c.counters.bytes], [2 * n + 1, n * (2 * (len + 4) + 16)], `call n=${n} len=${len}`);
  assert.deepStrictEqual([q.counters.ipc, q.counters.bytes], [2 * n + 1, 2 * n * (len + 4)], `post n=${n} len=${len}`);
  assert.strictEqual(g.counters.bytes, 0);
};
for (let n = 1; n <= 64; n++) rule(n, 16);
for (let len = 2; len <= 128; len += 2) rule(4, len);
// the ring run: four fills; the console sleeps four times, the client three; four crossings a round
const rr = P.boot('lines', { mode: 'ring', n: 64, len: 16, trace: true }).run();
const sleeps = (name) => rr.log.filter((e) => e.kind === 'block' && e.proc === name).length;
assert.deepStrictEqual([sleeps('console'), sleeps('client')], [5, 3]);   // the console's fifth sleep is after the last line
assert.strictEqual(rr.counters.ipc, 2 + 4 * 4 - 1);
// Figure 8.3's breakdown: two maps; the console's five waits and three notifications; the client's three waits and four notifications
{
  const k = P.boot('lines', { mode: 'ring', n: 64, len: 16 }), calls = { console: {}, client: {} };
  for (const p of k.procs) { const names = p.mod.imports.map((im) => im.name); const orig = p.m.host.slice(); p.m.host = orig.map((f, i) => function (...a) { calls[p.name][names[i]] = (calls[p.name][names[i]] || 0) + 1; return f.apply(this, a); }); }
  k.run();
  assert.deepStrictEqual([calls.console.map, calls.console.wait, calls.console.notify, calls.client.map, calls.client.wait, calls.client.notify], [1, 5, 3, 1, 3, 4]);
}
// the ring costs about a quarter more guest steps than the synchronous channel
assert.ok(Math.abs(38413 / 30535 - 1.26) < 0.01);

// the Exercise of §8.6: a second server in the path doubles messages, IPC crossings, bytes copied and switches
const upper = P.consoleServer.replace('(import "dev" "putc" (func $putc (param i32)))', '(import "ipc" "call" (func $call (param i32 i32 i32 i32 i32) (result i32)))')
  .replace('          local.get $i\n          i32.load8_u\n          call $putc', '          local.get $i\n          local.get $i\n          i32.load8_u\n          local.tee $c\n          i32.const 97\n          i32.sub\n          i32.const 26\n          i32.lt_u\n          if (result i32)\n            local.get $c\n            i32.const 32\n            i32.sub\n          else\n            local.get $c\n          end\n          i32.store8')
  .replace('(local $n i32) (local $i i32)', '(local $n i32) (local $i i32) (local $c i32)')
  .replace('      i32.const 1024\n      i32.const 2\n      i32.store', '      i32.const 1\n      i32.const 0\n      local.get $n\n      i32.const 2048\n      i32.const 64\n      call $call\n      drop\n      i32.const 1024\n      i32.const 2\n      i32.store');
const k = new Postbox(); k.endpoint('console', P.CONSOLE); k.endpoint('upper', P.CONSOLE);
k.spawn('console', P.consoleServer, { handles: [['console', 'serve']], devices: ['console'] });
k.spawn('upper', upper, { handles: [['upper', 'serve'], 'console'] });
k.spawn('client', P.hello4, { handles: ['upper'] });
const up = k.run();
assert.strictEqual(up.output, 'HELLO\n');
for (const c of ['messages', 'ipc', 'bytes', 'switches']) assert.strictEqual(up.counters[c], 2 * hello.counters[c], c);

// Figure 8.2's data are the measured runs
const M = require('../figs/08-ipc/copyring.js').measure();
assert.deepStrictEqual(M.call[6].bytes, 3584);
console.log('checks/08-ipc.js: ok');
