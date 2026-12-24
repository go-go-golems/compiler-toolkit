// Nanoseconds for one step of a loop that runs a goal in several ways.
import { read } from './solve.ts';
const { Prolog } = globalThis as any;
const versions = { 'check in Prolog': '../apps/prolog-names/src', 'check in Mid': '../apps/prolog/src' };
const goals = { 'none': 'true', 'p(N)': 'p(N)', 'call(p(N))': 'call(p(N))', 'G = p(N), call(G)': 'G = p(N), call(G)', 'G = p, call(G, N)': 'G = p, call(G, N)', 'G = (p(N), p(N)), call(G)': 'G = (p(N), p(N)), call(G)', 'G = (p(N) -> true ; fail), call(G)': 'G = (p(N) -> true ; fail), call(G)' };
const N = 300000, load: any = {};
for (const [v, dir] of Object.entries(versions)) { const { compile, optimize, engines } = await import(dir + '/index.ts'), { LIBRARY } = await import(dir + '/library.ts'); load[v] = (g: string, engine: string) => { const c = compile(read(`p(_).\nloop(0) :- !.\nloop(N) :- ${g}, M is N - 1, loop(M).`).clauses, [new Prolog.Reader(`loop(${N})`).query().term], { library: read(LIBRARY).clauses, heapBytes: 64 << 20 }); optimize(c); const e = engines[engine](c.program, c.at.end); if (e.start() !== 1) throw Error('no'); return e; }; }
for (const engine of ['wasm', 'native']) for (const [name, g] of Object.entries(goals)) {
  const row = Object.keys(versions).map(v => ({ v, e: load[v](g, engine), best: Infinity }));
  for (let i = 0; i < 25; i++) for (const r of row) { const t = performance.now(); r.e.start(); r.best = Math.min(r.best, performance.now() - t); }
  console.log(engine.padEnd(7), name.padEnd(36), row.map(r => `${r.v} ${(r.best / N * 1e6).toFixed(1)} ns`).join('   '));
  for (const r of row) r.e.close();
}
