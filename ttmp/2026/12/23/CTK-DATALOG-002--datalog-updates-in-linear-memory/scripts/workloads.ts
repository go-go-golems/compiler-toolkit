// The programs and graphs that the scripts of this ticket measure, and the strategies that D1 chooses from.
import { datalog } from '@go-go-golems/ctk-datalog';
import type { Candidate } from '@go-go-golems/ctk-datalog';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';

export const rules = {
  'path, linear': 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).',
  'path, edge first': 'path(X,Y) :- edge(X,Y). path(X,Z) :- edge(X,Y), path(Y,Z).',
  'path, two recursive goals': 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), path(Y,Z).',
  'same generation': 'sg(X,Y) :- edge(P,X), edge(P,Y). sg(X,Y) :- edge(P,X), sg(P,Q), edge(Q,Y).',
  // a constant that keeps one row in a hundred, in a recursive rule
  'path to a marked node': 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z), mark(Z,red).',
  // no recursion, and more than one goal on the input: every insert variant but the first reads an old view
  'triangles': 'tri(X,Y,Z) :- edge(X,Y), edge(Y,Z), edge(Z,X).',
  'two edges': 'two(X,Z) :- edge(X,Y), edge(Y,Z).',
} as const;
export type Workload = keyof typeof rules;
export const answer = (w: Workload) => rules[w].slice(0, rules[w].indexOf('('));

/** Different random edges: the first `edges` are facts, the others arrive later. */
export function graph(nodes: number, edges: number, later: number, seed = 1) {
  const next = numbers(seed), pick = () => 'n' + Math.floor(next() * nodes), seen = new Set<string>();
  while (seen.size < edges + later) { const a = pick(), b = pick(); if (a !== b) seen.add(a + ',' + b); }
  const all = [...seen];
  const marks = Array.from({ length: nodes }, (_, i) => `mark(n${i},${i % 100 ? 'grey' : 'red'}).`).join('\n');
  return {
    facts: (w: Workload) => all.slice(0, edges).map(e => `edge(${e}).`).join('\n') + '\n' + (rules[w].includes('mark') ? marks + '\n' : ''),
    later: all.slice(edges).map(e => e.split(',') as [string, string]),
  };
}

const known = (c: Candidate) => c.key.length, delta = (c: Candidate) => c.view === 'delta';
const input = (c: Candidate) => (c.atom.predicate.input ? .5 : 0);
/** In these programs every group reads inputs only, so a delta of an input is an insert variant, any other one a round variant. */
export const strategies = {
  'most known columns (today)': datalog.strategies.indexed,
  'delta first when inserting': datalog.strategy('insert', c => delta(c) && c.atom.predicate.input ? Infinity : known(c)),
  'delta first in rounds': datalog.strategy('round', c => delta(c) && !c.atom.predicate.input ? Infinity : known(c)),
  'delta first in both': datalog.strategy('both', c => delta(c) ? Infinity : known(c)),
  'both, input on a tie': datalog.strategy('both, input', c => delta(c) ? Infinity : known(c) + input(c)),
};
export const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
export const now = () => performance.now();
