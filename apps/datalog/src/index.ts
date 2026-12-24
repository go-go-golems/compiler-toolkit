import { tk } from '@go-go-golems/compiler-toolkit';
import { parse, string, integer } from './parser.ts';
import { resolve, Schema } from './resolve.ts';
import { components } from './components.ts';
import { assemble, plan, strategies, Strategy } from './plan.ts';
import type { Candidate, Program } from './plan.ts';
import { Database } from './incremental.ts';
import type { Options } from './incremental.ts';

export type { Aggregate, Quoted, Row, Value } from './parser.ts';
export type { Bound, BoundAtom, Declaration, Operand, Predicate, Rule, Schema } from './resolve.ts';
export type { Component } from './components.ts';
export type { Candidate, JoinStep, Plan, Program, Schedule, Strategy, View } from './plan.ts';
export type { ComponentWork, Repair, Work } from './execute.ts';
export type { Batch } from './batch.ts';
export type { Changes, Database, Options, Report, Snapshot } from './incremental.ts';

function compiler(source: string, inputs?: (schema: Schema) => void) {
  const schema = new Schema().doc({ summary: 'Declare empty input relations by name and arity.' });
  inputs?.(schema);
  const declarations = schema.describe();
  const graph = tk.graph('Datalog')
    .doc({ summary: 'Compile Datalog with negation, best values and sums into indexed, incremental fixed-point plans.' })
    .node('source', () => source)
    .node('inputs', () => declarations)
    .node('strategy', (): Strategy => strategies.delta)
    .node('syntax', ['source'], parse)
    .node('bound', ['syntax', 'inputs'], resolve)
    .node('components', ['bound'], components)
    .node('plans', ['components', 'strategy'], plan)
    .node('program', ['bound', 'plans'], assemble);

  const stages = graph.stages();
  stages.get('source').doc({ summary: 'Input facts and rules. A goal can be negated, and the last column of a head can be min(…), max(…), sum(…) or count(…).' });
  stages.get('inputs').doc({ summary: 'Optional declarations for empty input relations.' });
  stages.get('strategy').doc({ summary: 'Score indexed joins at planning time. Higher scores run first.' });
  stages.get('syntax').output('Syntax').doc({ summary: 'Clauses with source offsets and typed constants.' });
  stages.get('bound').output('Bindings').doc({ summary: 'Checked arities, predicate IDs and rule-local slots.' });
  stages.get('components').output('Dependencies').doc({ summary: 'Recursive components in dependency order.' });
  stages.get('plans').output('Joins').doc(({ revision }) => ({
    summary: 'Physical join order and index keys for each logical delta occurrence.',
    detail: revision === undefined ? undefined : 'Planning revision ' + revision,
  }));
  stages.get('program').output('Program').doc({ summary: 'Open independent materializations with datalog.open.' });
  return graph;
}

export const datalog = {
  compiler, string, integer, strategies,
  strategy: (name: string, score: (candidate: Candidate) => number) => new Strategy(name, score),
  open: (program: Program, options?: Options) => new Database(program, options),
};
