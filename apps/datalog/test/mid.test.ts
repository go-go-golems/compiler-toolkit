import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { datalog } from '../src/index.ts';
import { lower, open, withMid } from '../src/mid.ts';
import { random } from './random.ts';
import { sorted } from './updates.ts';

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
    const linear = open(g.get('mid'), { engine });
    for (const name of ['points', 'field', 'alias']) assert.deepEqual(sorted(linear.relation(name).rows()), sorted(db.relation(name).rows()), engine + ' ' + name);
  }
  assert.equal(g.runs('mid'), 1);
});

test('random programs: both executors, every strategy, with and without the optimizer', () => {
  const r = random(7);
  for (let i = 0; i < 120; i++) {
    const { source, arity } = r.program(), g = withMid(datalog.compiler(source), { rows: 1024 });
    g.set('strategy', r.pick(Object.values(datalog.strategies)));
    const db = datalog.open(g.get('program')), engine = i % 4 ? 'wasm' : 'mid', plan = i % 2 ? mid.standard : undefined;
    const linear = open(g.get('mid'), { engine, plan });
    for (const name of Object.keys(arity)) if (new RegExp(`\\b${name}\\(`).test(source))
      assert.deepEqual(sorted(linear.relation(name).rows()), sorted(db.relation(name).rows()), `${engine} ${name}\n${source}`);
  }
});

test('a relation can have the name of something in the generated module', () => {
  const g = withMid(datalog.compiler('memory(a,b). memory(b,c). update(X,Y) :- memory(X,Y). update(X,Z) :- update(X,Y), memory(Y,Z).'), { rows: 8 });
  for (const engine of ['mid', 'wasm'] as const) assert.equal(open(g.get('mid'), { engine }).relation('update').size, 3);
});

test('room is a power of two for each relation, within a limit', () => {
  const program = datalog.compiler('edge(a,b). pair(X,Y) :- edge(X,A), edge(Y,B).').get('program');
  const room = (options: Parameters<typeof lower>[1]) => lower(program, options).relations.map(r => r.room);
  assert.deepEqual(room({}), [2 ** 20, 2 ** 20]);
  assert.deepEqual(room({ rows: 8 }), [8, 8]);
  assert.deepEqual(room({ rows: { pair: 64 } }), [2 ** 20, 64]);
  const lowered = lower(program, { rows: { pair: 64, edge: 16 } });
  assert.deepEqual(lowered.resized({ edge: 32 }).relations.map(r => r.room), [32, 64]);
  assert.throws(() => lower(program, { rows: 1000 }), /not a power of two/);
  assert.throws(() => lower(program, { rows: { edge: 0 } }), /not a power of two/);
  assert.throws(() => lower(program, { rows: { egde: 8 } }), /unknown predicate egde/);
  assert.throws(() => lower(program, { rows: 2 ** 30 }), /more than 4 GB/);
  assert.throws(() => lower(program, { rows: 8, limit: 65536 }), /more than the limit of 65536/);
  assert.throws(() => lower(program, { rows: { pair: 64, edge: 16 }, limit: lowered.bytes }).resized({ pair: 128 }), /more than the limit/);
});
