import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { datalog } from '../src/index.ts';
import { evaluate, lower, withMid } from '../src/mid.ts';
import { tupleKey } from '../src/relation.ts';
import { random } from './random.ts';

const sorted = (rows: Iterable<readonly any[]>) => [...rows].map(tupleKey).sort();

test('the points-to analysis has the same rows on the executor, on Mid and on Wasm', () => {
  const g = withMid(datalog.compiler(`
    alloc(p,box). alloc(q,value). copy(r,p). store(r,key,q). load(s,p,key). store(s,next,p). load(t,q,next).
    points(V,S) :- alloc(V,S).
    points(D,S) :- copy(D,V), points(V,S).
    field(A,F,B) :- store(X,F,Y), points(X,A), points(Y,B).
    points(D,B) :- load(D,X,F), points(X,A), field(A,F,B).
    alias(X,Y) :- points(X,A), points(Y,A).
  `), { rows: 256 });
  const db = datalog.open(g.get('program'));
  for (const engine of ['mid', 'wasm'] as const) {
    const run = evaluate(g.get('mid'), { engine });
    for (const name of ['points', 'field', 'alias']) assert.deepEqual(sorted(run.rows(name)), sorted(db.relation(name).rows()), engine + ' ' + name);
  }
  assert.equal(g.runs('mid'), 1);
});

test('random programs: both executors, every strategy, with and without the optimizer', () => {
  const r = random(7);
  for (let i = 0; i < 120; i++) {
    const { source, arity } = r.program(), g = withMid(datalog.compiler(source), { rows: 1024 });
    g.set('strategy', r.pick(Object.values(datalog.strategies)));
    const db = datalog.open(g.get('program')), engine = i % 4 ? 'wasm' : 'mid', plan = i % 2 ? mid.standard : undefined;
    const run = evaluate(g.get('mid'), { engine, plan });
    for (const name of Object.keys(arity)) if (new RegExp(`\\b${name}\\(`).test(source))
      assert.deepEqual(sorted(run.rows(name)), sorted(db.relation(name).rows()), `${engine} ${name}\n${source}`);
  }
});

test('a relation can have the name of something in the generated module', () => {
  const g = withMid(datalog.compiler('memory(a,b). memory(b,c). evaluate(X,Y) :- memory(X,Y). evaluate(X,Z) :- evaluate(X,Y), memory(Y,Z).'), { rows: 8 });
  for (const engine of ['mid', 'wasm'] as const) assert.equal(evaluate(g.get('mid'), { engine }).rows('evaluate').length, 3);
});

test('a relation that outgrows its area stops the run', () => {
  const g = withMid(datalog.compiler('edge(a,b). edge(b,c). edge(c,a). pair(X,Y) :- edge(X,A), edge(Y,B).'), { rows: 8 });
  assert.throws(() => evaluate(g.get('mid')), /unreachable/);
  const program = g.get('program');
  assert.throws(() => lower(program, { rows: 1000 }), /not a power of two/);
  assert.throws(() => lower(program, { rows: 2 ** 30 }), /more than 4 GB/);
});
