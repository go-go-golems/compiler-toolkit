// The finished code: what a call through a term costs, and how long a loop runs until its cuts have filled the trail.
//   node --conditions=ctk-source --stack-size=4000 17-costs-of-a-call.ts
import { cpus } from 'node:os';
import { engines, optimize, prolog } from '../../../../../../apps/prolog/src/index.ts';

console.log(`${cpus()[0].model}, Node ${process.version}`);
const N = 300000, goals = ['true', 'p(N)', 'call(p(N))', 'G = p(N), call(G)', 'G = p, call(G, N)', 'G = (p(N), p(N)), call(G)', 'G = (p(N) -> true ; fail), call(G)'];
console.log('\nnanoseconds for one step of loop(N) :- GOAL, M is N - 1, loop(M), the best of 40 runs of 300,000 steps\n\n| Goal | Wasm | Native |\n|---|---:|---:|');
for (const goal of goals) {
  const times = (['wasm', 'native'] as const).map(engine => {
    const c = prolog.open(`p(_).\nloop(0) :- !.\nloop(N) :- ${goal}, M is N - 1, loop(M).`).compile(`loop(${N})`);
    optimize(c);
    const e = engines[engine](c.program, c.at.end); let best = Infinity;
    for (let i = 0; i < 40; i++) { const t = performance.now(); if (e.start() !== 1) throw Error(goal); best = Math.min(best, performance.now() - t); }
    e.close();
    return (best / N * 1e6).toFixed(1);
  });
  console.log(`| \`${goal}\` | ${times.join(' | ')} |`);
}
console.log('\nsteps of a loop with a cut in it, by the size of the trail');
const text = 'p(1). p(2). p(3).\nq(X) :- p(X), X > 1, !.\nloop(0) :- !.\nloop(N) :- q(_), M is N - 1, loop(M).';
for (const trailBytes of [1 << 16, 1 << 17]) {
  const ends = (n: number) => { try { return prolog.open(text, { compile: { trailBytes } }).query(`loop(${n})`).first() !== undefined; } catch (e) { why = (e as Error).message; return false; } };
  let why = '', good = 1000, bad = 100000;
  while (bad - good > 1) { const n = good + bad >> 1; if (ends(n)) good = n; else bad = n; }
  console.log(`${trailBytes} bytes: ${good} steps run, ${bad} stop with "${why.slice(0, 60)}..."`);
}
