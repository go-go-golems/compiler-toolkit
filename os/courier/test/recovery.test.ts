import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Home, Refused, Scheduler, inspect, persistent, planStops, receive, serve, web } from '../src/index.ts';
import type { Message, Worker } from '../src/index.ts';
import { assemble, wat } from '../examples/programs.ts';

const a = { node: 'alpha', worker: 'a' }, b = { node: 'beta', worker: 'b' };
const letters = planStops(await assemble('letters', `(module
  (import "os" "putc" (func $out (param i32)))
  (func (export "main") ${[65, 66, 67, 68, 69].map(n => `i32.const ${n} call $out`).join(' ')}))`));
const spawn = (h: Home) => h.spawn({ process: 'p', program: letters.text, node: 'alpha', entry: 'main' });
const policy = { place: (_: string, n: number) => n === 3 ? 'beta' : undefined };
const putc = (n: number) => ({ op: 'os.putc', args: [64 + n], data: new Uint8Array(0) });
function run(h: Home, owner: Worker, saveEvery?: number, after?: (m: Message) => void) {
  return serve(persistent(async m => {
    const answer = receive(h, owner, m);
    after?.(m);
    return answer;
  }, 1000), { open: web, saveEvery, more: () => {
    const [p] = h.describe();
    return p.state !== 'done' && p.node === owner.node;
  } });
}

test('commit D, lose its acknowledgement, replay C and D across restart and checkpoint after catch-up', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'courier-'));
  try {
    const file = join(dir, 'decisions');
    const h = Home.open(file, policy);
    spawn(h);
    await run(h, a);
    await assert.rejects(run(h, b, undefined, m => {
      if (m[0] === 'request' && m[3] === 4) throw new Error('disconnect');
    }), /disconnect/);
    assert.equal(h.describe()[0].state, 'running');
    assert.equal(h.describe()[0].output, 'ABCD');
    h.close();
    const restart = Home.open(file, { ...policy, scheduler: new Scheduler(['alpha']) });
    const history = restart.history('p');
    const guest = letters.lower();
    for (let i = 0; i < 2; i++) assert.deepEqual(inspect(guest, web, history).request, { n: 5, op: 'os.putc', args: [69] });
    history.image!.fill(0);
    assert.equal(restart.describe()[0].output, 'ABCD');
    const saved: number[] = [];
    await run(restart, { ...a, worker: 'fresh' }, 1, m => {
      if (m[0] === 'save') saved.push(JSON.parse(new TextDecoder().decode(m[3])).n);
    });
    assert.deepEqual(saved, [5]);
    const [p] = restart.describe();
    assert.deepEqual([p.output, p.n, p.generation, p.trap], ['ABCDE', 5, 3, null]);
    restart.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a delayed save cannot roll back the image after its answers have been discarded', async () => {
  const records: object[] = [];
  const h = new Home({ store: { append: r => void records.push(r), close() {} } });
  spawn(h);
  let first: Uint8Array | undefined;
  await assert.rejects(run(h, a, 1, m => {
    if (m[0] !== 'save') return;
    if (!first) { first = m[3]; return; }
    // Save 2, print B, save 3, then redeliver the save for 2.
    const count = records.length;
    h.save(a, 'p', 1, first);
    h.save(a, 'p', 1, m[3]);
    assert.equal(records.length, count);
    assert.throws(() => h.park(a, 'p', 1, first!, b.node), Refused);
    assert.equal(inspect(letters.lower(), web, h.history('p')).request?.n, 3);
    throw new Error('disconnect');
  }), /disconnect/);
  h.close();
  // A previously written journal can already contain the late duplicate.
  const restart = new Home({}, [...records, { t: 'save', process: 'p', image: first, n: 2 }]);
  try {
    assert.equal(inspect(letters.lower(), web, restart.history('p')).request?.n, 3);
    restart.recover('p', b.node, 1);
    await run(restart, b);
    assert.equal(restart.describe()[0].output, 'ABCDE');
  } finally { restart.close(); }
});

test('a worker can reconnect before its predecessor departs', async () => {
  const h = new Home({ scheduler: new Scheduler([]) });
  const fresh = { node: a.node, worker: 'new' };
  try {
    h.arrive(a);
    spawn(h);
    h.admit(a, h.work(a.node)!);
    h.request(a, 'p', 1, 1, putc(1));
    h.arrive(a);
    assert.equal(h.describe()[0].state, 'running');
    h.arrive(fresh);
    assert.ok(h.work(fresh.node));
    assert.throws(() => h.request(a, 'p', 1, 2, putc(2)), Refused);
    h.depart(a);
    assert.ok(h.work(fresh.node));
    await run(h, fresh);
    const [p] = h.describe();
    assert.deepEqual([p.generation, p.output, p.state], [2, 'ABCDE', 'done']);
  } finally { h.close(); }
});

test('a departure between recommendation and park cannot strand the owner', async () => {
  const h = new Home({ ...policy, scheduler: new Scheduler(['alpha', 'beta']) });
  spawn(h);
  let left = false;
  await run(h, a, undefined, m => {
    if (!left && m[0] === 'request' && m[3] === 3) {
      left = true;
      h.depart(b);
    }
    if (m[0] === 'park') assert.equal(h.describe()[0].node, 'alpha');
  });
  assert.equal(h.describe()[0].output, 'ABCDE');
  assert.equal(h.describe()[0].generation, 2);
  h.close();
});

test('a stale offer and a different worker on the same node confer no authority', () => {
  const h = new Home();
  spawn(h);
  const old = h.work('alpha')!;
  h.offer('alpha', 'p', old.revision, 'beta');
  h.offer('beta', 'p', h.work('beta')!.revision, 'alpha');
  assert.equal(h.admit(a, old), null);
  const offer = h.work('alpha')!;
  const job = h.admit(a, offer);
  const intruder = { ...a, worker: 'second' };
  assert.equal(h.admit(intruder, offer), null);
  assert.deepEqual(h.admit(a, offer), job);
  assert.throws(() => h.request(intruder, 'p', 1, 1, putc(1)), Refused);
  h.recover('p', 'beta', 1);
  h.admit(b, h.work('beta')!);
  h.recover('p', 'alpha', 1);
  assert.equal(h.describe()[0].worker, 'b');
  h.close();
});

test('repeated admission delivery starts just one local activation', async () => {
  const h = new Home();
  spawn(h);
  let opened = 0, admissions = 0;
  const offer = h.work('alpha')!;
  const job = h.admit(a, offer);
  await serve(async m => {
    if (m[0] === 'work') return offer;
    if (m[0] === 'admit') { admissions++; return job; }
    const reply = receive(h, a, m);
    if ('ok' in reply) return reply.ok;
    throw new Error('unexpected refusal');
  }, { open: p => { opened++; return web(p); }, more: () => admissions < 2 });
  assert.equal(opened, 1);
  assert.equal(h.describe()[0].output, 'ABCDE');
  h.close();
});

test('a missing read destination traps before the cursor is committed', async () => {
  const h = new Home({ files: { x: Uint8Array.of(1) } });
  const program = planStops(await assemble('bad read', `(module
    (import "os" "open" (func $open (param i32 i32) (result i32)))
    (import "os" "read" (func $read (param i32 i32 i32) (result i32)))
    (memory 1) (data (i32.const 0) "x")
    (func (export "main") i32.const 0 i32.const 1 call $open
      i32.const 65536 i32.const 1 call $read drop))`)).text;
  h.spawn({ process: 'p', node: 'alpha', program, entry: 'main' });
  await run(h, a);
  assert.equal(h.describe()[0].n, 1);
  assert.match(h.describe()[0].trap!, /outside/);
  h.close();
});

test('a read reply and its checkpoint are detached and the file set is pinned', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'courier-'));
  try {
    const path = join(dir, 'db');
    const bytes = Uint8Array.of(1, 2, 3);
    const h = Home.open(path, { files: { x: bytes } });
    const program = planStops(await wat('wc.wat')).text;
    h.spawn({ process: 'p', node: 'alpha', program, entry: '_start' });
    h.admit(a, h.work('alpha')!);
    bytes[0] = 9;
    const { answer } = h.request(a, 'p', 1, 1, { op: 'os.open', args: [0, 1], data: Uint8Array.of(120) });
    assert.equal(answer!.handles![3]!.right, 'read');
    const read = { op: 'os.read', args: [3, 0, 1], data: new Uint8Array() };
    h.request(a, 'p', 1, 2, read).answer!.data![0] = 7;
    h.close();
    assert.throws(() => Home.open(path, { files: { x: bytes } }), /file set changed/);
    bytes[0] = 1;
    const reopened = Home.open(path, { files: { x: bytes } });
    reopened.admit(a, reopened.work('alpha')!);
    assert.equal(reopened.request(a, 'p', 2, 2, read).answer!.data![0], 1);
    assert.equal(reopened.request(a, 'p', 2, 3, read).answer!.data![0], 2);
    reopened.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
