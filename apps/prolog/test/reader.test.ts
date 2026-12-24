// The reader against the textbook's, and the place and the words of every error.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Operators, readGoal, readProgram, tokenize } from '../src/reader.ts';
import { SourceError } from '../src/index.ts';
import type { Position, Term } from '../src/index.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { numbers } from './random.ts';
import { text } from './reference.ts';

const { Prolog } = globalThis as unknown as { Prolog: any };
const TABLE: { group: string; goal: string; program?: string }[] = Prolog.TABLE;
/** the library of package P3, until library.ts brings it */
const patch = readFileSync(new URL('../../../ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/sources/02-prototype.patch', import.meta.url), 'utf8');
const LIBRARY = patch.slice(patch.indexOf('+export const LIBRARY')).split('\n').slice(1).map(l => l.slice(1)).join('\n').split('`;')[0];
const programs = [...new Set([...Object.values(PROGRAMS).map(p => p.p), ...TABLE.map(r => r.program ?? ''), LIBRARY])];
const goals = [...Object.values(PROGRAMS).map(p => p.q), ...TABLE.map(r => r.goal)];

const placeOf = (source: string, pos: number): Position => { const before = source.slice(0, pos).split('\n'); return { line: before.length, column: before.at(-1)!.length + 1 }; };
const conj = (t: Term): Term[] => t.type === 'cmp' && t.name === ',' && t.args.length === 2 ? t.args.flatMap(conj) : [t];
/** a program as the textbook reads it: its clauses as text, with their places */
function theirs(source: string) {
  const reader = new Prolog.Reader(source), clauses: string[] = [], dynamic: string[] = [];
  for (let c, pos = reader.token.pos; (c = reader.clause()); pos = reader.token.pos) {
    const t = c.term, { line, column } = placeOf(source, pos);
    if (t.name !== ':-') clauses.push(`${line}:${column} ${text([t])}`);
    else if (t.args.length === 2) clauses.push(`${line}:${column} ${text([t.args[0], ...conj(t.args[1])])}`);
    else for (const d of conj(t.args[0]) as any[])
      if (d.name === 'op') reader.ops.add(d.args[0].value, d.args[1].value, d.args[2].value);
      else if (d.name === 'set_prolog_flag') reader.flags = { ...reader.flags, double_quotes: d.args[1].value };
      else dynamic.push(d.name);
  }
  return { clauses, reader, dynamic };
}
const ours = (source: string) => readProgram(source).clauses.map(c => `${c.at!.line}:${c.at!.column} ${text([c.head, ...c.body])}`);

test('tokens with their places', () => {
  const tokens = tokenize('first(G, X) :- ( call(G, X), ! ; X = none ).');
  assert.equal(tokens.map(t => `${t.text}${t.open ? '*' : ''}@${t.pos}`).join(' '),
    'first*@0 (@5 G@6 ,@7 X@9 )@10 :-@12 (@15 call*@17 (@21 G@22 ,@23 X@25 )@26 ,@27 !@29 ;@31 X@33 =@35 none@37 )@42 .@43 the end of the text@44');
  assert.deepEqual(tokens.slice(0, 4).map(t => t.kind), ['name', '(', 'var', ',']);
  assert.deepEqual(tokens.slice(-2).map(t => t.kind), ['end', 'eof']);
  for (const source of [...programs, ...goals]) {
    const want = Prolog.tokenize(source).map((t: any) => ({ open: false, ...t }));
    assert.deepEqual(tokenize(source), want, source);
  }
});

test('the clauses of the textbook\'s reader, for every program', () => {
  for (const source of programs.filter(p => !/module/.test(p))) assert.deepEqual(ours(source), theirs(source).clauses, source);
  assert.equal(ours(LIBRARY).length, 43);
});

/** floats, and what only a larger subset can read */
const outside = /\d\.\d/;
test('the goals of the textbook\'s reader, for every question of its table', () => {
  let same = 0, refused = 0;
  for (const { goal, program = '' } of TABLE) if (!/module/.test(program)) {
    const source = readProgram(program), { reader } = theirs(program);
    let want: string | null = null, got: string | null = null;
    try { want = text([new Prolog.Reader(goal, { ops: reader.ops, flags: reader.flags }).query().term]); } catch (e) { assert.ok(e instanceof Prolog.SyntaxProblem); }
    try { got = text([readGoal(goal, source)]); } catch (e) { assert.ok(e instanceof SourceError, String(e)); }
    if (outside.test(goal)) { refused++; assert.equal(got, null, goal); } else { same++; assert.equal(got, want, `${program} ?- ${goal}`); }
  }
  assert.deepEqual([same, refused], [189, 13]);
});

test('4000 texts with a mistake: the same term, or an error at the same place', () => {
  const next = numbers(11), int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]) => xs[int(xs.length)];
  const lines = programs.flatMap(p => { try { const { reader } = theirs(p); return p.split(/(?<=\.)\n/).map(line => ({ line, reader, source: readProgram(p) })); } catch { return []; } });
  const pool = [...new Set(lines.flatMap(l => { try { return Prolog.tokenize(l.line).map((t: any) => t.text) as string[]; } catch { return []; } }))].filter(t => !t.startsWith('the end'));
  let read = 0, wrong = 0;
  for (let i = 0; i < 4000; i++) {
    const { line, reader, source } = pick(lines), at = int(line.length + 1), to = at + int(4), k = int(4);
    const goal = k === 0 ? line.slice(0, at) + line.slice(to) : k === 1 ? line.slice(0, at) + pick(pool) + line.slice(at) : k === 2 ? line.slice(0, at) + pick(pool) + line.slice(to) : line.slice(0, at) + ' ' + pick(pool) + ' ' + line.slice(at);
    if (outside.test(goal) || goal.includes('/*') || /^\s*\?-/.test(goal)) continue;
    let want: any, got: any;
    try { want = text([new Prolog.Reader(goal, { ops: reader.ops, flags: reader.flags }).query().term]); read++; } catch (e: any) { if (!(e instanceof Prolog.SyntaxProblem)) throw e; want = placeOf(goal, e.pos); wrong++; }
    try { got = text([readGoal(goal, source)]); } catch (e: any) { if (!(e instanceof SourceError)) throw e; got = e.at; }
    let scanned = true;
    try { Prolog.tokenize(goal); } catch { scanned = false; }
    if (scanned) assert.deepEqual(got, want, goal);
    else assert.ok(got.line < want.line || got.line === want.line && got.column <= want.column, goal);       // ours is the first mistake of the text
  }
  assert.ok(read > 500 && wrong > 1500, `${read} ${wrong}`);
});

test('every error has a place and says what is wrong', () => {
  for (const [source, message] of [
    ['p(1.5).', 'line 1, column 3: 1.5 is a float, and this engine has none'],
    ['p(134217728).', 'line 1, column 3: 134217728: only 28-bit integers here'],
    ['p(- 134217729).', 'line 1, column 5: 134217729: only 28-bit integers here'],
    ["p.\n  q('a", 'line 2, column 5: a quoted name is not closed on its line'],
    ['p("a\n").', 'line 1, column 3: a quoted text is not closed on its line'],
    ['p.\n/* q.', 'line 2, column 1: a comment is not closed'],
    ['p(é).', 'line 1, column 3: unexpected character é'],
    ["p('\\q').", 'line 1, column 3: \\q is not an escape'],
    ["p('\\x110000\\').", 'line 1, column 3: \\x110000\\ is not a character'],
    ["p(0'\\q).", 'line 1, column 3: \\q is not an escape'],
    ["p(0'\\\n).", "line 1, column 3: 0' needs a character"],
    ['p(X, ).', 'line 1, column 6: a term cannot start with )'],
    ['p(X', 'line 1, column 4: expected , or ) but found the end of the text'],
    ['p :- q r.', 'line 1, column 8: expected a full stop but found r'],
    ['p :-', 'line 1, column 5: the text ends in the middle of a term'],
    ['p :- [a, b.', 'line 1, column 11: expected , or | or ] but found a full stop'],
    ['p :- a = b = c.', 'line 1, column 12: the operator = allows at most 699 on its left, but the term there has priority 700'],
    ['p(a = b :- c).', 'line 1, column 9: the operator :- has priority 1200, and at most 999 is allowed here'],
    ['p(a :- b).', 'line 1, column 5: the operator :- has priority 1200, and at most 999 is allowed here'],
    ['X = \\+a', 'line 1, column 5: the operator \\+ has priority 900, and at most 699 is allowed here'],
    ['p.\n\n X :- p.', 'line 3, column 2: the head of a clause is a variable'],
    ['p.\n12 :- p.', 'line 2, column 1: the head of a clause is a number'],
    ['p --> q.', 'line 1, column 1: grammar rules (-->) are not supported'],
    ['?- p.', 'line 1, column 1: a program has no queries'],
    ['p.\n:- initialization(main).', 'line 2, column 1: initialization/1 is not a directive of this system: only op/3, dynamic/1 and set_prolog_flag/2 are'],
    [':- X.', 'line 1, column 1: a directive is a variable'],
    [':- 1.', 'line 1, column 1: a directive is a number'],
    [':- set_prolog_flag(double_quotes, string).', 'line 1, column 1: set_prolog_flag/2: only double_quotes can be set, to chars, codes or atom'],
    [':- set_prolog_flag(unknown, fail).', 'line 1, column 1: set_prolog_flag/2: only double_quotes can be set, to chars, codes or atom'],
    [':- dynamic(p).', 'line 1, column 1: dynamic/1: expected Name/Arity'],
    [':- dynamic(p/256).', 'line 1, column 1: dynamic/1: expected Name/Arity'],
    [':- dynamic([p/1|T]).', 'line 1, column 1: dynamic/1: expected Name/Arity'],
    [':- op(P, xfx, a).', 'line 1, column 1: op/3: an argument is a variable'],
    [':- op(a, xfx, b).', 'line 1, column 1: op/3: the priority is a number from 0 to 1200'],
    [':- op(1201, xfx, b).', 'line 1, column 1: op/3: the priority is a number from 0 to 1200'],
    [':- op(700, yfy, b).', 'line 1, column 1: op/3: the type is one of xfx, xfy, yfx, fy, fx, xf, yf'],
    [':- op(700, xfx, 3).', 'line 1, column 1: op/3: the third argument is a name or a list of names'],
    [':- op(700, xfx, [a, 3]).', 'line 1, column 1: op/3: the third argument is a name or a list of names'],
    [":- op(700, xfx, ',').", 'line 1, column 1: op/3: the operator , cannot be changed'],
    [':- op(700, xfx, {}).', 'line 1, column 1: op/3: {} cannot be an operator of this type and priority'],
    [":- op(700, xfx, '|').", 'line 1, column 1: op/3: | cannot be an operator of this type and priority'],
    [':- op(200, xf, +).', 'line 1, column 1: op/3: + cannot be an operator of this type and priority'],
  ]) assert.throws(() => /^X/.test(source) ? readGoal(source) : readProgram(source), (e: unknown) => e instanceof SourceError && (assert.equal(e.message, message), true), source);
  assert.throws(() => readGoal('p. q.'), /column 4: expected the end of the text but found q/);
  assert.throws(() => readGoal(' '), /column 2: the text ends in the middle of a term/);
  assert.throws(() => readGoal(`X = ${'('.repeat(1e5)}a${')'.repeat(1e5)}`), /line 1, column 1: a term is nested too deeply/);
});

test('the numbers and characters at the limits', () => {
  const values = (goal: string) => text((readGoal(goal) as any).args);
  assert.equal(values('v(134217727, -134217728, - 134217728, -0, 0xff, 0o17, 0b101)'), '134217727, -134217728, -134217728, 0, 255, 15, 5');
  assert.equal(values("v(0'a, 0''', 0'\\n, 0'\\\\, 0' , 0'\u{1f600}, 0'\\x41\\, 0'\\101\\, '\\x41\\', '\\101\\')"), '97, 39, 10, 92, 32, 128512, 65, 65, \'A\', \'A\'');
  assert.equal((readGoal("'a\\x41\\\\102\\\\n\\\nb''c'") as any).value, "aAB\nb'c");
  assert.equal(text([readGoal('"a\u{1f600}"')]), text([readGoal("[a, '\u{1f600}']")]));
});

test('directives act on the clauses behind them', () => {
  const source = readProgram(`
    p(X) :- X = "ab".
    :- dynamic(old/1), dynamic([a/0, b/2]).
    :- dynamic q/2, r/0.
    :- set_prolog_flag(double_quotes, codes), op(700, xfx, [likes, hates]), op(0, xfx, =:=), op(200, xfy, **).
    p(X) :- X = "ab", X likes Y, _ hates _, dynamic = X, Y.`);
  assert.deepEqual(source.clauses.map(c => text([c.head, ...c.body])), ['p(_0), =(_0,[a,b])', 'p(_0), =(_0,[97,98]), likes(_0,_1), hates(_2,_3), =(dynamic,_0), _1']);
  assert.deepEqual(source.clauses.map(c => c.at), [{ line: 2, column: 5 }, { line: 6, column: 5 }]);
  assert.deepEqual(source.dynamic.map(d => `${d.key} ${d.at.line}`), ['old/1 3', 'a/0 3', 'b/2 3', 'q/2 4', 'r/0 4']);
  assert.deepEqual(source.flags, { double_quotes: 'codes' });
  const changed = source.operators.changed();
  assert.deepEqual(changed, [{ priority: 200, type: 'xfy', name: '**' }, { priority: 700, type: 'xfx', name: 'likes' }, { priority: 700, type: 'xfx', name: 'hates' }, { priority: 0, type: 'xfx', name: '=:=' }]);
  assert.equal(text([readGoal('a likes "b".', source)]), 'likes(a,[98])');
  assert.throws(() => readGoal('1 =:= 1', source), /expected the end of the text but found =:=/);
  assert.throws(() => readGoal('a likes b'), /found likes/);
  assert.deepEqual(new Operators().changed(), []);
  assert.equal(text([readGoal('?- a, b')]), "','(a,b)");
});

test('op/3 has the errors of the standard, and the same table afterwards', () => {
  let right = 0, wrong = 0;
  for (const p of ['P', 'a', '-1', '0', '200', '700', '1001', '1200', '1201']) for (const type of ['T', '1', 'xfx', 'yfy', 'xf', 'fy', 'yfx'])
    for (const names of ['N', '3', 'a', '+', "','", "'|'", '[]', '{}', '[a, b]', '[a|b]', '[a|T]', '[a, X]', 'f(a)', '[a, 3]', '[]+[]']) {
      const goal = `op(${p}, ${type}, ${names})`, system = new Prolog.System(), { error } = system.ask(goal), operators = new Operators();
      const mistake = operators.declare((readGoal(goal) as any).args);
      assert.equal(mistake && text([mistake.error]), error ? text([error]) : undefined, goal);
      for (const name of ['a', 'b', '+', '|']) assert.deepEqual([operators.prefix(name), operators.other(name)], [system.ops.prefix.get(name), system.ops.others.get(name)], goal);
      if (error) wrong++; else right++;
    }
  assert.ok(right > 80 && wrong > 500, `${right} ${wrong}`);
});
