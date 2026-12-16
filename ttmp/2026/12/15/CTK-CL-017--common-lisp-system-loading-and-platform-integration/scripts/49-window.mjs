// Does keeping a live native handle also keep the compiler's cloned IR?
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

function probe() {
  const obj = {};
  const ref = new WeakRef(obj);
  assert.equal(ref.deref(), obj);
  return ref;
}
const probeRef = probe();
await setImmediate();
globalThis.gc();
console.log('WeakRef control after GC',probeRef.deref() === undefined ? 'collected' : 'live');
if (process.argv[2] === 'control') process.exit(0);

function open() {
  const p = mid.program({mems:[{limits:{min:1,max:1}}]});
  const emit = p.declare('emit',[],[]);
  p.exportFunction('emit',emit);
  p.define(emit, b => {
    b['i64.store'](b['i32.const'](0), b['i64.const'](42n), {offset:0,align:3});
    b.ret();
  });
  const program = p.finish();
  let cloned;
  const ir = { clone() {
    const result = program.ir.clone();
    cloned = new WeakRef(result);
    return result;
  }};
  const native = nativeWindow({...program,ir},[1]);
  assert(cloned);
  return { native, cloned, original:new WeakRef(program.ir) };
}

const { native, cloned, original } = open();
await setImmediate();
globalThis.gc();
const describe = () => ({ privateIR:!!cloned.deref(), inputIR:!!original.deref() });
console.log('while executable live', describe());
try {
  const buffer = new BigInt64Array(1);
  native.invoke(0,buffer);
  assert.equal(buffer[0],42n);
  console.log('compiled result', Number(buffer[0]));
} finally { native.close(); }
await setImmediate();
globalThis.gc();
console.log('closed handle still reachable',describe(),native.bytes);
