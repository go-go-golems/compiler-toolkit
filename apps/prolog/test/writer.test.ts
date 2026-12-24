// The writer against the textbook's, and against our own reader: what was written is read as the same term.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { naming, write, writeCanonical, writeq } from '../src/writer.ts';
import { Operators, readGoal, readProgram } from '../src/reader.ts';
import type { OperatorType } from '../src/reader.ts';
import { cmp, con, variable } from '../src/cells.ts';
import type { Term, Var } from '../src/index.ts';
import { PROGRAMS } from '../bench/programs.mjs';
import { once } from './conform.ts';
import { numbers } from './random.ts';
import { text } from './reference.ts';
import type { Row } from './reference.ts';

const { Prolog } = globalThis as unknown as { Prolog: any }, TABLE: readonly Row[] = Prolog.TABLE;
const named = (v: Var) => v.name;
const flags = { double_quotes: 'chars' } as const;

once('4000 random terms with random operators: the text of the textbook, which reads as the same term', () => {
  const next = numbers(7), int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]) => xs[int(xs.length)];
  const names = ['a', 'b', 'mod', 'is', '-', '+', '*', '=', '\\', '\\+', '~', '&', ':-', ';', '|', '^'];
  const odd = [...names, '[]', '{}', '', 'a b', "don't", '\n', '\x07', '/*', '/**/', '.', '..', '!', ',', 'é', 'Abc', '_x', '1a', 'a1', '\\\\', '%', '"', '😀', '$x', '(', ' '];
  for (let i = 0; i < 4000; i++) {
    const operators = new Operators(), theirs = new Prolog.Operators(), vars = ['X', 'Y', '_z'].map(variable);
    for (let k = int(8); k > 0; k--) {
      const type = pick<OperatorType>(['xfx', 'xfy', 'yfx', 'fy', 'fx', 'xf', 'yf']), name = pick(names), p = pick([0, 1, 200, 200, 500, 700, 700, 999, 1000, 1200]);
      if (operators.declare([con(p), con(type), con(name)])) continue;
      if (p > 0 || type[0] === 'f' || operators.other(name) === undefined) theirs.add(p, type, name);
    }
    const term = (d: number): Term => {
      const x = next();
      if (d === 0 || x < .2) return x < .06 ? pick(vars) : x < .1 ? con(pick([0, 1, -1, 12, -134217728])) : con(pick(odd));
      if (x < .3) return cmp('.', term(d - 1), next() < .6 ? con('[]') : term(d - 1));
      if (x < .34) return cmp('{}', term(d - 1));
      if (x < .4) return cmp(pick(odd), ...Array.from({ length: 1 + int(3) }, () => term(d - 1)));
      return next() < .4 ? cmp(pick(names), term(d - 1)) : cmp(pick(names), term(d - 1), term(d - 1));
    };
    const t = term(4), written = writeq(t, { operators, name: named }), about = `${written}\n${JSON.stringify(operators.changed())}`;
    assert.equal(written, Prolog.writeq(t, { ops: theirs, name: named }), about);
    assert.equal(text([readGoal(written, { operators, flags })]), text([t]), about);
    if (!written.includes("''")) assert.equal(write(t, { operators, name: named }), Prolog.display(t, { ops: theirs, name: named }), about);
    assert.equal(writeCanonical(t, { name: named }), Prolog.canonical(t, { name: named }));
    assert.equal(text([readGoal(writeCanonical(t))]), text([t]));
  }
});

test('names and texts of quotation marks and backslashes: written, or quoted by hand, they are read as they were', () => {
  const texts = [''];
  for (let i = 0; i < 1 + 4 + 16 + 64; i++) texts.push(...[...`'"\\a`].map(c => texts[i] + c));       // all with up to four characters
  assert.equal(new Set(texts).size, 341);
  const value = (source: string) => { const t = readGoal(source, { operators: new Operators(), flags: { double_quotes: 'atom' } }); return t.type === 'con' ? t.value : t; };
  for (const s of texts) {
    assert.equal(value(writeq(con(s))), s);
    const chars = [...s].reduceRight<Term>((rest, c) => cmp('.', con(c), rest), con('[]'));
    assert.deepEqual(readGoal(writeq(chars)), chars);
    for (const mark of [`'`, `"`]) assert.equal(value(mark + s.replaceAll('\\', '\\\\').replaceAll(mark, mark + mark) + mark), s, mark + s);
  }
});

test('blanks, brackets and quotes only where they are needed', () => {
  for (const [source, want] of [
    ['a- (-1)', 'a- -1'], ['-(1)', '- (1)'], ['-(-(1))', '- - (1)'], ['-(1^2)', '- (1^2)'], ['1-2-3', '1-2-3'], ['1-(2-3)', '1-(2-3)'], ['-(-)', '- (-)'], ['-((a,b))', '- (a,b)'], ['f((a,b),(c:-d),-)', 'f((a,b),(c:-d),-)'],
    ['(a:-b,c;d->e)', 'a:-b,c;d->e'], ['[(a,b),-|c]', '[(a,b),-|c]'], ["[a,'B c','don''t',[],{},'']", "[a,'B c','don\\'t',[],{},'']"], ['X is Y mod 2', 'X is Y mod 2'], ['\\+ (a,b)', '\\+ (a,b)'], ['\\+a', '\\+a'], ['{a,b}', '{a,b}'], ["'\\n\\\\'", "'\\n\\\\'"], ["'/*'", "'/*'"], ["','(a)", "','(a)"], ['(a=b)=c', '(a=b)=c'],
  ]) assert.equal(writeq(readGoal(source)), want);
  assert.equal(writeCanonical(readGoal('1 + 2 * [a - X]')), '+(1,*(2,[-(a,X)]))');
});

test('every clause of the programs, written and read again', () => {
  for (const program of [...Object.values(PROGRAMS).map(p => p.p), ...TABLE.map(r => r.program ?? '').filter(p => !/module/.test(p))]) {
    const { clauses, operators } = readProgram(program), terms = clauses.map(({ head, body }) => body.length ? cmp(':-', head, body.reduceRight((b, a) => cmp(',', a, b))) : head);
    const again = readProgram([...operators.changed().map(o => `:- op(${o.priority}, ${o.type}, ${writeq(con(o.name))}).`), ...terms.map(t => `${writeq(t, { operators })} .`)].join('\n'));
    assert.deepEqual(again.clauses.map(c => text([c.head, ...c.body])), clauses.map(c => text([c.head, ...c.body])));
  }
});

test('variables: their names, or _A, _B in the order in which they appear', () => {
  const t = readGoal('f(X, _, Y, X, _)');
  assert.equal(writeq(t), 'f(X,_,Y,X,_)');
  assert.equal(writeq(t, { name: naming() }), 'f(_A,_B,_C,_A,_D)');
  const name = naming(), again = [variable('_G64'), variable('_G68'), variable('_G64')];         // read back from memory, one object for each place
  assert.equal(again.map(v => writeq(v, { name })).join(), '_A,_B,_A');
  const many = Array.from({ length: 28 }, () => variable('_')), last = naming();
  assert.equal(many.map(last).slice(-3).join(), '_Z,_A1,_B1');
});

once('a term is written without a stack, however long or deep it is', () => {
  const list = Array.from({ length: 200_000 }, (_, i) => i).reduceRight<Term>((t, i) => cmp('.', con(i), t), con('[]'));
  assert.equal(writeq(list).length, 1_288_891);
  let deep: Term = con(0), left: Term = con(0), minus: Term = con(0);
  for (let i = 0; i < 2e5; i++) { deep = cmp('s', deep); left = cmp('-', left, con(1)); minus = cmp('-', minus); }
  assert.equal(writeq(deep), 's('.repeat(2e5) + '0' + ')'.repeat(2e5));
  assert.equal(writeq(left), '0' + '-1'.repeat(2e5));
  assert.equal(writeq(minus), '- '.repeat(2e5) + '(0)');
});
