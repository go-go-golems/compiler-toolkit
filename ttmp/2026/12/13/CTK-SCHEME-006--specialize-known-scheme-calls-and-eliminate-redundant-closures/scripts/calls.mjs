import assert from 'node:assert/strict';
import { mid, profileMid } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compile, decode } from '@go-go-golems/ctk-scheme';
import { planCalls } from '../../../../../../apps/scheme/src/calls.ts';
import { corpus } from './corpus.mjs';

const m = mid.program();
const f = m.declare('add', ['i64'], ['i64']);
const g = m.declare('forward', ['i64'], ['i64']);
const h = m.declare('main', [], ['i64']);
m.define(f, (b, x) => b.ret(b['i64.add'](x, b['i64.const'](1n))));
m.define(g, (b, x) => {
  b['tail.call_indirect'](x, b['i32.const'](m.tableIndex('add')), { table: 0, sig: m.typeIndex(['i64'], ['i64']) });
  b.ret(b['i64.const'](0n));
});
m.define(h, b => b.ret(b.call(b['i64.const'](41n), { func: g, ty: 'i64' })));
m.exportFunction('main', h);
const sample = m.finish();
assert.deepEqual(instantiate(sample).invoke('main', []), [42n]);
assert.equal(new WebAssembly.Instance(new WebAssembly.Module(wasmBinary(sample))).exports.main(), 42n);
console.log('i64 tail.call_indirect returned 42 on Mid and Wasm');

for (const { name, source, expected } of corpus) {
  const app = compile(source, name);
  const { targets, boxed, omitted } = planCalls(app.core);
  const vm = app.instantiate();
  const start = vm.globals[0].value;
  const actual = decode(vm.invoke('main', [])[0], vm.mem0().dv);
  assert.equal(typeof actual === 'boolean' ? (actual ? '#t' : '#f') : String(actual), expected, name);
  const ops = app.program.ir.fns.flatMap(fn => fn.values());
  const n = kind => ops.filter(v => v.kind === kind).length;
  console.log('SICP ' + JSON.stringify({ name, expected, procedures: app.core.procedures.length,
    bytes: vm.globals[0].value - start, wasm: app.wasm().length, switches: n('switch'),
    known: targets.size, boxed: boxed.size, omitted: omitted.size,
    indirect: n('call_indirect') + n('tail.call_indirect'), tails: n('tail.call') }));
  if (['fib', 'prime-stream', 'metacircular', 'compile-factorial'].includes(name)) {
    // Reserve the observed peak before adding Mid's region. Otherwise the
    // Scheme arena could grow into counters near the original end of memory.
    const { ir, module } = app.program;
    module.mems[0].limits.min = vm.mem0().dv.byteLength / 65536;
    const blocks = ir.fns.flatMap(fn => fn.blocks.map(b => b.values().map(v => v.kind)));
    const profile = profileMid(ir, module, { mode: 'blocks' });
    assert.equal(profile.blocks.length, blocks.length);
    const counted = app.instantiate();
    const result = counted.invoke('main', [])[0];
    const memory = counted.mem0().dv;
    assert.equal(decode(result, memory), actual);
    assert.ok(counted.globals[0].value <= profile.base);
    const counts = { call: 0, call_indirect: 0, 'tail.call': 0, 'tail.call_indirect': 0 };
    profile.blocks.forEach(({ at }, k) => {
      const visits = Number(memory.getBigUint64(profile.base + at, true));
      for (const op of blocks[k]) if (Object.hasOwn(counts, op)) counts[op] += visits;
    });
    console.log('TRANSFERS ' + JSON.stringify({ name, ...counts }));
  }
}
