import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { alt, compile, distinguish, empty, epsilon, lit, minimize, recognizer, seq, star } from '../src/index.ts';
import type { Regex } from '../src/index.ts';

const a = lit('a'), b = lit('b');
const alphabet = ['a','b'];
const cases: Record<string, Regex> = {
  suffix: seq(star(alt(a,b)), seq(a,b)),
  nullable: star(alt(epsilon,seq(a,b))),
  none: empty, epsilon, either: alt(a,b), double: seq(a,a),
};
const oracle: { words: string[][]; answers: Record<string, boolean[]> } =
  JSON.parse(readFileSync(new URL('reference.json', import.meta.url), 'utf8'));

test('pinned Racket automata answers at both executable stages', () => {
  assert.deepEqual(Object.keys(oracle.answers).sort(), Object.keys(cases).sort());
  for (const [label,re] of Object.entries(cases)) {
    const g = compile(re, alphabet);
    for (const run of [recognizer(g.get('dfa')), g.get('accepts')])
      assert.deepEqual(oracle.words.map(run), oracle.answers[label], label);
  }
});

test('quotients are equivalent and every pair of remaining states is distinguishable', () => {
  for (const re of Object.values(cases)) {
    const g = compile(re, alphabet), m = g.get('minimized');
    assert.equal(distinguish(g.get('dfa'), m), null);
    for (let i=0; i<m.next.length; i++) for (let j=0; j<i; j++) {
      const l = { ...m, start: i }, r = { ...m, start: j };
      const word = distinguish(l,r);
      assert.ok(word);
      assert.notEqual(recognizer(l)(word), recognizer(r)(word));
    }
  }
});

test('shortest witnesses and reordered columns', () => {
  const table = (key: string, symbols = alphabet) => compile(cases[key], symbols).get('minimized');
  assert.deepEqual(distinguish(table('epsilon'), table('none')), []);
  assert.deepEqual(distinguish(table('suffix'), table('none')), ['a','b']);
  assert.equal(distinguish(table('suffix'), table('suffix',['b','a'])), null);
  const swapped = { ...table('suffix'), alphabet: ['b','a'] };
  assert.deepEqual(distinguish(table('suffix'), swapped), ['a','b']);
});

test('nullable cycle, empty alphabet, opaque tokens and shared source nodes', () => {
  assert.ok(compile(star(epsilon), []).get('accepts')([]));
  const run = compile(seq(lit(''),lit('abc')), ['', 'abc']).get('accepts');
  assert.ok(run(['','abc']));
  assert.ok(!run(['abc']));
  const g = compile(cases.double, alphabet);
  assert.deepEqual(g.get('nfa').states.map(q => q.origin), ['root.left','root.left','root.right','root.right']);
  g.set('alphabet', ['b','a']);
  assert.ok(g.get('accepts')(['a','a']));
  assert.equal(g.runs('nfa'), 1);
});

test('refinement drops unreachable rows and merges equivalent final states', () => {
  const m = minimize({alphabet,start:0,next:[[1,2],[1,1],[2,2],[0,0]],accept:[false,true,true,false]});
  assert.equal(m.next.length, 2);
  assert.deepEqual(m.groups.flat().sort(), [0,1,2]);
});
