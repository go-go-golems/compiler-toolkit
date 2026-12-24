// The engine: calls in flight, pausing, saving at any moment, failures.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Applicable } from '@go-go-golems/compiler-toolkit';
import { SqlError, ask } from '../src/index.ts';
import type { Database, FunctionOptions, Row, Run, Value } from '../src/index.ts';

const COLUMNS = { id: 'integer', product: 'text', day: 'integer', body: 'text' } as const;
const reviews = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, product: `p${(i * 7) % 11}`, day: (i * 37) % 300, body: `text ${i % 90}` }));
const number = (s: string) => Number(s.slice(5));
const angry = (s: string) => number(s) % 3 === 0, summary = (s: string) => `short ${number(s)}`;
const QUERY = `SELECT id, summary(body) AS s FROM reviews WHERE angry(body) ORDER BY day DESC LIMIT 5`;
const tick = () => new Promise(resolve => setImmediate(resolve));

/** Slow functions whose answers come when the test says so. */
function byHand() {
  const out: { fn: string; args: readonly Value[]; give: (v: Value) => void; fail: (e: unknown) => void; signal: AbortSignal }[] = [];
  const slow = (fn: string) => (...given: unknown[]) => new Promise<Value>((give, fail) => {
    out.push({ fn, args: given.slice(0, -1) as Value[], give, fail, signal: (given[given.length - 1] as { signal: AbortSignal }).signal });
  });
  return { out, slow, answer: (c: (typeof out)[number]) => c.give(c.fn === 'angry' ? angry(c.args[0] as string) : summary(c.args[0] as string)) };
}
function database(options: Partial<Record<'angry' | 'summary', Partial<FunctionOptions>>> = {}): Database {
  return ask.database().table('reviews', COLUMNS, reviews)
    .function('angry', { args: ['text'], returns: 'boolean', atOnce: 8, holds: 0.3, call: async (s: string) => { await tick(); return angry(s); }, ...options.angry } as FunctionOptions)
    .function('summary', { args: ['text'], returns: 'text', cost: 5, call: async (s: string) => { await tick(); return summary(s); }, ...options.summary } as FunctionOptions);
}
const expected: Row[] = (() => {
  const rows = reviews.map((r, i) => ({ ...r, i })).filter(r => angry(r.body)).sort((a, b) => b.day - a.day || a.i - b.i).slice(0, 5);
  return rows.map(r => ({ id: r.id, s: summary(r.body) }));
})();

test('a query gives its rows, and knows the answers the next time', async () => {
  const db = database(), run = db.query(QUERY).start();
  assert.equal(await run.idle(), 'finished');
  assert.deepEqual(run.rows(), expected);
  assert.match(db.query(QUERY).explain(), /take s1\n.*filter a1\n.*ask a1 = angry\(reviews\.body\)\n.*seats s1: 5\n.*sort by reviews\.day DESC\n.*scan reviews$/);
  assert.equal(run.counts.calls, run.counts.answers);
  assert.equal(run.counts.dropped, 0);
  const again = db.query(QUERY).start();
  await again.idle();
  assert.deepEqual(again.rows(), expected);
  assert.deepEqual([again.counts.calls, again.counts.known], [0, run.counts.calls]);
});

test('no more questions are out than LIMIT has rows, unless told to look ahead', async () => {
  for (const [lookAhead, most] of [[0, 5], [3, 8]]) {
    const hand = byHand(), db = database({ angry: { call: hand.slow('angry') }, summary: { call: hand.slow('summary') } });
    const run = db.query(QUERY).start({ lookAhead });
    let peak = 0;
    for (await tick(); run.state === 'running'; await tick()) {
      peak = Math.max(peak, hand.out.length);
      const c = hand.out.pop(); // the last first
      if (c) hand.answer(c);
    }
    assert.deepEqual(run.rows(), expected);
    assert.equal(peak, most);
    if (!lookAhead) assert.equal(run.counts.dropped, 0);
  }
});

test('looking ahead as far as is likely takes less time for few more calls', async () => {
  const calls: number[] = [], rounds: number[] = [];
  for (const lookAhead of [0, 'likely', 1000] as const) {
    const hand = byHand(), db = database({ angry: { call: hand.slow('angry'), atOnce: 20 }, summary: { call: hand.slow('summary'), atOnce: 20 } });
    const run = db.query(QUERY).start({ lookAhead });
    let n = 0;
    for (await tick(); run.state === 'running'; await tick(), n++) for (const c of hand.out.splice(0)) hand.answer(c);
    assert.deepEqual(run.rows(), expected);
    calls.push(run.counts.calls);
    rounds.push(n);
  }
  assert.ok(calls[0] < calls[1] && calls[1] < calls[2], `calls ${calls}`);
  assert.ok(rounds[0] > rounds[1] && rounds[1] >= rounds[2], `rounds ${rounds}`);
});

test('calls that nobody needs any more are aborted', async () => {
  const hand = byHand(), db = database({ angry: { call: hand.slow('angry') } });
  const run = db.query(`SELECT id FROM reviews WHERE angry(body) LIMIT 1`).start({ lookAhead: 5 });
  await tick();
  assert.equal(hand.out.length, 6);
  const yes = hand.out.find(c => angry(c.args[0] as string))!, before = hand.out.slice(0, hand.out.indexOf(yes)), after = hand.out.slice(hand.out.indexOf(yes) + 1);
  hand.answer(yes);
  await tick();
  assert.equal(run.state, before.length ? 'running' : 'finished', 'rows before it may still pass');
  for (const c of before) hand.answer(c);
  await tick();
  assert.equal(run.state, 'finished');
  assert.deepEqual(after.map(c => c.signal.aborted), after.map(() => true));
});

test('calls that a LIMIT inside the query leaves behind are aborted too, or never made', async () => {
  const hand = byHand(), db = database({ angry: { call: hand.slow('angry'), atOnce: 2 }, summary: { call: hand.slow('summary') } });
  const run = db.query(`SELECT summary(body) AS s FROM (SELECT * FROM reviews WHERE angry(body) LIMIT 1) AS r ORDER BY day`).start({ lookAhead: 5 });
  await tick();
  const [first, second] = hand.out.splice(0);
  assert.equal(run.lines().length, 6, 'four more want to ask');
  hand.answer(first);
  await tick();
  assert.equal(second.signal.aborted, true);
  assert.deepEqual(hand.out.map(c => c.fn), ['summary']);
  hand.answer(hand.out[0]);
  assert.equal(await run.idle(), 'finished');
  assert.deepEqual(run.rows(), [{ s: 'short 0' }]);
  assert.equal(run.counts.calls, 3);
});

test('a pause lets calls come back and makes no new ones', async () => {
  const hand = byHand(), db = database({ angry: { call: hand.slow('angry') } }), run = db.query(QUERY).start();
  await tick();
  run.pause();
  assert.equal(run.state, 'running', 'calls are still out');
  for (const c of hand.out.splice(0)) hand.answer(c);
  assert.equal(await run.idle(), 'paused');
  await tick();
  assert.equal(hand.out.length, 0);
  run.resume();
  for (await tick(); run.state === 'running'; await tick()) for (const c of hand.out.splice(0)) hand.answer(c);
  assert.deepEqual(run.rows(), expected);
});

test('a pause also stops work on many rows', async () => {
  const db = ask.database().table('n', { a: 'integer' }, Array.from({ length: 300_000 }, (_, i) => [i])), run = db.query('SELECT x.a, sum(y.a) AS s FROM n x JOIN n y ON y.a = x.a GROUP BY x.a ORDER BY s DESC LIMIT 2').start();
  await new Promise(resolve => setTimeout(resolve, 12));
  run.pause();
  assert.equal(await run.idle(), 'paused');
  const { size } = run;
  await tick();
  assert.equal(run.size, size);
  assert.equal(size, run.save().memory.length);
  run.resume();
  assert.equal(await run.idle(), 'finished');
  assert.deepEqual(run.rows(), [{ a: 299_999, s: 299_999 }, { a: 299_998, s: 299_998 }]);
});

test('a query can be saved at any moment and finished in another database', async () => {
  for (const sql of [
    QUERY,
    `SELECT DISTINCT product FROM reviews WHERE angry(body) ORDER BY product`,
    `SELECT product, count(*) AS n, summary(max(body)) AS s FROM reviews WHERE angry(body) GROUP BY product ORDER BY n DESC, product LIMIT 4`,
    `SELECT summary(body) || '!' AS s, count(*) AS n FROM reviews WHERE day < 60 GROUP BY 1 ORDER BY 2 DESC, 1`,
  ]) {
    const whole = database().query(sql).start();
    await whole.idle();
    const rows = whole.rows(), questions = whole.counts.calls;
    let run: Run | null = null, answered = 0, moves = 0;
    const known: string[] = [];
    for (let saved: ReturnType<Run['save']> | null = null; ; moves++) {
      const hand = byHand(), db = database({ angry: { call: hand.slow('angry') }, summary: { call: hand.slow('summary') } });
      run = saved ? db.resume(saved) : db.query(sql).start();
      await tick();
      if (run.state === 'finished') break;
      const c = hand.out[moves % hand.out.length];
      assert.ok(!known.includes(c.fn + c.args), 'an answer that was there when the query was saved is not asked for again');
      known.push(c.fn + c.args);
      hand.answer(c);
      answered++;
      await tick();
      if ((run.state as string) === 'finished') break;
      saved = structuredClone(run.save());
      run.pause({ now: true });
    }
    assert.deepEqual(run.rows(), rows, sql);
    assert.equal(answered, questions, `${sql}: every question was answered once`);
    assert.ok(moves > 8, `${moves} times in another database`);
  }
});

test('a saved query can go on with another look-ahead', async () => {
  const hand = byHand(), run = database({ angry: { call: hand.slow('angry'), atOnce: 13 } }).query(`SELECT id FROM reviews WHERE angry(body) LIMIT 5`).start({ lookAhead: 8 });
  await tick();
  assert.equal(hand.out.length, 13);
  // the rows 13, 10 and 7 pass before anything is known about those before them
  for (const c of hand.out.splice(6).reverse()) hand.answer(c);
  await tick();
  const saved = run.save(), waiting = run.lines().filter(l => l.state === 'passed');
  assert.equal(waiting.length, 3);
  for (const lookAhead of [0, 2, 20, 'likely'] as const) {
    const next = database().resume(saved, { lookAhead });
    assert.equal(await next.idle(), 'finished');
    assert.deepEqual(next.rows().map(r => r.id), [1, 4, 7, 10, 13], `look-ahead ${lookAhead}`);
  }
  run.pause({ now: true });
});

test('limits and distincts inside each other keep the order, whichever answers come first', async () => {
  const sql = `SELECT DISTINCT product FROM (SELECT * FROM reviews WHERE angry(body) ORDER BY day LIMIT 40) AS t WHERE summary(body) LIKE '%5%' LIMIT 4`;
  // the same one row at a time, asking as late as possible
  const asked = new Set<string>(), found: string[] = [];
  let n = 0;
  for (const r of [...reviews].sort((a, b) => a.day - b.day)) {
    asked.add(`angry ${r.body}`);
    if (!angry(r.body)) continue;
    n++;
    if (!found.includes(r.product)) {
      asked.add(`summary ${r.body}`);
      if (summary(r.body).includes('5')) found.push(r.product);
    }
    if (found.length === 4 || n === 40) break;
  }
  assert.equal(found.length, 4);
  for (const lookAhead of [0, 3, 'likely'] as const) for (const which of [() => 0, (n: number) => n - 1, (n: number) => n >> 1]) {
    const hand = byHand(), run = database({ angry: { call: hand.slow('angry') }, summary: { call: hand.slow('summary') } }).query(sql).start({ lookAhead });
    for (await tick(); run.state === 'running'; await tick()) for (const c of hand.out.splice(which(hand.out.length), 1)) hand.answer(c);
    assert.deepEqual(run.rows().map(r => r.product), found);
    if (!lookAhead) assert.equal(run.counts.calls, asked.size);
  }
});

test('a distinct goes by the order of the rows and not of the answers', async () => {
  const hand = byHand(), db = ask.database().table('t', { p: 'text', body: 'text' }, [['a', 'text 3'], ['b', 'text 6'], ['a', 'text 9']])
    .function('angry', { args: ['text'], returns: 'boolean', atOnce: 9, call: hand.slow('angry') }).function('summary', { args: ['text'], returns: 'text', atOnce: 9, call: hand.slow('summary') });
  const run = db.query(`SELECT DISTINCT p FROM (SELECT * FROM t WHERE angry(body) LIMIT 8) AS t WHERE summary(body) LIKE 'short%' LIMIT 5`).start();
  for (await tick(); run.state === 'running'; await tick()) hand.answer(hand.out.pop()!);
  assert.deepEqual(run.rows(), [{ p: 'a' }, { p: 'b' }]);
  assert.equal(run.counts.calls, 5, 'the third row is not asked about twice, because there is an a already');
});

test('of two kinds of seats, the one that rows take first is handed on first', async () => {
  // three rows at once: the second waits for the first, which has its name, and the third for the only seat of the LIMIT
  const hand = byHand(), db = ask.database().table('l', { k: 'integer' }, [[1]]).table('r', { k: 'integer', name: 'text', body: 'text' }, [[1, 'x', 'text 1'], [1, 'x', 'text 3'], [1, 'y', 'text 6']])
    .function('angry', { args: ['text'], returns: 'boolean', atOnce: 9, call: hand.slow('angry') });
  const run = db.query(`SELECT DISTINCT r.name FROM l JOIN r ON r.k = l.k WHERE angry(r.body) LIMIT 1`).start(), asked: Value[] = [];
  for (await tick(); run.state === 'running'; await tick()) for (const c of hand.out.splice(0)) { asked.push(...c.args); hand.answer(c); }
  assert.deepEqual(run.rows(), [{ name: 'x' }]);
  assert.deepEqual(asked, ['text 1', 'text 3']);
});

test('a saved query does not go on with other tables', async () => {
  const run = database().query(QUERY).start(), saved = run.save();
  const other = ask.database().table('reviews', COLUMNS, reviews.map(r => ({ ...r, day: r.day + Number(r.id === 7) })))
    .function('angry', { args: ['text'], returns: 'boolean', call: () => true }).function('summary', { args: ['text'], returns: 'text', call: () => '' });
  assert.throws(() => other.resume(saved), /other tables/);
  // a table that the query does not read makes no difference
  const more = database().table('unrelated', { a: 'text' }, [['text 3'], ['new']]).resume(saved);
  assert.equal(await more.idle(), 'finished');
  assert.deepEqual(more.rows(), expected);
  await run.idle();
});

test('batches are filled, and not more are out than allowed', async () => {
  const sizes: number[] = [];
  let out = 0, peak = 0;
  const db = database({
    angry: {
      call: undefined, batchSize: 10, atOnce: 3,
      batch: async calls => { sizes.push(calls.length); peak = Math.max(peak, ++out); await tick(); out--; return calls.map(([s]) => angry(s as string)); },
    },
  });
  const rows = await db.query(`SELECT count(*) AS n FROM reviews WHERE angry(body)`).all();
  assert.deepEqual(rows, [{ n: reviews.filter(r => angry(r.body)).length }]);
  assert.equal(sizes.reduce((a, b) => a + b), 90);
  assert.deepEqual(new Set(sizes), new Set([10]));
  assert.equal(peak, 3);
});

test('a call that fails stops the query, which can ask it again', async () => {
  let broken = true;
  const asked: string[] = [];
  const db = database({ angry: { call: async (s: string) => { const n = asked.push(s); await tick(); if (broken && n === 3) throw new Error('no connection'); return angry(s); } } });
  const run = db.query(QUERY).start();
  assert.equal(await run.idle(), 'paused');
  assert.match(String(run.error), /no connection/);
  broken = false;
  run.resume();
  assert.equal(await run.idle(), 'finished');
  assert.deepEqual(run.rows(), expected);
  assert.deepEqual(asked.filter((s, i) => asked.indexOf(s) !== i), [asked[2]], 'only the call that failed is made twice');
  broken = true;
  asked.length = 0;
  db.answers.clear();
  await assert.rejects(db.query(QUERY).all(), /no connection/);
});

test('an answer of the wrong type is an error', async () => {
  const db = database({ angry: { call: () => 'yes' } });
  await assert.rejects(db.query(QUERY).all(), /the answer of angry should be BOOLEAN, not the text "yes"/);
  await assert.rejects(database({ angry: { call: undefined, batch: () => [] } }).query(QUERY).all(), /gave 0 answers to/);
});

test('an observer that throws ends the query', async () => {
  const run = database().query(QUERY).start({ observe: e => { if (e.kind === 'answer') throw new Error('not listening'); } });
  assert.equal(await run.idle(), 'failed');
  assert.match(String(run.error), /not listening/);
});

test('0 and -0 are one key', async () => {
  const db = ask.database().table('t', { a: 'real' }, [[0], [1], [-0], [null], [null]]);
  assert.deepEqual(await db.query('SELECT a, count(*) AS n FROM t GROUP BY a ORDER BY a').all(), [{ a: null, n: 2 }, { a: 0, n: 2 }, { a: 1, n: 1 }]);
  assert.deepEqual(await db.query('SELECT count(*) AS n FROM t AS x JOIN t AS y ON x.a = y.a').all(), [{ n: 5 }]);
});

test('an INTEGER that is too large ends the query', async () => {
  const run = database().query(`SELECT id * 9007199254740991 AS n FROM reviews`).start();
  assert.equal(await run.idle(), 'failed');
  assert.match(String(run.error), /INTEGER result is outside/);
  assert.throws(() => run.save(), /failed/);
});

test('rows come as soon as they are certain, in their order', async () => {
  const hand = byHand(), db = database({ angry: { call: hand.slow('angry') } }), rows: Row[] = [];
  const run = db.query(`SELECT id FROM reviews WHERE angry(body) AND id <= 9`).start();
  const reading = (async () => { for await (const row of run) rows.push(row); })();
  await tick();
  const answers = [...hand.out];
  assert.equal(answers.length, 8);
  for (const i of [3, 6, 1, 2]) hand.answer(answers[i]); // text 3, text 6, text 1, text 2: ids are one higher
  await tick();
  assert.deepEqual(rows, [], 'the first row is not decided');
  hand.answer(answers[0]);
  await tick();
  assert.deepEqual(rows, [{ id: 1 }, { id: 4 }]);
  while (run.state === 'running') { for (const c of hand.out.splice(0)) hand.answer(c); await tick(); }
  await reading;
  assert.deepEqual(rows, [{ id: 1 }, { id: 4 }, { id: 7 }]);
});

test('memory grows with the query', async () => {
  const long = 'x'.repeat(30_000), db = ask.database().table('t', { a: 'integer', b: 'text' }, Array.from({ length: 300 }, (_, i) => [i, long + i]))
    .function('twice', { args: ['text'], returns: 'text', atOnce: 50, call: (s: string) => s + s });
  const rows = await db.query(`SELECT a % 3 AS k, length(group_concat(twice(b))) AS n FROM t GROUP BY 1 ORDER BY 1`).all();
  const n = (k: number) => Array.from({ length: 300 }, (_, i) => i).filter(i => i % 3 === k).reduce((s, i) => s + 2 * (long + i).length + 1, -1);
  assert.deepEqual(rows, [0, 1, 2].map(k => ({ k, n: n(k) })));
});

test('what the rows do can be looked at', async () => {
  const hand = byHand(), db = database({ angry: { call: hand.slow('angry') }, summary: { call: hand.slow('summary') } }), run = db.query(QUERY).start();
  await tick();
  assert.deepEqual(run.lines().map(l => l.state), Array(5).fill('asks'));
  for (const c of hand.out.splice(0, 3)) hand.answer(c);
  await tick();
  const lines = run.lines();
  for (const l of lines) if (l.call?.fn === 'angry' && l.call.answer !== undefined) assert.equal(l.state, 'out');
  assert.equal(lines.filter(l => l.state === 'asks').length, 5, 'whoever is out leaves the seat to the next');
  run.pause({ now: true });
});

test('a query can be compiled with other passes', async () => {
  const calls = async (passes: Applicable) => {
    const run = database().query(QUERY, stages => stages.set('passes', passes)).start();
    assert.equal(await run.idle(), 'finished');
    assert.deepEqual(run.rows(), expected);
    return run.counts.calls;
  };
  const inPlace = ask.late.derive('without sorting first');
  inPlace.steps().get('sort first').disable();
  const usual = await calls(ask.late), sorted = await calls(ask.passes.sortFirst), written = await calls(inPlace);
  assert.equal(sorted, usual, 'without seats a LIMIT asks one row after the other, but no more of them');
  assert.ok(written > 90 && usual < 40, `${written} and ${usual} calls`);
});

test('mistakes in declarations and queries say what is wrong', () => {
  const db = database();
  assert.throws(() => db.query('SELECT nothing FROM reviews'), SqlError);
  assert.throws(() => db.table('Reviews', { a: 'integer' }, []), /already a Reviews/);
  assert.throws(() => db.table('t', { a: 'integer' }, [{ a: 1.5 }]), /t\.a in row 1 should be INTEGER, not 1\.5/);
  assert.throws(() => db.function('f', { args: [], returns: 'text' }), /either call or batch/);
});

test('the stages can be read without running them', () => {
  const graph = database().compiler(QUERY), stages = graph.stages();
  assert.ok(stages.map(s => s.help().summary).every(s => s && s.length > 5));
  assert.equal(graph.runs('plan'), 0);
  assert.equal((graph.get('wasm') as Uint8Array).length > 1000, true);
  assert.equal(graph.runs('plan'), 1);
});
