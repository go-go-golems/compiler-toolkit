// The home's rules: on every schedule of a small hand-off, and at every place its journal can end.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Home, Process, Refused, identity, planStops, receive, web } from '../src/index.ts';
import type { Message, Reply } from '../src/index.ts';
import { pack } from '../src/wire.ts';

import { DatabaseSync } from 'node:sqlite';
import { assemble } from '../examples/programs.ts';

const alpha = { node: 'alpha', worker: 'a' };
const beta = { node: 'beta', worker: 'b' };
const next = { node: 'alpha', worker: 'a2' };
const plan = planStops(await assemble('print', `(module (import "os" "putc" (func $out (param i32)))
  (func (export "main") (loop $again i32.const 120 call $out br $again)))`));
const TEXT = plan.text;
const initial = JSON.parse(new TextDecoder().decode(Process.start(plan.lower(), web, 'main').freeze()));
const image = (n: number, program = identity(TEXT)) => new TextEncoder().encode(JSON.stringify({ ...initial, program, n }));
const putc = (c: string) => ({ op: 'os.putc', args: [c.charCodeAt(0)], data: new Uint8Array(0) });

/** a home whose process 'p' was run by alpha's worker `a`, has made request 1, and is parked for beta */
function parked(records: object[] = []) {
  const home = new Home({ store: { append: r => void records.push(r), close() {} } }, records.slice());
  if (!records.length) {
    home.spawn({ process: 'p', program: TEXT, entry: 'main', node: 'alpha' });
    home.admit(alpha, home.work('alpha')!);
    home.request(alpha, 'p', 1, 1, putc('x'));
    home.park(alpha, 'p', 1, image(2), 'beta');
  }
  return home;
}

test('only the present owner is heard, and each request is performed once', () => {
  const home = parked();
  const refused = (f: () => unknown, message: RegExp) => assert.throws(f, (e: Error) => e instanceof Refused && message.test(e.message) || assert.fail(String(e)));
  refused(() => home.request(alpha, 'p', 1, 2, putc('y')), /p is parked for beta in generation 1, not yours \(1 on alpha\)/);
  assert.equal(home.work('alpha'), null);
  const offer = home.work('beta')!;
  const job = home.admit(beta, offer)!;
  assert.deepEqual([job.generation, job.image], [2, image(2)]);
  assert.deepEqual(home.admit(beta, offer), job, 'the worker that won hears it again');
  assert.equal(home.admit({ node: 'beta', worker: 'c' }, offer), null);
  refused(() => home.request(alpha, 'p', 1, 2, putc('y')), /generation 2, not yours/);
  refused(() => home.request(alpha, 'p', 2, 2, putc('y')), /running on beta/);
  refused(() => home.request(beta, 'p', 2, 3, putc('y')), /request 3 of p is not its next one, 2/);
  refused(() => home.offer('alpha', 'p', home.describe()[0].revision, 'alpha'), /p is running on beta/);
  for (let k = 0; k < 2; k++) assert.deepEqual(home.request(beta, 'p', 2, 2, putc('y')), { answer: { results: [], print: 'y' } });
  refused(() => home.request(beta, 'p', 2, 2, putc('z')), /request 2 of p was os.putc, and is now os.putc or has other arguments/);
  refused(() => home.request(beta, 'p', 2, 1, putc('x')), /request 1 of p is not its next one, 3/);
  refused(() => home.park(beta, 'p', 2, image(5), 'alpha'), /the image waits for request 5, and p has made 2/);
  refused(() => home.park(beta, 'p', 2, image(3, 'other'), 'alpha'), /another program/);
  home.park(alpha, 'p', 1, image(2), 'gamma'); // a late repetition of the first hand-off
  assert.deepEqual([home.describe()[0].state, home.describe()[0].node], ['running', 'beta']);
  for (let k = 0; k < 2; k++) home.finish(beta, 'p', 2, [0]);
  assert.deepEqual(home.describe().map(p => [p.state, p.output, p.results]), [['done', 'xy', [0]]]);
});

test('a process nobody was admitted to can be taken back, and then its destination cannot have it', () => {
  const home = parked();
  home.offer('alpha', 'p', home.describe()[0].revision, 'alpha');
  assert.equal(home.work('beta'), null);
  assert.equal(home.admit(next, home.work('alpha')!)!.generation, 2);
});

test('a recovered process hears the answers given since its last image, also when that was saved while running', () => {
  const home = parked();
  home.admit(beta, home.work('beta')!);
  for (const n of [2, 3, 4]) home.request(beta, 'p', 2, n, putc(String(n)));
  home.save(beta, 'p', 2, image(4));
  home.request(beta, 'p', 2, 5, putc('5'));
  home.recover('p', 'alpha', 2);
  assert.throws(() => home.request(beta, 'p', 2, 6, putc('!')), Refused);
  assert.throws(() => home.park(beta, 'p', 2, image(6), 'beta'), Refused);
  const { generation, image: from } = home.admit(next, home.work('alpha')!)!;
  assert.deepEqual(from, image(4));
  assert.throws(() => home.request(next, 'p', generation, 3, putc('3')), Refused, 'older than the image: forgotten');
  for (const n of [4, 5, 6]) home.request(next, 'p', generation, n, putc(String(n)));
  assert.equal(home.describe()[0].output, 'x23456');
  home.park(next, 'p', generation, image(7), 'beta');
  assert.equal(home.describe()[0].state, 'parked', 'saving did not count as leaving');
});

// ---------------------------------------------------------------- every schedule
type Worker = { status: 'idle' | 'running' | 'answered' | 'ended' | 'dead'; generation: number };
interface World {
  records: object[];
  workers: Record<string, Worker>;
  net: ({ to: string; message: Message } | { for: string; reply: Reply; asked: string })[];
  lose: number;
  repeat: number;
  crash: number;
  /** how often the operator may give up on a worker that is alive */
  mistake: number;
}
/** Runs every order of events. Worker `w` asks for work, makes request 2, and finishes; alpha may take the process back
 * first; the operator recovers it from a dead worker, or wrongly from a live one. */
function explore(budget: Pick<World, 'lose' | 'repeat' | 'crash' | 'mistake'>) {
  const records: object[] = [];
  parked(records);
  const idle = (): Worker => ({ status: 'idle', generation: 0 });
  const first: World = { records, workers: { a: idle(), b1: idle(), b2: idle() }, net: [], ...budget };
  const node = (w: string) => w[0] === 'a' ? 'alpha' : 'beta';
  const inside = (home: Home) => [...(home as unknown as { processes: Map<string, object> }).processes];
  const key = (s: World) => pack([inside(parked(s.records)), s.workers, s.net.map(pack).sort(), s.lose, s.repeat, s.crash, s.mistake]);
  const seen = new Map([[key(first), first]]), before = new Map<string, string[]>(), queue = [first];
  const done: string[] = [];
  for (const s of queue) {
    const from = key(s), p = parked(s.records).describe()[0];
    assert.ok(p.output === 'x' || p.output === 'xy', p.output);
    const running = Object.values(s.workers).filter(w => w.generation === p.generation && (w.status === 'running' || w.status === 'answered'));
    assert.ok(running.length <= 1, 'one worker at most runs a generation');
    if (p.state === 'done') {
      assert.equal(p.output, 'xy');
      done.push(from);
      continue;
    }
    const step = (change: (t: World) => void) => {
      const t: World = { ...s, records: s.records.slice(), workers: structuredClone(s.workers), net: s.net.slice() };
      change(t);
      const to = key(t);
      (before.get(to) ?? before.set(to, []).get(to)!).push(from);
      if (!seen.has(to)) {
        seen.set(to, t);
        queue.push(t);
      }
    };
    for (const [w, { status, generation }] of Object.entries(s.workers)) {
      const quiet = !s.net.some(m => ('to' in m ? m.to : m.for) === w);
      const say = (message: Message) => quiet && step(t => void t.net.push({ to: w, message }));
      if (status === 'idle') say(['admit', { process: 'p', incarnation: p.incarnation, revision: p.revision }]);
      if (status === 'running') say(['request', 'p', generation, 2, putc('y')]);
      if (status === 'answered') say(['finish', 'p', generation, [], null]);
      if (s.crash && status !== 'dead' && w !== 'a') step(t => { t.crash--; t.workers[w].status = 'dead'; });
    }
    if (p.state === 'parked' && p.node === 'beta') step(t => parked(t.records).offer('alpha', 'p', p.revision, 'alpha'));
    if (p.state === 'running') {
      const dead = s.workers[p.worker!].status === 'dead';
      if (dead || s.mistake) step(t => {
        if (!dead) t.mistake--;
        parked(t.records).recover('p', 'alpha', p.generation);
      });
    }
    s.net.forEach((m, i) => {
      if (s.lose) step(t => { t.lose--; t.net.splice(i, 1); });
      if (s.repeat) step(t => { t.repeat--; t.net.push(m); });
      step(t => {
        t.net.splice(i, 1);
        if ('to' in m) return void t.net.push({ for: m.to, reply: receive(parked(t.records), { node: node(m.to), worker: m.to }, m.message), asked: m.message[0] });
        const w = t.workers[m.for];
        if (w.status === 'dead') return;
        if ('refused' in m.reply) return void (w.status === 'ended' || (w.status = 'idle')); // node.ts looks for other work
        const { ok } = m.reply as { ok: { generation: number } | null };
        // an answer to something already answered is dropped, as message numbers do it
        if (m.asked === 'admit' && w.status === 'idle' && ok) Object.assign(w, { status: 'running', generation: ok.generation });
        if (m.asked === 'request' && w.status === 'running') w.status = 'answered';
        if (m.asked === 'finish' && w.status === 'answered') w.status = 'ended';
      });
    });
  }
  const good = new Set(done);
  for (const q of done) for (const b of before.get(q) ?? []) if (!good.has(b)) { good.add(b); done.push(b); }
  return { states: seen.size, stuck: seen.size - good.size };
}

const budgets = [
  { lose: 0, repeat: 0, crash: 2, mistake: 0 },
  { lose: 1, repeat: 1, crash: 0, mistake: 0 },
  { lose: 1, repeat: 0, crash: 1, mistake: 0 },
  { lose: 0, repeat: 0, crash: 0, mistake: 1 },
];
for (const b of budgets) test(`every schedule with ${Object.entries(b).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ')} writes once and can finish`, t => {
  const { states, stuck } = explore(b);
  t.diagnostic(`${states} states`);
  assert.ok(states > 100);
  assert.equal(stuck, 0);
});

test('a failed insert is never acknowledged and reopening retires the admitted worker', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-courier-'));
  try {
    const path = join(dir, 'journal');
    const home = Home.open(path);
    home.spawn({ process: 'p', program: TEXT, entry: 'main', node: 'alpha' });
    home.admit(alpha, home.work('alpha')!);
    const db = new DatabaseSync(path);
    db.exec("CREATE TRIGGER fail BEFORE INSERT ON decisions BEGIN SELECT RAISE(ABORT, 'injected'); END");
    assert.throws(() => home.request(alpha, 'p', 1, 1, putc('x')), /injected/);
    assert.equal(home.describe()[0].output, '');
    db.exec('DROP TRIGGER fail');
    db.close();
    home.request(alpha, 'p', 1, 1, putc('x'));
    home.close();
    const again = Home.open(path);
    assert.equal(again.describe()[0].state, 'parked');
    assert.throws(() => again.request(alpha, 'p', 1, 1, putc('x')), Refused);
    assert.equal(again.admit(next, again.work('alpha')!)!.replayThrough, 1);
    again.request(next, 'p', 2, 1, putc('x'));
    assert.equal(again.describe()[0].output, 'x');
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
