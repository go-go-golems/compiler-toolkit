// cli.ts — `npm run q1 -- <file.sql> [options]`: compile a Q1 source, print each stage's plans and the strategy's
// choices, and run the queries on a generated database.
//
//   --cost estimate|work   what the strategy ranks by (default estimate)
//   --choice query|module  one strategy per query (default) or for the whole module
//   --query <name>         print and run only this query
//   --rows <n>             print at most n rows of each result
//   --stage <name>         print only this stage: logical, rewritten, chosen, physical (default: all)
//   --trace <query>/<id>   the history of a physical operator, back to the SQL it came from
//   --listing              the toolkit's own listing of the physical module
//
// The database is the third of `databases(origin, seededRandom(138), 3)`: the generator gives an empty and a
// one-row database first, then the seeded random ones.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { compiler } from './compile.ts';
import { cardinality, planCost } from './cost.ts';
import { databases, seededRandom } from './generate.ts';
import { QueryError, SourceError } from './model.ts';
import type { QueryMeta } from './model.ts';
import { execute } from './physical.ts';
import { printPlan } from './print.ts';

const USAGE =
  'usage: npm run q1 -- <file.sql> [--cost estimate|work] [--choice query|module] [--query name] [--rows n] ' +
  '[--stage logical|rewritten|chosen|physical] [--trace query/id] [--listing]';
const STAGES = ['logical', 'rewritten', 'chosen', 'physical'] as const;
const TITLES = {
  logical: 'Logical (the binder)',
  rewritten: 'Rewritten (normalize, push-selections, prune-columns, remove-distinct)',
  chosen: 'Chosen (per query: the join order and operators of the cheapest alternative)',
  physical: 'Physical (rows and cost per operator)',
};

function main(): void {
  const { positionals, values } = parseArgs({
    options: {
      cost: { type: 'string', default: 'estimate' },
      choice: { type: 'string', default: 'query' },
      query: { type: 'string' },
      rows: { type: 'string' },
      stage: { type: 'string' },
      trace: { type: 'string' },
      listing: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  if (positionals.length !== 1) throw new Error(USAGE);
  const { cost, choice, query, stage } = values;
  if (cost !== 'estimate' && cost !== 'work') throw new Error('expected --cost estimate or work');
  if (choice !== 'query' && choice !== 'module') throw new Error('expected --choice query or module');
  if (stage !== undefined && !(STAGES as readonly string[]).includes(stage))
    throw new Error(`expected --stage ${STAGES.join(', ')}`);
  const limit = values.rows === undefined ? Infinity : Number(values.rows);
  if (values.rows !== undefined && (!/^\d+$/.test(values.rows) || !Number.isSafeInteger(limit)))
    throw new Error('expected --rows to be a nonnegative integer');

  const file = positionals[0];
  const g = compiler(readFileSync(file, 'utf8'), { cost, choice, file: basename(file) });
  const logical = g.get('logical');
  if (query !== undefined && !logical.fns.some(f => f.name === query)) throw new Error(`unknown query ${query}`);
  const wanted = <F extends { name: string }>(fns: readonly F[]) => fns.filter(f => query === undefined || f.name === query);

  if (values.trace !== undefined) {
    const [name, id] = values.trace.split('/');
    const fn = g.get('physical').fn(name);
    const v = fn.values().find(v => v.name === id);
    if (!v) throw new Error(`no operator ${id} in ${name}: ${fn.values().map(v => v.name).join(', ')}`);
    console.log(String(v.trace()));
    return;
  }
  if (values.listing) {
    console.log(g.get('physical').print());
    return;
  }

  for (const s of STAGES) {
    if (stage !== undefined && s !== stage) continue;
    console.log(`${TITLES[s]}\n`);
    if (s === 'physical')
      for (const fn of wanted(g.get('physical').fns)) {
        const c = planCost(fn);
        console.log(`${printPlan(fn, c.nodes, true)}\nestimated work ${c.total}\n`);
      }
    else for (const fn of wanted(g.get(s).fns)) console.log(`${printPlan(fn, fn.get(cardinality))}\n`);
  }
  if (stage === undefined || stage === 'chosen') {
    const by = cost === 'work' ? 'counted work on the sample database' : 'estimated cost';
    console.log(`Strategy (${choice === 'module' ? 'one for the module' : 'per query'}, by ${by})\n`);
    for (const c of g.get('chosen').choices)
      if (query === undefined || c.fn === undefined || c.fn === query)
        console.log(`${c.fn ?? 'module'}: ${c.picked} · ${c.costs.map(x => `${x.name} ${Math.round(x.cost * 100) / 100}`).join(', ')}`);
  }
  if (stage !== undefined) return;

  const db = databases(logical, seededRandom(138), 3).at(-1)!;
  const physical = g.get('physical');
  for (const fn of wanted(physical.fns)) {
    const meta = fn.meta as QueryMeta;
    try {
      const { rows, work } = execute(physical, fn.name, db);
      console.log(`\nResult ${fn.name} (${rows.length} rows, ${work} work)\n${JSON.stringify(meta.output.map(c => c.name))}`);
      for (const row of rows.slice(0, limit)) console.log(JSON.stringify(meta.output.map(c => row[c.id])));
    } catch (e) {
      if (!(e instanceof QueryError)) throw e;
      console.log(`\nResult ${fn.name} (error ${e.code}) ${e.message}`);
    }
  }
}

try {
  main();
} catch (e) {
  if (e instanceof SourceError) console.error(`${process.argv[2] ?? ''}:${e.message}`);
  else console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
