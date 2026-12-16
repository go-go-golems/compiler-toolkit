import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CompiledFile, Heap, Session, World, native, onEntry, printer, restore } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const file = '01-raster.lisp';
const source = readFileSync(new URL(file, import.meta.url), 'utf8');
const sum = (n, width) => n * (n - 1n) / 2n * width;
const packet = (s, words) => {
  const p = printer(s.world);
  return words.map(x => p.print(x));
};
const call = (s, name, ...args) => s.call(s.world.intern(name), ...args);
const fresh = maxWords => new World(new Heap({ maxWords, verify:true }));
const maximum = (1n << 62n) - 1n;
const width = 123n; // default specified by RASTER-WIDTH
const rows = 4n;

function deploy(mode, trace) {
  return session => {
    if (mode === 'vm') return;
    const backend = native(nativeWindow)
      .specialize(site => {
        if (site.kind === 'loop') trace.candidates++;
        return mode !== 'ordinary' || site.kind !== 'loop';
      })
      .observe(event => {
        if (event.kernel === 1) trace.hits++;
        if (event.kernel === -1) trace.misses++;
      });
    session.use(mode === 'entry' ? onEntry(backend).when(e => e.id !== 0) : backend);
  };
}

function kernel(s, trace, mode) {
  const optimized = mode !== 'vm' && mode !== 'ordinary';
  const integer = n => s.world.heap.integer(n);
  const measure = (n, w, promoted) => {
    const before = s.describe().native;
    const { hits, misses } = trace;
    const result = call(s, 'ROW-OFFSETS', integer(n), integer(w));
    assert.deepEqual(packet(s, result), [String(sum(n, w))]);
    const after = s.describe().native;
    assert.equal(after.invocations > before.invocations, mode !== 'vm');
    assert.equal(trace.hits - hits, Number(optimized && !promoted));
    assert.equal(trace.misses - misses, Number(optimized && promoted));
    assert.equal(after.kernelHits - before.kernelHits, trace.hits - hits);
    assert.equal(after.kernelMisses - before.kernelMisses, trace.misses - misses);
  };
  for (const n of [0n, 1n, rows]) measure(n, width, false);
  // Dividing by 3 keeps each i*w in range for 0..3. The final sum
  // 6*w is a bignum. The first three terms add to 3*w and still fit.
  measure(rows, maximum / 3n, true);
  measure(rows, width, false);
  if (mode !== 'vm') assert.ok(trace.candidates > 0);
}

function exercise(s, trace, mode, phase) {
  const { heap } = s.world;
  const image = phase === 'image';
  const before = s.describe();
  const limit = before.heap.maxWords;
  assert.ok(before.recoveryWords > 0);
  if (mode === 'entry' && image) assert.equal(before.native.linked, 0);
  let serial = image ? 1 : 0;
  const counts = () => assert.deepEqual(packet(s, call(s, 'COUNTS')), [String(serial), String(serial)]);
  const submit = (fn, wanted) => {
    const input = [heap.integer(rows), heap.integer(BigInt(wanted))];
    const result = fn === 'ENTRY' ? s.start(...input) : call(s, fn, ...input);
    const refused = wanted === limit;
    assert.deepEqual(packet(s, result), [String(sum(rows, width)), refused ? '2' : '0',
      String(++serial), '32', refused ? ':FALLBACK' : String(wanted)]);
    counts();
    assert.ok(heap.collect().capacityWords <= limit);
    heap.verify();
  };
  submit(image ? 'ENTRY' : 'RASTER', limit);
  kernel(s, trace, mode);
  if (image) {
    submit('ENTRY', Number(rows));
    s.evaluate('(defun raster (rows requested) (values :redefined rows requested))', 'edit.lisp');
    assert.deepEqual(packet(s, s.start(heap.integer(rows), heap.integer(width))), [':REDEFINED', String(rows), String(width)]);
    submit('SUBMITTED', limit);
  }
  const after = s.describe();
  assert.equal(after.native.invocations > before.native.invocations, mode !== 'vm');
  console.log('RASTER', JSON.stringify({ mode, phase, limit, serial, allowance: before.recoveryWords,
    candidates:trace.candidates, hits:trace.hits, misses:trace.misses,
    linked:after.native.linked, invocations:after.native.invocations - before.native.invocations }));
}

const builder = new Session();
let bytes, capacity;
try {
  bytes = builder.compile(source, file).encode();
  builder.evaluate(source, file);
  const n = builder.world.heap.integer(rows);
  assert.deepEqual(packet(builder, call(builder, 'RASTER', n, n)), ['738', '0', '1', '32', '4']);
  capacity = builder.describe().heap.capacityWords;
  console.log('BUILD', bytes.length, capacity);
} finally { builder.close(); }

for (const mode of ['vm', 'ordinary', 'combined', 'entry']) {
  const observe = () => ({ candidates:0, hits:0, misses:0 });
  let image;
  for (const phase of ['source', 'file']) {
    const s = new Session(fresh(capacity)), trace = observe();
    try {
      deploy(mode, trace)(s);
      if (phase === 'source') s.evaluate(source, file);
      else s.load(CompiledFile.decode(bytes));
      exercise(s, trace, mode, phase);
      if (phase === 'file') image = s.image().entry('COMMON-LISP-USER', 'RASTER').save();
    } finally { s.close(); }
  }
  const trace = observe(), resumed = restore(image, deploy(mode, trace), undefined, fresh(capacity));
  try { exercise(resumed, trace, mode, 'image'); }
  finally { resumed.close(); }
}
console.log('DEPLOYMENT COMPLETE');
