// The passes keep the meaning: exact ones bit for bit against the revision before, the ones that change rounding
// within the origin's running error bound (check.ts), on every corpus program; and their rules' edges.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkMeaning } from '../src/check.ts';
import { exprText, statements } from '../src/ir.ts';
import { parse } from '../src/parser.ts';
import { optimize, relation } from '../src/passes.ts';

const programs = ['attention', 'conv2d', 'layernorm', 'matmul', 'mlp', 'softmax'];
const corpus = (p: string) => parse(readFileSync(new URL(`../corpus/${p}.tix`, import.meta.url), 'utf8'));

for (const p of programs)
  test(`${p}: each pass keeps the meaning`, () => {
    const origin = corpus(p);
    for (const pipeline of [['inline'], ['split-sum'], ['contract'], ['split-k:4'], ['split-max:4'], ['inline', 'split-sum', 'contract']]) {
      let before = origin;
      for (const [i, pass] of pipeline.entries()) {
        const after = optimize(before, [pass]);
        const base = relation(pass) === 'exact' ? before : origin;
        const r = checkMeaning(base.fn(p), after.fn(p), relation(pass));
        assert.ok(r.ok, `${p} ${pipeline.slice(0, i + 1).join(',')}: ${'reason' in r ? r.reason : ''}`);
        assert.ok(r.cases > 0);
        before = after;
      }
    }
  });

const one = (source: string, passes: string[]) => {
  const f = optimize(parse(source), passes).fns[0];
  return statements(f).map(s => `${s.name} = ${exprText(s.expr)}`).join('; ');
};

test('inline substitutes a pointwise statement read once, and keeps one read twice', () => {
  const src = 'fn f(x:f32[N,N]):f32[N,N] { z[i,j]=x[i,j]*2; y[i,j]=z[j,i]+1; return y; }';
  assert.equal(one(src, ['inline']), 'y = x[i3, i2] * 2 + 1');
  const twice = 'fn f(x:f32[N]):f32[N] { z[i]=x[i]*2; y[i]=z[i]+z[i]; return y; }';
  assert.equal(one(twice, ['inline']), one(twice, []));
});

test('split-sum and split-k split one-axis sums; a fused sum and a split sum are left alone', () => {
  const src = 'fn f(x:f32[N,K]):f32[N] { y[i] = sum(k) x[i,k]; return y; }';
  assert.match(one(src, ['split-sum']), /sum\(i1\/block < ceil\(K \/ 4\)\) sum\(i1\/lane < min\(4, K - 4\*i1\/block\)\)/);
  assert.match(one(src, ['split-k:8']), /sum\(i1\/chunk < ceil\(K \/ 8\)\) sum\(i1\/lane < min\(8, K - 8\*i1\/chunk\)\)/);
  const mm = 'fn f(a:f32[M,K],b:f32[K,N]):f32[M,N] { y[i,j] = sum(k) a[i,k]*b[k,j]; return y; }';
  const fused = one(mm, ['contract']);
  assert.match(fused, /^y = sum\.fused\(i2\) a\[i0, i2\] \* b\[i2, i1\]$/);
  assert.equal(one(mm, ['contract', 'split-k:4']), fused);
  assert.equal(one(src, ['split-k:4', 'split-k:4']), one(src, ['split-k:4']));
  assert.throws(() => optimize(parse(src), ['split-k:4', 'split-k:4:y']), /already split; a nested split needs an extent/);
  assert.throws(() => optimize(parse(src), ['split-k:0']), /width must be a positive integer/);
  assert.throws(() => optimize(parse(src), ['unroll']), /Unknown pass unroll/);
});

test('split-k of named statements only', () => {
  const src = 'fn f(x:f32[N,K]):f32[N] { a[i] = sum(k) x[i,k]; y[i] = sum(k) x[i,k] + a[i]; return y; }';
  const out = one(src, ['split-k:4:y']);
  assert.ok(out.startsWith('a = sum(i1) x[i0, i1]; '), out);
  assert.match(out, /y = sum\(i3\/chunk/);
});

test('contract makes fma from both operand orders and keeps a lone multiply', () => {
  assert.equal(one('fn f(x:f32[N]):f32[N] { y[i] = x[i]*2 + 1; return y; }', ['contract']), 'y = fma(x[i0], 2, 1)');
  assert.equal(one('fn f(x:f32[N]):f32[N] { y[i] = 1 + x[i]*2; return y; }', ['contract']), 'y = fma(x[i0], 2, 1)');
  assert.equal(one('fn f(x:f32[N]):f32[N] { y[i] = x[i]*2; return y; }', ['contract']), 'y = x[i0] * 2');
});

test('the passes leave the parsed module as it was (optimize works on a clone)', () => {
  const m = corpus('mlp');
  const before = String(m);
  optimize(m, ['inline', 'split-sum', 'contract']);
  assert.equal(String(m), before);
});
