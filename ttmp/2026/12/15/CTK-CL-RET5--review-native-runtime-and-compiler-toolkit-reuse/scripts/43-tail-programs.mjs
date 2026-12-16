// Differential check of function renumbering, effects and host entry.
// Returning 42 requires both stores. The last read observes the tail callee.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { addFunctionImport, legalizeMid, mid, readMid, removeDeadFunctions, verifyMid, writeMid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';

for (const indirect of [false, true]) {
  const p = mid.program({ mems: [{ limits: { min: 1 } }] });
  const unused = p.declare('unused', [], []);
  const copy = p.declare('copy', [], []);
  const relay = p.declare('relay', [], []);
  const entry = p.declare('entry', ['i32'], ['i32']);
  const word = { align: 2, offset: 0 };
  const addr = (b, sym) => b['global.addr']({ sym, addr: sym === 'input' ? 0 : 4, size: 4 });
  p.define(unused, b => b.ret());
  p.define(copy, b => {
    const raw = b['i32.load'](addr(b, 'input'), word);
    b['i32.store'](addr(b, 'output'), b['i32.add'](raw, b['i32.const'](1)), word);
    b.ret();
  });
  p.define(relay, b => {
    if (indirect) b['tail.call_indirect'](b['i32.const'](p.tableIndex('copy')), { sig: p.typeIndex([], []), table: 0 });
    else b['tail.call']({ func: copy });
    b.ret();
  });
  p.define(entry, (b, x) => {
    const out = addr(b, 'output');
    b['i32.store'](addr(b, 'input'), x, word);
    b['i32.store'](out, b['i32.const'](0), word);
    b.call({ func: relay, ty: '' });
    b.ret(b['i32.load'](out, word));
  });
  p.exportFunction('run', entry);
  const { module, ir } = p.finish();
  ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  mid.standard.run(ir, { wholeProgram: { addressedInData: new Set(), tableFunctions: indirect ? [copy] : [] } });
  const removed = removeDeadFunctions(module, ir);
  assert.equal(removed, 1);
  ir.apply(tk.seq(tk.std.verifySSA, verifyMid, legalizeMid, verifyMid));
  const back = readMid(writeMid(module, ir));
  const args = [41, -1, 0, 2147483647, -2147483648]; // common answer, zero, one and both i32 endpoints
  const expected = args.map(x => (x + 1) | 0);
  const native = nativeInstance(back);
  try {
    const observed = args.map(x => native.invoke('run', [x], { params: ['i32'], results: ['i32'] })[0]);
    assert.deepEqual(observed, expected);
  } finally { native.close(); }
  addFunctionImport(back.module, back.ir, { module: 'bench', name: 'clock', type: { params: [], results: ['f64'] } }, 'clock');
  back.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  const { exports } = instantiateWeb(wasmBinary(back), { bench: { clock: () => 0 } });
  assert.deepEqual(args.map(x => exports.run(x)), expected);
  console.log(JSON.stringify({ indirect, removed, names: back.ir.meta.fnNames, args, nativeAndWeb: expected }));
}
