// index.ts — the query compiler's public API.
export * from './model.ts';
export { parseQuery } from './parser.ts';
export { bindQuery, bindCatalog } from './bind.ts';
export { Logical, evaluate, catalogOf, metaOf, rootOf } from './logical.ts';
export type { LogicalModule, LogicalFn, LogicalValue, Evaluation } from './logical.ts';
export { databases, exhaustiveDatabases, sampleDatabase, seededRandom, pools } from './generate.ts';
export { rewrites, normalize, pushSelections, pruneColumns, removeDistinct, sequence } from './rules.ts';
export { cardinality, planCost, estimatePlan } from './cost.ts';
export { joinOrder, planJoins, physicalChoice, fixedChoice } from './planner.ts';
export { lower, plan, operator } from './lower.ts';
export { Physical, execute } from './physical.ts';
export type { PhysicalModule, PhysicalFn, PhysicalValue, Execution } from './physical.ts';
export { compile, compiler, strategy, alternatives, countedWork, policyParams } from './compile.ts';
export type { CompileOptions, QueryPolicy } from './compile.ts';
export { compareResult } from './compare.ts';
export { printPlan } from './print.ts';
export { normalForm, skeleton, exprText } from './normal-form.ts';
export { readDatabase } from './database.ts';
