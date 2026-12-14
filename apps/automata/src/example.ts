import { alt, compile, distinguish, lit, seq, star } from './index.ts';

const a = lit('a'), b = lit('b');
const graph = compile(seq(star(alt(a,b)), seq(a,b)), ['a','b']);
const dfa = graph.get('dfa'), min = graph.get('minimized');
console.log({
  states: [graph.get('nfa').states.length, dfa.next.length, min.next.length],
  witness: distinguish(dfa, min), aab: graph.get('accepts')('aab'),
});
console.table(min.next.map(([a,b],q) => ({ a, b, accepts: min.accept[q] })));
