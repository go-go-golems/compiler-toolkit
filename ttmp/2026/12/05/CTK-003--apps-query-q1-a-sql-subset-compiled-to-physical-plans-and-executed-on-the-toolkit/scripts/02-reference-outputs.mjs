#!/usr/bin/env node
// 02-reference-outputs.mjs — reference outputs of the compiler-workbench's Q1 (origin/main 49c5da5) for the port's
// tests. For each corpus schema it writes <out>/<schema>.json with, per query:
//   - origin:    the binder's logical plan, printed with the estimates (printLogicalQuery)
//   - rewritten: the plan after the four rewrite passes (normalize, push-selections, prune-columns, remove-distinct),
//                printed with the estimates
//   - joins:     the join orders the planner proposes for the rewritten plan (planJoins)
//   - physical:  the chosen physical plan, printed with its per-node costs, and its estimated total
//   - strategy:  the per-query choice (chosen, and each alternative's estimated cost)
//   - work:      the same choice by counted work on the sample database of the catalog scaled to ROWS / 200
//   - results:   the reference evaluator's observation on the first 40 databases of seed 138 (rows as canonical
//                JSON, sorted for a bag; or the error code), and the CLI's database (the third)
// Usage: node 02-reference-outputs.mjs <workbench checkout, built> <output directory>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [wb, out] = process.argv.slice(2);
if (!wb || !out) throw new Error('usage: node 02-reference-outputs.mjs <workbench> <out>');
const load = path => import(pathToFileURL(join(wb, 'dist', path)).href);
const { seededRandom } = await load('framework/index.js');
const { compileQuery, optimizeQuery } = await load('query/index.js');
const { printLogicalQuery, printPhysicalQuery } = await load('query/print.js');
const { estimateQuery, planCost } = await load('query/cost.js');
const { databases } = await load('query/generate.js');
const { evaluate, QueryError } = await load('query/evaluate.js');
const { rewriteQuery } = await load('query/passes.js');
const { NORMALIZE_RULES, PUSH_RULES, DISTINCT_RULES, pruneColumns } = await load('query/rules.js');
const { planJoins } = await load('query/planner.js');

const observe = (q, catalog, db) => {
  try {
    const rows = evaluate(q, catalog, db).map(r => JSON.stringify(q.output.map(c => r[c.id])));
    return q.ordered ? rows : rows.sort();
  } catch (e) {
    if (e instanceof QueryError) return { error: e.code };
    throw e;
  }
};

mkdirSync(out, { recursive: true });
for (const schema of ['shop', 'uni', 'graph', 'star']) {
  const source = readFileSync(join(wb, 'corpus/query', schema, 'main.sql'), 'utf8');
  const origin = compileQuery(source);
  const { catalog, queries } = origin.value;
  const result = optimizeQuery(origin);
  const choices = result.certificate.choices.filter(c => c.id === 'query.strategy');
  const scaled = source.replace(/\bROWS (\d+)/g, (_, rows) => `ROWS ${Math.ceil(Number(rows) / 200)}`);
  const work = optimizeQuery(compileQuery(scaled), { cost: 'work' }).certificate.choices.filter(c => c.id === 'query.strategy');
  const dbs = databases(origin.value, seededRandom(138), 40);
  const rewrite = q => {
    q = rewriteQuery(q, catalog, NORMALIZE_RULES, 'innermost').query;
    q = rewriteQuery(q, catalog, PUSH_RULES, 'innermost').query;
    q = pruneColumns(q).query;
    return rewriteQuery(q, catalog, DISTINCT_RULES, 'bottom-up').query;
  };
  const rewrittenModule = { catalog, queries: queries.map(rewrite) };
  const joins = planJoins(rewrittenModule);
  const entries = queries.map((q, i) => {
    const r = rewrittenModule.queries[i];
    const plan = result.physical.value.queries[i];
    const cost = planCost(plan, catalog);
    const strategy = choices.find(c => c.part === q.name);
    const byWork = work.find(c => c.part === q.name);
    return {
      name: q.name,
      origin: printLogicalQuery(q, estimateQuery(q, catalog)),
      rewritten: printLogicalQuery(r, estimateQuery(r, catalog)),
      joins: joins[q.name] ?? {},
      physical: `${printPhysicalQuery(plan, cost.nodes)}\nestimated work ${cost.total}`,
      strategy: {
        chosen: strategy.chosen,
        costs: Object.fromEntries(strategy.alternatives.map(a => [a.name, a.observation.values[0]])),
      },
      work: {
        chosen: byWork.chosen,
        costs: Object.fromEntries(byWork.alternatives.map(a => [a.name, a.observation.values[0]])),
      },
      results: dbs.map(db => observe(q, catalog, db)),
    };
  });
  writeFileSync(join(out, `${schema}.json`), JSON.stringify({ schema, workbench: '49c5da5', queries: entries }, null, 1) + '\n');
  console.log(`${schema}: ${entries.length} queries`);
}
