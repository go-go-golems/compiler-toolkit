import assert from 'node:assert/strict';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import { hostFunc, instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const p = mid.program({ mems: [{limits: {min: 1}}] });
const op = p.importFunction('scheme', 'get', [], ['i64']);
const grow = p.declare('grow', [], ['i32']);
const main = p.declare('main', [], ['i64']);
p.exportFunction('main', main);
p.exportFunction('grow', grow);
p.define(grow, b => new MidControl(b).ret(b['memory.grow'](b['i32.const'](1))));
p.define(main, b => new MidControl(b).ret(b.call({func: op, ty: 'i64'})));
const program = p.finish();
program.ir.apply(verifyMid);
const vm = instantiate(program, () => ({kind: 'func', value: hostFunc(
  {params: [], results: ['i64']}, () => [BigInt(vm.invoke('grow', [])[0])])}));
const web = instantiateWeb(wasmBinary(program), {scheme: {get: () => BigInt(web.exports.grow())}});
for (const size of [1n, 2n]) {
  const [interp] = vm.invoke('main', []);
  const wasm = web.exports.main();
  console.log({interp, wasm});
  assert.equal(interp, size);
  assert.equal(wasm, size);
}
