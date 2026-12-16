// Exercise the same Scheme decoder on native and WebAssembly memory.
import assert from 'node:assert/strict';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { PAGE } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';

const sample = '(list (/ 2 6) (expt 2 -70) (+ 1 3/2))';
const expected = '(1/3 1/1180591620717411303424 5/2)';
const sig = { params: [], results: ['i64'] };

function footprint(offset, length) {
  let wire = 0, requests = 0;
  do {
    const n = Math.min(PAGE, length);
    wire += Buffer.byteLength(`snapshot 0 ${offset} ${length}\n`) + Buffer.byteLength('ok \n') + 2 * n;
    requests++;
    offset += n;
    length -= n;
  } while (length > 0);
  return { wire, requests };
}

for (const route of ['direct', 'checked']) {
  const app = compiler(sample).get(route);
  const { exports } = instantiateWeb(app.wasm());
  const ref = exports.main();
  assert.equal(decode(ref, new DataView(exports.memory.buffer)), expected);
  const vm = nativeInstance(app.program);
  const bytes = app.program.module.mems[0].limits.min * PAGE;
  let frozen, word;
  try {
    [word] = vm.invoke('main', [], sig);
    const read = new Set();
    class Trace extends DataView {
      getBigInt64(offset, little) {
        read.add(offset);
        return super.getBigInt64(offset, little);
      }
    }
    frozen = vm.snapshot(0, bytes);
    assert.equal(decode(word, new Trace(frozen.buffer)), expected);
    const low = Math.min(...read), end = Math.max(...read) + 8;
    assert.equal(decode(word, vm.snapshot(0, end)), expected);
    assert.throws(() => decode(word, vm.snapshot(0, end - 1)), RangeError);
    const region = vm.snapshot(low, end - low);
    const reconstructed = new Uint8Array(end);
    reconstructed.set(new Uint8Array(region.buffer), low);
    assert.equal(decode(word, new DataView(reconstructed.buffer)), expected);
    const [again] = vm.invoke('main', [], sig);
    assert.equal(decode(again, vm.snapshot(0, bytes)), expected);
    console.log(JSON.stringify({ route, value: expected, byteReads: read.size * 8,
      full: { bytes, ...footprint(0, bytes) }, prefix: { bytes: end, ...footprint(0, end) },
      span: { offset: low, bytes: end - low, ...footprint(low, end - low) } }));
  } finally { vm.close(); }
  assert.equal(decode(word, frozen), expected);
}
