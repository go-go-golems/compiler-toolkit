import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.ts';
import { resolve } from '../src/resolve.ts';
import { infer } from '../src/infer.ts';
import { elaborate, verify } from '../src/core.ts';
import { display, int, bool } from '../src/types.ts';

const check = (s: string) => elaborate(infer(resolve(parse(s))));
const principal = (s: string) => display(check(s).result);

test('the parameter and enclosing let are different bindings even when shadowed', () => {
  const c = check('let x = 5 in (x, (fun x -> x) true)');
  const [a,b] = Object.values(c.uses);
  assert.notEqual(a.binder, b.binder);
  assert.equal(display(c.result), '(Int * Bool)');
});

test('initializer sees the old scope and errors identify exact use spans', () => {
  assert.equal(principal('let x = 3 in let x = x + 1 in x'), 'Int');
  assert.throws(() => check('let x = x in x'), /\[8,9\) unbound variable x/);
  assert.throws(() => check('fun x -> x x'), /\[9,12\) infinite type.*\[9,10\).*\[11,12\)/);
});

test('parse diagnostics and i32 literal bounds', () => {
  for (const invalid of ['let =', '(1,)', '1 == 2 == 3', 'fun if -> 1', '1 +', 'if true then 1', 'x!', ''])
    assert.throws(() => parse(invalid));
  for (const s of ['2147483648', '-2147483649']) assert.throws(() => parse(s), /outside i32/);
  assert.throws(() => parse('let rec x = 1 in x'), /requires a function/);
});

test('principal schemes canonicalize by first occurrence', () => {
  assert.equal(principal('fun x -> x'), 'forall a. a -> a');
  assert.equal(principal('fun f -> fun x -> f x'), 'forall a b. (a -> b) -> a -> b');
  assert.equal(principal('fun f -> fun g -> fun x -> f (g x)'), 'forall a b c. (a -> b) -> (c -> a) -> c -> b');
  assert.equal(principal('fun p -> (snd p, fst p)'), 'forall a b. (a * b) -> (b * a)');
  assert.equal(principal('let rec loop = fun x -> loop x in loop'), 'forall a b. a -> b');
});

test('let is polymorphic, parameters are monomorphic', () => {
  const body = '(f 1, f false)';
  assert.equal(principal('let f = fun x -> x in ' + body), '(Int * Bool)');
  assert.throws(() => check('fun f -> ' + body), /incompatible types/);
});

test('normalize environment links before excluding captured variables', () => {
  assert.equal(principal('fun x -> let k = fun y -> x in (k true, k 0)'), 'forall a. a -> (a * a)');
  assert.throws(() => check('fun f -> let x = f 1 in if x then x + 1 else 0'), /incompatible/);
  assert.equal(principal('fun f -> let x = f 1 in (x,x)'), 'forall a. (Int -> a) -> (a * a)');
});

test('one monotype throughout recursive calls, independent types after generalization', () => {
  const c = check('let rec f = fun x -> if true then x else f x in (f true, f 1)');
  assert.equal(display(c.result), '(Bool * Int)');
  assert.equal(Object.values(c.uses).filter(u => u.self).length, 1);
  assert.throws(() => check('let rec f = fun x -> f (x,x) in 1'), /infinite type/);
});

test('verify explicit instantiation witnesses independently of inference', () => {
  const c = check('let id = fun x -> x in (id true, id 42)');
  const calls = Object.entries(c.uses).filter(([,u]) => u.arguments.length);
  assert.deepEqual(calls.map(([,u]) => u.arguments), [[bool],[int]]);
  const [id,use] = calls[0];
  assert.throws(() => verify({ ...c, uses: { ...c.uses, [id]: { ...use, arguments: [int] } } }), /invalid Core/);
});

test('reject inconsistent branch, operator, application and projection types', () => {
  for (const source of ['if 1 then 0 else 0', 'if false then 0 else true', 'true + 1', 'true == false', '1 2', 'fst 1'])
    assert.throws(() => check(source), /incompatible types/);
});
