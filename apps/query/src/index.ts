// index.ts — the query compiler's public API.
export * from './model.ts';
export { parseQuery } from './parser.ts';
export { bindQuery, bindCatalog } from './bind.ts';
export { Logical, evaluate, catalogOf, metaOf, rootOf } from './logical.ts';
export type { LogicalModule, LogicalFn, LogicalValue, Evaluation } from './logical.ts';
export { databases, exhaustiveDatabases, sampleDatabase, seededRandom, pools } from './generate.ts';
