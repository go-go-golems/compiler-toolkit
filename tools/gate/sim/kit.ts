// kit.ts — what the scenarios share: a cluster, main's evidence, an agent that iterates, and expectations.

import type { HostSpec, Policy, RequestView } from '../src/types.ts';
import { CLUSTER, FEATURES, MAIN, edit, everything, families, ask, lockOf, request } from './model.ts';
import type { Tree } from './model.ts';
import { Sim } from './sim.ts';
import type { SimOptions, World } from './sim.ts';

export interface Check {
  ok: boolean;
  text: string;
}

export interface Block {
  title: string;
  lines: string[];
}

export interface Result {
  sim: Sim;
  checks: Check[];
  /** more to show than the standard blocks */
  blocks?: Block[];
  /** which of the scheduler's notes to show */
  notes?: string[];
}

export interface Scenario {
  name: string;
  title: string;
  /** the situation, and what should happen */
  story: string;
  run(): Result;
}

export class Checks {
  list: Check[] = [];
  expect(ok: boolean, text: string): void {
    this.list.push({ ok, text });
  }
}

export function cluster(policy: Partial<Policy> = {}, world: World = {}, hosts: HostSpec[] = CLUSTER, opts: SimOptions = {}): Sim {
  // node_modules is already in each host's cache (the diaries' "copied from the host's cache (0 s)"); a tree takes 2 s
  return new Sim(hosts, policy, { lockOf, ...world }, { depsMs: 0, ...opts });
}

/** main's last pull-request run passed: every default family, and the proposed ones, are proven on main's inputs */
export function proveMain(sim: Sim): void {
  for (const d of everything(MAIN)) sim.sched.learn(d, MAIN.id, 'main');
  for (const f of families().filter(f => f.onRequest)) for (const d of ask(MAIN, f.name, { variant: f.variant })) sim.sched.learn(d, MAIN.id, 'main');
}

export interface Loop {
  trees: Tree[];
  tests: RequestView[];
  others: RequestView[];
}

/** an agent on a feature: edit, ask for `test`, read the verdict, think, edit again; a checkpoint every so often,
 * and at the end whatever `then` names */
export function loop(
  sim: Sim,
  agent: string,
  feature: string,
  o: { start?: number; iterations: number; thinkMs: number; base?: Tree; checkpointEvery?: number; then?: ('checkpoint' | 'integrate' | 'pr')[]; confirm?: boolean },
): Loop {
  const out: Loop = { trees: [], tests: [], others: [] };
  const base = o.base ?? MAIN;
  let tree = base;
  let i = 0;
  const finish = (rest: ('checkpoint' | 'integrate' | 'pr')[]): void => {
    const next = rest[0];
    if (!next) return;
    sim.submit(request(agent, feature, next, tree, base, o.confirm ? { confirmFailures: true } : {}), v => {
      out.others.push(v);
      finish(rest.slice(1));
    });
  };
  const step = (): void => {
    if (i >= o.iterations) return finish(o.then ?? []);
    i++;
    tree = edit(tree, FEATURES[feature]!.units, `${agent}.${i}`);
    out.trees.push(tree);
    const mine = i;
    sim.submit(request(agent, feature, 'test', tree, base), v => {
      out.tests.push(v);
      if (o.checkpointEvery && mine % o.checkpointEvery === 0)
        sim.submit(request(agent, feature, 'checkpoint', tree, base), c => {
          out.others.push(c);
          sim.after(o.thinkMs, step);
        });
      else sim.after(o.thinkMs, step);
    });
  };
  sim.at(o.start ?? 0, step);
  return out;
}

export const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const took = (v: RequestView): number => (v.finishedAt ?? Number.POSITIVE_INFINITY) - v.submittedAt;
export const waited = (v: RequestView): number => (v.firstStartAt ?? v.finishedAt ?? Number.POSITIVE_INFINITY) - v.submittedAt;
