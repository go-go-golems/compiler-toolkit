import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hm, type Type } from '@go-go-golems/ctk-hm';

function compile(source: string, entry?: Type) {
  return hm.compiler(source).set('entry',entry).get('closures');
}
const run = (source: string) => hm.run(compile(source));
const { int, bool, pair, arrow } = hm;

test('composition, passive inspection and changing the requested entry', () => {
  const g = hm.compiler('fun x -> x');
  const extended = g.node('size', ['closures'], p => p.functions.length);
  const outputs = extended.stages().filter(s => !!s.label);
  assert.equal(outputs.get('core').help({ revision: 5 }).detail, 'Look up use IDs in Core for revision 5');
  assert.ok(outputs.describe().every(d => d.runs === 0));
  assert.equal(g.runs('source'),0);
  assert.equal(hm.display(g.get('schemes').result),'forall a. a -> a');
  assert.equal(g.runs('instances'),0);
  assert.throws(() => g.get('closures'), /choose a concrete entry type/);
  const core = g.get('core');
  for (const t of [int, bool, int]) {
    g.set('entry', arrow(t,t));
    const value = t === int ? 21 : true;
    assert.equal(hm.run(g.get('closures'), { args: [value] }), value);
    assert.equal(extended.get('size'),1);
  }
  assert.equal(g.get('core'),core);
  assert.equal(g.runs('core'),1);
  assert.equal(g.runs('inferred'),1);
  assert.equal(g.runs('closures'),3);
  g.set('entry',arrow(int,bool));
  assert.throws(() => g.get('instances'),/incompatible types/);
  g.set('source','fun x -> x == 1');
  assert.equal(hm.run(g.get('closures'),{ args:[1] }),true);
});

test('demanded specializations share code across repeated uses', () => {
  const g = hm.compiler('let id = fun x -> x in let f = fun y -> id (id y) in (f 21, (f true, f 22))');
  const compiled = g.get('closures');
  assert.deepEqual(hm.run(compiled), [21,[true,22]]);
  const p = g.get('instances');
  assert.deepEqual(p.work,{ requests:7, hits:3, emitted:4 });
  assert.equal(p.functions.length,4);
  assert.equal(new Set(p.functions.map(f => f.name + hm.display(f.type))).size,4);
  assert.equal(compiled.maxCaptures,1);
  assert.ok(g.get('inferred').work.constraints > 0);
});

test('one local function per enclosing specialization', () => {
  const g = hm.compiler('let k = fun x -> let f = fun y -> x in f 2 in (k 3, k true)');
  assert.deepEqual(hm.run(g.get('closures')), [3,true]);
  assert.deepEqual(g.get('instances').functions.filter(f => f.name === 'f').map(f => hm.display(f.type)),
    ['Int -> Int','Int -> Bool']);
});

test('captured slots flow through intermediate closures without aliasing', () => {
  const p = compile('let make = fun x -> fun y -> fun z -> x + y + z in let a = make 2 in let b = make 8 in (a 1 3, b 1 3)');
  assert.equal(p.maxCaptures,2);
  assert.deepEqual(hm.run(p),[6,12]);
  assert.deepEqual(hm.run(p),[6,12]);
});

test('distinct recursive activations retain their own parameter after a call', () => {
  const sum = compile('let rec sum = fun n -> if n == 0 then 0 else n + sum (n + -1) in sum');
  assert.equal(hm.run(sum,{ args: [100] }),5050);
  assert.equal(sum.functions.length,1);
  assert.equal(sum.maxCaptures,0);
});

test('recursive instances can close over an outer variable and escape', () => {
  const src = 'let mk = fun x -> let rec go = fun n -> if n == 0 then x else go (n + -1) in go in (mk true 5,mk 21 3)';
  assert.deepEqual(run(src), [true,21]);
});

test('recursive self-reference inside a nested function is captured', () => {
  const src = 'let rec f = fun x -> fun y -> if x == 0 then y else f (x + -1) y in (f 2 3,f 2 true)';
  assert.deepEqual(run(src),[3,true]);
});

test('unused syntactic functions are omitted, strict let results are still evaluated', () => {
  const p = compile('let unused = fun x -> x in 41 + 1');
  assert.equal(p.functions.length,0);
  const g = compile('let rec loop = fun x -> loop x in let unused = loop 2 in 42');
  assert.throws(() => hm.run(g,{ budget: 100 }),/budget exhausted/);
  assert.equal(run('let rec loop = fun x -> loop x in if true then 1 else loop false'),1);
});

test('generalized application shares a uniform closure at different use types', () => {
  const g = hm.compiler('let id = (fun f -> f) (fun x -> x) in (id (1,true),id false)');
  assert.equal(g.get('instances').uniform.length,1);
  assert.deepEqual(hm.run(g.get('closures')), [[1,true],false]);
});

test('argument boundaries include curried application and concrete higher-order inputs', () => {
  const arrowInt = arrow(int,int);
  const twice = compile('fun f -> fun x -> f (f x)',arrow(arrowInt,arrowInt));
  const inc = hm.run(compile('fun x -> x + 1'));
  assert.equal(hm.run(twice, {args: [inc,40]}),42);
  assert.throws(() => hm.run(twice,{ args: [true] }),/expected an argument/);
  const predicate = hm.run(compile('fun x -> x == 1'));
  assert.throws(() => hm.run(twice,{ args:[predicate] }),/expected an argument/);
  assert.throws(() => hm.run(compile('1'),{args:[1]}),/too many/);
});

test('product arguments, integer boundaries and precedence', () => {
  const p = compile('fun p -> if snd p then fst p + 1 else 0', arrow(pair(int,bool),int));
  assert.equal(hm.run(p, { args:[[2147483647,true]] }), -2147483648);
  assert.throws(() => hm.run(p, { args:[[1.5,true]] }), /expected an argument/);
  assert.equal(run('(fun x -> x + -1) -2147483648 + 3 == -2147483646'),true);
  assert.equal(run('fst snd (false,(3,true))'),3);
});

test('entry layouts can contain separately instantiated polymorphic components', () => {
  const p = compile('let id = fun x -> x in (id,id)',pair(arrow(int,int),arrow(bool,bool)));
  const result = hm.run(p);
  assert.ok(Array.isArray(result));
  assert.equal(hm.run(compile('fun f -> f 4',arrow(arrow(int,int),int)),{args:[result[0]]}),4);
  assert.equal(hm.run(compile('fun f -> f true',arrow(arrow(bool,bool),bool)),{args:[result[1]]}),true);
});

test('graph types reject inconsistent compile-time inputs', () => {
  const g = hm.compiler('true');
  if (false) {
    // @ts-expect-error use a type expression for an entry, not its displayed spelling
    g.set('entry', 'Bool');
    // @ts-expect-error unknown stage
    g.get('plan');
  }
  assert.equal(hm.run(g.get('closures')),true);
});

test('a tail call through let and either branch returns directly to the caller', () => {
  const p = compile(`
    let rec go = fun n ->
      if n == 0 then 0
      else if n == 1 then let k = n + -1 in go k
      else go (n + -1)
    in go
  `);
  const body = p.functions[0].instructions;
  // The VM drops a frame only for a call whose continuation is return.
  const continuations = body.flatMap((i,pc) => i.op === 'call' ? [body[pc+1].op] : []);
  assert.deepEqual(continuations,['return','return']);
  assert.equal(hm.run(p,{args:[2]}),0);
});
