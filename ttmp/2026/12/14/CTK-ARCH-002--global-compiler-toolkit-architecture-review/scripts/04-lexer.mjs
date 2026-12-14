// Keep winner identity as a rule number until presentation. No new scanner.
import {lexer} from '../../../../../../apps/automata/src/lexer.ts';
import {lit,seq} from '../../../../../../apps/automata/src/regex.ts';

const patterns = [lit('a'),seq(lit('a'),lit('a')),lit('a')];
const rules = names => patterns.map((pattern,i)=>({pattern,name:names[i]}));
const input = ['a','a','a'];
const initial = ['short','pair','tie'];
const next = ['single','pair','tie'];
const stock = lexer(rules(initial), ['a']);
const split = lexer(rules(patterns.map((_,i)=>String(i))), ['a'])
  .node('labels', () => initial)
  .node('display', ['scan','labels'], (scan,labels) => tokens =>
    [...scan(tokens)].map(t => ({...t,name:labels[Number(t.name)]})));
function observe(g,key) {
  const tokens = [...g.get(key)(input)];
  return {tokens, runs:Object.fromEntries(g.names.map(k=>[k,g.runs(k)]))};
}
const snapshot = () => ({stock:observe(stock,'scan'),split:observe(split,'display')});
const before = snapshot();
stock.set('rules', rules(next));
split.set('labels', next);
console.log(JSON.stringify({input,before,after:snapshot()},null,2));
