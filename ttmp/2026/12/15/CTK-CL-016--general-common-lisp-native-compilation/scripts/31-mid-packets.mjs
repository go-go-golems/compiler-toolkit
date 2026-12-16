// Static counts only. The programs represent distinct transfer boundaries in
// the native compiler. Native instruction counts are machine-attributed lines,
// excluding the common module descriptor and ABI scaffolding.
import assert from 'node:assert/strict';
import { mid } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { World, bytecodeCompiler, native, reader } from '@go-go-golems/ctk-common-lisp';

const samples = {
  packets: '(lambda (a b) (values b a (values) a b))',
  optional: '(lambda (x &optional (y (if x 3 7) p)) (setq x (if p y x)) (values x y p))',
  guarded: '(lambda (x y) (if (< x y) (+ x y) (- x y)))',
  kernel: '(defun polynomial (x y) (let ((square (* x x))) (+ square (* 2 y))))',
  callback: '(lambda (n notify) (unwind-protect (values n (funcall notify n)) (note-finish n)))',
  nested: '(lambda (x) (list (list x x) (if x (cons 1 2) nil)))',
};
for (const [sample, source] of Object.entries(samples)) {
  const world = new World(), input = reader(world, source);
  const field = input.read();
  for (const plan of [mid.baseline, mid.standard]) {
    const graph = native(nativeWindow).plan(plan).extend(bytecodeCompiler(world, field), world);
    const unit = graph.get('mid');
    const count = kind => unit.ir.fns.reduce((n, f) => n + f.values(kind).length, 0);
    const result = {
      sample, plan: plan.name, loads: count('i64.load'), stores: count('i64.store'),
      wasmBytes: wasmBinary(unit).length,
    };
    for (const target of ['x64', 'a64']) {
      let instructions = 0;
      compileMid(unit.module, unit.ir.clone(), {
        target, features: unit.features, verify: true, vectorize: false,
        onInstruction() { instructions++; },
      });
      assert(instructions > 0);
      result[target] = instructions;
    }
    console.log(JSON.stringify(result));
  }
  input.close();
}
