// cli.ts — `npm run q1 -- <file.sql> [options]`: compile a Q1 source, print what each stage made, and run the
// queries on a database.
//
//   --stage <s,…>          the sections to print (default: all): logical, rewritten, joins, chosen, physical,
//                          strategy, results
//   --cost estimate|work   what the strategy ranks by (default estimate)
//   --choice query|module  one strategy per query (default) or for the whole module
//   --query <name>         only this query
//   --rows <n>             print at most n rows of each result
//   --db random|sample     the database: `random` (default) is the third of databases(origin, seededRandom(138), 3),
//                          the workbench CLI's; `sample` has the catalog's row counts (the work cost's database)
//   --data <file.json>     run on this database instead: { "table": [[value, …], …], … }
//   --trace <query>/<id>   the history of a physical operator, back to the SQL it came from
//   --listing              the toolkit's own listing of the physical module
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { compiler, sample } from './compile.ts';
import { cardinality, planCost } from './cost.ts';
import { readDatabase } from './database.ts';
import { databases, seededRandom } from './generate.ts';
import { catalogOf } from './logical.ts';
import { QueryError, SourceError } from './model.ts';
import type { Database, QueryMeta } from './model.ts';
import { execute } from './physical.ts';
import { describeBlocks } from './planner.ts';
import { printPlan } from './print.ts';

const USAGE =
  'usage: npm run q1 -- <file.sql> [--stage s,…] [--cost estimate|work] [--choice query|module] [--query name] ' +
  '[--rows n] [--db random|sample] [--data file.json] [--trace query/id] [--listing]';
const SECTIONS = ['logical', 'rewritten', 'joins', 'chosen', 'physical', 'strategy', 'results'] as const;
type Section = (typeof SECTIONS)[number];
const TITLES: Record<Section, string> = {
  logical: 'Logical (the binder)',
  rewritten: 'Rewritten (normalize, push-selections, prune-columns, remove-distinct)',
  joins: 'Join order (each block of selections and joins, as the optimizer alternative plans it)',
  chosen: 'Chosen (per query, the plan of the cheapest alternative)',
  physical: 'Physical (rows and cost per operator)',
  strategy: 'Strategy',
  results: 'Results',
};

function main(file: string | undefined, values: Record<string, string | boolean | undefined>): void {
  if (file === undefined) throw new Error(USAGE);
  const { cost, choice, query } = values as Record<string, string | undefined>;
  if (cost !== 'estimate' && cost !== 'work') throw new Error('expected --cost estimate or work');
  if (choice !== 'query' && choice !== 'module') throw new Error('expected --choice query or module');
  const sections = new Set(
    values.stage === undefined ? SECTIONS : String(values.stage).split(',').map(s => s.trim()),
  ) as Set<Section>;
  for (const s of sections) if (!(SECTIONS as readonly string[]).includes(s)) throw new Error(`expected --stage among ${SECTIONS.join(', ')}`);
  const limit = values.rows === undefined ? Infinity : Number(values.rows);
  if (values.rows !== undefined && (!/^\d+$/.test(String(values.rows)) || !Number.isSafeInteger(limit)))
    throw new Error('expected --rows to be a nonnegative integer');
  if (values.db !== 'random' && values.db !== 'sample') throw new Error('expected --db random or sample');

  const g = compiler(readFileSync(file, 'utf8'), { cost, choice, file: basename(file) });
  const logical = g.get('logical');
  if (query !== undefined && !logical.fns.some(f => f.name === query)) throw new Error(`unknown query ${query}`);
  const wanted = <F extends { name: string }>(fns: readonly F[]) => fns.filter(f => query === undefined || f.name === query);

  if (values.trace !== undefined) {
    const [name, id] = String(values.trace).split('/');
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

  const out: string[] = [];
  const section = (s: Section, body: string[]) => {
    if (sections.has(s)) out.push(`${TITLES[s]}\n\n${body.join('\n\n')}`);
  };
  const plans = (stage: 'logical' | 'rewritten' | 'chosen') =>
    wanted(g.get(stage).fns).map(fn => printPlan(fn, fn.get(cardinality)));
  section('logical', plans('logical'));
  section('rewritten', plans('rewritten'));
  section(
    'joins',
    wanted(g.get('rewritten').fns).map(fn => {
      const blocks = describeBlocks(fn);
      return `query ${fn.name}\n${blocks.length ? blocks.join('\n') : 'no block of two or more tables'}`;
    }),
  );
  section('chosen', plans('chosen'));
  section(
    'physical',
    wanted(g.get('physical').fns).map(fn => {
      const c = planCost(fn);
      return `${printPlan(fn, c.nodes, true)}\nestimated work ${c.total}`;
    }),
  );
  const by = cost === 'work' ? 'counted work on the sample database' : 'estimated cost';
  section('strategy', [
    `${choice === 'module' ? 'one choice for the module' : 'per query'}, by ${by}\n` +
      g
        .get('chosen')
        .choices.filter(c => query === undefined || c.fn === undefined || c.fn === query)
        .map(c => `${c.fn ?? 'module'}: ${c.picked} · ${c.costs.map(x => `${x.name} ${Math.round(x.cost * 100) / 100}`).join(', ')}`)
        .join('\n'),
  ]);
  if (sections.has('results')) {
    const db: Database =
      values.data !== undefined
        ? readDatabase(catalogOf(logical), JSON.parse(readFileSync(String(values.data), 'utf8')))
        : values.db === 'sample'
          ? sample(logical)
          : databases(logical, seededRandom(138), 3).at(-1)!;
    const physical = g.get('physical');
    section(
      'results',
      wanted(physical.fns).map(fn => {
        const meta = fn.meta as QueryMeta;
        try {
          const { rows, work } = execute(physical, fn.name, db);
          const shown = rows.slice(0, limit).map(row => JSON.stringify(meta.output.map(c => row[c.id])));
          const more = rows.length > shown.length ? [`… ${rows.length - shown.length} more`] : [];
          return [`${fn.name} (${rows.length} rows, ${work} work)`, JSON.stringify(meta.output.map(c => c.name)), ...shown, ...more].join('\n');
        } catch (e) {
          if (!(e instanceof QueryError)) throw e;
          return `${fn.name} (error ${e.code}) ${e.message}`;
        }
      }),
    );
  }
  console.log(out.join('\n\n'));
}

let file: string | undefined;
try {
  const { positionals, values } = parseArgs({
    options: {
      stage: { type: 'string' },
      cost: { type: 'string', default: 'estimate' },
      choice: { type: 'string', default: 'query' },
      query: { type: 'string' },
      rows: { type: 'string' },
      db: { type: 'string', default: 'random' },
      data: { type: 'string' },
      trace: { type: 'string' },
      listing: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  if (positionals.length > 1) throw new Error(USAGE);
  file = positionals[0];
  main(file, values);
} catch (e) {
  if (e instanceof SourceError) console.error(`${file}:${e.message}`);
  else console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
