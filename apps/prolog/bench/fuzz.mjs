// More random programs than the tests run: npm run -s fuzz -w apps/prolog -- wasm 7 2000
// With goals that are terms and errors, against the textbook's complete system. With `plain` as the last word: programs
// without them, against its fastest machine. With `changes`: programs that change themselves, against its machine with a database.
// With `waits`: programs with freeze/2 and dif/2, against its machine that can stop between two instructions.
import { compare, compareChanges, compareGoals } from '../test/random.ts';
import { compareWaiting } from '../test/waiting.ts';

const [engine = 'wasm', seed = 1, count = 1000, kind = 'goals'] = process.argv.slice(2);
if (kind === 'waits') {
  const { compared, answers, left, skipped } = compareWaiting(engine, +seed, +count);
  console.log(`${engine}, seed ${seed}: ${compared} of ${count} programs compared, no difference; ${answers} answers, ${left} of them with goals left over; not compared: ${JSON.stringify(skipped)}`);
  process.exit();
}
const { compared, answers, errors, skipped } = (kind === 'plain' ? compare : kind === 'changes' ? compareChanges : compareGoals)(engine, +seed, +count);
console.log(`${engine}, seed ${seed}: ${compared} of ${count} programs compared, no difference; ${answers} answers, ${errors} runs end with an error; not compared: ${JSON.stringify(skipped)}`);
