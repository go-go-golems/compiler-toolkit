import { tk } from '@go-go-golems/compiler-toolkit';
import { parse } from './expr.ts';
import { greedy } from './rules.ts';
import { saturate } from './saturate.ts';
import type { Budget } from './saturate.ts';
import type { Weight } from './extract.ts';
import { extract } from './extract.ts';

export { Expr, parse, describe } from './expr.ts';
export type { Program } from './expr.ts';
export { greedy, equation, equations, simplify } from './rules.ts';
export { saturate } from './saturate.ts';
export type { Weight } from './extract.ts';
export type { Equation } from './rules.ts';
export type { Op, Node } from './classes.ts';
export type { Budget, Search, SearchOptions } from './saturate.ts';
export { extract } from './extract.ts';

export function experiment(source: string, budget: Budget = {}) {
  return tk.graph('equality')
    .node('source', () => source)
    .node('budget', () => budget)
    .node('weight', (): Weight => () => 1)
    .node('input', ['source'], parse)
    .node('factorFirst', ['input'], m => greedy(m, 'factor'))
    .node('strengthFirst', ['input'], m => greedy(m, 'strength'))
    .node('cleanupFirst', ['input'], m => greedy(m, 'cleanup'))
    .node('joint', ['input'], m => greedy(m, 'joint'))
    .node('search', ['input', 'budget'], (m, limit) => saturate(m, limit))
    .node('result', ['input', 'search', 'weight'], (m, search, weight) => tk.stage('extract', () => extract(m, search, weight)));
}
