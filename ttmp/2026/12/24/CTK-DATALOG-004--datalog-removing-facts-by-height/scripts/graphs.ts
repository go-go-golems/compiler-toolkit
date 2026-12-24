// Graphs and programs for the measurements.
import { numbers } from '../../../../../../apps/datalog/test/random.ts';
export type Edge = readonly [string, string];
/** Different edges without loops, in a random order. */
export function edges(nodes: number, count: number, seed = 1): Edge[] {
  const next = numbers(seed), node = () => 'n' + Math.floor(next() * nodes), found = new Set<string>();
  while (found.size < count) { const a = node(), b = node(); if (a !== b) found.add(a + ',' + b); }
  return [...found].map(e => e.split(',') as unknown as Edge);
}
export const chain = (n: number): Edge[] => Array.from({ length: n }, (_, i) => [`n${i}`, `n${i + 1}`]);
export const facts = (list: readonly (readonly (string | bigint)[])[], name = 'edge') => list.map(e => `${name}(${e}).`).join('\n') + '\n';
export const RULES = {
  linear: 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).',
  pairs: 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), path(Y,Z).',
  both: 'odd(X,Y) :- edge(X,Y). odd(X,Z) :- even(X,Y), edge(Y,Z). even(X,Z) :- odd(X,Y), edge(Y,Z).',
};
export const time = (f: () => unknown) => { const t = performance.now(); f(); return performance.now() - t; };
export const median = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
export const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const ms = (x: number) => x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2);
