// compile.ts — the compiler: source text to a physical module, as a toolkit stage graph.
//
//   source ─ syntax ─ logical ─ rewritten ─ chosen ─ physical
//
//   syntax     parseQuery                         CREATE TABLE, STATS and QUERY statements
//   logical    bindQuery                          the catalog, and one function of the logical IR per query
//   rewritten  rewrites (passes of tk.rules)      normalize, push-selections, prune-columns, remove-distinct
//   chosen     strategy (tk.choose per function)  per query, the cheapest of three alternatives:
//                optimizer   join order (DPccp, `joinOrder`), then the cost planner's operators
//                syntactic   the binder's join order, the cost planner's operators
//                naive       nested loops and sort aggregation
//              each ranked by the estimated cost of its physical plan (`planCost`), or by the work its execution
//              counts on a sample database with the catalog's row counts (`cost: 'work'`). The first alternative wins
//              a tie.
//   physical   lower (tk.lower)                   the decided operators, with enforcer sorts
//
// `choice: 'module'` makes one choice for the whole module instead (the sum of its queries' costs).
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Fn, Module } from '@go-go-golems/compiler-toolkit';
import { bindQuery } from './bind.ts';
import { planCost } from './cost.ts';
import { sampleDatabase, seededRandom } from './generate.ts';
import type { LogicalModule } from './logical.ts';
import { QueryError } from './model.ts';
import type { Database } from './model.ts';
import { lower, plan } from './lower.ts';
import { parseQuery } from './parser.ts';
import { execute } from './physical.ts';
import type { PhysicalModule } from './physical.ts';
import { joinOrder } from './planner.ts';
import { rewrites, sequence } from './rules.ts';

export interface CompileOptions {
  /** what the strategy ranks by: the cost model (default), or work counted on the sample database */
  readonly cost?: 'estimate' | 'work';
  /** one strategy per query (default), or one for the whole module */
  readonly choice?: 'query' | 'module';
  /** the file name in source positions */
  readonly file?: string;
}

/** The three alternatives of the strategy, as passes over a logical module. */
export const alternatives = () => [
  tk
    .pass('optimizer')
    .doc({ summary: 'the planned join order, then the cost planner' })
    .run(fn => {
      joinOrder().applyTo(fn);
      sequence.applyTo(fn);
      plan('cost').applyTo(fn);
    }),
  tk.pass('syntactic').doc({ summary: "the binder's join order, the cost planner" }).run(fn => void plan('cost').applyTo(fn)),
  tk.pass('naive').doc({ summary: 'nested loops and sort aggregation' }).run(fn => void plan('naive').applyTo(fn)),
];

/** The work an execution counts, also when it raises a QueryError (the work until then). */
export function countedWork(mod: PhysicalModule, query: string, db: Database): number {
  let failed: number | undefined;
  try {
    return execute(mod, query, db, work => (failed = work)).work;
  } catch (e) {
    if (e instanceof QueryError && failed !== undefined) return failed;
    throw e;
  }
}

/** The sample database the work cost runs on: the catalog's row counts, seed 1. */
export const sample = (origin: LogicalModule) => sampleDatabase(origin, seededRandom(1));

/** A cost of a logical query whose operators are decided: its lowering's estimated cost, or its counted work. */
function queryCost(cost: 'estimate' | 'work', origin: LogicalModule) {
  const lowered = new WeakMap<object, PhysicalModule>();
  const physical = (m: Module<any>) => {
    let p = lowered.get(m);
    if (!p) lowered.set(m, (p = lower(m as LogicalModule)));
    return p;
  };
  let db: Database | undefined;
  return (m: Module<any>, name: string) => {
    const p = physical(m);
    if (cost === 'estimate') return planCost(p.fn(name)).total;
    return countedWork(p, name, (db ??= sample(origin)));
  };
}

/** The strategy: per query (or for the module), the cheapest alternative. */
export function strategy(origin: LogicalModule, options: CompileOptions = {}) {
  const cost = queryCost(options.cost ?? 'estimate', origin);
  if (options.choice === 'module')
    return tk.choose(alternatives(), m => m.fns.reduce((total, f) => total + cost(m, f.name), 0));
  return tk.choose(alternatives(), (f: Fn<any>) => cost(f.module!, f.name), { per: 'fn' });
}

/** The compiler's stages for one source text. */
export function compiler(source: string, options: CompileOptions = {}) {
  return tk
    .graph('q1')
    .node('source', () => source)
    .node('syntax', ['source'], src => parseQuery(src))
    .node('logical', ['syntax', 'source'], (syntax, src) => bindQuery(syntax, src, options.file))
    .node('rewritten', ['logical'], m => m.clone().apply(rewrites))
    .node('chosen', ['rewritten', 'logical'], (m, origin) => m.clone().apply(strategy(origin, options)))
    .node('physical', ['chosen'], m => lower(m));
}

/** Compile a source text: every stage's value. */
export function compile(source: string, options: CompileOptions = {}) {
  const g = compiler(source, options);
  return {
    logical: g.get('logical'),
    rewritten: g.get('rewritten'),
    chosen: g.get('chosen'),
    physical: g.get('physical'),
  };
}
