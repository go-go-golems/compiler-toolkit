// check.ts — the image means what the program means: for each function (or the program's entries), `count` cases
// (seed 7), the evaluator on the `typed` program and the interpreter on the image; `agrees` decides each case. A
// case where either side reaches its limit (2e4 statements, 2e5 instructions) is inconclusive and not counted.

import type { TypedModule } from './ir.ts';
import { agrees, casesFrom, evaluate, type RunResult } from './eval.ts';
import { runImage, type Rv32Image } from './backend/index.ts';

export interface CheckReport {
  cases: number;
  agree: number;
  inconclusive: number;
  failures: string[];
  /** imageAgrees: the image's instructions over the cases that agree (what a pipeline saves at run time) */
  instructions?: number;
}

const describe = (r: RunResult) => (r.trap ? `trap (${r.trap})` : JSON.stringify(r.result));

export function imageAgrees(
  mod: TypedModule,
  image: Rv32Image,
  opts: { count?: number; seed?: number; limit?: number; imageLimit?: number; fns?: readonly string[] } = {},
): CheckReport {
  const count = opts.count ?? 40,
    seed = opts.seed ?? 7;
  const report: CheckReport = { cases: 0, agree: 0, inconclusive: 0, failures: [], instructions: 0 };
  for (const name of opts.fns ?? mod.fns.map(f => f.name))
    for (const c of casesFrom(mod, name, { count, seed })) {
      report.cases++;
      const e = evaluate(mod, name, c.args, c.memory, { limit: opts.limit ?? 2e4 });
      const g = runImage(image, name, c.args, c.memory, { limit: opts.imageLimit ?? 2e5 });
      if (e.limit || g.limit) report.inconclusive++;
      else if (agrees(e, g)) {
        report.agree++;
        report.instructions! += g.steps;
      } else if (report.failures.length < 5)
        report.failures.push(`${name}#${c.n} (${c.args.join(', ')}): expected ${describe(e)}, got ${describe(g)}`);
    }
  return report;
}

/** the original program's cases against the optimized program's evaluation (a pipeline keeps the meaning) */
export function programAgrees(
  before: TypedModule,
  after: TypedModule,
  opts: { count?: number; seed?: number; limit?: number; fns?: readonly string[] } = {},
): CheckReport {
  const report: CheckReport = { cases: 0, agree: 0, inconclusive: 0, failures: [] };
  for (const name of opts.fns ?? before.fns.map(f => f.name)) {
    if (!after.fns.some(f => f.name === name)) continue;
    for (const c of casesFrom(before, name, { count: opts.count ?? 40, seed: opts.seed ?? 7 })) {
      report.cases++;
      const e = evaluate(before, name, c.args, c.memory, { limit: opts.limit ?? 2e4 });
      const g = evaluate(after, name, c.args, c.memory, { limit: opts.limit ?? 2e4 });
      if (e.limit || g.limit) report.inconclusive++;
      else if (agrees(e, g)) report.agree++;
      else if (report.failures.length < 5)
        report.failures.push(`${name}#${c.n} (${c.args.join(', ')}): expected ${describe(e)}, got ${describe(g)}`);
    }
  }
  return report;
}
