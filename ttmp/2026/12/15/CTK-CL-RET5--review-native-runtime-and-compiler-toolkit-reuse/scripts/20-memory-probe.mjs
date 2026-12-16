// Run this under cl/review-snapshot. Pin byte ranges from the decoder's own reads.
import assert from 'node:assert/strict';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { mid } from '@go-go-golems/ctk-mid';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';

const target = Buffer.from(new ArrayBuffer(3));
assert.equal(target.write('00ff80','hex'), 3);
assert.deepEqual([...target], [0,255,128]);
console.log('hex decoder', { short: target.write('000','hex'), invalid: target.write('ffzx','hex'),
  nonASCII: target.write('ŦŦ','hex'), storageBytes: target.buffer.byteLength });

const m = mid.program({ mems: [{ limits: { min: 0, max: 1 } }], exports: [{ kind: 'memory', index: 0, name: 'heap' }] });
const grow = m.declare('grow', [], ['i32']);
m.define(grow, b => b.ret(b['memory.grow'](b['i32.const'](1))));
m.exportFunction('grow',grow);
const state = nativeInstance(m.finish());
try {
  assert.deepEqual(state.invoke('grow',[],{params:[], results:['i32']}), [0]);
  assert.deepEqual(state.invoke('grow',[],{params:[], results:['i32']}), [-1]);
  console.log('native memory.grow succeeded from zero pages, then refused at the maximum');
} finally { state.close(); }

for (const route of ['direct','checked']) {
  const app = compiler('(list (/ 2 6) (expt 2 -70) (+ 1 3/2))').get(route);
  const native = nativeInstance(app.program);
  try {
    const { exports } = instantiateWeb(app.wasm());
    const word = exports.main();
    const [scalar] = native.invoke('main', [], { params: [], results: ['i64'] });
    const fields = new Set();
    class Range extends DataView {
      getBigInt64(offset, little) {
        fields.add(offset);
        return super.getBigInt64(offset, little);
      }
    }
    const view = new Range(exports.memory.buffer);
    const text = decode(word, view);
    assert.equal(text, '(1/3 1/1180591620717411303424 5/2)');
    const low = Math.min(...fields), end = Math.max(...fields) + BigInt64Array.BYTES_PER_ELEMENT;
    assert.throws(() => decode(word, new DataView(view.buffer, 0, end - 1)), RangeError);
    assert.equal(decode(word, new DataView(view.buffer, 0, end)), text);
    console.log(JSON.stringify({ route, webWord: String(word), nativeWord: String(scalar),
      memory: view.byteLength, minimum: app.program.module.mems[0].limits.min * 65536,
      low, end, bytesTouched: fields.size * 8, span: end - low, text }));
  } finally { native.close(); }
}
