import assert from 'node:assert/strict';
import { mid, f64, f64bits, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import { hostFunc, instantiate } from '@go-go-golems/ctk-run';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';

const p = mid.program();
const op = p.importFunction('math', 'atan2', ['f64', 'f64'], ['f64']);
const main = p.declare('main', [], ['f64']);
p.exportFunction('main', main);
p.define(main, b => new MidControl(b).ret(b.call(b['f64.const'](f64bits(-0)),
  b['f64.const'](f64bits(-1)), { func: op, ty: 'f64' })));
const program = p.finish();
program.ir.apply(verifyMid);
const instance = instantiate(program, () => ({ kind: 'func', value: hostFunc(
  { params: ['f64', 'f64'], results: ['f64'] },
  ([x, y]) => [f64bits(Math.atan2(f64(x), f64(y)))]) }));
const interp = f64(instance.invoke('main', [])[0]);
const wasm = instantiateWeb(wasmBinary(program), {math: Math}).exports.main();
console.log({interp, wasm});
assert.equal(interp, -Math.PI);
assert.equal(wasm, -Math.PI);
