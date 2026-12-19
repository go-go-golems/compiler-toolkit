// checks/09-files.js — the claims of Chapter 9, asserted against lib/fs9.js and the programs of lib/programs-09.js.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { Postbox } = require('book:lib/os4');
const { Files, journal, walks, Namespace, MemFS, E } = require('book:lib/fs9');
const P = require('book:lib/programs-09');
const md = fs.readFileSync(path.join(__dirname, '../chapters/09-files.md'), 'utf8');

// §9.8: the cat9 listing is the program the table runs
const wats = [...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]);
assert.strictEqual(wats[0], P.cat9('/usr/notes.txt'), 'the cat9 listing differs from lib/programs-09.js');

// Figure 9.1: /home/ada/notes.txt in three lookups through inodes 2, 6, 7 to inode 8, a 28-byte file; /usr/notes.txt
// in Ada's name space in two, through /usr (inode 17), which the mount table replaces with inode 7
const N = P.names();
const r = N.base.walk('/home/ada/notes.txt');
assert.deepStrictEqual(r.steps.map((s) => [s.ino, s.result]), [[2, 6], [6, 7], [7, 8]]);
assert.deepStrictEqual(N.root.stat(8), { kind: 'file', size: 28, nlink: 1 });
const ra = N.ada.walk('/usr/notes.txt');
assert.deepStrictEqual(ra.steps.map((s) => [s.ino, s.result]), [[2, 17], [7, 8]]);

// §9.3: the crash states
const J0 = journal('none'), J1 = journal('journal'), J2 = journal('unordered');
assert.deepStrictEqual([J0.writes, J0.states.length, J0.ok], [3, 8, 3]);
assert.deepStrictEqual([J1.writes, J1.states.length, J1.ok], [8, 24, 24]);
assert.deepStrictEqual(J0.states.filter((s) => s.result === 'ok').map((s) => s.written.join('')), ['', 'D', 'IBD']);
assert.strictEqual(J1.states.filter((s) => !s.committed).length, 16);
assert.ok(J2.states.some((s) => s.committed && s.result === 'garbage'), 'without the barrier, a committed transaction can hold garbage');

// §9.4: unions; Figure 9.3
const steps = (ns, p) => N[ns].walk(p).steps.length;
assert.deepStrictEqual([steps('ada', '/bin/cat'), steps('ada', '/bin/ls')], [2, 3]);
assert.strictEqual(N.ada.walk('/bin').union.length, 2);
assert.strictEqual(new TextDecoder().decode(N.root.read(N.ada.walk('/bin/cat').at.ino, 0, 64)), "Ada's cat\n");
const gt = N.guest.tree('/', 2);
assert.deepStrictEqual([gt.filter((t) => t.kind === 'dir').length, gt.filter((t) => t.kind === 'file').length], [3, 2]);
assert.ok(!gt.some((t) => t.path.startsWith('/home')));
// by default a union accepts no new files; a member marked for creation does
const u = P.names(); assert.strictEqual(u.ada.create('/bin/new'), E.EACCES);
u.ada.bind('/home/ada/bin', '/bin', 'before', { create: true }); assert.ok(u.ada.create('/bin/new').fs === u.root);
// §9.5: 9P walks
const w = (ns, p) => { const x = N[ns].walk(p); return [x.steps.length, walks(x.steps).length]; };
assert.deepStrictEqual(w('ada', '/usr/lib/motd'), [3, 2]);
assert.deepStrictEqual(w('base', '/home/ada/lib/motd'), [4, 1]);
assert.deepStrictEqual(w('ada', '/dev/cons'), [3, 2]);

// §9.6: the table of cat9 runs
const table = [
  ['ada', '/usr/notes.txt', 3, 'Ada: bind is a system call.\n', 5, 6, 79],
  ['bob', '/usr/notes.txt', 3, 'Bob: unions search in order.\n', 5, 6, 81],
  ['ada', '/bin/cat', 3, "Ada's cat\n", 5, 6, 37],
  ['bob', '/bin/cat', 3, 'the system cat\n', 5, 6, 47],
  ['guest', '/usr/motd', 3, 'hello from ada\n', 5, 6, 48],
  ['guest', '/home/bob/diary.txt', -2, '', 1, 2, 19],
  ['guest', '/usr/../home/bob/diary.txt', -2, '', 1, 2, 26],
];
for (const [ns, p, fd, out, lookups, crossings, bytes] of table) {
  const NN = P.names(), k = new Postbox(), F = Files.attach(k);
  k.spawn('cat', P.cat9(p), { ns: NN[ns] }); const rr = k.run();
  const got = [new DataView(rr.procs[0].m.memory.buffer).getInt32(512, true), String.fromCharCode(...NN.out), F.counters.lookups, rr.counters.crossings, rr.counters.bytes];
  assert.deepStrictEqual(got, [fd, out, lookups, crossings, bytes], `${ns} ${p}`);
  assert.strictEqual(bytes, p.length + (fd >= 0 ? 9 + 2 * out.length : 0));
}
assert.strictEqual(P.bootCat('base', '/home/bob/diary.txt').cons, 'Dear diary\n');

// §9.7: readiness costs 1 + T + k crossings and completion 2 + T, for T distinct arrival ticks; both read every byte
for (const pattern of ['spread', 'burst', 'pairs']) for (let k = 1; k <= 16; k++) {
  const S = P.streams(k, pattern), T = new Set(S.map((s) => s.at)).size, total = S.reduce((n, s) => n + s.data.length, 0);
  for (const [style, want] of [['poll', 1 + T + k], ['uring', 2 + T]]) {
    const rr = P.bootIO(style, k, pattern).run(), m = rr.procs[0].m.memory;
    assert.strictEqual(rr.status, 'done'); assert.strictEqual(rr.counters.crossings, want, `${style} ${pattern} k=${k}`);
    assert.strictEqual(new DataView(m.buffer).getInt32(960, true), total);
    S.forEach((s, i) => assert.strictEqual(new TextDecoder().decode(m.slice(1024 + 64 * i, 1024 + 64 * i + s.data.length)), s.data));
  }
}
const b8 = ['poll', 'uring'].map((s) => P.bootIO(s, 8, 'spread').run().counters.bytes);
assert.deepStrictEqual(b8, [165, 325]);
assert.strictEqual(P.streams(8).reduce((n, s) => n + s.data.length, 0), 133);
assert.deepStrictEqual(b8, [133 + 4 * 8, 133 + 24 * 8]);
// Figure 9.4's data are the measured runs
const M = require('../figs/09-files/race.js').measure();
assert.deepStrictEqual(M['poll-spread'].slice(0, 3), [3, 5, 9]);
console.log('checks/09-files.js: ok');
