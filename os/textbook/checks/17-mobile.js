// checks/17-mobile.js — the claims of Chapter 17, asserted against lib/os9.js, lib/programs-17.js and lib/scenarios-17.js.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat');
const { Courier, SIZE } = require('book:lib/os9'), P = require('book:lib/programs-17'), SC = require('book:lib/scenarios-17');
const md = fs.readFileSync(path.join(__dirname, '../chapters/17-mobile.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say ${JSON.stringify(s)}`);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
// the audit of §17.3: under linear ends no end has two holders, and an end in flight has none
const linearOk = (os) => os.trace.every((s) => s.owners.every((o) => o.holders.length + (o.flying ? 1 : 0) <= 1));

require('wabt')().then((wabt) => {
  const progs = { producer: P.producer(10), consumer: P.consumer, wanderer: P.wanderer(5), client: P.client('a'), server: P.server(1), squares: P.squares, agent: P.agent(10, 1), agent0: P.agent(130, 0) };
  for (const [k, src] of Object.entries(progs)) assert.deepStrictEqual(Buffer.from(wat(src)), Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer), `${k}: lib/wat.js and wabt disagree`);
  // the listings: the consumer in full, and the client's part
  const listings = [...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.strictEqual(listings[0], P.consumer);
  assert.ok(P.client('a').includes(listings[1]), 'the §17.2 excerpt is not part of the client');
  assert.deepStrictEqual([SIZE.VAL, SIZE.ACK, SIZE.END, SIZE.WHERE, SIZE.REQ, SIZE.OFFER], [9, 5, 11, 6, 6, 9]);
  // the message formats of §17.1: a kind byte and a 4-byte channel id, then the payload
  for (const [m, b] of [['VAL', 9], ['ACK', 5], ['END', 11], ['WHERE', 6], ['REQ', 6]]) { assert.ok(new RegExp('^\\| `' + m + '` \\|.*\\| ' + b + ' \\|$', 'm').test(md), m); assert.strictEqual(SIZE[m], b); }
  has('| `MOVE` | no channel id: the kind byte, a process image, and 9 bytes for each value waiting');
  // the error numbers the system-call paragraph names
  { const os = new Courier(); const pr = os.spawn('alpha', P.consumer, { ends: [] }); const sys = os.imports(pr).os;
    assert.deepStrictEqual([sys.send(5, 1), sys.close(3), sys.go(7), sys.chan(1 << 30)], [-9, -9, -22, -14]);
    const pb = os.spawn('beta', P.consumer, { ends: [] }); assert.strictEqual(os.imports(pb).os.go(1), 1); }  // go(n) returns n
  has('−9 (`EBADF`)'); has('−22 (`EINVAL`)'); has('−14 (`EFAULT`)');

  // §17.1: producer and consumer
  { const one = SC.pipeline({ from: 'alpha', to: 'alpha', trace: true }), two = SC.pipeline({ from: 'alpha', to: 'beta', trace: true });
    assert.deepStrictEqual([one.text('alpha'), one.counters.messages, one.counters.bytes, one.clock], ['abcde', 0, 0, 0]);
    assert.deepStrictEqual([two.text('beta'), two.counters.messages, two.counters.bytes, two.clock], ['abcde', 12, 84, 6084]);
    const msgs = two.log.filter((e) => e.kind === 'msg');
    for (let i = 0; i < msgs.length; i += 2) { assert.strictEqual(msgs[i].type, 'VAL'); assert.strictEqual(msgs[i + 1].type, 'ACK'); assert.strictEqual(msgs[i + 1].t1 - msgs[i].t0, 1014); }
    has('| alpha | beta | `abcde` | 12 | 84 | 6,084 µs |'); has('$2 \\times 500 + 14 = 1{,}014$');
    assert.ok(linearOk(one) && linearOk(two)); }

  // §17.2–17.3: the reply channel, under both rules
  const R = { linear: SC.reply({ trace: true }), alias: SC.reply({ ends: 'alias', trace: true }) };
  assert.deepStrictEqual([R.linear.text('alpha'), R.linear.counters.messages, R.linear.counters.bytes, R.linear.clock, SC.maxHolders(R.linear)], ['-A', 6, 44, 2539, 1]);
  assert.deepStrictEqual([R.alias.text('alpha'), R.alias.counters.messages, R.alias.counters.bytes, R.alias.clock, SC.maxHolders(R.alias)], ['+A', 6, 44, 2539, 2]);
  assert.deepStrictEqual(R.linear.log.filter((e) => e.kind === 'msg').map((e) => [e.type, e.bytes]), [['END', 11], ['ACK', 5], ['VAL', 9], ['ACK', 5], ['VAL', 9], ['ACK', 5]]);
  assert.ok(linearOk(R.linear)); assert.ok(!linearOk(R.alias));
  // under linear, the client's give empties its handle at once; the close it tries afterwards returns −9
  { const close = R.linear.log.find((e) => e.kind === 'sys' && e.name === 'close' && e.pid === 2); assert.strictEqual(close.result, -9);
    const give = R.linear.trace.find((s) => R.linear.log[s.i].kind === 'sys' && R.linear.log[s.i].name === 'give'); assert.strictEqual(give.handles[1].handles[1], null); }
  has('| linear | `-A` | 1 | 6 |'); has('| alias | `+A` | 2 | 6 |'); has('six messages, 44 bytes and 2,539 µs');
  // the overlap: the answer leaves at 1,525 µs while the letter's acknowledgement is on the link
  { const m = R.linear.log.filter((e) => e.kind === 'msg');
    assert.strictEqual(m.reduce((a, e) => a + e.t1 - e.t0, 0), 3044);
    assert.deepStrictEqual([m[3].t0, m[4].t0, m[3].t1, m[4].t1, m[5].t1], [1525, 1525, 2030, 2034, 2539]); }
  has('less than the 3,044 µs'); has('the answer arrives at 2,034 µs');

  // §17.4: the wanderer
  const W = { linear: SC.wander({ trace: true }), alias: SC.wander({ ends: 'alias', trace: true }) };
  for (const [ends, os] of Object.entries(W)) {
    const mv = os.log.find((e) => e.kind === 'move'), i = os.log.indexOf(mv), before = os.log.slice(0, i).filter((e) => e.kind === 'msg').length, after = os.log.slice(i).filter((e) => e.kind === 'msg').length;
    assert.deepStrictEqual([os.text('alpha'), os.text('beta')], ['abcde', '1fghij']);
    assert.deepStrictEqual([before, after, os.clock], ends === 'linear' ? [10, 2, 5332] : [10, 25, 11422], ends);
    assert.deepStrictEqual(mv.sizes, { header: 12, code: 146, memory: 8, registers: 92, handles: 8 }); assert.strictEqual(mv.bytes, 266);
    assert.strictEqual(os.log.find((e) => e.kind === 'msg' && e.type === 'MOVE').bytes, 267);
    assert.strictEqual(SC.maxHolders(os), 1);
  }
  assert.ok(linearOk(W.linear));
  // after the move, under linear, no message carries a value; under alias, each of the six values costs four
  { const lin = W.linear.log.slice(W.linear.log.findIndex((e) => e.kind === 'move')).filter((e) => e.kind === 'msg').map((e) => e.type); assert.deepStrictEqual(lin.sort(), ['MOVE', 'WHERE']);
    const al = W.alias.log.slice(W.alias.log.findIndex((e) => e.kind === 'move')).filter((e) => e.kind === 'msg' && e.type !== 'MOVE').map((e) => e.type); assert.strictEqual(al.length, 24); assert.deepStrictEqual([...new Set(al)].sort(), ['ACK', 'REQ', 'VAL']); }
  // alpha crashes once the wanderer has arrived
  { const a = SC.wander({ crash: 'alpha' }), b = SC.wander({ ends: 'alias', crash: 'alpha' });
    assert.strictEqual(a.text('beta'), '1fghij'); assert.ok(a.procs.every((p) => p.status === 'done'));
    assert.strictEqual(b.text('beta'), '1'); assert.ok(b.procs.every((p) => p.status === 'blocked forever')); }
  has('| linear | `abcde` | `1fghij` | 10 | 2 | 5,332 µs | finishes: `1fghij` |'); has('| alias | `abcde` | `1fghij` | 10 | 25 | 11,422 µs | blocked forever after `1` |');
  has('267-byte `MOVE` message, carrying a 266-byte image: 146 bytes of code, 92 of registers, 8 of handle table and 8 of memory bookkeeping');
  // the move leaves when the fifth value arrives, at 4,565 µs, and arrives 767 µs later; the WHERE arrives first
  { const m = W.linear.log.filter((e) => e.kind === 'msg'), mv = m.find((e) => e.type === 'MOVE'), wh = m.find((e) => e.type === 'WHERE');
    assert.deepStrictEqual([m[8].type, m[8].t1, mv.t0, mv.t1 - mv.t0, mv.t1, wh.from, wh.to], ['VAL', 4565, 4565, 767, 5332, 'alpha', 'beta']); assert.ok(wh.t1 < mv.t1); }
  has('at 4,565 µs'); has('$500 + 267 = 767$ µs');
  // a process that moves prints what one that stays prints, whenever it moves
  for (let k = 1; k <= 9; k++) for (const ends of ['linear', 'alias']) {
    const os = SC.wander({ k, ends, trace: true });
    assert.strictEqual(os.text('alpha') + os.text('beta').slice(1), 'abcdefghij', `k = ${k}`); if (ends === 'linear') assert.ok(linearOk(os));
  }

  // §17.5: the agent against calls from alpha
  const T = (o) => SC.agent(o).clock, sum = (k) => k * (k + 1) * (2 * k + 1) / 6;
  for (const L of [500, 50]) for (let k = 1; k <= 25; k++) {
    const call = SC.agent({ k, travel: 0, latency: L }), go = SC.agent({ k, travel: 1, latency: L, trace: true });
    assert.strictEqual(call.text('alpha'), `${sum(k)}\n`); assert.strictEqual(go.text('alpha'), `${sum(k)}\n`);
    assert.strictEqual(call.clock, k * (2 * L + 18) + 2 * L + 14, `calls, k = ${k}, L = ${L}`);
    const I = go.log.find((e) => e.kind === 'move').bytes; assert.strictEqual(go.clock, 2 * (L + 1 + I), `agent, k = ${k}, L = ${L}`);
    assert.ok(linearOk(go));
  }
  assert.strictEqual(SC.agent({ k: 10, travel: 1 }).log.find((e) => e.kind === 'move').bytes, 348);
  assert.strictEqual(SC.agent({ k: 10, travel: 1, memory: 'all' }).log.find((e) => e.kind === 'move').bytes, 65880);
  { const rows = [[1, 2032, 1698, 132762], [10, 11194, 1698, 132762], [130, 133354, 1700, 132764]];
    for (const [k, a, b, c] of rows) { assert.deepStrictEqual([T({ k, travel: 0 }), T({ k, travel: 1 }), T({ k, travel: 1, memory: 'all' })], [a, b, c]); has(`| ${k} | ${fmt(a)} µs | ${fmt(b)} µs | ${fmt(c)} µs |`); } }
  const breakeven = (o) => { let k = 1; while (T({ ...o, k, travel: 0 }) <= T({ ...o, k, travel: 1 })) k++; return k; };
  assert.strictEqual(breakeven({}), 1); assert.strictEqual(breakeven({ memory: 'all' }), 130); assert.strictEqual(breakeven({ memory: 'all', latency: 50 }), 1117);
  has('$k \\ge 130$'); has('1,117 questions'); has('1,018 µs'); has('65,880 bytes'); has('65,880-byte image');
  assert.deepStrictEqual([348, 349].map((b, i) => SC.agent({ k: [10, 130][i], travel: 1 }).log.find((e) => e.kind === 'move').bytes), [348, 349]); has('its images are 349 bytes');
  { const os = SC.agent({ k: 10, travel: 1 }); assert.deepStrictEqual([os.counters.messages, os.counters.bytes], [3, 704]); }
  { const os = SC.agent({ k: 10, travel: 0 }); assert.deepStrictEqual([os.counters.messages, os.counters.bytes], [42, 294]); }
  // §17.7: the summary table
  has('| agent, $k = 10$, travels | linear | `385` | 3 | 704 | 1,698 µs | 1 |'); has('| wanderer, moves after 5 values | alias | `abcde`, `1fghij` | 35 | 511 | 11,422 µs | 1 |');
  assert.deepStrictEqual([W.linear.counters.messages, W.linear.counters.bytes, W.alias.counters.messages, W.alias.counters.bytes], [12, 343, 35, 511]);
  console.log('checks/17-mobile.js: ok');
});
