import { tk } from '@go-go-golems/compiler-toolkit';
import { Cases } from './cases.ts';
import { checked } from './matrix.ts';
import { coverage } from './useful.ts';
import { compile } from './decision.ts';
import { Program } from './run.ts';
import { strategies, Strategy } from './strategy.ts';
import { tuple, value, Variant } from './types.ts';

export type { Cases, Clause, Pattern, Patterns } from './cases.ts';
export type { Type, Value, Variant } from './types.ts';
export type { Coverage, Redundant } from './useful.ts';
export type { Graph, Node } from './decision.ts';
export type { Choice, Strategy } from './strategy.ts';
export type { Bindings, Handlers, Result, Work } from './run.ts';
export { Program } from './run.ts';

function compiler(cases: Cases, strategy: Strategy = strategies.leftmost) {
  cases.seal();
  const g = tk.graph(cases.name)
    .doc({ summary: 'Check an ordered match and compile it to a decision graph.' })
    .node('cases', () => cases)
    .node('strategy', () => strategy)
    .node('matrix', ['cases'], checked)
    .node('coverage', ['matrix'], coverage)
    .node('decision', ['matrix', 'strategy'], (m, s) => new Program(compile(m, s)));
  const stages = g.stages();
  stages.get('cases').doc({ summary: 'Ordered clauses over a closed vector of types.' });
  stages.get('strategy').doc({ summary: 'Choose the next structural test.' });
  stages.get('matrix').doc({ summary: 'Resolve pattern types and check alternative bindings.' });
  stages.get('coverage').output('Coverage').doc({ summary: 'Find redundant clauses, masked arms and an unguarded gap.' });
  stages.get('decision').output('Decision program').doc({ summary: 'Run with subject values and named callbacks, or inspect the graph.' });
  return g;
}

export const match = {
  cases: (name: string) => new Cases(name),
  variant: (name: string) => new Variant(name),
  bool: 'bool' as const,
  i32: 'i32' as const,
  tuple, value, compiler, strategies,
  strategy: (name: string, choose: Strategy['choose']) => new Strategy(name, choose),
};
