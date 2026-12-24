// More random batches than `npm test` has time for: npm run -s fuzz -w apps/datalog -- [seed] [programs]
import { compare } from './updates.ts';

const [seed = 21, programs = 250] = process.argv.slice(2).map(Number);
console.log(compare(seed, programs));
