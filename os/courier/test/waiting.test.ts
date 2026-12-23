// Requests that are answered from outside, programs that are not compiled, and a process that goes on as another program.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Home, Refused, compiled, perform, persistent, planStops, receive, serve, web } from '../src/index.ts';
import type { Answer, Call, Kind, Request, Stopped } from '../src/index.ts';
import { assemble } from '../examples/programs.ts';

const a = { node: 'alpha', worker: 'a' }, b = { node: 'alpha', worker: 'b' };
const work = (h: Home, owner = a, kind: Kind = compiled(web)) =>
  serve(persistent(async m => receive(h, owner, m), 1000), { kind, more: () => h.work(owner.node) !== null });
const outside = (call: Call, ...rest: [any, any]): Answer | null => call.op === 'os.ask' ? null : perform(call, ...rest);
const records: object[] = [];
const store = { append: (r: object) => void records.push(structuredClone(r)), close() {} };

test('a process waits for a person as an image, and the first answer counts', async () => {
  const program = planStops(await assemble('sum', `(module (import "os" "ask" (func $ask (param i32) (result i32)))
    (func (export "main") (result i32) (i32.sub (call $ask (i32.const 1)) (call $ask (i32.const 2)))))`)).text;
  const h = new Home({ perform: outside, store });
  h.spawn({ process: 'p', program, entry: 'main', node: 'alpha' });
  await work(h);
  const [q] = h.questions();
  assert.deepEqual([q.process, q.id, q.call.args], ['p', 1, [1]]);
  assert.deepEqual([h.work('alpha'), h.describe()[0].state], [null, 'parked']);
  h.reply('p', 1, { results: [50] });
  assert.throws(() => h.reply('p', 1, { results: [51] }), Refused);
  // the home is started again before anybody has gone on with it
  const again = new Home({ perform: outside, store }, structuredClone(records));
  await work(again, b);
  again.reply('p', 2, { results: [8] });
  await work(again, b);
  assert.deepEqual([again.describe()[0].results, again.questions()], [[42], []]);
});

test('an answer may come before the worker has parked, and after it has died', async () => {
  const program = planStops(await assemble('one', `(module (import "os" "ask" (func $ask (param i32) (result i32)))
    (func (export "main") (result i32) (call $ask (i32.const 1))))`)).text;
  for (const dies of [false, true]) {
    const h = new Home({ perform: outside });
    h.spawn({ process: 'p', program, entry: 'main', node: 'alpha' });
    const run = serve(persistent(async m => {
      if (m[0] === 'park') {
        h.reply('p', 1, { results: [7] });
        if (dies) throw new Error('gone');
      }
      return receive(h, a, m);
    }, 1000), { open: web, more: () => h.work('alpha') !== null });
    if (dies) {
      await assert.rejects(run, /gone/);
      h.recover('p', 'alpha', 1);
      await work(h, b);
    } else await run;
    assert.deepEqual([h.describe()[0].results, h.describe()[0].n], [[7], 1]);
  }
});

/** a program is a list of questions; its results are the answers */
class Asks implements Stopped {
  readonly questions: string[];
  readonly answers: number[];
  constructor(questions: string[], answers: number[]) {
    this.questions = questions;
    this.answers = answers;
  }
  get request(): Request | null { return this.results ? null : { n: this.answers.length + 1, op: 'os.ask', args: [] }; }
  get results() { return this.answers.length === this.questions.length ? this.answers : null; }
  image() { return new TextEncoder().encode(JSON.stringify(this.answers)); }
  freeze() { return this.image(); }
  close() {}
}
const list: Kind<Asks> = {
  check: text => void JSON.parse(text),
  waits: (_, image) => ({ entry: 'main', n: JSON.parse(new TextDecoder().decode(image)).length + 1 }),
  start: text => new Asks(JSON.parse(text), []),
  thaw: (text, image) => new Asks(JSON.parse(text), JSON.parse(new TextDecoder().decode(image))),
  outgoing: (p, { op, args }) => ({ op, args, data: new TextEncoder().encode(p.questions[p.answers.length]) }),
  deliver: (p, _, answer) => void p.answers.push(answer.results[0] as number),
};

test('another kind of program, and a new version of it for a process that waits', async () => {
  const h = new Home({ kind: list, perform: outside });
  const asked = () => h.questions().map(q => new TextDecoder().decode(q.call.data)).join();
  h.spawn({ process: 'p', program: '["flour","mix"]', entry: 'main', node: 'alpha' });
  await work(h, a, list);
  h.reply('p', 1, { results: [500] });
  const old = h.work('alpha')!;
  const next = list.thaw('["flour","knead","rest"]', new TextEncoder().encode('[500]'));
  const update = () => h.update('p', '["flour","knead","rest"]', next.image());
  update();
  assert.equal(h.admit(a, old), null, 'an offer of the old version is over');
  await work(h, a, list);
  assert.equal(asked(), 'knead');
  assert.throws(() => h.reply('p', 1, { results: [0] }), Refused);
  h.reply('p', 2, { results: [2] });
  assert.throws(update, /waits for request 2/); // it has not heard the last answer
  await work(h, a, list);
  h.reply('p', 3, { results: [3] });
  await work(h, a, list);
  assert.deepEqual(h.describe()[0].results, [500, 2, 3]);
});

test('an update takes back an open question, and does what the new program asks once', async () => {
  let done = 0;
  const h = new Home({ kind: list, perform: call => new TextDecoder().decode(call.data).startsWith('do') ? { results: [++done] } : null });
  h.spawn({ process: 'p', program: '["mix"]', entry: 'main', node: 'alpha' });
  await work(h, a, list);
  const [mix] = h.questions();
  h.update('p', '["do weigh","knead"]', new TextEncoder().encode('[]'));
  assert.throws(() => h.reply('p', mix.id, { results: [1] }), Refused);
  await work(h, a, list);
  assert.equal(done, 1);
  // the same request number as before is another question now
  h.update('p', '["do weigh","rest"]', new TextEncoder().encode('[1]'));
  await work(h, a, list);
  const [rest] = h.questions();
  assert.deepEqual([new TextDecoder().decode(rest.call.data), done], ['rest', 1]);
  assert.throws(() => h.reply('p', rest.id - 1, { results: [1] }), Refused);
  h.reply('p', rest.id, { results: [2] });
  await work(h, a, list);
  assert.deepEqual(h.describe()[0].results, [1, 2]);
});
