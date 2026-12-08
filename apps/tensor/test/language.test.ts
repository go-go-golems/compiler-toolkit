// The language: rounding, reductions, scope, shapes and positioned errors (the workbench's tests/tensor/language).
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, type Precision } from '../src/evaluate.ts';
import { parse, TixSyntaxError } from '../src/parser.ts';

const input = (shape: number[], data: number[]) => ({ shape, data: Float64Array.from(data) });
const run = (source: string, x: ReturnType<typeof input>, precision: Precision = 'f32') =>
  evaluate(parse(source).fn('f'), { x }, precision);

test('every operation, input and literal rounds at the selected precision', () => {
  const s = 'fn f(x:f32[N]):f32[N]{ y[i]=x[i]+16777217-16777216; return y;}';
  assert.deepEqual(run(s, input([1], [1])).data, Float32Array.of(0));
  assert.deepEqual(run(s, input([1], [1]), 'f64').data, Float64Array.of(2));
  const identity = 'fn f(x:f32[N]):f32[N]{return x;}';
  assert.deepEqual(run(identity, input([1], [1 + 2 ** -40]), 'f64').data, Float64Array.of(1 + 2 ** -40));
  const zero = run('fn f(x:f32[N]):f32[N]{ y[i]=-x[i]; return y;}', input([1], [0]));
  assert.ok(Object.is(zero.data[0], -0));
});

test('lexicographic reductions, explicit grouping and nested binder scope', () => {
  // the last axis has 2 elements, so x[i,a,1] is inside it for every D (on an axis of D it is not, for D = 1)
  const s = (body: string) => 'fn f(x:f32[1,D,2]):f32[1]{ y[i]=' + body + ';return y;}';
  const x = input([1, 2, 2], [2 ** 24, 1, -(2 ** 24), 1]);
  assert.equal(run(s('sum(a,b)x[i,a,b]'), x).data[0], 1);
  assert.equal(run(s('sum(b,a)x[i,a,b]'), x).data[0], 2);
  assert.equal(run(s('max(a) -x[i,a,0]'), x).data[0], 2 ** 24);
  assert.equal(run(s('sum(a) x[i,a,0] + (sum(a) x[i,a,1])'), x, 'f64').data[0], 4);
  const row = input([1, 3], [1, 2, 4]);
  const avg = (body: string) => 'fn f(x:f32[1,D]):f32[1]{y[i]=' + body + ';return y;}';
  const r = Math.fround;
  assert.equal(run(avg('sum(k) x[i,k]/D'), row).data[0], r(r(r(1 / 3) + r(2 / 3)) + r(4 / 3)));
  assert.equal(run(avg('(sum(k) x[i,k])/D'), row).data[0], r(7 / 3));
  // max(D,D) followed by '-' is the binary max; x[i,0] would not be proven inside x (D may be 0)
  assert.equal(run(avg('max(D,D)-1+(max(k) x[i,k])'), row).data[0], 6);
});

test('zero extents, empty reductions and shape values', () => {
  const x = input([2, 0], []);
  for (const [op, expected] of [
    ['max', -Infinity],
    ['sum', 0],
  ] as const) {
    const result = run('fn f(x:f32[N,D]):f32[N]{y[i]=' + op + '(j) x[i,j];return y;}', x);
    assert.deepEqual(result.data, Float32Array.of(expected, expected));
  }
});

test('affine shape normalization, annotations and multiple functions', () => {
  const source =
    'fn a(x:f32[N],b:f32[2*N-1]):f32[N*2-1]{return b;}\n// next function\nfn f(x:f32[N]):f32[N-1]{y[i]:f32[N-1]=x[i+1];return y;}';
  assert.deepEqual(run(source, input([3], [10, 20, 30])).data, Float32Array.of(20, 30));
});

test('invalid programs give source coordinates', () => {
  for (const s of [
    'y[i]=x[i+1];',
    'y[i]:f32[N]=x[i+1];',
    'y[i]:f32[N]=sum(k) x[k+1];',
    'y[i]=x[i,i];',
    'y[i]=x[j];',
    'x[i]=2;',
    'y[i]=x[i];y[i]=x[i];',
    'y[i]=x[i*i];',
    'y[i]=min(x[i]);',
    'y[i]:f32[2]=x[i];',
    'y[i,j]=x[i];',
    'y[i]=x[i]+;',
    'y[i]=x[i];return missing;',
  ]) {
    assert.throws(() => parse('fn f(x:f32[N]):f32[N]{\n  ' + s + ' return y;}'), (e: unknown) => {
      assert.ok(e instanceof TixSyntaxError, String(e));
      assert.equal(e.line, 2, `${s}: ${e.message}`);
      assert.match(e.message, /^2:\d+ /);
      return true;
    });
  }
  assert.throws(() => parse('fn f(x:f32[N+1]):f32[N]{return x;}'), /^TixSyntaxError: 1:\d+|1:\d+/);
});

test('a read whose bound depends on the shape symbols must be proven inside its axis', () => {
  const rejected = (s: string, message: RegExp) =>
    assert.throws(() => parse(s), (e: unknown) => {
      assert.ok(e instanceof TixSyntaxError, String(e));
      assert.match(e.message, message, s);
      return true;
    });
  // with N = 3 the last element reads x[4]: the review's example (PR #2)
  rejected('fn f(x:f32[N]):f32[N]{y[i]=x[i]+x[2*i];return y;}', /^1:35 Index not proven inside axis: highest 2\*N - 2, axis N$/);
  rejected('fn f(x:f32[N]):f32[N]{y[i]=x[i]+x[-i];return y;}', /^1:35 Index not proven inside axis: lowest -N \+ 1$/);
  // i < M, but x has N elements
  rejected('fn f(x:f32[N],w:f32[M]):f32[M]{y[i]:f32[M]=x[i+0]+w[i];return y;}', /Index not proven inside axis: highest M - 1, axis N$/);
  // D may be 0, and then x[i,0] does not exist
  rejected('fn f(x:f32[1,D]):f32[1]{y[i]=x[i,0];return y;}', /Index not proven inside axis: highest 0, axis D$/);
  // proven: i < N reads at most x[N-1] of 2*N elements; x[i,a,0] runs only when the loop over a < D does, so D >= 1
  const wide = parse('fn f(x:f32[2*N],w:f32[N]):f32[N]{y[i]=w[i]+x[i+0];return y;}').fn('f');
  assert.deepEqual(evaluate(wide, { x: input([4], [1, 2, 3, 4]), w: input([2], [10, 20]) }).data, Float32Array.of(11, 22));
  const first = 'fn f(x:f32[1,D,D]):f32[1]{y[i]=max(a) x[i,a,0];return y;}';
  assert.deepEqual(run(first, input([1, 2, 2], [1, 2, 3, 4])).data, Float32Array.of(3));
});

test('statements are IR values with their source location', () => {
  const mod = parse('fn f(x:f32[N]):f32[N] {\n  y[i] = x[i] * 2;\n  return y;\n}', 'demo.tix');
  const f = mod.fn('f');
  const y = f.values('define')[0];
  assert.equal(y.attrs.tensor, 'y');
  assert.match(String(y.loc?.where), /^demo\.tix:2:\d+$/);
  assert.ok(String(f).includes('%3 = mul %1, %2'), String(f));
});
