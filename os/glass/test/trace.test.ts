import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capture } from '../src/record.ts';
import { Trace } from '../src/trace.ts';
import { pack, unpack } from '@go-go-golems/ctk-courier/replay';

const [tree, wc] = await capture();
const recursive = new Trace(tree);
const reader = new Trace(wc);

test('a nested stop keeps callers and the reply belongs to the innermost frame', () => {
  const { state } = recursive.inspect(recursive.original, 2);
  assert.deepEqual(state.frames.map(f => f.site.kind), ['call', 'call', 'request']);
  assert.deepEqual(state.frames[2].values, [1, 0]);
  assert.deepEqual(recursive.original.results, [210]);
  assert.equal(recursive.original.stops[3].saved, 'park');
  assert.deepEqual(recursive.original.stops[4].owner, { node: 'beta', worker: 'beta-worker', generation: 2 });
});

test('resuming every suspended tree image reproduces the same suffix and result', () => {
  for (const { n } of recursive.original.stops) {
    assert.deepEqual(recursive.resume(n), recursive.original);
  }
});

test('a fork resumes with one new i32 and leaves both the journal and original intact', () => {
  const before = pack(tree);
  const fork = recursive.resume(2, 25);
  assert.deepEqual(fork.results, [225]);
  assert.equal(fork.stops[1].owner, undefined);
  assert.equal(fork.stops[2].answer!.results[0], 0);
  assert.deepEqual(recursive.resume(2).results, [210]);
  assert.equal(pack(tree), before);
  assert.throws(() => recursive.resume(2, 2 ** 31), /signed i32/);
});

test('word count replays recorded bytes, file cursors, console and close', () => {
  const { state, handles, output } = reader.inspect(reader.original, 3);
  assert.equal(handles.get(3)?.at, 32);
  assert.equal(output, '');
  assert.deepEqual(state.memory.slice(256, 288), reader.original.stops[1].answer!.data);
  const run = reader.resume(3);
  assert.deepEqual(run.results, []);
  assert.equal(run.stops.map(s => s.answer!.print).join(''), '........\n12 244\n');
  assert.equal(reader.inspect(run, run.stops.length).handles.size, 0);
});

test('early EOF stops at the first different call, before its recorded effect', () => {
  const branch = reader.resume(2, 0);
  assert.match(branch.reason!, /Request 3 differs/);
  assert.equal(branch.stops.length, 3);
  assert.equal(branch.stops[2].call.op, 'os.close');
  assert.equal(branch.stops[2].answer, undefined);
  assert.equal(reader.inspect(branch, 3).output, '');
  assert.equal(reader.inspect(branch, 3).handles.get(3)?.at, 0);
});

test('matching the operation and arguments alone cannot authorize a different payload', () => {
  const changed: typeof wc = unpack(pack(wc));
  const first = changed.events.find(row => row.t === 'perform')!;
  first.call.data[0] ^= 1;
  const trace = new Trace(changed);
  assert.match(trace.original.reason!, /Request 1 differs/);
  assert.equal(trace.original.stops[0].answer, undefined);
});

test('a partial journal exposes the next unanswered request without inventing a reply', () => {
  const cut = tree.events.findIndex(e => e.t === 'perform' && e.n === 2);
  const trace = new Trace({ ...tree, events: tree.events.slice(0, cut) });
  assert.match(trace.original.reason!, /No recorded reply for request 2/);
  assert.equal(trace.original.stops.length, 2);
  assert.throws(() => trace.resume(2), /recorded reply/);
});

test('a bad final result is distinct from successful replay', () => {
  const changed: typeof tree = unpack(pack(tree));
  changed.events.find(row => row.t === 'finish')!.results = [0];
  assert.match(new Trace(changed).original.reason!, /Result differs/);
});

test('a different saved frame stops replay even if the next call still matches', () => {
  const changed: typeof tree = unpack(pack(tree));
  const parked = changed.events.find(row => row.t === 'park')!;
  const image = JSON.parse(new TextDecoder().decode(parked.image));
  image.frames[0][1] += 1;
  parked.image = new TextEncoder().encode(JSON.stringify(image));
  const run = new Trace(changed).original;
  assert.match(run.reason!, /Saved state differs at request 4/);
  assert.equal(run.stops.length, 4);
  assert.equal(run.stops[3].answer, undefined);
  assert.deepEqual(recursive.resume(4).results, [210]);
});
