// index.ts — SQL with functions that take seconds, such as calls of a language model. A query is compiled to
// WebAssembly that stops wherever it needs an answer, so it can be paused, saved, and finished somewhere else.
import { Database } from './engine.ts';
import { late, seats, smallest, sortFirst, ties } from './late.ts';

export const ask = {
  /** a place for tables and slow functions */
  database: () => new Database(),
  /** the passes that save calls, all together and one by one */
  late, passes: { smallest, sortFirst, ties, seats },
};
export { Database, Query, Run } from './engine.ts';
export type { Call, Event, FunctionOptions, Row, Rows, RunOptions, Saved, Stages, State } from './engine.ts';
export type { Line } from './memory.ts';
export { SqlError } from './model.ts';
export type { Span, SqlType, Value } from './model.ts';
export { queryOf, tree } from './plan.ts';
export { lines } from './rows.ts';
