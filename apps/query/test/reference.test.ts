// reference.test.ts — the port against the workbench: for every corpus query, the binder's plan prints as the
// workbench's does (with the same estimates), and the reference evaluator gives the workbench's results on the same
// 40 generated databases. The physical plans, strategies and work are the workbench's except where `DIVERGENCES`
// lists the port's own, on purpose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindQuery, parseQuery, evaluate, databases, seededRandom, metaOf, QueryError } from '../src/index.ts';
import { printPlan } from '../src/print.ts';
import { cardinality, planCost } from '../src/cost.ts';
import { compile } from '../src/compile.ts';
import { planJoins } from '../src/planner.ts';
import { rewrites } from '../src/rules.ts';
import { SCHEMAS, corpus, reference, rowTexts } from './helpers.ts';
import type { ReferenceQuery } from './helpers.ts';

for (const schema of SCHEMAS) {
  const source = corpus(schema);
  const ref = reference(schema);
  test(`${schema}: the binder's plans and the reference evaluator agree with the workbench`, () => {
    const mod = bindQuery(parseQuery(source), source, `${schema}.sql`);
    assert.deepEqual(
      mod.fns.map(f => f.name),
      ref.queries.map(q => q.name),
    );
    const dbs = databases(mod, seededRandom(138), 40);
    for (const [i, fn] of mod.fns.entries()) {
      const expected = ref.queries[i];
      assert.equal(printPlan(fn, fn.get(cardinality)), expected.origin, `${fn.name}: origin plan`);
      const results = dbs.map(db => {
        try {
          return rowTexts(metaOf(fn), evaluate(mod, fn.name, db).rows);
        } catch (e) {
          if (e instanceof QueryError) return { error: e.code };
          throw e;
        }
      });
      assert.deepEqual(results, expected.results, `${fn.name}: results`);
    }
  });
}

for (const schema of SCHEMAS) {
  const source = corpus(schema);
  const ref = reference(schema);
  test(`${schema}: the rewrite passes give the workbench's plans, with the same results`, () => {
    const origin = bindQuery(parseQuery(source), source, `${schema}.sql`);
    const dbs = databases(origin, seededRandom(138), 40);
    const mod = origin.clone().apply(rewrites);
    for (const [i, fn] of mod.fns.entries()) {
      const expected = ref.queries[i];
      assert.equal(printPlan(fn, fn.get(cardinality)), expected.rewritten, `${fn.name}: rewritten plan`);
      const results = dbs.map(db => {
        try {
          return rowTexts(metaOf(fn), evaluate(mod, fn.name, db).rows);
        } catch (e) {
          if (e instanceof QueryError) return { error: e.code };
          throw e;
        }
      });
      assert.deepEqual(results, expected.results, `${fn.name}: results`);
    }
  });
}

/**
 * Costs equal up to a relative 1e-12: the workbench adds a plan's operator costs in the order of their ids (its
 * artifacts keep records sorted by key), the port in post-order, and the two sums can differ in the last bit.
 */
function assertCosts(actual: readonly { name: string; cost: number }[], expected: Record<string, number>, message: string) {
  assert.deepEqual(actual.map(c => c.name), Object.keys(expected), message);
  for (const { name, cost } of actual)
    assert.ok(Math.abs(cost - expected[name]) <= 1e-12 * Math.abs(expected[name]), `${message}: ${name} ${cost}, expected ${expected[name]}`);
}

/**
 * Where the port decides differently from the workbench, on purpose: its own strategy, plan and work for the query.
 * The workbench's outputs in `reference/` stay as it wrote them. `shop/paid_summary` orders by a FLOAT sum (`ORDER BY
 * SUM(p.fee) DESC`), and a hash aggregate's running sum can order two customers the other way (and, under a LIMIT,
 * keep another one): the port keeps that sum exact with a sort aggregate and its enforcer, where the workbench uses a
 * hash aggregate (PR #3 review; `observesRunning` in src/planning.ts).
 */
const DIVERGENCES: Record<string, Pick<ReferenceQuery, 'strategy' | 'physical' | 'work'>> = {
  'shop/paid_summary': {
    strategy: { chosen: 'optimizer', costs: { optimizer: 2797400, syntactic: 2797400, naive: 19002312400 } },
    physical: [
      'query paid_summary (ordered)  output: customer ← o.customer, fees ← n5.fees, total ← n5.total, average ← n5.average',
      'n7   sort total DESC, customer ASC, customer ASC, fees ASC, total ASC, average ASC  [rows 1600, cost 17600]',
      'n6   └ filter n5.fees > 1  [rows 1600, cost 4800]',
      'n5     └ sortagg group o.customer; fees = count(p.fee), total = sum(p.fee), average = avg(p.fee)  [rows 4800, cost 95000.00000000001]',
      'n5.sort.n3     └ sort (enforcer) customer ASC  [rows 95000.00000000001, cost 1615000.0000000002]',
      'n3         └ hashjoin build right; keys o.id = p.order_id  [rows 95000.00000000001, cost 485000]',
      'n1           ├ seqscan orders AS o (id, customer)  [rows 200000, cost 200000]',
      'n4           └ filter p.settled  [rows 95000, cost 190000]',
      'n2             └ seqscan payments AS p (order_id, fee, settled)  [rows 190000, cost 190000]',
      'estimated work 2797400',
    ].join('\n'),
    work: { chosen: 'optimizer', costs: { optimizer: 11151, syntactic: 11151, naive: 479738 } },
  },
};
/** The workbench's outputs for a query, with the port's own where it diverges on purpose. */
function expectedOf(schema: string, query: ReferenceQuery): ReferenceQuery {
  const diverges = DIVERGENCES[`${schema}/${query.name}`];
  if (!diverges) return query;
  assert.notEqual(query.physical, diverges.physical, `${schema}/${query.name}: the divergence is the workbench's plan`);
  return { ...query, ...diverges };
}

for (const schema of SCHEMAS) {
  const source = corpus(schema);
  const ref = reference(schema);
  test(`${schema}: the join orders, the strategy's choices and costs, and the physical plans are the workbench's`, () => {
    const rewritten = bindQuery(parseQuery(source), source).apply(rewrites);
    for (const [i, fn] of rewritten.fns.entries())
      assert.deepEqual(planJoins(fn), ref.queries[i].joins, `${fn.name}: join orders`);
    const { chosen, physical } = compile(source);
    for (const [i, fn] of physical.fns.entries()) {
      const expected = expectedOf(schema, ref.queries[i]);
      const c = chosen.choices.find(c => c.fn === fn.name)!;
      assert.equal(c.picked, expected.strategy.chosen, `${fn.name}: strategy`);
      assertCosts(c.costs, expected.strategy.costs, `${fn.name}: strategy costs`);
      const cost = planCost(fn);
      const [plan, total] = expected.physical.split('\nestimated work ');
      assert.equal(printPlan(fn, cost.nodes, true), plan, `${fn.name}: physical plan`);
      assertCosts([{ name: 'total', cost: cost.total }], { total: Number(total) }, `${fn.name}: estimated work`);
    }
    const scaled = source.replace(/\bROWS (\d+)/g, (_, rows) => `ROWS ${Math.ceil(Number(rows) / 200)}`);
    const byWork = compile(scaled, { cost: 'work' }).chosen;
    for (const expected of ref.queries.map(q => expectedOf(schema, q))) {
      const c = byWork.choices.find(c => c.fn === expected.name)!;
      assert.equal(c.picked, expected.work.chosen, `${expected.name}: strategy by work`);
      assertCosts(c.costs, expected.work.costs, `${expected.name}: counted work`);
    }
  });
}
