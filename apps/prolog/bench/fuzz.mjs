// More random programs than the tests run: npm run -s fuzz -w apps/prolog -- wasm 7 2000
// With goals that are terms and errors, against the textbook's complete system. With `plain` as the last word: programs
// without them, against its fastest machine.
import { compare, compareGoals } from '../test/random.ts';

const [engine = 'wasm', seed = 1, count = 1000, kind = 'goals'] = process.argv.slice(2);
if (kind === 'plain') console.log(`${engine}, seed ${seed}: ${compare(engine, +seed, +count)} of ${count} programs compared, no difference`);
else {
  const { compared, answers, errors, skipped } = compareGoals(engine, +seed, +count);
  console.log(`${engine}, seed ${seed}: ${compared} of ${count} programs compared, no difference; ${answers} answers, ${errors} runs end with an error; not compared: ${JSON.stringify(skipped)}`);
}
