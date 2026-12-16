import assert from 'node:assert/strict';
import { test } from 'node:test';
import { World, type Code } from '../src/index.ts';
import type { Activation } from '../src/world/backend.ts';
import { header, type FunctionSites, type NativeFunction, type NativePoint } from '../src/world/native-abi.ts';
import { transferAt, type Inputs } from '../src/world/native-transfer.ts';
import { frameLayout, pack, publish } from '../src/world/native-frame.ts';

// Model the final part of a call. Packet zero already belongs to the caller.
// The second packet is built here, after binding another lexical variable.
function fixture() {
  const world = new World();
  const span = { file: 'fixture', start: 0, end: 1 };
  const name = world.cl('LIST');
  const code: Code = {
    required: [3], optional: [4], allowOtherKeys: false, captures: [1],
    instructions: [
      { op: 'bind', ids: [2], span },
      { op: 'function', name, span },
      { op: 'literal', index: 0, span },
      { op: 'literal', index: 1, span },
      { op: 'values', count: 3, span },
      { op: 'mvCall', count: 1, span },
      { op: 'done', span },
    ],
  };
  const points = new Map<number, NativePoint>();
  [2, 1, 2, 3, 4, 2, 1].forEach((depth, pc) => points.set(pc, {
    pc, depth, normal: pc === 6 ? [] : [pc + 1], nonlocal: [], active: pc === 0 ? [1] : [1, 2],
    live: [], effect: pc === 1 ? 'guarded' : pc >= 5 ? 'service' : 'direct',
  }));
  const flow: NativeFunction = { id: 0, resumes: [0, 2, 6], points };
  const layout = frameLayout(code, flow);
  const fn: FunctionSites = { ...flow, layout, calls: new Map() };
  const data = new BigInt64Array(layout.words).fill(98n);
  const original = [world.t, world.nil, 0n, 2n, 4n];
  const frame: Activation = { pc: 0, args: new Map([[3, world.nil]]), slots: new Map([[1, world.t]]),
    locals: [], stack: [original, [2n]] };
  const inputs: Inputs = {
    args: [...layout.args], locals: [[1, layout.locals.get(1)!]], functions: [...layout.functions],
    packets: [[0, layout.packets[0].offset + 1], [1, layout.packets[1].offset + 1]],
  };
  const words = pack(world, { resolve: () => undefined, matches: () => false }, layout, inputs, frame, data);
  return { world, name, fn, layout, data, original, frame, words };
}

test('layout separates suppliedness, opaque packet tails, lexical writes and raw metadata', () => {
  const { world, name, fn, layout, data, frame, original, words } = fixture();
  assert.deepEqual(layout.packets.map(x => x.capacity), [1, 3, 1, 1]);
  assert.equal(words, 4); // supplied NIL, capture and two primary values
  assert.equal(data[layout.args.get(3)! + 1], 1n);
  assert.equal(data[layout.args.get(4)! + 1], 0n);
  assert.equal(data[layout.functions.get(name)!], 0n);
  assert.equal(data[layout.locals.get(1)! + 1], 0n);
  assert.equal(data[layout.packets[0].offset], -1n);
  data[header.exit] = 5n;
  data[header.steps] = 5n;
  data.set([0n, 1n], layout.locals.get(2)!);
  data.set([3n, 8n, world.nil, -2n], layout.packets[1].offset);
  const req = publish(world, fn, frame, data, words);
  assert.deepEqual(req, { pc: 5, invoked: true, steps: 5, fast: 0, misses: 0, kernel: 0, wordsIn: 4, wordsOut: 4 });
  assert.equal(frame.stack[0], original);
  assert.deepEqual(frame.stack[1], [8n, world.nil, -2n]);
  assert.deepEqual(frame.locals, [2]);
  assert.equal(frame.slots.get(2), 0n);

  // No stale writes from the previous region. A zero-value packet has a NIL
  // primary for a potential projection but still contains no values.
  const empty: bigint[] = [];
  const done = { ...frame, pc: 6, stack: [empty] };
  pack(world, { resolve: () => undefined, matches: () => false }, layout, {
    args: [], locals: [], functions: [], packets: [[0, layout.packets[0].offset + 1]],
  }, done, data);
  assert.equal(data[layout.packets[0].offset + 1], world.nil);
  data[header.exit] = 6n;
  assert.equal(publish(world, fn, done, data, 0).wordsOut, 0);
  assert.equal(done.stack[0], empty);
  assert.deepEqual(done.locals, [2]);
});

test('the native frame rejects a bad resume, direct exit, missing binding, invalid word or overfull packet', () => {
  const { world, fn, layout, data, frame, words } = fixture();
  const send = () => publish(world, fn, frame, data, words);
  assert.throws(() => transferAt(new Map(), { ...frame, pc: 3 }), /resume point/);
  assert.throws(send, /service point/);
  data[header.exit] = 2n;
  assert.throws(send, /service point/);
  data[header.exit] = 5n;
  assert.throws(send, /lexical write/);
  data.set([-1n, 1n], layout.locals.get(2)!);
  assert.throws(send, /unknown heap handle/);
  data.set([0n, 1n], layout.locals.get(2)!);
  data[layout.packets[1].offset] = 4n;
  assert.throws(send, /packet width/);
});
