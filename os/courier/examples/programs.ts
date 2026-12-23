// The guests the tests and the command line run. Each builds a program whose imports are requests.

import { readFileSync } from 'node:fs';
import wabt from 'wabt';
import { mid, MidControl } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { compile } from '@go-go-golems/ctk-wasm';

type V = AnyValue;

/** a program in WebAssembly text. Its imports are assumed not to throw: a request only returns. */
export async function assemble(name: string, text: string): Promise<MidProgram> {
  const module = (await wabt()).parseWat(name, text, { tail_call: true });
  try {
    return compile(module.toBinary({}).buffer, undefined, { importsThrow: false });
  } finally {
    module.destroy();
  }
}
export const wat = (file: string): Promise<MidProgram> => assemble(file, readFileSync(new URL(file, import.meta.url), 'utf8'));

/** for (i = 0, s = 0; i < n; i++) s = step(i, s) */
function count(b: AnyBuilder, n: V, step: (c: MidControl, i: V, s: V) => V): V {
  const c = new MidControl(b), head = c.label('head', ['i32', 'i32']), go = c.label('go'), out = c.label('out');
  c.goto(head, b['i32.const'](0), b['i32.const'](0));
  const [i, s] = c.bind(head);
  c.branch(b['i32.lt_s'](i, n), go, out);
  c.bind(go);
  const next = step(c, i, s);
  c.goto(head, b['i32.add'](i, b['i32.const'](1)), next);
  c.bind(out);
  return s;
}
const unless = (c: MidControl, skip: V, body: () => void) => {
  const go = c.label('go'), next = c.label('next');
  c.branch(skip, next, go);
  c.bind(go);
  body();
  c.goto(next);
  c.bind(next);
};

/** outer(n) = (n + 1) * inner(n); inner sums 0 to n - 1 and stops after adding each i with i % 4 == 1. With `late`,
 * outer also adds n after the call, so that its frame must keep it. */
export function sum({ late = false } = {}): MidProgram {
  const m = mid.program();
  const suspend = m.importFunction('os', 'suspend', [], []);
  const outer = m.declare('outer', ['i32'], ['i32']), inner = m.declare('inner', ['i32'], ['i32']);
  m.define(outer, (b, n) => {
    const multiplier = b['i32.add'](n, b['i32.const'](1));
    const product = b['i32.mul'](multiplier, b.call(n, { func: inner, ty: 'i32' }));
    b.ret(late ? b['i32.add'](product, n) : product);
  });
  m.define(inner, (b, n) => b.ret(count(b, n, (c, i, s) => {
    const next = b['i32.add'](s, i);
    unless(c, b['i32.ne'](b['i32.and'](i, b['i32.const'](3)), b['i32.const'](1)), () => b.call({ func: suspend, ty: '' }));
    return next;
  })));
  m.exportFunction('outer', outer);
  return m.finish();
}

/** tree(d) asks for a number at every node of a binary tree of depth d, and sums them with their depths */
export function tree(): MidProgram {
  const m = mid.program();
  const ask = m.importFunction('os', 'ask', ['i32'], ['i32']);
  const tree = m.declare('tree', ['i32'], ['i32']);
  m.define(tree, (b, d) => {
    const c = new MidControl(b), leaf = c.label('leaf'), node = c.label('node');
    c.branch(b['i32.eqz'](d), leaf, node);
    c.bind(leaf);
    c.ret(b.call(d, { func: ask, ty: 'i32' }));
    c.bind(node);
    const left = b.call(b['i32.sub'](d, b['i32.const'](1)), { func: tree, ty: 'i32' });
    const here = b['i32.mul'](b.call(d, { func: ask, ty: 'i32' }), d);
    const right = b.call(b['i32.sub'](d, b['i32.const'](1)), { func: tree, ty: 'i32' });
    c.ret(b['i32.add'](b['i32.add'](left, here), right));
  });
  m.exportFunction('tree', tree);
  return m.finish();
}

/** every numeric type in frames, arguments and results, and two results from one request */
export const types = `(module
  (import "os" "mix" (func $mix (param i64 f64 f32) (result f64 i64)))
  (global $runs (mut i64) (i64.const 9007199254740993))
  (func $step (param $a i64) (param $x f64) (param $y f32) (result f64)
    (local $r f64) (local $q i64)
    (call $mix (local.get $a) (local.get $x) (local.get $y))
    (local.set $q) (local.set $r)
    (global.set $runs (i64.add (global.get $runs) (local.get $q)))
    (f64.add (f64.mul (local.get $r) (local.get $x))
      (f64.add (f64.promote_f32 (local.get $y)) (f64.convert_i64_s (i64.sub (local.get $a) (local.get $q))))))
  (func (export "types") (param $n i32) (result f64 i64)
    (local $t f64)
    (loop $next
      (local.set $t (f64.add (local.get $t) (call $step
        (i64.mul (i64.extend_i32_s (local.get $n)) (i64.const -1234567890123))
        (f64.div (f64.const 1) (f64.convert_i32_s (local.get $n)))
        (f32.div (f32.const 1) (f32.convert_i32_s (i32.add (local.get $n) (i32.const 2)))))))
      (br_if $next (local.tee $n (i32.sub (local.get $n) (i32.const 1)))))
    (local.get $t) (global.get $runs)))`;

/** calls through a table, one of whose functions cannot stop, and tail calls between functions that can */
export const calls = `(module
  (type $op (func (param i32 i32) (result i32)))
  (import "os" "ask" (func $ask (param i32) (result i32)))
  (memory 1)
  (table funcref (elem $add $asked $chain))
  (func $add (type $op) (i32.add (local.get 0) (local.get 1)))
  (func $asked (type $op) (i32.add (local.get 0) (call $ask (local.get 1))))
  (func $chain (type $op) (return_call $again (i32.add (local.get 0) (call $ask (local.get 1))) (i32.const 3)))
  (func $again (param $s i32) (param $k i32) (result i32)
    (if (i32.eqz (local.get $k)) (then (return (local.get $s))))
    (return_call $again (i32.xor (local.get $s) (call $ask (local.get $k))) (i32.sub (local.get $k) (i32.const 1))))
  (func (export "calls") (param $n i32) (result i32)
    (local $i i32) (local $s i32)
    (loop $next
      (local.set $s (call_indirect (type $op) (local.get $s) (local.get $i) (i32.rem_u (local.get $i) (i32.const 3))))
      (i32.store (i32.mul (local.get $i) (i32.const 400)) (local.get $s))
      (br_if $next (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 1))) (local.get $n))))
    (i32.add (local.get $s) (i32.add (i32.load (i32.const 800)) (memory.size)))))`;
