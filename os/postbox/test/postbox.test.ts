import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, inspect } from '../src/index.ts';
import { file } from '../src/file.ts';

test('ordered declarations drive static session checks and independent descriptions', () => {
  assert.deepEqual(file.describe().map(m => m.tag), [1, 2, 3, 4]);
  file.describe()[0].params[0].type = 'Bytes';
  assert.equal(file.describe()[0].params[0].type, 'U32');
  assert.match(file.diagram(), /close \/ Closed --> Closed/);
  assert.equal(file.check(['write', 'seek', 'read', 'close']), 'Closed');
  assert.throws(() => file.check(['close', 'read']), /after close/);
  assert.throws(() => file.check(['remove']), /Unknown method/);
  assert.throws(() => compile('service F { a() -> Unit a() -> Closed }'), /Repeated name a at offset 24/);
  assert.throws(() => compile('service F { a(x: U32,x: Bytes) -> U32 }'), /Repeated name x/);
  assert.throws(() => compile('service F { a(x: Unit) -> U32 }'), /Expected Bytes, U32 or U64/);
  assert.throws(() => compile('service F { a() ->'), /at offset 18/);
});

test('File across a transport, including a precise 64-bit seek and a terminal reply', async () => {
  const frames: number[][] = [];
  let reads = 0;
  const serve = file.server({
    read(n) { reads++; assert.equal(n, 3); return Uint8Array.of(99, 97, 116); },
    write(bytes) { assert.deepEqual(bytes, Uint8Array.of(99, 97, 116)); return 3; },
    seek(offset) { assert.equal(offset, 9007199254740993n); },
    close() {},
  });
  const client = file.client(request => { frames.push([...request]); return serve(request); });
  const bytes = Uint8Array.of(99, 97, 116);
  assert.equal(await client.write(bytes), 3);
  await client.seek(9007199254740993n);
  assert.deepEqual(await client.read(3), bytes);
  assert.deepEqual(frames[2], [1, 0, 0, 0, 3, 0, 0, 0]);
  await client.close();
  await assert.rejects(client.read(3), /Closed/);
  await assert.rejects(serve(Uint8Array.from(frames[2])), /Closed/);
  assert.equal(reads, 1);
  assert.equal(frames.length, 4);
  assert.deepEqual(client[inspect](), serve[inspect]());
});

test('validate the entire request before dispatch, even from a sliced buffer', async () => {
  const p = compile('service Log { add(data: Bytes) -> Unit }');
  let calls = 0;
  const serve = p.server({ add(bytes) {
    calls++;
    assert.ok(bytes instanceof Uint8Array);
    bytes[0] = 0;
  } });
  for (const bad of [[1], [2, 0, 0, 0], [1, 0, 0, 0, 255, 255, 255, 255], [1, 0, 0, 0, 0, 0, 0, 0, 7]])
    await assert.rejects(serve(Uint8Array.from(bad)), /Truncated|Unknown request|Trailing/);
  assert.equal(calls, 0);
  const request = Buffer.from([99, 1, 0, 0, 0, 1, 0, 0, 0, 42]).subarray(1);
  await serve(request);
  assert.equal(request[8], 42);
  assert.equal(calls, 1);
});

test('multiple fields, empty bytes, scalar bounds and authored method names', async () => {
  const p = compile('service Mixed { __proto__(x: U32, y: Bytes, z: U64) -> U64 }');
  const serve = p.server({ ['__proto__'](x, y, z) {
    assert.equal(x, 0xffffffff);
    assert.deepEqual(y, new Uint8Array());
    return z;
  } });
  const c = p.client(serve);
  await assert.rejects(c.__proto__(1), /3 arguments/);
  await assert.rejects(c.__proto__(-1, new Uint8Array(), 0n), /U32/);
  await assert.rejects(c.__proto__(0, new Uint8Array(), 1n << 64n), /U64/);
  const max = (1n << 64n) - 1n;
  assert.equal(await c.__proto__(0xffffffff, new Uint8Array(), max), max);
});

test('both participants become busy before any asynchronous completion', async () => {
  const p = compile('service Gate { wait() -> Unit }');
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const serve = p.server({ wait: () => hold });
  const c = p.client(serve);
  const pending = c.wait();
  await assert.rejects(c.wait(), /Waiting/);
  await assert.rejects(serve(Uint8Array.of(1, 0, 0, 0)), /Waiting/);
  release();
  await pending;
  assert.equal(c[inspect]().state, 'Open');
});

test('uncertain delivery stops the client without retrying the write', async () => {
  let calls = 0;
  const p = compile('service Store { write() -> Unit }');
  const serve = p.server({ write() { calls++; } });
  const c = p.client(async request => { await serve(request); throw Error('Connection lost'); });
  await assert.rejects(c.write(), /Connection lost/);
  await assert.rejects(c.write(), /Stopped/);
  assert.equal(calls, 1);
  assert.equal(serve[inspect]().state, 'Open');
  await assert.rejects(p.client(() => Uint8Array.of(2, 0, 0, 0)).write(), /Mismatched/);
  await assert.rejects(p.client(() => Uint8Array.of(1, 0, 0, 0, 1)).write(), /Trailing/);
  await assert.rejects(p.client(p.server({ write: () => 1 })).write(), /Expected Unit/);
});
