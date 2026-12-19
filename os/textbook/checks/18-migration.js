// checks/18-migration.js — the claims of Chapter 18, asserted against lib/os9b.js and lib/programs-18.js.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { wat } = require('book:lib/wat'), { decode } = require('book:lib/machine');
const O = require('book:lib/os9b'), P = require('book:lib/programs-18');
const N = require('book:lib/net16'), P16 = require('book:lib/programs-16');
const md = fs.readFileSync(path.join(__dirname, '../chapters/18-migration.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say ${JSON.stringify(s)}`);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const OUT = '........\n12 244\n';

require('wabt')().then((wabt) => {
  for (const [k, src] of Object.entries({ wc: P.wc(), tally: P.tally() })) assert.deepStrictEqual(Buffer.from(wat(src)), Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer), `${k}: lib/wat.js and wabt disagree`);
  // the listings: the two JavaScript examples run as the text says, and the wat excerpt is tally's
  const js = [...md.matchAll(/```js\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.deepStrictEqual(new Function(js[0].replace('next(); next();', 'return [next(), next()];'))(), [1, 2]);
  assert.deepStrictEqual(new Function(js[1].replace('next.code(next.env); next.code(next.env);', 'return [next.code(next.env), next.code(next.env), next.env.n];'))(), [1, 2, 2]);
  const excerpt = md.match(/```wat\n([\s\S]*?)\n```/)[1]; assert.ok(P.tally().includes(excerpt), 'the §18.8 excerpt is not part of tally');

  // §18.3: SHA-256 agrees with Node's, and the module splits and reassembles exactly
  for (let n = 0; n < 300; n += 7) { const b = crypto.randomBytes(n); assert.strictEqual(O.sha256(b), crypto.createHash('sha256').update(b).digest('hex')); }
  const S = {};
  for (const name of ['wc', 'tally']) {
    const code = wat(P[name]()), sp = O.splitModule(code); S[name] = { code, sp };
    assert.deepStrictEqual(Buffer.from(O.assemble(sp.skeleton, sp.funcs.map((f) => f.body))), Buffer.from(code));
    assert.strictEqual(sp.skeletonHash, crypto.createHash('sha256').update(sp.skeleton).digest('hex'));
  }
  assert.deepStrictEqual([S.wc.code.length, S.wc.sp.skeleton.length, ...S.wc.sp.funcs.map((f) => f.body.length)], [317, 127, 69, 115]);
  assert.deepStrictEqual([S.tally.code.length, S.tally.sp.skeleton.length, ...S.tally.sp.funcs.map((f) => f.body.length)], [387, 186, 69, 126]);
  assert.strictEqual(S.wc.sp.funcs[0].hash, S.tally.sp.funcs[0].hash); assert.strictEqual(S.wc.sp.funcs[0].hash.slice(0, 8), '7a7fb4a6');
  has('a module of 317 bytes'); has('19-line implementation of SHA-256');
  { const src = fs.readFileSync(path.join(__dirname, '../lib/os9b.js'), 'utf8').split('\n'); const a = src.findIndex((l) => l.startsWith('const K256')), b = src.findIndex((l, i) => i > a + 1 && l === '}'); assert.strictEqual(b - a + 1, 19); }

  // the four ways of moving wc at step 1,000
  const move = (opts = {}, wopts = {}, at = 1000) => { const w = O.world(wopts), p = w.alpha.spawn(P.wc()); w.runTo(p, at); const r = w.migrate(p, 'beta', opts); const rt0 = w.link.counters.roundTrips, t0 = w.link.clock; if (r.ok) w.finish(r.proc); return { w, p, r, after: w.link.counters.roundTrips - rt0, tAfter: w.link.clock - t0 }; };
  const rows = [[{ ask: false, memory: 'all' }, {}, [0, 0, 515, 65687, 65, 66273, 2, 67273]], [{ ask: false }, {}, [0, 0, 515, 195, 65, 781, 2, 1781]], [{}, {}, [97, 97, 419, 195, 65, 879, 4, 2879]], [{}, { warm: [P.wc()] }, [97, 1, 0, 195, 65, 364, 4, 2364]]];
  for (const [opts, wopts, want] of rows) {
    const { w, r } = move(opts, wopts);
    assert.deepStrictEqual([r.parts.manifest, r.parts.want, r.parts.code, r.parts.state, r.parts.handles, r.bytes, r.messages, r.time], want, JSON.stringify(opts));
    assert.strictEqual(w.alpha.text(), OUT);
    has(`| ${want.slice(0, 5).map(fmt).join(' | ')} | ${fmt(want[5])} | ${want[6]} | ${fmt(want[7])} µs |`);
  }
  { const { r } = move({ memory: 'all' }); assert.strictEqual(r.stateSizes.memory, 65541); has('65,541 of its 65,687 state bytes'); }
  // without a manifest the image carries the list of hashes, 32 bytes for each of the three parts
  assert.strictEqual(515 - 419, 32 * 3); has('32 bytes for each of the three parts, so its code is 515 bytes');
  assert.strictEqual(97 + 97 - (515 - 419), 879 - 781); has('the manifest and the answer are 194 bytes, of which the shorter code wins back 96');
  assert.strictEqual(781 - 364, 515 - (97 + 1)); has('asking saves 417 bytes net, the 515 bytes of code less 98 of manifest and answer');
  // Chapter 16's own image for the same move, all of memory, under transfer
  { const w = N.world(), p = w.alpha.spawn(P16.wc()); w.run(p, { migrate: { at: 1000, to: 'beta', policy: 'transfer', memory: 'all' } });
    assert.strictEqual(w.net.log.find((e) => e.kind === 'migrate').bytes, 66101); has("Chapter 16's own image for the same move was 66,101 bytes"); }
  has('195 bytes, against 65,687 with all of memory, and the whole move puts 781 bytes on the link against 66,273');
  // §18.4: the state of wc at step 1,000, field by field, and its continuation at step 4,700
  { const { r, p } = move(); assert.deepStrictEqual(r.stateSizes, { header: 10, memory: 49, registers: 136 });
    const fr = p.machine.frames; assert.strictEqual(fr.length, 1); assert.strictEqual(fr[0].pc, 23); assert.strictEqual(fr[0].labels.length, 4); assert.deepStrictEqual(p.machine.stack, [21]);
    // registers: globals (count) 4 + stack (count + 1 value) 8 + frames (count + 32 + 4×4 + 5×4 + 4 + 4×12) 124
    assert.strictEqual(4 + 8 + (4 + 32 + 16 + 20 + 4 + 48), 136); }
  has('| header | status, the result count of a pending call, steps, crossings | 10 |'); has('| total | | 195 |');
  // status and pending result count 1 byte each, steps and crossings 4; memory: mode 1, size 4, a count of runs, one run of 32 bytes
  assert.strictEqual(1 + 1 + 4 + 4, 10); assert.strictEqual(1 + 4 + 4 + (4 + 4 + 32), 49);
  { const w = O.world(), p = w.alpha.spawn(P.wc()); w.runTo(p, 1000); const snap = O.capture(p), base = O.initialMemory(O.splitModule(p.code).mod), runs = [];
    for (let i = 0; i < snap.memory.length;) { if (snap.memory[i] === (base[i] || 0)) { i++; continue; } let j = i; while (j < snap.memory.length && snap.memory[j] !== (base[j] || 0)) j++; runs.push([i, j - i]); i = j; }
    assert.deepStrictEqual(runs, [[256, 32]]); }
  has('Every count and every value in it is 4 bytes, except the status and the result count of a pending call, which are 1 byte each');
  has('the 32 bytes of its buffer that differ from its initial memory');
  { const w = O.world(), p = w.alpha.spawn(P.wc()); w.runTo(p, 4700); const f = p.machine.frames;
    assert.strictEqual(f.length, 2); assert.strictEqual(f[1].pc, 4); assert.strictEqual(f[1].f.index, 4); assert.strictEqual(f[0].pc, 58);
    assert.strictEqual(f[0].f.code[57].op, 'call'); assert.strictEqual(f[0].f.code[57].imm, 4);
    const r = w.migrate(p, 'beta'); assert.ok(r.ok); w.finish(r.proc); assert.strictEqual(w.alpha.text(), OUT); }

  // §18.5: rebinding, with and without a replica of the log on beta
  { const a = move(), b = move({}, { replicas: ['/home/ada/log.txt'] }), c = move({ console: 'local' }, { replicas: ['/home/ada/log.txt'] });
    assert.deepStrictEqual([a.after, a.tAfter, a.r.rebound[3].how], [23, 23899, 'proxy']);
    assert.deepStrictEqual([b.after, b.tAfter, b.r.rebound[3].how, b.r.rebound[1].how], [15, 15435, 'local', 'proxy']);
    // the console proxy's messages are Chapter 16's CWRITE: a 16-byte call and a 13-byte reply
    { const cw = b.w.link.log.filter((e) => e.kind === 'msg' && e.type === 'CONSOLE'); assert.ok(cw.length > 0);
      const w16 = N.world(), p16 = w16.alpha.spawn(P16.wc()); w16.run(p16, { migrate: { at: 1000, to: 'beta', policy: 'transfer', memory: 'changed' } });
      const log16 = w16.net.log, i16 = log16.findIndex((e) => e.kind === 'migrate'), after16 = log16.slice(i16 + 1).filter((e) => e.kind === 'msg');
      assert.ok(after16.every((e) => e.proc === 'CWRITE')); assert.deepStrictEqual([...new Set(after16.map((e) => e.bytes))].sort(), [13, 16]);
      assert.strictEqual(after16.filter((e) => e.type === 'call').length, 15); assert.strictEqual(w16.net.clock - log16[i16].t1, b.tAfter); }
    has('both take 15,435 µs, because OS-9b\'s console proxy sends the same 16-byte call and 13-byte reply as Chapter 16\'s `CWRITE`');
    // OS-9b's world: the log is on alpha, and beta has it only as a replica
    { const w0 = O.world(), w1 = O.world({ replicas: ['/home/ada/log.txt'] }); assert.ok(w0.alpha.files.has('/home/ada/log.txt') && !w0.beta.files.has('/home/ada/log.txt') && w1.beta.files.has('/home/ada/log.txt')); }
    has('`/home/ada/log.txt`, the file `wc` counts, is stored on `alpha`, where `wc` starts, rather than on `beta` as in Chapter 16');
    assert.deepStrictEqual([c.after, c.tAfter, c.w.alpha.text(), c.w.beta.text()], [0, 0, '.', '.......\n12 244\n']);
    const reads = a.w.link.log.filter((e) => e.kind === 'sys' && e.name === 'read' && e.remote).length; assert.strictEqual(reads, 7);
    has('| no | proxy to `alpha` | proxy to `alpha` | 23 | 23,899 µs | `alpha` |'); has('| yes, same hash | local file on `beta`, at byte 64 | proxy to `alpha` | 15 | 15,435 µs | `alpha` |');
    // a replica with different contents is not used
    const w = O.world({ replicas: ['/home/ada/log.txt'] }); w.beta.files.get('/home/ada/log.txt')[0] ^= 1;
    const p = w.alpha.spawn(P.wc()); w.runTo(p, 1000); assert.strictEqual(w.migrate(p, 'beta').rebound[3].how, 'proxy'); }

  // §18.6: forged states, with and without validation
  const forge = (f, at = 1000, extra = {}) => move({ forge: f, ...extra }, {}, at);
  const F = {
    pc: [(s) => { s.frames[0].pc = 9999; }, 'pc is outside the function, which has 61 instructions'],
    stack: [(s) => { s.stack.pop(); }, '0 values on its stack, validation says 1'],
    label: [(s) => { s.frames[0].labels[2].pc += 1; }, 'open block 2 is at pc 21, but the block that encloses pc 23 starts at 20'],
    locals: [(s) => { s.frames[0].locals.push(0); }, '6 locals, the function has 5'],
    func: [(s) => { s.frames[0].func = 0; }, 'frame names function 00000000, which the code does not contain'],
    memory: [(s) => { s.memory = s.memory.slice(0, 1024); }, 'memory of 1024 bytes: the module declares 1 page'],
  };
  for (const [k, [f, msg]] of Object.entries(F)) { const { r } = forge(f); assert.ok(!r.ok, k); assert.ok(r.error.endsWith(msg), `${k}: ${r.error}`); has('`' + msg + '`'); }
  { const { r } = forge((s) => { s.frames[0].pc -= 1; }, 4700); assert.ok(r.error.endsWith('a caller must stop just after a call')); }
  { const w = O.world(), p = w.alpha.spawn(P.wc()); w.runTo(p, 1000); const r = w.migrate(p, 'beta', { tamperCode: (sent) => { const d = sent.find((x) => x.bytes.length === 69); d.bytes = d.bytes.slice(); d.bytes[10] ^= 1; } }); assert.strictEqual(r.error, 'code 7a7fb4a6 hashes to f43f4774'); }
  { const w = O.world(), p = w.alpha.spawn(P.wc()); w.runTo(p, 1000); const r = w.migrate(p, 'beta', { tamper: (b) => b.slice(0, b.length - 3) }); assert.ok(r.error.endsWith('the state ends early, at byte 191')); }
  // without validation: the kernel throws, or the guest runs on a state that is wrong
  assert.throws(() => forge(F.pc[0], 1000, { validate: false }), TypeError);
  assert.strictEqual(forge(F.stack[0], 1000, { validate: false }).w.alpha.text(), OUT);
  assert.strictEqual(forge(F.label[0], 1000, { validate: false }).w.alpha.text(), '.......\n12 244\n');
  // an honest-looking lie passes
  { const { r, w } = forge((s) => { s.frames[0].locals[3] = 100; }); assert.ok(r.ok); assert.strictEqual(w.alpha.text(), '........\n110 244\n'); has('`110 244`'); }
  // every honest state is accepted, and the process finishes as one that never moved
  for (let at = 0; at <= 4760; at += 17) { const { r, w } = move({ ask: at % 2 === 0, memory: at % 3 ? 'changed' : 'all' }, at % 5 ? {} : { replicas: ['/home/ada/log.txt'] }, at); assert.ok(r.ok, `step ${at}: ${r.error}`); assert.strictEqual(w.alpha.text() + w.beta.text(), OUT); }

  // §18.8: tally across engines
  const run = (engine) => { const w = O.world(), p = w.alpha.spawn(P.tally(), { engine }); let n = 0; while (w.tick(p)) n++; return [w.alpha.text(), n + 1]; };
  assert.deepStrictEqual(run('native'), [OUT, 10]); assert.deepStrictEqual(run('machine'), [OUT, 10]);
  const H = require('../figs/18-migration/engines.js').hops();
  assert.strictEqual(H.out, OUT); assert.strictEqual(H.ticks.length, 10);
  assert.deepStrictEqual(H.moves.map(({ r }) => [r.bytes, r.time, r.parts.code, r.parts.state]), [[841, 2841, 489, 87], [256, 2256, 0, 87]]);
  assert.strictEqual(H.ticks.filter((t) => t.engine === 'machine').reduce((a, t) => a + t.steps, 0), 1803);
  assert.ok(H.ticks.every((t, i) => (t.engine === 'machine') === (i >= 3 && i < 6)));
  has('| 1 | browser\'s engine on `alpha` → teaching machine on `beta` | skeleton and both functions, 49 bytes of changed memory, four globals, no frames | 841 | 2,841 µs |');
  has('| 2 | teaching machine on `beta` → browser\'s engine on `alpha` | no code (`alpha` has it), the same 87 bytes of state | 256 | 2,256 µs |'); has('1,803 steps');
  // the host engine cannot capture wc in the middle of _start
  assert.throws(() => O.world().alpha.spawn(P.wc(), { engine: 'native' }));
  // a global the host cannot see makes a native process immovable
  assert.throws(() => O.globalExports(decode(wat('(module (global $g (mut i32) (i32.const 0)) (func (export "tick") (result i32) i32.const 0))'))), /not exported/);
  console.log('checks/18-migration.js: ok');
});
