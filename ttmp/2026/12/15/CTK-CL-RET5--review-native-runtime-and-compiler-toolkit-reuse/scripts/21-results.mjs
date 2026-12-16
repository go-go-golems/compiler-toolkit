// Exercise the same Scheme decoder on native and WebAssembly memory.
import assert from 'node:assert/strict';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { PAGE } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';

const sample = '(list (/ 2 6) (expt 2 -70) (+ 1 3/2))';
const expected = '(1/3 1/1180591620717411303424 5/2)';
const sig = { params: [], results: ['i64'] };
// Keep the same expression. Format its three exact values inside Scheme and
// return a bytevector with a count and an independent contiguous payload.
const formatted = `(let ((xs ${sample}))
  (string->utf8 (string-append
    "(" (number->string (car xs))
    " " (number->string (car (cdr xs)))
    " " (number->string (car (cdr (cdr xs)))) ")")))`;
const text = new TextDecoder();
function payload(word) {
  // apps/scheme/src/{values,vectors}.ts: BYTES | TRUE, a 32-bit address
  // aligned to eight bytes, then a length word and packed bytes.
  assert.equal(word & ~0xfffffff8n, (2n << 32n) | 6n);
  return Number(word & 0xfffffff8n);
}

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

// Only tools/bench/uu.sh supplies these arguments. Ordinary Gate checks just
// run the workload once per strategy and verify every answer.
const [revision, label] = process.argv.slice(2);
function report(data) {
  console.log(JSON.stringify({ revision, label, arch: process.arch, node: process.version, ...data }));
}

function phase(route, form, stage, f) {
  if (!revision) return f();
  const started = performance.now();
  const result = f();
  report({ route, form, stage, ms: performance.now() - started });
  return result;
}

function compare(route, ways) {
  // Each method occurs once per position, each ordered adjacent pair once.
  const orders = ['0132', '1203', '2310', '3021'];
  // Match the 4,864 repeated native crossings of CL-016's scalar study for
  // each two-page strategy (two host reads per sample across four rows).
  const count = 4864 / (2 * orders.length);
  for (const stage of ['read', 'invoke-read']) {
    const cases = Object.values(ways).map(({ vm, word, read }) => {
      const get = stage === 'read' ? () => word : () => vm.invoke('main', [], sig)[0];
      return () => read(get());
    });
    function batch(key, round, position, n) {
      const run = cases[key];
      const start = revision ? performance.now() : 0;
      let last;
      for (let i = 0; i < n; i++) {
        last = run();
        assert.equal(last, expected);
      }
      if (round >= 0) report({ route, stage, mode: Object.keys(ways)[key],
        round, position, count: n, us: (performance.now() - start) * 1000 / n, last });
    }
    for (const key of cases.keys()) batch(key, -1, key, revision ? count : 1);
    if (revision) orders.forEach((order, round) => [...order].forEach((key, i) => batch(key, round, i, count)));
  }
}

for (const route of ['direct', 'checked']) {
  const app = phase(route, 'list', 'lower', () => compiler(sample).get(route));
  const { exports } = instantiateWeb(app.wasm());
  const ref = exports.main();
  assert.equal(decode(ref, new DataView(exports.memory.buffer)), expected);
  const vm = phase(route, 'list', 'compile-link-open', () => nativeInstance(app.program));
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
    assert.throws(() => decode(word, vm.snapshot(0, end - 1)), RangeError);
    report({ route, value: expected, byteReads: read.size * 8,
      full: { bytes, ...footprint(0, bytes) }, prefix: { bytes: end, ...footprint(0, end) },
      span: { offset: low, bytes: end - low, ...footprint(low, end - low) } });

    const encoded = phase(route, 'utf8', 'lower', () => compiler(formatted).get(route));
    const native = phase(route, 'utf8', 'compile-link-open', () => nativeInstance(encoded.program));
    try {
      const [value] = native.invoke('main', [], sig);
      const base = payload(value);
      const size = native.snapshot(base, 4).getUint32(0, true);
      const header = footprint(base, 4), body = footprint(base + 8, size);
      report({ route, utf8: { offset: base, bytes: size + 4,
        requests: header.requests + body.requests, wire: header.wire + body.wire } });
      compare(route, {
        full: { vm, word, read: v => decode(v, vm.snapshot(0, bytes)) },
        prefix: { vm, word, read: v => decode(v, vm.snapshot(0, end)) },
        // This profile is valid only for the exact fixture. Restore its
        // absolute pointers in an otherwise empty buffer for the decoder.
        span: { vm, word, read(v) {
          const region = vm.snapshot(low, end - low);
          const reconstructed = new Uint8Array(end);
          reconstructed.set(new Uint8Array(region.buffer), low);
          return decode(v, new DataView(reconstructed.buffer));
        } },
        utf8: { vm: native, word: value, read(v) {
          const p = payload(v);
          const n = native.snapshot(p, 4).getUint32(0, true);
          return text.decode(native.snapshot(p + 8, n));
        } },
      });
    } finally { native.close(); }
  } finally { vm.close(); }
  assert.equal(decode(word, frozen), expected);
}
