// Random programs that change themselves, compared with the machine of the textbook's Chapter 9, for about a minute.
//   node --conditions=ctk-source --stack-size=4000 37-random.ts [SEED] [SECONDS]
import { compareChanges } from '../../../../../../apps/prolog/test/random.ts';

const [seed = '7000', seconds = '60'] = process.argv.slice(2), kinds = [['mid', {}], ['mid', { collect: 'stress' }], ['wasm', {}]] as const;
const sums = kinds.map(() => ({ compared: 0, answers: 0, errors: 0, skipped: 0, waiting: 0, ms: 0 })), start = performance.now();
for (let s = +seed; performance.now() - start < +seconds * 1000; s++) {
  const k = sums.indexOf(sums.reduce((a, b) => b.ms < a.ms ? b : a)), [engine, options] = kinds[k], sum = sums[k], t = performance.now();          // the same time for each kind
  const r = compareChanges(engine, s, 5, options);
  for (const key of ['compared', 'answers', 'errors', 'waiting'] as const) sum[key] += r[key];
  sum.skipped += Object.values(r.skipped).reduce((a, b) => a + b, 0);
  sum.ms += performance.now() - t;
}
kinds.forEach(([engine, options], k) => { const { compared, answers, errors, skipped, waiting, ms } = sums[k]; console.log(`${engine.padEnd(5)}${('collect' in options ? 'a collection at every call' : '').padEnd(27)} ${compared} programs agree, ${answers} answers, ${errors} errors, ${waiting} clauses were waiting at an answer; ${skipped} do not end in the reference; ${(ms / 1000).toFixed(0)} s`); });
