// checks/10-capabilities.js — the claims of Chapter 10, asserted against OS-5 (lib/os5.js) and lib/programs-10.js.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { Keys, R, names } = require('book:lib/os5');
const P = require('book:lib/programs-10');
const md = fs.readFileSync(path.join(__dirname, '../chapters/10-capabilities.md'), 'utf8');

// §10.7: the compiler listing is the program OS-5 runs
const wats = [...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]);
assert.strictEqual(wats[0], P.compilerCap, 'the compiler listing differs from lib/programs-10.js');
// Figure 10.1 and §10.2: the bill's access list
assert.deepStrictEqual(P.ACLS['/sysx/bill'], { compiler: 'rw', user: 'r' });

// §10.2: the table of deputy runs
const RECORDS = 'ada 3\nbob 5\n';
const rows = [
  ['acl', '/home/user/prog.o', [8, 14], RECORDS + 'user 1\n', 11, 179],
  ['acl', '/sysx/bill', [8, 14], 'PROGRAM HELLO\nuser 1\n', 11, 158],
  ['cap', 2, [8, 14], RECORDS + 'user 1\n', 8, 75],
  ['cap', 3, [8, -13], RECORDS, 7, 54],
  ['cap', 7, [-9, 0], RECORDS, 4, 12],
];
for (const [world, out, res, bill, crossings, bytes] of rows) {
  const k = P.bootDeputy(world, out), r = k.run();
  assert.strictEqual(r.status, 'done');
  assert.deepStrictEqual([P.results(k, 'user', 2), k.text('/sysx/bill'), r.counters.crossings, r.counters.bytes], [res, bill, crossings, bytes], `${world} ${out}`);
}
// the user cannot write the bill itself
const kd = P.bootDirect(); kd.run(); assert.deepStrictEqual(P.results(kd, 'user', 1), [-13]);
// Figure 10.2: the checks that matter
const ka = P.bootDeputy('acl', '/sysx/bill'); ka.run();
assert.ok(ka.audit.some((a) => a.proc === 'compiler' && a.op === 'open' && a.what === '/sysx/bill' && a.need === 'w' && a.have === 'compiler:rw user:r' && a.result === 0));
assert.ok(ka.audit.every((a) => a.result === 0), 'every check passes in the attack');
const kc = P.bootDeputy('cap', 3); kc.run();
assert.ok(kc.audit.some((a) => a.proc === 'compiler' && a.op === 'write' && a.what === 'key 3: /sysx/bill' && a.have === 'read+xfer' && a.result === -13));
// §10.2: the compiler holds keys 0 and 1, so the user's keys 1 and 3 arrive as its keys 2 and 3; passing copies
assert.deepStrictEqual(kc.procs.find((p) => p.name === 'compiler').handles.map((e) => `${e.obj.name} ${names(e.rights)}`),
  ['compile serve', '/sysx/bill write', '/home/user/prog.f read+xfer', '/sysx/bill read+xfer']);
assert.strictEqual(kc.procs.find((p) => p.name === 'user').handles.length, 4, 'the sender keeps its keys');
// §10.7's Try it: the honest request makes 7 checks with keys and 8 with access lists, counting the final serve
for (const [world, out, n] of [['cap', 2, 7], ['acl', '/home/user/prog.o', 8]]) {
  const k = P.bootDeputy(world, out), seen = []; k.onAudit = (a) => { if (a.op !== 'serve' || seen.length) seen.push(a); }; k.run();
  assert.strictEqual(seen.length, n, `${world}: ${seen.length} checks`);
}
const kf = P.bootDeputy('cap', 7); kf.run();
assert.ok(kf.audit.some((a) => a.op === 'pass' && a.what === 'key 7: none' && a.result === -9));
assert.strictEqual(kf.procs.find((p) => p.name === 'compiler').stats.received, 0, 'the forged request reached the compiler');

// §10.3 and Figure 10.3: attenuation
const kt = P.bootAttenuate(); kt.run();
assert.deepStrictEqual(P.results(kt, 'p', 5), [1, 2, 1, -13, -13]);
assert.deepStrictEqual(kt.procs[0].handles.map((e) => names(e.rights)), ['read+write+dup', 'read+dup', 'read+dup']);
// dup gives exactly the intersection, for every rights mask with dup and every request
{
  const k = new Keys(), f = k.file('/f', ''), p = k.spawn('p', P.attenuate, { keys: [] });
  const dupFn = p.m.host[p.mod.imports.findIndex((im) => im.name === 'dup')];
  for (let orig = 0; orig < 64; orig++) for (let req = 0; req < 64; req++) {
    p.handles = [k.key(f, orig)];
    const h = dupFn.call(p.m, 0, req, p.m);
    if (orig & R.DUP) assert.strictEqual(p.handles[h].rights, orig & req);
    else assert.strictEqual(h, -13);
  }
}

// §10.4: revocation; the table and Figure 10.4
const rev = (gate, who, n) => { const k = P.bootRevoke(gate, who); k.run(); return P.results(k, 'bob', n); };
assert.deepStrictEqual(rev('caretaker', 'bob', 2), [4, -9]);
assert.deepStrictEqual(rev('membrane', 'bob', 2), [4, -9]);
assert.deepStrictEqual(rev('caretaker', 'carol', 3), [4, 4, -9]);
assert.deepStrictEqual(rev('membrane', 'carol', 3), [4, -9, -9]);
{ // the key Bob got from Carol carries the membrane, and not the caretaker
  const viaOf = (gate) => { const k = P.bootRevoke(gate, 'carol'); k.run(); const b = k.procs.find((p) => p.name === 'bob'); return b.handles.find((e) => e && e.obj.name === '/home/carol/secret').via.map((g) => g.label); };
  assert.deepStrictEqual([viaOf('caretaker'), viaOf('membrane')], [[], ['M']]);
}
// EROS-style revocation: bumping an object's version kills every key to it
{ const k = new Keys(), f = k.file('/f', 'x'), e1 = k.key(f, R.READ), e2 = k.key(f, R.READ); assert.ok(k.live(e1) && k.live(e2)); k.revokeAll(f); assert.ok(!k.live(e1) && !k.live(e2)); assert.ok(k.live(k.key(f, R.READ))); }
// the PatchOS lines quoted in §10.3 and §10.4 are in its broker
const kernel = fs.readFileSync(path.join(__dirname, "../../pulse/os/kernel.ts"), "utf8");
for (const s of ["'Cannot amplify grant'", 'methods.every((m) => parent.methods.includes(m))', '(!g.parent || this.valid(g.parent))', 'if (g.to === name && g.live) this.revoke(g)']) assert.ok(kernel.includes(s), s);
console.log('checks/10-capabilities.js: ok');
