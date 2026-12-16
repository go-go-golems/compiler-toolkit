// checks/03-loading.js — the claims of Chapter 3, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat');
const { OS1, TREE, ERR, load, posixLookup, handleLookup, reachable } = require('book:lib/os1');
const P3 = require('book:lib/programs-03');
const md = fs.readFileSync(path.join(__dirname, '../chapters/03-loading.md'), 'utf8');
const has = (s, what) => assert.ok(md.includes(s), `the chapter should say ${what || JSON.stringify(s)}`);

require('wabt')().then((wabt) => {
  /* ---------- the programs: our assembler agrees with wabt ---------- */
  const srcs = { cat: P3.cat(), catfs: P3.cat({ api: 'fs' }), socket: P3.socket, wrongtype: P3.wrongtype, nomemory: P3.nomemory, huge: P3.huge, spill: P3.spill, startup: P3.startup, guess: P3.guess };
  P3.session().forEach((e, i) => { srcs['session' + i] = e.src; });
  for (const [k, src] of Object.entries(srcs)) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(src)), ref, `${k}: lib/wat.js and wabt disagree`);
  }
  // §3.5: the cat listing is the program OS-1 runs; §3.6: the handle version's open sequence is in its source
  const listing = md.match(/```wat\n(\(module[\s\S]*?)\n```/)[1];
  assert.strictEqual(listing, P3.cat().replace(/\\\\n/g, '\\n'), 'the §3.5 listing differs from lib/programs-03.js');
  const frag = md.match(/```wat\n(    i32\.const 0\n[\s\S]*?call \$open_at)\n```/)[1];
  assert.ok(P3.cat({ api: 'fs' }).includes(frag), 'the §3.6 fragment is not in the handle cat');
  assert.strictEqual(P3.cat().split('\n').length - P3.cat({ api: 'fs' }).split('\n').length, -1, 'the handle cat has one more instruction');

  /* ---------- §3.5: the tree ---------- */
  assert.deepStrictEqual(Object.fromEntries(Object.entries(TREE).map(([k, v]) => [k, v.length])), { '/etc/motd': 57, '/home/ada/notes.txt': 171, '/home/ada/todo.txt': 62, '/home/bob/diary.txt': 44 });
  assert.strictEqual('/home/ada/notes.txt'.length, 19); assert.strictEqual('/home/bob/diary.txt'.length, 19);
  assert.strictEqual('cat: cannot open\n'.length, 17);

  /* ---------- §3.2 and Figure 3.1: each phase refuses its program, with the message in the table ---------- */
  const expect = { truncated: ['decode', 'unexpected end (byte 0x22)'], underflow: ['validate', 'type mismatch: i32.add needs more values than the stack holds: it holds 1'],
    socket: ['link', 'unknown import posix.socket'], wrongtype: ['link', 'posix.read is (i32 i32 i32) → i32, but the program imports it as (i32) → i32'],
    nomemory: ['link', 'the program exports no memory named "memory"'], huge: ['allocate', 'the program asks for 300 pages of memory; OS-1 gives a process at most 16'],
    spill: ['allocate', 'a data segment at 65530 does not fit in 65536 bytes'], startup: ['start', 'unreachable executed'] };
  assert.strictEqual(P3.refused.length, 8, 'Figure 3.1: eight refused programs');
  const os = new OS1();
  for (const e of P3.refused) {
    const r = os.spawn(P3.bytes(wat, e), { personality: 'posix' }), [phase, msg] = expect[e.name];
    assert.strictEqual(r.status, 'refused', e.name); assert.strictEqual(r.phase, phase, `${e.name} phase`);
    assert.ok(r.error.startsWith(msg), `${e.name}: "${r.error}"`);
    has('`' + msg + '`', `${e.name}'s message`);
    assert.deepStrictEqual(r.counters, { steps: 0, crossings: 0, copied: 0 }, `${e.name} ran nothing`);
  }
  assert.strictEqual(load(wat(P3.cat()), 'posix').ok, true);
  assert.strictEqual(300 * 65536, 19660800); has('19,660,800 bytes');
  // the browser's engine on the same programs
  const js = { posix: { open: () => 0, read: () => 0, write: () => 0, close: () => 0 } };
  const native = (b, imports = js) => { try { new WebAssembly.Instance(new WebAssembly.Module(b), imports); return 'accepted'; } catch (e) { return `${e.constructor.name}: ${e.message}`; } };
  const B = Object.fromEntries(P3.refused.map((e) => [e.name, P3.bytes(wat, e)]));
  assert.match(native(B.truncated), /^CompileError: .*section \(code 2, "Import"\) extends past end of the module/);
  assert.match(native(B.underflow), /^CompileError: .*not enough arguments on the stack for i32.add/);
  assert.match(native(B.socket), /^LinkError: .*function import requires a callable/);
  assert.strictEqual(native(B.wrongtype), 'accepted'); assert.strictEqual(native(B.nomemory, { posix: { write: () => 0 } }), 'accepted');
  assert.strictEqual(B.truncated.length, 34); assert.strictEqual((34).toString(16), '22');
  const three = new WebAssembly.Instance(new WebAssembly.Module(wat('(module (func (export "read") (param i32 i32 i32) (result i32) i32.const 0))')), {});
  assert.match(native(B.wrongtype, { posix: { read: three.exports.read } }), /^LinkError: .*imported function does not match the expected type/);
  assert.strictEqual(native(B.huge), 'accepted');
  assert.match(native(B.spill), /^RuntimeError: .*data segment 0 is out of bounds/);
  assert.match(native(B.startup), /^RuntimeError: unreachable/);
  // §3.3: the import list as the engine reports it, with no types
  assert.deepStrictEqual(WebAssembly.Module.imports(new WebAssembly.Module(wat(P3.cat()))), ['open', 'read', 'write', 'close'].map((name) => ({ module: 'posix', name, kind: 'function' })));

  // §3.3: lifted to Mid, cat's _start has five calls, all of imports (open, read, close once, write twice)
  const ctk = require('book:lib/ctk'), { decode } = require('book:lib/machine');
  const start = decode(wat(P3.cat())).exports.find((e) => e.name === '_start').index;
  const calls = [...String(ctk.lift(wat(P3.cat())).ir.fn('f' + start)).matchAll(/call f(\d+)\(/g)].map((m) => +m[1]);
  assert.deepStrictEqual(calls.slice().sort(), [0, 1, 2, 2, 3], `Mid calls: ${calls}`);   // imports 0-3: open, read, write, close

  /* ---------- §3.4: the Careful callout ---------- */
  const u = Uint8Array.from({ length: 16 }, (_, i) => i);
  assert.deepStrictEqual([...u.subarray(-4)], [12, 13, 14, 15]); assert.strictEqual(u.subarray(10, 40).length, 6); assert.strictEqual(u.slice(10, 40).length, 6);
  assert.strictEqual(0xFFFFFFF0 | 0, -16); assert.strictEqual(-16 >>> 0, 0xFFFFFFF0);

  /* ---------- §3.4, §3.5, Figures 3.2 and 3.3: the run of cat ---------- */
  const cat = new OS1().spawn(wat(P3.cat()), { personality: 'posix' });
  assert.deepStrictEqual([cat.status, cat.output, cat.counters], ['done', TREE['/home/ada/notes.txt'], { steps: 63, crossings: 10, copied: 361 }]);
  assert.deepStrictEqual(cat.calls.map((c) => `${c.name}(${c.args.join(', ')}) → ${c.result}`), ['open(0, 19) → 3', 'read(3, 1024, 64) → 64', 'write(1, 1024, 64) → 64', 'read(3, 1024, 64) → 64', 'write(1, 1024, 64) → 64', 'read(3, 1024, 64) → 43', 'write(1, 1024, 43) → 43', 'read(3, 1024, 64) → 0', 'close(3) → 0']);
  assert.strictEqual(cat.calls[0].in.bytes.length, 19); assert.strictEqual(cat.calls[1].out.at, 1024); assert.strictEqual(cat.calls[1].out.bytes.length, 64);

  /* ---------- §3.6: handles ---------- */
  const catfs = new OS1().spawn(wat(P3.cat({ api: 'fs' })), { personality: 'handles' });
  assert.deepStrictEqual([catfs.output, catfs.counters], [TREE['/home/ada/notes.txt'], { steps: 64, crossings: 10, copied: 351 }]);
  assert.strictEqual(catfs.calls[0].result, 2, 'open_at returns handle 2');
  assert.strictEqual(handleLookup('/home/ada', '../bob/diary.txt', TREE), ERR.EINVAL);
  assert.strictEqual(handleLookup('/home/ada', '/home/bob/diary.txt', TREE), ERR.EINVAL);
  assert.strictEqual(handleLookup('/home/ada', '../bob/nothing.txt', TREE), ERR.EINVAL);
  assert.strictEqual(posixLookup('/home/ada', '/home/bob/nothing.txt', TREE), ERR.ENOENT);
  assert.strictEqual(posixLookup('/home/ada', '/home/bob/diary.txt', TREE), '/home/bob/diary.txt');
  // the exhaustive claim: 22,220 paths; POSIX reaches all four files, handles on /home/ada exactly Ada's two
  const rp = reachable('posix'), rh = reachable('handles');
  assert.strictEqual(rp.tried, 22220); assert.strictEqual(rh.tried, 22220); has('22,220 paths');
  assert.deepStrictEqual([...rp.files.keys()].sort(), Object.keys(TREE).sort());
  assert.deepStrictEqual([...rh.files.keys()].sort(), ['/home/ada/notes.txt', '/home/ada/todo.txt']);
  for (const home of ['/home/ada', '/home/bob', '/home', '/']) for (const f of reachable('handles', { home }).files.keys()) assert.ok(f.startsWith(home === '/' ? '/' : home + '/'), `${f} is outside ${home}`);

  /* ---------- §3.7 and Figure 3.5: the cost formulas, for every buffer size from 1 to 256 ---------- */
  const L = 171, p = 19, osB = new OS1();
  for (let b = 1; b <= 256; b++) {
    const k = Math.ceil(L / b), r = osB.spawn(wat(P3.cat({ size: b })), { personality: 'posix' }).counters;
    assert.deepStrictEqual(r, { steps: 14 * k + 21, crossings: 2 * k + 4, copied: p + 2 * L }, `B = ${b}`);
    const f = osB.spawn(wat(P3.cat({ api: 'fs', size: b })), { personality: 'handles' }).counters;
    assert.deepStrictEqual(f, { steps: 14 * k + 22, crossings: 2 * k + 4, copied: 9 + 2 * L }, `fs, B = ${b}`);
  }
  const cr = (b) => 2 * Math.ceil(L / b) + 4;
  assert.strictEqual(cr(1), 346); assert.strictEqual(((p + 2 * L) / cr(1)).toFixed(2), '1.04'); assert.strictEqual(((p + 2 * L) / cr(171)).toFixed(1), '60.2');
  assert.strictEqual(cr(1) - cr(8), 298); assert.strictEqual(cr(64) - cr(256), 4);

  /* ---------- §3.8: the run of OS-1, on both engines ---------- */
  const table = [
    ['cat', 'done', TREE['/home/ada/notes.txt'], 63, 10, 361], ['snoop', 'done', TREE['/home/bob/diary.txt'], 35, 6, 107],
    ['cat', 'done', TREE['/home/ada/notes.txt'], 64, 10, 351], ['snoop', 'done', 'snoop: cannot open\n', 14, 3, 35],
    ['cat', 'done', TREE['/home/bob/diary.txt'], 36, 6, 97], ['guess', 'done', '', 6, 2, 0], ['badptr', 'done', '', 21, 4, 19],
    ...P3.refused.map((e) => [e.name, 'refused', '', 0, 0, 0]), ['wrongapi', 'refused', '', 0, 0, 0]];
  const list = P3.session().map((e) => ({ ...e, bytes: P3.bytes(wat, e) }));
  assert.strictEqual(list.length, 16); has('sixteen programs');
  const runM = new OS1().run(list), runN = new OS1().run(list.map((e) => ({ ...e, engine: 'native' })));
  runM.forEach((r, i) => {
    const [name, status, output, steps, crossings, copied] = table[i];
    assert.strictEqual(r.pid, i + 1);
    assert.deepStrictEqual([r.name, r.status, r.output, r.counters.steps, r.counters.crossings, r.counters.copied], [name, status, output, steps, crossings, copied], `pid ${i + 1}`);
    const n = runN[i];
    assert.deepStrictEqual([n.status, n.output, n.counters.crossings, n.counters.copied, n.phase], [r.status, r.output, r.counters.crossings, r.counters.copied, r.phase], `pid ${i + 1} native`);
    assert.deepStrictEqual(n.calls.map((c) => [c.name, c.args, c.result]), r.calls.map((c) => [c.name, c.args, c.result]), `pid ${i + 1} system calls`);
  });
  const res = (i) => runM[i].calls.map((c) => `${c.name}=${c.result}`).join(' ');
  assert.strictEqual(res(3), 'open_at=-22 write=19'); assert.strictEqual(res(4), 'open_at=2 read=44 write=44 read=0 close=0');
  assert.strictEqual(res(5), 'read=-9'); assert.strictEqual(res(6), 'open=3 read=-14 close=0');
  assert.strictEqual(runM[15].error, 'unknown import posix.open');
  assert.ok(65500 + 64 > 65536 && 65500 + 64 === 65564);
  assert.strictEqual(runM[4].table[0], 'dir /home/bob (preopen)');

  /* ---------- the Try it settings ---------- */
  const stepper = require('book:03-loading/stepper'), base = { personality: 'posix', program: 'cat', size: 64, step: 0, rate: 2 };
  let st = stepper.setup({ params: base });
  assert.strictEqual(st.frames[1].name, 'open'); assert.strictEqual(st.frames[1].in.bytes.length, 19); assert.strictEqual(st.frames[1].table[3], 'file /home/ada/notes.txt @0');
  st = stepper.setup({ params: { ...base, size: 16 } }); assert.deepStrictEqual([st.r.counters.crossings, st.r.counters.copied], [26, 361]);
  st = stepper.setup({ params: { ...base, size: 1 } }); assert.deepStrictEqual([st.frames.length, st.frames[345].name, st.frames[345].crossings, st.frames[345].copied], [346, 'close', 346, 361]);
  st = stepper.setup({ params: { ...base, size: 171 } }); assert.strictEqual(st.frames.length, 6);
  st = stepper.setup({ params: { ...base, program: 'badptr' } }); assert.deepStrictEqual([st.frames[2].name, st.frames[2].args[1], st.frames[2].result], ['read', 65500, -14]);
  st = stepper.setup({ params: { ...base, program: 'wrongapi' } }); assert.deepStrictEqual([st.r.status, st.r.phase, st.frames.length], ['refused', 'link', 0]);
  st = stepper.setup({ params: { ...base, personality: 'handles', program: 'guess' } }); assert.deepStrictEqual([st.frames[1].name, st.frames[1].result], ['read', -9]);
  const explorer = require('book:03-loading/authority'), e0 = { personality: 'handles', home: 'ada', target: 'diary', form: 'relative' };
  let ex = explorer.setup({ params: e0 }); assert.deepStrictEqual([ex.path, ex.r], ['../bob/diary.txt', -22]);
  ex = explorer.setup({ params: { ...e0, form: 'absolute' } }); assert.deepStrictEqual([ex.path, ex.r], ['/home/bob/diary.txt', -22]);
  ex = explorer.setup({ params: { ...e0, home: 'home' } }); assert.deepStrictEqual([ex.path, ex.r], ['bob/diary.txt', '/home/bob/diary.txt']);
  ex = explorer.setup({ params: { ...e0, personality: 'posix' } }); assert.strictEqual(ex.r, '/home/bob/diary.txt');

  /* ---------- §3.10: the canonical ABI's flattening of the sketch's two methods ---------- */
  // flatten: a handle or u32 is one i32, a string or a list is (pointer, length), result<own, enum> is a tag and a payload;
  // MAX_FLAT_RESULTS = 1, so a lowered import with more results takes a pointer to a return area instead
  const flat = { handle: 1, u32: 1, string: 2, list: 2, 'result<file, open-error>': 2 };
  const lower = (params, result) => { const ps = params.reduce((n, t) => n + flat[t], 0), rs = result ? flat[result] : 0; return rs > 1 ? { params: ps + 1, results: 0 } : { params: ps, results: rs }; };
  assert.deepStrictEqual(lower(['handle', 'string'], 'result<file, open-error>'), { params: 4, results: 0 });
  assert.deepStrictEqual(lower(['handle', 'u32'], 'list'), { params: 3, results: 0 });

  /* ---------- §3.11: the PatchOS code quoted is in the checkout ---------- */
  const k = path.join(__dirname, '../../pulse/os/kernel.ts');
  {
    const src = fs.readFileSync(k, 'utf8'), test = fs.readFileSync(path.join(path.dirname(k), 'check.ts'), 'utf8');
    for (const s of ["'Cannot amplify grant'", 'methods.every((m) => parent.methods.includes(m))', 'job.input = structuredClone(input)', "return job.end('Authority denied')", '!g.methods.includes(method)',
      "'Duplicate service'", 'if (g.to === name && g.live) this.revoke(g)', 'this.endpoints.delete(name)', "if (!this.valid(g)) {\n          end('Revoked')", "if (!this.valid(j.grant)) j.end('Revoked')",
      '(!g.parent || this.valid(g.parent))']) assert.ok(src.includes(s), `kernel.ts: ${s}`);
    assert.ok(fs.readFileSync(path.join(path.dirname(k), 'synth.ts'), 'utf8').includes("['Play', 'Stop', 'SetTone']"), 'synth.ts: Play and Stop');
    assert.ok(test.includes("k.send({ ...g }, 'Ping', null)), 'Forged grant'"), 'check.ts: the forged grant test');
  }
  console.log('checks/03-loading.js: ok');
});
