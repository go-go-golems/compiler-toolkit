// prolog.open(text).query(goal): the callers of the design, when things happen, and who closes the engine.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { engines, optimize, prolog, readGoal, solutions, SourceError, Uncaught, writeq } from '../src/index.ts';
import type { EngineFactory } from '../src/index.ts';
import type { Cmp } from '../src/cells.ts';
import { small } from './conform.ts';

const LIKES = `
  :- op(700, xfx, likes).
  ann likes tea.
  bob likes milk.
  bob likes tea.
  :- dynamic(hates/2).
  both(X, Y) :- X likes D, Y likes D, X = Y.
  app([], L, L).
  app([H|T], L, [H|R]) :- app(T, L, R).`;
/** wasm, with a count of the engines that are open and of the ones that were made */
function counted() {
  const count = { made: 0, open: 0, searches: 0 };
  const engine: EngineFactory = (program, bytes) => {
    const e = engines.wasm(program, bytes);
    count.made++; count.open++;
    return { ...e, start: () => { count.searches++; return e.start(); }, redo: () => { count.searches++; return e.redo(); }, close: () => { count.open--; e.close(); } };
  };
  return { count, engine };
}
const lines = (goal: string, program = prolog.open(LIKES, { compile: small }), limit?: number) => program.query(goal).all(limit).map(String);

test('the smallest caller', () => {
  const program = prolog.open(LIKES), found: string[] = [];
  for (const answer of program.query('Who likes tea')) found.push(String(answer));
  assert.deepEqual(found, ['Who = ann', 'Who = bob']);
  assert.equal(String(program.query('app(X, [Y], [1, 2])').first()), 'X = [1], Y = 2');
  assert.equal(program.query('tea likes _').first(), undefined);
});

test('an answer as text reads as a goal', () => {
  for (const [goal, want] of [
    ['bob likes tea', ['yes']], ['X = Y', ['Y = X']], ['X = f(Y, _, Z, Y)', ['X = f(Y,_A,Z,Y)']], ['app(X, Y, [1|T])', ['X = [], Y = [1|T]', 'X = [1], T = Y', 'X = [1,_A], T = [_A|Y]']], ['_X = 1', ['yes']],
    ['X = (a, b), Y = (:-), Z = - 1, U = (a likes b)', ['X = (a,b), Y = (:-), Z = -1, U = (a likes b)']], ["X = 'B c'", ["X = 'B c'"]], ['X = [Y, Z, _A], Z = _B, U = _B', ['X = [Y,Z,_A], U = Z']], ['1 = 2', []],
  ] as [string, string[]][]) assert.deepEqual(lines(goal, undefined, 3), want, goal);
});

test('an answer keeps its terms, in which a variable is one object', () => {
  const program = prolog.open(LIKES, { compile: small }), answer = program.query('X = f(Y, _), Z = Y').first()!, { bindings } = answer;
  assert.deepEqual([...bindings.keys()], ['X', 'Y', 'Z']);
  const x = bindings.get('X') as any;
  assert.equal(x.args[0], bindings.get('Y'));
  assert.equal(x.args[0], bindings.get('Z'));
  assert.deepEqual(x.args.map((v: any) => v.name), ['Y', '_A']);
  assert.equal(writeq(x), 'f(Y,_A)');
});

test('the parts of a query can be replaced, or used one by one', () => {
  const plain = prolog.open(LIKES, { engine: 'mid', plan: false, compile: small });
  assert.deepEqual(plain.query('X likes tea').all().map(String), ['X = ann', 'X = bob']);
  const compiled = plain.compile('X likes tea');
  optimize(compiled);
  const engine = engines.wasm(compiled.program, compiled.at.end);
  assert.deepEqual([...solutions(compiled, engine)].map(values => writeq(values[0])), ['ann', 'bob']);
  assert.throws(() => prolog.open('', { engine: 'jit' as any }), /no engine jit: mid, wasm, native/);
});

test('machine code: an answer copies the pages that it stands on, and no more', () => {
  const run = prolog.open('p(0). p(N) :- p(M), N is M + 1. long(N, [N|L]) :- N > 0, M is N - 1, long(M, L). long(0, []).', { engine: 'native' });
  assert.deepEqual(run.query('p(X)').all(3).map(String), ['X = 0', 'X = 1', 'X = 2']);
  const { bindings } = run.query('long(3000, L), long(20000, _)').first()!;          // 24 KB, in a memory of 104 MB
  assert.match(writeq(bindings.get('L')!), /^\[3000,2999,.*,2,1\]$/);
});

test('what a program writes comes in pieces, before the next goal runs', () => {
  const text = "hello(X) :- write('Hello '), writeq(X), nl. show([]). show([X|L]) :- hello(X), show(L).", pieces: string[] = [], write = (s: string) => { pieces.push(s); };
  for (const engine of ['mid', 'wasm', 'native'] as const) {
    pieces.length = 0;
    const run = prolog.open(text, { engine, compile: small, write }).query("show(['B', c]) ; hello(X), X = 1 ; hello(f(Y, Y)), 1 =:= 1 // 0");
    assert.equal(String(run.next().value), 'yes');
    assert.deepEqual(pieces.splice(0), ['Hello ', "'B'", '\n', 'Hello ', 'c', '\n'], engine);
    assert.equal(String(run.next().value), 'X = 1');
    assert.match(pieces.splice(0).join(''), /^Hello _G\d+\n$/);
    assert.throws(() => run.next(), /zero_divisor/);
    assert.match(pieces.join(''), /^Hello f\((_G\d+),\1\)\n$/);
  }
  // Who gets the text can end the run, and an error in it goes to who asked for the answer. The next question begins from the start.
  const { count, engine } = counted(), left: string[] = [];
  const program = prolog.open(`p :- write(1), write(2). ${text}`, { engine, compile: small, write: s => { left.push(s); if (s === '1') run.close(); if (s === 'oops') throw Error('the pipe is closed'); } });
  const run = program.query('p');
  assert.equal(run.next().done, true);
  assert.throws(() => program.query('write(oops), write(3)').first(), /the pipe is closed/);
  assert.equal(String(program.query('hello(c), X = 1').first()), 'X = 1');
  assert.deepEqual([left, count.open], [['1', 'oops', 'Hello ', 'c', '\n'], 0]);
});

test('one level below: the terms that a program writes, a run that is given up while it writes, and bench', () => {
  const c = prolog.open('p(N, S) :- atom_codes(A, [0\'a, N]), write(A), nl, atom_length(A, S).', { compile: small }).compile("p(0'b, S)"), e = engines.wasm(c.program, c.at.end), told: string[] = [];
  assert.throws(() => [...solutions(c, e)], /the program writes, and nobody listens/);
  assert.deepEqual([...solutions(c, e, () => false)], []);
  for (let twice = 0; twice < 2; twice++) assert.deepEqual([...solutions(c, e, (how, t) => { told.push(`${how} ${writeq(t)}`); })].map(ts => writeq(ts[0])), ['2']);
  assert.deepEqual(told, ['write ab', "write '\\n'", 'write ab', "write '\\n'"]);
  assert.equal(e.bench(10), 10);
  const silent = prolog.open('p.').compile('p');
  assert.equal(engines.wasm(silent.program, silent.at.end).resume, undefined);
});

test('a long list is read back, written, and read as a goal', () => {
  const program = prolog.open('long(N, [N,_|L]) :- N > 0, !, M is N - 1, long(M, L).\nlong(0, []).'), answer = program.query('long(10000, L)').first()!;
  let n = 0;
  for (let l = answer.bindings.get('L')!; l.type === 'cmp'; l = l.args[1]) n++;
  assert.equal(n, 20000);
  assert.match(String(answer), /^L = \[10000,_A,9999,_B,.*,1,_[A-Z]+\d*\]$/);
  const { args: [, list] } = readGoal(String(answer)) as Cmp;
  assert.equal(writeq(list), writeq(answer.bindings.get('L')!));
  assert.throws(() => program.query(`X = 1, ${answer}`).first(), /a clause of \$query\/2 can write \d+ cells: more than the heap test keeps free/);    // no text can hold it
});

test('looking at a program compiles nothing', () => {
  const { count, engine } = counted(), program = prolog.open(LIKES, { engine, compile: small });
  assert.deepEqual(program.predicates.get('likes/2'), { key: 'likes/2', clauses: 3, dynamic: false, at: { line: 3, column: 3 } });
  assert.deepEqual(program.predicates.get('hates/2'), { key: 'hates/2', clauses: 0, dynamic: true, at: { line: 6, column: 3 } });
  assert.deepEqual([...program.predicates.keys()], ['likes/2', 'both/2', 'app/3', 'hates/2']);
  assert.deepEqual(program.operators, [{ priority: 700, type: 'xfx', name: 'likes' }]);
  assert.equal(program.clauses.length, 6);
  program.query('X likes tea');
  assert.equal(count.made, 0);
});

test('the next answer is searched when it is asked for', () => {
  const { count, engine } = counted(), program = prolog.open('p(1). p(2). p(X) :- p(X).', { engine, compile: small });
  const run = program.query('p(X)');
  assert.deepEqual([count.made, count.searches], [0, 0]);
  assert.equal(String(run.next().value), 'X = 1');
  assert.deepEqual([count.made, count.searches], [1, 1]);
  const other = program.query('p(X), X = 2');                 // a run of its own at the same time
  assert.equal(String(other.next().value), 'X = 2');
  assert.deepEqual(run.all(3).map(String), ['X = 2', 'X = 1', 'X = 2']);
  assert.equal(String(other.next().value), 'X = 2');
  assert.equal(count.open, 1);
  assert.equal(count.searches, 6);
  other.close();
  assert.equal(count.open, 0);
});

test('the engine is closed at the end, by first, all, close and break, and after an error', () => {
  const { count, engine } = counted(), program = prolog.open('p(1). p(2). q(X) :- p(X), Y is X - 1, 0 =:= 1 // Y.', { engine, compile: small });
  const ends: [string, () => void][] = [
    ['the end', () => { for (const _ of program.query('p(X)')); }],
    ['first', () => { program.query('p(X)').first(); }],
    ['all', () => { program.query('p(X)').all(1); }],
    ['all of nothing', () => { assert.deepEqual(program.query('p(X)').all(0), []); }],
    ['break', () => { for (const _ of program.query('p(X)')) break; }],
    ['close', () => { const run = program.query('p(X)'); run.next(); run.close(); run.close(); assert.deepEqual(run.next(), { done: true, value: undefined }); assert.equal(run.first(), undefined); }],
    ['close before the first', () => { const run = program.query('p(X)'); run.close(); assert.deepEqual(run.all(), []); }],
    ['an error', () => { const run = program.query('q(X)'); assert.throws(() => run.next(), /zero_divisor/); assert.equal(run.next().done, true); }],
  ];
  for (const [what, end] of ends) { end(); assert.equal(count.open, 0, what); }
  assert.equal(count.made, ends.length - 2);
});

test('an error that the program does not catch has its term, a message, and the answers in front of it', () => {
  const { at } = prolog.open(LIKES, { compile: small }).compile('X = oops, bob likes Y');
  /** the second answer becomes an error, whose term is the value of X */
  const engine: EngineFactory = (program, bytes) => {
    const e = engines.wasm(program, bytes);
    return { ...e, redo: () => { e.redo(); const dv = e.memory(); dv.setInt32(at.error, dv.getInt32(at.heap, true), true); return 2; } };
  };
  const program = prolog.open(LIKES, { engine, compile: small });
  for (const [goal, message] of [
    ['X = error(type_error(callable, (a likes B, 1)), _), bob likes Y', 'uncaught error: type_error(callable,(a likes _A,1))'], ['X = oops, bob likes Y', 'uncaught error: oops'],
  ]) assert.throws(() => program.query(goal).all(), (e: unknown) => {
    assert.ok(e instanceof Uncaught);
    assert.equal(e.message, message);
    assert.deepEqual(e.found.map(values => writeq(values.at(-1)!)), ['milk']);
    return true;
  });
});

test('mistakes in a text are reported before anything is compiled', () => {
  const { count, engine } = counted(), at = (line: number, column: number) => (e: unknown) => e instanceof SourceError && e.at?.line === line && e.at.column === column;
  assert.throws(() => prolog.open('p(1).\n p(2.'), at(2, 5));
  assert.throws(() => prolog.open("p(1).\n '$p'(2)."), at(2, 2));
  assert.throws(() => prolog.open(":- dynamic('$p'/1)."), at(1, 1));
  const program = prolog.open(LIKES, { engine, compile: small });
  assert.throws(() => program.query('X likes likes Y'), at(1, 15));
  assert.throws(() => program.compile('X likes'), at(1, 8));
  assert.equal(count.made, 0);
});
test('a number as a goal is reported when the goal is read', () => {
  const program = prolog.open(LIKES, { compile: small });
  assert.throws(() => program.query('X likes tea, 1'), SourceError);
  assert.throws(() => prolog.open('p :- q, 1.'), SourceError);
});

test('the terminal command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'prolog-')), file = join(dir, 'likes.pl'), bin = fileURLToPath(new URL('../bin/prolog.mjs', import.meta.url)), flags = ['--conditions=ctk-source', '--stack-size=4000', bin];
  const run = (args: string[], input = '') => { const r = spawnSync(process.execPath, [...flags, ...args], { input, encoding: 'utf8' }); return [r.status, r.stdout, r.stderr]; };
  try {
    writeFileSync(file, LIKES);
    assert.deepEqual(run([file, 'Who likes D', '--limit', '1', '--plan', 'none', '--engine', 'mid']), [0, 'Who = ann, D = tea\n...\n', '']);
    assert.deepEqual(run([file, 'tea likes X']), [0, 'no\n', '']);
    const mistake = 'goal: line 1, column 8: the text ends in the middle of a term\n';
    assert.deepEqual(run([file, 'X likes']), [1, '', mistake]);
    assert.deepEqual(run([file], 'X likes milk.\n\n% nothing\nX likes\nann likes X\n'), [0, 'X = bob\nX = tea\n', mistake]);
    writeFileSync(file, 'p(1).\np(2.');
    assert.deepEqual(run([file, 'p(X)']), [1, '', `${file}: line 2, column 4: expected , or ) but found a full stop\n`]);
  } finally { rmSync(dir, { recursive: true }); }
});
