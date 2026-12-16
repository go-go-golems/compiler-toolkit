// checks/19-ocap.js — the claims of Chapter 19, asserted against OS-10 (lib/os10.js) and its programs.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate } = require('book:lib/machine');
const O = require('book:lib/os10'), P = require('book:lib/programs-19');
const md = fs.readFileSync(path.join(__dirname, '../chapters/19-ocap.md'), 'utf8');
const src = fs.readFileSync(path.join(__dirname, '../lib/os10.js'), 'utf8');
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const nonGc = (r) => r.net.log.filter((e) => e.msg.op !== 'finish' && e.msg.op !== 'drop');

require('wabt')().then((wabt) => {
  // every guest program assembles to the same bytes as wabt, validates on both engines
  const progs = { walk: P.walk({ depth: 3 }), walkp: P.walk({ depth: 3, pipelined: true }), dirs: P.dirs, alice: P.alice, bob: P.bob, carol: P.carol, shared: P.shared, user: P.user, echo: P.echo, mark: P.mark, order: P.order };
  for (const [k, s] of Object.entries(progs)) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', s).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(s)), ref, `${k}: lib/wat.js and wabt disagree`);
    assert.ok(validate(decode(wat(s))).ok && WebAssembly.validate(wat(s)), `${k} does not validate`);
  }
  // §19.2: the listing is the program the chapter runs; the pipelined one differs in the three lines shown
  const listings = [...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.deepStrictEqual(listings, [P.walk({ depth: 3 }), P.dirs]);
  // §19.2: the buffer layout recv writes, read from a run: dirs receives lookup at tag 0 with no capability
  { const r = O.walk({ depth: 0 }); assert.strictEqual(r.client.output, 'a'); }
  const a = P.walk({ depth: 3 }).split('\n'), b = P.walk({ depth: 3, pipelined: true }).split('\n');
  assert.deepStrictEqual(a.filter((l) => !b.includes(l)).map((l) => l.trim()), ['local.tee $h', 'call $wait', 'drop']);
  assert.deepStrictEqual(b.filter((l) => !a.includes(l)).map((l) => l.trim()), ['local.set $h']);
  // §19.3: the deliver listing is the kernel's code
  const deliver = md.match(/```js\ndeliver\(target, msg\) \{[\s\S]*?\n\}\n```/)[0].slice(6, -4);
  assert.ok(squash(src).includes(squash(deliver)), 'the deliver listing differs from lib/os10.js');
  // §19.2 and §19.3: the two traces are the network logs of the runs
  const trace = (r) => r.net.log.filter((e) => e.msg.op === 'deliver' || e.msg.op === 'resolve').map((e) => `${String(e.sent).padStart(2)}   ${e.from} → ${e.to}    ${e.text}`).join('\n');
  const blocks = [...md.matchAll(/```text\n t   link       message\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.strictEqual(blocks.length, 2);
  assert.strictEqual(blocks[0], trace(O.walk({ depth: 3 })));
  assert.strictEqual(blocks[1], trace(O.walk({ depth: 3, pipelined: true })));
  // the relations of §19.3, for n = 0…8 and three latencies
  for (const L of [1, 5, 10]) for (let n = 0; n <= 8; n++) {
    const w = O.walk({ depth: n, latency: L }), p = O.walk({ depth: n, latency: L, pipelined: true });
    assert.strictEqual(w.elapsed, 2 * L * (n + 1)); assert.strictEqual(p.elapsed, 2 * L);
    const m = (r) => r.net.log.filter((e) => e.msg.op === 'deliver' || e.msg.op === 'resolve').length;
    assert.strictEqual(m(w), 2 * (n + 1)); assert.strictEqual(m(p), 2 * (n + 1));
    assert.deepStrictEqual(w.client.machine.counters, { steps: 16 * n + 15, crossings: 2 * n + 4 });
    assert.deepStrictEqual(p.client.machine.counters, { steps: 14 * n + 15, crossings: n + 4 });
    assert.strictEqual(w.client.output, String.fromCharCode(97 + n)); assert.strictEqual(p.client.output, String.fromCharCode(97 + n));
    // distributed garbage collection leaves nothing behind once the client has exited
    for (const r of [w, p]) { const s2 = r.net.tables().K2.sessions.K1; assert.deepStrictEqual([s2.exports, s2.answers], [[], []]); }
  }
  // Try it (§19.3): depth 8, latency 10
  assert.strictEqual(O.walk({ depth: 8, latency: 10 }).elapsed, 180); assert.strictEqual(O.walk({ depth: 8, latency: 10, pipelined: true }).elapsed, 20);
  // §19.4: proxy against handoff
  const per = (r, x, y) => nonGc(r).filter((e) => (e.from === x && e.to === y) || (e.from === y && e.to === x)).length;
  const px = O.handoff({ handoff: false }), hx = O.handoff({ handoff: true });
  assert.deepStrictEqual([px.bob.output, px.bob.ended, hx.bob.output, hx.bob.ended], ['ABC', 65, 'ABC', 35]);
  assert.deepStrictEqual([per(px, 'K1', 'K2'), per(px, 'K1', 'K3'), per(px, 'K2', 'K3')], [8, 6, 0]);
  assert.deepStrictEqual([per(hx, 'K1', 'K2'), per(hx, 'K1', 'K3'), per(hx, 'K2', 'K3')], [2, 1, 8]);
  assert.strictEqual(nonGc(hx).filter((e) => (e.from === 'K1' || e.to === 'K1') && e.sent > 10).length, 0, 'K1 drops out after t = 10');
  assert.strictEqual(nonGc(px).filter((e) => e.msg.op === 'deliver' && e.msg.method === 2).length, 6, 'four messages per call through the proxy');
  assert.strictEqual(O.handoff({ handoff: false, crash: 20 }).bob.output, '!!!');
  assert.strictEqual(O.handoff({ handoff: true, crash: 20 }).bob.output, 'ABC');
  const slow = O.handoff({ handoff: true, slow: 20 });
  assert.deepStrictEqual([slow.bob.output, slow.bob.ended], ['ABC', 45]);
  assert.ok(slow.net.log.find((e) => e.msg.op === 'withdraw').at < slow.net.log.find((e) => e.msg.op === 'deposit').at, 'the withdrawal overtakes the deposit');
  // the exercise of §19.6: the deposit is lost with K1, and Bob never finishes
  const lost = O.handoff({ handoff: true, crash: 20, slow: 20 });
  assert.strictEqual(lost.bob.ended, undefined); assert.strictEqual(lost.bob.status, 'running');
  // a stolen gift identifier gets EACCES; the real receiver still gets Carol
  {
    const net = new O.Net({ handoff: true });
    const k1 = net.kernel('K1'), k2 = net.kernel('K2'), k3 = net.kernel('K3'), k4 = net.kernel('K4');
    net.link('K1', 'K2', 5); net.link('K1', 'K3', 5); net.link('K2', 'K3', 5); net.link('K4', 'K3', 2);
    k3.spawn('carol', wat(P.carol)); const bob = k2.spawn('bob', wat(P.bob));
    k1.spawn('alice', wat(P.alice), { handles: [k1.bootstrap('K2'), k1.bootstrap('K3')] });
    let stolen; net.timers.push({ at: 4, fn: () => { stolen = k4.decode({ gift: 'K1g1', at: 'K3' }, 'K3'); stolen.rc++; } });
    net.run();
    assert.deepStrictEqual([stolen.state, stolen.error, bob.output], ['broken', O.EACCES, 'ABC']);
  }
  // Try it (§19.4): at t = 7 the gift is at K3, the withdraw and a next() are on the K2–K3 link, Alice waits
  const rec = O.handoff({ handoff: true, record: true }), f7 = [...rec.net.frames].reverse().find((f) => f.t <= 7 && f.text === 'tick');
  assert.strictEqual(f7.tables.K3.gifts.length, 1); assert.strictEqual(f7.procs.alice.waiting, 'wait h2');
  assert.deepStrictEqual(rec.net.log.filter((e) => e.sent <= 7 && 7 < e.at && e.from === 'K2' && e.to === 'K3').map((e) => e.msg.op), ['withdraw', 'deliver']);
  // §19.5: the race, and its window
  const rc = O.race({ gc: 'counted' }), rn = O.race({ gc: 'naive' });
  assert.deepStrictEqual([rc.u1.output, rc.u2.output, rn.u1.output, rn.u2.output], ['x', 'x', 'x', '!']);
  assert.strictEqual(rn.net.log.find((e) => e.msg.op === 'resolve' && e.msg.answer === 4).msg.value.broken, O.EBADF);
  const at = (r, op) => r.net.log.filter((e) => e.msg.op === op);
  assert.deepStrictEqual([at(rc, 'drop')[0].sent, at(rc, 'drop')[0].at], [16, 20]);
  assert.deepStrictEqual(at(rc, 'resolve').filter((e) => e.msg.value.import === 1).map((e) => [e.sent, e.at]), [[4, 8], [17, 21]]);
  const window = (gc) => [...Array(41).keys()].filter((t) => { const r = O.race({ gc, second: t }); return r.u1.output !== 'x' || r.u2.output !== 'x'; });
  assert.deepStrictEqual(window('naive'), [9, 10, 11, 12, 13, 14, 15]); assert.deepStrictEqual(window('counted'), []);
  // §19.6: the failure table
  const sev = (pipelined, t) => { const r = O.walk({ depth: 3, pipelined, sever: t }); return [r.client.output, r.client.ended]; };
  assert.deepStrictEqual(sev(false, null), ['d', 40]); assert.deepStrictEqual(sev(false, 12), ['!', 12]);
  assert.deepStrictEqual(sev(true, 3), ['!', 3]); assert.deepStrictEqual(sev(true, 7), ['!', 7]);
  const s12 = O.walk({ depth: 3, sever: 12 });
  assert.deepStrictEqual(s12.net.events.filter((e) => e.proc === 'walk' && /^wait/.test(e.text)).map((e) => [e.t, e.text.split(' → ')[1]]), [[10, '0'], [12, '-32'], [12, '-32'], [12, '-32']]);
  assert.strictEqual(s12.net.log.filter((e) => e.sent >= 12).length, 0, 'contagion sends nothing');
  const s7 = O.walk({ depth: 3, pipelined: true, sever: 7 });
  assert.strictEqual(s7.net.log.filter((e) => e.msg.op === 'resolve' && e.lost).length, 4);
  // Try it (§19.6): with the link failing at 12 the pipelined client has finished; at 3, it loses four messages, the waiting one one
  assert.deepStrictEqual(sev(true, 12), ['d', 10]);
  assert.deepStrictEqual([false, true].map((p) => O.walk({ depth: 3, pipelined: p, sever: 3 }).net.log.filter((e) => e.lost).length), [1, 4]);
  // the Careful of §19.4: without embargoes, the promise's third message overtakes its second
  {
    const r = O.order(), L = r.net.log, at = (t) => L.find((e) => e.text === t);
    assert.strictEqual(r.mark.output, '132');
    assert.deepStrictEqual([at('q1.first() → q2').sent, at('e1.first() → q1').at], [0, 10]);
    assert.deepStrictEqual([at('q1.second() → q3').sent, at('e1.second() → q2').at], [4, 14]);
    assert.strictEqual(at('q1 = e1').at, 10);
    assert.ok(r.net.events.some((e) => e.proc === 'order' && e.t === 10 && /^send h3\.3/.test(e.text)), 'third is sent at t = 10');
    assert.ok(!L.some((e) => /third/.test(e.text)), 'third never crosses a link');
  }
  // §19.7: the table of runs
  const rows = [
    ['walk, waiting, depth 3', O.walk({ depth: 3 }), 'client'], ['walk, pipelined, depth 3', O.walk({ depth: 3, pipelined: true }), 'client'],
    ['handoff by proxy', px, 'bob'], ['third-party handoff', hx, 'bob'],
    ['proxy, K1 fails at 20', O.handoff({ handoff: false, crash: 20 }), 'bob'], ['handoff, K1 fails at 20', O.handoff({ handoff: true, crash: 20 }), 'bob'],
    ['race, counted drops', rc, 'u2'], ['race, naive drops', rn, 'u2'],
  ];
  for (const [name, r, who] of rows) {
    const p = r[who], line = `| ${name} | ${p.name} | \`${p.output}\` | ${p.ended} | ${nonGc(r).length} | ${p.machine.counters.steps} | ${p.machine.counters.crossings} |`;
    assert.ok(md.includes(line), `table row missing or wrong: ${line}`);
  }
  console.log('checks/19-ocap.js: ok');
});
