import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, fixture } from './chibi/cases.ts';
import { verifyWholeFile } from './chibi/whole.ts';
import { survey } from './chibi/survey.ts';

const corpus = cases();
const rows = fixture('coverage.tsv').trimEnd().split('\n').slice(1).map(s => s.split('\t'));
const baseline = new Map(rows.map(([id, , status]) => [id, status]));

test('Chibi baseline accounts for every reference event in order', () => {
  assert.equal(baseline.size, corpus.length);
  for (const [id, status] of baseline) assert.equal(status, 'pass', id);
  assert.deepEqual(rows.map(([id, group]) => [id, group]), corpus.map(c => [c.id, c.section.split(' ')[0]]));
});

test('Chibi runs the entire pinned program with every observation in order', () => {
  console.log(verifyWholeFile());
});

test('Chibi retains the former 27 literal checks, indexed by outer form', () => {
  const lines = [45,63,65,67,68,70,73,77,85,88,140,143,148,166,248,636,640,859,862,863,905,911,1073,1074,1077,1078,1080];
  for (const line of lines) assert.equal(baseline.get(line + '.1'), 'pass', 'L' + line);
});

test('Chibi captures the inline assertion but excludes the commented examples', () => {
  assert.ok(baseline.has('345.1'));
  assert.ok(corpus.find(c => c.id === '2465.1')!.program.startsWith('(test #f (string->number'));
  assert.ok(!baseline.has('604.1') && !baseline.has('613.1'));
});

test('Chibi observes a pair before its next mutation', () => {
  const sequence = corpus.filter(c => c.id.startsWith('1099.'));
  assert.deepEqual(sequence.map(c => c.expected), ['(a b c)', '#t', '(a . 4)', '#t', '#f', '#f']);
  assert.doesNotMatch(sequence[0].program, /set-cdr!/);
  assert.match(sequence[2].program, /set-cdr! x 4/);
  assert.doesNotMatch(sequence[2].program, /set-cdr! x x/);
  assert.match(sequence[5].program, /set-cdr! x x/);
});

const check = (expected: string, expression: string) =>
  survey({ id: 'probe', section: 'probe', expected, program: '(test ignored ' + expression + ')' }).status;

test('Chibi never uses a CTK evaluation of the expectation as its oracle', () => {
  assert.equal(check('42', '(+ 20 22)'), 'pass');
  assert.equal(check('41', '(+ 20 22)'), 'fail');
});

test('Chibi permits inexact roundoff only when expected', () => {
  assert.equal(check('1.4142135623731', '(sqrt 2)'), 'pass');
  assert.equal(check('1.0', '2'), 'fail');
  assert.equal(check('1', '1.0'), 'fail');
  assert.equal(check('1.0', '1'), 'pass');
  assert.equal(check('(1)', '(list 1.0)'), 'fail');
  assert.equal(check('(1.0)', '(list 1.0)'), 'pass');
});

test('Chibi distinguishes a quoted symbol from a string', () => {
  assert.equal(check('abc', '"abc"'), 'fail');
  assert.equal(check('abc', "'abc"), 'pass');
});

test('Chibi distinguishes a missing binding from a runtime failure', () => {
  assert.equal(check('1', '(missing-function)'), 'unsupported');
  assert.equal(check('1', '(car 42)'), 'fail');
});

test('Chibi does not count an untyped trap as a Scheme exception', () => {
  assert.equal(survey({ id: 'probe', section: 'probe', program: '(test-error (car 42))', expected: '<error>' }).status, 'untested');
});

for (const section of new Set(corpus.map(c => c.section))) {
  test('Chibi R7RS baseline — ' + section, () => {
    const changes: string[] = [];
    const counts = { pass: 0, fail: 0, unsupported: 0, untested: 0 };
    for (const c of corpus) {
      if (c.section !== section) continue;
      const { status, detail } = survey(c);
      counts[status]++;
      const previous = baseline.get(c.id);
      if (previous !== status) changes.push('L' + c.id + ' ' + previous + ' -> ' + status + ' ' + detail);
    }
    console.log('Chibi ' + section, counts);
    assert.deepEqual(changes, [], 'Review changed Chibi outcomes and update coverage.tsv\n' + changes.join('\n'));
  });
}

test('each generated numeric observation is checked against its own reference', () => {
  const [a, b] = corpus.filter(c => c.id.startsWith('2342.'));
  assert.equal(survey(a).status, 'pass');
  assert.equal(survey(b).status, 'pass');
  assert.equal(survey({ ...b, expected: '#f' }).status, 'fail');
  assert.equal(survey({ ...b, id: '2342.3' }).status, 'fail');
});
