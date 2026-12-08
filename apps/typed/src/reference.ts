// reference.ts — per-function digests of evaluator outcomes, in the form of test/fixtures/reference-r0.json (which the
// ticket's script 04 wrote from the workbench's evaluator): the test that the port means what the workbench means.

import type { TypedModule } from './ir.ts';
import { casesFrom, digest, evaluate, type RunResult } from './eval.ts';

export interface FnDigest {
  cases: number;
  traps: number;
  limits: number;
  digest: string;
}

const fnv = (h: number, text: string) => {
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i) & 255;
    h = Math.imul(h, 16777619);
  }
  return h;
};

/** 40 cases (seed 7) of function `name`, run by `run`, folded into one digest */
export function fnDigest(
  mod: TypedModule,
  name: string,
  run: (fn: string, args: readonly number[], memory: Uint8Array) => RunResult = (fn, args, memory) =>
    evaluate(mod, fn, args, memory),
  cases = casesFrom(mod, name, { count: 40, seed: 7 }),
): FnDigest {
  let h = 2166136261,
    traps = 0,
    limits = 0;
  for (const c of cases) {
    const r = run(name, c.args, c.memory);
    if (r.trap) traps++;
    if (r.limit) limits++;
    h = fnv(h, digest(r));
  }
  return { cases: cases.length, traps, limits, digest: (h >>> 0).toString(16).padStart(8, '0') };
}
