// Run from the repo root with node --conditions=ctk-source. No timer or test runner.
import * as A from '@go-go-golems/ctk-automata';
import * as S from '@go-go-golems/ctk-scheme';
import * as M from '@go-go-golems/ctk-minikanren';
import * as H from '@go-go-golems/ctk-halide';
import * as E from '@go-go-golems/ctk-egraph';

// Compare a cold observation, an identical read and one changed dependency.
// runs() counts computations, not calls to set() on an input.
function measure(g, observe, change) {
  const counts = () => Object.fromEntries(g.names.map(n => [n, g.runs(n)]));
  const initial = observe(g);
  const cold = counts();
  observe(g);
  const warm = counts();
  change(g);
  const changed = observe(g);
  const edited = counts();
  return { initial, changed, cold, warm, edited };
}

const a = A.lit('a'), b = A.lit('b');
const automata = measure(A.compile(A.seq(A.star(A.alt(a,b)), A.seq(a,b)), ['a','b']), g => ({
  nfa: g.get('nfa').states.length, subsets: g.get('dfa').next.length,
  quotient: g.get('minimized').next.length, accepts: g.get('accepts')('aab'),
  witness: A.distinguish(g.get('dfa'),g.get('minimized')),
}), g => g.set('alphabet',['b','a']));

const source = '(import (scheme base)) (let ((x 40)) ((lambda (y) (+ x y)) 2))';
const scheme = measure(S.experiment(source), g => {
  const levels = ['L0','L1','L2','L3'].map(k => g.get(k));
  const program = S.lower(levels.at(-1).core);
  return { expressions: levels.map(l=>l.expressions), bindings: levels.map(l=>l.core.bindings.length),
    midValues: program.ir.fns.reduce((n, f) => n+f.values().length,0) };
}, g => g.invalidate('L2'));

const q = M.v('q'), x = M.v('x');
const query = right => ({ names:['q'], body:M.fresh(['x'],
  M.either(M.eq(x,'red'),right), M.eq(q,M.list(x)), M.eq(x,'red')) });
const relational = measure(M.compile(query(M.eq(x,'blue'))), g =>
  ['checked','specialized'].map(k => {
    const {answers,work} = M.run(g.get(k));
    return { answers:answers.map(row=>row.map(M.show)), ...work };
  }), g => g.set('query',query(M.succeed)));

const image = Uint8Array.from({length:25},(_,i)=>i+1);
const halide = measure(H.compile({width:3,height:3},{kind:'root'}), g => {
  const {output,producerEvaluations,peakScratchElements} = H.execute(g.get('plan'), image);
  return { values:[...output], producerEvaluations, peakScratchElements };
}, g => g.set('schedule',{kind:'strip',rows:2}));

const equality = measure(E.experiment('(add (twice x) (add (twice y) 0))'), g => ({
  greedy:E.describe(g.get('joint')).cost, best:E.describe(g.get('result').output).cost,
  ...g.get('search').stats,
}), g => g.set('budget',{maxMatches:0}));

console.log(JSON.stringify({automata,scheme,relational,halide,equality},null,2));
