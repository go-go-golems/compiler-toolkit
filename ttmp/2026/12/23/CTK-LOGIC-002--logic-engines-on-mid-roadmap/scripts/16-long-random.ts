// The long random runs of both logic engines, for the gate (../gate/56-long-random.ts) and by hand.
//   node --conditions=ctk-source --stack-size=4000 16-long-random.ts list [native] [phase4]
//       phase4: what phase 4 brought, and two items of each comparison that was there before
//   node --conditions=ctk-source --stack-size=4000 16-long-random.ts ITEM…        an item again, e.g. prolog/changes/wasm-stress/3
// An item is one comparison with a seed and a number of programs of its own, so the same item is the same work on every machine.
import { appendFileSync, readFileSync } from 'node:fs';

const waiting = '../../../../../../apps/prolog/test/waiting.ts', tables = '../../../../../../apps/prolog/test/tables.ts';
const prolog = '../../../../../../apps/prolog/test/random.ts', updates = '../../../../../../apps/datalog/test/updates.ts', endless = '../../../../../../apps/datalog/test/endless.ts';
const collect = 'stress';
/** the options of a run: `stress` collects at every call and overwrites all that is given up, `watch` compares each collection with a second collector, too */
const MODES: Record<string, object> = { normal: {}, stress: { collect }, watch: { collect, watch: true }, few: { first: 8, watch: true } };
const FEATURES: Record<string, object> = { plain: {}, not: { not: true }, best: { best: true }, both: { not: true, best: true } };

interface Kind { name: string; items: number; run(seed: number): Promise<object> }
const kinds: Kind[] = [];
const add = (name: string, items: number, file: string, f: string, ...rest: unknown[]) => {
  kinds.push({ name, items, run: async seed => (await import(file))[f](...rest.map(x => x === SEED ? seed : x)) });
};
const SEED = Symbol('the seed');

// The three generators of apps/prolog. The seeds of `npm test` are below 100, those of the tickets' own runs below 20,000.
for (const [short, f, count] of [['plain', 'compare', 200], ['goals', 'compareGoals', 80], ['changes', 'compareChanges', 60]] as const)
  for (const [engine, mode, items] of [['wasm', 'normal', 12], ['native', 'normal', 12], ['mid', 'stress', 12], ['wasm', 'stress', 16], ['native', 'stress', 16], ...f === 'compareChanges' ? [] : [['wasm', 'watch', 8], ['wasm', 'few', 8]]] as [string, string, number][])
    add(`prolog/${short}/${engine}-${mode}`, items, prolog, f, engine, SEED, count, MODES[mode]);
for (const [name, features] of Object.entries(FEATURES)) {
  add(`datalog/updated/${name}`, 10, updates, 'maintain', SEED, 2000, features);
  add(`datalog/linear/${name}`, 10, updates, 'compare', SEED, 200, features);
  add(`datalog/questions/${name}`, 6, updates, 'questions', SEED, 3000, features);
}
const before = kinds.length + 3;                          // and the three below
add('datalog/endless', 6, endless, 'endless', SEED, 1200);
add('datalog/shortest', 6, endless, 'shortest', SEED, 2000);
add('datalog/lines', 6, endless, 'lines', SEED, 200);

// Phase 4: counts and sums, tables, goals that wait.
for (const [name, features] of Object.entries({ sums: { sums: true }, all: { not: true, best: true, sums: true } })) {
  add(`datalog/updated/${name}`, 6, updates, 'maintain', SEED, 2000, features);
  add(`datalog/linear/${name}`, 10, updates, 'compare', SEED, 200, features);
  add(`datalog/questions/${name}`, 4, updates, 'questions', SEED, 3000, features);
}
for (const [engine, mode, items] of [['wasm', 'normal', 6], ['native', 'normal', 6], ['wasm', 'stress', 8], ['native', 'stress', 8], ['wasm', 'watch', 4]] as const) add(`prolog/waiting/${engine}-${mode}`, items, waiting, 'compareWaiting', engine, SEED, 100, MODES[mode]);
for (const [engine, mode, items] of [['wasm', 'normal', 6], ['native', 'normal', 6], ['wasm', 'stress', 8], ['native', 'stress', 8]] as const) add(`prolog/tables/${engine}-${mode}`, items, tables, 'besideTextbook', SEED, 24, [{ engine, compile: MODES[mode] }]);

const args = process.argv.slice(2);
const items = kinds.flatMap((k, n) => Array.from({ length: args.includes('phase4') && n < before ? Math.min(2, k.items) : k.items }, (_, i) => `${k.name}/${i + 1}`));
if (args[0] === 'list') console.log(items.filter(x => !args.includes('native') || x.includes('/native-')).join('\n'));
else {
  const { GATED_ITEMS: wanted, GATED_RESULTS: results } = process.env;
  const run = args.length ? args : wanted ? readFileSync(wanted, 'utf8').split('\n').map(l => l.trim()).filter(Boolean) : items;
  let failed = 0;
  for (const item of run) {
    const at = item.lastIndexOf('/'), k = kinds.findIndex(x => x.name === item.slice(0, at)), seed = 100000 * (k + 1) + Number(item.slice(at + 1)), start = performance.now();
    if (k < 0) throw new Error(`no item ${item}`);
    let error = '', said: unknown;
    try { said = await kinds[k].run(seed); } catch (e) { error = String((e as Error)?.stack ?? e).slice(0, 6000); failed++; }
    const ms = Math.round(performance.now() - start);
    console.log(`${error ? 'FAIL' : 'ok'} ${item} (seed ${seed}) ${(ms / 1000).toFixed(1)} s ${error || JSON.stringify(said)}`);
    if (results) appendFileSync(results, JSON.stringify({ schema: 'ctk-records/2', item, key: item.split('/')[0], outcome: error ? 'fail' : 'pass', ms, ...error ? { error: error.split('\n').slice(0, 10).join('\n').slice(0, 2000) } : {} }) + '\n');
  }
  process.exitCode = failed ? 1 : 0;
}
