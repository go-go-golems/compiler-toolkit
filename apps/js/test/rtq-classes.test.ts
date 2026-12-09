// rtq-classes.test.ts — rtq phase 3 (CTK-JS-003 design-doc/01 §8 phase A): instance types numbered so that a class and its
// subclasses are contiguous, indexed fields, `new`, field and element stores, Cast/Is/UnsafeCast, and the throws effect
// with try … catch. Each program runs on mid's interpreter over a memory with the roots written by the host.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { GLOBAL, HeapView, RuntimeModule, check, compileRtq, interpreterContext, parse, root, runtimeSources } from '../src/index.ts';

const RUNTIME = runtimeSources();

function run(source: string, fn: string, args: unknown[] = []): { result: unknown; heap: HeapView; ctx: ReturnType<typeof interpreterContext> } {
  const m = new RuntimeModule();
  compileRtq([...RUNTIME, { file: 'test.rtq', source }], m);
  const { ir, names } = m.finish();
  ir.apply(tk.std.verifySSA);
  const ctx = interpreterContext(ir, names, m);
  const heap = new HeapView(ctx.dv).init();
  const [result] = ir.run(fn, args, ctx) as unknown[];
  return { result, heap, ctx };
}

test('instance types: every concrete class one, a class and its subclasses contiguous', () => {
  const c = check(RUNTIME.map(s => parse(s.file, s.source)));
  const t = (n: string) => c.classes.get(n)!.types;
  assert.equal(t('HeapObject').own, null);
  assert.equal(t('String').own, null);
  for (const sub of ['SeqOneByteString', 'InternalizedOneByteString', 'ConsOneByteString', 'SeqTwoByteString', 'InternalizedTwoByteString', 'ConsTwoByteString']) {
    assert.ok(t(sub).own! >= t('String').first && t(sub).own! <= t('String').last, sub);
  }
  assert.ok(t('InternalizedOneByteString').own! >= t('SeqOneByteString').first && t('InternalizedOneByteString').own! <= t('SeqOneByteString').last);
  assert.ok(t('JSFunction').own! > t('JSObject').own! && t('JSFunction').own! <= t('JSReceiver').last);
  assert.ok(t('Context').own! >= t('FixedArray').first && t('Context').own! <= t('FixedArray').last);
});

test('new, indexed fields, element stores and loads: a byte string built and summed', () => {
  const source = `
    builtin Sum(n: int32): int32 {
      const s: SeqOneByteString = new SeqOneByteString{hashField: 0, length: n};
      let i: int32 = 0;
      while (i < n) { s.chars[i] = i + 250; i = i + 1; }
      let sum: int32 = 0;
      i = 0;
      while (i < s.length) { sum = sum + s.chars[i]; i = i + 1; }
      return sum;
    }
    builtin Make(): FixedArray {
      const a: FixedArray = new FixedArray{length: 3};
      a.objects[0] = SmiTag(7);
      a.objects[1] = UndefinedConstant();
      a.objects[2] = a;
      return a;
    }`;
  // bytes wrap at 256: 250 … 255, then 0, 1, …
  const want = Array.from({ length: 20 }, (_, i) => (i + 250) & 255).reduce((a, b) => a + b, 0);
  assert.equal(run(source, 'Sum', [20]).result, want);
  const { result, heap } = run(source, 'Make');
  const at = heap.address(result as bigint);
  assert.equal(heap.dv.getBigInt64(at, true), BigInt(root('FixedArray')));
  assert.equal(heap.dv.getInt32(at + 8, true), 3);
  assert.equal(heap.dv.getBigInt64(at + 16, true), 7n << 32n);
  assert.equal(heap.dv.getBigInt64(at + 24, true), BigInt(root('undefined')));
  assert.equal(heap.dv.getBigInt64(at + 32, true), result);
});

test('Cast, Is and field stores', () => {
  const source = `
    builtin Kind(o: Object): int32 {
      if (Is<Smi>(o)) { return 1; }
      const s: String = Cast<String>(o) otherwise return 3;
      return 2 + s.length * 0;
    }
    builtin Cons(): Object {
      const c: ConsOneByteString = new ConsOneByteString{hashField: 0, length: 0, first: EmptyStringConstant(), second: EmptyStringConstant()};
      c.length = 42;
      return c;
    }
    builtin LengthOf(o: Object): int32 {
      return UnsafeCast<String>(o).length;
    }`;
  assert.equal(run(source, 'Kind', [5n << 32n]).result, 1);
  assert.equal(run(source, 'Kind', [BigInt(root('empty_string'))]).result, 2);
  assert.equal(run(source, 'Kind', [BigInt(root('null'))]).result, 3);
  const { result: cons } = run(source, 'Cons');
  const { result: len } = run(source + '\nbuiltin Both(): int32 { return LengthOf(Cons()); }', 'Both');
  assert.ok(typeof cons === 'bigint');
  assert.equal(len, 42);
});

test('throws: a builtin that throws returns the exception sentinel; a caller propagates it; catch takes the value', () => {
  const source = `
    builtin Thrower(x: Smi): Object {
      if (SmiUntag(x) > 2) { Throw(x); }
      return x;
    }
    builtin Twice(x: Smi): int32 {
      const a: Object = Thrower(x);
      return 2;
    }
    builtin Catching(x: Smi): Object {
      try {
        return Thrower(x);
      } catch (e: Object) {
        return SmiTag(100);
      }
    }`;
  const c = check([...RUNTIME, { file: 't.rtq', source }].map(s => parse(s.file, s.source)));
  assert.ok(c.throws.has('Thrower') && c.throws.has('Twice') && c.throws.has('Catching'));
  assert.equal(run(source, 'Thrower', [1n << 32n]).result, 1n << 32n);
  const thrown = run(source, 'Thrower', [5n << 32n]);
  assert.equal(thrown.result, BigInt(root('exception')));
  assert.equal(thrown.ctx.globals[GLOBAL.pending_exception].value, 5n << 32n);
  // Twice's result is an int32: it returns 0 and leaves the exception pending
  const twice = run(source, 'Twice', [5n << 32n]);
  assert.equal(twice.ctx.globals[GLOBAL.pending_exception].value, 5n << 32n);
  assert.equal(run(source, 'Twice', [1n << 32n]).result, 2);
  const caught = run(source, 'Catching', [5n << 32n]);
  assert.equal(caught.result, 100n << 32n);
  assert.equal(caught.ctx.globals[GLOBAL.pending_exception].value, BigInt(root('the_hole')));
});

test('the checker: a narrow type is a field type only, and new names every field', () => {
  const err = (source: string) => {
    try {
      check([...RUNTIME, { file: 'm.rtq', source }].map(s => parse(s.file, s.source)));
      return 'no error';
    } catch (e) {
      return (e as Error).message;
    }
  };
  assert.match(err('builtin F(x: uint8): int32 { return 0; }'), /uint8 is the type of a field's elements/);
  assert.match(err('builtin F(): Object { return new SeqOneByteString{length: 1}; }'), /the field hashField is not given/);
  assert.match(err('builtin F(): Object { return new JSObject{properties: EmptyFixedArrayConstant(), elements: EmptyFixedArrayConstant()}; }'), /JSObject has more than one map/);
  assert.match(err('builtin F(): Object { return new String{hashField: 0, length: 0}; }'), /String is abstract/);
});

test("an identity extern (Signed) applied to a builtin's own parameter lowers (its type is not known while the body is built)", () => {
  const m = new RuntimeModule();
  compileRtq([...runtimeSources(), { file: 'id.rtq', source: 'builtin IdOfParameter(x: uint64): int64 { return Signed(x); }' }], m);
  const { ir, names } = m.finish();
  ir.apply(tk.std.verifySSA);
  const ctx = interpreterContext(ir, names, m);
  assert.equal((ir.run('IdOfParameter', [-5n], ctx) as unknown[])[0], -5n);
});

test('a macro of result never called as a statement ends its inlined return block (CTK-JS-006 found it)', () => {
  const m = new RuntimeModule();
  const source = 'macro Refuse(why: String): never { ThrowTypeError(why); }\nbuiltin UsesRefuse(x: Object): Object {\n  if (x == UndefinedConstant()) {\n    Refuse("no");\n  }\n  return x;\n}';
  compileRtq([...runtimeSources(), { file: 'refuse.rtq', source }], m);
  m.finish().ir.apply(tk.std.verifySSA);
});
