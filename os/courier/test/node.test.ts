// Whole runs: programs spread over nodes whose messages get lost, repeated and delayed, and whose workers die.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Home, native, persistent, planStops, receive, serve, web } from '../src/index.ts';
import type { Message, NodeOptions, Reply, Send } from '../src/index.ts';
import { NO_NATIVE } from '@go-go-golems/ctk-run/instance';
import { assemble, tree, wat } from '../examples/programs.ts';
import { LOG } from './guests.ts';

const files = { '/home/ada/log.txt': new TextEncoder().encode(LOG) };
const WC = planStops(await wat('wc.wat')).text, TREE = planStops(tree()).text;
const OUTPUT = '........\n12 244\n';
/** wc's requests: open, 9 reads, 8 dots, close, and 8 characters of "\n12 244\n" */
const REQUESTS = 27;

function rng(seed: number) {
  let s = seed | 1;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d);
    s ^= s >>> 12;
    return (s >>> 1) / 2 ** 31;
  };
}
/** a channel that loses, repeats and delays messages, both ways */
const faulty = (home: Home, node: string, random: () => number): Send => message => new Promise<Reply>(resolve => {
  const deliver = () => {
    const reply = receive(home, { node, worker: node }, message);
    if (random() > 0.15) setTimeout(resolve, random() * 3, reply);
  };
  if (random() > 0.15) setTimeout(deliver, random() * 3);
  if (random() < 0.15) setTimeout(deliver, random() * 12);
});
const finished = (home: Home) => home.describe().every(p => p.state === 'done');
const start = (home: Home, name: string, options: Partial<NodeOptions> = {}, send: Send = async m => receive(home, { node: name, worker: name }, m)) =>
  serve(persistent(send, 8), { open: web, more: () => !finished(home), idle: 1, ...options });

test('two processes on three nodes, over channels that lose, repeat and delay: each request happens once', async () => {
  const names = ['alpha', 'beta', 'gamma'];
  for (let seed = 1; seed <= 6; seed++) {
    const random = rng(seed * 104729);
    const home = new Home({ files, place: (_, n) => n % 3 === 0 ? names[(n / 3) % 3] : undefined });
    home.spawn({ process: 'wc', program: WC, entry: '_start', node: 'alpha' });
    home.spawn({ process: 'tree', program: TREE, entry: 'tree', args: [4], node: 'beta' });
    await Promise.all(names.map(name => start(home, name, { saveEvery: 4 }, faulty(home, name, random))));
    const [wc, tree] = home.describe();
    assert.deepEqual([wc.output, wc.n, wc.results, wc.trap], [OUTPUT, REQUESTS, [], null], `seed ${seed}`);
    // an inner node of depth d adds d times its answer 10d; a leaf, at depth 0, answers 0
    assert.deepEqual([tree.n, tree.results], [2 ** 5 - 1, [4 * 40 + 2 * 3 * 30 + 4 * 2 * 20 + 8 * 1 * 10]]);
    // every third request sends them on; tree starts where its first move would take it
    assert.deepEqual([wc.generation, tree.generation], [10, 10]);
  }
});

class Killed extends Error {}
for (const saveEvery of [Infinity, 5]) test(`a worker that dies at any message is replaced, and nothing happens twice (${saveEvery === Infinity ? 'never saved' : `saved every ${saveEvery} requests`})`, async () => {
  let last = 0;
  for (let k = 1; ; k++) for (const heard of [false, true]) {
    const home = new Home({ files });
    home.spawn({ process: 'wc', program: WC, entry: '_start', node: 'alpha' });
    let messages = 0, dead = false;
    // the k-th message does, or does not, reach the home before alpha's worker dies
    const mortal: Send = async (message: Message) => {
      if (dead || ++messages === k) {
        if (!dead && heard) receive(home, { node: 'alpha', worker: 'alpha' }, message);
        dead = true;
        throw new Killed();
      }
      return receive(home, { node: 'alpha', worker: 'alpha' }, message);
    };
    await start(home, 'alpha', { saveEvery }, mortal).catch(e => assert.ok(e instanceof Killed, e));
    if (!dead) {
      assert.ok(last > REQUESTS, `${last} messages`);
      return;
    }
    last = k;
    const { state, generation, revision } = home.describe()[0];
    if (state === 'running') home.recover('wc', 'beta', generation);
    else if (state === 'parked') home.offer('alpha', 'wc', revision, 'beta');
    await start(home, 'beta');
    const [wc] = home.describe();
    assert.deepEqual([wc.state, wc.output, wc.n, wc.trap], ['done', OUTPUT, REQUESTS, null], `killed at message ${k}, ${heard ? 'heard' : 'lost'}`);
  }
});

test('a home that stops after any decision continues from its journal, while the program moves and is saved', async () => {
  const names = ['alpha', 'beta'], place = (_: string, n: number) => n % 3 === 0 ? names[(n / 3) % 2] : undefined;
  const nodes = (home: Home) => Promise.all(names.map(name => start(home, name, { saveEvery: 2 })));
  const records: object[] = [];
  const first = new Home({ files, place, store: { append: r => void records.push(r), close() {} } });
  first.spawn({ process: 'wc', program: WC, entry: '_start', node: 'alpha' });
  await nodes(first);
  const kinds = new Set(records.map(r => (r as { t: string }).t));
  assert.deepEqual([...kinds].sort(), ['admit', 'finish', 'park', 'perform', 'save', 'spawn']);
  for (let cut = 1; cut < records.length; cut++) for (const to of names) {
    const home = new Home({ files, place }, records.slice(0, cut));
    if (home.describe()[0].state === 'running') home.recover('wc', to, home.describe()[0].generation);
    await nodes(home);
    home.close();
    const [wc] = home.describe();
    assert.deepEqual([wc.output, wc.n, wc.results, wc.trap], [OUTPUT, REQUESTS, [], null], `after ${cut} records, on ${to}`);
  }
});

test('a process that does not repeat itself is ended, with the difference', async () => {
  const records: any[] = [];
  const first = new Home({ files, store: { append: r => void records.push(r), close() {} } });
  first.spawn({ process: 'wc', program: WC, entry: '_start', node: 'alpha' });
  await start(first, 'alpha');
  const cut = structuredClone(records.slice(0, 6));
  cut[3].call.args = [1, 2, 3];
  const home = new Home({ files }, cut);
  home.recover('wc', 'alpha', home.describe()[0].generation);
  await start(home, 'alpha');
  assert.match(home.describe()[0].trap!, /request 2 of wc was os.read, and is now os.read or has other arguments/);
});

test('a program moves between native code and WebAssembly at every request', { skip: NO_NATIVE }, async () => {
  const home = new Home({ files, place: (_, n) => n % 2 ? 'web' : 'native' });
  home.spawn({ process: 'wc', program: WC, entry: '_start', node: 'native' });
  await Promise.all([start(home, 'native', { open: native }), start(home, 'web')]);
  const [wc] = home.describe();
  // admitted once at first, and once after each request
  assert.deepEqual([wc.output, wc.n, wc.generation], [OUTPUT, REQUESTS, REQUESTS + 1]);
});

test('a broken channel ends the question, and silence repeats it', async () => {
  let asked = 0;
  const broken = persistent(async () => { asked++; throw new Error('gone'); }, 1);
  await assert.rejects(broken(['work']), /gone/);
  await new Promise(done => setTimeout(done, 10));
  assert.equal(asked, 1);
  const deaf = persistent(() => ++asked < 4 ? new Promise(() => {}) : Promise.resolve({ ok: null }), 1);
  assert.equal(await deaf(['work']), null);
  assert.equal(asked, 4);
});

test('an unknown entry and a guest trap, end with the reason', async () => {
  const home = new Home();
  home.spawn({ process: 'deep', program: TREE, entry: 'tree', args: [-1], node: 'alpha' });
  home.spawn({ process: 'entry', program: TREE, entry: 'bush', node: 'alpha' });
  await start(home, 'alpha');
  const [deep, entry] = home.describe();
  assert.match(deep.trap!, /call stack/i);
  assert.match(entry.trap!, /no export bush/);
});

test('a path is only a name: what every object has is no file', async () => {
  const open = (path: string) => `(module (import "os" "open" (func $open (param i32 i32) (result i32))) (memory 1) (data (i32.const 0) "${path}")
    (func (export "open") (result i32) (call $open (i32.const 0) (i32.const ${path.length}))))`;
  const home = new Home({ files });
  for (const path of ['constructor', '__proto__', '/home/ada/log.txt'])
    home.spawn({ process: path, program: planStops(await assemble(path, open(path))).text, entry: 'open', node: 'alpha' });
  await start(home, 'alpha');
  assert.deepEqual(home.describe().map(p => [p.results, p.trap]), [[[-2], null], [[-2], null], [[3], null]]);
});
