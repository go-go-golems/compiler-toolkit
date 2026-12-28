import { mid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

// Use an independent Wasm declaration. Instantiation checks that the
// production signature matches. Only the caller owns the staging area.
export function pairedCaller(
  kernel: WebAssembly.Exports,
  inputs: ('f64' | 'v128')[] = ['f64', 'v128']
) {
  const m = mid.program({
    mems: [{ limits: { min: 1, max: 1 } }],
    exports: [{ name: 'memory', kind: 'memory', index: 0 }],
  });
  const sample = m.importFunction('kernel', 'sample',
    ['i32', 'i32', ...inputs], []);
  const run = m.declare('run', ['i32', 'i32', 'i32'], []);
  m.define(run, (b, state, out, ptr) => {
    let offset = 0;
    const args = inputs.map(t => {
      if (t === 'f64') return b['f64.const'](0n);
      const v = b['v128.load'](ptr, { offset, align: 3 });
      offset += 16;
      return v;
    });
    b.call(state, out, ...args, { func: sample, ty: '' });
    b.ret();
  });
  m.exportFunction('run', run);
  const wasm = wasmBinary(m.finish());
  const mod = new WebAssembly.Module(new Uint8Array(wasm));
  return new WebAssembly.Instance(mod, { kernel }).exports;
}
