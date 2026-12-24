// fuzz.ts — random queries by the thousand: npm run fuzz -- [first seed] [last seed] [engine]
//
// With `engine`, only the engine runs them, with pauses and saves, and not every stage of the compiler by itself.
import { check, checkRun } from './check.ts';

const [from = 1, to = 2000] = process.argv.slice(2, 4).map(Number), engineOnly = process.argv[4] === 'engine';
const sum = { queries: 0, refused: 0, sqlite: 0, calls: 0, fewer: 0, eager: 0, saves: 0, wrong: 0 };
for (let seed = from; seed <= to; seed++) {
  try {
    if (engineOnly) {
      const run = await checkRun(seed);
      if (!run) { sum.refused++; continue; }
      sum.queries++;
      sum.calls += run.calls;
      sum.saves += run.saves;
      continue;
    }
    const c = check(seed);
    if (!c) { sum.refused++; continue; }
    sum.queries++;
    sum.sqlite += Number(c.sqlite);
    sum.calls += c.calls;
    sum.fewer += c.fewer;
    sum.eager += Number(c.eager);
    sum.saves += (await checkRun(seed))!.saves;
  } catch (e) {
    sum.wrong++;
    if (sum.wrong <= 10) console.log(`seed ${seed}:`, String((e as Error).stack).slice(0, 1500), '\n');
  } finally {
    if (seed % 1000 === 0 && seed < to) console.log(`up to seed ${seed}: ${sum.queries} queries, ${sum.wrong} wrong`);
  }
}
console.log(sum);
if (sum.wrong) process.exitCode = 1;
