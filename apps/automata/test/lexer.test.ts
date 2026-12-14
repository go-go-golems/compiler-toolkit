import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alt, compile, distinguish, empty, epsilon, lexer, lit, seq, star } from '../src/index.ts';
import type { Regex } from '../src/index.ts';

const chars = (s: string) => [...s].map(lit).reduce(alt);
const word = (s: string) => [...s].map(lit).reduce(seq);
const some = (r: Regex) => seq(r,star(r));
const letters = 'abcdefghijklmnopqrstuvwxyz', digits = '0123456789';
const alphabet = [...letters+digits+' ()='];
const rules = [
  {name:'let',pattern:word('let')},
  {name:'name',pattern:seq(chars(letters),star(chars(letters+digits)))},
  {name:'number',pattern:some(chars(digits))},
  {name:'space',pattern:some(lit(' '))},
  {name:'compare',pattern:word('==')},
  {name:'assign',pattern:lit('=')},
  {name:'open',pattern:lit('(')},
  {name:'close',pattern:lit(')')},
];

test('output-aware minimization preserves priority on a full identifier alphabet', () => {
  const g = lexer(rules,alphabet);
  const m = g.get('minimized'), d = g.get('dfa');
  for (const [i,group] of m.groups.entries()) for (const q of group) {
    assert.equal(m.outputs[i],d.outputs[q]);
    d.next[q].forEach((to,c) => assert.ok(m.groups[m.next[i][c]].includes(to)));
  }
  const source = 'let letter2 = (let3 == 42)';
  const tokens = [...g.get('scan')([...source])];
  assert.deepEqual(tokens.map(t => t.name),[
    'let','space','name','space','assign','space','open','name','space','compare','space','number','close',
  ]);
  assert.deepEqual(tokens.map(t => source.slice(t.start,t.end)),source.match(/[a-z][a-z0-9]*|[0-9]+| +|==|[=()]/g));
  g.set('rules',[rules[1],rules[0],...rules.slice(2)]);
  assert.equal([...g.get('scan')([...'let'])][0].name,'name');
});

test('scanner rewinds speculative reads, reports token offsets and forbids zero-length progress', () => {
  const scan = lexer([{name:'abc',pattern:word('abc')},{name:'other',pattern:chars('ab')}], [...'abc']).get('scan');
  assert.deepEqual([...scan([...'ababc'])].map(t => t.end),[1,2,5]);
  assert.deepEqual([...scan([])],[]);
  assert.throws(() => [...scan([...'abc?'])],/token 3/);
  assert.throws(() => lexer([{name:'bad',pattern:star(lit('a'))}],['a']).get('scan'),/nullable rule 0/);
});

test('every expression of depth at most two agrees with the JS engine through four symbols', () => {
  // Two constructor levels give all immediate parent/child combinations and at most four leaves.
  type Case = [Regex,string];
  const leaves: Case[] = [[empty,'(?!)'],[epsilon,''],[lit('a'),'a'],[lit('b'),'b']];
  function expressions(xs: Case[]) {
    const result = leaves.slice();
    for (const [a,x] of xs) {
      result.push([star(a),'(?:'+x+')*']);
      for (const [b,y] of xs) result.push([alt(a,b),'(?:'+x+'|'+y+')'],[seq(a,b),x+y]);
    }
    return result;
  }
  let words = [''];
  for (let i=0; i<4; i++) words = ['',...words.flatMap(w => [w+'a',w+'b'])];
  const cases = expressions(expressions(leaves));
  assert.equal(cases.length,3244);
  for (const [expression,source] of cases) {
    const reference = new RegExp('^(?:'+source+')$');
    const g = compile(expression,['a','b']);
    const accept = g.get('accepts');
    assert.equal(distinguish(g.get('dfa'),g.get('minimized')),null);
    for (const w of words) assert.equal(accept(w),reference.test(w),source+' on '+w);
  }
});

test('remembering one byte of suffix history requires every bit pattern', () => {
  const bit = chars('01');
  let r = seq(star(bit),lit('1'));
  for (let i=1; i<8; i++) r=seq(r,bit);
  const g = compile(r,['0','1']);
  assert.equal(g.get('minimized').next.length,256);
  const run = g.get('accepts');
  for (let i=0; i<256; i++) {
    const bits = i.toString(2).padStart(8,'0');
    assert.equal(run(bits),i>=128);
    assert.equal(run('10'+bits),i>=128);
  }
});
