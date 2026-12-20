// The real home, on every schedule of a short run: every order in which messages are sent, heard, lost and repeated,
// nodes go, processes are handed back, and an operator gives up a worker that was alive. The workers here follow
// node.ts's protocol without a guest.
//
// A process prints a, b and c and returns. It is saved or not after each, and placed on beta after the first request and
// on alpha after the second. `n` is the request its worker is at; an image is nothing more here.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Home, receive } from '../src/index.ts';
import type { Message, Reply } from '../src/index.ts';
import { pack } from '../src/wire.ts';
import { TEXT, image, putc } from './messages.ts';

const LETTERS = 'abc';
interface Worker {
  status: 'idle' | 'running' | 'saving' | 'leaving' | 'dead';
  generation: number;
  n: number;
  /** where it goes, when leaving */
  to: string;
}
type Packet = { to: string; message: Message } | { for: string; reply: Reply; asked: string };
interface World {
  home: Home;
  workers: Record<string, Worker>;
  net: Packet[];
  lose: number;
  repeat: number;
  /** nodes that may go */
  crash: number;
  /** how often the operator may give up on a worker that is alive */
  mistake: number;
  /** how often a process may be handed back before it is admitted */
  back: number;
}
const inside = (home: Home) => (home as unknown as { processes: Map<string, object> }).processes;
/** Runs every order of events: each message sent, heard, lost or repeated; each node gone; each choice of the operator. */
function explore(budget: Pick<World, 'lose' | 'repeat' | 'crash' | 'mistake' | 'back'>, nodes: string[]) {
  const make = (workers: World['workers'], from?: Home): Home => {
    const alive = nodes.filter(n => workers[n].status !== 'dead');
    const home = new Home({ place: (_, n) => alive.includes(['alpha', 'beta', 'alpha'][n]) ? ['alpha', 'beta', 'alpha'][n] : undefined });
    if (from) for (const [k, p] of inside(from)) inside(home).set(k, structuredClone(p));
    else home.spawn({ process: 'p', program: TEXT, entry: 'main', node: 'alpha' });
    return home;
  };
  const idle = (): Worker => ({ status: 'idle', generation: 0, n: 0, to: '' });
  const workers = Object.fromEntries(nodes.map(n => [n, idle()]));
  const first: World = { home: make(workers), workers, net: [], ...budget };
  const key = ({ home, net, ...s }: World) => pack([[...inside(home)], net.map(pack).sort(), s]);
  const seen = new Set([key(first)]), before = new Map<string, string[]>(), queue = [{ s: first, from: key(first) }];
  const done: string[] = [];
  for (const { s, from } of queue) {
    const [p] = s.home.describe();
    assert.ok(LETTERS.startsWith(p.output), p.output);
    assert.ok(Object.values(s.workers).filter(w => w.generation === p.generation && ['running', 'saving', 'leaving'].includes(w.status)).length <= 1, 'one worker at most has a generation');
    if (p.state === 'done') {
      assert.deepEqual([p.output, p.trap], [LETTERS, null]);
      done.push(from);
      continue;
    }
    const step = (change: (t: World) => void) => {
      const t: World = { ...s, workers: structuredClone(s.workers), net: s.net.slice() };
      t.home = make(t.workers, s.home);
      change(t);
      const to = key(t);
      (before.get(to) ?? before.set(to, []).get(to)!).push(from);
      if (!seen.has(to)) {
        seen.add(to);
        queue.push({ s: t, from: to });
      }
    };
    const alive = nodes.filter(n => s.workers[n].status !== 'dead');
    for (const node of alive) {
      const { status, generation, n, to } = s.workers[node];
      if (!s.net.some(m => ('to' in m ? m.to : m.for) === node)) step(t => void t.net.push({ to: node, message:
        status === 'idle' ? ['work', node]
        : status === 'saving' ? ['save', 'p', generation, image(n)]
        : status === 'leaving' ? ['park', 'p', generation, image(n), to]
        : n > LETTERS.length ? ['finish', 'p', generation, [], null]
        : ['request', 'p', generation, n, putc(LETTERS[n - 1])] }));
      if (s.crash && alive.length > 1) step(t => { t.crash--; t.workers[node] = { ...idle(), status: 'dead' }; });
    }
    if (p.state === 'parked' && p.node === 'beta' && s.back) step(t => { t.back--; t.home.offer('beta', 'p', 'alpha'); });
    if (!alive.includes(p.node)) step(t => void t.home.relocate(alive));
    if (p.state === 'running' && s.mistake) for (const node of alive) step(t => { t.mistake--; t.home.recover('p', node); });
    s.net.forEach((m, i) => {
      if (s.lose) step(t => { t.lose--; t.net.splice(i, 1); });
      if (s.repeat) step(t => { t.repeat--; t.net.push(m); });
      const hear = (save: boolean) => step(t => {
        t.net.splice(i, 1);
        if ('to' in m) {
          const reply = receive(t.home, m.to, m.message);
          if (!('ok' in reply) || reply.ok !== null || m.message[0] !== 'work') t.net.push({ for: m.to, reply, asked: pack(m.message) }); // no work: it asks again
          return;
        }
        const w = t.workers[m.for];
        // what it would ask now: an answer to anything else comes late, and message numbers have it dropped
        const asks = w.status === 'idle' ? '["work"' : w.status === 'saving' ? `["save","p",${w.generation}` : w.status === 'leaving' ? `["park","p",${w.generation}` : w.n > LETTERS.length ? `["finish","p",${w.generation}` : `["request","p",${w.generation},${w.n}`;
        if (w.status === 'dead' || !m.asked.startsWith(`${asks},`)) return;
        if ('error' in m.reply) assert.fail(m.reply.error);
        if ('refused' in m.reply || w.status === 'leaving') return void (t.workers[m.for] = idle());
        const ok = m.reply.ok as any;
        if (w.status === 'idle') {
          if (ok) Object.assign(w, { status: 'running', generation: ok.generation, n: ok.image ? JSON.parse(new TextDecoder().decode(ok.image)).n : 1 });
        } else if (w.status === 'saving') w.status = 'running';
        else if (w.n > LETTERS.length) t.workers[m.for] = idle();
        else if (ok.move) Object.assign(w, { status: 'leaving', to: ok.move });
        else Object.assign(w, { n: w.n + 1, status: save && w.n < LETTERS.length ? 'saving' : 'running' });
      });
      hear(false);
      if ('for' in m && m.asked.startsWith('["request"')) hear(true);
    });
  }
  const good = new Set(done);
  for (const q of done) for (const b of before.get(q) ?? []) if (!good.has(b)) { good.add(b); done.push(b); }
  return { states: seen.size, stuck: seen.size - good.size };
}

const none = { lose: 0, repeat: 0, crash: 0, mistake: 0, back: 0 }, two = ['alpha', 'beta'], three = ['alpha', 'beta', 'gamma'];
for (const [b, nodes] of [
  [{ ...none, crash: 2 }, three],
  [{ ...none, crash: 1, mistake: 1 }, two],
  [{ ...none, crash: 1, lose: 1 }, two],
  [{ ...none, crash: 1, back: 1 }, two],
  [{ ...none, mistake: 2 }, two],
  [{ ...none, lose: 1, repeat: 1 }, two],
] as const) test(`every schedule on ${nodes.length} nodes with ${Object.entries(b).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ')} prints once and can finish`, t => {
  const { states, stuck } = explore(b, [...nodes]);
  t.diagnostic(`${states} states`);
  assert.ok(states > 100);
  assert.equal(stuck, 0);
});
